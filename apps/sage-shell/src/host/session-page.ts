import { createHmac, timingSafeEqual } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { isRecord } from '../base/record.js'

const DEFAULT_MAX_MESSAGES = 50
const MAX_MAX_MESSAGES = 500
const SOURCE_REF = /^[A-Za-z0-9_-]{43}$/u
const HEADER_KEYS = new Set([
  'version',
  'id',
  'createdAt',
  'cwd',
  'parentSession',
  'isSeeded',
  'origin',
  'delegationDepth',
  'agentPreset',
])

/** The pinned logical header (SESSION_FORMAT_VERSION = 4). `cwd` is optional in the base's own
 *  contract, so absence is a valid identity fact here; a present cwd must still be absolute. */
const SESSION_FORMAT_VERSION = 4

interface SessionHeaderLike {
  readonly version: number
  readonly id: string
  readonly createdAt: number
  readonly cwd?: string
  readonly parentSession?: string
  readonly isSeeded: boolean
  readonly origin?: 'subagent'
  readonly delegationDepth?: number
  readonly agentPreset?: string
}

interface SessionEventLike extends Record<string, unknown> {
  readonly seq: number
  readonly type: string
  readonly surfaceOp?: unknown
  readonly sourceEventSeqs?: unknown
}

interface SessionObservationLike {
  readonly source: 'live' | 'prepared'
  readonly header: SessionHeaderLike
  readonly inheritedEventCount: number
  readonly events: readonly SessionEventLike[]
  readonly cursor: number
  readonly retain: () => unknown
  readonly [Symbol.dispose]: () => void
}

export interface SessionQueryProviderLike {
  observeSession(
    sessionId: string,
    options: { readonly signal: AbortSignal; readonly projectionMode: 'none' },
  ): Promise<unknown>
}

export interface SessionPageSourceRequest {
  readonly sessionId: string
  readonly throughSeq?: number
  readonly beforeSeq?: number
  readonly maxMessages?: number
  readonly expectedSourceRef?: string
}

export type SessionPageSourceOutcome =
  | {
      readonly ok: true
      readonly result: {
        readonly records: readonly { readonly type: 'event'; readonly event: SessionEventLike }[]
        readonly hasMore: boolean
        readonly resolvedThroughSeq: number
        readonly sourceRef: string
      }
    }
  | { readonly ok: false; readonly code: string }

interface ValidatedRequest {
  readonly sessionId: string
  readonly throughSeq: number | undefined
  readonly beforeSeq: number | undefined
  readonly maxMessages: number
  readonly expectedSourceRef: string | undefined
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0)
}

function optionalRef(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value !== '' && value === value.trim()
    && value.length <= 256 && !value.includes('\u0000'))
}

function readRequest(value: SessionPageSourceRequest): ValidatedRequest | undefined {
  if (!optionalRef(value.sessionId) || value.sessionId === '') return undefined
  const throughSeq = value.throughSeq
  if (throughSeq !== undefined && (typeof throughSeq !== 'number' || !Number.isSafeInteger(throughSeq)
    || throughSeq < -1 || Object.is(throughSeq, -0))) return undefined
  if (value.beforeSeq !== undefined && !isNonNegativeInteger(value.beforeSeq)) return undefined
  const maxMessages = value.maxMessages ?? DEFAULT_MAX_MESSAGES
  if (!Number.isSafeInteger(maxMessages) || maxMessages < 1 || maxMessages > MAX_MAX_MESSAGES) return undefined
  if (value.expectedSourceRef !== undefined && (!SOURCE_REF.test(value.expectedSourceRef) || throughSeq === undefined)) {
    return undefined
  }
  return {
    sessionId: value.sessionId,
    throughSeq,
    beforeSeq: value.beforeSeq,
    maxMessages,
    expectedSourceRef: value.expectedSourceRef,
  }
}

