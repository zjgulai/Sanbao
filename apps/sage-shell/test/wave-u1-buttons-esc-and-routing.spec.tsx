/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import type { BillingAccountEntry, BillingQuoteBlockContext } from '../src/domain/billing-account-state.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { McpFormV2 } from '../src/product/app/desktop/extensions/mcp-form-v2.js'
import { WorkflowsPane } from '../src/product/app/desktop/extensions/workflows-pane.js'
import { SessionAppealModal } from '../src/product/app/desktop/session/session-appeal-modal.js'
import { ToolResultFieldView } from '../src/product/app/desktop/session/session-control-sections.js'
import { SessionQuoteCard } from '../src/product/app/desktop/session/session-quote-card.js'
import { SwitchAccountConfirmModal } from '../src/product/app/desktop/settings/billing-account-modals.js'
import type { DevicePreferencesController } from '../src/product/app/desktop/settings/device-preferences.js'
import { MemoryPane } from '../src/product/app/desktop/settings/settings-memory-pane.js'
import { ModelRouteRow } from '../src/product/app/desktop/settings/settings-models-controls.js'
import { ModelsProviderFormModal } from '../src/product/app/desktop/settings/settings-models-form-modal.js'
import { Modal } from '../src/product/app/desktop/ui/dialog.js'
import { AccountEntry } from '../src/product/app/desktop/ui/sidebar-account-entry.js'
import { ToplineUpdaterPill } from '../src/product/app/desktop/ui/topline-updater-pill.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function mountNode(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function withMounted(
  node: ReturnType<typeof createElement>,
  run: (container: HTMLElement) => Promise<void>,
): Promise<void> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  try {
    await run(container)
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
}

function setClipboardMock(writeText?: (text: string) => Promise<void>): void {
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    configurable: true,
    value: writeText === undefined ? undefined : { writeText },
  })
}

async function dispatchEscape(target: EventTarget = document, extra: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...extra }))
  })
}

const sampleQuoteBlock: BillingQuoteBlockContext = {
  reason: 'member_enterprise_balance_insufficient',
  workflowTitle: '德国站 Listing 合规复核',
  requiredCredits: 320,
  availableCredits: 80,
  billingAccountName: '众妙之门 · 企业',
}

const samplePersonal: BillingAccountEntry = {
  accountId: 'acc-personal',
  kind: 'personal',
  displayName: '林岚 · 个人',
  planLabel: 'Pro+',
  role: 'owner',
  status: 'active',
  availableCredits: 1200,
  cycleQuotaCredits: 2000,
}

const sampleEnterprise: BillingAccountEntry = {
  accountId: 'acc-enterprise',
  kind: 'enterprise',
  displayName: '众妙之门 · 企业',
  planLabel: 'Teams',
  role: 'admin',
  status: 'active',
  availableCredits: 6400,
  cycleQuotaCredits: 10000,
}

const inertPreferences: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

