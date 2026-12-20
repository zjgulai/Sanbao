/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { InboxMessagesSection } from '../../src/product/app/desktop/inbox/inbox-messages-section.js'
import { NotificationCenterPage } from '../../src/product/app/desktop/inbox/notification-center-page.js'
import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { EnterprisePane } from '../../src/product/app/desktop/settings/enterprise-pane.js'
import type { ModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { SettingsSandboxCompanionsSection } from '../../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { NotificationsPane } from '../../src/product/app/desktop/settings/settings-notifications-pane.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { UsageCompactStatus } from '../../src/product/app/desktop/settings/usage-compact-status.js'
import { ExtensionsPage } from '../../src/product/app/desktop/page.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

const inertModelRoutes: ModelRoutesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, testingKey: null, testResult: null }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
  testConnection: async () => ({ ok: false, latencyMs: null, message: 'unavailable' }),
  deleteRoute: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

describe('E2E-11 UI: QR SVG, LAN opt-in, notification dedup, FeatureGateNotice & Bucket E cleanup', () => {
  it('renders real QR SVG + LAN checkbox + pairingUrl on SettingsSandboxCompanionsSection', async () => {
    const requests: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      requests.push(body)
      if (body.mobilePairingAction === 'mint') {
        return Response.json({
          state: 'saved',
          baseId: 'PAIR:654321',
          savedAt: '2026-12-02T11:50:00.000Z',
          pairing: {
            url: 'http://192.168.50.88:43210',
            expiresAt: '2026-12-02T12:00:00.000Z',
            lanEnabled: true,
          },
        })
      }
      return Response.json({ state: 'saved', baseId: 'runtime-capabilities', savedAt: '2026-12-02T11:50:00.000Z' })
    }))

    const root = await mount(createElement(SettingsSandboxCompanionsSection, {}))
    const lanToggle = root.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="允许局域网手机访问"]')!
    expect(lanToggle).not.toBeNull()
    expect(lanToggle.getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      lanToggle.click()
      await Promise.resolve()
    })
    expect(requests.some((r) => r.mobilePairingAllowLan === true)).toBe(true)

    const mintBtn = root.querySelector<HTMLButtonElement>('button[aria-label="生成手机配对码"]')!
    await act(async () => {
      mintBtn.click()
      await Promise.resolve()
    })

    const qrSvg = root.querySelector('svg[aria-label="手机审批配对二维码 654321"]')
    expect(qrSvg).not.toBeNull()
    expect(qrSvg?.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+,\d+h1v1h-1z/u)
    expect(root.textContent).toContain('http://192.168.50.88:43210')
    expect(root.textContent).toContain('局域网可达')
  })

  it('skips duplicate /.sage/state fetch when NotificationCenterPage receives notifications prop', async () => {
    const fetches: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      fetches.push(String(input))
      return Response.json({ state: 'unavailable' })
    }))

    const root = await mount(createElement(NotificationCenterPage, {
      notifications: {
        state: 'read',
        unread: 1,
        items: [
          {
            notificationId: 'n-prop-1',
            kind: 'task',
            title: '从父级注入的提醒',
            body: '不应重复请求 state',
            readAt: null,
            createdAt: '2026-12-02T11:00:00.000Z',
          },
        ],
      },
      navigate: vi.fn(),
    }))

    expect(fetches.filter((u) => u === '/.sage/state')).toHaveLength(0)
    expect(root.textContent).toContain('从父级注入的提醒')
  })

  it('wires FeatureGateNotice across settings/usage and removes zombie 智能体 tab + hidden card + security comingSoon', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', experts: [] })))

    const settingsRoot = await mount(createElement(DesktopSettingsView, {}))
    expect(settingsRoot.querySelector('[data-feature-gate-id="i18n.english-pack"]')?.getAttribute('data-feature-gate-state')).toBe('deferred')
    expect(settingsRoot.querySelector('#device-preferences-language')).not.toBeNull()
    await act(async () => { settingsRoot.querySelector<HTMLButtonElement>('button[aria-label="设置项 个人资料"]')!.click() })
    expect(settingsRoot.querySelector('[data-feature-gate-id="billing.cloud-quota"]')).not.toBeNull()
    await act(async () => { settingsRoot.querySelector<HTMLButtonElement>('button[aria-label="设置项 关于 Sage"]')!.click() })
    expect(settingsRoot.querySelector('[data-feature-gate-id="app.auto-updater"]')).toBeNull()
    expect(settingsRoot.querySelector('[data-updater-panel="true"]')).not.toBeNull()
    await act(async () => { settingsRoot.querySelector<HTMLButtonElement>('button[aria-label="设置项 安全"]')!.click() })
    expect(settingsRoot.querySelector('[aria-label="安全"]')?.textContent).toContain('已默认开启')

    const enterpriseRoot = await mount(createElement(EnterprisePane, { id: 'members' }))
    expect(enterpriseRoot.querySelector('[data-feature-gate-id="enterprise.admin-panes"]')).not.toBeNull()

    const notifRoot = await mount(createElement(NotificationsPane, {}))
    expect(notifRoot.querySelector('[data-feature-gate-id="notifications.email"]')).not.toBeNull()

    const usageRoot = await mount(createElement(UsageCompactStatus, { usage: undefined }))
    expect(usageRoot.querySelector('[data-feature-gate-id="billing.cloud-quota"]')).not.toBeNull()

    const extRoot = await mount(createElement(ExtensionsPage, {}))
    expect(extRoot.querySelector('[role="tablist"][aria-label="扩展类型"] [role="tab"][aria-label="智能体"]')).toBeNull()

    const expRoot = await mount(createElement(ExpertsPage, {}))
    expect(expRoot.querySelector('.expert-create-card')).toBeNull()
  })
})

