/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useQuickStart } from '../../src/product/app/desktop/composer/use-quick-start.js'
import { InboxMessageTriageBar } from '../../src/product/app/desktop/inbox/inbox-triage-and-funnel.js'
import { DomainSourcesPanel } from '../../src/product/app/desktop/matter/domain-sources-panel.js'
import { SettingsSandboxCompanionsSection } from '../../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

async function flushMicrotasks(): Promise<void> {
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
}

describe('Wave A UI Closure (BC-01, BC-03, BC-04, BC-05)', () => {
  it('BC-01: InboxTriageBar creates draft via {rawInput} then updates {draftId, fields}', async () => {
    const calls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined
      calls.push({ url, body })
      if (url === '/.sage/draft/create') {
        return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-triage-1' }] })
      }
      if (url === '/.sage/draft/update') {
        return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-triage-1' }] })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(InboxMessageTriageBar, {
        message: {
          messageId: 'MSG-1',
          channelId: 'ch-1',
          channelType: 'feishu',
          senderId: 'u-1',
          senderName: '张三',
          text: '紧急：德国站账户触发审核，请尽快处理',
          receivedAt: '2026-12-07T00:00:00.000Z',
          readAt: null,
          linkedMatterRef: null,
        },
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    const btn = container.querySelector<HTMLButtonElement>('button[aria-label="生成分诊任务草稿 张三"]')!
    act(() => { btn.click() })
    await flushMicrotasks()

    expect(calls[0]?.url).toBe('/.sage/draft/create')
    expect(calls[0]?.body).toEqual({ rawInput: expect.stringContaining('紧急：德国站账户触发审核') })
    expect(calls[1]?.url).toBe('/.sage/draft/update')
    expect(calls[1]?.body).toEqual({
      draftId: 'draft-triage-1',
      fields: {
        goal: expect.stringContaining('紧急：德国站账户触发审核'),
        deliverable: '分诊处置方案与回复草稿',
        responsibility: '安界（合规与风险）',
      },
    })
    expect(container.textContent).toContain('draft-triage-1')
  })

  it('BC-03: DomainSourcesPanel copies exact endpointUrl when armed and disables copy when absent', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(DomainSourcesPanel, {
        sources: [
          { kind: 'webhook', sourceId: 'gh-live', armed: true, reason: null, endpointUrl: 'http://127.0.0.1:48123/gh-live' },
          { kind: 'webhook', sourceId: 'gh-off', armed: false, reason: 'webhook-disabled' },
        ],
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    const liveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="复制回调地址 gh-live"]')!
    const offBtn = container.querySelector<HTMLButtonElement>('button[aria-label="复制回调地址 gh-off"]')!
    expect(liveBtn.disabled).toBe(false)
    expect(offBtn.disabled).toBe(true)

    act(() => { liveBtn.click() })
    await flushMicrotasks()
    expect(writeText).toHaveBeenCalledWith('http://127.0.0.1:48123/gh-live')
    expect(container.textContent).not.toContain('/.sage/webhook/')
  })

  it('BC-04: SettingsSandboxCompanionsSection toggles knowledgeRecallMcpEnabled independently', async () => {
    const requests: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') {
        requests.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', baseId: 'runtime-capabilities', savedAt: '2026-12-07T00:00:00.000Z' })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(SettingsSandboxCompanionsSection, {
        initialState: { knowledgeRecallMcpEnabled: true, commerceOperatorsMcpEnabled: false },
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="启用本地知识库与记忆召回工具"]')!
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    act(() => { toggle.click() })
    await flushMicrotasks()

    expect(requests).toEqual([{ kind: 'runtime-capabilities-update', knowledgeRecallMcpEnabled: false }])
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('BC-05: useQuickStart commits pendingKbIds atomically with actOnSession(send)', async () => {
    const callOrder: string[] = []
    let hasSession = false
    let rerender!: () => void

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd-qs-1' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd-qs-1' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', card: { confirmationId: 'c-qs-1', preview: 'ok', confirmationFingerprint: 'fp-1' } })
      if (url === '/.sage/draft/kickoff-plan') return Response.json({ state: 'unavailable', code: 'skip' })
      if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', matterRef: 'matter-qs-1' })
      if (url === '/.sage/workspace/adopt') return Response.json({ state: 'adopted', workspaceId: 'ws-qs-1' })
      if (url === '/.sage/matter/link') return Response.json({ state: 'read' })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected' })
      if (url === '/.sage/session/selections') {
        callOrder.push(`${String(body.action)}:${String(body.kind)}:${String(body.ref)}`)
        return Response.json({ state: body.action === 'clear' ? 'cleared' : 'selected', selected: [] })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const clearPendingKb = vi.fn(() => { callOrder.push('clearPendingKb') })
    const actOnSession = vi.fn(async (kind: string) => { callOrder.push(`act:${kind}`) })
    let capturedView: ReturnType<typeof useQuickStart> | undefined

    function Harness() {
      capturedView = useQuickStart({
        state: { kind: 'read', activeContext: { state: 'inactive', contextGeneration: 3 } } as never,
        session: hasSession ? ({ context: { matterRef: 'matter-qs-1' } } as never) : undefined,
        actOnSession,
        refreshNow: () => {
          hasSession = true
          rerender()
        },
        setNotice: () => {},
        pendingWorkspace: null,
        clearWorkspacePick: () => {},
        pendingKbIds: ['kb-alpha'],
        pendingKbExcludedIds: ['kb-beta'],
        clearPendingKb,
      })
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    rerender = () => { act(() => { root.render(createElement(Harness)) }) }
    rerender()
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    await act(async () => { await capturedView?.begin('分析德国站选品策略') })
    await flushMicrotasks()
    expect(capturedView?.view?.phase).toBe('confirm')

    await act(async () => { capturedView?.view && 'onStart' in capturedView.view && capturedView.view.onStart() })
    await flushMicrotasks()

    expect(clearPendingKb).toHaveBeenCalledTimes(1)
    expect(actOnSession).toHaveBeenCalledWith('send', {
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: ['kb-alpha'], strictFailClosed: true },
    })
    expect(callOrder.filter((entry) => entry.startsWith('select:') || entry.startsWith('clear:'))).toEqual([])
  })

  it('D9.8 P1: useQuickStart waits for the exact new matterRef before sending and preserves prompt + KB snapshot across Task #1 -> Task #2', async () => {
    let currentMatterRef = 'matter-task-1'
    let currentKbIds: readonly string[] = ['kb-task-2']
    let currentPreset: string | undefined = 'agt-004'
    let draftText = '新任务 #2 首条指令'
    let rerender!: () => void

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd-qs-2' }] })
      if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'd-qs-2' }] })
      if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', card: { confirmationId: 'c-qs-2', preview: 'ok', confirmationFingerprint: 'fp-2' } })
      if (url === '/.sage/draft/kickoff-plan') return Response.json({ state: 'unavailable', code: 'skip' })
      if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', matterRef: 'matter-task-2' })
      if (url === '/.sage/workspace/adopt') return Response.json({ state: 'adopted', workspaceId: 'ws-qs-2' })
      if (url === '/.sage/matter/link') return Response.json({ state: 'read' })
      if (url === '/.sage/context/select') return Response.json({ state: 'selected' })
      return Response.json({ state: 'unavailable' })
    }))

    const dispatched: Array<{ readonly matterRef: string; readonly draft: string; readonly opts: unknown }> = []
    const startedMatters: string[] = []
    const changeDraft = vi.fn((next: string) => { draftText = next })
    const clearPendingKb = vi.fn(() => { currentKbIds = [] })
    const actOnSession = vi.fn(async (_kind: string, opts?: unknown) => {
      dispatched.push({ matterRef: currentMatterRef, draft: draftText, opts })
    })
    let capturedView: ReturnType<typeof useQuickStart> | undefined

    function Harness() {
      capturedView = useQuickStart({
        state: { kind: 'read', activeContext: { state: 'active', matterId: currentMatterRef, contextGeneration: 7 } } as never,
        session: { context: { matterRef: currentMatterRef } } as never,
        actOnSession,
        refreshNow: () => {
          // Intentionally re-render FIRST while session still points to Task #1.
          rerender()
        },
        setNotice: () => {},
        pendingWorkspace: null,
        clearWorkspacePick: () => { currentPreset = undefined },
        ...(currentPreset === undefined ? {} : { agentPreset: currentPreset }),
        pendingKbIds: currentKbIds,
        clearPendingKb,
        changeDraft,
        onStartedMatter: (ref) => { startedMatters.push(ref) },
      })
      return null
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    rerender = () => { act(() => { root.render(createElement(Harness)) }) }
    rerender()
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    await act(async () => { await capturedView?.begin(draftText) })
    await flushMicrotasks()
    expect(capturedView?.view?.phase).toBe('confirm')

    await act(async () => { capturedView?.view && 'onStart' in capturedView.view && capturedView.view.onStart() })
    await flushMicrotasks()

    // While Task #1 is still loaded, Task #2's first message MUST NOT be sent or consumed,
    // and Task #1's draft slot must have been cleared.
    expect(dispatched).toEqual([])
    expect(draftText).toBe('')
    expect(startedMatters).toEqual([])
    expect(capturedView?.view?.phase).toBe('starting')

    // Now the poll delivers Task #2: must restore prompt, clear composeNew, and send EXACTLY ONCE with snapshots.
    currentMatterRef = 'matter-task-2'
    rerender()
    await flushMicrotasks()
    expect(startedMatters).toEqual(['matter-task-2'])
    expect(dispatched).toEqual([{
      matterRef: 'matter-task-2',
      draft: '新任务 #2 首条指令',
      opts: {
        agentPreset: 'agt-004',
        knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: ['kb-task-2'], strictFailClosed: true },
      },
    }])

    // Subsequent re-renders must never double-send.
    rerender()
    await flushMicrotasks()
    expect(dispatched).toHaveLength(1)
  })
})
