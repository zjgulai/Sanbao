/** @vitest-environment jsdom */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createScopedCapabilityLeaseStore } from '../../src/main/authority/scoped-capability-lease.js'
import { ConnectorDrawer } from '../../src/product/app/desktop/extensions/connector-drawer.js'
import {
  CONNECTOR_DIAGNOSTIC_CATEGORIES,
  ConnectorSelfHealCard,
  classifyConnectorDiagnostic,
} from '../../src/product/app/desktop/extensions/connector-self-heal-card.js'
import { computeDirtyFormHash, hasDirtyFormChanged } from '../../src/product/app/desktop/extensions/dirty-form-guard.js'
import {
  EffectiveToolsetInspector,
  computeEffectiveToolsetMetrics,
} from '../../src/product/app/desktop/extensions/effective-toolset-inspector.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'
import { KeyboardApprovalDock } from '../../src/product/app/desktop/session/keyboard-approval-dock.js'
import {
  createMagneticScrollController,
  createStreamFrameCoalescer,
  stabilizeInFlightMarkdownTable,
} from '../../src/product/app/desktop/session/stream-frame-coalescer.js'
import { SAGE_WAVE_H2_CSS } from '../../src/product/app/desktop/ui/styles-wave-h2.js'
import { BusinessCanvasStorefrontPane } from '../../src/product/app/desktop/workspace/business-canvas-storefront-pane.js'

