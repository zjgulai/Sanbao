/**
 * F02b + CUX-04 (Figma 帧 06 · 680:2 并行工作卡): Inline parallel subagent child-runs card.
 * Keeps raw machine toolCallId / sessionId values inside `[data-tech-detail="true"]` while
 * preserving readable Chinese task descriptions in default visible copy.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../ui/icons.js'
import { fetchSessionSubRuns, type DesktopSubRun, type DesktopSubRuns } from '../lifecycle-actions.js'

const SUBRUN_STATE_LABEL: Readonly<Record<DesktopSubRun['state'], string>> = {
  running: '进行中',
  completed: '已完成',
  failed: '失败',
  unreadable: '未读出',
}

function isMachineIdentifier(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '') return true
  if (/^(?:call|tool|sub|tc|run|ses)[_:-][a-z0-9_-]+$/iu.test(trimmed)) return true
  return /^[a-z0-9_.:-]+$/iu.test(trimmed) && !/\s/u.test(trimmed)
}

function subRunDisplayTitle(item: DesktopSubRun, index: number): string {
  if (item.toolCallId !== '' && !isMachineIdentifier(item.toolCallId)) {
    return `子任务 · ${item.toolCallId}`
  }
  return `并行子任务 #${String(index + 1)}`
}

export function SessionParallelSubRunsCard({
  sessionId,
  executing,
  hasSubagentClue = false,
  initialSubRuns,
  onSelectSession,
}: {
  readonly sessionId?: string | null | undefined
  readonly executing: boolean
  readonly hasSubagentClue?: boolean | undefined
  readonly initialSubRuns?: DesktopSubRuns | undefined
  readonly onSelectSession?: (subSessionId: string) => void
}): ReactNode {
  const [subRuns, setSubRuns] = useState<DesktopSubRuns | null>(initialSubRuns ?? null)
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (initialSubRuns !== undefined) {
      setSubRuns(initialSubRuns)
      return
    }
    if (!hasSubagentClue || sessionId === undefined || sessionId === null || sessionId === '') {
      return
    }
    let cancelled = false
    void fetchSessionSubRuns().then((res) => {
      if (!cancelled) setSubRuns(res)
    })
    return () => { cancelled = true }
  }, [sessionId, executing, hasSubagentClue, initialSubRuns])

  if (subRuns === null || subRuns.state !== 'read' || subRuns.subRuns.length === 0) return null

  const runningCount = subRuns.subRuns.filter((item) => item.state === 'running').length
  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section className="usage-card session-parallel-subruns sage-chat-card-l2 sage-parallel-subruns"
      data-node-kind="parallel-subruns"
      data-tone="brand"
      aria-label="并行工作卡">
      <header className="settings-observed-row sage-chat-card-head">
        <strong><Icon name="team" size={14} /> {`并行子任务 · ${String(subRuns.subRuns.length)}`}</strong>
        <small className="page-note">
          {runningCount > 0 ? `${String(runningCount)} 项正在并行执行` : '全部子任务已结束'}
        </small>
      </header>
      <ul className="workspace-list" aria-label="并行子任务列表">
        {subRuns.subRuns.map((item: DesktopSubRun, index: number) => {
          const open = expandedIds.has(item.sessionId)
          const statusLabel = SUBRUN_STATE_LABEL[item.state]
          const title = subRunDisplayTitle(item, index)
          return (
            <li key={item.sessionId} className="matter-row" data-subrun-id={item.sessionId} data-subrun-status={item.state}>
              <div className="settings-observed-row">
                <span className="settings-row-text">
                  <strong>{title}</strong>
                  {item.excerpt !== null && item.excerpt !== '' && !open ? <small>{item.excerpt}</small> : null}
                </span>
                <span className="control-item-badge sage-tone-badge"
                  data-tone={item.state === 'completed' ? 'success' : item.state === 'failed' ? 'danger' : 'brand'}>
                  {statusLabel}
                </span>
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
                <summary>查看技术详情</summary>
                <span>{item.toolCallId !== '' ? `${item.toolCallId} · ${item.sessionId}` : item.sessionId}</span>
              </details>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
