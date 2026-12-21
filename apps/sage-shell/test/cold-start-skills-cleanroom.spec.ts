import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { DETERMINISTIC_CALCULATOR_KINDS } from '../src/domain/deterministic-calculators.js'
import { STORE_WORKFLOW_ADMISSIONS } from '../src/product/app/desktop/extensions/store-workflow-catalog.js'
import { canonicalStoreWorkflowSlug } from '../src/product/app/desktop/extensions/store-run-contract.js'
import { EXPERT_PRESET_BUNDLES, SKILL_SOP_BRIEFS } from '../src/product/experts/expert-skill-bundles.js'
import {
  BASELINE_PILOT_SKILL_BODY_IDS,
  COLD_START_CLEANROOM_SKILL_BODIES,
  PRESET_SKILL_BODY_IDS,
  presetSkillHasBody,
} from '../src/product/experts/preset-skill-bodies.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '../../..')
const PILOT_SKILLS_DIR = join(REPO_ROOT, 'assets/experts/pilot-skills')
const CONTRACTS_DIR =
  process.env.SAGE_CONTRACTS_DIR ?? resolve(HERE, '../../../../Sage-Native-soul/docs/contracts')
const SEAT_BINDINGS_PATH = join(CONTRACTS_DIR, 'bindings/seat-bindings.v1.json')
const CAPABILITY_BINDING_PATH = join(CONTRACTS_DIR, 'bindings/capability-binding.v1.json')
const REQUIRE_CONTRACTS = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (REQUIRE_CONTRACTS && (!existsSync(SEAT_BINDINGS_PATH) || !existsSync(CAPABILITY_BINDING_PATH))) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing bindings at ${CONTRACTS_DIR}`)
}

const CONSTITUTIONAL_COLD_START_REQUIRED_SEATS: Readonly<Record<string, readonly string[]>> = {
  'BUNDLE-COLD-01': ['AGT-021', 'AGT-023', 'AGT-026', 'AGT-016', 'AGT-005'],
  'BUNDLE-COLD-02': ['AGT-006', 'AGT-007', 'AGT-008', 'AGT-009', 'AGT-005'],
  'BUNDLE-COLD-03': ['AGT-024', 'AGT-028', 'AGT-019', 'AGT-027', 'AGT-044', 'AGT-005'],
}

describe('W2-2a [5, 5, 6] cold-start core seats M2 clean-room SKILL.md closure', () => {
  it('aligns [5, 5, 6] required seats with upstream seat-bindings.v1.json and achieves 100% (84/84) SKILL.md body completeness', () => {
    if (existsSync(SEAT_BINDINGS_PATH)) {
      const upstream = JSON.parse(readFileSync(SEAT_BINDINGS_PATH, 'utf8')) as {
        readonly cold_start_bundles: ReadonlyArray<{
          readonly bundle_id: string
          readonly required_seat_ids: readonly string[]
        }>
      }
      for (const [bundleId, expectedSeats] of Object.entries(CONSTITUTIONAL_COLD_START_REQUIRED_SEATS)) {
        const match = upstream.cold_start_bundles.find((b) => b.bundle_id === bundleId)
        expect(match?.required_seat_ids).toEqual(expectedSeats)
      }
    }

    const uniqueSeats = new Set<string>()
    const uniqueCoreSkills = new Set<string>()

    for (const seats of Object.values(CONSTITUTIONAL_COLD_START_REQUIRED_SEATS)) {
      for (const seatId of seats) {
        uniqueSeats.add(seatId)
        const bundle = EXPERT_PRESET_BUNDLES[seatId]
        expect(bundle, `missing preset bundle for ${seatId}`).toBeDefined()
        expect(bundle!.coreSkills.length).toBeGreaterThan(0)
        for (const skillId of bundle!.coreSkills) {
          uniqueCoreSkills.add(skillId)
          expect(presetSkillHasBody(skillId), `${seatId} skill ${skillId} missing in PRESET_SKILL_BODY_IDS`).toBe(true)
          expect(
            existsSync(join(PILOT_SKILLS_DIR, skillId, 'SKILL.md')),
            `${seatId} skill ${skillId} missing on-disk SKILL.md`,
          ).toBe(true)
        }
      }
    }

    expect(uniqueSeats.size).toBe(14)
    expect(uniqueCoreSkills.size).toBe(84)
    expect(BASELINE_PILOT_SKILL_BODY_IDS).toHaveLength(23)
    expect(Object.keys(COLD_START_CLEANROOM_SKILL_BODIES)).toHaveLength(71)
    expect(PRESET_SKILL_BODY_IDS.size).toBe(94)
    // Non-cold-start declaration-only skills remain honestly unmarked
    expect(presetSkillHasBody('p2s-agentrouter-kg-guided')).toBe(false)
  })

  it('enforces M2_SYNTHETIC_VERIFIED ceiling, 5-part clean-room structure, honest abstention, and deterministic calculator bindings across all 71 new SKILL.md bodies', () => {
    const allowedCalcSet = new Set<string>(DETERMINISTIC_CALCULATOR_KINDS)

    for (const [skillId, descriptor] of Object.entries(COLD_START_CLEANROOM_SKILL_BODIES)) {
      const mdPath = join(PILOT_SKILLS_DIR, skillId, 'SKILL.md')
      const content = readFileSync(mdPath, 'utf8')
      const lineCount = content.split('\n').length
      expect(lineCount, `${skillId} SKILL.md exceeds single-file line discipline`).toBeLessThanOrEqual(150)

      // Frontmatter & D-64 / E91 governance invariants
      expect(content).toContain(`name: "${skillId}"`)
      expect(content).toContain('engine_interface_version: "skill-cv-v1"')
      expect(content).toContain('dimensions: ["brand", "market", "channel", "product", "period", "campaign"]')
      expect(content).toContain('permission_ceiling: "read_only"')
      expect(content).toContain('evidence_ceiling: "M2_SYNTHETIC_VERIFIED"')
      expect(content).toContain('llm_freehand_arithmetic_allowed: false')
      expect(content).toContain('disable-model-invocation: "true"')

      // Mandatory 5 structural sections
      expect(content).toContain('## 1. 明确输入契约（Input Contract）')
      expect(content).toContain('## 2. 标准三步交付结构（Standard 3-Step Delivery）')
      expect(content).toContain('## 3. 不能做什么（负向边界 / Negative Boundaries）')
      expect(content).toContain('## 4. 缺依据时的诚实弃权条款（Honest Abstention）')
      expect(content).toContain('## 5. 确定性核算器强制工具绑定（严禁 LLM 心算）')

      // Honest abstention & deterministic calculator binding
      expect(content).toContain('INDETERMINATE_MISSING_INPUT')
      expect(content).toContain('missing_inputs[]')
      expect(descriptor.requiredCalculators.length).toBeGreaterThan(0)
      for (const calcKind of descriptor.requiredCalculators) {
        expect(allowedCalcSet.has(calcKind)).toBe(true)
        expect(content).toContain(`mcp__sage-commerce-operators__${calcKind}`)
      }

      // D-63 / D-78 / D04-05 clean-room zero-hit assertions
      expect(content).not.toMatch(/\bBOS\b/)
      expect(content).not.toMatch(/\bSRC-015\b/)
      expect(content).not.toMatch(/众智之门/)
      expect(content).not.toMatch(/\bB0[A-Z0-9]{8}\b/)
    }
  })

  it('enforces D-78 zero hits for BOS, SRC-015, and real B0[A-Z0-9]{8} ASIN across all sage-shell sources and shipped pilot-skills', () => {
    const roots = [join(REPO_ROOT, 'apps/sage-shell/src'), PILOT_SKILLS_DIR]
    const scannedFiles: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
        } else if (/\.(?:ts|tsx|js|mjs|md|json)$/u.test(entry.name)) {
          scannedFiles.push(full)
        }
      }
    }
    for (const root of roots) walk(root)

    expect(scannedFiles.length).toBeGreaterThanOrEqual(900)
    const bosViolations: string[] = []
    const src015Violations: string[] = []
    const asinViolations: string[] = []

    for (const file of scannedFiles) {
      const text = readFileSync(file, 'utf8')
      if (/\bBOS\b/u.test(text)) bosViolations.push(file)
      if (/SRC-015/u.test(text)) src015Violations.push(file)
      if (/\bB0[A-Z0-9]{8}\b/u.test(text)) asinViolations.push(file)
    }

    expect(bosViolations).toEqual([])
    expect(src015Violations).toEqual([])
    expect(asinViolations).toEqual([])
  })

  it('aligns store-workflow-catalog leadExpertIds with Soul capability-binding.v1.json and eliminates all dangling skillIds (W0-06)', () => {
    for (const spec of STORE_WORKFLOW_ADMISSIONS) {
      expect(spec.skillIds.length, `${spec.slug} must declare at least one skillId`).toBeGreaterThan(0)
      for (const skillId of spec.skillIds) {
        expect(
          Object.hasOwn(SKILL_SOP_BRIEFS, skillId),
          `dangling workflow skillId "${skillId}" in ${spec.slug}`,
        ).toBe(true)
      }
    }

    if (existsSync(CAPABILITY_BINDING_PATH)) {
      const bindingDoc = JSON.parse(readFileSync(CAPABILITY_BINDING_PATH, 'utf8')) as {
        readonly entries: ReadonlyArray<{
          readonly asset_type: string
          readonly asset_slug: string
          readonly seat_ids: readonly string[]
        }>
      }
      const admissionByCanonical = new Map(
        STORE_WORKFLOW_ADMISSIONS.map((spec) => [canonicalStoreWorkflowSlug(spec.slug), spec]),
      )
      for (const entry of bindingDoc.entries) {
        if (entry.asset_type !== 'workflow') continue
        const spec = admissionByCanonical.get(entry.asset_slug)
        expect(spec, `missing Store workflow admission for Soul-bound ${entry.asset_slug}`).toBeDefined()
        expect(
          entry.seat_ids.includes(spec!.leadExpertId),
          `${entry.asset_slug} leadExpertId=${spec!.leadExpertId} must match Soul seat_ids=${JSON.stringify(entry.seat_ids)}`,
        ).toBe(true)
      }
    }
  })
})
