/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  GENERAL_SETTINGS_DEFAULTS,
  ONBOARDING_DEFAULTS,
  SHORTCUT_SETTINGS_DEFAULTS,
  USAGE_THRESHOLD_DEFAULTS,
  type OnboardingSettingsValues,
} from '../../src/appservice/contracts.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { UsageEntry } from '../../src/product/app/desktop/ui/sidebar-usage-entry.js'
import { OnboardingPage } from '../../src/product/app/desktop/settings/onboarding-page.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type {
  DevicePreferenceValues,
  DevicePreferencesController,
  DevicePreferencesRead,
} from '../../src/product/app/desktop/settings/device-preferences.js'
import type { InstanceCredentialController } from '../../src/product/app/desktop/settings/instance-credential.js'
import type { SettingsController, SettingsRead, SettingsState } from '../../src/product/app/desktop/settings/settings-controller.js'
import { ExternalKbScopeEdit } from '../../src/product/app/desktop/knowledge/external-kb-scope-edit.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client-readout-parsers.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(el: Element): Promise<void> {
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function makeSettingsController(initial: OnboardingSettingsValues): SettingsController {
  const stateValue: SettingsState = {
    general: GENERAL_SETTINGS_DEFAULTS,
    shortcuts: SHORTCUT_SETTINGS_DEFAULTS,
    usage: USAGE_THRESHOLD_DEFAULTS,
    onboarding: initial,
  }
  const read: SettingsRead = { kind: 'read', value: stateValue, savedAt: '2026-12-13T00:00:00.000Z' }
  return {
    snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
    subscribe: () => () => undefined,
    refresh: async () => read,
    save: async () => ({ outcome: 'saved', read }),
    saveOnboarding: async () => ({ outcome: 'saved', read }),
  }
}

function makeCredentialController(): InstanceCredentialController {
  return {
    read: async () => ({ kind: 'read', configured: false, source: null, writable: true }),
    save: async () => ({ kind: 'saved' }),
  }
}

const DEFAULT_PREFS: DevicePreferenceValues = {
  theme: 'light',
  language: 'zh',
  density: 'follow',
  fontStyle: 'sans',
  contentWidth: 'standard',
  terminalTheme: 'follow',
  fileIcons: 'product',
  iconAppearance: 'system',
  style: 'sage',
}

function makePreferencesController(initial: DevicePreferenceValues | null): DevicePreferencesController {
  let values = initial
  const listeners = new Set<(snap: ReturnType<DevicePreferencesController['snapshot']>) => void>()
  const makeRead = (): DevicePreferencesRead => values === null
    ? { kind: 'unavailable', code: 'device-preferences-unavailable' }
    : { kind: 'read', value: { requested: values, savedAt: '2026-12-13T00:00:00.000Z', effectiveTheme: values.theme === 'dark' ? 'dark' : 'light' } }
  const snapshot = (): ReturnType<DevicePreferencesController['snapshot']> => ({
    read: makeRead(),
    saving: false,
    lastSave: 'idle',
  })
  return {
    snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    refresh: async () => makeRead(),
    save: async (patch) => {
      if (values !== null) values = { ...values, ...patch }
      const snap = snapshot()
      for (const listener of listeners) listener(snap)
      return { outcome: values === null ? 'refused' : 'saved', read: makeRead() }
    },
  }
}

