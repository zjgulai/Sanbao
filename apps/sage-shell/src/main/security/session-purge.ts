/**
 * T-W0-03 (ADR-0652 D7): physical cleanup on Logto logout and token revocation.
 *
 * `main/authority/token-vault-persistence.ts` already unlinks the sealed session file on
 * `signOut()` and `clearIfCurrent()`. That is the credential half. This module is the other
 * half — the residue a logout leaves behind: temporary session cache files, in-memory unsealed
 * material, and preview artifacts that were never archived.
 *
 * The contract is physical, not logical: `purgeSessionResidue` reports how many paths it
 * actually removed and how many it could not. A path that fails to delete is reported, never
 * silently skipped, because "logout succeeded" must not cover a file still on disk.
 */
import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { assertSafePath } from './path-jail.js'

export type PurgeReason = 'logout' | 'token-revoked' | 'account-switch'

export interface PurgeSessionResidueInput {
  readonly reason: PurgeReason
  /** Canonical `$SAGE_ROOT`. Every deletion must resolve inside it. */
  readonly sageRoot: string
  /** Directories holding temporary session cache, relative to `sageRoot`. */
  readonly cacheDirs: readonly string[]
  /** Clears in-memory unsealed credentials. Returns true when the store is now empty. */
  readonly clearMemory?: () => boolean
  /** Injectable for tests; defaults to `fs.rmSync`. */
  readonly remove?: (path: string) => void
  /** Optional callback triggered once residue cleanup finishes for account-switch sync. */
  readonly onAccountPurged?: (result: PurgeSessionResidueResult) => void
}

export interface PurgeSessionResidueResult {
  readonly reason: PurgeReason
  readonly removedPaths: readonly string[]
  /** Paths that still exist after the purge. Non-empty means the purge is incomplete. */
  readonly failedPaths: readonly { readonly path: string; readonly code: string }[]
  readonly memoryCleared: boolean
  /** True only when nothing was left behind and the memory store is empty. */
  readonly complete: boolean
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function listEntries(dir: string): readonly string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/**
 * Remove every entry of every cache directory, plus any in-memory material.
 *
 * Each deletion goes through `assertSafePath`, so a symlinked cache entry pointing outside
 * `$SAGE_ROOT` is refused rather than followed. A refusal is recorded in `failedPaths` — the
 * caller must treat a non-empty list as an incomplete purge.
 */
export function purgeSessionResidue(input: PurgeSessionResidueInput): PurgeSessionResidueResult {
  const remove = input.remove ?? ((path: string) => { rmSync(path, { recursive: true, force: true }) })
  const removedPaths: string[] = []
  const failedPaths: { path: string; code: string }[] = []

  for (const dir of input.cacheDirs) {
    let canonicalDir: string
    try {
      canonicalDir = assertSafePath(join(input.sageRoot, dir), { allowedRoots: [input.sageRoot] })
    } catch (error) {
      failedPaths.push({ path: join(input.sageRoot, dir), code: error instanceof Error ? error.name : 'path-jail' })
      continue
    }
    if (!isDirectory(canonicalDir)) continue
    for (const entry of listEntries(canonicalDir)) {
      const target = join(canonicalDir, entry)
      try {
        const canonicalTarget = assertSafePath(target, { allowedRoots: [input.sageRoot] })
        remove(canonicalTarget)
        removedPaths.push(canonicalTarget)
      } catch (error) {
        const code = error instanceof Error ? error.name : 'remove-failed'
        failedPaths.push({ path: target, code })
      }
    }
  }

  let memoryCleared = true
  if (input.clearMemory !== undefined) {
    try {
      memoryCleared = input.clearMemory()
    } catch {
      memoryCleared = false
    }
  }

  const result: PurgeSessionResidueResult = {
    reason: input.reason,
    removedPaths,
    failedPaths,
    memoryCleared,
    complete: failedPaths.length === 0 && memoryCleared,
  }
  input.onAccountPurged?.(result)
  return result
}
