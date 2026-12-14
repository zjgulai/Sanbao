/** ADR-0448 D6 / Q4-A: the 扩展 → 技能 catalogue is derived from the expert skill bundles — the one
 *  renderer-side home of "which skill belongs to which expert" — never from a hard-coded sample.
 *  Grouping key is the expert's business group (8 groups, 100% coverage); 「用于 N 位专家」 is counted
 *  here, not stored. MGT seats carry no runtime skills (Q7-A) and are excluded by construction. */
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES, SKILL_DISPLAY_TITLES, SKILL_SOP_BRIEFS } from '../../../experts/expert-skill-bundles.js'
import { presetSkillHasBody } from '../../../experts/preset-skill-bodies.js'
import { SKILL_SUMMARIES_PART_C } from '../../../experts/skill-sop-catalog-c.js'

export interface PresetSkill {
  readonly id: string
  /** Chinese title: SOP brief first (curated copy), then the authored display title,
   *  otherwise the id itself (never invented). */
  readonly title: string
  readonly summary: string | null
  readonly hasSop: boolean
  /** EVO-R049: real source, never confused with purpose. The preset catalogue ships with the
   *  product; installed user/market skills live in the extensions store and carry their own row. */
  readonly source: 'builtin'
  /** EVO-R049: these bundles are authored for cross-border expert roles. A skill without this
   *  registration would render 未分类 rather than borrowing the source as its purpose. */
  readonly purpose: '跨境岗位技能'
  /** EVO-R051: a body exists under assets/experts/pilot-skills. `false` means declaration-only:
   *  the card may not label it available and the use action stays disabled. */
  readonly hasBody: boolean
  readonly experts: readonly { readonly id: string; readonly alias: string; readonly title: string; readonly group: string }[]
}

export interface PresetSkillGroup {
  readonly group: string
  readonly skills: readonly PresetSkill[]
}

export interface PresetSkillCatalog {
  readonly total: number
  readonly groups: readonly PresetSkillGroup[]
  readonly byId: ReadonlyMap<string, PresetSkill>
}

let cached: PresetSkillCatalog | null = null

export function presetSkillCatalog(): PresetSkillCatalog {
  if (cached !== null) return cached
  // `group` is nullable in the generated registry; a seat without a group cannot be classified and is skipped, never bucketed under an invented name.
  const experts = new Map(EXPERT_REGISTRY.experts.filter((e) => e.roleKind === 'AGT' && e.group !== null).map((e) => [e.id, { ...e, group: e.group as string }]))
  const skills = new Map<string, { id: string; experts: PresetSkill['experts'][number][] }>()
  const groupOrder: string[] = []
  for (const [expertId, bundle] of Object.entries(EXPERT_PRESET_BUNDLES)) {
    const expert = experts.get(expertId)
    if (expert === undefined) continue
    if (!groupOrder.includes(expert.group)) groupOrder.push(expert.group)
    for (const skillId of bundle.coreSkills) {
      const entry = skills.get(skillId) ?? { id: skillId, experts: [] }
      if (!entry.experts.some((e) => e.id === expert.id)) entry.experts.push({ id: expert.id, alias: expert.alias, title: expert.title, group: expert.group })
      skills.set(skillId, entry)
    }
  }
  const byId = new Map<string, PresetSkill>()
  for (const entry of skills.values()) {
    const brief = SKILL_SOP_BRIEFS[entry.id]
    const fallbackSummary = SKILL_SUMMARIES_PART_C[entry.id] ?? null
    byId.set(entry.id, {
      id: entry.id,
      title: brief?.title ?? SKILL_DISPLAY_TITLES[entry.id] ?? entry.id,
      summary: brief?.summary ?? fallbackSummary,
      hasSop: brief !== undefined || fallbackSummary !== null,
      source: 'builtin',
      purpose: '跨境岗位技能',
      hasBody: presetSkillHasBody(entry.id),
      experts: entry.experts,
    })
  }
  // A skill lists under every group that uses it (one skill, several experts across groups is a real
  // fact); within a group the order is by title.
  const groups = groupOrder.map((group) => ({
    group,
    skills: [...byId.values()].filter((s) => s.experts.some((e) => e.group === group)).sort((a, b) => a.title.localeCompare(b.title, 'zh')),
  }))
  cached = { total: byId.size, groups, byId }
  return cached
}
