// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, useRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_DESKTOP_BUNDLE_BYTES } from '../../../../scripts/gates/gate-bundle-footprint.mjs'
import type { StoreAccessPlanConfirmRead, StoreAccessPlanPreviewRead } from '../../src/domain/access-plan-contracts.js'
import { SAGE_Z_INDEX_TOKEN_NAMES, SAGE_Z_INDEX_TOKENS, renderSageMotionTokenCss } from '../../src/product/motion-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { PortalFloatingLayer } from '../../src/product/app/desktop/ui/portal-layer.js'
import { ExpertPortrait } from '../../src/product/app/desktop/ui/expert-avatar.js'
import { buildD4ScenarioMarkdown } from '../../src/web-harness/harness-d4-scenarios.js'
import { ContextCompactionDivider } from '../../src/product/app/desktop/session/context-compaction-divider.js'
import { SessionBatchProgressCard } from '../../src/product/app/desktop/session/session-batch-progress-card.js'
import { ComposerMultimodalSoftHint, ComposerRuntimeBar } from '../../src/product/app/desktop/composer/composer-runtime-bar.js'
import { SessionMainColumn } from '../../src/product/app/desktop/session/session-main-column.js'
import { SessionSideChatDrawer } from '../../src/product/app/desktop/session/session-side-chat-drawer.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { AccessPlanPairingDrawer } from '../../src/product/app/desktop/extensions/access-plan-pairing-drawer.js'
import { MarketPluginDrawer } from '../../src/product/app/desktop/extensions/market-plugin-drawer.js'
import { sanitizeCapabilityTerm } from '../../src/product/app/desktop/extensions/extensions-failure-surfaces.js'
import { ConnectorDrawer } from '../../src/product/app/desktop/extensions/connector-drawer.js'
import { PresetSkillDetail, PresetSkillGroups } from '../../src/product/app/desktop/extensions/preset-skills-view.js'
import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'
import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import { PLUGIN_MARKET_REGISTRY } from '../../src/product/plugin-market-registry.generated.js'

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const roots: Root[] = []
const hosts: HTMLDivElement[] = []

function render(node: ReactNode): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  roots.push(root)
  hosts.push(host)
  return host
}

function mockRect(el: Element, rect: Partial<DOMRect>): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: rect.left ?? 0,
      y: rect.top ?? 0,
      left: rect.left ?? 0,
      top: rect.top ?? 0,
      width: rect.width ?? 0,
      height: rect.height ?? 0,
      right: rect.right ?? (rect.left ?? 0) + (rect.width ?? 0),
      bottom: rect.bottom ?? (rect.top ?? 0) + (rect.height ?? 0),
      toJSON: () => ({}),
    }),
  })
}

const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
})

