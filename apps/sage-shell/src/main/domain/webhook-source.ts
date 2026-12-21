/**
 * T15b / Wave B: the webhook Source — external HTTP deliveries become domain
 * Triggers through the same Source→Trigger→Ticket path as fs-watch, schedule,
 * and automation.
 *
 * Why main-side instead of the upstream packages: `dsh-webhook-github` injects
 * `webServer`, which Sage's composition deliberately disables (Sage renders its
 * own surfaces — shell.cordis.patch.yml), and `webhookRuntime` rules create
 * Sessions directly, bypassing the human-confirm Ticket gate that untrusted
 * external input must pass. The ingress therefore lives in Electron main at the
 * same trust boundary as the domain engine: opt-in (zero declared sources = no
 * listener), loopback-only, HMAC-verified, fire-and-forget.
 *
 * Dedup is the engine's processedKeys: GitHub's `X-GitHub-Delivery` GUID is the
 * Source event identity, so provider retries and replays collapse to one
 * Trigger across restarts — no separate position file is needed.
 *
 * Sources are declared in `domain/webhook-sources.json`
 * (`sage.domain.webhook.v1`): per-source `{sourceId, kind:'github', secret,
 * workspaceRoot, expertRef, matterRef?, prompt?}` plus an optional top-level
 * `port` (default 48123, bound to 127.0.0.1 only). Reaching GitHub deliveries
 * from the public internet still needs a tunnel (smee/ngrok/classroom proxy) —
 * that is the user's deployment concern, not this Source's.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'

import type { DomainTrigger } from './types.js'
import { expandAdoptablePath, nullableString } from './declaration-fields.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

const SOURCES_VERSION = 'sage.domain.webhook.v1'
const MAX_FILE_BYTES = 256 * 1024
const MAX_BODY_BYTES = 1024 * 1024
const DEFAULT_PORT = 48123
const MAX_SOURCES = 32

export interface DomainWebhookSource {
  readonly sourceId: string
  readonly kind: 'github'
  readonly secret: string
  readonly workspaceRoot: string | null
  readonly expertRef: string | null
  readonly matterRef: string | null
  /** Optional instruction prefix prepended to every Trigger this source mints. */
  readonly prompt: string | null
  /** E2E-04: absent means enabled; explicit `false` disables ingress without deleting the row. */
  readonly enabled?: boolean
  readonly autoDispatch?: boolean
}

export interface DomainWebhookStatusEntry {
  readonly sourceId: string
  readonly armed: boolean
  readonly reason: string | null
}

export interface DomainWebhookSourceHandle {
  readonly start: () => void
  readonly stop: () => void
  readonly reload: () => void
  readonly status: () => readonly DomainWebhookStatusEntry[]
  /** The bound port once listening — `null` before start / after stop, and when
   *  no sources are declared (no listener exists to report). */
  readonly port: () => number | null
}

export interface DomainWebhookSourceDeps {
  readonly sourcesFile: string
  readonly ingest: (trigger: DomainTrigger) => void
  readonly now: () => string
  readonly port?: number
}

const bounded = (value: unknown, max = 512): value is string =>
  typeof value === 'string' && value !== '' && value.length <= max

type WebhookSourcesDocumentRead =
  | { readonly state: 'absent' }
  | { readonly state: 'unreadable' }
  | { readonly state: 'read'; readonly port: number; readonly sources: readonly DomainWebhookSource[] }

function parseWebhookSourceEntry(entry: unknown): DomainWebhookSource | null {
  if (!isRecord(entry)) return null
  const { sourceId, kind, secret, workspaceRoot, expertRef, matterRef, prompt, enabled, autoDispatch } = entry
  if (!bounded(sourceId, 64) || !/^[a-z0-9][a-z0-9-]*$/u.test(sourceId)) return null
  if (kind !== 'github') return null
  if (!bounded(secret, 256)) return null
  const root = workspaceRoot ?? null
  const expert = expertRef ?? null
  const ref = matterRef ?? null
  const prefix = prompt ?? null
  if (!nullableString(root, 4096) || !nullableString(expert, 256) || !nullableString(ref, 256) || !nullableString(prefix, 4000)) return null
  const expandedRoot = root === null ? null : expandAdoptablePath(root)
  if (root !== null && expandedRoot === null) return null
  if (enabled !== undefined && typeof enabled !== 'boolean') return null
  if (autoDispatch !== undefined && typeof autoDispatch !== 'boolean') return null
  return {
    sourceId,
    kind: 'github',
    secret,
    workspaceRoot: expandedRoot,
    expertRef: expert,
    matterRef: ref,
    prompt: prefix,
    ...(typeof enabled === 'boolean' ? { enabled } : {}),
    ...(typeof autoDispatch === 'boolean' ? { autoDispatch } : {}),
  }
}

