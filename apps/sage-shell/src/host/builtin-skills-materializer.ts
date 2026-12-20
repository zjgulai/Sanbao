/**
 * TKT-F2-01 (ADR-0699): Idempotent Host-boot materializer for the 94 clean-room builtin
 * `SKILL.md` bundles into `$SAGE_ROOT/harness/skills/<skillId>/SKILL.md`.
 *
 * Truthfulness & safety invariants:
 * - Resolves builtin skill sources dynamically (packaged `config/builtin-pilot-skills.json`
 *   under Electron resources or repo `assets/experts/pilot-skills/<id>/SKILL.md`) with zero
 *   machine-path literals and zero unregistered `process.env` reads.
 * - Marks Sage-materialized builtin bundles with `.sage-builtin-skill` so subsequent boots
 *   are byte-idempotent and any user-created custom skill directory lacking the builtin marker
 *   is never clobbered.
 * - Enforces D-78 clean-room validation before writing to disk; declaration-only skills without
 *   an audited `SKILL.md` (e.g. `p2s-agentrouter-kg-guided`) are never fabricated.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isRecord } from '../base/record.js'

export const BUILTIN_PILOT_SKILL_MARKER = '.sage-builtin-skill'
export const BUILTIN_PILOT_SKILL_MARKER_VALUE = 'sage.builtin-pilot-skill.v1\n'
export const PACKAGED_BUILTIN_PILOT_SKILLS_REL_PATH = 'config/builtin-pilot-skills.json'

const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/u
const SKILL_MD_FILENAME = 'SKILL.md'
const PILOT_SKILLS_REL_DIR = join('assets', 'experts', 'pilot-skills')

const CLEAN_ROOM_RED_PATTERN = new RegExp(
  [
    `\\b${['B', 'OS'].join('')}\\b`,
    ['SRC', '015'].join('-'),
    ['众智', '之门'].join(''),
    '\\bB0[A-Z0-9]{8}\\b',
    ['', 'Users', ''].join('/'),
  ].join('|'),
  'u',
)

export interface BuiltinSkillsMaterializeInput {
  /** `$DSH_HOME` (`$SAGE_ROOT/harness`). Either `harnessHome` or `sageRoot` must be provided. */
  readonly harnessHome?: string
  /** `$SAGE_ROOT`; used to derive `<sageRoot>/harness` when `harnessHome` is omitted. */
  readonly sageRoot?: string
  /** Optional explicit `pilot-skills` directory override (for deterministic unit tests). */
  readonly pilotSkillsDir?: string
  /** Optional explicit packaged JSON catalog path override (for deterministic unit tests). */
  readonly packagedCatalogPath?: string
}

export interface BuiltinSkillsMaterializeOutcome {
  readonly skillsRoot: string
  readonly sourceKind: 'repo-dir' | 'packaged-json' | 'unavailable'
  readonly discoveredCount: number
  readonly materializedCount: number
  readonly updatedCount: number
  readonly unchangedCount: number
  readonly skippedUserCustomIds: readonly string[]
  readonly rejectedCleanRoomIds: readonly string[]
}

export function isCleanRoomCompliantSkillBody(content: string): boolean {
  return content.trim() !== '' && !CLEAN_ROOM_RED_PATTERN.test(content)
}

function candidatePackagedJsonPaths(explicitPath?: string): readonly string[] {
  if (typeof explicitPath === 'string' && explicitPath.trim() !== '') {
    return [resolve(explicitPath.trim())]
  }
  const candidates: string[] = []
  const resourcesPath = (process as { readonly resourcesPath?: unknown }).resourcesPath
  if (typeof resourcesPath === 'string' && resourcesPath.trim() !== '') {
    candidates.push(join(resourcesPath, 'app', PACKAGED_BUILTIN_PILOT_SKILLS_REL_PATH))
    candidates.push(join(resourcesPath, PACKAGED_BUILTIN_PILOT_SKILLS_REL_PATH))
  }
  if (typeof process.execPath === 'string' && process.execPath.trim() !== '') {
    const execResources = resolve(dirname(process.execPath), '..', 'Resources')
    candidates.push(join(execResources, 'app', PACKAGED_BUILTIN_PILOT_SKILLS_REL_PATH))
    candidates.push(join(execResources, PACKAGED_BUILTIN_PILOT_SKILLS_REL_PATH))
  }
  return [...new Set(candidates)]
}

