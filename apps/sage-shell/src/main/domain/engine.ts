/**
 * T9 / Wave B: the domain engine — Trigger intake, rule-gate Eval, Ticket +
 * immutable Mandate, human Decide, Executor dispatch.
 *
 * Semantics kept from dsh-superagent-prototype docs/001-domain.md (the rejected
 * concepts are kept too — see the design note
 * docs/notes/proposed/architecture/2026-11-14-event-driven-domain-layer.md):
 *  - Idempotent intake: a Trigger key seen before never produces a second Ticket.
 *  - Thread attach: a Trigger on a Thread with an open Ticket joins that Ticket's
 *    Inputs instead of minting another one (v1 simplification of Subscription
 *    fan-out — the Ticket still owns every key it holds).
 *  - Rule-gate Eval only: accept/ignore with named rules. No LLM assessment yet.
 *  - Mandate immutability: scope facts are fixed at creation; widening scope is
 *    a new Trigger → new Ticket, never an edit.
 *  - Ticket state is its own: `running` reflects the Assignment attempt, not the
 *    Session's health; a failed Executor ends the Ticket by name, it does not
 *    lock anything else.
 *  - Honest boundaries: store-unavailable, executor-unbound and rule-ignored are
 *    all named outcomes, never silent successes.
 */
import type {
  DomainDecideOutcome,
  DomainDispatchRecord,
  DomainIngestOutcome,
  DomainMandate,
  DomainTicket,
  DomainTicketEndReason,
  DomainTrigger,
} from './types.js'
import { triggerKey } from './types.js'
import { sanitizeSellerOutputText } from '../seller-output-guard.js'

import type { DomainTicketLedger, DomainTicketStore } from './ticket-store.js'

/** The Policy version stamped on every Mandate this engine issues. Bump when the
 *  rule set or scope grammar changes; old Mandates keep their own version. */
export const DOMAIN_POLICY_VERSION = 'sage.domain.policy.v1'

/** Open-Ticket ceiling per device. Beyond it new Triggers are ignored by name —
 *  an automation storm must not fill the Panel with unbounded cards. */
const MAX_OPEN_TICKETS = 50

const OPEN_STATES = new Set<DomainTicket['state']>(['pending', 'confirmed', 'running'])

export interface DomainNotifyInput {
  readonly category: 'needsAction' | 'taskDone'
  readonly kind: 'task' | 'service' | 'system'
  readonly title: string
  readonly body: string
  /** Panel linkage: the notification record carries this main-minted action so
   *  the center card can decide the Ticket in place (like `category`, the route
   *  parser never accepts it — only main-side producers tag a record). */
  readonly action?: { readonly kind: 'domain-ticket'; readonly ticketId: string }
}

export type DomainDispatchOutcome =
  | { readonly ok: true; readonly sessionId?: string }
  | { readonly ok: false; readonly code: string }

export interface DomainEngineDeps {
  readonly store: DomainTicketStore
  readonly now: () => string
  readonly nextId: () => string
  readonly notify: (input: DomainNotifyInput) => void
  /** The Assignment port. Absent (or refusing) is the honest `executor-unbound`
   *  boundary — the same shape `executor-not-wired` had before this layer. */
  readonly dispatch?: (ticket: DomainTicket) => Promise<DomainDispatchOutcome>
}

export interface DomainEngine {
  readonly ingest: (trigger: DomainTrigger) => DomainIngestOutcome
  readonly decide: (ticketId: string, action: 'confirm' | 'reject') => Promise<DomainDecideOutcome>
  /** `null` is the store's own unavailable answer — callers surface it by name
   *  (`domain-store-unavailable`) instead of minting an empty roster. */
  readonly list: () => readonly DomainTicket[] | null
}

interface GateVerdict {
  readonly accepted: boolean
  readonly rule: string
  readonly matchedRules: readonly string[]
}

/** T15b: the Panel card names the Executor it would dispatch — the declared
 *  preset, the deployment default for a workspace-only binding, or the honest
 *  unbound state. The human confirms WITH this fact visible, never a hidden
 *  assignment. */
function executorLabel(scope: DomainTrigger['scope']): string {
  if (scope.expertRef !== null) return scope.expertRef
  return scope.workspaceRoot === null ? '未绑定' : '默认专家'
}

/** Rule-gate Eval (layer 1 only). Every verdict names the rule that decided it;
 *  `matchedRules` rides the Mandate so a Ticket records WHY it was authorized. */
