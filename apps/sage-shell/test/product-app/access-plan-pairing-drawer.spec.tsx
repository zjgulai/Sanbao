/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  StoreAccessPlanConfirmRead,
  StoreAccessPlanPreviewComponentDTO,
  StoreAccessPlanPreviewRead,
  StoreAccessPlanReceiptsRead,
} from '../../src/domain/access-plan-contracts.js'
import { AccessPlanPairingDrawer } from '../../src/product/app/desktop/extensions/access-plan-pairing-drawer.js'
import { ExtensionsPage, type ExtensionTab } from '../../src/product/app/desktop/extensions/extensions-page.js'
import {
  useStoreAccessPlanDeepLink,
  type AccessPlanDeepLinkTrigger,
} from '../../src/product/app/desktop/extensions/use-access-plan-deeplink.js'

const PLAN_CODE = 'AP-20261218-UI01'
const FROZEN_DIGEST = 'a'.repeat(64)

function samplePreview(): StoreAccessPlanPreviewRead {
  const allGreen = {
    mounted: true,
    observed: true,
    enabled: true,
    approved: true,
    compatible: true,
    authorized: true,
    available: true,
  }
  const pendingAdd = {
    mounted: false,
    observed: false,
    enabled: false,
    approved: true,
    compatible: true,
    authorized: true,
    available: false,
  }
  return {
    state: 'read',
    planId: '11111111-2222-4333-8444-555555555555',
    planCode: PLAN_CODE,
    planKind: 'initial',
    accountId: 'acc-01',
    accountLabel: '跨境主计费账户',
    issuedAt: '2026-12-18T02:00:00Z',
    expiresAt: '2026-12-25T02:00:00Z',
    frozenPlanDigest: FROZEN_DIGEST,
    payloadSha256: FROZEN_DIGEST,
    maxPermissionTier: 'read_only',
    reusedComponents: [
      {
        slug: 'AGT-001',
        assetKind: 'workbench',
        category: 'expert',
        bucketLabel: '专家',
        pinnedVersion: '1.0.0',
        required: true,
        disposition: 'reused',
        existingRef: 'builtin:AGT-001',
        requiredConnectors: [],
        preflightSevenDim: allGreen,
        unmetDimensions: [],
      },
    ],
    addedComponents: [
      {
        slug: 'return-triage-workflow',
        assetKind: 'workflow',
        category: 'workflow',
        bucketLabel: '工作流',
        pinnedVersion: '1.2.0',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: ['amazon-sp'],
        preflightSevenDim: pendingAdd,
        unmetDimensions: ['mounted', 'observed', 'enabled', 'available'],
      },
      {
        slug: 'return-policy-kb',
        assetKind: 'knowledge_base',
        category: 'knowledge',
        bucketLabel: '知识中心',
        pinnedVersion: '1.0.1',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: [],
        preflightSevenDim: pendingAdd,
        unmetDimensions: ['mounted', 'observed', 'enabled', 'available'],
      },
      {
        slug: 'modlens-bridge',
        assetKind: 'extension_package',
        category: 'extension',
        bucketLabel: '扩展',
        pinnedVersion: '2.1.0',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: ['amazon-sp'],
        preflightSevenDim: pendingAdd,
        unmetDimensions: ['mounted', 'observed', 'enabled', 'available'],
      },
    ],
    automationSlugs: ['return-triage-workflow'],
    permissionSummary: {
      maxPermissionTier: 'read_only',
      requestedConnectors: ['amazon-sp'],
      scopeNotes: ['仅授予只读订单与退货核查范围'],
    },
    quotaSummary: {
      reservedCredits: 80,
      addedCount: 4,
      reusedCount: 1,
      requiredCount: 4,
    },
    preflightAllRequiredReady: true,
  }
}

