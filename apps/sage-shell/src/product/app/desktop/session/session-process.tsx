import type { ReactNode } from 'react'

import { Icon, type DesktopIconName } from '../ui/icons.js'
import { formatDuration } from './session-artifact-rail.js'
import { processToolAction } from './session-copy.js'
import type { DesktopToolResult, DesktopToolResults, DesktopTurnProcess } from './session.js'
import { ToolResultFieldView } from './session-control-sections.js'

/** A1+A2 (Figma 会话域对照 / DSH conversation.md Group Definition): the process assembly —
 *  the tool-results projection folded into per-turn groups whose members are labeled by tool
 *  class, so the transcript tail reads as "第 3 回合 · 12 项 · 命令×8 检索×3 · 耗时 5m3s"
 *  instead of one flat dump, and the same node set renders expanded inside the rail's 进度
 *  trajectory. Only facts the projection carries are used: `turn` is the fold's own turn
 *  stamp (null = arrived outside a tracked turn, grouped under 回合未记录 — never inferred
 *  from ordering), `tool` names a real logged tool, `title`/`fields`/`state` are the typed
 *  kernel's own output. An unrecognized tool name lands in 其他 with its raw name. */

export type ProcessToolClass = 'shell' | 'search' | 'question' | 'file' | 'other'

interface ProcessToolMeta {
  readonly cls: ProcessToolClass
  readonly label: string
  readonly icon: DesktopIconName
  /** B2 (ADR-0491 D8): the action phrase the summary speaks — 「运行命令」 not 「命令」. */
  readonly action: string
}

const PROCESS_TOOL_META: Readonly<Record<ProcessToolClass, ProcessToolMeta>> = {
  shell: { cls: 'shell', label: '处理数据', icon: 'code', action: '处理数据' },
  search: { cls: 'search', label: '检索', icon: 'search', action: '检索网页' },
  question: { cls: 'question', label: '提问', icon: 'chat', action: '向你提问' },
  file: { cls: 'file', label: '资料', icon: 'file', action: '查看资料' },
  other: { cls: 'other', label: '其他', icon: 'bolt', action: '其他工具' },
}

/** Known tool names → class. The write family never reaches this projection (its fact home is
 *  the turn process), so only the non-write names are mapped; anything else stays 其他. */
const TOOL_NAME_CLASS: Readonly<Record<string, ProcessToolClass>> = {
  bash: 'shell', shell: 'shell', exec: 'shell', run_command: 'shell', terminal: 'shell',
  web_search: 'search', WebSearch: 'search', search: 'search',
  web_fetch: 'search', WebFetch: 'search', fetch: 'search',
  ask_user_question: 'question', ask_user: 'question', question: 'question',
  read: 'file', glob: 'file', grep: 'file', ls: 'file', list: 'file', file_read: 'file',
}

const CLASS_ORDER: readonly ProcessToolClass[] = ['shell', 'search', 'question', 'file', 'other']

export function processToolMeta(tool: string): ProcessToolMeta {
  return PROCESS_TOOL_META[TOOL_NAME_CLASS[tool] ?? 'other']
}

export interface ProcessGroup {
  readonly cls: ProcessToolClass
  readonly label: string
  readonly icon: DesktopIconName
  /** The action phrase used in turn summaries (「运行命令」); `label` stays the short class name. */
  readonly action: string
  readonly items: readonly DesktopToolResult[]
}

/** Fold one turn's results into fixed-order class groups; within a group the fold's own
 *  order (chronological) is preserved. Empty classes produce no group. */
export function groupProcessResults(results: readonly DesktopToolResult[]): readonly ProcessGroup[] {
  const buckets = new Map<ProcessToolClass, DesktopToolResult[]>()
  for (const result of results) {
    const cls = processToolMeta(result.tool).cls
    const bucket = buckets.get(cls)
    if (bucket === undefined) buckets.set(cls, [result])
    else bucket.push(result)
  }
  return CLASS_ORDER
    .map((cls): ProcessGroup | null => {
      const items = buckets.get(cls)
      if (items === undefined) return null
      const meta = PROCESS_TOOL_META[cls]
      return { cls, label: meta.label, icon: meta.icon, action: meta.action, items }
    })
    .filter((group): group is ProcessGroup => group !== null)
}

