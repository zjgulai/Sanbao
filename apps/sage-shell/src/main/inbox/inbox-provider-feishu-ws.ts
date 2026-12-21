/**
 * BC-13 + Gate 0: Outbound Feishu WebSocket long-connection adapter (`pbbp2.Frame` binary Protobuf
 * protocol + bounded Gzip decompression + multi-part frame reassembly, zero native addons).
 *
 * Exchanges `{ appId, appSecret }` at `https://open.feishu.cn/callback/ws/endpoint` for an
 * authenticated `wss://` endpoint, sends binary `pbbp2.Frame` control pings (`method = 0`) and
 * binary `pbbp2.Frame` data ACKs (`method = 1`, matching `SeqID`/`LogID`/`service`), while keeping
 * graceful backward compatibility with plain UTF-8 JSON frames in unit harnesses.
 */
import { gunzipSync } from 'node:zlib'

import type { InboxChannelRead, InboxChannelRecord } from './inbox-channel-store.js'
import type { InboxInboundMessage } from './inbox-poller.js'
import type { CredentialResolveOutcome } from '../authority/instance-credential.js'
import type { InboxPlatformFetch } from './inbox-provider-platform.js'
import { authenticateImSenderMessage, rememberImSenderCandidate } from './im-sender-evidence.js'
import { isRecord } from '../../base/record.js'

const FEISHU_WS_ENDPOINT_URL = 'https://open.feishu.cn/callback/ws/endpoint'
const DEFAULT_PING_INTERVAL_MS = 120_000
const DEFAULT_SYNC_INTERVAL_MS = 30_000
const MAX_RECONNECT_MS = 60_000
const REQUEST_TIMEOUT_MS = 15_000
const MAX_TEXT = 2000
const MAX_NAME = 120
const MAX_GUNZIP_BYTES = 1024 * 1024
const MAX_FRAGMENT_BUCKETS = 64
const MAX_FRAGMENT_PARTS = 64
const MULTIPART_TTL_MS = 30_000

export const FEISHU_PB_METHOD_CONTROL = 0
export const FEISHU_PB_METHOD_DATA = 1

export interface FeishuPbHeader {
  readonly key: string
  readonly value: string
}

export interface FeishuPbFrame {
  readonly seqId: bigint
  readonly logId: bigint
  readonly service: number
  readonly method: number
  readonly headers: readonly FeishuPbHeader[]
  readonly payloadEncoding?: string
  readonly payloadType?: string
  readonly payload?: Uint8Array
  readonly logIdNew?: string
}

export interface FeishuWsClientLike {
  readonly readyState?: number
  binaryType?: string
  addEventListener(type: 'open', listener: () => void): void
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void
  addEventListener(type: 'close', listener: () => void): void
  addEventListener(type: 'error', listener: (event: unknown) => void): void
  send(data: string | Uint8Array): void
  close(code?: number, reason?: string): void
}

function writeVarint(out: number[], raw: bigint): void {
  let v = raw < 0n ? BigInt.asUintN(64, raw) : raw
  while (v >= 0x80n) {
    out.push(Number(v & 0x7fn) | 0x80)
    v >>= 7n
  }
  out.push(Number(v))
}

function writeBytesField(out: number[], fieldNo: number, bytes: Uint8Array): void {
  writeVarint(out, BigInt((fieldNo << 3) | 2))
  writeVarint(out, BigInt(bytes.byteLength))
  for (let i = 0; i < bytes.byteLength; i += 1) out.push(bytes[i]!)
}

function writeStringField(out: number[], fieldNo: number, text: string): void {
  writeBytesField(out, fieldNo, Buffer.from(text, 'utf8'))
}

