/**
 * R5: the device-local acceptance ledger.
 *
 * One sealed document at `<root>/acceptance/decisions.v1` (schema `sage.acceptance.v1`, mode 0600,
 * shared device key with the draft store), written with one atomic rename. The ledger holds two
 * facts per matter: the decisions the user actually took, and — after an acceptance that named a
 * version — the locked artifact version.
 *
 * The rule this store exists to keep: nothing here is derived from a turn ending. A decision is
 * written only when the user took it; a lock is written only from an `accepted` decision that
 * named a version; and once a matter is locked, every later decision for it is refused by name.
 */
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type {
  AcceptanceDecideOutcome,
  AcceptanceDecision,
  AcceptanceDecisionRequest,
  AcceptanceLock,
  AcceptanceStatus,
} from '../../appservice/contracts.js'

import type { HumanRoleRef, RecordOutcomeReviewInput } from '../../domain/business-matter.js'
import type { MatterLifecycleEvents, MatterLifecycleResult } from './matter-lifecycle-events.js'
import { createDeviceSealer, readSealedDocument } from './draft-store.js'
import { isRecord, parseArrayStrict } from '../../base/record.js'

const FILE_VERSION = 'sage.acceptance.v1'
// shortcut: the ledger keeps every decision and refuses to read past 256 KiB (one sealed document,
// no paging). Add compaction or per-matter files when a long-lived root approaches that size.
const MAX_FILE_BYTES = 256 * 1024

export interface AcceptanceLedger {
  readonly decisions: readonly AcceptanceDecision[]
  readonly locks: readonly AcceptanceLock[]
}

interface ReceiptBinding {
  readonly decisionId: string
  readonly context: AcceptanceReceiptContext
}

interface StoredAcceptanceLedger extends AcceptanceLedger {
  readonly receiptBindings: readonly ReceiptBinding[]
}

export interface AcceptanceStoreDeps {
  readonly file: string
  readonly now: () => string
  /** One decision id; the caller supplies the random source so tests stay deterministic. */
  readonly nextId: () => string
  readonly randomKey: () => Buffer
  readonly lifecycle?: AcceptanceLifecyclePort | undefined
}

export type AcceptanceLifecyclePort = Pick<MatterLifecycleEvents, 'current' | 'record'> & Partial<Pick<MatterLifecycleEvents, 'inspect'>>

/** The caller must establish these bindings in main; they are not accepted from the renderer. */
export interface AcceptanceReceiptContext {
  readonly matterRef: string
  readonly revisionId: string
  readonly actor: HumanRoleRef
  readonly artifactVersion: string
  readonly artifactId: string
  readonly attemptId: string
  readonly digest: string
  readonly evidenceRefs: readonly string[]
}

export type AcceptanceLifecycleResult = MatterLifecycleResult | { readonly kind: 'unavailable' }
type InternalAcceptanceOutcome = Exclude<AcceptanceDecideOutcome, { state: 'saved' }> |
  (Extract<AcceptanceDecideOutcome, { state: 'saved' }> & { readonly receipt?: AcceptanceLifecycleResult })

export interface AcceptanceStore {
  readonly snapshot: () => AcceptanceStatus
  readonly decide: (request: AcceptanceDecisionRequest, context?: AcceptanceReceiptContext) => InternalAcceptanceOutcome
  readonly acceptanceRecordReceipt: (decisionId: string, context: AcceptanceReceiptContext) => AcceptanceLifecycleResult
  readonly recordOutcomeReview: (matterRef: string, revisionId: string, input: RecordOutcomeReviewInput) => AcceptanceLifecycleResult
}

function parseDecision(value: unknown): AcceptanceDecision | null {
  if (!isRecord(value)) return null
  const { decisionId, matterRef, outcome, reason, artifactVersion, decidedAt } = value
  if (typeof decisionId !== 'string' || decisionId === '' || decisionId.length > 128) return null
  if (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256) return null
  if (outcome !== 'accepted' && outcome !== 'returned') return null
  if (typeof reason !== 'string' || reason.length > 2000) return null
  if (outcome === 'returned' && reason.trim() === '') return null
  if (artifactVersion !== null && (typeof artifactVersion !== 'string' || artifactVersion === '' || artifactVersion.length > 256)) return null
  if (typeof decidedAt !== 'string' || decidedAt === '') return null
  return { decisionId, matterRef, outcome, reason, artifactVersion, decidedAt }
}

function parseLock(value: unknown): AcceptanceLock | null {
  if (!isRecord(value)) return null
  const { matterRef, artifactVersion, lockedAt } = value
  if (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256) return null
  if (typeof artifactVersion !== 'string' || artifactVersion === '' || artifactVersion.length > 256) return null
  if (typeof lockedAt !== 'string' || lockedAt === '') return null
  return { matterRef, artifactVersion, lockedAt }
}

