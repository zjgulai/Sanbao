#!/usr/bin/env node
// CR-SB-003 (ADR-0431): deterministic generator & verifier for expert-skill-bundles.ts.
// Invariant I3: bundle = pure function of (skill-map.json, role-assignments.json); never reads itself to generate.
// Usage: node scripts/experts/build-skill-bundles.mjs [--write|--check]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
export const DEFAULT_SKILL_MAP_PATH = join(repoRoot, 'assets/experts/skill-map.json')
export const DEFAULT_ROLE_ASSIGNMENTS_PATH = join(repoRoot, 'assets/experts/role-assignments.json')
export const DEFAULT_BUNDLE_OUT_PATH = join(
  repoRoot,
  'apps/sage-shell/src/product/experts/expert-skill-bundles.ts',
)
export const DEFAULT_TITLES_OUT_PATH = join(
  repoRoot,
  'apps/sage-shell/src/product/experts/skill-display-titles.ts',
)
export const DEFAULT_PAPER2SKILLS_MANIFEST_PATH = join(repoRoot, 'assets/experts/paper2skills.json')
export const DEFAULT_CAPABILITIES_ROOT = join(repoRoot, 'assets/experts/pilot-skills')
export const DEFAULT_EVIDENCE_CORPUS_PATH = join(repoRoot, 'assets/experts/skill-evidence-corpus.json')
export const DEFAULT_DISPLAY_NAMES_PATH = join(repoRoot, 'assets/experts/skill-display-names.json')

const AGT_IDS = Array.from({ length: 50 }, (_, i) => `AGT-${String(i + 1).padStart(3, '0')}`)
const MGT_IDS = Array.from({ length: 3 }, (_, i) => `MGT-${String(i + 1).padStart(3, '0')}`)

export function buildSkillBundlesFromInputs(skillMapDoc, roleAssignmentsDoc) {
  const smSkills = skillMapDoc?.skills ?? {}
  const raSkills = roleAssignmentsDoc?.skills ?? {}
  const violations = []

  const l3Keys = Object.keys(smSkills)
  const l3Index = new Map(l3Keys.map((k, idx) => [k, idx]))
  const supplySet = new Set()
  for (const entry of Object.values(smSkills)) {
    for (const s of entry?.supply ?? []) {
      supplySet.add(s)
    }
  }

  // Check invariant: skill-map supply ∩ RA == all supply
  const missingInRa = [...supplySet].filter((s) => !(s in raSkills)).sort()
  if (missingInRa.length > 0) {
    violations.push(`skill-map supply missing in role-assignments.json (${missingInRa.length}): ${missingInRa.slice(0, 10).join(', ')}`)
  }

  // Collect per-seat mounts from role-assignments.json verified against skill-map.json
  const seatSkillMapItems = new Map(AGT_IDS.map((id) => [id, []]))
  const seatAddOnItems = new Map(AGT_IDS.map((id) => [id, []]))

  for (const [skillId, rec] of Object.entries(raSkills)) {
    const roles = Array.isArray(rec?.roles) ? rec.roles : []
    for (const r of roles) {
      const seatId = r?.id
      if (MGT_IDS.includes(seatId)) {
        violations.push(`MGT seat ${seatId} must not have runtime skill mounts in role-assignments.json (${skillId})`)
        continue
      }
      if (!seatSkillMapItems.has(seatId)) {
        violations.push(`Unknown seat ${seatId} in role-assignments.json (${skillId})`)
        continue
      }
      const source = r?.source ?? 'assigned'
      if (source === 'skill-map') {
        const resp = r?.responsibility ?? ''
        const l3Entry = smSkills[resp]
        const supplyList = Array.isArray(l3Entry?.supply) ? l3Entry.supply : []
        const posInSupply = supplyList.indexOf(skillId)
        if (posInSupply === -1) {
          violations.push(
            `Stale source=skill-map mount in role-assignments.json: ${skillId} -> ${seatId} (${resp}) is not in skill-map.json[${resp}].supply`,
          )
          continue
        }
        seatSkillMapItems.get(seatId).push({
          skillId,
          l3Order: l3Index.get(resp) ?? 9999,
          supplyOrder: posInSupply,
        })
      } else if (source === 'add-on') {
        if (!String(r?.approved_by ?? '').trim() || !String(r?.note ?? '').trim()) {
          violations.push(`add-on mount ${skillId} -> ${seatId} missing approved_by or note (G6)`)
          continue
        }
        seatAddOnItems.get(seatId).push(skillId)
      }
    }
  }

  const bundles = {}
  for (const agtId of AGT_IDS) {
    const smList = seatSkillMapItems.get(agtId) ?? []
    smList.sort((a, b) => a.l3Order - b.l3Order || a.supplyOrder - b.supplyOrder || a.skillId.localeCompare(b.skillId))
    const addOns = (seatAddOnItems.get(agtId) ?? []).slice().sort()
    const coreSkills = []
    for (const item of smList) {
      if (!coreSkills.includes(item.skillId)) coreSkills.push(item.skillId)
    }
    for (const skillId of addOns) {
      if (!coreSkills.includes(skillId)) coreSkills.push(skillId)
    }
    bundles[agtId] = {
      presetId: agtId.toLowerCase(),
      coreSkills,
    }
  }

  for (const mgtId of MGT_IDS) {
    bundles[mgtId] = {
      presetId: mgtId.toLowerCase(),
      coreSkills: [],
    }
  }

  return {
    bundles,
    stats: {
      supplyTotal: supplySet.size,
      supplyInRa: supplySet.size - missingInRa.length,
      agtSeats: AGT_IDS.length,
      mgtSeats: MGT_IDS.length,
      totalAgtSkillRefs: AGT_IDS.reduce((n, id) => n + bundles[id].coreSkills.length, 0),
      totalMgtSkillRefs: MGT_IDS.reduce((n, id) => n + bundles[id].coreSkills.length, 0),
    },
    violations,
  }
}

