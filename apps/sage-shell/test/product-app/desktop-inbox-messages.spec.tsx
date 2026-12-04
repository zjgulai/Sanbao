/** @vitest-environment jsdom */
/** S047–S053: the inbox message section over `/.sage/inbox/messages` — real ledger
 *  cards (sender/channel/unread/text/triage badges), the read/link/annotate/remove
 *  writes that re-read the route, and the armed two-step remove. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InboxMessagesSection } from '../../src/product/app/desktop/inbox/inbox-messages-section.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const MESSAGES = [
  {
    messageId: 'MSG-AAAABBBB', channelId: 'INB-AAAAAAAA', channelType: 'feishu', externalId: 'om-1',
    senderName: '王芳', text: '华东渠道这周退货率涨了，需要复盘',
    receivedAt: '2026-11-19T08:00:00.000Z', readAt: null, matterRef: null,
    assignee: null, delegatedFrom: null, handoverNote: null,
    createdAt: '2026-11-19T08:00:01.000Z',
  },
  {
    messageId: 'MSG-CCCCDDDD', channelId: 'INB-BBBBBBBB', channelType: 'wecom', externalId: 'wm-2',
    senderName: '李雷', text: '补货单已经确认，请跟进',
    receivedAt: '2026-11-18T09:30:00.000Z', readAt: '2026-11-18T10:00:00.000Z', matterRef: 'matter:restock-q4',
    assignee: '王芳', delegatedFrom: '张三', handoverNote: '出差移交',
    createdAt: '2026-11-18T09:30:01.000Z',
  },
] as const

const MATTERS = [{ matterRef: 'matter:restock-q4', title: '华东渠道 Q4 补货复盘' }] as const

function stubFetch(messages: readonly unknown[] = MESSAGES) {
  const calls: Array<{ method: string, url: string, body?: unknown }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined
    calls.push({ method, url, body })
    if (method === 'GET') {
      return new Response(JSON.stringify({ state: 'read', messages, capturedAt: '2026-11-20T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ state: 'saved', entity: 'message', id: 'MSG-AAAABBBB', savedAt: '2026-11-20T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

async function mountSection(matters: readonly { matterRef: string, title: string }[] = MATTERS) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(InboxMessagesSection, { matters }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  await act(async () => {})
  await act(async () => {})
  return container
}

function button(scope: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

function posts(calls: Array<{ method: string, body?: unknown }>) {
  return calls.filter((call) => call.method === 'POST').map((call) => call.body)
}

describe('inbox messages section (S047–S053)', () => {
  it('renders ledger cards newest-first with sender, channel, unread mark and triage badges', async () => {
    stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    expect(region).not.toBeNull()
    const cards = Array.from(region.querySelectorAll('.inbox-message-card'))
    // receivedAt 2026-11-19 > 2026-11-18 → 王芳's unread card renders first.
    expect(cards[0]?.getAttribute('data-message-id')).toBe('MSG-AAAABBBB')
    expect(cards[0]?.getAttribute('data-unread')).toBe('true')
    expect(cards[1]?.getAttribute('data-unread')).toBe('false')
    expect(region.textContent).toContain('王芳')
    expect(region.textContent).toContain('李雷')
    expect(region.textContent).toContain('飞书')
    expect(region.textContent).toContain('企业微信')
    expect(region.textContent).toContain('华东渠道这周退货率涨了，需要复盘')
    expect(region.textContent).toContain('未关联事项')
    expect(region.textContent).toContain('事项：华东渠道 Q4 补货复盘')
    expect(region.textContent).toContain('指派给 王芳')
    expect(region.textContent).toContain('交接自 张三')
    // Unread count rides the section header, not a second badge source.
    expect(region.querySelector('h2')?.textContent).toContain('1')
  })

  it('标为已读 posts message-read for the unread record and re-reads', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    const readsBefore = calls.filter((call) => call.method === 'GET').length
    act(() => { button(region, '标为已读 王芳').click() })
    await act(async () => {})
    expect(posts(calls)).toContainEqual({ action: 'message-read', messageId: 'MSG-AAAABBBB' })
    expect(calls.filter((call) => call.method === 'GET').length).toBeGreaterThan(readsBefore)
  })

  it('关联事项 select posts message-update with the chosen matterRef', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    const select = region.querySelector<HTMLSelectElement>('select[aria-label="关联事项 王芳"]')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!
    act(() => {
      setter.call(select, 'matter:restock-q4')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {})
    expect(posts(calls)).toContainEqual({ action: 'message-update', messageId: 'MSG-AAAABBBB', matterRef: 'matter:restock-q4' })
  })

  it('选择未关联 posts matterRef null — explicit clear, not a missing key', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    const select = region.querySelector<HTMLSelectElement>('select[aria-label="关联事项 李雷"]')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!
    act(() => {
      setter.call(select, '')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => {})
    expect(posts(calls)).toContainEqual({ action: 'message-update', messageId: 'MSG-CCCCDDDD', matterRef: null })
  })

  it('标注 opens the annotation form and 保存标注 posts the full patch triple', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    act(() => { button(region, '标注 王芳').click() })
    await act(async () => {})
    const form = region.querySelector('[aria-label="标注 王芳 的消息"]') as HTMLElement
    expect(form).not.toBeNull()
    const assignee = form.querySelector<HTMLInputElement>('input[aria-label="指派给"]')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(assignee, '陈静')
      assignee.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { button(form, '保存标注 王芳').click() })
    await act(async () => {})
    // Empty fields serialize as explicit null (clear), never as absent keys.
    expect(posts(calls)).toContainEqual({
      action: 'message-update', messageId: 'MSG-AAAABBBB',
      assignee: '陈静', delegatedFrom: null, handoverNote: null,
    })
  })

  it('移除 is a two-step armed confirm — the first click writes nothing', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    act(() => { button(region, '移除 王芳 的消息').click() })
    await act(async () => {})
    expect(posts(calls)).toHaveLength(0)
    expect(region.textContent).toContain('确定移除这条消息？')
    act(() => { button(region, '确认移除 王芳 的消息').click() })
    await act(async () => {})
    expect(posts(calls)).toContainEqual({ action: 'message-remove', messageId: 'MSG-AAAABBBB' })
  })

  it('取消 disarms the remove confirm without writing', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    act(() => { button(region, '移除 李雷 的消息').click() })
    await act(async () => {})
    act(() => { button(region, '取消移除 李雷 的消息').click() })
    await act(async () => {})
    expect(posts(calls)).toHaveLength(0)
    expect(region.textContent).not.toContain('确定移除这条消息？')
  })

  it('a rejected write surfaces the server message and does not re-read as success', async () => {
    const calls: Array<{ method: string, body?: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      calls.push({ method, url: '', body: undefined })
      if (method === 'GET') {
        return new Response(JSON.stringify({ state: 'read', messages: MESSAGES, capturedAt: '2026-11-20T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({ state: 'rejected', code: 'message-not-found', message: '收件消息不存在。' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    const readsAfterMount = calls.filter((call) => call.method === 'GET').length
    act(() => { button(region, '标为已读 王芳').click() })
    await act(async () => {})
    expect(region.textContent).toContain('收件消息不存在。')
    // A rejected write must not trigger the success re-read.
    expect(calls.filter((call) => call.method === 'GET').length).toBe(readsAfterMount)
  })

  it('shows the honest unavailable face when the route denies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'inbox-messages-unavailable' }), { status: 200 })))
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    expect(region.textContent).toContain('收件消息暂时读不出来')
    expect(region.textContent).not.toContain('inbox-messages-unavailable')
    expect(region.querySelector('[data-reason="inbox-messages-unavailable"]')).not.toBeNull()
    expect(region.textContent).not.toContain('收件消息列表')
  })

  it('shows the honest empty state when the ledger is empty', async () => {
    stubFetch([])
    const container = await mountSection()
    const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
    expect(region.textContent).toContain('还没有收件消息')
    expect(region.textContent).toContain('消息渠道')
  })

  it('re-reads on the poll cadence so poller arrivals surface without a remount', async () => {
    vi.useFakeTimers()
    try {
      let arrived = false
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method === 'GET') {
          const messages = arrived ? [...MESSAGES] : []
          return new Response(JSON.stringify({ state: 'read', messages, capturedAt: '2026-11-20T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        return new Response(JSON.stringify({ state: 'saved', entity: 'message', id: 'MSG-AAAABBBB', savedAt: '2026-11-20T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
      }))
      const container = await mountSection([])
      const region = container.querySelector('[aria-label="收件消息"]') as HTMLElement
      expect(region.textContent).toContain('还没有收件消息')
      arrived = true
      await act(async () => { vi.advanceTimersByTime(15_000) })
      await act(async () => {})
      expect(region.textContent).toContain('王芳')
      expect(region.textContent).toContain('华东渠道这周退货率涨了')
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes real active channels to InboxWakeFunnelCard instead of hardcoded 0 (E2E-07)', async () => {
    stubFetch()
    const channels = [
      {
        channelId: 'INB-11111111', type: 'feishu' as const, source: 'file' as const, name: '飞书1',
        chatId: null, credentialsRef: null, wakePolicy: { mode: 'poll' as const, intervalSec: 300 },
        deliveryMode: 'realtime' as const, status: 'active' as const, lastPollAt: null, lastError: null,
        dropDirectory: '/tmp/a', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        channelId: 'INB-22222222', type: 'wecom' as const, source: 'platform' as const, name: '企微2',
        chatId: null, credentialsRef: 'WECOM_APP_CREDENTIAL', wakePolicy: { mode: 'webhook' as const, intervalSec: 300 },
        deliveryMode: 'realtime' as const, status: 'active' as const, lastPollAt: null, lastError: null,
        dropDirectory: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        channelId: 'INB-33333333', type: 'feishu' as const, source: 'file' as const, name: '已暂停',
        chatId: null, credentialsRef: null, wakePolicy: { mode: 'poll' as const, intervalSec: 300 },
        deliveryMode: 'silent' as const, status: 'paused' as const, lastPollAt: null, lastError: null,
        dropDirectory: '/tmp/c', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(InboxMessagesSection, { matters: MATTERS, channels })) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
    await act(async () => {})
    await act(async () => {})
    expect(container.querySelector('[aria-label="收件四级唤醒漏斗"]')?.textContent).toContain('已启用 2 个渠道')
  })

  it('一键转为新任务 creates a guarded draft, persists linkedDraftId, and navigates cleanly on前往新任务 (E2E-07)', async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined
      calls.push({ url, method, body })
      if (url === '/.sage/draft/create') {
        return Response.json({ state: 'created', draft: { draftId: 'draft:inbox-42' } })
      }
      if (url === '/.sage/inbox/channels') {
        return Response.json({ state: 'read', channels: [], capturedAt: '2026-12-02T00:00:00.000Z' })
      }
      if (method === 'GET') {
        return Response.json({ state: 'read', messages: MESSAGES, capturedAt: '2026-12-02T00:00:00.000Z' })
      }
      return Response.json({ state: 'saved', entity: 'message', id: 'MSG-AAAABBBB', deduplicated: false, savedAt: '2026-12-02T00:00:00.000Z' })
    }))
    const onNavigate = vi.fn()
    const onCloseDrawer = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(InboxMessagesSection, { matters: MATTERS, onNavigate, onCloseDrawer })) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
    await act(async () => {})
    await act(async () => {})

    act(() => { button(container, '转为新任务 王芳').click() })
    await act(async () => {})
    await act(async () => {})
    const draftCall = calls.find((call) => call.url === '/.sage/draft/create')
    expect(draftCall?.body).toMatchObject({
      deliverable: '收件消息处置任务',
    })
    expect(String((draftCall?.body as Record<string, unknown>).goal)).toContain('[来自收件箱: 飞书/王芳]')
    expect(calls.filter((call) => call.url === '/.sage/inbox/messages' && call.method === 'POST').map((c) => c.body)).toContainEqual({
      action: 'message-update',
      messageId: 'MSG-AAAABBBB',
      linkedDraftId: 'draft:inbox-42',
    })
    expect(container.textContent).toContain('已转为新任务草稿 draft:inbox-42（确认后才开工）')

    act(() => { button(container, '前往新任务 王芳').click() })
    expect(onCloseDrawer).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith('新任务')
  })
})
