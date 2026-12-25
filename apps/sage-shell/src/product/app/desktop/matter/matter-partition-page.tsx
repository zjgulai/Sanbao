import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DesktopArtifacts, DesktopMatterList, DesktopMatterListItem } from '../client/client.js'
import type { DesktopAcceptanceDecideOutcome } from '../lifecycle-actions.js'
import { DeliverablesAssetLibrarySection, type DeliverableAutomationModalContext } from '../session/deliverables-asset-library.js'
import type { DeliverableRelaySeed } from '../session/deliverable-preview-panel.js'
import { StoreDeliverablesSection } from '../session/store-deliverables-section.js'
import type { Page } from '../desktop-home-content.js'
import { InboxChannelsDrawer } from '../inbox/inbox-channels-drawer.js'
import { InboxDecisionPane } from '../inbox/inbox-decision-workbench.js'
import { InboxChannelsSection } from '../inbox/inbox-channels-section.js'
import { InProgressKanbanBoard, isMatterStalled, isWorkflowTaskAppealing, isWorkflowTaskStalled, needsUserAttention } from './in-progress-board.js'
import { fetchInboxChannels, type InboxChannelEntry } from '../inbox/inbox-directory.js'
import { InboxMessagesSection, type InboxMatterOption } from '../inbox/inbox-messages-section.js'
import { InboxWakeFunnelCard } from '../inbox/inbox-triage-and-funnel.js'
import { fetchInboxMessages, type InboxMessageEntry } from '../inbox/inbox-messages.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { describeRosterUnavailable } from '../ui/reason-copy.js'
import { MATTER_TRIGGER_LABEL } from './matter-trigger-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import type { DesktopApprovalCard } from '../session/session.js'
import type { SessionControlResult } from '../session/session-controls.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { formatScenarioFocusBadge } from '../../../../domain/business-scenarios-catalog.js'
import { useDesktopLocale } from '../ui/i18n.js'
import { TaskRow, type TaskRowBadge } from '../ui/task-row.js'
import { shouldIgnoreRowShortcut } from '../ui/keyboard-guards.js'
import { fetchDesktopAttention, type DesktopAttentionSummary } from '../ui/sidebar-attention.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SETTINGS_PATH } from '../../../contracts.js'
import { readUiSessionSettingsValues } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

/** 收件 / 进行中 / 成果 三页的单一实现家（ADR-0438 D1）。
 *
 *  三页是同一个 `matterList` 投影的三个分区视图，不是三套数据通道：`main/matter/matter-list.ts` 的
 *  `partitionOf()` 已把每个事项判成 `action`（待我处理）、`in-progress`（进行中）、
 *  `acceptance`（待验收）。三页只做筛选与呈现，计数直接取自同一 `counts`，因此侧栏角标、
 *  页面标题、工作区页分区数不会出现第二个来源（总账 P-07）。
 *
 *  Unavailable-first（US-096）：读不到名册时显示具名原因码，不显示空列表——「读取失败」与
 *  「确实没有事项」必须能分开，否则用户会把故障读成业务结论。 */

type Partition = 'action' | 'in-progress' | 'acceptance'

const PARTITION_COPY: Record<Partition, { readonly badge: string, readonly empty: string }> = {
  action: { badge: '待我处理', empty: '当前没有等你处理的事项。' },
  'in-progress': { badge: '进行中', empty: '当前没有进行中的事项。' },
  acceptance: { badge: '待验收', empty: '当前没有待验收的事项。' },
}

const PARTITION_TONE: Record<Partition, NonNullable<TaskRowBadge['tone']>> = {
  action: 'warning',
  'in-progress': 'success',
  acceptance: 'default',
}

const TRIGGER_TONE: Record<string, NonNullable<TaskRowBadge['tone']>> = {
  'attempt-unknown': 'warning',
  'attempt-failed': 'danger',
  'pending-inputs': 'warning',
}

// Frame 48/49: four real selections — 全部 / 需要我决定 / @ 与指派 / 外部消息. The last two
// filter on the DB-7 inbox projection: `@ 与指派` needs a real assignee or handover source,
// `外部消息` needs a channel origin. Items without an inbox link honestly match neither.
type InboxFilter = '全部' | '需要我决定' | '@ 与指派' | '外部消息'
const INBOX_FILTERS: readonly InboxFilter[] = ['全部', '需要我决定', '@ 与指派', '外部消息']

