import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { parseKnowledgeCoverageSummary } from '../src/domain/evo-contracts.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { createMcpStore } from '../src/main/extensions/mcp.js'
import { createLocalOperationRecovery, createOperationReceiptStore } from '../src/main/extensions/operation-receipt-store.js'
import { appendKnowledgeEntry, createKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createPlans } from '../src/main/session/plans.js'
import { stopMatterSubRun, stopSubRun, summarizeSubRunsConvergence } from '../src/main/session/session-sub-runs.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { buildCommerceDiagnosticsDTO, buildListingContentReviewReport } from '../src/product/commerce/overseas-commerce-diagnostics.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeTempRoot(prefix: string) {
  const base = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(base)
  const home = join(base, 'home')
  const root = join(base, 'root')
  mkdirSync(home, { recursive: true })
  mkdirSync(root, { recursive: true })
  const paths = resolveSagePaths({ home, platform: 'darwin', root })
  ensureSageDirectoriesSync(paths)
  return { base, home, root, paths }
}

describe('Wave S2B main & domain wiring', () => {
  it('Pillar 1: createPlans.update revises in place, resets draft, retires confirmations, and rolls back on persist failure', async () => {
    let seq = 0
    const baseStore = createActionConfirmationStore({
      now: () => '2026-12-13T10:00:00.000Z',
      nextId: () => `cf-${String(++seq)}`,
    })
    const { root } = makeTempRoot('sage-s2b-plans-')
    const plansFile = join(root, 'plans.json')
    const plans = createPlans({
      filePath: plansFile,
      now: () => `2026-12-13T10:00:0${String(++seq)}.000Z`,
      nextId: () => `plan-${String(++seq)}`,
      premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
      confirmations: { store: baseStore, facts: () => ({ environmentRef: null }) },
      executeStep: async () => ({ receiptRef: 'r-s2b' }),
    })
    const created = plans.create({ matterRef: 'matter:s2b', title: '德国站首单计划', steps: ['核对成本', '上传清单'] })
    expect(created.state).toBe('ok')
    if (created.state !== 'ok') return
    const planId = created.planId

    expect(plans.accept({ planId }).state).toBe('ok')
    const prep = plans.prepareStep({ planId, stepNo: 1 })
    expect(prep.state).toBe('prepared')
    if (prep.state !== 'prepared') return

    const updated = plans.update({ planId, title: '德国站首单计划（v2）', steps: ['核对成本', '欧盟合规', '上架检查'] })
    expect(updated.state).toBe('ok')
    if (updated.state !== 'ok') return
    expect(updated.planId).toBe(planId)
    expect(updated.plans.plans).toHaveLength(1)
    expect(updated.plans.plans[0]).toMatchObject({
      planId,
      title: '德国站首单计划（v2）',
      state: 'draft',
      acceptedAt: null,
    })
    expect(updated.plans.plans[0]!.steps.map((s) => s.title)).toEqual(['核对成本', '欧盟合规', '上架检查'])

    // Previous confirmation card is retired after revision update
    const consumed = await plans.executeStep({ planId, stepNo: 1, confirmationId: prep.card.confirmationId })
    expect(consumed).toMatchObject({ state: 'refused', code: 'confirmation-stale' })

    // Validation refusals
    expect(plans.update({ planId: 'missing', title: 'X', steps: ['A'] })).toMatchObject({ state: 'refused', code: 'plan-not-found' })
    expect(plans.update({ planId, title: '   ', steps: ['A'] })).toMatchObject({ state: 'refused', code: 'plan-title-invalid' })

    // Reload from plansFile then block persistence to assert rollback preserves previous title & steps
    const writableThenBlocked = createPlans({
      filePath: plansFile,
      now: () => '2026-12-13T10:06:00.000Z',
      nextId: () => `rb-${String(++seq)}`,
      premises: () => ({ state: 'read', environmentRef: null, environmentPresent: null, reason: null }),
      confirmations: { store: baseStore, facts: () => ({ environmentRef: null }) },
    })
    expect(writableThenBlocked.list().plans[0]?.title).toBe('德国站首单计划（v2）')
    rmSync(plansFile, { force: true })
    mkdirSync(plansFile, { recursive: true })
    const rolledBack = writableThenBlocked.update({ planId, title: '不应该落盘的新标题', steps: ['步骤一'] })
    expect(rolledBack).toMatchObject({ state: 'refused', code: 'persistence-unavailable' })
    expect(writableThenBlocked.list().plans[0]?.title).toBe('德国站首单计划（v2）')
    expect(writableThenBlocked.list().plans[0]?.steps.map((s) => s.title)).toEqual(['核对成本', '欧盟合规', '上架检查'])
  })

  it('Pillar 2: summarizes sub-run convergence and enforces parent ownership on stopSubRun / stopMatterSubRun', async () => {
    expect(summarizeSubRunsConvergence([
      { sessionId: 's-1', toolCallId: 'c-1', state: 'completed', excerpt: 'ok' },
      { sessionId: 's-2', toolCallId: 'c-2', state: 'running', excerpt: null },
      { sessionId: 's-3', toolCallId: 'c-3', state: 'failed', excerpt: null },
    ])).toEqual({
      total: 3,
      runningCount: 1,
      completedCount: 1,
      failedCount: 1,
      unreadableCount: 0,
      allSettled: false,
    })

    const cancelled: string[] = []
    const callBridge = vi.fn(async (endpoint: string, payload: readonly unknown[]) => {
      const arg = (payload[0] ?? {}) as { sessionId?: string }
      if (endpoint === 'session/cancel') {
        cancelled.push(arg.sessionId ?? '')
        return { ok: true, result: { cancelled: true } }
      }
      if (arg.sessionId === 's-parent') {
        return {
          ok: true,
          result: {
            hasMore: false,
            records: [
              { type: 'event', event: { seq: 1, type: 'tool/call', data: { callId: 'call-sub', name: 'subagent' } } },
              {
                type: 'event',
                event: {
                  seq: 2,
                  type: 'tool/result',
                  data: { message: { toolCallId: 'call-sub', content: [{ type: 'text', text: JSON.stringify({ kind: 'activation', subagentId: 's-child-owned' }) }] } },
                },
              },
            ],
          },
        }
      }
      if (arg.sessionId === 's-child-owned') {
        return { ok: true, result: { hasMore: false, records: [{ type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } }] } }
      }
      return { ok: false, code: 'session/not-found' }
    })

    const unowned = await stopSubRun(callBridge as never, 's-parent', 's-stranger')
    expect(unowned).toEqual({ state: 'refused', code: 'sub-run-not-owned' })
    expect(cancelled).toEqual([])

    const owned = await stopMatterSubRun({
      readSessionId: async (ref) => (ref === 'matter:sub' ? 's-parent' : null),
      callBridge: callBridge as never,
      matterRef: 'matter:sub',
      subSessionId: 's-child-owned',
    })
    expect(owned.state).toBe('stopped')
    expect(cancelled).toEqual(['s-child-owned'])
  })

  it('Pillar 3: persists 0600 operation receipts, reconciles without rebuilding succeeded steps, enforces uninstall verify, and short-circuits cloud actions', async () => {
    const { home, root, paths } = makeTempRoot('sage-s2b-receipts-')
    const receiptsPath = join(root, 'extensions', 'operation-receipts.json')
    let tick = 0
    const store = createOperationReceiptStore({
      filePath: receiptsPath,
      now: () => `2026-12-13T11:00:0${String(++tick)}.000Z`,
    })

    const rec = store.record({
      operationId: 'mcp-save:kb-alpha',
      targetType: 'mcp',
      targetRef: 'kb-alpha',
      steps: [
        { operationId: 'mcp-save:kb-alpha', stepKey: 'save_connection', state: 'succeeded', retainedObjectSummary: '已写连接配置', retryableSingleStep: false },
        { operationId: 'mcp-save:kb-alpha', stepKey: 'verify_auth', state: 'unknown_timeout', reasonCode: 'probe-timeout', retryableSingleStep: false },
      ],
    })
    expect(rec).not.toBeNull()
    expect(existsSync(receiptsPath)).toBe(true)
    expect(statSync(receiptsPath).mode & 0o777).toBe(0o600)

    // unknown_timeout step cannot retry directly — must reconcile first
    const refuseRetry = await store.retryStep('mcp-save:kb-alpha', 'verify_auth', async () => ({ state: 'succeeded' }))
    expect(refuseRetry).toEqual({ ok: false, code: 'operation-must-reconcile-first' })

    // reconcile visits ONLY unknown_timeout/pending and skips succeeded steps
    const probedKeys: string[] = []
    const reconciled = await store.reconcile('mcp-save:kb-alpha', async (_record, step) => {
      probedKeys.push(step.stepKey)
      return { state: 'failed', reasonCode: 'auth-expired', retryableSingleStep: true }
    })
    expect(probedKeys).toEqual(['verify_auth'])
    expect(reconciled?.steps[0]?.state).toBe('succeeded')
    expect(reconciled?.steps[1]?.state).toBe('failed')

    // Retrying now succeeds on that single step
    const retried = await store.retryStep('mcp-save:kb-alpha', 'verify_auth', async () => ({
      state: 'succeeded',
      retainedObjectSummary: '重新认证通过',
      retryableSingleStep: false,
    }))
    expect(retried.ok).toBe(true)
    if (retried.ok) {
      expect(retried.record.steps[1]).toMatchObject({ state: 'succeeded', retainedObjectSummary: '重新认证通过' })
    }

    // Plugin uninstall reconcile requires 'uninstalled', never false-green on 'installed'
    store.record({
      operationId: 'plugin-uninstall:pkg-demo:12345678',
      targetType: 'plugin',
      targetRef: 'pkg-demo',
      steps: [
        { operationId: 'plugin-uninstall:pkg-demo:12345678', stepKey: 'register_kb', state: 'succeeded', retryableSingleStep: false },
        { operationId: 'plugin-uninstall:pkg-demo:12345678', stepKey: 'verify_runtime', state: 'pending', retryableSingleStep: false },
      ],
    })
    let pluginStatus: 'installed' | 'uninstalled' | 'pending' | 'failed' = 'installed'
    const recovery = createLocalOperationRecovery({
      store,
      isMcpServerMounted: async () => true,
      findBoundKnowledgeBaseIds: (ref) => (ref === 'kb-alpha' ? ['kb-1'] : []),
      probeMcpServer: async () => ({ ok: true }),
      isPluginPending: async () => pluginStatus,
    })
    const stillInstalled = await recovery.reconcile('plugin-uninstall:pkg-demo:12345678')
    expect('operationSteps' in stillInstalled && stillInstalled.operationSteps[1]?.state).toBe('pending')
    pluginStatus = 'uninstalled'
    const nowUninstalled = await recovery.reconcile('plugin-uninstall:pkg-demo:12345678')
    expect('operationSteps' in nowUninstalled && nowUninstalled.operationSteps[1]?.state).toBe('succeeded')

    // McpStore save & remove with operationReceipts + impact scan
    const mcpStore = createMcpStore({
      sageRoot: root,
      homeDir: home,
      paths,
      operationReceipts: store,
      findBoundKnowledgeBaseIds: () => ['kb-bound-1'],
      findConnectorImpact: () => ({ expertIds: ['agt-01'], workflowSlugs: ['wf-de'] }),
      callBridge: async () => ({ ok: true, result: { servers: [] } }),
      remintLocalPatch: async (input) => (input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'fail' }),
    })
    const saved = await mcpStore.save({
      serverName: 'kb-beta',
      transport: 'streamable-http',
      url: 'https://example.invalid/mcp',
    })
    expect(saved.state).toBe('saved')
    if (saved.state === 'saved') {
      expect(saved.operationSteps?.length).toBeGreaterThanOrEqual(2)
      expect(saved.operationSteps?.[0]?.operationId).toContain('mcp-save:kb-beta:')
    }
    const deleted = await mcpStore.remove('mcp-client-kb-beta', { clearCredentials: true })
    expect(deleted.state).toBe('deleted')
    if (deleted.state === 'deleted') {
      expect(deleted.operationSteps?.[0]?.retainedObjectSummary).toContain('1 个关联知识库')
      expect(deleted.operationSteps?.[0]?.retainedObjectSummary).toContain('1 位专家')
      expect(deleted.operationSteps?.[0]?.retainedObjectSummary).toContain('1 条定时规则')
    }

    // Cloud service short-circuits local operations without cloud network call, falls through for unknown opId
    const vault = createTokenVault({ mintSessionRef: () => 's-1' })
    const rootElig = createRootEligibility()
    rootElig.activate(root)
    const cloudFetch = vi.fn(async () => Response.json({ state: 'read', operationSteps: [] }))
    const svc = createCloudCommerceSessionService({
      vault,
      rootEligibility: rootElig,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      fetchImpl: cloudFetch,
      openExternal: async () => {},
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test' },
      localOperationRecovery: recovery,
    })
    const localResp = await (await svc.action({ action: 'operation-reconcile', operationId: 'mcp-save:kb-alpha' })).json()
    expect(cloudFetch).not.toHaveBeenCalled()
    expect(Array.isArray(localResp.operationSteps)).toBe(true)

    const fallthroughResp = await (await svc.action({ action: 'operation-reconcile', operationId: 'cloud-only-op-99' })).json()
    expect(fallthroughResp).toEqual({ state: 'refused', code: 'cloud-signed-out' })
  })

  it('Pillar 4: emits real knowledge-coverage (with redactedCount), diagnostics, content-review, and hit-gated market-insights', () => {
    const parsedCov = parseKnowledgeCoverageSummary({ queries: [], sources: [], skills: [], redactedCount: 2 })
    expect(parsedCov?.redactedCount).toBe(2)

    // Missing adSpend -> roas stays missing, never fabricated 0
    const diag = buildCommerceDiagnosticsDTO('帮我做店铺经营分析，访客数 1200，转化率 3.2%')
    expect(diag).not.toBeNull()
    expect(diag?.coreMetrics.sessions).toMatchObject({ state: 'ok', value: 1200 })
    expect(diag?.coreMetrics.adSpend.state).toBe('missing')
    expect(diag?.coreMetrics.roas.state).toBe('missing')

    const review = buildListingContentReviewReport('第一行安全描述\n第二行包含 antibacterial 医疗宣称')
    expect(review?.proposals[0]?.occurrenceRef.startLine).toBe(2)
    expect(review?.proposals[0]?.occurrenceRef.exactQuote.toLowerCase()).toBe('antibacterial')

    // No KB hits -> market-insights MUST NOT emit fake claims, while knowledge-coverage still captures redaction
    const { paths } = makeTempRoot('sage-s2b-producers-')
    const noHitsCtx = resolveEffectiveContext(
      paths,
      '请做市场洞察与经营分析（访客数 500，转化率 2.5%），并核查 listing 合规：\n包含 antibacterial 描述，令牌 sk-1234567890abcdefghijklmnop',
      { deferPersist: true },
    )
    const noHitsResults = createToolResults({
      declarations: () => noHitsCtx.declarations,
      artifactRecord: () => undefined,
    }).list()
    expect(noHitsResults.state).toBe('read')
    if (noHitsResults.state !== 'read') return
    const kindsNoHits = noHitsResults.results
      .map((r) => (r.state === 'read' ? r.businessCard?.kind : undefined))
      .filter((k) => k !== undefined)
    expect(kindsNoHits).toContain('knowledge-coverage')
    expect(kindsNoHits).toContain('commerce-diagnostics')
    expect(kindsNoHits).toContain('content-review')
    expect(kindsNoHits).not.toContain('market-insights')
    const covCard = noHitsResults.results.find((r) => r.state === 'read' && r.businessCard?.kind === 'knowledge-coverage')
    expect(covCard?.state === 'read' && covCard.businessCard?.kind === 'knowledge-coverage' ? covCard.businessCard.coverage.redactedCount : 0).toBeGreaterThan(0)

    // Seed real local KB hit -> market-insights emits backed by real doc excerpt
    const createdKb = createKnowledgeBase(paths.root, { name: '德国站VOC洞察库', scope: 'user', workspaceRefs: [] })
    expect(createdKb.state).toBe('saved')
    if (createdKb.state === 'saved' && 'baseId' in createdKb) {
      appendKnowledgeEntry(paths.root, {
        baseId: createdKb.baseId,
        title: '便携风扇竞品差评样本',
        content: '市场洞察：德国站便携风扇用户原声高频差评集中在充电口松动、夜间噪音超过45dB与续航虚标。',
      })
    }
    const withHitsCtx = resolveEffectiveContext(paths, '请分析便携风扇德国站市场洞察与竞品差评用户原声', { deferPersist: true })
    const withHitsResults = createToolResults({
      declarations: () => withHitsCtx.declarations,
      artifactRecord: () => undefined,
    }).list()
    expect(withHitsResults.state).toBe('read')
    if (withHitsResults.state !== 'read') return
    const insightCard = withHitsResults.results.find((r) => r.state === 'read' && r.businessCard?.kind === 'market-insights')
    expect(insightCard?.state === 'read' && insightCard.businessCard?.kind === 'market-insights').toBe(true)
    if (insightCard?.state === 'read' && insightCard.businessCard?.kind === 'market-insights') {
      expect(insightCard.businessCard.items[0]?.occurrenceRefs[0]?.excerpt).toContain('充电口松动')
    }
  })
})
