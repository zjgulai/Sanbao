/** @vitest-environment jsdom */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  GENERAL_SETTINGS_DEFAULTS,
  NOTIFICATION_DEFAULTS,
  ONBOARDING_DEFAULTS,
  UI_SESSION_SETTINGS_DEFAULTS,
  parseNotificationPatch,
  parseOnboardingPatch,
  parseUiSessionPatch,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readUiSessionSettingsValues,
} from '../../src/appservice/contracts.js'
import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import { handleSageServiceRequest } from '../../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../../src/main/app-service.js'
import { createKnowledgeAndCollaborationWiring } from '../../src/main/main-collaboration-knowledge-wiring.js'
import { mutateMemoryStore, readMemoryStore } from '../../src/main/memory/memory-store.js'
import type { SagePaths } from '../../src/profile/paths.js'
import { createDiagnosticBundle, isDiagnosticBundle } from '../../src/main/settings/diagnostics-bundle.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DiagnosticsExportSection } from '../../src/product/app/desktop/settings/diagnostics-export-section.js'
import { EnterprisePane } from '../../src/product/app/desktop/settings/enterprise-pane.js'
import { ModelStrategySection } from '../../src/product/app/desktop/settings/settings-model-strategy-section.js'
import { NotificationsPane } from '../../src/product/app/desktop/settings/settings-notifications-pane.js'
import { ProfilePane } from '../../src/product/app/desktop/settings/settings-profile-pane.js'
import { SettingsSandboxCompanionsSection } from '../../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'
import { ShortcutsPane } from '../../src/product/app/desktop/settings/settings-shortcuts.js'
import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import { SettingsUpdaterSection } from '../../src/product/app/desktop/settings/settings-updater-section.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { createSettingsController, type SettingsController, type SettingsRead } from '../../src/product/app/desktop/settings/settings-controller.js'
import { explainRefusal } from '../../src/product/app/desktop/ui/reason-copy.js'

const cleanups: Array<() => void> = []
const tempDirs: string[] = []

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-s5c2-'))
  tempDirs.push(dir)
  return dir
}

