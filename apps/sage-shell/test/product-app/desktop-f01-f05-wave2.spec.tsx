/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GENERAL_SETTINGS_DEFAULTS, ONBOARDING_DEFAULTS, SHORTCUT_SETTINGS_DEFAULTS, USAGE_THRESHOLD_DEFAULTS } from '../../src/appservice/contracts.js'
import { rankHomeSuggestions } from '../../src/product/app/desktop/desktop-home-content.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { SearchPage } from '../../src/product/app/desktop/knowledge/monitor-and-search-pages.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { OnboardingPage } from '../../src/product/app/desktop/settings/onboarding-page.js'
import { SEARCH_FILTERS } from '../../src/product/app/desktop/knowledge/search-federated.js'
import type { SettingsController, SettingsRead } from '../../src/product/app/desktop/settings/settings-controller.js'

const cleanups: Array<() => void> = []
const fetchMock = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave 2 UI closure: F01 (5 named styles & onboarding affinity) + F05 (9-category search, Document Detail & citation-disabled states)', () => {
  it('F01: OnboardingPage renders the 5 Figma named style cards and persists style selection, while rankHomeSuggestions orders prompts by business affinity', async () => {
    const prefSaves: unknown[] = []
    const preferences: DevicePreferencesController = {
      snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: async () => ({ kind: 'unavailable', code: null }),
      save: async (patch) => { prefSaves.push(patch); return { outcome: 'refused', read: { kind: 'unavailable', code: null } } },
    }
    const read: SettingsRead = {
      kind: 'read',
      savedAt: null,
      value: {
        general: GENERAL_SETTINGS_DEFAULTS,
        shortcuts: SHORTCUT_SETTINGS_DEFAULTS,
        usage: USAGE_THRESHOLD_DEFAULTS,
        onboarding: ONBOARDING_DEFAULTS,
      },
    }
    const settings: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: async () => read,
      save: async () => ({ outcome: 'refused', read }),
      saveOnboarding: async () => ({ outcome: 'saved', read }),
    }
    const container = mount(createElement(OnboardingPage, {
      controller: settings,
      preferences,
      credential: { read: async () => ({ kind: 'read', configured: false, source: null, writable: true }), save: async () => ({ kind: 'saved' }) },
      onFinished: () => {},
    }))
    await act(async () => { await Promise.resolve() })

    for (const label of ['商务 · 稳重', '新锐 · 电光', '时尚 · 编辑', '舒适 · 易读', '极简 · 专注']) {
      expect(container.textContent).toContain(label)
    }
    const sharpBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '新锐 · 电光')!
    await act(async () => { sharpBtn.click() })
    expect(prefSaves).toEqual([{ style: 'sharp-electric' }])

    // Verify onboarding affinity ordering on HomeContent suggestions
    const tiktokRanked = rankHomeSuggestions({ markets: [], channels: ['TikTok Shop'], categories: ['个护美妆'] })
    expect(tiktokRanked[0]?.label).toBe('为新品写一份达人合作 brief')
  })

  it('F05: SearchPage exposes all 9 Figma categories, Tab cycles categories, and failed sources expose independent [重试]', async () => {
    expect(SEARCH_FILTERS.map((f) => f.label)).toEqual([
      '全部', '事项', '会话', '资料', '专家', '技能', '成果', '收件', '页面',
    ])
    const onRetrySource = vi.fn()
    const container = mount(createElement(SearchPage, {
      navigate: () => {},
      federated: {
        readoutKnowledge: { state: 'unavailable', reason: 'knowledge-store-unavailable' },
        onRetrySource,
      },
    }))
    const tabs = [...container.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(9)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')

    const input = container.querySelector('textarea[aria-label="搜索查询"]')!
    input.focus()
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')

    // Switch to 资料 tab with query -> unavailable knowledge source shows independent [重试] without breaking 专家 tab
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '合规')
    act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    const kbTab = tabs.find((t) => t.getAttribute('aria-label') === '资料')!
    act(() => { (kbTab as HTMLElement).click() })
    const retryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="重试 资料"]')
    expect(retryBtn).not.toBeNull()
    act(() => { retryBtn!.click() })
    expect(onRetrySource).toHaveBeenCalledTimes(1)
  })

  it('F05: KnowledgePage opens Frame 41 资料详情 with page count, 被引用次数, and toggles 引用关闭态', async () => {
    const baseItem = {
      baseId: 'kb-de-01',
      name: '德国合规手册',
      scope: 'user' as const,
      workspaceRefs: [],
      documentCount: 1,
      updatedAt: '2026-11-22T00:00:00.000Z',
      path: '/sage/knowledge/bases/kb-de-01',
      citationEnabled: true,
    }
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/.sage/knowledge/detail')) {
        return new Response(JSON.stringify({
          state: 'read',
          base: baseItem,
          entries: [{
            entryId: 'ent-01',
            baseId: 'kb-de-01',
            title: 'LUCID包装法细则.md · 1',
            content: '【文档：LUCID包装法细则.md】\n德国跨境卖家必须在发货前完成包装登记。',
            createdAt: '2026-11-22T00:00:00.000Z',
            sourceRef: 'file:abc#1',
            citationEnabled: false,
            citationCount: 4,
          }],
        }), { status: 200 })
      }
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') {
        return new Response(JSON.stringify({ state: 'saved', baseId: 'kb-de-01', savedAt: '2026-11-22T01:00:00.000Z' }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'unavailable' }), { status: 200 })
    })

    const container = mount(createElement(KnowledgePage, {
      readoutKnowledge: { state: 'read', bases: [baseItem], repoWiki: { projects: [] } },
      workspaces: [],
    }))
    // Open base
    const cardBtn = container.querySelector<HTMLElement>('[data-knowledge-base-id="kb-de-01"] [role="button"], [data-knowledge-base-id="kb-de-01"] .extension-card-main, [data-knowledge-base-id="kb-de-01"] button')!
    await act(async () => { cardBtn.click(); await Promise.resolve() })

    // Open Frame 41 资料详情
    const docBtn = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('资料详情 '))!
    expect(docBtn).toBeDefined()
    await act(async () => { docBtn.click() })

    expect(container.textContent).toContain('被引用 4 次')
    expect(container.textContent).toContain('引用关闭态')
    expect(container.textContent).toContain('预估页数')

    const toggleSwitch = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label^="切换资料引用"]')!
    expect(toggleSwitch.getAttribute('aria-checked')).toBe('false')
    await act(async () => { toggleSwitch.click(); await Promise.resolve() })
    const postCalls = fetchMock.mock.calls.filter(([u, init]) => u === '/.sage/knowledge/bases' && init?.method === 'POST')
    expect(postCalls).toHaveLength(1)
    expect(JSON.parse(postCalls[0]![1]!.body as string)).toEqual({
      kind: 'citation-toggle',
      baseId: 'kb-de-01',
      entryId: 'ent-01',
      citationEnabled: true,
    })
  })
})