/** B2 (now ADR-0546 D11): per-tool action verbs moved to `session-copy.ts` — the single
 *  copy home. This re-export keeps existing call-site signatures; the bash family now
 *  speaks 「处理数据」 per the business copy table (raw name stays in data-process-tool). */
export { processToolAction } from './session-copy.js'

/** The turn-process facts the group label may quote — the same projection the footer reads.
 *  Only the turn the process window belongs to gets stats; every other turn shows counts only. */
export interface ProcessTurnStats {
  readonly turn: number | null
  readonly durationMs: number | null
  readonly iterations: number | null
}

export function processTurnStatsOf(turnProcess: DesktopTurnProcess | undefined): ProcessTurnStats | null {
  if (turnProcess === undefined) return null
  return { turn: turnProcess.turn, durationMs: turnProcess.durationMs, iterations: turnProcess.iterations }
}

export interface ProcessTurnGroup {
  /** The fold's turn stamp; null groups results that arrived outside a tracked turn. */
  readonly turn: number | null
  readonly label: string
  readonly count: number
  /** `命令×8 · 检索×3` — per-class counts inside this turn, fixed class order. */
  readonly classSummary: string
  /** `耗时 5m3s · 27 步` — only for the turn the turn-process projection describes. */
  readonly stats: string | null
  readonly classes: readonly ProcessGroup[]
}

/** Group results by their own turn stamp, first-seen order (the fold's chronological order —
 *  no sorting is invented). Within a turn, members keep class grouping. */
export function groupResultsByTurn(
  results: readonly DesktopToolResult[],
  stats: ProcessTurnStats | null = null,
): readonly ProcessTurnGroup[] {
  const buckets = new Map<number | null, DesktopToolResult[]>()
  for (const result of results) {
    const bucket = buckets.get(result.turn)
    if (bucket === undefined) buckets.set(result.turn, [result])
    else bucket.push(result)
  }
  return [...buckets.entries()].map(([turn, items]) => {
    const classes = groupProcessResults(items)
    const classSummary = classes.map((group) => `${group.action}×${group.items.length}`).join(' · ')
    const statParts: string[] = []
    if (stats !== null && stats.turn === turn) {
      if (stats.durationMs !== null) statParts.push(`耗时 ${formatDuration(stats.durationMs)}`)
      if (stats.iterations !== null) statParts.push(`${stats.iterations} 步`)
    }
    return {
      turn,
      label: turn === null ? '回合未记录' : `第 ${turn} 回合`,
      count: items.length,
      classSummary,
      stats: statParts.length === 0 ? null : statParts.join(' · '),
      classes,
    }
  })
}

interface ProcessItemHandlers {
  readonly onArtifactOpen?: (artifactId: string) => void
  readonly onOpenExternal?: (url: string) => void
  readonly onSuggest?: (text: string, forceAppend?: boolean) => void
}

function spreadHandlers(handlers: ProcessItemHandlers) {
  return {
    ...(handlers.onArtifactOpen === undefined ? {} : { onArtifactOpen: handlers.onArtifactOpen }),
    ...(handlers.onOpenExternal === undefined ? {} : { onOpenExternal: handlers.onOpenExternal }),
    ...(handlers.onSuggest === undefined ? {} : { onSuggest: handlers.onSuggest }),
  }
}

