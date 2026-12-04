/**
 * BR-67 (RG01): canonical data-root identification and the one protected-root set
 * every in-process consumer shares.
 *
 * Classification is evidence-based: the configured formal root, the configured trial
 * root, a valid trial marker, or a non-empty directory (legacy-unbound). A directory
 * whose identity cannot be established (unreadable, invalid marker, unresolvable
 * canonical path) answers `migration-required` — never a name-based guess.
 */
import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import { isAbsolute, resolve, sep } from 'node:path'

import { readTrialRootMarker } from './trial-root-marker.js'

export type DataRootShape = 'formal' | 'trial' | 'legacy-unbound' | 'ordinary' | 'migration-required'

export interface DataRootIdentity {
  readonly shape: DataRootShape
  /** Canonical (realpath) spelling, or null when the path does not exist / cannot be resolved. */
  readonly canonical: string | null
  /** Named evidence for `migration-required`; absent otherwise. */
  readonly reason?: string
}

/** Canonical spelling of an existing path, or null. Relative input never resolves. */
export function canonicalRootOf(candidate: string): string | null {
  if (typeof candidate !== 'string' || candidate === '' || !isAbsolute(candidate)) return null
  try {
    return realpathSync(candidate)
  } catch {
    return null
  }
}

/** True when `target` equals `root` or lies beneath it. Both must already be canonical. */
export function isUnderRoot(target: string, root: string): boolean {
  return target === root || target.startsWith(root.endsWith(sep) ? root : root + sep)
}

/**
 * The shared protected-root set (formal + trial + explicitly admitted legacy roots).
 * Canonical so a symlinked data root still denies; an absent root falls back to its
 * resolved spelling, matching `canonicalProtectedRoots` for source admission.
 */
export function collectProtectedRoots(input: {
  readonly formalRoot: string
  readonly trialRoot?: string
  readonly legacyRoots?: readonly string[]
}): string[] {
  const roots = new Set<string>()
  for (const candidate of [input.formalRoot, input.trialRoot, ...(input.legacyRoots ?? [])]) {
    if (candidate === undefined) continue
    roots.add(canonicalRootOf(candidate) ?? resolve(candidate))
  }
  return [...roots].sort()
}

/** Classify one candidate data root against the configured roots. */
export function classifyDataRoot(
  candidate: string,
  input: { readonly formalRoot: string, readonly trialRoot?: string },
): DataRootIdentity {
  const canonical = canonicalRootOf(candidate)
  if (canonical === null) {
    try {
      lstatSync(candidate)
      // Exists but cannot be canonicalized: do not guess by directory name.
      return { shape: 'migration-required', canonical: null, reason: 'unresolvable' }
    } catch {
      return { shape: 'ordinary', canonical: null, reason: 'absent' }
    }
  }
  let stats
  try {
    stats = lstatSync(canonical)
  } catch {
    return { shape: 'migration-required', canonical, reason: 'unreadable' }
  }
  if (!stats.isDirectory()) return { shape: 'migration-required', canonical, reason: 'not-a-directory' }

  const formal = canonicalRootOf(input.formalRoot) ?? resolve(input.formalRoot)
  if (canonical === formal) return { shape: 'formal', canonical }
  if (input.trialRoot !== undefined) {
    const trial = canonicalRootOf(input.trialRoot) ?? resolve(input.trialRoot)
    if (canonical === trial) return { shape: 'trial', canonical }
  }
  const marker = readTrialRootMarker(canonical)
  if (marker.state === 'trial') return { shape: 'trial', canonical }
  if (marker.state === 'invalid') return { shape: 'migration-required', canonical, reason: `marker-${marker.reason}` }

  let entries: string[]
  try {
    entries = readdirSync(canonical)
  } catch {
    return { shape: 'migration-required', canonical, reason: 'unreadable' }
  }
  // Finder metadata alone does not make a directory an owned data root.
  if (entries.some((name) => name !== '.DS_Store')) return { shape: 'legacy-unbound', canonical }
  return { shape: 'ordinary', canonical }
}