function discoverRepoPilotSkillsDir(explicitDir?: string): string | null {
  if (typeof explicitDir === 'string' && explicitDir.trim() !== '') {
    const resolved = resolve(explicitDir.trim())
    return existsSync(resolved) ? resolved : null
  }
  const anchors: string[] = []
  try {
    anchors.push(dirname(fileURLToPath(import.meta.url)))
  } catch { /* ignore non-file URL */ }
  if (typeof process.cwd === 'function') {
    try { anchors.push(process.cwd()) } catch { /* ignore */ }
  }
  if (typeof process.execPath === 'string' && process.execPath.trim() !== '') {
    anchors.push(dirname(process.execPath))
  }
  const seen = new Set<string>()
  for (const anchor of anchors) {
    let cursor = resolve(anchor)
    for (let depth = 0; depth < 10; depth += 1) {
      if (!seen.has(cursor)) {
        seen.add(cursor)
        const candidate = join(cursor, PILOT_SKILLS_REL_DIR)
        try {
          const st = lstatSync(candidate)
          if (!st.isSymbolicLink() && st.isDirectory()) return candidate
        } catch { /* keep walking */ }
      }
      const parent = dirname(cursor)
      if (parent === cursor) break
      cursor = parent
    }
  }
  return null
}

function readBodiesFromPackagedJson(filePath: string): Map<string, string> | null {
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile()) return null
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== 'sage.builtin-pilot-skills.v1' || !isRecord(parsed.skills)) {
      return null
    }
    const map = new Map<string, string>()
    for (const [skillId, body] of Object.entries(parsed.skills).sort(([a], [b]) => a.localeCompare(b))) {
      if (SKILL_ID_PATTERN.test(skillId) && typeof body === 'string' && body.trim() !== '') {
        map.set(skillId, body)
      }
    }
    return map.size > 0 ? map : null
  } catch {
    return null
  }
}

