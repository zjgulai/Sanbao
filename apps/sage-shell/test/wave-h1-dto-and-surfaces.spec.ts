/** @vitest-environment jsdom */
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { executeDeterministicCalculator } from '../src/domain/deterministic-calculators.js'
import type { ContentReviewReportDTO, EvidenceOccurrenceRef, MarketInsightItemDTO } from '../src/domain/evo-contracts.js'
import { mutateReviewStore, readReviewStore } from '../src/main/matter/review-store.js'
import { createBusinessActions, createDefaultLocalBusinessActionExecutor } from '../src/main/session/business-actions.js'
import { AutomationRuleDetail } from '../src/product/app/desktop/automation/automation-rule-detail.js'
import { StoreRunPanel } from '../src/product/app/desktop/extensions/store-run-panel.js'
import { WorkflowsPane } from '../src/product/app/desktop/extensions/workflows-pane.js'
import { KnowledgeAuthScopeView } from '../src/product/app/desktop/knowledge/knowledge-auth-scope-view.js'
import { OWNERSHIP_LABELS } from '../src/product/app/desktop/knowledge/knowledge-scope-copy.js'
import { computeFederatedHits } from '../src/product/app/desktop/knowledge/search-federated.js'
import { DesktopPage } from '../src/product/app/desktop/page.js'
import { assembleConversation } from '../src/product/app/desktop/session/session-assembly.js'
import { DeterministicCalculatorCard } from '../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import { MarketInsightsCard } from '../src/product/app/desktop/session/MarketInsightsCard.js'
import { applyContentReviewReport } from '../src/product/app/desktop/session/review-directory.js'
import { ContentReviewCard } from '../src/product/app/desktop/session/review-reports-section.js'
import { EnterprisePane } from '../src/product/app/desktop/settings/enterprise-pane.js'

const mounted: Array<() => void> = []
const tempDirs: string[] = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

