/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from '../../src/product/app/desktop/login-page.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { OnboardingPage } from '../../src/product/app/desktop/settings/onboarding-page.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import {
  GENERAL_SETTINGS_DEFAULTS,
  ONBOARDING_DEFAULTS,
  SHORTCUT_SETTINGS_DEFAULTS,
  USAGE_THRESHOLD_DEFAULTS,
  type OnboardingSettingsValues,
} from '../../src/appservice/contracts.js'
import {
  classifyDesktopState,
  type DesktopBootstrapRead,
  type DesktopOnboarding,
  type DesktopRead,
} from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { InstanceCredentialController } from '../../src/product/app/desktop/settings/instance-credential.js'
import type {
  SettingsController,
  SettingsRead,
  SettingsState,
} from '../../src/product/app/desktop/settings/settings-controller.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** S001 登录 + S002 首次引导 + 侧栏「检查更新」。These specs pin the lifecycle surfaces the
 *  locked Figma frames added: the signed-out front door, the three-step first-run guide riding
 *  the settings family, and the honest update affordance — none of which may fabricate state. */

const cleanups: Array<() => void> = []

const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const signedOutBootstrap = async (): Promise<DesktopBootstrapRead> => ({
  kind: 'read',
  state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', trialActive: true },
})
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const click = async (node: Element | HTMLElement): Promise<void> => {
  await act(async () => { (node as HTMLElement).click() })
}
const button = (scope: ParentNode, label: string): HTMLButtonElement => {
  const found = [...scope.querySelectorAll('button')].find((item) => item.getAttribute('aria-label') === label || item.textContent?.includes(label))
  expect(found, `button: ${label}`).toBeDefined()
  return found as HTMLButtonElement
}
const settle = async (): Promise<void> => { await act(async () => { await Promise.resolve() }) }

function settingsValue(onboarding: OnboardingSettingsValues): SettingsState {
  return {
    general: GENERAL_SETTINGS_DEFAULTS,
    shortcuts: SHORTCUT_SETTINGS_DEFAULTS,
    usage: USAGE_THRESHOLD_DEFAULTS,
    onboarding,
  }
}

/** A controller fake that keeps one onboarding record: refresh reads it, saveOnboarding merges
 *  the patch and reports the authoritative re-read — the same contract the real controller keeps. */
function fakeSettingsController(
  initial: OnboardingSettingsValues | 'unavailable',
  saves: Array<Record<string, unknown>>,
  outcome: 'saved' | 'refused' = 'saved',
): SettingsController {
  let record: OnboardingSettingsValues = initial === 'unavailable' ? ONBOARDING_DEFAULTS : initial
  // 'unavailable' must stay unavailable on refresh; saves still record what was attempted.
  const unavailable = initial === 'unavailable'
  let current: SettingsRead = unavailable
    ? { kind: 'unavailable', code: 'settings-unavailable' }
    : { kind: 'read', value: settingsValue(record), savedAt: null }
  return {
    snapshot: () => ({ read: current, saving: false, lastSave: 'idle' }),
    subscribe: () => () => undefined,
    refresh: async () => {
      current = unavailable
        ? { kind: 'unavailable', code: 'settings-unavailable' }
        : { kind: 'read', value: settingsValue(record), savedAt: '2026-11-11T00:00:00.000Z' }
      return current
    },
    save: async () => ({ outcome: 'refused', read: current }),
    saveOnboarding: async (patch) => {
      saves.push({ ...patch })
      if (outcome === 'saved' && !unavailable) record = { ...record, ...patch }
      current = unavailable
        ? { kind: 'unavailable', code: 'settings-unavailable' }
        : { kind: 'read', value: settingsValue(record), savedAt: '2026-11-11T00:00:00.000Z' }
      return { outcome: outcome === 'saved' && !unavailable ? 'saved' : 'refused', read: current }
    },
  }
}

/** W6: step 2 embeds the real InstanceCredentialCard, so specs inject the same narrow port
 *  the page wires — read states and save outcomes are the contract, not fetch shapes. */