describe('Wave U1 Slice C: dead buttons, clipboard feedback, routing, Esc close, local-byok & Credits casing', () => {
  it('handles [提醒管理员加购] with fallback copy feedback, clipboard failure feedback, and explicit onNotifyAdmin', async () => {
    const writeText = vi.fn(async () => undefined)
    setClipboardMock(writeText)

    const fallbackDom = await mountNode(createElement(SessionQuoteCard, {
      title: sampleQuoteBlock.workflowTitle,
      deliverableSummary: '交付报告',
      basisSummary: '企业报价',
      quoteBlockContext: sampleQuoteBlock,
    }))
    const notifyBtn = [...fallbackDom.querySelectorAll('button')].find((b) => b.textContent === '提醒管理员加购')!
    await act(async () => { notifyBtn.click() })
    await flush()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0]?.[0]).toContain(sampleQuoteBlock.workflowTitle)
    expect(writeText.mock.calls[0]?.[0]).toContain('320')
    expect(writeText.mock.calls[0]?.[0]).toContain('众妙之门 · 企业')
    expect(fallbackDom.querySelector('[data-notify-admin-status="true"]')?.textContent).toBe('已复制加购提醒摘要，可直接发给企业管理员')

    setClipboardMock(vi.fn(async () => { throw new Error('denied') }))
    const failDom = await mountNode(createElement(SessionQuoteCard, {
      title: sampleQuoteBlock.workflowTitle,
      deliverableSummary: '交付报告',
      basisSummary: '企业报价',
      quoteBlockContext: sampleQuoteBlock,
    }))
    const failBtn = [...failDom.querySelectorAll('button')].find((b) => b.textContent === '提醒管理员加购')!
    await act(async () => { failBtn.click() })
    await flush()
    const failStatus = failDom.querySelector('[data-notify-admin-status="true"]')?.textContent ?? ''
    expect(failStatus).toContain('未能写入剪贴板')
    expect(failStatus).toContain(sampleQuoteBlock.workflowTitle)

    const customSpy = vi.fn()
    const wiredDom = await mountNode(createElement(SessionQuoteCard, {
      title: sampleQuoteBlock.workflowTitle,
      deliverableSummary: '交付报告',
      basisSummary: '企业报价',
      quoteBlockContext: sampleQuoteBlock,
      onNotifyAdmin: customSpy,
    }))
    const wiredBtn = [...wiredDom.querySelectorAll('button')].find((b) => b.textContent === '提醒管理员加购')!
    await act(async () => { wiredBtn.click() })
    expect(customSpy).toHaveBeenCalledTimes(1)
  })

  it('shows CSV copy success and honest failure feedback on clipboard rejection', async () => {
    const tableField = { kind: 'table' as const, columns: ['SKU', 'Margin'], rows: [['A-1', '28%']] }

    const writeText = vi.fn(async () => undefined)
    setClipboardMock(writeText)
    const okDom = await mountNode(createElement(ToolResultFieldView, { field: tableField }))
    await act(async () => { okDom.querySelector<HTMLButtonElement>('button[aria-label="复制表格CSV"]')!.click() })
    await flush()
    expect(writeText).toHaveBeenCalledWith('SKU,Margin\n"A-1","28%"')
    expect(okDom.querySelector('[data-csv-copy-status="ok"]')?.textContent).toBe('已复制 CSV')

    setClipboardMock(vi.fn(async () => { throw new Error('blocked') }))
    const errDom = await mountNode(createElement(ToolResultFieldView, { field: tableField }))
    await act(async () => { errDom.querySelector<HTMLButtonElement>('button[aria-label="复制表格CSV"]')!.click() })
    await flush()
    expect(errDom.querySelector('[data-csv-copy-status="error"]')?.getAttribute('role')).toBe('alert')
    expect(errDom.querySelector('[data-csv-copy-status="error"]')?.textContent).toBe('未能写入系统剪贴板，请检查权限或直接导出文件')
  })

  it('disables unwired DeepSeek model options in ModelsProviderFormModal with aria-disabled and solid class', async () => {
    const dom = await mountNode(createElement(ModelsProviderFormModal, {
      editRoute: null,
      closeForm: vi.fn(),
      provider: 'deepseek',
      providerName: 'DeepSeek',
      setProvider: vi.fn(),
      panel: 'models',
      setPanel: vi.fn(),
      catalogRoute: null,
      setCatalogRoute: vi.fn(),
      catalogMode: false,
      compatible: false,
      wired: false,
      deepseekWired: false,
      credentialConfigured: false,
      modelRoutes: undefined,
      providersRead: null,
      setProvidersRead: vi.fn(),
      apiType: 'openai-completions',
      setApiType: vi.fn(),
      endpoint: '',
      setEndpoint: vi.fn(),
      deepseekRead: null,
      checkedModels: null,
      setCheckedModels: vi.fn(),
      onLoadDeepseekModels: vi.fn(),
      keyDraft: '',
      setKeyDraft: vi.fn(),
      notice: null,
      saveBlockedReason: null,
      busy: false,
      derived: undefined,
      modelIdsCount: 0,
      canSubmit: false,
      deepseekCanSubmit: false,
      onSubmitEdit: vi.fn(),
      onSubmitAdd: vi.fn(),
      onSubmitDeepseek: vi.fn(),
      quickPresetSlot: null,
      compatibleModelIdSlot: null,
    }))
    const options = [...dom.querySelectorAll<HTMLButtonElement>('#models-models-options [role="menuitemcheckbox"]')]
    expect(options.length).toBeGreaterThan(0)
    for (const option of options) {
      expect(option.disabled).toBe(true)
      expect(option.getAttribute('aria-disabled')).toBe('true')
      expect(option.className).toContain('ds1-solid-disabled')
    }
  })

  it('routes enterprise-members to /pages/profile.html#organization, keeps local-byok cloud-signed-out, and points beta apply to /store/#apply', async () => {
    const vault = createTokenVault({ mintSessionRef: () => 's-1' })
    vault.signIn(vault.beginPending()!, {
      accessToken: 't',
      idToken: 'id',
      displayName: '本机密钥模式',
      identityHandle: 'identity:local-byok-operator',
      issuer: 'urn:sage:local-byok',
      authenticatedAt: '2026-12-24T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('root-u1')
    const openExternal = vi.fn(async (_url: string) => undefined)
    const service = createCloudCommerceSessionService({
      isPackaged: true,
      env: {},
      buildStampWebsiteUrl: 'https://sagegogo.com',
      vault,
      rootEligibility,
      identitySessions: { ensureFresh: vi.fn(async () => ({ state: 'fresh' as const })) },
      openExternal,
    })

    const readRes = await (await service.read({ resource: 'billing' })).json()
    expect(readRes).toEqual({ state: 'refused', code: 'cloud-signed-out' })

    expect(await (await service.action({ action: 'open-website', section: 'enterprise-members' })).json()).toEqual({ state: 'opened' })
    expect(openExternal).toHaveBeenCalledWith('https://sagegogo.com/pages/profile.html#organization')

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'cloud-signed-out' })))
    const onOpenExternal = vi.fn()
    const wfDom = await mountNode(createElement(WorkflowsPane, {
      storeResilience: { mode: 'workflows_access_denied', subVariant: 'no_beta' },
      onOpenExternal,
    }))
    const applyBtn = [...wfDom.querySelectorAll('button')].find((b) => b.textContent?.includes('前往官网申请内测'))!
    await act(async () => { applyBtn.click() })
    expect(onOpenExternal).toHaveBeenCalledWith('https://sagegogo.com/store/#apply')
  })

  it('closes all target overlays on document Escape, ignores IME composition, and restores focus', async () => {
    const opener = document.createElement('button')
    opener.textContent = 'Trigger'
    document.body.append(opener)
    cleanups.push(() => opener.remove())

    // 1. Modal
    opener.focus()
    const closeModal = vi.fn()
    await withMounted(createElement(Modal, { label: '测试弹窗', onClose: closeModal }, createElement('span', null, 'body')), async () => {
      await dispatchEscape(document, { isComposing: true })
      expect(closeModal).not.toHaveBeenCalled()
      await dispatchEscape(document)
      expect(closeModal).toHaveBeenCalledTimes(1)
    })
    expect(document.activeElement).toBe(opener)

    // 2. SessionAppealModal
    opener.focus()
    const closeAppeal = vi.fn()
    await withMounted(createElement(SessionAppealModal, {
      open: true,
      cards: [{ artifactId: 'art-1', name: '报告A', state: 'ready', summary: '' } as never],
      onClose: closeAppeal,
      onSubmit: vi.fn(),
    }), async () => {
      await dispatchEscape(document, { isComposing: true })
      expect(closeAppeal).not.toHaveBeenCalled()
      await dispatchEscape(document)
      expect(closeAppeal).toHaveBeenCalledTimes(1)
    })
    expect(document.activeElement).toBe(opener)

    // 3. MemoryPane clear-all alertdialog
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      items: [{
        memoryId: 'mem-1',
        category: 'about-me',
        content: '德国站优先合规',
        source: { kind: 'manual', label: '手动录入' },
        status: 'active',
        createdAt: '2026-12-24T00:00:00Z',
        updatedAt: '2026-12-24T00:00:00Z',
      }],
      settings: { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true },
    })))
    await withMounted(createElement(MemoryPane), async (memDom) => {
      await flush()
      const clearBtn = memDom.querySelector<HTMLButtonElement>('button[aria-label="清空全部记忆"]')!
      await act(async () => { clearBtn.click() })
      expect(memDom.querySelector('[role="alertdialog"][aria-label="确认清空全部记忆"]')).not.toBeNull()
      await dispatchEscape(document)
      await flush()
      expect(memDom.querySelector('[role="alertdialog"][aria-label="确认清空全部记忆"]')).toBeNull()
      expect(document.activeElement).toBe(memDom.querySelector('button[aria-label="清空全部记忆"]'))
    })

    // 4. ModelRouteRow menu
    const closeMenu = vi.fn()
    await withMounted(createElement('ul', null, createElement(ModelRouteRow, {
      row: { route: 'deepseek-official', displayName: 'DeepSeek', baseURL: null, api: null, modelCount: 1, modelIds: ['deepseek-chat'], test: null },
      busy: false,
      testing: false,
      testingAny: false,
      menuOpen: true,
      modelRoutes: undefined,
      onToggleMenu: vi.fn(),
      onCloseMenu: closeMenu,
      onEdit: vi.fn(),
      onTest: vi.fn(),
      onSyncModels: vi.fn(),
      onUnsetCredential: vi.fn(),
      onRemove: vi.fn(),
      onNotice: vi.fn(),
      onSetDefaultSuccess: vi.fn(),
    })), async (rowDom) => {
      const moreBtn = rowDom.querySelector<HTMLButtonElement>('button[aria-label="deepseek-official 更多操作"]')!
      moreBtn.focus()
      await dispatchEscape(document)
      expect(closeMenu).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(moreBtn)
    })

    // 5. ToplineUpdaterPill popover
    await withMounted(createElement(ToplineUpdaterPill, {
      updater: { state: 'downloaded', currentVersion: '0.3.0', availableVersion: '0.3.1', lastCheckedAt: null, message: null },
      onOpenAbout: vi.fn(),
    }), async (updaterDom) => {
      const pill = updaterDom.querySelector<HTMLButtonElement>('button[data-updater-pill="downloaded"]')!
      pill.focus()
      await act(async () => { pill.click() })
      expect(updaterDom.querySelector('.updater-popover[role="dialog"]')).not.toBeNull()
      await dispatchEscape(document)
      expect(updaterDom.querySelector('.updater-popover[role="dialog"]')).toBeNull()
      expect(document.activeElement).toBe(pill)
    })

    // 6. SwitchAccountConfirmModal
    opener.focus()
    const cancelSwitch = vi.fn()
    await withMounted(createElement(SwitchAccountConfirmModal, {
      currentAccount: samplePersonal,
      targetAccount: sampleEnterprise,
      onCancel: cancelSwitch,
      onConfirm: vi.fn(),
    }), async () => {
      await dispatchEscape(document)
      expect(cancelSwitch).toHaveBeenCalledTimes(1)
    })
    expect(document.activeElement).toBe(opener)

    // 7. McpFormV2 clean close & dirty discard guard
    opener.focus()
    const closeClean = vi.fn()
    await withMounted(createElement(McpFormV2, {
      onClose: closeClean,
      onProbe: vi.fn(async () => ({ ok: true, durationMs: 1 })),
      onSave: vi.fn(async () => ({ ok: true })),
    }), async () => {
      await dispatchEscape(document)
      expect(closeClean).toHaveBeenCalledTimes(1)
    })
    expect(document.activeElement).toBe(opener)

    const closeDirty = vi.fn()
    await withMounted(createElement(McpFormV2, {
      onClose: closeDirty,
      onProbe: vi.fn(async () => ({ ok: true, durationMs: 1 })),
      onSave: vi.fn(async () => ({ ok: true })),
    }), async (dirtyDom) => {
      const nameInput = dirtyDom.querySelector<HTMLInputElement>('input[placeholder="例如：cross-border-sop-kb"]')!
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(nameInput, 'my-kb')
        nameInput.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await dispatchEscape(document)
      expect(closeDirty).not.toHaveBeenCalled()
      expect(dirtyDom.querySelector('[role="alertdialog"]')).not.toBeNull()
      await dispatchEscape(document)
      expect(dirtyDom.querySelector('[role="alertdialog"]')).toBeNull()
    })
  })

  it('displays 本机密钥直连 in AccountEntry when cloud billing returns cloud-signed-out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'cloud-signed-out' })))
    const dom = await mountNode(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'system', density: 'comfortable' } },
        busy: false,
        onAction: async () => undefined,
        onRefresh: async () => undefined,
      },
      navigate: vi.fn(),
      preferences: inertPreferences,
    }))
    await flush()
    const opener = dom.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!
    expect(opener.textContent).toContain('本机密钥直连')
    await act(async () => { opener.click() })
    expect(dom.querySelector('#sage-account-menu')?.textContent).toContain('账号：本机密钥直连')
  })

  it('keeps zero uppercase Credits UI copy in the 3 owned billing/quote files', () => {
    const files = [
      'apps/sage-shell/src/product/app/desktop/session/session-quote-card.tsx',
      'apps/sage-shell/src/product/app/desktop/settings/billing-account-modals.tsx',
      'apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx',
    ]
    for (const rel of files) {
      const src = readFileSync(join(repoRoot, rel), 'utf8')
      expect(src, `${rel} must not contain standalone uppercase Credits copy`).not.toMatch(/\bCredits\b/u)
    }
    const modelControlsSrc = readFileSync(join(repoRoot, 'apps/sage-shell/src/product/app/desktop/settings/settings-models-controls.tsx'), 'utf8')
    expect(modelControlsSrc).not.toContain('复制 Magpie 导入链接')
    expect(modelControlsSrc).toContain('复制脱敏导入链接')
  })
})
