/** ADR-0293 (alternative C): the send-path reconcile fallback.
 *
 *  The observer runner (`session-turn-close.ts`) only closes an attempt when it observes a
 *  terminal turn end. If it never runs (crash, missed edge), the stuck active attempt keeps
 *  blocking every further send with the honest `active-attempt` refusal. This fallback rides
 *  the next send itself: before that send's admission it re-reads the SESSION fold, and when
 *  the fold says the turn already ended while the channel is idle, it reuses the same
 *  `createSessionTurnClose` runner — so the idempotent appendId and the blocked/unknown-stays-open
 *  semantics are inherited verbatim, never reimplemented.
 *
 *  Guards, in order:
 *  - no active attempt -> no-op (the normal case; not even a channel read);
 *  - fold not `read` or no `lastTurnEnd` / `lastTurnEndEdge` -> nothing observed to reconcile on;
 *  - `execution === 'executing'` -> the turn is still running; never interrupt it;
 *  - ADR-0296: the runner closes only on an edge newer than the attempt's start baseline — a
 *    fold still showing the same old edge proves nothing about this attempt's turn.
 *
 *  It never throws: this is a best-effort pre-send step on the user-facing send path. A failed
 *  reconcile leaves the attempt as-is, and the downstream active-attempt refusal remains the
 *  truthful answer.
 */
import { projectBusinessMatter } from '../../domain/business-matter.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'
import type { SessionControlCloseRecorder } from './session-control-close.js'
import type { SessionTurnClose } from './session-turn-close.js'
import type { SessionCommandClose } from './session-command-close.js'

export type SessionSendReconcile = (request: { readonly matterRef: string }) => Promise<void>

/** The one fold slice the reconcile consumes. `SessionChannelStatus` satisfies it structurally. */
export interface SessionSendReconcileFold {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  /** ADR-0296: the observed turn-end edge; the runner scopes it against the attempt baseline. */
  readonly lastTurnEndEdge: string | null
}

export interface SessionSendReconcileOptions {
  readonly attempts: SessionPromptAttemptStorePort
  readonly readChannel: (matterRef: string) => Promise<SessionSendReconcileFold>
  readonly close: SessionTurnClose
  readonly closeOrphanUnknown?: SessionControlCloseRecorder
  /** ADR-0576: closes a `/`-command attempt on its own durable `command/done`. */
  readonly closeCommand?: SessionCommandClose
  /** ISO instant this process began dispatching. Startup orphan recovery (`startup-orphan-recovery.ts`)
   *  scans and converges pre-boot orphans at boot; any residual attempt older than this timestamp
   *  predates the process and is deterministically adjudicated without blind auto-resend. */
  readonly processStartedAt?: string
}

export function createSessionSendReconcile(options: SessionSendReconcileOptions): SessionSendReconcile {
  return async ({ matterRef }) => {
    try {
      const readMatter = options.attempts.readMatter(matterRef)
      if (readMatter === undefined || 'denied' in readMatter) return
      let activeAttemptId: string | undefined
      let dispatchUnknown = false
      let attemptStartedAt: string | undefined
      try {
        const proj = projectBusinessMatter(readMatter.matter)
        activeAttemptId = proj.activeAttemptId
        const activeAttempt = proj.attempts.find((a) => a.attemptId === activeAttemptId)
        dispatchUnknown = activeAttempt?.dispatchUnknown === true
        attemptStartedAt = activeAttempt?.startedAt
      } catch {
        return
      }
      if (activeAttemptId === undefined) return

      const fold = await options.readChannel(matterRef)
      // A still-running turn owns the open attempt; closing it here would be an interruption.
      if (fold.execution === 'executing') return
      // ADR-0576: a `/`-command send owns an attempt no turn end will ever close. Its own
      // closure runner adjudicates it from the durable command/done; nothing else is written here.
      if (options.closeCommand !== undefined && await options.closeCommand({ matterRef })) return
      // BUG-3.3: compute predatesBoot BEFORE the no-session/no-turn-end short-circuit so a brand-new
      // matter that crashed after Step 9 (attempt-started persisted, no session bound yet) still
      // reconciles its orphaned attempt on restart instead of permanently deadlocking.
      const predatesBoot = options.processStartedAt !== undefined
        && attemptStartedAt !== undefined
        && attemptStartedAt < options.processStartedAt
      const orphanOutcome = dispatchUnknown
        ? {
            state: 'failed' as const,
            code: 'orphan-dispatch-unknown' as const,
            source: 'tool' as const,
            reason: '结果待核对（timeout_unknown）：外部派发在持久化终态前随进程终止，真实执行结果未知',
            impact: '结果待核对：已禁止自动重发，请先核对真实状态。',
          }
        : {
            state: 'failed' as const,
            code: 'orphan-process-restart' as const,
            source: 'runtime' as const,
            reason: '对话生成在持久化终态前随进程终止而中断（interrupted），结果未完成落盘',
            impact: '本次操作未完成；同一事项可重新发起。',
          }
      if (fold.state !== 'read' || fold.lastTurnEnd === null || fold.lastTurnEndEdge === null) {
        if ((dispatchUnknown || predatesBoot) && (fold.state === 'read' || fold.state === 'no-session')) {
          await options.closeOrphanUnknown?.({ matterRef, attemptId: activeAttemptId, outcome: orphanOutcome })
        }
        return
      }
      // ADR-0296: the runner itself refuses an edge that is not newer than the attempt's start
      // baseline — the send path never closes an attempt on a turn end it did not cause.
      const closed = await options.close({ matterRef, endKind: fold.lastTurnEnd, edge: fold.lastTurnEndEdge })
      if (!closed && (dispatchUnknown || predatesBoot)) {
        await options.closeOrphanUnknown?.({
          matterRef,
          attemptId: activeAttemptId,
          outcome: orphanOutcome,
        })
      }
    } catch {
      // Best-effort pre-send step: never block or fail the send itself.
    }
  }
}
