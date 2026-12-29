/** @vitest-environment jsdom */
/**
 * The polling effect must not be gated on the very fact it exists to discover.
 *
 * `useDesktopSession` polls `/.sage/state` on a 2 s timer so a bound session appears without a
 * user action. The guard read `state.session === undefined → return`, which is the state that
 * exists *before* a session is bound: the mount-time foreground read ran, found no session (the
 * workspace had not been adopted, or the session was established by another window), and the
 * effect then returned before arming a timer. Nothing could ever refresh it again, because the
 * effect's only dependency that could change is the state this effect never updates.
 *
 * Measured on the packaged app 2026-10-23: the host DID deliver the projection
 * (`pressureTokens: 27209 / contextWindow: 1000000`) and the real `classifyDesktopState` parsed
 * it correctly, yet the composer chip never appeared and the hint stayed at 发送尚未接通 —
 * the renderer was still holding its mount-time snapshot.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import type { DesktopRead } from '../../src/product/app/desktop/client/client.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.useRealTimers()
})

function sessionRead(usage: { pressureTokens: number, contextWindow: number } | null): DesktopRead {
  return {
    kind: 'read',
    runtime: { status: 'ready', message: '就绪', retryable: false },
    session: {
      context: {
        matterRef: 'matter-1', revisionRef: 'rev-1', workspaceRef: 'ws-1', workspaceRoot: '/w',
        contextGeneration: 1, frameGeneration: 1, sessionId: 'session-1',
      },
      title: '事项',
      messages: [],
      execution: 'idle',
      lastTurnEnd: null,
      turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
      contextUsage: usage,
      approvals: [], clarifications: [], modelQueue: [], plans: [], pending: [], queue: { state: 'unavailable', occurrences: [] },
      terminal: null, toolResults: [], sideChats: [], paused: false, streamBroken: false,
      canSubmit: true, submitBlocked: null,
    } as unknown as NonNullable<Extract<DesktopRead, { kind: 'read' }>['session']>,
    workspaces: undefined, matterLinks: undefined, activeContext: undefined,
  } as unknown as DesktopRead
}

/** A read whose first answer carries no session yet, then a session once the workspace binds. */
function renderController(answers: readonly DesktopRead[]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let call = 0
  const readState = vi.fn(async () => answers[Math.min(call++, answers.length - 1)]!)
  let result: ReturnType<typeof useDesktopSession> | null = null
  function Probe() {
    result = useDesktopSession(readState)
    return null
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(Probe)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return { get: () => result, readState }
}

/**
 * The state that exists before a session is bound: the read SUCCEEDED, the runtime is ready, but
 * the workspace/session slot is not there yet. This is the shape the mount read reports on a
 * first run — using `kind: 'unavailable'` here would test a different branch, because the effect
 * deliberately skips reads that failed outright.
 */
const unbound: DesktopRead = {
  kind: 'read',
  runtime: { status: 'ready', message: '就绪', retryable: false },
} as unknown as DesktopRead

describe('useDesktopSession keeps reading until a session appears', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('re-reads after the mount read reports no session', async () => {
    const { get, readState } = renderController([unbound, sessionRead({ pressureTokens: 27308, contextWindow: 1000000 })])
    // Let the mount-time foreground read settle.
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(readState).toHaveBeenCalledTimes(1)
    expect(get()?.session).toBeUndefined()

    // The regression: with the guard keyed on `state.session === undefined`, no timer was armed
    // and this advance changed nothing (the unbound cadence is 3 s). A bounded retry must
    // pick the bound session up.
    await act(async () => { await vi.advanceTimersByTimeAsync(3500) })
    expect(readState.mock.calls.length).toBeGreaterThan(1)
    expect(get()?.session?.contextUsage).toEqual({ pressureTokens: 27308, contextWindow: 1000000 })
  })

  it('keeps polling active runs while document.hidden and wakes immediately on return to visible (P1-4b)', async () => {
    let hidden = true
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })))
    try {
      const executingRead = {
        ...sessionRead(null),
        session: {
          ...(sessionRead(null) as Extract<DesktopRead, { kind: 'read' }>).session!,
          execution: 'executing' as const,
        },
      } as DesktopRead
      const { readState } = renderController([executingRead])
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(readState).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
      expect(readState).toHaveBeenCalledTimes(2)

      hidden = false
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(readState).toHaveBeenCalledTimes(3)
    } finally {
      if (originalHidden !== undefined) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as { hidden?: boolean }).hidden
      vi.unstubAllGlobals()
    }
  })
})