const cleanups: Array<() => void> = []
const tempDirs: string[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()
    if (d !== undefined) rmSync(d, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function makeServer(overrides: Partial<DesktopMcpServer> = {}): DesktopMcpServer {
  return {
    id: 'mcp-client-amazon-eu',
    serverName: 'amazon-eu',
    connectorType: 'amazon-seller',
    accountId: 'eu-store-1',
    verifiedAccountSummary: 'EU Main Account',
    authState: 'authorized',
    permissionTier: 'read_only',
    transport: 'streamable-http',
    state: 'mounted',
    tools: ['mcp__amazon_eu__list_orders', 'mcp__amazon_eu__update_bid'],
    displayName: 'Amazon 欧洲站',
    boundKnowledgeBaseIds: ['kb-eu'],
    ...overrides,
  }
}

describe('SAGE-W3-02: 16.6ms Stream Coalescer, Markdown Table Stabilizer & 24px Magnetic Scroll', () => {
  it('coalesces high-frequency token bursts into one 16.6ms rAF flush and pads only in-flight trailing GFM tables', () => {
    const queuedFrames: Array<(ts: number) => void> = []
    const flushes: Array<{ deltaText: string; stabilizedText: string; chunkCount: number }> = []
    const coalescer = createStreamFrameCoalescer({
      requestFrame: (cb) => { queuedFrames.push(cb); return queuedFrames.length },
      cancelFrame: () => { queuedFrames.length = 0 },
      onFlush: (batch) => flushes.push(batch),
    })

    coalescer.pushChunk('| SKU | 售价 | 毛利率 |\n')
    coalescer.pushChunk('| --- | --- | --- |\n')
    coalescer.pushChunk('| PUMP-01 ')
    coalescer.pushChunk('| €129.00')
    expect(flushes).toHaveLength(0)
    expect(queuedFrames).toHaveLength(1)

    const cb = queuedFrames.shift()!
    cb(16.6)
    expect(flushes).toHaveLength(1)
    expect(flushes[0]!.chunkCount).toBe(4)
    expect(flushes[0]!.stabilizedText).toBe(
      '| SKU | 售价 | 毛利率 |\n| --- | --- | --- |\n| PUMP-01 | €129.00 |  |',
    )

    const completedTable = '| A | B |\n| --- | --- |\n| 1 | 2 |'
    expect(stabilizeInFlightMarkdownTable(completedTable)).toBe(completedTable)
    const codeBlockTable = '```md\n| A | B |\n| --- |\n| 1 '
    expect(stabilizeInFlightMarkdownTable(codeBlockTable)).toBe(codeBlockTable)
  })

  it('unlocks magnetic bottom-scroll immediately at > 24px upward scroll and re-engages at <= 24px', () => {
    const scroll = createMagneticScrollController({ unlockThresholdPx: 24 })
    expect(scroll.isLocked()).toBe(true)

    // scrollHeight=1000, clientHeight=400 -> bottom is scrollTop=600; 575 is 25px from bottom (>24px)
    expect(scroll.onUserScroll({ scrollTop: 575, scrollHeight: 1000, clientHeight: 400 })).toBe(false)
    const viewport = { scrollTop: 575, scrollHeight: 1200, clientHeight: 400 }
    expect(scroll.scrollToBottomIfLocked(viewport)).toBe(false)
    expect(viewport.scrollTop).toBe(575)

    // Returning to within 24px (1200 - 776 - 400 = 24px) re-engages magnetic lock
    expect(scroll.onUserScroll({ scrollTop: 776, scrollHeight: 1200, clientHeight: 400 })).toBe(true)
    expect(scroll.scrollToBottomIfLocked(viewport)).toBe(true)
    expect(viewport.scrollTop).toBe(800)
  })
})

describe('SAGE-W3-02: 4-Tuple ScopedCapabilityLease & Full-Keyboard Approval Dock', () => {
  it('passes second non-destructive call within 30m for identical 4-tuple and suspends immediately on destructiveHint or turnTainted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-w3-lease-'))
    tempDirs.push(dir)
    let nowMs = 1_700_000_000_000
    const store = createScopedCapabilityLeaseStore({
      filePath: join(dir, 'capability-leases.v1.json'),
      nowMs: () => nowMs,
    })
    const tuple = {
      matterId: 'matter-ad-01',
      productSlug: 'pump-pro-eu',
      toolName: 'mcp__ad_kb__kb_search',
      canonicalWorkspace: dir,
    }

    const issued = store.issueLease(tuple)
    expect(issued.ok).toBe(true)

    const secondPass = store.checkLease(tuple)
    expect(secondPass.allowed).toBe(true)

    const otherProduct = store.checkLease({ ...tuple, productSlug: 'other-sku' })
    expect(otherProduct.allowed).toBe(false)

    const destructiveBypass = store.checkLease(tuple, { destructiveHint: true })
    expect(destructiveBypass.allowed).toBe(false)
    if (!destructiveBypass.ok) {
      expect(destructiveBypass.code).toBe('ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED')
    }

    const taintedBypass = store.checkLease(tuple, { turnTainted: true })
    expect(taintedBypass.allowed).toBe(false)
    if (!taintedBypass.ok) {
      expect(taintedBypass.code).toBe('ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED')
    }

    expect(store.issueLease(tuple, { destructiveHint: true }).ok).toBe(false)
    expect(store.issueLease(tuple, { turnTainted: true }).ok).toBe(false)

    nowMs += 30 * 60 * 1000 + 1
    expect(store.checkLease(tuple).allowed).toBe(false)
  })

  it('drives Space, ⌘+Enter, ⌘+Shift+Enter, ⌘+Backspace without mouse and physically hides 30m lease on destructive/tainted turns', () => {
    const onApproveOnce = vi.fn()
    const onApproveWith30mLease = vi.fn()
    const onReject = vi.fn()

    const container = mountElement(createElement(KeyboardApprovalDock, {
      title: '确认更新测算表采购单价',
      summaryText: '调整 D2 采购单价至 ¥75.20，重算毛利率与保本 ROAS',
      dryRunDiffs: [{ label: '预估净毛利率', beforeText: '21.4%', afterText: '24.8%', deltaText: '+3.4pp' }],
      onApproveOnce,
      onApproveWith30mLease,
      onReject,
    }))

    const dock = container.querySelector('[role="region"][aria-label="操作确认台"]') as HTMLElement
    expect(dock).not.toBeNull()
    expect(container.querySelector('[aria-label="经营影响预演对比"]')).toBeNull()

    // Space expands dry_run diff preview
    act(() => {
      dock.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))
    })
    expect(container.querySelector('[aria-label="经营影响预演对比"]')?.textContent).toContain('21.4%')

    // ⌘+Enter triggers single approve; ⌘+Shift+Enter triggers 30m lease
    act(() => {
      dock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
      dock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, shiftKey: true, bubbles: true }))
    })
    expect(onApproveOnce).toHaveBeenCalledTimes(1)
    expect(onApproveWith30mLease).toHaveBeenCalledTimes(1)

    // ⌘+Backspace opens rejection annotation input, focuses it, and second ⌘+Backspace submits reason
    act(() => {
      dock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true }))
    })
    const input = container.querySelector('input[aria-label="驳回批注说明"]') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '头程海运单价需改为旺季费率')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      dock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true }))
    })
    expect(onReject).toHaveBeenCalledWith('头程海运单价需改为旺季费率')

    // Destructive or tainted turns physically hide 30m lease button and disable ⌘+Shift+Enter
    const taintedLeaseSpy = vi.fn()
    const taintedContainer = mountElement(createElement(KeyboardApprovalDock, {
      title: '高风险投放预算变更',
      summaryText: '上调日预算 50%',
      destructiveHint: true,
      turnTainted: true,
      onApproveOnce: vi.fn(),
      onApproveWith30mLease: taintedLeaseSpy,
      onReject: vi.fn(),
    }))
    expect(taintedContainer.querySelector('[data-action="approve-lease-30m"]')).toBeNull()
    const taintedDock = taintedContainer.querySelector('[role="region"][aria-label="操作确认台"]') as HTMLElement
    act(() => {
      taintedDock.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, shiftKey: true, bubbles: true }))
    })
    expect(taintedLeaseSpy).not.toHaveBeenCalled()
  })
})

