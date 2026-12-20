/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AutomationForm } from '../../src/product/app/desktop/automation/automation-form.js'
import { McpFormV2, type McpFormV2Draft } from '../../src/product/app/desktop/extensions/mcp-form-v2.js'
import { InboxChannelsSection } from '../../src/product/app/desktop/inbox/inbox-channels-section.js'
import { InboxMessagesSection } from '../../src/product/app/desktop/inbox/inbox-messages-section.js'
import { InboxWakeFunnelCard } from '../../src/product/app/desktop/inbox/inbox-triage-and-funnel.js'
import { SessionCompanionBrowserPanel } from '../../src/product/app/desktop/session/session-companion-browser.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function setValue(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLSelectElement
    ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('Wave C2 UI closure (BC-11, BC-13, BC-14, BC-15)', () => {
  it('BC-11: SessionCompanionBrowserPanel renders WebContentsView slot and extracts fenced markdown excerpt', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
      if (body.action === 'companion-navigate') {
        return Response.json({ state: 'ready', url: 'https://sellercentral.amazon.com/', title: 'Seller Central' })
      }
      if (body.action === 'companion-extract') {
        return Response.json({
          state: 'extracted',
          url: 'https://sellercentral.amazon.com/',
          title: 'Seller Central',
          markdown: 'BuyBox price €29.90',
          excerpt: '<untrusted_reference source="companion-browser" url="https://sellercentral.amazon.com/">\nBuyBox price €29.90\n</untrusted_reference>',
        })
      }
      return Response.json({ state: 'closed' })
    })
    vi.stubGlobal('fetch', fetchMock)

    const inserted: string[] = []
    const root = await mount(createElement(SessionCompanionBrowserPanel, { onInsertExcerpt: (txt) => inserted.push(txt) }))
    expect(root.querySelector('iframe')).toBeNull()
    expect(root.querySelector('[data-companion-slot="true"]')).not.toBeNull()

    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="在伴随浏览器打开"]')!.click() })
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="提取网页正文到输入框"]')!.click() })
    expect(inserted[0]).toContain('<untrusted_reference source="companion-browser"')
    expect(inserted[0]).toContain('€29.90')
  })

  it('BC-13: InboxChannelsSection selects Feishu WebSocket, InboxWakeFunnelCard persists wake tier, and InboxMessagesSection sends confirmed Feishu reply', async () => {
    const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      calls.push({ url, method, ...(body === undefined ? {} : { body }) })
      if (url === '/.sage/settings' && method === 'GET') {
        return Response.json({ state: 'read', savedAt: '2026-12-07T08:00:00.000Z', families: { notifications: { inboxWakeTier: 'proactive' } } })
      }
      if (url === '/.sage/settings' && method === 'POST') {
        return Response.json({ state: 'saved', family: 'notifications', savedAt: '2026-12-07T08:01:00.000Z' })
      }
      if (url === '/.sage/credentials') {
        return Response.json({ state: 'read', entries: [{ name: body?.name, configured: true, source: 'file', writable: true }] })
      }
      if (url === '/.sage/inbox/channels' && method === 'GET') {
        return Response.json({ state: 'read', channels: [], capturedAt: '2026-12-07T08:00:00.000Z' })
      }
      if (url === '/.sage/inbox/messages' && method === 'GET') {
        return Response.json({
          state: 'read',
          messages: [{
            messageId: 'MSG-AAAABBBB',
            channelId: 'INB-11111111',
            channelType: 'feishu',
            externalId: 'om_99',
            senderName: '王芳',
            text: '请回复确认发货时间',
            receivedAt: '2026-12-07T08:00:00.000Z',
            readAt: null,
            matterRef: null,
            assignee: null,
            delegatedFrom: null,
            handoverNote: null,
            createdAt: '2026-12-07T08:00:00.000Z',
          }],
          capturedAt: '2026-12-07T08:00:00.000Z',
        })
      }
      return Response.json({ state: 'saved', entity: 'message', id: 'MSG-AAAABBBB', deduplicated: false, savedAt: '2026-12-07T08:02:00.000Z' })
    }))

    // 1. InboxWakeFunnelCard reads 'proactive' from settings and persists 'digest'
    const funnelDom = await mount(createElement(InboxWakeFunnelCard, { channels: [], messages: [] }))
    expect(funnelDom.textContent).toContain('准备草案')
    const digestBtn = Array.from(funnelDom.querySelectorAll('button')).find((b) => b.textContent === '仅汇总')!
    await act(async () => { digestBtn.click() })
    expect(calls.some((c) => c.url === '/.sage/settings' && c.method === 'POST')).toBe(true)

    // 2. InboxChannelsSection supports Feishu WebSocket creation without chatId
    const chDom = await mount(createElement(InboxChannelsSection))
    await act(async () => { chDom.querySelector<HTMLButtonElement>('button[aria-label="添加消息渠道"]')!.click() })
    await act(async () => {
      setValue(chDom.querySelector<HTMLSelectElement>('select[aria-label="接入方式"]')!, 'platform')
    })
    await act(async () => {
      setValue(chDom.querySelector<HTMLSelectElement>('select[aria-label="飞书接收方式"]')!, 'websocket')
      setValue(chDom.querySelector<HTMLInputElement>('input[aria-label="渠道名称"]')!, '飞书长连接')
    })
    await act(async () => { chDom.querySelector<HTMLButtonElement>('button[aria-label="保存新渠道"]')!.click() })
    const createCall = calls.find((c) => c.url === '/.sage/inbox/channels' && c.method === 'POST')
    expect(createCall?.body).toMatchObject({ action: 'channel-create', wakePolicy: { mode: 'websocket', intervalSec: 300 } })

    // 3. InboxMessagesSection sends human-confirmed Feishu reply
    const msgDom = await mount(createElement(InboxMessagesSection, { matters: [], channels: [] }))
    await act(async () => { msgDom.querySelector<HTMLButtonElement>('button[aria-label="回复 王芳"]')!.click() })
    await act(async () => {
      setValue(msgDom.querySelector<HTMLInputElement>('input[aria-label="飞书回复内容"]')!, '明天上午十点安排发货')
    })
    await act(async () => { msgDom.querySelector<HTMLButtonElement>('button[aria-label="确认发送到飞书 王芳"]')!.click() })
    const replyCall = calls.find((c) => c.url === '/.sage/inbox/messages' && c.method === 'POST' && c.body?.action === 'message-reply')
    expect(replyCall?.body).toEqual({
      action: 'message-reply',
      messageId: 'MSG-AAAABBBB',
      text: '明天上午十点安排发货',
      confirmed: true,
    })
  })

  it('BC-14: McpFormV2 authorizes OAuth 2.1 PKCE and binds redacted Authorization header credentialRef', async () => {
    const onOAuthAuthorize = vi.fn(async () => ({
      kind: 'oauth-authorized' as const,
      serverName: 'github',
      credentialRef: 'MCP_OAUTH_GITHUB_ACCESS',
      resource: 'https://api.githubcopilot.com/mcp/',
      expiresAt: null,
    }))
    const onSave = vi.fn(async (_draft: McpFormV2Draft) => ({ ok: true, restartRequired: false }))
    const root = await mount(createElement(McpFormV2, {
      onClose: vi.fn(),
      onProbe: vi.fn(async () => ({ ok: true, durationMs: 1 })),
      onSave,
      onOAuthAuthorize,
    }))

    await act(async () => {
      setValue(root.querySelector<HTMLInputElement>('input[placeholder="例如：kb-agent-qa"]')!, 'github')
      setValue(root.querySelector<HTMLSelectElement>('select.sg-select')!, 'streamable-http')
    })
    await act(async () => {
      setValue(root.querySelector<HTMLInputElement>('input[placeholder="https://example.com/kb/connect"]')!, 'https://api.githubcopilot.com/mcp/')
    })
    const oauthBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'OAuth 2.1 授权')!
    await act(async () => { oauthBtn.click() })
    expect(onOAuthAuthorize).toHaveBeenCalledWith({ serverName: 'github', url: 'https://api.githubcopilot.com/mcp/' })
    expect(root.textContent).toContain('MCP_OAUTH_GITHUB_ACCESS')

    const saveBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '保存连接器')!
    await act(async () => { saveBtn.click() })
    expect(onSave.mock.calls[0]?.[0].headers.some((h) => h.name === 'Authorization' && h.credentialRef === 'MCP_OAUTH_GITHUB_ACCESS')).toBe(true)
  })

  it('BC-15: AutomationForm configures Cron expression and misfirePolicy run-once without requiring an active matter', async () => {
    const requests: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { operation?: string; definition?: Record<string, unknown> }
      requests.push(parsed)
      return Response.json({
        state: 'saved',
        definition: {
          definitionId: 'auto-cron-1',
          ...(parsed.definition ?? {}),
          nextRunAt: '2026-12-08T09:00:00.000Z',
        },
      })
    }))

    const onSaved = vi.fn()
    const root = await mount(createElement(AutomationForm, {
      onClose: vi.fn(),
      playbooks: [{ playbookRef: 'pb-1', name: '早报巡检' }],
      onSaved,
    }))

    await act(async () => {
      setValue(root.querySelector<HTMLInputElement>('input[aria-label="自动化名称"]')!, '工作日 Cron 巡检')
      setValue(root.querySelector<HTMLSelectElement>('select[aria-label="选择协作流程"]')!, 'pb-1')
      const cronBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === 'Cron 表达式')!
      cronBtn.click()
    })
    await act(async () => {
      setValue(root.querySelector<HTMLInputElement>('input[aria-label="Cron 表达式"]')!, '30 9 * * 1-5')
      setValue(root.querySelector<HTMLSelectElement>('select[aria-label="漏跑策略"]')!, 'run-once')
    })
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="保存自动化"]')!.click() })
    expect(requests[0]).toEqual({
      operation: 'save',
      definition: {
        name: '工作日 Cron 巡检',
        schedule: { kind: 'cron', expression: '30 9 * * 1-5' },
        playbookRef: 'pb-1',
        enabled: true,
        misfirePolicy: 'run-once',
      },
    })
  })
})
