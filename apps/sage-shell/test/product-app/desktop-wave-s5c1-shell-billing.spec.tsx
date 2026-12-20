/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ACCESSIBILITY_SETTINGS_DEFAULTS,
  GENERAL_SETTINGS_DEFAULTS,
  NOTIFICATION_SETTINGS_DEFAULTS,
  ONBOARDING_DEFAULTS,
  SHORTCUT_SETTINGS_DEFAULTS,
  UI_SESSION_SETTINGS_DEFAULTS,
  parseUsageThresholdPatch,
  readUsageThresholdValues,
  type UsageThresholdValues,
} from '../../src/appservice/contracts.js'
import { FirstRunFrame } from '../../src/product/app/desktop/first-run-frame.js'
import { LoginPage } from '../../src/product/app/desktop/login-page.js'
import { StartupSecurityGateModal } from '../../src/product/app/desktop/ui/startup-security-gate-modal.js'
import { SessionComposerSlot } from '../../src/product/app/desktop/session/session-composer-slot.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { AccountEntry } from '../../src/product/app/desktop/ui/sidebar-account-entry.js'
import { ToplineUpdaterPill } from '../../src/product/app/desktop/ui/topline-updater-pill.js'
import { UsageBillingPage } from '../../src/product/app/desktop/settings/usage-billing-page.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { SettingsController, SettingsControllerSnapshot } from '../../src/product/app/desktop/settings/settings-controller.js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

const inertPreferences: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

describe('Wave S5C-1 Steps 1-2: FirstRunFrame single-card & StartupSecurityGateModal', () => {
  it('removes <aside> from FirstRunFrame and keeps contiguous tagline in centered header', async () => {
    const container = await mount(createElement(FirstRunFrame, {
      screen: 'S001',
      className: 'login-page',
    }, createElement('div', null, 'panel')))

    expect(container.querySelector('aside')).toBeNull()
    expect(container.querySelector('main.first-run-main')).not.toBeNull()
    const header = container.querySelector('header.first-run-brand')
    expect(header).not.toBeNull()
    expect(header?.textContent).toContain('跨境卖家的 AI 经营助手多岗位专家协同工作台')

    const loginContainer = await mount(createElement(LoginPage, {
      busy: false,
      notice: null,
      onLogin: () => undefined,
      onTrial: () => undefined, trialAvailable: true,
    }))
    expect(loginContainer.querySelector('aside')).toBeNull()
    expect(loginContainer.textContent).toContain('跨境卖家的 AI 经营助手多岗位专家协同工作台')
  })

  it('renders StartupSecurityGateModal without leaking raw code in prose and wires switch/reveal/exit', async () => {
    const onSwitchDataDir = vi.fn()
    const onRevealDataRoot = vi.fn()
    const onExit = vi.fn()
    const container = await mount(createElement(StartupSecurityGateModal, {
      code: 'root-owner-invalid',
      rootPath: '/Users/demo/Library/Application Support/Sage',
      onSwitchDataDir,
      onRevealDataRoot,
      onExit,
    }))

    const root = container.ownerDocument.body
    expect(root.querySelector('[data-gate-code="root-owner-invalid"]')).not.toBeNull()
    expect(root.querySelector('#startup-gate-title')?.textContent).toBe('无法验证此数据目录归属')
    const paragraphs = [...root.querySelectorAll('p.page-note')].map((p) => p.textContent ?? '').join(' ')
    expect(paragraphs).not.toContain('root-owner-invalid')
    const detail = root.querySelector('details[data-tech-detail="true"]')!
    expect(detail.textContent).toContain('root-owner-invalid')

    await click(root.querySelector('button[aria-label="切换数据目录"]'))
    await click(root.querySelector('button[aria-label="打开数据目录"]'))
    await click(root.querySelector('button[aria-label="退出"]'))
    expect(onSwitchDataDir).toHaveBeenCalledTimes(1)
    expect(onRevealDataRoot).toHaveBeenCalledTimes(1)
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('never leaks raw reason inside root-startup-gate root-owner-invalid dialog detail', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/main/shell/root-startup-gate.ts'), 'utf8')
    const ownerInvalidBlock = src.slice(src.indexOf("case 'root-owner-invalid':"), src.indexOf("case 'root-mixed-state':"))
    expect(ownerInvalidBlock).not.toContain('${reason}')
  })
})

describe('Wave S5C-1 Step 3: Local quota exhausted blocking & paused input indicator', () => {
  it('blocks composer when localTokenLimits.status === "exceeded", renders paused input bar, and wires onResumeAfterQuota', async () => {
    const onOpenBilling = vi.fn()
    const onResumeAfterQuota = vi.fn()
    const modelRoutesController = createModelRoutesController({
      refresh: () => undefined,
      navigateToSettings: () => undefined,
    })

    const container = await mount(createElement(SessionComposerSlot, {
      draft: '继续分析德国站选品',
      changeDraft: () => undefined,
      notice: null,
      setNotice: () => undefined,
      navigate: () => undefined,
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: true,
      executing: false,
      paused: false,
      contextUsage: null,
      localTokenLimits: {
        state: 'read',
        dailyTokenLimit: 1000,
        sessionTokenLimit: null,
        dailyTokens: 1200,
        sessionTokens: 300,
        status: 'exceeded',
        alertKind: 'daily',
      },
      matterRef: 'matter:local-quota',
      onAction: () => undefined,
      modelRoutesController,
      onConfigureModels: () => undefined,
      onOpenBilling,
      onResumeAfterQuota,
    }))

    expect(container.querySelector('[data-estimate-variant="quota-exhausted"]')?.textContent).toContain('本机用量已达上限')
    expect(container.querySelector('textarea')).toBeNull()
    const pausedInput = container.querySelector<HTMLInputElement>('input[aria-label="额度恢复后可继续输入"]')
    expect(pausedInput?.disabled).toBe(true)
    expect(pausedInput?.readOnly).toBe(true)

    const resumeBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '调整后继续')!
    await click(resumeBtn)
    expect(onResumeAfterQuota).toHaveBeenCalledTimes(1)
  })
})

