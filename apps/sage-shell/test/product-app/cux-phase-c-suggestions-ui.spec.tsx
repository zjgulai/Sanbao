/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import {
  consumeSessionStream,
  type DesktopSessionStreamHint,
} from '../../src/product/app/desktop/session/session-transport.js'
import type { DesktopTurnStream } from '../../src/product/app/desktop/session/session-turns.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'
import { useSessionSuggestions } from '../../src/product/app/desktop/session/use-session-suggestions.js'
import { createDevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { createSettingsController } from '../../src/product/app/desktop/settings/settings-controller.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(element)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

function makeRead(overrides: {
  matterRef?: string
  execution?: 'idle' | 'executing'
  lastTurnEnd?: string | null
  approvalsPending?: readonly Record<string, unknown>[]
} = {}): DesktopRead {
  const payload = desktopSessionPayload()
  const matterRef = overrides.matterRef ?? payload.activeContext.matterId
  return classifyDesktopState({
    ...payload,
    activeContext: { ...payload.activeContext, matterId: matterRef },
    matter: {
      ...payload.matter,
      matter: { ...payload.matter.matter, matterId: matterRef },
    },
    matterLinks: {
      ...payload.matterLinks,
      links: payload.matterLinks.links.map((link) => ({ ...link, matterRef })),
    },
    runMonitor: { ...payload.runMonitor, matterRef },
    approvals: overrides.approvalsPending === undefined
      ? payload.approvals
      : { ...payload.approvals, state: 'read', pending: [...overrides.approvalsPending], code: null },
    sessionChannel: {
      ...payload.sessionChannel,
      execution: overrides.execution ?? 'idle',
      lastTurnEnd: overrides.lastTurnEnd === undefined ? payload.sessionChannel.lastTurnEnd : overrides.lastTurnEnd,
    },
  })
}

function makeCompletedTurn(runSeq = 101, turn = 1): DesktopTurnStream {
  return {
    runSeq,
    turn,
    startedAt: 1000,
    endedAt: 1500,
    endKind: 'completed',
    endError: null,
    partsTruncated: false,
    parts: [
      { kind: 'user', requestId: `req-${String(turn)}`, text: '复核德国站广告词', files: [], seq: 1 },
      { kind: 'text', turn, step: 1, text: '已给出降价清单。', interrupted: false, seq: 2 },
    ],
  }
}

describe('CUX-12 frontend: SSE hints, 250ms throttle, cleanup, and C2 authority', () => {
  it('consumeSessionStream forwards valid tool/attention hints and silently ignores unknown events', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"event":"tool","callId":"c1","name":"read_file","state":"running"}\n\n'))
        controller.enqueue(encoder.encode('event: unknown_future\ndata: {"event":"future_unknown","extra":1}\n\n'))
        controller.enqueue(encoder.encode('data: {"event":"tool","callId":"c2","name":"bad","state":"bogus"}\n\n'))
        controller.enqueue(encoder.encode('data: {"reasoning":"先分析","block":0}\n\n'))
        controller.enqueue(encoder.encode('data: {"event":"attention","kind":"approval","requestId":"appr-2"}\n\n'))
        controller.enqueue(encoder.encode('data: {"text":"最终回答"}\n\n'))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, {
      headers: { 'content-type': 'text/event-stream' },
    })))

    const deltas: string[] = []
    const reasoning: Array<{ readonly text: string; readonly block: number }> = []
    const hints: DesktopSessionStreamHint[] = []
    await consumeSessionStream(
      new AbortController().signal,
      (text) => deltas.push(text),
      (text, block) => reasoning.push({ text, block }),
      (hint) => hints.push(hint),
    )

    expect(hints).toEqual([
      { event: 'tool', callId: 'c1', name: 'read_file', state: 'running' },
      { event: 'attention', kind: 'approval', requestId: 'appr-2' },
    ])
    expect(reasoning).toEqual([{ text: '先分析', block: 0 }])
    expect(deltas).toEqual(['最终回答'])
  })

  it('throttles burst SSE hints at 250ms, obeys authoritative poll state (C2), and clears timers on unmount', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-02T00:00:00.000Z'))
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

    let current = makeRead({ matterRef: 'matter:one', execution: 'executing', lastTurnEnd: null })
    const readState = vi.fn(async () => current)

    let latest!: ReturnType<typeof useDesktopSession>
    function Probe() {
      latest = useDesktopSession(readState)
      return null
    }
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    act(() => { root.render(createElement(Probe)) })
    cleanups.push(() => { act(() => root.unmount()); host.remove() })

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const baseCalls = readState.mock.calls.length
    expect(baseCalls).toBe(1)

    // 4 rapid hints within 60ms: first refreshes immediately; remaining 3 coalesce into 1 refresh at 250ms (< 500ms).
    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"event":"tool","callId":"c1","name":"read_file","state":"running"}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
      streamBody.enqueue(encoder.encode('data: {"event":"tool","callId":"c1","name":"read_file","state":"done"}\n\n'))
      streamBody.enqueue(encoder.encode('data: {"event":"attention","kind":"approval","requestId":"appr-99"}\n\n'))
      streamBody.enqueue(encoder.encode('data: {"event":"tool","callId":"c2","name":"write_file","state":"running"}\n\n'))
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(readState.mock.calls.length).toBe(baseCalls + 1)

    // Before 250ms window closes, no extra poll has fired; authoritative pending list stays empty (C2).
    await act(async () => { await vi.advanceTimersByTimeAsync(150) })
    expect(readState.mock.calls.length).toBe(baseCalls + 1)
    if (latest.state.kind === 'read') {
      expect(latest.state.session?.approvals?.pending ?? []).toEqual([])
    }

    // At 250ms boundary (< 500ms), coalesced background refresh executes once.
    current = makeRead({
      matterRef: 'matter:one',
      execution: 'executing',
      lastTurnEnd: null,
      approvalsPending: [],
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(75) })
    expect(readState.mock.calls.length).toBe(baseCalls + 2)
    expect(latest.state.kind).toBe('read')

    // Enqueue another hint that arms a 250ms timer, then unmount immediately: trailing timer is cleared.
    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"event":"tool","callId":"c3","name":"read_file","state":"running"}\n\n'))
      await vi.advanceTimersByTimeAsync(0)
    })
    const countAtUnmount = readState.mock.calls.length
    act(() => { root.unmount() })
    host.remove()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(readState.mock.calls.length).toBe(countAtUnmount)
  })
})

