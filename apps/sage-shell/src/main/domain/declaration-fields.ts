/** Field predicates shared by the device-local Source declaration files (schedule bindings,
 *  watch rules, webhook sources) and local file-drop watchers. A declaration is plain JSON the
 *  user wrote; each field is checked and normalized with one of these before acceptance. */
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, basename, join, resolve } from 'node:path'

export interface AdoptablePathOptions {
  readonly homeDir?: string
  readonly sageRoot?: string | null
}

/** `null`, or a string no longer than `max`. */
export const nullableString = (value: unknown, max = 512): value is string | null =>
  value === null || (typeof value === 'string' && value.length <= max)

const MAX_PATH_LENGTH = 4096

/** Exact root directories that may never be watched or adopted directly. */
const BLOCKED_EXACT_ROOTS: ReadonlySet<string> = new Set([
  '/',
  '/private',
  '/Users',
  '/home',
  '/tmp',
  '/private/tmp',
  '/var',
  '/private/var',
])

/** System directory trees whose entire contents are off-limits. */
const BLOCKED_SYSTEM_TREES: readonly string[] = [
  '/etc',
  '/private/etc',
  '/System',
  '/usr',
  '/bin',
  '/sbin',
  '/Library',
  '/dev',
  '/proc',
  '/sys',
]

function isSameOrInside(candidate: string, root: string): boolean {
  if (root === '/') return true
  const clean = root.endsWith('/') ? root.slice(0, -1) : root
  return candidate === clean || candidate.startsWith(`${clean}/`)
}

function isStrictlyInside(candidate: string, root: string): boolean {
  const clean = root.endsWith('/') ? root.slice(0, -1) : root
  return candidate.startsWith(`${clean}/`) && candidate.length > clean.length + 1
}

function resolveDeepestRealPath(lexicalPath: string): string {
  const tail: string[] = []
  let current = lexicalPath
  for (let depth = 0; depth < 128; depth += 1) {
    if (existsSync(current)) {
      try {
        const realBase = realpathSync(current)
        return tail.length === 0 ? realBase : resolve(realBase, ...tail.reverse())
      } catch {
        break
      }
    }
    const parent = dirname(current)
    if (parent === current) break
    tail.push(basename(current))
    current = parent
  }
  return lexicalPath
}

function allowedTempRoots(): readonly string[] {
  const rawTmp = resolve(tmpdir())
  const roots = new Set<string>([rawTmp])
  try {
    roots.add(realpathSync(rawTmp))
  } catch {
    // Keep lexical tmpdir when realpath is unavailable.
  }
  return [...roots]
}

function isBlockedSystemPath(candidate: string, tempRoots: readonly string[]): boolean {
  if (BLOCKED_EXACT_ROOTS.has(candidate)) return true
  for (const tree of BLOCKED_SYSTEM_TREES) {
    if (isSameOrInside(candidate, tree)) return true
  }
  if (isSameOrInside(candidate, '/var') || isSameOrInside(candidate, '/private/var')) {
    const inOsTemp = tempRoots.some((tmpRoot) => isStrictlyInside(candidate, tmpRoot))
    if (!inOsTemp) return true
  }
  return false
}

function isBlockedSageRoot(candidate: string, sageRoot: string | null | undefined): boolean {
  if (typeof sageRoot !== 'string' || sageRoot.trim() === '' || sageRoot.includes('\u0000')) return false
  const lexicalRoot = resolve(sageRoot)
  if (isSameOrInside(candidate, lexicalRoot)) return true
  const realRoot = resolveDeepestRealPath(lexicalRoot)
  return isSameOrInside(candidate, realRoot)
}

function hasExplicitSymlinkInChain(lexicalPath: string, stopAt?: string): boolean {
  let current = lexicalPath
  const stopClean = stopAt !== undefined ? resolve(stopAt) : undefined
  for (let depth = 0; depth < 128; depth += 1) {
    if (stopClean !== undefined && current === stopClean) return false
    try {
      const lst = lstatSync(current)
      if (lst.isSymbolicLink()) {
        // Ignore macOS root firmlinks (/var -> private/var, /tmp -> private/tmp) when caller passed them directly.
        if (current === '/var' || current === '/tmp') return false
        return true
      }
    } catch {
      // Non-existent leaf segment; continue checking existing ancestors.
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return false
}

/**
 * Safely expand `~` or leading `~/` to `os.homedir()` (or `options.homeDir`) and return a
 * validated absolute path, or `null` when unsafe.
 *
 * Blocks:
 * - NUL bytes, empty strings, paths > 4096 chars, relative paths, `~otheruser`
 * - Any `..` traversal segment
 * - System roots (`/`, `/etc`, `/private/etc`, `/System`, `/usr`, `/bin`, `/sbin`, `/Library`, `/var`)
 * - `$SAGE_ROOT` and its internal private subdirectories when `options.sageRoot` is supplied
 */
export function expandAdoptablePath(value: unknown, options?: AdoptablePathOptions): string | null {
  if (typeof value !== 'string' || value === '' || value.includes('\u0000') || value.length > MAX_PATH_LENGTH) {
    return null
  }
  const segments = value.split(/[\\/]/u)
  if (segments.some((seg) => seg === '..')) return null

  const rawHome = options?.homeDir ?? homedir()
  if (typeof rawHome !== 'string' || !rawHome.startsWith('/') || rawHome.includes('\u0000')) {
    return null
  }
  const cleanHome = resolve(rawHome)

  let lexical: string
  let underHomeStop: string | undefined
  if (value === '~') {
    lexical = cleanHome
    underHomeStop = cleanHome
  } else if (value.startsWith('~/')) {
    const sub = value.slice(2)
    lexical = sub === '' ? cleanHome : resolve(cleanHome, join('.', sub))
    underHomeStop = cleanHome
  } else if (value.startsWith('/')) {
    lexical = resolve(value)
  } else {
    return null
  }

  if (lexical.length > MAX_PATH_LENGTH) return null

  const realCandidate = resolveDeepestRealPath(lexical)
  if (realCandidate.length > MAX_PATH_LENGTH) return null

  const tempRoots = allowedTempRoots()
  if (isBlockedSystemPath(lexical, tempRoots) || isBlockedSystemPath(realCandidate, tempRoots)) {
    return null
  }
  if (isBlockedSageRoot(lexical, options?.sageRoot) || isBlockedSageRoot(realCandidate, options?.sageRoot)) {
    return null
  }

  if (existsSync(lexical) && hasExplicitSymlinkInChain(lexical, underHomeStop)) {
    try {
      const resolvedReal = realpathSync(lexical)
      if (
        resolvedReal.length > MAX_PATH_LENGTH
        || isBlockedSystemPath(resolvedReal, tempRoots)
        || isBlockedSageRoot(resolvedReal, options?.sageRoot)
      ) {
        return null
      }
      return resolvedReal
    } catch {
      return null
    }
  }

  return lexical
}

/** An absolute or `~` / `~/` path a Source may hand to adoption/watch: safe, bounded, non-system. */
export const adoptablePath = (value: unknown, options?: AdoptablePathOptions): value is string =>
  expandAdoptablePath(value, options) !== null