export function encodeFeishuPbFrame(frame: FeishuPbFrame): Uint8Array {
  const out: number[] = []
  writeVarint(out, BigInt((1 << 3) | 0))
  writeVarint(out, frame.seqId)
  writeVarint(out, BigInt((2 << 3) | 0))
  writeVarint(out, frame.logId)
  writeVarint(out, BigInt((3 << 3) | 0))
  writeVarint(out, BigInt(frame.service))
  writeVarint(out, BigInt((4 << 3) | 0))
  writeVarint(out, BigInt(frame.method))
  for (const hdr of frame.headers) {
    const hOut: number[] = []
    writeStringField(hOut, 1, hdr.key)
    writeStringField(hOut, 2, hdr.value)
    writeBytesField(out, 5, Uint8Array.from(hOut))
  }
  if (frame.payloadEncoding !== undefined) writeStringField(out, 6, frame.payloadEncoding)
  if (frame.payloadType !== undefined) writeStringField(out, 7, frame.payloadType)
  if (frame.payload !== undefined) writeBytesField(out, 8, frame.payload)
  if (frame.logIdNew !== undefined) writeStringField(out, 9, frame.logIdNew)
  return Uint8Array.from(out)
}

function readVarint(buf: Uint8Array, start: number): { readonly value: bigint; readonly next: number } | null {
  let result = 0n
  let shift = 0n
  let pos = start
  while (pos < buf.byteLength && shift < 70n) {
    const byte = buf[pos]!
    pos += 1
    result |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value: result, next: pos }
    shift += 7n
  }
  return null
}

function decodeHeaderMessage(buf: Uint8Array): FeishuPbHeader | null {
  let pos = 0
  let key: string | null = null
  let value: string | null = null
  while (pos < buf.byteLength) {
    const tag = readVarint(buf, pos)
    if (tag === null) return null
    pos = tag.next
    const fieldNo = Number(tag.value >> 3n)
    const wireType = Number(tag.value & 7n)
    if (wireType === 2) {
      const len = readVarint(buf, pos)
      if (len === null) return null
      const size = Number(len.value)
      if (!Number.isSafeInteger(size) || size < 0 || len.next + size > buf.byteLength) return null
      const slice = Buffer.from(buf.buffer, buf.byteOffset + len.next, size).toString('utf8')
      pos = len.next + size
      if (fieldNo === 1) key = slice
      else if (fieldNo === 2) value = slice
    } else if (wireType === 0) {
      const skip = readVarint(buf, pos)
      if (skip === null) return null
      pos = skip.next
    } else {
      return null
    }
  }
  return key !== null && value !== null ? { key, value } : null
}

export function decodeFeishuPbFrame(buf: Uint8Array): FeishuPbFrame | null {
  if (buf.byteLength === 0) return null
  let pos = 0
  let seqId: bigint | null = null
  let logId: bigint | null = null
  let service: number | null = null
  let method: number | null = null
  const headers: FeishuPbHeader[] = []
  let payloadEncoding: string | undefined
  let payloadType: string | undefined
  let payload: Uint8Array | undefined
  let logIdNew: string | undefined

  while (pos < buf.byteLength) {
    const tag = readVarint(buf, pos)
    if (tag === null) return null
    pos = tag.next
    const fieldNo = Number(tag.value >> 3n)
    const wireType = Number(tag.value & 7n)
    if (fieldNo <= 0 || fieldNo > 64) return null
    if (wireType === 0) {
      const v = readVarint(buf, pos)
      if (v === null) return null
      pos = v.next
      if (fieldNo === 1) seqId = v.value
      else if (fieldNo === 2) logId = v.value
      else if (fieldNo === 3) service = Number(BigInt.asIntN(32, v.value))
      else if (fieldNo === 4) method = Number(BigInt.asIntN(32, v.value))
    } else if (wireType === 2) {
      const len = readVarint(buf, pos)
      if (len === null) return null
      const size = Number(len.value)
      if (!Number.isSafeInteger(size) || size < 0 || len.next + size > buf.byteLength) return null
      const slice = buf.subarray(len.next, len.next + size)
      pos = len.next + size
      if (fieldNo === 5) {
        const hdr = decodeHeaderMessage(slice)
        if (hdr === null) return null
        headers.push(hdr)
      } else if (fieldNo === 6) {
        payloadEncoding = Buffer.from(slice).toString('utf8')
      } else if (fieldNo === 7) {
        payloadType = Buffer.from(slice).toString('utf8')
      } else if (fieldNo === 8) {
        payload = slice
      } else if (fieldNo === 9) {
        logIdNew = Buffer.from(slice).toString('utf8')
      }
    } else if (wireType === 1) {
      if (pos + 8 > buf.byteLength) return null
      pos += 8
    } else if (wireType === 5) {
      if (pos + 4 > buf.byteLength) return null
      pos += 4
    } else {
      return null
    }
  }
  if (seqId === null || logId === null || service === null || method === null) return null
  return {
    seqId,
    logId,
    service,
    method,
    headers,
    ...(payloadEncoding === undefined ? {} : { payloadEncoding }),
    ...(payloadType === undefined ? {} : { payloadType }),
    ...(payload === undefined ? {} : { payload }),
    ...(logIdNew === undefined ? {} : { logIdNew }),
  }
}

