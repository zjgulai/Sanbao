/**
 * QDR.P07 协作工作面：项目 / Issue 的列表、详情与新建。
 *
 * 为什么单独成文件：这些页面与 DesktopPage 的组合根无关，只在路由选择处被引用一次；
 * 它的变化原因是「项目与 Issue 怎么呈现」，不是「壳如何装配页面」。
 *
 * 三条不能折扣的规则，逐条对应前面几轮踩过的坑：
 *
 *  1. 空态与不可用必须分开说。`read` + 0 行 = 「还没有项目」；`unavailable` = 「存储读不出」。
 *     把后者写成前者，就是 fixture-not-business 要消除的那类谎。
 *  2. 写成功后重读，不拿 receipt 当列表画。receipt 是 store 的回执，不是投影。
 *  3. 状态迁移只走域内自己的命令。UI 不能把任何状态直接写进 create。
 *
 * 数据来源是 `readoutCollaboration`（真实 store），不是常量。这一点是本文件与 Sanbao 原型
 * `CollaborationCollectionWorkbench` 的根本差异——那边 `ITEMS` 是写死的演示数据。
 */
import { useState, type ReactNode } from 'react'

import { filterDiscussions, filterIssues, filterProjects, filterWorkItems, issueCountByProject } from '../../../../domain/collaboration.js'
import { Icon } from '../ui/icons.js'
import { PageHeader } from '../ui/page-header.js'
import {
  readRunHistory,
  readRunHistoryDetail,
  runOutcomeLabel,
  runSummaryLine,
  type RunDetailRead,
  type RunHistoryRead,
} from '../session/run-history-panel.js'
import {
  postDesktopCollaboration,
  type DesktopCollaborationDiscussion,
  type DesktopCollaborationProject,
  type DesktopCollaborationIssue,
  type DesktopCollaborationWorkItem,
  type DesktopReadoutCollaboration,
} from '../client/client.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'

const DISCUSSION_STATUS_LABEL: Record<'open' | 'waiting' | 'resolved', string> = {
  open: '开放',
  waiting: '等待',
  resolved: '已解决',
}

const DISCUSSION_FILTERS = ['all', 'open', 'waiting', 'resolved'] as const
type DiscussionFilter = (typeof DISCUSSION_FILTERS)[number]
const DISCUSSION_FILTER_LABEL: Record<DiscussionFilter, string> = {
  all: '全部',
  open: '开放',
  waiting: '等待',
  resolved: '已解决',
}

const WORK_ITEM_KINDS = ['needs', 'clarification', 'updates'] as const
type WorkItemKind = (typeof WORK_ITEM_KINDS)[number]
/** my-work 的筛选是「种类」不是「状态」。源工作台 FILTERS['my-work'] 就是这四个键。 */
type WorkItemFilter = 'all' | WorkItemKind
const WORK_ITEM_FILTERS: readonly WorkItemFilter[] = ['all', 'needs', 'clarification', 'updates']
const WORK_ITEM_KIND_LABEL: Record<WorkItemKind, string> = {
  needs: '待处理',
  clarification: '需要澄清',
  updates: '动态',
}
const WORK_ITEM_FILTER_LABEL: Record<WorkItemFilter, string> = {
  all: '全部',
  needs: '待处理',
  clarification: '澄清',
  updates: '动态',
}

const STATUS_LABEL: Record<'backlog' | 'active' | 'review' | 'done', string> = {
  backlog: '待排期',
  active: '进行中',
  review: '待审阅',
  done: '已完成',
}

const STATUS_ORDER = ['all', 'active', 'backlog', 'review', 'done'] as const
type Filter = (typeof STATUS_ORDER)[number]

const FILTER_LABEL: Record<Filter, string> = {
  all: '全部',
  active: '进行中',
  backlog: '待排期',
  review: '待审阅',
  done: '已完成',
}

type View = 'list' | 'detail' | 'draft'
/** 源工作台的 section 维度：项目/Issue 一族、讨论一族、我的工作一族。 */
type Section = 'projects' | 'discussions' | 'my-work' | 'runs'
const SEARCH_LABEL: Record<Section, string> = {
  projects: '搜索项目或工单',
  discussions: '搜索讨论',
  'my-work': '搜索我的工作',
  // Runs are keyed by sequence, not text — this section hides the search box instead.
  runs: '执行记录不支持搜索',
}
const SECTION_LABEL: Record<Section, string> = {
  projects: '项目与工单',
  discussions: '讨论',
  'my-work': '我的工作',
  runs: '执行记录',
}

/** 提交态：UI 只区分「还没提交」「提交中」「被拒绝」，不猜原因。 */
type SubmitState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy' }
  | { readonly kind: 'refused'; readonly code: string }