describe('CUX-13 frontend: SessionActionDock summary priority & fallback', () => {
  it('prefers backend-derived card.summary and falls back to local formatApprovalSummary when absent', () => {
    const withBackend = mountElement(createElement(SessionActionDock, {
      workspaceRoot: '/Users/pray/work/de-store',
      approvals: {
        state: 'read',
        pending: [{
          requestId: 'req-backend',
          toolName: 'write_file',
          callId: 'c1',
          reason: '写入调价文件',
          withdrawable: true,
          summary: {
            action: '修改工作区文件：更新合规字段',
            target: 'listing-us.csv',
            scope: '受控工作区「de-store」',
          },
        }],
        lapsed: [],
        receipts: [],
        code: null,
      },
    }))
    expect(withBackend.textContent).toContain('修改工作区文件：更新合规字段（listing-us.csv）')
    expect(withBackend.textContent).toContain('受控工作区「de-store」')

    const fallback = mountElement(createElement(SessionActionDock, {
      workspaceRoot: '/Users/pray/work/de-store',
      approvals: {
        state: 'read',
        pending: [{
          requestId: 'req-fallback',
          toolName: 'apply_patch',
          callId: 'c2',
          reason: '更新库存表字段',
          withdrawable: true,
        }],
        lapsed: [],
        receipts: [],
        code: null,
      },
    }))
    expect(fallback.textContent).toContain('更新库存表字段')
    expect(fallback.textContent).toContain('de-store')
  })
})