function fakeCredentialController(configured = false): InstanceCredentialController {
  return {
    read: async () => configured
      ? { kind: 'read', configured: true, source: 'file', writable: true }
      : { kind: 'read', configured: false, source: null, writable: true },
    save: async () => ({ kind: 'saved' }),
  }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable', code: 'unavailable' })))
})
afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

describe('S001 登录页', () => {
  it('renders the locked copy and fires login/trial through explicit clicks only', async () => {
    const onLogin = vi.fn()
    const onTrial = vi.fn()
    const container = mountElement(createElement(LoginPage, { busy: false, notice: null, onLogin, onTrial, trialAvailable: true }))
    expect(container.querySelector('[data-sage-screen="S001"]')).not.toBeNull()
    expect(container.textContent).toContain('登录 Sage')
    expect(container.textContent).toContain('跨境卖家的 AI 经营助手多岗位专家协同工作台')
    expect(container.textContent).toContain('继续即表示同意《服务条款》与《隐私政策》。')
    // 2026-11-15: the trial entry is a full button with its consequence stated beside it.
    expect(container.textContent).toContain('先试用，不登录')
    expect(container.textContent).toContain('试用身份的任务和数据只保存在这台电脑上，不会上传。')
    // Stitch 2.7 (`app_01` / DESIGN.md:461): centered single-card frame with zero <aside>.
    expect(container.querySelector('aside')).toBeNull()
    expect(container.querySelector('header.first-run-brand')).not.toBeNull()
    // No request fires on mount — the OIDC act waits for the explicit CTA.
    expect(fetch).not.toHaveBeenCalled()
    await click(button(container, '使用账号登录'))
    expect(onLogin).toHaveBeenCalledTimes(1)
    await click(button(container, '先试用，不登录'))
    expect(onTrial).toHaveBeenCalledTimes(1)
  })

  it('disables the login CTA while the OIDC act is in flight and surfaces the notice', async () => {
    const container = mountElement(createElement(LoginPage, {
      busy: true, notice: '登录未受理（idp-unreachable）；本地状态未改变。', onLogin: vi.fn(), onTrial: vi.fn(), trialAvailable: true,
    }))
    const cta = button(container, '等待浏览器授权…')
    expect(cta.disabled).toBe(true)
    expect(container.querySelector('[role="status"]')?.textContent).toContain('idp-unreachable')
  })

  it('hides trial entry and guides login when the build has no active trial identity', () => {
    const onTrial = vi.fn()
    const container = mountElement(createElement(LoginPage, {
      busy: false, notice: null, onLogin: vi.fn(), onTrial, trialAvailable: false,
    }))
    expect(container.textContent).not.toContain('先试用，不登录')
    expect(container.textContent).not.toContain('或先在这台电脑上试用')
    expect(container.textContent).toContain('登录你的 Sage 账号，或使用本机密钥直连。')
    expect(container.textContent).toContain('本机版本不提供免登录试用')
    expect(container.textContent).toContain('使用本机密钥直连')
    expect(container.querySelector('[aria-label="先试用，不登录"]')).toBeNull()
    expect(onTrial).not.toHaveBeenCalled()
  })
})