describe('Wave S5C-1 Step 4: Sidebar AccountEntry & ToplineUpdaterPill', () => {
  it('renders round tokens in footer summary, 帮助与诊断 shortcut, ⌘, hint, and actionable updater pills', async () => {
    const onOpenSettingsPane = vi.fn()
    const navigate = vi.fn()

    const container = await mount(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'system', density: 'comfortable' } },
        busy: false,
        onAction: async () => undefined,
        onRefresh: async () => undefined,
      },
      navigate,
      preferences: inertPreferences,
      monitor: {
        state: 'read',
        steps: { state: 'read', observedRecords: 3 },
        usage: { uncachedInputTokens: 1200, outputTokens: 350, cacheReadTokens: 0, cacheWriteTokens: 0, at: '2026-12-13T00:00:00.000Z' },
      },
      diagnostics: {
        appVersion: '0.2.6',
        harnessVersion: '1.0.0',
        profileGeneration: '1',
        manifestSha256Short: 'abc1234',
      },
      onOpenSettingsPane,
    }))

    const opener = container.querySelector('button[aria-label="账号与设置"]')!
    expect(opener.textContent).toContain('已登录 · 本期 1,550')

    await click(opener)
    const menu = container.querySelector('#sage-account-menu')!
    expect(menu.textContent).toContain('检查更新 v0.2.6')
    expect(menu.textContent).toContain('⌘,')

    await click(menu.querySelector('button[aria-label="帮助与诊断"]'))
    expect(onOpenSettingsPane).toHaveBeenCalledWith('diagnostics')

    const onOpenAbout = vi.fn()
    const idle = await mount(createElement(ToplineUpdaterPill, {
      updater: { state: 'up-to-date', currentVersion: '0.2.6', availableVersion: null, lastCheckedAt: null, message: null },
      onOpenAbout,
    }))
    expect(idle.querySelector('button')).toBeNull()

    const ready = await mount(createElement(ToplineUpdaterPill, {
      updater: { state: 'downloaded', currentVersion: '0.2.5', availableVersion: '0.2.6', lastCheckedAt: null, message: null },
      onOpenAbout,
    }))
    const pill = ready.querySelector<HTMLButtonElement>('button[data-updater-pill="downloaded"]')!
    expect(pill.textContent).toBe('更新已就绪 v0.2.6')
    await click(pill)
    expect(ready.querySelector('[role="dialog"][aria-label="确认重启更新"]')).not.toBeNull()
    expect(onOpenAbout).not.toHaveBeenCalled()
  })
})

