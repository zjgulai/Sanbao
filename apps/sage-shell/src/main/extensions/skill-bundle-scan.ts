import { readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { unzipSync } from 'fflate'

import {
  MAX_SKILL_INSTALL_FILE_CHARS,
  MAX_SKILL_INSTALL_FILES,
  MAX_SKILL_INSTALL_TOTAL_CHARS,
  SKILL_INSTALL_PATH,
} from '../../appservice/contracts.js'
import { scanSkillContentSecurity } from '../../base/skill-ast-scanner.js'
import type { SourceAdmission, SourceAdmissionRefusal } from '../source/source-admission.js'

/**
 * BR-65 / RG03: main-side skill bundle scan. The renderer can no longer read
 * picked folders into wire bytes — Electron ≥32 removed `File.path` and the
 * privileged window has no preload — so the pick itself moved into main behind
 * `dialog.showOpenDialog`. This module walks the user-picked directory and
 * applies the same install grammar the renderer-side reader used to enforce:
 * bundle-relative `SKILL_INSTALL_PATH`, root `SKILL.md` required, per-file and
 * total char caps, oversized/empty entries skipped with named reasons. Every
 * kept file passes through the caller's admission — a protected-root hit
 * refuses the whole pick, never a silent skip.
 */

export type SkillBundleScanFailure =
  | 'skill-source-empty'
  | 'skill-manifest-missing'
  | 'skill-manifest-too-large'
  | 'skill-source-too-large'
  | 'skill-security-violation'
  | SourceAdmissionRefusal

export type SkillBundleScan =
  | {
    readonly ok: true
    readonly dirName: string
    readonly id: string | null
    readonly version: string
    /** bundle-relative path → admitted file (canonical path + main-read text + fingerprint). */
    readonly files: readonly { readonly rel: string, readonly admission: Extract<SourceAdmission, { state: 'admitted' }> }[]
    readonly skipped: readonly string[]
  }
  | { readonly ok: false, readonly code: SkillBundleScanFailure }

const SKILL_MANIFEST = 'SKILL.md'
const SKILL_ID = /^[a-z0-9][a-z0-9-]{0,62}$/u
/** Sanity screen only — admission enforces the wire bounds again. */
const MAX_PICKED_FILE_BYTES = 4 * 1024 * 1024
const MAX_WALK_ENTRIES = 1024
const MAX_WALK_DEPTH = 16

function skillIdCandidate(raw: string): string | null {
  const slug = raw.trim().toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 63)
  return SKILL_ID.test(slug) ? slug : null
}

function manifestHints(markdown: string): { readonly name?: string, readonly version?: string } {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(markdown)?.[1]
  if (block === undefined) return {}
  const field = (key: string): string | undefined => {
    const match = new RegExp(`^${key}:\\s*"?([^"\\n]+)"?\\s*$`, 'mu').exec(block)
    const value = match?.[1]?.trim()
    return value === undefined || value === '' ? undefined : value
  }
  const name = field('name')
  const version = field('version')
  return { ...(name === undefined ? {} : { name }), ...(version === undefined ? {} : { version }) }
}

interface WalkedFile { readonly rel: string, readonly abs: string, readonly size: number }