describe('SAGE-W3-03 & SAGE-W3-04 UI: Toolset Inspector, Dirty Esc Guard, 8-Class Diagnostics & Sandboxed Storefront Canvas', () => {
  it('computes pruned effective toolset metrics, intercepts dirty Esc in ConnectorDrawer without losing state, and maps all 8 diagnostic classes', () => {
    const metrics = computeEffectiveToolsetMetrics({
      tools: ['mcp__ad_kb__kb_search', 'mcp__ad_growth__update_campaign_budget', 'mcp__ad_kb__unused_tool'],
      activeAllowlist: ['mcp__ad_kb__kb_search', 'mcp__ad_growth__update_campaign_budget'],
    })
    expect(metrics.activeCount).toBe(2)
    expect(metrics.prunedOutCount).toBe(1)
    expect(metrics.directPassCount).toBe(1)
    expect(metrics.manualConfirmCount).toBe(1)
    expect(metrics.estimatedParamTokens).toBeGreaterThan(40)

    const inspectorDom = mountElement(createElement(EffectiveToolsetInspector, {
      tools: ['mcp__ad_kb__kb_search', 'mcp__ad_growth__update_campaign_budget'],
      variant: 'footer-pill',
    }))
    expect(inspectorDom.textContent).toContain('免审直通 1')
    expect(inspectorDom.textContent).toContain('需人工确认 1')

    expect(computeDirtyFormHash({ b: 2, a: 1 })).toBe(computeDirtyFormHash({ a: 1, b: 2 }))
    expect(hasDirtyFormChanged({ url: 'https://a.example' }, { url: 'https://b.example' })).toBe(true)

    const onClose = vi.fn()
    const onSaveDirty = vi.fn()
    const drawerDom = mountElement(createElement(ConnectorDrawer, {
      server: makeServer(),
      onClose,
      isDirty: true,
      onSaveDirty,
    }))
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(drawerDom.textContent).toContain('当前更改尚未保存')
    expect(drawerDom.textContent).toContain('保存修改')
    expect(drawerDom.textContent).toContain('放弃更改')
    expect(drawerDom.textContent).toContain('继续编辑')

    const continueBtn = Array.from(drawerDom.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === '继续编辑')!
    act(() => { continueBtn.click() })
    expect(onClose).not.toHaveBeenCalled()
    expect(drawerDom.querySelector('.sg-dirty-close-bar')).toBeNull()

    expect(CONNECTOR_DIAGNOSTIC_CATEGORIES).toHaveLength(8)
    const samples: ReadonlyArray<[string, string]> = [
      ['HTTP 401 token-expired', '凭证过期或未授权'],
      ['spawn uvx ENOENT', '本地运行环境缺失'],
      ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', '企业网络证书拦截'],
      ['ssrf-private-ip-refused 169.254.169.254', '私网地址安全阻断'],
      ['HTTP 429 rate-limit exceeded', '服务繁忙或队列已满'],
      ['circuit-breaker-tripped', '连续失败自动熔断'],
      ['HTTP 404 manifest-unreachable', '服务清单不可达'],
      ['path-jail-not-allowed', '工作区范围未授权'],
    ]
    for (const [raw, expectedZh] of samples) {
      expect(classifyConnectorDiagnostic(raw).categoryLabelZh).toBe(expectedZh)
    }

    const onRecheck = vi.fn()
    const healDom = mountElement(createElement(ConnectorSelfHealCard, {
      errorCode: 'HTTP 401 unauthorized_client',
      onRecheck,
    }))
    expect(healDom.textContent).toContain('凭证过期或未授权')
    expect(healDom.querySelector('details[data-tech-detail="true"]')?.textContent).toContain('unauthorized_client')
    act(() => { (healDom.querySelector('button[aria-label="重新检测连接状态"]') as HTMLButtonElement).click() })
    expect(onRecheck).toHaveBeenCalledTimes(1)
  })

  it('renders BusinessCanvasFrame with sandbox=allow-scripts zero-network CSP and physically locks solid disabled publish button on veto', () => {
    const onPublishDraft = vi.fn()
    const paneDom = mountElement(createElement(BusinessCanvasStorefrontPane, {
      skuLabel: 'PUMP-EU-02',
      marketLabel: 'EU',
      priceSummary: '€129.00 含税',
      buildSha256: 'a'.repeat(64),
      srcDoc: '<html><head></head><body><h1>Draft</h1><img src="https://evil.example/t.png"></body></html>',
      gateVerdict: {
        status: 'BLOCKED_VETO',
        publishLocked: true,
        continuityPassed: true,
        compliancePassed: false,
        violations: [{
          gateId: 'P0_MATERNAL_MEDICAL_THERAPEUTIC',
          gateGroup: 'p0_compliance',
          categoryZh: '母婴与医疗疾病疗效违禁宣称',
          field: 'claimsText',
          offendingSegment: 'cures mastitis',
          guidanceZh: '移除医疗疗效宣称。',
        }],
      },
      onPublishDraft,
    }))

    const iframe = paneDom.querySelector('iframe.sage-business-canvas-iframe') as HTMLIFrameElement
    expect(iframe).not.toBeNull()
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('srcdoc') ?? iframe.srcdoc).toContain("default-src 'none'")
    expect(iframe.getAttribute('srcdoc') ?? iframe.srcdoc).not.toContain('https://evil.example')

    const pubBtn = paneDom.querySelector('button[data-action="publish-storefront-draft"]') as HTMLButtonElement
    expect(pubBtn.disabled).toBe(true)
    expect(pubBtn.className).toContain('sage-storefront-publish-btn')
    expect(pubBtn.title).not.toBe('')
    expect(SAGE_WAVE_H2_CSS).toContain('.sage-storefront-publish-btn:disabled { background: var(--sage-disabled); color: var(--sage-disabled-text);')
    act(() => { pubBtn.click() })
    expect(onPublishDraft).not.toHaveBeenCalled()
  })
})
