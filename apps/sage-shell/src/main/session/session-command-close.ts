/** ADR-0576 (Sanbao#1 second manifestation, option b): a `/`-command send owns an attempt like
 *  any send, but no model turn will ever end it, so the turn-close runner never fires and the
 *  open attempt refused every later send. This runner closes it on the command's own evidence:
 *
 *  - the pairing id is the commandId the channel kept for this attempt's derived request id —
 *    never "the newest command", which another surface could have run;
 *  - the page must show that exact `command/done`, and storage must hold it at the same seq
 *    with the same kind before the domain event is appended (the ADR-0347 persisted-proof rule);
 *  - `success` closes as succeeded, `error` as a runtime failure; anything else stays open.
 *
 *  Without a pairing id (another process ran the send) it answers false and the pre-boot orphan
 *  adjudication in the send reconcile keeps ownership. It never throws. */
import { failAttempt, projectBusinessMatter, succeedAttempt } from '../../domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../../domain/business-matter-codec.js'
import { isRecord } from '../../base/record.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'
import { sessionRequestIdForAttempt } from './session-prompt-dispatch.js'

export type SessionCommandClose = (request: { readonly matterRef: string }) => Promise<boolean>

export interface SessionCommandCloseOptions {
  readonly attempts: SessionPromptAttemptStorePort
  readonly now: () => string
  /** The channel's in-process pairing: request id → commandId. */
  readonly commandOf: (requestId: string) => string | undefined
  /** The latest durable page cut of the matter's bound session. */
  readonly readLatestPage: (matterRef: string) => Promise<{ readonly sessionId: string, readonly records: readonly unknown[] } | undefined>
  /** The stored `command/done` at `seq` for `commandId`, or undefined when storage does not hold it. */
  readonly readPersistedCommandDone: (request: {
    readonly matterRef: string
    readonly sessionId: string
    readonly seq: number
    readonly commandId: string
  }) => Promise<'success' | 'error' | undefined>
}

function commandDoneIn(records: readonly unknown[], commandId: string): { readonly seq: number, readonly kind: 'success' | 'error' } | undefined {
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index]
    const event = isRecord(record) && record.type === 'event' && isRecord(record.event) ? record.event : undefined
    if (event?.type !== 'command/done' || !isRecord(event.data) || event.data.commandId !== commandId) continue
    const seq = event.seq
    const kind = event.data.kind
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) return undefined
    return kind === 'success' || kind === 'error' ? { seq, kind } : undefined
  }
  return undefined
}

export function createSessionCommandClose(options: SessionCommandCloseOptions): SessionCommandClose {
  return async ({ matterRef }) => {
    try {
      const readMatter = options.attempts.readMatter(matterRef)
      if (readMatter === undefined || 'denied' in readMatter) return false
      const attemptId = projectBusinessMatter(readMatter.matter).activeAttemptId
      if (attemptId === undefined) return false
      const commandId = options.commandOf(sessionRequestIdForAttempt(attemptId))
      if (commandId === undefined) return false

      const page = await options.readLatestPage(matterRef)
      if (page === undefined) return false
      const done = commandDoneIn(page.records, commandId)
      if (done === undefined) return false
      const persisted = await options.readPersistedCommandDone({ matterRef, sessionId: page.sessionId, seq: done.seq, commandId })
      if (persisted !== done.kind) return false

      const occurredAt = options.now()
      const next = done.kind === 'success'
        ? succeedAttempt(readMatter.matter, { eventId: `attempt-succeeded:${attemptId}`, occurredAt, attemptId })
        : failAttempt(readMatter.matter, {
            eventId: `attempt-failed:${attemptId}`,
            occurredAt,
            attemptId,
            source: 'runtime',
            reason: '命令结果：error',
            impact: '本次命令没有生效；同一事项可以重新发送。',
          })
      const events = encodeBusinessMatterEvents(next).slice(readMatter.matter.events.length).map((event) => ({
        matterId: event.matterId,
        eventId: event.eventId,
        eventType: event.eventType,
        eventSchemaVersion: event.eventSchemaVersion,
        occurredAt: event.occurredAt,
        payloadBytes: event.payloadBytes.slice(),
      }))
      if (events.length !== 1) return false
      const appended = options.attempts.appendRevision({
        matterId: matterRef,
        expectedVersion: { kind: 'exact', value: readMatter.version },
        appendId: `command-close:${attemptId}:${done.kind}`,
        events,
      })
      return appended.kind === 'appended' || appended.kind === 'replayed'
    } catch {
      return false
    }
  }
}