function statusClass(status: string): string {
  if (status === 'active') return 'active'
  if (status === 'backlog' || status === 'review') return 'waiting'
  return 'done'
}

/** 空态与不可用分开渲染。这条是本页最重要的一条：见文件头规则 1。 */
function collaborationBody(
  readout: DesktopReadoutCollaboration | undefined,
  view: View,
  filter: Filter,
  query: string,
  selected: { readonly kind: 'project' | 'issue' | 'discussion' | 'work-item', readonly id: string } | null,
  onSelect: (target: { readonly kind: 'project' | 'issue', readonly id: string }) => void,
  issueCountOf: (projectId: string) => number,
  onMoveProject?: (projectId: string, status: 'backlog' | 'active' | 'review' | 'done') => void,
  onMoveIssue?: (issueId: string, status: 'backlog' | 'active' | 'review' | 'done') => void,
  moveNote?: string,
): ReactNode {
  if (readout === undefined) {
    return <div className="collaboration-pending" role="status"><p className="page-note">协作数据尚未读取。</p></div>
  }
  if (readout.state === 'unavailable') {
    // 具名不可用：不显示 0 行，也不显示「还没有项目」。它也不穿空态的虚线外衣——
    // 虚线卡片在视觉上读作「这里什么都没有」，而这里是「读不到」。
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">{explainRefusal('协作存储不可用', readout.reason)}</p></div>
  }

  if (view === 'detail' && selected !== null) {
    const project = selected.kind === 'project'
      ? readout.projects.find((row) => row.projectId === selected.id)
      : undefined
    const issue = selected.kind === 'issue'
      ? readout.issues.find((row) => row.issueId === selected.id)
      : undefined
    const discussion = selected.kind === 'discussion'
      ? readout.discussions.find((row) => row.discussionId === selected.id)
      : undefined
    if (project !== undefined) return projectDetail(project, readout.issues, onMoveProject, moveNote)
    if (issue !== undefined) return issueDetail(issue, readout.projects, onMoveIssue, moveNote)
    if (discussion !== undefined) return discussionDetail(discussion)
    // 选中项已不在读取结果里（例如被别处改动）：说清事实，不静默显示空详情。
    return <div className="empty-card"><p className="page-note" role="status">选中的条目已不在当前协作数据中。</p></div>
  }

  const projects = filterProjects(readout.projects, filter, query)
  const issues = filterIssues(readout.issues, filter, query)

  if (projects.length === 0 && issues.length === 0) {
    // 真实空态：store 可用，只是没有匹配的行。
    return <div className="empty-card"><p className="page-note" role="status">当前筛选下没有本地项目或工单。</p></div>
  }

  return <>
    {projects.length > 0
      ? <ul className="collaboration-list" aria-label="项目列表">
        {projects.map((row) => <li key={row.projectId} className="collaboration-row">
          <button type="button" className="collaboration-row-main" onClick={() => onSelect({ kind: 'project', id: row.projectId })}>
            <strong>{row.title}</strong>
            <span>{row.summary === '' ? '—' : row.summary}</span>
            <span className={`collaboration-status ${statusClass(row.status)}`}>{STATUS_LABEL[row.status]}</span>
            <span className="collaboration-meta">{`${issueCountOf(row.projectId)} 个本地工单`}</span>
          </button>
        </li>)}
      </ul>
      : null}
    {issues.length > 0
      ? <ul className="collaboration-list" aria-label="工单列表">
        {issues.map((row) => <li key={row.issueId} className="collaboration-row">
          <button type="button" className="collaboration-row-main" onClick={() => onSelect({ kind: 'issue', id: row.issueId })}>
            <strong>{row.title}</strong>
            <span>{row.summary === '' ? '—' : row.summary}</span>
            <span className={`collaboration-status ${statusClass(row.status)}`}>{STATUS_LABEL[row.status]}</span>
            <span className="collaboration-meta">{row.projectId}</span>
          </button>
        </li>)}
      </ul>
      : null}
  </>
}

const COLLAB_STATUS_OPTIONS = ['backlog', 'active', 'review', 'done'] as const
const DISCUSSION_STATUS_OPTIONS = ['open', 'waiting', 'resolved'] as const