afterEach(() => {
  while (roots.length > 0) {
    const r = roots.pop()!
    act(() => { r.unmount() })
  }
  while (hosts.length > 0) hosts.pop()!.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

describe('Wave D5 Atelier 3.0 Foundation, DSH 5 Closures, and Discovery De-noising (ADR-0725)', () => {
  it('relaxes desktop bundle budget strictly to 3,650,000 B across gate and renderer config', () => {
    expect(MAX_DESKTOP_BUNDLE_BYTES).toBe(3_650_000)
    const buildRenderer = readFileSync(join(SHELL_ROOT, 'scripts/build-renderer.mjs'), 'utf8')
    expect(buildRenderer).toContain('MAX_DESKTOP_BUNDLE_BYTES = 3_650_000')
  })

  it('defines 9-layer Z-index tokens (0..80), portal > modal CSS, and < 12px PortalFloatingLayer edge auto-flip', () => {
    expect(SAGE_Z_INDEX_TOKEN_NAMES).toEqual([
      'z-canvas', 'z-sticky', 'z-composer', 'z-action-dock', 'z-drawer',
      'z-modal', 'z-portal', 'z-toast', 'z-lockscreen',
    ])
    expect(SAGE_Z_INDEX_TOKENS).toEqual({
      'z-canvas': '0',
      'z-sticky': '10',
      'z-composer': '20',
      'z-action-dock': '30',
      'z-drawer': '40',
      'z-modal': '50',
      'z-portal': '60',
      'z-toast': '70',
      'z-lockscreen': '80',
    })
    expect(Number(SAGE_Z_INDEX_TOKENS['z-portal'])).toBeGreaterThan(Number(SAGE_Z_INDEX_TOKENS['z-modal']))
    const motionCss = renderSageMotionTokenCss()
    expect(motionCss).toContain('--z-portal: 60;')
    expect(motionCss).toContain('--z-modal: 50;')
    expect(motionCss).toContain('--atelier-accent: var(--sage-brand);')
    expect(SAGE_DESKTOP_CSS).toContain('z-index: var(--z-portal)')
    expect(SAGE_DESKTOP_CSS).toContain('z-index: var(--z-modal)')

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 })

    function EdgePortalHarness(): ReactNode {
      const anchorRef = useRef<HTMLButtonElement>(null)
      const floatingRef = useRef<HTMLDivElement>(null)
      return (
        <div className="sage-desktop">
          <button
            ref={(el) => {
              anchorRef.current = el
              if (el !== null) mockRect(el, { left: 740, top: 575, width: 48, height: 22, right: 788, bottom: 597 })
            }}
            type="button"
            aria-label="边缘提示"
            title="边缘提示"
          >
            ?
          </button>
          <PortalFloatingLayer anchorRef={anchorRef} floatingRef={floatingRef} open role="tooltip">
            <span>边缘自适应提示</span>
          </PortalFloatingLayer>
        </div>
      )
    }

    const host = render(<EdgePortalHarness />)
    const floating = host.querySelector<HTMLDivElement>('.sg-portal-layer')!
    expect(floating).not.toBeNull()
    expect(floating.getAttribute('data-portal-mounted')).toBe('portal')
    // Re-measure with non-zero popover dimensions so both Y and X edge flips trigger (< 12px margin)
    mockRect(floating, { left: 0, top: 0, width: 220, height: 80, right: 220, bottom: 80 })
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(floating.getAttribute('data-flipped-y')).toBe('true')
    expect(floating.getAttribute('data-flipped-x')).toBe('true')
    expect(floating.style.left).toBe('568px')
    expect(Number.parseFloat(floating.style.top)).toBeLessThan(575)
  })

  it('enforces tri-state avatar radii (999px/8px/6px), single-char translateY(-0.5px) glyph, and named icon-only buttons', () => {
    expect(SAGE_DESKTOP_CSS).toMatch(/\.sidebar-account-avatar[\s\S]*?border-radius:\s*999px\s*!important/u)
    expect(SAGE_DESKTOP_CSS).toMatch(/\.expert-mineral-seal[\s\S]*?border-radius:\s*8px\s*!important/u)
    expect(SAGE_DESKTOP_CSS).toMatch(/\[data-avatar-kind="app"\][\s\S]*?border-radius:\s*6px\s*!important/u)
    expect(SAGE_DESKTOP_CSS).toContain('transform: translateY(-0.5px)')

    const host = render(<ExpertPortrait expertId="CUSTOM-Z" alias="长名专家" />)
    const seal = host.querySelector('.expert-mineral-seal.is-fallback')!
    expect(seal.getAttribute('data-avatar-kind')).toBe('expert')
    const glyph = seal.querySelector('.expert-seal-glyph')!
    expect(glyph.textContent).toBe('长')
    expect(Array.from(glyph.textContent ?? '')).toHaveLength(1)

    // Verify no unnamed icon-only buttons in A01 header & side-chat drawer
    const wfHost = render(<WorkflowsPane />)
    for (const btn of wfHost.querySelectorAll('button')) {
      const txt = (btn.textContent ?? '').trim()
      if (txt === '') {
        expect(btn.getAttribute('aria-label')?.trim() ?? '').not.toBe('')
        expect(btn.getAttribute('title')?.trim() ?? '').not.toBe('')
      }
    }
  })

  it('closes A08g German 19% VAT waterfall to €9.66 (€36,480 / €17,794 / 1,842 台) with comment-free =LET(...) formula', () => {
    const md = buildD4ScenarioMarkdown('a08g')
    expect(md).toContain('€36,480')
    expect(md).toContain('€17,794 / 1,842 台')

    const excelBlock = /```excel\s*\n([\s\S]*?)```/u.exec(md)?.[1]?.trim() ?? ''
    expect(excelBlock.startsWith('=LET(')).toBe(true)
    expect(excelBlock).not.toContain('//')

    const chartMatches = [...md.matchAll(/```sage-chart\s*\n([\s\S]*?)```/gu)]
    const waterfallJson = chartMatches
      .map((m) => JSON.parse(m[1]!.trim()) as { kind: string; steps?: Array<{ label: string; delta: number; kind?: string }> })
      .find((c) => c.kind === 'waterfall')
    expect(waterfallJson?.steps).toBeDefined()
    const nonTotalSum = waterfallJson!.steps!
      .filter((s) => s.kind !== 'total')
      .reduce((acc, s) => acc + s.delta, 0)
    const totalStep = waterfallJson!.steps!.find((s) => s.kind === 'total')!
    expect(Number(nonTotalSum.toFixed(2))).toBe(9.66)
    expect(totalStep.delta).toBe(9.66)
  })

  it('covers all 5 DSH native runtime closures (compaction, Flighty, ComposerRuntimeBar/multimodal hint, queued slot, A10a promote)', () => {
    // 1. Context compaction divider expands anchored rules
    const compactHost = render(
      <ContextCompactionDivider
        compactedTurns={6}
        preservedRules={['德国站 19% VAT 含税售价核算口径锁定', '仅产出本地草稿']}
      />,
    )
    const trigger = compactHost.querySelector<HTMLButtonElement>('.dsh-compaction-trigger')!
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(compactHost.querySelector('.dsh-compaction-panel')).toBeNull()
    act(() => { trigger.click() })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(compactHost.querySelector('.dsh-compaction-panel')?.textContent).toContain('德国站 19% VAT 含税售价核算口径锁定')

    // 2. Flighty micro-telemetry renders 3/5 步骤 · 已耗时 01:14 + reassurance
    const flightyHost = render(
      <SessionBatchProgressCard
        executing
        lastTurnEnd={null}
        plans={{
          state: 'read',
          plans: [{
            planId: 'p1',
            revision: 1,
            title: '德国站核验',
            status: 'active',
            updatedAt: '2026-12-27T07:00:00Z',
            steps: [1, 2, 3, 4, 5].map((n) => ({ stepNo: n, title: `步骤${String(n)}`, status: n <= 2 ? 'done' : n === 3 ? 'running' : 'pending' })),
          }],
        } as never}
        artifacts={{
          state: 'read',
          cards: [
            { artifactId: 'a1', name: '产物1', state: 'ready', kind: 'sheet' },
            { artifactId: 'a2', name: '产物2', state: 'ready', kind: 'doc' },
          ],
          preview: { state: 'idle' },
        } as never}
      />,
    )
    expect(flightyHost.querySelector('.dsh-flighty-metrics')?.textContent).toBe('3/5 步骤 · 已耗时 01:14')
    expect(flightyHost.querySelector('.dsh-flighty-reassure')?.textContent).toBe('关闭窗口仍会在后台运行')

    // 3. ComposerRuntimeBar + multimodal soft hint preserving image attachments
    const attachments = [{ itemId: 'img-1', name: 'listing.png', mimeType: 'image/png' }]
    const onRestore = vi.fn()
    const expert = EXPERT_REGISTRY.experts[0]!
    const runtimeHost = render(
      <div>
        <ComposerRuntimeBar activeExpert={expert} modelLabel="自动" />
        <ComposerMultimodalSoftHint attachments={attachments} activeModelId="deepseek-chat" onRestoreMultimodal={onRestore} />
      </div>,
    )
    expect(runtimeHost.querySelector('.dsh-runtime-summary')?.textContent).toBe(`主责：${expert.alias} · 模型：自动`)
    const permBtn = runtimeHost.querySelector<HTMLButtonElement>('.dsh-permission-badge')!
    expect(permBtn.textContent).toContain('工作区可写 · 需审批')
    act(() => { permBtn.click() })
    const readOnlyOpt = runtimeHost.querySelector<HTMLButtonElement>('[data-preset="read-only"]')!
    act(() => { readOnlyOpt.click() })
    expect(permBtn.getAttribute('data-dsh-permission')).toBe('read-only')
    const restoreBtn = runtimeHost.querySelector<HTMLButtonElement>('.dsh-multimodal-restore-btn')!
    act(() => { restoreBtn.click() })
    expect(onRestore).toHaveBeenCalledTimes(1)
    expect(attachments).toHaveLength(1)

    // 4. Queued follow-up slot steer & withdraw
    const onSteerQueued = vi.fn()
    const onQueueChange = vi.fn()
    const onSuggest = vi.fn()
    const noop = (): void => {}
    const mainHost = render(
      <SessionMainColumn
        scrollerRef={{ current: null }}
        transcriptEndRef={{ current: null }}
        measureDistance={() => 0}
        onAnchoredScrollBottom={noop}
        showScrollBottom={false}
        turns={[]}
        nodes={[]}
        messages={[]}
        userFlagProps={() => ({ flagged: false, pending: false, onToggle: noop })}
        userFlagPropsForRef={() => ({ flagged: false, pending: false, onToggle: noop })}
        flagControls={{ canFlag: false, reason: 'none' } as never}
        assistantTurn={null}
        assistantFlagged={false}
        execution="executing"
        lastTurnEnd={null}
        streamBroken={false}
        streaming={null}
        streamingReasoning={[]}
        streamPhase="idle"
        approvals={{ state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null } as never}
        clarifications={{ state: 'read', pending: [], deferred: [], answered: [] } as never}
        pending={[]}
        queue={{
          state: 'read',
          reason: null,
          occurrences: [{ queueItemId: 'q-1', preview: '对比法国站退货差异', position: 'queued', truncated: false }],
        } as never}
        showCompletedReplyActions={false}
        replyMenuOpen={false}
        onReplyMenuOpenChange={noop}
        replyNote={null}
        onReplyNote={noop}
        feedbackRequestId={null}
        onFeedbackRequestId={noop}
        matterRef="m61-a07-session-running"
        onSteerQueued={onSteerQueued}
        onQueueChange={onQueueChange}
        onSuggest={onSuggest}
      />,
    )
    expect(mainHost.querySelector('[data-compaction-divider="true"]')).not.toBeNull()
    const slot = mainHost.querySelector('[data-queued-followup-slot="true"]')!
    expect(slot.textContent).toContain('排队中 · 本轮完成后自动发送')
    act(() => { slot.querySelector<HTMLButtonElement>('[data-action="steer-followup"]')!.click() })
    expect(onSteerQueued).toHaveBeenCalledWith({ queueItemId: 'q-1', preview: '对比法国站退货差异' })
    act(() => { slot.querySelector<HTMLButtonElement>('[data-action="withdraw-followup"]')!.click() })
    expect(onQueueChange).toHaveBeenCalledWith({ kind: 'remove', itemId: 'q-1' })
    expect(onSuggest).toHaveBeenCalledWith('对比法国站退货差异', false)

    // 5. A10a side-chat [转为独立任务 ↗]
    const onPromote = vi.fn()
    const sideHost = render(
      <SessionSideChatDrawer
        open
        sideChats={{ state: 'read', items: [] } as never}
        quotedExcerpt="德国站退货率异常抬升"
        onPromoteToTask={onPromote}
        onClose={noop}
      />,
    )
    const promoteBtn = sideHost.querySelector<HTMLButtonElement>('[data-action="promote-side-chat"]')!
    expect(promoteBtn.textContent?.trim()).toBe('转为独立任务 ↗')
    act(() => { promoteBtn.click() })
    expect(onPromote).toHaveBeenCalledWith('德国站退货率异常抬升')
  })

  it('verifies Layer 3/5 discovery de-noising (A01, A20c, A21, A18 danger modal, A15/45 skills)', async () => {
    // A01: 2-layer header + zero Zone 0
    const wfHost = render(<WorkflowsPane />)
    expect(wfHost.querySelector('.workflows-pane')?.getAttribute('data-zone0-inline')).toBe('false')
    expect(wfHost.querySelector('.wf-atelier-header[data-wf-topbar-layers="2"]')).not.toBeNull()
    expect(wfHost.querySelector('[data-zone0-status="true"]')).toBeNull()
    expect(wfHost.querySelector('.wf-card-grid')).not.toBeNull()

    // A20c: <= 2 capsules, zero ADR-0687/partial_blocked/sha256 leak, shows 校验指纹
    const allTrue = { mounted: true, observed: true, enabled: true, approved: true, compatible: true, authorized: true, available: true }
    const partialDim = { ...allTrue, authorized: false, available: false }
    const preview: StoreAccessPlanPreviewRead = {
      state: 'read',
      planId: '11111111-2222-4333-8444-555555555555',
      planCode: 'AP-20261227-D501',
      planKind: 'initial',
      accountId: 'acc-1',
      accountLabel: '众妙之门',
      issuedAt: '2026-12-27T02:00:00Z',
      expiresAt: '2027-01-03T02:00:00Z',
      frozenPlanDigest: `sha256:${'b'.repeat(64)}`,
      payloadSha256: 'b'.repeat(64),
      maxPermissionTier: 'read_only',
      reusedComponents: [],
      addedComponents: [{
        slug: 'return-triage-workflow',
        assetKind: 'workflow',
        category: 'workflow',
        bucketLabel: '工作流',
        pinnedVersion: '1.2.0',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: [],
        preflightSevenDim: partialDim,
        unmetDimensions: ['authorized', 'available'],
      }],
      automationSlugs: ['return-triage-workflow'],
      permissionSummary: { maxPermissionTier: 'read_only', requestedConnectors: [], scopeNotes: ['只读'] },
      quotaSummary: { reservedCredits: 0, addedCount: 1, reusedCount: 0, requiredCount: 1 },
    }
    const confirm: StoreAccessPlanConfirmRead = {
      state: 'mounted',
      planCode: 'AP-20261227-D501',
      overallState: 'partial_blocked',
      automationEnabled: false,
      retainedSafeCount: 0,
      items: [{
        slug: 'return-triage-workflow',
        bucketLabel: '工作流',
        disposition: 'added',
        state: 'pending',
        reasonCode: 'connector_auth_required',
        retainedSafe: false,
        sevenDim: partialDim,
      }],
      receiptSync: { planCode: 'AP-20261227-D501', syncState: 'pending', attemptCount: 1, lastErrorCode: null, updatedAt: '2026-12-27T02:05:00Z' },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const s = String(url)
      if (s.includes('preview')) return new Response(JSON.stringify(preview), { status: 200, headers: { 'content-type': 'application/json' } })
      return new Response(JSON.stringify(confirm), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const a20cHost = render(<AccessPlanPairingDrawer initialPlanCode="AP-20261227-D501" triggerSeq={1} onClose={() => {}} />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(a20cHost.textContent).toContain('校验指纹')
    expect(a20cHost.textContent).not.toMatch(/ADR-0687|partial_blocked|sha256/iu)
    expect(a20cHost.querySelectorAll('.access-plan-state-pill, .access-plan-dim-chip, .access-plan-badge').length).toBeLessThanOrEqual(2)
    expect(a20cHost.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(a20cHost.querySelector('.access-plan-dot-table')).not.toBeNull()
    act(() => { a20cHost.querySelector<HTMLButtonElement>('button[aria-label="确认执行装配"]')!.click() })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(a20cHost.querySelector('[data-overall-state="partial-locked"]')).not.toBeNull()
    expect(a20cHost.querySelectorAll('.access-plan-state-pill, .access-plan-dim-chip, .access-plan-badge').length).toBeLessThanOrEqual(2)
    expect(a20cHost.textContent).not.toMatch(/ADR-0687|partial_blocked|sha256/iu)

    // A21: BrowserSkill maps browser_snapshot -> 页面结构快照
    expect(sanitizeCapabilityTerm('calls bsk_browser_snapshot and browser_snapshot')).toBe('calls 页面结构快照 and 页面结构快照')
    const browserEntry = PLUGIN_MARKET_REGISTRY.find((p) => p.id.includes('browser'))!
    const a21Host = render(
      <MarketPluginDrawer
        entry={browserEntry}
        installState={{ kind: 'none' }}
        submitError={null}
        onInstall={() => {}}
        onClose={() => {}}
      />,
    )
    expect(a21Host.textContent).toContain('页面结构快照')
    expect(a21Host.textContent).not.toMatch(/browser_snapshot/iu)

    // A18: 断开并撤销授权 -> 460px z-50 danger alertdialog focused on 取消
    const a18Host = render(
      <ConnectorDrawer
        server={{
          serverName: 'amazon-sp',
          displayName: 'Amazon SP',
          transport: 'stdio',
          state: 'mounted',
          authState: 'authorized',
          configState: 'saved',
          runtimeState: 'verified_active',
          tools: ['list_orders'],
          affectedExpertIds: ['AGT-001'],
          affectedWorkflowSlugs: ['wf-1'],
          boundKnowledgeBaseIds: ['kb-1'],
        } as never}
        onClose={() => {}}
      />,
    )
    const revokeBtn = a18Host.querySelector<HTMLButtonElement>('.connector-revoke-btn')!
    expect(revokeBtn.textContent?.trim()).toBe('断开并撤销授权')
    act(() => { revokeBtn.click() })
    const alertDialog = a18Host.querySelector<HTMLElement>('[role="alertdialog"].connector-revoke-dialog')!
    expect(alertDialog).not.toBeNull()
    expect(document.activeElement?.getAttribute('data-role')).toBe('cancel')
    expect(document.activeElement?.textContent?.trim()).toBe('取消')
    expect(alertDialog.querySelector('[data-role="confirm"].danger-button')).not.toBeNull()
    expect(SAGE_DESKTOP_CSS).toContain('max-width: 460px')
    expect(SAGE_DESKTOP_CSS).toContain('background: var(--sage-danger)')

    // A15/45: L3 已验证 dot + 24px mineral seals + solid disabled declaration-only button
    const skills = presetSkillCatalog().groups.flatMap((g) => g.skills)
    const declOnlySkill = skills.find((s) => !s.hasBody) ?? skills[0]!
    const levels = Object.fromEntries([[declOnlySkill.id, 'L3' as const]])
    const a15Host = render(
      <PresetSkillGroups
        query=""
        onOpen={() => {}}
        onUseSkill={() => {}}
        verificationLevels={levels}
      />,
    )
    expect(a15Host.querySelector('[data-skill-verified="L3"]')?.textContent).toContain('已验证')
    expect(a15Host.querySelectorAll('.preset-skill-seals .expert-mineral-seal').length).toBeGreaterThan(0)
    if (!declOnlySkill.hasBody) {
      const lockedBtn = a15Host.querySelector<HTMLButtonElement>('button[data-skill-body="declaration-only"]')!
      expect(lockedBtn.disabled).toBe(true)
      expect(lockedBtn.className).toContain('ds1-solid-disabled')
    }
    const detailHost = render(
      <PresetSkillDetail
        skill={declOnlySkill}
        onBack={() => {}}
        onUseSkill={() => {}}
        verificationLevels={levels}
      />,
    )
    expect(detailHost.querySelector('[data-skill-verified="L3"]')?.textContent).toContain('已验证')
    expect(detailHost.querySelectorAll('.review-expert .expert-mineral-seal').length).toBeGreaterThan(0)
  })
})
