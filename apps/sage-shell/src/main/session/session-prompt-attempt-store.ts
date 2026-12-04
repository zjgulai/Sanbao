/** ADR-0288: the persist step's store handle over the Sage-owned matter event store.
 *
 *  Mirrors the matter-rehydrate port's shape: it opens lazily, fails closed on every uncertain
 *  load (an unopenable store is a missing provider, never an empty history), and exposes only
 *  what the persist step needs — the strict rehydrate (domain matter + current-ness + stream
 *  version), the store-validated revision digest, and the atomic append that carries the
 *  compatibility evaluation evidence in the same transaction as the attempt event.
 */
import type { SagePaths } from '../../profile/paths.js'
import { projectBusinessMatter, type BusinessMatter } from '../../domain/business-matter.js'
import {
  BusinessMatterEventStoreError,
  openBusinessMatterEventStore,
  type BusinessMatterAppendResult,
  type BusinessMatterEventStore,
  type EncodedNewBusinessMatterEvent,
  type ExpectedVersion,
} from '../../persistence/business-matter-event-store.js'
import type { CompatibilityEvaluationEvidencePersistenceInputV1 } from '../../persistence/compatibility-evaluation-evidence-store.js'
import {
  MATTER_STORE_BUSY_TIMEOUT_MS,
  MATTER_STORE_MAX_PAYLOAD_BYTES,
  MATTER_STORE_MAX_STREAM_EVENTS,
} from '../matter/matter-rehydrate-port.js'

/**
 * The store error's own named cause, as one stable string, or undefined for anything else.
 *
 * The name matters: `storage-boundary-violation/non-canonical-root` tells the user their data
 * root is wrong (fixable, not retryable), while a generic `io-unavailable` tells them to try
 * again — which can never work. The message is deliberately NOT carried: it can contain an
 * absolute path.
 */
export function matterStoreFailureOf(error: unknown): string | undefined {
  if (!(error instanceof BusinessMatterEventStoreError)) return undefined
  return error.reason === undefined ? error.code : `${error.code}/${error.reason}`
}

export type SessionPromptAttemptRehydrate =
  | { readonly matter: BusinessMatter; readonly current: boolean; readonly version: number }
  | { readonly denied: 'not-found' | 'stale-revision' }
  | undefined

export type SessionPromptMatterRead =
  | { readonly matter: BusinessMatter; readonly version: number }
  | { readonly denied: 'not-found' }
  | undefined

export interface SessionPromptAttemptStorePort {
  /** Matter-only read for the prepare step (no revision exists yet on first prepare). */
  readonly readMatter: (matterId: string) => SessionPromptMatterRead
  /** Plain append for the revision-entered write (ADR-0290): no compatibility evidence rides a
   *  local preparation write. */
  readonly appendRevision: (request: {
    readonly matterId: string
    readonly expectedVersion: ExpectedVersion
    readonly appendId: string
    readonly events: readonly EncodedNewBusinessMatterEvent[]
  }) => BusinessMatterAppendResult
  readonly strictRehydrate: (request: {
    readonly matterId: string
    readonly revisionId: string
  }) => SessionPromptAttemptRehydrate
  readonly revisionDigest: (matterId: string, revisionId: string) => string | undefined
  /** Named cause of a failed open (`storage-boundary-violation/non-canonical-root`, …). */
  readonly openFailure: () => string | undefined
  readonly appendAttempt: (request: {
    readonly matterId: string
    readonly expectedVersion: ExpectedVersion
    readonly appendId: string
    readonly events: readonly EncodedNewBusinessMatterEvent[]
    readonly evidence: CompatibilityEvaluationEvidencePersistenceInputV1
  }) => BusinessMatterAppendResult
  close(): void
}

export interface SessionPromptAttemptStoreOptions {
  readonly sagePaths: SagePaths
  readonly clock?: () => string
}

