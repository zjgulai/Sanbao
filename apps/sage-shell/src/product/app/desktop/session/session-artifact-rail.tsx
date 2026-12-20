import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArtifactVersionBrowser } from './artifact-version-browser.js'
import type { DesktopArtifacts } from '../client/client.js'
import { Icon } from '../ui/icons.js'
import type { DesktopObserveOutcome } from './run-log.js'
import { SessionRailTechDetail } from './session-rail-tech-detail.js'
import { SessionSideChatDrawer, type SessionSideChatDrawerProps } from './session-side-chat-drawer.js'
import type { DesktopTurnProcess } from './session.js'
import { readGeneralToggle } from '../settings/settings-view.js'
import { artifactKindLabel } from './session-copy.js'

export function ArtifactPreviewControls({ artifacts, onArtifactClose, onArtifactFullscreen, onArtifactWindow }: {
  readonly artifacts?: DesktopArtifacts | undefined
  readonly onArtifactClose?: (() => unknown) | undefined
  readonly onArtifactFullscreen?: ((on: boolean) => unknown) | undefined
  readonly onArtifactWindow?: ((action: 'open' | 'close') => unknown) | undefined
}): ReactNode {
  const preview = artifacts?.preview
  if (preview?.state !== 'ready' && preview?.state !== 'opening') return null
  return <div className="artifact-card-actions" data-preview-controls="true" aria-label="预览操作">
    <button className="text-button" aria-label="关闭预览" onClick={() => onArtifactClose?.()}>返回会话</button>
    {preview.state === 'ready' ? <>
      <button className="text-button" aria-label={preview.expanded ? '退出全屏' : '全屏查看'} onClick={() => onArtifactFullscreen?.(!preview.expanded)}>{preview.expanded ? '退出全屏' : '全屏查看'}</button>
      <button className="text-button" aria-label={preview.window ? '关闭独立窗口' : '打开独立窗口'} onClick={() => onArtifactWindow?.(preview.window ? 'close' : 'open')}>{preview.window ? '关闭独立窗口' : '独立窗口'}</button>
    </> : null}
  </div>
}

/** Shared by the turn footer and the A2 process groups — one duration formatter. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return '<1s'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes}m${seconds}s`
}


// ADR-0314 (M03): the network tools' display names — the map applies only to names that
// actually arrive from the base log; no item is ever synthesized from these keys.
const TOOL_VERB: Record<string, string> = {
  write: '写入', edit: '编辑', apply_patch: '编辑',
  WebFetch: '打开网页', WebSearch: '搜索网页', web_fetch: '打开网页', web_search: '搜索网页',
}

/** ADR-0301: the live file activity row — elapsed counts from the moment Sage observed the run. */
export function LiveProcessRow({ item }: { readonly item: DesktopTurnProcess['fileWrites'][number] }): ReactNode {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return <div className="process-live" role="status">
    正在{TOOL_VERB[item.name] ?? item.name} {item.file ?? '文件'}… · {elapsed}s
  </div>
}

/** ADR-0302: one bounded hunk rendered as removed/added lines (red/green, monospace). */
function DiffHunk({ hunk, index }: {
  readonly hunk: DesktopTurnProcess['fileWrites'][number]['hunks'][number]
  readonly index: number
}): ReactNode {
  return <div className="diff-hunk" key={index}>
    {hunk.old !== null
      ? <pre className="diff-old">{hunk.old.split('\n').map((line, lineIndex) => <div key={lineIndex}>{`- ${line}`}</div>)}</pre>
      : null}
    {hunk.new !== null
      ? <pre className="diff-new">{hunk.new.split('\n').map((line, lineIndex) => <div key={lineIndex}>{`+ ${line}`}</div>)}</pre>
      : null}
  </div>
}

/** ADR-0301: the settled or running turn's process card — outcome, duration, iterations and the file list.
 *  ADR-0302 adds the round's change summary and the review surface (审阅 opens the same list). */
