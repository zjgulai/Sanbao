#!/usr/bin/env node
// EP-0 (ADR-0341 D3/D6, ADR-0431 CR-SB-004): build the Sage expert registry as a read-only projection of the
// AI-organization design assets (3 MGT + 50 AGT). Semantic fields come strictly from the upstream catalog;
// the 8-seat UI-kit copy rewrites live in display_* fields only and never enter persona/preset/prompt.
// Usage: node scripts/experts/build-expert-registry.mjs [--source <ai-org-repo>] [--out <dir>] [--check]
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { assertExpertProjectionCurrent } from './renderer-assets.mjs'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const defaultOut = join(repoRoot, 'assets/experts')
const defaultSiblingSource = resolve(repoRoot, '../AI组织变革')

export const PINNED_AI_ORG_SNAPSHOT = {
  source_repo: 'AI组织变革',
  source_revision: 'b54ff262724bea796f98d05c7a99199dce730c75',
  role_catalog_sha256: '098288071d5419a9008ecedc510eb0c8b25824118d8b40c3b8d23a883ad0cc8b',
  management_catalog_sha256: 'ed2f2d5006b30e687df3b718744e168db868a5dd68a46f784814a0a848ee82c7',
}

// C-384 / CR-SB-004: 8 seats with Sage-2.0 UI-kit visual copy rewrites kept strictly on display_* fields.
export const DISPLAY_OVERRIDES = {
  'MGT-001': {
    display_alias: '天时',
    display_mission: '在已批准的企业约束内，统筹跨业务的目标、优先级与资源分配，明确关键取舍，形成全局决策方案。',
  },
  'MGT-002': {
    display_mission: '统筹流量、内容、达人、商品与履约投入，识别各环节可归因的增量贡献，优化投入组合与增长路径。',
  },
  'MGT-003': {
    display_title: '首席治理官 CGOV',
    display_mission: '明确经营边界、资源与能力供给规则，保留规则版本和决策依据，让经营活动可追溯、可独立检验。',
  },
  'AGT-001': {
    display_mission: '将经营目标拆解为业务优先级与资源需求，比较投入方案和约束条件，形成可执行的目标与资源方案。',
  },
  'AGT-002': {
    display_mission: '根据经营场景选择岗位与技能，明确阶段规则和交接条件，跟踪任务状态、协调异常处理，推动问题闭环。',
    display_personality: '结构化、规则先行、降低异常损耗',
  },
  'AGT-003': {
    display_mission: '核对经营数据与关键假设，解释结果变化及其原因，提供带来源的分析结论与备选方案，支持经营判断。',
  },
  'AGT-004': {
    display_mission: '围绕业务需要，提供人才、培训、绩效、编制与行政支持，识别组织能力缺口，提出人员配置与协作建议。',
  },
  'AGT-005': {
    display_mission: '独立复核经营活动的依据、流程与结果，识别偏差和控制缺口，形成复核结论与整改清单，跟踪整改情况。',
    display_personality: '独立、审慎、有据可查',
  },
}

