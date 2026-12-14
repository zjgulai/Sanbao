/**
 * T-W0-03 (ADR-0652 D7): the one path jail for main-process write and delete operations.
 *
 * Why it exists: `host/sage-fs.ts` denies *reads* of the protected Sage data roots through the
 * pin's `ctx.fs`, and `host/sage-sandbox.ts` denies reads through Seatbelt. Neither answers the
 * question a write or delete asks — "is this target strictly inside a root I am allowed to
 * touch?" — and no module in the tree provided that answer. `realpathSync` appeared in 18 files
 * with no shared helper, so every call site spelled containment its own way.
 *
 * The jail resolves the real path before deciding, so `../` traversal and a symlink pointing out
 * of the root are the same case: both resolve to a canonical target outside the allowed roots.
 *
 * Scope, stated honestly: this guards the call sites that adopt it. It is not a process-wide
 * syscall filter, and it does not cover `grep`/`glob`, which run through `ctx.subprocess`.
 */
import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, resolve, sep } from 'node:path'

import { isUnderRoot } from '../../profile/root-identity.js'

export type PathJailCode =
  | 'path-jail-not-absolute'
  | 'path-jail-not-allowed'
  | 'path-jail-unresolvable'

export class PathJailError extends Error {
  readonly code: PathJailCode
  readonly target: string
  readonly allowedRoots: readonly string[]

  constructor(code: PathJailCode, target: string, allowedRoots: readonly string[]) {
    super(`${code}: ${target}`)
    this.name = 'PathJailError'
    this.code = code
    this.target = target
    this.allowedRoots = allowedRoots
  }
}

export interface PathJailInput {
  /** `$SAGE_ROOT` plus any explicitly authorized workspace. Must already be canonical. */
  readonly allowedRoots: readonly string[]
  /** Injectable for tests; defaults to `fs.realpathSync`. */
  readonly realpath?: (path: string) => string
}

/**
 * Canonical spelling of `target`, resolving every symlink on the way.
 *
 * When the target does not exist yet (a write that creates it) the deepest existing ancestor is
 * resolved and the remaining segments are appended. A dangling symlink still resolves through
 * its own real path, so a link pointing outside the root cannot smuggle a write.
 */
function canonicalTarget(target: string, realpath: (path: string) => string): string {
  const pending: string[] = []
  let current = resolve(target)
  for (;;) {
    try {
      const canonical = realpath(current)
      return pending.length === 0 ? canonical : resolve(canonical, ...[...pending].reverse())
    } catch {
      const parent = dirname(current)
      // The filesystem root has no parent: the target is unresolvable, never "allowed".
      if (parent === current) throw new PathJailError('path-jail-unresolvable', target, [])
      pending.push(current.slice(parent.length + sep.length))
      current = parent
    }
  }
}

/**
 * Assert that `target` is strictly inside one of `allowedRoots` after symlink resolution.
 *
 * Throws `PathJailError` on every refusal — the caller never receives a boolean it can ignore.
 * `target` may not exist yet; the nearest existing ancestor decides containment.
 */
export function assertSafePath(target: string, input: PathJailInput): string {
  if (typeof target !== 'string' || target === '' || !isAbsolute(target)) {
    throw new PathJailError('path-jail-not-absolute', target, input.allowedRoots)
  }
  const roots = input.allowedRoots
  if (roots.length === 0) throw new PathJailError('path-jail-not-allowed', target, roots)

  const realpath = input.realpath ?? realpathSync
  const canonical = canonicalTarget(target, realpath)
  // The roots must be canonical too: a symlinked root would otherwise compare spellings, not paths.
  const canonicalRoots = roots.map((root) => {
    try {
      return realpath(root)
    } catch {
      return resolve(root)
    }
  })
  if (canonicalRoots.some((root) => isUnderRoot(canonical, root))) return canonical
  throw new PathJailError('path-jail-not-allowed', target, roots)
}

/** Non-throwing form for call sites that must report a verdict instead of throwing. */
export function checkSafePath(
  target: string,
  input: PathJailInput,
): { readonly ok: true; readonly canonical: string } | { readonly ok: false; readonly code: PathJailCode } {
  try {
    return { ok: true, canonical: assertSafePath(target, input) }
  } catch (error) {
    if (error instanceof PathJailError) return { ok: false, code: error.code }
    throw error
  }
}
