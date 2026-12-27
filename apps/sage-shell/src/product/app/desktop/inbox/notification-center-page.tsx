import { useEffect, useState, type ReactNode } from 'react'
import { readDesktopState, type DesktopMatterList, type DesktopNotifications } from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import { Icon, type DesktopIconName } from '../ui/icons.js'
import { SegmentedControl } from '../ui/segmented-control.js'
import { PageHeader } from '../ui/page-header.js'
import { StatePanel } from '../ui/state-panel.js'
import { writeDesktopDomainTicket, writeDesktopNotification, type DesktopNotification } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { formatRelativeTime } from '../ui/relative-time.js'

/** 通知中心（帧 61） / R10 + E2E-11.
 *
 *  这一页只读设备通知台账（`/.sage/state` 的 `notifications` 槽），不再把事项名册伪装成提醒。
 *  未读数由台账 `readAt` 现算——解析器与 main 一样从同一条列表重算，所以列表和计数不可能漂移。
 *  `system` 类不属于「任务进展」也不属于「服务」，只在「全部 / 未读」出现；新增分类前不猜它的归属。
 *
 *  已由 page.tsx 注入 `notifications` 时直接消费投影，打开通知中心不再发起重复的 `/.sage/state` 请求；
 *  仅当独立挂载且未传入 `notifications` 时退回本地加载。 */

type FilterId = 'all' | 'unread' | 'approval-auto' | 'task' | 'service' | 'billing'

const PRIMARY_FILTERS: readonly { readonly id: 'all' | 'unread' | 'approval-auto', readonly label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'unread', label: '未读' },
  { id: 'approval-auto', label: '审批与自动化' },
]

const SECONDARY_FACETS: readonly { readonly id: 'task' | 'service' | 'billing', readonly label: string }[] = [
  { id: 'task', label: '任务进展' },
  { id: 'service', label: '服务' },
  { id: 'billing', label: '账务' },
]

function isApprovalOrAutomationNotification(item: DesktopNotification): boolean {
  if (item.action?.kind === 'domain-ticket') return true
  return /审批|收件|验收|待决定|自动化|规则|定时/u.test(`${item.title} ${item.body}`)
}

export function isBillingNotification(item: Pick<DesktopNotification, 'title' | 'body'>): boolean {
  return /额度|账单|计费|配额|扣费|余额|token|billing|quota|credits/iu.test(`${item.title} ${item.body}`)
}

function matchNotificationMatter(item: Pick<DesktopNotification, 'title' | 'body'>, list: DesktopMatterList | undefined): { readonly matterRef: string; readonly title: string } | null {
  if (list?.state !== 'read') return null
  const haystack = `${item.title} ${item.body}`
  for (const m of list.items) {
    if (m.matterRef === null || m.lifecycle !== 'active') continue
    if (haystack.includes(m.matterRef) || (m.title.trim() !== '' && haystack.includes(m.title))) {
      return { matterRef: m.matterRef, title: m.title }
    }
  }
  return null
}

const KIND_COPY: Record<DesktopNotification['kind'], string> = {
  task: '任务进展',
  service: '服务',
  system: '系统',
}

const KIND_ICON: Record<DesktopNotification['kind'], DesktopIconName> = {
  task: 'bolt',
  service: 'activity',
  system: 'info',
}

type Ledger =
  | { readonly state: 'loading' }
  | { readonly state: 'read'; readonly items: readonly DesktopNotification[] }
  | { readonly state: 'unavailable'; readonly reason: string }

export type NotificationCenterPageProps = {
  /** 事项名册只用于「另有待处理事项」这一条真实计数；通知条目一律来自通知台账。
   *  `onOpenMatter` 由 page.tsx 继续传入，本页不再从名册行发起打开动作。 */
  readonly list?: DesktopMatterList | undefined
  readonly notifications?: DesktopNotifications | undefined
  readonly navigate: (page: Page, pane?: 'appearance' | 'models' | 'notifications') => void
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onRefresh?: () => void
}

function matchesFilter(item: DesktopNotification, filter: FilterId): boolean {
  if (filter === 'all') return true
  if (filter === 'unread') return item.readAt === null
  if (filter === 'approval-auto') return isApprovalOrAutomationNotification(item)
  if (filter === 'billing') return isBillingNotification(item)
  return item.kind === filter
}

function emptyCopy(filter: FilterId): string {
  if (filter === 'unread') return '没有未读通知。'
  if (filter === 'approval-auto') return '还没有审批与自动化通知。'
  if (filter === 'task') return '还没有任务进展通知。任务开始、完成或失败时会产生这里的通知。'
  if (filter === 'service') return '还没有服务通知。服务状态变化时会产生这里的通知。'
  if (filter === 'billing') return '还没有账务与额度通知。配额阈值或计费提醒会出现在这里。'
  return '还没有通知。任务进展、服务状态变化和系统消息会产生通知，出现在这里。'
}