function readHeader(value: unknown, sessionId: string): SessionHeaderLike | undefined {
  if (!isRecord(value) || Object.keys(value).some(key => !HEADER_KEYS.has(key))) return undefined
  const version = value.version
  const createdAt = value.createdAt
  const cwd = value.cwd
  const isSeeded = value.isSeeded
  const parentSession = value.parentSession
  const origin = value.origin
  const delegationDepth = value.delegationDepth
  const agentPreset = value.agentPreset
  if (version !== SESSION_FORMAT_VERSION
    || value.id !== sessionId
    || !isNonNegativeInteger(createdAt)
    || (cwd !== undefined && (typeof cwd !== 'string' || cwd === '' || cwd !== cwd.trim()
      || !isAbsolute(cwd) || cwd.includes('\u0000')))
    || typeof isSeeded !== 'boolean'
    || !optionalRef(parentSession)
    || (origin !== undefined && origin !== 'subagent')
    || (delegationDepth !== undefined && !isNonNegativeInteger(delegationDepth))
    || !optionalRef(agentPreset)) return undefined
  return {
    version,
    id: sessionId,
    createdAt,
    isSeeded,
    ...(cwd === undefined ? {} : { cwd }),
    ...(parentSession === undefined ? {} : { parentSession }),
    ...(origin === undefined ? {} : { origin }),
    ...(delegationDepth === undefined ? {} : { delegationDepth }),
    ...(agentPreset === undefined ? {} : { agentPreset }),
  }
}

function readObservation(value: unknown, sessionId: string): SessionObservationLike | undefined {
  if (!isRecord(value) || (value.source !== 'live' && value.source !== 'prepared')
    || typeof value.retain !== 'function' || typeof Reflect.get(value, Symbol.dispose) !== 'function') return undefined
  const header = readHeader(value.header, sessionId)
  // A10: a subagent child session is readable by id. Its header already carries `parentSession`
  // and `origin`, so the reader can place it under the step that spawned it; nothing about the
  // child's events differs from a root session's.
  if (header === undefined || !isNonNegativeInteger(value.inheritedEventCount)
    || !Array.isArray(value.events)) return undefined
  const events: SessionEventLike[] = []
  for (let index = 0; index < value.events.length; index += 1) {
    const event = value.events[index]
    if (!isRecord(event) || event.seq !== index || typeof event.type !== 'string' || event.type === '') return undefined
    if (event.sourceEventSeqs !== undefined) {
      if (!Array.isArray(event.sourceEventSeqs)
        || !event.sourceEventSeqs.every(source => isNonNegativeInteger(source) && source <= index)) return undefined
    }
    events.push({
      ...event,
      seq: index,
      type: event.type,
      ...(event.surfaceOp === undefined ? {} : { surfaceOp: event.surfaceOp }),
      ...(event.sourceEventSeqs === undefined ? {} : { sourceEventSeqs: event.sourceEventSeqs }),
    })
  }
  const cursor = value.cursor
  if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor)
    || cursor !== (events.length === 0 ? -1 : events.length - 1)
    || value.inheritedEventCount > events.length
    || (!header.isSeeded && value.inheritedEventCount !== 0)) return undefined
  return {
    source: value.source,
    header,
    inheritedEventCount: value.inheritedEventCount,
    events,
    cursor,
    retain: value.retain as () => unknown,
    [Symbol.dispose]: Reflect.get(value, Symbol.dispose) as () => void,
  }
}

function sourceRef(key: Buffer, observation: SessionObservationLike): string {
  const header = observation.header
  const content = JSON.stringify([
    'sage.session-page-source.v1',
    header.version,
    header.id,
    header.createdAt,
    header.cwd ?? null,
    header.parentSession ?? null,
    header.isSeeded,
    header.origin ?? null,
    header.delegationDepth ?? null,
    header.agentPreset ?? null,
    observation.inheritedEventCount,
  ])
  return createHmac('sha256', key).update(content, 'utf8').digest('base64url')
}

function equalSourceRef(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, 'utf8')
  const rightBytes = Buffer.from(right, 'utf8')
  return leftBytes.byteLength === rightBytes.byteLength && timingSafeEqual(leftBytes, rightBytes)
}

