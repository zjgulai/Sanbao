/**
 * T9 / Wave B: the event-driven domain vocabulary, adapted from
 * dsh-superagent-prototype docs/001-domain.md onto Sage's main-process facts.
 *
 * What this file is NOT: it carries no persistence and no policy contents. The
 * sealed store lives in ticket-store.ts; the assessment rules live in engine.ts.
 * Terms follow the upstream glossary so later Sources (webhook, file-watch)
 * translate into the same Trigger shape instead of inventing parallel words.
 */

/** One immutable event fact. `key` is the idempotency identity: the same key
 *  accepted twice must produce at most one Ticket, across restarts. */
export interface DomainTrigger {
  readonly sourceId: string
  readonly sourceEventId: string
  /** Thread grouping key decided by the Source (automation: the definitionId). */
  readonly threadKey: string
  readonly occurredAt: string
  /** Human-facing one-liner for the Panel card. */
  readonly summary: string
  /** Mandate payload text handed to the Executor verbatim on dispatch. */
  readonly instruction: string
  readonly scope: DomainScope
  /** Opt-in headless execution: when true and a bound workspace exists, domain wiring confirms and dispatches automatically without waiting for human click. */
  readonly autoDispatch?: boolean
  /** Source-specific firing facts the gate may read (run outcome/reason). */
  readonly payload?: Record<string, string>
}

export function triggerKey(trigger: Pick<DomainTrigger, 'sourceId' | 'sourceEventId'>): string {
  return `${trigger.sourceId}:${trigger.sourceEventId}`
}

/** What an accepted Trigger grants. Immutable once the Ticket exists; a wider
 *  scope means a NEW Ticket, never an edit of this one. */
export interface DomainMandate {
  readonly policyVersion: string
  readonly scope: DomainScope
  readonly matchedRules: readonly string[]
  readonly grantedAt: string
}

/** Executor binding facts a Source may carry. `null` is honest: the dispatch
 *  port answers `executor-unbound` rather than inventing a workspace or expert. */
export interface DomainExecutorBinding {
  /** Session-binding key. Null means the dispatch port derives one from the
   *  Ticket's own scope (`domain:<kind>:<objectId>`), so Tickets of one source
   *  object reuse one Executor session instead of minting one per Ticket. */
  readonly matterRef: string | null
  readonly workspaceRoot: string | null
  readonly expertRef: string | null
}

/** The authorization + executor-binding candidate a Source supplies. The gate
 *  judges authorization facts; the dispatch port judges whether an Executor can
 *  actually be bound — the two are deliberately separate (superagent: Mandate
 *  separates authorization from context/assignment). */
export type DomainScope =
  | ({
    readonly kind: 'automation'
    readonly definitionId: string
    readonly playbookRef: string | null
  } & DomainExecutorBinding)
  | ({
    readonly kind: 'fs-watch'
    readonly watchId: string
    /** The watched directory, absolute in the device's own filesystem. */
    readonly directory: string
  } & DomainExecutorBinding)
  | ({
    readonly kind: 'schedule'
    /** The upstream `ctx.schedule` task id this delivery belongs to. */
    readonly scheduleId: string
    /** The reminder's stored title — the Panel card's human label. */
    readonly title: string
  } & DomainExecutorBinding)
  | ({
    readonly kind: 'webhook'
    /** The declared ingress id from `domain/webhook-sources.json`. */
    readonly sourceId: string
    /** Provider event name (`X-GitHub-Event`), 'unknown' when absent. */
    readonly eventName: string
  } & DomainExecutorBinding)

export type DomainTicketState = 'pending' | 'confirmed' | 'running' | 'ended'

export type DomainTicketEndReason =
  | 'succeeded'
  | 'failed'
  | 'rejected'
  | 'executor-unbound'

export interface DomainDispatchRecord {
  readonly at: string
  readonly code: string | null
}

/** A unit of authorized work. State is the Ticket's own — it never mirrors the
 *  Executor Session's life (superagent rejected concept, kept). */
export interface DomainTicket {
  readonly ticketId: string
  readonly threadKey: string
  readonly state: DomainTicketState
  readonly mandate: DomainMandate
  /** Fan-in inputs: every Trigger key attached to this Ticket, in arrival order. */
  readonly triggerKeys: readonly string[]
  readonly summary: string
  readonly instruction: string
  readonly createdAt: string
  readonly decidedAt: string | null
  readonly endedAt: string | null
  readonly endReason: DomainTicketEndReason | null
  readonly lastDispatch: DomainDispatchRecord | null
}

export type DomainIngestOutcome =
  | { readonly state: 'ticketed'; readonly ticket: DomainTicket }
  | { readonly state: 'attached'; readonly ticket: DomainTicket }
  | { readonly state: 'duplicate'; readonly ticket: DomainTicket | null }
  | { readonly state: 'ignored'; readonly rule: string }
  | { readonly state: 'unavailable' }

export type DomainDecideOutcome =
  | { readonly state: 'ended'; readonly ticket: DomainTicket }
  | { readonly state: 'running'; readonly ticket: DomainTicket }
  | { readonly state: 'refused'; readonly code: 'ticket-not-found' | 'ticket-not-pending' | 'ticket-store-unavailable' }
