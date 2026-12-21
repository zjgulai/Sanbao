/** Step-3 rehydrate port over the Sage-owned matter event store.
 *
 * The store itself (SQLite, append-only, digest-chained) lived in the repo without a production
 * consumer until this wiring: nothing in `src/` imported it (P-04). This adapter is the only
 * place that turns a stored stream into the pipeline's step-3 answer, and it fails closed on
 * every uncertain load: a store that cannot be opened, a blocked stream, or a stream the domain
 * kernel refuses are all reported as "provider unavailable" (`undefined`), which the pipeline
 * already maps to a retryable denial at the rehydrate stage.
 */
import type { MatterStoreFailureCode } from '../../appservice/command-contracts.js'
import { isProbeEnabled, writeProbeStderr } from '../../base/probe-log.js'
import { projectBusinessMatter, type BusinessMatter } from '../../domain/business-matter.js'
import {
  BusinessMatterEventStoreError,
  openBusinessMatterEventStore,
  type BusinessMatterEventStore,
} from '../../persistence/business-matter-event-store.js'
import type { SagePaths } from '../../profile/paths.js'
import { createMatterLifecycleEvents, type MatterLifecycleEvents } from './matter-lifecycle-events.js'

const STORAGE_BOUNDARY_CODES = {
  'non-canonical-root': 'matter-store-non-canonical-root',
  'unsafe-mode': 'matter-store-unsafe-mode',
  'wrong-owner': 'matter-store-wrong-owner',
} as const satisfies Partial<Record<NonNullable<BusinessMatterEventStoreError['reason']>, MatterStoreFailureCode>>

const STORAGE_OPEN_CODES = {
  'capability-unavailable': 'matter-store-capability-unavailable',
  'invalid-config': 'matter-store-invalid-config',
  'io-unavailable': 'matter-store-io-unavailable',
  'schema-mismatch': 'matter-store-schema-mismatch',
  'storage-busy': 'matter-store-storage-busy',
} as const satisfies Partial<Record<BusinessMatterEventStoreError['code'], MatterStoreFailureCode>>

export function publicMatterStoreFailure(error: unknown): MatterStoreFailureCode | undefined {
  if (!(error instanceof BusinessMatterEventStoreError)) return undefined
  if (error.code === 'storage-boundary-violation') {
    return Object.hasOwn(STORAGE_BOUNDARY_CODES, error.reason ?? '')
      ? STORAGE_BOUNDARY_CODES[error.reason as keyof typeof STORAGE_BOUNDARY_CODES]
      : undefined
  }
  return Object.hasOwn(STORAGE_OPEN_CODES, error.code)
    ? STORAGE_OPEN_CODES[error.code as keyof typeof STORAGE_OPEN_CODES]
    : undefined
}

function rehydrateStoreFailureOf(error: unknown): string | undefined {
  if (!(error instanceof BusinessMatterEventStoreError)) return undefined
  return error.reason === undefined ? error.code : `${error.code}/${error.reason}`
}

/** Production limits. The store ships no defaults on purpose (see the store's own architecture
 *  note), so these are chosen here and reviewed as part of the wiring:
 *  - `maxStreamEvents` 4096: one matter stream is a bounded work history, not a log sink.
 *  - `maxPayloadBytes` 1 MiB: parity with the host control-payload ceiling, so a stored event can
 *    always be carried across the same boundary the shell already enforces.
 *  - `busyTimeoutMs` 2000: long enough for a concurrent committing process, short enough that a
 *    stalled reader still fails inside one user-visible request. */
export const MATTER_STORE_MAX_STREAM_EVENTS = 4096
export const MATTER_STORE_MAX_PAYLOAD_BYTES = 1024 * 1024
export const MATTER_STORE_BUSY_TIMEOUT_MS = 2000

export type StrictRehydratePort = (req: { readonly matterId: string; readonly revisionId: string }) =>
  | { readonly matter: BusinessMatter; readonly current: boolean }
  | { readonly denied: 'not-found' | 'stale-revision' | MatterStoreFailureCode }
  | undefined

export interface MatterRehydratePortOptions {
  readonly sagePaths: SagePaths
  readonly maxStreamEvents?: number
  readonly maxPayloadBytes?: number
  readonly busyTimeoutMs?: number
  readonly clock?: () => string
}