function page(
  events: readonly SessionEventLike[],
  throughSeq: number,
  beforeSeq: number | undefined,
  maxMessages: number,
): { readonly events: readonly SessionEventLike[]; readonly hasMore: boolean } | undefined {
  const end = Math.min(throughSeq + 1, beforeSeq ?? throughSeq + 1)
  let messages = 0
  let cut = 0
  for (let index = end - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event === undefined) return undefined
    if ((event.type !== 'user/message' && event.type !== 'assistant/message') || event.surfaceOp !== 'append') continue
    messages += 1
    let groupStart = event.seq
    if (Array.isArray(event.sourceEventSeqs)) {
      for (const source of event.sourceEventSeqs) if (typeof source === 'number' && source < groupStart) groupStart = source
    }
    if (messages >= maxMessages) {
      cut = groupStart
      break
    }
  }
  return { events: events.slice(cut, end), hasMore: cut > 0 }
}

function queryFailure(error: unknown): SessionPageSourceOutcome {
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : null
  return { ok: false, code: code === 'SESSION_QUERY_SESSION_NOT_FOUND' ? 'bridge-session-unknown' : 'bridge-provider-failed' }
}

export interface SessionPageSource {
  read(
    provider: SessionQueryProviderLike,
    request: SessionPageSourceRequest,
    signal: AbortSignal,
  ): Promise<SessionPageSourceOutcome>
}

export function createSessionPageSource(key: Buffer): Readonly<SessionPageSource> {
  if (key.byteLength !== 32) throw new TypeError('session page source key must be 32 bytes')
  const ownedKey = Buffer.from(key)
  const source: SessionPageSource = {
    async read(
      provider: SessionQueryProviderLike,
      input: SessionPageSourceRequest,
      signal: AbortSignal,
    ): Promise<SessionPageSourceOutcome> {
      const request = readRequest(input)
      if (request === undefined) return { ok: false, code: 'bridge-payload-invalid' }
      let rawObservation: Record<PropertyKey, unknown> | undefined
      let outcome: SessionPageSourceOutcome | undefined
      try {
        signal.throwIfAborted()
        const observed = await provider.observeSession(request.sessionId, { signal, projectionMode: 'none' })
        if (isRecord(observed)) rawObservation = observed
        signal.throwIfAborted()
        const observation = readObservation(observed, request.sessionId)
        if (observation === undefined) {
          outcome = { ok: false, code: 'bridge-session-page-invalid' }
        } else {
          const resolvedThroughSeq = request.throughSeq ?? observation.cursor
          if (resolvedThroughSeq > observation.cursor) {
            outcome = { ok: false, code: 'bridge-session-page-cut-invalid' }
          } else {
            const currentSourceRef = sourceRef(ownedKey, observation)
            if (request.expectedSourceRef !== undefined
              && !equalSourceRef(request.expectedSourceRef, currentSourceRef)) {
              outcome = { ok: false, code: 'bridge-session-page-source-mismatch' }
            } else {
              const selected = page(observation.events, resolvedThroughSeq, request.beforeSeq, request.maxMessages)
              outcome = selected === undefined
                ? { ok: false, code: 'bridge-session-page-invalid' }
                : {
                    ok: true,
                    result: {
                      records: selected.events.map(event => ({ type: 'event' as const, event })),
                      hasMore: selected.hasMore,
                      resolvedThroughSeq,
                      sourceRef: currentSourceRef,
                    },
                  }
            }
          }
        }
      } catch (error) {
        outcome = queryFailure(error)
      } finally {
        const dispose = rawObservation?.[Symbol.dispose]
        if (typeof dispose === 'function') {
          try {
            dispose.call(rawObservation)
          } catch {
            outcome = { ok: false, code: 'bridge-provider-failed' }
          }
        }
      }
      return outcome ?? { ok: false, code: 'bridge-provider-failed' }
    },
  }
  return Object.freeze(source)
}
