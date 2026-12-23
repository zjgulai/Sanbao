/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import { BillingAccountStatusView } from '../../src/product/app/desktop/settings/billing-account-modals.js'
import type { AppUpdaterActionOutcome } from '../../src/appservice/contracts.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

const UPGRADE_PROJECTION: BillingAccountProjection = {
  accounts: [],
  activeBillingAccountId: null,
  initialAccountConfirmed: true,
  accountState: 'none_available',
  needsInitialSelection: false,
  fallbackNotice: null,
  syncState: 'auth_error',
  syncErrorKind: 'upgrade_required',
}

function updaterStatus(overrides: Partial<{
  state: string
  currentVersion: string
  availableVersion: string | null
  releaseNotes: string | null
  feedUrl: string | null
  checkedAt: string | null
  reason: string | null
}> = {}) {
  return {
    state: 'available',
    currentVersion: '0.3.0',
    availableVersion: '0.3.1',
    releaseNotes: null,
    feedUrl: 'https://sagegogo.com/releases/latest-mac.json',
    checkedAt: '2026-12-24T00:00:00Z',
    reason: null,
    ...overrides,
  }
}

describe('Wave H2 billing 426 upgrade_required modal (SANBAO-41)', () => {
  it('calls the real updater check endpoint from the primary button and keeps the official download as secondary', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { updater?: { action?: string } }
      expect(body).toEqual({ updater: { action: 'check' } })
      return Response.json({ state: 'ok', status: updaterStatus() })
    })
    vi.stubGlobal('fetch', fetchMock)
    const onRefresh = vi.fn()
    const onOpenWebsite = vi.fn()
    const root = await mount(createElement(BillingAccountStatusView, {
      projection: UPGRADE_PROJECTION,
      onSwitchPersonal: vi.fn(),
      onRefresh,
      onOpenWebsite,
    }))
    expect(root.textContent).toContain('当前桌面端版本需要升级')
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button')]
    const primary = buttons.find((button) => button.textContent?.includes('检查更新'))
    const secondary = buttons.find((button) => button.textContent?.includes('前往官网下载'))
    expect(primary).toBeDefined()
    expect(secondary).toBeDefined()
    expect(root.textContent).not.toContain('刷新状态')

    await act(async () => { primary!.click() })
    await flush()
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(root.querySelector('[data-updater-check-status="true"]')?.textContent).toContain('0.3.1')
    })
    expect(fetchMock).toHaveBeenCalledWith('/.sage/external-link', expect.objectContaining({ method: 'POST' }))
    expect(onRefresh).not.toHaveBeenCalled()

    await act(async () => { secondary!.click() })
    expect(onOpenWebsite).toHaveBeenCalledTimes(1)
  })

  it('reports an honest non-success message when the updater service refuses, without swallowing the state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'refused',
      code: 'updater-disabled-unnotarized',
    })))
    const root = await mount(createElement(BillingAccountStatusView, {
      projection: UPGRADE_PROJECTION,
      onSwitchPersonal: vi.fn(),
      onRefresh: vi.fn(),
      onOpenWebsite: vi.fn(),
    }))
    const primary = [...root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.includes('检查更新'))
    expect(primary).toBeDefined()
    await act(async () => { primary!.click() })
    await flush()
    await vi.waitFor(() => {
      const status = root.querySelector('[data-updater-check-status="true"]')
      expect(status).not.toBeNull()
      expect(status?.textContent).toContain('前往官网下载')
    })
  })

  it('disables the primary button while an update check is in flight to prevent duplicate requests', async () => {
    let resolveCheck!: (response: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { resolveCheck = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    const root = await mount(createElement(BillingAccountStatusView, {
      projection: UPGRADE_PROJECTION,
      onSwitchPersonal: vi.fn(),
      onRefresh: vi.fn(),
      onOpenWebsite: vi.fn(),
    }))
    const primary = [...root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.includes('检查更新'))
    expect(primary).toBeDefined()
    await act(async () => { primary!.click() })
    const busyButton = [...root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent?.includes('正在检查更新'))
    expect(busyButton?.disabled).toBe(true)
    await act(async () => { busyButton!.click() })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const outcome: AppUpdaterActionOutcome = {
      state: 'ok',
      status: updaterStatus({ state: 'downloaded', availableVersion: '0.3.1' }) as never,
    }
    expect(outcome.state).toBe('ok')
    await act(async () => {
      resolveCheck(Response.json({ state: 'ok', status: updaterStatus({ state: 'downloaded', availableVersion: '0.3.1' }) }))
    })
    await flush()
    await vi.waitFor(() => {
      expect(root.querySelector('[data-updater-check-status="true"]')?.textContent).toContain('已下载完成')
    })
  })
})