export function buildFeishuPbPingFrame(serviceId: number): Uint8Array {
  return encodeFeishuPbFrame({
    seqId: 0n,
    logId: 0n,
    service: serviceId,
    method: FEISHU_PB_METHOD_CONTROL,
    headers: [{ key: 'type', value: 'ping' }],
  })
}

export function buildFeishuPbAckFrame(frame: FeishuPbFrame, durationMs = 1): Uint8Array {
  return encodeFeishuPbFrame({
    seqId: frame.seqId,
    logId: frame.logId,
    service: frame.service,
    method: frame.method,
    headers: [
      ...frame.headers.filter((h) => h.key !== 'biz_rt'),
      { key: 'biz_rt', value: String(Math.max(0, Math.trunc(durationMs))) },
    ],
    ...(frame.payloadEncoding === undefined ? {} : { payloadEncoding: frame.payloadEncoding }),
    ...(frame.payloadType === undefined ? {} : { payloadType: frame.payloadType }),
    payload: Buffer.from(JSON.stringify({ code: 200 }), 'utf8'),
    ...(frame.logIdNew === undefined ? {} : { logIdNew: frame.logIdNew }),
  })
}

function extractServiceIdFromWsUrl(rawUrl: string): number {
  try {
    const parsed = new URL(rawUrl)
    const raw = parsed.searchParams.get('service_id')
    const num = raw === null ? Number.NaN : Number.parseInt(raw, 10)
    return Number.isSafeInteger(num) && num >= 0 ? num : 0
  } catch {
    return 0
  }
}

function decompressPayloadIfNeeded(payload: Uint8Array, frame: FeishuPbFrame): Uint8Array | null {
  const compressHdr = frame.headers.find((h) => h.key === 'compress')?.value?.toLowerCase()
  const isGzipMagic = payload.byteLength >= 2 && payload[0] === 0x1f && payload[1] === 0x8b
  if (compressHdr === 'gzip' || frame.payloadEncoding?.toLowerCase() === 'gzip' || isGzipMagic) {
    try {
      return gunzipSync(payload, { maxOutputLength: MAX_GUNZIP_BYTES })
    } catch {
      return null
    }
  }
  return payload
}

function parseAppCredential(raw: string): { readonly appId: string; readonly appSecret: string } | null {
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return null }
  if (!isRecord(parsed)) return null
  const { appId, appSecret } = parsed
  if (typeof appId !== 'string' || appId === '' || appId.length > 128) return null
  if (typeof appSecret !== 'string' || appSecret === '' || appSecret.length > 512) return null
  return { appId, appSecret }
}

function isAllowedWsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol === 'wss:') return true
    if (parsed.protocol === 'ws:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) return true
    return false
  } catch {
    return false
  }
}

