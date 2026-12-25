/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { formatRelativeTime } from '../../src/product/app/desktop/ui/relative-time.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** B2 (ADR-0438) + R10: the notification centre reads the device ledger, and the usage page.
 *
 *  R10 replaced the matter-roster stand-in with a real notification ledger. These specs pin the
 *  UI half: four filters whose counts come from the same items the rows come from, per-item and
 *  bulk read writes that only count when the route answers `saved`, and an empty state that says
 *  when notifications appear instead of inventing a button. */

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const ack = () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })

type NotificationItem = {
  readonly notificationId: string
  readonly kind: 'task' | 'service' | 'system'
  readonly title: string
  readonly body: string
  readonly readAt: string | null
  readonly createdAt: string
}
let records: NotificationItem[] = []
/** ADR-0446: the stubbed settings store's usage family, so a save is observable on the next GET. */
let settingsUsage: { planRemainingPercent: number | null, resourcesRemainingPercent: number | null } =
  { planRemainingPercent: null, resourcesRemainingPercent: null }
let settingsSavedAt: string | null = null
/** Forces the settings POST to fail. The controller captures the global `fetch` at mount, so a
 *  later `vi.stubGlobal` cannot reach it — the refusal has to come from inside this stub. */
let settingsRefusePost = false
const GENERAL_DEFAULTS = {
  qaAutoSkip: null, promptSuggestions: null, keepReadingAnchor: null,
  showToolCallCount: null, expandToolCalls: null, foldReplyProcess: null,
  notifyPermissionRequest: null, notifyWaitingAnswer: null, showMenuBarIcon: null,
}
let ledger: { readonly state: 'read' } | { readonly state: 'unavailable', readonly reason: string } = { state: 'read' }
const calls: Array<{ readonly url: string, readonly method: string, readonly body: string | null }> = []
const notificationItem = (id: string, kind: NotificationItem['kind'], extra: Partial<NotificationItem> = {}): NotificationItem => ({
  notificationId: id, kind, title: `通知 ${id}`, body: '', readAt: null, createdAt: '2026-11-08T09:00:00Z', ...extra,
})
const statePayload = () => ({
  ...desktopSessionPayload(),
  matter: null,
  notifications: ledger.state === 'unavailable'
    ? { state: 'unavailable', reason: ledger.reason }
    : { state: 'read', items: records, unread: records.reduce((count, item) => count + (item.readAt === null ? 1 : 0), 0) },
})
const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = init?.method ?? 'GET'
  const body = typeof init?.body === 'string' ? init.body : null
  calls.push({ url, method, body })
  if (url === '/.sage/state') return Response.json(statePayload())
  if (url === '/.sage/settings') {
    if (init?.method === 'POST') {
      const request = JSON.parse(body ?? '{}') as { family?: string, patch?: Record<string, number | null> }
      if (settingsRefusePost) return new Response('{}', { status: 500 })
      if (request.family !== 'usage') return Response.json({ state: 'refused' }, { status: 400 })
      settingsUsage = { ...settingsUsage, ...request.patch }
      return Response.json({ state: 'saved', family: 'usage', savedAt: '2026-11-08T12:00:00Z' })
    }
    return Response.json({
      state: 'read',
      savedAt: settingsSavedAt,
      families: {
                general: GENERAL_DEFAULTS,
        shortcuts: { bindings: [] },
        usage: settingsUsage,
      },
    })
  }
  if (url === '/.sage/notifications') {
    const request = JSON.parse(body ?? '{}') as { operation?: string, notificationId?: string }
    if (request.operation === 'mark-all-read') {
      const changed = records.filter(item => item.readAt === null).length
      records = records.map(item => item.readAt === null ? { ...item, readAt: '2026-11-08T12:00:00Z' } : item)
      return Response.json({ state: 'saved', record: null, changed })
    }
    if (request.operation === 'mark-read') {
      const target = records.find(item => item.notificationId === request.notificationId)
      if (target === undefined) return Response.json({ state: 'refused', code: 'notification-not-found' })
      records = records.map(item => item.notificationId === request.notificationId ? { ...item, readAt: '2026-11-08T12:00:00Z' } : item)
      return Response.json({ state: 'saved', record: { ...target, readAt: '2026-11-08T12:00:00Z' }, changed: 1 })
    }
    return Response.json({ state: 'refused', code: 'notification-invalid' })
  }
  return ack()
}

