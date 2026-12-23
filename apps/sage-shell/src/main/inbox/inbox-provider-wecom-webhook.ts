/**
 * E2E-04 / A04(c): Loopback WeCom (企业微信) callback webhook verifier, parser & HTTP receiver.
 *
 * Security invariants:
 * - Binds strictly to 127.0.0.1 (public ingress relies on user-owned tunnel/reverse proxy).
 * - Constant-time SHA-1 & optional HMAC-SHA256 verification before payload parsing.
 * - Zero XML entity expansion: rejects DOCTYPE/ENTITY declarations and bounds body size to 256 KiB.
 * - Aligns parsed output cleanly with `InboxInboundMessage` and deduplicates repeated deliveries.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'

import { isRecord } from '../../base/record.js'
import { authenticateImSenderMessage, rememberImSenderCandidate } from './im-sender-evidence.js'
import type { InboxInboundMessage } from './inbox-poller.js'

const MAX_BODY_BYTES = 256 * 1024
const MAX_SEEN_IDS = 4096
const MAX_NAME = 120
const MAX_TEXT = 2000
const SAFE_EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,255}$/u

export interface WecomSignatureParams {
  readonly token: string
  readonly timestamp: string
  readonly nonce: string
  readonly signature: string
  readonly encrypt?: string
  readonly nowMs?: number
}

export interface WecomChannelBinding {
  readonly channelId: string
  readonly verifyKey: string
  readonly hmacSecret?: string
}

export interface WecomWebhookReceiverDeps {
  readonly port?: number
  readonly now?: () => number
  readonly resolveChannel: (channelId: string) => WecomChannelBinding | null | Promise<WecomChannelBinding | null>
  readonly onMessage: (channelId: string, message: InboxInboundMessage) => Promise<void> | void
}

const DINGTALK_TS_WINDOW_MS = 3_600_000
const WECOM_TS_WINDOW_MS = 3_600_000

export function verifyWecomTimestamp(timestamp: string, nowMs: number): boolean {
  if (!Number.isFinite(nowMs) || !/^\d{10,13}$/u.test(timestamp)) return false
  const value = Number(timestamp)
  if (!Number.isFinite(value)) return false
  const tsMs = value < 10_000_000_000 ? value * 1000 : value
  return Math.abs(nowMs - tsMs) <= WECOM_TS_WINDOW_MS
}

export function verifyDingtalkSignature(params: {
  readonly secret: string
  readonly timestamp: string
  readonly sign: string
  readonly nowMs?: number
}): boolean {
  const { secret, timestamp, sign } = params
  if (secret === '' || timestamp === '' || sign === '' || !/^\d{10,15}$/u.test(timestamp.trim())) return false
  const tsNum = Number(timestamp.trim())
  const nowMs = params.nowMs ?? Date.now()
  if (!Number.isFinite(tsNum) || Math.abs(nowMs - tsNum) > DINGTALK_TS_WINDOW_MS) return false
  const digest = createHmac('sha256', secret).update(`${timestamp.trim()}\n${secret}`, 'utf8').digest('base64')
  return safeEqualUtf8(sign.trim(), digest)
}

export function parseDingtalkCallbackPayload(raw: string): InboxInboundMessage | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.trim())
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const textObj = isRecord(parsed.text) ? parsed.text : null
  const content = textObj?.content ?? parsed.text ?? parsed.content
  const message = normalizeInbound({
    externalId: parsed.msgId ?? parsed.externalId ?? parsed.msgid,
    senderName: parsed.senderNick ?? parsed.senderStaffId ?? parsed.senderId ?? parsed.senderName,
    text: content,
    receivedAt: parsed.createAt ?? parsed.receivedAt ?? parsed.timestamp,
  })
  // `senderNick` is display text anyone can rename, so it is never a principal. Only the
  // org-assigned staff/user id is remembered as a candidate sender.
  if (message !== null) {
    rememberImSenderCandidate(message, parsed.senderStaffId ?? parsed.senderId ?? null)
  }
  return message
}

function safeEqualUtf8(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

export function verifyWecomSignature(params: WecomSignatureParams): boolean {
  const { token, timestamp, nonce, signature, encrypt } = params
  if (token === '' || timestamp === '' || nonce === '' || !/^[a-fA-F0-9]{40}$/u.test(signature.trim())) {
    return false
  }
  if (!verifyWecomTimestamp(timestamp, params.nowMs ?? Date.now())) return false
  const items = encrypt !== undefined && encrypt !== '' ? [token, timestamp, nonce, encrypt] : [token, timestamp, nonce]
  const digest = createHash('sha1').update(items.sort().join(''), 'utf8').digest('hex')
  return safeEqualUtf8(signature.trim().toLowerCase(), digest)
}

export function verifyWecomHmacSignature(header: string | undefined, secret: string, body: Buffer): boolean {
  if (header === undefined || secret === '' || !header.startsWith('sha256=')) return false
  const digest = createHmac('sha256', secret).update(body).digest('hex')
  return safeEqualUtf8(header.slice('sha256='.length).trim().toLowerCase(), digest)
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

function readXmlTag(xml: string, tagName: string): string | null {
  const cdataRe = new RegExp(`<${tagName}>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tagName}>`, 'u')
  const cdataMatch = cdataRe.exec(xml)
  if (cdataMatch?.[1] !== undefined) return cdataMatch[1]
  const plainRe = new RegExp(`<${tagName}>([^<]*)</${tagName}>`, 'u')
  const plainMatch = plainRe.exec(xml)
  if (plainMatch?.[1] !== undefined) return decodeXmlEntities(plainMatch[1].trim())
  return null
}

function normalizeTimestampIso(rawTime: unknown): string | undefined {
  if (typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime > 0) {
    const ms = rawTime < 10_000_000_000 ? rawTime * 1000 : rawTime
    return new Date(ms).toISOString()
  }
  if (typeof rawTime === 'string' && rawTime.trim() !== '') {
    const trimmed = rawTime.trim()
    if (/^\d+$/u.test(trimmed)) {
      const sec = Number(trimmed)
      if (Number.isFinite(sec) && sec > 0) {
        return new Date(sec < 10_000_000_000 ? sec * 1000 : sec).toISOString()
      }
    }
    if (!Number.isNaN(Date.parse(trimmed))) return new Date(trimmed).toISOString()
  }
  return undefined
}

function normalizeInbound(fields: {
  readonly externalId: unknown
  readonly senderName: unknown
  readonly text: unknown
  readonly receivedAt?: unknown
}): InboxInboundMessage | null {
  if (typeof fields.externalId !== 'string' || !SAFE_EXTERNAL_ID.test(fields.externalId.trim())) return null
  if (typeof fields.senderName !== 'string') return null
  const senderName = fields.senderName.trim()
  if (senderName === '' || senderName.length > MAX_NAME) return null
  if (typeof fields.text !== 'string') return null
  const text = fields.text.slice(0, MAX_TEXT)
  const iso = normalizeTimestampIso(fields.receivedAt)
  return {
    externalId: fields.externalId.trim(),
    senderName,
    text,
    ...(iso === undefined ? {} : { receivedAt: iso }),
  }
}

export function parseWecomCallbackPayload(raw: string): InboxInboundMessage | null {
  const trimmed = raw.trim()
  if (trimmed === '' || /<!(?:DOCTYPE|ENTITY)/iu.test(trimmed)) return null

  if (trimmed.startsWith('<')) {
    const sender = readXmlTag(trimmed, 'FromUserName')
    const content = readXmlTag(trimmed, 'Content') ?? readXmlTag(trimmed, 'EventKey') ?? ''
    const createTime = readXmlTag(trimmed, 'CreateTime')
    const msgId = readXmlTag(trimmed, 'MsgId')
      ?? (sender !== null && createTime !== null ? `${sender}:${createTime}` : null)
    const message = normalizeInbound({
      externalId: msgId,
      senderName: sender,
      text: content,
      receivedAt: createTime ?? undefined,
    })
    // WeCom's `FromUserName` is the directory account id, so the display name and the
    // principal coincide here.
    if (message !== null) rememberImSenderCandidate(message, sender)
    return message
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const message = normalizeInbound({
    externalId: parsed.externalId ?? parsed.msgId ?? parsed.MsgId,
    senderName: parsed.senderName ?? parsed.fromUser ?? parsed.FromUserName,
    text: parsed.text ?? parsed.content ?? parsed.Content,
    receivedAt: parsed.receivedAt ?? parsed.timestamp ?? parsed.CreateTime,
  })
  if (message !== null) {
    rememberImSenderCandidate(message, parsed.fromUser ?? parsed.FromUserName ?? parsed.senderName ?? null)
  }
  return message
}

async function readBoundedBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of req) {
      const buf = chunk as Buffer
      size += buf.length
      if (size > MAX_BODY_BYTES) {
        req.destroy()
        return null
      }
      chunks.push(buf)
    }
  } catch {
    return null
  }
  return Buffer.concat(chunks)
}

function respond(res: ServerResponse, code: number, body: string): void {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

export interface WecomWebhookDeliveryReceipt {
  readonly channelId: string | null
  readonly kind: 'wecom' | 'dingtalk' | 'unknown'
  readonly ok: boolean
  readonly httpStatus: number
  readonly error: string | null
  readonly externalId: string | null
}

const MAX_RECEIPTS = 128

export function createWecomWebhookReceiver(deps: WecomWebhookReceiverDeps) {
  let server: Server | null = null
  let boundPort: number | null = null
  const seenKeys = new Set<string>()
  const recentReceipts: WecomWebhookDeliveryReceipt[] = []

  const recordReceipt = (receipt: WecomWebhookDeliveryReceipt): void => {
    if (recentReceipts.length >= MAX_RECEIPTS) recentReceipts.shift()
    recentReceipts.push(receipt)
  }

  const markSeen = (key: string): boolean => {
    if (seenKeys.has(key)) return false
    if (seenKeys.size >= MAX_SEEN_IDS) {
      const first = seenKeys.values().next().value
      if (first !== undefined) seenKeys.delete(first)
    }
    seenKeys.add(key)
    return true
  }

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const match = /^\/(wecom|dingtalk)\/([A-Za-z0-9_-]{1,64})$/u.exec(url.pathname)
    if (match === null) {
      recordReceipt({ channelId: null, kind: 'unknown', ok: false, httpStatus: 404, error: 'unknown-channel', externalId: null })
      respond(res, 404, 'unknown-channel')
      return
    }
    const kind = match[1] as 'wecom' | 'dingtalk'
    const requestedChannelId = match[2]!
    let channel: WecomChannelBinding | null = null
    try {
      channel = await deps.resolveChannel(requestedChannelId)
    } catch {
      recordReceipt({ channelId: requestedChannelId, kind, ok: false, httpStatus: 500, error: 'channel-resolve-failed', externalId: null })
      respond(res, 500, 'channel-resolve-failed')
      return
    }
    if (channel === null) {
      recordReceipt({ channelId: requestedChannelId, kind, ok: false, httpStatus: 404, error: 'unknown-channel', externalId: null })
      respond(res, 404, 'unknown-channel')
      return
    }

    if (kind === 'dingtalk') {
      if (req.method !== 'POST') {
        recordReceipt({ channelId: channel.channelId, kind, ok: false, httpStatus: 405, error: 'method-not-allowed', externalId: null })
        respond(res, 405, 'method-not-allowed')
        return
      }
      const body = await readBoundedBody(req)
      if (body === null) {
        recordReceipt({ channelId: channel.channelId, kind, ok: false, httpStatus: 413, error: 'body-invalid-or-too-large', externalId: null })
        respond(res, 413, 'body-invalid-or-too-large')
        return
      }
      const tsHeader = Array.isArray(req.headers.timestamp) ? req.headers.timestamp[0] : req.headers.timestamp
      const signHeader = Array.isArray(req.headers.sign) ? req.headers.sign[0] : req.headers.sign
      const hmacHeaderRaw = req.headers['x-dingtalk-signature-256']
      const hmacHeader = Array.isArray(hmacHeaderRaw) ? hmacHeaderRaw[0] : hmacHeaderRaw
      const dtOk = verifyDingtalkSignature({
        secret: channel.verifyKey,
        timestamp: tsHeader ?? '',
        sign: signHeader ?? '',
        ...(deps.now === undefined ? {} : { nowMs: deps.now() }),
      })
      const hmacOk = (channel.hmacSecret ?? channel.verifyKey) !== ''
        && verifyWecomHmacSignature(hmacHeader, channel.hmacSecret ?? channel.verifyKey, body)
      if (!dtOk && !hmacOk) {
        recordReceipt({ channelId: channel.channelId, kind, ok: false, httpStatus: 401, error: 'bad-signature', externalId: null })
        respond(res, 401, 'bad-signature')
        return
      }
      const msg = parseDingtalkCallbackPayload(body.toString('utf8'))
      if (msg === null) {
        recordReceipt({ channelId: channel.channelId, kind, ok: false, httpStatus: 400, error: 'invalid-dingtalk-payload', externalId: null })
        respond(res, 400, 'invalid-dingtalk-payload')
        return
      }
      const dedupKey = `${channel.channelId}:${msg.externalId}`
      if (markSeen(dedupKey)) {
        // A passing signature is the proof of origin for this body — stamp the sender here, not
        // in the parser, so an unsigned POST can never reach a remote command.
        authenticateImSenderMessage(msg, channel.channelId, 'dingtalk')
        try {
          await deps.onMessage(channel.channelId, msg)
        } catch {
          seenKeys.delete(dedupKey)
          recordReceipt({ channelId: channel.channelId, kind, ok: false, httpStatus: 500, error: 'delivery-handler-failed', externalId: msg.externalId })
          respond(res, 500, 'delivery-handler-failed')
          return
        }
      }
      recordReceipt({ channelId: channel.channelId, kind, ok: true, httpStatus: 200, error: null, externalId: msg.externalId })
      respond(res, 200, 'success')
      return
    }

    const sigParam = url.searchParams.get('msg_signature') ?? url.searchParams.get('signature') ?? ''
    const timestamp = url.searchParams.get('timestamp') ?? ''
    const nonce = url.searchParams.get('nonce') ?? ''

    if (req.method === 'GET') {
      const echostr = url.searchParams.get('echostr') ?? ''
      if (echostr === '' || !verifyWecomSignature({
        token: channel.verifyKey,
        timestamp,
        nonce,
        signature: sigParam,
        encrypt: echostr,
        nowMs: deps.now?.() ?? Date.now(),
      })) {
        recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 401, error: 'bad-signature', externalId: null })
        respond(res, 401, 'bad-signature')
        return
      }
      recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: true, httpStatus: 200, error: null, externalId: null })
      respond(res, 200, echostr)
      return
    }

    if (req.method !== 'POST') {
      recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 405, error: 'method-not-allowed', externalId: null })
      respond(res, 405, 'method-not-allowed')
      return
    }

    const body = await readBoundedBody(req)
    if (body === null) {
      recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 413, error: 'body-invalid-or-too-large', externalId: null })
      respond(res, 413, 'body-invalid-or-too-large')
      return
    }

    const hmacHeaderRaw = req.headers['x-wecom-signature-256']
    const hmacHeader = Array.isArray(hmacHeaderRaw) ? hmacHeaderRaw[0] : hmacHeaderRaw
    const hmacOk = channel.hmacSecret !== undefined
      && verifyWecomHmacSignature(hmacHeader, channel.hmacSecret, body)
    const sha1Ok = verifyWecomSignature({
      token: channel.verifyKey,
      timestamp,
      nonce,
      signature: sigParam,
      nowMs: deps.now?.() ?? Date.now(),
    })

    if (!sha1Ok && !hmacOk) {
      recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 401, error: 'bad-signature', externalId: null })
      respond(res, 401, 'bad-signature')
      return
    }

    const msg = parseWecomCallbackPayload(body.toString('utf8'))
    if (msg === null) {
      recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 400, error: 'invalid-wecom-payload', externalId: null })
      respond(res, 400, 'invalid-wecom-payload')
      return
    }

    const dedupKey = `${channel.channelId}:${msg.externalId}`
    if (markSeen(dedupKey)) {
      // Same rule as DingTalk: only a body that verified against the channel token/HMAC carries
      // a verified sender.
      authenticateImSenderMessage(msg, channel.channelId, 'wecom')
      try {
        await deps.onMessage(channel.channelId, msg)
      } catch {
        seenKeys.delete(dedupKey)
        recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: false, httpStatus: 500, error: 'delivery-handler-failed', externalId: msg.externalId })
        respond(res, 500, 'delivery-handler-failed')
        return
      }
    }
    recordReceipt({ channelId: channel.channelId, kind: 'wecom', ok: true, httpStatus: 200, error: null, externalId: msg.externalId })
    respond(res, 200, 'success')
  }

  return {
    async start(): Promise<number> {
      if (server !== null && boundPort !== null) return boundPort
      const targetPort = deps.port ?? 0
      return new Promise((resolve, reject) => {
        const srv = createServer((req, res) => { void handleRequest(req, res) })
        srv.once('error', reject)
        srv.listen(targetPort, '127.0.0.1', () => {
          const addr = srv.address()
          if (addr === null || typeof addr === 'string') {
            srv.close()
            reject(new Error('wecom-receiver-bind-failed'))
            return
          }
          server = srv
          boundPort = addr.port
          srv.unref()
          resolve(addr.port)
        })
      })
    },
    async stop(): Promise<void> {
      const current = server
      server = null
      boundPort = null
      if (current !== null) {
        await new Promise<void>((resolve) => { current.close(() => resolve()) })
      }
    },
    port: () => boundPort,
    receipts: (): readonly WecomWebhookDeliveryReceipt[] => [...recentReceipts],
  }
}