describe('Wave S5C-1 Step 5: Persisted contextWarningPercent & TopupConfirmModal', () => {
  it('validates and persists contextWarningPercent: 75 | 90 while omitting key when unset', () => {
    expect(readUsageThresholdValues({ planRemainingPercent: 25, resourcesRemainingPercent: 10 }))
      .toEqual({ planRemainingPercent: 25, resourcesRemainingPercent: 10 })
    expect(readUsageThresholdValues({ planRemainingPercent: 25, resourcesRemainingPercent: 10, contextWarningPercent: 90 }))
      .toEqual({ planRemainingPercent: 25, resourcesRemainingPercent: 10, contextWarningPercent: 90 })
    expect(parseUsageThresholdPatch({ contextWarningPercent: 90 })).toEqual({ contextWarningPercent: 90 })
    expect(parseUsageThresholdPatch({ contextWarningPercent: 80 })).toBeUndefined()
  })

  it('persists 90% watermark click and opens TopupConfirmModal posting /.sage/cloud-commerce open-website', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'cloud-not-configured' })))

    let usage: UsageThresholdValues = { planRemainingPercent: null, resourcesRemainingPercent: null, contextWarningPercent: 75 }
    const listeners = new Set<(snap: SettingsControllerSnapshot) => void>()
    const snap = (): SettingsControllerSnapshot => ({
      read: {
        kind: 'read',
        savedAt: '2026-12-13T00:00:00.000Z',
        value: {
          general: GENERAL_SETTINGS_DEFAULTS,
          shortcuts: SHORTCUT_SETTINGS_DEFAULTS,
          usage,
          onboarding: ONBOARDING_DEFAULTS,
          notifications: NOTIFICATION_SETTINGS_DEFAULTS,
          accessibility: ACCESSIBILITY_SETTINGS_DEFAULTS,
          uiSession: UI_SESSION_SETTINGS_DEFAULTS,
        },
      },
      saving: false,
      lastSave: 'saved',
    })
    const saveUsageThresholds = vi.fn(async (patch: Partial<UsageThresholdValues>) => {
      usage = { ...usage, ...patch }
      const next = snap()
      for (const listener of listeners) listener(next)
      return { outcome: 'saved' as const, read: next.read }
    })
    const settings: SettingsController = {
      snapshot: snap,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      refresh: async () => snap().read,
      saveUsageThresholds,
    }

    const page = await mount(createElement(UsageBillingPage, {
      usage: { state: 'read', plan: { remaining: 320, total: 1000 }, resources: { remaining: 50, total: 100 }, readAt: '2026-12-13T00:00:00.000Z' },
      tokens: { state: 'read', pressureTokens: 80, contextWindow: 100, readAt: '2026-12-13T00:00:00.000Z' },
      settings,
    }))

    expect(page.querySelector('.usage-watermark-current')?.textContent).toBe('80% · 琥珀预警')
    const mark90 = [...page.querySelectorAll<HTMLButtonElement>('button.usage-watermark')].find((b) => b.textContent === '90% 预警')!
    await click(mark90)
    expect(saveUsageThresholds).toHaveBeenCalledWith({ contextWarningPercent: 90 })
    expect(page.querySelector('.usage-watermark-current')?.textContent).toBe('80%')

    await click(page.querySelector('button[aria-label="前往官网加购额度"]'))
    const modal = page.ownerDocument.body.querySelector('[role="dialog"][aria-label="加购与充值确认"]')!
    expect(modal.textContent).toContain('320 / 1000')
    await click(modal.querySelector('button[aria-label="前往官网加购"]'))
    expect(modal.querySelector('[data-reason="cloud-not-configured"]')).not.toBeNull()
  })
})