function readWebhookSourcesDocument(sourcesFile: string): WebhookSourcesDocumentRead {
  let value: unknown
  try {
    if (!existsSync(sourcesFile)) return { state: 'absent' }
    if (statSync(sourcesFile).size > MAX_FILE_BYTES) return { state: 'unreadable' }
    value = JSON.parse(readFileSync(sourcesFile, 'utf8'))
  } catch {
    return { state: 'unreadable' }
  }
  if (!isRecord(value) || value.version !== SOURCES_VERSION || !Array.isArray(value.sources)) return { state: 'unreadable' }
  if (value.sources.length > MAX_SOURCES) return { state: 'unreadable' }
  const port = typeof value.port === 'number' && Number.isInteger(value.port) && value.port > 0 && value.port <= 65535
    ? value.port
    : DEFAULT_PORT
  const sources: DomainWebhookSource[] = []
  const seen = new Set<string>()
  for (const entry of value.sources) {
    const parsed = parseWebhookSourceEntry(entry)
    if (parsed === null || seen.has(parsed.sourceId)) return { state: 'unreadable' }
    seen.add(parsed.sourceId)
    sources.push(parsed)
  }
  return { state: 'read', port, sources }
}

/** Same discipline as the other Source declaration files: plain JSON, device-
 *  local. Invalid document = zero sources = no listener. */
export function loadDomainWebhookSources(sourcesFile: string): { readonly port: number; readonly sources: readonly DomainWebhookSource[] } {
  const doc = readWebhookSourcesDocument(sourcesFile)
  return doc.state === 'read'
    ? { port: doc.port, sources: doc.sources }
    : { port: DEFAULT_PORT, sources: [] }
}

function writeWebhookSourcesDocument(sourcesFile: string, port: number, sources: readonly DomainWebhookSource[]): boolean {
  return writeAtomicJson0600(sourcesFile, { version: SOURCES_VERSION, port, sources }).ok
}

export function upsertDomainWebhookSource(sourcesFile: string, source: DomainWebhookSource, port?: number): boolean {
  const parsed = parseWebhookSourceEntry(source)
  if (parsed === null) return false
  const doc = readWebhookSourcesDocument(sourcesFile)
  if (doc.state === 'unreadable') return false
  const existing = doc.state === 'read' ? doc.sources : []
  if (!existing.some((item) => item.sourceId === parsed.sourceId) && existing.length >= MAX_SOURCES) return false
  const effectivePort = port !== undefined && Number.isInteger(port) && port > 0 && port <= 65535
    ? port
    : (doc.state === 'read' ? doc.port : DEFAULT_PORT)
  const merged = [...existing.filter((item) => item.sourceId !== parsed.sourceId), parsed]
  return writeWebhookSourcesDocument(sourcesFile, effectivePort, merged)
}

export function toggleDomainWebhookSource(sourcesFile: string, sourceId: string, enabled: boolean): boolean {
  const doc = readWebhookSourcesDocument(sourcesFile)
  if (doc.state !== 'read') return false
  if (!doc.sources.some((item) => item.sourceId === sourceId)) return false
  const next = doc.sources.map((item) => (item.sourceId === sourceId ? { ...item, enabled } : item))
  return writeWebhookSourcesDocument(sourcesFile, doc.port, next)
}

export function removeDomainWebhookSource(sourcesFile: string, sourceId: string): boolean {
  const doc = readWebhookSourcesDocument(sourcesFile)
  if (doc.state === 'unreadable') return false
  if (doc.state !== 'read' || !doc.sources.some((item) => item.sourceId === sourceId)) return true
  return writeWebhookSourcesDocument(sourcesFile, doc.port, doc.sources.filter((item) => item.sourceId !== sourceId))
}

/** `sha256=<hex>` over the RAW body — comparing decoded bytes, never the hex
 *  text, so length differences cannot leak through timingSafeEqual's throw. */
function signatureValid(header: string | undefined, secret: string, body: Buffer): boolean {
  if (header === undefined || !header.startsWith('sha256=')) return false
  const offered = Buffer.from(header.slice('sha256='.length), 'utf8')
  const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('hex'), 'utf8')
  return offered.length === expected.length && timingSafeEqual(offered, expected)
}

function repositoryLabel(payload: unknown): string | null {
  if (!isRecord(payload) || !isRecord(payload.repository)) return null
  const fullName = payload.repository.full_name
  return typeof fullName === 'string' && fullName.length <= 300 ? fullName : null
}