export async function requestFeishuWsEndpoint(input: {
  readonly appId: string
  readonly appSecret: string
  readonly fetchImpl?: InboxPlatformFetch
}): Promise<
  | { readonly ok: true; readonly httpStatus: number; readonly url: string; readonly pingIntervalMs: number; readonly serviceId: number }
  | { readonly ok: false; readonly code: string; readonly httpStatus: number | null; readonly error: string }
> {
  const fetchFn: InboxPlatformFetch = input.fetchImpl ?? ((url, init) => fetch(url, init))
  let body: unknown
  let httpStatus = 200
  try {
    const response = await fetchFn(FEISHU_WS_ENDPOINT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ AppID: input.appId, AppSecret: input.appSecret }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    httpStatus = typeof response.status === 'number' ? response.status : (response.ok ? 200 : 500)
    if (!response.ok) {
      return { ok: false, code: 'feishu-ws-endpoint-http-failed', httpStatus, error: `http-${String(httpStatus)}` }
    }
    body = await response.json()
  } catch {
    return { ok: false, code: 'feishu-ws-endpoint-network-error', httpStatus: null, error: 'network-error' }
  }
  if (!isRecord(body) || body.code !== 0 || !isRecord(body.data) || typeof body.data.URL !== 'string') {
    const apiErr = isRecord(body) && typeof body.code === 'number' ? `feishu-code-${String(body.code)}` : 'invalid-endpoint-payload'
    return { ok: false, code: 'feishu-ws-endpoint-rejected', httpStatus, error: apiErr }
  }
  const url = body.data.URL
  if (!isAllowedWsUrl(url)) return { ok: false, code: 'feishu-ws-url-invalid', httpStatus, error: 'ws-url-invalid' }
  const clientConfig = isRecord(body.data.ClientConfig) ? body.data.ClientConfig : null
  const pingSec = clientConfig !== null && typeof clientConfig.PingInterval === 'number' && clientConfig.PingInterval >= 10
    ? clientConfig.PingInterval
    : DEFAULT_PING_INTERVAL_MS / 1000
  return { ok: true, httpStatus, url, pingIntervalMs: pingSec * 1000, serviceId: extractServiceIdFromWsUrl(url) }
}

