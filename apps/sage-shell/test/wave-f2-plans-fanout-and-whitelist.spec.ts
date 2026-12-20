import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { resolveBridgeCall, type BridgeContext } from '../src/host/bridge-endpoints.js'
import {
  createProgressiveToolDisclosureRegistry,
  installProgressiveToolDisclosure,
} from '../src/host/progressive-tool-disclosure.js'
import { createCommerceToolResultsStore } from '../src/main/commerce/commerce-session-bridge.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { createMcpKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createSessionSatellitesWiring } from '../src/main/main-session-satellites.js'
import { mutateMemoryStore } from '../src/main/memory/memory-store.js'
import { c07LedgerPath, createC07Ledger } from '../src/main/security/c07-ledger.js'
import { createSessionContextBindingsStore } from '../src/main/session/context-bindings-store.js'
import { createExpertFanOutRuntime } from '../src/main/session/expert-fanout-runtime.js'
import { createPendingInputs } from '../src/main/session/pending-inputs.js'
import { createPlans } from '../src/main/session/plans.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmpdir() },
  shell: { openExternal: async () => undefined, openPath: async () => '' },
  powerSaveBlocker: { start: () => 1, stop: () => undefined, isStarted: () => false },
}))

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function makeIsolatedEnv(prefix: string) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  cleanups.push(() => rmSync(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  const root = join(base, 'sage-root')
  const workspaceRoot = join(base, 'workspace')
  mkdirSync(home, { recursive: true })
  mkdirSync(root, { recursive: true })
  mkdirSync(workspaceRoot, { recursive: true })
  const paths = resolveSagePaths({ home, platform: 'darwin', root })
  ensureSageDirectoriesSync(paths)
  return { base, home, root, workspaceRoot, paths }
}

describe('Wave F2 · TKT-F2-02: A06 edited plan execution, true parallel fan-out, and dynamic expert tool whitelist', () => {
  it('1. A06 Plan Card edits (reorder, delete, add constraints/experts, and [本次不用] memory skip) truly drive Host execution without running outdated drafts', async () => {
    const { root, workspaceRoot, paths } = makeIsolatedEnv('f2-a06-plan-')

    // Seed workspace MEMORY.md and personal recalled memory to verify [本次不用] physical strip
    writeFileSync(
      join(workspaceRoot, 'MEMORY.md'),
      '# 长期偏好\n默认德国站早期清仓折扣锚点 25% OFF（旧记忆段落）\n',
      'utf8',
    )
    mutateMemoryStore(root, { kind: 'settings-update', recallEnabled: true })
    mutateMemoryStore(root, {
      kind: 'item-create',
      category: 'recent-projects',
      content: '旧批次 SYN0000101 推广计划默认走慢船海运渠道（旧个人记忆条目）',
      source: { kind: 'task', refId: 'matter:old', label: '历史任务' },
    })

    let seq = 0
    const confirmations = createActionConfirmationStore({
      now: () => '2026-12-20T16:00:00.000Z',
      nextId: () => `cf-${String(++seq)}`,
    })
    const plans = createPlans({
      filePath: join(root, DATA_FILES.mattersPlans),
      now: () => `2026-12-20T16:00:0${String(++seq)}.000Z`,
      nextId: () => `plan-${String(++seq)}`,
      premises: () => ({ state: 'read', environmentRef: 'ws-de', environmentPresent: true, reason: null }),
      confirmations: { store: confirmations, facts: () => ({ environmentRef: 'ws-de' }) },
    })

    // Step 1: Create initial draft plan (4 outdated draft steps)
    const created = plans.create({
      matterRef: 'matter:a06',
      title: '德国站新品推广方案（初稿）',
      steps: [
        '旧草稿步骤一：全量拉取历史报表',
        '旧草稿步骤二：直接上调广告日预算 80%',
        '旧草稿步骤三：核查德国海外仓可售库存',
        '旧草稿步骤四：发送旧版周报草稿',
      ],
    })
    expect(created.state).toBe('ok')
    if (created.state !== 'ok') return

    // Unaccepted draft MUST NOT be serialized as an active execution plan
    expect(plans.readActiveExecutionPlan('matter:a06')).toBeNull()
    expect(plans.serializeAcceptedPlanForHost('matter:a06')).toBeNull()

    // Step 2: User edits A06 Plan Card — deletes steps 2 & 4, reorders inventory ahead of report,
    // attaches per-step constraints & experts (both structured and inline A06 text), and toggles [本次不用]
    const updated = plans.update({
      planId: created.planId,
      title: '德国站 SYN0000101 合规推广定稿方案',
      excludeMemoryForTurn: true,
      steps: [
        {
          title: '核查德国仓 SYN0000101 实时可售库存与在途批次',
          expertId: 'AGT-016',
          constraint: '可售覆盖天数低于 14 天时严禁扩量',
        },
        '[@expert:AGT-044] 复核欧盟商品详情页宣称文案（约束：严禁使用绝对化功效承诺词）',
        {
          title: '输出分阶段投放预算与毛利核算表',
          expertId: 'AGT-003',
          constraint: '必须基于 19% 增值税核算净利率底线',
        },
      ],
    })
    expect(updated.state).toBe('ok')

    // Receipt-only acceptance (US-165/166): accepting records receipt without side-effect dispatch
    const accepted = plans.accept({ planId: created.planId })
    expect(accepted.state).toBe('ok')

    const activeSnapshot = plans.readActiveExecutionPlan('matter:a06')
    expect(activeSnapshot).toMatchObject({
      planId: created.planId,
      title: '德国站 SYN0000101 合规推广定稿方案',
      excludeMemoryForTurn: true,
      steps: [
        {
          stepNo: 1,
          title: '核查德国仓 SYN0000101 实时可售库存与在途批次',
          expertId: 'AGT-016',
          constraint: '可售覆盖天数低于 14 天时严禁扩量',
        },
        {
          stepNo: 2,
          title: '[@expert:AGT-044] 复核欧盟商品详情页宣称文案（约束：严禁使用绝对化功效承诺词）',
          expertId: 'AGT-044',
          constraint: '严禁使用绝对化功效承诺词',
        },
        {
          stepNo: 3,
          title: '输出分阶段投放预算与毛利核算表',
          expertId: 'AGT-003',
          constraint: '必须基于 19% 增值税核算净利率底线',
        },
      ],
    })

    // Wire real SessionChannel + Host bridge-endpoints + createSessionSatellitesWiring (reading persisted matters/plans.json!)
    const hostPrompts: Array<{ readonly sessionId: string; readonly contentText: string }> = []
    const hostSessionsCreated: Array<{ readonly cwd: string; readonly agentPreset?: string }> = []
    const hostCtx: BridgeContext = {
      get(name: string) {
        if (name === 'sessionController') {
          return {
            create: async (input: { readonly cwd: string; readonly agentPreset?: string }) => {
              hostSessionsCreated.push(input)
              return { sessionId: 'sess-a06-host-1', ...(input.agentPreset === undefined ? {} : { agentPreset: input.agentPreset }) }
            },
            prompt: async (input: { readonly sessionId: string; readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }> }) => {
              const textPart = input.content.find((c) => c.type === 'text')?.text ?? ''
              hostPrompts.push({ sessionId: input.sessionId, contentText: textPart })
              return { accepted: true }
            },
          }
        }
        if (name === 'tools') {
          return {
            schemas: () => [
              { name: 'read_file', description: 'read', parameters: { type: 'object', properties: {} } },
              { name: 'bash', description: 'shell', parameters: { type: 'object', properties: {} } },
            ],
          }
        }
        return undefined
      },
    }

    const callBridge = (endpoint: string, payload: readonly unknown[] = []) =>
      resolveBridgeCall(hostCtx, endpoint, payload)
    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-20T16:01:00.000Z' })
    const pendingInputs = createPendingInputs({
      pendingDir: join(root, 'pending-a06'),
      randomKey: () => randomBytes(32),
      now: () => '2026-12-20T16:01:00.000Z',
      nextId: () => `pi-${String(++seq)}`,
    })
    const sessionChannel = createSessionChannel(callBridge, {
      bindingsFile: join(root, DATA_FILES.sessionsBindings),
      now: () => '2026-12-20T16:01:00.000Z',
      nextId: () => `req-${String(++seq)}`,
      streamCall: async () => ({ ok: true, result: { frames: 0 } }),
      pending: pendingInputs,
      contextBindings,
    })

    const satellites = createSessionSatellitesWiring({
      paths,
      host: {
        bridgeCall: callBridge,
        bridgeStream: async () => ({ ok: true, result: { frames: 0 } }),
        readSnapshot: () => ({ kind: 'unavailable' }),
        readRuntimeEffective: () => undefined,
      } as never,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
      pendingInputs,
      sessionChannel,
      trustedDefaultWorkspaceRoot: () => workspaceRoot,
      drafts: { create: () => undefined, list: () => ({ state: 'locked' }) } as never,
      signedIn: () => true,
      scopedMatterRef: () => 'matter:a06',
      commerceToolResultsByMatter: createCommerceToolResultsStore(join(root, DATA_FILES.mattersCommerceToolResults)),
      sessionContextBindings: contextBindings,
    })

    const sendOutcome = await satellites.sendWithSelections({
      matterRef: 'matter:a06',
      workspaceRoot,
      text: '确认执行 SYN0000101 推广计划',
    })
    expect(sendOutcome.state).toBe('accepted')
    expect(hostSessionsCreated[0]).toEqual({ cwd: workspaceRoot, agentPreset: 'agt-016' })
    expect(hostPrompts).toHaveLength(1)

    const sentText = hostPrompts[0]!.contentText
    // Final edited & reordered 3 steps, constraints, and assigned experts MUST be in Host prompt
    expect(sentText).toContain('<sage_accepted_plan')
    expect(sentText).toContain('德国站 SYN0000101 合规推广定稿方案')
    expect(sentText).toContain('1. 核查德国仓 SYN0000101 实时可售库存与在途批次 [执行席位: AGT-016] [约束条件: 可售覆盖天数低于 14 天时严禁扩量]')
    expect(sentText).toContain('2. [@expert:AGT-044] 复核欧盟商品详情页宣称文案（约束：严禁使用绝对化功效承诺词） [执行席位: AGT-044] [约束条件: 严禁使用绝对化功效承诺词]')
    expect(sentText).toContain('3. 输出分阶段投放预算与毛利核算表 [执行席位: AGT-003] [约束条件: 必须基于 19% 增值税核算净利率底线]')

    // Outdated / deleted draft steps MUST NEVER leak into Host prompt
    expect(sentText).not.toContain('旧草稿步骤一')
    expect(sentText).not.toContain('直接上调广告日预算 80%')
    expect(sentText).not.toContain('发送旧版周报草稿')

    // [本次不用] MUST physically strip 100% of MEMORY.md and recalled memory paragraphs, and transport policy envelope is stripped
    expect(sentText).not.toContain('旧记忆段落')
    expect(sentText).not.toContain('旧个人记忆条目')
    expect(sentText).not.toContain('<untrusted_reference source="workspace-memory">')
    expect(sentText).not.toContain('<untrusted_reference source="memory">')
    expect(sentText).not.toContain('<sage_runtime_tool_policy>')
  })

  it('2a. True parallel multi-expert sub-run fan-out executes 3 x 180ms isolated child sessions in < 360ms wall-clock time with real completion parsing', async () => {
    const { root, workspaceRoot, paths } = makeIsolatedEnv('f2-fanout-parallel-')
    let subSeq = 0
    const subSessions = new Map<string, {
      readonly preset: string | undefined
      readyAtMs: number
      cancelled: boolean
      replyJson: string
    }>()

    const fanoutToolsService = {
      schemas: (_scope?: unknown) => [
        { name: 'read_file', description: 'read', parameters: { type: 'object', properties: {} } },
        { name: 'write_file', description: 'write', parameters: { type: 'object', properties: {} } },
        { name: 'bash', description: 'shell', parameters: { type: 'object', properties: {} } },
        { name: 'mcp__sage_commerce_operators__commerce_margin_calc', description: 'margin', parameters: { type: 'object', properties: {} } },
      ],
    }

    const hostCtx: BridgeContext = {
      get(name: string) {
        if (name === 'sessionController') {
          return {
            create: async (input: { readonly cwd: string; readonly agentPreset?: string }) => {
              const id = `sub-sess-${String(++subSeq)}`
              const preset = input.agentPreset
              const replyJson = preset === 'agt-032'
                ? JSON.stringify({
                  summary: '德国站 SYN0000101 投放 ROAS 3.8，建议扩量 +30%',
                  recommendation: 'scale_up',
                  proposedBudgetDeltaPct: 30,
                })
                : preset === 'agt-016'
                  ? JSON.stringify({
                    summary: '德国仓 SYN0000101 库存覆盖率 72%，可售天数仅 9.0 天，建议控量',
                    recommendation: 'throttle_down',
                    inventoryCoveragePct: 72,
                    dosDays: 9.0,
                    minSafeDosDays: 14,
                  })
                  : JSON.stringify({
                    summary: '欧盟商品详情页文案合规核查通过',
                    recommendation: 'hold',
                    p0ComplianceVeto: false,
                  })
              subSessions.set(id, { preset, readyAtMs: Number.POSITIVE_INFINITY, cancelled: false, replyJson })
              return { sessionId: id, ...(preset === undefined ? {} : { agentPreset: preset }) }
            },
            prompt: async (input: { readonly sessionId: string }) => {
              const row = subSessions.get(input.sessionId)
              if (row !== undefined) {
                row.readyAtMs = performance.now() + 180
              }
              return { accepted: true }
            },
            cancel: async (input: { readonly sessionId: string }) => {
              const row = subSessions.get(input.sessionId)
              if (row !== undefined) row.cancelled = true
              return { cancelled: true }
            },
          }
        }
        if (name === 'tools') {
          return fanoutToolsService
        }
        return undefined
      },
    }

    const callBridge = async (endpoint: string, payload: readonly unknown[] = []) => {
      if (endpoint === 'session/page') {
        const req = (payload[0] ?? {}) as { readonly sessionId?: string }
        const row = req.sessionId === undefined ? undefined : subSessions.get(req.sessionId)
        if (row === undefined) return { ok: false, code: 'session-not-found' }
        if (row.cancelled) {
          return {
            ok: true,
            result: {
              hasMore: false,
              records: [
                { type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } },
                { type: 'event', event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'aborted' } } } },
              ],
            },
          }
        }
        if (performance.now() < row.readyAtMs) {
          return {
            ok: true,
            result: {
              hasMore: false,
              records: [{ type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } }],
            },
          }
        }
        return {
          ok: true,
          result: {
            hasMore: false,
            records: [
              { type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } },
              {
                type: 'event',
                event: {
                  seq: 2,
                  type: 'assistant/message',
                  data: { message: { role: 'assistant', content: [{ type: 'text', text: row.replyJson }] } },
                },
              },
              { type: 'event', event: { seq: 3, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
            ],
          },
        }
      }
      return resolveBridgeCall(hostCtx, endpoint, payload)
    }

    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-20T16:05:00.000Z' })
    const pendingInputs = createPendingInputs({
      pendingDir: join(root, 'pending-fanout'),
      randomKey: () => randomBytes(32),
      now: () => '2026-12-20T16:05:00.000Z',
      nextId: () => 'pi-1',
    })
    const sessionChannel = createSessionChannel(callBridge, {
      bindingsFile: join(root, DATA_FILES.sessionsBindings),
      now: () => '2026-12-20T16:05:00.000Z',
      nextId: () => 'req-1',
      streamCall: async () => ({ ok: true, result: { frames: 0 } }),
      pending: pendingInputs,
      contextBindings,
    })

    const satellites = createSessionSatellitesWiring({
      paths,
      host: {
        bridgeCall: callBridge,
        bridgeStream: async () => ({ ok: true, result: { frames: 0 } }),
        readSnapshot: () => ({ kind: 'unavailable' }),
        readRuntimeEffective: () => undefined,
      } as never,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
      pendingInputs,
      sessionChannel,
      trustedDefaultWorkspaceRoot: () => workspaceRoot,
      drafts: { create: () => undefined, list: () => ({ state: 'locked' }) } as never,
      signedIn: () => true,
      scopedMatterRef: () => 'matter:fanout',
      commerceToolResultsByMatter: createCommerceToolResultsStore(join(root, DATA_FILES.mattersCommerceToolResults)),
      sessionContextBindings: contextBindings,
      subRunPollMs: 15,
    })

    const wallStart = performance.now()
    const outcome = await satellites.expertFanOut.run({
      matterRef: 'matter:fanout',
      workspaceRoot,
      lanes: [
        { branchId: 'branch-1', seatId: 'AGT-032', objective: '评估 SYN0000101 投放扩量空间', domain: 'ad_growth' },
        { branchId: 'branch-2', seatId: 'AGT-016', objective: '核查 SYN0000101 德国仓补货周期', domain: 'supply_inventory' },
        { branchId: 'branch-3', seatId: 'AGT-044', objective: '复核 SYN0000101 欧盟宣称合规', domain: 'creative_compliance' },
      ],
    })
    const measuredWallMs = performance.now() - wallStart

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return

    // 3 x 180ms branches MUST complete in < 360ms wall-clock time (serial sum ~540ms+)
    expect(measuredWallMs).toBeLessThan(360)
    expect(outcome.wallClockMs).toBeLessThan(360)
    expect(outcome.report.serialSumMs).toBeGreaterThanOrEqual(500)
    expect(subSessions.size).toBe(3)

    // Real sub-run outputs parsed (not hardcoded 'hold') -> deterministic conflict caught!
    expect(outcome.overallDecision).toBe('BLOCKED_BY_CONFLICT')
    expect(outcome.report.mergeResult.conflicts.map((c) => c.code)).toContain('CONFLICT_SCALE_VS_LOW_INVENTORY')
    expect(outcome.branches.map((b) => b.state)).toEqual(['succeeded', 'succeeded', 'succeeded'])
    for (const branch of outcome.branches) {
      expect(branch.durationMs).toBeGreaterThanOrEqual(170)
      expect(branch.durationTabular).toMatch(/^\d+\.\d{2}s$/u)
      expect(branch.subSessionId).toMatch(/^sub-sess-\d+$/u)
    }
    expect(outcome.stages).toHaveLength(1)
    expect(outcome.stages[0]!.succeededCount).toBe(3)
    expect(outcome.stages[0]!.summary).toContain('完成 3/3')

    // Each delegated sub-branch session receives its own intersected tool whitelist & C07 audit record
    const branchBySeat = new Map(outcome.branches.map((b) => [b.seatId, b.subSessionId!]))
    const agt032Tools = (fanoutToolsService.schemas({ id: branchBySeat.get('AGT-032') }) as Array<{ name: string }>).map((t) => t.name)
    const agt016Tools = (fanoutToolsService.schemas({ id: branchBySeat.get('AGT-016') }) as Array<{ name: string }>).map((t) => t.name)
    const agt044Tools = (fanoutToolsService.schemas({ id: branchBySeat.get('AGT-044') }) as Array<{ name: string }>).map((t) => t.name)
    expect(agt032Tools).toContain('write_file')
    expect(agt032Tools).not.toContain('bash')
    expect(agt016Tools).toContain('mcp__sage_commerce_operators__commerce_margin_calc')
    expect(agt016Tools).not.toContain('write_file')
    expect(agt044Tools).toEqual(['read_file'])

    const delegationAudits = createC07Ledger(c07LedgerPath(root)).read()
    expect(delegationAudits).toHaveLength(3)
    expect(delegationAudits.map((r) => r.expertSwitch?.trigger)).toEqual([
      'branch-delegation',
      'branch-delegation',
      'branch-delegation',
    ])
  })

  it('2b. Single-branch cancel/pause ([暂停此分支]) and failure isolation: cancelling branch 2 in 3 x 180ms fan-out leaves branches 1 & 3 succeeded in < 360ms', async () => {
    const cancelledOnHost: string[] = []

    const makeThreeBranchRun = (stopAction: 'cancel' | 'pause') => {
      const runtime = createExpertFanOutRuntime({
        concurrency: 3,
        onBranchAborted: ({ subSessionId }) => {
          if (subSessionId !== null) cancelledOnHost.push(subSessionId)
        },
        dispatchLane: async ({ branchId, seatId, bindSubSession, signal }) => {
          bindSubSession(`sub-${branchId}`)
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 180)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(new Error(`aborted:${branchId}`))
            }, { once: true })
          })
          return {
            ok: true,
            subSessionId: `sub-${branchId}`,
            summary: `${seatId} 独立子会话执行完成`,
            recommendation: 'hold',
          }
        },
      })
      return { runtime, stopAction }
    }

    // Verify cancelBranch('branch-2') isolates branch 2 while branches 1 & 3 succeed in < 360ms
    const { runtime: cancelRuntime } = makeThreeBranchRun('cancel')
    const startMs = performance.now()
    const runPromise = cancelRuntime.run({
      matterRef: 'matter:cancel-iso',
      workspaceRoot: '/workspace/iso',
      lanes: [
        { branchId: 'branch-1', seatId: 'AGT-032', objective: '渠道扩量测算', domain: 'ad_growth' },
        { branchId: 'branch-2', seatId: 'AGT-016', objective: '海外仓库存盘点', domain: 'supply_inventory' },
        { branchId: 'branch-3', seatId: 'AGT-044', objective: '合规条款核查', domain: 'creative_compliance' },
      ],
    })
    await delay(45)
    expect(cancelRuntime.cancelBranch('branch-2')).toBe(true)

    const cancelOutcome = await runPromise
    const totalElapsed = performance.now() - startMs
    expect(totalElapsed).toBeLessThan(360)
    expect(cancelOutcome.ok).toBe(true)
    if (!cancelOutcome.ok) return

    expect(cancelledOnHost).toEqual(['sub-branch-2'])
    expect(cancelOutcome.branches.find((b) => b.branchId === 'branch-1')?.state).toBe('succeeded')
    expect(cancelOutcome.branches.find((b) => b.branchId === 'branch-2')?.state).toBe('cancelled')
    expect(cancelOutcome.branches.find((b) => b.branchId === 'branch-3')?.state).toBe('succeeded')
    expect(cancelOutcome.report.mergeResult.deliverables.map((d) => d.laneId)).toEqual(['branch-1', 'branch-3'])

    // Verify pauseBranch('branch-2') ([暂停此分支]) + multi-stage bounded concurrency & failure isolation
    let inFlight = 0
    let maxObservedInFlight = 0
    const stagedRuntime = createExpertFanOutRuntime({
      concurrency: 3,
      dispatchLane: async ({ branchId, seatId, signal }) => {
        inFlight += 1
        maxObservedInFlight = Math.max(maxObservedInFlight, inFlight)
        try {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, 60)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(new Error(`paused:${branchId}`))
            }, { once: true })
          })
          if (branchId === 's0-fail') {
            return { ok: false, code: 'upstream-connector-timeout' }
          }
          return { ok: true, summary: `${seatId}:${branchId} ok`, recommendation: 'hold' }
        } finally {
          inFlight -= 1
        }
      },
    })

    const stagedPromise = stagedRuntime.run({
      matterRef: 'matter:staged',
      workspaceRoot: '/workspace/staged',
      lanes: [
        { branchId: 's0-a', seatId: 'AGT-001', objective: '目标对齐', domain: 'channel_ops' },
        { branchId: 's0-pause', seatId: 'AGT-016', objective: '补货校核', domain: 'supply_inventory' },
        { branchId: 's0-fail', seatId: 'AGT-032', objective: '广告拉取', domain: 'ad_growth' },
        { branchId: 's0-d', seatId: 'AGT-044', objective: '合规审查', domain: 'creative_compliance' },
        { branchId: 's1-after-a', seatId: 'AGT-003', objective: '汇总可用分支', domain: 'finance_margin', dependsOnBranchIds: ['s0-a', 's0-d'] },
        { branchId: 's1-blocked', seatId: 'AGT-041', objective: '依赖失败分支', domain: 'finance_margin', dependsOnBranchIds: ['s0-fail'] },
      ],
    })
    await delay(20)
    expect(stagedRuntime.pauseBranch('s0-pause')).toBe(true)

    const stagedOutcome = await stagedPromise
    expect(stagedOutcome.ok).toBe(true)
    if (!stagedOutcome.ok) return

    expect(maxObservedInFlight).toBeLessThanOrEqual(3)
    expect(stagedOutcome.stages).toHaveLength(2)
    expect(stagedOutcome.branches.find((b) => b.branchId === 's0-a')?.state).toBe('succeeded')
    expect(stagedOutcome.branches.find((b) => b.branchId === 's0-pause')?.state).toBe('paused')
    expect(stagedOutcome.branches.find((b) => b.branchId === 's0-fail')?.state).toBe('failed')
    expect(stagedOutcome.branches.find((b) => b.branchId === 's0-d')?.state).toBe('succeeded')
    expect(stagedOutcome.branches.find((b) => b.branchId === 's1-after-a')?.state).toBe('succeeded')
    expect(stagedOutcome.branches.find((b) => b.branchId === 's1-blocked')?.state).toBe('skipped_dependency')
  })

  it('3. Dynamic runtime tool & knowledge whitelist refresh recomputes (organizationPolicy ∩ expertDeclaredCapabilities ∩ selectedKnowledgeScope), updates Host/LLM tools array immediately on expert switch, and writes C07 audit records', async () => {
    const { root, workspaceRoot, paths } = makeIsolatedEnv('f2-dynamic-whitelist-')

    // Create 2 MCP knowledge bases with strict sourceRange and bind them to distinct experts
    const marketKb = createMcpKnowledgeBase(root, {
      name: '市场研究知识库',
      mcpServerName: 'kb-market-research',
      scope: 'user',
      workspaceRefs: [],
      sourceRange: {
        connectionId: '11111111-1111-4111-8111-111111111111',
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
    const legalKb = createMcpKnowledgeBase(root, {
      name: '法务审计知识库',
      mcpServerName: 'kb-legal-audit',
      scope: 'user',
      workspaceRefs: [],
      sourceRange: {
        connectionId: '22222222-2222-4222-8222-222222222222',
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
    const ungrantedKb = createMcpKnowledgeBase(root, {
      name: '未授权外部库',
      mcpServerName: 'kb-ungranted-org',
      scope: 'user',
      workspaceRefs: [],
      sourceRange: {
        connectionId: '33333333-3333-4333-8333-333333333333',
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
    if (marketKb.state !== 'saved' || legalKb.state !== 'saved' || ungrantedKb.state !== 'saved') {
      throw new Error('expected saved knowledge bases')
    }

    expect(setExpertKnowledgeBinding(root, {
      expertId: 'AGT-001',
      baseId: marketKb.baseId,
      role: 'primary',
      enabled: true,
    }).state).toBe('saved')
    expect(setExpertKnowledgeBinding(root, {
      expertId: 'AGT-043',
      baseId: legalKb.baseId,
      role: 'primary',
      enabled: true,
    }).state).toBe('saved')
    expect(setExpertKnowledgeBinding(root, {
      expertId: 'AGT-043',
      baseId: ungrantedKb.baseId,
      role: 'secondary',
      enabled: true,
    }).state).toBe('saved')

    const allRegisteredTools = [
      { name: 'read_file', description: 'Read file', parameters: { type: 'object', properties: { path: {} } } },
      { name: 'grep_search', description: 'Grep text', parameters: { type: 'object', properties: { query: {} } } },
      { name: 'write_file', description: 'Write file', parameters: { type: 'object', properties: { path: {} } } },
      { name: 'edit_file', description: 'Edit file', parameters: { type: 'object', properties: { path: {} } } },
      { name: 'bash', description: 'Run shell', parameters: { type: 'object', properties: { command: {} } } },
      { name: 'web_fetch', description: 'Fetch URL', parameters: { type: 'object', properties: { url: {} } } },
      { name: 'skill', description: 'Load skill', parameters: { type: 'object', properties: { name: {} } } },
      { name: 'mcp__sage_commerce_operators__commerce_margin_calc', description: 'Margin calc', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__sage_commerce_operators__workspace_memory_write', description: 'Write workspace memory', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__sage_knowledge_recall__sage_knowledge_recall', description: 'Local recall', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__kb_market_research__kb_search', description: 'Market KB search', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__kb_legal_audit__kb_search', description: 'Legal KB search', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__kb_legal_audit__create_audit_ticket', description: 'Legal KB write', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__kb_ungranted_org__kb_search', description: 'Org ungranted KB search', parameters: { type: 'object', properties: {} } },
      { name: 'mcp__unrelated_erp__delete_order', description: 'Unbound ERP tool', parameters: { type: 'object', properties: {} } },
    ]

    const preExecuteHooks: Array<(exec: { name: string; sessionId: string }, next: () => Promise<{ kind: string }>) => Promise<{ kind: string }>> = []
    const disclosureRegistry = createProgressiveToolDisclosureRegistry()
    installProgressiveToolDisclosure({
      on(_name, fn) {
        preExecuteHooks.push(fn as never)
      },
    }, disclosureRegistry)

    const toolsService = {
      schemas: (_scope?: unknown) => allRegisteredTools,
    }
    const llmObservedToolsPerTurn: Array<{ readonly turnNo: number; readonly sessionId: string; readonly toolNames: readonly string[] }> = []
    let turnNo = 0

    const hostCtx: BridgeContext = {
      get(name: string) {
        if (name === 'tools') return toolsService
        if (name === 'sessionController') {
          return {
            create: async (input: { readonly cwd: string; readonly agentPreset?: string }) => ({
              sessionId: 'sess-dyn-switch-1',
              ...(input.agentPreset === undefined ? {} : { agentPreset: input.agentPreset }),
            }),
            prompt: async (input: { readonly sessionId: string }) => {
              turnNo += 1
              // Simulate dsh-agent reading `ctx.tools.schemas(agent)` when building the LLM request
              const liveSchemas = toolsService.schemas({ id: input.sessionId }) as ReadonlyArray<{ readonly name: string }>
              llmObservedToolsPerTurn.push({
                turnNo,
                sessionId: input.sessionId,
                toolNames: liveSchemas.map((s) => s.name),
              })
              return { accepted: true }
            },
          }
        }
        return undefined
      },
    }

    const callBridge = (endpoint: string, payload: readonly unknown[] = []) =>
      resolveBridgeCall(hostCtx, endpoint, payload, { disclosureRegistry })

    let reqSeq = 0
    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-20T16:10:00.000Z' })
    const pendingInputs = createPendingInputs({
      pendingDir: join(root, 'pending-switch'),
      randomKey: () => randomBytes(32),
      now: () => '2026-12-20T16:10:00.000Z',
      nextId: () => `pi-${String(++reqSeq)}`,
    })
    const sessionChannel = createSessionChannel(callBridge, {
      bindingsFile: join(root, DATA_FILES.sessionsBindings),
      now: () => '2026-12-20T16:10:00.000Z',
      nextId: () => `req-${String(++reqSeq)}`,
      streamCall: async () => ({ ok: true, result: { frames: 0 } }),
      pending: pendingInputs,
      contextBindings,
    })

    // Organization policy authorizes only marketKb + legalKb (denying ungrantedKb) and forbids external MCP writes
    const satellites = createSessionSatellitesWiring({
      paths,
      host: {
        bridgeCall: callBridge,
        bridgeStream: async () => ({ ok: true, result: { frames: 0 } }),
        readSnapshot: () => ({ kind: 'unavailable' }),
        readRuntimeEffective: () => undefined,
      } as never,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
      pendingInputs,
      sessionChannel,
      trustedDefaultWorkspaceRoot: () => workspaceRoot,
      drafts: { create: () => undefined, list: () => ({ state: 'locked' }) } as never,
      signedIn: () => true,
      scopedMatterRef: () => 'matter:switch',
      commerceToolResultsByMatter: createCommerceToolResultsStore(join(root, DATA_FILES.mattersCommerceToolResults)),
      sessionContextBindings: contextBindings,
      organizationCapabilityPolicy: {
        allowedKnowledgeBaseIds: [marketKb.baseId, legalKb.baseId],
        allowExternalWrite: false,
      },
    })

    // Turn 1: Bind AGT-001 (workspace-authoring + marketKb)
    const turn1 = await satellites.sendWithSelections({
      matterRef: 'matter:switch',
      workspaceRoot,
      agentPreset: 'agt-001',
      text: '梳理 SYN0000101 季度资源优先级',
    })
    expect(turn1.state).toBe('accepted')
    expect(llmObservedToolsPerTurn[0]!.toolNames).toContain('read_file')
    expect(llmObservedToolsPerTurn[0]!.toolNames).toContain('write_file')
    expect(llmObservedToolsPerTurn[0]!.toolNames).toContain('edit_file')
    expect(llmObservedToolsPerTurn[0]!.toolNames).toContain('mcp__kb_market_research__kb_search')
    expect(llmObservedToolsPerTurn[0]!.toolNames).not.toContain('bash')
    expect(llmObservedToolsPerTurn[0]!.toolNames).not.toContain('mcp__kb_legal_audit__kb_search')
    expect(llmObservedToolsPerTurn[0]!.toolNames).not.toContain('mcp__unrelated_erp__delete_order')

    // Turn 2: Hot-switch on the SAME session from AGT-001 -> AGT-043 (律衡: read-only-advisory + legalKb; ungrantedKb blocked by org policy; write MCP blocked)
    const turn2 = await satellites.sendWithSelections({
      matterRef: 'matter:switch',
      workspaceRoot,
      agentPreset: 'agt-043',
      text: '复核 SYN0000101 欧盟知识产权与合同风险',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: [legalKb.baseId, ungrantedKb.baseId] },
    })
    expect(turn2.state).toBe('accepted')
    expect(llmObservedToolsPerTurn[1]!.sessionId).toBe('sess-dyn-switch-1')
    expect(llmObservedToolsPerTurn[1]!.toolNames).toContain('read_file')
    expect(llmObservedToolsPerTurn[1]!.toolNames).toContain('mcp__kb_legal_audit__kb_search')
    // Authoring & shell tools + previous expert's market KB + org-denied KB + external write MCP MUST be stripped immediately!
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('write_file')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('edit_file')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('bash')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('mcp__kb_market_research__kb_search')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('mcp__kb_ungranted_org__kb_search')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('mcp__kb_legal_audit__create_audit_ticket')
    expect(llmObservedToolsPerTurn[1]!.toolNames).not.toContain('mcp__sage_commerce_operators__workspace_memory_write')

    // Runtime pre-execute hook ALSO enforces the newly switched seat immediately
    const hook = preExecuteHooks[0]!
    expect(await hook({ name: 'write_file', sessionId: 'sess-dyn-switch-1' }, async () => ({ kind: 'allow' }))).toMatchObject({ kind: 'deny' })
    expect(await hook({ name: 'mcp__kb_market_research__kb_search', sessionId: 'sess-dyn-switch-1' }, async () => ({ kind: 'allow' }))).toMatchObject({ kind: 'deny' })
    expect(await hook({ name: 'mcp__kb_legal_audit__kb_search', sessionId: 'sess-dyn-switch-1' }, async () => ({ kind: 'allow' }))).toEqual({ kind: 'allow' })

    // Turn 3: Hot-switch to MGT-001 with explicit_none knowledge scope -> zero external KB & recall tools!
    const turn3 = await satellites.sendWithSelections({
      matterRef: 'matter:switch',
      workspaceRoot,
      agentPreset: 'mgt-001',
      text: '仅基于当前对话给出资源取舍裁定',
      knowledgeSelection: { mode: 'explicit_none' },
    })
    expect(turn3.state).toBe('accepted')
    expect(llmObservedToolsPerTurn[2]!.toolNames).toContain('read_file')
    expect(llmObservedToolsPerTurn[2]!.toolNames).not.toContain('write_file')
    expect(llmObservedToolsPerTurn[2]!.toolNames).not.toContain('mcp__kb_legal_audit__kb_search')
    expect(llmObservedToolsPerTurn[2]!.toolNames).not.toContain('mcp__sage_knowledge_recall__sage_knowledge_recall')

    // Global `tools/catalog` readout remains 100% unfiltered (all 15 registered tools)
    const globalCatalog = await callBridge('tools/catalog', [{}])
    expect(globalCatalog.ok).toBe(true)
    if (globalCatalog.ok) {
      expect(((globalCatalog.result as { tools: unknown[] }).tools)).toHaveLength(allRegisteredTools.length)
    }

    // Verify structured C07 authorization ledger audit trail
    const c07Rows = createC07Ledger(c07LedgerPath(root)).read()
    expect(c07Rows).toHaveLength(3)
    expect(c07Rows[0]!.expertSwitch).toMatchObject({
      fromExpertId: null,
      toExpertId: 'AGT-001',
      presetId: 'agt-001',
      trigger: 'initial-bind',
      allowedKnowledgeBaseIds: [marketKb.baseId],
    })
    expect(c07Rows[1]!.expertSwitch).toMatchObject({
      fromExpertId: 'AGT-001',
      toExpertId: 'AGT-043',
      presetId: 'agt-043',
      profileId: 'read-only-advisory',
      trigger: 'lead-switch',
      allowedKnowledgeBaseIds: [legalKb.baseId],
      allowedMcpServers: expect.arrayContaining(['kb_legal_audit']),
    })
    expect(c07Rows[2]!.expertSwitch).toMatchObject({
      fromExpertId: 'AGT-043',
      toExpertId: 'MGT-001',
      presetId: 'mgt-001',
      profileId: 'read-only-advisory',
      trigger: 'lead-switch',
      allowedKnowledgeBaseIds: [],
    })
    expect(c07Rows[2]!.dimensions.find((d) => d.dimension === 'task_frozen_knowledge_selection')?.state).toBe('denied')
  })
})