const hasCjk = (s) => [...s].some((c) => {
  const n = c.codePointAt(0)
  return n >= 0x4e00 && n <= 0x9fff
})

// Authored titles look like "English — 中文名：描述" or "中文名 — 描述" or plain "中文名".
// Strip card-format prefixes, take the first segment containing CJK, then drop a "：desc" tail.
export function extractCjkTitle(title) {
  if (typeof title !== 'string' || !title.trim()) return null
  const cleaned = title.trim().replace(/^(?:skill\s*card|skill)\s*[-:：]?\s*/i, '')
  for (const seg of cleaned.split('—')) {
    const s = seg.trim()
    if (!hasCjk(s)) continue
    let name = s.split('：')[0].trim()
    const paren = name.match(/（([^）]*[一-鿿][^）]*)）/)
    if (paren && name.replace(paren[0], '').replace(/[\s\-–—·]/g, '').length < 6) name = paren[1]
    if (hasCjk(name) && name.length >= 2) return name
  }
  return null
}

function readSkillMdTitle(path) {
  try {
    const head = readFileSync(path, 'utf8').slice(0, 4000)
    const m = head.match(/^title:\s*"?([^"\n]+)"?/m)
    return m ? m[1].trim() : null
  } catch {
    return null
  }
}

// Index SKILL.md files once; the parent directory name is the skill id.
function collectSkillMdIndex(capabilitiesRoot) {
  const index = new Map()
  const walk = (dir, depth) => {
    if (depth > 12) return
    let ents
    try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '.git') continue
        walk(p, depth + 1)
      } else if (e.name === 'SKILL.md' && !index.has(p.split('/').slice(-2)[0])) {
        index.set(p.split('/').slice(-2)[0], p)
      }
    }
  }
  try {
    for (const cap of readdirSync(capabilitiesRoot)) walk(join(capabilitiesRoot, cap), 0)
  } catch { /* capabilities root absent */ }
  return index
}

// Display titles for preset-skill cards: authored CJK names only; ids without an
// authored title are omitted so the renderer keeps its honest id fallback.
export function buildSkillDisplayTitles(skillIds, {
  displayNamesPath = DEFAULT_DISPLAY_NAMES_PATH,
  paper2skillsManifestPath = DEFAULT_PAPER2SKILLS_MANIFEST_PATH,
  evidenceCorpusPath = DEFAULT_EVIDENCE_CORPUS_PATH,
  capabilitiesRoot = DEFAULT_CAPABILITIES_ROOT,
} = {}) {
  const titles = {}
  const productNames = (() => {
    try {
      return new Map(Object.entries(JSON.parse(readFileSync(displayNamesPath, 'utf8')).names ?? {}))
    } catch {
      return new Map()
    }
  })()
  const loadTitleMap = (path, pick) => {
    try {
      const doc = JSON.parse(readFileSync(path, 'utf8'))
      const skills = doc.skills ?? {}
      const entries = Array.isArray(skills)
        ? skills.map((s) => [s?.name, pick(s)])
        : Object.entries(skills).map(([k, v]) => [k, pick(v)])
      return new Map(entries.filter(([k]) => typeof k === 'string' && k))
    } catch {
      return new Map()
    }
  }
  const manifestTitles = loadTitleMap(paper2skillsManifestPath, (s) => s?.title)
  const corpusTitles = loadTitleMap(evidenceCorpusPath, (s) => s?.title)
  const mdIndex = collectSkillMdIndex(capabilitiesRoot)
  for (const id of [...skillIds].sort()) {
    const override = productNames.get(id)
    const raw = override ?? manifestTitles.get(id) ?? corpusTitles.get(id)
      ?? (mdIndex.has(id) ? readSkillMdTitle(mdIndex.get(id)) : undefined)
    const title = override ?? extractCjkTitle(raw)
    if (title) titles[id] = title
  }
  return titles
}

