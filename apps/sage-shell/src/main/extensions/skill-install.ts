import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

import { scanSkillBundleZip, type SkillZipScan } from './skill-bundle-scan.js'

/**
 * W9-B-2 / ADR-0517 D2: skill bundle materialization.
 *
 * The runtime discovers skills under `$DSH_HOME/skills` (skill-filesystem user-dsh root,
 * `includeDefaultRoots` + `watch`). Sage owns `paths.harnessHome` as the only `DSH_HOME`
 * the harness child receives, so `<harnessHome>/skills/<id>/` is the one authoritative
 * install root — no cordis config or profile patch is needed.
 *
 * A skill body is real only when `SKILL.md` (directory bundle) exists on disk. Declaration
 * rows in `extensions/skills.json` remain receipts; the roster filters by this existence
 * check so a receipt never claims invocability.
 */

const SKILL_ID = /^[a-z0-9][a-z0-9-]{0,62}$/u
const MAX_BUNDLE_FILES = 32
const MAX_FILE_CHARS = 131_072
const MAX_TOTAL_CHARS = 524_288

export interface SkillInstallFile {
  readonly path: string
  readonly content: string
}

export type SkillInstallOutcome =
  | { readonly state: 'installed' }
  | { readonly state: 'refused'; readonly code: 'skill-id-refused' | 'skill-path-refused' | 'skill-files-refused' }
  | { readonly state: 'unavailable'; readonly code: 'skill-write-unavailable' }

function bundleDir(harnessHome: string, skillId: string): string | null {
  if (!SKILL_ID.test(skillId)) return null
  return join(harnessHome, 'skills', skillId)
}

/** True when `<harnessHome>/skills/<id>/SKILL.md` exists — the runtime-discoverable body. */
export function skillBodyExists(harnessHome: string, skillId: string): boolean {
  const dir = bundleDir(harnessHome, skillId)
  return dir !== null && existsSync(join(dir, 'SKILL.md'))
}

/**
 * Materialize a skill bundle into the runtime-discovered root.
 * Files are written per-file via tmp+rename so a reader never sees a partial file;
 * unknown pre-existing files in the bundle dir are left untouched (idempotent reinstall).
 */
export function installSkillFiles(harnessHome: string, skillId: string, files: readonly SkillInstallFile[]): SkillInstallOutcome {
  const dir = bundleDir(harnessHome, skillId)
  if (dir === null) return { state: 'refused', code: 'skill-id-refused' }
  if (files.length === 0 || files.length > MAX_BUNDLE_FILES) return { state: 'refused', code: 'skill-files-refused' }
  let totalChars = 0
  const targets: { readonly absolute: string, readonly content: string, readonly segments: readonly string[] }[] = []
  for (const file of files) {
    if (file.content.length === 0 || file.content.length > MAX_FILE_CHARS) return { state: 'refused', code: 'skill-files-refused' }
    totalChars += file.content.length
    if (totalChars > MAX_TOTAL_CHARS) return { state: 'refused', code: 'skill-files-refused' }
    const segments = file.path.split('/')
    if (segments.some((s) => s === '' || s === '.' || s === '..')) return { state: 'refused', code: 'skill-path-refused' }
    const absolute = resolve(dir, file.path)
    if (!absolute.startsWith(dir + sep)) return { state: 'refused', code: 'skill-path-refused' }
    targets.push({ absolute, content: file.content, segments })
  }
  const hasManifest = files.some((file) => file.path === 'SKILL.md') || skillBodyExists(harnessHome, skillId)
  if (!hasManifest) return { state: 'refused', code: 'skill-files-refused' }
  try {
    if (existsSync(dir) && lstatSync(dir).isSymbolicLink()) return { state: 'refused', code: 'skill-path-refused' }
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (lstatSync(dir).isSymbolicLink()) return { state: 'refused', code: 'skill-path-refused' }
    for (const target of targets) {
      let curDir = dir
      for (let idx = 0; idx < target.segments.length - 1; idx += 1) {
        curDir = join(curDir, target.segments[idx]!)
        if (existsSync(curDir) && lstatSync(curDir).isSymbolicLink()) return { state: 'refused', code: 'skill-path-refused' }
        mkdirSync(curDir, { recursive: true, mode: 0o700 })
        if (lstatSync(curDir).isSymbolicLink()) return { state: 'refused', code: 'skill-path-refused' }
      }
      if (existsSync(target.absolute) && lstatSync(target.absolute).isSymbolicLink()) {
        return { state: 'refused', code: 'skill-path-refused' }
      }
    }
    for (const target of targets) {
      const relPath = target.segments.join('/')
      const isExecutableScript = relPath.startsWith('scripts/')
        || /\.(?:py|sh)$/iu.test(relPath)
        || target.content.startsWith('#!')
      const tmp = `${target.absolute}.tmp-${process.pid}`
      writeFileSync(tmp, target.content, { mode: isExecutableScript ? 0o700 : 0o600 })
      renameSync(tmp, target.absolute)
    }
  } catch {
    return { state: 'unavailable', code: 'skill-write-unavailable' }
  }
  return { state: 'installed' }
}

/**
 * Scan and install a `.zip` multi-file skill archive (`SKILL.md` + `scripts/*.py` etc.)
 * into `$DSH_HOME/skills/<id>/`.
 */
export function installSkillZipArchive(
  harnessHome: string,
  skillIdHint: string | null,
  zipBytes: Uint8Array,
): SkillInstallOutcome & { readonly skillId?: string; readonly scanCode?: string } {
  const scan: SkillZipScan = scanSkillBundleZip(zipBytes, skillIdHint ?? 'bundle.zip')
  if (!scan.ok) {
    return {
      state: 'refused',
      code: scan.code === 'skill-archive-invalid' || scan.code === 'skill-manifest-missing'
        ? 'skill-path-refused'
        : 'skill-files-refused',
      scanCode: scan.code,
    }
  }
  const skillId = (skillIdHint !== null && SKILL_ID.test(skillIdHint) ? skillIdHint : scan.id) ?? ''
  if (!SKILL_ID.test(skillId)) return { state: 'refused', code: 'skill-id-refused' }
  const outcome = installSkillFiles(harnessHome, skillId, scan.files.map((file) => ({ path: file.path, content: file.content })))
  return outcome.state === 'installed' ? { ...outcome, skillId } : outcome
}

export type SkillUninstallOutcome =
  | { readonly state: 'removed' }
  | { readonly state: 'refused'; readonly code: 'skill-id-refused' | 'skill-path-refused' }
  | { readonly state: 'unavailable'; readonly code: 'skill-write-unavailable' }

/**
 * S02: Remove a materialized skill bundle from `<harnessHome>/skills/<id>/`.
 * Refuses invalid ids or symlinked directories; an already-absent directory is idempotent `'removed'`.
 */
export function uninstallSkillFiles(harnessHome: string, skillId: string): SkillUninstallOutcome {
  const dir = bundleDir(harnessHome, skillId)
  if (dir === null) return { state: 'refused', code: 'skill-id-refused' }
  const skillsRoot = resolve(harnessHome, 'skills')
  const resolvedDir = resolve(dir)
  if (!resolvedDir.startsWith(skillsRoot + sep)) return { state: 'refused', code: 'skill-path-refused' }
  try {
    const st = lstatSync(resolvedDir)
    if (st.isSymbolicLink() || !st.isDirectory()) return { state: 'refused', code: 'skill-path-refused' }
    rmSync(resolvedDir, { recursive: true, force: true })
    return { state: 'removed' }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'removed' }
    return { state: 'unavailable', code: 'skill-write-unavailable' }
  }
}
