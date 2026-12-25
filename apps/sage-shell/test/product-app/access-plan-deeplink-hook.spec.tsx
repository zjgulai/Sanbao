/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  useStoreAccessPlanDeepLink,
  type AccessPlanDeepLinkTrigger,
} from '../../src/product/app/desktop/extensions/use-access-plan-deeplink.js'

interface WindowWithPendingAccessPlan {
  __SAGE_PENDING_STORE_ACCESS_PLAN__?: unknown
}

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (window as unknown as WindowWithPendingAccessPlan).__SAGE_PENDING_STORE_ACCESS_PLAN__
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function HookHarness({
  shellReady,
  authLoading,
  onFocus,
  onSignedOut,
}: {
  readonly shellReady: boolean
  readonly authLoading?: boolean
  readonly onFocus: (trigger: AccessPlanDeepLinkTrigger) => void
  readonly onSignedOut?: (planCode: string) => void
}) {
  useStoreAccessPlanDeepLink({
    shellReady,
    ...(authLoading === undefined ? {} : { authLoading }),
    onFocusMarketWithPlan: onFocus,
    ...(onSignedOut === undefined ? {} : { onSignedOutPendingPlan: onSignedOut }),
  })
  return null
}

function mountHarness({
  shellReady,
  authLoading,
  onFocus,
  onSignedOut,
}: {
  readonly shellReady: boolean
  readonly authLoading?: boolean
  readonly onFocus: (trigger: AccessPlanDeepLinkTrigger) => void
  readonly onSignedOut?: (planCode: string) => void
}): { rerender: (shellReady: boolean, authLoading?: boolean) => void } {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (ready: boolean, loading?: boolean): void => {
    act(() => {
      root.render(createElement(HookHarness, {
        shellReady: ready,
        ...(loading === undefined ? {} : { authLoading: loading }),
        onFocus,
        ...(onSignedOut === undefined ? {} : { onSignedOut }),
      }))
    })
  }
  render(shellReady, authLoading)
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return { rerender: render }
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve()
  })
}