function parseReceiptContext(value: unknown): AcceptanceReceiptContext | null {
  if (!isRecord(value) || !isRecord(value.actor) || value.actor.kind !== 'human' ||
      typeof value.actor.roleRef !== 'string' || value.actor.roleRef.trim() === '' ||
      typeof value.matterRef !== 'string' || value.matterRef.trim() === '' ||
      typeof value.artifactVersion !== 'string' || value.artifactVersion.trim() === '' ||
      typeof value.revisionId !== 'string' || value.revisionId.trim() === '' ||
      typeof value.artifactId !== 'string' || value.artifactId.trim() === '' ||
      typeof value.attemptId !== 'string' || value.attemptId.trim() === '' ||
      typeof value.digest !== 'string' || value.digest.trim() === '' ||
      !Array.isArray(value.evidenceRefs) || value.evidenceRefs.length === 0 ||
      value.evidenceRefs.some(ref => typeof ref !== 'string' || ref.trim() === '') ||
      new Set(value.evidenceRefs).size !== value.evidenceRefs.length) return null
  return {
    matterRef: value.matterRef, artifactVersion: value.artifactVersion, revisionId: value.revisionId,
    actor: { kind: 'human', roleRef: value.actor.roleRef }, artifactId: value.artifactId,
    attemptId: value.attemptId, digest: value.digest, evidenceRefs: [...value.evidenceRefs] as string[],
  }
}

function matchesDecision(decision: AcceptanceDecision, context: AcceptanceReceiptContext): boolean {
  return decision.matterRef === context.matterRef && decision.artifactVersion !== null &&
    decision.artifactVersion === context.artifactVersion && decision.reason.trim() !== '' &&
    /^[A-Za-z0-9:._-]+$/u.test(decision.decisionId)
}

function sameReceiptContext(a: AcceptanceReceiptContext, b: AcceptanceReceiptContext): boolean {
  return a.matterRef === b.matterRef && a.artifactVersion === b.artifactVersion &&
    a.revisionId === b.revisionId && a.actor.roleRef === b.actor.roleRef &&
    a.artifactId === b.artifactId && a.attemptId === b.attemptId && a.digest === b.digest &&
    a.evidenceRefs.length === b.evidenceRefs.length && a.evidenceRefs.every((ref, i) => ref === b.evidenceRefs[i])
}

function parseReceiptBinding(value: unknown): ReceiptBinding | null {
  if (!isRecord(value) || typeof value.decisionId !== 'string') return null
  const context = parseReceiptContext(value.context)
  return context === null ? null : { decisionId: value.decisionId, context }
}

const EMPTY_LEDGER: StoredAcceptanceLedger = { decisions: [], locks: [], receiptBindings: [] }