describe('S002 首次引导', () => {
  it('hydrates the saved step and picks on the final step, then 完成 persists selections', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController({ ...ONBOARDING_DEFAULTS, step: 3, markets: ['美国'], channels: ['Amazon'] }, saves)
    const onFinished = vi.fn()
    const themeSaves: unknown[] = []
    const preferences: DevicePreferencesController = {
      ...inertPreferencesController,
      save: async (patch) => { themeSaves.push(patch); return { outcome: 'refused', read: unavailablePreferences } },
    }
    const container = mountElement(createElement(OnboardingPage, { controller, preferences, credential: fakeCredentialController(), onFinished }))
    await settle()

    // Hydrated at step 3 with the saved picks already pressed. Pick queries scope to
    // `.onboarding-groups` so preset chips (which mention the same option words) cannot match first.
    expect(container.textContent).toContain('第 3 步，共 3 步')
    expect(container.textContent).toContain('你的经营范围')
    const picks = container.querySelector('.onboarding-groups') as HTMLElement
    expect(button(picks, '美国').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '德国').getAttribute('aria-pressed')).toBe('false')

    await click(button(picks, 'Amazon'))
    await click(button(picks, '母婴'))
    await click(button(container, '完成'))
    await settle()
    expect(saves.at(-1)).toEqual({ completed: true, step: 3, markets: ['美国'], channels: [], categories: ['母婴'] })
    expect(onFinished).toHaveBeenCalledTimes(1)
  })

  it('GUI-03-A1: paints light, dark and system swatches from the selected style', async () => {
    const controller = fakeSettingsController(ONBOARDING_DEFAULTS, [])
    const saves: unknown[] = []
    const preferences: DevicePreferencesController = {
      ...inertPreferencesController,
      save: async patch => { saves.push(patch); return { outcome: 'refused', read: unavailablePreferences } },
    }
    const container = mountElement(createElement(OnboardingPage, { controller, preferences, credential: fakeCredentialController(), onFinished: vi.fn() }))
    await settle()
    await click(button(container, '时尚 · 编辑'))
    for (const base of ['light', 'dark'] as const) {
      const rect = container.querySelector(`[data-theme="${base}"] rect`)!
      expect(rect.getAttribute('fill')).toBe(resolveSageStyleTokens('fashion-editorial', base).canvas)
    }
    const systemRects = container.querySelectorAll('[data-theme="system"] g > rect:first-child')
    expect([...systemRects].map(rect => rect.getAttribute('fill'))).toEqual(['light', 'dark'].map(base => resolveSageStyleTokens('fashion-editorial', base as 'light' | 'dark').canvas))
    expect(saves).toEqual([{ style: 'fashion-editorial' }])
  })

  it('walks 欢迎 → 接通模型 → 业务 with a persisted transition at each step', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController(ONBOARDING_DEFAULTS, saves)
    const onFinished = vi.fn()
    const themeSaves: unknown[] = []
    const preferences: DevicePreferencesController = {
      ...inertPreferencesController,
      save: async (patch) => { themeSaves.push(patch); return { outcome: 'refused', read: unavailablePreferences } },
    }
    const container = mountElement(createElement(OnboardingPage, { controller, preferences, credential: fakeCredentialController(), onFinished }))
    await settle()

    // Step 1: welcome + theme. The theme pick writes device preferences, not the settings family.
    expect(container.textContent).toContain('第 1 步，共 3 步')
    expect(container.textContent).toContain('欢迎使用 Sage')
    await click(button(container, '深色'))
    expect(themeSaves).toEqual([{ theme: 'dark' }])
    await click(button(container, '下一步'))
    await settle()
    expect(saves.at(-1)).toEqual({ step: 2, markets: [], channels: [], categories: [] })
    expect(container.textContent).toContain('第 2 步，共 3 步')

    // Step 2: the credential card is the same surface the settings models pane renders.
    expect(container.textContent).toContain('连接 AI 模型')
    expect(container.textContent).toContain('未设置：填入 API Key 后才能调用模型。')
    await click(button(container, '下一步'))
    await settle()
    expect(saves.at(-1)).toEqual({ step: 3, markets: [], channels: [], categories: [] })
    expect(container.textContent).toContain('第 3 步，共 3 步')

    await click(button(container, '跳过'))
    await settle()
    expect(saves.at(-1)).toEqual({ completed: true, step: 3, markets: [], channels: [], categories: [] })
    expect(onFinished).toHaveBeenCalledTimes(1)
  })

  it('稍后再说 on the credential step advances without completing or dismissing the home guide', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController(ONBOARDING_DEFAULTS, saves)
    const onFinished = vi.fn()
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished,
    }))
    await settle()
    await click(button(container, '下一步'))
    await settle()
    await click(button(container, '稍后再说'))
    await settle()
    expect(container.textContent).toContain('第 3 步，共 3 步')
    expect(saves.at(-1)).toEqual({ step: 3, markets: [], channels: [], categories: [] })
    // The skip must not claim completion and must not write credentialPromptDismissed —
    // the home guide card stays the persistent entry (ADR-0507).
    expect(saves.at(-1)).not.toHaveProperty('completed')
    expect(saves.at(-1)).not.toHaveProperty('credentialPromptDismissed')
    expect(onFinished).not.toHaveBeenCalled()
  })

  it('shows the configured credential state and saves a key through the shared card', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController({ ...ONBOARDING_DEFAULTS, step: 2 }, saves)
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(true), onFinished: vi.fn(),
    }))
    await settle()
    expect(container.textContent).toContain('已设置（保存在本机）。')
    const input = container.querySelector('input[aria-label="实例 API Key 输入"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      setter?.call(input, 'sk-test-key-123')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(button(container, '保存实例 API Key'))
    await settle()
    expect(container.textContent).toContain('已保存')
  })

  it('使用其他模型服务 stays on step 2, expands same-screen options, and never marks completed', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController({ ...ONBOARDING_DEFAULTS, step: 2 }, saves)
    const onFinished = vi.fn()
    const onConfigureModels = vi.fn()
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished, onConfigureModels,
    }))
    await settle()
    const toggle = button(container, '使用其他模型服务')
    await click(toggle)
    await settle()
    expect(container.textContent).toContain('第 2 步，共 3 步')
    expect(saves.at(-1)).toEqual({ step: 2, markets: [], channels: [], categories: [] })
    expect(saves.at(-1)).not.toHaveProperty('completed')
    expect(onFinished).not.toHaveBeenCalled()
    expect(onConfigureModels).not.toHaveBeenCalled()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.getAttribute('aria-controls')).toBe('onboarding-other-models')
    const panel = container.querySelector('#onboarding-other-models')!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain('其他模型服务')
    expect(panel.textContent).toContain('阿里云百炼 - 中国')
    await click(button(panel, 'OpenAI'))
    expect(panel.textContent).toContain('已选择「OpenAI」')
    expect(container.textContent).toContain('第 2 步，共 3 步')
  })

  it('常用起点 fills all three pick lists and persists as ordinary selections', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController(ONBOARDING_DEFAULTS, saves)
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished: vi.fn(),
    }))
    await settle()
    await click(button(container, '下一步'))
    await settle()
    await click(button(container, '下一步'))
    await settle()
    await click(button(container, '独立站 · 欧洲 · 个护'))
    await settle()
    const picks = container.querySelector('.onboarding-groups') as HTMLElement
    expect(button(picks, '德国').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '英国').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '法国').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '独立站').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '个护美妆').getAttribute('aria-pressed')).toBe('true')
    expect(button(picks, '美国').getAttribute('aria-pressed')).toBe('false')
    await click(button(container, '完成'))
    await settle()
    expect(saves.at(-1)).toEqual({ completed: true, step: 3, markets: ['德国', '英国', '法国'], channels: ['独立站'], categories: ['个护美妆'] })
  })

  it('上一步 steps back and persists the lower step number', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController({ ...ONBOARDING_DEFAULTS, step: 3 }, saves)
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished: vi.fn(),
    }))
    await settle()
    await click(button(container, '上一步'))
    await settle()
    expect(container.textContent).toContain('第 2 步，共 3 步')
    expect(container.textContent).toContain('连接 AI 模型')
    expect(saves.at(-1)).toMatchObject({ step: 2 })
  })

  it('keeps walking when a transition save is refused, and says so', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController(ONBOARDING_DEFAULTS, saves, 'refused')
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished: vi.fn(),
    }))
    await settle()
    await click(button(container, '下一步'))
    await settle()
    expect(container.textContent).toContain('第 2 步，共 3 步')
    expect(container.querySelector('.onboarding-status')?.textContent).toContain('引导进度未能保存')
  })

  it('names an unreadable guide state and still lets the user walk it once', async () => {
    const saves: Array<Record<string, unknown>> = []
    const controller = fakeSettingsController('unavailable', saves)
    const container = mountElement(createElement(OnboardingPage, {
      controller, preferences: inertPreferencesController,
      credential: fakeCredentialController(), onFinished: vi.fn(),
    }))
    await settle()
    expect(container.querySelector('.onboarding-status')?.textContent).toContain('引导状态不可读')
    await click(button(container, '下一步'))
    await settle()
    expect(container.textContent).toContain('第 2 步，共 3 步')
  })
})