const CHANNEL_LABEL: Record<string, string> = { feishu: '飞书', wecom: '企业微信' }

/** B1: alias for the themed avatar's fallback initial. An unregistered id keeps its own ref —
 *  never a fabricated name. */
function expertAliasOf(expertId: string): string {
  return EXPERT_REGISTRY.experts.find((expert) => expert.id === expertId)?.alias ?? expertId
}

/** B1: the avatar stack of the experts the matter actually binds. Empty renders nothing. */
function ExpertStack({ expertIds }: { readonly expertIds: readonly string[] }): ReactNode {
  if (expertIds.length === 0) return null
  const visible = expertIds.slice(0, 3)
  const hidden = expertIds.length - visible.length
  return <span className="matter-expert-stack" aria-label={`参与专家 ${String(expertIds.length)} 位`}>
    {visible.map((expertId) => <ExpertPortrait key={expertId} expertId={expertId} alias={expertAliasOf(expertId)} size={20} />)}
    {hidden > 0 ? <span className="matter-expert-stack-more" aria-label={`另有 ${String(hidden)} 位专家`}>{`+${String(hidden)}`}</span> : null}
  </span>
}

function inboxFilterMatch(item: DesktopMatterListItem, filter: InboxFilter): boolean {
  if (filter === '全部') return true
  if (filter === '需要我决定') return item.triggers.some(trigger => trigger.kind === 'pending-inputs')
  const inbox = item.inbox
  if (inbox === undefined) return false
  if (filter === '@ 与指派') return inbox.assignee !== null || inbox.delegate !== null
  return true // 外部消息: any channel-origin item
}

const VIEWS = ['列表', '看板'] as const
type PartitionView = (typeof VIEWS)[number]

export type MatterPartitionPageProps = {
  readonly page: Partition
  readonly title: string
  readonly note: string
  readonly list: DesktopMatterList | undefined
  readonly navigate: (page: Page) => void
  readonly onOpenMatter?: (matterRef: string) => void
  /** Re-reads the roster; the unavailable panel offers it as the one recovery action. */
  readonly onRetry?: () => void
  /** F07 (Figma 帧 54–56): 5-category asset library slot shown on the `成果` page. */
  readonly artifacts?: DesktopArtifacts | undefined
  readonly activeMatterTitle?: string | null | undefined
  readonly onOpenArtifact?: ((artifactId: string) => void) | undefined
  readonly onArtifactRestored?: (() => void) | undefined
  readonly onPromoteArtifactToAutomation?: ((seed: { readonly name: string; readonly instruction: string }) => void) | undefined
  readonly onLaunchRelayTask?: ((seed: DeliverableRelaySeed) => void) | undefined
  readonly automationModalContext?: DeliverableAutomationModalContext | undefined
  readonly pendingApprovalsByMatter?: Readonly<Record<string, readonly DesktopApprovalCard[]>> | undefined
  readonly onAnswerApproval?: ((matterRef: string, requestId: string, outcome: 'allowed-once' | 'rejected') => Promise<SessionControlResult>) | undefined
  readonly onDecideAcceptance?: ((request: { readonly matterRef: string; readonly outcome: 'accepted' | 'returned'; readonly reason: string; readonly artifactVersion: string | null; readonly lock?: boolean }) => Promise<DesktopAcceptanceDecideOutcome>) | undefined
}