function projectDetail(
  project: DesktopCollaborationProject,
  issues: readonly DesktopCollaborationIssue[],
  onMove?: (projectId: string, status: 'backlog' | 'active' | 'review' | 'done') => void,
  moveNote?: string,
): ReactNode {
  const own = issues.filter((row) => row.projectId === project.projectId)
  return <section className="collaboration-detail" aria-label="项目详情">
    <strong>{project.title}</strong>
    <p className="page-note">{project.summary === '' ? '无摘要' : project.summary}</p>
    <p className="page-note" role="status">{`状态：${STATUS_LABEL[project.status]} · 更新于 ${project.updatedAt}`}</p>
    {onMove !== undefined
      ? <div className="page-tools" role="group" aria-label="切换项目状态">
        {COLLAB_STATUS_OPTIONS.map((st) => <button key={st} type="button" className="text-button"
          aria-label={`项目状态设为 ${STATUS_LABEL[st]}`} disabled={project.status === st}
          onClick={() => onMove(project.projectId, st)}>{STATUS_LABEL[st]}</button>)}
      </div>
      : null}
    {moveNote ? <p className="page-note" role="status">{moveNote}</p> : null}
    <p className="page-note">{`本地工单 ${own.length} 条`}</p>
    {own.length > 0
      ? <ul aria-label="该项目下的工单">{own.map((row) => <li key={row.issueId}>{`${row.title}（${STATUS_LABEL[row.status]}）`}</li>)}</ul>
      : <p className="page-note" role="status">该项目下还没有工单。</p>}
  </section>
}

function issueDetail(
  issue: DesktopCollaborationIssue,
  projects: readonly DesktopCollaborationProject[],
  onMove?: (issueId: string, status: 'backlog' | 'active' | 'review' | 'done') => void,
  moveNote?: string,
): ReactNode {
  const project = projects.find((row) => row.projectId === issue.projectId)
  return <section className="collaboration-detail" aria-label="工单详情">
    <strong>{issue.title}</strong>
    <p className="page-note">{issue.summary === '' ? '无摘要' : issue.summary}</p>
    <p className="page-note" role="status">{`状态：${STATUS_LABEL[issue.status]} · 更新于 ${issue.updatedAt}`}</p>
    {onMove !== undefined
      ? <div className="page-tools" role="group" aria-label="切换工单状态">
        {COLLAB_STATUS_OPTIONS.map((st) => <button key={st} type="button" className="text-button"
          aria-label={`工单状态设为 ${STATUS_LABEL[st]}`} disabled={issue.status === st}
          onClick={() => onMove(issue.issueId, st)}>{STATUS_LABEL[st]}</button>)}
      </div>
      : null}
    {moveNote ? <p className="page-note" role="status">{moveNote}</p> : null}
    <p className="page-note">{`所属项目：${project?.title ?? issue.projectId}`}</p>
  </section>
}

function discussionDetail(
  discussion: DesktopCollaborationDiscussion,
  onMove?: (discussionId: string, status: 'open' | 'waiting' | 'resolved') => void,
  moveNote?: string,
): ReactNode {
  return <section className="collaboration-detail" aria-label="讨论详情">
    <strong>{discussion.title}</strong>
    <p className="page-note">{discussion.summary === '' ? '无摘要' : discussion.summary}</p>
    <p className="page-note" role="status">{`状态：${DISCUSSION_STATUS_LABEL[discussion.status]} · 更新于 ${discussion.updatedAt}`}</p>
    {onMove !== undefined
      ? <div className="page-tools" role="group" aria-label="切换讨论状态">
        {DISCUSSION_STATUS_OPTIONS.map((st) => <button key={st} type="button" className="text-button"
          aria-label={`讨论状态设为 ${DISCUSSION_STATUS_LABEL[st]}`} disabled={discussion.status === st}
          onClick={() => onMove(discussion.discussionId, st)}>{DISCUSSION_STATUS_LABEL[st]}</button>)}
      </div>
      : null}
    {moveNote ? <p className="page-note" role="status">{moveNote}</p> : null}
    <p className="page-note">{`${discussion.participantCount} 位本地参与者 · ${discussion.messageCount} 条消息`}</p>
  </section>
}

/** 讨论列的三种状态：与项目族同一套诚实规则，说三句不同的话。 */
function discussionBody(
  readout: DesktopReadoutCollaboration | undefined,
  view: View,
  filter: DiscussionFilter,
  query: string,
  selected: { readonly kind: 'project' | 'issue' | 'discussion' | 'work-item', readonly id: string } | null,
  onSelect: (id: string) => void,
  onMoveDiscussion?: (discussionId: string, status: 'open' | 'waiting' | 'resolved') => void,
  moveNote?: string,
): ReactNode {
  if (readout === undefined) {
    return <div className="collaboration-pending" role="status"><p className="page-note">协作数据尚未读取。</p></div>
  }
  if (readout.state === 'unavailable') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">{explainRefusal('协作存储不可用', readout.reason)}</p></div>
  }
  if (view === 'detail' && selected !== null) {
    const found = selected.kind === 'discussion'
      ? readout.discussions.find((row) => row.discussionId === selected.id)
      : undefined
    if (found !== undefined) return discussionDetail(found, onMoveDiscussion, moveNote)
    return <div className="empty-card"><p className="page-note" role="status">选中的条目已不在当前协作数据中。</p></div>
  }
  const rows = filterDiscussions(readout.discussions, filter, query)
  if (rows.length === 0) {
    return <div className="empty-card"><p className="page-note" role="status">当前筛选下没有本地讨论。</p></div>
  }
  return <ul className="collaboration-list" aria-label="讨论列表">
    {rows.map((row) => <li key={row.discussionId} className="collaboration-row">
      <button type="button" className="collaboration-row-main" onClick={() => onSelect(row.discussionId)}>
        <strong>{row.title}</strong>
        <span>{row.summary === '' ? '—' : row.summary}</span>
        <span className={`collaboration-status ${statusClass(row.status)}`}>{DISCUSSION_STATUS_LABEL[row.status]}</span>
        <span className="collaboration-meta">{`${row.participantCount} 位本地参与者 · ${row.messageCount} 条消息`}</span>
      </button>
    </li>)}
  </ul>
}