describe('E2E-13 UI: aligned keyboard shortcuts (@, #, E, #) with IME & editable guards', () => {
  it('opens expert picker on @ and materials picker on # in Composer, while ignoring mid-word & IME composing', async () => {
    let draft = ''
    let root!: HTMLElement
    const rerender = async (nextDraft: string) => {
      draft = nextDraft
      await act(async () => {
        // Remount or update controlled draft cleanly
        root.dispatchEvent(new Event('noop'))
      })
    }
    void rerender

    // Use a controlled wrapper to reflect draft updates cleanly
    function ComposerHarness({ initialDraft = '' }: { readonly initialDraft?: string }) {
      const [val, setVal] = [draft || initialDraft, (t: string) => { draft = t }]
      return createElement(Composer, {
        draft: val,
        changeDraft: setVal,
        notice: '',
        setNotice: () => undefined,
        navigate: () => undefined,
        busy: false,
        uncertain: false,
        hasSession: false,
        executing: false,
        paused: false,
        contextUsage: null,
        workspaceRoot: '/tmp/ws',
        onAction: async () => undefined,
        modelRoutesController: inertModelRoutes,
        onPickExpert: () => undefined,
      })
    }

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', experts: [], teams: [] })))
    root = await mount(createElement(ComposerHarness, { initialDraft: '' }))
    const textarea = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!

    // 1. IME composing suppresses '@'
    await act(async () => {
      textarea.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: '@', bubbles: true, cancelable: true }))
    })
    expect(root.querySelector('[role="menu"][aria-label="选择主责专家"]')).toBeNull()
    await act(async () => {
      textarea.dispatchEvent(new Event('compositionend', { bubbles: true }))
    })

    // 2. '@' at position 0 opens expert picker
    await act(async () => {
      textarea.selectionStart = 0
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: '@', shiftKey: true, bubbles: true, cancelable: true }))
    })
    expect(root.querySelector('[role="menu"][aria-label="选择主责专家"]')).not.toBeNull()

    // 3. '#' at position 0 opens materials picker
    await act(async () => {
      textarea.selectionStart = 0
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: '#', shiftKey: true, bubbles: true, cancelable: true }))
    })
    expect(root.querySelector('[role="menu"][aria-label="资料"]')).not.toBeNull()

    // 4. Mid-word '@' does NOT hijack email/text entry
    const midRoot = await mount(createElement(ComposerHarness, { initialDraft: 'alice' }))
    const midTextarea = midRoot.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    await act(async () => {
      midTextarea.selectionStart = 5
      midTextarea.dispatchEvent(new KeyboardEvent('keydown', { key: '@', bubbles: true, cancelable: true }))
    })
    expect(midRoot.querySelector('[role="menu"][aria-label="选择主责专家"]')).toBeNull()
  })

  it('triggers E (hand off to task) and # (mark read) on focused InboxMessageCard, ignoring nested inputs', async () => {
    const posts: Array<{ readonly url: string; readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}'))
        posts.push({ url, body })
        if (url === '/.sage/draft/create') {
          return Response.json({ state: 'created', draft: { draftId: 'draft-from-key' } })
        }
        return Response.json({ state: 'saved', entity: 'message', id: 'MSG-KEY-1', savedAt: '2026-12-02T11:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        messages: [
          {
            messageId: 'MSG-KEY-1',
            channelId: 'INB-1',
            channelType: 'feishu',
            externalId: 'om-k1',
            senderName: '陈敏',
            text: '德站库存警戒，需要安排补货核查',
            receivedAt: '2026-12-02T10:55:00.000Z',
            readAt: null,
            matterRef: null,
            assignee: null,
            delegatedFrom: null,
            handoverNote: null,
            createdAt: '2026-12-02T10:55:00.000Z',
          },
        ],
      })
    }))

    const root = await mount(createElement(InboxMessagesSection, { matters: [], channels: [] }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    const card = root.querySelector<HTMLLIElement>('li.inbox-message-card[data-message-id="MSG-KEY-1"]')!
    expect(card.tabIndex).toBe(0)

    // Typing E or # inside an annotation input does NOT fire row shortcuts
    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="标注 陈敏"]')!.click()
    })
    const input = card.querySelector<HTMLInputElement>('input[aria-label="指派给"]')!
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
      input.dispatchEvent(new KeyboardEvent('keydown', { key: '#', bubbles: true }))
    })
    expect(posts).toHaveLength(0)

    // Focused card '#' -> mark-read; focused card 'e' -> draft create
    await act(async () => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: '#', bubbles: true }))
      await Promise.resolve()
    })
    expect(posts.some((p) => p.url === '/.sage/inbox/messages')).toBe(true)

    await act(async () => {
      card.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
      await Promise.resolve()
    })
    expect(posts.some((p) => p.url === '/.sage/draft/create')).toBe(true)
  })

  it('triggers E (open) and # (reversible ignore + restore) on focused MatterPartitionPage action rows', async () => {
    const opened: string[] = []
    const root = await mount(createElement(MatterPartitionPage, {
      page: 'action',
      title: '收件',
      note: '待处理事项',
      navigate: () => undefined,
      onOpenMatter: (ref) => opened.push(ref),
      list: {
        state: 'read',
        code: null,
        counts: { action: 2, inProgress: 0, acceptance: 0 },
        items: [
          {
            itemId: 'i-1',
            matterRef: 'matter:1',
            title: '审批采购单',
            workspaceTitle: '德站店铺',
            partition: 'action',
            triggers: [],
            acceptanceCandidateCount: 0,
            lifecycle: 'active',
            updatedAt: '2026-12-02T11:00:00.000Z',
          },
          {
            itemId: 'i-2',
            matterRef: 'matter:2',
            title: '复核广告预算',
            workspaceTitle: '德站店铺',
            partition: 'action',
            triggers: [],
            acceptanceCandidateCount: 0,
            lifecycle: 'active',
            updatedAt: '2026-12-02T11:01:00.000Z',
          },
        ],
      },
    }))

    const rows = root.querySelectorAll<HTMLLIElement>('li.matter-row')
    expect(rows).toHaveLength(2)

    await act(async () => {
      rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'E', bubbles: true }))
    })
    expect(opened).toEqual(['matter:1'])

    await act(async () => {
      rows[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: '#', bubbles: true }))
    })
    expect(root.querySelectorAll('li.matter-row')).toHaveLength(1)
    expect(root.textContent).toContain('已忽略 1 项收件事项')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="恢复已忽略收件项"]')!.click()
    })
    expect(root.querySelectorAll('li.matter-row')).toHaveLength(2)
  })
})