export function TurnProcessFooter({ lastTurnEnd, turnProcess, artifactCount, materialCount }: {
  readonly lastTurnEnd: string | null
  readonly turnProcess: DesktopTurnProcess
  /** A2 tail counts (Figma 回合尾栏「完成·成果·资料·时长」): supplied only when the
   *  corresponding projection read succeeded — absent means unread/unavailable, never 0. */
  readonly artifactCount?: number
  readonly materialCount?: number
}): ReactNode {
  const [open, setOpen] = useState(() => readGeneralToggle('默认展开工具调用', false) || !readGeneralToggle('折叠回复过程', true))
  const label = lastTurnEnd === null ? '正在执行'
    : lastTurnEnd === 'completed' ? '已完成'
    : lastTurnEnd === 'error' ? '回合失败'
      : lastTurnEnd === 'aborted' ? '已停止'
        : lastTurnEnd === 'blocked' ? '被阻断结束'
          : '本轮已结束'
  const meta: string[] = []
  if (artifactCount !== undefined) meta.push(`成果 ${artifactCount}`)
  if (materialCount !== undefined) meta.push(`资料 ${materialCount}`)
  if (turnProcess.durationMs !== null && lastTurnEnd !== null && lastTurnEnd !== 'error' && lastTurnEnd !== 'aborted') {
    meta.push(`耗时 ${formatDuration(turnProcess.durationMs)}`)
  }
  if (turnProcess.iterations !== null) meta.push(`${turnProcess.iterations} 步`)
  if (turnProcess.retries !== null && turnProcess.retries > 0) meta.push(`重试 ${String(turnProcess.retries)}`)
  if (readGeneralToggle('显示工具调用次数', false)) meta.push(`工具调用 ${String(turnProcess.fileWrites.length)} 次`)
  const changed = turnProcess.fileWrites.filter((item) => item.added !== null || item.removed !== null)
  const fileCount = new Set(turnProcess.fileWrites.map((item) => item.file).filter((file): file is string => file !== null)).size
  const addedTotal = changed.reduce((sum, item) => sum + (item.added ?? 0), 0)
  const removedTotal = changed.reduce((sum, item) => sum + (item.removed ?? 0), 0)
  return <div className="turn-process" {...(lastTurnEnd !== null ? { 'data-turn-end': lastTurnEnd } : { 'data-turn-process': 'running' })}>
    <span className="turn-process-label" role="status">{label}{meta.length === 0 ? '' : ` · ${meta.join(' · ')}`}</span>
    {changed.length > 0
      ? <span className="turn-process-summary">
        本轮文件修改摘要：{fileCount} 个文件 · +{addedTotal}/-{removedTotal}
        {' '}
        <button className="text-button" aria-label="审阅本轮修改" onClick={() => setOpen((value) => !value)}>审阅</button>
      </span>
      : null}
    {turnProcess.fileWrites.length > 0
      ? <div className="turn-process-files">
        <button className="text-button turn-process-toggle" aria-label="执行过程" aria-expanded={open} onClick={() => setOpen((value) => !value)}><Icon name={open ? 'down' : 'chevron'} size={16} />执行过程（{turnProcess.fileWrites.length}）</button>
        {open
          ? <ul>
            {turnProcess.fileWrites.map((item, index) => <li key={index}>
              <div className="turn-item-head">
                {TOOL_VERB[item.name] ?? item.name} {item.file ?? '文件'} · {item.state === 'done' ? '完成' : item.state === 'failed' ? '失败' : '进行中'}
                {item.durationMs !== null ? ` · ${formatDuration(item.durationMs)}` : ''}
                {item.added !== null || item.removed !== null ? ` · +${item.added ?? 0}/-${item.removed ?? 0}` : ''}
              </div>
              {item.hunks.length > 0
                ? <details className="turn-item-diff">
                  <summary>查看本次修改</summary>
                  {item.hunks.map((hunk, hunkIndex) => <DiffHunk hunk={hunk} index={hunkIndex} key={hunkIndex} />)}
                </details>
                : null}
            </li>)}
          </ul>
          : null}
      </div>
      : null}
  </div>
}