function mountUi(node: ReturnType<typeof createElement>): HTMLDivElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave H1: 5 DTO closures + A08f + UI-T17/T18 + 01b + Zone 0 + static surfaces', () => {
  it('renders A08f PASS exact decimals and INDETERMINATE_MISSING_INPUT amber abstention without estimation', () => {
    const passInputs = {
      selling_price: '39.90',
      landed_cogs: '9.20',
      platform_referral_fee: '5.99',
      fulfillment_fee: '4.10',
      return_reserve: '1.20',
      min_target_margin_pct: '20.00',
    }
    const passRes = executeDeterministicCalculator('gross_margin_breakeven_roas', passInputs, { quantity_unit: 'piece' })
    expect(passRes.ok).toBe(true)
    const abstainInputs = {
      marketplace: 'amazon_de',
      package_length: '42.0',
      package_width: '28.5',
      max_allowed_longest_side: '45.0',
      max_allowed_length_plus_girth: '165.0',
      max_allowed_weight: '23.0',
      title_char_length: 142,
      max_allowed_title_chars: 200,
    }
    const abstainRes = executeDeterministicCalculator('listing_compliance_threshold', abstainInputs, { length_unit: 'cm', weight_unit: 'kg' })
    if (!passRes.ok || !abstainRes.ok) throw new Error('calc fixture failed')
    expect(abstainRes.verdict === 'INDETERMINATE_MISSING_INPUT').toBe(true)

    const node = mountUi(createElement(DeterministicCalculatorCard, {
      card: {
        title: '德国站毛利与包装合规双核',
        skuRef: 'SKU-DE-09',
        engineVersion: 'calc-engine-2.7.0',
        invocations: [
          {
            schema_version: '1.0',
            invocation_id: 'inv-pass',
            calculator_kind: 'gross_margin_breakeven_roas',
            formula_version: passRes.formulaVersion,
            currency: 'EUR',
            unit_declarations: { quantity_unit: 'piece' },
            llm_freehand_arithmetic_allowed: false,
            input_snapshot_sha256: 'a'.repeat(64),
            inputs: passInputs,
            verdict: passRes.verdict,
            missing_fields: passRes.missingFields,
            outputs: passRes.outputs,
          },
          {
            schema_version: '1.0',
            invocation_id: 'inv-abstain',
            calculator_kind: 'listing_compliance_threshold',
            formula_version: abstainRes.formulaVersion,
            currency: 'EUR',
            unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
            llm_freehand_arithmetic_allowed: false,
            input_snapshot_sha256: 'b'.repeat(64),
            inputs: abstainInputs,
            verdict: abstainRes.verdict,
            missing_fields: abstainRes.missingFields,
            outputs: abstainRes.outputs,
          },
        ],
      },
    }))
    expect(node.textContent).toContain('确定性核算')
    expect(node.textContent).toContain(passRes.formulaVersion)
    expect(node.querySelector('.det-calc-abstain')).not.toBeNull()
    expect(node.querySelector('.det-calc-abstain')?.textContent).toContain('package_height')
  })

  it('persists local business action drafts with 0600 mode and keeps unverified remote writes in pending_verification', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-ba-drafts-'))
    tempDirs.push(dir)
    const draftsFile = join(dir, 'matters', 'business-action-drafts.json')
    const localExecutor = createDefaultLocalBusinessActionExecutor({
      draftsFile,
      now: () => '2026-12-19T00:00:00.000Z',
    })
    const localStore = createBusinessActions({ now: () => '2026-12-19T00:00:00.000Z', nextId: () => '1', invoke: localExecutor })
    const prepLocal = localStore.prepare({
      matterRef: 'matter:h1',
      action: { actionId: 'act-save', intent: 'save_deliverable', label: '转存成果草稿', availability: 'ready', payload: { summary: 'test' } },
    })
    expect(prepLocal.state).toBe('prepared')
    if (prepLocal.state !== 'prepared') return
    const ansLocal = await localStore.answer({ matterRef: 'matter:h1', requestId: prepLocal.card.requestId, outcome: 'allowed-once' })
    expect(ansLocal.state).toBe('recorded')
    if (ansLocal.state !== 'recorded') return
    expect(ansLocal.receipt.state).toBe('effective')
    expect(ansLocal.receipt.revisionId).toMatch(/^rev-[a-f0-9]{12}$/u)
    expect(statSync(draftsFile).mode & 0o777).toBe(0o600)
    expect(readFileSync(draftsFile, 'utf8')).toContain('act-save')

    const pendingStore = createBusinessActions({
      now: () => '2026-12-19T00:00:00.000Z',
      nextId: () => '2',
      invoke: async () => ({ ok: true, receiptId: 'ba-exec:pending', pendingVerification: true, revisionId: null }),
    })
    const prepRemote = pendingStore.prepare({
      matterRef: 'matter:h1',
      action: { actionId: 'act-ship', intent: 'adjust_free_shipping', label: '调高包邮门槛', availability: 'ready', payload: {} },
    })
    if (prepRemote.state !== 'prepared') throw new Error('expected prepared')
    const ansRemote = await pendingStore.answer({ matterRef: 'matter:h1', requestId: prepRemote.card.requestId, outcome: 'allowed-once' })
    expect(ansRemote).toMatchObject({ state: 'recorded', receipt: { state: 'pending_verification', verifyOnly: true, revisionId: null } })

    const nodes = assembleConversation({ approvalReceipts: [ansRemote.state === 'recorded' ? ansRemote.receipt : neverReceipt()] })
    const receiptNode = nodes.find((n) => n.kind === 'receipt')
    expect(receiptNode?.kind === 'receipt' ? receiptNode.text : '').toContain('状态待核定')
    expect(receiptNode?.kind === 'receipt' ? receiptNode.text : '').not.toContain('已执行')
  })

  it('enforces UI-T18 review anti-false-positive, RPT-* rejection, baseline mismatch guard, and A08e 律衡 gate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-review-h1-'))
    tempDirs.push(dir)
    const created = mutateReviewStore(dir, {
      kind: 'report-create',
      matterId: 'matter:h1',
      baselinePackageRevisionId: 'rev-base-1',
      verdict: '需修订 1 处',
      expertIds: ['AGT-044'],
      findings: [{
        category: '法规',
        severity: 'high',
        quote: '第一行安全\n医疗级抑菌宣称\n第一行安全',
        suggestion: '食品接触级不锈钢',
        basis: '德国合规',
        occurrenceRef: {
          filePath: 'listing.md',
          revisionId: 'rev-base-1',
          startLine: 2,
          endLine: 2,
          exactQuote: '医疗级抑菌宣称',
        },
      }],
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') return
    const mismatch = mutateReviewStore(dir, {
      kind: 'report-apply-all',
      reportId: created.id,
      baselineDocument: { filePath: 'listing.md', revisionId: 'rev-stale', content: 'x' },
    })
    expect(mismatch).toMatchObject({ state: 'rejected', code: 'review-baseline-mismatch' })
    const applied = mutateReviewStore(dir, {
      kind: 'report-apply-all',
      reportId: created.id,
      baselineDocument: { filePath: 'listing.md', revisionId: 'rev-base-1', content: '医疗级抑菌宣称\n医疗级抑菌宣称\n结尾' },
    })
    expect(applied.state).toBe('saved')
    if (applied.state === 'saved') {
      expect(applied.newPackageRevisionId).toMatch(/^pkg-rev-[a-f0-9]{12}$/u)
    }
    const readBack = readReviewStore(dir)
    expect(readBack.state === 'read' ? readBack.reports[0]?.rewrittenText : '').toBe('医疗级抑菌宣称\n食品接触级不锈钢\n结尾')

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
      if (url === '/.sage/reviews' && body.action === 'report-create') return Response.json({ state: 'saved', id: 'RPT-ECHOED01' })
      return Response.json({ state: 'saved', id: 'RPT-ECHOED01' })
    }))
    const sampleReport: ContentReviewReportDTO = {
      baselinePackageRevisionId: 'rev-base-1',
      coverageState: 'partial',
      riskSummary: 'no_known_risk',
      operationState: 'idle',
      proposals: [{
        proposalId: 'p1',
        occurrenceRef: { filePath: 'listing.md', revisionId: 'rev-base-1', startLine: 2, endLine: 2, exactQuote: 'A' },
        replacementText: 'B',
        ruleCitation: '合规',
      }],
    }
    const resEcho = await applyContentReviewReport('matter:h1', sampleReport)
    expect(resEcho).toMatchObject({ operationState: 'awaiting_revision_receipt' })
    expect(resEcho?.newPackageRevisionId).toBeUndefined()

    const cardNode = mountUi(createElement(ContentReviewCard, {
      report: sampleReport,
      complianceGate: { reviewedByLvheng: false, onReplaceSafe: () => undefined },
    }))
    expect(cardNode.textContent).toContain('已检查范围内未发现')
    expect(cardNode.textContent).not.toContain('审核通过')
    expect(cardNode.querySelector('.content-review-risk-warning')).not.toBeNull()
    expect(cardNode.querySelector<HTMLButtonElement>('button[aria-label="导出审核报告"]')?.disabled).toBe(true)

    const onReplaceSafeDraft = vi.fn()
    const panelNode = mountUi(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: {
        runId: 'R-1',
        state: 'delivered',
        sampleSize: 40,
        sampleTier: 'ok',
        failureCode: '',
        charged: 0,
        beta: false,
        appealDeadline: null,
        deliverables: [{ kind: 'report', filename: 'r.md', size: 10, url: 'https://example.invalid/r.md' }],
      },
      busy: false,
      message: null,
      onEstimate: () => undefined,
      onQuote: () => undefined,
      onStart: () => undefined,
      onWidenTo90Days: () => undefined,
      onAppeal: () => undefined,
      handoffs: [{ key: 'listing', expertId: 'lvh', expertName: '律衡', label: '文案合规', gated: true }],
      drafts: [{ draftId: 'd-1', insightKey: 'listing', expertId: 'lvh', state: 'lvh_reviewing', title: '德站草稿', canCopy: false }],
      onReplaceSafeDraft,
    }))
    expect(panelNode.textContent).toContain('律衡复核中')
    const safeBtn = [...panelNode.querySelectorAll('button')].find((b) => b.textContent === '一键替换为安全表达')!
    await act(async () => { safeBtn.click() })
    expect(onReplaceSafeDraft).toHaveBeenCalledWith('d-1')
  })

  it('forwards UI-T17 cross-document lineRange refs, mounts 01b gate & 11 Zone 0 pages, and renders 79-81 + 39b/56-58', async () => {
    const openedRefs: EvidenceOccurrenceRef[] = []
    const item: MarketInsightItemDTO = {
      insightId: 'mi-1',
      evidenceLevel: 'supported_by_cases',
      caseCount: 3,
      claimText: '德站说明书问题',
      occurrenceRefs: [{ docId: 'doc-outside', docTitle: '外部汇总', lineRange: [12, 18], excerpt: '缺少德语指南' }],
    }
    const insightsNode = mountUi(createElement(MarketInsightsCard, {
      items: [item],
      visibleDocIds: new Set(['doc-local']),
      onOpenDocumentRef: (ref) => { openedRefs.push(ref) },
    }))
    const extBtn = insightsNode.querySelector<HTMLButtonElement>('button[data-ref-outside="true"]')!
    expect(extBtn.textContent).toContain('查看原文档 L12–18')
    await act(async () => { extBtn.click() })
    expect(openedRefs[0]?.lineRange).toEqual([12, 18])

    const gateNode = mountUi(createElement(DesktopPage, {
      readBootstrap: async () => ({ kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'light', density: 'comfortable', identityFailure: null, trialActive: false } as never }),
      readState: async () => ({ kind: 'unavailable', reason: 'test', code: null } as never),
      startupSecurityGate: { code: 'non-empty-unbound-dir', rootPath: '/Users/demo/Sage', onConfirmBind: () => undefined, onPickEmptyDir: () => undefined, onExit: () => undefined },
    }))
    expect(gateNode.ownerDocument.body.textContent).toContain('确认认领此目录')
    expect(gateNode.ownerDocument.body.textContent).toContain('选择空目录')
    expect(gateNode.ownerDocument.body.textContent).toContain('取消并退出')

    const keyNode = mountUi(createElement(DesktopPage, {
      readBootstrap: async () => ({ kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'light', density: 'comfortable', identityFailure: null, trialActive: false } as never }),
      readState: async () => ({ kind: 'unavailable', reason: 'test', code: null } as never),
      startupSecurityGate: { code: 'keychain_unseal_failed', rootPath: '/Users/demo/Sage', onPickEmptyDir: () => undefined, onExit: () => undefined },
    }))
    expect(keyNode.ownerDocument.body.textContent).toContain('系统钥匙串解封失败 · 已拒绝挂载')

    const pagesToCheck = ['工作流', '进行中', '全部任务', '收件', '成果', '专家', '知识中心', '扩展', '自动化'] as const
    // ADR-0725 D2 (workflows, extensions) and ADR-0727 D1/D2 (experts, knowledge) hide Zone 0 inline noise.
    const zone0HiddenPages = new Set<string>(['工作流', '专家', '知识中心', '扩展'])
    for (const p of pagesToCheck) {
      const shellNode = mountUi(createElement(DesktopPage, {
        initialPage: p,
        readBootstrap: async () => ({ kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'light', density: 'comfortable', identityFailure: null, trialActive: false } as never }),
        readState: async () => ({
          kind: 'read',
          runtime: { status: 'ready', message: 'ready', retryable: true },
          capability: { observed: true, agentPresets: [] },
        } as never),
      }))
      const zone0El = shellNode.querySelector('[data-zone0-status="true"]')
      if (zone0HiddenPages.has(p)) {
        expect(zone0El, `${p} hides inline Zone 0 per ADR-0725/0727`).toBeNull()
      } else {
        expect(zone0El, `${p} exposes Zone 0 status`).not.toBeNull()
      }
      if (p === '全部任务') {
        expect(shellNode.querySelector('button[aria-label="全部任务"]')?.getAttribute('aria-current')).toBe('page')
      }
      const wfNav = shellNode.querySelector('button[aria-label="工作流"]')
      expect(wfNav?.querySelector('.sidebar-badge')).toBeNull()
    }

    expect(OWNERSHIP_LABELS.sage_pack).toBe('Sage 知识包（官方只读）')
    const fed = computeFederatedHits('ERP', {
      readoutKnowledge: {
        state: 'read',
        bases: [{ baseId: 'kb-ext', name: 'ERP 同步', kind: 'mcp', scope: 'workspace', workspaceRefs: [], documentCount: 0, updatedAt: '2026-12-19', path: '/ext' }],
        repoWiki: { projects: [] },
      },
    })
    expect(fed.knowledge !== 'unavailable' ? fed.knowledge[0]?.subtitle : '').toContain('未知')

    const authScope = mountUi(createElement(KnowledgeAuthScopeView, {
      readoutKnowledge: { state: 'read', bases: [], repoWiki: { projects: [] } },
      sessionRedactedCount: 2,
      onOpenBase: () => undefined,
    }))
    expect(authScope.textContent).toContain('有 2 条你无权查看的依据')

    const wfPane = mountUi(createElement(WorkflowsPane, { initialWorkflowSlug: 'user-sentiment-analysis' }))
    expect(wfPane.textContent).toContain('用户情绪分析')

    const ruleDetail = mountUi(createElement(AutomationRuleDetail, {
      definition: {
        definitionId: 'd1',
        name: '月度巡检',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { mode: 'quarterly', sourceRef: 'DE', deliverableKind: 'report' }, threshold: { metric: 'negative_ratio_pct', atLeast: 15 } },
        enabled: true,
        nextRunAt: null,
      },
      runs: [{ runId: 'r1', definitionId: 'd1', startedAt: '2026-12-01T09:00:00.000Z', endedAt: '2026-12-01T09:01:00.000Z', outcome: 'succeeded', reason: 'delivered-no-threshold' }],
      scheduleText: '每月 1 日 09:00',
      playbookLabel: null,
      busy: false,
      runRoutingBadge: () => ({ label: '正常完成 · 已存入成果', routeKey: 'deliverable' }),
      runNote: () => null,
      runDuration: () => '60 秒',
      formatMoment: (v) => v,
      onBack: () => undefined,
      onRunNow: () => undefined,
      onToggleEnabled: () => undefined,
    }))
    expect(ruleDetail.textContent).toContain('正常存成果')
    // ADR-0726 D4 condenses the 2x3 S3 specification summary in AutomationRuleDetail.
    expect(ruleDetail.textContent).toContain('≥15% 推收件')
    expect(ruleDetail.textContent).toContain('样本不足免扣费')
    expect(ruleDetail.textContent).toContain('已完成')

    const offboardNode = mountUi(createElement(EnterprisePane, { id: 'offboarding' }))
    expect(offboardNode.querySelectorAll('[data-offboarding-step]').length).toBe(6)
    expect(offboardNode.textContent).not.toContain('林安')
    expect(offboardNode.textContent).not.toContain('陈默')
    expect(offboardNode.textContent).toContain('前往官网企业控制台办理交接')
  })
})

function neverReceipt() {
  return { requestId: 'req-fallback', outcome: null, submittedAt: '2026-12-19T00:00:00.000Z', verifyOnly: true }
}
