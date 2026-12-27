/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { classifyDesktopState, readDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { resetStateReadGuard } from '../../src/product/app/desktop/client/read-guard.js'
import { DesktopPage, deriveDesktopShellGate } from '../../src/product/app/desktop/page.js'
import { Sidebar, type SidebarMatterGroup } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import { NotificationsPane } from '../../src/product/app/desktop/settings/settings-notifications-pane.js'
import type { SettingsController, SettingsControllerSnapshot } from '../../src/product/app/desktop/settings/settings-controller.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { useSessionMessageFlags } from '../../src/product/app/desktop/session/session-message-flag.js'
import { STREAM_SETTLING_TIMEOUT_MS } from '../../src/product/app/desktop/session/session-stream-buffer.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'
import type { NotificationSettingsValues, SettingsFamilies } from '../../src/appservice/contracts.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  resetStateReadGuard()
  window.name = ''
})

const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function mountElement(node: React.ReactElement) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  const unmount = () => { act(() => root.unmount()); container.remove() }
  cleanups.push(unmount)
  return { container, unmount }
}

function writeTextarea(container: HTMLElement, text: string) {
  const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
  expect(input).not.toBeNull()
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
  return input
}

describe('UX-W3-1 & UX-W3-2: reload recovery, monotonic readSeq guard & in-flight pending send echo', () => {
  it('flushes per-matter draft and sidebar collapsed state on pagehide and restores after remount without localStorage', async () => {
    const read = vi.fn(async () => classifyDesktopState(desktopSessionPayload()))
    const first = mountElement(createElement(DesktopPage, {
      readState: read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    writeTextarea(first.container, '跨境合规待补草稿')
    act(() => { first.container.querySelector<HTMLButtonElement>('button[aria-label="收起侧栏"]')?.click() })
    expect(first.container.querySelector('.product-sidebar.collapsed')).not.toBeNull()

    // Simulate reload boundary -> pagehide flushes bounded recovery into session window bag.
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    first.unmount()

    const second = mountElement(createElement(DesktopPage, {
      readState: read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(second.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')?.value).toBe('跨境合规待补草稿')
    expect(second.container.querySelector('.product-sidebar.collapsed')).not.toBeNull()
  })

  it('discards late slow readDesktopState responses via monotonic readSeq and protects newer ETag cache', async () => {
    const slow = deferred<Response>()
    const fast = deferred<Response>()
    let call = 0
    const seenHeaders: Array<HeadersInit | undefined> = []
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      seenHeaders.push(init?.headers)
      call += 1
      return call === 1 ? slow.promise : fast.promise
    }))

    const firstPromise = readDesktopState()
    const secondPromise = readDesktopState()

    const base = desktopSessionPayload()
    const newerPayload = { ...base, matter: { ...base.matter, matter: { ...base.matter.matter, goal: '最新标题' } } }
    fast.resolve(new Response(JSON.stringify(newerPayload), { status: 200, headers: { etag: '"etag-v2"' } }))
    const secondResult = await secondPromise
    expect(secondResult.kind).toBe('read')
    if (secondResult.kind === 'read') expect(secondResult.session?.title).toBe('最新标题')

    // Late slower response resolves after newer read committed -> must not clobber newer cache.
    const stalePayload = { ...base, matter: { ...base.matter, matter: { ...base.matter.matter, goal: '过期标题' } } }
    slow.resolve(new Response(JSON.stringify(stalePayload), { status: 200, headers: { etag: '"etag-v1"' } }))
    const firstResult = await firstPromise
    expect(firstResult.kind).toBe('read')
    if (firstResult.kind === 'read') expect(firstResult.session?.title).toBe('最新标题')

    // Next read must carry newer ETag ("etag-v2"), proving stale read never corrupted cache.
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      seenHeaders.push(init?.headers)
      return Promise.resolve(new Response(null, { status: 304 }))
    }))
    const cached = await readDesktopState()
    expect(cached.kind).toBe('read')
    expect(seenHeaders[2]).toEqual({ 'if-none-match': '"etag-v2"' })
  })

  it('shows immediate in-flight pending send echo with x-sage-client-request-id header and clears on settlement', async () => {
    const sendReply = deferred<Response>()
    const capturedHeaders: Array<Record<string, string>> = []
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url === '/.sage/session/send') {
        capturedHeaders.push((init?.headers ?? {}) as Record<string, string>)
        return sendReply.promise
      }
      return Promise.resolve(Response.json({ state: 'ok' }))
    }))
    const read = vi.fn(async () => classifyDesktopState(desktopSessionPayload()))
    const { container } = mountElement(createElement(DesktopPage, {
      readState: read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    writeTextarea(container, '立即回显的消息')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="发送任务"]')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    const echo = container.querySelector('.pending-send-echo[data-pending-send="true"]')
    expect(echo).not.toBeNull()
    expect(echo?.textContent).toContain('立即回显的消息')
    expect(echo?.textContent).toContain('发送中（待服务确认）')
    expect(capturedHeaders).toHaveLength(1)
    expect(capturedHeaders[0]?.['x-sage-client-request-id']).toMatch(/\S+/)

    await act(async () => {
      sendReply.resolve(Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelector('[data-pending-send="true"]')).toBeNull()
  })
})

describe('UX-W3-3: offline read-only retention & settling-stale non-blank bridge', () => {
  it('retains readable snapshot in stale-offline mode on background poll outage and blocks sends until reconnect', async () => {
    vi.useFakeTimers()
    let failReads = false
    const liveRead = classifyDesktopState(desktopSessionPayload())
    const read = vi.fn(async (): Promise<DesktopRead> => (failReads ? { kind: 'unavailable' } : liveRead))
    const { container } = mountElement(createElement(DesktopPage, {
      readState: read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(container.querySelector('.reply-body')?.textContent).toContain('实际回复')

    // Background poll fails -> keep transcript mounted and enter stale-offline read-only chip.
    failReads = true
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100) })
    expect(container.querySelector('.reply-body')?.textContent).toContain('实际回复')
    expect(container.querySelector('.shell-status[data-stale-offline="true"]')?.textContent).toContain('连接中断（只读）')

    // ADR-0723 A12: stale-offline gates composer send button to solid disabled while preserving draft.
    writeTextarea(container, '离线保留草稿')
    const sendBtn = container.querySelector<HTMLButtonElement>('button[aria-label="发送任务"]')!
    expect(sendBtn.disabled).toBe(true)
    await act(async () => {
      sendBtn.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(container.textContent).toContain('暂不可发送：连接断开')
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')?.value).toBe('离线保留草稿')

    // Reconnect online restores live status automatically.
    failReads = false
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(container.querySelector('.shell-status[data-stale-offline="true"]')).toBeNull()
  })

  it('renders settling-stale card with preserved reply and manual sync action when 4s settling bridge times out', async () => {
    vi.useFakeTimers()
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'ok' })
    }))

    const executingPayload = {
      ...desktopSessionPayload(),
      sessionChannel: {
        ...desktopSessionPayload().sessionChannel,
        execution: 'executing',
        lastTurnEnd: null,
      },
    }
    const read = vi.fn(async () => classifyDesktopState(executingPayload))
    const { container } = mountElement(createElement(DesktopPage, {
      readState: read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"text":"超时后仍保留的流式正文"}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
      streamBody.close()
    })
    expect(container.querySelector('[data-stream-phase="settling"]')?.textContent).toContain('超时后仍保留的流式正文')

    await act(async () => { await vi.advanceTimersByTimeAsync(STREAM_SETTLING_TIMEOUT_MS + 10) })
    const staleCard = container.querySelector('[data-stream-phase="settling-stale"]')
    expect(staleCard).not.toBeNull()
    expect(staleCard?.textContent).toContain('超时后仍保留的流式正文')
    expect(staleCard?.textContent).toContain('尚未写入会话记录')
    expect(staleCard?.querySelector('[data-persist-state="local-only"]')).not.toBeNull()
    expect(staleCard?.textContent).toContain('已保底保留')
    expect(staleCard?.querySelector('button')?.textContent).toContain('重新同步')
  })
})