const unavailablePrefs = { kind: 'unavailable' as const, code: null }
const inertPrefsController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePrefs, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePrefs,
  save: async () => ({ outcome: 'refused', read: unavailablePrefs }),
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mountNode(element: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function makeSettingsController(overrides: Partial<SettingsController> = {}): SettingsController {
  const read: SettingsRead = {
    kind: 'read',
    savedAt: '2026-12-13T00:00:00.000Z',
    value: {
      general: { ...GENERAL_SETTINGS_DEFAULTS },
      shortcuts: { bindings: [] },
      usage: { planRemainingPercent: null, resourcesRemainingPercent: null },
      onboarding: { ...ONBOARDING_DEFAULTS },
      notifications: { ...NOTIFICATION_DEFAULTS },
      accessibility: { textScale: 'standard' },
      uiSession: { ...UI_SESSION_SETTINGS_DEFAULTS },
    },
  }
  return {
    snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
    subscribe: () => () => undefined,
    refresh: vi.fn(async () => read),
    ...overrides,
  }
}

describe('Wave S5C-2 contracts & main-process persistence', () => {
  it('round-trips optional Onboarding, Notification and UiSession S5C-2 fields while keeping clean defaults', () => {
    expect(readOnboardingSettingsValues({})).toEqual(ONBOARDING_DEFAULTS)
    expect(parseOnboardingPatch({ roleTitle: '欧洲运营主管', defaultCurrency: 'EUR' })).toEqual({
      roleTitle: '欧洲运营主管',
      defaultCurrency: 'EUR',
    })
    expect(readOnboardingSettingsValues({ roleTitle: ' 欧洲运营主管 ', defaultCurrency: 'EUR' })).toMatchObject({
      roleTitle: '欧洲运营主管',
      defaultCurrency: 'EUR',
    })
    expect(parseOnboardingPatch({ defaultCurrency: 'DOGE' })).toBeUndefined()

    expect(readNotificationSettingsValues({})).toEqual(NOTIFICATION_DEFAULTS)
    expect(parseNotificationPatch({ feishuForwardAfter3m: true })).toEqual({ feishuForwardAfter3m: true })
    expect(readNotificationSettingsValues({ feishuForwardAfter3m: true }).feishuForwardAfter3m).toBe(true)

    expect(readUiSessionSettingsValues({})).toEqual(UI_SESSION_SETTINGS_DEFAULTS)
    const patch = parseUiSessionPatch({
      modelRoutingStrategy: 'deep',
      stageModelPrefs: { primary: 'deepseek/deepseek-reasoner', structuredData: '' },
      securityTouchIdConfirm: true,
      securityNewDeviceAlert: false,
      securityIdleLock15m: true,
      updateChannel: 'beta',
      globalQuickLaunchShortcut: '⌘ + Shift + Space',
    })
    expect(patch).toEqual({
      modelRoutingStrategy: 'deep',
      stageModelPrefs: { primary: 'deepseek/deepseek-reasoner' },
      securityTouchIdConfirm: true,
      securityNewDeviceAlert: false,
      securityIdleLock15m: true,
      updateChannel: 'beta',
      globalQuickLaunchShortcut: '⌘ + Shift + Space',
    })
    expect(readUiSessionSettingsValues(patch)).toMatchObject(patch!)
    expect(parseUiSessionPatch({ modelRoutingStrategy: 'turbo' })).toBeUndefined()
    expect(parseUiSessionPatch({ updateChannel: 'nightly' })).toBeUndefined()
  })

  it('persists promptOnNewMemory and clears all items via mutateMemoryStore & route-skeleton', async () => {
    const root = freshDir()
    mkdirSync(join(root, 'memory'), { recursive: true })
    expect(mutateMemoryStore(root, { kind: 'item-create', category: 'about-me', content: '德国站为主' }).state).toBe('saved')
    expect(mutateMemoryStore(root, { kind: 'item-create', category: 'lessons', content: '检查 EPR' }).state).toBe('saved')
    expect(mutateMemoryStore(root, { kind: 'settings-update', promptOnNewMemory: false }).state).toBe('saved')

    const before = readMemoryStore(root)
    expect(before.state).toBe('read')
    if (before.state === 'read') {
      expect(before.items).toHaveLength(2)
      expect(before.settings.promptOnNewMemory).toBe(false)
    }

    const wiring = createKnowledgeAndCollaborationWiring({ root } as SagePaths)
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 's5c2-mem' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1, trustedOrigin: 'dsh-app://app' }) as never,
      ...wiring.memoryWiring,
    })

    const res = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'items-clear-all' }),
      }),
      { callerBinding: { correlation: 's5c2-mem' }, providers },
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ state: 'saved', id: 'all' })
    const after = readMemoryStore(root)
    expect(after.state === 'read' ? after.items : null).toEqual([])
  })

  it('emits 10 valid health checks in createDiagnosticBundle while keeping O16 redaction spotless', () => {
    const root = freshDir()
    writeFileSync(join(root, 'root-owner.json'), '{}')
    const bundle = createDiagnosticBundle({
      generatedAt: '2026-12-13T01:02:03.000Z',
      appVersion: '0.2.6',
      platform: 'darwin',
      snapshot: { kind: 'active', harnessVersion: '2.0.10', hostProtocolVersion: '1.0.0' },
      dataRoot: root,
      safeStorageAvailable: true,
      knowledgeBaseCount: 3,
      connectorCount: 2,
      automationRuleCount: 4,
    })
    expect(isDiagnosticBundle(bundle)).toBe(true)
    expect(bundle.checks.some((c) => c.checkId === 'storage-ownership-seal' && c.state === 'pass')).toBe(true)
    expect(bundle.checks.some((c) => c.checkId === 'local-knowledge-index' && c.detail === '3 bases')).toBe(true)
    expect(bundle.checks.some((c) => c.checkId === 'local-connectors-inventory' && c.detail === '2 connectors')).toBe(true)
    expect(bundle.checks.some((c) => c.checkId === 'local-automation-rules' && c.detail === '4 rules')).toBe(true)
    const json = JSON.stringify(bundle)
    expect(json).not.toContain('root-owner')
    expect(json).not.toContain('Bearer ')
  })
})