function walkBundle(dir: string): { files: WalkedFile[], nonFiles: string[], overflow: boolean } | null {
  const out: WalkedFile[] = []
  const skippedNonFiles: string[] = []
  const stack: { dir: string, rel: string, depth: number }[] = [{ dir, rel: '', depth: 0 }]
  let overflow = false
  while (stack.length > 0) {
    const current = stack.pop() as { dir: string, rel: string, depth: number }
    let entries
    try {
      entries = readdirSync(current.dir, { withFileTypes: true })
    } catch {
      return null
    }
    for (const entry of entries) {
      if (out.length >= MAX_WALK_ENTRIES) { overflow = true; break }
      const abs = join(current.dir, entry.name)
      const rel = current.rel === '' ? entry.name : `${current.rel}/${entry.name}`
      if (entry.isDirectory()) {
        if (current.depth + 1 > MAX_WALK_DEPTH) { overflow = true; break }
        stack.push({ dir: abs, rel, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile()) { skippedNonFiles.push(rel); continue }
      let size = 0
      try {
        size = statSync(abs).size
      } catch {
        skippedNonFiles.push(rel)
        continue
      }
      out.push({ rel, abs, size })
    }
    if (overflow) break
  }
  return { files: out.sort((a, b) => a.rel.localeCompare(b.rel)), nonFiles: skippedNonFiles, overflow }
}

/**
 * Scan a user-picked skill directory into an install candidate. `admit` is the
 * caller's source-admission read — it supplies contents AND the protected-root
 * verdict, so a denied path refuses the pick instead of being silently skipped.
 */
export function scanSkillBundleDir(
  dir: string,
  admit: (abs: string) => SourceAdmission,
): SkillBundleScan {
  const walked = walkBundle(dir)
  if (walked === null || (walked.files.length === 0 && !walked.overflow)) return { ok: false, code: 'skill-source-empty' }
  if (walked.overflow) return { ok: false, code: 'skill-source-too-large' }
  const dirName = basename(dir)
  const kept: { rel: string, admission: Extract<SourceAdmission, { state: 'admitted' }> }[] = []
  const skipped: string[] = [...walked.nonFiles]
  let manifest: { rel: string, admission: Extract<SourceAdmission, { state: 'admitted' }> } | null = null
  let totalChars = 0
  for (const file of walked.files) {
    const validRel = SKILL_INSTALL_PATH.test(file.rel) && !file.rel.split('/').includes('..')
    if (!validRel || (file.rel !== SKILL_MANIFEST && (file.size === 0 || file.size > MAX_PICKED_FILE_BYTES))) {
      skipped.push(file.rel)
      continue
    }
    const admission = admit(file.abs)
    if (admission.state === 'refused') return { ok: false, code: admission.code }
    const content = admission.text
    if (!scanSkillContentSecurity({ relativePath: file.rel, content }).ok) {
      return { ok: false, code: 'skill-security-violation' }
    }
    if (file.rel === SKILL_MANIFEST) {
      if (content.length === 0) return { ok: false, code: 'skill-manifest-missing' }
      if (content.length > MAX_SKILL_INSTALL_FILE_CHARS) return { ok: false, code: 'skill-manifest-too-large' }
      totalChars += content.length
      manifest = { rel: file.rel, admission }
      continue
    }
    if (content.length === 0 || content.length > MAX_SKILL_INSTALL_FILE_CHARS) {
      skipped.push(file.rel)
      continue
    }
    totalChars += content.length
    if (totalChars > MAX_SKILL_INSTALL_TOTAL_CHARS) return { ok: false, code: 'skill-source-too-large' }
    kept.push({ rel: file.rel, admission })
  }
  if (manifest === null) return { ok: false, code: 'skill-manifest-missing' }
  if (totalChars > MAX_SKILL_INSTALL_TOTAL_CHARS) return { ok: false, code: 'skill-source-too-large' }
  if (kept.length + 1 > MAX_SKILL_INSTALL_FILES) return { ok: false, code: 'skill-source-too-large' }
  const hints = manifestHints(manifest.admission.text)
  const id = (hints.name === undefined ? null : skillIdCandidate(hints.name)) ?? skillIdCandidate(dirName)
  return {
    ok: true,
    dirName,
    id,
    version: hints.version ?? '1.0.0',
    files: [{ rel: SKILL_MANIFEST, admission: manifest.admission }, ...kept],
    skipped,
  }
}

export interface ScannedSkillZipFile {
  readonly path: string
  readonly content: string
  readonly bytes: Buffer
}

export type SkillZipScan =
  | {
    readonly ok: true
    readonly archiveName: string
    readonly id: string | null
    readonly version: string
    readonly files: readonly ScannedSkillZipFile[]
    readonly skipped: readonly string[]
  }
  | { readonly ok: false; readonly code: SkillBundleScanFailure | 'skill-archive-invalid' }

const MAX_ZIP_BYTES = 2 * 1024 * 1024
const MAX_ZIP_UNCOMPRESSED_BYTES = 2 * 1024 * 1024
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })

function cleanZipEntryPath(rawPath: string): string | null {
  if (rawPath === '' || rawPath.includes('\u0000') || rawPath.includes('\\')) return null
  if (rawPath.startsWith('/')) return null
  const normalized = rawPath.replace(/\/+$/u, '')
  if (normalized === '') return null
  const parts = normalized.split('/')
  if (parts.some((seg) => seg === '' || seg === '.' || seg === '..')) return null
  return normalized
}

