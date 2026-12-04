import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { DesktopMatterAdmin, DesktopMatterList, DesktopMatterListItem } from '../client/client.js'
import { batchDesktopMatters, type MatterAdminActionResult } from '../matter/matter-admin-actions.js'
import type { Page } from '../desktop-home-content.js'
import { matterTriggerText } from '../matter/matter-trigger-copy.js'
import { describeControlRefusal } from './session-controls.js'
import { PageHeader } from '../ui/page-header.js'
import { describeRosterUnavailable, explainRefusal } from '../ui/reason-copy.js'
import { formatRelativeTime } from '../ui/relative-time.js'
import { StatePanel } from '../ui/state-panel.js'

/** R4 + W3 (ADR-0508): 全部任务 reads the same `matterList` projection the three partition pages
 *  read — rows, statuses and chip counts can never disagree (总账 P-07). W3 adds two view-level
 *  refinements on top of that one channel:
 *
 *  1. Attention grouping: items are bucketed 结果未知 → 失败可重试 → 待决定 → 待验收 → 进行中 →
 *     已归档, derived from `triggers` + `partition` + `lifecycle` — never a second count source.
 *  2. Batch lifecycle actions: rows with a `matterRef` can be archived/restored through the
 *     admitted `/.sage/matter-admin` batch route, always behind an explicit confirm step. The
 *     receipt is the read-back (`admin.batch` plus the refreshed roster), never the POST's ok
 *     flag — a `state:'batch'` answer only means the request was accepted row by row.
 *
 *  Unreadable roster first (US-096): a failed read shows its reason code instead of an empty
 *  table, because 「读取失败」and 「确实没有任务」must stay distinguishable. */

type TaskFilter = 'all' | 'action' | 'in-progress' | 'acceptance'

const FILTERS: readonly { readonly key: TaskFilter, readonly label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'action', label: '待我处理' },
  { key: 'in-progress', label: '进行中' },
  { key: 'acceptance', label: '待验收' },
]

const PARTITION_LABEL: Record<DesktopMatterListItem['partition'], string> = {
  action: '待我处理',
  'in-progress': '进行中',
  acceptance: '待验收',
}

const PARTITION_TONE: Record<DesktopMatterListItem['partition'], string> = {
  action: 'settings-models-status-warn',
  'in-progress': 'settings-models-status-ok',
  acceptance: '',
}

/** Attention buckets, most-urgent first. `groupOf` refines the domain partition with the
 *  trigger facts the projection already carries; archived wins over everything because an
 *  archived matter is out of circulation regardless of why it was parked. */
type TaskGroup = 'unknown' | 'failed' | 'decision' | 'acceptance' | 'progress' | 'archived'

const GROUPS: readonly { readonly key: TaskGroup, readonly label: string }[] = [
  { key: 'unknown', label: '结果未知' },
  { key: 'failed', label: '失败可重试' },
  { key: 'decision', label: '待决定' },
  { key: 'acceptance', label: '待验收' },
  { key: 'progress', label: '进行中' },
  { key: 'archived', label: '已归档' },
]

function groupOf(item: DesktopMatterListItem): TaskGroup {
  if (item.lifecycle === 'archived') return 'archived'
  const kinds = new Set(item.triggers.map(trigger => trigger.kind))
  if (kinds.has('attempt-unknown')) return 'unknown'
  if (kinds.has('attempt-failed')) return 'failed'
  // `action` without a named trigger still needs a human decision; the partition itself is the
  // coarsest attention signal the projection guarantees.
  if (kinds.has('pending-inputs') || item.partition === 'action') return 'decision'
  if (item.partition === 'acceptance') return 'acceptance'
  return 'progress'
}

type BatchOperation = 'archive' | 'restore'

const BATCH_OP_LABEL: Record<BatchOperation, string> = { archive: '归档', restore: '恢复' }
/** The admitted route refuses larger batches (route-skeleton bound); the UI caps selection at
 *  the same number instead of letting a submit fail after the fact. */
const MAX_BATCH_TARGETS = 32

export type AllTasksPageProps = {
  readonly list: DesktopMatterList | undefined
  /** The O04 read-back slot; only its `batch` field is rendered, as the last batch receipt. */
  readonly admin?: DesktopMatterAdmin | undefined
  readonly initialTab?: 'tasks' | 'collaboration'
  readonly collaborationSlot?: ReactNode
  readonly navigate: (page: Page) => void
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onRestoreMatter?: (matterRef: string) => void
  /** Re-reads the roster; the unavailable panel offers it as the one recovery action. */
  readonly onRetry?: () => void
  /** Re-reads state after an accepted batch write so rows and badges reflect adjudicated rows. */
  readonly onChanged?: () => void
}

