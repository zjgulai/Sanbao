/**
 * Wave F5 (TKT-F5-01b):
 * 1. Automation `workspaceRoot` binding, containment validation, and C7 3-way settlement routing
 *    (`stored_deliverable` -> 54 成果 ONLY; `threshold_met` -> 54 成果 + 48 收件 high-priority alert;
 *    `unbilled_history_only` on valid reviews < 30 or preflight/run failure -> 0 credits + 58 history
 *    + 61 passive reminder ONLY) — verified at both unit and `main-domain-wiring` production runtime.
 * 2. 6-layer Knowledge Center runtime 3-way true intersection guard (`组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界`),
 *    strict non-bubbling across `mine | org | domain | scenario | company | sage_pack`, fail-closed
 *    `coverageGap` without whole-workspace broadening when `39b` external dynamic containers are
 *    `inaccessible | expired`, physical stripping of unauthorized partition text with `有 N 条你无权查看的依据`,
 *    and complete C07 authorization ledger verdicts.
 * 3. `41 知识图谱` dynamic derivation from registered local knowledge docs, cited experts, and linked
 *    deliverables, plus `71 -> A08` `[撤回这条新记忆]` production route physical retract with 0 turn residue.
 *
 * Offline invariant: ZERO public HTTP calls anywhere in this test suite.
 */
