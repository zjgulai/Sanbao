/** Ticket 027 (US-140~145): matter edit drafts over adopted-workspace files.
 *
 * Three rules carry the ticket's acceptance:
 *
 * - **A draft is a snapshot, never a check-in.** Generating one stats the reference's version and
 *   reads one bounded page; the source file is not written, and the draft's view carries the
 *   workspace-relative path, the based version and no content at all.
 * - **The diff is content, not Git.** Sage compares the based snapshot with the proposed text by
 *   lines and labels both versions it compared; a source that moved on is a first-class state,
 *   never silently merged.
 * - **Writeback is one named action through one confirmation.** Preparing shows the target
 *   version and the impact; the one-time credential rides the shared confirmation store; the
 *   actual write runs only through the injected executor port (production wires `workspaceWriteFile`
 *   to update the approved file while absent test/unwired stubs still answer not-ready). Sage
 *   rejects stale base versions rather than silently overwriting concurrent edits.
 */
import { createHash } from 'node:crypto'
import { loadPersistedArray, savePersistedArray, type WriteResult } from '../../persistence/atomic-json-store.js'

import type { ActionConfirmationFacts, ActionConfirmationStore } from '../../appservice/action-confirmations.js'
import type { SageActionIntentV2 } from '../../appservice/command-contracts.js'
import type {
  DraftCallerScope,
  EditDraftCreateOutcome,
  EditDraftCreatePreparation,
  EditDraftDiff,
  EditDraftDiffLine,
  EditDraftDiffOutcome,
  EditDraftImpact,
  EditDraftPrepareWritebackOutcome,
  EditDraftStatus,
  EditDraftUpdateOutcome,
  EditDraftView,
  EditDraftWritebackCard,
  EditDraftWritebackOutcome,
  EditDraftWritebackState,
  FileReferenceRecord,
} from '../../appservice/contracts.js'
import { callBridgeAnswer, readString } from '../workspace/workspace-files.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

/** One bounded page per draft: a file the read cannot finish is refused, never half-drafted. */
export const EDIT_DRAFT_MAX_LINES = 10_000
const EDIT_DRAFT_MAX_CHARACTERS = 1_048_576
const EDIT_DRAFT_DIFF_MAX_LINES = 10_000
/** Above this cell count the line diff degrades to a whole-file replace, still honest. */
const EDIT_DRAFT_DIFF_CELL_BUDGET = 250_000

export interface EditDraftWritebackRequest {
  readonly matterRef: string
  readonly path: string
  readonly absolutePath: string
  readonly targetVersion: string
  readonly proposedText: string
}

export type EditDraftWritebackAnswer =
  | { readonly receiptRef: string }
  | { readonly outcome: 'unknown', readonly code: string }
  | { readonly denied: string }

export interface EditDraftsDeps {
  readonly filePath?: string
  readonly now: () => string
  readonly nextId: () => string
  readonly references: () => readonly FileReferenceRecord[]
  readonly confirmations: {
    readonly store: ActionConfirmationStore
    readonly facts: (intent: SageActionIntentV2) => ActionConfirmationFacts
  }
  /** The only write path. Production wires `executeGovernedEditDraftWriteback` (`main/index.ts`), while
   *  unwired test harnesses answer `not-ready` without spending the confirmation. Read at call time
   *  so the port's presence stays a per-dispatch fact, never burned into the store. */
  readonly executeWriteback?: (request: EditDraftWritebackRequest, meta?: { readonly draftId?: string }) => Promise<EditDraftWritebackAnswer>
  readonly undoWriteback?: (request: {
    readonly draftId: string
    readonly matterRef: string
    readonly path: string
    readonly absolutePath: string
  }) => Promise<EditDraftWritebackAnswer>
}

/**
 * Ownership, resolvable by draft id alone.
 *
 * Four routes (`update` / `diff` / `prepare-writeback` / `writeback`) used to take a bare
 * `draftId` and act on it. The state projection exposes `draftId`, `matterRef` and
 * `proposedText`, so any caller holding one of those ids could edit, diff, prepare and write
 * back a draft belonging to a different matter. The check has to live here rather than in the
 * route layer: this is where the record and its owning matter live, so no caller can route
 * around it.
 *
 * `diff` additionally stats the draft's own `workspaceRoot`; comparing only the matter would
 * keep a stale root readable after the matter's trusted root moved on.
 */
