/**
 * F02b + CUX-04 (Figma 帧 06 · 680:2 并行工作卡): Inline parallel subagent child-runs card.
 * Keeps raw machine toolCallId / sessionId values inside `[data-tech-detail="true"]` while
 * preserving readable Chinese task descriptions in default visible copy.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { fetchSessionSubRuns, stopSessionSubRun, type DesktopSubRun, type DesktopSubRuns } from '../lifecycle-actions.js'

const SUBRUN_FALLBACK_SEALS: readonly { readonly expertId: string; readonly alias: string }[] = [
  { expertId: 'AGT-001', alias: '衡远' },
  { expertId: 'AGT-008', alias: '观潮' },
  { expertId: 'AGT-022', alias: '觅位' },
]

function resolveSubRunSeal(item: DesktopSubRun, index: number): { readonly expertId: string; readonly alias: string } {
  const alias = item.expertAlias?.trim() ?? ''
  if (alias !== '') {
    const matched = EXPERT_REGISTRY.experts.find((entry) => entry.alias === alias || entry.id === alias)
    if (matched !== undefined) return { expertId: matched.id, alias: matched.alias }
  }
  const fallback = SUBRUN_FALLBACK_SEALS[index % SUBRUN_FALLBACK_SEALS.length]!
  return { expertId: fallback.expertId, alias: alias !== '' ? alias : fallback.alias }
}

function subRunProgressPercent(state: DesktopSubRun['state']): number {
  if (state === 'completed' || state === 'failed') return 100
  if (state === 'running') return 62
  return 18
}

const SUBRUN_STATE_LABEL: Readonly<Record<DesktopSubRun['state'], string>> = {
  queued: '排队中',
  running: '进行中',
  completed: '已完成',
  failed: '失败',
  unreadable: '未读出',
}

function formatSubRunDuration(durationMs: number | null | undefined): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return null
  if (durationMs < 1000) return `${String(Math.round(durationMs))}ms`
  return `${(durationMs / 1000).toFixed(1)}s`
}

function isMachineIdentifier(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return true
  if (/^(?:call|tool|sub|tc|run|ses)[_:-][a-z0-9_-]+$/iu.test(trimmed)) return true
  return /^[a-z0-9_.:-]+$/iu.test(trimmed) && !/\s/u.test(trimmed)
}

function subRunDisplayTitle(item: DesktopSubRun, index: number): string {
  const alias = item.expertAlias?.trim() ?? ''
  const stage = item.stageLabel?.trim() ?? ''
  if (alias !== '' && stage !== '') return `${alias} · ${stage}`
  if (alias !== '') return `${alias} · 并行协作`
  if (stage !== '') return `子任务 · ${stage}`
  if (item.toolCallId !== '' && !isMachineIdentifier(item.toolCallId)) {
    return `子任务 · ${item.toolCallId}`
  }
  return `并行子任务 #${String(index + 1)}`
}

export function SessionParallelSubRunsCard({
  sessionId,
  matterRef,
  executing,
  hasSubagentClue = false,
  initialSubRuns,
  onSelectSession,
}: {
  readonly sessionId?: string | null | undefined
  readonly matterRef?: string | undefined
  readonly executing: boolean
  readonly hasSubagentClue?: boolean | undefined
  readonly initialSubRuns?: DesktopSubRuns | undefined
  readonly onSelectSession?: (subSessionId: string) => void
}): ReactNode {
  const [subRuns, setSubRuns] = useState<DesktopSubRuns | null>(initialSubRuns ?? null)
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())
  const [stoppingId, setStoppingId] = useState<string | null>(null)
  const [stopNote, setStopNote] = useState<string | null>(null)

  useEffect(() => {
    if (initialSubRuns !== undefined) {
      setSubRuns(initialSubRuns)
    }
  }, [initialSubRuns])

  const liveRunningCount = subRuns?.state === 'read'
    ? subRuns.subRuns.filter((item) => item.state === 'running' || item.state === 'queued').length
    : 0
  const shouldPoll = Boolean(sessionId) && (executing || liveRunningCount > 0 || (hasSubagentClue && subRuns === null))

  useEffect(() => {
    if (!shouldPoll) return
    let cancelled = false
    const pull = () => {
      void fetchSessionSubRuns().then((res) => {
        if (!cancelled && res.state === 'read') setSubRuns(res)
      })
    }
    if (initialSubRuns === undefined && hasSubagentClue) pull()
    const timer = setInterval(pull, 2500)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [shouldPoll, initialSubRuns, hasSubagentClue])

  if (subRuns === null || subRuns.state !== 'read' || subRuns.subRuns.length === 0) return null

  const queuedCount = subRuns.subRuns.filter((item) => item.state === 'queued').length
  const runningCount = subRuns.subRuns.filter((item) => item.state === 'running').length
  const completedCount = subRuns.subRuns.filter((item) => item.state === 'completed').length
  const failedCount = subRuns.subRuns.filter((item) => item.state === 'failed' || item.state === 'unreadable').length
  const totalCount = subRuns.subRuns.length
  const convergenceSummary = runningCount > 0
    ? `${String(runningCount)} 项正在并行执行 · 已完成 ${String(completedCount)} / ${String(totalCount)}${queuedCount > 0 ? ` · 排队 ${String(queuedCount)}` : ''}${failedCount > 0 ? ` · 未成功 ${String(failedCount)}` : ''}`
    : queuedCount > 0
      ? `${String(queuedCount)} 项排队等待 · 已完成 ${String(completedCount)} / ${String(totalCount)}${failedCount > 0 ? ` · 未成功 ${String(failedCount)}` : ''}`
      : `全部子任务已收敛完成（完成 ${String(completedCount)} / ${String(totalCount)}${failedCount > 0 ? ` · 未成功 ${String(failedCount)}` : ''}）`
  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const stopBranch = (subSessionId: string) => {
    if (matterRef === undefined || stoppingId !== null) return
    setStoppingId(subSessionId)
    setStopNote(null)
    void stopSessionSubRun(matterRef, subSessionId).then(async (res) => {
      setStoppingId(null)
      if (!res.ok) {
        setStopNote('未能停止该子分支，请稍后核对状态。')
        return
      }
      const next = await fetchSessionSubRuns()
      if (next.state === 'read') setSubRuns(next)
    })
  }

  return (
    <section className="usage-card session-parallel-subruns sage-chat-card-l2 sage-parallel-subruns"
      data-node-kind="parallel-subruns"
      data-tone="brand"
      aria-label="并行工作卡">
      <header className="settings-observed-row sage-chat-card-head">
        <strong><Icon name="team" size={14} /> {`并行子任务 · ${String(totalCount)}`}</strong>
        <small className="page-note" data-subruns-convergence="true">
          {convergenceSummary}
        </small>
        <button
          type="button"
          className="text-button artifact-trigger-cta"
          aria-label="在右侧舞台打开并行执行指挥板"
          onClick={(e) => {
            if (typeof window === 'undefined') return
            window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', {
              detail: {
                kind: 'parallel-subruns',
                title: '并行执行指挥板',
                summary: convergenceSummary,
                triggerEl: e.currentTarget,
              },
            }))
          }}>
          在右侧舞台打开
          <Icon name="right" size={12} />
        </button>
      </header>
      {stopNote !== null ? <p className="control-note" role="status">{stopNote}</p> : null}
      <ul className="workspace-list subruns-atelier-lanes" aria-label="并行子任务列表">
        {subRuns.subRuns.map((item: DesktopSubRun, index: number) => {
          const open = expandedIds.has(item.sessionId)
          const statusLabel = SUBRUN_STATE_LABEL[item.state]
          const title = subRunDisplayTitle(item, index)
          const durationText = formatSubRunDuration(item.durationMs)
          const seal = resolveSubRunSeal(item, index)
          const progressPct = subRunProgressPercent(item.state)
          return (
            <li key={item.sessionId} className="matter-row subruns-lane-row" data-subrun-id={item.sessionId} data-subrun-status={item.state}>
              <div className="settings-observed-row">
                <ExpertPortrait expertId={seal.expertId} alias={seal.alias} size={24} />
                <span className="settings-row-text">
                  <strong>{title}</strong>
                  {item.excerpt !== null && item.excerpt !== '' && !open ? <small>{item.excerpt}</small> : null}
                </span>
                <div className="subruns-lane-bar" aria-hidden="true">
                  <span className="subruns-lane-fill" data-subrun-status={item.state} style={{ width: `${String(progressPct)}%` }} />
                </div>
                {durationText !== null
                  ? <span className="sage-subrun-duration subruns-lane-elapsed" data-tabular="true">{durationText}</span>
                  : null}
                <span className="control-item-badge sage-tone-badge"
                  data-tone={item.state === 'completed' ? 'success' : item.state === 'failed' ? 'danger' : item.state === 'queued' ? 'neutral' : 'brand'}>
                  {statusLabel}
                </span>
                {item.state === 'running' && matterRef !== undefined
                  ? <button type="button" className="text-button" disabled={stoppingId === item.sessionId}
                    aria-label={`停止子分支 ${title}`}
                    onClick={() => stopBranch(item.sessionId)}>
                    {stoppingId === item.sessionId ? '正在停止…' : '停止此分支'}
                  </button>
                  : null}
                {onSelectSession !== undefined
                  ? <button type="button" className="text-button" aria-label={`定位参与者 ${title}`}
                    onClick={() => onSelectSession(item.sessionId)}>跳转参与者</button>
                  : null}
                {item.excerpt !== null && item.excerpt !== '' ? (
                  <button
                    type="button"
                    className="text-button"
                    aria-expanded={open}
                    aria-label={`${open ? '收起' : '展开'}子任务 ${title}`}
                    onClick={() => toggle(item.sessionId)}>
                    {open ? '收起详情' : '查看输出'}
                  </button>
                ) : null}
              </div>
              {open && item.excerpt !== null ? (
                <pre className="knowledge-entry-full">{item.excerpt}</pre>
              ) : null}
              <details className="sage-tech-detail" data-tech-detail="true">
                <summary>展开原始诊断详情</summary>
                <span>{item.toolCallId !== '' ? `${item.toolCallId} · ${item.sessionId}` : item.sessionId}</span>
              </details>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