async function mount(readState: () => Promise<DesktopRead>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const button = (container: HTMLElement, label: string) => {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(found, `button ${label}`).not.toBeNull()
  return found!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click(); await Promise.resolve() }) }
const section = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)
const rows = (container: HTMLElement) => Array.from(section(container, '通知中心')?.querySelectorAll('[data-notification-kind]') ?? [])
const openNotificationsPage = async (container: HTMLElement) => {
  if (container.querySelector('button[aria-label="通知中心"]') === null) {
    await click(button(container, '全部任务'))
  }
  await click(button(container, '通知中心'))
}
const openUsagePage = async (container: HTMLElement) => {
  await click(button(container, '账号与设置'))
  await click(button(container, '实时用量与上下文'))
  const dialog = container.querySelector<HTMLElement>('#usage-popover-dialog')
  expect(dialog, 'usage popover').not.toBeNull()
  await click(button(dialog as HTMLElement, '用量与账单'))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  records = []
  ledger = { state: 'read' }
  settingsUsage = { planRemainingPercent: null, resourcesRemainingPercent: null }
  settingsSavedAt = null
  settingsRefusePost = false
  calls.splice(0)
})
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

const item = (id: string, partition: 'action' | 'in-progress' | 'acceptance', extra: Record<string, unknown> = {}) => ({
  itemId: id, matterRef: `matter:${id}`, title: `事项 ${id}`, partition,
  triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active' as const,
  updatedAt: '2026-11-06T00:00:00Z', ...extra,
})
const LIST = {
  state: 'read' as const, code: null,
  items: [
    item('a1', 'action', { triggers: [{ kind: 'attempt-failed', ref: 'matter:a1' }] }),
    item('p1', 'in-progress'),
    item('c1', 'acceptance', { acceptanceCandidateCount: 2 }),
  ],
  counts: { action: 1, inProgress: 1, acceptance: 1 },
}
const withState = (patch: Record<string, unknown>) => () => classifyDesktopState({ ...desktopSessionPayload(), matter: null, ...patch })

describe('relative time (Q3-17)', () => {
  const now = Date.parse('2026-11-08T12:00:00Z')

  it('names the four bands and nothing else', () => {
    expect(formatRelativeTime('2026-11-08T11:59:30Z', now)).toBe('刚刚')
    expect(formatRelativeTime('2026-11-08T11:59:00Z', now)).toBe('1 分钟前')
    expect(formatRelativeTime('2026-11-08T11:01:00Z', now)).toBe('59 分钟前')
    expect(formatRelativeTime('2026-11-08T11:00:00Z', now)).toBe('1 小时前')
    expect(formatRelativeTime('2026-11-07T12:00:01Z', now)).toBe('23 小时前')
  })

  it('drops to a bare calendar date past a day — no 天前, no time of day', () => {
    expect(formatRelativeTime('2026-11-01T12:00:00Z', now)).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
  })

  it('returns null for an unparseable stamp instead of inventing 刚刚', () => {
    expect(formatRelativeTime('not-a-stamp', now)).toBeNull()
  })
})