describe('Store AccessPlan deep-link hook (SANBAO-12 / SANBAO-16 / XREPO-11)', () => {
  it('keeps zero idle fetch on ordinary mount without any deep link signal', async () => {
    const fetchSpy = vi.fn(async () => Response.json({ state: 'read', pending: null }))
    vi.stubGlobal('fetch', fetchSpy)
    const onFocus = vi.fn()

    mountHarness({ shellReady: true, onFocus })
    await flushMicrotasks()

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(onFocus).not.toHaveBeenCalled()
  })

  it('drains rapid events sequentially in FIFO order using the actual consumed pending values', async () => {
    const pendingCodes = ['AP-20261218-PEND1', 'AP-20261218-PEND2']
    let activeReads = 0
    let maxActiveReads = 0
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('resource=store-access-plan-pending')) {
        activeReads += 1
        maxActiveReads = Math.max(maxActiveReads, activeReads)
        await Promise.resolve()
        const planCode = pendingCodes.shift()
        activeReads -= 1
        return Response.json({
          state: 'read',
          pending: planCode === undefined
            ? null
            : { planCode, receivedAt: '2026-12-18T02:00:00Z', source: 'open-url' },
        })
      }
      return Response.json({ state: 'read', pending: null })
    })
    vi.stubGlobal('fetch', fetchSpy)
    const triggers: AccessPlanDeepLinkTrigger[] = []

    mountHarness({ shellReady: true, onFocus: (trigger) => { triggers.push(trigger) } })
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261218-EVT01' },
      }))
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261218-EVT02' },
      }))
    })
    await flushMicrotasks()

    expect(maxActiveReads).toBe(1)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(triggers.map((trigger) => trigger.planCode)).toEqual([
      'AP-20261218-PEND1',
      'AP-20261218-PEND2',
    ])
    expect(triggers.map((trigger) => trigger.seq)).toEqual([1, 2])
  })

  it('consumes the real pending value once when latch and CustomEvent deliver the same trigger', async () => {
    let pendingCalls = 0
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('resource=store-access-plan-pending')) {
        pendingCalls += 1
        return Response.json({
          state: 'read',
          pending: {
            planCode: 'AP-20261218-LATCH1',
            receivedAt: '2026-12-18T02:00:00Z',
            source: 'open-url',
          },
        })
      }
      return Response.json({ state: 'read', pending: null })
    })
    vi.stubGlobal('fetch', fetchSpy)
    const triggers: AccessPlanDeepLinkTrigger[] = []

    mountHarness({ shellReady: true, onFocus: (trigger) => { triggers.push(trigger) } })
    await act(async () => {
      ;(window as unknown as WindowWithPendingAccessPlan).__SAGE_PENDING_STORE_ACCESS_PLAN__ = {
        planCode: 'AP-20261218-LATCH1',
      }
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261218-LATCH2' },
      }))
    })
    await flushMicrotasks()

    expect(pendingCalls).toBe(1)
    expect(triggers.map((trigger) => trigger.planCode)).toEqual(['AP-20261218-LATCH1'])
  })

  it('defers signals while shell is not ready, then drains FIFO once shellReady turns true', async () => {
    const pendingCodes = ['AP-20261218-DEF01', 'AP-20261218-DEF02']
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('resource=store-access-plan-pending')) {
        const planCode = pendingCodes.shift()
        return Response.json({
          state: 'read',
          pending: planCode === undefined
            ? null
            : { planCode, receivedAt: '2026-12-18T02:00:00Z', source: 'startup-argv' },
        })
      }
      return Response.json({ state: 'read', pending: null })
    })
    vi.stubGlobal('fetch', fetchSpy)
    const triggers: AccessPlanDeepLinkTrigger[] = []
    const signedOut = vi.fn()

    const { rerender } = mountHarness({
      shellReady: false,
      onFocus: (trigger) => { triggers.push(trigger) },
      onSignedOut: signedOut,
    })
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261218-DEF01' },
      }))
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261218-DEF02' },
      }))
    })
    await flushMicrotasks()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(triggers).toEqual([])
    expect(signedOut).toHaveBeenCalledTimes(2)

    rerender(true)
    await flushMicrotasks()
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(triggers.map((trigger) => trigger.planCode)).toEqual([
      'AP-20261218-DEF01',
      'AP-20261218-DEF02',
    ])
    expect(triggers.map((trigger) => trigger.seq)).toEqual([1, 2])
  })

  it('cold-start signed-out race: defers notice while authLoading, emits COLD01 on signed-out settle, then warm COLD02 in order', async () => {
    const fetchSpy = vi.fn(async () => Response.json({ state: 'read', pending: null }))
    vi.stubGlobal('fetch', fetchSpy)
    const onFocus = vi.fn()
    const signedOutCodes: string[] = []
    const onSignedOut = vi.fn((code: string) => { signedOutCodes.push(code) })

    const { rerender } = mountHarness({
      shellReady: false,
      authLoading: true,
      onFocus,
      onSignedOut,
    })
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261224-COLD01' },
      }))
    })
    await flushMicrotasks()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(onSignedOut).not.toHaveBeenCalled()

    rerender(false, false)
    await flushMicrotasks()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(signedOutCodes).toEqual(['AP-20261224-COLD01'])

    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261224-COLD02' },
      }))
    })
    await flushMicrotasks()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(signedOutCodes).toEqual(['AP-20261224-COLD01', 'AP-20261224-COLD02'])
    expect(onFocus).not.toHaveBeenCalled()
  })

  it('cold-start signed-in race: holds COLD01 while authLoading, drains once shellReady turns true with zero signed-out notice', async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('resource=store-access-plan-pending')) {
        return Response.json({
          state: 'read',
          pending: {
            planCode: 'AP-20261224-COLD01',
            receivedAt: '2026-12-24T02:00:00Z',
            source: 'open-url',
          },
        })
      }
      return Response.json({ state: 'read', pending: null })
    })
    vi.stubGlobal('fetch', fetchSpy)
    const triggers: AccessPlanDeepLinkTrigger[] = []
    const onSignedOut = vi.fn()

    const { rerender } = mountHarness({
      shellReady: false,
      authLoading: true,
      onFocus: (trigger) => { triggers.push(trigger) },
      onSignedOut,
    })
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', {
        detail: { planCode: 'AP-20261224-COLD01' },
      }))
    })
    await flushMicrotasks()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(onSignedOut).not.toHaveBeenCalled()

    rerender(true, false)
    await flushMicrotasks()
    expect(onSignedOut).toHaveBeenCalledTimes(0)
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(triggers.map((trigger) => trigger.planCode)).toEqual(['AP-20261224-COLD01'])
    expect(triggers.map((trigger) => trigger.seq)).toEqual([1])
  })
})
