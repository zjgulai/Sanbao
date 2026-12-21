/**
 * Wave F5 (TKT-F5-01b):
 * 1. Automation `workspaceRoot` binding, containment validation, and C7 3-way settlement routing
 *    (`stored_deliverable` -> 54 成果 ONLY; `threshold_met` -> 54 成果 + 48 收件 high-priority alert;
 *    `unbilled_history_only` on valid reviews < 30 or preflight/run failure -> 0 credits + 58 history
 *    + 61 passive reminder ONLY).
 * 2. 6-layer Knowledge Center runtime 3-way true intersection guard (`组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界`),
 *    strict non-bubbling across `mine | org | domain | scenario | company | sage_pack`, fail-closed
 *    `coverageGap` without whole-workspace broadening when `39b` external dynamic containers are
 *    `inaccessible | expired`, physical stripping of unauthorized partition text with `有 N 条你无权查看的依据`,
 *    and complete C07 authorization ledger verdicts.
 * 3. `41 知识图谱` dynamic derivation from registered local knowledge docs, cited experts, and linked
 *    deliverables, plus `71 -> A08` newly distilled memory physical disk retract with 0 turn residue.
 *
 * Offline invariant: ZERO public HTTP calls anywhere in this test suite.
 */
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildCommercePromptEnrichment } from '../src/main/commerce/commerce-session-bridge.js'
import {
  createAutomationScheduler,
  resolveContainedDeliverablePath,
  settleAutomationC7Outcome,
  validateAutomationWorkspaceRoot,
  type C7InboxAlertPayload,
  type C7PassiveNotificationPayload,
  type C7SettlementVerdict,
} from '../src/main/domain/automation-scheduler.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createHeadlessWorkflowExecutor } from '../src/main/domain/headless-workflow-executor.js'
import { createArtifactLineageRegistry } from '../src/main/knowledge/artifact-lineage-registry.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { readKnowledgeGraphProjection } from '../src/main/knowledge/graph-store.js'
import { executeKnowledgeRecallTool } from '../src/main/knowledge/knowledge-recall-mcp.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  createMcpKnowledgeBase,
  upsertAccessPlanKnowledgeBase,
} from '../src/main/knowledge/knowledge-store.js'
import {
  executeGuardedKnowledgeRetrieval,
  isPartitionAuthorizedAcrossSixLayers,
  normalizeSixLayerOwnership,
  resolveSessionKnowledgeInjection,
} from '../src/main/knowledge/session-kb-context.js'
import { distillTurnMemoryCandidates, readMemoryCandidates } from '../src/main/memory/memory-candidates.js'
import { recallMemory } from '../src/main/memory/memory-recall.js'
import { memoryItemsPath, mutateMemoryStore, readMemoryStore } from '../src/main/memory/memory-store.js'
import {
  promoteRulesToWorkspaceMemoryMd,
  readWorkspaceMemoryMd,
  retractRuleFromWorkspaceMemoryMd,
} from '../src/main/memory/workspace-memory-md.js'
import { c07LedgerPath, createC07Ledger } from '../src/main/security/c07-ledger.js'
import { parseKnowledgeGraph } from '../src/product/app/desktop/knowledge/graph-directory.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
const cleanupCallbacks: Array<() => void> = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (cleanupCallbacks.length > 0) {
    cleanupCallbacks.pop()!()
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('Wave F5 TKT-F5-01b: Automation workspaceRoot containment & C7 3-way routing (56 -> 57 -> 58)', () => {
  it('validates & propagates bound workspaceRoot on rule creation/edit and blocks traversal, relative, system & symlink-escape paths', () => {
    const base = makeTempDir('f5-auto-ws-')
    const sageRoot = join(base, 'sage-root')
    const homeDir = join(base, 'home')
    const workspaceDir = join(homeDir, 'workspaces', 'de-store')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceDir, { recursive: true })

    // 1. Safe ~ expansion & clean absolute path acceptance
    const tildeValid = validateAutomationWorkspaceRoot('~/workspaces/de-store', { homeDir, sageRoot })
    expect(tildeValid).toEqual({ ok: true, workspaceRoot: workspaceDir })

    // 2. Rejects traversal, relative/ungrounded, system roots, $SAGE_ROOT private dir, and symlink escape
    expect(validateAutomationWorkspaceRoot('', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-empty' })
    expect(validateAutomationWorkspaceRoot('relative/workspace', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-relative' })
    expect(validateAutomationWorkspaceRoot(`${workspaceDir}/../../etc`, { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-traversal' })
    expect(validateAutomationWorkspaceRoot('/etc', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-system-protected' })
    expect(validateAutomationWorkspaceRoot('/System/Library', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-system-protected' })
    expect(validateAutomationWorkspaceRoot(join(sageRoot, 'private-sub'), { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-inside-sage-root' })

    const symlinkEscape = join(base, 'escape-link')
    symlinkSync('/etc', symlinkEscape)
    expect(validateAutomationWorkspaceRoot(symlinkEscape, { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-symlink-escape' })

    // 3. Deliverable path containment blocks ../ and symlinked subdirectories
    expect(resolveContainedDeliverablePath(workspaceDir, 'R-1001', 'sentiment-report.md', { homeDir, sageRoot })).toMatchObject({
      ok: true,
      targetPath: join(workspaceDir, 'deliverables', 'R-1001', 'sentiment-report.md'),
      relativePath: 'deliverables/R-1001/sentiment-report.md',
    })
    expect(resolveContainedDeliverablePath(workspaceDir, 'R-1001', '../../outside.md', { homeDir, sageRoot })).toEqual({
      ok: false,
      code: 'deliverable-path-escape',
    })
    expect(resolveContainedDeliverablePath(workspaceDir, '../evil', 'report.md', { homeDir, sageRoot })).toEqual({
      ok: false,
      code: 'deliverable-path-escape',
    })

    // 4. Store propagates default bound workspaceRoot on deliverable/workflow rule creation and preserves executor on edits
    let idSeq = 0
    const store = createAutomationStore({
      definitionsFile: join(sageRoot, 'defs.v1'),
      runsFile: join(sageRoot, 'runs.v1'),
      sageRoot,
      homeDir,
      now: () => '2026-12-21T08:00:00.000Z',
      nextId: () => String(++idSeq),
      randomKey: () => randomBytes(32),
      resolveDefaultWorkspaceRoot: () => workspaceDir,
    })

    // Rejects rule save when executor or workflow.inputs carries escaping workspaceRoot
    expect(store.writeRequest({
      operation: 'save',
      definition: {
        name: '非法越界规则',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: 'pb-1',
        enabled: true,
        executor: { workspaceRoot: `${workspaceDir}/../../../etc`, expertRef: 'agt-015' },
      },
    })).toEqual({ state: 'refused', code: 'automation-invalid' })

    // Deliverable-to-automation workflow rule inherits bound workspaceDir when omitted
    const createdWf = store.writeRequest({
      operation: 'save',
      definition: {
        name: '月度情绪巡检',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: {
          workflowSlug: 'user-sentiment-analysis',
          inputs: { productRef: 'SYN0000101', reviewWindowDays: 90 },
        },
        enabled: true,
      },
    })
    expect(createdWf.state).toBe('saved')
    if (createdWf.state !== 'saved') throw new Error('expected saved')
    expect(createdWf.definition.workflow?.inputs.workspaceRoot).toBe(workspaceDir)

    // Rule with explicit executor binding keeps executor across edits that omit executor
    const createdExec = store.writeRequest({
      operation: 'save',
      definition: {
        name: '带执行器规则',
        schedule: { kind: 'daily', time: '09:00' },
        playbookRef: 'pb-voc',
        enabled: true,
        executor: { workspaceRoot: '~/workspaces/de-store', expertRef: 'agt-015', matterRef: 'matter:de-1' },
      },
    })
    expect(createdExec.state).toBe('saved')
    if (createdExec.state !== 'saved') throw new Error('expected saved')
    expect(createdExec.definition.executor?.workspaceRoot).toBe(workspaceDir)

    const editedExec = store.writeRequest({
      operation: 'save',
      definition: {
        definitionId: createdExec.definition.definitionId,
        name: '带执行器规则（改名后保留绑定）',
        schedule: { kind: 'daily', time: '10:00' },
        playbookRef: 'pb-voc',
        enabled: true,
      },
    })
    expect(editedExec.state).toBe('saved')
    if (editedExec.state === 'saved') {
      expect(editedExec.definition.executor).toEqual({
        workspaceRoot: workspaceDir,
        expertRef: 'agt-015',
        matterRef: 'matter:de-1',
      })
    }
  })

  it('enforces C7 3-way routing strictly at settlement across scheduled firings and lands deliverables inside bound workspaceRoot', async () => {
    const base = makeTempDir('f5-c7-routing-')
    const sageRoot = join(base, 'sage-root')
    const workspaceDir = join(base, 'bound-workspace')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceDir, { recursive: true })

    let scenario: 'path1_no_threshold' | 'path1_below_threshold' | 'path2_threshold_met' | 'path3_sub30_reviews' | 'path3_escape_artifact' = 'path1_no_threshold'
    const inboxAlerts: C7InboxAlertPayload[] = []
    const passiveNotices: C7PassiveNotificationPayload[] = []
    const settledVerdicts: C7SettlementVerdict[] = []

    const mockFetch: typeof fetch = async (_input, init) => {
      const rpc = JSON.parse(String(init?.body ?? '{}')) as { params?: { name?: string } }
      const toolName = rpc.params?.name
      if (toolName === 'sage_quote') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: 'q1',
          result: { structuredContent: { quote_id: `Q-${scenario}`, max_credits: 200 } },
        }), { status: 200 })
      }
      if (toolName === 'sage_run') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: 'r1',
          result: { structuredContent: { run_id: `RUN_${scenario}`, state: 'running' } },
        }), { status: 200 })
      }
      if (scenario === 'path1_no_threshold' || scenario === 'path1_below_threshold') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: 'g1',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`,
              state: 'delivered',
              valid_reviews: 54,
              negative_ratio_pct: 18.4,
              charged: 200,
              summary: 'SYN0000101 月度情绪正常',
              deliverables: [{ filename: 'sentiment-report.md', content: '# 情绪分析报告\n负向占比 18.4%' }],
            },
          },
        }), { status: 200 })
      }
      if (scenario === 'path2_threshold_met') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: 'g2',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`,
              state: 'delivered',
              valid_reviews: 68,
              negative_ratio_pct: 29.5,
              charged: 200,
              summary: 'SYN0000101 负评激增至 29.5%',
              deliverables: [{ filename: 'alert-report.md', content: '# 差评预警报告\n负向占比 29.5%' }],
            },
          },
        }), { status: 200 })
      }
      if (scenario === 'path3_sub30_reviews') {
        // Even though server returned state='delivered' and negative_ratio_pct=65, valid_reviews=19 (< 30)!
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: 'g3',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`,
              state: 'delivered',
              valid_reviews: 19,
              negative_ratio_pct: 65.0,
              charged: 200,
              summary: '有效评论仅 19 条',
              deliverables: [{ filename: 'should-not-land.md', content: '不应落盘' }],
            },
          },
        }), { status: 200 })
      }
      // path3_escape_artifact: malicious artifact filename attempting to escape bound workspace
      return new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: 'g4',
        result: {
          structuredContent: {
            run_id: `RUN_${scenario}`,
            state: 'delivered',
            valid_reviews: 45,
            negative_ratio_pct: 30.0,
            deliverables: [{ filename: '../../escaped-evil.md', content: 'evil' }],
          },
        },
      }), { status: 200 })
    }

    const executor = createHeadlessWorkflowExecutor({
      readSecret: () => 'sk-sage-offline-mock-key-0001',
      resolveMcpUrl: () => 'https://store.example.test/mcp/v1',
      fetchImpl: mockFetch,
      pollIntervalMs: 0,
      sleep: async () => {},
      sageRoot,
      emitInboxAlert: (alert) => { inboxAlerts.push(alert) },
      emitPassiveNotification: (notice) => { passiveNotices.push(notice) },
    })

    let idSeq = 0
    let clockSec = 0
    const now = () => `2026-12-21T10:00:${String(clockSec++).padStart(2, '0')}.000Z`
    const store = createAutomationStore({
      definitionsFile: join(sageRoot, 'defs.v1'),
      runsFile: join(sageRoot, 'runs.v1'),
      sageRoot,
      now,
      nextId: () => String(++idSeq),
      randomKey: () => randomBytes(32),
      resolveDefaultWorkspaceRoot: () => workspaceDir,
      canExecuteWorkflow: () => true,
      executeWorkflow: executor,
      onC7Settled: (c7) => { settledVerdicts.push(c7) },
    })

    // A. Path 1 (`stored_deliverable`): threshold configured (25%), measured 18.4% (< 25%), valid reviews 54 (>= 30)
    const defMonitored = store.writeRequest({
      operation: 'save',
      definition: {
        name: 'SYN0000101 差评监控',
        schedule: { kind: 'minutes', everyMinutes: 5 },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: {
          workflowSlug: 'user-sentiment-analysis',
          inputs: { productRef: 'SYN0000101', reviewWindowDays: 90 },
          threshold: { metric: 'negative_ratio_pct', atLeast: 25 },
        },
        enabled: true,
      },
    })
    if (defMonitored.state !== 'saved') throw new Error('save failed')

    scenario = 'path1_below_threshold'
    const scheduler = createAutomationScheduler({
      ledger: store,
      now: () => '2026-12-21T10:10:00.000Z',
      runId: () => `sched-${String(++idSeq)}`,
      canExecuteWorkflow: () => true,
      executeWorkflow: executor,
      onC7Settled: (c7) => { settledVerdicts.push(c7) },
    })
    cleanupCallbacks.push(() => scheduler.stop())
    scheduler.start()
    scheduler.tick()

    await vi.waitFor(() => {
      expect(settledVerdicts).toHaveLength(1)
    })
    expect(settledVerdicts[0]?.path).toBe('stored_deliverable')
    expect(settledVerdicts[0]?.persistToDeliverables54).toBe(true)
    expect(settledVerdicts[0]?.pushToInbox48).toBe(false)
    expect(settledVerdicts[0]?.emitPassiveReminder61).toBe(false)
    expect(inboxAlerts).toHaveLength(0)
    expect(passiveNotices).toHaveLength(0)
    const landedPath1 = join(workspaceDir, 'deliverables', 'RUN_path1_below_threshold', 'sentiment-report.md')
    expect(existsSync(landedPath1)).toBe(true)
    expect(readFileSync(landedPath1, 'utf8')).toContain('18.4%')

    // B. Path 2 (`threshold_met`): measured 29.5% (>= 25%), valid reviews 68 -> lands in 54 成果 AND pushes high-priority pending alert to 48 收件
    scenario = 'path2_threshold_met'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => {
      expect(settledVerdicts).toHaveLength(2)
    })
    expect(settledVerdicts[1]?.path).toBe('threshold_met')
    expect(settledVerdicts[1]?.persistToDeliverables54).toBe(true)
    expect(settledVerdicts[1]?.pushToInbox48).toBe(true)
    expect(inboxAlerts).toHaveLength(1)
    expect(inboxAlerts[0]).toMatchObject({
      destination: '48_inbox',
      priority: 'high',
      status: 'pending',
    })
    expect(existsSync(join(workspaceDir, 'deliverables', 'RUN_path2_threshold_met', 'alert-report.md'))).toBe(true)

    // C. Path 3 (`unbilled_history_only`): valid_reviews = 19 (< 30) -> 0 credits, NO 54 成果 file, NO 48 收件 alert, recorded in 58 history + 1 passive notice to 61
    scenario = 'path3_sub30_reviews'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => {
      expect(settledVerdicts).toHaveLength(3)
    })
    expect(settledVerdicts[2]).toMatchObject({
      path: 'unbilled_history_only',
      chargedCredits: 0,
      validReviewsCount: 19,
      persistToDeliverables54: false,
      pushToInbox48: false,
      recordInHistory58: true,
      emitPassiveReminder61: true,
    })
    expect(inboxAlerts).toHaveLength(1) // unchanged!
    expect(passiveNotices).toHaveLength(1)
    expect(passiveNotices[0]).toMatchObject({
      destination: '61_notification_center',
      priority: 'passive',
      reason: 'sample-insufficient',
    })
    expect(existsSync(join(workspaceDir, 'deliverables', 'RUN_path3_sub30_reviews', 'should-not-land.md'))).toBe(false)
    expect(store.read()?.runs.at(-1)).toMatchObject({
      outcome: 'failed',
      reason: 'sample-insufficient',
    })

    // D. Path 3 (`unbilled_history_only`) on escaping artifact path -> blocked before writing outside workspaceRoot
    scenario = 'path3_escape_artifact'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => {
      expect(settledVerdicts).toHaveLength(4)
    })
    expect(settledVerdicts[3]).toMatchObject({
      path: 'unbilled_history_only',
      chargedCredits: 0,
      persistToDeliverables54: false,
      pushToInbox48: false,
    })
    expect(existsSync(join(base, 'escaped-evil.md'))).toBe(false)
    expect(passiveNotices).toHaveLength(2)

    // E. Direct pure unit check for newBadReviews threshold variant of Path 2
    const badReviewsDirect = settleAutomationC7Outcome({
      definitionId: 'def-bad-rev',
      definitionName: '新增差评监控',
      workflow: {
        workflowSlug: 'user-sentiment-analysis',
        inputs: { productRef: 'SYN0000101', newBadReviewsThreshold: 5 },
      },
      runRef: 'RUN-BAD-5',
      runState: 'delivered',
      validReviewsCount: 40,
      newBadReviewsCount: 6,
      newBadReviewsThreshold: 5,
    })
    expect(badReviewsDirect.c7.path).toBe('threshold_met')
    expect(badReviewsDirect.c7.pushToInbox48).toBe(true)
  })
})

describe('Wave F5 TKT-F5-01b: 6-layer Knowledge Center runtime 3-way true intersection guard (39 / 39b / 41 / 42)', () => {
  it('enforces strict non-bubbling across all 6 layers (mine | org | domain | scenario | company | sage_pack)', () => {
    const layers = ['mine', 'org', 'domain', 'scenario', 'company', 'sage_pack'] as const
    expect(layers.map(normalizeSixLayerOwnership)).toEqual([
      'personal',
      'org',
      'business_domain',
      'business_scenario',
      'company',
      'sage_pack',
    ])

    // Actor has ONLY `org` ('org-eu') and their own `mine` ('user-alice') — must NOT bubble to domain, scenario, company, or user-bob's mine!
    const orgOnlyActor = {
      userId: 'user-alice',
      orgIds: ['org-eu'],
      domainIds: [],
      scenarioIds: [],
      companyIds: [],
    }
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'personal', ownerId: 'user-alice', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'personal', ownerId: 'user-bob', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-eu', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-us', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_domain', ownerId: 'dom-tax', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_scenario', ownerId: 'scen-q4', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'company', ownerId: 'comp-hq', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'sage_pack', ownerId: 'sage_pack', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)

    // Scenario-only grant NEVER bubbles upward to domain, org, or company!
    const scenarioOnlyActor = {
      userId: '',
      orgIds: [],
      domainIds: [],
      scenarioIds: ['scen-q4'],
      companyIds: [],
    }
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_scenario', ownerId: 'scen-q4', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_domain', ownerId: 'dom-tax', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-eu', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'company', ownerId: 'comp-hq', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
  })

  it('computes true 3-way intersection (组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界), strips 100% of unauthorized text with 有 N 条你无权查看的依据, and records C07 verdict', () => {
    const root = makeTempDir('f5-kb-3way-')

    // Seed KBs across multiple layers
    const mineKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-MINE01',
      slug: 'mine-ops-notes',
      version: '1.0.0',
      name: '个人选品笔记库',
      ownershipScope: 'my',
      entries: [{ title: '德国站选品清单', content: 'SYN0000101 德国站个人核准选品参数公开可见' }],
    })
    const domainSecretKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-DOMN02',
      slug: 'domain-finance-secret',
      version: '1.0.0',
      name: '财务域绝密底价库',
      ownershipScope: 'domain',
      entries: [
        { title: '绝密供应商底价表A', content: 'TOP_SECRET_FOB_COST_9_88_NEVER_LEAK' },
        { title: '绝密返点协议B', content: 'TOP_SECRET_REBATE_CLAUSE_77_NEVER_LEAK' },
      ],
    })
    const companyUnboundKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-COMP03',
      slug: 'company-hr-handbook',
      version: '1.0.0',
      name: '公司行政总册',
      ownershipScope: 'company',
      entries: [{ title: '内部考勤秘钥规定', content: 'COMPANY_ONLY_INTERNAL_TEXT_NEVER_LEAK' }],
    })
    const sagePackKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-PACK04',
      slug: 'official-eu-vat-pack',
      version: '1.0.0',
      name: 'Sage 官方欧盟税务知识包',
      ownershipScope: 'sage_pack',
      entries: [{ title: '德国站 VAT 标准税率', content: '德国站标准增值税率 19% 官方依据' }],
    })

    if (
      mineKb.state !== 'saved'
      || domainSecretKb.state !== 'saved'
      || companyUnboundKb.state !== 'saved'
      || sagePackKb.state !== 'saved'
    ) {
      throw new Error('failed to seed 6-layer KBs')
    }

    // Actor is granted `mine` + `company` + `sage_pack` (NOT `domain`!).
    // Expert AGT-016 declares `mine` + `domain` + `sage_pack` (NOT `company`!).
    // User explicitly selects `[mineKb, domainSecretKb, companyUnboundKb]` (NOT `sagePackKb`!).
    // True 3-way intersection = {mine, company, sage_pack} ∩ {mine, domain, sage_pack} ∩ {mine, domain, company} = ONLY {mineKb}!
    // Unauthorized hit count = 2 entries in domainSecretKb + 1 entry in companyUnboundKb = 3!
    const outcome = executeGuardedKnowledgeRetrieval({
      root,
      query: '德国站 底价 协议 考勤 选品',
      matterRef: 'matter:f5-3way',
      knowledgeSelection: {
        mode: 'explicit_select',
        selectedKbIds: [mineKb.baseId, domainSecretKb.baseId, companyUnboundKb.baseId],
      },
      organizationAuthorization: {
        userId: 'seller-1',
        orgIds: ['org-1'],
        domainIds: [], // NOT authorized for `domain`!
        scenarioIds: [],
        companyIds: ['comp-1'],
        partitionsByBaseId: {
          [mineKb.baseId]: { layer: 'mine', ownerId: 'seller-1' },
          [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' },
          [companyUnboundKb.baseId]: { layer: 'company', ownerId: 'comp-1' },
          [sagePackKb.baseId]: { layer: 'sage_pack', ownerId: 'sage_pack' },
        },
      },
      expertWorkflowDeclaration: {
        expertId: 'AGT-016',
        allowedBaseIds: [mineKb.baseId, domainSecretKb.baseId, sagePackKb.baseId], // companyUnboundKb NOT declared by expert!
      },
    })

    expect(outcome.verdict.effectiveBaseIds).toEqual([mineKb.baseId])
    expect(outcome.visibleHits.map((h) => h.baseId)).toEqual([mineKb.baseId])
    expect(outcome.redactedCount).toBe(3)
    expect(outcome.deniedNotice).toBe('有 3 条你无权查看的依据')

    // ZERO unauthorized text/titles/snippets anywhere in returned structure OR C07 ledger file on disk!
    const serializedOutcome = JSON.stringify(outcome)
    for (const forbidden of [
      '绝密供应商底价表A',
      'TOP_SECRET_FOB_COST_9_88_NEVER_LEAK',
      '绝密返点协议B',
      'TOP_SECRET_REBATE_CLAUSE_77_NEVER_LEAK',
      '内部考勤秘钥规定',
      'COMPANY_ONLY_INTERNAL_TEXT_NEVER_LEAK',
      '财务域绝密底价库',
      '公司行政总册',
    ]) {
      expect(serializedOutcome).not.toContain(forbidden)
    }

    const ledgerRows = createC07Ledger(c07LedgerPath(root)).read()
    expect(ledgerRows).toHaveLength(1)
    expect(ledgerRows[0]).toMatchObject({
      toolName: 'knowledge_center_3way_intersection',
      matterRef: 'matter:f5-3way',
      effect: 'read_only',
      decision: 'deny', // denied dimension recorded honestly because unauthorized partitions were intercepted
    })
    const rawLedgerDisk = readFileSync(c07LedgerPath(root), 'utf8')
    expect(rawLedgerDisk).not.toContain('TOP_SECRET_FOB_COST')
    expect(rawLedgerDisk).not.toContain('绝密供应商底价表A')
    expect(rawLedgerDisk).toContain(`effective=[${mineKb.baseId}]`)
    expect(rawLedgerDisk).toContain('redacted=3')

    // Verify session injection counts exact matching unauthorized items (1 for '底价' alone, 2 for '底价协议') & strips 100% of text
    const injectedSingleHit = resolveSessionKnowledgeInjection({
      root,
      combined: '核查德国站底价与选品',
      effectiveExpertId: 'AGT-016',
      persistedBinding: null,
      knowledgeSelection: {
        mode: 'explicit_select',
        selectedKbIds: [mineKb.baseId, domainSecretKb.baseId],
      },
      organizationAuthorization: {
        userId: 'seller-1',
        domainIds: [],
        partitionsByBaseId: {
          [mineKb.baseId]: { layer: 'mine', ownerId: 'seller-1' },
          [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' },
        },
      },
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(injectedSingleHit.deniedCount).toBe(1)
    expect(injectedSingleHit.deniedNotice).toBe('有 1 条你无权查看的依据')

    const injected = resolveSessionKnowledgeInjection({
      root,
      combined: '核查德国站底价协议与选品',
      effectiveExpertId: 'AGT-016',
      persistedBinding: null,
      knowledgeSelection: {
        mode: 'explicit_select',
        selectedKbIds: [mineKb.baseId, domainSecretKb.baseId],
      },
      organizationAuthorization: {
        userId: 'seller-1',
        domainIds: [],
        partitionsByBaseId: {
          [mineKb.baseId]: { layer: 'mine', ownerId: 'seller-1' },
          [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' },
        },
      },
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(injected.deniedCount).toBe(2)
    expect(injected.deniedNotice).toBe('有 2 条你无权查看的依据')
    expect(JSON.stringify(injected)).toContain('有 2 条你无权查看的依据')
    expect(JSON.stringify(injected)).not.toContain('TOP_SECRET_FOB_COST_9_88_NEVER_LEAK')
    expect(JSON.stringify(injected)).not.toContain('绝密供应商底价表A')

    const mcpRecall = executeKnowledgeRecallTool(
      root,
      { query: '绝密底价 TOP_SECRET_FOB_COST' },
      {
        organizationAuthorization: {
          userId: 'seller-1',
          domainIds: [],
          partitionsByBaseId: {
            [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' },
          },
        },
      },
    )
    expect(mcpRecall.ok).toBe(true)
    if (mcpRecall.ok) {
      expect(mcpRecall.hits).toEqual([])
      expect(mcpRecall.deniedCount).toBe(2)
      expect(mcpRecall.deniedNotice).toBe('有 2 条你无权查看的依据')
      expect(mcpRecall.wrappedText).toContain('有 2 条你无权查看的依据')
      expect(mcpRecall.wrappedText).not.toContain('TOP_SECRET_FOB_COST')
      expect(mcpRecall.wrappedText).not.toContain('TOP_SECRET_REBATE_CLAUSE')
    }
  })

  it('marks honest coverageGap and NEVER silently broadens search to workspace KBs when explicit_select hits an inaccessible or expired 39b dynamic container', () => {
    const root = makeTempDir('f5-39b-gap-')

    // Broad workspace local KB that WOULD match the query if silent fallback occurred
    const workspaceBroadKb = createKnowledgeBase(root, {
      kind: 'base-create',
      name: '全工作区通用资料库',
      scope: 'workspace',
      workspaceRefs: ['ws-main'],
    })
    if (workspaceBroadKb.state !== 'saved') throw new Error('workspace kb create failed')
    appendKnowledgeEntry(root, {
      baseId: workspaceBroadKb.baseId,
      title: '工作区泛化德国站笔记',
      content: 'BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED',
    })

    // 39b external dynamic container (inaccessible)
    const extInaccessible = createMcpKnowledgeBase(root, {
      name: '飞书动态文件夹 39b（不可访问）',
      mcpServerName: 'feishu-docs-mcp',
      ownershipScope: 'org',
      sourceRange: {
        connectionId: '33333333-3333-4333-8333-333333333333',
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'fldcn-dynamic-q4', label: 'Q4 动态经营文件夹', isDynamicContainer: true }],
        validationState: 'inaccessible',
      },
    })
    // 39b external dynamic container (verified at registration, then runtime token expired!)
    const extExpired = createMcpKnowledgeBase(root, {
      name: 'Notion 动态容器 39b（已过期）',
      mcpServerName: 'notion-kb-mcp',
      ownershipScope: 'org',
      sourceRange: {
        connectionId: '44444444-4444-4444-8444-444444444444',
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'notion-db-dynamic-1', label: '动态合规数据库', isDynamicContainer: true }],
        validationState: 'verified',
      },
    })
    if (extInaccessible.state !== 'saved' || extExpired.state !== 'saved') {
      throw new Error('external 39b kb create failed')
    }

    for (const [targetBaseId, reason, extraStates] of [
      [extInaccessible.baseId, 'inaccessible', undefined],
      [extExpired.baseId, 'expired', { 'notion-db-dynamic-1': 'expired' as const }],
    ] as const) {
      const retrieval = executeGuardedKnowledgeRetrieval({
        root,
        query: '德国站 经营 合规',
        knowledgeSelection: {
          mode: 'explicit_select',
          selectedKbIds: [targetBaseId],
        },
        ...(extraStates === undefined ? {} : { externalContainerStates: extraStates }),
      })

      expect(retrieval.verdict.status).toBe('coverage_gap')
      expect(retrieval.verdict.coverageGap).toBe(true)
      expect(retrieval.verdict.coverageGaps).toHaveLength(1)
      expect(retrieval.verdict.coverageGaps[0]).toMatchObject({
        baseId: targetBaseId,
        reason,
        broadenedToWorkspace: false,
      })
      expect(retrieval.visibleHits).toEqual([])
      expect(JSON.stringify(retrieval)).not.toContain('BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED')

      // Session prompt injection must ALSO mark refused / coverage_gap even if MCP tools appear mounted on host!
      const injected = resolveSessionKnowledgeInjection({
        root,
        combined: '查询德国站动态容器合规策略',
        effectiveExpertId: 'AGT-043',
        persistedBinding: {
          activePresetId: 'agt-043',
          selectedBaseIds: [workspaceBroadKb.baseId], // persisted workspace KB must NOT be broadened into explicit_select!
          excludedBaseIds: [],
          updatedAt: '2026-12-21T09:00:00.000Z',
        },
        knowledgeSelection: {
          mode: 'explicit_select',
          selectedKbIds: [targetBaseId],
        },
        ...(extraStates === undefined ? {} : { externalContainerStates: extraStates }),
        liveMcpTools: {
          state: 'read',
          toolsByServer: {
            feishu_docs_mcp: ['mcp__feishu_docs_mcp__search'],
            notion_kb_mcp: ['mcp__notion_kb_mcp__search'],
          },
        },
        sanitize: (s) => s,
        redact: (s) => s,
      })

      expect(injected.coverageGap).toBe(true)
      expect(injected.coverageQueries).toEqual([
        expect.objectContaining({ queryId: targetBaseId, state: 'refused' }),
      ])
      expect(injected.kbSources).toContain(`mcp-kb:${targetBaseId}(coverage-gap:${reason})`)
      expect(JSON.stringify(injected)).not.toContain('state="mounted"')
      expect(JSON.stringify(injected)).not.toContain('BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED')
    }
  })
})

describe('Wave F5 TKT-F5-01b: 41 知识图谱 dynamic runtime derivation & 71 -> A08 memory physical retract', () => {
  it('dynamically derives 41 knowledge graph nodes & edges from registered local knowledge docs, cited experts, and linked deliverables', () => {
    const root = makeTempDir('f5-41-graph-')
    const kb = createKnowledgeBase(root, {
      kind: 'base-create',
      name: '德国站合规与包装库',
      scope: 'user',
      workspaceRefs: [],
    })
    if (kb.state !== 'saved') throw new Error('kb create failed')

    appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: 'SYN0000101 德国 LUCID 包装法申报细则',
      content: '德国站 Amazon 销售 SYN0000101 必须在出货前完成 LUCID 与 EPR 包装回收登记。',
    })
    setExpertKnowledgeBinding(root, {
      expertId: 'AGT-019',
      baseId: kb.baseId,
      role: 'primary',
      enabled: true,
      origin: 'user',
    })
    setExpertKnowledgeBinding(root, {
      expertId: 'AGT-043',
      baseId: kb.baseId,
      role: 'secondary',
      enabled: true,
      origin: 'user',
    })

    const deliverableFile = join(root, 'deliverables-out', 'lucid-audit.md')
    mkdirSync(join(root, 'deliverables-out'), { recursive: true })
    writeFileSync(deliverableFile, '# SYN0000101 德国站合规核查成果\n已完成 LUCID 校验。', 'utf8')
    const lineage = createArtifactLineageRegistry({
      sageRoot: root,
      secretKey: 'f5-test-lineage-hmac-secret',
    })
    const card = lineage.registerDeliverable({
      matterId: 'matter:de-lucid',
      skuCode: 'SYN0000101',
      market: 'DE',
      expertId: 'AGT-019',
      title: 'SYN0000101 德国站合规核查报告',
      filePath: deliverableFile,
      approvalStatus: 'APPROVED',
      baseId: kb.baseId,
    })

    const rawProjection = readKnowledgeGraphProjection(root)
    expect('state' in rawProjection).toBe(false)
    const parsedWire = parseKnowledgeGraph(rawProjection)
    expect(parsedWire.state).toBe('read')
    if (parsedWire.state !== 'read') throw new Error('graph wire parse failed')

    // Dynamically derived KB entity, KB doc entity, deliverable entity, and SKU product entity
    const titles = parsedWire.entities.map((e) => e.title)
    expect(titles).toContain('德国站合规与包装库')
    expect(titles).toContain('SYN0000101 德国 LUCID 包装法申报细则')
    expect(titles).toContain('SYN0000101 德国站合规核查报告')
    expect(titles).toContain('SYN0000101')

    // Derived edges link doc -> KB ('belongs-to') and deliverable -> doc/KB/SKU ('references' & 'belongs-to')
    expect(parsedWire.edges.some((e) => e.kind === 'belongs-to')).toBe(true)
    expect(parsedWire.edges.some((e) => e.kind === 'references')).toBe(true)

    // Cited expert provenance facts & co-citation collaboration edge between AGT-019 and AGT-043
    const allFactSources = parsedWire.entities.flatMap((e) => e.facts.map((f) => f.source))
    expect(allFactSources).toContain('expert:AGT-019')
    expect(allFactSources).toContain('expert:AGT-043')
    expect(allFactSources).toContain(`artifact:${card.artifactId}`)
    expect(parsedWire.collaborationEdges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        fromId: 'expert:AGT-019',
        toId: 'expert:AGT-043',
        kind: 'collaborates',
        sources: expect.arrayContaining(['knowledge-binding']),
      }),
    ]))
  })

  it('physically removes retracted newly distilled memories (71 -> A08) from disk JSON, SQLite recall index, and workspace MEMORY.md with 0 turn residue', () => {
    const base = makeTempDir('f5-a08-mem-retract-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    const workspaceDir = join(base, 'ws-retract')
    mkdirSync(workspaceDir, { recursive: true })

    // 1. Distill two new turn memory candidates (71 -> A08)
    const distilled = distillTurnMemoryCandidates(paths.root, {
      matterRef: 'matter:a08-retract',
      goalText: '请输出德国站冬季大促备货方案',
      assistantReply: [
        '- 以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算',
        '- 以后退货率复盘默认按批次号拆分防潮包装缺陷',
      ].join('\n'),
    })
    expect(distilled.state).toBe('staged')
    if (distilled.state !== 'staged') throw new Error('expected staged candidates')
    expect(distilled.added.length).toBeGreaterThanOrEqual(2)
    const candToPromote = distilled.added.find((c) => c.content.includes('52 天铁运缓冲周期'))
    const candToRetractEarly = distilled.added.find((c) => c.content.includes('防潮包装缺陷'))
    expect(candToPromote).toBeDefined()
    expect(candToRetractEarly).toBeDefined()

    // Retracting a staged candidate ID directly via `item-remove` physically deletes it from candidates.json
    const earlyRetract = mutateMemoryStore(paths.root, {
      kind: 'item-remove',
      memoryId: candToRetractEarly!.candidateId,
    })
    expect(earlyRetract.state).toBe('saved')
    const candsAfterEarlyRetract = readMemoryCandidates(paths.root)
    expect(candsAfterEarlyRetract.state).toBe('read')
    if (candsAfterEarlyRetract.state === 'read') {
      expect(candsAfterEarlyRetract.candidates.some((c) => c.candidateId === candToRetractEarly!.candidateId)).toBe(false)
      expect(candsAfterEarlyRetract.candidates.some((c) => c.candidateId === candToPromote!.candidateId)).toBe(true)
    }

    // 2. Accept/persist the newly distilled memory to disk (`memory/items.json`) + workspace `MEMORY.md`
    const accepted = mutateMemoryStore(paths.root, {
      kind: 'candidate-accept',
      candidateId: candToPromote!.candidateId,
    })
    expect(accepted.state).toBe('saved')
    if (accepted.state !== 'saved') throw new Error('candidate-accept failed')
    const newMemoryId = accepted.id

    expect(promoteRulesToWorkspaceMemoryMd(workspaceDir, [
      { section: '备货偏好', rule: '以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算' },
    ])).toEqual({ state: 'saved', added: 1, skippedDuplicates: 0 })

    // Turn 1 BEFORE retract: memory IS recalled and injected into prompt
    const beforeTurn = buildCommercePromptEnrichment(paths, '请核算德国站冬季大促备货缓冲周期', {
      deferPersist: true,
      matterRef: 'matter:a08-retract',
      workspaceRoot: workspaceDir,
    })
    expect(beforeTurn.enrichedText).toContain('52 天铁运缓冲周期')
    expect(beforeTurn.sources).toContain(`memory:${newMemoryId}`)
    expect(beforeTurn.sources).toContain('workspace:MEMORY.md')

    // 3. Invoke `[撤回这条新记忆]` (`item-remove` + `retractRuleFromWorkspaceMemoryMd`)
    const retractedItem = mutateMemoryStore(paths.root, {
      kind: 'item-remove',
      memoryId: newMemoryId,
    })
    expect(retractedItem).toMatchObject({ state: 'saved', id: newMemoryId })
    const retractedMd = retractRuleFromWorkspaceMemoryMd(
      workspaceDir,
      '以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算',
    )
    expect(retractedMd).toEqual({ state: 'saved', removed: 1 })

    // Verify physical removal on disk (not soft-hidden!)
    const rawItemsDisk = readFileSync(memoryItemsPath(paths.root), 'utf8')
    expect(rawItemsDisk).not.toContain('52 天铁运缓冲周期')
    expect(rawItemsDisk).not.toContain(newMemoryId)
    expect(readMemoryStore(paths.root)).toMatchObject({ state: 'read', items: [] })
    expect(readWorkspaceMemoryMd(workspaceDir)).toEqual({ state: 'absent' })

    // 4. Subsequent fresh turns inject ZERO residue of the retracted memory!
    const recallAfter = recallMemory(paths.root, '德国站冬季大促备货 52 天铁运缓冲周期')
    expect(recallAfter).toEqual({ state: 'ok', hits: [] })

    const afterTurn = buildCommercePromptEnrichment(paths, '请核算德国站冬季大促备货缓冲周期', {
      deferPersist: true,
      matterRef: 'matter:a08-retract',
      workspaceRoot: workspaceDir,
    })
    expect(afterTurn.enrichedText).not.toContain('52 天铁运缓冲周期')
    expect(afterTurn.enrichedText).not.toContain(newMemoryId)
    expect(afterTurn.sources.some((s) => s.startsWith('memory:'))).toBe(false)
    expect(afterTurn.sources).not.toContain('workspace:MEMORY.md')
  })
})
