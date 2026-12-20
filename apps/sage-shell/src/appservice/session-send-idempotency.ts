/**
 * TKT-F2-03: Persistent + session-indexed `x-sage-client-request-id` idempotency deduplication ledger
 * for the main session send chain (`POST /.sage/session/send`).
 *
 * Invariants:
 * - Coalesces concurrent in-flight requests carrying the same `clientRequestId` via a shared Promise
 *   so retries / reconnects never trigger a second LLM call, a second attempt, or double credit/quota charges.
 * - Atomically persists settled dispatch receipts (`accepted`, `deferred`, `unknown`,
 *   `protected-effect-outcome-unknown`) to `$SAGE_ROOT/sessions/send-idempotency-v1.sqlite3` (WAL, `0700`/`0600`),
 *   indexed by `(matter_ref, session_id, recorded_at)` and primary-keyed by `client_request_id`.
 * - Opens SQLite lazily only after caller/policy precheck admission succeeds, preserving zero-write
 *   behavior on unauthenticated or policy-absent fresh roots (`P0-5-T2b`).
 * - Deterministically refuses (`idempotency-key-conflict`) when a `clientRequestId` is reused across
 *   different `matterRef`s or mismatched prompt payloads.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { nonEmpty } from '../base/non-empty.js'
import { isRecord } from '../base/record.js'
import type { SessionSendOutcome } from './contracts.js'

export const MAX_SESSION_CLIENT_REQUEST_ID_LEN = 160
const DEFAULT_MAX_IDEMPOTENCY_ENTRIES = 2048
const IDEMPOTENCY_DB_FILENAME = 'send-idempotency-v1.sqlite3'
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u

export interface SessionSendIdempotencyKeyInput {
  readonly clientRequestId: string
  readonly matterRef: string
  readonly text: string
  readonly mode?: 'queue' | 'steer'
  readonly excludeMemoryForTurn?: boolean
}

export interface SessionSendIdempotencyRecord {
  readonly clientRequestId: string
  readonly matterRef: string
  readonly sessionId: string | null
  readonly requestId: string | null
  readonly payloadSha256: string
  readonly outcome: SessionSendOutcome
  readonly recordedAt: string
}

export interface SessionSendIdempotencyExecution {
  readonly outcome: SessionSendOutcome
  readonly deduplicated: boolean
  readonly source: 'fresh' | 'in-flight' | 'persisted' | 'conflict'
}

export interface SessionSendIdempotencyLedger {
  readonly execute: (
    key: SessionSendIdempotencyKeyInput,
    dispatchOnce: () => Promise<SessionSendOutcome>,
  ) => Promise<SessionSendIdempotencyExecution>
  readonly lookup: (clientRequestId: string) => SessionSendIdempotencyRecord | null
  readonly listBySession: (sessionId: string) => readonly SessionSendIdempotencyRecord[]
  readonly listByMatter: (matterRef: string) => readonly SessionSendIdempotencyRecord[]
  readonly close: () => void
}

export interface CreateSessionSendIdempotencyLedgerOptions {
  /** Directory under `$SAGE_ROOT/sessions` where `send-idempotency-v1.sqlite3` is stored lazily. */
  readonly storageDir?: string
  /** Explicit SQLite file path override for unit tests. */
  readonly dbPath?: string
  readonly maxEntries?: number
  readonly now?: () => string
}

function validateIdCandidate(raw: unknown): { readonly valid: true; readonly value: string | undefined } | { readonly valid: false } {
  if (raw === undefined || raw === null) return { valid: true, value: undefined }
  if (typeof raw !== 'string') return { valid: false }
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > MAX_SESSION_CLIENT_REQUEST_ID_LEN || CONTROL_CHAR_RE.test(trimmed)) {
    return { valid: false }
  }
  return { valid: true, value: trimmed }
}

/**
 * Validates and unifies `x-sage-client-request-id` HTTP header with optional body
 * `clientRequestId` / `idempotencyKey`. Any malformed value or cross-carrier mismatch fails closed.
 */
export function normalizeSessionClientRequestId(input: {
  readonly headerValue?: string | null | undefined
  readonly bodyClientRequestId?: unknown
  readonly bodyIdempotencyKey?: unknown
}): { readonly ok: true; readonly clientRequestId: string | undefined } | { readonly ok: false } {
  const header = validateIdCandidate(input.headerValue)
  if (!header.valid) return { ok: false }
  const bodyClient = validateIdCandidate(input.bodyClientRequestId)
  if (!bodyClient.valid) return { ok: false }
  const bodyKey = validateIdCandidate(input.bodyIdempotencyKey)
  if (!bodyKey.valid) return { ok: false }

  const candidates = [header.value, bodyClient.value, bodyKey.value].filter((item): item is string => item !== undefined)
  if (candidates.length === 0) return { ok: true, clientRequestId: undefined }
  const unique = new Set(candidates)
  if (unique.size > 1) return { ok: false }
  return { ok: true, clientRequestId: candidates[0] }
}