describe('Wave S5C-2 Stitch 2.7 Settings UI Panes', () => {
  it('app_74 & app_99: ProfilePane saves roleTitle, defaultCurrency, market/channel/category chips & jumps to Usage', async () => {
    const saveOnboarding = vi.fn(async (patch) => ({
      outcome: 'saved' as const,
      read: makeSettingsController().snapshot().read,
      patch,
    }))
    const onOpenUsage = vi.fn()
    const settings = makeSettingsController({ saveOnboarding })
    const container = await mountNode(createElement(ProfilePane, {
      account: { auth: 'signed-in', busy: false, onAction: vi.fn() },
      settings,
      diagnostics: {
        appVersion: '0.2.6',
        harnessVersion: '2.0.10',
        dataRoot: '~/.sage',
        manifestSha256Short: 'abc1234',
      } as never,
      onOpenUsage,
    }))

    const roleInput = container.querySelector<HTMLInputElement>('input[aria-label="岗位职责"]')!
    const currencySelect = container.querySelector<HTMLSelectElement>('select[aria-label="默认结算币种"]')!
    const marketDe = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="主营目标市场"] button')]
      .find((b) => b.textContent?.trim() === '德国')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(roleInput, '欧洲运营负责人')
      roleInput.dispatchEvent(new Event('input', { bubbles: true }))
      currencySelect.value = 'EUR'
      currencySelect.dispatchEvent(new Event('change', { bubbles: true }))
      marketDe.click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="保存资料"]')?.click()
    })
    expect(saveOnboarding).toHaveBeenCalledWith({
      roleTitle: '欧洲运营负责人',
      defaultCurrency: 'EUR',
      markets: ['德国'],
      channels: [],
      categories: [],
    })
    expect(container.querySelector('[data-seal-state="sealed"]')?.textContent).toContain('仅本机可读 · Sage v')
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="查看用量与账单"]')?.click()
    })
    expect(onOpenUsage).toHaveBeenCalledTimes(1)
  })

  it('app_70, app_69, app_72, app_78_sage & app_75: persist strategies, security protection, shortcuts, updater channel & feishu forward', async () => {
    const saveUiSession = vi.fn(async () => ({ outcome: 'saved' as const, read: makeSettingsController().snapshot().read }))
    const saveGeneral = vi.fn(async () => ({ outcome: 'saved' as const, read: makeSettingsController().snapshot().read }))
    const saveShortcuts = vi.fn(async () => ({ outcome: 'saved' as const, read: makeSettingsController().snapshot().read }))
    const settings = makeSettingsController({ saveUiSession, saveGeneral, saveShortcuts })

    const strategyNode = await mountNode(createElement(ModelStrategySection, {
      settings,
      routes: [{
        route: 'deepseek',
        api: 'openai-completions',
        baseURL: 'https://api.deepseek.com',
        modelIds: ['deepseek-chat'],
        catalog: true,
        test: null,
      } as never],
    }))
    await act(async () => {
      [...strategyNode.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
        .find((b) => b.textContent?.includes('极速省额'))?.click()
    })
    expect(saveUiSession).toHaveBeenCalledWith({ modelRoutingStrategy: 'fast' })

    const securityNode = await mountNode(createElement(SettingsSandboxCompanionsSection, {
      settings,
      diagnostics: { appVersion: '0.2.6', dataRoot: '~/.sage', manifestSha256Short: 'deadbeef' } as never,
    }))
    const idleCheckbox = securityNode.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="闲置 15 分钟后自动锁定桌面端"]')!
    await act(async () => { idleCheckbox.click() })
    expect(saveUiSession).toHaveBeenCalledWith({ securityIdleLock15m: true })

    const shortcutsNode = await mountNode(createElement(ShortcutsPane, { settings }))
    expect(shortcutsNode.querySelectorAll('.settings-observed-row')).toHaveLength(15)
    const cmdEnterRadio = [...shortcutsNode.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')]
      .find((b) => b.textContent?.includes('⌘ Enter 发送'))!
    await act(async () => { cmdEnterRadio.click() })
    expect(saveShortcuts).toHaveBeenCalledWith([{ command: '发送任务', keys: '⌘ Enter' }])

    const updaterNode = await mountNode(createElement(SettingsUpdaterSection, { settings }))
    const betaBtn = [...updaterNode.querySelectorAll<HTMLButtonElement>('[aria-label="更新通道"] [role="radio"]')]
      .find((b) => b.textContent?.includes('Beta'))!
    await act(async () => { betaBtn.click() })
    expect(saveUiSession).toHaveBeenCalledWith({ updateChannel: 'beta' })
    expect(updaterNode.querySelector('[aria-label="法律与开源声明"]')?.textContent).toContain('第三方开源许可声明')

    const notifyFetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Response.json({ state: 'saved', family: 'notifications', savedAt: '2026-12-13T00:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        savedAt: null,
        families: { general: {}, shortcuts: { bindings: [] }, usage: {}, onboarding: {}, notifications: { ...NOTIFICATION_DEFAULTS } },
      })
    }) as typeof fetch
    const notifSettings = createSettingsController({ fetcher: notifyFetcher })
    const notifNode = await mountNode(createElement(NotificationsPane, { settings: notifSettings }))
    await act(async () => { await notifSettings.refresh() })
    const feishuToggle = notifNode.querySelector<HTMLInputElement>('input[aria-label="飞书机器人审批同步"]')!
    await act(async () => { feishuToggle.click() })
    expect(notifyFetcher.mock.calls.some(([, init]) =>
      init?.method === 'POST' && String(init.body).includes('"feishuForwardAfter3m":true'))).toBe(true)
  })

  it('app_71: MemoryPane triggers two-step clear-all, promptOnNewMemory switch & quick-add bar', async () => {
    const posts: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', entity: 'item', id: 'all', savedAt: '2026-12-13T00:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        items: [{
          memoryId: 'MEM-11223344',
          category: 'about-me',
          content: '默认 EUR 结算',
          source: { kind: 'manual', refId: '', label: '手动' },
          status: 'active',
          createdAt: '2026-12-13T00:00:00.000Z',
          updatedAt: '2026-12-13T00:00:00.000Z',
        }],
        settings: { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true, promptOnNewMemory: true },
      })
    }))
    const container = await mountNode(createElement(DesktopSettingsView, { controller: inertPrefsController, initialPane: 'memory' }))
    await act(async () => {})

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="切换 新增记忆时在会话中提示"]')?.click()
    })
    expect(posts).toContainEqual({ action: 'settings-update', promptOnNewMemory: false })

    const quickInput = container.querySelector<HTMLInputElement>('input[aria-label="快速添加固定偏好内容"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(quickInput, '统一德语工程文案')
      quickInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="快速添加记忆"]')?.click()
    })
    expect(posts).toContainEqual({ action: 'item-create', category: 'about-me', content: '统一德语工程文案' })

    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="清空全部记忆"]')?.click()
    })
    expect(posts.some((p) => (p as { action?: string }).action === 'items-clear-all')).toBe(false)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="确认清空全部记忆"]')?.click()
    })
    expect(posts).toContainEqual({ action: 'items-clear-all' })
  })

  it('app_76, app_73 & app_77: Tools risk filter, Diagnostics RTT + download & Enterprise local policy/audit view', async () => {
    const toolsNode = await mountNode(createElement(ToolsCatalogPane, {
      toolsCatalog: {
        state: 'read',
        grantsState: 'read',
        entries: [
          { name: 'web_search', description: '只读检索', source: 'shared', parameterNames: ['q'], requiredParameters: ['q'], connectorId: null, connectorGrants: null },
          { name: 'bash', description: '沙盒脚本', source: 'shared', parameterNames: ['cmd'], requiredParameters: ['cmd'], connectorId: null, connectorGrants: null },
          { name: 'mcp__amazon__update_listing', description: '店铺批量写入', source: 'mcp', parameterNames: ['sku'], requiredParameters: ['sku'], connectorId: 'amazon', connectorGrants: 1 },
        ],
      },
    }))
    const extWriteChip = [...toolsNode.querySelectorAll<HTMLButtonElement>('[aria-label="按权限风险筛选"] button')]
      .find((b) => b.textContent?.includes('仅看高危写入 1'))!
    await act(async () => { extWriteChip.click() })
    expect(toolsNode.querySelectorAll('[aria-label="工具列表"] li')).toHaveLength(1)
    expect(toolsNode.textContent).toContain('mcp__amazon__update_listing')

    const fetchDiag = vi.fn(async () => Response.json({
      generatedAt: '2026-12-13T01:02:03.000Z',
      appVersion: '0.2.6',
      platform: 'darwin',
      checks: [{ checkId: 'harness-version', label: '运行内核版本', state: 'pass', detail: '2.0.10' }],
    }))
    vi.stubGlobal('fetch', fetchDiag)
    const diagNode = await mountNode(createElement(DiagnosticsExportSection))
    expect(fetchDiag).not.toHaveBeenCalled()
    await act(async () => {
      diagNode.querySelector<HTMLButtonElement>('button[aria-label="重新检测运行健康度"]')?.click()
    })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(diagNode.textContent).toContain('网关往返')
    expect(diagNode.querySelector('button[aria-label="下载脱敏诊断包"]')).not.toBeNull()

    explainRefusal('保存失败', 'E_POLICY_ADMIN_ONLY')
    const policyNode = await mountNode(createElement(EnterprisePane, {
      id: 'policy',
      diagnostics: { appVersion: '0.2.6', dataRoot: '~/.sage' } as never,
      activeApprovalGrants: [{
        grantId: 'gr-1',
        scope: 'connector',
        ref: 'feishu',
        allowedOnce: false,
        expiresAt: null,
        createdAt: '2026-12-13T00:00:00.000Z',
      }],
    }))
    expect(policyNode.querySelector('[aria-label="本机安全合规基线"]')?.textContent).toContain('仅本机可读 · 已安全保护')
    expect(policyNode.querySelectorAll('[aria-label="本机审计明细列表"] li').length).toBeGreaterThanOrEqual(2)
    await act(async () => {
      policyNode.querySelector<HTMLButtonElement>('button[aria-label="导出审计记录 CSV"]')?.click()
    })
    expect(policyNode.textContent).toContain('已导出审计记录 CSV')
  })
})