function ProcessResultItem({ result, handlers }: {
  readonly result: DesktopToolResult
  readonly handlers: ProcessItemHandlers
}): ReactNode {
  // B2: a known tool heads its row with the action it performed; the raw name stays in
  // data-process-tool for diagnostics. An unknown tool keeps its raw title — nothing is invented.
  const action = processToolAction(result.tool)
  const head = action ?? (result.tool === '' || result.title === result.tool ? result.title : `${result.title} · ${result.tool}`)
  return <li className="tool-result-row" data-process-tool={result.tool}>
    <div className="tool-result-head">{head}</div>
    {result.state === 'unsupported'
      ? <p className="tool-result-note">不支持的结果类型（{result.declaredType}）。</p>
      : result.fields.map((field, index) => <ToolResultFieldView field={field} {...spreadHandlers(handlers)} key={index} />)}
  </li>
}

/** One turn's members rendered flat under per-class labels — the shared inner view of both
 *  the tail's expanded turn group and the rail trajectory (same nodes, same order). */
function ProcessTurnBody({ group, handlers }: {
  readonly group: ProcessTurnGroup
  readonly handlers: ProcessItemHandlers
}): ReactNode {
  return <div className="process-turn-body">
    {group.classes.map((cls) => <div className="process-class-block" data-process-class={cls.cls} key={cls.cls}>
      <p className="process-group-label"><Icon name={cls.icon} size={16} /><span>{cls.label} · {cls.items.length}</span></p>
      <ul className="process-group-list">{cls.items.map((result) => <ProcessResultItem result={result} handlers={handlers} key={result.resultId} />)}</ul>
    </div>)}
  </div>
}

function turnGroupSummary(group: ProcessTurnGroup, compact = false): string {
  // B2: 「处理了 N 项」 replaces the bare count; the compact form drops the turn label
  // because the disclosure already sits inside the reply that turn produced.
  const head = compact ? `处理了 ${group.count} 项` : `${group.label} · 处理了 ${group.count} 项`
  return [head, group.classSummary, group.stats]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ')
}

export interface ProcessSource {
  readonly label: string
  readonly host: string
  readonly url: string
}

const MAX_SOURCE_CHIPS = 12

/** A2 sources: the link fields the typed kernel already validated (label/host/url, bounded,
 *  refused fields excluded by construction) folded into a deduped source list — first-seen
 *  order, display capped with the true remainder count. No URL is ever synthesized. */
export function collectProcessSources(results: readonly DesktopToolResult[]): { readonly sources: readonly ProcessSource[], readonly total: number } {
  const seen = new Set<string>()
  const sources: ProcessSource[] = []
  for (const result of results) {
    if (result.state !== 'read') continue
    for (const field of result.fields) {
      if (field.kind !== 'link' || seen.has(field.url)) continue
      seen.add(field.url)
      sources.push({ label: field.label, host: field.host, url: field.url })
    }
  }
  return { sources: sources.slice(0, MAX_SOURCE_CHIPS), total: sources.length }
}

function ProcessSources({ sources, total, onOpenExternal }: {
  readonly sources: readonly ProcessSource[]
  readonly total: number
  readonly onOpenExternal?: (url: string) => void
}): ReactNode {
  if (sources.length === 0) return null
  return <div className="process-sources">
    <span className="process-sources-label">来源（{total}）</span>
    {sources.map((source) => onOpenExternal === undefined
      ? <span className="process-source" key={source.url}>{source.label}（{source.host}）</span>
      : <button type="button" className="text-button process-source" key={source.url}
        aria-label={`打开来源 ${source.label}（${source.host}）`}
        onClick={() => onOpenExternal(source.url)}>{source.label}（{source.host}）</button>)}
    {total > sources.length ? <span className="process-sources-more">等 {total} 个</span> : null}
  </div>
}

/** The 进度 trajectory view: the same folded nodes rendered flat — every turn and class
 *  visible, no disclosure, because this view exists to show the whole real record. */
