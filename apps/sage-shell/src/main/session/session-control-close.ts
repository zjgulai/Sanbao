/** The closure recorder for an attempt that no turn end can adjudicate.
 *
 *  Consumed by startup orphan recovery (`startup-orphan-recovery.ts`) and the send-path
 *  reconcile fallback (`session-send-reconcile.ts`): an attempt left open by a previous
 *  process, or marked dispatch-unknown, is closed with the outcome the reconciliation proves.
 *
 *  History: ADR-0317 D4 also used it to close a control operation's own attempt inside its
 *  request. ADR-0548 removed that use — a control operation (approval answer/withdraw, pending,
 *  queue, schedule) no longer mints an attempt, so it has nothing to close.
 *
 *  - `succeeded` -> `attempt-succeeded` (the light closure shape turn-close uses);
 *  - `failed` -> `attempt-failed` (the effect provably did not run).
 *
 *  Best-effort by design: a failed closure write leaves the attempt open (fail-closed) — never
 *  a fabricated state. Idempotent per attempt: the event ids are the same
 *  `attempt-succeeded:<attemptId>` / `attempt-failed:<attemptId>` the turn-end closure uses, so
 *  a duplicate writer can never double-close.
 */
import { failAttempt, succeedAttempt } from '../../domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../../domain/business-matter-codec.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'

export type SessionControlCloseOutcome =
  | { readonly state: 'succeeded' }
  | {
      readonly state: 'failed'
      readonly code: string
      /** Audit-trail overrides for callers whose attempt is not a control operation (the
       *  send-path reconcile's process-restart orphan). Defaults keep the control wording. */
      readonly source?: 'runtime' | 'tool' | 'profile-generation' | 'execution-snapshot-changed' | 'other'
      readonly reason?: string
      readonly impact?: string
    }

export type SessionControlCloseRecorder = (request: {
  readonly matterRef: string
  readonly attemptId: string
  readonly outcome: SessionControlCloseOutcome
}) => Promise<void>

export interface SessionControlCloseRecorderOptions {
  readonly attempts: SessionPromptAttemptStorePort
  readonly now: () => string
}

export function createSessionControlCloseRecorder(
  options: SessionControlCloseRecorderOptions,
): SessionControlCloseRecorder {
  return async ({ matterRef, attemptId, outcome }) => {
    try {
      const readMatter = options.attempts.readMatter(matterRef)
      if (readMatter === undefined || 'denied' in readMatter) return
      const rawOccurredAt = options.now()
      const lastOccurredAt = readMatter.matter.events.at(-1)?.occurredAt
      const rawMs = Date.parse(rawOccurredAt)
      const lastMs = lastOccurredAt === undefined ? Number.NaN : Date.parse(lastOccurredAt)
      const occurredAt = lastOccurredAt !== undefined && Number.isFinite(rawMs) && Number.isFinite(lastMs) && rawMs < lastMs
        ? lastOccurredAt
        : rawOccurredAt
      const next = outcome.state === 'succeeded'
        ? succeedAttempt(readMatter.matter, {
            eventId: `attempt-succeeded:${attemptId}`,
            occurredAt,
            attemptId,
          })
        : failAttempt(readMatter.matter, {
            eventId: `attempt-failed:${attemptId}`,
            occurredAt,
            attemptId,
            source: outcome.source ?? 'other',
            reason: outcome.reason ?? `控制操作被拒：${outcome.code}`,
            impact: outcome.impact ?? '本次控制操作未生效；事项状态未变更。',
          })
      const events = encodeBusinessMatterEvents(next).slice(readMatter.matter.events.length).map((event) => ({
        matterId: event.matterId,
        eventId: event.eventId,
        eventType: event.eventType,
        eventSchemaVersion: event.eventSchemaVersion,
        occurredAt: event.occurredAt,
        payloadBytes: event.payloadBytes.slice(),
      }))
      if (events.length === 0) return
      options.attempts.appendRevision({
        matterId: matterRef,
        expectedVersion: { kind: 'exact', value: readMatter.version },
        appendId: outcome.state === 'succeeded'
          ? `attempt-succeeded:${attemptId}`
          : `attempt-failed:${attemptId}`,
        events,
      })
    } catch {
      // Best-effort: the attempt stays open (fail-closed); nothing is fabricated either way.
    }
  }
}