function workItemDetail(item: DesktopCollaborationWorkItem): ReactNode {
  return <section className="collaboration-detail" aria-label="工作项详情">
    <strong>{item.title}</strong>
    <p className="page-note">{item.summary === '' ? '无摘要' : item.summary}</p>
    <p className="page-note" role="status">{`种类：${WORK_ITEM_KIND_LABEL[item.kind]} · 更新于 ${item.updatedAt}`}</p>
    <p className="page-note">{item.meta === '' ? '无上下文' : item.meta}</p>
    {/* 源工作台对工作项的处置只写日志，不改状态、不动真实任务。这里如实说明没有处置入口，
        而不是画一个按了不生效的按钮。 */}
    <p className="page-note">本地工作项没有处置入口：源工作台的处置动作只产生日志式反馈，不改变状态。</p>
  </section>
}

/** 我的工作列：与另两族同一套三态诚实规则，说三句不同的话。 */
function workItemBody(
  readout: DesktopReadoutCollaboration | undefined,
  view: View,
  filter: WorkItemFilter,
  query: string,
  selected: { readonly kind: 'project' | 'issue' | 'discussion' | 'work-item', readonly id: string } | null,
  onSelect: (id: string) => void,
): ReactNode {
  if (readout === undefined) {
    return <div className="collaboration-pending" role="status"><p className="page-note">协作数据尚未读取。</p></div>
  }
  if (readout.state === 'unavailable') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">{explainRefusal('协作存储不可用', readout.reason)}</p></div>
  }
  if (view === 'detail' && selected !== null) {
    const found = selected.kind === 'work-item'
      ? readout.workItems.find((row) => row.workItemId === selected.id)
      : undefined
    if (found !== undefined) return workItemDetail(found)
    return <div className="empty-card"><p className="page-note" role="status">选中的条目已不在当前协作数据中。</p></div>
  }
  const rows = filterWorkItems(readout.workItems, filter, query)
  if (rows.length === 0) {
    return <div className="empty-card"><p className="page-note" role="status">当前筛选下没有本地工作项。</p></div>
  }
  return <ul className="collaboration-list" aria-label="工作项列表">
    {rows.map((row) => <li key={row.workItemId} className="collaboration-row">
      <button type="button" className="collaboration-row-main" onClick={() => onSelect(row.workItemId)}>
        <strong>{row.title}</strong>
        <span>{row.summary === '' ? '—' : row.summary}</span>
        <span className={`collaboration-status ${row.kind === 'updates' ? 'done' : 'waiting'}`}>{WORK_ITEM_KIND_LABEL[row.kind]}</span>
        <span className="collaboration-meta">{row.meta === '' ? '—' : row.meta}</span>
      </button>
    </li>)}
  </ul>
}

/** QDR.O12：执行记录。四种「空」各说各话，且没读过不自动读。 */
function runsBody(read: RunHistoryRead | null, busy: boolean, onRead: () => void, onOpenRun: (runSeq: number) => void): ReactNode {
  if (read === null) {
    return <div className="collaboration-pending" role="status">
      <p className="page-note">尚未读取执行记录——历史需要显式读取，不在此处断言有没有。</p>
      <button type="button" className="text-button" aria-label="读取执行记录" disabled={busy} onClick={onRead}>
        {busy ? '读取中…' : '读取执行记录'}
      </button>
    </div>
  }
  if (read.kind === 'unknown') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">执行记录读取未完成（网络或超时）——这不表示没有历史。</p></div>
  }
  if (read.kind === 'no-session') {
    return <div className="empty-card"><p className="page-note" role="status">这个事项还没有建立会话；发出第一条输入后才有执行记录。</p></div>
  }
  if (read.kind === 'refused') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">{explainRefusal('执行记录不可用', read.code)}</p></div>
  }
  if (read.runs.length === 0) {
    return <div className="empty-card"><p className="page-note" role="status">这个会话还没有执行过的运行。</p></div>
  }
  return <ul className="collaboration-list" aria-label="执行记录列表">
    {read.runs.map((run) => <li key={run.runSeq} className="collaboration-row">
      <button type="button" className="collaboration-row-main" onClick={() => { onOpenRun(run.runSeq) }}>
        <strong>{`第 ${String(run.runSeq)} 次运行`}</strong>
        <span>{runSummaryLine(run).replace(/^第 \d+ 次运行 · /u, '')}</span>
      </button>
    </li>)}
  </ul>
}