export interface MatterRehydratePort {
  readonly lifecycle: MatterLifecycleEvents
  readonly strictRehydrate: StrictRehydratePort
  /** CTX-01B: resolve the current revision for an already access-authorized matter candidate.
   * The caller must run the independent read-access port first; this method is not authorization. */
  readonly resolveCurrent: (matterId: string) =>
    | { readonly currentRevisionId: string }
    | { readonly denied: 'not-found' }
    | undefined
  /** Named cause of a failed open or runtime boundary violation (`storage-boundary-violation/non-canonical-root`, …). */
  readonly openFailure: () => string | undefined
  /** Stop serving and release the database handle; later calls fail closed. */
  close(): void
}

export function createMatterRehydratePort(options: MatterRehydratePortOptions): MatterRehydratePort {
  let store: BusinessMatterEventStore | undefined
  let closed = false
  let openFailure: string | undefined
  let openDenied: MatterStoreFailureCode | undefined

  const opened = (): BusinessMatterEventStore | undefined => {
    if (closed) return undefined
    if (store !== undefined) return store
    try {
      store = openBusinessMatterEventStore({
        sagePaths: options.sagePaths,
        maxStreamEvents: options.maxStreamEvents ?? MATTER_STORE_MAX_STREAM_EVENTS,
        maxPayloadBytes: options.maxPayloadBytes ?? MATTER_STORE_MAX_PAYLOAD_BYTES,
        busyTimeoutMs: options.busyTimeoutMs ?? MATTER_STORE_BUSY_TIMEOUT_MS,
        clock: options.clock ?? (() => new Date().toISOString()),
      })
      openDenied = undefined
      return store
    } catch (error) {
      openFailure = rehydrateStoreFailureOf(error)
      openDenied = publicMatterStoreFailure(error)
      return undefined
    }
  }

  return {
    lifecycle: createMatterLifecycleEvents(opened),
    strictRehydrate: (request) => {
      const database = opened()
      if (database === undefined) {
        return !closed && openDenied !== undefined ? { denied: openDenied } : undefined
      }
      let loaded
      try {
        loaded = database.load(request.matterId)
      } catch (error) {
        openFailure = rehydrateStoreFailureOf(error) ?? openFailure
        const code = publicMatterStoreFailure(error) ?? openDenied
        if (code !== undefined) openDenied = code
        return code === undefined ? undefined : { denied: code }
      }
      if (loaded.kind === 'not-found') return { denied: 'not-found' }
      if (loaded.kind === 'blocked') return undefined
      let currentRevisionId: string | undefined
      try {
        currentRevisionId = projectBusinessMatter(loaded.matter).currentRevisionId
      } catch {
        return undefined
      }
      return { matter: loaded.matter, current: currentRevisionId === request.revisionId }
    },
    resolveCurrent: (matterId) => {
      const probe = isProbeEnabled('SAGE_DISPATCH_PROBE')
        ? (detail: Readonly<Record<string, unknown>>) => writeProbeStderr('REHYDRATE-PROBE', JSON.stringify(detail))
        : undefined
      const database = opened()
      if (database === undefined) {
        probe?.({ branch: 'open-failed', openFailure })
        return undefined
      }
      let loaded
      try {
        loaded = database.load(matterId)
      } catch (error) {
        openFailure = rehydrateStoreFailureOf(error) ?? openFailure
        openDenied = publicMatterStoreFailure(error) ?? openDenied
        probe?.({ branch: 'load-threw', openFailure, error: error instanceof Error ? error.message : String(error) })
        return undefined
      }
      if (loaded.kind === 'not-found') {
        probe?.({ branch: 'load-not-found', matterId })
        return { denied: 'not-found' }
      }
      if (loaded.kind === 'blocked') {
        probe?.({ branch: 'load-blocked', reason: loaded.reason })
        return undefined
      }
      try {
        const currentRevisionId = projectBusinessMatter(loaded.matter).currentRevisionId
        return typeof currentRevisionId === 'string' && currentRevisionId !== ''
          ? { currentRevisionId }
          : undefined
      } catch (error) {
        probe?.({ branch: 'project-threw', error: error instanceof Error ? error.message : String(error) })
        return undefined
      }
    },
    openFailure: () => openFailure,
    close: () => {
      closed = true
      store?.close()
      store = undefined
    },
  }
}
