import { readJsonObjectWithCorruptBackup, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
/** Ticket 029 (FW-030, US-150~154): matter administration — recoverable archive, service-
 *  adjudicated rename, per-target batch.
 *
 * The three rules the ticket names:
 *
 * - **Archive retires from the active list and nothing else.** It never stops a run, never
 *   releases an open responsibility, never widens a read scope and never deletes a record; the
 *   state is recoverable, and the truly-destructive delete is a separate governed flow with no
 *   entry here. Archive state is neither the session's pause fact nor any hide preference.
 * - **Rename is adjudicated, and the read-back value is what counts.** The custody service port
 *   decides; the view carries the value read back after the change — the requested string is never
 *   projected as if it had taken effect. Production wires `renameMatter` to forward over `bridgeCall`
 *   to the active custody session and falls back to `not-ready` only when that port is absent.
 * - **Batch answers row by row.** Every target gets its own verdict and nothing is skipped
 *   silently; there is no "overall success" anywhere in the shape.
 */
import type {
  MatterAdminOutcome,
  MatterAdminStatus,
  MatterAdminTrailRecord,
  MatterArchiveEntry,
  MatterBatchOperation,
  MatterBatchResult,
  MatterBatchRow,
  MatterBatchView,
  MatterRenameResult,
  MatterTerminalState,
} from '../../appservice/contracts.js'

const MAX_BATCH = 32
const MAX_TITLE = 200
const MAX_TRAIL = 512

export interface MatterAdminDeps {
  readonly filePath?: string
  readonly now: () => string
  /** Whether the service holds any record for this matterRef. Absent and unauthorized share the
   *  same refusal code (no existence leak). */
  readonly knownMatter: (matterRef: string) => boolean
  /** The service-adjudicated rename. `undefined` (unwired) is its own not-ready answer. */
  readonly renameMatter?: (request: { readonly matterRef: string, readonly title: string }) =>
    { readonly effectiveTitle: string } | { readonly denied: string } | undefined
}

export interface MatterAdminStore {
  readonly list: () => MatterAdminStatus
  readonly isArchived: (matterRef: string) => boolean
  /** S2-7/S2-8: the pin fact the matter list folds into `pinned`. */
  readonly isPinned: (matterRef: string) => boolean
  /** S2-6: the last explicit read mark; `undefined` = never marked (reads as read). */
  readonly readAtOf: (matterRef: string) => string | undefined
  /** B2: the declared ground of this matter's archive entry, or `undefined` when it has none.
   *  This is the only persisted terminal declaration the product writes today. */
  readonly groundOf: (matterRef: string) => 'completed' | 'stopped' | undefined
  readonly archive: (request: { readonly matterRef: string, readonly ground: 'completed' | 'stopped' }) => MatterAdminOutcome
  readonly restore: (request: { readonly matterRef: string }) => MatterAdminOutcome
  readonly batch: (request: {
    readonly operation: MatterBatchOperation
    readonly targets: readonly string[]
    readonly ground?: 'completed' | 'stopped'
  }) => MatterBatchResult
  readonly rename: (request: { readonly matterRef: string, readonly title: string }) => MatterRenameResult
}

export function createMatterAdmin(deps: MatterAdminDeps): MatterAdminStore {
  const entries = new Map<string, MatterArchiveEntry>()
  const trail: MatterAdminTrailRecord[] = []
  // S2-6/S2-7 sidebar facts: pin membership and the last explicit read mark. Both are
  // presentation membership like the archive entries — never a pause fact or a hide
  // preference, and they write no trail rows (the trail records administration acts only).
  const pinned = new Set<string>()
  const readAt = new Map<string, string>()
  const EPOCH_READ = '1970-01-01T00:00:00.000Z'
  let lastRename: MatterAdminStatus['rename'] = null
  let lastBatch: MatterBatchView | null = null
  const persisted = readJsonObjectWithCorruptBackup(deps.filePath)
  if (persisted !== null) {
    if (Array.isArray(persisted.entries)) {
      for (const row of persisted.entries as MatterArchiveEntry[]) {
        if (row && typeof row.matterRef === 'string' && (row.ground === 'completed' || row.ground === 'stopped')) {
          entries.set(row.matterRef, row)
        }
      }
    }
    if (Array.isArray(persisted.trail)) {
      for (const item of persisted.trail as MatterAdminTrailRecord[]) {
        if (item && typeof item.matterRef === 'string') trail.push(item)
      }
    }
    if (Array.isArray(persisted.pinned)) {
      for (const ref of persisted.pinned as unknown[]) {
        if (typeof ref === 'string' && ref !== '') pinned.add(ref)
      }
    }
    const persistedReadAt = persisted.readAt
    if (persistedReadAt !== null && typeof persistedReadAt === 'object' && !Array.isArray(persistedReadAt)) {
      for (const [ref, at] of Object.entries(persistedReadAt as Record<string, unknown>)) {
        if (ref !== '' && typeof at === 'string' && at !== '') readAt.set(ref, at)
      }
    }
  }
  const persist = (): boolean => {
    if (deps.filePath === undefined) return true
    return writeAtomicJson0600(deps.filePath, {
      schemaVersion: 1,
      entries: [...entries.values()],
      trail,
      pinned: [...pinned],
      readAt: Object.fromEntries(readAt),
    }).ok
  }

  const note = (record: MatterAdminTrailRecord): void => {
    trail.push(record)
    if (trail.length > MAX_TRAIL) trail.shift()
  }

  const status = (): MatterAdminStatus => ({
    state: 'read',
    entries: [...entries.values()],
    trail: [...trail],
    rename: lastRename,
    batch: lastBatch,
  })

  const archiveOne = (matterRef: string, ground: 'completed' | 'stopped'): { readonly ok: true } | { readonly code: string } => {
    // Absent and unauthorized answer with the same code: an archive refusal must not enumerate.
    if (!deps.knownMatter(matterRef)) return { code: 'matter-unknown' }
    if (entries.has(matterRef)) return { ok: true }
    entries.set(matterRef, { matterRef, archivedAt: deps.now(), ground })
    note({ at: deps.now(), action: 'archive', matterRef, ground })
    return { ok: true }
  }

  const restoreOne = (matterRef: string): { readonly ok: true } | { readonly code: string } => {
    if (!entries.has(matterRef)) return { code: 'not-archived' }
    entries.delete(matterRef)
    note({ at: deps.now(), action: 'restore', matterRef, ground: null })
    return { ok: true }
  }

  // S2-6/S2-7: pin membership and the read mark. `mark-unread` writes the epoch sentinel —
  // the derived unread (`updatedAt > readAt`) then holds until the next explicit mark-read;
  // an absent readAt stays "never marked" and reads as read, so the sentinel is the only
  // honest way to say unread without inventing activity.
  const pinOne = (matterRef: string, flag: boolean): { readonly ok: true } | { readonly code: string } => {
    if (!deps.knownMatter(matterRef)) return { code: 'matter-unknown' }
    if (flag) pinned.add(matterRef); else pinned.delete(matterRef)
    return { ok: true }
  }

  const readOne = (matterRef: string, read: boolean): { readonly ok: true } | { readonly code: string } => {
    if (!deps.knownMatter(matterRef)) return { code: 'matter-unknown' }
    readAt.set(matterRef, read ? deps.now() : EPOCH_READ)
    return { ok: true }
  }

  return {
    list: status,
    isArchived: (matterRef) => entries.has(matterRef),
    isPinned: (matterRef) => pinned.has(matterRef),
    readAtOf: (matterRef) => readAt.get(matterRef),
    groundOf: (matterRef) => entries.get(matterRef)?.ground,

    archive(request) {
      const prevEntries = new Map(entries)
      const prevTrail = [...trail]
      const outcome = archiveOne(request.matterRef, request.ground)
      if ('code' in outcome) return { state: 'refused', code: outcome.code }
      if (!persist()) {
        entries.clear()
        for (const [k, v] of prevEntries) entries.set(k, v)
        trail.splice(0, trail.length, ...prevTrail)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'ok', status: status() }
    },

    restore(request) {
      const prevEntries = new Map(entries)
      const prevTrail = [...trail]
      const outcome = restoreOne(request.matterRef)
      if ('code' in outcome) return { state: 'refused', code: outcome.code }
      if (!persist()) {
        entries.clear()
        for (const [k, v] of prevEntries) entries.set(k, v)
        trail.splice(0, trail.length, ...prevTrail)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'ok', status: status() }
    },

    batch(request) {
      if (request.targets.length === 0 || request.targets.length > MAX_BATCH) {
        return { state: 'refused', code: 'batch-size-invalid' }
      }
      if (request.operation === 'archive' && request.ground === undefined) {
        return { state: 'refused', code: 'archive-ground-required' }
      }
      if (request.operation !== 'archive' && request.ground !== undefined) {
        return { state: 'refused', code: 'batch-ground-not-allowed' }
      }
      const prevEntries = new Map(entries)
      const prevTrail = [...trail]
      const prevPinned = new Set(pinned)
      const prevReadAt = new Map(readAt)
      const rows: MatterBatchRow[] = []
      for (const matterRef of request.targets) {
        const outcome = request.operation === 'archive'
          ? archiveOne(matterRef, request.ground as 'completed' | 'stopped')
          : request.operation === 'restore'
            ? restoreOne(matterRef)
            : request.operation === 'pin' || request.operation === 'unpin'
              ? pinOne(matterRef, request.operation === 'pin')
              : readOne(matterRef, request.operation === 'mark-read')
        rows.push('code' in outcome
          ? { matterRef, outcome: 'refused', code: outcome.code }
          : { matterRef, outcome: 'ok', code: null })
      }
      const okCount = rows.filter((row) => row.outcome === 'ok').length
      // Row by row, with counts — never a single “all succeeded” flag (US-153).
      lastBatch = { operation: request.operation, rows, okCount, refusedCount: rows.length - okCount }
      if (okCount > 0 && !persist()) {
        entries.clear()
        for (const [k, v] of prevEntries) entries.set(k, v)
        trail.splice(0, trail.length, ...prevTrail)
        pinned.clear()
        for (const ref of prevPinned) pinned.add(ref)
        readAt.clear()
        for (const [k, v] of prevReadAt) readAt.set(k, v)
        lastBatch = null
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'batch', status: status() }
    },

    rename(request) {
      const title = request.title.trim()
      if (title === '' || title.length > MAX_TITLE) return { state: 'refused', code: 'rename-title-invalid' }
      const port = deps.renameMatter
      if (port === undefined) return { state: 'refused', code: 'matter-rename-unavailable' }
      const outcome = port({ matterRef: request.matterRef, title })
      if (outcome === undefined) return { state: 'refused', code: 'matter-rename-unavailable' }
      if ('denied' in outcome) return { state: 'refused', code: outcome.denied }
      // 裁决后的回读值才是生效值；请求字符串绝不冒充生效（US-152）。
      lastRename = {
        matterRef: request.matterRef,
        requested: title,
        effective: outcome.effectiveTitle,
        at: deps.now(),
      }
      return { state: 'renamed', status: status() }
    },
  }
}

/** B2: map the archive store's declared ground onto the list's terminal vocabulary.
 *
 * `stopped` is the existing storage word for a cancelled matter; keeping the mapping in one
 * function means the counts and the row badge can never disagree about which word means what.
 * The domain's `BusinessMatterConclusion` (`completed | stopped`) shares this vocabulary;
 * `conclusionOfMatterTerminal()` in `domain/business-matter.ts` is the one bridge between the
 * list word `cancelled` and the domain word `stopped`. */
export function matterTerminalOf(
  admin: Pick<MatterAdminStore, 'groundOf'>,
  matterRef: string,
): MatterTerminalState | null {
  const ground = admin.groundOf(matterRef)
  if (ground === 'completed') return 'completed'
  if (ground === 'stopped') return 'cancelled'
  return null
}
