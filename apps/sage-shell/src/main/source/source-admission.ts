import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'

/**
 * BR-65 / RG03: main-owned source admission for byte-carrying knowledge writes.
 *
 * `document-import` and skill `install-extension` used to accept renderer-supplied
 * bytes with no provenance. This module is the single admission seam: main resolves
 * the claimed absolute source path itself, refuses anything inside the protected
 * data root, bounds the read, and returns the main-read text. Callers must use the
 * admitted text — never the renderer payload — as the content authority.
 */

export type SourceAdmissionRefusal =
  | 'source-path-invalid'
  | 'source-protected-root'
  | 'source-unreadable'
  | 'source-not-file'
  | 'source-too-large'

export type SourceAdmission =
  | {
    readonly state: 'admitted'
    readonly canonicalPath: string
    readonly text: string
    /** BR-65 token binding: digest/stat fingerprint of exactly the bytes main read. */
    readonly sha256: string
    readonly size: number
    readonly mtimeMs: number
  }
  | { readonly state: 'refused'; readonly code: SourceAdmissionRefusal }

/** Read bound: comfortably above the wire caps (300K import chars / 64K skill file
 *  chars) while keeping a hostile huge file from being fully buffered. */
const MAX_SOURCE_BYTES = 4 * 1024 * 1024

function isInsideRoot(canonical: string, root: string): boolean {
  return canonical === root || canonical.startsWith(root.endsWith(sep) ? root : root + sep)
}

/** Canonical protected-root set for source admission — realpath so symlinked
 *  data roots still deny. Falls back to resolve when the root does not exist yet. */
export function canonicalProtectedRoots(root: string): string[] {
  try { return [realpathSync(root)] } catch { return [resolve(root)] }
}

export function admitSourceFile(protectedRoots: readonly string[], absolutePath: string): SourceAdmission {
  if (typeof absolutePath !== 'string' || !isAbsolute(absolutePath) || absolutePath.length > 4096) {
    return { state: 'refused', code: 'source-path-invalid' }
  }
  let canonical: string
  try {
    canonical = realpathSync(absolutePath)
  } catch {
    return { state: 'refused', code: 'source-unreadable' }
  }
  if (protectedRoots.some((root) => isInsideRoot(canonical, root))) {
    return { state: 'refused', code: 'source-protected-root' }
  }
  let stats
  try {
    stats = statSync(canonical)
  } catch {
    return { state: 'refused', code: 'source-unreadable' }
  }
  if (!stats.isFile()) return { state: 'refused', code: 'source-not-file' }
  if (stats.size > MAX_SOURCE_BYTES) return { state: 'refused', code: 'source-too-large' }
  let bytes: Buffer
  try {
    bytes = readFileSync(canonical)
  } catch {
    return { state: 'refused', code: 'source-unreadable' }
  }
  return {
    state: 'admitted',
    canonicalPath: canonical,
    text: bytes.toString('utf8'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
    mtimeMs: stats.mtimeMs,
  }
}

/** Admit every bundle-relative source path; returns rel→main-read text or the first refusal. */
export function admitSourceFiles(
  protectedRoots: readonly string[],
  sources: Readonly<Record<string, string>>,
): { readonly state: 'admitted'; readonly files: readonly { readonly path: string, readonly content: string }[] }
  | { readonly state: 'refused'; readonly code: SourceAdmissionRefusal } {
  const files: { path: string, content: string }[] = []
  for (const rel of Object.keys(sources)) {
    const admitted = admitSourceFile(protectedRoots, sources[rel] as string)
    if (admitted.state === 'refused') return admitted
    files.push({ path: rel, content: admitted.text })
  }
  return { state: 'admitted', files }
}
