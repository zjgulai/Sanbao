/** Ticket 041 (US-197~199): the external-authorization waits over the host approval relay.
 *
 * The rules the ticket names:
 *
 * - **A pending wait is the live relay registry** (`session/approvals`): a wait exists exactly
 *   while the base's `approval/request` waterfall is blocked on the shell — nothing here invents
 *   a card. The card carries the requested scope (tool) and the asker's source note; it reads as
 *   WAITING — never as failed, never as approved (US-197/198).
 * - **未获授权不派发依赖动作** is the base's own enforcement: the tool call stays blocked until an
 *   answerer returns a closed outcome. This store only submits the user's decision — the two
 *   words `allowed-once` (the base's sole, one-shot grant) and `rejected` — and never manufactures
 *   a grant on any path, including failures (failures stay `unknown`, verify-only).
 * - **Withdrawal is one named request** (US-198): it aborts the asker's own signal; the base then
 *   settles the wait `cancelled` and discards any late answer. A wait without a signal is refused
 *   as not-withdrawable — the surface is told the truth instead of pretending.
 * - **A vanished wait is 失效, and old waits never become execution conditions** (US-199): a
 *   pending card that leaves the list without our decision is preserved as 已失效 (reason:
 *   stopped / gone); a decision receipt turns `effective` ONLY on the durable `approval/decided`
 *   evidence in the session log, `lapsed` when the log shows the wait was withdrawn/aborted —
 *   and `unknown` (verify-only) when the bridge never confirmed — never "approved" without
 *   evidence, and never silently converted.
 */

import type {
  ApprovalAnswerOutcome,
  ApprovalCardView,
  ApprovalGrantRevokeOutcome,
  ApprovalGrantScope,
  ApprovalGrantView,
  ApprovalLapsedView,
  ApprovalReceiptState,
  ApprovalReceiptView,
  ApprovalStatus,
  ApprovalWithdrawOutcome,
} from '../../appservice/contracts.js'
import type { ApprovalGrantStore } from '../authority/approval-grants.js'
import {
  capabilityLeaseProductSlugForTool,
  computeCapabilityLeaseKey,
  type CapabilityLeaseTuple,
  type ScopedCapabilityLeaseStore,
} from '../authority/scoped-capability-lease.js'
import { summarizeApprovalRisk } from '../../base/expert-tool-policy-core.js'
import { readSessionPages, type SessionPageChainEvent } from './session-page-chain.js'
import { toolArgumentsOf } from './session-channel-fold.js'
import { deriveApprovalSummary } from './approval-summary.js'
import { buildC07Record, decideToolPermission, toolEffect } from '../../domain/tool-authorization.js'
import { c07LedgerPathFromBindings, createC07Ledger } from '../security/c07-ledger.js'
import { runWindows } from './session-run-window.js'
import { readSessionBindings } from './session-bindings.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'
import type { BusinessActionsStore } from './business-actions.js'

const PAGE_MESSAGES = 200
const MAX_CARDS = 8
const MAX_LAPSED = 8
const MAX_RECEIPTS = 32
const MAX_MATTERS = 8
const MAX_ID_CHARS = 128
const MAX_TOOL_CHARS = 256
const MAX_REASON_CHARS = 4096

export interface ApprovalsDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
  readonly now: () => string
  /** Ticket 007's pause truth: while paused, an answer cannot be dispatched. */
  readonly pending?: { isPaused(matterRef: string): boolean }
  /** Reports each pending card the first read observes it. The relay pending list is the
   *  authority, so this fires for real waits only; a throwing observer never breaks the read.
   *  Fires AFTER `lastPending` updates so an observer may answer the same wait. */
  readonly onNewPending?: (event: {
    readonly matterRef: string
    readonly requestId: string
    readonly toolName: string
    readonly reason: string | null
    readonly turnTainted?: boolean
  }) => void
  /** W3: persisted 30m 4-tuple capability leases issued by accepted non-destructive approvals. */
  readonly capabilityLeases?: ScopedCapabilityLeaseStore
  /** B03: the device-local grant ledger — `read` lists the grants relevant to the matter,
   *  `revokeGrant` retires one. Absent means the surface omits grants entirely. */
  readonly grants?: ApprovalGrantStore
  /** B03: resolves the matter's trusted default workspace root for grant filtering. */
  readonly workspaceRootOf?: (matterRef: string) => string | undefined
  /** B03: fired after an accepted `allowed-once` answer that carried grantScopes — the caller
   *  verifies each scope's ref against the matter's own facts and registers the ledger
   *  entries. A throwing observer never breaks the answer. */
  readonly onGrantScopes?: (input: {
    readonly scopes: readonly ApprovalGrantScope[]
    readonly matterRef: string
    readonly requestId: string
    readonly toolName: string
  }) => void
  /** SAGE-W5-04: fired after an ACCEPTED `rejected` answer — the human supplied the correction
   *  reason (wrong action + ground truth). Throwing observers never break the answer. */
  readonly onRejected?: (input: {
    readonly matterRef: string
    readonly requestId: string
    readonly toolName: string
    readonly reason: string | null
    readonly via: 'user' | 'grant' | 'remote-im'
  }) => void
  /** T-W6-01: the local chat business-action waits. They ride the same approval surface and the
   *  same C07 observation, but their decision is executed by the business-action store. */
  readonly businessActions?: BusinessActionsStore
  /** Wave D8.5 (DSH): live session/workspace sandbox mode; `read-only` refuses write approvals. */
  readonly readSandboxMode?: () => 'workspace-write' | 'read-only'
}