import { randomBytes } from 'node:crypto'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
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
import type { DomainNotifyInput } from '../src/main/domain/engine.js'
import { createHeadlessWorkflowExecutor } from '../src/main/domain/headless-workflow-executor.js'
import { readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { createArtifactLineageRegistry } from '../src/main/knowledge/artifact-lineage-registry.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { readKnowledgeGraphProjection } from '../src/main/knowledge/graph-store.js'
import { executeKnowledgeRecallTool, handleKnowledgeRecallMcpMessage } from '../src/main/knowledge/knowledge-recall-mcp.js'
import {
  appendKnowledgeEntry, createKnowledgeBase, createMcpKnowledgeBase, deleteKnowledgeBaseBinding, upsertAccessPlanKnowledgeBase,
} from '../src/main/knowledge/knowledge-store.js'
import {
  executeGuardedKnowledgeRetrieval,
  isPartitionAuthorizedAcrossSixLayers,
  normalizeSixLayerOwnership,
  resolveSessionKnowledgeInjection,
} from '../src/main/knowledge/session-kb-context.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { distillTurnMemoryCandidates, readMemoryCandidates } from '../src/main/memory/memory-candidates.js'
import { recallMemory } from '../src/main/memory/memory-recall.js'
import { memoryItemsPath, mutateMemoryStore, readMemoryStore } from '../src/main/memory/memory-store.js'
import {
  promoteRulesToWorkspaceMemoryMd, readWorkspaceMemoryMd, retractRuleFromWorkspaceMemoryMd,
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
  while (cleanupCallbacks.length > 0) cleanupCallbacks.pop()!()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave F5 TKT-F5-01b: Automation workspaceRoot containment & C7 3-way routing (56 -> 57 -> 58)', () => {
  it('validates & propagates bound workspaceRoot on rule creation/edit and blocks traversal, relative, system & symlink-escape paths', () => {
    const base = makeTempDir('f5-auto-ws-')
    const sageRoot = join(base, 'sage-root')
    const homeDir = join(base, 'home')
    const workspaceDir = join(homeDir, 'workspaces', 'de-store')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceDir, { recursive: true })

    expect(validateAutomationWorkspaceRoot('~/workspaces/de-store', { homeDir, sageRoot })).toEqual({ ok: true, workspaceRoot: workspaceDir })
    expect(validateAutomationWorkspaceRoot('', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-empty' })
    expect(validateAutomationWorkspaceRoot('relative/workspace', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-relative' })
    expect(validateAutomationWorkspaceRoot(`${workspaceDir}/../../etc`, { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-traversal' })
    expect(validateAutomationWorkspaceRoot('/etc', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-system-protected' })
    expect(validateAutomationWorkspaceRoot('/System/Library', { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-system-protected' })
    expect(validateAutomationWorkspaceRoot(join(sageRoot, 'private-sub'), { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-inside-sage-root' })

    const symlinkEscape = join(base, 'escape-link')
    symlinkSync('/etc', symlinkEscape)
    expect(validateAutomationWorkspaceRoot(symlinkEscape, { homeDir, sageRoot })).toEqual({ ok: false, code: 'workspace-root-symlink-escape' })

    expect(resolveContainedDeliverablePath(workspaceDir, 'R-1001', 'sentiment-report.md', { homeDir, sageRoot })).toMatchObject({
      ok: true,
      targetPath: join(workspaceDir, 'deliverables', 'R-1001', 'sentiment-report.md'),
      relativePath: 'deliverables/R-1001/sentiment-report.md',
    })
    expect(resolveContainedDeliverablePath(workspaceDir, 'R-1001', '../../outside.md', { homeDir, sageRoot })).toEqual({ ok: false, code: 'deliverable-path-escape' })
    expect(resolveContainedDeliverablePath(workspaceDir, '../evil', 'report.md', { homeDir, sageRoot })).toEqual({ ok: false, code: 'deliverable-path-escape' })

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

    const createdWf = store.writeRequest({
      operation: 'save',
      definition: {
        name: '月度情绪巡检',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { productRef: 'SYN0000101', reviewWindowDays: 90 } },
        enabled: true,
      },
    })
    expect(createdWf.state).toBe('saved')
    if (createdWf.state !== 'saved') throw new Error('expected saved')
    expect(createdWf.definition.workflow?.inputs.workspaceRoot).toBe(workspaceDir)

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
    if (editedExec.state === 'saved') {
      expect(editedExec.definition.executor).toEqual({ workspaceRoot: workspaceDir, expertRef: 'agt-015', matterRef: 'matter:de-1' })
    }
  })

  it('enforces C7 3-way routing strictly at settlement across scheduled firings and lands deliverables inside bound workspaceRoot', async () => {
    const base = makeTempDir('f5-c7-routing-')
    const sageRoot = join(base, 'sage-root')
    const workspaceDir = join(base, 'bound-workspace')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceDir, { recursive: true })

    let scenario: 'path1_below_threshold' | 'path2_threshold_met' | 'path3_sub30_reviews' | 'path3_escape_artifact' = 'path1_below_threshold'
    const inboxAlerts: C7InboxAlertPayload[] = []
    const passiveNotices: C7PassiveNotificationPayload[] = []
    const settledVerdicts: C7SettlementVerdict[] = []

    const mockFetch: typeof fetch = async (_input, init) => {
      const rpc = JSON.parse(String(init?.body ?? '{}')) as { params?: { name?: string } }
      const toolName = rpc.params?.name
      if (toolName === 'sage_quote') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 'q1', result: { structuredContent: { quote_id: `Q-${scenario}`, max_credits: 200 } } }), { status: 200 })
      }
      if (toolName === 'sage_run') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 'r1', result: { structuredContent: { run_id: `RUN_${scenario}`, state: 'running' } } }), { status: 200 })
      }
      if (scenario === 'path1_below_threshold') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'g1',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`, state: 'delivered', valid_reviews: 54, negative_ratio_pct: 18.4, charged: 200,
              summary: 'SYN0000101 月度情绪正常',
              deliverables: [{ filename: 'sentiment-report.md', content: '# 情绪分析报告\n负向占比 18.4%' }],
            },
          },
        }), { status: 200 })
      }
      if (scenario === 'path2_threshold_met') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'g2',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`, state: 'delivered', valid_reviews: 68, negative_ratio_pct: 29.5, charged: 200,
              summary: 'SYN0000101 负评激增至 29.5%',
              deliverables: [{ filename: 'alert-report.md', content: '# 差评预警报告\n负向占比 29.5%' }],
            },
          },
        }), { status: 200 })
      }
      if (scenario === 'path3_sub30_reviews') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'g3',
          result: {
            structuredContent: {
              run_id: `RUN_${scenario}`, state: 'delivered', valid_reviews: 19, negative_ratio_pct: 65.0, charged: 200,
              summary: '有效评论仅 19 条',
              deliverables: [{ filename: 'should-not-land.md', content: '不应落盘' }],
            },
          },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        jsonrpc: '2.0', id: 'g4',
        result: {
          structuredContent: {
            run_id: `RUN_${scenario}`, state: 'delivered', valid_reviews: 45, negative_ratio_pct: 30.0,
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

    await vi.waitFor(() => { expect(settledVerdicts).toHaveLength(1) })
    expect(settledVerdicts[0]).toMatchObject({ path: 'stored_deliverable', persistToDeliverables54: true, pushToInbox48: false, emitPassiveReminder61: false })
    expect(inboxAlerts).toHaveLength(0)
    expect(passiveNotices).toHaveLength(0)
    const landedPath1 = join(workspaceDir, 'deliverables', 'RUN_path1_below_threshold', 'sentiment-report.md')
    expect(existsSync(landedPath1)).toBe(true)
    expect(readFileSync(landedPath1, 'utf8')).toContain('18.4%')

    scenario = 'path2_threshold_met'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => { expect(settledVerdicts).toHaveLength(2) })
    expect(settledVerdicts[1]).toMatchObject({ path: 'threshold_met', persistToDeliverables54: true, pushToInbox48: true })
    expect(inboxAlerts).toHaveLength(1)
    expect(inboxAlerts[0]).toMatchObject({ destination: '48_inbox', priority: 'high', status: 'pending' })
    expect(existsSync(join(workspaceDir, 'deliverables', 'RUN_path2_threshold_met', 'alert-report.md'))).toBe(true)

    scenario = 'path3_sub30_reviews'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => { expect(settledVerdicts).toHaveLength(3) })
    expect(settledVerdicts[2]).toMatchObject({
      path: 'unbilled_history_only', chargedCredits: 0, validReviewsCount: 19,
      persistToDeliverables54: false, pushToInbox48: false, recordInHistory58: true, emitPassiveReminder61: true,
    })
    expect(inboxAlerts).toHaveLength(1)
    expect(passiveNotices).toHaveLength(1)
    expect(passiveNotices[0]).toMatchObject({ destination: '61_notification_center', priority: 'passive', reason: 'sample-insufficient' })
    expect(existsSync(join(workspaceDir, 'deliverables', 'RUN_path3_sub30_reviews', 'should-not-land.md'))).toBe(false)
    expect(store.read()?.runs.at(-1)).toMatchObject({ outcome: 'failed', reason: 'sample-insufficient' })

    scenario = 'path3_escape_artifact'
    store.writeRequest({ operation: 'run-now', definitionId: defMonitored.definition.definitionId })
    await vi.waitFor(() => { expect(settledVerdicts).toHaveLength(4) })
    expect(settledVerdicts[3]).toMatchObject({ path: 'unbilled_history_only', chargedCredits: 0, persistToDeliverables54: false, pushToInbox48: false })
    expect(existsSync(join(base, 'escaped-evil.md'))).toBe(false)
    expect(passiveNotices).toHaveLength(2)

    const badReviewsDirect = settleAutomationC7Outcome({
      definitionId: 'def-bad-rev',
      definitionName: '新增差评监控',
      workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { productRef: 'SYN0000101', newBadReviewsThreshold: 5 } },
      runRef: 'RUN-BAD-5',
      runState: 'delivered',
      validReviewsCount: 40,
      newBadReviewsCount: 6,
      newBadReviewsThreshold: 5,
    })
    expect(badReviewsDirect.c7).toMatchObject({ path: 'threshold_met', pushToInbox48: true })
  })

  it('wires production createDomainAutomationWiring end-to-end: lands deliverables in workspaceRoot + 54 ledger (never $SAGE_ROOT/automation/deliverables) and routes C7 3-way to 54, 48, and 61', async () => {
    const base = makeTempDir('f5-prod-domain-wiring-')
    const homeDir = join(base, 'home')
    const sageRoot = join(base, 'sage-root')
    const workspaceDir = join(homeDir, 'workspaces', 'prod-de-store')
    mkdirSync(workspaceDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, platform: 'darwin', root: sageRoot })
    ensureSageDirectoriesSync(paths)

    let mode: 'stored' | 'threshold' | 'sub30' = 'stored'
    const notifications61: DomainNotifyInput[] = []
    const mockFetch: typeof fetch = async (_input, init) => {
      const rpc = JSON.parse(String(init?.body ?? '{}')) as { params?: { name?: string } }
      if (rpc.params?.name === 'sage_quote') {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 'q', result: { structuredContent: { quote_id: `QP_${mode}`, max_credits: 200 } } }), { status: 200 })
      }
      if (rpc.params?.name === 'sage_run') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0', id: 'r',
          result: {
            structuredContent: mode === 'stored'
              ? {
                run_id: 'RPROD00001', state: 'delivered', valid_reviews: 62, negative_ratio_pct: 14.2, charged: 200,
                summary: '情绪稳定 14.2%',
                deliverables: [{ filename: 'sentiment-report.md', content: '# 生产情绪简报 14.2%' }],
              }
              : mode === 'threshold'
                ? {
                  run_id: 'RPROD00002', state: 'delivered', valid_reviews: 75, negative_ratio_pct: 31.8, charged: 200,
                  summary: '差评突破阈值 31.8%',
                  deliverables: [{ filename: 'sentiment-report.md', content: '# 生产差评告警报告 31.8%' }],
                }
                : {
                  run_id: 'RPROD00003', state: 'delivered', valid_reviews: 12, negative_ratio_pct: 50.0, charged: 0,
                  summary: '评论仅 12 条',
                  deliverables: [{ filename: 'sentiment-report.md', content: '不应落盘' }],
                },
          },
        }), { status: 200 })
      }
      return new Response('{}', { status: 500 })
    }

    const wiring = createDomainAutomationWiring({
      paths,
      notify: (n) => { notifications61.push(n) },
      send: async () => ({ state: 'refused', code: 'session-unavailable' }),
      callBridge: async () => ({ ok: false, code: 'bridge-unavailable' }),
      listWorkspaces: () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [{
          workspaceId: 'ws-prod-1',
          path: workspaceDir,
          title: 'Prod DE Store',
          sessionCount: 1,
          createdAt: '2026-12-21T08:00:00.000Z',
          updatedAt: '2026-12-21T08:00:00.000Z',
        }],
        capturedAt: '2026-12-21T08:00:00.000Z',
      }),
      readStoreMcpSecret: () => 'sk-prod-store-mcp-key-9999',
      resolveStoreMcpUrl: () => 'https://store.example.test/mcp/v1',
      storeMcpFetchImpl: mockFetch,
    })
    cleanupCallbacks.push(() => wiring.stop())

    const saved = wiring.providers.automationWrite({
      operation: 'save',
      definition: {
        name: '德国站月度差评巡检',
        schedule: { kind: 'manual' },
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
    if (saved.state !== 'saved') throw new Error('expected rule saved')
    expect(saved.definition.workflow?.inputs.workspaceRoot).toBe(workspaceDir)
    const ledger54Path = join(sageRoot, 'commerce', 'store-deliverables.v1.json')

    // 1. Path 1 (`stored_deliverable`): lands in workspaceDir + 54 ledger ONLY; 0 in $SAGE_ROOT/automation/deliverables, 0 in 48 收件, 0 in 61 通知中心
    mode = 'stored'
    wiring.providers.automationWrite({ operation: 'run-now', definitionId: saved.definition.definitionId })
    await vi.waitFor(() => { expect(existsSync(join(workspaceDir, 'deliverables', 'RPROD00001', 'sentiment-report.md'))).toBe(true) })
    expect(existsSync(join(sageRoot, 'automation', 'deliverables'))).toBe(false)
    const ledgerAfter1 = JSON.parse(readFileSync(ledger54Path, 'utf8')) as { records: Array<{ runId: string; localPath: string }> }
    expect(ledgerAfter1.records.map((r) => r.runId)).toEqual(['RPROD00001'])
    expect(readInboxMessages(sageRoot)).toMatchObject({ state: 'read', messages: [] })
    expect(notifications61).toHaveLength(0)

    // 2. Path 2 (`threshold_met`): lands in workspaceDir + 54 ledger AND creates unread pending high-priority item in 48 收件 (0 passive 61 notice, 0 file-drop dir)
    mode = 'threshold'
    wiring.providers.automationWrite({ operation: 'run-now', definitionId: saved.definition.definitionId })
    await vi.waitFor(() => { expect(existsSync(join(workspaceDir, 'deliverables', 'RPROD00002', 'sentiment-report.md'))).toBe(true) })
    const ledgerAfter2 = JSON.parse(readFileSync(ledger54Path, 'utf8')) as { records: Array<{ runId: string }> }
    expect(ledgerAfter2.records.map((r) => r.runId)).toEqual(['RPROD00001', 'RPROD00002'])
    const inboxAfter2 = readInboxMessages(sageRoot)
    expect(inboxAfter2.state).toBe('read')
    if (inboxAfter2.state === 'read') {
      expect(inboxAfter2.messages).toHaveLength(1)
      expect(inboxAfter2.messages[0]).toMatchObject({
        senderName: 'Sage 自动巡检（高优预警）',
        readAt: null,
        matterRef: null,
      })
      expect(inboxAfter2.messages[0]?.text).toContain('[高优待处理]')
      expect(inboxAfter2.messages[0]?.text).toContain('31.8%')
    }
    const chRead = readInboxChannels(sageRoot)
    if (chRead.state === 'read') {
      expect(chRead.channels.every((c) => c.source === 'platform' && c.status === 'paused')).toBe(true)
    }
    expect(notifications61).toHaveLength(0)

    // 3. Path 3 (`unbilled_history_only`, valid_reviews=12 < 30): 0 new files, 0 new 54 rows, 0 new 48 inbox items, recorded in 58 history + 1 passive reminder in 61 通知中心
    mode = 'sub30'
    wiring.providers.automationWrite({ operation: 'run-now', definitionId: saved.definition.definitionId })
    await vi.waitFor(() => { expect(notifications61).toHaveLength(1) })
    expect(notifications61[0]).toMatchObject({ category: 'taskDone', kind: 'task', title: '巡检状态提醒：德国站月度差评巡检' })
    expect(existsSync(join(workspaceDir, 'deliverables', 'RPROD00003'))).toBe(false)
    expect(existsSync(join(sageRoot, 'automation', 'deliverables'))).toBe(false)
    const ledgerAfter3 = JSON.parse(readFileSync(ledger54Path, 'utf8')) as { records: Array<{ runId: string }> }
    expect(ledgerAfter3.records.map((r) => r.runId)).toEqual(['RPROD00001', 'RPROD00002'])
    const inboxAfter3 = readInboxMessages(sageRoot)
    if (inboxAfter3.state === 'read') expect(inboxAfter3.messages).toHaveLength(1)
    const snap58 = wiring.providers.automation()
    if (snap58.state === 'read') {
      expect(snap58.runs.at(-1)).toMatchObject({ outcome: 'failed', reason: 'sample-insufficient' })
    }
  })
})