/** 一次运行的详情。没读到时说「正在读」，读不出时说读不出，不拿空详情冒充。 */
function runDetailBody(read: RunDetailRead | null, runSeq: number, onBack: () => void): ReactNode {
  if (read === null) {
    return <div className="collaboration-pending" role="status"><p className="page-note">{`正在读取第 ${String(runSeq)} 次运行…`}</p></div>
  }
  if (read.kind === 'unknown') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">这次运行的详情读取未完成（网络或超时）——不据此断言内容。</p></div>
  }
  if (read.kind === 'no-session') {
    return <div className="empty-card"><p className="page-note" role="status">这个事项还没有建立会话。</p></div>
  }
  if (read.kind === 'missing') {
    return <div className="empty-card"><p className="page-note" role="status" data-reason={read.code}>{`找不到第 ${String(runSeq)} 次运行。`}</p></div>
  }
  if (read.kind === 'refused') {
    return <div className="collaboration-unavailable" role="alert"><p className="page-note">{explainRefusal('运行详情不可用', read.code)}</p></div>
  }
  const detail = read.detail
  return <section className="collaboration-detail" aria-label="运行详情">
    <strong>{`第 ${String(detail.runSeq)} 次运行`}</strong>
    <p className="page-note" role="status">{detail.provider === null || detail.model === null
      ? '未记录模型'
      : `${detail.provider}/${detail.model}`}{` · ${runOutcomeLabel(detail.endReason)}`}</p>
    {detail.errorCode === null ? null : <p className="page-note">{`错误：${detail.errorCode}${detail.errorMessage === null ? '' : ` · ${detail.errorMessage}`}`}</p>}
    {detail.outputPreview === null
      ? <p className="page-note" role="status">这次运行没有留下输出。</p>
      : <pre className="collaboration-run-output">{detail.outputPreview}{detail.outputTruncated ? '\n…（已截断）' : ''}</pre>}
    <button type="button" className="text-button" aria-label="返回执行记录" onClick={onBack}>返回执行记录</button>
  </section>
}