export function createAcceptanceStore(deps: AcceptanceStoreDeps): AcceptanceStore {
  const directory = join(deps.file, '..')
  const sealer = createDeviceSealer({ keyFile: join(directory, '.device-key'), directory, randomKey: deps.randomKey })

  /** `null` is the named unavailable state: every non-absent failure folds here, never to empty. */
  const read = (): StoredAcceptanceLedger | null => {
    const opened = readSealedDocument(deps.file, sealer, FILE_VERSION, MAX_FILE_BYTES)
    if (opened === 'absent') return EMPTY_LEDGER
    if (opened === null) return null
    const decisions = parseArrayStrict(opened.decisions, parseDecision)
    const locks = decisions === null ? null : parseArrayStrict(opened.locks, parseLock)
    const receiptBindings = opened.receiptBindings === undefined ? [] : parseArrayStrict(opened.receiptBindings, parseReceiptBinding)
    if (decisions === null || locks === null || receiptBindings === null ||
        new Set(receiptBindings.map(binding => binding.decisionId)).size !== receiptBindings.length ||
        receiptBindings.some(binding => {
          const matches = decisions.filter(decision => decision.decisionId === binding.decisionId)
          return matches.length !== 1 || !matchesDecision(matches[0]!, binding.context)
        })) return null
    return { decisions, locks, receiptBindings }
  }

  const write = (ledger: StoredAcceptanceLedger): boolean => {
    try {
      const sealed = sealer.seal({ schemaVersion: FILE_VERSION, decisions: ledger.decisions, locks: ledger.locks, receiptBindings: ledger.receiptBindings })
      return sealed.byteLength <= MAX_FILE_BYTES && writeAtomicBytes0600(deps.file, sealed).ok
    } catch {
      return false
    }
  }

  const recordReceipt = (decision: AcceptanceDecision, context: AcceptanceReceiptContext): AcceptanceLifecycleResult => {
    const lifecycle = deps.lifecycle
    if (lifecycle === undefined) return { kind: 'unavailable' }
    // The saved local version is a caller-supplied binding, not a canonical artifact ID.
    if (!matchesDecision(decision, context)) return { kind: 'blocked' }
    try {
      const inspection = lifecycle.inspect?.(context.matterRef)
      if (inspection?.kind === 'not-found') return { kind: 'blocked' }
      if (inspection?.kind === 'pending') return { kind: 'pending' }
      const state = inspection?.kind === 'loaded' ? inspection.state : lifecycle.current(context.matterRef)
      if (state === undefined) return { kind: 'pending' }
      const artifact = state.artifacts.find(item => item.artifactId === context.artifactId && item.revisionId === context.revisionId)
      if (state.matterId !== decision.matterRef || state.responsibleParty.kind !== 'human' ||
          state.responsibleParty.roleRef !== context.actor.roleRef || artifact === undefined ||
          artifact.attemptId !== context.attemptId || artifact.digest !== context.digest) return { kind: 'blocked' }
      const receiptId = `acceptance-receipt-${decision.decisionId}`
      // Replay may happen after the stage or revision changed. The lifecycle port validates
      // the complete original command fingerprint, not just the receipt ID.
      const prior = state.receipts.find(item => item.receiptId === receiptId)
      if (prior === undefined && (state.currentRevisionId !== context.revisionId ||
          state.stage !== 'artifact-receipt' || state.conclusion !== undefined ||
          state.artifacts.at(-1)?.artifactId !== context.artifactId)) return { kind: 'blocked' }
      return lifecycle.record(context.matterRef, context.revisionId, {
        type: 'receipt-recorded',
        input: {
          eventId: `acceptance:receipt:${decision.decisionId}`,
          occurredAt: decision.decidedAt,
          receiptId,
          artifactId: context.artifactId,
          verdict: decision.outcome === 'accepted' ? 'accepted' : 'rejected',
          actor: context.actor,
          reason: decision.reason,
          evidenceRefs: context.evidenceRefs,
        },
      })
    } catch {
      // A failed read or uncertain append is not proof that no event was committed.
      return { kind: 'pending' }
    }
  }

  return {
    snapshot() {
      const ledger = read()
      return ledger === null
        ? { state: 'unavailable', reason: 'acceptance-store-unavailable' }
        : { state: 'read', decisions: ledger.decisions, locks: ledger.locks }
    },
    decide(request, context) {
      // The route rejects a blank reason with 400; the store repeats the rule so no other caller
      // (a future port, a test harness) can write a `returned` without one.
      if (request.outcome === 'returned' && request.reason.trim() === '') {
        return { state: 'refused', code: 'acceptance-reason-required' }
      }
      if (request.lock === true && (request.outcome !== 'accepted' || request.artifactVersion === null)) {
        return { state: 'refused', code: 'acceptance-invalid' }
      }
      const ledger = read()
      if (ledger === null) return { state: 'unavailable', reason: 'acceptance-store-unavailable' }
      if (ledger.locks.some((lock) => lock.matterRef === request.matterRef)) {
        return { state: 'refused', code: 'acceptance-locked' }
      }
      const decidedAt = deps.now()
      const decision: AcceptanceDecision = {
        decisionId: `acceptance-${deps.nextId()}`,
        matterRef: request.matterRef,
        outcome: request.outcome,
        reason: request.reason,
        artifactVersion: request.artifactVersion,
        decidedAt,
      }
      if (ledger.decisions.some(item => item.decisionId === decision.decisionId)) {
        return { state: 'refused', code: 'acceptance-invalid' }
      }
      const lock = request.lock === true && request.artifactVersion !== null
        ? { matterRef: request.matterRef, artifactVersion: request.artifactVersion, lockedAt: decidedAt }
        : null
      const parsedContext = context === undefined ? null : parseReceiptContext(context)
      const binding = parsedContext !== null && matchesDecision(decision, parsedContext)
        ? { decisionId: decision.decisionId, context: parsedContext }
        : null
      // The first context and local decision share the same atomic sealed write.
      const next: StoredAcceptanceLedger = {
        decisions: [...ledger.decisions, decision],
        locks: lock === null ? ledger.locks : [...ledger.locks, lock],
        receiptBindings: binding === null ? ledger.receiptBindings : [...ledger.receiptBindings, binding],
      }
      if (!write(next)) return { state: 'unavailable', reason: 'acceptance-store-unavailable' }
      if (context === undefined) return { state: 'saved', decision, lock }
      return { state: 'saved', decision, lock, receipt: binding === null ? { kind: 'blocked' } : recordReceipt(decision, binding.context) }
    },
    acceptanceRecordReceipt(decisionId, context) {
      const ledger = read()
      if (ledger === null) return { kind: 'unavailable' }
      const decision = ledger.decisions.find(item => item.decisionId === decisionId)
      const binding = ledger.receiptBindings.find(item => item.decisionId === decisionId)
      const requestedContext = parseReceiptContext(context)
      if (decision === undefined || binding === undefined || requestedContext === null ||
          !sameReceiptContext(binding.context, requestedContext)) return { kind: 'blocked' }
      return recordReceipt(decision, binding.context)
    },
    recordOutcomeReview(matterRef, revisionId, input) {
      if (deps.lifecycle === undefined) return { kind: 'unavailable' }
      if (typeof input?.eventId !== 'string' || !/^[A-Za-z0-9:._-]+$/u.test(input.eventId) ||
          !Array.isArray(input.evidence) || input.evidence.length === 0) return { kind: 'blocked' }
      try {
        return deps.lifecycle.record(matterRef, revisionId, { type: 'matter-outcome-reviewed', input })
      } catch {
        return { kind: 'pending' }
      }
    },
  }
}