export interface ApprovalsStore {
  readonly read: (input: { readonly matterRef: string }) => Promise<ApprovalStatus>
  readonly answer: (input: {
    readonly matterRef: string
    readonly requestId: string
    readonly outcome: 'allowed-once' | 'rejected'
    readonly grantScopes?: readonly ApprovalGrantScope[]
    /** W3: request a 30m 4-tuple capability lease on an accepted non-destructive `allowed-once`. */
    readonly capabilityLease?: boolean
    /** Internal only — the route parser never carries it; `grant` marks a ledger auto-answer,
     *  `remote-im` marks a verified remote IM decision (S054). */
    readonly via?: 'user' | 'grant' | 'remote-im'
  }) => Promise<ApprovalAnswerOutcome>
  readonly withdraw: (input: { readonly matterRef: string, readonly requestId: string }) => Promise<ApprovalWithdrawOutcome>
  readonly revokeGrant: (input: { readonly matterRef: string, readonly grantId: string }) => ApprovalGrantRevokeOutcome
}

interface ReceiptRecord {
  readonly requestId: string
  /** The wait's own scope, kept to re-find the durable `approval/asked` inside its run. */
  readonly toolName: string
  readonly callId: string | null
  readonly reason: string | null
  /** The run window the ask was bound to at read time; correlation never crosses it. */
  readonly runSeq: number | null
  outcome: 'allowed-once' | 'rejected' | 'withdrawn'
  state: ApprovalReceiptState
  readonly submittedAt: string
  code: string | null
  /** B03: `grant` = a recorded grant auto-answered this wait; `user` = an explicit decision;
   *  `remote-im` = a verified IM principal answered remotely (S054). */
  via: 'user' | 'grant' | 'remote-im'
}

/** A live card plus its main-private run binding and raw tool args (never part of the public DTO). */
interface CardRecord extends ApprovalCardView {
  readonly runSeq: number | null
}

interface ParsedRelayCard extends ApprovalCardView {
  readonly rawArgs?: Record<string, unknown>
}

interface MatterState {
  readonly receipts: ReceiptRecord[]
  readonly lapsed: ApprovalLapsedView[]
  lastPending: readonly CardRecord[]
}

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max && !value.includes('\u0000')
    ? value
    : null
}

const DECIDED_OUTCOMES = ['allowed-once', 'rejected', 'cancelled', 'unavailable'] as const

interface ApprovalEvidence {
  /** Durable asked id → its run window and requested scope. */
  readonly asks: readonly {
    readonly id: string
    readonly toolName: string
    readonly callId: string | null
    readonly reason: string | null
    readonly runSeq: number
  }[]
  /** Durable decided id → its run window and outcome. */
  readonly decisions: ReadonlyMap<string, { readonly outcome: (typeof DECIDED_OUTCOMES)[number], readonly runSeq: number }>
  /** Tool arguments keyed by callId from durable `tool/call` events (main-private only). */
  readonly toolArgs: ReadonlyMap<string, Record<string, unknown>>
  /** The newest run window without a turn end — the only run a live wait can belong to. */
  readonly openRunSeq: number | null
}