export function scanSkillBundleZip(
  zipBytes: Uint8Array,
  archiveName = 'bundle.zip',
): SkillZipScan {
  if (zipBytes.byteLength === 0 || zipBytes.byteLength > MAX_ZIP_BYTES) {
    return { ok: false, code: zipBytes.byteLength === 0 ? 'skill-source-empty' : 'skill-source-too-large' }
  }
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(zipBytes)
  } catch {
    return { ok: false, code: 'skill-archive-invalid' }
  }

  const rawFiles: { rel: string; data: Uint8Array }[] = []
  let uncompressedTotal = 0
  let entryCount = 0
  for (const [entryName, data] of Object.entries(entries)) {
    entryCount += 1
    if (entryCount > MAX_WALK_ENTRIES) return { ok: false, code: 'skill-source-too-large' }
    if (entryName.endsWith('/')) continue
    if (entryName.includes('..') || entryName.startsWith('/') || entryName.includes('\\') || entryName.includes('\u0000')) {
      return { ok: false, code: 'skill-archive-invalid' }
    }
    const clean = cleanZipEntryPath(entryName)
    if (clean === null) return { ok: false, code: 'skill-archive-invalid' }
    if (clean.startsWith('__MACOSX/') || clean === '.DS_Store' || clean.endsWith('/.DS_Store')) continue
    uncompressedTotal += data.byteLength
    if (uncompressedTotal > MAX_ZIP_UNCOMPRESSED_BYTES) {
      return { ok: false, code: 'skill-source-too-large' }
    }
    rawFiles.push({ rel: clean, data })
  }
  if (rawFiles.length === 0) return { ok: false, code: 'skill-source-empty' }

  const hasRootManifest = rawFiles.some((f) => f.rel === SKILL_MANIFEST)
  let stripped = rawFiles
  if (!hasRootManifest) {
    const firstSegments = new Set(rawFiles.map((f) => f.rel.split('/')[0]!))
    if (firstSegments.size === 1) {
      const top = [...firstSegments][0]!
      if (rawFiles.some((f) => f.rel === `${top}/${SKILL_MANIFEST}`)) {
        stripped = rawFiles.map((f) => ({
          rel: f.rel.slice(top.length + 1),
          data: f.data,
        }))
      }
    }
  }

  stripped.sort((a, b) => a.rel.localeCompare(b.rel))
  let manifest: ScannedSkillZipFile | null = null
  const kept: ScannedSkillZipFile[] = []
  const skipped: string[] = []
  let totalChars = 0

  for (const file of stripped) {
    if (!SKILL_INSTALL_PATH.test(file.rel) || file.rel.split('/').includes('..')) {
      skipped.push(file.rel)
      continue
    }
    if (file.data.byteLength === 0 || file.data.byteLength > MAX_PICKED_FILE_BYTES) {
      if (file.rel === SKILL_MANIFEST) return { ok: false, code: file.data.byteLength === 0 ? 'skill-manifest-missing' : 'skill-manifest-too-large' }
      skipped.push(file.rel)
      continue
    }
    let text: string
    try {
      text = UTF8_FATAL.decode(file.data)
    } catch {
      if (file.rel === SKILL_MANIFEST) return { ok: false, code: 'skill-manifest-missing' }
      skipped.push(file.rel)
      continue
    }
    if (!scanSkillContentSecurity({ relativePath: file.rel, content: text }).ok) {
      return { ok: false, code: 'skill-security-violation' }
    }
    if (file.rel === SKILL_MANIFEST) {
      if (text.length === 0) return { ok: false, code: 'skill-manifest-missing' }
      if (text.length > MAX_SKILL_INSTALL_FILE_CHARS) return { ok: false, code: 'skill-manifest-too-large' }
      totalChars += text.length
      if (totalChars > MAX_SKILL_INSTALL_TOTAL_CHARS) return { ok: false, code: 'skill-source-too-large' }
      manifest = { path: SKILL_MANIFEST, content: text, bytes: Buffer.from(file.data) }
      continue
    }
    if (text.length === 0 || text.length > MAX_SKILL_INSTALL_FILE_CHARS) {
      skipped.push(file.rel)
      continue
    }
    totalChars += text.length
    if (totalChars > MAX_SKILL_INSTALL_TOTAL_CHARS) return { ok: false, code: 'skill-source-too-large' }
    kept.push({ path: file.rel, content: text, bytes: Buffer.from(file.data) })
  }

  if (manifest === null) return { ok: false, code: 'skill-manifest-missing' }
  if (kept.length + 1 > MAX_SKILL_INSTALL_FILES) return { ok: false, code: 'skill-source-too-large' }
  const hints = manifestHints(manifest.content)
  const stem = archiveName.replace(/\.zip$/iu, '')
  const id = (hints.name === undefined ? null : skillIdCandidate(hints.name)) ?? skillIdCandidate(stem)
  return {
    ok: true,
    archiveName,
    id,
    version: hints.version ?? '1.0.0',
    files: [manifest, ...kept],
    skipped,
  }
}
