/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ComposerHints } from '../../src/product/app/desktop/composer/composer-hints.js'
import { createSettingsController } from '../../src/product/app/desktop/settings/settings-controller.js'
import { UsageBillingPage } from '../../src/product/app/desktop/settings/usage-billing-page.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { describeReasonFamily } from '../../src/product/app/desktop/ui/reason-copy.js'
import { TOKEN_LIMIT_EXCEEDED_CODE } from '../../src/main/observability/token-limit-store.js'

const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})
async function mountJsx(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('NA-03 UI: ComposerHints banner, UsageBillingPage LocalTokenLimitsCard, and SettingsController', () => {
  it('renders ComposerHints warning banner and UsageBillingPage card with lowercase "本机 token 上限" copy and no "额度"/"Credits"', async () => {
    expect(describeReasonFamily(TOKEN_LIMIT_EXCEEDED_CODE)).toBe('已达到本机 token 上限，本次后台执行已停止')

    const unsetHints = await mountJsx(createElement(ComposerHints, {
      contextUsage: null,
      localTokenLimits: {
        state: 'read',
        status: 'unset',
        dailyTokenLimit: null,
        sessionTokenLimit: null,
        dailyTokens: 120,
        sessionTokens: 120,
        sessionScopeKey: 'm-1',
        exceededKinds: [],
        updatedAt: null,
        alerts: [],
      },
    }))
    expect(unsetHints.textContent).toBe('')

    const exceededHints = await mountJsx(createElement(ComposerHints, {
      contextUsage: null,
      localTokenLimits: {
        state: 'read',
        status: 'exceeded',
        dailyTokenLimit: 500,
        sessionTokenLimit: 500,
        dailyTokens: 600,
        sessionTokens: 600,
        sessionScopeKey: 'm-1',
        exceededKinds: ['daily', 'session'],
        updatedAt: '2026-12-01T10:00:00.000Z',
        alerts: [],
      },
    }))
    const alertEl = exceededHints.querySelector('[data-token-limit-alert="true"]')
    expect(alertEl?.textContent).toBe(DESKTOP_COPY.localTokenLimits.bannerBothExceeded)
    expect(alertEl?.textContent).not.toMatch(/额度|Credits|\bToken\b/u)

    const onSave = vi.fn(async () => ({
      outcome: 'saved' as const,
      read: { kind: 'unavailable' as const, code: null },
    }))
    const onRefresh = vi.fn()
    const usagePage = await mountJsx(createElement(UsageBillingPage, {
      usage: undefined,
      navigate: () => undefined,
      onRefreshState: onRefresh,
      settings: {
        snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
        subscribe: () => () => undefined,
        refresh: async () => ({ kind: 'unavailable', code: null }),
        saveLocalTokenLimits: onSave,
      },
      localTokenLimits: {
        state: 'unavailable',
        status: 'unavailable',
        reason: 'run-telemetry-unavailable',
        dailyTokenLimit: 1000,
        sessionTokenLimit: null,
        dailyTokens: null,
        sessionTokens: null,
        sessionScopeKey: null,
        exceededKinds: [],
        updatedAt: null,
        alerts: [],
      },
    }))

    const card = usagePage.querySelector('[data-local-token-limits="true"]')
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain(DESKTOP_COPY.localTokenLimits.cardTitle)
    expect(card?.textContent).toContain(DESKTOP_COPY.localTokenLimits.unavailableNote)
    expect(card?.textContent).not.toMatch(/额度|Credits|\bToken\b/u)

    const saveBtn = Array.from(card!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '保存上限')
    expect(saveBtn).toBeDefined()
    await act(async () => { saveBtn!.click() })
    expect(onSave).toHaveBeenCalledWith({ dailyTokenLimit: 1000, sessionTokenLimit: null })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('GUI-04-C F07-01: does not render an editable empty card before the limit slot is read', async () => {
    const onSave = vi.fn(async () => ({ outcome: 'saved' as const, read: { kind: 'unavailable' as const, code: null } }))
    const page = await mountJsx(createElement(UsageBillingPage, {
      usage: undefined,
      navigate: () => undefined,
      onRefreshState: () => undefined,
      settings: {
        snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
        subscribe: () => () => undefined,
        refresh: async () => ({ kind: 'unavailable', code: null }),
        saveLocalTokenLimits: onSave,
      },
      localTokenLimits: undefined,
    }))
    const card = page.querySelector('[data-local-token-limits="true"]')!
    const inputs = [...card.querySelectorAll<HTMLInputElement>('input')]
    expect(inputs.every((input) => input.disabled)).toBe(true)
    const save = [...card.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === '保存上限')!
    expect(save.disabled).toBe(true)
    expect(card.textContent).toContain(DESKTOP_COPY.localTokenLimits.pendingNote)
    expect(card.textContent).not.toContain(DESKTOP_COPY.localTokenLimits.unsetNote)
  })

  it('posts { family: "tokenLimits", patch } through createSettingsController.saveLocalTokenLimits', async () => {
    const requests: Array<{ url: string; method?: string; body?: unknown }> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : String(input)
      requests.push({ url, method: init?.method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
      if (init?.method === 'POST') {
        return Response.json({ state: 'saved', family: 'tokenLimits', savedAt: '2026-12-01T11:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        savedAt: '2026-12-01T11:00:00.000Z',
        families: {
          general: {}, shortcuts: {}, usage: {}, onboarding: {}, notifications: {},
        },
      })
    })
    const controller = createSettingsController({ fetcher: fetchMock as unknown as typeof fetch })
    const res = await controller.saveLocalTokenLimits!({ dailyTokenLimit: null, sessionTokenLimit: 600 })
    expect(res.outcome).toBe('saved')
    expect(requests[0]).toEqual({
      url: '/.sage/settings',
      method: 'POST',
      body: { family: 'tokenLimits', patch: { dailyTokenLimit: null, sessionTokenLimit: 600 } },
    })
    expect(requests[1]).toMatchObject({ url: '/.sage/settings', method: 'GET' })
  })
  it('T-W1-04 A2/A4: scope sentence precedes every number, and the 75/90 watermarks read the real ratio', async () => {
    const page = await mountJsx(createElement(UsageBillingPage, {
      usage: { state: 'read', plan: { remaining: 3240, total: 5000 }, resources: { remaining: 800, total: 1000 }, readAt: '2026-12-12T00:00:00.000Z' },
      tokens: { state: 'read', pressureTokens: 78, contextWindow: 100, readAt: '2026-12-12T00:00:00.000Z' },
    }))
    // A2：声明必须在页面上，且「本地参考估算」与「云端账户」同一句。
    expect(page.textContent).toContain('本地参考估算 · 实际扣费以云端账户为准')
    // A4：78% 只触发 75% 档，90% 档保持未触发。
    const marks = [...page.querySelectorAll<HTMLElement>('.usage-watermark')]
    expect(marks.map((m) => m.textContent)).toEqual(['75% 预警', '90% 预警'])
    expect(marks[0]!.getAttribute('data-triggered')).toBe('true')
    expect(marks[1]!.getAttribute('data-triggered')).toBeNull()
    const current = page.querySelector('.usage-watermark-current')
    expect(current?.textContent).toBe('78% · 琥珀预警')
    expect(current?.getAttribute('data-triggered')).toBe('true')
  })

  it('T-W1-04 A4: no ratio, no watermark — a missing reading is never rendered as 0%', async () => {
    const page = await mountJsx(createElement(UsageBillingPage, {
      usage: undefined,
      tokens: { state: 'read', pressureTokens: null, contextWindow: null, readAt: '2026-12-12T00:00:00.000Z' },
    }))
    expect(page.querySelector('.usage-watermarks')).toBeNull()
    // 但声明仍在：作用域说明不依赖任何读数。
    expect(page.textContent).toContain('本地参考估算 · 实际扣费以云端账户为准')
  })
})