export function computeSessionSendPayloadFingerprint(input: {
  readonly matterRef: string
  readonly text: string
  readonly mode?: 'queue' | 'steer'
  readonly excludeMemoryForTurn?: boolean
}): string {
  return createHash('sha256')
    .update(JSON.stringify({
      matterRef: input.matterRef,
      text: input.text,
      mode: input.mode === 'steer' ? 'steer' : 'queue',
      excludeMemoryForTurn: input.excludeMemoryForTurn === true,
    }))
    .digest('hex')
}

function shouldPersistOutcome(outcome: SessionSendOutcome): boolean {
  if (outcome.state === 'accepted' || outcome.state === 'deferred' || outcome.state === 'unknown') {
    return true
  }
  return outcome.state === 'refused' && outcome.code === 'protected-effect-outcome-unknown'
}

function parsePersistedOutcome(jsonText: string): SessionSendOutcome | null {
  try {
    const parsed: unknown = JSON.parse(jsonText)
    if (!isRecord(parsed) || !nonEmpty(parsed.state)) return null
    if (parsed.state === 'accepted') {
      if (!nonEmpty(parsed.sessionId) || !nonEmpty(parsed.requestId)) return null
      if (parsed.mode !== 'queue' && parsed.mode !== 'steer') return null
      if (parsed.agentPreset !== undefined && parsed.agentPreset !== null && typeof parsed.agentPreset !== 'string') return null
      return {
        state: 'accepted',
        sessionId: parsed.sessionId,
        requestId: parsed.requestId,
        mode: parsed.mode,
        ...(parsed.agentPreset === undefined ? {} : { agentPreset: parsed.agentPreset }),
      }
    }
    if (parsed.state === 'deferred' && nonEmpty(parsed.itemId)) {
      return { state: 'deferred', itemId: parsed.itemId }
    }
    if (parsed.state === 'unknown' && (parsed.code === 'session-binding-outcome-unknown' || parsed.code === 'session-followup-outcome-unknown')) {
      return { state: 'unknown', code: parsed.code }
    }
    if (parsed.state === 'refused' && nonEmpty(parsed.code)) {
      return { state: 'refused', code: parsed.code }
    }
    return null
  } catch {
    return null
  }
}