describe('notification centre (frame 61 / R10)', () => {
  it('is reachable from the Zone 0 inline bell on primary list pages, not from the sidebar', async () => {
    const container = await mount(withState({ matterList: LIST }))
    expect(container.querySelector('nav[aria-label="主导航"]')?.textContent).not.toContain('通知中心')
    await openNotificationsPage(container)
    expect(section(container, '通知中心')).not.toBeNull()
  })

  it('counts the four filters from the same items the rows come from', async () => {
    records = [
      notificationItem('n1', 'task', { title: '构建完成', createdAt: '2026-11-08T10:00:00Z' }),
      notificationItem('n2', 'service', { title: '服务恢复', readAt: '2026-11-08T09:30:00Z', createdAt: '2026-11-08T09:30:00Z' }),
      notificationItem('n3', 'system', { title: '系统更新', createdAt: '2026-11-08T08:00:00Z' }),
    ]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    expect(button(container, '全部').textContent).toContain('3')
    expect(button(container, '未读').textContent).toContain('2')
    expect(button(container, '任务进展').textContent).toContain('1')
    expect(button(container, '服务').textContent).toContain('1')
    expect(rows(container)).toHaveLength(3)
  })

  it('filters by unread and by kind without inventing rows', async () => {
    records = [
      notificationItem('n1', 'task', { title: '构建完成', createdAt: '2026-11-08T10:00:00Z' }),
      notificationItem('n2', 'service', { title: '服务恢复', readAt: '2026-11-08T09:30:00Z', createdAt: '2026-11-08T09:30:00Z' }),
      notificationItem('n3', 'system', { title: '系统更新', createdAt: '2026-11-08T08:00:00Z' }),
    ]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    await click(button(container, '未读'))
    expect(rows(container).map(row => row.textContent)).toHaveLength(2)
    expect(section(container, '通知中心')?.textContent).not.toContain('服务恢复')
    await click(button(container, '任务进展'))
    expect(rows(container)).toHaveLength(1)
    expect(section(container, '通知中心')?.textContent).toContain('构建完成')
    await click(button(container, '服务'))
    expect(rows(container)).toHaveLength(1)
    expect(section(container, '通知中心')?.textContent).toContain('服务恢复')
  })

  it('marks one notification read only after a saved receipt, then re-reads the projection', async () => {
    records = [
      notificationItem('n1', 'task', { title: '构建完成', createdAt: '2026-11-08T10:00:00Z' }),
      notificationItem('n2', 'task', { title: '构建失败', createdAt: '2026-11-08T09:00:00Z' }),
    ]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    await click(button(container, '标记已读 构建完成'))
    const writes = calls.filter(call => call.url === '/.sage/notifications')
    expect(writes).toHaveLength(1)
    expect(JSON.parse(writes[0]?.body ?? '{}')).toEqual({ operation: 'mark-read', notificationId: 'n1' })
    expect(section(container, '通知中心')?.textContent).toContain('已标记为已读。')
    expect(button(container, '未读').textContent).toContain('1')
    expect(rows(container)[0]?.getAttribute('data-notification-read')).toBe('true')
  })

  it('keeps a row unread when the write is refused, and names the code', async () => {
    records = [notificationItem('n1', 'task', { title: '构建完成' })]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    // The route answers notification-not-found when the ledger no longer holds the id.
    const target = records[0]
    records = []
    await click(button(container, `标记已读 ${target?.title ?? ''}`))
    expect(section(container, '通知中心')?.textContent).toContain('标记已读没成功：找不到对应内容')
    expect(button(container, '未读').textContent).toContain('1')
  })

  it('marks all read from one receipt and disables the button once unread is zero', async () => {
    records = [
      notificationItem('n1', 'task', { title: '构建完成', createdAt: '2026-11-08T10:00:00Z' }),
      notificationItem('n2', 'service', { title: '服务恢复', createdAt: '2026-11-08T09:00:00Z' }),
    ]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    await click(button(container, '全部已读'))
    expect(section(container, '通知中心')?.textContent).toContain('已把 2 条提醒设为已读。')
    expect(button(container, '未读').textContent).toContain('0')
    expect(button(container, '全部已读').disabled).toBe(true)
  })

  it('reads the same stored read state after a fresh mount — nothing is cached in the view', async () => {
    records = [notificationItem('n1', 'task', { title: '构建完成' })]
    const first = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(first)
    await click(button(first, '标记已读 构建完成'))
    records = records.map(item => ({ ...item, readAt: '2026-11-08T12:00:00Z' }))
    const second = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(second)
    expect(button(second, '未读').textContent).toContain('0')
    expect(rows(second)[0]?.getAttribute('data-notification-read')).toBe('true')
  })

  it('says when notifications appear instead of showing a fake action', async () => {
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    const text = section(container, '通知中心')?.textContent ?? ''
    expect(text).toContain('还没有通知')
    expect(text).toContain('任务进展、服务状态变化和系统消息会产生通知')
    expect(section(container, '通知中心')?.querySelectorAll('button[aria-label^="标记已读"]')).toHaveLength(0)
    expect(button(container, '全部已读').disabled).toBe(true)
  })

  it('renders the named ledger reason and no counts when the store is unavailable', async () => {
    ledger = { state: 'unavailable', reason: 'notification-store-unavailable' }
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    const text = section(container, '通知中心')?.textContent ?? ''
    expect(text).toContain('通知没加载出来')
    expect(text).not.toContain('notification-store-unavailable')  // F-003: 原因码只进 data-reason，不进正文
    expect(container.querySelector('[data-reason="notification-store-unavailable"]')).not.toBeNull()
    expect(text).toContain('请重试')
    expect(button(container, '全部').textContent).toBe('全部')
    expect(button(container, '未读').textContent).toBe('未读')
  })

  it('routes the pending-actions line to the inbox from the real matter count', async () => {
    records = [notificationItem('n1', 'task', { title: '构建完成' })]
    const container = await mount(withState({ matterList: LIST }))
    await openNotificationsPage(container)
    const center = section(container, '通知中心')!
    expect(center.classList.contains('notifications-page')).toBe(true)
    expect(center.querySelector('.sg-page-header')).not.toBeNull()
    expect(center.querySelector('button[aria-label="返回任务输入"]')).toBeNull()
    expect(center.textContent).toContain('另有 1 项待处理事项。')
    await click(button(container, '前往收件页'))
    expect(section(container, '收件')).not.toBeNull()
  })
})