/** Correlate by the durable id inside the receipt's own run window.
 *
 *  `ApprovalService` mints its own id for `approval/asked` and never exposes it to the answerer;
 *  the Sage relay's request id is a different domain. Only the run-bound asked→decided pair is
 *  evidence. Zero or multiple matching asks prove nothing, so the receipt stays accepted. */
function evidenceOf(events: readonly SessionPageChainEvent[]): ApprovalEvidence {
  const asks: Array<{
    readonly id: string
    readonly toolName: string
    readonly callId: string | null
    readonly reason: string | null
    readonly runSeq: number
  }> = []
  const decisions = new Map<string, { outcome: (typeof DECIDED_OUTCOMES)[number], runSeq: number }>()
  const toolArgs = new Map<string, Record<string, unknown>>()
  const windows = runWindows(events)
  const last = windows[windows.length - 1]
  const openRunSeq = last !== undefined && !last.events.some((event) => event.type === 'turn/end') ? last.runSeq : null
  for (const window of windows) {
    for (const event of window.events) {
      const data = isRecord(event.data) ? event.data : null
      if (data === null) continue
      if (event.type === 'tool/call') {
        const callId = bounded(data.callId, MAX_ID_CHARS)
        const args = toolArgumentsOf(data.arguments)
        if (callId !== null && args !== undefined) toolArgs.set(callId, args)
      }
      if (event.type === 'approval/asked') {
        const id = bounded(data.id, MAX_ID_CHARS)
        const toolName = bounded(data.toolName, MAX_TOOL_CHARS)
        if (id === null || toolName === null) continue
        asks.push({
          id,
          toolName,
          callId: data.callId === undefined || data.callId === null ? null : bounded(data.callId, MAX_ID_CHARS),
          reason: data.reason === undefined || data.reason === null ? null : bounded(data.reason, MAX_REASON_CHARS),
          runSeq: window.runSeq,
        })
      }
      if (event.type === 'approval/decided') {
        const id = bounded(data.id, MAX_ID_CHARS)
        const outcome = DECIDED_OUTCOMES.find((candidate) => candidate === data.outcome)
        if (id !== null && outcome !== undefined) decisions.set(id, { outcome, runSeq: window.runSeq })
      }
    }
  }
  return { asks, decisions, toolArgs, openRunSeq }
}