function assertNonSymlink(targetPath: string): void {
  try {
    if (lstatSync(targetPath).isSymbolicLink()) {
      throw new Error('idempotency storage symlink forbidden')
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}

function resolveDatabaseFilePath(options: CreateSessionSendIdempotencyLedgerOptions): string | null {
  if (nonEmpty(options.dbPath)) {
    return isAbsolute(options.dbPath) ? options.dbPath : null
  }
  if (nonEmpty(options.storageDir)) {
    return isAbsolute(options.storageDir) ? join(options.storageDir, IDEMPOTENCY_DB_FILENAME) : null
  }
  return null
}

interface InFlightSendEntry {
  readonly matterRef: string
  readonly payloadSha256: string
  readonly promise: Promise<SessionSendOutcome>
}

export function createSessionSendIdempotencyLedger(
  options: CreateSessionSendIdempotencyLedgerOptions = {},
): SessionSendIdempotencyLedger {
  const now = options.now ?? (() => new Date().toISOString())
  const maxEntries = typeof options.maxEntries === 'number' && Number.isSafeInteger(options.maxEntries) && options.maxEntries >= 16
    ? options.maxEntries
    : DEFAULT_MAX_IDEMPOTENCY_ENTRIES
  const targetDbPath = resolveDatabaseFilePath(options)

  const inFlight = new Map<string, InFlightSendEntry>()
  const memoryLedger = new Map<string, SessionSendIdempotencyRecord>()
  let db: DatabaseSync | null = null
  let closed = false

  const rememberInMemory = (record: SessionSendIdempotencyRecord): void => {
    memoryLedger.delete(record.clientRequestId)
    memoryLedger.set(record.clientRequestId, record)
    while (memoryLedger.size > maxEntries) {
      const oldestKey = memoryLedger.keys().next().value
      if (oldestKey === undefined) break
      memoryLedger.delete(oldestKey)
    }
  }

  const ensureDb = (allowCreate: boolean): DatabaseSync | null => {
    if (closed || targetDbPath === null) return null
    if (db !== null) return db
    if (!allowCreate && !existsSync(targetDbPath)) return null
    try {
      const parentDir = dirname(targetDbPath)
      assertNonSymlink(parentDir)
      mkdirSync(parentDir, { recursive: true, mode: 0o700 })
      chmodSync(parentDir, 0o700)
      const canonicalDir = realpathSync.native(parentDir)
      const canonicalDbPath = join(canonicalDir, targetDbPath.slice(parentDir.length + 1))
      assertNonSymlink(canonicalDbPath)
      const opened = new DatabaseSync(canonicalDbPath)
      try { chmodSync(canonicalDbPath, 0o600) } catch { /* best-effort mode tighten */ }
      opened.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        PRAGMA busy_timeout = 5000;
        PRAGMA trusted_schema = OFF;
        CREATE TABLE IF NOT EXISTS session_send_idempotency_v1 (
          client_request_id TEXT NOT NULL PRIMARY KEY CHECK (length(client_request_id) BETWEEN 1 AND 160),
          matter_ref TEXT NOT NULL CHECK (length(matter_ref) BETWEEN 1 AND 256),
          session_id TEXT,
          request_id TEXT,
          payload_sha256 TEXT NOT NULL CHECK (length(payload_sha256) = 64),
          outcome_json TEXT NOT NULL CHECK (length(outcome_json) BETWEEN 2 AND 16384),
          recorded_at TEXT NOT NULL
        ) STRICT;
        CREATE INDEX IF NOT EXISTS idx_send_idempotency_matter_session
          ON session_send_idempotency_v1(matter_ref, session_id, recorded_at);
      `)
      db = opened
      return db
    } catch {
      return null
    }
  }

  const rowToRecord = (row: Record<string, unknown> | undefined): SessionSendIdempotencyRecord | null => {
    if (row === undefined) return null
    if (!nonEmpty(row.client_request_id) || !nonEmpty(row.matter_ref) || !nonEmpty(row.payload_sha256)
      || !nonEmpty(row.outcome_json) || !nonEmpty(row.recorded_at)) {
      return null
    }
    const outcome = parsePersistedOutcome(row.outcome_json)
    if (outcome === null) return null
    return {
      clientRequestId: row.client_request_id,
      matterRef: row.matter_ref,
      sessionId: typeof row.session_id === 'string' && row.session_id !== '' ? row.session_id : null,
      requestId: typeof row.request_id === 'string' && row.request_id !== '' ? row.request_id : null,
      payloadSha256: row.payload_sha256,
      outcome,
      recordedAt: row.recorded_at,
    }
  }

  const readPersisted = (clientRequestId: string): SessionSendIdempotencyRecord | null => {
    const database = ensureDb(false)
    if (database !== null) {
      try {
        const row = database
          .prepare(`
            SELECT client_request_id, matter_ref, session_id, request_id, payload_sha256, outcome_json, recorded_at
            FROM session_send_idempotency_v1
            WHERE client_request_id = ?
          `)
          .get(clientRequestId) as Record<string, unknown> | undefined
        const parsed = rowToRecord(row)
        if (parsed !== null) {
          rememberInMemory(parsed)
          return parsed
        }
      } catch {
        // Fall back to in-memory cache if SQLite read fails.
      }
    }
    return memoryLedger.get(clientRequestId) ?? null
  }

  const persistRecord = (record: SessionSendIdempotencyRecord): void => {
    rememberInMemory(record)
    const database = ensureDb(true)
    if (database === null) return
    try {
      database.exec('BEGIN IMMEDIATE')
      try {
        database
          .prepare(`
            INSERT OR REPLACE INTO session_send_idempotency_v1 (
              client_request_id, matter_ref, session_id, request_id, payload_sha256, outcome_json, recorded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            record.clientRequestId,
            record.matterRef,
            record.sessionId,
            record.requestId,
            record.payloadSha256,
            JSON.stringify(record.outcome),
            record.recordedAt,
          )
        const countRow = database.prepare('SELECT COUNT(*) AS cnt FROM session_send_idempotency_v1').get() as { cnt?: number } | undefined
        const total = typeof countRow?.cnt === 'number' ? countRow.cnt : 0
        if (total > maxEntries) {
          const excess = total - maxEntries
          database
            .prepare(`
              DELETE FROM session_send_idempotency_v1
              WHERE client_request_id IN (
                SELECT client_request_id FROM session_send_idempotency_v1
                ORDER BY recorded_at ASC, client_request_id ASC
                LIMIT ?
              )
            `)
            .run(excess)
        }
        database.exec('COMMIT')
      } catch (innerError) {
        if (database.isTransaction) {
          try { database.exec('ROLLBACK') } catch { /* ignore rollback error */ }
        }
        throw innerError
      }
    } catch {
      // In-memory ledger already holds the receipt for the lifetime of this process.
    }
  }

  return {
    async execute(key, dispatchOnce): Promise<SessionSendIdempotencyExecution> {
      const payloadSha256 = computeSessionSendPayloadFingerprint(key)

      const existingInFlight = inFlight.get(key.clientRequestId)
      if (existingInFlight !== undefined) {
        if (existingInFlight.matterRef !== key.matterRef || existingInFlight.payloadSha256 !== payloadSha256) {
          return {
            outcome: { state: 'refused', code: 'idempotency-key-conflict' },
            deduplicated: true,
            source: 'conflict',
          }
        }
        const sharedOutcome = await existingInFlight.promise
        return {
          outcome: sharedOutcome,
          deduplicated: true,
          source: 'in-flight',
        }
      }

      const persisted = readPersisted(key.clientRequestId)
      if (persisted !== null) {
        if (persisted.matterRef !== key.matterRef || persisted.payloadSha256 !== payloadSha256) {
          return {
            outcome: { state: 'refused', code: 'idempotency-key-conflict' },
            deduplicated: true,
            source: 'conflict',
          }
        }
        return {
          outcome: persisted.outcome,
          deduplicated: true,
          source: 'persisted',
        }
      }

      const runPromise = (async (): Promise<SessionSendOutcome> => {
        const outcome = await dispatchOnce()
        if (shouldPersistOutcome(outcome)) {
          const sessionId = outcome.state === 'accepted' ? outcome.sessionId : null
          const requestId = outcome.state === 'accepted'
            ? outcome.requestId
            : outcome.state === 'deferred'
              ? outcome.itemId
              : null
          persistRecord({
            clientRequestId: key.clientRequestId,
            matterRef: key.matterRef,
            sessionId,
            requestId,
            payloadSha256,
            outcome,
            recordedAt: now(),
          })
        }
        return outcome
      })()

      inFlight.set(key.clientRequestId, {
        matterRef: key.matterRef,
        payloadSha256,
        promise: runPromise,
      })

      try {
        const outcome = await runPromise
        return {
          outcome,
          deduplicated: false,
          source: 'fresh',
        }
      } finally {
        if (inFlight.get(key.clientRequestId)?.promise === runPromise) {
          inFlight.delete(key.clientRequestId)
        }
      }
    },

    lookup(clientRequestId): SessionSendIdempotencyRecord | null {
      if (!nonEmpty(clientRequestId)) return null
      return readPersisted(clientRequestId.trim())
    },

    listBySession(sessionId): readonly SessionSendIdempotencyRecord[] {
      if (!nonEmpty(sessionId)) return []
      const database = ensureDb(false)
      if (database !== null) {
        try {
          const rows = database
            .prepare(`
              SELECT client_request_id, matter_ref, session_id, request_id, payload_sha256, outcome_json, recorded_at
              FROM session_send_idempotency_v1
              WHERE session_id = ?
              ORDER BY recorded_at ASC
            `)
            .all(sessionId) as Record<string, unknown>[]
          return rows.map((row) => rowToRecord(row)).filter((item): item is SessionSendIdempotencyRecord => item !== null)
        } catch {
          // Fall through to memory cache.
        }
      }
      return [...memoryLedger.values()].filter((item) => item.sessionId === sessionId)
    },

    listByMatter(matterRef): readonly SessionSendIdempotencyRecord[] {
      if (!nonEmpty(matterRef)) return []
      const database = ensureDb(false)
      if (database !== null) {
        try {
          const rows = database
            .prepare(`
              SELECT client_request_id, matter_ref, session_id, request_id, payload_sha256, outcome_json, recorded_at
              FROM session_send_idempotency_v1
              WHERE matter_ref = ?
              ORDER BY recorded_at ASC
            `)
            .all(matterRef) as Record<string, unknown>[]
          return rows.map((row) => rowToRecord(row)).filter((item): item is SessionSendIdempotencyRecord => item !== null)
        } catch {
          // Fall through to memory cache.
        }
      }
      return [...memoryLedger.values()].filter((item) => item.matterRef === matterRef)
    },

    close(): void {
      closed = true
      inFlight.clear()
      if (db !== null) {
        try { db.close() } catch { /* best-effort */ }
        db = null
      }
    },
  }
}
