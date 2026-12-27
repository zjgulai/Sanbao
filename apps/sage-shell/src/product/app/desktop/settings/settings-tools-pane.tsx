import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { InfoPopover, StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { useDesktopCopy } from '../ui/i18n.js'
import type { DesktopToolCatalogEntry, DesktopToolsCatalog } from './tools-catalog-parser.js'

const FILTERS = [
  { id: 'all', ariaLabel: '全部', label: '全部' },
  { id: 'shared', ariaLabel: '内置工具', label: '系统内置' },
  { id: 'mcp', ariaLabel: '外部连接工具', label: '外部工具' },
] as const

type SourceFilter = typeof FILTERS[number]['id']

export type ToolRiskCategory = 'read-only' | 'sandbox-file' | 'external-write'

const RISK_BADGE_LABELS: Readonly<Record<ToolRiskCategory, string>> = {
  'read-only': '只读自动放行',
  'sandbox-file': '隔离沙盒确认',
  'external-write': '需人工审批写操作',
}

const RISK_DOT_TONES: Readonly<Record<ToolRiskCategory, StatusDotTone>> = {
  'read-only': 'success',
  'sandbox-file': 'warning',
  'external-write': 'danger',
}

export function classifyToolRisk(entry: DesktopToolCatalogEntry): ToolRiskCategory {
  const haystack = `${entry.name} ${entry.description}`.toLowerCase()
  if (entry.source === 'mcp' && /(write|update|create|delete|remove|send|post|publish|batch|sync|export|modify)/u.test(haystack)) {
    return 'external-write'
  }
  if (/(bash|exec|python|sandbox|shell|file|write|edit|xlsx|excel)/u.test(haystack)) {
    return 'sandbox-file'
  }
  return 'read-only'
}

function approvalText(entry: DesktopToolCatalogEntry): string {
  if (entry.connectorId === null) return '权限：按任务或工作区单独确认'
  if (entry.connectorGrants === null) return `连接器 ${entry.connectorId}：授权状态待读取；当前任务暂不可执行`
  return entry.connectorGrants === 0
    ? `连接器 ${entry.connectorId}：未授权；当前任务不可执行`
    : `连接器 ${entry.connectorId}：已授权 ${String(entry.connectorGrants)} 项；仅在该任务范围内可执行`
}

function parameterText(entry: DesktopToolCatalogEntry): string {
  if (entry.parameterNames.length === 0) return '输入参数：无'
  const required = new Set(entry.requiredParameters)
  const parts = entry.parameterNames.map((name) => (required.has(name) ? `${name}（必填）` : name))
  return `输入参数：${parts.join('、')}`
}

/** Sliding Pill source filter preserving `aria-pressed` semantics for existing tools tests. */
function ToolsSourceSlidingFilter({
  filter,
  sourceCounts,
  onSelect,
}: {
  readonly filter: SourceFilter
  readonly sourceCounts: Readonly<Record<SourceFilter, number>>
  readonly onSelect: (next: SourceFilter) => void
}): ReactNode {
  const groupRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [thumb, setThumb] = useState<{ readonly left: number; readonly width: number }>({ left: 0, width: 0 })

  useLayoutEffect(() => {
    const measure = (): void => {
      const idx = FILTERS.findIndex((item) => item.id === filter)
      const activeEl = idx >= 0 ? itemRefs.current[idx] : null
      if (activeEl !== null && activeEl !== undefined && activeEl.offsetWidth > 0) {
        const nextLeft = activeEl.offsetLeft
        const nextWidth = activeEl.offsetWidth
        setThumb((prev) => (prev.left === nextLeft && prev.width === nextWidth ? prev : { left: nextLeft, width: nextWidth }))
      } else {
        setThumb((prev) => (prev.width === 0 ? prev : { left: 0, width: 0 }))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined' || groupRef.current === null) return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(groupRef.current)
    const idx = FILTERS.findIndex((item) => item.id === filter)
    const activeEl = idx >= 0 ? itemRefs.current[idx] : null
    if (activeEl !== null && activeEl !== undefined) observer.observe(activeEl)
    return () => observer.disconnect()
  }, [filter])

  const ready = thumb.width > 0

  return (
    <div
      ref={groupRef}
      className="sg-segmented"
      role="group"
      aria-label="按来源筛选"
      data-sliding-ready={ready ? 'true' : undefined}
    >
      <span
        className="sg-segmented-thumb"
        aria-hidden="true"
        style={ready ? { transform: `translateX(${String(thumb.left)}px)`, width: `${String(thumb.width)}px` } : { width: 0 }}
      />
      {FILTERS.map((item, idx) => {
        const selected = filter === item.id
        return (
          <button
            key={item.id}
            ref={(node) => { itemRefs.current[idx] = node }}
            type="button"
            className={`sg-segmented-item${selected ? ' is-selected' : ''}`}
            aria-label={item.ariaLabel}
            aria-pressed={selected}
            onClick={() => onSelect(item.id)}
          >
            {`${item.label} ${String(sourceCounts[item.id])}`}
          </button>
        )
      })}
    </div>
  )
}

export function ToolsCatalogPane({ toolsCatalog, onNavigatePage }: {
  readonly toolsCatalog?: DesktopToolsCatalog | null
  /** Reuses the settings shell's existing cross-page navigation (no new route). */
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SourceFilter>('all')
  const [highRiskOnly, setHighRiskOnly] = useState(false)
  const extensionsJump = onNavigatePage === undefined
    ? null
    : <button type="button" className="text-button" aria-label="前往扩展"
        onClick={() => onNavigatePage('扩展')}>前往扩展</button>
  if (toolsCatalog === undefined || toolsCatalog === null) {
    return (
      <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
        <header className="sg-page-header d7-th">
          <div className="sg-page-header-text">
            <div className="sg-page-header-title-row">
              <h2>{copy.settings.toolsTitle}</h2>
            </div>
          </div>
          {extensionsJump === null ? null : <div className="sg-page-header-actions">{extensionsJump}</div>}
        </header>
        <p className="settings-observed-note">还没加载到工具目录。</p>
      </section>
    )
  }
  if (toolsCatalog.state === 'unavailable') {
    return (
      <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
        <header className="sg-page-header d7-th">
          <div className="sg-page-header-text">
            <div className="sg-page-header-title-row">
              <h2>{copy.settings.toolsTitle}</h2>
            </div>
          </div>
          {extensionsJump === null ? null : <div className="sg-page-header-actions">{extensionsJump}</div>}
        </header>
        <p className="settings-observed-note" role="status" data-reason={toolsCatalog.code}>
          {copy.common.unavailableFallback}
        </p>
      </section>
    )
  }
  const q = query.trim().toLowerCase()
  const classified = toolsCatalog.entries.map((entry) => ({ entry, risk: classifyToolRisk(entry) }))
  const mcpCount = toolsCatalog.entries.filter((entry) => entry.source === 'mcp').length
  const sharedCount = toolsCatalog.entries.length - mcpCount
  const highRiskCount = classified.filter((item) => item.risk === 'external-write').length
  const sourceCounts: Readonly<Record<SourceFilter, number>> = {
    all: classified.length,
    shared: sharedCount,
    mcp: mcpCount,
  }
  const entries = classified.filter(({ entry, risk }) =>
    (filter === 'all' || entry.source === filter)
    && (!highRiskOnly || risk === 'external-write')
    && (q === '' || entry.name.toLowerCase().includes(q) || entry.description.toLowerCase().includes(q)))

  const permissionIntersectionTip = (
    <div className="d7-tip">
      <p>每次任务按「组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界」实时计算并记入审计账本。</p>
      <p>全局已注册 ≠ 当前任务可执行；实际执行还受任务范围、账号授权与审批限制。</p>
    </div>
  )

  return (
    <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
      <header className="sg-page-header d7-th">
        <div className="sg-page-header-text">
          <div className="sg-page-header-title-row">
            <h2>{copy.settings.toolsTitle}</h2>
            <InfoPopover content={permissionIntersectionTip} label="工具权限交集说明" />
            <span className="partition-count">{toolsCatalog.entries.length}</span>
          </div>
          <p className="sg-page-header-subtitle page-note">
            {`共有 ${String(toolsCatalog.entries.length)} 个可用工具（其中外部连接 ${String(mcpCount)} 个）。`}
          </p>
          <span className="sg-sr-only" data-tool-executability="not-implied">
            全局已注册 ≠ 当前任务可执行；实际执行还受任务范围、账号授权与审批限制。
          </span>
        </div>
        {extensionsJump === null ? null : <div className="sg-page-header-actions">{extensionsJump}</div>}
      </header>
      <div className="settings-observed-group settings-observed-card d7-card">
        <div className="d7-tb">
          <input
            type="search"
            className="sg-field d7-ts"
            value={query}
            aria-label="搜索工具名或说明"
            placeholder="输入工具名或用途"
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          <ToolsSourceSlidingFilter filter={filter} sourceCounts={sourceCounts} onSelect={setFilter} />
          <div role="group" aria-label="按权限风险筛选">
            <button
              type="button"
              className={`d7-rt${highRiskOnly ? ' is-selected' : ''}`}
              aria-pressed={highRiskOnly}
              onClick={() => setHighRiskOnly((prev) => !prev)}
            >
              <StatusDot tone={highRiskOnly ? 'danger' : 'neutral'} label={`仅看高危写入 ${String(highRiskCount)}`} />
            </button>
          </div>
        </div>
        {toolsCatalog.grantsState === 'unavailable'
          ? <p className="settings-observed-note" role="status">授权记录暂时没加载出来，各连接器授权数暂不可见。</p>
          : null}
        {entries.length === 0
          ? <p className="settings-observed-note">没有找到匹配的工具。</p>
          : (() => {
              const builtin = entries.filter(({ entry }) => entry.source !== 'mcp')
              const external = entries.filter(({ entry }) => entry.source === 'mcp')
              const renderList = (title: string, rows: typeof entries) => rows.length === 0 ? null : (
                <section className="m4-tools-group" aria-label={title}>
                  <h3>{`${title}（${String(rows.length)}）`}</h3>
                  <ul className="d7-tl" aria-label={`${title}列表`}>
                    {rows.map(({ entry, risk }) => (
                      <li
                        className="d7-tr"
                        key={entry.name}
                        data-tool-source={entry.source}
                        data-tool-risk={risk}
                        data-tool-executability="task-scoped"
                      >
                        <span className="settings-row-text">
                          <strong>{entry.name}</strong>
                          {entry.description === '' ? null : <small>{entry.description}</small>}
                          <small>{parameterText(entry)}</small>
                          <small>{approvalText(entry)}</small>
                        </span>
                        <span className="d7-tm">
                          <StatusDot tone={RISK_DOT_TONES[risk]} label={RISK_BADGE_LABELS[risk]} />
                          <span className="d7-to">{entry.source === 'mcp' ? '外部连接' : '系统内置'}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )
              return (
                <div aria-label="工具列表">
                  {renderList('Sage 系统内置基础工具', builtin)}
                  {renderList('来自扩展包与连接器的外部工具', external)}
                </div>
              )
            })()}
      </div>
    </section>
  )
}
