/**
 * Wave F2 (ADR-0699) Real `node:http` Streaming Mock-LLM End-to-End Protocol-Stack Verification:
 * - Test 1: 94 builtin clean-room `SKILL.md` materialization, 53-seat SOPs, `已声明≠已加载` + `A07` receipts, `16b` rules & `71` `[本次不用]` memory strip.
 * - Test 2: `A06` edited plan execution, `3 x 180ms < 360ms` true parallel HTTP SSE Fan-out + branch-2 cancel/pause isolation, dynamic `tools` whitelist + `c07-ledger` audit.
 * - Test 3: `POST /.sage/session/send` `x-sage-client-request-id` concurrent & sequential idempotency (`requestCount === 1`).
 * - Test 4: Cold-boot startup orphan dispatch convergence (`interrupted` vs `timeout_unknown` `结果待核对`, `0` auto-resends) & repo-wide zero residual debt marker scan.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmpdir() },
  shell: { openExternal: async () => undefined, openPath: async () => '' },
  powerSaveBlocker: { start: () => 1, stop: () => undefined, isStarted: () => false },
}))

import { A3_CORE_TERMS, D04_05_FORBIDDEN_RULES, FORBIDDEN_TERMS, collectTerminologySkillCopy } from '../../../scripts/gates/gate-ui-terminology.mjs'
import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createSessionSendIdempotencyLedger } from '../src/appservice/session-send-idempotency.js'
import { projectBusinessMatter } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { ALL_53_SEAT_IDS, SEAT_DUTY_SLOT_CATALOG, buildBuiltinSeatPromptAssembly, stripSkillFrontmatter } from '../src/main/commerce/expert-sop-skill-loader.js'
import { writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { createOperationReceiptStore } from '../src/main/extensions/operation-receipt-store.js'
import { installSkillFiles, skillBodyExists } from '../src/main/extensions/skill-install.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { createMcpKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createDraftStore } from '../src/main/matter/draft-store.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import { mutateMemoryStore } from '../src/main/memory/memory-store.js'
import { c07LedgerPath, createC07Ledger } from '../src/main/security/c07-ledger.js'
import { createPlans } from '../src/main/session/plans.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { runStartupOrphanRecovery } from '../src/main/session/startup-orphan-recovery.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { mutateWorkspaceRules } from '../src/main/workspace/workspace-rules-store.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { COLD_START_CLEANROOM_SKILL_BODIES, PRESET_SKILL_BODY_IDS, presetSkillHasBody } from '../src/product/experts/preset-skill-bodies.js'
import {
  F2_PILOT_SKILLS_DIR,
  F2_REPO_ROOT,
  buildRunningMatterState,
  createProtocolStackRig,
  makeIsolatedSageEnv,
  startRealStreamingMockLlmServer,
} from './support/wave-f2-mock-llm-rig.js'

const cleanups: Array<() => void | Promise<void>> = []
const registerCleanup = (fn: () => void | Promise<void>): void => { cleanups.push(fn) }
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
})
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('Wave F2 (ADR-0699) Real node:http Streaming Mock-LLM Protocol-Stack E2E', () => {
  it('Test 1: verifies 94 builtin SKILL.md materialization & clean-room zero-hit, 53-seat SOPs, 已声明≠已加载 on-demand skill body + A07 receipt, and 16b rules + 71 [本次不用] memory strip over real HTTP LLM', async () => {
    const env = makeIsolatedSageEnv('f2-e2e-t1-', registerCleanup)
    const llm = await startRealStreamingMockLlmServer(registerCleanup)
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:t1-sop', 'matter:t1-mem'], registerCleanup })

    expect(PRESET_SKILL_BODY_IDS.size).toBe(94)
    expect(rig.materializeOutcome.discoveredCount).toBe(94)
    expect(rig.materializeOutcome.materializedCount).toBe(94)
    expect(rig.materializeOutcome.rejectedCleanRoomIds).toEqual([])
    expect(presetSkillHasBody('p2s-agentrouter-kg-guided')).toBe(false)
    expect(skillBodyExists(env.paths.harnessHome, 'p2s-agentrouter-kg-guided')).toBe(false)

    const bosRegex = new RegExp(`\\b${['B', 'OS'].join('')}\\b`, 'u')
    const src015Token = ['SRC', '015'].join('-')
    const legacyPortalToken = ['众智', '之门'].join('')
    const realAsinRegex = new RegExp(`\\b${['B', '0'].join('')}[A-Z0-9]{8}\\b`, 'u')
    const usersPathToken = ['', 'Users', ''].join('/')
    const a3Core13Terms = [
      'MCP', 'BVS', 'design_only', 'Playbook', 'Host', 'DSH', 'Harness',
      'Provider', 'generation', 'requestId', 'connectionId', 'data_achieve', 'Apify',
    ]
    expect(D04_05_FORBIDDEN_RULES).toHaveLength(24)
    for (const term of a3Core13Terms) expect(FORBIDDEN_TERMS).toContain(term)

    for (const skillId of PRESET_SKILL_BODY_IDS) {
      const repoSkillFile = join(F2_PILOT_SKILLS_DIR, skillId, 'SKILL.md')
      const materializedFile = join(env.paths.harnessHome, 'skills', skillId, 'SKILL.md')
      expect(existsSync(repoSkillFile)).toBe(true)
      expect(existsSync(materializedFile)).toBe(true)
      const content = readFileSync(materializedFile, 'utf8')
      expect(content).toBe(readFileSync(repoSkillFile, 'utf8'))
      expect(bosRegex.test(content)).toBe(false)
      expect(content.includes(src015Token)).toBe(false)
      expect(content.includes(legacyPortalToken)).toBe(false)
      expect(realAsinRegex.test(content)).toBe(false)
      expect(content.includes(usersPathToken)).toBe(false)
      for (const term of A3_CORE_TERMS) expect(content.includes(term), `A3 ${term} in ${skillId}`).toBe(false)
      if (Object.hasOwn(COLD_START_CLEANROOM_SKILL_BODIES, skillId)) {
        const methodBody = stripSkillFrontmatter(content)
        for (const rule of D04_05_FORBIDDEN_RULES) expect(rule.pattern.test(methodBody), `D04-05 ${rule.id} in ${skillId}`).toBe(false)
      }
    }

    const sellerSkillCopy = collectTerminologySkillCopy(F2_REPO_ROOT)
    expect(sellerSkillCopy.issues).toEqual([])
    expect(sellerSkillCopy.fragments.length).toBeGreaterThanOrEqual(3500)
    for (const frag of sellerSkillCopy.fragments) {
      for (const rule of D04_05_FORBIDDEN_RULES) expect(rule.pattern.test(frag.text)).toBe(false)
      for (const term of FORBIDDEN_TERMS) expect(frag.text.includes(term)).toBe(false)
    }

    expect(ALL_53_SEAT_IDS).toHaveLength(53)
    expect(ALL_53_SEAT_IDS.filter((id) => id.startsWith('MGT-'))).toHaveLength(3)
    expect(ALL_53_SEAT_IDS.filter((id) => id.startsWith('AGT-'))).toHaveLength(50)
    for (const seatId of ALL_53_SEAT_IDS) {
      const slot = SEAT_DUTY_SLOT_CATALOG[seatId]!
      expect(slot.responsibility.length).toBeGreaterThan(4)
      expect(slot.negativeBoundary.length).toBeGreaterThan(4)
      const built = buildBuiltinSeatPromptAssembly(slot)
      expect(built.seatSopLines[0]).toContain(`席位 DutySlot 职责边界与执行 SOP（${seatId}`)
      expect(built.seatSopLines[0]).toContain('INDETERMINATE_MISSING_INPUT')
    }

    // Turn 1: AGT-005 (守衡) without explicit skill selection -> seat SOP + lightweight catalog only (NO SKILL.md method body)
    const turn1 = await rig.postSessionSendHttp({
      matterRef: 'matter:t1-sop',
      clientRequestId: 'cid-t1-turn1-agt005',
      agentPreset: 'agt-005',
      text: '请对德国站 SYN0000101 促销审批依据做独立内控复核',
    })
    expect(turn1.status).toBe(200)
    expect(turn1.body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    expect(llm.requestCount()).toBe(1)

    const userPrompt1 = llm.requests[0]!.messages.find((m) => m.role === 'user')!.content
    expect(llm.requests[0]!.system).toContain('你是「守衡」，岗位是「内控审计与独立复核」')
    expect(userPrompt1).toContain('席位 DutySlot 职责边界与执行 SOP（AGT-005 · 守衡 · 内控审计与独立复核）')
    expect(userPrompt1).toContain('已声明岗位技能目录（仅轻量目录摘要，已声明≠已加载，未注入 SKILL.md 正文）')
    expect(userPrompt1).not.toContain('## 1. 明确输入契约')
    expect(userPrompt1).not.toContain('## 2. 标准三步交付结构')
    expect(rig.commerceToolResultsByMatter.get('matter:t1-sop').some((d) => d.tool === 'sage.skills.load_receipt')).toBe(false)

    const readAfter1 = await rig.sessionChannel.read({ matterRef: 'matter:t1-sop' })
    expect(readAfter1.state).toBe('read')
    expect(readAfter1.reply.text).toContain('SYN0000101')

    // Turn 2: Switch to AGT-008 (拓新) + explicit Composer skill selection (`ecommerce-quarterly-strategy` + `/EUR 含税毛利试算`)
    expect(installSkillFiles(env.paths.harnessHome, 'eur-vat-margin-trial', [{
      path: 'SKILL.md',
      content: '---\nname: "eur-vat-margin-trial"\n---\n## 1. 明确输入契约（Input Contract）\n输入德国站含税售价（EUR）与 19% 增值税率（SYN0000101）。\n## 2. 标准三步交付结构（Standard 3-Step Delivery）\n输出净毛利额与盈亏平衡 ROAS。\n',
    }]).state).toBe('installed')
    writeExtensionsCategoryLayer(env.paths, 'skills', [{ id: 'eur-vat-margin-trial', name: 'EUR 含税毛利试算', version: '1.0.0' }])

    await rig.satellites.inputSelections.read({ matterRef: 'matter:t1-sop' })
    expect(rig.satellites.inputSelections.select({ matterRef: 'matter:t1-sop', kind: 'skill', ref: 'ecommerce-quarterly-strategy' }).state).toBe('selected')

    const turn2 = await rig.postSessionSendHttp({
      matterRef: 'matter:t1-sop',
      clientRequestId: 'cid-t1-turn2-skill-load',
      agentPreset: 'agt-008',
      text: '请结合 /EUR 含税毛利试算 评估 SYN0000101 欧洲新品孵化毛利底线',
    })
    expect(turn2.body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    expect(llm.requestCount()).toBe(2)

    const userPrompt2 = llm.requests[1]!.messages.find((m) => m.role === 'user')!.content
    expect(llm.requests[1]!.system).toContain('你是「拓新」，岗位是「产品组合与新品孵化」')
    expect(userPrompt2).toContain('席位 DutySlot 职责边界与执行 SOP（AGT-008 · 拓新 · 产品组合与新品孵化）')
    expect(userPrompt2).toContain('【已加载技能正文 ecommerce-quarterly-strategy')
    expect(userPrompt2).toContain('【已加载技能正文 eur-vat-margin-trial（EUR 含税毛利试算 · 来源：harness-skills')
    expect(userPrompt2).toContain('## 1. 明确输入契约（Input Contract）')
    expect(userPrompt2).toContain('## 2. 标准三步交付结构（Standard 3-Step Delivery）')

    const turn2Decls = rig.commerceToolResultsByMatter.get('matter:t1-sop')
    const projectedCards = createToolResults({ declarations: () => turn2Decls, artifactRecord: () => undefined }).list()
    expect(projectedCards.state).toBe('read')
    if (projectedCards.state === 'read') {
      expect(projectedCards.results.filter((r) => r.tool === 'sage.skills.load_receipt')).toHaveLength(2)
    }
    const coverageDecl = turn2Decls.find((d) => d.type === 'knowledge-coverage') as {
      readonly coverage: { readonly skills: ReadonlyArray<{ readonly skillId: string; readonly state: string }> }
    } | undefined
    expect(coverageDecl?.coverage.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ skillId: 'ecommerce-quarterly-strategy', state: 'loaded' }),
      expect.objectContaining({ skillId: 'eur-vat-margin-trial', state: 'loaded' }),
    ]))

    // Turn 3 & 4: 16b bound workspace rules + 71 long-term memory (`MEMORY.md` + memory entry) vs `[本次不用]` (`excludeMemoryForTurn: true`)
    const linkStore = createMatterLinkStore({
      linksDir: join(env.root, dirname(DATA_FILES.matterLinksWorkspacePaths)),
      now: () => '2026-12-20T16:31:00.000Z',
      nextId: () => 'lnk-t1',
    })
    linkStore.link({ matterRef: 'matter:t1-mem', workspaceRef: 'ws-de-16b', workspacePath: env.workspaceRoot, actorRef: 'actor:owner' })
    linkStore.setDefault({ matterRef: 'matter:t1-mem', workspaceRef: 'ws-de-16b', actorRef: 'actor:owner' })
    expect(mutateWorkspaceRules(env.root, {
      kind: 'rule-create',
      workspaceRef: 'ws-de-16b',
      title: '欧盟站点增值税与禁限词红线',
      body: '德国站统一按 19% 增值税核算；文案禁止一切绝对化疗效承诺。',
    }).state).toBe('saved')

    writeFileSync(join(env.workspaceRoot, 'MEMORY.md'), '# 长期记忆\n- SYN0000101 海运冬季外箱须加装双层防潮膜（MEMORY_MD_SENTINEL_71）。\n', 'utf8')
    mutateMemoryStore(env.root, { kind: 'settings-update', recallEnabled: true })
    expect(mutateMemoryStore(env.root, {
      kind: 'item-create',
      category: 'lessons',
      content: '德国站 SYN0000101 退货复盘：须核验防潮膜批次封签（RECALLED_MEM_SENTINEL_71）。',
    }).state).toBe('saved')

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t1-mem',
      clientRequestId: 'cid-t1-mem-included',
      agentPreset: 'agt-003',
      text: '请由明镜核对德国站 SYN0000101 退货损耗与增值税口径',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const normalPrompt = llm.requests[2]!.messages.find((m) => m.role === 'user')!.content
    expect(llm.requests[2]!.system).toContain('你是「明镜」，岗位是「经营分析与决策支持」')
    expect(normalPrompt).toContain('德国站统一按 19% 增值税核算')
    expect(normalPrompt).toContain('MEMORY_MD_SENTINEL_71')
    expect(normalPrompt).toContain('RECALLED_MEM_SENTINEL_71')

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t1-mem',
      clientRequestId: 'cid-t1-mem-excluded',
      agentPreset: 'agt-003',
      excludeMemoryForTurn: true,
      text: '请由明镜仅按当轮给定口径重算德国站 SYN0000101 增值税毛利',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const strippedRawReq = llm.requests[3]!.rawBody
    const strippedPrompt = llm.requests[3]!.messages.find((m) => m.role === 'user')!.content
    expect(strippedPrompt).toContain('德国站统一按 19% 增值税核算')
    expect(strippedRawReq).not.toContain('MEMORY_MD_SENTINEL_71')
    expect(strippedRawReq).not.toContain('RECALLED_MEM_SENTINEL_71')
    expect(strippedRawReq).not.toContain('workspace-memory')
    expect(strippedRawReq).not.toContain('<untrusted_reference source=\\"memory\\">')
  })

  it('Test 2: verifies A06 edited plan execution, 3 x 180ms < 360ms true parallel HTTP SSE fan-out + branch-2 cancel/pause isolation, and dynamic expert tools whitelist + C07 audit', async () => {
    const env = makeIsolatedSageEnv('f2-e2e-t2-', registerCleanup)
    const llm = await startRealStreamingMockLlmServer(registerCleanup)

    const createVerifiedMcpKb = (name: string, mcpServerName: string, connectionId: string) => {
      const res = createMcpKnowledgeBase(env.root, {
        name,
        mcpServerName,
        scope: 'user',
        workspaceRefs: [],
        sourceRange: { connectionId, rangeMode: 'entire_connection', containerRefs: [], validationState: 'verified' },
      })
      if (res.state !== 'saved') throw new Error(`kb ${name} failed`)
      return res.baseId
    }
    const marketKbId = createVerifiedMcpKb('欧洲市场调研库', 'kb-market-research', '11111111-1111-4111-8111-111111111111')
    const legalKbId = createVerifiedMcpKb('欧盟法务合规库', 'kb-legal-audit', '22222222-2222-4222-8222-222222222222')
    const ungrantedKbId = createVerifiedMcpKb('组织未授权外部库', 'kb-ungranted-org', '33333333-3333-4333-8333-333333333333')
    expect(setExpertKnowledgeBinding(env.root, { expertId: 'AGT-001', baseId: marketKbId, role: 'primary', enabled: true }).state).toBe('saved')
    expect(setExpertKnowledgeBinding(env.root, { expertId: 'AGT-043', baseId: legalKbId, role: 'primary', enabled: true }).state).toBe('saved')
    expect(setExpertKnowledgeBinding(env.root, { expertId: 'AGT-043', baseId: ungrantedKbId, role: 'secondary', enabled: true }).state).toBe('saved')

    const rig = createProtocolStackRig({
      env,
      llm,
      matterRefs: ['matter:t2-plan', 'matter:t2-fanout', 'matter:t2-switch'],
      registerCleanup,
      organizationCapabilityPolicy: { allowedKnowledgeBaseIds: [marketKbId, legalKbId], allowExternalWrite: false },
    })

    // Part A: Create A06 plan (4 draft steps), edit step 3's constraint, delete 1 step, accept, and assert captured HTTP LLM payload
    let pSeq = 0
    const confirmations = createActionConfirmationStore({ now: () => '2026-12-20T16:35:00.000Z', nextId: () => `cf-${String(++pSeq)}` })
    const plans = createPlans({
      filePath: join(env.root, DATA_FILES.mattersPlans),
      now: () => `2026-12-20T16:35:0${String(++pSeq)}.000Z`,
      nextId: () => `plan-f2-${String(++pSeq)}`,
      premises: () => ({ state: 'read', environmentRef: 'ws-de', environmentPresent: true, reason: null }),
      confirmations: { store: confirmations, facts: () => ({ environmentRef: 'ws-de' }) },
    })

    const draftPlan = plans.create({
      matterRef: 'matter:t2-plan',
      title: 'SYN0000101 德国站投放初稿（OUTDATED_DRAFT_V0_SENTINEL）',
      steps: [
        '核查德国海外仓 SYN0000101 在库可售周转天数',
        '旧版被删步骤：直接全量群发未审促销邮件（DELETED_STEP_SENTINEL）',
        '输出分阶段广告预算与盈亏平衡测算（旧约束：仅看毛销售额 STALE_CONSTRAINT_SENTINEL）',
        '复核欧盟详情页合规宣称边界',
      ],
    })
    if (draftPlan.state !== 'ok') throw new Error('plan create failed')

    expect(plans.update({
      planId: draftPlan.planId,
      title: 'SYN0000101 德国站合规推广定稿计划',
      steps: [
        { title: '核查德国海外仓 SYN0000101 在库可售周转天数', expertId: 'AGT-016', constraint: '可售天数低于 14 天禁止扩投' },
        { title: '复核欧盟详情页合规宣称边界', expertId: 'AGT-044', constraint: '严禁出现未经核验的极限功效词' },
        { title: '输出分阶段广告预算与盈亏平衡测算', expertId: 'AGT-003', constraint: '必须扣除 19% 德国增值税与退货预提后净利率 >= 15%' },
      ],
    }).state).toBe('ok')
    expect(plans.accept({ planId: draftPlan.planId }).state).toBe('ok')

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t2-plan',
      clientRequestId: 'cid-t2-a06-accepted',
      text: '请严格按照已确认的推广计划启动执行并汇总首轮基线',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()

    const planCaptured = llm.requests[llm.requests.length - 1]!
    const planPrompt = planCaptured.messages.find((m) => m.role === 'user')!.content
    expect(planPrompt).toContain('<sage_accepted_plan')
    expect(planPrompt).toContain('SYN0000101 德国站合规推广定稿计划')
    expect(planPrompt).toContain('1. 核查德国海外仓 SYN0000101 在库可售周转天数 [执行席位: AGT-016] [约束条件: 可售天数低于 14 天禁止扩投]')
    expect(planPrompt).toContain('2. 复核欧盟详情页合规宣称边界 [执行席位: AGT-044] [约束条件: 严禁出现未经核验的极限功效词]')
    expect(planPrompt).toContain('3. 输出分阶段广告预算与盈亏平衡测算 [执行席位: AGT-003] [约束条件: 必须扣除 19% 德国增值税与退货预提后净利率 >= 15%]')
    expect(planCaptured.rawBody).not.toContain('DELETED_STEP_SENTINEL')
    expect(planCaptured.rawBody).not.toContain('STALE_CONSTRAINT_SENTINEL')
    expect(planCaptured.rawBody).not.toContain('OUTDATED_DRAFT_V0_SENTINEL')

    // Part B: 3 parallel expert sub-branches hitting real node:http streaming Mock LLM with 180ms SSE delay -> wall-clock < 360ms!
    llm.setStreamDelayMs(180)
    llm.setReplyResolver((req) => {
      const bodyText = req.messages.map((m) => m.content).join('\n')
      if (bodyText.includes('fan-out:AGT-032')) {
        return JSON.stringify({ summary: 'SYN0000101 广告 ROAS 3.9，建议扩量 +25%', recommendation: 'scale_up', proposedBudgetDeltaPct: 25 })
      }
      if (bodyText.includes('fan-out:AGT-016')) {
        return JSON.stringify({ summary: 'SYN0000101 德国仓可售仅 9.5 天，建议收紧投放', recommendation: 'throttle_down', inventoryCoveragePct: 70, dosDays: 9.5, minSafeDosDays: 14 })
      }
      return JSON.stringify({ summary: 'SYN0000101 欧盟合规措辞核查通过', recommendation: 'hold', p0ComplianceVeto: false })
    })

    const countBeforeFanout = llm.requestCount()
    const fanoutStartMs = performance.now()
    const fanoutOutcome = await rig.satellites.expertFanOut.run({
      matterRef: 'matter:t2-fanout',
      workspaceRoot: env.workspaceRoot,
      lanes: [
        { branchId: 'branch-1', seatId: 'AGT-032', objective: '测算 SYN0000101 广告扩量空间', domain: 'ad_growth' },
        { branchId: 'branch-2', seatId: 'AGT-016', objective: '核查 SYN0000101 德国仓库存覆盖', domain: 'supply_inventory' },
        { branchId: 'branch-3', seatId: 'AGT-044', objective: '审查 SYN0000101 欧盟商品合规', domain: 'creative_compliance' },
      ],
    })
    const fanoutWallMs = performance.now() - fanoutStartMs

    expect(fanoutOutcome.ok).toBe(true)
    if (!fanoutOutcome.ok) throw new Error('expected parallel fanout ok')
    expect(llm.requestCount() - countBeforeFanout).toBe(3)
    expect(fanoutWallMs).toBeLessThan(360)
    expect(fanoutOutcome.wallClockMs).toBeLessThan(360)
    expect(fanoutOutcome.report.serialSumMs).toBeGreaterThanOrEqual(500)
    expect(fanoutOutcome.branches.map((b) => b.state)).toEqual(['succeeded', 'succeeded', 'succeeded'])
    expect(fanoutOutcome.overallDecision).toBe('BLOCKED_BY_CONFLICT')

    // Mid-flight single-branch cancellation (`cancelBranch('branch-2')` / `[暂停此分支]`) over real 180ms HTTP SSE streams
    const countBeforeCancelRun = llm.requestCount()
    const cancelStartMs = performance.now()
    const cancelRunPromise = rig.satellites.expertFanOut.run({
      matterRef: 'matter:t2-fanout',
      workspaceRoot: env.workspaceRoot,
      lanes: [
        { branchId: 'branch-1', seatId: 'AGT-032', objective: '二轮扩量测算 SYN0000101', domain: 'ad_growth' },
        { branchId: 'branch-2', seatId: 'AGT-016', objective: '二轮库存盘点 SYN0000101', domain: 'supply_inventory' },
        { branchId: 'branch-3', seatId: 'AGT-044', objective: '二轮合规审查 SYN0000101', domain: 'creative_compliance' },
      ],
    })
    await sleep(55)
    expect(rig.satellites.expertFanOut.cancelBranch('branch-2')).toBe(true)
    const cancelRunOutcome = await cancelRunPromise
    const cancelWallMs = performance.now() - cancelStartMs
    await rig.waitForAllHostTurns()

    expect(cancelRunOutcome.ok).toBe(true)
    if (!cancelRunOutcome.ok) throw new Error('expected isolated cancel fanout ok')
    expect(cancelWallMs).toBeLessThan(360)
    expect(llm.requestCount() - countBeforeCancelRun).toBe(3)
    expect(cancelRunOutcome.branches.find((b) => b.branchId === 'branch-1')?.state).toBe('succeeded')
    expect(cancelRunOutcome.branches.find((b) => b.branchId === 'branch-2')?.state).toBe('cancelled')
    expect(cancelRunOutcome.branches.find((b) => b.branchId === 'branch-3')?.state).toBe('succeeded')
    expect(llm.requests.slice(countBeforeCancelRun).find((r) => r.rawBody.includes('fan-out:AGT-016'))?.aborted).toBe(true)
    console.info(`[Wave-F2-Telemetry] parallel3x180ms=${fanoutWallMs.toFixed(1)}ms serialSum=${String(fanoutOutcome.report.serialSumMs)}ms cancelBranch2Wall=${cancelWallMs.toFixed(1)}ms`)

    // Part C: Switch active expert across turns -> captured Mock LLM `tools` array refreshes dynamically + C07 audit trail
    llm.setStreamDelayMs(10)
    const c07BeforeSwitch = createC07Ledger(c07LedgerPath(env.root)).read().length

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t2-switch',
      clientRequestId: 'cid-t2-sw-1',
      agentPreset: 'agt-001',
      text: '梳理 SYN0000101 季度渠道资源分配',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const sw1Tools = llm.requests[llm.requests.length - 1]!.tools.map((t) => t.name)
    expect(sw1Tools).toEqual(expect.arrayContaining(['read_file', 'write_file', 'edit_file', 'mcp__kb_market_research__kb_search']))
    expect(sw1Tools).not.toContain('bash')
    expect(sw1Tools).not.toContain('mcp__kb_legal_audit__kb_search')
    expect(sw1Tools).not.toContain('mcp__unrelated_erp__delete_order')

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t2-switch',
      clientRequestId: 'cid-t2-sw-2',
      agentPreset: 'agt-043',
      text: '审查 SYN0000101 欧盟知识产权与经销合同风险',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: [legalKbId, ungrantedKbId] },
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const sw2Req = llm.requests[llm.requests.length - 1]!
    const sw2Tools = sw2Req.tools.map((t) => t.name)
    expect(sw2Req.system).toContain('你是「律衡」，岗位是「法务与知识产权」')
    expect(sw2Tools).toEqual(expect.arrayContaining(['read_file', 'mcp__kb_legal_audit__kb_search']))
    expect(sw2Tools).not.toContain('write_file')
    expect(sw2Tools).not.toContain('edit_file')
    expect(sw2Tools).not.toContain('mcp__kb_market_research__kb_search')
    expect(sw2Tools).not.toContain('mcp__kb_ungranted_org__kb_search')
    expect(sw2Tools).not.toContain('mcp__kb_legal_audit__create_audit_ticket')

    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:t2-switch',
      clientRequestId: 'cid-t2-sw-3',
      agentPreset: 'mgt-001',
      text: '基于既有事实给出跨域取舍裁定',
      knowledgeSelection: { mode: 'explicit_none' },
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const sw3Tools = llm.requests[llm.requests.length - 1]!.tools.map((t) => t.name)
    expect(sw3Tools).toContain('read_file')
    expect(sw3Tools).not.toContain('write_file')
    expect(sw3Tools).not.toContain('mcp__kb_legal_audit__kb_search')
    expect(sw3Tools).not.toContain('mcp__sage_knowledge_recall__sage_knowledge_recall')

    const switchAudits = createC07Ledger(c07LedgerPath(env.root)).read().slice(c07BeforeSwitch)
    expect(switchAudits.map((a) => `${a.expertSwitch?.fromExpertId ?? 'NONE'}->${a.expertSwitch?.toExpertId}:${a.expertSwitch?.trigger}`)).toEqual([
      'NONE->AGT-001:initial-bind',
      'AGT-001->AGT-043:lead-switch',
      'AGT-043->MGT-001:lead-switch',
    ])
  })

  it('Test 3: enforces x-sage-client-request-id concurrent & sequential idempotency through POST /.sage/session/send with Mock LLM requestCount === 1', async () => {
    const env = makeIsolatedSageEnv('f2-e2e-t3-', registerCleanup)
    const llm = await startRealStreamingMockLlmServer(registerCleanup)
    llm.setStreamDelayMs(60)
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:t3-dedup'], registerCleanup })

    const [concurrentRes1, concurrentRes2] = await Promise.all([
      rig.postSessionSendHttp({
        matterRef: 'matter:t3-dedup',
        clientRequestId: 'cid-f2-idemp-key-001',
        agentPreset: 'agt-005',
        text: '并发重连测试：核算 SYN0000101 渠道净利',
      }),
      rig.postSessionSendHttp({
        matterRef: 'matter:t3-dedup',
        clientRequestId: 'cid-f2-idemp-key-001',
        agentPreset: 'agt-005',
        text: '并发重连测试：核算 SYN0000101 渠道净利',
      }),
    ])
    await rig.waitForAllHostTurns()

    expect(concurrentRes1.status).toBe(200)
    expect(concurrentRes2.status).toBe(200)
    expect(concurrentRes1.body.state).toBe('accepted')
    expect(concurrentRes2.body).toEqual(concurrentRes1.body)
    expect(llm.requestCount()).toBe(1)

    const sequentialRes = await rig.postSessionSendHttp({
      matterRef: 'matter:t3-dedup',
      clientRequestId: 'cid-f2-idemp-key-001',
      agentPreset: 'agt-005',
      text: '并发重连测试：核算 SYN0000101 渠道净利',
    })
    expect(sequentialRes.status).toBe(200)
    expect(sequentialRes.body).toEqual(concurrentRes1.body)
    expect(llm.requestCount()).toBe(1)

    const reopenedLedger = createSessionSendIdempotencyLedger({
      storageDir: join(env.root, 'sessions'),
      now: () => '2026-12-20T16:40:00.000Z',
    })
    registerCleanup(() => reopenedLedger.close())
    const sequentialAfterReopen = await rig.postSessionSendHttp({
      matterRef: 'matter:t3-dedup',
      clientRequestId: 'cid-f2-idemp-key-001',
      agentPreset: 'agt-005',
      text: '并发重连测试：核算 SYN0000101 渠道净利',
      idempotencyLedger: reopenedLedger,
    })
    await rig.waitForAllHostTurns()
    expect(sequentialAfterReopen.status).toBe(200)
    expect(sequentialAfterReopen.body).toEqual(concurrentRes1.body)
    expect(llm.requestCount()).toBe(1)
  })

  it('Test 4: converges cold-boot orphan read-only turns to interrupted and external dispatches to timeout_unknown (结果待核对) with 0 Mock LLM auto-resends and 0 residual debt markers', async () => {
    const env = makeIsolatedSageEnv('f2-e2e-t4-', registerCleanup)
    const llm = await startRealStreamingMockLlmServer(registerCleanup)

    const eventStore = openBusinessMatterEventStore({
      sagePaths: env.paths,
      maxStreamEvents: 64,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 100,
      clock: () => '2026-12-20T15:50:00.000Z',
    })
    registerCleanup(() => eventStore.close())

    const persistZombie = (cfg: Parameters<typeof buildRunningMatterState>[0]) => {
      const running = buildRunningMatterState(cfg)
      expect(eventStore.append({
        matterId: cfg.matterId,
        expectedVersion: { kind: 'not-exists' },
        appendId: `seed:${cfg.matterId}`,
        events: encodeBusinessMatterEvents(running).map((ev) => ({
          matterId: ev.matterId,
          eventId: ev.eventId,
          eventType: ev.eventType,
          eventSchemaVersion: ev.eventSchemaVersion,
          occurredAt: ev.occurredAt,
          payloadBytes: ev.payloadBytes.slice(),
        })),
      }).kind).toBe('appended')
    }

    persistZombie({
      matterId: 'matter:zombie-readonly',
      attemptId: 'attempt:zombie-ro-1',
      startedAt: '2026-12-20T15:55:00.000Z',
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
      actionScopes: ['session.prompt'],
    })
    persistZombie({
      matterId: 'matter:zombie-external',
      attemptId: 'attempt:zombie-ext-1',
      startedAt: '2026-12-20T15:55:30.000Z',
      actionPolicies: [
        { actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false },
        { actionScope: 'store.inventory.adjust', effectClass: 'external-write', requiresDecision: true },
      ],
      actionScopes: ['store.inventory.adjust'],
    })

    const bindingsFile = join(env.root, DATA_FILES.sessionsBindings)
    mkdirSync(dirname(bindingsFile), { recursive: true, mode: 0o700 })
    writeFileSync(bindingsFile, JSON.stringify({
      'matter:zombie-readonly': 'sess-zombie-ro-1',
      'matter:zombie-external': 'sess-zombie-ext-1',
    }), { mode: 0o600 })

    const receiptsFile = join(env.root, DATA_FILES.extensionsOperationReceipts)
    mkdirSync(dirname(receiptsFile), { recursive: true, mode: 0o700 })
    createOperationReceiptStore({ filePath: receiptsFile, now: () => '2026-12-20T15:56:00.000Z' }).record({
      operationId: 'op-zombie-ext-1',
      targetType: 'mcp',
      targetRef: 'erp-inventory-connector',
      steps: [
        { operationId: 'op-zombie-ext-1', stepKey: 'save_connection', state: 'succeeded', retryableSingleStep: false },
        { operationId: 'op-zombie-ext-1', stepKey: 'verify_auth', state: 'pending', retryableSingleStep: true },
      ],
    })

    const drafts = createDraftStore({
      draftsDir: env.paths.draftsDir,
      now: () => '2026-12-20T15:54:00.000Z',
      nextId: () => 'draft-zombie-1',
      randomKey: () => Buffer.alloc(32, 9),
    })
    const ledger = openLedgerSqliteStore({ sageRoot: env.paths.root })
    registerCleanup(() => ledger.close())
    const attempts = createSessionPromptAttemptStore({ sagePaths: env.paths, clock: () => '2026-12-20T16:00:05.000Z' })
    registerCleanup(() => attempts.close())

    const countRunningMatters = (): number =>
      ['matter:zombie-readonly', 'matter:zombie-external'].filter((id) => {
        const loaded = eventStore.load(id)
        return loaded.kind === 'loaded' && projectBusinessMatter(loaded.matter).activeAttemptId !== undefined
      }).length
    expect(countRunningMatters()).toBe(2)

    let bridgePromptResends = 0
    const recoveryReport = await runStartupOrphanRecovery({
      paths: env.paths,
      attempts,
      ledger,
      drafts,
      signedIn: () => true,
      processStartedAt: '2026-12-20T16:00:00.000Z',
      now: () => '2026-12-20T16:00:05.000Z',
      callBridge: async (endpoint, args) => {
        if (endpoint === 'session/prompt') {
          bridgePromptResends += 1
          await fetch(`${llm.baseUrl}/chat/completions`, { method: 'POST', body: '{}' })
          return { ok: true, result: { accepted: true } }
        }
        if (endpoint === 'session/cancel') return { ok: true, result: { cancelled: true } }
        if (endpoint === 'session/page') {
          const sid = ((args[0] ?? {}) as { readonly sessionId?: string }).sessionId
          if (sid === 'sess-zombie-ro-1') {
            return {
              ok: true,
              result: {
                sessionId: sid,
                hasMore: false,
                records: [
                  { type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } },
                  { type: 'event', event: { seq: 2, type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: '半截只读草稿' }] } } } },
                ],
              },
            }
          }
          if (sid === 'sess-zombie-ext-1') {
            return {
              ok: true,
              result: {
                sessionId: sid,
                hasMore: false,
                records: [
                  { type: 'event', event: { seq: 1, type: 'turn/start', data: { turn: 1 } } },
                  { type: 'event', event: { seq: 2, type: 'tool/call', data: { turn: 1, callId: 'call-ext-1', name: 'connector.adjust_inventory', arguments: { sku: 'SYN0000101' } } } },
                ],
              },
            }
          }
        }
        return { ok: false, code: 'unsupported' }
      },
    })

    expect(countRunningMatters()).toBe(0)
    expect(bridgePromptResends).toBe(0)
    expect(llm.requestCount()).toBe(0)
    expect(recoveryReport.items.find((i) => i.kind === 'matter-attempt' && i.matterRef === 'matter:zombie-readonly')).toMatchObject({
      convergedTo: 'interrupted',
      statusLabel: '已中断',
      dispatchUnknownRecorded: false,
      autoResend: false,
    })
    expect(recoveryReport.items.find((i) => i.kind === 'matter-attempt' && i.matterRef === 'matter:zombie-external')).toMatchObject({
      convergedTo: 'timeout_unknown',
      statusLabel: '结果待核对',
      dispatchUnknownRecorded: true,
      autoResend: false,
    })
    const extLoaded = eventStore.load('matter:zombie-external')
    expect(extLoaded.kind).toBe('loaded')
    if (extLoaded.kind === 'loaded') {
      const extProj = projectBusinessMatter(extLoaded.matter)
      expect(extProj.activeAttemptId).toBeUndefined()
      expect(extProj.attempts[0]?.dispatchUnknown).toBe(true)
      expect(extProj.attempts[0]?.terminationReason).toContain('结果待核对')
    }
    const reloadedReceipts = createOperationReceiptStore({ filePath: receiptsFile, now: () => '2026-12-20T16:00:06.000Z' })
    expect(reloadedReceipts.get('op-zombie-ext-1')?.steps[1]).toMatchObject({
      stepKey: 'verify_auth',
      state: 'unknown_timeout',
      reasonCode: 'timeout_unknown',
      retryableSingleStep: false,
    })

    const debtToken = ['TODO', 'D01'].join('-')
    const scanExt = /\.(?:ts|tsx|js|mjs|cjs|md|json|yml|yaml)$/u
    const trackedPaths = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
      cwd: F2_REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }).split('\n').map((p) => p.trim()).filter((p) => p !== '' && scanExt.test(p))
    const residualHits: string[] = []
    let scannedRepoFiles = 0
    for (const relPath of trackedPaths) {
      const full = join(F2_REPO_ROOT, relPath)
      if (!existsSync(full)) continue
      const st = statSync(full)
      if (st.isFile() && st.size <= 2 * 1024 * 1024) {
        scannedRepoFiles += 1
        if (readFileSync(full, 'utf8').includes(debtToken)) residualHits.push(relPath)
      }
    }
    expect(scannedRepoFiles).toBeGreaterThan(1500)
    expect(residualHits).toEqual([])
  })
})