export function CollaborationPage({ readoutCollaboration, onChanged, onCarryToSession, embedded = false }: {
  readonly readoutCollaboration?: DesktopReadoutCollaboration
  /** 写成功后重读 `/.sage/state`。receipt 不是投影。 */
  readonly onChanged?: () => void
  readonly onCarryToSession?: (promptText: string) => void
  readonly embedded?: boolean
}): ReactNode {
  const [section, setSection] = useState<Section>('projects')
  const [view, setView] = useState<View>('list')
  const [filter, setFilter] = useState<Filter>('all')
  const [discussionFilter, setDiscussionFilter] = useState<DiscussionFilter>('all')
  const [workItemFilter, setWorkItemFilter] = useState<WorkItemFilter>('all')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<{ readonly kind: 'project' | 'issue' | 'discussion' | 'work-item', readonly id: string } | null>(null)
  const [submit, setSubmit] = useState<SubmitState>({ kind: 'idle' })
  const [draftTitle, setDraftTitle] = useState('')
  const [draftSummary, setDraftSummary] = useState('')
  const [draftProject, setDraftProject] = useState<string | null>(null)
  const [draftKind, setDraftKind] = useState<WorkItemKind>('needs')
  // QDR.O12: execution records. `null` = not read yet, which is NOT the same as "no runs" — the
  // section reads only when asked, so an unasked question never looks answered.
  const [runsRead, setRunsRead] = useState<RunHistoryRead | null>(null)
  const [runsBusy, setRunsBusy] = useState(false)
  const [openRunSeq, setOpenRunSeq] = useState<number | null>(null)
  const [runDetail, setRunDetail] = useState<RunDetailRead | null>(null)
  // meta 是源工作台那一行的上下文（「今天 · 设计评审」）。列表与搜索都读它，
  // 没有输入就等于每一条都画成「—」，而搜索那一维永远搜不到东西。
  const [draftMeta, setDraftMeta] = useState('')
  const [moveNote, setMoveNote] = useState('')
  // Q3-28: the disabled submit names its blocker in `title` and on one inline line.
  const submitBlocked = submit.kind === 'busy'
    ? '正在提交，请等待本次结果。'
    : draftTitle.trim() === ''
      ? '填写标题后可提交。'
      : null
  const moveProject = (projectId: string, status: 'backlog' | 'active' | 'review' | 'done') => {
    setMoveNote('')
    void postDesktopCollaboration({ kind: 'project-move', projectId, status }).then((res) => {
      if (res.ok) { setMoveNote(`已更新项目状态为「${STATUS_LABEL[status]}」。`); onChanged?.() }
      else setMoveNote(explainRefusal('项目状态更新被拒绝', res.code ?? 'collaboration-store-unavailable'))
    })
  }
  const moveIssue = (issueId: string, status: 'backlog' | 'active' | 'review' | 'done') => {
    setMoveNote('')
    void postDesktopCollaboration({ kind: 'issue-move', issueId, status }).then((res) => {
      if (res.ok) { setMoveNote(`已更新工单状态为「${STATUS_LABEL[status]}」。`); onChanged?.() }
      else setMoveNote(explainRefusal('工单状态更新被拒绝', res.code ?? 'collaboration-store-unavailable'))
    })
  }
  const moveDiscussion = (discussionId: string, status: 'open' | 'waiting' | 'resolved') => {
    setMoveNote('')
    void postDesktopCollaboration({ kind: 'discussion-move', discussionId, status }).then((res) => {
      if (res.ok) { setMoveNote(`已更新讨论状态为「${DISCUSSION_STATUS_LABEL[status]}」。`); onChanged?.() }
      else setMoveNote(explainRefusal('讨论状态更新被拒绝', res.code ?? 'collaboration-store-unavailable'))
    })
  }

  const projects = readoutCollaboration?.state === 'read' ? readoutCollaboration.projects : []
  const issueCountOf = (projectId: string): number =>
    readoutCollaboration?.state === 'read'
      ? issueCountByProject(readoutCollaboration.issues, projectId)
      : 0

  const reset = (): void => {
    setView('list')
    setFilter('all')
    setDiscussionFilter('all')
    setWorkItemFilter('all')
    setQuery('')
    setSelected(null)
    setSubmit({ kind: 'idle' })
    setDraftTitle('')
    setDraftSummary('')
    setDraftProject(null)
    setDraftKind('needs')
    setDraftMeta('')
  }

  const submitDraft = async (): Promise<void> => {
    if (submit.kind === 'busy') return
    const title = draftTitle.trim()
    if (title === '') return
    setSubmit({ kind: 'busy' })
    // id 由 UI 铸造前缀 + 时间戳：域内要求 id 匹配 `[A-Za-z0-9][A-Za-z0-9._-]{0,63}`，
    // 且 store 拒绝重复。这是本地对象，不是服务端签发的身份。
    const stamp = Date.now().toString(36)
    const result = section === 'my-work'
      ? await postDesktopCollaboration({
        kind: 'work-item-create',
        workItemId: `work-item-${stamp}`,
        title,
        workItemKind: draftKind,
        ...(draftSummary.trim() === '' ? {} : { summary: draftSummary.trim() }),
        ...(draftMeta.trim() === '' ? {} : { meta: draftMeta.trim() }),
      })
      : section === 'discussions'
      ? await postDesktopCollaboration({
        kind: 'discussion-create',
        discussionId: `discussion-${stamp}`,
        title,
        ...(draftSummary.trim() === '' ? {} : { summary: draftSummary.trim() }),
      })
      : draftProject === null
      ? await postDesktopCollaboration({
        kind: 'project-create',
        projectId: `project-${stamp}`,
        title,
        ...(draftSummary.trim() === '' ? {} : { summary: draftSummary.trim() }),
      })
      : await postDesktopCollaboration({
        kind: 'issue-create',
        issueId: `issue-${stamp}`,
        projectId: draftProject,
        title,
        ...(draftSummary.trim() === '' ? {} : { summary: draftSummary.trim() }),
      })
    if (!result.ok) {
      setSubmit({ kind: 'refused', code: result.code ?? 'collaboration-store-unavailable' })
      return
    }
    // 成功后才回到 list 并重读；失败留在 draft，用户能看到自己输入的内容。
    setSubmit({ kind: 'idle' })
    setView('list')
    setDraftTitle('')
    setDraftSummary('')
    setDraftMeta('')
    onChanged?.()
  }

  return <section className={embedded ? 'collaboration-embedded' : 'collaboration-page'} aria-label="协作">
    {embedded ? null : <PageHeader title="项目协作" subtitle={SECTION_LABEL[section]} />}
    <div className="collaboration-topbar">
      <div className="page-tabs" role="tablist" aria-label="对象类型" onKeyDown={handleTablistKeyDown}>
        {(['projects', 'discussions', 'my-work', 'runs'] as const).map((value) => <button key={value} type="button" role="tab"
          aria-label={SECTION_LABEL[value]}
          id={`collaboration-section-tab-${value}`}
          aria-controls="collaboration-section-panel"
          aria-selected={section === value}
          tabIndex={section === value ? 0 : -1}
          className={section === value ? 'active' : ''}
          onClick={() => { setSection(value); setView('list'); setSelected(null) }}>
          {SECTION_LABEL[value]}
        </button>)}
      </div>
      {/* QDR.O12: execution records have no filter dimension — the row would be four buttons
          that change nothing. It is omitted rather than rendered inert. */}
      {section === 'runs' ? null : <div className="page-tabs" role="tablist" aria-label="协作筛选" onKeyDown={handleTablistKeyDown}>
        {section === 'projects'
          ? STATUS_ORDER.map((value) => <button key={value} type="button" role="tab"
            aria-label={FILTER_LABEL[value]} aria-selected={filter === value} tabIndex={filter === value ? 0 : -1}
            className={filter === value ? 'active' : ''}
            onClick={() => { setFilter(value); setView('list'); setSelected(null) }}>{FILTER_LABEL[value]}</button>)
          : section === 'discussions'
          ? DISCUSSION_FILTERS.map((value) => <button key={value} type="button" role="tab"
            aria-label={`讨论 ${DISCUSSION_FILTER_LABEL[value]}`} aria-selected={discussionFilter === value} tabIndex={discussionFilter === value ? 0 : -1}
            className={discussionFilter === value ? 'active' : ''}
            onClick={() => { setDiscussionFilter(value); setView('list'); setSelected(null) }}>
            {DISCUSSION_FILTER_LABEL[value]}
          </button>)
          : WORK_ITEM_FILTERS.map((value) => <button key={value} type="button" role="tab"
            aria-label={`我的工作 ${WORK_ITEM_FILTER_LABEL[value]}`} aria-selected={workItemFilter === value} tabIndex={workItemFilter === value ? 0 : -1}
            className={workItemFilter === value ? 'active' : ''}
            onClick={() => { setWorkItemFilter(value); setView('list'); setSelected(null) }}>
            {WORK_ITEM_FILTER_LABEL[value]}
          </button>)}
      </div>}
      <div className="collaboration-topbar-tools">
        {section === 'runs'
          ? null
          : <input aria-label={SEARCH_LABEL[section]} placeholder={SEARCH_LABEL[section]} value={query}
            onChange={(event) => setQuery(event.target.value)} />}
        {section === 'my-work'
          ? <button type="button" className="primary-button" aria-label="新建工作项"
            onClick={() => { setDraftTitle(''); setDraftSummary(''); setDraftKind('needs'); setDraftMeta(''); setView('draft'); setSubmit({ kind: 'idle' }) }}>
            <Icon name="plus" size={16} />新建工作项
          </button>
          : null}
        {section === 'discussions'
          ? <button type="button" className="primary-button" aria-label="新建讨论"
            onClick={() => { setDraftTitle(''); setDraftSummary(''); setView('draft'); setSubmit({ kind: 'idle' }) }}>
            <Icon name="plus" size={16} />新建讨论
          </button>
          : null}
        {section === 'projects'
          ? <button type="button" className="primary-button" aria-label="新建项目"
            onClick={() => { setDraftProject(null); setDraftTitle(''); setDraftSummary(''); setView('draft'); setSubmit({ kind: 'idle' }) }}>
            <Icon name="plus" size={16} />新建项目
          </button>
          : null}
        {section === 'projects' && projects.length > 0
          ? <button type="button" className="text-button" aria-label="新建工单"
            onClick={() => { const activeProjId = selected?.kind === 'project' ? selected.id : (projects[0]?.projectId ?? null); setDraftProject(activeProjId); setDraftTitle(''); setDraftSummary(''); setView('draft'); setSubmit({ kind: 'idle' }) }}>
            新建工单
          </button>
          : null}
        {view === 'detail' && selected !== null && onCarryToSession !== undefined
          ? <button type="button" className="text-button" aria-label="将当前协作项带入会话"
            onClick={() => {
              const collab = readoutCollaboration?.state === 'read' ? readoutCollaboration : null
              const title = selected.kind === 'project'
                ? projects.find((p) => p.projectId === selected.id)?.title
                : selected.kind === 'issue'
                ? collab?.issues.find((i) => i.issueId === selected.id)?.title
                : selected.kind === 'discussion'
                ? collab?.discussions.find((d) => d.discussionId === selected.id)?.title
                : collab?.workItems.find((w) => w.workItemId === selected.id)?.title
              onCarryToSession(`【协同跟进 · ${selected.kind.toUpperCase()} ${selected.id}】${title ?? ''}：请帮我推进该协同项并输出可落地的行动方案。`)
            }}>带入会话</button>
          : null}
        {view !== 'list'
          ? <button type="button" className="text-button" aria-label="返回列表" onClick={() => { setView('list'); setSelected(null); setSubmit({ kind: 'idle' }) }}>返回列表</button>
          : null}
      </div>
    </div>
    <TabPanel id="collaboration-section-panel" labelledBy={`collaboration-section-tab-${section}`}>
    {embedded ? <h2>{SECTION_LABEL[section]}</h2> : null}

    {view === 'draft'
      ? <section className="collaboration-draft" aria-label="新建表单">
        <p className="page-note" role="status">{section === 'my-work'
          ? '新建本地工作项'
          : section === 'discussions'
            ? '新建本地讨论'
            : draftProject === null ? '新建本地项目' : `在 ${draftProject} 下新建本地工单`}</p>
        <input aria-label="标题" placeholder="标题" value={draftTitle} maxLength={200}
          onChange={(event) => setDraftTitle(event.target.value)} />
        {section === 'my-work'
          ? <label className="page-note">种类
            <select aria-label="种类" value={draftKind} onChange={(event) => setDraftKind(event.target.value as WorkItemKind)}>
              {WORK_ITEM_KINDS.map((kind) => <option key={kind} value={kind}>{WORK_ITEM_KIND_LABEL[kind]}</option>)}
            </select>
          </label>
          : null}
        {section === 'my-work'
          ? <label className="page-note">上下文
            <input aria-label="上下文" placeholder="可留空，例如：今天 · 设计评审" value={draftMeta} maxLength={200}
              onChange={(event) => setDraftMeta(event.target.value)} />
          </label>
          : null}
        <textarea aria-label="摘要" placeholder="摘要（可留空）" value={draftSummary} maxLength={2000}
          onChange={(event) => setDraftSummary(event.target.value)} />
        {submit.kind === 'refused'
          ? <p className="page-note" role="status">{explainRefusal('提交被拒绝', submit.code)}</p>
          : null}
        {submitBlocked !== null ? <p className="page-note" role="note">{submitBlocked}</p> : null}
        <button type="button" className="primary-button" aria-label="提交"
          disabled={submitBlocked !== null} title={submitBlocked ?? undefined}
          onClick={() => { void submitDraft() }}>{submit.kind === 'busy' ? '提交中…' : '提交'}</button>
      </section>
      : section === 'runs'
        ? (openRunSeq === null
          ? runsBody(runsRead, runsBusy, () => {
            setRunsBusy(true)
            void readRunHistory().then((read) => { setRunsRead(read); setRunsBusy(false) })
          }, (runSeq) => {
            setOpenRunSeq(runSeq)
            setRunDetail(null)
            void readRunHistoryDetail(runSeq).then(setRunDetail)
          })
          : runDetailBody(runDetail, openRunSeq, () => { setOpenRunSeq(null); setRunDetail(null) }))
      : section === 'my-work'
        ? workItemBody(readoutCollaboration, view, workItemFilter, query, selected, (id) => {
          setSelected({ kind: 'work-item', id })
          setView('detail')
        })
        : section === 'discussions'
        ? discussionBody(readoutCollaboration, view, discussionFilter, query, selected, (id) => {
          setSelected({ kind: 'discussion', id })
          setMoveNote('')
          setView('detail')
        }, moveDiscussion, moveNote)
        : collaborationBody(readoutCollaboration, view, filter, query, selected, (target) => {
          setSelected(target)
          setMoveNote('')
          setView('detail')
        }, issueCountOf, moveProject, moveIssue, moveNote)}

    </TabPanel>
    {view === 'list' && readoutCollaboration?.state === 'read'
      ? <p className="page-note" role="status">
        {section === 'runs'
          ? `执行记录（当前事项的会话）`
          : section === 'my-work'
          ? `本地工作项共 ${readoutCollaboration.workItems.length} 条`
          : section === 'discussions'
          ? `本地讨论 ${readoutCollaboration.discussions.length} 条`
          : `本地项目 ${readoutCollaboration.projects.length} 条 · 本地工单 ${readoutCollaboration.issues.length} 条`}
      </p>
      : null}
    {/* 重置筛选 只在「有筛选可重置」时出现。存储不可用或还没读取时，重置筛选既无效又误导：
        它暗示当前无结果与筛选有关，而实际是读不到。 */}
    {/* QDR.O12: the records section has neither a filter nor a search, so a reset control here
        would imply a filter it does not have. */}
    {section !== 'runs' && (view === 'detail' || (view === 'list' && readoutCollaboration?.state === 'read'))
      ? <button type="button" className="text-button" aria-label="重置筛选" onClick={reset}>重置筛选</button>
      : null}
  </section>
}