describe('Wave F5 TKT-F5-01b: 6-layer Knowledge Center runtime 3-way true intersection guard (39 / 39b / 41 / 42)', () => {
  it('enforces strict non-bubbling across all 6 layers (mine | org | domain | scenario | company | sage_pack)', () => {
    const layers = ['mine', 'org', 'domain', 'scenario', 'company', 'sage_pack'] as const
    expect(layers.map(normalizeSixLayerOwnership)).toEqual([
      'personal', 'org', 'business_domain', 'business_scenario', 'company', 'sage_pack',
    ])

    const orgOnlyActor = { userId: 'user-alice', orgIds: ['org-eu'], domainIds: [], scenarioIds: [], companyIds: [] }
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'personal', ownerId: 'user-alice', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'personal', ownerId: 'user-bob', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-eu', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-us', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_domain', ownerId: 'dom-tax', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_scenario', ownerId: 'scen-q4', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'company', ownerId: 'comp-hq', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'sage_pack', ownerId: 'sage_pack', hasExplicitOwner: true, orgAuth: orgOnlyActor })).toBe(true)

    const scenarioOnlyActor = { userId: '', orgIds: [], domainIds: [], scenarioIds: ['scen-q4'], companyIds: [] }
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_scenario', ownerId: 'scen-q4', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(true)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'business_domain', ownerId: 'dom-tax', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'org', ownerId: 'org-eu', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
    expect(isPartitionAuthorizedAcrossSixLayers({ scope: 'company', ownerId: 'comp-hq', hasExplicitOwner: true, orgAuth: scenarioOnlyActor })).toBe(false)
  })

  it('computes true 3-way intersection (组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界), strips 100% of unauthorized text with 有 N 条你无权查看的依据, and records C07 verdict', () => {
    const root = makeTempDir('f5-kb-3way-')
    const mineKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-MINE01', slug: 'mine-ops-notes', version: '1.0.0', name: '个人选品笔记库', ownershipScope: 'my',
      entries: [{ title: '德国站选品清单', content: 'SYN0000101 德国站个人核准选品参数公开可见' }],
    })
    const domainSecretKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-DOMN02', slug: 'domain-finance-secret', version: '1.0.0', name: '财务域绝密底价库', ownershipScope: 'domain',
      entries: [
        { title: '绝密供应商底价表A', content: 'TOP_SECRET_FOB_COST_9_88_NEVER_LEAK' },
        { title: '绝密返点协议B', content: 'TOP_SECRET_REBATE_CLAUSE_77_NEVER_LEAK' },
      ],
    })
    const companyUnboundKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-COMP03', slug: 'company-hr-handbook', version: '1.0.0', name: '公司行政总册', ownershipScope: 'company',
      entries: [{ title: '内部考勤秘钥规定', content: 'COMPANY_ONLY_INTERNAL_TEXT_NEVER_LEAK' }],
    })
    const sagePackKb = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-PACK04', slug: 'official-eu-vat-pack', version: '1.0.0', name: 'Sage 官方欧盟税务知识包', ownershipScope: 'sage_pack',
      entries: [{ title: '德国站 VAT 标准税率', content: '德国站标准增值税率 19% 官方依据' }],
    })
    if (mineKb.state !== 'saved' || domainSecretKb.state !== 'saved' || companyUnboundKb.state !== 'saved' || sagePackKb.state !== 'saved') {
      throw new Error('failed to seed 6-layer KBs')
    }

    const outcome = executeGuardedKnowledgeRetrieval({
      root,
      query: '德国站 底价 协议 考勤 选品',
      matterRef: 'matter:f5-3way',
      knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [mineKb.baseId, domainSecretKb.baseId, companyUnboundKb.baseId] },
      organizationAuthorization: {
        userId: 'seller-1', orgIds: ['org-1'], domainIds: [], scenarioIds: [], companyIds: ['comp-1'],
        partitionsByBaseId: {
          [mineKb.baseId]: { layer: 'mine', ownerId: 'seller-1' },
          [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' },
          [companyUnboundKb.baseId]: { layer: 'company', ownerId: 'comp-1' },
          [sagePackKb.baseId]: { layer: 'sage_pack', ownerId: 'sage_pack' },
        },
      },
      expertWorkflowDeclaration: { expertId: 'AGT-016', allowedBaseIds: [mineKb.baseId, domainSecretKb.baseId, sagePackKb.baseId] },
    })

    expect(outcome.verdict.effectiveBaseIds).toEqual([mineKb.baseId])
    expect(outcome.visibleHits.map((h) => h.baseId)).toEqual([mineKb.baseId])
    expect(outcome.redactedCount).toBe(3)
    expect(outcome.deniedNotice).toBe('有 3 条你无权查看的依据')

    const serializedOutcome = JSON.stringify(outcome)
    for (const forbidden of [
      '绝密供应商底价表A', 'TOP_SECRET_FOB_COST_9_88_NEVER_LEAK', '绝密返点协议B', 'TOP_SECRET_REBATE_CLAUSE_77_NEVER_LEAK',
      '内部考勤秘钥规定', 'COMPANY_ONLY_INTERNAL_TEXT_NEVER_LEAK', '财务域绝密底价库', '公司行政总册',
    ]) {
      expect(serializedOutcome).not.toContain(forbidden)
    }

    const ledgerRows = createC07Ledger(c07LedgerPath(root)).read()
    expect(ledgerRows).toHaveLength(1)
    expect(ledgerRows[0]).toMatchObject({ toolName: 'knowledge_center_3way_intersection', matterRef: 'matter:f5-3way', effect: 'read_only', decision: 'deny' })
    const rawLedgerDisk = readFileSync(c07LedgerPath(root), 'utf8')
    expect(rawLedgerDisk).not.toContain('TOP_SECRET_FOB_COST')
    expect(rawLedgerDisk).not.toContain('绝密供应商底价表A')
    expect(rawLedgerDisk).toContain(`effective=[${mineKb.baseId}]`)
    expect(rawLedgerDisk).toContain('redacted=3')

    const orgAuthPair = {
      userId: 'seller-1',
      domainIds: [],
      partitionsByBaseId: {
        [mineKb.baseId]: { layer: 'mine' as const, ownerId: 'seller-1' },
        [domainSecretKb.baseId]: { layer: 'domain' as const, ownerId: 'dom-finance' },
      },
    }
    const injectedSingleHit = resolveSessionKnowledgeInjection({
      root, combined: '核查德国站底价与选品', effectiveExpertId: 'AGT-016', persistedBinding: null,
      knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [mineKb.baseId, domainSecretKb.baseId] },
      organizationAuthorization: orgAuthPair, sanitize: (s) => s, redact: (s) => s,
    })
    expect(injectedSingleHit.deniedCount).toBe(1)
    expect(injectedSingleHit.deniedNotice).toBe('有 1 条你无权查看的依据')

    const injected = resolveSessionKnowledgeInjection({
      root, combined: '核查德国站底价协议与选品', effectiveExpertId: 'AGT-016', persistedBinding: null,
      knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [mineKb.baseId, domainSecretKb.baseId] },
      organizationAuthorization: orgAuthPair, sanitize: (s) => s, redact: (s) => s,
    })
    expect(injected.deniedCount).toBe(2)
    expect(injected.deniedNotice).toBe('有 2 条你无权查看的依据')
    expect(JSON.stringify(injected)).not.toContain('TOP_SECRET_FOB_COST_9_88_NEVER_LEAK')
    expect(JSON.stringify(injected)).not.toContain('绝密供应商底价表A')

    const mcpRecall = executeKnowledgeRecallTool(root, { query: '绝密底价 TOP_SECRET_FOB_COST' }, {
      organizationAuthorization: { userId: 'seller-1', domainIds: [], partitionsByBaseId: { [domainSecretKb.baseId]: { layer: 'domain', ownerId: 'dom-finance' } } },
    })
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
    const workspaceBroadKb = createKnowledgeBase(root, { kind: 'base-create', name: '全工作区通用资料库', scope: 'workspace', workspaceRefs: ['ws-main'] })
    if (workspaceBroadKb.state !== 'saved') throw new Error('workspace kb create failed')
    appendKnowledgeEntry(root, { baseId: workspaceBroadKb.baseId, title: '工作区泛化德国站笔记', content: 'BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED' })

    const extInaccessible = createMcpKnowledgeBase(root, {
      name: '飞书动态文件夹 39b（不可访问）', mcpServerName: 'feishu-docs-mcp', ownershipScope: 'org',
      sourceRange: {
        connectionId: '33333333-3333-4333-8333-333333333333', rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'fldcn-dynamic-q4', label: 'Q4 动态经营文件夹', isDynamicContainer: true }],
        validationState: 'inaccessible',
      },
    })
    const extExpired = createMcpKnowledgeBase(root, {
      name: 'Notion 动态容器 39b（已过期）', mcpServerName: 'notion-kb-mcp', ownershipScope: 'org',
      sourceRange: {
        connectionId: '44444444-4444-4444-8444-444444444444', rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'notion-db-dynamic-1', label: '动态合规数据库', isDynamicContainer: true }],
        validationState: 'verified',
      },
    })
    if (extInaccessible.state !== 'saved' || extExpired.state !== 'saved') throw new Error('external 39b kb create failed')

    for (const [targetBaseId, reason, extraStates] of [
      [extInaccessible.baseId, 'inaccessible', undefined],
      [extExpired.baseId, 'expired', { 'notion-db-dynamic-1': 'expired' as const }],
    ] as const) {
      const retrieval = executeGuardedKnowledgeRetrieval({
        root, query: '德国站 经营 合规',
        knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [targetBaseId] },
        ...(extraStates === undefined ? {} : { externalContainerStates: extraStates }),
      })
      expect(retrieval.verdict.status).toBe('coverage_gap')
      expect(retrieval.verdict.coverageGap).toBe(true)
      expect(retrieval.verdict.coverageGaps).toEqual([expect.objectContaining({ baseId: targetBaseId, reason, broadenedToWorkspace: false })])
      expect(retrieval.visibleHits).toEqual([])
      expect(JSON.stringify(retrieval)).not.toContain('BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED')

      const injected = resolveSessionKnowledgeInjection({
        root, combined: '查询德国站动态容器合规策略', effectiveExpertId: 'AGT-043',
        persistedBinding: { activePresetId: 'agt-043', selectedBaseIds: [workspaceBroadKb.baseId], excludedBaseIds: [], updatedAt: '2026-12-21T09:00:00.000Z' },
        knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [targetBaseId] },
        ...(extraStates === undefined ? {} : { externalContainerStates: extraStates }),
        liveMcpTools: { state: 'read', toolsByServer: { feishu_docs_mcp: ['mcp__feishu_docs_mcp__search'], notion_kb_mcp: ['mcp__notion_kb_mcp__search'] } },
        sanitize: (s) => s, redact: (s) => s,
      })
      expect(injected.coverageGap).toBe(true)
      expect(injected.coverageQueries).toEqual([expect.objectContaining({ queryId: targetBaseId, state: 'refused' })])
      expect(injected.kbSources).toContain(`mcp-kb:${targetBaseId}(coverage-gap:${reason})`)
      expect(JSON.stringify(injected)).not.toContain('state="mounted"')
      expect(JSON.stringify(injected)).not.toContain('BROAD_WORKSPACE_FALLBACK_CONTENT_MUST_NOT_BE_USED')
    }
  })

  it('enforces implicit disk organization-policy.json / expert disabled / connectorRemoved in session injection (Bug A) and prevents same-name KB leaks & live stdio MCP bypass (Bug B)', () => {
    const root = makeTempDir('f5-bug-a-b-')

    // Same-name KBs: authorized `mine` KB and unauthorized `domain` KB BOTH named "德国站经营资料库"
    const sameNameMine = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-SNM01', slug: 'same-name-mine', version: '1.0.0', name: '德国站经营资料库', ownershipScope: 'my',
      entries: [{ title: '公开经营备忘', content: '德国站公开经营备忘 AUTHORIZED_MINE_TEXT' }],
    })
    const sameNameDomain = upsertAccessPlanKnowledgeBase(root, {
      planCode: 'AP-20261221-SND02', slug: 'same-name-domain', version: '1.0.0', name: '德国站经营资料库', ownershipScope: 'domain',
      entries: [{ title: '绝密域成本备忘', content: '德国站绝密域成本 DOMAIN_SAME_NAME_SECRET_NEVER_LEAK' }],
    })
    const removedMcp = createMcpKnowledgeBase(root, {
      name: '已移除连接器知识库', mcpServerName: 'removed-docs-mcp', ownershipScope: 'org',
    })
    if (sameNameMine.state !== 'saved' || sameNameDomain.state !== 'saved' || removedMcp.state !== 'saved') {
      throw new Error('kb seed failed')
    }
    deleteKnowledgeBaseBinding(root, 'removed-docs-mcp')

    // Bug B1: same-`base.name` collision MUST map via `entry.entryId -> base.baseId` and never leak unauthorized entry text
    const collisionRecall = executeKnowledgeRecallTool(root, { query: '德国站 经营 备忘' }, {
      organizationAuthorization: {
        userId: 'u-1', domainIds: [],
        partitionsByBaseId: {
          [sameNameMine.baseId]: { layer: 'mine', ownerId: 'u-1' },
          [sameNameDomain.baseId]: { layer: 'domain', ownerId: 'dom-secret' },
        },
      },
    })
    expect(collisionRecall.ok).toBe(true)
    if (collisionRecall.ok) {
      expect(collisionRecall.hits).toHaveLength(1)
      expect(collisionRecall.hits[0]?.body).toContain('AUTHORIZED_MINE_TEXT')
      expect(collisionRecall.deniedCount).toBe(1)
      expect(collisionRecall.deniedNotice).toBe('有 1 条你无权查看的依据')
      expect(collisionRecall.wrappedText).not.toContain('DOMAIN_SAME_NAME_SECRET_NEVER_LEAK')
    }

    // Bug A1: `resolveSessionKnowledgeInjection` WITHOUT explicit guard options enforces expert `enabled: false` (persistedBinding) AND `connectorRemoved` (explicit_select) and writes C07
    setExpertKnowledgeBinding(root, { expertId: 'AGT-016', baseId: sameNameDomain.baseId, role: 'primary', enabled: false, origin: 'user' })
    const implicitExpertDeny = resolveSessionKnowledgeInjection({
      root,
      combined: '查询德国站绝密域成本备忘',
      effectiveExpertId: 'AGT-016',
      persistedBinding: { activePresetId: 'agt-016', selectedBaseIds: [sameNameMine.baseId, sameNameDomain.baseId], excludedBaseIds: [], updatedAt: '2026-12-21T10:00:00.000Z' },
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(implicitExpertDeny.deniedCount).toBe(1)
    expect(implicitExpertDeny.deniedNotice).toBe('有 1 条你无权查看的依据')
    expect(JSON.stringify(implicitExpertDeny)).not.toContain('DOMAIN_SAME_NAME_SECRET_NEVER_LEAK')

    const implicitRemovedGap = resolveSessionKnowledgeInjection({
      root,
      combined: '查询已移除连接器知识库',
      effectiveExpertId: 'AGT-016',
      persistedBinding: null,
      knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [removedMcp.baseId] },
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(implicitRemovedGap.coverageGap).toBe(true)
    expect(implicitRemovedGap.kbSources).toContain(`mcp-kb:${removedMcp.baseId}(coverage-gap:connector_removed)`)

    // Write valid disk `organization-policy.json` with `grants: []` (denies local-read & external-read!)
    const c07BeforePolicy = createC07Ledger(c07LedgerPath(root)).read().length
    writeFileSync(join(root, 'organization-policy.json'), JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'org-f5-deny',
      policy: { identity: 'pol-f5-deny', version: '1.0.0' },
      validFrom: '2026-01-01T00:00:00.000Z',
      expiresAt: '2027-12-31T00:00:00.000Z',
      membership: { mode: 'instance-operator', roleRefs: ['role-restricted'] },
      grants: [],
    }), 'utf8')

    // Bug A2: `commerce-session-bridge`-style call (ZERO explicit guard options) enforces disk `organization-policy.json` & logs C07
    const implicitOrgDeny = resolveSessionKnowledgeInjection({
      root,
      combined: '查询德国站公开经营备忘',
      effectiveExpertId: null,
      persistedBinding: { activePresetId: null, selectedBaseIds: [sameNameMine.baseId], excludedBaseIds: [], updatedAt: '2026-12-21T10:05:00.000Z' },
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(implicitOrgDeny.deniedCount).toBe(1)
    expect(implicitOrgDeny.deniedNotice).toBe('有 1 条你无权查看的依据')
    expect(JSON.stringify(implicitOrgDeny)).not.toContain('AUTHORIZED_MINE_TEXT')
    expect(createC07Ledger(c07LedgerPath(root)).read().length).toBe(c07BeforePolicy + 1)

    // Bug B2: live stdio MCP JSON-RPC `tools/call` (`guardOptions === undefined`) enforces disk `organization-policy.json` & logs C07
    const mcpRpcRes = handleKnowledgeRecallMcpMessage({
      jsonrpc: '2.0',
      id: 'rpc-f5-live',
      method: 'tools/call',
      params: { name: 'sage_knowledge_recall', arguments: { query: '德国站 经营' } },
    }, { sageRoot: root })
    expect(mcpRpcRes !== null && 'result' in mcpRpcRes).toBe(true)
    const rpcPayload = JSON.parse(((mcpRpcRes as { result: { content: Array<{ text: string }> } }).result.content[0]!.text)) as {
      ok: boolean; hits: unknown[]; deniedCount?: number; deniedNotice?: string; wrappedText: string
    }
    expect(rpcPayload.ok).toBe(true)
    expect(rpcPayload.hits).toEqual([])
    expect(rpcPayload.deniedCount).toBe(2)
    expect(rpcPayload.deniedNotice).toBe('有 2 条你无权查看的依据')
    expect(rpcPayload.wrappedText).not.toContain('AUTHORIZED_MINE_TEXT')
    expect(rpcPayload.wrappedText).not.toContain('DOMAIN_SAME_NAME_SECRET_NEVER_LEAK')
    expect(createC07Ledger(c07LedgerPath(root)).read().length).toBe(c07BeforePolicy + 2)
  })
})

