import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'

import { materializeBuiltinPilotSkills } from '../src/host/builtin-skills-materializer.js'
import {
  armSingleTurnMemorySkip,
  buildCommercePromptEnrichment,
  resolveEffectiveContext,
  type CommercePromptEnrichmentOptions,
} from '../src/main/commerce/commerce-session-bridge.js'
import { ALL_53_SEAT_IDS, SEAT_DUTY_SLOT_CATALOG } from '../src/main/commerce/expert-sop-skill-loader.js'
import { installSkillFiles, skillBodyExists } from '../src/main/extensions/skill-install.js'
import { appendKnowledgeEntry, createKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import { mutateMemoryStore } from '../src/main/memory/memory-store.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { mutateWorkspaceRules } from '../src/main/workspace/workspace-rules-store.js'
import { KnowledgeCoverageSection } from '../src/product/app/desktop/session/KnowledgeCoverageSection.js'
import { SKILL_SOP_BRIEFS } from '../src/product/experts/expert-skill-bundles.js'
import { COLD_START_CLEANROOM_SKILL_BODIES, PRESET_SKILL_BODY_IDS, presetSkillHasBody } from '../src/product/experts/preset-skill-bodies.js'
import { SKILL_SUMMARIES_PART_C } from '../src/product/experts/skill-sop-catalog-c.js'
import { ensureSageDirectoriesSync, resolveSagePaths, type SagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeIsolatedPaths(prefix: string): { readonly base: string; readonly paths: SagePaths; readonly workspaceDir: string } {
  const base = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(base)
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
  ensureSageDirectoriesSync(paths)
  const workspaceDir = join(base, 'workspace-syn')
  mkdirSync(workspaceDir, { recursive: true })
  return { base, paths, workspaceDir }
}

function pathsStub(): SagePaths {
  const dir = mkdtempSync(join(tmpdir(), 'sage-f2-seat-'))
  tempDirs.push(dir)
  return { root: dir, harnessHome: join(dir, 'harness') } as SagePaths
}

describe('TKT-F2-01 (ADR-0699): 94 builtin SKILL.md materialization, on-demand loading, 53-seat SOPs & memory strip', () => {
  it('idempotently materializes all 94 clean-room SKILL.md into $SAGE_ROOT/harness/skills/ without clobbering user custom skills', () => {
    const { base, paths } = makeIsolatedPaths('sage-f2-mat-')

    // Pre-seed a user-created custom skill AND a user-authored override of a builtin skill ID (without builtin marker)
    const userCustomOutcome = installSkillFiles(paths.harnessHome, 'custom-seller-sop', [
      { path: 'SKILL.md', content: '# Custom Seller SOP\n## 1. Custom Workflow\nUse SYN0000101 synthetic baseline.\n' },
    ])
    expect(userCustomOutcome.state).toBe('installed')
    const userOverrideContent = '# User Customized AB Test Setup\n## 1. User Custom Method\nKeep user override intact.\n'
    expect(installSkillFiles(paths.harnessHome, 'ab-test-setup', [{ path: 'SKILL.md', content: userOverrideContent }]).state).toBe('installed')

    const first = materializeBuiltinPilotSkills({ harnessHome: paths.harnessHome })
    expect(first.discoveredCount).toBe(94)
    expect(first.rejectedCleanRoomIds).toEqual([])
    expect(first.skippedUserCustomIds).toEqual(['ab-test-setup'])
    expect(first.materializedCount).toBe(93)
    expect(first.unchangedCount).toBe(0)

    for (const skillId of PRESET_SKILL_BODY_IDS) {
      expect(skillBodyExists(paths.harnessHome, skillId), `expected materialized SKILL.md for ${skillId}`).toBe(true)
    }
    // Declaration-only disabled demo skill remains absent on disk
    expect(presetSkillHasBody('p2s-agentrouter-kg-guided')).toBe(false)
    expect(skillBodyExists(paths.harnessHome, 'p2s-agentrouter-kg-guided')).toBe(false)
    // User custom skill & user override preserved byte-for-byte
    expect(readFileSync(join(paths.harnessHome, 'skills', 'custom-seller-sop', 'SKILL.md'), 'utf8')).toContain('SYN0000101')
    expect(readFileSync(join(paths.harnessHome, 'skills', 'ab-test-setup', 'SKILL.md'), 'utf8')).toBe(userOverrideContent)

    // Second run is 100% byte-idempotent (0 writes)
    const second = materializeBuiltinPilotSkills({ harnessHome: paths.harnessHome })
    expect(second.materializedCount).toBe(0)
    expect(second.updatedCount).toBe(0)
    expect(second.unchangedCount).toBe(93)
    expect(second.skippedUserCustomIds).toEqual(['ab-test-setup'])

    // Packaged JSON catalog path mode also enforces clean-room guard
    const taintedToken = ['SRC', '015'].join('-')
    const packagedJson = join(base, 'builtin-pilot-skills.json')
    writeFileSync(packagedJson, JSON.stringify({
      schemaVersion: 'sage.builtin-pilot-skills.v1',
      skills: {
        'clean-packaged-skill': '---\nname: "clean-packaged-skill"\n---\n## 1. Clean Method\nSynthetic SKU SYN0000101.\n',
        'tainted-skill': `---\nname: "tainted-skill"\n---\nForbidden ${taintedToken} token.\n`,
      },
    }))
    const packagedTargetHome = join(base, 'packaged-harness')
    const packagedRun = materializeBuiltinPilotSkills({
      harnessHome: packagedTargetHome,
      packagedCatalogPath: packagedJson,
    })
    expect(packagedRun.sourceKind).toBe('packaged-json')
    expect(packagedRun.materializedCount).toBe(1)
    expect(packagedRun.rejectedCleanRoomIds).toEqual(['tainted-skill'])
    expect(skillBodyExists(packagedTargetHome, 'clean-packaged-skill')).toBe(true)
    expect(skillBodyExists(packagedTargetHome, 'tainted-skill')).toBe(false)
  })

  it('enforces 已声明/已选择 ≠ 已加载, loads real SKILL.md body on explicit invocation with A07 receipt, and eliminates legacy misleading not-loaded copy', () => {
    const { paths } = makeIsolatedPaths('sage-f2-ondemand-')
    const retiredCopy = ['本版本', '不装载'].join('')
    materializeBuiltinPilotSkills({ harnessHome: paths.harnessHome })

    // 1. Seat active WITHOUT explicit skill selection -> ONLY lightweight catalog summary, ZERO full SKILL.md body, ZERO loaded receipts
    const declaredOnly = buildCommercePromptEnrichment(paths, '请评估SYN0000101本季度毛利与渠道扩张优先级', {
      deferPersist: true,
      activePresetId: 'agt-001',
    })
    expect(declaredOnly.enrichedText).toContain('已声明岗位技能目录（仅轻量目录摘要，已声明≠已加载，未注入 SKILL.md 正文）')
    expect(declaredOnly.enrichedText).toContain('ecommerce-quarterly-strategy')
    expect(declaredOnly.enrichedText).not.toContain('## 1. 明确输入契约')
    expect(declaredOnly.enrichedText).not.toContain('## 2. 标准三步交付结构')
    expect(declaredOnly.declarations.some((d) => d.tool === 'sage.skills.load_receipt')).toBe(false)

    // 2. Explicit skill selection via [/skill:<id>] (cold-start 5-part cleanroom) and selectedSkillIds (baseline p2s-*) -> reads real SKILL.md bodies from $SAGE_ROOT/harness/skills/ & emits A07 receipt
    const sampleColdStartSkillId = Object.keys(COLD_START_CLEANROOM_SKILL_BODIES)[0]!
    const options: CommercePromptEnrichmentOptions = {
      deferPersist: true,
      activePresetId: 'agt-001',
      selectedSkillIds: ['p2s-agentic-pnl-analyst'],
    }
    const explicitlyLoaded = buildCommercePromptEnrichment(
      paths,
      `[/skill:${sampleColdStartSkillId}] 请核算SYN0000101渠道损益与季度战略资源取舍`,
      options,
    )
    expect(explicitlyLoaded.enrichedText).toContain(`【已加载技能正文 ${sampleColdStartSkillId}`)
    expect(explicitlyLoaded.enrichedText).toContain('来源：harness-skills')
    expect(explicitlyLoaded.enrichedText).toContain('## 1. 明确输入契约（Input Contract）')
    expect(explicitlyLoaded.enrichedText).toContain('## 5. 确定性核算器强制工具绑定（严禁 LLM 心算）')
    expect(explicitlyLoaded.enrichedText).toContain('【已加载技能正文 p2s-agentic-pnl-analyst')
    expect(explicitlyLoaded.enrichedText).toContain('## 输入 / 输出契约')
    expect(explicitlyLoaded.enrichedText).not.toContain(retiredCopy)

    const coverageDecl = explicitlyLoaded.declarations.find((d) => d.type === 'knowledge-coverage') as {
      readonly coverage: Parameters<typeof KnowledgeCoverageSection>[0]['coverage']
    } | undefined
    expect(coverageDecl).toBeDefined()
    expect(coverageDecl!.coverage.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ skillId: sampleColdStartSkillId, state: 'loaded' }),
      expect.objectContaining({ skillId: 'p2s-agentic-pnl-analyst', state: 'loaded' }),
    ]))

    // Verify trajectory receipt projects cleanly via createToolResults (state: 'read', kind: 'key-values', zero fallback) and A07 UI renders 技能实际加载
    const projected = createToolResults({
      declarations: () => explicitlyLoaded.declarations,
      artifactRecord: () => undefined,
    }).list()
    expect(projected.state).toBe('read')
    if (projected.state !== 'read') throw new Error('expected read tool results')
    const receiptCards = projected.results.filter((r) => r.tool === 'sage.skills.load_receipt')
    expect(receiptCards).toHaveLength(2)
    for (const card of receiptCards) {
      expect(card.state).toBe('read')
      if (card.state === 'read') {
        expect(card.fields[0]?.kind).toBe('key-values')
      }
    }

    const markup = renderToStaticMarkup(createElement(KnowledgeCoverageSection, { coverage: coverageDecl!.coverage }))
    expect(markup).toContain('技能实际加载：')
    expect(markup).toContain('已加载')

    // 3. Declaration-only skill without SKILL.md -> honest "仅声明未提供正文", state: 'unknown', zero misleading retired copy
    const declOnlySkill = resolveEffectiveContext(paths, '[/skill:p2s-agentrouter-kg-guided] [/skill:nonexistent-custom-decl] 测试声明边界', {
      deferPersist: true,
    })
    expect(declOnlySkill.enrichedText).toContain('仅声明未提供正文技能 p2s-agentrouter-kg-guided')
    expect(declOnlySkill.enrichedText).toContain('仅声明未提供正文技能 nonexistent-custom-decl')
    expect(declOnlySkill.enrichedText).not.toContain(retiredCopy)
    const declCov = declOnlySkill.declarations.find((d) => d.type === 'knowledge-coverage') as {
      readonly coverage: { readonly skills: readonly { readonly skillId: string; readonly state: string }[] }
    }
    expect(declCov.coverage.skills.every((s) => s.state === 'unknown')).toBe(true)
  })

  it('merges all 71 cold-start & PART_C skills into SKILL_SOP_BRIEFS and injects DutySlot boundaries & SOPs for all 53 seats', () => {
    for (const coldSkillId of Object.keys(COLD_START_CLEANROOM_SKILL_BODIES)) {
      expect(SKILL_SOP_BRIEFS[coldSkillId], `missing cold-start skill ${coldSkillId} in SKILL_SOP_BRIEFS`).toBeDefined()
      expect(SKILL_SOP_BRIEFS[coldSkillId]!.sop.length).toBeGreaterThan(20)
    }
    for (const partCSkillId of Object.keys(SKILL_SUMMARIES_PART_C)) {
      expect(SKILL_SOP_BRIEFS[partCSkillId], `missing PART_C skill ${partCSkillId} in SKILL_SOP_BRIEFS`).toBeDefined()
    }

    expect(ALL_53_SEAT_IDS).toHaveLength(53)
    expect(ALL_53_SEAT_IDS.filter((id) => id.startsWith('MGT-'))).toHaveLength(3)
    expect(ALL_53_SEAT_IDS.filter((id) => id.startsWith('AGT-'))).toHaveLength(50)

    for (const seatId of ALL_53_SEAT_IDS) {
      const contract = SEAT_DUTY_SLOT_CATALOG[seatId]!
      const enriched = resolveEffectiveContext(pathsStub(), '请针对SYN0000101输出当前岗位判断', {
        deferPersist: true,
        activePresetId: contract.presetId,
      })
      expect(enriched.sources).toContain(`expert:${contract.presetId}`)
      expect(enriched.sources).toContain(`seat-sop:${contract.presetId}`)
      expect(enriched.enrichedText).toContain(`席位 DutySlot 职责边界与执行 SOP（${seatId} · ${contract.alias}`)
      expect(enriched.enrichedText).toContain(`岗位职责边界：${contract.responsibility}`)
      expect(enriched.enrichedText).toContain(`负向边界（不能做什么）：${contract.negativeBoundary}`)
      expect(enriched.enrichedText).toContain('INDETERMINATE_MISSING_INPUT')
    }
  })

  it('injects 16b bound workspace rules, 71 MEMORY.md & recalled memories, acceptedPlanContext, and physically strips 100% of memories on [本次不用]', () => {
    const { paths, workspaceDir } = makeIsolatedPaths('sage-f2-mem-')

    // Bind matter-syn-1 to workspace ws-eu-16b
    const linksStore = createMatterLinkStore({
      linksDir: join(paths.root, 'matter-links'),
      now: () => '2026-12-20T12:00:00.000Z',
      nextId: () => 'lnk-1',
    })
    linksStore.link({ matterRef: 'matter-syn-1', workspaceRef: 'ws-eu-16b', workspacePath: workspaceDir, actorRef: 'user:1' })
    linksStore.setDefault({ matterRef: 'matter-syn-1', workspaceRef: 'ws-eu-16b', actorRef: 'user:1' })

    // 16b bound workspace rules (default settlement tax rate + forbidden words baseline)
    expect(mutateWorkspaceRules(paths.root, {
      kind: 'rule-create',
      workspaceRef: 'ws-eu-16b',
      title: '默认结算税率与违禁词基线',
      body: '德国站默认结算增值税率 19%；商品文案严禁出现医疗治愈承诺与绝对化修饰语。',
    }).state).toBe('saved')
    // Another workspace's rule must NOT leak into ws-eu-16b
    expect(mutateWorkspaceRules(paths.root, {
      kind: 'rule-create',
      workspaceRef: 'ws-jp-other',
      title: '日本站专属消费税规则',
      body: '日本站默认消费税 10%（不应泄漏至德国工作区）。',
    }).state).toBe('saved')

    // 71 workspace MEMORY.md + Top-5 recalled personal memories + local citable KB
    writeFileSync(join(workspaceDir, 'MEMORY.md'), '# 长期记忆\n- 历史退货教训：SYN0000101 冬季包装须加防潮内衬。\n', 'utf8')
    const memSaved = mutateMemoryStore(paths.root, {
      kind: 'item-create',
      category: 'lessons',
      content: '德国站SYN0000101退货复盘：优先核查防潮内衬批次号并保留质检照片。',
    })
    expect(memSaved.state).toBe('saved')
    const kb = createKnowledgeBase(paths.root, { kind: 'base-create', name: '欧盟税务合规库', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')
    appendKnowledgeEntry(paths.root, {
      baseId: kb.baseId,
      title: '德国站包装法条款',
      content: 'SYN0000101 德国站退货与包装回收须登记 LUCID 编号。',
    })

    // A. Normal turn -> 16b rule + MEMORY.md + recalled MEM-* + acceptedPlanContext all injected, zero cross-workspace rule leak
    const withMemory = buildCommercePromptEnrichment(paths, '请核查德国站SYN0000101退货包装与结算税率', {
      deferPersist: true,
      matterRef: 'matter-syn-1',
      workspaceRoot: workspaceDir,
      acceptedPlanContext: '1. 核查德国站增值税率（约束：采用工作区基线）\n2. 输出合规退货指引（负责席位：安界）',
    })
    expect(withMemory.enrichedText).toContain('默认结算税率与违禁词基线')
    expect(withMemory.enrichedText).toContain('德国站默认结算增值税率 19%')
    expect(withMemory.enrichedText).not.toContain('日本站专属消费税规则')
    expect(withMemory.enrichedText).toContain('【已确认执行计划 A06：')
    expect(withMemory.enrichedText).toContain('负责席位：安界')
    expect(withMemory.enrichedText).toContain('【工作区 MEMORY.md 长期记忆】')
    expect(withMemory.enrichedText).toContain('冬季包装须加防潮内衬')
    expect(withMemory.enrichedText).toContain('优先核查防潮内衬批次号')
    expect(withMemory.sources).toContain('workspace:MEMORY.md')
    expect(withMemory.sources).toContain('plan:accepted')
    expect(withMemory.sources.some((s) => s.startsWith('memory:MEM-'))).toBe(true)

    // B. Single-turn [本次不用] via excludeMemoryForTurn: true -> 100% physical strip of MEMORY.md & recalled MEM-*, while 16b rules & KB stay!
    const strippedViaOption = buildCommercePromptEnrichment(paths, '请核查德国站SYN0000101退货包装与结算税率', {
      deferPersist: true,
      matterRef: 'matter-syn-1',
      workspaceRoot: workspaceDir,
      excludeMemoryForTurn: true,
    })
    expect(strippedViaOption.enrichedText).not.toContain('MEMORY.md')
    expect(strippedViaOption.enrichedText).not.toContain('冬季包装须加防潮内衬')
    expect(strippedViaOption.enrichedText).not.toContain('优先核查防潮内衬批次号')
    expect(strippedViaOption.enrichedText).not.toContain('<untrusted_reference source="memory">')
    expect(strippedViaOption.enrichedText).not.toContain('<untrusted_reference source="workspace-memory">')
    expect(strippedViaOption.sources).not.toContain('workspace:MEMORY.md')
    expect(strippedViaOption.sources.some((s) => s.startsWith('memory:'))).toBe(false)
    // 16b rules & citable KB RAG remain active
    expect(strippedViaOption.enrichedText).toContain('德国站默认结算增值税率 19%')
    expect(strippedViaOption.enrichedText).toContain('LUCID 编号')

    // C. Single-turn [本次不用] via inline marker [memory:skip-turn] AND armed matter state -> physically strips memory & marker, next turn restores memory
    const strippedViaMarker = buildCommercePromptEnrichment(paths, '[memory:skip-turn] 请核查德国站SYN0000101退货包装', {
      deferPersist: true,
      matterRef: 'matter-syn-1',
      workspaceRoot: workspaceDir,
    })
    expect(strippedViaMarker.enrichedText).not.toContain('[memory:skip-turn]')
    expect(strippedViaMarker.enrichedText).not.toContain('冬季包装须加防潮内衬')
    expect(strippedViaMarker.enrichedText).not.toContain('优先核查防潮内衬批次号')

    armSingleTurnMemorySkip('matter-syn-1')
    const strippedViaArmed = buildCommercePromptEnrichment(paths, '请核查德国站SYN0000101退货包装', {
      deferPersist: true,
      matterRef: 'matter-syn-1',
      workspaceRoot: workspaceDir,
    })
    expect(strippedViaArmed.enrichedText).not.toContain('冬季包装须加防潮内衬')
    expect(strippedViaArmed.enrichedText).not.toContain('优先核查防潮内衬批次号')

    // Next turn after single-turn skip restores long-term memory recall cleanly
    const restoredNextTurn = buildCommercePromptEnrichment(paths, '请核查德国站SYN0000101退货包装', {
      deferPersist: true,
      matterRef: 'matter-syn-1',
      workspaceRoot: workspaceDir,
    })
    expect(restoredNextTurn.enrichedText).toContain('冬季包装须加防潮内衬')
    expect(restoredNextTurn.enrichedText).toContain('优先核查防潮内衬批次号')
  })
})