function evaluateGate(trigger: DomainTrigger, openCount: number): GateVerdict {
  if (openCount >= MAX_OPEN_TICKETS) {
    return { accepted: false, rule: 'ticket-cap', matchedRules: [] }
  }
  if (trigger.scope.kind === 'automation') {
    // Only a firing that reached the executor boundary asks for work. Runs that
    // already executed ('succeeded') or failed before firing ('failed') are facts,
    // not requests — when a real Executor lands, its outcomes stop producing Tickets
    // here without a code change.
    if (trigger.payload?.runOutcome !== 'skipped' || trigger.payload?.runReason !== 'executor-not-wired') {
      return { accepted: false, rule: 'not-an-executor-boundary-firing', matchedRules: [] }
    }
    if (trigger.scope.playbookRef === null || trigger.scope.playbookRef === '') {
      return { accepted: false, rule: 'no-playbook', matchedRules: [] }
    }
    return {
      accepted: true,
      rule: 'accepted',
      matchedRules: ['executor-boundary-firing', 'playbook-bound', 'scope-within-device'],
    }
  }
  if (trigger.scope.kind === 'schedule') {
    // schedule deliveries always carry the reminder prompt as the instruction;
    // an empty one records the event without minting a card (same discipline
    // as fs-watch's no-instruction rule).
    if (trigger.instruction.trim() === '') {
      return { accepted: false, rule: 'no-instruction', matchedRules: [] }
    }
    return {
      accepted: true,
      rule: 'accepted',
      matchedRules: ['schedule-bound', 'scope-within-device'],
    }
  }
  if (trigger.scope.kind === 'webhook') {
    // webhook deliveries are untrusted external input — the HMAC check already
    // ran at the Source; the gate asks only whether the event carries work.
    if (trigger.instruction.trim() === '') {
      return { accepted: false, rule: 'no-instruction', matchedRules: [] }
    }
    return {
      accepted: true,
      rule: 'accepted',
      matchedRules: ['webhook-bound', 'scope-within-device'],
    }
  }
  // fs-watch: the rule file already authorized the directory — the gate asks
  // whether this event carries work. An instruction-less watch records events
  // without ever minting a card.
  if (trigger.instruction.trim() === '') {
    return { accepted: false, rule: 'no-instruction', matchedRules: [] }
  }
  return {
    accepted: true,
    rule: 'accepted',
    matchedRules: ['watch-bound', 'scope-within-device'],
  }
}

function endTicket(
  ticket: DomainTicket,
  endReason: DomainTicketEndReason,
  at: string,
  dispatch: DomainDispatchRecord | null,
): DomainTicket {
  return { ...ticket, state: 'ended', decidedAt: ticket.decidedAt ?? at, endedAt: at, endReason, lastDispatch: dispatch }
}