export interface EditDraftScope {
  readonly matterRef: string
  readonly workspaceRoot: string
}

/**
 * Who is calling, as three facts that must not be collapsed.
 *
 * `no-context` and `no-matter` look the same from a `string | undefined` parameter, and treating
 * them alike is exactly the bug an adversarial review found: a token refresh flips the context to
 * inactive mid-request, and "no matter named" was read as "no gate applies".
 */
export type { DraftCallerScope }

export interface EditDraftsStore {
  /** Ownership facts only — never text, never a path, never the source snapshot. */
  readonly scopeOf: (draftId: string) => EditDraftScope | undefined
  readonly list: (caller?: DraftCallerScope) => EditDraftStatus
  readonly create: (request: { readonly referenceId: string, readonly matterRef: string }) => Promise<EditDraftCreateOutcome>
  readonly prepareCreate: (request: { readonly referenceId: string, readonly matterRef: string }) => Promise<EditDraftCreatePreparation>
  readonly update: (request: { readonly draftId: string, readonly proposedText: string, readonly caller?: DraftCallerScope }) => EditDraftUpdateOutcome
  readonly diff: (request: { readonly draftId: string, readonly caller?: DraftCallerScope }) => Promise<EditDraftDiffOutcome>
  readonly prepareWriteback: (request: { readonly draftId: string, readonly caller?: DraftCallerScope }) => Promise<EditDraftPrepareWritebackOutcome>
  readonly writeback: (request: { readonly draftId: string, readonly confirmationId?: string, readonly action?: 'undo', readonly caller?: DraftCallerScope }) => Promise<EditDraftWritebackOutcome>
}

interface EditDraftRecord {
  readonly draftId: string
  readonly matterRef: string
  readonly workspaceRoot: string
  readonly path: string
  readonly name: string
  readonly absolutePath: string
  /** The version this draft was generated from; a later change never rewrites it. */
  readonly basedVersion: string
  readonly basedText: string
  proposedText: string
  readonly createdAt: string
  updatedAt: string
  sourceState: EditDraftView['sourceState']
  lastCurrentVersion: string | null
  confirmationId: string | null
  writeback: EditDraftWritebackState
}

const digestOf = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

/** Controlled view: path/version/state plus the user's own working copy — never the workspace
 *  root, never the source snapshot, never a payload shape. */
function view(record: EditDraftRecord): EditDraftView {
  return {
    draftId: record.draftId,
    matterRef: record.matterRef,
    path: record.path,
    name: record.name,
    proposedText: record.proposedText,
    basedVersion: record.basedVersion,
    generatedBy: 'file-observation',
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    sourceCharacters: record.basedText.length,
    proposedCharacters: record.proposedText.length,
    sourceState: record.sourceState,
    writeback: record.writeback,
  }
}

/** The wire's own line rule ("a final \n terminates the last line"), applied to both sides of a
 *  comparison so a trailing newline in either text is never an invented empty line. */
function linesOf(text: string): string[] {
  const lines = text.split('\n')
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Line diff with the common prefix kept as context; bounded callers slice the result. */
function diffLines(based: readonly string[], proposed: readonly string[]): readonly EditDraftDiffLine[] {
  if (based.length * proposed.length > EDIT_DRAFT_DIFF_CELL_BUDGET) {
    return [
      ...based.map((text): EditDraftDiffLine => ({ kind: 'remove', text })),
      ...proposed.map((text): EditDraftDiffLine => ({ kind: 'add', text })),
    ]
  }
  const n = based.length
  const m = proposed.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i]![j] = based[i] === proposed[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const out: EditDraftDiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (based[i] === proposed[j]) {
      out.push({ kind: 'context', text: based[i]! })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ kind: 'remove', text: based[i]! })
      i += 1
    } else {
      out.push({ kind: 'add', text: proposed[j]! })
      j += 1
    }
  }
  while (i < n) out.push({ kind: 'remove', text: based[i++]! })
  while (j < m) out.push({ kind: 'add', text: proposed[j++]! })
  return out
}