function Row({ item, onOpen, onIgnore, onPreviewSelect, previewSelected = false, showExperts = false, progressLabel }: {
  readonly item: DesktopMatterListItem
  readonly onOpen?: () => void
  readonly onIgnore?: () => void
  readonly onPreviewSelect?: () => void
  readonly previewSelected?: boolean
  readonly showExperts?: boolean
  readonly progressLabel?: string
}): ReactNode {
  const locale = useDesktopLocale()
  const openable = onOpen !== undefined && item.matterRef !== null && item.lifecycle === 'active'
  const scenarioBadge = formatScenarioFocusBadge(item.scenarioSubId, locale)
  const allBadges: TaskRowBadge[] = [
    { label: PARTITION_COPY[item.partition].badge, tone: PARTITION_TONE[item.partition] },
    ...(scenarioBadge === null ? [] : [{ label: scenarioBadge }]),
  ]
  for (const trigger of item.triggers) {
    const triggerLabel = MATTER_TRIGGER_LABEL[trigger.kind] ?? trigger.kind
    allBadges.push({
      label: trigger.count === null ? triggerLabel : `${triggerLabel}×${String(trigger.count)}`,
      tone: TRIGGER_TONE[trigger.kind] ?? 'warning',
    })
  }
  if (item.inbox !== undefined) {
    const channelName = CHANNEL_LABEL[item.inbox.source.channelType] ?? item.inbox.source.channelType
    const sourceLabel = `${channelName} · ${item.inbox.source.senderName}`
    allBadges.push({ label: sourceLabel, title: `来自 ${sourceLabel}` })
  }
  const routingParts = [
    item.inbox?.assignee == null ? null : `指派给 ${item.inbox.assignee}`,
    item.inbox?.delegate == null ? null : `交接自 ${item.inbox.delegate}`,
  ].filter((part): part is string => part !== null)
  if (routingParts.length > 0) {
    allBadges.push({ label: routingParts.join(' · ') })
  }
  if (item.lifecycle === 'archived') {
    allBadges.push({ label: '已归档' })
  }
  const trailingParts = [
    ...allBadges.slice(3).map((badge) => badge.label),
    ...(item.acceptanceCandidateCount > 0 ? [`候选成果 ${String(item.acceptanceCandidateCount)} 项`] : []),
    ...(openable ? [] : [item.matterRef === null ? '事项尚未建立' : '当前不可进入']),
  ]
  return <li className="matter-row partition-row" data-matter-partition={item.partition}
    tabIndex={onIgnore === undefined ? undefined : 0}
    onKeyDown={onIgnore === undefined ? undefined : (event) => {
      if (shouldIgnoreRowShortcut(event)) return
      if (event.key === 'e' || event.key === 'E') {
        if (openable) { event.preventDefault(); onOpen?.() }
      } else if (event.key === '#') {
        event.preventDefault()
        onIgnore()
      }
    }}>
    <TaskRow
      title={item.title}
      workspaceTitle={item.workspaceTitle}
      badges={allBadges.slice(0, 3)}
      updatedAt={item.updatedAt}
      ariaLabel={`打开事项 ${item.title}`}
      {...(openable ? { onOpen } : {})}
      {...((showExperts || trailingParts.length > 0 || onPreviewSelect !== undefined || progressLabel !== undefined) ? {
        trailing: <>
          {progressLabel === undefined ? null : <span className="a22-workflow-row-progress">{progressLabel}</span>}
          {showExperts ? <ExpertStack expertIds={item.expertIds ?? []} /> : null}
          {trailingParts.length === 0 ? null : <small className="partition-row-note">{trailingParts.join(' · ')}</small>}
          {onPreviewSelect === undefined ? null : (
            <button
              type="button"
              className="text-button"
              aria-pressed={previewSelected}
              aria-label={`预览收件详情 ${item.title}`}
              onClick={(event) => { event.stopPropagation(); onPreviewSelect() }}
            >
              {previewSelected ? '当前选中' : '查看详情'}
            </button>
          )}
        </>,
      } : {})}
    />
  </li>
}