export function ProcessTrajectory({ toolResults, turnProcess, ...handlers }: {
  readonly toolResults: DesktopToolResults
  readonly turnProcess?: DesktopTurnProcess
} & ProcessItemHandlers): ReactNode {
  if (toolResults.state !== 'read') {
    return <p className="control-note" role="status" data-reason={toolResults.reason}>工具结果暂时读不出来——不据此断言无结果。</p>
  }
  if (toolResults.results.length === 0) {
    return <p className="control-note">本会话暂无工具执行记录。</p>
  }
  const groups = groupResultsByTurn(toolResults.results, processTurnStatsOf(turnProcess))
  return <div className="process-trajectory">
    {groups.map((group) => <div className="process-trajectory-turn" data-process-turn={group.turn ?? 'untracked'} key={group.turn ?? 'untracked'}>
      <p className="process-turn-label"><Icon name="clock" size={16} /><span>{turnGroupSummary(group)}</span></p>
      <ProcessTurnBody group={group} handlers={handlers} />
    </div>)}
  </div>
}

/** One turn's process disclosure — shared by the tail section (one per turn) and the
 *  inline slot under the reply that turn produced (B2). `compact` drops the turn label
 *  and `sources` renders that turn's own source chips inside the body. */
export function ProcessTurnDetails({ group, live = false, compact = false, sources, ...handlers }: {
  readonly group: ProcessTurnGroup
  readonly live?: boolean
  readonly compact?: boolean
  readonly sources?: { readonly sources: readonly ProcessSource[], readonly total: number }
} & ProcessItemHandlers): ReactNode {
  return <details className={compact ? 'process-turn process-turn-inline' : 'process-turn'}
    data-process-turn={group.turn ?? 'untracked'} open={live}>
    <summary className="process-turn-summary">
      <Icon name="clock" size={16} />
      <span>{turnGroupSummary(group, compact)}</span>
    </summary>
    <ProcessTurnBody group={group} handlers={handlers} />
    {sources === undefined ? null : <ProcessSources sources={sources.sources} total={sources.total}
      {...(handlers.onOpenExternal === undefined ? {} : { onOpenExternal: handlers.onOpenExternal })} />}
  </details>
}

/** The conversation-tail process card: one collapsed-by-default disclosure per turn —
 *  the Devin "worked for Xs · N 步" unit. `live` opens the groups while a turn executes so
 *  in-flight results stream into view; when the turn ends the prop flips back and React
 *  removes `open`, re-collapsing — auto-fold after done. User toggles during idle persist
 *  because the prop value does not change between renders. `excludeTurns` keeps a turn
 *  whose disclosure already renders inline under its reply out of this section (B2). */
export function ProcessResults({ toolResults, turnProcess, live = false, excludeTurns, ...handlers }: {
  readonly toolResults: DesktopToolResults
  readonly turnProcess?: DesktopTurnProcess
  readonly live?: boolean
  readonly excludeTurns?: readonly (number | null)[]
} & ProcessItemHandlers): ReactNode {
  if (toolResults.state !== 'read') {
    // An unavailable read is named with its reason — never rendered as "no results".
    return <section className="tool-results-section" aria-label="工具结果">
      <strong>工具结果</strong>
      <p className="control-note" role="status" data-reason={toolResults.reason}>工具结果暂时读不出来——不据此断言无结果。</p>
    </section>
  }
  if (toolResults.results.length === 0) return null
  const excluded = new Set(excludeTurns ?? [])
  const visible = toolResults.results.filter((result) => !excluded.has(result.turn))
  if (visible.length === 0) return null
  const groups = groupResultsByTurn(visible, processTurnStatsOf(turnProcess))
  const sources = collectProcessSources(visible)
  return <section className="tool-results-section" aria-label="工具结果">
    <strong>工具结果（{visible.length}）</strong>
    {groups.map((group) => <ProcessTurnDetails group={group} live={live} key={group.turn ?? 'untracked'} {...handlers} />)}
    <ProcessSources sources={sources.sources} total={sources.total}
      {...(handlers.onOpenExternal === undefined ? {} : { onOpenExternal: handlers.onOpenExternal })} />
  </section>
}