export function createEditDrafts(callBridge: BridgeCaller, deps: EditDraftsDeps): EditDraftsStore {
  const records: EditDraftRecord[] = []
  for (const row of loadPersistedArray<EditDraftRecord>(deps.filePath, 'records')) {
    if (row && typeof row.draftId === 'string' && typeof row.matterRef === 'string') {
      records.push({
        ...row,
        confirmationId: null,
        writeback: row.writeback?.state === 'prepared' ? { state: 'none' } : (row.writeback ?? { state: 'none' }),
      })
    }
  }
  const persist = (): WriteResult => savePersistedArray(deps.filePath, 'records', records)
  const indexOf = (draftId: string): number => records.findIndex((entry) => entry.draftId === draftId)

  /**
   * Resolve one draft's owner. Returns undefined for an unknown id and for a record whose
   * matter cannot be named — both collapse to the same refusal at every call site, so the
   * routes cannot enumerate drafts from another matter by probing ids.
   */
  const scopeOf = (draftId: string): EditDraftScope | undefined => {
    const index = indexOf(draftId)
    if (index === -1) return undefined
    const record = records[index]!
    return record.matterRef === '' ? undefined : { matterRef: record.matterRef, workspaceRoot: record.workspaceRoot }
  }

  /**
   * The one ownership gate the four id-addressed routes share.
   *
   * `caller` is the calling assembly's matter scope, as three distinct facts — and the
   * distinction is the whole point:
   *
   *   - `no-context`  — the assembly has no context concept at all (fixture and test wiring).
   *                     The id alone resolves, exactly as it did before this gate existed.
   *   - `no-matter`   — the assembly HAS a context but no matter is selected right now. This is
   *                     reachable in production: a token refresh invalidates the active matter
   *                     context before the same request reaches dispatch (index.ts), and
   *                     clear-default on the active matter does the same. These four routes do
   *                     not pass through projection-read admission, so this gate is the only
   *                     one they meet — and a route that cannot name its caller's matter must
   *                     not act. It fails closed.
   *   - `matter`      — compare against the draft's recorded owner.
   *
   * An earlier version collapsed `no-context` and `no-matter` into one "no matterRef → allow"
   * branch. An adversarial review found it: with the context inactive, `update` rewrote another
   * matter's proposed text and `prepare-writeback` minted a confirmation card for it.
   */
  const ownsDraft = (draftId: string, caller: DraftCallerScope): boolean => {
    if (caller.kind === 'no-context') return true
    if (caller.kind === 'no-matter') return false
    const scope = scopeOf(draftId)
    return scope !== undefined && scope.matterRef === caller.matterRef
  }

  const statOf = async (workspaceRoot: string, path: string): Promise<{ readonly ok: true, readonly version: string } | { readonly ok: false, readonly code: string }> => {
    const answer = await callBridgeAnswer(callBridge, 'workspaceFiles/stat', [{ workspaceRoot, path }])
    if (!answer.ok) return { ok: false, code: answer.code ?? 'bridge-answer-unrecognised' }
    const version = readString(answer.result, 'version')
    return version === undefined ? { ok: false, code: 'bridge-answer-unrecognised' } : { ok: true, version }
  }

  /** The intent the writeback confirmation is bound to: the draft, its based version and the
   *  digest of exactly the proposed bytes the card previewed. */
  const intentOf = (record: EditDraftRecord): SageActionIntentV2 => ({
    matterId: record.matterRef,
    revisionId: `file:${record.path}@${record.basedVersion}`,
    actionType: 'writeback-source-file',
    actionScope: 'matter',
    payload: { path: record.path, basedVersion: record.basedVersion, proposedDigest: digestOf(record.proposedText) },
    origin: 'renderer-action',
  })

  const retirePrepared = (record: EditDraftRecord): void => {
    if (record.confirmationId !== null) {
      deps.confirmations.store.retire(record.confirmationId)
      record.confirmationId = null
    }
  }

  const impactOf = (record: EditDraftRecord): EditDraftImpact => {
    const lines = diffLines(linesOf(record.basedText), linesOf(record.proposedText))
    return {
      addedLines: lines.filter((line) => line.kind === 'add').length,
      removedLines: lines.filter((line) => line.kind === 'remove').length,
      proposedCharacters: record.proposedText.length,
    }
  }

  const prepareCreate: EditDraftsStore['prepareCreate'] = async (request) => {
    const reference = deps.references().find((entry) => entry.referenceId === request.referenceId)
    if (reference === undefined) return { state: 'refused', code: 'reference-not-found' }
    // The reference's own version is the basis: a reference that already moved on refuses here
    // rather than silently re-basing the draft onto newer content.
    const stat = await statOf(reference.workspaceRoot, reference.path)
    if (!stat.ok) return { state: 'refused', code: stat.code }
    if (stat.version !== reference.version) return { state: 'refused', code: 'source-changed' }
    const answer = await callBridgeAnswer(callBridge, 'workspaceFiles/read', [{
      workspaceRoot: reference.workspaceRoot,
      path: reference.path,
      range: { offset: 1, limit: EDIT_DRAFT_MAX_LINES },
    }])
    if (!answer.ok) return { state: 'refused', code: answer.code ?? 'bridge-answer-unrecognised' }
    const text = (answer.result as { text?: unknown } | null | undefined)?.text
    const readVersion = readString(answer.result, 'version')
    const eof = (answer.result as { eof?: unknown } | null | undefined)?.eof
    if (typeof text !== 'string' || readVersion === undefined || typeof eof !== 'boolean') {
      return { state: 'refused', code: 'bridge-answer-unrecognised' }
    }
    // A file the bounded page cannot finish is refused whole: a half-file draft would diff a lie.
    if (!eof) return { state: 'refused', code: 'draft-source-too-large' }
    if (readVersion !== reference.version) return { state: 'refused', code: 'source-changed' }
    const record: EditDraftRecord = {
      draftId: deps.nextId(),
      matterRef: request.matterRef,
      workspaceRoot: reference.workspaceRoot,
      path: reference.path,
      name: reference.path.split('/').pop() ?? reference.path,
      absolutePath: reference.absolutePath,
      basedVersion: reference.version,
      basedText: text,
      proposedText: text,
      createdAt: deps.now(),
      updatedAt: deps.now(),
      sourceState: 'unchanged',
      lastCurrentVersion: reference.version,
      confirmationId: null,
      writeback: { state: 'none' },
    }
    let committed = false
    return {
      state: 'prepared',
      commit: () => {
        if (committed) return { state: 'refused', code: 'edit-draft-preparation-consumed' }
        committed = true
        records.push(record)
        if (!persist().ok) {
          records.pop()
          committed = false
          return { state: 'refused', code: 'persistence-unavailable' }
        }
        return { state: 'created', draft: view(record) }
      },
    }
  }

  return {
    scopeOf,
    /**
     * The state slot's read. Matter-scoped on the same three-way rule as the write gate:
     *
     *   no-context → every record (fixture and test wiring has no matter concept)
     *   matter     → only that matter's records
     *   no-matter  → `unavailable`, never the full list
     *
     * The view carries `matterRef` and `proposedText`, so returning every record while one
     * matter is selected published the *text* of other matters' drafts to the renderer. The
     * `scopedOr` guard added earlier only covered the inactive case; an active context still
     * read the whole shelf.
     */
    list: (caller: DraftCallerScope = { kind: 'no-context' }) => {
      if (caller.kind === 'no-matter') return { state: 'unavailable' as const, drafts: [] }
      const rows = caller.kind === 'no-context'
        ? records
        : records.filter((record) => record.matterRef === caller.matterRef)
      return { state: 'read' as const, drafts: rows.map(view) }
    },
    prepareCreate,
    async create(request) {
      const preparation = await prepareCreate(request)
      return preparation.state === 'prepared' ? preparation.commit() : preparation
    },

    update(request) {
      const index = indexOf(request.draftId)
      // An unknown id and another matter's id answer the same code: the caller must not be able
      // to tell "not yours" from "does not exist".
      if (index === -1 || !ownsDraft(request.draftId, request.caller ?? { kind: 'no-context' })) {
        return { state: 'refused', code: 'draft-not-found' }
      }
      if (request.proposedText.length > EDIT_DRAFT_MAX_CHARACTERS) return { state: 'refused', code: 'draft-proposed-too-large' }
      const record = records[index]!
      // A new proposal is a new action identity: any prepared card for the old bytes is retired.
      retirePrepared(record)
      const prev = { proposedText: record.proposedText, updatedAt: record.updatedAt, writeback: record.writeback }
      record.proposedText = request.proposedText
      record.updatedAt = deps.now()
      record.writeback = { state: 'none' }
      if (!persist().ok) {
        Object.assign(record, prev)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      return { state: 'updated', draft: view(record) }
    },

    async diff(request) {
      const index = indexOf(request.draftId)
      if (index === -1 || !ownsDraft(request.draftId, request.caller ?? { kind: 'no-context' })) {
        return { state: 'refused', code: 'draft-not-found' }
      }
      const record = records[index]!
      const stat = await statOf(record.workspaceRoot, record.path)
      if (!stat.ok) {
        record.sourceState = 'not-readable'
        record.lastCurrentVersion = null
      } else if (stat.version === record.basedVersion) {
        record.sourceState = 'unchanged'
        record.lastCurrentVersion = stat.version
      } else {
        record.sourceState = 'changed'
        record.lastCurrentVersion = stat.version
      }
      const lines = diffLines(linesOf(record.basedText), linesOf(record.proposedText))
      const diff: EditDraftDiff = {
        draftId: record.draftId,
        basedVersion: record.basedVersion,
        currentVersion: record.lastCurrentVersion,
        sourceChanged: record.sourceState === 'changed',
        addedLines: lines.filter((line) => line.kind === 'add').length,
        removedLines: lines.filter((line) => line.kind === 'remove').length,
        lines: lines.slice(0, EDIT_DRAFT_DIFF_MAX_LINES),
        truncated: lines.length > EDIT_DRAFT_DIFF_MAX_LINES,
      }
      return { state: 'read', diff }
    },

    async prepareWriteback(request) {
      const index = indexOf(request.draftId)
      if (index === -1 || !ownsDraft(request.draftId, request.caller ?? { kind: 'no-context' })) {
        return { state: 'refused', draftId: request.draftId, code: 'draft-not-found' }
      }
      const record = records[index]!
      if (record.basedText === record.proposedText) {
        return { state: 'refused', draftId: request.draftId, code: 'draft-unchanged' }
      }
      const stat = await statOf(record.workspaceRoot, record.path)
      if (!stat.ok) {
        record.sourceState = 'not-readable'
        record.lastCurrentVersion = null
        return { state: 'refused', draftId: request.draftId, code: 'source-unreadable' }
      }
      if (stat.version !== record.basedVersion) {
        record.sourceState = 'changed'
        record.lastCurrentVersion = stat.version
        retirePrepared(record)
        record.writeback = { state: 'refused', code: 'writeback-source-changed' }
        return { state: 'refused', draftId: request.draftId, code: 'writeback-source-changed' }
      }
      record.sourceState = 'unchanged'
      record.lastCurrentVersion = stat.version
      // Card and record come from the shared store, so the credential the confirm gate consumes
      // is exactly the one this preview minted — bound to the based version and proposed bytes.
      const intent = intentOf(record)
      const stored = deps.confirmations.store.prepare(intent, deps.confirmations.facts(intent))
      const card: EditDraftWritebackCard = {
        confirmationId: stored.confirmationId,
        preparedAt: deps.now(),
        target: { matterRef: record.matterRef, draftId: record.draftId, path: record.path },
        action: 'writeback-source-file',
        targetVersion: record.basedVersion,
        currentVersion: stat.version,
        impact: impactOf(record),
        costEstimate: stored.costEstimate,
        effect: 'not-yet-happened',
      }
      record.confirmationId = stored.confirmationId
      record.writeback = {
        state: 'prepared',
        confirmationId: stored.confirmationId,
        preparedAt: card.preparedAt,
        targetVersion: card.targetVersion,
        currentVersion: stat.version,
        impact: card.impact,
      }
      return { state: 'prepared', draftId: record.draftId, card }
    },

    async writeback(request) {
      const index = indexOf(request.draftId)
      if (index === -1 || !ownsDraft(request.draftId, request.caller ?? { kind: 'no-context' })) {
        return { state: 'refused', draftId: request.draftId, code: 'draft-not-found' }
      }
      const record = records[index]!
      if (request.action === 'undo') {
        if (record.writeback.state !== 'written') {
          return { state: 'refused', draftId: request.draftId, code: 'writeback-undo-not-written' }
        }
        const undo = deps.undoWriteback
        if (undo === undefined) {
          return { state: 'not-ready', draftId: request.draftId, code: 'writeback-unavailable' }
        }
        let undoAnswer: EditDraftWritebackAnswer | { readonly failed: true }
        try {
          undoAnswer = await undo({
            draftId: record.draftId,
            matterRef: record.matterRef,
            path: record.path,
            absolutePath: record.absolutePath,
          })
        } catch {
          undoAnswer = { failed: true }
        }
        if ('receiptRef' in undoAnswer) {
          record.writeback = { state: 'undone', receiptRef: undoAnswer.receiptRef }
          persist()
          return { state: 'undone', draftId: record.draftId, receiptRef: undoAnswer.receiptRef }
        }
        if ('denied' in undoAnswer) {
          return { state: 'refused', draftId: request.draftId, code: undoAnswer.denied }
        }
        return { state: 'unknown', draftId: request.draftId, code: 'outcome' in undoAnswer ? undoAnswer.code : 'writeback-executor-failed' }
      }
      const stat = await statOf(record.workspaceRoot, record.path)
      if (!stat.ok) {
        record.sourceState = 'not-readable'
        record.lastCurrentVersion = null
        return { state: 'refused', draftId: request.draftId, code: 'source-unreadable' }
      }
      if (stat.version !== record.basedVersion) {
        // The source moved on: the prepared card dies here and never comes back (US-126).
        record.sourceState = 'changed'
        record.lastCurrentVersion = stat.version
        retirePrepared(record)
        record.writeback = { state: 'refused', code: 'writeback-source-changed' }
        return { state: 'refused', draftId: request.draftId, code: 'writeback-source-changed' }
      }
      // The write port is checked before the confirmation is spent: an unwired port answers
      // not-ready and the prepared card stays unconsumed for the day the port exists.
      const execute = deps.executeWriteback
      if (execute === undefined) {
        record.writeback = { state: 'not-ready', code: 'writeback-unavailable' }
        return { state: 'not-ready', draftId: request.draftId, code: 'writeback-unavailable' }
      }
      const intent = intentOf(record)
      const verdict = deps.confirmations.store.consume(intent, request.confirmationId, deps.confirmations.facts(intent))
      if (!verdict.ok) {
        record.writeback = { state: 'refused', code: verdict.code }
        return { state: 'refused', draftId: request.draftId, code: verdict.code }
      }
      record.confirmationId = null
      let answer: EditDraftWritebackAnswer | { readonly failed: true }
      try {
        answer = await execute({
          matterRef: record.matterRef,
          path: record.path,
          absolutePath: record.absolutePath,
          targetVersion: record.basedVersion,
          proposedText: record.proposedText,
        }, { draftId: record.draftId })
      } catch {
        // A throwing executor says nothing about what landed: unknown, never failed.
        answer = { failed: true }
      }
      if ('receiptRef' in answer) {
        record.writeback = { state: 'written', receiptRef: answer.receiptRef }
        persist()
        return { state: 'written', draftId: record.draftId, receiptRef: answer.receiptRef }
      }
      if ('outcome' in answer) {
        record.writeback = { state: 'unknown', code: answer.code }
        persist()
        return { state: 'unknown', draftId: record.draftId, code: answer.code }
      }
      if ('denied' in answer) {
        record.writeback = { state: 'refused', code: answer.denied }
        persist()
        return { state: 'refused', draftId: record.draftId, code: answer.denied }
      }
      record.writeback = { state: 'unknown', code: 'writeback-executor-failed' }
      persist()
      return { state: 'unknown', draftId: record.draftId, code: 'writeback-executor-failed' }
    },
  }
}