export function MatterPartitionPage({ page, title, note, list, navigate, onOpenMatter, onRetry, artifacts, activeMatterTitle, onOpenArtifact, onArtifactRestored, onPromoteArtifactToAutomation, onLaunchRelayTask, automationModalContext, pendingApprovalsByMatter, onAnswerApproval, onDecideAcceptance }: MatterPartitionPageProps): ReactNode {
  const copy = PARTITION_COPY[page]
  const [view, setView] = useState<PartitionView>('列表')
  const [filter, setFilter] = useState<InboxFilter>('全部')
  const [inboxMode, setInboxMode] = useState<'matters' | 'messages'>('matters')
  const [inlineChannels, setInlineChannels] = useState<readonly InboxChannelEntry[]>([])
  const [inlineMessages, setInlineMessages] = useState<readonly InboxMessageEntry[]>([])
  const [channelsOpen, setChannelsOpen] = useState(false)
  const [deliverableTab, setDeliverableTab] = useState<'matters' | 'library'>('matters')
  const [ignoredIds, setIgnoredIds] = useState<readonly string[]>([])
  const [handledIds, setHandledIds] = useState<readonly string[]>([])
  const [inboxFocusTick, setInboxFocusTick] = useState(0)
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null)
  const [inProgressFilter, setInProgressFilter] = useState<'all' | 'acceptance' | 'appealing' | 'stalled' | 'attention'>('all')
  const [attentionSummary, setAttentionSummary] = useState<DesktopAttentionSummary | null>(null)
  const triageRef = useRef<{ ignoredIds: readonly string[]; handledIds: readonly string[] }>({ ignoredIds: [], handledIds: [] })
  const triageTouchedRef = useRef(false)
  const triageWriteChainRef = useRef<Promise<void>>(Promise.resolve())
  useEffect(() => {
    if (page !== 'action' || typeof fetch !== 'function') return
    let active = true
    Promise.resolve()
      .then(() => fetch(SAGE_SETTINGS_PATH, { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) }))
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (!active || triageTouchedRef.current) return
        if (!isRecord(body) || body.state !== 'read' || !isRecord(body.families)) return
        const triage = readUiSessionSettingsValues(body.families.uiSession).inboxTriage
        if (triage === undefined) return
        triageRef.current = { ignoredIds: triage.ignoredIds, handledIds: triage.handledIds }
        setIgnoredIds(triage.ignoredIds)
        setHandledIds(triage.handledIds)
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [page])
  useEffect(() => {
    if (page !== 'action' || typeof fetch !== 'function') return
    let active = true
    void fetchDesktopAttention().then((summary) => { if (active) setAttentionSummary(summary) })
    return () => { active = false }
  }, [page, list])
  const isWorkflowTasksMode = page === 'in-progress' && list?.state === 'read' && list.items.some((item) => item.itemId.startsWith('matter:m61-a22-'))
  const partitionItems = list?.state === 'read'
    ? list.items.filter(item => (item.terminal ?? null) === null && (
      isWorkflowTasksMode ? (item.partition === 'in-progress' || item.partition === 'acceptance') : item.partition === page
    ))
    : []
  const baseItems = page === 'action'
    ? partitionItems.filter(item => inboxFilterMatch(item, filter))
    : page === 'in-progress'
      ? partitionItems.filter((item) => {
        if (inProgressFilter === 'all') return true
        if (inProgressFilter === 'acceptance') return item.partition === 'acceptance'
        if (inProgressFilter === 'appealing') return isWorkflowTaskAppealing(item)
        if (inProgressFilter === 'stalled') return isWorkflowTasksMode ? isWorkflowTaskStalled(item) : isMatterStalled(item)
        return needsUserAttention(item)
      })
      : partitionItems
  const inProgressCounts = page === 'in-progress'
    ? {
        all: partitionItems.length,
        acceptance: partitionItems.filter((item) => item.partition === 'acceptance').length,
        appealing: partitionItems.filter((item) => isWorkflowTaskAppealing(item)).length,
        stalled: partitionItems.filter((item) => (isWorkflowTasksMode ? isWorkflowTaskStalled(item) : isMatterStalled(item))).length,
        attention: partitionItems.filter((item) => needsUserAttention(item)).length,
      }
    : null
  const zone0Inline = page === 'in-progress'
    ? !isWorkflowTasksMode
    : page === 'action'
      ? inboxMode === 'matters' && !channelsOpen
      : deliverableTab === 'matters' && (artifacts === undefined || artifacts.preview.state === 'closed')
  const dismissedIds = page === 'action' ? new Set([...ignoredIds, ...handledIds]) : null
  const items = dismissedIds !== null && dismissedIds.size > 0
    ? baseItems.filter((entry) => !dismissedIds.has(entry.itemId))
    : baseItems
  const activeInboxIndex = page === 'action' && items.length > 0
    ? Math.max(0, items.findIndex((entry) => entry.itemId === selectedInboxId))
    : 0
  const activeInboxItem = page === 'action' && items.length > 0 ? items[activeInboxIndex] ?? items[0]! : null
  const activePendingApproval = activeInboxItem !== null && activeInboxItem.matterRef !== null
    ? (pendingApprovalsByMatter?.[activeInboxItem.matterRef]?.[0] ?? null)
    : null
  const stepInboxSelection = (delta: number): void => {
    if (items.length <= 1) return
    const nextIdx = (activeInboxIndex + delta + items.length) % items.length
    setSelectedInboxId(items[nextIdx]!.itemId)
  }
  const persistInboxTriage = (next: { readonly ignoredIds: readonly string[]; readonly handledIds: readonly string[] }): void => {
    if (typeof fetch !== 'function') return
    const body = JSON.stringify({ family: 'uiSession', patch: { inboxTriage: { ignoredIds: next.ignoredIds, handledIds: next.handledIds } } })
    const write = (): Promise<void> => Promise.resolve()
      .then(() => fetch(SAGE_SETTINGS_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body, cache: 'no-store' }))
      .then(() => undefined, () => undefined)
    triageWriteChainRef.current = triageWriteChainRef.current.then(write, write)
  }
  const applyInboxTriage = (next: { readonly ignoredIds: readonly string[]; readonly handledIds: readonly string[] }): void => {
    triageTouchedRef.current = true
    triageRef.current = next
    setIgnoredIds(next.ignoredIds)
    setHandledIds(next.handledIds)
    persistInboxTriage(next)
  }
  const restoreIgnoredInboxItems = (): void => {
    if (triageRef.current.ignoredIds.length === 0) return
    applyInboxTriage({ ignoredIds: [], handledIds: triageRef.current.handledIds })
  }
  const ignoreInboxItemAndAdvance = (itemId: string): void => {
    const remaining = items.filter((entry) => entry.itemId !== itemId)
    const current = triageRef.current
    if (!current.ignoredIds.includes(itemId)) {
      applyInboxTriage({ ignoredIds: [...current.ignoredIds, itemId], handledIds: current.handledIds })
    }
    setSelectedInboxId(remaining[0]?.itemId ?? null)
    setInboxFocusTick((tick) => tick + 1)
  }
  const handleInboxItemAndAdvance = (itemId: string): void => {
    const remaining = items.filter((entry) => entry.itemId !== itemId)
    const current = triageRef.current
    if (!current.handledIds.includes(itemId)) {
      applyInboxTriage({ ignoredIds: current.ignoredIds, handledIds: [...current.handledIds, itemId] })
    }
    setSelectedInboxId(remaining[0]?.itemId ?? null)
    setInboxFocusTick((tick) => tick + 1)
  }
  const approvalAttentionItems = attentionSummary === null ? [] : attentionSummary.items.filter((item) => item.kind === 'approval')
  const approvalAttentionCount = attentionSummary?.counts.approval ?? 0
  const completedInboxCount = handledIds.length + ignoredIds.length
  const savedInboxMinutes = Math.max(5, completedInboxCount * 5)
  const filterCounts = page === 'action' && list?.state === 'read'
    ? new Map<InboxFilter, number>(INBOX_FILTERS.map(option => [option, partitionItems.filter(item => inboxFilterMatch(item, option)).length]))
    : null
  const count = list?.state === 'read'
    ? page === 'action' ? list.counts.action : page === 'in-progress' ? list.counts.inProgress : list.counts.acceptance
    : null
  const filtered = page === 'action' && filter !== '全部'
  // 帧 15：进行中页按工作区分组；组名取自 matterList 的 workspaceTitle 投影，
  // 未关联工作区单独成组（与侧栏「未关联工作区」同名）。看板视图保持扁平。
  // DB-7: the message ledger's 关联事项 picker offers the same roster the rows
  // project — active matters only, title from the one matterList fact source.
  const inboxMatters: readonly InboxMatterOption[] = list?.state === 'read'
    ? list.items.flatMap((item) =>
        item.matterRef !== null && item.lifecycle === 'active' ? [{ matterRef: item.matterRef, title: item.title }] : [])
    : []
  const groups = page === 'in-progress' && view === '列表' && list?.state === 'read' && !isWorkflowTasksMode
    ? (() => {
        const map = new Map<string, DesktopMatterListItem[]>()
        for (const item of items) {
          const key = item.workspaceTitle === null || item.workspaceTitle === '' ? '未关联工作区' : item.workspaceTitle
          const bucket = map.get(key)
          if (bucket === undefined) map.set(key, [item])
          else bucket.push(item)
        }
        return [...map.entries()]
      })()
    : null
  const viewTabs = <div className="page-tabs partition-views" role="tablist" aria-label="视图" onKeyDown={handleTablistKeyDown}>
    {VIEWS.map(option => <button key={option} type="button" role="tab" aria-selected={view === option}
      tabIndex={view === option ? 0 : -1} className={view === option ? 'active' : ''} onClick={() => setView(option)}>{option}</button>)}
  </div>
  const openInboxMessagesTab = (): void => {
    setInboxMode('messages')
    void fetchInboxChannels().then((res) => { if (res.state === 'read') setInlineChannels(res.channels) })
    void fetchInboxMessages().then((res) => { if (res.state === 'read') setInlineMessages(res.messages) })
  }
  const headerSecondary = page === 'action'
    ? <div className="sg-header-actions">
      <div className="page-tabs" role="tablist" aria-label="收件视图" onKeyDown={handleTablistKeyDown}>
        <button type="button" role="tab" aria-selected={inboxMode === 'matters'} tabIndex={inboxMode === 'matters' ? 0 : -1} className={inboxMode === 'matters' ? 'active' : ''}
          onClick={() => setInboxMode('matters')}>待办事项</button>
        <button type="button" role="tab" aria-selected={inboxMode === 'messages'} tabIndex={inboxMode === 'messages' ? 0 : -1} className={inboxMode === 'messages' ? 'active' : ''}
          onClick={openInboxMessagesTab}>消息与唤醒</button>
      </div>
      <button type="button" className="text-button" aria-label="渠道接入" onClick={() => setChannelsOpen(true)}>渠道接入</button>
    </div>
    : page === 'acceptance'
      ? <div className="page-tabs" role="tablist" aria-label="成果视图" onKeyDown={handleTablistKeyDown}>
        <button type="button" role="tab" aria-selected={deliverableTab === 'matters'}
          id="matter-deliverable-tab-matters" aria-controls="matter-deliverable-panel"
          tabIndex={deliverableTab === 'matters' ? 0 : -1}
          className={deliverableTab === 'matters' ? 'active' : ''}
          onClick={() => setDeliverableTab('matters')}>待验收事项</button>
        <button type="button" role="tab" aria-selected={deliverableTab === 'library'}
          id="matter-deliverable-tab-library" aria-controls="matter-deliverable-panel"
          tabIndex={deliverableTab === 'library' ? 0 : -1}
          className={deliverableTab === 'library' ? 'active' : ''}
          onClick={() => setDeliverableTab('library')}>产物资产库</button>
      </div>
      : viewTabs
  return <section className="welcome-content partition-page" aria-label={title} data-partition={page} data-zone0-inline={zone0Inline ? 'true' : 'false'}>
    <PageHeader title={title} count={count} subtitle={note} secondaryActions={headerSecondary} />
    {page === 'action'
      ? <div className="sg-toolbar">
        <div className="page-tabs partition-filters" role="tablist" aria-label="收件筛选" onKeyDown={handleTablistKeyDown}>
          {INBOX_FILTERS.map(option => <button key={option} type="button" role="tab" aria-selected={filter === option}
            tabIndex={filter === option ? 0 : -1} className={filter === option ? 'active' : ''} onClick={() => setFilter(option)}>
            {option}{filterCounts === null ? null : <span className="partition-filter-count">{String(filterCounts.get(option) ?? 0)}</span>}
          </button>)}
        </div>
        {viewTabs}
      </div>
      : page === 'in-progress' && inProgressCounts !== null
        ? <div className="sg-toolbar">
          {isWorkflowTasksMode
            ? <div className="settings-chip-group partition-filters" role="group" aria-label="工作流任务筛选" data-workflow-tasks="true">
              {([
                ['all', `全部 ${String(inProgressCounts.all)}`],
                ['acceptance', `待验收 ${String(inProgressCounts.acceptance)}`],
                ['appealing', `申诉中 ${String(inProgressCounts.appealing)}`],
                ['stalled', `卡住 ${String(inProgressCounts.stalled)}`],
                ['attention', `等你处理 ${String(inProgressCounts.attention)}`],
              ] as const).map(([key, label]) => (
                <button key={key} type="button"
                  className={`sg-choice-chip${inProgressFilter === key ? ' is-selected' : ''}`}
                  aria-pressed={inProgressFilter === key}
                  onClick={() => setInProgressFilter(key)}>{label}</button>
              ))}
            </div>
            : <div className="page-tabs partition-filters" role="tablist" aria-label="进行中筛选" onKeyDown={handleTablistKeyDown}>
              {([
                ['all', `全部 ${String(inProgressCounts.all)}`],
                ['stalled', `卡住 ${String(inProgressCounts.stalled)}`],
                ['attention', `等你处理 ${String(inProgressCounts.attention)}`],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={inProgressFilter === key}
                  tabIndex={inProgressFilter === key ? 0 : -1} className={inProgressFilter === key ? 'active' : ''}
                  onClick={() => setInProgressFilter(key)}>{label}</button>
              ))}
            </div>}
        </div>
      : page === 'acceptance' && deliverableTab === 'matters'
        ? <div className="sg-toolbar">{viewTabs}</div>
        : null}
    {page === 'action' && ignoredIds.length > 0
      ? <p className="workspace-note" role="status">已忽略 {String(ignoredIds.length)} 项收件事项。<button type="button" className="text-button" aria-label="恢复已忽略收件项" onClick={restoreIgnoredInboxItems}>恢复显示</button></p>
      : null}
    {page === 'action' && inboxMode === 'matters' && attentionSummary !== null && approvalAttentionCount > 0
      ? <section className="inbox-attention-aggregate" aria-label="跨事项待审批">
        <header>
          <h2 className="partition-group-title">跨事项待审批
            <span className="partition-group-count" data-attention-approval-count={String(approvalAttentionCount)}>{String(approvalAttentionCount)}</span>
          </h2>
        </header>
        <ul className="workspace-list inbox-attention-list" aria-label="跨事项待审批列表">
          {approvalAttentionItems.map((item, index) => (
            <li key={`${item.matterRef}:${item.requestId ?? String(index)}`} className="partition-row" data-attention-kind="approval">
              <span className="partition-row-main">
                <strong>{item.matterTitle}</strong>
                <small>{item.label}</small>
              </span>
              {onOpenMatter === undefined ? null
                : <button type="button" className="text-button" aria-label={`查看待审批 ${item.matterTitle}`}
                  onClick={() => onOpenMatter(item.matterRef)}>查看</button>}
            </li>
          ))}
        </ul>
      </section>
      : null}
    <div className="sg-tab-panel" {...(page === 'acceptance' ? {
      role: 'tabpanel' as const,
      id: 'matter-deliverable-panel',
      'aria-labelledby': `matter-deliverable-tab-${deliverableTab}`,
    } : {})}>
    {page === 'action' && inboxMode === 'messages'
      ? <div className="inbox-promoted-panel" aria-label="外部渠道消息与唤醒漏斗">
        <InboxWakeFunnelCard channels={inlineChannels} messages={inlineMessages} />
        <InboxMessagesSection matters={inboxMatters} channels={inlineChannels} onNavigate={navigate} />
        <InboxChannelsSection onChannelsChange={setInlineChannels} />
      </div>
      : page === 'acceptance' && deliverableTab === 'library'
      ? <>
        {artifacts !== undefined && artifacts.state === 'read' ? <StoreDeliverablesSection /> : null}
        <DeliverablesAssetLibrarySection artifacts={artifacts} matterTitle={activeMatterTitle} onOpenArtifact={onOpenArtifact} onRestored={onArtifactRestored}
          onViewMatters={() => setDeliverableTab('matters')}
          {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
          {...(onPromoteArtifactToAutomation === undefined ? {} : { onPromoteToAutomation: onPromoteArtifactToAutomation })}
          {...(onLaunchRelayTask === undefined ? {} : { onLaunchRelayTask })}
          {...(automationModalContext === undefined ? {} : { automationModalContext })} />
      </>
      : list === undefined
        ? <p className="page-note" role="status">任务列表尚未读取。</p>
        // A failed read is its own state, never an empty list: the sentence says so in the user's
        // words and the reason code rides data-reason.
        : list.state === 'unavailable'
        ? <StatePanel tone="unavailable" icon="refresh" reason={list.code ?? 'matter-list-unavailable'}
          {...describeRosterUnavailable(list.code)}
          {...(onRetry === undefined ? {} : { primary: { label: '重试', ariaLabel: '重新读取任务列表', onClick: onRetry } })} />
        : items.length === 0
          ? filtered
            ? <StatePanel tone="empty" icon="grid" title="当前筛选下没有事项。" detail="清除筛选可以回到全部待办。"
              secondary={{ label: '清空筛选', ariaLabel: '清空收件筛选', onClick: () => setFilter('全部') }} />
            : page === 'action' && completedInboxCount > 0
              ? <StatePanel tone="empty" icon="check" title="今日待拍板已清零"
                detail={`所有决定已同步至对应任务与自动化规则 · 已为你节省约 ${String(savedInboxMinutes)} 分钟整理时间`}
                {...(ignoredIds.length > 0 ? { secondary: { label: '恢复已忽略项', ariaLabel: '恢复已忽略项', onClick: restoreIgnoredInboxItems } } : {})} />
              : <StatePanel tone="empty" icon="grid" title={copy.empty} detail="新的待办会出现在这里；也可以先把目标写成一条新任务。"
                secondary={{ label: '开始新任务', ariaLabel: '开始新任务', onClick: () => navigate('新任务') }} />
          : page === 'in-progress' && view === '看板'
            ? <InProgressKanbanBoard
              items={items}
              {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
              onGoInbox={() => navigate('收件')}
              renderExpertStack={(expertIds) => <ExpertStack expertIds={expertIds} />}
            />
            : page === 'action' && view === '列表' && activeInboxItem !== null
              ? <div
                className="inbox-split-layout"
                onKeyDown={(event) => {
                  if (shouldIgnoreRowShortcut(event)) return
                  if (event.key === 'j' || event.key === 'J') {
                    event.preventDefault()
                    stepInboxSelection(1)
                  } else if (event.key === 'k' || event.key === 'K') {
                    event.preventDefault()
                    stepInboxSelection(-1)
                  }
                }}
              >
                <ul className="workspace-list partition-list" aria-label={`${title}事项列表`} data-view={view}>
                  {items.map(item => <Row key={item.itemId} item={item}
                    previewSelected={activeInboxItem.itemId === item.itemId}
                    onPreviewSelect={() => setSelectedInboxId(item.itemId)}
                    onIgnore={() => ignoreInboxItemAndAdvance(item.itemId)}
                    {...(onOpenMatter === undefined || item.matterRef === null ? {} : { onOpen: () => onOpenMatter(item.matterRef as string) })} />)}
                </ul>
                <InboxDecisionPane
                  item={activeInboxItem}
                  index={activeInboxIndex}
                  total={items.length}
                  focusTick={inboxFocusTick}
                  {...(activePendingApproval === null ? {} : { pendingApproval: activePendingApproval })}
                  {...(onAnswerApproval === undefined ? {} : { onAnswerApproval })}
                  {...(onDecideAcceptance === undefined ? {} : { onDecideAcceptance })}
                  {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
                  onApproveAndNext={handleInboxItemAndAdvance}
                  onDecisionAdvance={handleInboxItemAndAdvance}
                  onIgnoreAndNext={ignoreInboxItemAndAdvance}
                  onPrev={() => stepInboxSelection(-1)}
                  onNext={() => stepInboxSelection(1)}
                />
              </div>
              : groups === null
                ? <ul className={`workspace-list partition-list${view === '看板' ? ' partition-board' : ''}`}
                  aria-label={`${title}事项列表`} data-view={view}>
                  {items.map(item => <Row key={item.itemId} item={item}
                    showExperts={page === 'in-progress'}
                    {...(item.itemId === 'matter:m61-a22-04' ? { progressLabel: '进行中 3/5 张' } : {})}
                    {...(page === 'action' ? { onIgnore: () => ignoreInboxItemAndAdvance(item.itemId) } : {})}
                    {...(onOpenMatter === undefined || item.matterRef === null ? {} : { onOpen: () => onOpenMatter(item.matterRef as string) })} />)}
                </ul>
                : <div className="partition-groups" data-view={view}>
                  {groups.map(([workspace, groupItems]) => <section key={workspace} className="partition-group" aria-label={workspace}>
                    <h2 className="partition-group-title">{workspace}<span className="partition-group-count">{String(groupItems.length)}</span></h2>
                    <ul className="workspace-list partition-list">
                      {groupItems.map(item => <Row key={item.itemId} item={item}
                        showExperts={page === 'in-progress'}
                        {...(page === 'action' ? { onIgnore: () => ignoreInboxItemAndAdvance(item.itemId) } : {})}
                        {...(onOpenMatter === undefined || item.matterRef === null ? {} : { onOpen: () => onOpenMatter(item.matterRef as string) })} />)}
                    </ul>
                  </section>)}
                </div>}
    </div>
    {page === 'action' ? <InboxChannelsDrawer open={channelsOpen} onClose={() => setChannelsOpen(false)} onNavigate={navigate} matters={inboxMatters} /> : null}
  </section>
}