describe('usage and billing (frames 62-66)', () => {
  it('renders real quota numbers when the read succeeds', async () => {
    const container = await mount(withState({
      usage: { state: 'read', plan: { remaining: 375, total: 500 }, resources: { remaining: 12, total: 20 }, readAt: '2026-11-06T10:00:00Z' },
    }))
    await openUsagePage(container)
    const text = section(container, '用量与账单')?.textContent ?? ''
    expect(text).toContain('375')
    expect(text).toContain('500')
    expect(text).toContain('2026-11-06T10:00:00Z')
  })

  it('carries the unavailable reason rather than drawing an empty budget', async () => {
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)
    const text = section(container, '用量与账单')?.textContent ?? ''
    expect(text).toContain('线上额度暂未接入')
    expect(text).not.toContain('usage-provider-unavailable')  // F-003
    expect(container.querySelector('[data-reason="usage-provider-unavailable"]')).not.toBeNull()
    expect(text).not.toContain('0%')
  })

  it('distinguishes never-read from unavailable', async () => {
    const container = await mount(withState({ usage: undefined }))
    await openUsagePage(container)
    const text = section(container, '用量与账单')?.textContent ?? ''
    expect(container.querySelector('[data-feature-gate-id="billing.cloud-quota"]')).not.toBeNull()
    expect(text).toContain('当前版本尚未连接云端商业账户服务')
    expect(text).not.toContain('线上额度暂未接入')
  })

  it('shows the tokens this turn actually consumed, from the same projection as the chip', async () => {
    const container = await mount(withState({
      usageTokens: { state: 'read', pressureTokens: 6335, contextWindow: 1000000, readAt: '2026-11-06T10:00:00Z' },
    }))
    await openUsagePage(container)
    const text = section(container, '本轮对话用量')?.textContent ?? ''
    expect(text).toContain('6335')
    expect(text).toContain('1000000')
  })

  it('never lets a token count read as a quota', async () => {
    const container = await mount(withState({
      usageTokens: { state: 'read', pressureTokens: 6335, contextWindow: 1000000, readAt: '2026-11-06T10:00:00Z' },
    }))
    await openUsagePage(container)
    const text = section(container, '本轮对话用量')?.textContent ?? ''
    expect(text).toContain('不计入套餐扣费')
    // A consumption figure rendered as a percentage of quota is the exact misreading to prevent.
    expect(text).not.toContain('%')
  })

  it('carries the token read failure reason instead of zero tokens', async () => {
    const container = await mount(withState({ usageTokens: { state: 'unavailable', reason: 'context-usage-unavailable' } }))
    await openUsagePage(container)
    const text = section(container, '本轮对话用量')?.textContent ?? ''
    expect(text).not.toContain('context-usage-unavailable')  // F-003
    expect(container.querySelector('[data-reason="context-usage-unavailable"]')).not.toBeNull()
    expect(text).toContain('本轮用量没加载出来')
    expect(text).not.toContain('0 tokens')
  })

  it('renders a one-sided null as not-provided rather than zero', async () => {
    const container = await mount(withState({
      usageTokens: { state: 'read', pressureTokens: 6335, contextWindow: null, readAt: '2026-11-06T10:00:00Z' },
    }))
    await openUsagePage(container)
    const text = section(container, '本轮对话用量')?.textContent ?? ''
    expect(text).toContain('6335')
    expect(text).not.toContain('上下文窗口')
  })

  it('distinguishes a never-read token slot from an unavailable one', async () => {
    const container = await mount(withState({ usageTokens: undefined }))
    await openUsagePage(container)
    const text = section(container, '本轮对话用量')?.textContent ?? ''
    expect(text).toContain('还没加载到本轮用量')
    expect(text).not.toContain('context-usage-unavailable')
  })

  it('states that third-party billing has no endpoint instead of showing placeholder money', async () => {
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)
    // Q-L1/Q-L2 + SUI-09: local estimates ride /.sage/billing; vendor invoices and per-task tables
    // collapse into UsageCompactStatus with no placeholder money or empty 4-column table.
    const usagePage = section(container, '用量与账单')!
    const text = usagePage.textContent ?? ''
    expect(text).toContain('账号服务接入后开启')
    expect(text).toContain('本地用量预估')
    expect(usagePage.querySelector('.usage-compact-status')).not.toBeNull()
    expect(usagePage.querySelector('section[aria-label="本期消耗明细"]')).toBeNull()
    expect(text).not.toMatch(/¥|CNY|USD|\$\d/)
    expect(section(container, '用量与账单')?.querySelector('.sg-page-header')).not.toBeNull()
    expect(section(container, '用量与账单')?.querySelector('button[aria-label="返回首页"]')).toBeNull()
  })
})