describe('Wave F5 TKT-F5-01b: 41 知识图谱 dynamic runtime derivation & 71 -> A08 memory physical retract', () => {
  it('dynamically derives 41 knowledge graph nodes & edges from registered local knowledge docs, cited experts, and linked deliverables', () => {
    const root = makeTempDir('f5-41-graph-')
    const kb = createKnowledgeBase(root, { kind: 'base-create', name: '德国站合规与包装库', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')

    appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: 'SYN0000101 德国 LUCID 包装法申报细则',
      content: '德国站 Amazon 销售 SYN0000101 必须在出货前完成 LUCID 与 EPR 包装回收登记。',
    })
    setExpertKnowledgeBinding(root, { expertId: 'AGT-019', baseId: kb.baseId, role: 'primary', enabled: true, origin: 'user' })
    setExpertKnowledgeBinding(root, { expertId: 'AGT-043', baseId: kb.baseId, role: 'secondary', enabled: true, origin: 'user' })

    const deliverableFile = join(root, 'deliverables-out', 'lucid-audit.md')
    mkdirSync(join(root, 'deliverables-out'), { recursive: true })
    writeFileSync(deliverableFile, '# SYN0000101 德国站合规核查成果\n已完成 LUCID 校验。', 'utf8')
    const lineage = createArtifactLineageRegistry({ sageRoot: root, secretKey: 'f5-test-lineage-hmac-secret' })
    const card = lineage.registerDeliverable({
      matterId: 'matter:de-lucid', skuCode: 'SYN0000101', market: 'DE', expertId: 'AGT-019',
      title: 'SYN0000101 德国站合规核查报告', filePath: deliverableFile, approvalStatus: 'APPROVED', baseId: kb.baseId,
    })

    const rawProjection = readKnowledgeGraphProjection(root)
    expect('state' in rawProjection).toBe(false)
    const parsedWire = parseKnowledgeGraph(rawProjection)
    expect(parsedWire.state).toBe('read')
    if (parsedWire.state !== 'read') throw new Error('graph wire parse failed')

    const titles = parsedWire.entities.map((e) => e.title)
    expect(titles).toEqual(expect.arrayContaining([
      '德国站合规与包装库', 'SYN0000101 德国 LUCID 包装法申报细则', 'SYN0000101 德国站合规核查报告', 'SYN0000101',
    ]))
    expect(parsedWire.edges.some((e) => e.kind === 'belongs-to')).toBe(true)
    expect(parsedWire.edges.some((e) => e.kind === 'references')).toBe(true)

    const allFactSources = parsedWire.entities.flatMap((e) => e.facts.map((f) => f.source))
    expect(allFactSources).toEqual(expect.arrayContaining(['expert:AGT-019', 'expert:AGT-043', `artifact:${card.artifactId}`]))
    expect(parsedWire.collaborationEdges).toEqual(expect.arrayContaining([
      expect.objectContaining({ fromId: 'expert:AGT-019', toId: 'expert:AGT-043', kind: 'collaborates', sources: expect.arrayContaining(['knowledge-binding']) }),
    ]))
  })

  it('physically removes retracted newly distilled memories (71 -> A08) via both direct helpers and production POST /.sage/memory route with 0 turn residue', async () => {
    const base = makeTempDir('f5-a08-mem-retract-')
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    const workspaceDir = join(base, 'ws-retract')
    mkdirSync(workspaceDir, { recursive: true })

    // Assemble real production `memoryWiring` + `/.sage/memory` service route (`SessionMemoryReceiptBar` caller target)
    const caller = { correlation: 'f5-memory-retract' } as const
    const kbCollab = createKnowledgeAndCollaborationWiring(paths, { resolveActiveWorkspaceDir: () => workspaceDir })
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out' as const, displayName: null }), identitySession: () => null, signOut: () => undefined } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      ...kbCollab.memoryWiring,
    })

    // 1. Distill two new turn memory candidates (71 -> A08)
    const distilled = distillTurnMemoryCandidates(paths.root, {
      matterRef: 'matter:a08-retract',
      goalText: '请输出德国站冬季大促备货方案',
      assistantReply: [
        '- 以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算',
        '- 以后退货率复盘默认按批次号拆分防潮包装缺陷',
      ].join('\n'),
    })
    if (distilled.state !== 'staged') throw new Error('expected staged candidates')
    const candToPromote = distilled.added.find((c) => c.content.includes('52 天铁运缓冲周期'))!
    const candToRetractEarly = distilled.added.find((c) => c.content.includes('防潮包装缺陷'))!
    expect(candToPromote).toBeDefined()
    expect(candToRetractEarly).toBeDefined()

    // Retracting a staged candidate ID directly via `item-remove` physically deletes it from candidates.json
    expect(mutateMemoryStore(paths.root, { kind: 'item-remove', memoryId: candToRetractEarly.candidateId }).state).toBe('saved')
    const candsAfterEarlyRetract = readMemoryCandidates(paths.root)
    if (candsAfterEarlyRetract.state === 'read') {
      expect(candsAfterEarlyRetract.candidates.some((c) => c.candidateId === candToRetractEarly.candidateId)).toBe(false)
    }

    // 2. Accept/persist the newly distilled memory to disk (`memory/items.json`) + workspace `MEMORY.md`
    const accepted = mutateMemoryStore(paths.root, { kind: 'candidate-accept', candidateId: candToPromote.candidateId })
    if (accepted.state !== 'saved') throw new Error('candidate-accept failed')
    const newMemoryId = accepted.id
    expect(promoteRulesToWorkspaceMemoryMd(workspaceDir, [
      { section: '备货偏好', rule: '以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算' },
    ])).toEqual({ state: 'saved', added: 1, skippedDuplicates: 0 })

    // Turn 1 BEFORE retract: memory IS recalled and injected into prompt from BOTH items.json/SQLite AND workspace MEMORY.md
    const beforeTurn = buildCommercePromptEnrichment(paths, '请核算德国站冬季大促备货缓冲周期', {
      deferPersist: true, matterRef: 'matter:a08-retract', workspaceRoot: workspaceDir,
    })
    expect(beforeTurn.enrichedText).toContain('52 天铁运缓冲周期')
    expect(beforeTurn.sources).toEqual(expect.arrayContaining([`memory:${newMemoryId}`, 'workspace:MEMORY.md']))

    // 3. Invoke real production `[撤回这条新记忆]` route (`POST /.sage/memory` with `{ action: 'item-remove', memoryId }`)
    const retractRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'item-remove', memoryId: newMemoryId }),
      }),
      { callerBinding: caller, providers },
    )
    expect(retractRes.status).toBe(200)
    expect(await retractRes.json()).toMatchObject({ state: 'saved', id: newMemoryId })

    // Verify physical removal on disk from BOTH memory/items.json AND workspace MEMORY.md (idempotent direct helper returns removed: 0)
    const rawItemsDisk = readFileSync(memoryItemsPath(paths.root), 'utf8')
    expect(rawItemsDisk).not.toContain('52 天铁运缓冲周期')
    expect(rawItemsDisk).not.toContain(newMemoryId)
    expect(readMemoryStore(paths.root)).toMatchObject({ state: 'read', items: [] })
    expect(readWorkspaceMemoryMd(workspaceDir)).toEqual({ state: 'absent' })
    expect(retractRuleFromWorkspaceMemoryMd(workspaceDir, '以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算')).toEqual({ state: 'saved', removed: 0 })

    // 4. Subsequent fresh turns inject ZERO residue of the retracted memory!
    expect(recallMemory(paths.root, '德国站冬季大促备货 52 天铁运缓冲周期')).toEqual({ state: 'ok', hits: [] })
    const afterTurn = buildCommercePromptEnrichment(paths, '请核算德国站冬季大促备货缓冲周期', {
      deferPersist: true, matterRef: 'matter:a08-retract', workspaceRoot: workspaceDir,
    })
    expect(afterTurn.enrichedText).not.toContain('52 天铁运缓冲周期')
    expect(afterTurn.enrichedText).not.toContain(newMemoryId)
    expect(afterTurn.sources.some((s) => s.startsWith('memory:'))).toBe(false)
    expect(afterTurn.sources).not.toContain('workspace:MEMORY.md')
  })
})