// Review fix: every refusal code the failed state can carry gets its own sentence — the raw
// identifier never reaches the user (walkthrough step 17); unknown codes fall back to a generic
// sentence and keep the identifier on data-reason.
const ARTIFACT_FAILURE_SENTENCE: Readonly<Record<string, string>> = {
  'artifact-source-absent': '文件已不在工作区',
  'artifact-version-changed': '文件版本已变化——不会静默切到新版本',
  'artifact-not-text': '非文本内容，无法预览',
  'artifact-too-large': '文件超过预览上限，未读取',
  'artifact-format-deferred': '原格式预览尚未接通',
  'artifact-format-unsupported': '不支持预览',
  'artifact-csv-parse-failed': '表格解析未通过',
  'artifact-load-failed': '预览装载失败',
  'artifact-preview-window-unavailable': '预览窗口不可用',
  'artifact-window-closed': '预览窗口已关闭',
  'artifact-window-load-failed': '预览窗口装载失败',
}

function artifactFailureText(code: string): string {
  return ARTIFACT_FAILURE_SENTENCE[code] ?? '请稍后重试'
}

function bytesLabel(bytes: number | null): string {
  if (bytes === null) return '大小未知'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Figma frames 05/13: the rail's fixed context tabs are 进度/成果/资料; 参与者 joins only when
 *  a real session-level participant projection supplies rows (no source → no tab, never a
 *  fabricated count). An opened artifact preview joins as its own tab, and the whole strip
 *  stays within Figma's six-tab ceiling. */
const RAIL_TABS = [
  { id: 'thread', label: '进度' },
  { id: 'artifacts', label: '成果' },
  { id: 'materials', label: '资料' },
] as const

/** ADR-0459 (frame 13): Figma caps the rail strip at six tabs — four fixed context tabs plus
 *  opened artifact previews. Sage previews one artifact at a time, so the strip tops out at
 *  five; the constant keeps the contract visible for the day multi-preview lands. */
export const ARTIFACT_RAIL_TAB_LIMIT = 6

/** One real session participant row — supplied only from an authoritative projection. */
export interface ArtifactRailParticipant {
  readonly id: string
  readonly name: string
  readonly role: string
}

export interface ArtifactRailSourceHighlight {
  readonly key: string
  readonly ordinal: number
  readonly docTitle: string
  readonly excerpt: string
  readonly inViewport: boolean
  readonly docId?: string
  readonly lineRange?: readonly [number, number]
}

/** A session-owned panel that has no Figma context tab of its own (side chats, terminal,
 *  archive, orchestration entry). It renders as a collapsible section inside 进度 instead of
 *  occupying a tab, so the strip stays inside Figma's six-tab contract. */
export interface ArtifactRailThreadSection {
  readonly id: string
  readonly label: string
  readonly content: ReactNode
}

/** F10 (帧 56): the version browser mounts only after the user opens it,
 *  so an unopened card costs zero requests. */
function ArtifactVersionsEntry({ artifactId, name }: { readonly artifactId: string; readonly name: string }): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <div className="artifact-versions-entry">
      <button
        type="button"
        className="text-button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >版本历史</button>
      {open ? <ArtifactVersionBrowser artifactId={artifactId} name={name} /> : null}
    </div>
  )
}