export function renderSkillBundlesModule(bundles) {
  const serialized = JSON.stringify(bundles, null, 2)
  return [
    "import { COLD_START_CLEANROOM_SKILL_BODIES } from './preset-skill-bodies.js'",
    "import { SKILL_DISPLAY_TITLES } from './skill-display-titles.js'",
    "import { SKILL_SOP_BRIEFS_PART_A } from './skill-sop-catalog-a.js'",
    "import { SKILL_SOP_BRIEFS_PART_B } from './skill-sop-catalog-b.js'",
    "import { SKILL_SUMMARIES_PART_C } from './skill-sop-catalog-c.js'",
    '// Generated by scripts/experts/build-skill-bundles.mjs --write from assets/experts/skill-map.json & assets/experts/role-assignments.json. Do not edit by hand.',
    `export const EXPERT_PRESET_BUNDLES: Readonly<Record<string, { readonly presetId: string; readonly coreSkills: readonly string[] }>> = ${serialized}`,
    '',
    'const SKILL_SOP_BRIEFS_PART_C: Readonly<Record<string, { readonly title: string; readonly summary: string; readonly sop: string }>> = /* @__PURE__ */ Object.fromEntries(',
    '  Object.entries(SKILL_SUMMARIES_PART_C).map(([skillId, summary]) => {',
    '    const title = SKILL_DISPLAY_TITLES[skillId] ?? skillId',
    '    const coldStart = COLD_START_CLEANROOM_SKILL_BODIES[skillId]',
    "    const sop = coldStart !== undefined ? summary + ' | 执行契约：按输入契约、标准三步交付结构、负向边界与缺依据诚实弃权（INDETERMINATE_MISSING_INPUT）执行；算术核算须调用确定性算子（' + coldStart.requiredCalculators.join('、') + '），严禁心算。' : summary + ' | 执行要点：核对输入范围与业务前提，按标准交付结构输出结论与证据；缺少关键依据时明确标注待补充，不编造数值。'",
    '    return [skillId, { title, summary, sop }]',
    '  }),',
    ')',
    '',
    'export const SKILL_SOP_BRIEFS: Readonly<Record<string, { readonly title: string; readonly summary: string; readonly sop: string }>> = /* @__PURE__ */ Object.assign({}, SKILL_SOP_BRIEFS_PART_C, SKILL_SOP_BRIEFS_PART_A, SKILL_SOP_BRIEFS_PART_B)',
    '',
    'export { SKILL_DISPLAY_TITLES }',
    '',
  ].join('\n')
}

export function renderSkillDisplayTitlesModule(displayTitles) {
  return `// Generated by scripts/experts/build-skill-bundles.mjs --write. Do not edit by hand.
export const SKILL_DISPLAY_TITLES: Readonly<Record<string, string>> = ${JSON.stringify(displayTitles, null, 2)}
`
}