describe('Wave R1 shell alignment (Stitch 2.7)', () => {
  it('opens TaskTemplatesModal from HomeContent, filters by category and query, and inserts enriched prompt', async () => {
    const suggest = vi.fn()
    const container = mountElement(createElement(HomeContent, {
      suggest,
      onboardingProfile: { markets: ['德国'], channels: ['Amazon'], categories: ['母婴'] },
    }))

    const trigger = [...container.querySelectorAll('button')].find((btn) => btn.textContent?.includes('全部模板'))
    expect(trigger).toBeDefined()
    await click(trigger!)

    const dialog = container.querySelector('[role="dialog"][aria-label="任务模板库"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.querySelectorAll('.task-template-card').length).toBe(6)

    const legalTab = [...dialog!.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.includes('合规与法务'))
    expect(legalTab).toBeDefined()
    await click(legalTab!)
    expect(dialog!.querySelectorAll('.task-template-card').length).toBe(1)
    expect(dialog!.textContent).toContain('EU EPR 与 WEEE 前置核查')

    const allTab = [...dialog!.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.includes('全部 6'))
    await click(allTab!)
    const searchInput = dialog!.querySelector<HTMLInputElement>('input[aria-label="搜索模板名称或专家"]')!
    setInputValue(searchInput, '青崖')
    expect(dialog!.querySelectorAll('.task-template-card').length).toBe(2)

    const useButtons = [...dialog!.querySelectorAll('button')].filter((btn) => btn.textContent === '使用模板')
    await click(useButtons[0]!)
    expect(container.querySelector('[role="dialog"][aria-label="任务模板库"]')).toBeNull()
    expect(suggest).toHaveBeenCalledTimes(1)
    expect(suggest.mock.calls[0]![0]).toContain('德国站竞品格局拆解')
    expect(suggest.mock.calls[0]![0]).toContain('德国 · Amazon · 母婴')

    await click(trigger!)
    const reopened = container.querySelector('[role="dialog"][aria-label="任务模板库"]')!
    const blankBtn = [...reopened.querySelectorAll('button')].find((btn) => btn.textContent === '空白新建任务')!
    await click(blankBtn)
    expect(container.querySelector('[role="dialog"][aria-label="任务模板库"]')).toBeNull()
    expect(suggest).toHaveBeenCalledTimes(1)
  })

  it('renders CredentialGuideCard 03b status pill, keychain trust line, saving row, and refused/unreachable badges', async () => {
    let resolveSave!: (outcome: { readonly kind: 'saved' } | { readonly kind: 'refused'; readonly code: string } | { readonly kind: 'unreachable' }) => void
    const onSave = vi.fn(() => new Promise<{ readonly kind: 'saved' } | { readonly kind: 'refused'; readonly code: string } | { readonly kind: 'unreachable' }>((resolve) => {
      resolveSave = resolve
    }))

    const container = mountElement(createElement(HomeContent, {
      suggest: vi.fn(),
      credentialGuide: {
        onConfigure: vi.fn(),
        onDismiss: vi.fn(),
        onSave,
      },
    }))

    const guide = container.querySelector('[aria-label="API Key 配置引导"]')!
    expect(guide.textContent).toContain('未配置可用模型')
    expect(guide.textContent).toContain('仅保存在本机受保护凭据库，不写入前端状态或明文日志')
    expect(guide.textContent).toContain('保存并连接')

    const input = guide.querySelector<HTMLInputElement>('input[aria-label="DeepSeek API Key"]')!
    const submit = guide.querySelector<HTMLButtonElement>('button[aria-label="保存 API Key"]')!
    setInputValue(input, 'sk-test-secret-value')
    await click(submit)

    expect(guide.querySelector('[role="status"]')?.textContent).toContain('正在将密钥写入本机受保护凭据库')
    expect(submit.textContent).toContain('正在保存…')

    await act(async () => {
      resolveSave({ kind: 'refused', code: 'invalid-key' })
      await Promise.resolve()
    })
    expect(input.value).toBe('')
    const alert = guide.querySelector('[role="alert"]')!
    expect(alert.getAttribute('data-reason')).toBe('invalid-key')
    expect(alert.textContent).toContain('保存失败')

    setInputValue(input, 'sk-test-secret-value-2')
    await click(submit)
    await act(async () => {
      resolveSave({ kind: 'unreachable' })
      await Promise.resolve()
    })
    const unreachableAlert = guide.querySelector('[role="alert"]')!
    expect(unreachableAlert.getAttribute('data-reason')).toBe('unreachable')
    expect(unreachableAlert.textContent).toContain('连接失败')
  })

  it('renders 25b UsageEntry popover grid when facts exist and preserves empty/contract invariants', async () => {
    const rich = mountElement(createElement(UsageEntry, {
      monitor: {
        state: 'read',
        steps: { state: 'idle', observedRecords: 4 },
        usage: {
          uncachedInputTokens: 1200,
          outputTokens: 340,
          cacheReadTokens: 8000,
          cacheWriteTokens: null,
          at: '2026-12-13T08:00:00.000Z',
        },
        contextUsage: {
          systemTokens: 300,
          toolsTokens: 200,
          messageTokens: 700,
          at: '2026-12-13T08:00:00.000Z',
        },
      },
      onOpenUsage: vi.fn(),
    }))

    await click(rich.querySelector('button[aria-label="用量"]')!)
    const panel = rich.querySelector('#sidebar-usage-panel')!
    expect(panel.textContent).toContain('在线')
    expect(panel.querySelector('.usage-metric-grid')).not.toBeNull()
    expect(panel.textContent).toContain('1,200')
    expect(panel.textContent).toContain('8,000')
    expect(panel.querySelector('[aria-label="本轮 tokens"]')?.textContent).toBe('本轮 tokens：输入 1200 · 输出 340 · 缓存读 8000')
    expect(panel.querySelector('[aria-label="上下文构成"]')?.textContent).toBe('上下文构成：系统 300 · 工具 200 · 消息 700')
    expect(panel.textContent).not.toContain('套餐额度')
    expect(panel.textContent).not.toContain('资源包')

    await click(panel.querySelector('button[aria-label="关闭用量浮层"]')!)
    expect(rich.querySelector('#sidebar-usage-panel')).toBeNull()

    const empty = mountElement(createElement(UsageEntry, {}))
    await click(empty.querySelector('button[aria-label="用量"]')!)
    const emptyPanel = empty.querySelector('#sidebar-usage-panel')!
    expect(emptyPanel.textContent).toContain('待连接')
    expect(emptyPanel.textContent).toContain('暂无本轮实时用量 · 查看本地预估')
    expect(emptyPanel.querySelector('.usage-metric-grid')).toBeNull()
    expect(emptyPanel.textContent).not.toContain('套餐额度')
    expect(emptyPanel.textContent).not.toContain('资源包')
    expect(emptyPanel.textContent).not.toContain('本月额度统计即将推出')
  })

  it('defaults OnboardingPage style choice to fashion-editorial', async () => {
    const preferences = makePreferencesController(null)
    const container = mountElement(createElement(OnboardingPage, {
      controller: makeSettingsController(ONBOARDING_DEFAULTS),
      preferences,
      credential: makeCredentialController(),
      onFinished: vi.fn(),
    }))
    await flush()

    const darkRect = container.querySelector('[data-theme="dark"] rect')!
    expect(darkRect.getAttribute('fill')).toBe(resolveSageStyleTokens('fashion-editorial', 'dark').canvas)
  })

  it('mounts AppearanceLivePreview in AppearancePane and updates live when style changes', async () => {
    const controller = makePreferencesController(DEFAULT_PREFS)
    const container = mountElement(createElement(DesktopSettingsView, { controller }))
    await flush()

    const preview = container.querySelector('[aria-label="实时效果预览"]')!
    expect(preview).not.toBeNull()
    expect(preview.getAttribute('data-preview-style')).toBe('sage')
    expect(preview.textContent).toContain('天時')
    expect(preview.textContent).toContain('地利')
    expect(preview.textContent).toContain('人和')
    expect(preview.querySelectorAll('button').length).toBe(0)

    const electricCard = [...container.querySelectorAll('[role="radio"]')].find((el) => el.textContent?.includes('新锐 · 电光'))!
    await click(electricCard)
    await flush()

    const updatedPreview = container.querySelector('[aria-label="实时效果预览"]')!
    expect(updatedPreview.getAttribute('data-preview-style')).toBe('sharp-electric')
    expect(updatedPreview.textContent).toContain('配套头像包：iso')

    const unavailable = mountElement(createElement(DesktopSettingsView, {
      controller: makePreferencesController(null),
    }))
    await flush()
    expect(unavailable.querySelector('[aria-label="实时效果预览"]')).toBeNull()
  })

  it('enables ExternalKbScopeEdit 校验范围 button without validateRange prop and invokes backend validation', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'unsupported',
      reason: 'connector-not-online',
    }))
    vi.stubGlobal('fetch', fetchMock)

    const base: DesktopKnowledgeBase = {
      baseId: 'kb-r1',
      name: '欧洲法规库',
      kind: 'mcp',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 1,
      updatedAt: '2026-12-13T00:00:00.000Z',
      path: '/kb/kb-r1',
      mcpBinding: {
        mcpServerName: 'notion-kb',
        usageProtocol: '',
        unavailableFallbackText: '',
        ownershipScope: 'personal',
        sourceRange: {
          connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          rangeMode: 'scoped_containers',
          containerRefs: [{ externalId: 'page-eu-1', label: 'EPR 指南', isDynamicContainer: false }],
          validationState: 'pending',
        },
      },
    }

    const container = mountElement(createElement(ExternalKbScopeEdit, {
      base,
      onClose: vi.fn(),
    }))

    const validateBtn = container.querySelector<HTMLButtonElement>('button[aria-label="校验范围"]')!
    expect(validateBtn.disabled).toBe(false)

    await click(validateBtn)
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe('/.sage/cloud-commerce')
    expect(JSON.parse(String(init.body))).toMatchObject({
      action: 'knowledge-validate-range',
      baseId: 'kb-r1',
      connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
    expect(container.querySelector('[data-validation-state]')?.getAttribute('data-validation-state')).toBe('unsupported')
  })
})
