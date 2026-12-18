import type { DesktopArtifactCard } from '../client/client.js'
import { toolTarget, toolVerb } from './session-copy.js'
import { processToolMeta } from './session-process.js'
import type { DesktopTurnStream } from './session-turns.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'
import type { DesktopModelQueue } from './session.js'
import type { NodeStatus, StepItem, TurnStats } from './session-assembly-types.js'

// §6.2 copy comes from session-copy.ts; failure phrasing reuses its fallback shape.
export const FAILURE_FALLBACK = { title: '这一步没有完成', body: '可以稍后重试，或查看技术详情', action: '重试' } as const

export function turnStatusOf(
  turn: DesktopTurnStream,
  executing: boolean,
  hasPendingApproval: boolean,
  hasPendingClarification: boolean,
  isLastTurn: boolean,
): NodeStatus {
  if (turn.endKind === 'error') return { type: 'incomplete', reason: 'error' }
  if (
    turn.endKind === 'stopped'
    || turn.endKind === 'cancelled'
    || turn.endKind === 'skipped'
    || turn.endKind === 'aborted'
    || turn.endKind === 'blocked'
  ) {
    return { type: 'incomplete', reason: 'stopped' }
  }
  if (isLastTurn && hasPendingApproval) return { type: 'requires-action', reason: 'approval' }
  if (isLastTurn && hasPendingClarification) return { type: 'requires-action', reason: 'clarification' }
  if (turn.endKind === null) return executing ? { type: 'running' } : { type: 'incomplete', reason: 'unknown' }
  return { type: 'complete' }
}

export function stepsOf(turn: DesktopTurnStream): readonly StepItem[] {
  const steps: StepItem[] = []
  for (const part of turn.parts) {
    if (part.kind !== 'tool') continue
    const diff = part.added !== null || part.removed !== null
      ? ` (+${String(part.added ?? 0)} -${String(part.removed ?? 0)})`
      : ''
    steps.push({
      callId: part.callId,
      verb: toolVerb(part.name),
      target: part.file !== null ? toolTarget(part.name, part.file) : null,
      state: part.state,
      detailRef: part.callId,
      techDetail: `${part.name}${part.file !== null ? ` · ${part.file}` : ''}${diff}`,
    })
  }
  return steps
}

export function reasoningOf(turn: DesktopTurnStream): readonly SessionStreamReasoningBlock[] {
  const blocks: SessionStreamReasoningBlock[] = []
  for (const part of turn.parts) {
    if (part.kind !== 'reasoning' || part.text.trim() === '') continue
    blocks.push({ index: part.step ?? part.seq, text: part.text })
  }
  return blocks
}

export function statsOf(turn: DesktopTurnStream, steps: readonly StepItem[], toolByCallId: ReadonlyMap<string, string>, artifactsCount: number | null): TurnStats {
  const durationMs = turn.startedAt !== null && turn.endedAt !== null && turn.endedAt >= turn.startedAt
    ? turn.endedAt - turn.startedAt
    : null
  const sourcesRead = steps.filter((step) => {
    const cls = processToolMeta(toolByCallId.get(step.callId) ?? '').cls
    return cls === 'file' || cls === 'search'
  }).length
  return {
    durationMs,
    sourcesRead: sourcesRead > 0 ? sourcesRead : null,
    artifactsMade: artifactsCount !== null && artifactsCount > 0 ? artifactsCount : null,
    stepCount: steps.length > 0 ? steps.length : null,
  }
}

export function headlineOf(status: NodeStatus, steps: readonly StepItem[], stats: TurnStats, endKind?: string | null): string {
  if (status.type === 'running') {
    const running = steps.find((step) => step.state === 'running')
    if (running !== undefined) {
      return running.target === null ? `正在${running.verb}` : `正在${running.verb}：${running.target}`
    }
    return '正在思考'
  }
  if (status.type === 'requires-action') {
    return status.reason === 'approval' ? '需要你确认一个操作' : '需要你回答几个问题'
  }
  if (status.type === 'incomplete') {
    if (status.reason === 'stopped') {
      if (endKind === 'blocked') return '被阻断结束'
      if (endKind === 'skipped') return '已跳过'
      return stats.durationMs === null ? '已停止' : `已停止 · 用时 ${formatMs(stats.durationMs)}`
    }
    if (status.reason === 'error') return FAILURE_FALLBACK.title
    return status.reason === 'stream-broken' ? '实时显示中断，内容以保存记录为准' : '结果还没确认'
  }
  const parts = ['已完成']
  if (stats.durationMs !== null) parts.push(`用时 ${formatMs(stats.durationMs)}`)
  if (stats.sourcesRead !== null) parts.push(`查阅 ${String(stats.sourcesRead)} 份资料`)
  if (stats.artifactsMade !== null) parts.push(`生成 ${String(stats.artifactsMade)} 份成果`)
  return parts.join(' · ')
}

export function formatMs(ms: number): string {
  if (ms < 1000) return `${String(ms)}ms`
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 60) return `${String(totalSeconds)} 秒`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds === 0 ? `${String(minutes)} 分` : `${String(minutes)} 分 ${String(seconds)} 秒`
}

export function artifactSummaryText(card: DesktopArtifactCard): string | null {
  const parts: string[] = []
  if (card.bytes !== null) {
    if (card.bytes < 1024) parts.push(`${String(card.bytes)} B`)
    else if (card.bytes < 1024 * 1024) parts.push(`${String(Math.max(1, Math.round(card.bytes / 1024)))} KB`)
    else parts.push(`${(card.bytes / (1024 * 1024)).toFixed(1)} MB`)
  }
  if (card.preflight !== undefined && card.preflight.summary.trim() !== '') {
    parts.push(card.preflight.summary.trim())
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

export function shouldShowModelQueue(queue: DesktopModelQueue | null | undefined): queue is DesktopModelQueue {
  if (queue === null || queue === undefined) return false
  if (queue.state === 'unavailable') return true
  return queue.state === 'read' && queue.verdict !== 'idle'
}
