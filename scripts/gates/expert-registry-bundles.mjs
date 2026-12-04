// CR-SB-001..005, Track B, C-01..C-04 & G11 (ADR-0431 / ADR-0432 / ADR-0433):
// Sage gate checking expert-registry.json, expert-skill-bundles.ts, 23/23 pilot skills,
// C-01..C-04 pilot runtime configs, G11 NOTICE-paper-to-skills.md, 0.2.x emitter & readonly gate.
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { validateExpertRegistry } from '../experts/build-expert-registry.mjs'
import { nodeCommand } from '../lib/real-node.mjs'
import { checkSkillBundles } from '../experts/build-skill-bundles.mjs'
import { assertExpertProjectionCurrent } from '../experts/renderer-assets.mjs'
import {
  ALLOWED_READONLY_TOOLS,
  FORBIDDEN_READONLY_PLUGIN_IDS,
  SOURCE_DSH_VERSION_021,
  STANDARD_PATCH_021,
  extractStandardPlugins,
  parseDeclaration,
  renderDeclaration,
  renderPluginRows,
} from '../experts/emitter.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

export const PILOT_SKILL_NAMES = Object.freeze([
  'ab-test-setup',
  'conflict-of-interest-check',
  'ecommerce-business-insights',
  'ecommerce-monthly-review',
  'ecommerce-quarterly-strategy',
  'market-scenario-modeler',
  'multichannel-inventory-sync',
  'p2s-agentic-pnl-analyst',
  'p2s-business-scale-kpi-growth-achievement',
  'p2s-compliance-ml-risk-scoring',
  'p2s-contextual-bandits-rec',
  'p2s-cross-platform-user-identity',
  'p2s-decision-audit-trail-ontology',
  'p2s-entity-resolution-kg-dedup',
  'p2s-explainable-review-adjudication',
  'p2s-llm-experiment-hypothesis',
  'p2s-pvm-attribution-window-harmonization',
  'p2s-real-options-product-launch-timing',
  'p2s-sc-whatif-scenario-analysis-engine',
  'p2s-tag-fairness-bias-audit',
  'product-attribute-analyzer',
  'product-launch-planner',
  'terminology-standardizer',
])

export function validatePilotConfigs(pilotConfigDir = join(repoRoot, 'assets/experts/pilot')) {
  const violations = []
  const srPath = join(pilotConfigDir, 'seat-runtime-registry.json')
  const ovPath = join(pilotConfigDir, 'read-only-overlay.json')
  const rpPath = join(pilotConfigDir, 'read-policy-flow-02.json')

  if (!existsSync(srPath)) {
    violations.push(`Missing seat-runtime-registry.json: ${srPath}`)
  } else {
    const sr = JSON.parse(readFileSync(srPath, 'utf8'))
    if (!String(sr?.tier_definitions?.T0 ?? '').includes('deterministic execution mode')) {
      violations.push('C-01: seat-runtime-registry.json T0 definition must state deterministic execution mode and keep 53-seat identity')
    }
    if (!sr.identity_note || !sr.runtime_layer_status) {
      violations.push('C-01: seat-runtime-registry.json missing identity_note or runtime_layer_status')
    }
    const seats = Array.isArray(sr.seats) ? sr.seats : []
    if (seats.length !== 53) {
      violations.push(`C-02: seat-runtime-registry.json must have 53 seats, got ${seats.length}`)
    }
    let unassignedCount = 0
    for (const s of seats) {
      if (!s.runtime_layer || typeof s.runtime_layer !== 'string') {
        violations.push(`C-02: seat ${s.seat_id} missing non-empty runtime_layer`)
      }
      if (s.runtime_layer === 'unassigned') unassignedCount += 1
      if (s.human_owner_ref === null || s.human_owner_ref === undefined || s.human_owner_ref === '') {
        violations.push(`C-02: seat ${s.seat_id} human_owner_ref must not be null/empty`)
      }
    }
    if (unassignedCount !== 46) {
      violations.push(`C-02: expected 46 unassigned seats in seat-runtime-registry.json, got ${unassignedCount}`)
    }
  }

  if (!existsSync(ovPath)) {
    violations.push(`Missing read-only-overlay.json: ${ovPath}`)
  } else {
    const ov = JSON.parse(readFileSync(ovPath, 'utf8'))
    const cov = ov.coverage
    if (
      !cov ||
      cov.agt_presets !== 50 ||
      cov.mgt_rule_packs !== 3 ||
      cov.seat_coverage !== 53 ||
      cov.session_capable !== 50
    ) {
      violations.push('C-03: read-only-overlay.json missing or invalid coverage block (expected 50/3/53/50)')
    }
    const items = ov.per_seat_overrides ?? ov.overrides ?? ov.presets ?? []
    if (items.length !== 50) {
      violations.push(`C-04: read-only-overlay.json expected 50 AGT overrides, got ${items.length}`)
    }
    for (const item of items) {
      if (!/^agt-\d{3}$/.test(String(item.preset_id ?? ''))) {
        violations.push(`C-04: read-only-overlay.json preset_id must be agt-NNN, got ${item.preset_id}`)
      }
    }
  }

  if (!existsSync(rpPath)) {
    violations.push(`Missing read-policy-flow-02.json: ${rpPath}`)
  } else {
    const rp = JSON.parse(readFileSync(rpPath, 'utf8'))
    if (rp.default_decision !== 'deny') {
      violations.push('read-policy-flow-02.json default_decision must be deny')
    }
    const allowTools = rp.tools?.allow ?? []
    if (JSON.stringify([...allowTools].sort()) !== JSON.stringify([...ALLOWED_READONLY_TOOLS].sort())) {
      violations.push('read-policy-flow-02.json tools.allow mismatch')
    }
  }

  return violations
}