function countOf(counts: DesktopMatterList['counts'], filter: TaskFilter): number {
  if (filter === 'action') return counts.action
  if (filter === 'in-progress') return counts.inProgress
  if (filter === 'acceptance') return counts.acceptance
  return counts.action + counts.inProgress + counts.acceptance
}

function Row({ item, selected, selectDisabled, onToggleSelect, onOpen, onRestore }: {
  readonly item: DesktopMatterListItem
  readonly selected: boolean
  readonly selectDisabled: boolean
  readonly onToggleSelect?: () => void
  readonly onOpen?: () => void
  readonly onRestore?: () => void
}): ReactNode {
  const openable = onOpen !== undefined && item.matterRef !== null && item.lifecycle === 'active'
  const updated = formatRelativeTime(item.updatedAt)
  const workspace = item.workspaceTitle === null || item.workspaceTitle.trim() === '' ? null : item.workspaceTitle
  const triggerText = matterTriggerText(item.triggers)
  // 不可点时说明是哪一条前提缺失，而不是让整行静默失效。
  const blocked = openable
    ? null
    : item.matterRef === null
      ? '事项尚未建立'
      : item.lifecycle === 'archived'
        ? '已归档，不可进入'
        : '事项上下文尚未就绪'
  return <tr data-openable={openable ? 'true' : 'false'}
    {...(openable ? {
      tabIndex: 0,
      'aria-label': `打开任务 ${item.title}`,
      onClick: onOpen,
      onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
        // Only the row itself opens; keys on the checkbox or 恢复 button keep their own meaning.
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen()
      },
    } : {})}>
    <td className="all-tasks-cell-check">
      {item.matterRef === null || onToggleSelect === undefined ? null : <input type="checkbox"
        aria-label={`选择任务 ${item.title}`} checked={selected} disabled={selectDisabled}
        onClick={(event) => { event.stopPropagation() }} onChange={onToggleSelect} />}
    </td>
    <td>
      <span className="all-tasks-cell-task">
        <strong>{item.title}</strong>
        {item.lifecycle === 'archived' ? <span className="control-item-badge">已归档</span> : null}
        {blocked === null ? null : <small className="all-tasks-cell-note">{blocked}</small>}
        {triggerText === null ? null : <small className="all-tasks-cell-note">{triggerText}</small>}
        {item.acceptanceCandidateCount > 0
          ? <small className="all-tasks-cell-note">候选成果 {String(item.acceptanceCandidateCount)}</small>
          : null}
        {item.lifecycle === 'archived' && onRestore !== undefined
          ? <button type="button" className="text-button" aria-label={`恢复已归档任务 ${item.title}`}
            onClick={(event) => { event.stopPropagation(); onRestore() }}>恢复</button>
          : null}
      </span>
    </td>
    <td className={workspace === null ? 'all-tasks-workspace-unlinked' : undefined}>{workspace ?? '未关联'}</td>
    <td><span className={`control-item-badge ${PARTITION_TONE[item.partition]}`}>{PARTITION_LABEL[item.partition]}</span></td>
    <td>{updated === null ? null : <time dateTime={item.updatedAt} title={item.updatedAt}>{updated}</time>}</td>
  </tr>
}