export function createSessionPromptAttemptStore(
  options: SessionPromptAttemptStoreOptions,
): SessionPromptAttemptStorePort {
  let store: BusinessMatterEventStore | undefined
  let closed = false

  /**
   * Why the store could not be opened, kept instead of discarded.
   *
   * The store's own error names the cause (`storage-boundary-violation / non-canonical-root`,
   * `unsafe-mode`, `schema-mismatch`, …). A bare `catch { return undefined }` erased that and
   * made every downstream answer say `io-unavailable` — a code that invites a retry which can
   * never succeed. Only the store's named code/reason survives here; its message (which may
   * carry a path) does not.
   */
  let openFailure: string | undefined

  const opened = (): BusinessMatterEventStore | undefined => {
    if (closed) return undefined
    if (store !== undefined) return store
    try {
      store = openBusinessMatterEventStore({
        sagePaths: options.sagePaths,
        maxStreamEvents: MATTER_STORE_MAX_STREAM_EVENTS,
        maxPayloadBytes: MATTER_STORE_MAX_PAYLOAD_BYTES,
        busyTimeoutMs: MATTER_STORE_BUSY_TIMEOUT_MS,
        clock: options.clock ?? (() => new Date().toISOString()),
      })
      return store
    } catch (error) {
      openFailure = matterStoreFailureOf(error)
      return undefined
    }
  }

  return {
    readMatter: (matterId) => {
      const database = opened()
      if (database === undefined) return undefined
      let loaded
      try {
        loaded = database.load(matterId)
      } catch (error) {
        openFailure = matterStoreFailureOf(error) ?? openFailure
        return undefined
      }
      if (loaded.kind === 'not-found') return { denied: 'not-found' }
      if (loaded.kind === 'blocked') return undefined
      return { matter: loaded.matter, version: loaded.version }
    },
    appendRevision: (request) => {
      const database = opened()
      if (database === undefined) {
        // The result shape stays exactly as the store defines it; the named cause travels
        // through `openFailure()` instead of being forced into a field with different
        // semantics (diagnostic is a structured object, not a code string).
        return { kind: 'blocked', reason: 'io-unavailable' }
      }
      return database.append({
        matterId: request.matterId,
        expectedVersion: request.expectedVersion,
        appendId: request.appendId,
        events: request.events,
      })
    },
    strictRehydrate: (request) => {
      const database = opened()
      if (database === undefined) return undefined
      let loaded
      try {
        loaded = database.load(request.matterId)
      } catch (error) {
        openFailure = matterStoreFailureOf(error) ?? openFailure
        return undefined
      }
      if (loaded.kind === 'not-found') return { denied: 'not-found' }
      if (loaded.kind === 'blocked') return undefined
      try {
        const currentRevisionId = projectBusinessMatter(loaded.matter).currentRevisionId
        return {
          matter: loaded.matter,
          current: currentRevisionId === request.revisionId,
          version: loaded.version,
        }
      } catch {
        return undefined
      }
    },
    revisionDigest: (matterId, revisionId) => {
      const database = opened()
      if (database === undefined) return undefined
      try {
        return database.readRevisionDigest(matterId, revisionId)
      } catch (error) {
        openFailure = matterStoreFailureOf(error) ?? openFailure
        return undefined
      }
    },
    appendAttempt: (request) => {
      const database = opened()
      if (database === undefined) {
        // The result shape stays exactly as the store defines it; the named cause travels
        // through `openFailure()` instead of being forced into a field with different
        // semantics (diagnostic is a structured object, not a code string).
        return { kind: 'blocked', reason: 'io-unavailable' }
      }
      return database.appendWithCompatibilityEvidence({
        matterId: request.matterId,
        expectedVersion: request.expectedVersion,
        appendId: request.appendId,
        events: request.events,
      }, request.evidence)
    },
    /** The named cause of a failed open, or undefined when the store opened. */
    openFailure: () => openFailure,
    close: () => {
      closed = true
      store?.close()
      store = undefined
    },
  }
}