describe('UX-W3-4: optimistic local toggles with rollback & sidebar/page overlay FSM', () => {
  it('optimistically toggles NotificationsPane checkbox with data-pending and rolls back on save refusal', async () => {
    const baseNotifications: NotificationSettingsValues = {
      needsActionInApp: true, needsActionPush: false, needsActionEmail: false,
      taskDoneInApp: true, taskDonePush: false, taskDoneEmail: false,
      mentionInApp: true, mentionPush: false, mentionEmail: false,
      billingInApp: true, billingPush: false, billingEmail: false,
      dndEnabled: false, dndStart: '22:00', dndEnd: '08:00',
      badgeNeedsAction: true,
    }
    const families = { notifications: baseNotifications } as unknown as SettingsFamilies
    let currentSnap: SettingsControllerSnapshot = {
      read: { kind: 'read', value: families, savedAt: '2026-12-08T00:00:00Z' },
      saving: false,
      lastSave: 'idle',
    }
    const saveDeferred = deferred<{ readonly outcome: 'saved' | 'refused'; readonly read: SettingsControllerSnapshot['read'] }>()
    const listeners = new Set<(snap: SettingsControllerSnapshot) => void>()
    const controller: SettingsController = {
      snapshot: () => currentSnap,
      subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
      refresh: async () => { listeners.forEach((fn) => fn(currentSnap)); return currentSnap.read },
      saveGeneral: async () => ({ outcome: 'refused', read: currentSnap.read }),
      saveShortcuts: async () => ({ outcome: 'refused', read: currentSnap.read }),
      saveUsage: async () => ({ outcome: 'refused', read: currentSnap.read }),
      saveOnboarding: async () => ({ outcome: 'refused', read: currentSnap.read }),
      saveNotifications: vi.fn(() => saveDeferred.promise),
      saveAccessibility: async () => ({ outcome: 'refused', read: currentSnap.read }),
    }

    const { container } = mountElement(createElement(NotificationsPane, { settings: controller }))
    await act(async () => { await Promise.resolve() })

    const dndToggle = container.querySelector<HTMLInputElement>('input[aria-label="启用勿扰时段"]')!
    expect(dndToggle.checked).toBe(false)
    act(() => { dndToggle.click() })

    // Immediately reflects optimistic checked state with data-pending="true".
    expect(dndToggle.checked).toBe(true)
    expect(dndToggle.getAttribute('data-pending')).toBe('true')

    // Refusal rolls back immediately to false and displays recovery message.
    await act(async () => {
      saveDeferred.resolve({ outcome: 'refused', read: currentSnap.read })
      await Promise.resolve()
    })
    expect(dndToggle.checked).toBe(false)
    expect(dndToggle.getAttribute('data-pending')).toBeNull()
    expect(container.textContent).toContain('没保存成功，已恢复原设置')
  })

  it('optimistically toggles message flag and rolls back when persistence is refused', async () => {
    const reply = deferred<Response>()
    vi.stubGlobal('fetch', vi.fn(() => reply.promise))
    let controls!: ReturnType<typeof useSessionMessageFlags>
    const notes: string[] = []
    function Probe() {
      controls = useSessionMessageFlags({
        messageFlags: [],
        messageEditableRefs: ['msg:1'],
        assistantTurn: 1,
        onChanged: undefined,
        onNote: (msg) => { notes.push(msg) },
      })
      return null
    }
    mountElement(createElement(Probe))
    expect(controls.assistantFlagged).toBe(false)
    act(() => { controls.toggleAssistantFlag() })
    expect(controls.assistantFlagged).toBe(true)
    expect(controls.assistantFlagPending).toBe(true)

    await act(async () => {
      reply.resolve(Response.json({ state: 'refused', code: 'flag-write-failed' }))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(controls.assistantFlagged).toBe(false)
    expect(controls.assistantFlagPending).toBe(false)
    expect(notes.some((n) => n.includes('标记未受理'))).toBe(true)
  })

  it('enforces mutual exclusion in Sidebar overlay FSM and desktop shell gate ordering', () => {
    const groups: readonly SidebarMatterGroup[] = [{
      key: 'ws:alpha',
      label: '欧美站点',
      items: [{
        itemId: 'item:1',
        matterRef: 'matter:1',
        title: '德国站合规审查',
        workspaceRef: 'ws:alpha',
        workspaceTitle: '欧美站点',
        partition: 'action',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-08T00:00:00Z',
        pinned: false,
        unread: false,
      }],
    }]
    const { container } = mountElement(createElement(Sidebar, {
      page: '新任务',
      navigate: () => undefined,
      account: { read: { kind: 'unavailable', code: null }, busy: false, onAction: async () => undefined, onRefresh: async () => undefined },
      preferences: inertPreferencesController,
      matterGroups: groups,
      onWorkspaceMutate: async () => ({ state: 'refused', code: 'noop' }),
      onMatterAction: async () => ({ ok: true, code: null }),
    }))

    // Open workspace menu first.
    act(() => { container.querySelector<HTMLButtonElement>('button[aria-label="工作区 欧美站点 操作"]')?.click() })
    expect(container.querySelector('.sidebar-tree-ws-menu')).not.toBeNull()

    // Right-clicking a matter row atomically replaces workspace menu with matter context menu.
    act(() => {
      const row = container.querySelector<HTMLButtonElement>('button.sidebar-tree-matter')!
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }))
    })
    expect(container.querySelector('.sidebar-tree-ws-menu')).toBeNull()
    expect(container.querySelector('.sidebar-tree-matter-menu')).not.toBeNull()

    // Verify shell gate priority: login > onboarding > shell.
    expect(deriveDesktopShellGate({
      accountRead: { kind: 'read', state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true } },
      trialEntry: false,
      onboardingGate: 'show',
    })).toBe('login')
    expect(deriveDesktopShellGate({
      accountRead: { kind: 'read', state: { runtime: 'ready', auth: 'signed-in', theme: 'system', density: 'comfortable', trialActive: true } },
      trialEntry: false,
      onboardingGate: 'show',
    })).toBe('onboarding')
    expect(deriveDesktopShellGate({
      accountRead: { kind: 'read', state: { runtime: 'ready', auth: 'signed-in', theme: 'system', density: 'comfortable', trialActive: true } },
      trialEntry: false,
      onboardingGate: 'hide',
    })).toBe('shell')
  })
})