function boundText(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function toBytes(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return null
}

function decodePayloadToString(data: unknown): string | null {
  if (typeof data === 'string') return data
  const bytes = toBytes(data)
  return bytes === null ? null : Buffer.from(bytes).toString('utf8')
}

function extractEmbeddedJson(raw: string): unknown | null {
  const trimmed = raw.trim()
  try { return JSON.parse(trimmed) } catch { /* scan binary/legacy-wrapped event frames */ }
  const idx = raw.indexOf('{"')
  const last = raw.lastIndexOf('}')
  if (idx < 0 || last <= idx) return null
  try { return JSON.parse(raw.slice(idx, last + 1)) } catch { return null }
}

function parseInboundEventObject(parsed: unknown): {
  readonly message: InboxInboundMessage
  readonly ackId?: string
} | null {
  if (!isRecord(parsed)) return null
  const header = isRecord(parsed.header) ? parsed.header : null
  const eventType = header?.event_type ?? parsed.type
  if (eventType !== undefined && eventType !== 'im.message.receive_v1') return null

  const event = isRecord(parsed.event) ? parsed.event : parsed
  const msg = isRecord(event.message) ? event.message : null
  if (msg === null) return null
  const messageId = typeof msg.message_id === 'string' && msg.message_id !== '' ? msg.message_id : null
  const msgType = typeof msg.message_type === 'string' && msg.message_type !== '' ? msg.message_type : 'text'
  if (messageId === null) return null

  const sender = isRecord(event.sender) ? event.sender : null
  const senderIds = sender !== null && isRecord(sender.sender_id) ? sender.sender_id : null
  const senderId = (typeof senderIds?.open_id === 'string' && senderIds.open_id !== '' ? senderIds.open_id : null)
    ?? (typeof senderIds?.union_id === 'string' && senderIds.union_id !== '' ? senderIds.union_id : null)
    ?? (typeof senderIds?.user_id === 'string' && senderIds.user_id !== '' ? senderIds.user_id : null)
    ?? (typeof sender?.sender_id === 'string' && sender.sender_id !== '' ? sender.sender_id : null)
    ?? 'feishu-user'

  let text = `[${msgType}]`
  if (msgType === 'text' && typeof msg.content === 'string') {
    try {
      const parsedContent: unknown = JSON.parse(msg.content)
      text = isRecord(parsedContent) && typeof parsedContent.text === 'string' ? parsedContent.text : msg.content
    } catch {
      text = msg.content
    }
  }
  const createMs = typeof msg.create_time === 'string' || typeof msg.create_time === 'number'
    ? Number(msg.create_time)
    : Number.NaN
  const receivedAt = Number.isFinite(createMs) && createMs > 0
    ? new Date(createMs).toISOString()
    : new Date().toISOString()

  const ackId = typeof header?.event_id === 'string' ? header.event_id : undefined
  const message: InboxInboundMessage = {
    externalId: messageId,
    senderName: boundText(senderId, MAX_NAME),
    text: boundText(text, MAX_TEXT),
    receivedAt,
  }
  // Frame parsing is only a claim: the `feishu-user` fallback proves how untrusted this text is.
  // The WebSocket manager stamps the real principal once the frame is read off its authenticated
  // peer, so a parsed-but-unconnected frame can never carry an approved sender.
  rememberImSenderCandidate(message, senderId)
  return {
    message,
    ...(ackId === undefined ? {} : { ackId }),
  }
}

export function parseFeishuWsEventFrame(rawData: unknown): {
  readonly message: InboxInboundMessage
  readonly ackId?: string
  readonly pbAckFrame?: Uint8Array
} | null {
  const bytes = toBytes(rawData)
  if (bytes !== null) {
    const pbFrame = decodeFeishuPbFrame(bytes)
    if (pbFrame !== null) {
      if (pbFrame.method !== FEISHU_PB_METHOD_DATA || pbFrame.payload === undefined) return null
      const unzipped = decompressPayloadIfNeeded(pbFrame.payload, pbFrame)
      if (unzipped === null) return null
      const jsonText = Buffer.from(unzipped).toString('utf8')
      const parsedObj = extractEmbeddedJson(jsonText)
      const eventOut = parseInboundEventObject(parsedObj)
      const pbAckFrame = buildFeishuPbAckFrame(pbFrame)
      return eventOut === null ? null : { ...eventOut, pbAckFrame }
    }
  }
  const rawText = decodePayloadToString(rawData)
  if (rawText === null) return null
  return parseInboundEventObject(extractEmbeddedJson(rawText))
}

export interface FeishuWsManagerDeps {
  readonly channels: () => InboxChannelRead
  readonly resolveCredential: (name: string) => Promise<CredentialResolveOutcome>
  readonly recordPoll: (channelId: string, ok: boolean, error?: string) => void
  readonly recordMessage: (channel: InboxChannelRecord, message: InboxInboundMessage) => boolean
  readonly deliverArrival?: (channel: InboxChannelRecord, arrived: readonly InboxInboundMessage[]) => void
  readonly fetchImpl?: InboxPlatformFetch
  readonly createWebSocket?: (url: string) => FeishuWsClientLike
  readonly syncIntervalMs?: number
}

interface FragmentBucket {
  readonly total: number
  readonly createdAtMs: number
  readonly parts: Map<number, Uint8Array>
}

function isBlobPayload(data: unknown): data is { readonly arrayBuffer: () => Promise<ArrayBuffer> } {
  return typeof data === 'object'
    && data !== null
    && typeof (data as { arrayBuffer?: unknown }).arrayBuffer === 'function'
}

interface ActiveWsEntry {
  readonly channel: InboxChannelRecord
  readonly socket: FeishuWsClientLike | null
  readonly pingTimer: ReturnType<typeof setInterval> | null
  readonly reconnectTimer: ReturnType<typeof setTimeout> | null
  readonly closed: boolean
}

export function createFeishuWsManager(deps: FeishuWsManagerDeps) {
  let running = false
  let syncTimer: ReturnType<typeof setInterval> | null = null
  const connections = new Map<string, ActiveWsEntry>()
  const inFlightConnects = new Map<string, Promise<void>>()
  const failures = new Map<string, number>()

  /** The endpoint URL was exchanged with the app credential at `open.feishu.cn/callback/ws/endpoint`,
   *  so a frame read off this socket has an authenticated Feishu origin. Stamping happens here and
   *  nowhere else in the parse path — that is the whole difference between a claimed sender and a
   *  verified one. */
  const verifyFeishuWsSender = (cur: ActiveWsEntry, message: InboxInboundMessage): void => {
    authenticateImSenderMessage(message, cur.channel.channelId, 'feishu')
  }

  const cleanupChannel = (channelId: string): void => {
    const existing = connections.get(channelId)
    if (existing === undefined) return
    connections.set(channelId, { ...existing, closed: true })
    if (existing.pingTimer !== null) clearInterval(existing.pingTimer)
    if (existing.reconnectTimer !== null) clearTimeout(existing.reconnectTimer)
    try { existing.socket?.close(1000, 'stopped') } catch { /* best-effort socket close */ }
    connections.delete(channelId)
  }

  const connectChannelImpl = async (channel: InboxChannelRecord): Promise<void> => {
    if (!running || connections.has(channel.channelId)) return
    if (channel.credentialsRef === null) {
      deps.recordPoll(channel.channelId, false, 'credentials-missing')
      return
    }
    const resolved = await deps.resolveCredential(channel.credentialsRef)
    if (!running) return
    if (resolved.state !== 'resolved') {
      deps.recordPoll(channel.channelId, false, resolved.code)
      return
    }
    const app = parseAppCredential(resolved.value)
    if (app === null) {
      deps.recordPoll(channel.channelId, false, 'inbox-credential-malformed')
      return
    }
    const endpoint = await requestFeishuWsEndpoint({
      appId: app.appId,
      appSecret: app.appSecret,
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    })
    if (!running) return
    if (!endpoint.ok) {
      const nextFail = (failures.get(channel.channelId) ?? 0) + 1
      failures.set(channel.channelId, nextFail)
      scheduleReconnect(channel, nextFail)
      deps.recordPoll(channel.channelId, false, endpoint.code)
      return
    }
    cleanupChannel(channel.channelId)
    const createWs = deps.createWebSocket ?? ((u: string) => {
      const ws = new globalThis.WebSocket(u)
      ws.binaryType = 'arraybuffer'
      return ws as unknown as FeishuWsClientLike
    })
    const socket = createWs(endpoint.url)
    if ('binaryType' in socket) {
      try { socket.binaryType = 'arraybuffer' } catch { /* custom mock socket */ }
    }
    const fragments = new Map<string, FragmentBucket>()
    const entry: ActiveWsEntry = { channel, socket, pingTimer: null, reconnectTimer: null, closed: false }
    connections.set(channel.channelId, entry)

    const serviceId = endpoint.serviceId
    const pingTimer = setInterval(() => {
      try { socket.send(buildFeishuPbPingFrame(serviceId)) } catch { /* ignore send errors before close */ }
    }, endpoint.pingIntervalMs)
    pingTimer.unref?.()
    connections.set(channel.channelId, { ...entry, pingTimer })

    socket.addEventListener('open', () => {
      const cur = connections.get(channel.channelId)
      if (cur === undefined || cur.closed) return
      failures.set(channel.channelId, 0)
      deps.recordPoll(channel.channelId, true)
    })

    const handleCompletePayload = (cur: ActiveWsEntry, decoded: NonNullable<ReturnType<typeof parseFeishuWsEventFrame>>): void => {
      verifyFeishuWsSender(cur, decoded.message)
      let isNew = false
      try {
        isNew = deps.recordMessage(cur.channel, decoded.message)
      } catch {
        deps.recordPoll(cur.channel.channelId, false, 'feishu-ws-ingest-failed')
        return
      }
      if (isNew) deps.deliverArrival?.(cur.channel, [decoded.message])
      deps.recordPoll(cur.channel.channelId, true)
      if (decoded.pbAckFrame !== undefined) {
        try { socket.send(decoded.pbAckFrame) } catch { /* ignore */ }
      } else if (decoded.ackId !== undefined) {
        try { socket.send(JSON.stringify({ code: 200, headers: { event_id: decoded.ackId } })) } catch { /* ignore */ }
      }
    }

    const processMessageData = (payloadData: unknown, startedMs: number): void => {
      const cur = connections.get(channel.channelId)
      if (cur === undefined || cur.closed) return
      const rawBytes = toBytes(payloadData)
      if (rawBytes !== null) {
        const pbFrame = decodeFeishuPbFrame(rawBytes)
        if (pbFrame !== null) {
          if (pbFrame.method !== FEISHU_PB_METHOD_DATA) return
          const hdrMap = new Map(pbFrame.headers.map((h) => [h.key, h.value]))
          const sum = Number.parseInt(hdrMap.get('sum') ?? '1', 10)
          const seq = Number.parseInt(hdrMap.get('seq') ?? '0', 10)
          const msgKey = hdrMap.get('message_id') ?? ''
          let mergedPayload = pbFrame.payload ?? new Uint8Array(0)

          if (Number.isSafeInteger(sum) && sum > 1 && sum <= MAX_FRAGMENT_PARTS && msgKey !== '' && seq >= 0 && seq < sum) {
            for (const [key, entryBucket] of fragments) {
              if (startedMs - entryBucket.createdAtMs > MULTIPART_TTL_MS) fragments.delete(key)
            }
            let bucket = fragments.get(msgKey)
            if (bucket === undefined || bucket.total !== sum) {
              if (fragments.size >= MAX_FRAGMENT_BUCKETS) {
                const oldest = fragments.keys().next().value
                if (oldest !== undefined) fragments.delete(oldest)
              }
              bucket = { total: sum, createdAtMs: startedMs, parts: new Map() }
              fragments.set(msgKey, bucket)
            }
            bucket.parts.set(seq, mergedPayload)
            try { socket.send(buildFeishuPbAckFrame(pbFrame, Date.now() - startedMs)) } catch { /* ignore */ }
            if (bucket.parts.size < sum) return
            fragments.delete(msgKey)
            const totalBytes = [...bucket.parts.values()].reduce((acc, p) => acc + p.byteLength, 0)
            const joined = new Uint8Array(totalBytes)
            let offset = 0
            for (let i = 0; i < sum; i += 1) {
              const part = bucket.parts.get(i)
              if (part === undefined) return
              joined.set(part, offset)
              offset += part.byteLength
            }
            mergedPayload = joined
          }

          const unzipped = decompressPayloadIfNeeded(mergedPayload, pbFrame)
          if (unzipped === null) return
          const eventOut = parseInboundEventObject(extractEmbeddedJson(Buffer.from(unzipped).toString('utf8')))
          const ackBytes = buildFeishuPbAckFrame(pbFrame, Date.now() - startedMs)
          if (eventOut === null) {
            // Still ACK non-message events so Feishu gateway does not retry indefinitely.
            if (!(Number.isSafeInteger(sum) && sum > 1)) {
              try { socket.send(ackBytes) } catch { /* ignore */ }
            }
            return
          }
          if (Number.isSafeInteger(sum) && sum > 1) {
            // Final fragment already sent its frame ACK above; ingest the reassembled message now.
            verifyFeishuWsSender(cur, eventOut.message)
            try {
              const isNew = deps.recordMessage(cur.channel, eventOut.message)
              if (isNew) deps.deliverArrival?.(cur.channel, [eventOut.message])
              deps.recordPoll(cur.channel.channelId, true)
            } catch {
              deps.recordPoll(cur.channel.channelId, false, 'feishu-ws-ingest-failed')
            }
            return
          }
          handleCompletePayload(cur, { ...eventOut, pbAckFrame: ackBytes })
          return
        }
      }

      const decoded = parseFeishuWsEventFrame(payloadData)
      if (decoded !== null) {
        handleCompletePayload(cur, decoded)
      }
    }

    socket.addEventListener('message', (event) => {
      const cur = connections.get(channel.channelId)
      if (cur === undefined || cur.closed) return
      const startedMs = Date.now()
      if (isBlobPayload(event.data)) {
        void event.data.arrayBuffer().then((buf) => {
          processMessageData(buf, startedMs)
        }).catch(() => undefined)
        return
      }
      processMessageData(event.data, startedMs)
    })

    const onDisconnect = (code: string): void => {
      const cur = connections.get(channel.channelId)
      if (cur === undefined || cur.closed) return
      cleanupChannel(channel.channelId)
      if (!running) return
      const nextFail = (failures.get(channel.channelId) ?? 0) + 1
      failures.set(channel.channelId, nextFail)
      scheduleReconnect(channel, nextFail)
      deps.recordPoll(channel.channelId, false, code)
    }
    socket.addEventListener('error', () => { onDisconnect('feishu-ws-connection-error') })
    socket.addEventListener('close', () => { onDisconnect('feishu-ws-closed') })
  }

  const connectChannel = (channel: InboxChannelRecord): Promise<void> => {
    if (!running || connections.has(channel.channelId)) return Promise.resolve()
    const existing = inFlightConnects.get(channel.channelId)
    if (existing !== undefined) return existing
    const task = connectChannelImpl(channel).finally(() => {
      inFlightConnects.delete(channel.channelId)
    })
    inFlightConnects.set(channel.channelId, task)
    return task
  }

  const scheduleReconnect = (channel: InboxChannelRecord, failCount: number): void => {
    if (!running || connections.has(channel.channelId)) return
    const delayMs = Math.min(2_000 * 2 ** Math.min(failCount, 5), MAX_RECONNECT_MS)
    const timer = setTimeout(() => {
      connections.delete(channel.channelId)
      void sync()
    }, delayMs)
    timer.unref?.()
    connections.set(channel.channelId, {
      channel, socket: null, pingTimer: null, reconnectTimer: timer, closed: false,
    })
  }

  const sync = async (): Promise<void> => {
    if (!running) return
    const snap = deps.channels()
    if (snap.state !== 'read') return
    const desired = snap.channels.filter((ch) =>
      ch.type === 'feishu' && ch.source === 'platform' && ch.wakePolicy.mode === 'websocket' && ch.status !== 'paused')
    const desiredIds = new Set(desired.map((c) => c.channelId))
    for (const id of [...connections.keys()]) {
      if (!desiredIds.has(id)) cleanupChannel(id)
    }
    for (const channel of desired) {
      if (!connections.has(channel.channelId)) {
        await connectChannel(channel)
      }
    }
  }

  return {
    start() {
      if (running) return
      running = true
      syncTimer = setInterval(() => { void sync() }, deps.syncIntervalMs ?? DEFAULT_SYNC_INTERVAL_MS)
      syncTimer.unref?.()
      void sync()
    },
    stop() {
      if (!running) return
      running = false
      inFlightConnects.clear()
      if (syncTimer !== null) clearInterval(syncTimer)
      syncTimer = null
      for (const id of [...connections.keys()]) cleanupChannel(id)
    },
    sync,
    activeChannelIds: (): readonly string[] =>
      [...connections.entries()].filter(([, e]) => e.socket !== null && !e.closed).map(([id]) => id),
  }
}