// Canonical semantic values for the 12 previously hand-edited fields across 8 seats.
export const CANONICAL_SEMANTIC_SEAT_FIELDS = {
  'MGT-001': {
    alias: '天時',
    title: '首席执行官 CEO',
    mission: '在已批准的企业约束内，把全局目标转为跨域取舍、优先级排序和资源再分配',
    personality: '全局、克制、愿意承担取舍代价',
  },
  'MGT-002': {
    alias: '地利',
    title: '首席增长官 CGO',
    mission: '把需求侧的经营结果做成可归因的组合，让每一份流量、内容、达人、商品与履约投入都能说明它的增量',
    personality: '进攻性强、要求证据、拒绝含糊归因',
  },
  'MGT-003': {
    alias: '人和',
    title: '首席治理官 CGOv',
    mission: '让经营在边界内发生，并让边界、资源与能力供给都可版本化、可追溯、可被独立检验',
    personality: '冷静、精确、拒绝模糊口径',
  },
  'AGT-001': {
    alias: '衡远',
    title: '经营目标与资源统筹',
    mission: '把GMV目标转为可执行的业务优先级和资源方案',
    personality: '简洁、全局、愿意做取舍',
  },
  'AGT-002': {
    alias: '枢衡',
    title: '场景自主编排与异常协调',
    mission: '维护场景分类、主岗位选择、Skills装配、阶段门禁和异常规则，为模型外Case Control提供可版本化制度并推动异常闭环',
    personality: '有条理、重承诺、直接指出阻塞',
  },
  'AGT-003': {
    alias: '明镜',
    title: '经营分析与决策支持',
    mission: '提供可追溯的经营解释与备选方案',
    personality: '求真、量化、敢于反证',
  },
  'AGT-004': {
    alias: '知人',
    title: '组织能力与人事行政',
    mission: '支持人才、培训、绩效、编制和行政协作',
    personality: '尊重个体、保密、重能力证据',
  },
  'AGT-005': {
    alias: '守衡',
    title: '内控审计与独立复核',
    mission: '独立检查经营动作和评估结论是否可信',
    personality: '审慎、独立、不迎合',
  },
}