export function checkExpertRegistryAndBundles(options = {}) {
  const registryPath = options.registryPath ?? join(repoRoot, 'assets/experts/expert-registry.json')
  const assetsRoot = options.assetsRoot ?? join(repoRoot, 'assets/experts')
  const projectionPath =
    options.projectionPath ?? join(repoRoot, 'apps/sage-shell/src/product/expert-registry.generated.ts')
  const skillMapPath = options.skillMapPath ?? join(repoRoot, 'assets/experts/skill-map.json')
  const roleAssignmentsPath =
    options.roleAssignmentsPath ??
    join(repoRoot, 'assets/experts/role-assignments.json')
  const bundleOutPath =
    options.bundleOutPath ?? join(repoRoot, 'apps/sage-shell/src/product/experts/expert-skill-bundles.ts')
  const titlesOutPath =
    options.titlesOutPath ?? join(repoRoot, 'apps/sage-shell/src/product/experts/skill-display-titles.ts')
  const pilotSkillsDir =
    options.pilotSkillsDir ?? join(repoRoot, 'assets/experts/pilot-skills')
  const pilotConfigDir = options.pilotConfigDir ?? join(repoRoot, 'assets/experts/pilot')
  const noticePath =
    options.noticePath ?? join(repoRoot, 'assets/experts/NOTICE-paper-to-skills.md')
  const overridesPath =
    options.overridesPath ?? join(repoRoot, 'assets/experts/skill-map.overrides.json')

  const violations = []

  if (!existsSync(registryPath)) {
    violations.push(`Missing expert-registry.json: ${registryPath}`)
  } else {
    const registry = JSON.parse(readFileSync(registryPath, 'utf8'))
    const regViolations = validateExpertRegistry(registry, {
      projectionPath,
      roleRecordsPath: options.roleRecordsPath,
      presetGenPath: options.presetGenPath,
      sourceDir: options.sourceDir,
    })
    violations.push(...regViolations)

    if (options.checkProjection !== false) {
      try {
        assertExpertProjectionCurrent(assetsRoot, projectionPath)
      } catch (err) {
        violations.push(err instanceof Error ? err.message : String(err))
      }
    }
  }

  const bundleCheck = checkSkillBundles({
    skillMapPath,
    roleAssignmentsPath,
    bundleOutPath,
    titlesOutPath,
  })
  if (!bundleCheck.passed) {
    violations.push(...bundleCheck.violations)
  }

  // Track B: verify all 23 pilot skills exist in pilot-skills/ with disable-model-invocation: true
  if (options.checkPilotSkills !== false) {
    for (const skillName of PILOT_SKILL_NAMES) {
      const skillFile = join(pilotSkillsDir, skillName, 'SKILL.md')
      if (!existsSync(skillFile)) {
        violations.push(`Missing pilot skill SKILL.md: ${skillFile}`)
        continue
      }
      const text = readFileSync(skillFile, 'utf8')
      if (!/^disable-model-invocation:\s*"?true"?\s*$/m.test(text)) {
        violations.push(`Pilot skill ${skillName} must set disable-model-invocation: true`)
      }
      if (text.includes('references/zh-meta.md')) {
        violations.push(`Pilot skill ${skillName} contains broken reference references/zh-meta.md`)
      }
    }
  }

  // Pilot preconditions C-01..C-04
  if (options.checkPilotConfigs !== false) {
    violations.push(...validatePilotConfigs(pilotConfigDir))
  }

  // G11: NOTICE-paper-to-skills.md check
  if (options.checkNotice !== false) {
    if (!existsSync(noticePath)) {
      violations.push(`G11: Missing NOTICE-paper-to-skills.md at ${noticePath}`)
    } else {
      const noticeText = readFileSync(noticePath, 'utf8')
      if (!noticeText.includes('著作权人') || !noticeText.includes('授权范围') || !noticeText.includes('arXiv')) {
        violations.push('G11: NOTICE-paper-to-skills.md must specify holder, scope, and arXiv/PDF third-party carve-outs')
      }
    }
  }

  // A09: the generated agent-preset rows must equal what their generator produces. A hand edit
  // that changes a persona or a plugin row would otherwise ship a runtime identity nobody reviewed.
  if (options.checkExpertPresets !== false) {
    // ADR-0040: never process.execPath — under pnpm it is the host Electron, and the child then
    // exits 0 with no output, which reads exactly like "the check passed".
    const { command, env } = nodeCommand()
    const presetCheck = spawnSync(command, [join(repoRoot, 'scripts/experts/build-expert-presets.mjs'), '--check'], { encoding: 'utf8', env })
    if (presetCheck.status !== 0) {
      violations.push(`A09 expert presets: ${(presetCheck.stderr ?? '').trim() || 'generator check failed'}`)
    }
  }

  // skill-map.overrides.json _meta.applied_at check
  if (options.checkOverridesMeta !== false && existsSync(overridesPath)) {
    const ov = JSON.parse(readFileSync(overridesPath, 'utf8'))
    if (!ov?._meta?.applied_at) {
      violations.push('skill-map.overrides.json _meta.applied_at must not be null')
    }
  }

  // CR-SB-001 & CR-SB-005: verify 0.2.x declaration emitter and readonly plugin trimming
  if (options.checkEmitter !== false) {
    try {
      if (SOURCE_DSH_VERSION_021 !== '0.2.2-rc.5') {
        violations.push(`Expected SOURCE_DSH_VERSION_021=0.2.2-rc.5, got ${SOURCE_DSH_VERSION_021}`)
      }
      const basePlugins = extractStandardPlugins(STANDARD_PATCH_021)
      const roPlugins = renderPluginRows({
        personaText: 'AGT-001 readonly smoke',
        skills: ['ecommerce-quarterly-strategy', 'market-scenario-modeler'],
        presetId: 'agt-001',
        basePluginsText: basePlugins,
        readonlyMode: true,
      })
      const decl = renderDeclaration({
        presetId: 'agt-001',
        name: '衡远 · 经营目标与资源统筹',
        description: '只读试点声明',
        order: 1101,
        pluginsText: roPlugins,
      })
      const parsed = parseDeclaration(decl, 'agt-001')
      if (parsed.sandboxMode !== 'read-only') {
        violations.push(`Expected readonly declaration sandboxMode=read-only, got ${parsed.sandboxMode}`)
      }
      for (const badId of FORBIDDEN_READONLY_PLUGIN_IDS) {
        if (parsed.pluginIds.includes(badId)) {
          violations.push(`Readonly declaration contains forbidden plugin id: ${badId}`)
        }
      }
    } catch (err) {
      violations.push(`Emitter self-check failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    note:
      violations.length === 0
        ? `expert-registry (53 seats, 12 semantic fields, MGT 12/12 sourceRefs, display_* isolated), expert-skill-bundles (supply∩RA ${bundleCheck.stats?.supplyInRa ?? 0}/${bundleCheck.stats?.supplyTotal ?? 0}, AGT refs ${bundleCheck.stats?.totalAgtSkillRefs ?? 0}, MGT refs ${bundleCheck.stats?.totalMgtSkillRefs ?? 0}), 23/23 pilot skills, C-01..C-04 pilot configs, G11 NOTICE, 0.2.x emitter & readonly gate verified`
        : `expert-registry / skill-bundles check failed (${violations.length} violations)`,
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const res = checkExpertRegistryAndBundles()
  if (!res.passed) {
    for (const v of res.violations) process.stderr.write(`✗ ${v}\n`)
    process.exit(1)
  }
  process.stdout.write(`✓ ${res.note}\n`)
}