function samplePartialBlockedConfirm(syncState: 'pending' | 'synced' | 'failed_terminal'): StoreAccessPlanConfirmRead {
  return {
    state: 'mounted',
    planCode: PLAN_CODE,
    frozenPlanDigest: FROZEN_DIGEST,
    overallState: 'partial_blocked',
    retainSafeComponents: true,
    retainedSafeComponents: true,
    items: [
      {
        slug: 'return-policy-kb',
        assetKind: 'knowledge_base',
        category: 'knowledge',
        bucketLabel: '知识中心',
        required: true,
        disposition: 'added',
        state: 'succeeded',
        retainedSafe: true,
        reasonCode: 'mounted',
        message: 'mounted',
        sevenDim: {
          mounted: true,
          observed: true,
          enabled: true,
          approved: true,
          compatible: true,
          authorized: true,
          available: true,
        },
        sevenDimPassed: true,
        unmetDimensions: [],
      },
      {
        slug: 'modlens-bridge',
        assetKind: 'extension_package',
        category: 'extension',
        bucketLabel: '扩展',
        required: true,
        disposition: 'added',
        state: 'pending',
        retainedSafe: true,
        reasonCode: 'plugin-staged-restart-required',
        message: 'staged for next boot',
        sevenDim: {
          mounted: true,
          observed: false,
          enabled: false,
          approved: true,
          compatible: true,
          authorized: true,
          available: false,
        },
        sevenDimPassed: false,
        unmetDimensions: ['observed', 'enabled', 'available'],
      },
    ],
    automations: [
      {
        definitionId: 'auto-1',
        workflowSlug: 'return-triage-workflow',
        enabled: false,
        lockedByPartialBlock: true,
      },
    ],
    receiptSync: {
      planCode: PLAN_CODE,
      overallState: 'partial_blocked',
      syncState,
      attemptCount: syncState === 'synced' ? 2 : syncState === 'failed_terminal' ? 3 : 1,
      lastErrorCode: syncState === 'synced' ? null : syncState === 'failed_terminal' ? 'store-http-400' : 'store-http-503',
      remoteReceiptId: syncState === 'synced' ? 'rcpt-ui-01' : null,
      updatedAt: '2026-12-18T03:00:00Z',
    },
  }
}

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('AP-T03: Store AccessPlan pairing drawer & market deep-link focus', () => {
  it('supports manual offline code pull, never auto-confirms, and renders partial_blocked 4-state + 7-dim receipt & retry flush', async () => {
    const postBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('resource=store-access-plan-preview')) {
        return Response.json(samplePreview())
      }
      if (url === '/.sage/cloud-commerce' && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>
        postBodies.push(parsed)
        if (parsed.action === 'store-access-plan-confirm') {
          return Response.json(samplePartialBlockedConfirm('pending'))
        }
        if (parsed.action === 'store-access-plan-receipt-flush') {
          const synced: StoreAccessPlanReceiptsRead = {
            state: 'read',
            entries: [samplePartialBlockedConfirm('synced').receiptSync],
          }
          return Response.json(synced)
        }
      }
      return Response.json({ state: 'refused', code: 'unexpected-call' }, { status: 400 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const onClose = vi.fn()
    const onMounted = vi.fn()
    const container = mountElement(
      createElement(AccessPlanPairingDrawer, { onClose, onMounted }),
    )

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Store 接入计划引用码"]')!
    expect(input).not.toBeNull()

    // Manual paste of read-only reference code -> pulls preview ONLY, zero POST confirm calls.
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, PLAN_CODE.toLowerCase())
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const pullBtn = container.querySelector<HTMLButtonElement>('button[aria-label="拉取核验快照"]')!
    await act(async () => {
      pullBtn.click()
    })
    await flushMicrotasks()

    expect(postBodies).toHaveLength(0)
    expect(container.textContent).toContain('快照已冻结，确认前不写入本地数据根')
    expect(container.textContent).toContain('跨境主计费账户')
    expect(container.textContent).toContain('可直接复用的本地既有组件')
    expect(container.textContent).toContain('衡远 · 经营目标与资源统筹')
    expect(container.textContent).not.toContain('AGT-001')
    expect(container.textContent).not.toContain('return-triage-workflow')
    expect(container.textContent).not.toContain('return-policy-kb')
    expect(container.textContent).not.toContain('modlens-bridge')
    expect(container.textContent).toContain('v1.2.0')
    expect(container.textContent).toContain('v1.0.1')
    expect(container.textContent).toContain('v2.1.0')
    expect(container.textContent).toContain('80 点')
    for (const bucket of ['工作流', '专家', '知识中心', '扩展', '自动化']) {
      expect(container.querySelector(`[data-bucket="${bucket}"]`)).not.toBeNull()
    }

    // Explicit user click on「确认执行装配」sends POST with frozenPlanDigest.
    const confirmBtn = container.querySelector<HTMLButtonElement>('button[aria-label="确认执行装配"]')!
    await act(async () => {
      confirmBtn.click()
    })
    await flushMicrotasks()

    expect(postBodies).toEqual([
      {
        action: 'store-access-plan-confirm',
        code: PLAN_CODE,
        frozenPlanDigest: FROZEN_DIGEST,
        retainSafeComponents: true,
      },
    ])
    expect(onMounted).toHaveBeenCalledOnce()

    // Displays prominent partial_blocked lock alert, 4-state badges, 7-dim lights, and offline retry.
    const lockAlert = container.querySelector('[data-partial-blocked-alert="true"]')
    expect(lockAlert?.textContent).toContain(
      '已保留就绪的安全组件，但整套方案尚未全过 7 维门禁，关联自动化与运行派发已安全锁定',
    )
    expect(container.querySelector('[data-receipt-item="return-policy-kb"]')?.getAttribute('data-receipt-state')).toBe('succeeded')
    expect(container.querySelector('[data-receipt-item="modlens-bridge"]')?.getAttribute('data-receipt-state')).toBe('pending')
    expect(container.textContent).not.toContain('return-policy-kb')
    expect(container.textContent).not.toContain('modlens-bridge')
    expect(container.textContent).toContain('门禁 7/7')
    expect(container.textContent).toContain('门禁 4/7')
    expect(container.textContent).toContain('离线队列待重试')

    // Manual retry flushes queued receipt and flips status to 已同步至 Store.
    const retryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="立即重试回执同步"]')!
    await act(async () => {
      retryBtn.click()
    })
    await flushMicrotasks()

    expect(postBodies[1]).toEqual({
      action: 'store-access-plan-receipt-flush',
      code: PLAN_CODE,
    })
    expect(container.textContent).toContain('已同步至 Store')
  })

  it('renders clear login / desktop.store re-authorization guidance when signed out or scope-denied', async () => {
    let refusalCode = 'cloud-signed-out'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'refused', code: refusalCode })),
    )
    const onRequestDesktopLogin = vi.fn()
    const container = mountElement(
      createElement(AccessPlanPairingDrawer, {
        initialPlanCode: PLAN_CODE,
        triggerSeq: 1,
        onClose: () => {},
        onRequestDesktopLogin,
      }),
    )
    await flushMicrotasks()

    expect(container.querySelector('[data-auth-guidance="login_required"]')).not.toBeNull()
    expect(container.textContent).toContain('需要先登录云端 Sage 账号')
    const loginBtn = container.querySelector<HTMLButtonElement>('button[aria-label="前往登录或重新授权 Sage 账号"]')!
    await act(async () => {
      loginBtn.click()
    })
    expect(onRequestDesktopLogin).toHaveBeenCalledOnce()

    refusalCode = 'desktop-token-scope-denied'
    const pullBtn = container.querySelector<HTMLButtonElement>('button[aria-label="拉取核验快照"]')!
    await act(async () => {
      pullBtn.click()
    })
    await flushMicrotasks()
    expect(container.querySelector('[data-auth-guidance="scope_denied"]')).not.toBeNull()
    expect(container.textContent).toContain('desktop.store')
  })

  it('embeds import button in 扩展 -> 市场 and auto-focuses market drawer on sage:store-access-plan-deeplink', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('resource=store-access-plan-pending')) {
          return Response.json({ state: 'read', pending: null })
        }
        if (url.includes('resource=store-access-plan-preview')) {
          return Response.json(samplePreview())
        }
        return Response.json({ state: 'unavailable' })
      }),
    )

    function HarnessShell() {
      const [initialTab, setInitialTab] = useState<ExtensionTab>('扩展包')
      const [trigger, setTrigger] = useState<AccessPlanDeepLinkTrigger | null>(null)
      useStoreAccessPlanDeepLink({
        shellReady: true,
        onFocusMarketWithPlan: (next) => {
          setInitialTab('市场')
          setTrigger(next)
        },
      })
      return createElement(ExtensionsPage, {
        initialTab,
        accessPlanTrigger: trigger,
      })
    }

    const container = mountElement(createElement(HarnessShell))
    await flushMicrotasks()

    // Before deep link: starts on 扩展包 tab, drawer closed.
    expect(container.querySelector('[data-access-plan-drawer="true"]')).toBeNull()

    // Dispatch main-process deep link event -> automatically focuses 市场 tab and opens drawer!
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('sage:store-access-plan-deeplink', {
          detail: { planCode: PLAN_CODE, source: 'open-url' },
        }),
      )
    })
    await flushMicrotasks()

    expect(container.querySelector('button[aria-label="导入 Store 接入计划"]')).not.toBeNull()
    const drawer = container.querySelector('[data-access-plan-drawer="true"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.textContent).toContain(PLAN_CODE)
    expect(drawer?.textContent).toContain('快照已冻结，确认前不写入本地数据根')
  })

  it('renders terminal-state guidance without a fake retry button for failed_terminal receipt sync', async () => {
    const postBodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('resource=store-access-plan-preview')) {
        return Response.json(samplePreview())
      }
      if (url === '/.sage/cloud-commerce' && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as Record<string, unknown>
        postBodies.push(parsed)
        if (parsed.action === 'store-access-plan-confirm') {
          return Response.json(samplePartialBlockedConfirm('failed_terminal'))
        }
      }
      return Response.json({ state: 'refused', code: 'unexpected-call' }, { status: 400 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const container = mountElement(
      createElement(AccessPlanPairingDrawer, {
        initialPlanCode: PLAN_CODE,
        triggerSeq: 1,
        onClose: () => {},
      }),
    )
    await flushMicrotasks()
    const confirmBtn = container.querySelector<HTMLButtonElement>('button[aria-label="确认执行装配"]')!
    await act(async () => {
      confirmBtn.click()
    })
    await flushMicrotasks()

    expect(container.querySelector('[data-receipt-sync="failed_terminal"]')).not.toBeNull()
    expect(container.querySelector('[data-terminal-sync-guidance="true"]')).not.toBeNull()
    expect(container.textContent).toContain('回执同步已终止')
    expect(container.textContent).toContain('回执已进入终态')
    expect(container.textContent).not.toContain('离线队列待重试')
    expect(container.querySelector('button[aria-label="立即重试回执同步"]')).toBeNull()
    expect(postBodies).toHaveLength(1)
    expect(postBodies[0]?.action).toBe('store-access-plan-confirm')
  })

  it('never displays bare component slugs or fabricated versions and explicitly marks missing Chinese names/versions', async () => {
    const basePreview = samplePreview()
    const sevenDim = basePreview.reusedComponents[0]!.preflightSevenDim
    const missingNameItem: StoreAccessPlanPreviewComponentDTO = {
      slug: 'mystery-widget',
      assetKind: 'extension_package',
      category: 'extension',
      bucketLabel: '扩展',
      pinnedVersion: '',
      required: true,
      disposition: 'added',
      existingRef: null,
      requiredConnectors: [],
      preflightSevenDim: sevenDim,
      unmetDimensions: [],
    }
    const namedItem = {
      slug: 'refund-audit-helper',
      assetKind: 'tool_service',
      category: 'extension',
      bucketLabel: '扩展',
      pinnedVersion: '3.4.5',
      displayName: '退款核查助手',
      required: true,
      disposition: 'added',
      existingRef: null,
      requiredConnectors: [],
      preflightSevenDim: sevenDim,
      unmetDimensions: [],
    } as unknown as StoreAccessPlanPreviewComponentDTO
    const preview: StoreAccessPlanPreviewRead = {
      ...basePreview,
      reusedComponents: [],
      addedComponents: [missingNameItem, namedItem],
      automationSlugs: ['mystery-auto-schedule'],
      quotaSummary: { reservedCredits: null, addedCount: 3, reusedCount: 0, requiredCount: 2 },
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(preview)))

    const container = mountElement(
      createElement(AccessPlanPairingDrawer, {
        initialPlanCode: PLAN_CODE,
        triggerSeq: 1,
        onClose: () => {},
      }),
    )
    await flushMicrotasks()

    const visibleText = container.textContent ?? ''
    expect(visibleText).toContain('未提供中文名称')
    expect(visibleText).toContain('版本信息未提供')
    expect(visibleText).toContain('退款核查助手')
    expect(visibleText).toContain('v3.4.5')
    expect(visibleText).not.toContain('mystery-widget')
    expect(visibleText).not.toContain('mystery-auto-schedule')
    expect(visibleText).not.toContain('refund-audit-helper')
    expect(visibleText).not.toContain('v1.0.0')
    expect(container.querySelector('[data-component-slug="mystery-widget"]')).not.toBeNull()
    expect(container.querySelector('[data-component-slug="mystery-auto-schedule"]')).not.toBeNull()
  })
})