describe('CUX-14 frontend: useSessionSuggestions & Settings AppearancePane toggle', () => {
  it('does not fetch when disabled or incomplete, fetches once per completed turn, and fills draft on click', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'read',
      items: ['核对高ACOS词并降价', '对比竞品主图卖点'],
      code: null,
    }))
    vi.stubGlobal('fetch', fetchMock)

    let current: readonly string[] | undefined
    function HookProbe(props: {
      enabled: boolean
      execution: 'idle' | 'executing'
      lastTurnEnd: string | null
      runSeq: number | null
      turn: number | null
    }) {
      current = useSessionSuggestions({
        ...props,
        matterRef: 'matter:s1',
        streamBroken: false,
        hasPendingDock: false,
        hasExternalSuggestions: false,
      })
      return null
    }

    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    cleanups.push(() => { act(() => root.unmount()); host.remove() })

    await act(async () => {
      root.render(createElement(HookProbe, { enabled: false, execution: 'idle', lastTurnEnd: 'completed', runSeq: 101, turn: 1 }))
    })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(current).toBeUndefined()

    await act(async () => {
      root.render(createElement(HookProbe, { enabled: true, execution: 'executing', lastTurnEnd: null, runSeq: 101, turn: 1 }))
    })
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      root.render(createElement(HookProbe, { enabled: true, execution: 'idle', lastTurnEnd: 'error', runSeq: 101, turn: 1 }))
    })
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      root.render(createElement(HookProbe, { enabled: true, execution: 'idle', lastTurnEnd: 'completed', runSeq: 101, turn: 1 }))
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/.sage/session/suggestions')
    expect(current).toEqual(['核对高ACOS词并降价', '对比竞品主图卖点'])

    // Re-rendering the same completed turn issues 0 duplicate requests.
    await act(async () => {
      root.render(createElement(HookProbe, { enabled: true, execution: 'idle', lastTurnEnd: 'completed', runSeq: 101, turn: 1 }))
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Clicking a suggestion chip in DesktopSessionView fills the draft handler without auto-sending.
    const onSuggest = vi.fn()
    const view = mountElement(createElement(DesktopSessionView, {
      title: '德国站核价',
      matterRef: 'matter:s2',
      execution: 'idle',
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      messages: [],
      turns: [makeCompletedTurn(202, 1)],
      promptSuggestionsEnabled: true,
      currentDraft: '',
      onSuggest,
    }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    const chips = [...view.querySelectorAll<HTMLButtonElement>('.sage-suggestion-chip')]
    expect(chips.map((btn) => btn.textContent)).toEqual(['核对高ACOS词并降价', '对比竞品主图卖点'])
    act(() => { chips[0]!.click() })
    expect(onSuggest).toHaveBeenCalledWith('核对高ACOS词并降价', false)
  })

  it('renders promptSuggestions checkbox with quota disclosure in AppearancePane and saves general patch', async () => {
    let savedPromptSuggestions: boolean | null = null
    const posts: Array<Record<string, unknown>> = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : String(input)
      if (url.includes('device-preferences')) {
        return Response.json({
          savedAt: null,
          effectiveTheme: 'light',
          requested: {
            theme: 'system', language: 'zh', density: 'comfortable', fontStyle: 'sans',
            contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
          },
        })
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>
        posts.push(body)
        const patch = body.patch as Record<string, unknown> | undefined
        if (typeof patch?.promptSuggestions === 'boolean') savedPromptSuggestions = patch.promptSuggestions
        return Response.json({ state: 'saved', savedAt: '2026-12-02T02:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        savedAt: '2026-12-02T01:00:00.000Z',
        families: {
          general: {
            qaAutoSkip: null, promptSuggestions: savedPromptSuggestions, keepReadingAnchor: null,
            showToolCallCount: null, expandToolCalls: null, foldReplyProcess: null,
            notifyPermissionRequest: null, notifyWaitingAnswer: null, showMenuBarIcon: null,
          },
          shortcuts: { bindings: [] },
        },
      })
    }) as unknown as typeof fetch

    const prefs = createDevicePreferencesController({ fetcher, root: null })
    const settings = createSettingsController({ fetcher })
    const container = mountElement(createElement(DesktopSettingsView, { controller: prefs, settings }))
    await act(async () => { await Promise.resolve() })

    const appearanceEntry = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find((node) => node.getAttribute('aria-label') === '设置项 外观与显示')!
    expect(appearanceEntry).toBeDefined()
    await act(async () => { appearanceEntry.click() })
    await act(async () => { await Promise.resolve() })

    const section = container.querySelector('section[aria-label="下一步建议"]')!
    expect(section).not.toBeNull()
    expect(section.textContent).toContain('回复后生成下一步建议')
    expect(section.textContent).toContain('额外使用少量模型额度')
    const checkbox = section.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(checkbox.checked).toBe(true)

    await act(async () => { checkbox.click() })
    await act(async () => { await Promise.resolve() })
    expect(posts).toContainEqual({ family: 'general', patch: { promptSuggestions: false } })
    expect(checkbox.checked).toBe(false)
  })
})