export function AllTasksPage({ list, admin, initialTab, collaborationSlot, navigate, onOpenMatter, onRestoreMatter, onRetry, onChanged }: AllTasksPageProps): ReactNode {
  const [tab, setTab] = useState<'tasks' | 'collaboration'>(initialTab ?? 'tasks')
  const [filter, setFilter] = useState<TaskFilter>('all')
  useEffect(() => {
    if (initialTab !== undefined) setTab(initialTab)
  }, [initialTab])
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [pendingBatch, setPendingBatch] = useState<{ readonly operation: BatchOperation, readonly targets: readonly string[] } | null>(null)
  const [batchGround, setBatchGround] = useState<'completed' | 'stopped'>('completed')
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchNote, setBatchNote] = useState('')
  const counts = list?.state === 'read' ? list.counts : null
  const roster = list?.state === 'read' ? list.items : []
  const items = filter === 'all' ? roster : roster.filter(item => item.partition === filter)

  // Selection is keyed by matterRef and always pruned to refs still present in the roster, so a
  // batch can never act on a row the user can no longer see.
  const rosterRefs = new Set<string>()
  const byRef = new Map<string, DesktopMatterListItem>()
  for (const entry of roster) {
    if (entry.matterRef === null) continue
    rosterRefs.add(entry.matterRef)
    byRef.set(entry.matterRef, entry)
  }
  const effectiveSelected = [...selected].filter(ref => rosterRefs.has(ref))
  const selectedItems = effectiveSelected.map(ref => byRef.get(ref)).filter((item): item is DesktopMatterListItem => item !== undefined)
  const hasActiveSelected = selectedItems.some(item => item.lifecycle === 'active')
  const hasArchivedSelected = selectedItems.some(item => item.lifecycle === 'archived')

  const toggleRef = (ref: string): void => {
    setSelected(current => {
      const next = new Set([...current].filter(candidate => rosterRefs.has(candidate)))
      if (next.has(ref)) { next.delete(ref); return next }
      if (next.size >= MAX_BATCH_TARGETS) return next
      next.add(ref)
      return next
    })
  }
  const toggleGroupSelection = (refs: readonly string[]): void => {
    setSelected(current => {
      const next = new Set([...current].filter(candidate => rosterRefs.has(candidate)))
      if (refs.length > 0 && refs.every(ref => next.has(ref))) {
        for (const ref of refs) next.delete(ref)
        return next
      }
      for (const ref of refs) {
        if (next.size < MAX_BATCH_TARGETS) next.add(ref)
      }
      return next
    })
  }
  const runBatch = (): void => {
    if (pendingBatch === null || batchBusy) return
    const operation = pendingBatch.operation
    const targets = pendingBatch.targets
    setBatchBusy(true)
    setBatchNote('')
    void batchDesktopMatters(operation, targets, operation === 'archive' ? batchGround : undefined)
      .then((result: MatterAdminActionResult) => {
        setBatchBusy(false)
        setPendingBatch(null)
        if (result.ok) {
          setSelected(new Set())
          setBatchNote(`批量${BATCH_OP_LABEL[operation]}已提交；逐项结果以读回为准。`)
          onChanged?.()
        } else {
          setBatchNote(`未完成：${describeControlRefusal(result.code) ?? explainRefusal('批量操作未受理', result.code ?? 'unknown')}`)
        }
      })
  }

  const groups = GROUPS
    .map(group => ({ ...group, rows: items.filter(item => groupOf(item) === group.key) }))
    .filter(group => group.rows.length > 0)

  return <section className="welcome-content partition-page all-tasks-page" aria-label="全部任务">
    <PageHeader
      title="全部任务"
      count={counts === null ? null : countOf(counts, 'all')}
      subtitle="查看全部任务、项目与工单，按工作区、状态和更新时间筛选。"
      secondaryActions={<div className="page-tabs all-tasks-mode-tabs" role="tablist" aria-label="任务工作台视图">
        <button type="button" role="tab" aria-selected={tab === 'tasks'}
          className={tab === 'tasks' ? 'active' : ''}
          onClick={() => { setTab('tasks'); if (initialTab === 'collaboration') navigate('全部任务') }}>事项</button>
        <button type="button" role="tab" aria-label="查看项目与工单" aria-selected={tab === 'collaboration'}
          className={tab === 'collaboration' ? 'active' : ''}
          onClick={() => { setTab('collaboration'); navigate('协作') }}>项目与工单</button>
      </div>}
    />
    {tab === 'collaboration'
      ? (collaborationSlot ?? null)
      : <>
        {counts === null
          ? null
          : <div className="sg-toolbar">
            <div className="page-tabs all-tasks-filters" role="tablist" aria-label="任务筛选">
              {FILTERS.map(option => <button key={option.key} type="button" role="tab" aria-selected={filter === option.key}
                className={filter === option.key ? 'active' : ''}
                onClick={() => { setFilter(option.key); setSelected(new Set()); setPendingBatch(null) }}>
                {option.label}<span className="all-tasks-filter-count">{String(countOf(counts, option.key))}</span>
              </button>)}
            </div>
          </div>}
        {effectiveSelected.length > 0 ? <div className="all-tasks-batchbar" role="toolbar" aria-label="批量任务操作">
          <span className="all-tasks-batch-count">已选 {String(effectiveSelected.length)} 项{effectiveSelected.length >= MAX_BATCH_TARGETS ? '（已达上限）' : ''}</span>
          <button type="button" className="text-button" aria-label="批量归档所选事项" disabled={!hasActiveSelected || batchBusy}
            title={hasActiveSelected ? undefined : '所选中没有可归档的进行中事项。'}
            onClick={() => { setPendingBatch({ operation: 'archive', targets: effectiveSelected }) }}>归档所选</button>
          <button type="button" className="text-button" aria-label="批量恢复所选事项" disabled={!hasArchivedSelected || batchBusy}
            title={hasArchivedSelected ? undefined : '所选中没有已归档事项。'}
            onClick={() => { setPendingBatch({ operation: 'restore', targets: effectiveSelected }) }}>恢复所选</button>
          <button type="button" className="text-button" aria-label="清除任务选择" onClick={() => setSelected(new Set())}>清除</button>
        </div> : null}
        {pendingBatch !== null ? <div className="all-tasks-batch-confirm" aria-label="批量操作确认">
          <p>将{BATCH_OP_LABEL[pendingBatch.operation]} {String(pendingBatch.targets.length)} 个事项。
            {pendingBatch.operation === 'archive' ? '归档后事项退出进行中列表，可随时恢复。' : '恢复后事项回到原来的分区。'}</p>
          {pendingBatch.operation === 'archive' ? <label className="control-note">归档依据
            <select aria-label="批量归档依据" value={batchGround} disabled={batchBusy}
              onChange={event => setBatchGround(event.currentTarget.value === 'stopped' ? 'stopped' : 'completed')}>
              <option value="completed">已完成</option>
              <option value="stopped">已停止</option>
            </select>
          </label> : null}
          <div className="new-matter-actions">
            <button type="button" className="primary-button" aria-label={`确认批量${BATCH_OP_LABEL[pendingBatch.operation]}`} disabled={batchBusy}
              onClick={runBatch}>确认{BATCH_OP_LABEL[pendingBatch.operation]}</button>
            <button type="button" className="text-button" aria-label="取消批量操作" disabled={batchBusy}
              onClick={() => setPendingBatch(null)}>取消</button>
          </div>
        </div> : null}
        {batchNote !== '' ? <p className="workspace-note" role="status">{batchNote}</p> : null}
        {admin?.state === 'read' && admin.batch !== null
          ? <p className="all-tasks-batch-receipt">最近批量{admin.batch.operation === 'archive' ? '归档' : '恢复'}：受理 {String(admin.batch.okCount)} · 拒绝 {String(admin.batch.refusedCount)}</p>
          : null}
        {list === undefined || list.state === 'unavailable'
          ? <StatePanel tone="unavailable" icon="refresh" reason={list?.code ?? 'matter-list-unavailable'}
            {...describeRosterUnavailable(list?.code)}
            {...(onRetry === undefined ? {} : { primary: { label: '重试', ariaLabel: '重新读取任务列表', onClick: onRetry } })} />
          : list.items.length === 0
            ? <StatePanel tone="empty" icon="grid" title="还没有任务。" detail="新的任务会出现在这里；也可以先把目标写成一条新任务。"
              secondary={{ label: '开始新任务', ariaLabel: '开始新任务', onClick: () => navigate('新任务') }} />
            : items.length === 0
              ? <StatePanel tone="empty" icon="grid" title="当前筛选下没有任务。" detail="清除筛选可以回到全部任务。"
                secondary={{ label: '清空筛选', ariaLabel: '清空任务筛选', onClick: () => { setFilter('all'); setSelected(new Set()); setPendingBatch(null) } }} />
              : <div className="partition-groups all-tasks-groups">
                {groups.map(group => {
                  const refs = group.rows
                    .map(item => item.matterRef)
                    .filter((ref): ref is string => ref !== null)
                  const allSelected = refs.length > 0 && refs.every(ref => selected.has(ref))
                  const someSelected = refs.some(ref => selected.has(ref)) && !allSelected
                  return <section key={group.key} className="partition-group" aria-label={group.label}>
                    <h2 className="partition-group-title">{group.label}<span className="partition-group-count">{String(group.rows.length)}</span></h2>
                    <table className="all-tasks-table" aria-label={`${group.label}任务表格`}>
                      <thead>
                        <tr>
                          <th scope="col" className="all-tasks-cell-check">
                            <input type="checkbox" aria-label={`全选${group.label}任务`} checked={allSelected} disabled={refs.length === 0}
                              ref={(element) => { if (element !== null) element.indeterminate = someSelected }}
                              onChange={() => { toggleGroupSelection(refs) }} />
                          </th>
                          <th scope="col">任务</th><th scope="col">工作区</th><th scope="col">状态</th><th scope="col">更新时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.rows.map(item => {
                          const ref = item.matterRef
                          const isSelected = ref !== null && selected.has(ref)
                          const selectDisabled = ref !== null && !isSelected && effectiveSelected.length >= MAX_BATCH_TARGETS
                          return <Row key={item.itemId} item={item} selected={isSelected} selectDisabled={selectDisabled}
                            {...(ref === null ? {} : { onToggleSelect: () => { toggleRef(ref) } })}
                            {...(onOpenMatter === undefined || ref === null ? {} : { onOpen: () => onOpenMatter(ref) })}
                            {...(onRestoreMatter === undefined || ref === null ? {} : { onRestore: () => onRestoreMatter(ref) })} />
                        })}
                      </tbody>
                    </table>
                  </section>
                })}
              </div>}
      </>}
  </section>
}