/** ADR-0300 + WP-3e: the right rail — task thread, artifacts, materials, and caller-supplied panels. */
export function ArtifactRail({ title, turnProcess, turnStatusSummary, artifacts, materialsContent, materialsCount, sourceHighlights, activeSourceKey, onOpenSourceDocument, participants, companionBrowser, threadSections, techDetailSections, techDetailDefaultOpen = false, techDetailOpenTick = 0, previewControlsInToolbar = false, inert = false, sideChatDrawer, onOpenSideChatDrawer, sideChatCount, workflowProgress, trajectory, onArtifactOpen, onArtifactRetry, onArtifactClose, onArtifactFullscreen, onArtifactWindow, onObserve, observeBusy, observeNote }: {
  readonly title: string
  readonly turnProcess?: DesktopTurnProcess
  /** CUX-07: cross-turn summary synced with main-column TurnStatus in the 进度 header. */
  readonly turnStatusSummary?: string | null
  /** Absent means the state slot was never read — NOT that there are no artifacts. The two
   *  must never be drawn the same way: an empty list under `read` is a fact, an absent slot
   *  is an open question. */
  readonly artifacts?: DesktopArtifacts
  /** The 资料 panel body (the caller owns the attachments projection); the tab itself is fixed. */
  readonly materialsContent?: ReactNode
  /** Real attachment count — shown on the 资料 tab only when the projection was read. */
  readonly materialsCount?: number
  /** A08d: hit paragraphs synced with MarketInsightsCard source locator clicks. */
  readonly sourceHighlights?: readonly ArtifactRailSourceHighlight[]
  readonly activeSourceKey?: string | null
  readonly onOpenSourceDocument?: (docId: string) => void
  /** Real session participants — the 参与者 tab exists only when this list is non-empty. */
  readonly participants?: readonly ArtifactRailParticipant[]
  /** B03b+ (ADR-0528): opt-in controlled sandboxed companion browser panel; absent when disabled. */
  readonly companionBrowser?: ReactNode | undefined
  /** Session-owned panels rendered as collapsible sections inside 进度 (see the type's doc). */
  readonly threadSections?: readonly ArtifactRailThreadSection[]
  /** CUX-07: engineering sections folded inside collapsed 技术详情 instead of default view. */
  readonly techDetailSections?: readonly ArtifactRailThreadSection[]
  readonly techDetailDefaultOpen?: boolean
  readonly techDetailOpenTick?: number
  readonly previewControlsInToolbar?: boolean
  readonly inert?: boolean
  /** CUX-07: overlay side-chat drawer (?panel=side-chat), never occupying a rail tab slot. */
  readonly sideChatDrawer?: SessionSideChatDrawerProps | null
  readonly onOpenSideChatDrawer?: (opener: HTMLElement) => void
  readonly sideChatCount?: number
  /** Wave S3A (`app_a06b`): optional 4-step workflow progress card shown at top of 进度 tab. */
  readonly workflowProgress?: ReactNode
  /** A1 trajectory view: the folded process nodes rendered flat inside 进度, above the
   *  collapsible auxiliary sections. Absent = no process projection was supplied. */
  readonly trajectory?: ReactNode
  readonly onArtifactOpen?: (artifactId: string) => void | Promise<unknown>
  readonly onArtifactRetry?: () => void
  readonly onArtifactClose?: () => void
  readonly onArtifactFullscreen?: (on: boolean) => void
  readonly onArtifactWindow?: (action: 'open' | 'close') => void
  /** Ask the service to observe file changes; the cards arrive on the next state read. */
  readonly onObserve?: () => Promise<DesktopObserveOutcome>
  readonly observeBusy?: boolean
  readonly observeNote?: string | null
}): ReactNode {
  const preview = artifacts?.preview ?? { state: 'closed' as const }
  // Frame 13: a tab count is a fact only when its projection was actually read; an unread
  // slot shows no count rather than a fabricated 0.
  const artifactCount = artifacts?.state === 'read' ? artifacts.cards.length : undefined
  const participantRows = participants ?? []
  const previewTab = preview.state === 'opening' || preview.state === 'ready'
    ? { id: `preview-${preview.artifactId}`, label: preview.name }
    : null
  const tabs: ReadonlyArray<{ id: string, label: string, count?: number }> = [
    ...RAIL_TABS.map((tab) => ({
      ...tab,
      ...(tab.id === 'artifacts' && artifactCount !== undefined ? { count: artifactCount } : {}),
      ...(tab.id === 'materials' && materialsCount !== undefined ? { count: materialsCount } : {}),
    })),
    ...(participantRows.length > 0 ? [{ id: 'participants', label: '参与者', count: participantRows.length }] : []),
    ...(companionBrowser === undefined ? [] : [{ id: 'browser', label: '浏览器' }]),
    ...(previewTab === null ? [] : [previewTab]),
  ].slice(0, ARTIFACT_RAIL_TAB_LIMIT)
  const [activeTab, setActiveTab] = useState<string>('thread')
  const sourceCardRefs = useRef(new Map<string, HTMLElement>())
  const previewTabId = previewTab?.id ?? null
  useEffect(() => {
    if (previewTabId !== null && !previewControlsInToolbar) setActiveTab(previewTabId)
  }, [previewTabId, previewControlsInToolbar])
  useEffect(() => {
    if (activeSourceKey == null || activeSourceKey === '' || sourceHighlights === undefined || sourceHighlights.length === 0) return
    setActiveTab('materials')
    sourceCardRefs.current.get(activeSourceKey)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [activeSourceKey, sourceHighlights])
  // A panel can disappear when its backing slot goes unread; never leave the strip pointing
  // at a tab that no longer exists.
  const shownTab = tabs.some((tab) => tab.id === activeTab) ? activeTab : 'thread'
  const tabRefs = useRef<Array<HTMLDivElement | null>>([])
  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = tabs.findIndex((tab) => tab.id === shownTab)
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (delta === 0 && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + delta + tabs.length) % tabs.length
    const next = tabs[nextIndex]
    if (next === undefined) return
    setActiveTab(next.id)
    tabRefs.current[nextIndex]?.focus()
  }
  return <aside className="artifact-rail" aria-label="会话侧栏" inert={inert}>
    <div className="artifact-rail-scroll-body" inert={sideChatDrawer?.open === true}>
    <div className="page-tabs artifact-rail-tabs" role="tablist" aria-label="会话侧栏视图" onKeyDown={onTabKeyDown}>
      {tabs.map((tab, index) => <div key={tab.id} role="tab"
        id={`artifact-rail-tab-${tab.id}`} aria-selected={shownTab === tab.id}
        aria-controls={`artifact-rail-panel-${tab.id}`} tabIndex={shownTab === tab.id ? 0 : -1}
        className={shownTab === tab.id ? 'active' : ''}
        ref={(node) => { tabRefs.current[index] = node }}
        onClick={() => setActiveTab(tab.id)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          setActiveTab(tab.id)
        }}>{tab.count === undefined ? tab.label : `${tab.label} ${String(tab.count)}`}</div>)}
    </div>
    <section className="rail-section rail-thread" aria-label="进度" role="tabpanel"
      id="artifact-rail-panel-thread" aria-labelledby="artifact-rail-tab-thread" hidden={shownTab !== 'thread'}>
      <header className="artifact-rail-header">
        <h2>进度</h2>
        {onOpenSideChatDrawer !== undefined
          ? <button type="button" className="text-button sage-rail-sidechat-btn" aria-label="打开侧聊抽屉"
            onClick={(event) => onOpenSideChatDrawer(event.currentTarget)}>
            <Icon name="chat" size={14} />
            {sideChatCount !== undefined && sideChatCount > 0 ? `侧聊 ${String(sideChatCount)}` : '侧聊'}
          </button>
          : null}
      </header>
      <p className="rail-thread-title">{title}</p>
      {turnStatusSummary !== undefined && turnStatusSummary !== null && turnStatusSummary.trim() !== ''
        ? <p className="rail-thread-status control-note" data-rail-turn-summary="true">{turnStatusSummary}</p>
        : null}
      <p className="rail-thread-updated">{turnProcess?.endedAt !== null && turnProcess?.endedAt !== undefined
        ? `更新于 ${new Date(turnProcess.endedAt).toLocaleString('zh-CN', { hour12: false })}`
        : '尚无已结束回合'}</p>
      {workflowProgress}
      {trajectory}
      {(threadSections ?? [])
        .filter((section) => sideChatDrawer === undefined || sideChatDrawer === null ? true : (section.id !== 'side-chats' && section.id !== 'sidechats'))
        .map((section) => <details key={section.id} className="rail-thread-tool">
          <summary>{section.label}</summary>
          {section.content}
        </details>)}
      {techDetailSections !== undefined && techDetailSections.length > 0
        ? <SessionRailTechDetail sections={techDetailSections} defaultOpen={techDetailDefaultOpen} openTick={techDetailOpenTick} />
        : null}
    </section>
    <section className="rail-section rail-artifacts" aria-label="成果" role="tabpanel"
      id="artifact-rail-panel-artifacts" aria-labelledby="artifact-rail-tab-artifacts" hidden={shownTab !== 'artifacts'}>
      <header className="artifact-rail-header">
        <strong>成果</strong>
        {onObserve === undefined ? null : <button className="text-button" aria-label="观察本次运行的文件变化"
          disabled={observeBusy === true} onClick={() => { void onObserve() }}>
          {observeBusy === true ? '观察中…' : '观察文件变化'}
        </button>}
      </header>
      {observeNote !== undefined && observeNote !== null ? <p className="artifact-rail-note" role="status">{observeNote}</p> : null}
      {artifacts === undefined
        ? <p className="artifact-empty rail-empty">产物尚未读取</p>
        : artifacts.state !== 'read'
          ? <p className="artifact-empty rail-empty">产出物读取不可用</p>
          : artifacts.cards.length === 0
            ? <p className="artifact-empty rail-empty">尚无观察到产出物</p>
            : artifacts.cards.map((card) => <div className="artifact-card" key={card.artifactId}>
          <div className="artifact-card-title"><span className="artifact-name">{card.name}</span><span className="artifact-kind">{artifactKindLabel(card.kind) ?? '文件'}</span></div>
          {card.kind === 'binary'
            ? <div className="artifact-kind-note">不支持预览</div>
            : null}
          <div className="artifact-card-meta">
            {card.state === 'ready' ? bytesLabel(card.bytes) : card.state === 'absent' ? '已不在工作区' : '尚未确认'}
            {card.preflight === undefined ? '' : ` · ${card.preflight.summary}`}
          </div>
          <div className="artifact-card-actions">
            <button className="text-button" aria-label={`面板打开 ${card.name}`} onClick={() => onArtifactOpen?.(card.artifactId)}>打开</button>
          </div>
          <details className="artifact-menu">
            <summary aria-label={`更多文件操作 ${card.name}`}>更多操作</summary>
            <div className="artifact-menu-body">
              <button className="text-button" aria-label={`面板打开选项 ${card.name}`} onClick={() => onArtifactOpen?.(card.artifactId)}>面板打开</button>
              <button
                className="text-button"
                aria-label={`独立窗口 ${card.name}`}
                disabled={preview.state === 'opening'}
                onClick={() => {
                  if ((preview.state !== 'ready' || preview.artifactId !== card.artifactId) && onArtifactOpen !== undefined) {
                    void Promise.resolve(onArtifactOpen(card.artifactId)).then(() => { onArtifactWindow?.('open') })
                    return
                  }
                  onArtifactWindow?.('open')
                }}
              >独立窗口</button>
            </div>
          </details>
          <ArtifactVersionsEntry artifactId={card.artifactId} name={card.name} />
        </div>)}
      {preview.state === 'failed'
        ? <div className="artifact-preview-status" data-artifact-preview="failed" role="status" data-reason={preview.code}>
          <p>打开失败：{artifactFailureText(preview.code)}</p>
          {preview.retryable ? <button className="text-button" aria-label="重试打开" onClick={() => onArtifactRetry?.()}>重试</button> : null}
        </div>
        : null}
    </section>
    <section className="rail-section rail-materials" role="tabpanel"
      id="artifact-rail-panel-materials" aria-labelledby="artifact-rail-tab-materials" hidden={shownTab !== 'materials'}>
      {materialsContent}
      {sourceHighlights !== undefined && sourceHighlights.length > 0
        ? <div className="rail-source-highlights" aria-label="命中原文段落">
          <strong>命中原文段落</strong>
          {sourceHighlights.map((item) => {
            const active = activeSourceKey === item.key
            return <article
              key={item.key}
              className="rail-source-card"
              data-source-key={item.key}
              data-active={active ? 'true' : undefined}
              ref={(node) => {
                if (node === null) sourceCardRefs.current.delete(item.key)
                else sourceCardRefs.current.set(item.key, node)
              }}
            >
              <div className="rail-source-card-head">
                <span className="sage-tone-badge" data-tone={active ? 'warning' : 'neutral'}>{`引用 ${String(item.ordinal)}`}</span>
                <span>{item.docTitle}</span>
                {item.inViewport ? null : <span className="sage-tone-badge" data-tone="warning">视窗外</span>}
              </div>
              {item.lineRange === undefined ? null : <small className="page-note">{`第 ${String(item.lineRange[0])}–${String(item.lineRange[1])} 行`}</small>}
              <p className="rail-source-excerpt">{item.excerpt}</p>
              {!item.inViewport && item.docId !== undefined && onOpenSourceDocument !== undefined
                ? <button type="button" className="text-button" onClick={() => onOpenSourceDocument(item.docId!)}>视窗外 · 查看原文档</button>
                : null}
            </article>
          })}
        </div>
        : null}
    </section>
    {participantRows.length > 0
      ? <section className="rail-section rail-participants" aria-label="参与者" role="tabpanel"
        id="artifact-rail-panel-participants" aria-labelledby="artifact-rail-tab-participants" hidden={shownTab !== 'participants'}>
        <header className="artifact-rail-header"><strong>参与者</strong></header>
        <ul className="rail-participant-list">
          {participantRows.map((participant) => <li key={participant.id}>
            <span className="rail-participant-name">{participant.name}</span>
            <span className="rail-participant-role">{participant.role}</span>
          </li>)}
        </ul>
      </section>
      : null}
    {companionBrowser !== undefined
      ? <section className="rail-section rail-browser" aria-label="浏览器" role="tabpanel"
        id="artifact-rail-panel-browser" aria-labelledby="artifact-rail-tab-browser" hidden={shownTab !== 'browser'}>
        <header className="artifact-rail-header"><strong>受控伴随浏览器</strong></header>
        {companionBrowser}
      </section>
      : null}
    {previewTab !== null
      ? <section className="rail-section rail-preview" role="tabpanel"
        id={`artifact-rail-panel-${previewTab.id}`} aria-labelledby={`artifact-rail-tab-${previewTab.id}`}
        hidden={shownTab !== previewTab.id}>
        {preview.state === 'opening'
          ? <div className="artifact-preview-status" data-artifact-preview="opening" role="status">正在打开：{preview.name}</div>
          : preview.state === 'ready'
            ? <div className="artifact-preview-status" data-artifact-preview="ready" role="status">
              <p>已在右侧打开：{preview.name}</p>
              {preview.missingFonts !== undefined && preview.missingFonts.length > 0
                ? <p className="artifact-kind-note" role="note">缺失字体：{preview.missingFonts.join('、')}——预览可能与原排版有差异</p>
                : null}
              {previewControlsInToolbar ? null : <ArtifactPreviewControls artifacts={artifacts} onArtifactClose={onArtifactClose} onArtifactFullscreen={onArtifactFullscreen} onArtifactWindow={onArtifactWindow} />}
            </div>
            : null}
      </section>
      : null}
    </div>
    {sideChatDrawer !== undefined && sideChatDrawer !== null
      ? <SessionSideChatDrawer {...sideChatDrawer} />
      : null}
  </aside>
}