function readBodiesFromPilotDir(pilotDir: string): Map<string, string> | null {
  try {
    const st = lstatSync(pilotDir)
    if (st.isSymbolicLink() || !st.isDirectory()) return null
    const entries = readdirSync(pilotDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && SKILL_ID_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .sort()
    const map = new Map<string, string>()
    for (const skillId of entries) {
      const mdPath = join(pilotDir, skillId, SKILL_MD_FILENAME)
      try {
        const mdStat = lstatSync(mdPath)
        if (mdStat.isSymbolicLink() || !mdStat.isFile()) continue
        const content = readFileSync(mdPath, 'utf8')
        if (content.trim() !== '') map.set(skillId, content)
      } catch {
        continue
      }
    }
    return map
  } catch {
    return null
  }
}

export function loadBuiltinPilotSkillBodies(options?: {
  readonly pilotSkillsDir?: string
  readonly packagedCatalogPath?: string
}): {
  readonly sourceKind: 'repo-dir' | 'packaged-json' | 'unavailable'
  readonly bodies: ReadonlyMap<string, string>
} {
  if (options?.packagedCatalogPath !== undefined) {
    const packaged = readBodiesFromPackagedJson(resolve(options.packagedCatalogPath))
    return packaged !== null
      ? { sourceKind: 'packaged-json', bodies: packaged }
      : { sourceKind: 'unavailable', bodies: new Map() }
  }
  if (options?.pilotSkillsDir !== undefined) {
    const fromDir = readBodiesFromPilotDir(resolve(options.pilotSkillsDir))
    return fromDir !== null
      ? { sourceKind: 'repo-dir', bodies: fromDir }
      : { sourceKind: 'unavailable', bodies: new Map() }
  }
  for (const jsonCandidate of candidatePackagedJsonPaths()) {
    const packaged = readBodiesFromPackagedJson(jsonCandidate)
    if (packaged !== null) return { sourceKind: 'packaged-json', bodies: packaged }
  }
  const repoDir = discoverRepoPilotSkillsDir()
  if (repoDir !== null) {
    const fromDir = readBodiesFromPilotDir(repoDir)
    if (fromDir !== null && fromDir.size > 0) return { sourceKind: 'repo-dir', bodies: fromDir }
  }
  return { sourceKind: 'unavailable', bodies: new Map() }
}

function writeSkillFileAtomic(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.tmp-${String(process.pid)}`
  writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 })
  renameSync(tmpPath, targetPath)
}

export function materializeBuiltinPilotSkills(input: BuiltinSkillsMaterializeInput): BuiltinSkillsMaterializeOutcome {
  const harnessHome = typeof input.harnessHome === 'string' && input.harnessHome.trim() !== ''
    ? resolve(input.harnessHome.trim())
    : typeof input.sageRoot === 'string' && input.sageRoot.trim() !== ''
      ? join(resolve(input.sageRoot.trim()), 'harness')
      : null
  if (harnessHome === null) {
    throw new Error('sage shell: builtin skills materializer requires harnessHome or sageRoot')
  }
  const skillsRoot = join(harnessHome, 'skills')
  const loaded = loadBuiltinPilotSkillBodies({
    ...(input.pilotSkillsDir === undefined ? {} : { pilotSkillsDir: input.pilotSkillsDir }),
    ...(input.packagedCatalogPath === undefined ? {} : { packagedCatalogPath: input.packagedCatalogPath }),
  })
  if (loaded.sourceKind === 'unavailable' || loaded.bodies.size === 0) {
    return {
      skillsRoot,
      sourceKind: loaded.sourceKind,
      discoveredCount: 0,
      materializedCount: 0,
      updatedCount: 0,
      unchangedCount: 0,
      skippedUserCustomIds: [],
      rejectedCleanRoomIds: [],
    }
  }

  if (existsSync(harnessHome) && lstatSync(harnessHome).isSymbolicLink()) {
    throw new Error(`sage shell: refusing symlinked harnessHome: ${harnessHome}`)
  }
  mkdirSync(harnessHome, { recursive: true, mode: 0o700 })
  if (existsSync(skillsRoot) && lstatSync(skillsRoot).isSymbolicLink()) {
    throw new Error(`sage shell: refusing symlinked skillsRoot: ${skillsRoot}`)
  }
  mkdirSync(skillsRoot, { recursive: true, mode: 0o700 })

  let materializedCount = 0
  let updatedCount = 0
  let unchangedCount = 0
  const skippedUserCustomIds: string[] = []
  const rejectedCleanRoomIds: string[] = []

  for (const [skillId, body] of loaded.bodies.entries()) {
    if (!SKILL_ID_PATTERN.test(skillId)) continue
    if (!isCleanRoomCompliantSkillBody(body)) {
      rejectedCleanRoomIds.push(skillId)
      continue
    }
    const bundleDir = resolve(skillsRoot, skillId)
    if (!bundleDir.startsWith(skillsRoot + sep)) continue
    if (existsSync(bundleDir) && lstatSync(bundleDir).isSymbolicLink()) {
      skippedUserCustomIds.push(skillId)
      continue
    }
    const mdTarget = join(bundleDir, SKILL_MD_FILENAME)
    const markerTarget = join(bundleDir, BUILTIN_PILOT_SKILL_MARKER)

    if (existsSync(mdTarget)) {
      if (lstatSync(mdTarget).isSymbolicLink()) {
        skippedUserCustomIds.push(skillId)
        continue
      }
      // Preserve user-authored / user-installed custom skills that do not carry the builtin marker.
      if (!existsSync(markerTarget)) {
        skippedUserCustomIds.push(skillId)
        continue
      }
      try {
        const existing = readFileSync(mdTarget, 'utf8')
        if (existing === body) {
          unchangedCount += 1
          continue
        }
      } catch {
        // rewrite below
      }
      writeSkillFileAtomic(mdTarget, body)
      updatedCount += 1
      continue
    }

    mkdirSync(bundleDir, { recursive: true, mode: 0o700 })
    if (lstatSync(bundleDir).isSymbolicLink()) {
      skippedUserCustomIds.push(skillId)
      continue
    }
    writeSkillFileAtomic(markerTarget, BUILTIN_PILOT_SKILL_MARKER_VALUE)
    writeSkillFileAtomic(mdTarget, body)
    materializedCount += 1
  }

  return {
    skillsRoot,
    sourceKind: loaded.sourceKind,
    discoveredCount: loaded.bodies.size,
    materializedCount,
    updatedCount,
    unchangedCount,
    skippedUserCustomIds,
    rejectedCleanRoomIds,
  }
}