/**
 * ADR-0446 / ADR-0444: the alert thresholds are editable on the usage page and survive a reload.
 *
 * Owner: the page driven through `DesktopPage` against a stubbed `/.sage/settings` route, the same
 * boundary the quota assertions above use. Three credible regressions, one case each:
 *  - the save port not wired (control renders, nothing persists) -> "persists" fails;
 *  - `null` rendered as 0 -> "no alert set" fails on 未设置;
 *  - a refused save showing the typed number -> "keeps the stored value" fails.
 */
describe('usage thresholds (ADR-0446)', () => {
  const thresholdField = (container: HTMLElement, label: string): HTMLElement => {
    const found = container.querySelector<HTMLElement>(`[role="spinbutton"][aria-label="${label}"]`)
    expect(found, `threshold field ${label}`).not.toBeNull()
    return found!
  }
  const typeThreshold = async (container: HTMLElement, label: string, value: string): Promise<void> => {
    const field = thresholdField(container, label)
    await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}（可输入算式）"]`)
    expect(input, `threshold editor ${label}`).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    await act(async () => { input!.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await Promise.resolve() })
  }

  it('shows 未设置 — not 0 — when no alert has been saved', async () => {
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)
    const field = thresholdField(container, '套餐额度告警阈值')
    expect(field.getAttribute('aria-valuetext')).toBe('未设置')
    // The `null` vs `0` distinction is the whole contract: no aria-valuenow means "not set".
    expect(field.getAttribute('aria-valuenow')).toBeNull()
  })

  it('persists a typed threshold and reads it back from the route', async () => {
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)
    await typeThreshold(container, '套餐额度告警阈值', '25')

    // The write reached the route as the usage family's closed patch.
    const posted = calls.filter(call => call.url === '/.sage/settings' && call.method === 'POST')
    expect(posted).toHaveLength(1)
    expect(JSON.parse(posted[0]!.body ?? '{}')).toEqual({ family: 'usage', patch: { planRemainingPercent: 25 } })
    // And the page shows the value it read back, not a window-local echo.
    expect(thresholdField(container, '套餐额度告警阈值').getAttribute('aria-valuetext')).toBe('25 %')
  })

  it('keeps the stored value when the save is refused', async () => {
    settingsUsage = { planRemainingPercent: 40, resourcesRemainingPercent: null }
    settingsSavedAt = '2026-11-08T11:00:00Z'
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)
    expect(thresholdField(container, '套餐额度告警阈值').getAttribute('aria-valuetext')).toBe('40 %')

    settingsRefusePost = true
    await typeThreshold(container, '套餐额度告警阈值', '5')

    // A refused write must not leave 5 on screen: the authoritative read still says 40.
    expect(thresholdField(container, '套餐额度告警阈值').getAttribute('aria-valuetext')).toBe('40 %')
  })
})