function ledgerFromProp(notifications: DesktopNotifications): Ledger {
  return notifications.state === 'read'
    ? { state: 'read', items: notifications.items }
    : { state: 'unavailable', reason: notifications.reason }
}

export function NotificationCenterPage({ list, notifications, navigate, onOpenMatter, onRefresh }: NotificationCenterPageProps): ReactNode {
  const [filter, setFilter] = useState<FilterId>('all')
  const [ledger, setLedger] = useState<Ledger>(() => (notifications === undefined ? { state: 'loading' } : ledgerFromProp(notifications)))
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const load = async (): Promise<void> => {
    const read = await readDesktopState()
    if (read.kind !== 'read') {
      setLedger({ state: 'unavailable', reason: read.kind === 'blocked' ? read.code : 'state-read-unavailable' })
      return
    }
    if (read.notifications === undefined) {
      setLedger({ state: 'unavailable', reason: 'notification-slot-absent' })
      return
    }
    setLedger(ledgerFromProp(read.notifications))
  }

  useEffect(() => {
    if (notifications !== undefined) {
      setLedger(ledgerFromProp(notifications))
      return
    }
    void load()
  }, [notifications])

  const items = ledger.state === 'read' ? [...ledger.items].sort((left, right) => left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0) : []
  const unread = items.reduce((count, item) => count + (item.readAt === null ? 1 : 0), 0)
  const filtered = items.filter(item => matchesFilter(item, filter))
  // 计数只在台账真读到时出现；未读时没有数字可写，就一个数字都不写。
  const countOf = (id: FilterId): number | null => {
    if (ledger.state !== 'read') return null
    if (id === 'all') return items.length
    if (id === 'unread') return unread
    if (id === 'approval-auto') return items.filter(isApprovalOrAutomationNotification).length
    if (id === 'billing') return items.filter(isBillingNotification).length
    return items.filter(item => item.kind === id).length
  }

  const markRead = async (notificationId: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await writeDesktopNotification({ operation: 'mark-read', notificationId })
      if (outcome.kind === 'saved') {
        if (notifications === undefined) await load()
        onRefresh?.()
        setNote('已标记为已读。')
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('标记已读没成功', outcome.code))
      } else {
        setNote('标记已读没成功，请重试。')
      }
    } finally {
      setBusy(false)
    }
  }

  const markAllRead = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await writeDesktopNotification({ operation: 'mark-all-read' })
      if (outcome.kind === 'saved') {
        if (notifications === undefined) await load()
        onRefresh?.()
        setNote(outcome.changed === 0 ? '没有可标记的提醒。' : `已把 ${String(outcome.changed)} 条提醒设为已读。`)
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('全部已读没成功', outcome.code))
      } else {
        setNote('全部已读没成功，请重试。')
      }
    } finally {
      setBusy(false)
    }
  }

  /** T9: the 待办工单 card decides the Ticket in place — confirm runs the
   *  Assignment (its own await), reject ends it by name. The receipt re-reads
   *  state so the card, the ledger and `/.sage/state`'s domain slot agree. */
  const decideTicket = async (item: DesktopNotification, action: 'confirm' | 'reject'): Promise<void> => {
    if (busy || item.action === undefined) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await writeDesktopDomainTicket(item.action.ticketId, action)
      if (outcome.kind === 'saved') {
        if (notifications === undefined) await load()
        onRefresh?.()
        setNote(action === 'confirm'
          ? (outcome.ticket.endReason === 'succeeded' ? '已确认执行。' : `已确认，当前状态：${outcome.ticket.endReason ?? outcome.ticket.state}。`)
          : '已驳回。')
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('处理没成功', outcome.code))
      } else {
        setNote('处理没成功，请重试。')
      }
    } finally {
      setBusy(false)
    }
  }

  const pendingActions = list?.state === 'read' ? list.counts.action : 0

  return <section className="welcome-content partition-page notifications-page" aria-label="通知中心">
    <PageHeader
      title="通知中心"
      subtitle="任务进展、服务状态和系统消息出现在这里；已读状态保存在本设备。"
      secondaryActions={<div className="sg-header-actions">
        <button type="button" className="text-button" aria-label="全部已读" disabled={busy || ledger.state !== 'read' || unread === 0}
          onClick={() => { void markAllRead() }}>全部已读</button>
        <button type="button" className="text-button" aria-label="通知设置" onClick={() => navigate('账号与设置', 'notifications')}>通知设置</button>
      </div>}
    />
    <div className="notifications-toolbar">
      <SegmentedControl
        roleMode="tablist"
        label="通知筛选"
        value={PRIMARY_FILTERS.some((f) => f.id === filter) ? (filter as 'all' | 'unread' | 'approval-auto') : 'all'}
        onChange={(next) => setFilter(next)}
        options={PRIMARY_FILTERS.map((entry) => {
          const count = countOf(entry.id)
          return {
            value: entry.id,
            label: count === null ? entry.label : `${entry.label} ${String(count)}`,
            ariaLabel: entry.label,
          }
        })}
      />
      <div className="notifications-subfilters" role="group" aria-label="通知分类">
        {SECONDARY_FACETS.map((entry) => {
          const count = countOf(entry.id)
          return <button key={entry.id} type="button" className={`sg-facet-chip${filter === entry.id ? ' is-selected' : ''}`}
            aria-label={entry.label} aria-pressed={filter === entry.id}
            onClick={() => setFilter(entry.id)}>
            {entry.label}{count === null ? null : ` ${String(count)}`}
          </button>
        })}
      </div>
    </div>
    {note === '' ? null : <p className="workspace-note" role="status">{note}</p>}
    {ledger.state === 'loading'
      ? <StatePanel tone="empty" icon="activity" title="正在加载通知…" />
      : ledger.state === 'unavailable'
        ? <StatePanel tone="unavailable" icon="info" title="通知没加载出来，请重试。" reason={ledger.reason}
            primary={{ label: '重试', onClick: () => { void load() } }} />
        : filtered.length === 0
          ? <StatePanel tone="empty" icon="bell" title={emptyCopy(filter)} />
          : <ul className="workspace-list partition-list" aria-label="通知条目">
            {filtered.map(item => {
              const created = formatRelativeTime(item.createdAt)
              const matchedMatter = matchNotificationMatter(item, list)
              const billing = isBillingNotification(item)
              return <li key={item.notificationId} className="matter-row partition-row" data-notification-kind={item.kind}
                data-notification-read={item.readAt === null ? 'false' : 'true'}>
                {item.readAt === null
                  ? <span className="notif-unread-dot" data-unread-dot="true" aria-hidden="true" />
                  : <span className="notif-read-dot" aria-hidden="true" />}
                <span className="partition-row-icon" aria-hidden="true"><Icon name={KIND_ICON[item.kind]} size={16} /></span>
                <div className="partition-row-main">
                  <strong>{item.title}</strong>
                  <small>{KIND_COPY[item.kind]}{item.body === '' ? '' : ` · ${item.body}`}</small>
                </div>
                {created === null
                  ? null
                  : <time className="notif-time tnum" dateTime={item.createdAt} title={item.createdAt}>{created}</time>}
                {matchedMatter !== null && onOpenMatter !== undefined
                  ? <button type="button" className="text-button" aria-label={`打开关联事项 ${item.title}`}
                    onClick={() => onOpenMatter(matchedMatter.matterRef)}>查看事项</button>
                  : billing
                    ? <button type="button" className="text-button" aria-label={`查看账单 ${item.title}`}
                      onClick={() => navigate('用量与账单')}>查看用量与账单</button>
                    : /收件|验收|待决定/u.test(`${item.title} ${item.body}`)
                      ? <button type="button" className="text-button" aria-label={`前往收件 ${item.title}`}
                        onClick={() => navigate('收件')}>去收件</button>
                      : null}
                {item.action?.kind === 'domain-ticket'
                  ? <span className="partition-row-actions" data-ticket-action={item.action.ticketId}>
                    <button type="button" className="primary-button" aria-label={`确认工单 ${item.title}`} disabled={busy}
                      onClick={() => { void decideTicket(item, 'confirm') }}>确认执行</button>
                    <button type="button" className="text-button" aria-label={`驳回工单 ${item.title}`} disabled={busy}
                      onClick={() => { void decideTicket(item, 'reject') }}>驳回</button>
                  </span>
                  : item.readAt === null
                    ? <button type="button" className="text-button" aria-label={`标记已读 ${item.title}`} disabled={busy}
                      onClick={() => { void markRead(item.notificationId) }}>标记已读</button>
                    : <span className="partition-row-note">已读</span>}
              </li>
            })}
          </ul>}
    {pendingActions === 0 ? null
      : <p className="workspace-note" role="status">
        {`另有 ${String(pendingActions)} 项待处理事项。`}
        <button type="button" className="text-button" aria-label="前往收件页" onClick={() => navigate('收件')}>前往收件页</button>
      </p>}
  </section>
}