export function createDomainEngine(deps: DomainEngineDeps): DomainEngine {
  const commit = (mutate: (ledger: DomainTicketLedger) => DomainTicketLedger | null): DomainTicketLedger | null => {
    const ledger = deps.store.read()
    if (ledger === null) return null
    const next = mutate(ledger)
    if (next === null) return null
    return deps.store.commit(next) ? next : null
  }

  const ingest = (trigger: DomainTrigger): DomainIngestOutcome => {
    const key = triggerKey(trigger)
    const ledger = deps.store.read()
    if (ledger === null) return { state: 'unavailable' }
    if (deps.store.seen(key, ledger)) {
      const existing = ledger.tickets.find(ticket => ticket.triggerKeys.includes(key)) ?? null
      return { state: 'duplicate', ticket: existing }
    }

    const openCount = ledger.tickets.filter(ticket => OPEN_STATES.has(ticket.state)).length
    const gate = evaluateGate(trigger, openCount)
    const now = deps.now()

    // Fan-in first: an open Ticket on this Thread absorbs the Trigger as an Input.
    // No new Mandate, no new card — later discussion reaches the same work.
    const open = ledger.tickets.find(ticket => ticket.threadKey === trigger.threadKey && OPEN_STATES.has(ticket.state))
    if (open !== undefined) {
      // One commit carries both facts: the Ticket absorbs the Trigger as an
      // Input AND the key joins processedKeys — a replay is a duplicate, never
      // a second attach.
      const attached: DomainTicket = { ...open, triggerKeys: [...open.triggerKeys, key] }
      const next = commit(current => ({
        tickets: current.tickets.map(ticket => ticket.ticketId === attached.ticketId ? attached : ticket),
        processedKeys: [...current.processedKeys, key],
      }))
      if (next === null) return { state: 'unavailable' }
      return { state: 'attached', ticket: attached }
    }

    if (!gate.accepted) {
      const next = commit(current => deps.store.remember([key], current))
      if (next === null) return { state: 'unavailable' }
      return { state: 'ignored', rule: gate.rule }
    }

    const mandate: DomainMandate = {
      policyVersion: DOMAIN_POLICY_VERSION,
      scope: trigger.scope,
      matchedRules: gate.matchedRules,
      grantedAt: now,
    }
    // Automation instructions may carry the user's source sentence for the
    // executor, while ticket summaries are seller-facing persisted display.
    const ticketSummary = trigger.scope.kind === 'automation'
      ? sanitizeSellerOutputText(trigger.summary)
      : trigger.summary
    const ticket: DomainTicket = {
      ticketId: `ticket-${deps.nextId()}`,
      threadKey: trigger.threadKey,
      state: 'pending',
      mandate,
      triggerKeys: [key],
      summary: ticketSummary,
      instruction: trigger.instruction,
      createdAt: now,
      decidedAt: null,
      endedAt: null,
      endReason: null,
      lastDispatch: null,
    }
    const next = commit(current => ({
      tickets: [ticket, ...current.tickets],
      processedKeys: [...current.processedKeys, key],
    }))
    if (next === null) return { state: 'unavailable' }
    deps.notify({
      category: 'needsAction',
      kind: 'task',
      title: `待确认：${ticketSummary}`,
      body: `${(trigger.scope.kind === 'automation' ? sanitizeSellerOutputText(trigger.instruction) : trigger.instruction).slice(0, 460)}\n执行专家：${executorLabel(trigger.scope)}`,
      action: { kind: 'domain-ticket', ticketId: ticket.ticketId },
    })
    return { state: 'ticketed', ticket }
  }

  const decide = async (ticketId: string, action: 'confirm' | 'reject'): Promise<DomainDecideOutcome> => {
    const ledger = deps.store.read()
    if (ledger === null) return { state: 'refused', code: 'ticket-store-unavailable' }
    const ticket = ledger.tickets.find(entry => entry.ticketId === ticketId)
    if (ticket === undefined) return { state: 'refused', code: 'ticket-not-found' }
    // Re-confirm is allowed only from the honest failure ends — a rejected or
    // succeeded Ticket stays ended (superagent: only a person's message or a new
    // Trigger revives work, and v1 has no message channel into Tickets yet).
    const retryable = ticket.state === 'ended' && (ticket.endReason === 'executor-unbound' || ticket.endReason === 'failed')
    if (ticket.state !== 'pending' && !retryable) return { state: 'refused', code: 'ticket-not-pending' }
    const now = deps.now()

    if (action === 'reject') {
      if (ticket.state === 'ended') return { state: 'refused', code: 'ticket-not-pending' }
      const ended = endTicket(ticket, 'rejected', now, null)
      const next = commit(current => ({
        tickets: current.tickets.map(entry => entry.ticketId === ended.ticketId ? ended : entry),
        processedKeys: current.processedKeys,
      }))
      return next === null
        ? { state: 'refused', code: 'ticket-store-unavailable' }
        : { state: 'ended', ticket: ended }
    }

    // confirm → Assignment attempt. The Ticket enters `running` for the dispatch
    // call itself; the outcome decides the end reason by name. A retryable ended
    // Ticket re-opens with its end facts cleared — the store parser refuses a
    // non-ended row that still carries endedAt/endReason.
    const running: DomainTicket = {
      ...ticket,
      state: 'running',
      decidedAt: ticket.decidedAt ?? now,
      endedAt: null,
      endReason: null,
      lastDispatch: null,
    }
    let next = commit(current => ({
      tickets: current.tickets.map(entry => entry.ticketId === running.ticketId ? running : entry),
      processedKeys: current.processedKeys,
    }))
    if (next === null) return { state: 'refused', code: 'ticket-store-unavailable' }

    const outcome = deps.dispatch === undefined
      ? { ok: false as const, code: 'executor-unbound' }
      : await deps.dispatch(running).catch((): DomainDispatchOutcome => ({ ok: false, code: 'dispatch-threw' }))
    const dispatchRecord: DomainDispatchRecord = { at: deps.now(), code: outcome.ok ? null : outcome.code }
    const ended = endTicket(
      running,
      outcome.ok ? 'succeeded' : outcome.code === 'executor-unbound' ? 'executor-unbound' : 'failed',
      deps.now(),
      dispatchRecord,
    )
    next = commit(current => ({
      tickets: current.tickets.map(entry => entry.ticketId === ended.ticketId ? ended : entry),
      processedKeys: current.processedKeys,
    }))
    if (next === null) return { state: 'refused', code: 'ticket-store-unavailable' }
    const isAutomation = ticket.mandate.scope.kind === 'automation'
    const summary = isAutomation ? sanitizeSellerOutputText(ticket.summary) : ticket.summary
    const body = outcome.ok
      ? (isAutomation ? sanitizeSellerOutputText(ticket.instruction) : ticket.instruction).slice(0, 500)
      : `原因：${outcome.code}`
    deps.notify({
      category: 'taskDone',
      kind: 'task',
      title: outcome.ok ? `已完成：${summary}` : `未能执行：${summary}`,
      body,
    })
    return { state: 'ended', ticket: ended }
  }

  return {
    ingest,
    decide,
    list: () => {
      const ledger = deps.store.read()
      return ledger === null ? null : [...ledger.tickets]
    },
  }
}