export function createApprovals(deps: ApprovalsDeps): ApprovalsStore {
  const c07 = createC07Ledger(c07LedgerPathFromBindings(deps.bindingsFile))

  const matters = new Map<string, MatterState>()

  const stateOf = (matterRef: string): MatterState => {
    let state = matters.get(matterRef)
    if (state === undefined) {
      state = { receipts: [], lapsed: [], lastPending: [] }
      matters.set(matterRef, state)
      while (matters.size > MAX_MATTERS) {
        const oldest = matters.keys().next().value as string
        matters.delete(oldest)
      }
    }
    return state
  }

  const receiptViewOf = (record: ReceiptRecord): ApprovalReceiptView => ({
    requestId: record.requestId,
    state: record.state,
    // A lapsed wait carries NO readable outcome (its submission is void and needs a fresh
    // request); unknown never confirmed a decision either — only accepted/effective show the word.
    outcome: record.state === 'unknown' || record.state === 'lapsed' ? null : record.outcome,
    submittedAt: record.submittedAt,
    code: record.code,
    // Only an unknown/unconfirmed receipt offers verification — a settled one has its decision.
    verifyOnly: record.state === 'accepted' || record.state === 'unknown',
    // The grant/remote-im distinction is audit-relevant; plain user receipts keep the field absent
    // so existing consumers see no shape change.
    ...(record.via === 'grant' || record.via === 'remote-im' ? { via: record.via } : {}),
  })

  /** B03: the live grants this matter's waits could be covered by — its own matter scope, its
   *  trusted workspace root, and every connector grant (connector coverage is matter-blind).
   *  An unavailable or unwired ledger omits the field entirely: "cannot read" never renders
   *  as "no grants". */
  const activeGrantsOf = (matterRef: string): readonly ApprovalGrantView[] | undefined => {
    if (deps.grants === undefined) return undefined
    const all = deps.grants.list()
    if (all === null) return undefined
    const workspaceRoot = deps.workspaceRootOf?.(matterRef)
    return all.filter((grant) => grant.scope === 'connector'
      || (grant.scope === 'matter' && grant.ref === matterRef)
      || (grant.scope === 'workspace' && workspaceRoot !== undefined && grant.ref === workspaceRoot)).slice(0, 16)
  }

  const emptyStatus = (state: ApprovalStatus['state'], code: string | null, matterRef: string, at: string | null): ApprovalStatus => {
    const internal = stateOf(matterRef)
    const grants = activeGrantsOf(matterRef)
    const business = deps.businessActions?.list(matterRef) ?? { pending: [], receipts: [] }
    return {
      state,
      pending: [...business.pending],
      lapsed: [...internal.lapsed],
      receipts: [...internal.receipts.map(receiptViewOf), ...business.receipts],
      code,
      at,
      ...(grants === undefined ? {} : { activeGrants: grants }),
    }
  }

  const cardOf = (value: unknown): ParsedRelayCard | null => {
    if (!isRecord(value)) return null
    const requestId = bounded(value.requestId, MAX_ID_CHARS)
    const toolName = bounded(value.toolName, MAX_TOOL_CHARS)
    const raisedAt = bounded(value.raisedAt, 64)
    if (requestId === null || toolName === null || raisedAt === null) return null
    const callId = value.callId === undefined || value.callId === null ? null : bounded(value.callId, MAX_ID_CHARS)
    const reason = value.reason === undefined || value.reason === null ? null : bounded(value.reason, MAX_REASON_CHARS)
    const rawArgs = isRecord(value.args)
      ? value.args
      : isRecord(value.arguments)
        ? value.arguments
        : isRecord(value.input)
          ? value.input
          : undefined
    return {
      requestId,
      toolName,
      callId,
      reason,
      withdrawable: value.withdrawable === true,
      raisedAt,
      ...(value.turnTainted === true ? { turnTainted: true } : {}),
      ...(rawArgs === undefined ? {} : { rawArgs }),
    }
  }

  const readEvidence = async (sessionId: string): Promise<ApprovalEvidence | null> => {
    // A1b: a partial walk yields no evidence, so every receipt keeps its current state.
    const chain = await readSessionPages({ callBridge: deps.callBridge }, {
      sessionId, maxMessages: PAGE_MESSAGES,
    })
    return chain.ok ? evidenceOf(chain.events) : null
  }

  const inFlight = new Set<string>()
  const readSeqByMatter = new Map<string, number>()
  return {
    async read(input) {
      const readSeq = (readSeqByMatter.get(input.matterRef) ?? 0) + 1
      readSeqByMatter.set(input.matterRef, readSeq)
      const state = stateOf(input.matterRef)
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return emptyStatus('unavailable', 'session-bindings-unreadable', input.matterRef, null)
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return emptyStatus('no-session', null, input.matterRef, null)

      let answer: unknown
      try {
        answer = await deps.callBridge('session/approvals', [{ sessionId }])
      } catch (error) {
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        return emptyStatus('unavailable', code, input.matterRef, null)
      }
      const record = isRecord(answer) ? answer : null
      if (record === null || record.ok !== true) {
        const code = record !== null && record.ok === false && typeof record.code === 'string' ? record.code : 'approval-relay-unrecognised'
        return emptyStatus('unavailable', code, input.matterRef, null)
      }
      const result = record.result
      const pendingRaw = isRecord(result) && Array.isArray(result.pending) ? result.pending : null
      if (pendingRaw === null) return emptyStatus('unavailable', 'approval-relay-unrecognised', input.matterRef, null)

      const cards = pendingRaw.slice(0, MAX_CARDS).map(cardOf)
        .filter((card): card is ParsedRelayCard => card !== null)
      const business = deps.businessActions?.list(input.matterRef) ?? { pending: [], receipts: [] }
      const pendingIds = new Set([...cards.map((card) => card.requestId), ...business.pending.map((card) => card.requestId)])
      const paused = deps.pending?.isPaused(input.matterRef) === true
      const needsEvidence = state.receipts.some((receipt) => (receipt.state === 'accepted' || receipt.state === 'unknown') && !pendingIds.has(receipt.requestId))
      // One walk serves both the live cards' run binding and receipt settlement.
      const evidence = cards.length > 0 || needsEvidence ? await readEvidence(sessionId) : null
      const workspaceRoot = deps.workspaceRootOf?.(input.matterRef)
      const boundCards: CardRecord[] = cards.map(({ rawArgs, ...publicCard }) => ({
        ...publicCard,
        summary: deriveApprovalSummary({
          toolName: publicCard.toolName,
          callId: publicCard.callId,
          reason: publicCard.reason,
          args: (publicCard.callId !== null ? evidence?.toolArgs.get(publicCard.callId) : undefined) ?? rawArgs,
          ...(workspaceRoot === undefined ? {} : { workspaceRoot }),
        }),
        runSeq: evidence?.openRunSeq ?? null,
      }))

      // BUG-3.1b: drop stale concurrent read responses so an older empty [] never lapses live approvals.
      if (readSeq !== readSeqByMatter.get(input.matterRef)) {
        const staleGrants = activeGrantsOf(input.matterRef)
        return {
          state: 'read',
          pending: [...business.pending, ...state.lastPending.map(({ runSeq: _runSeq, ...publicCard }) => publicCard)],
          receipts: [...state.receipts.map(receiptViewOf), ...business.receipts],
          lapsed: [...state.lapsed],
          code: null,
          at: null,
          ...(staleGrants === undefined ? {} : { activeGrants: staleGrants }),
        }
      }

      // US-199: a wait that left the pending list without our decision is preserved as 失效 —
      // never dropped silently, never converted into a grant.
      const known = new Set([
        ...state.lapsed.map((entry) => entry.requestId),
        ...state.receipts.map((entry) => entry.requestId),
        ...business.receipts.map((entry) => entry.requestId),
      ])
      for (const card of state.lastPending) {
        if (pendingIds.has(card.requestId) || known.has(card.requestId)) continue
        // Lapsed views are the public card plus a reason; the run binding stays main-private.
        const { runSeq: _runSeq, ...publicCard } = card
        state.lapsed.push({ ...publicCard, lapse: paused ? 'stopped' : 'gone' })
        known.add(card.requestId)
      }
      while (state.lapsed.length > MAX_LAPSED) state.lapsed.shift()
      const seenPending = new Set(state.lastPending.map((card) => card.requestId))
      const settledIds = new Set(state.receipts.map((receipt) => receipt.requestId))
      const arrivals: CardRecord[] = []
      for (const card of boundCards) {
        if (seenPending.has(card.requestId) || settledIds.has(card.requestId)) continue
        arrivals.push(card)
      }
      // `lastPending` updates BEFORE observers fire: an auto-grant observer answers through
      // `answer()`, which requires the card to already be pending.
      state.lastPending = boundCards
      for (const card of arrivals) {
        try {
          const effect = toolEffect(card.toolName)
          c07.append(buildC07Record({ at: deps.now(), toolName: card.toolName, matterRef: input.matterRef, effect, decision: decideToolPermission({ effect }) }))
        } catch { /* the ledger never breaks the read */ }
        try {
          deps.onNewPending?.({ matterRef: input.matterRef, requestId: card.requestId, toolName: card.toolName, reason: card.reason, ...(card.turnTainted === true ? { turnTainted: true } : {}) })
        } catch { /* observers never break the read */ }
      }
      const seenBusiness = new Set(business.receipts.map((receipt) => receipt.requestId))
      for (const card of business.pending) {
        if (seenBusiness.has(card.requestId)) continue
        seenBusiness.add(card.requestId)
        try {
          const effect = toolEffect(card.toolName)
          c07.append(buildC07Record({ at: deps.now(), toolName: card.toolName, matterRef: input.matterRef, effect, decision: decideToolPermission({ effect }) }))
        } catch { /* the ledger never breaks the read */ }
      }

      // Receipt settlement: evidence-first. The durable id pairing is only meaningful inside the
      // receipt's own run window — the relay id is a different domain from `approval/asked.id`.
      for (const receipt of state.receipts) {
        if (receipt.state !== 'accepted' && receipt.state !== 'unknown') continue
        if (pendingIds.has(receipt.requestId)) continue
        let decided: (typeof DECIDED_OUTCOMES)[number] | null = null
        if (evidence !== null) {
          const candidates = evidence.asks.filter((ask) => {
            if (receipt.runSeq !== null && ask.runSeq !== receipt.runSeq) return false
            if (receipt.callId !== null) return ask.callId === receipt.callId
            return ask.toolName === receipt.toolName && ask.reason === receipt.reason
          })
          // Zero or several candidates prove nothing: the receipt keeps waiting for evidence.
          if (candidates.length === 1) {
            const decision = evidence.decisions.get(candidates[0]!.id)
            if (decision !== undefined && decision.runSeq === candidates[0]!.runSeq) decided = decision.outcome
          }
        }
        if (decided === 'allowed-once' || decided === 'rejected') {
          receipt.state = 'effective'
          receipt.outcome = decided
          receipt.code = null
        } else if (decided === 'cancelled' || decided === 'unavailable') {
          // The log shows the wait ended without the user's decision (withdrawn elsewhere /
          // no answerer): honest 失效 — it needs a fresh request, and it is NOT an approval.
          receipt.state = 'lapsed'
          receipt.code = decided === 'cancelled' ? 'approval-wait-cancelled' : 'approval-answerer-unavailable'
        } else if (paused) {
          receipt.state = 'lapsed'
          receipt.code = 'approval-session-paused'
        }
      }

      const grants = activeGrantsOf(input.matterRef)
      return {
        state: 'read',
        pending: [...business.pending, ...boundCards.map(({ runSeq: _runSeq, ...card }) => card)],
        lapsed: [...state.lapsed],
        receipts: [...state.receipts.map(receiptViewOf), ...business.receipts],
        code: null,
        at: null,
        ...(grants === undefined ? {} : { activeGrants: grants }),
      }
    },

    async answer(input) {
      // T-W6-01: a locally minted business action answers through its own store. The protected
      // effect admission still runs at the route layer; this branch only owns the decision.
      if (deps.businessActions?.has(input.matterRef, input.requestId) === true) {
        return deps.businessActions.answer({
          matterRef: input.matterRef,
          requestId: input.requestId,
          outcome: input.outcome,
        })
      }
      const state = stateOf(input.matterRef)
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'refused', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'refused', code: 'approval-no-session' }
      const key = `${sessionId}:${input.requestId}`

      // One submission per wait, ever — a repeat click or refresh returns the recorded outcome.
      const recorded = state.receipts.find((receipt) => `${sessionId}:${receipt.requestId}` === key)
      if (recorded !== undefined) return { state: 'recorded', receipt: receiptViewOf(recorded) }

      // While the session is paused the wait has already lapsed at the runtime; nothing recorded,
      // so resume-then-answer stays possible.
      if (deps.pending?.isPaused(input.matterRef) === true) return { state: 'refused', code: 'approval-paused' }

      const card = state.lastPending.find((entry) => entry.requestId === input.requestId)
      if (card === undefined) return { state: 'refused', code: 'approval-not-pending' }
      if (
        input.outcome === 'allowed-once'
        && deps.readSandboxMode?.() === 'read-only'
        && toolEffect(card.toolName) !== 'read_only'
      ) {
        return { state: 'refused', code: 'session-read-only-policy' }
      }
      const wantsLease = input.outcome === 'allowed-once' && input.capabilityLease === true
      let leaseTuple: CapabilityLeaseTuple | null = null
      if (wantsLease) {
        if (deps.capabilityLeases === undefined) return { state: 'refused', code: 'capability-lease-unavailable' }
        const workspaceRoot = deps.workspaceRootOf?.(input.matterRef)
        if (workspaceRoot === undefined) return { state: 'refused', code: 'capability-lease-workspace-unavailable' }
        const destructiveHint = summarizeApprovalRisk(card.toolName, card.reason).riskLevel === 'high'
          || toolEffect(card.toolName) === 'destructive'
        if (destructiveHint || card.turnTainted === true) {
          return { state: 'refused', code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED' }
        }
        leaseTuple = {
          matterId: input.matterRef,
          productSlug: capabilityLeaseProductSlugForTool(card.toolName),
          toolName: card.toolName,
          canonicalWorkspace: workspaceRoot,
        }
        if (computeCapabilityLeaseKey(leaseTuple) === null) return { state: 'refused', code: 'ERR_LEASE_TUPLE_INVALID' }
      }
      if (inFlight.has(key)) return { state: 'refused', code: 'approval-inflight' }
      inFlight.add(key)

      let accepted = false
      let code: string | null = null
      try {
        const outcome = await deps.callBridge('session/approve', [{ requestId: input.requestId, outcome: input.outcome }])
        if (isRecord(outcome) && outcome.ok === true) accepted = true
        else code = isRecord(outcome) && outcome.ok === false && typeof outcome.code === 'string' ? outcome.code : 'bridge-answer-unrecognised'
      } catch (error) {
        code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
      } finally {
        inFlight.delete(key)
      }

      // An unconfirmed submit is `unknown` — verify only, and it can never read as approved.
      const record2: ReceiptRecord = {
        requestId: input.requestId,
        toolName: card.toolName,
        callId: card.callId,
        reason: card.reason,
        runSeq: card.runSeq,
        outcome: input.outcome,
        state: accepted ? 'accepted' : 'unknown',
        submittedAt: deps.now(),
        code,
        via: input.via ?? 'user',
      }
      state.receipts.push(record2)
      while (state.receipts.length > MAX_RECEIPTS) state.receipts.shift()
      // B03: grants register only on an ACCEPTED allowed-once answer — an unconfirmed or
      // rejected submission must never mint a standing authorization. `rejected` ignores
      // scopes entirely: the two words are mutually exclusive.
      if (accepted && leaseTuple !== null && deps.capabilityLeases !== undefined) {
        try {
          const issued = deps.capabilityLeases.issueLease(leaseTuple, { sourceApprovalId: input.requestId })
          if (!issued.ok) record2.code = issued.code
        } catch { /* a lease failure never turns an unconfirmed answer into approval */ }
      }
      if (accepted && input.outcome === 'allowed-once' && input.grantScopes !== undefined && input.grantScopes.length > 0) {
        try {
          deps.onGrantScopes?.({ scopes: input.grantScopes, matterRef: input.matterRef, requestId: input.requestId, toolName: card.toolName })
        } catch { /* observers never break the answer */ }
      }
      // SAGE-W5-04: only an ACCEPTED rejection is human ground truth; an unconfirmed submit is
      // `unknown` and must not become an eval fixture.
      if (accepted && input.outcome === 'rejected') {
        try {
          deps.onRejected?.({
            matterRef: input.matterRef, requestId: input.requestId, toolName: card.toolName,
            reason: card.reason, via: input.via ?? 'user',
          })
        } catch { /* observers never break the answer */ }
      }
      return { state: 'recorded', receipt: receiptViewOf(record2) }
    },

    async withdraw(input) {
      if (deps.businessActions?.has(input.matterRef, input.requestId) === true) {
        return { state: 'refused', code: 'approval-not-withdrawable' }
      }
      const state = stateOf(input.matterRef)
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'refused', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'refused', code: 'approval-no-session' }
      const key = `${sessionId}:${input.requestId}`
      const recorded = state.receipts.find((receipt) => `${sessionId}:${receipt.requestId}` === key)
      if (recorded !== undefined) return { state: 'recorded', receipt: receiptViewOf(recorded) }
      if (deps.pending?.isPaused(input.matterRef) === true) return { state: 'refused', code: 'approval-paused' }

      const card = state.lastPending.find((entry) => entry.requestId === input.requestId)
      if (card === undefined) return { state: 'refused', code: 'approval-not-pending' }
      if (!card.withdrawable) return { state: 'refused', code: 'approval-not-withdrawable' }
      // BUG-3.1a: share inFlight guard with answer() so concurrent answer+withdraw cannot double-submit.
      if (inFlight.has(key)) return { state: 'refused', code: 'approval-inflight' }
      inFlight.add(key)

      let accepted = false
      let code: string | null = null
      try {
        const outcome = await deps.callBridge('session/approval-withdraw', [{ requestId: input.requestId }])
        if (isRecord(outcome) && outcome.ok === true) accepted = true
        else code = isRecord(outcome) && outcome.ok === false && typeof outcome.code === 'string' ? outcome.code : 'bridge-answer-unrecognised'
      } catch (error) {
        code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
      } finally {
        inFlight.delete(key)
      }

      const record3: ReceiptRecord = {
        requestId: input.requestId,
        toolName: card.toolName,
        callId: card.callId,
        reason: card.reason,
        runSeq: card.runSeq,
        outcome: 'withdrawn',
        state: accepted ? 'accepted' : 'unknown',
        submittedAt: deps.now(),
        code,
        via: 'user',
      }
      state.receipts.push(record3)
      while (state.receipts.length > MAX_RECEIPTS) state.receipts.shift()
      return { state: 'recorded', receipt: receiptViewOf(record3) }
    },

    revokeGrant(input) {
      if (deps.grants === undefined) return { state: 'refused', code: 'approval-grants-unavailable' }
      // The ledger is device-global; `matterRef` scopes the route's context, not the grant.
      return deps.grants.revoke(input.grantId)
        ? { state: 'recorded', grantId: input.grantId }
        : { state: 'refused', code: 'approval-grant-not-found' }
    },
  }
}