export function createDomainWebhookSource(deps: DomainWebhookSourceDeps): DomainWebhookSourceHandle {
  let loaded = loadDomainWebhookSources(deps.sourcesFile)
  let byId = new Map(loaded.sources.filter((s) => s.enabled !== false).map((source) => [source.sourceId, source]))
  let server: Server | undefined
  let boundPort: number | null = null
  let listenFailure: string | null = null

  const refreshConfig = (): void => {
    loaded = loadDomainWebhookSources(deps.sourcesFile)
    byId = new Map(loaded.sources.filter((s) => s.enabled !== false).map((source) => [source.sourceId, source]))
  }

  const status = (): readonly DomainWebhookStatusEntry[] => {
    if (loaded.sources.length === 0) return []
    return loaded.sources.map((source) => {
      if (source.enabled === false) {
        return { sourceId: source.sourceId, armed: false, reason: 'webhook-disabled' }
      }
      if (server === undefined) {
        return { sourceId: source.sourceId, armed: false, reason: listenFailure ?? 'webhook-not-started' }
      }
      return { sourceId: source.sourceId, armed: true, reason: null }
    })
  }

  const handle = async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): Promise<void> => {
    const send = (code: number, body: string): void => {
      res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(body)
    }
    if (req.method !== 'POST') { send(405, 'method-not-allowed'); return }
    const match = /^\/([a-z0-9][a-z0-9-]{0,63})$/u.exec(new URL(req.url ?? '/', 'http://127.0.0.1').pathname)
    const source = match === null ? undefined : byId.get(match[1]!)
    if (source === undefined) { send(404, 'unknown-source'); return }

    const chunks: Buffer[] = []
    let size = 0
    try {
      for await (const chunk of req) {
        size += (chunk as Buffer).length
        if (size > MAX_BODY_BYTES) { send(413, 'body-too-large'); req.destroy(); return }
        chunks.push(chunk as Buffer)
      }
    } catch {
      send(400, 'body-unreadable')
      return
    }
    const body = Buffer.concat(chunks)
    const signature = req.headers['x-hub-signature-256']
    const header = Array.isArray(signature) ? signature[0] : signature
    if (!signatureValid(header, source.secret, body)) { send(401, 'bad-signature'); return }

    let payload: unknown
    try {
      payload = JSON.parse(body.toString('utf8'))
    } catch {
      send(400, 'body-not-json')
      return
    }
    const eventName = req.headers['x-github-event']
    const event = typeof eventName === 'string' && eventName.length <= 100 ? eventName : 'unknown'
    const deliveryId = req.headers['x-github-delivery']
    const delivery = typeof deliveryId === 'string' && /^[a-zA-Z0-9-]{1,128}$/u.test(deliveryId) ? deliveryId : null
    if (delivery === null) { send(400, 'missing-delivery-id'); return }

    const repo = repositoryLabel(payload)
    const occurredAt = deps.now()
    deps.ingest({
      sourceId: `webhook:${source.sourceId}`,
      sourceEventId: `delivery:${delivery}`,
      threadKey: `webhook:${source.sourceId}:${event}`,
      occurredAt,
      summary: `Webhook ${event}${repo === null ? '' : ` · ${repo}`}`,
      instruction: `${source.prompt === null ? '' : `${source.prompt}\n\n`}处理 ${source.sourceId} 的 GitHub ${event} 事件${repo === null ? '' : `（${repo}）`}。\n\n事件负载：\n${body.toString('utf8').slice(0, 4000)}`,
      scope: {
        kind: 'webhook',
        sourceId: source.sourceId,
        eventName: event,
        matterRef: source.matterRef,
        workspaceRoot: source.workspaceRoot,
        expertRef: source.expertRef,
      },
      ...(source.autoDispatch === true ? { autoDispatch: true } : {}),
      payload: { webhookSource: source.sourceId, eventName: event, deliveryId: delivery },
    })
    send(202, 'accepted')
  }

  const start = (): void => {
    refreshConfig()
    if (byId.size === 0 || server !== undefined) return
    const declared = deps.port ?? loaded.port
    const srv = createServer((req, res) => { void handle(req, res) })
    server = srv
    srv.on('error', () => {
      listenFailure = 'webhook-bind-failed'
      try { srv.close() } catch {}
      if (server === srv) {
        server = undefined
        boundPort = null
      }
    })
    srv.listen(declared, '127.0.0.1', () => {
      boundPort = (srv.address() as { port: number } | null)?.port ?? declared
    })
  }

  const stop = (): void => {
    const current = server
    server = undefined
    boundPort = null
    current?.close()
  }

  return {
    start,
    stop,
    reload() {
      stop()
      listenFailure = null
      start()
    },
    status,
    port: () => boundPort,
  }
}
