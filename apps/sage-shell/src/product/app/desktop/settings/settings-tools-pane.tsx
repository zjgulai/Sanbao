import { useState, type ReactNode } from 'react'

import { useDesktopCopy } from '../ui/i18n.js'
import type { DesktopToolCatalogEntry, DesktopToolsCatalog } from './tools-catalog-parser.js'

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'mcp', label: '外部连接工具' },
  { id: 'shared', label: '内置工具' },
] as const

type SourceFilter = typeof FILTERS[number]['id']

export type ToolRiskCategory = 'read-only' | 'sandbox-file' | 'external-write'

const RISK_FILTERS: readonly { readonly id: 'all' | ToolRiskCategory; readonly label: string }[] = [
  { id: 'all', label: '全部风险' },
  { id: 'read-only', label: '只读检索' },
  { id: 'sandbox-file', label: '沙盒与文件' },
  { id: 'external-write', label: '外部写入' },
]

const RISK_BADGE_LABELS: Readonly<Record<ToolRiskCategory, string>> = {
  'read-only': '只读自动放行',
  'sandbox-file': '隔离沙盒确认',
  'external-write': '需人工审批写操作',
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

export function ToolsCatalogPane({ toolsCatalog, onNavigatePage }: {
  readonly toolsCatalog?: DesktopToolsCatalog | null
  /** Reuses the settings shell's existing cross-page navigation (no new route). */
  readonly onNavigatePage?: (page: '扩展' | '工作区') => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SourceFilter>('all')
  const [riskFilter, setRiskFilter] = useState<'all' | ToolRiskCategory>('all')
  const extensionsJump = onNavigatePage === undefined
    ? null
    : <button type="button" className="text-button" aria-label="前往扩展"
        onClick={() => onNavigatePage('扩展')}>前往扩展</button>
  if (toolsCatalog === undefined || toolsCatalog === null) {
    return <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
      <header>
        <h2>{copy.settings.toolsTitle}</h2>
        {extensionsJump}
      </header>
      <p className="settings-observed-note">还没加载到工具目录。</p>
    </section>
  }
  if (toolsCatalog.state === 'unavailable') {
    return <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
      <header>
        <h2>{copy.settings.toolsTitle}</h2>
        {extensionsJump}
      </header>
      <p className="settings-observed-note" role="status" data-reason={toolsCatalog.code}>
        {copy.common.unavailableFallback}
      </p>
    </section>
  }
  const q = query.trim().toLowerCase()
  const classified = toolsCatalog.entries.map((entry) => ({ entry, risk: classifyToolRisk(entry) }))
  const riskCounts = {
    all: classified.length,
    'read-only': classified.filter((item) => item.risk === 'read-only').length,
    'sandbox-file': classified.filter((item) => item.risk === 'sandbox-file').length,
    'external-write': classified.filter((item) => item.risk === 'external-write').length,
  } as const
  const entries = classified.filter(({ entry, risk }) =>
    (filter === 'all' || entry.source === filter)
    && (riskFilter === 'all' || risk === riskFilter)
    && (q === '' || entry.name.toLowerCase().includes(q) || entry.description.toLowerCase().includes(q)))
  const mcpCount = toolsCatalog.entries.filter((entry) => entry.source === 'mcp').length
  return <section className="settings-observed" aria-label={copy.settings.toolsTitle}>
    <header>
      <h2>{copy.settings.toolsTitle}</h2>
      {extensionsJump}
      <p>{`共有 ${String(toolsCatalog.entries.length)} 个可用工具（其中外部连接 ${String(mcpCount)} 个）。`}</p>
      <p className="page-note" data-tool-executability="not-implied">全局已注册 ≠ 当前任务可执行；实际执行还受任务范围、账号授权与审批限制。</p>
      <p className="page-note">每次任务按「组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界」实时计算并记入审计账本。</p>
    </header>
    <div className="settings-observed-group settings-observed-card">
      <div className="settings-observed-row">
        <label className="settings-row-text">
          <strong>搜索工具</strong>
          <input type="search" value={query} aria-label="搜索工具名或说明"
            placeholder="输入工具名或用途" onChange={(event) => setQuery(event.currentTarget.value)} />
        </label>
        <span role="group" aria-label="按来源筛选">
          {FILTERS.map((item) => <button key={item.id} type="button" className="text-button"
            aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>)}
        </span>
      </div>
      <div className="settings-chip-group" role="group" aria-label="按权限风险筛选">
        {RISK_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`settings-chip${riskFilter === item.id ? ' is-selected' : ''}`}
            aria-pressed={riskFilter === item.id}
            onClick={() => setRiskFilter(item.id)}
          >
            {`${item.label} ${String(riskCounts[item.id])}`}
          </button>
        ))}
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
                <ul className="settings-observed-note" aria-label={`${title}列表`}>
                  {rows.map(({ entry, risk }) => <li className="settings-observed-row" key={entry.name} data-tool-source={entry.source} data-tool-risk={risk} data-tool-executability="task-scoped">
                    <span className="settings-row-text">
                      <strong>{entry.name}</strong>
                      {entry.description === '' ? null : <small>{entry.description}</small>}
                      <small>{parameterText(entry)}</small>
                      <small>{approvalText(entry)}</small>
                    </span>
                    <span className="settings-policy-badge m4-risk-badge">{RISK_BADGE_LABELS[risk]}</span>
                    <span className="settings-observed-state">{entry.source === 'mcp' ? '外部连接' : '系统内置'}</span>
                  </li>)}
                </ul>
              </section>
            )
            return <div aria-label="工具列表">
              {renderList('Sage 系统内置基础工具', builtin)}
              {renderList('来自扩展包与连接器的外部工具', external)}
            </div>
          })()}
    </div>
  </section>
}
