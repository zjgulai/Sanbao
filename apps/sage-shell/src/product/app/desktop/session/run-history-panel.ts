/**
 * QDR.O12：执行记录的工作面。
 *
 * 源工作台（`CollaborationCollectionWorkbench` 的 `IssueRunTranscript`）演示的是一份步骤回放，
 * 并且自己写着「不是真实执行日志」。Sage 不能照抄那份回放——但 Sage 有**真的**执行记录：
 * `/.sage/session/history` 的 durable log 折出每次运行。
 *
 * 一条边界必须写清：**Issue 与 run 之间没有关联事实。**
 * `IssueRecord` 只有 `issueId/projectId/title/summary/status`；`SessionHistoryRunView` 只有
 * `runSeq/turn/provider/model/endSeq/endReason/messages`。没有一个字段把两者连起来。
 * 所以本模块只按「当前激活事项的会话」提供运行列表，不假装某次运行属于某条 Issue。
 *
 * 第二条边界：**没读过不等于没有。** 面板挂载时不自动读——一个没被问过的问题不该看起来
 * 已经有答案。
 */
import {
  readDesktopRunDetail,
  readDesktopRuns,
  type DesktopRunDetail,
  type DesktopRunOutcome,
} from './session-family.js'

/** 一次读取的结论。四种「空」各有各的说法，不能合并。 */
export type RunHistoryRead =
  | { readonly kind: 'read', readonly runs: readonly RunSummary[], readonly hasMore: boolean, readonly nextBeforeSeq: number | null }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unknown' }

export interface RunSummary {
  readonly runSeq: number
  readonly turn: number | null
  readonly provider: string | null
  readonly model: string | null
  readonly endReason: string | null
  readonly messages: number
}

/** 结局的唯一措辞。列表与详情都读它——同一事实不能有两种说法。 */
export function runOutcomeLabel(endReason: string | null): string {
  if (endReason === 'completed') return '已完成'
  if (endReason === 'error') return '失败'
  if (endReason === 'aborted') return '已停止'
  if (endReason === null) return '结局未记录'
  return `结局：${endReason}`
}

/** 一行运行的可读摘要。用户看的是「哪一轮、什么结局」，不是 runSeq。 */
export function runSummaryLine(run: RunSummary): string {
  const model = run.provider === null || run.model === null ? '未记录模型' : `${run.provider}/${run.model}`
  return `第 ${String(run.runSeq)} 次运行 · ${model} · ${runOutcomeLabel(run.endReason)} · ${String(run.messages)} 条消息`
}

/** 把 route 的结论收成面板的结论。`unknown` 保留原样——网络失败不是「没有历史」。 */
export function classifyRunHistory(outcome: DesktopRunOutcome): RunHistoryRead {
  if (outcome.kind === 'read') {
    return {
      kind: 'read',
      runs: outcome.runs.map((run) => ({
        runSeq: run.runSeq,
        turn: run.turn ?? null,
        provider: run.provider,
        model: run.model,
        endReason: run.endReason,
        messages: run.messages,
      })),
      hasMore: outcome.hasMore,
      nextBeforeSeq: outcome.nextBeforeSeq,
    }
  }
  if (outcome.kind === 'no-session') return { kind: 'no-session' }
  if (outcome.kind === 'refused') return { kind: 'refused', code: outcome.code }
  return { kind: 'unknown' }
}

export async function readRunHistory(beforeSeq?: number): Promise<RunHistoryRead> {
  return classifyRunHistory(await readDesktopRuns(beforeSeq))
}

export type RunDetailRead =
  | { readonly kind: 'read', readonly detail: DesktopRunDetail & { readonly kind: 'read' } }
  | { readonly kind: 'missing', readonly code: string }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unknown' }

export async function readRunHistoryDetail(runSeq: number): Promise<RunDetailRead> {
  const outcome = await readDesktopRunDetail(runSeq)
  if (outcome.kind === 'read') return { kind: 'read', detail: outcome }
  if (outcome.kind === 'missing') return { kind: 'missing', code: outcome.code }
  if (outcome.kind === 'no-session') return { kind: 'no-session' }
  if (outcome.kind === 'refused') return { kind: 'refused', code: outcome.code }
  return { kind: 'unknown' }
}