export function checkSkillBundles({
  skillMapPath = DEFAULT_SKILL_MAP_PATH,
  roleAssignmentsPath = DEFAULT_ROLE_ASSIGNMENTS_PATH,
  bundleOutPath = DEFAULT_BUNDLE_OUT_PATH,
  titlesOutPath = DEFAULT_TITLES_OUT_PATH,
} = {}) {
  if (!existsSync(skillMapPath)) {
    return { passed: false, violations: [`Missing skill-map.json: ${skillMapPath}`] }
  }
  if (!existsSync(roleAssignmentsPath)) {
    return { passed: false, violations: [`Missing role-assignments.json: ${roleAssignmentsPath}`] }
  }
  if (!existsSync(bundleOutPath)) {
    return { passed: false, violations: [`Missing expert-skill-bundles.ts: ${bundleOutPath}`] }
  }
  if (!existsSync(titlesOutPath)) {
    return { passed: false, violations: [`Missing skill-display-titles.ts: ${titlesOutPath}`] }
  }

  const skillMapDoc = JSON.parse(readFileSync(skillMapPath, 'utf8'))
  const roleAssignmentsDoc = JSON.parse(readFileSync(roleAssignmentsPath, 'utf8'))
  const built = buildSkillBundlesFromInputs(skillMapDoc, roleAssignmentsDoc)
  const displayTitles = buildSkillDisplayTitles(allCoreSkillIds(built.bundles))
  const expectedModule = renderSkillBundlesModule(built.bundles)
  const expectedTitlesModule = renderSkillDisplayTitlesModule(displayTitles)
  const currentModule = readFileSync(bundleOutPath, 'utf8')
  const currentTitlesModule = readFileSync(titlesOutPath, 'utf8')

  const violations = [...built.violations]
  if (currentModule !== expectedModule) {
    violations.push(
      'expert-skill-bundles.ts is out of sync with build-skill-bundles.mjs output — run node scripts/experts/build-skill-bundles.mjs --write',
    )
  }
  if (currentTitlesModule !== expectedTitlesModule) {
    violations.push(
      'skill-display-titles.ts is out of sync with build-skill-bundles.mjs output — run node scripts/experts/build-skill-bundles.mjs --write',
    )
  }

  return {
    passed: violations.length === 0,
    violations,
    stats: { ...built.stats, displayTitles: Object.keys(displayTitles).length },
    expectedModule,
  }
}

function allCoreSkillIds(bundles) {
  const ids = new Set()
  for (const b of Object.values(bundles)) for (const id of b.coreSkills) ids.add(id)
  return ids
}

function parseArgs(argv) {
  const args = {
    mode: 'write',
    skillMapPath: DEFAULT_SKILL_MAP_PATH,
    roleAssignmentsPath: DEFAULT_ROLE_ASSIGNMENTS_PATH,
    bundleOutPath: DEFAULT_BUNDLE_OUT_PATH,
    titlesOutPath: DEFAULT_TITLES_OUT_PATH,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--check') args.mode = 'check'
    else if (a === '--write') args.mode = 'write'
    else if (a === '--skill-map') args.skillMapPath = resolve(argv[++i])
    else if (a === '--role-assignments') args.roleAssignmentsPath = resolve(argv[++i])
    else if (a === '--out') args.bundleOutPath = resolve(argv[++i])
    else if (a === '--titles-out') args.titlesOutPath = resolve(argv[++i])
    else {
      console.error(`Usage: build-skill-bundles.mjs [--write|--check] [--skill-map <file>] [--role-assignments <file>] [--out <file>] [--titles-out <file>]`)
      process.exit(2)
    }
  }
  return args
}

export function runCli(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if (args.mode === 'check') {
    const res = checkSkillBundles(args)
    if (!res.passed) {
      for (const v of res.violations) console.error(`✗ ${v}`)
      process.exit(1)
    }
    console.log(
      `✓ expert-skill-bundles.ts up to date (supply∩RA ${res.stats.supplyInRa}/${res.stats.supplyTotal}, AGT refs ${res.stats.totalAgtSkillRefs}, MGT refs ${res.stats.totalMgtSkillRefs})`,
    )
    process.exit(0)
  }

  const skillMapDoc = JSON.parse(readFileSync(args.skillMapPath, 'utf8'))
  const roleAssignmentsDoc = JSON.parse(readFileSync(args.roleAssignmentsPath, 'utf8'))
  const built = buildSkillBundlesFromInputs(skillMapDoc, roleAssignmentsDoc)
  if (built.violations.length > 0) {
    for (const v of built.violations) console.error(`✗ ${v}`)
    process.exit(1)
  }
  const displayTitles = buildSkillDisplayTitles(allCoreSkillIds(built.bundles))
  const mod = renderSkillBundlesModule(built.bundles)
  writeFileSync(args.bundleOutPath, mod, 'utf8')
  writeFileSync(args.titlesOutPath, renderSkillDisplayTitlesModule(displayTitles), 'utf8')
  console.log(
    `✓ expert-skill-bundles.ts + skill-display-titles.ts written (supply∩RA ${built.stats.supplyInRa}/${built.stats.supplyTotal}, AGT refs ${built.stats.totalAgtSkillRefs}, MGT refs ${built.stats.totalMgtSkillRefs}, titles ${Object.keys(displayTitles).length})`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli()
}