export function sanitizeCommercialBrandText(value) {
  if (typeof value !== 'string') return value
  return value
    .replace(/momcozy/giu, '目标出海品牌')
    .replace(/吸奶器/gu, '核心主力单品')
    .replace(/playbook/giu, '工作流')
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function readGitHeadCommit(sourceDir) {
  try {
    const headPath = join(sourceDir, '.git/HEAD')
    if (!existsSync(headPath)) return PINNED_AI_ORG_SNAPSHOT.source_revision
    const headRaw = readFileSync(headPath, 'utf8').trim()
    if (headRaw.startsWith('ref: ')) {
      const refPath = join(sourceDir, '.git', headRaw.slice(5).trim())
      if (existsSync(refPath)) return readFileSync(refPath, 'utf8').trim()
    } else if (/^[a-f0-9]{40}$/.test(headRaw)) {
      return headRaw
    }
  } catch {
    // Fallback to pinned revision
  }
  return PINNED_AI_ORG_SNAPSHOT.source_revision
}

function sourceRefsFor(roleId, roleKind) {
  if (roleKind === 'MGT') {
    return {
      roleDoc: `docs/04-organization/management/roles/${roleId}.md`,
      soul: `docs/04-organization/management/souls/${roleId}.soul.md`,
      playbook: `docs/04-organization/management/playbooks/${roleId}.md`,
      presetBlueprint: `docs/04-organization/management/preset-blueprints/${roleId}.json`,
    }
  }
  return {
    roleDoc: `docs/05-agents/roles/${roleId}.md`,
    soul: `docs/05-agents/roles/souls/${roleId}.soul.md`,
    playbook: `docs/06-playbooks/role-playbooks/${roleId}.md`,
    presetBlueprint: `docs/10-platform/deepseek-harness/preset-blueprints/${roleId}.json`,
  }
}

export function buildRegistryFromSource(sourceDir) {
  const rel = (p) => join(sourceDir, p)
  const catalogRel = 'docs/05-agents/role-catalog.json'
  const managementRel = 'docs/04-organization/management/management-catalog.json'
  const visualsRel = 'dist/data/visual-identities.json'

  const catalog = JSON.parse(readFileSync(rel(catalogRel), 'utf8'))
  const managementRaw = JSON.parse(readFileSync(rel(managementRel), 'utf8'))
  const visuals = JSON.parse(readFileSync(rel(visualsRel), 'utf8'))

  const visualByRole = new Map()
  for (const entry of [...(visuals.management ?? []), ...(visuals.visuals ?? [])]) {
    visualByRole.set(entry.role_id, entry)
  }

  function avatarFor(roleId) {
    const entry = visualByRole.get(roleId)
    const list = entry?.visual?.assets?.light?.list
    if (typeof list !== 'string' || list === '') return null
    const parts = list.split('/')
    return `avatars/${parts.slice(-3).join('/')}`
  }

  function soulDigest(roleId, roleKind) {
    const soulDir = roleKind === 'MGT'
      ? 'docs/04-organization/management/souls'
      : 'docs/05-agents/roles/souls'
    const soulPath = rel(`${soulDir}/${roleId}.soul.md`)
    if (!existsSync(soulPath)) return null
    const text = readFileSync(soulPath, 'utf8')
    const match = text.match(/##\s*我是谁\s*\n+([\s\S]{0,400}?)(?:\n##|$)/)
    const rawDigest = match ? match[1].trim().replace(/\s+/g, ' ') : null
    return rawDigest === null ? null : sanitizeCommercialBrandText(rawDigest)
  }

  function projectRole(role, roleKind) {
    const overrides = DISPLAY_OVERRIDES[role.id] ?? {}
    return {
      id: role.id,
      roleKind,
      group: role.group ?? null,
      alias: role.alias ?? null,
      title: typeof role.title === 'string' ? sanitizeCommercialBrandText(role.title) : null,
      mission: typeof role.mission === 'string' ? sanitizeCommercialBrandText(role.mission) : null,
      personality: role.personality ?? null,
      ...overrides,
      principle: typeof role.principle === 'string' ? role.principle : null,
      skillsCatalogued: Array.isArray(role.skills) ? role.skills.length : 0,
      avatar: avatarFor(role.id),
      soulDigest: soulDigest(role.id, roleKind),
      designStatus: 'design_only',
      productionAuthorized: role.production_authorized === true,
      sourceRefs: sourceRefsFor(role.id, roleKind),
    }
  }

  const agents = (catalog.roles ?? []).map((role) => projectRole(role, 'AGT'))
  const managersSrc = managementRaw.roles ?? managementRaw.managers ?? managementRaw ?? []
  const managers = (Array.isArray(managersSrc) ? managersSrc : []).map((role) => projectRole(role, 'MGT'))
  const experts = [...managers, ...agents]

  const revision = readGitHeadCommit(sourceDir)

  const trackedRelPaths = new Set([catalogRel, managementRel, visualsRel])
  for (const expert of experts) {
    for (const refPath of Object.values(expert.sourceRefs)) {
      trackedRelPaths.add(refPath)
    }
  }

  const files = {}
  for (const relPath of [...trackedRelPaths].sort()) {
    const absPath = rel(relPath)
    if (!existsSync(absPath)) {
      throw new Error(`Missing source file in AI组织变革: ${relPath}`)
    }
    files[relPath] = sha256File(absPath)
  }

  return {
    schemaVersion: 'sage.expert-registry.v1',
    designStatus: 'design_only',
    sourceProject: 'AI组织变革（仓库外设计资产；本文件为只读投影，不承载生产授权）',
    source_snapshot: {
      source_repo: PINNED_AI_ORG_SNAPSHOT.source_repo,
      source_revision: revision,
      files,
    },
    counts: { agents: agents.length, managers: managers.length, total: agents.length + managers.length },
    groups: [...new Set(agents.map((a) => a.group).filter(Boolean))],
    experts,
  }
}

export function validateExpertRegistry(registry, options = {}) {
  const violations = []
  if (!registry || typeof registry !== 'object') {
    return ['expert-registry.json is not a JSON object']
  }
  if (registry.schemaVersion !== 'sage.expert-registry.v1' || registry.designStatus !== 'design_only') {
    violations.push('expert-registry.json must keep schemaVersion=sage.expert-registry.v1 and designStatus=design_only')
  }
  const snap = registry.source_snapshot
  if (!snap || typeof snap !== 'object') {
    violations.push('expert-registry.json missing source_snapshot')
  } else {
    if (snap.source_repo !== PINNED_AI_ORG_SNAPSHOT.source_repo) {
      violations.push(`source_snapshot.source_repo mismatch: ${snap.source_repo}`)
    }
    if (snap.source_revision !== PINNED_AI_ORG_SNAPSHOT.source_revision) {
      violations.push(`source_snapshot.source_revision mismatch: expected ${PINNED_AI_ORG_SNAPSHOT.source_revision}, got ${snap.source_revision}`)
    }
    const files = snap.files ?? {}
    if (files['docs/05-agents/role-catalog.json'] !== PINNED_AI_ORG_SNAPSHOT.role_catalog_sha256) {
      violations.push('source_snapshot role-catalog.json sha256 mismatch')
    }
    if (files['docs/04-organization/management/management-catalog.json'] !== PINNED_AI_ORG_SNAPSHOT.management_catalog_sha256) {
      violations.push('source_snapshot management-catalog.json sha256 mismatch')
    }
    for (const k of Object.keys(files)) {
      if (k.startsWith('/') || k.includes('/Users/') || k.includes('/tmp/')) {
        violations.push(`source_snapshot.files key contains local path: ${k}`)
      }
      if (!/^[a-f0-9]{64}$/.test(String(files[k]))) {
        violations.push(`source_snapshot.files[${k}] is not a valid sha256`)
      }
    }
  }

  const experts = Array.isArray(registry.experts) ? registry.experts : []
  if (experts.length !== 53) {
    violations.push(`expected 53 experts, got ${experts.length}`)
  }

  const byId = new Map(experts.map((e) => [e.id, e]))

  // 1. Check the 12 semantic fields across the 8 seats against canonical upstream source values
  for (const [seatId, expectedFields] of Object.entries(CANONICAL_SEMANTIC_SEAT_FIELDS)) {
    const rec = byId.get(seatId)
    if (!rec) {
      violations.push(`missing seat ${seatId}`)
      continue
    }
    for (const [field, val] of Object.entries(expectedFields)) {
      if (rec[field] !== val) {
        violations.push(`${seatId}.${field} drifted from upstream source: expected ${JSON.stringify(val)}, got ${JSON.stringify(rec[field])}`)
      }
    }
  }

  // 2. Check all 50 AGT semantic fields against in-repo role-records.json snapshot
  const roleRecordsPath = options.roleRecordsPath ?? join(repoRoot, 'assets/experts/role-records.json')
  if (existsSync(roleRecordsPath)) {
    const roleRecords = JSON.parse(readFileSync(roleRecordsPath, 'utf8')).roles ?? {}
    for (const [rid, r] of Object.entries(roleRecords)) {
      const rec = byId.get(rid)
      if (!rec) {
        violations.push(`missing AGT seat ${rid}`)
        continue
      }
      for (const f of ['alias', 'title', 'mission', 'group']) {
        if (rec[f] !== r[f]) {
          violations.push(`${rid}.${f} mismatches role-records.json: ${JSON.stringify(rec[f])} !== ${JSON.stringify(r[f])}`)
        }
      }
    }
  }

  // 3. Check display_* fields on the 8 seats
  for (const [seatId, overrides] of Object.entries(DISPLAY_OVERRIDES)) {
    const rec = byId.get(seatId)
    if (!rec) continue
    for (const [k, v] of Object.entries(overrides)) {
      if (rec[k] !== v) {
        violations.push(`${seatId}.${k} missing or drifted: expected ${JSON.stringify(v)}, got ${JSON.stringify(rec[k])}`)
      }
    }
  }

  // 4. Check MGT sourceRefs (12/12 must point to 04-organization/management, 0 to 05-agents)
  for (const mgtId of ['MGT-001', 'MGT-002', 'MGT-003']) {
    const rec = byId.get(mgtId)
    if (!rec?.sourceRefs) {
      violations.push(`${mgtId} missing sourceRefs`)
      continue
    }
    const expectedRefs = sourceRefsFor(mgtId, 'MGT')
    for (const [k, expPath] of Object.entries(expectedRefs)) {
      const actualPath = rec.sourceRefs[k]
      if (actualPath !== expPath) {
        violations.push(`${mgtId}.sourceRefs.${k} invalid: expected ${expPath}, got ${actualPath}`)
      }
      if (snap?.files && !snap.files[expPath]) {
        violations.push(`${mgtId}.sourceRefs.${k} (${expPath}) not recorded in source_snapshot.files`)
      }
      if (options.sourceDir && !existsSync(join(options.sourceDir, expPath))) {
        violations.push(`${mgtId}.sourceRefs.${k} does not exist in source repo: ${expPath}`)
      }
    }
  }

  // 5. Verify display_* never leaks into persona or generated renderer record
  const generatedPath = options.projectionPath ?? join(repoRoot, 'apps/sage-shell/src/product/expert-registry.generated.ts')
  if (existsSync(generatedPath)) {
    const genText = readFileSync(generatedPath, 'utf8')
    if (/display_(mission|personality|alias|title)/.test(genText)) {
      violations.push('display_* leaked into expert-registry.generated.ts')
    }
  }
  // scripts/role-presets/generate.mjs 已随 Tier E 退役删除；display_* 泄漏守卫不再需要第二个目标。

  // 6. If sourceDir is available, verify full byte-identical regeneration
  if (options.sourceDir && existsSync(join(options.sourceDir, 'docs/05-agents/role-catalog.json'))) {
    const fresh = buildRegistryFromSource(options.sourceDir)
    if (JSON.stringify(registry) !== JSON.stringify(fresh)) {
      violations.push('expert-registry.json differs from live buildRegistryFromSource(sourceDir) output')
    }
  }

  return violations
}

function parseArgs(argv) {
  const args = { check: false, copyAvatars: false, out: defaultOut, source: null }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--source') args.source = resolve(argv[++i])
    else if (argv[i] === '--out') args.out = resolve(argv[++i])
    else if (argv[i] === '--check') args.check = true
    else if (argv[i] === '--copy-avatars') args.copyAvatars = true
  }
  if (
    !args.source
    && existsSync(join(defaultSiblingSource, 'docs/05-agents/role-catalog.json'))
    && readGitHeadCommit(defaultSiblingSource) === PINNED_AI_ORG_SNAPSHOT.source_revision
  ) {
    args.source = defaultSiblingSource
  }
  return args
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  const outRegistryPath = join(args.out, 'expert-registry.json')

  if (args.check) {
    if (!existsSync(outRegistryPath)) {
      console.error(`expert-registry.json missing at ${outRegistryPath}`)
      process.exit(1)
    }
    const current = JSON.parse(readFileSync(outRegistryPath, 'utf8'))
    const violations = validateExpertRegistry(current, { sourceDir: args.source })
    try {
      if (args.out === defaultOut) {
        assertExpertProjectionCurrent(args.out)
      }
    } catch (err) {
      violations.push(err instanceof Error ? err.message : String(err))
    }
    if (violations.length > 0) {
      for (const v of violations) console.error(`✗ ${v}`)
      process.exit(1)
    }
    console.log(`expert-registry up to date (${current.counts?.total ?? 0} experts, 12 semantic fields verified, MGT sourceRefs 12/12 verified)`)
    process.exit(0)
  }

  if (!args.source) {
    console.error('usage: build-expert-registry.mjs --source <ai-org-repo> [--out <dir>] [--check]')
    process.exit(2)
  }

  const registry = buildRegistryFromSource(args.source)
  mkdirSync(args.out, { recursive: true })
  mkdirSync(join(args.out, 'avatars'), { recursive: true })

  let copied = 0
  for (const expert of registry.experts) {
    if (expert.avatar === null) continue
    const destFile = join(args.out, expert.avatar)
    if (!args.copyAvatars && existsSync(destFile)) continue
    const relFile = expert.avatar.replace('avatars/', '')
    const srcFile = join(args.source, `dist/assets/visual-identities/vir-sanbao-web-2026-09-24-r1/${relFile}`)
    if (!existsSync(srcFile)) throw new Error(`avatar missing: ${srcFile}`)
    mkdirSync(destFile.slice(0, destFile.lastIndexOf('/')), { recursive: true })
    copyFileSync(srcFile, destFile)
    copied += 1
  }

  writeFileSync(outRegistryPath, JSON.stringify(registry, null, 1) + '\n')
  console.log(`expert-registry.json written: ${registry.counts.total} experts (${registry.counts.managers} MGT + ${registry.counts.agents} AGT), ${copied} avatars copied`)
}