describe('S002 引导门禁（页面级）', () => {
  function mountDesktop(onboarding: DesktopOnboarding | undefined): { container: HTMLElement, stored: OnboardingSettingsValues, posts: Array<{ family?: string, patch?: Record<string, unknown> }> } {
    const stored: OnboardingSettingsValues = { ...ONBOARDING_DEFAULTS }
    const posts: Array<{ family?: string, patch?: Record<string, unknown> }> = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url !== '/.sage/settings') return Response.json({ state: 'unavailable', code: 'unavailable' })
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { family?: string, patch?: Record<string, unknown> }
        posts.push(body)
        if (body.family === 'onboarding' && body.patch) Object.assign(stored, body.patch)
        return Response.json({ state: 'saved', family: body.family ?? 'onboarding', savedAt: '2026-11-11T00:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        savedAt: '2026-11-11T00:00:00.000Z',
        families: {
                    general: {},
          shortcuts: { bindings: [] },
          usage: {},
          onboarding: stored,
        },
      })
    })
    vi.stubGlobal('fetch', fetcher)
    const readState = async (): Promise<DesktopRead> => classifyDesktopState({
      ...desktopSessionPayload(),
      matter: null,
      ...(onboarding === undefined ? {} : { onboarding }),
    })
    const container = mountElement(createElement(DesktopPage, {
      readState,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
    return { container, stored, posts }
  }

  it('shows the wizard only on a confirmed incomplete read, and returns to the shell after 完成', async () => {
    const { container, stored, posts } = mountDesktop({ state: 'read', completed: false })
    await settle()
    await settle()
    expect(container.querySelector('.onboarding-page')).not.toBeNull()
    expect(container.querySelector('.sage-desktop.product-window')).toBeNull()

    await click(button(container, '下一步'))
    await settle()
    await click(button(container, '下一步'))
    await settle()
    await click(button(container.querySelector('.onboarding-groups') as HTMLElement, '美国'))
    await click(button(container, '完成'))
    await settle()
    await settle()

    expect(stored.completed).toBe(true)
    expect(stored.markets).toEqual(['美国'])
    expect(posts.some((post) => post.family === 'onboarding')).toBe(true)
    expect(container.querySelector('.onboarding-page')).toBeNull()
    expect(container.querySelector('.sage-desktop.product-window')).not.toBeNull()
  })

  it.each<[string, DesktopOnboarding | undefined]>([
    ['completed', { state: 'read', completed: true }],
    ['unavailable', { state: 'unavailable', code: 'settings-unavailable' }],
    ['absent', undefined],
  ])('keeps the shell when the gate slot is %s', async (_label, onboarding) => {
    const { container } = mountDesktop(onboarding)
    await settle()
    await settle()
    expect(container.querySelector('.onboarding-page')).toBeNull()
    expect(container.querySelector('.sage-desktop.product-window')).not.toBeNull()
  })
})

describe('侧栏「检查更新」', () => {
  it('answers with the honest no-update-channel note and issues no update request', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'unavailable', code: 'unavailable' }))
    vi.stubGlobal('fetch', fetcher)
    const readState = async (): Promise<DesktopRead> => classifyDesktopState({ ...desktopSessionPayload(), matter: null })
    const container = mountElement(createElement(DesktopPage, {
      readState,
      readBootstrap: signedOutBootstrap,
      preferencesController: inertPreferencesController,
    }))
    await settle()
    // Signed-out opens S001; trial entry reaches the shell where the account menu lives.
    await click(button(container, '先试用，不登录'))
    await settle()
    await click(button(container, '账号与设置'))
    await click(button(container, '检查更新'))
    const note = container.querySelector('p.account-menu-status')
    expect(note?.textContent).toContain('暂不检查更新')
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('update'))).toBe(false)
  })
})