/**
 * ADR-0447: the threshold actually drives a visible prompt.
 *
 * Owner: the usage page through `DesktopPage`, against the stubbed settings route. Before this,
 * the page's own copy promised a prompt that no code produced. The four cases below are the four
 * answers, and each would be wrong in a way a user would believe:
 *  - a crossing quota shows the sentence with its numbers;
 *  - a quota above the line shows the "checked, nothing crossed" answer;
 *  - an unreadable reading says so instead of implying the quota is fine;
 *  - no threshold shows "no line set" instead of "no alert".
 */
describe('usage alert verdict (ADR-0447)', () => {
  const alertRegion = (container: HTMLElement) => container.querySelector('[aria-label="额度告警"]')
  const thresholdCard = (container: HTMLElement) => container.querySelector('section[aria-label="额度告警阈值"]')

  it('names the quota, the reading and the line when the remaining share crosses it', async () => {
    settingsUsage = { planRemainingPercent: 25, resourcesRemainingPercent: null }
    const container = await mount(withState({
      usage: { state: 'read', plan: { remaining: 10, total: 100 }, resources: { remaining: 90, total: 100 }, readAt: '2026-11-09T00:00:00Z' },
    }))
    await openUsagePage(container)

    const region = alertRegion(container)
    expect(region, 'alert region').not.toBeNull()
    expect(region!.textContent).toBe('套餐额度剩余 10%，已达到你设置的 25% 告警线。')
  })

  it('says the check ran and nothing crossed when the quota is above the line', async () => {
    settingsUsage = { planRemainingPercent: 5, resourcesRemainingPercent: null }
    const container = await mount(withState({
      usage: { state: 'read', plan: { remaining: 90, total: 100 }, resources: { remaining: 90, total: 100 }, readAt: '2026-11-09T00:00:00Z' },
    }))
    await openUsagePage(container)
    expect(alertRegion(container)).toBeNull()
    expect(thresholdCard(container)?.textContent).toContain('当前剩余比例高于告警线，没有告警')
  })

  it('refuses to call an unreadable reading safe', async () => {
    settingsUsage = { planRemainingPercent: 25, resourcesRemainingPercent: null }
    const container = await mount(withState({ usage: { state: 'unavailable', reason: 'usage-provider-unavailable' } }))
    await openUsagePage(container)

    expect(alertRegion(container)).toBeNull()
    const text = thresholdCard(container)?.textContent ?? ''
    expect(text).toContain('告警线已设置，但用量暂时读不出来')
    expect(text).not.toContain('usage-provider-unavailable')  // F-003: 原因码不进正文
    expect(text).not.toContain('没有告警')
  })

  it('distinguishes "no line set" from "no alert"', async () => {
    settingsUsage = { planRemainingPercent: null, resourcesRemainingPercent: null }
    const container = await mount(withState({
      usage: { state: 'read', plan: { remaining: 1, total: 100 }, resources: { remaining: 1, total: 100 }, readAt: '2026-11-09T00:00:00Z' },
    }))
    await openUsagePage(container)
    const text = thresholdCard(container)?.textContent ?? ''
    expect(text).toContain('还没有设置告警线，因此不会提示')
    expect(text).not.toContain('没有告警')
  })

  it('updates the verdict from the value it read back after a save', async () => {
    // The whole point of the wiring: the alert is not a separate fact, it follows the saved line.
    const container = await mount(withState({
      usage: { state: 'read', plan: { remaining: 10, total: 100 }, resources: { remaining: 90, total: 100 }, readAt: '2026-11-09T00:00:00Z' },
    }))
    await openUsagePage(container)
    expect(alertRegion(container)).toBeNull()

    const field = container.querySelector<HTMLElement>('[role="spinbutton"][aria-label="套餐额度告警阈值"]')!
    await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    const input = container.querySelector<HTMLInputElement>('input[aria-label="套餐额度告警阈值（可输入算式）"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '25')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await Promise.resolve() })

    expect(alertRegion(container)?.textContent).toBe('套餐额度剩余 10%，已达到你设置的 25% 告警线。')
  })
})
