/** BR-66 + SANBAO-40a: the Sage-owned `ctx.fs` guard.
 *
 *  Applied to the live `ctx.fs` service right after `boot()` returns and before the
 *  host serves any request. The shipped `SandboxedFileSystem` keeps its write fence
 *  untouched; read methods (`stat`/`lstat`/`read*`/`listDir`) and write/edit methods
 *  (`writeText`/`editText`) all deny canonical paths inside the protected Sage data roots.
 *  Patching the instance (not the class) keeps pin code and types untouched — the shell
 *  package does not depend on the pin fs packages.
 *
 *  Scope: this covers every `ctx.fs` consumer (agent file tools, working directory,
 *  workspace changes, session media references). `grep`/`glob` run through
 *  `ctx.subprocess` and are covered by the Seatbelt guard in `sage-subprocess.ts`.
 */
import type { Context } from '@deepseek-ai/cordis'

import { isUnderRoot } from '../profile/root-identity.js'

type FsService = Record<string, unknown>

const GUARDED_METHODS = [
  'stat',
  'lstat',
  'readText',
  'streamText',
  'readBytes',
  'readByteRange',
  'listDir',
  'writeText',
  'editText',
] as const

function targetKeyOf(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null
  const key = (value as { readonly targetKey?: unknown }).targetKey
  return typeof key === 'string' && key.length > 0 ? key : null
}

/** Throw the pin's own denial code so callers treat it exactly like a sandbox refusal. */
function deny(message: string): never {
  const error = new Error(message) as Error & { code?: string }
  error.name = 'FsError'
  error.code = 'FS_SANDBOX_DENIED'
  throw error
}

/**
 * Install the guard on the live service. `protectedRoots` must already be canonical
 * (the caller realpaths the Sage data root); a root-set change means a new boot.
 */
export function installSageFsGuard(ctx: Context, input: { readonly protectedRoots: readonly string[] }): boolean {
  const denyRoots = [...new Set(input.protectedRoots)]
  const holder = ctx as unknown as { readonly fs?: FsService; get?: (name: string) => unknown }
  let fs = holder.fs
  if (fs === undefined) {
    try { fs = holder.get?.('fs') as FsService | undefined } catch { fs = undefined }
  }
  // A profile without the fs service has no ctx.fs consumers, so nothing can read the root here.
  if (fs === undefined) return false
  const check = (target: unknown): void => {
    const key = targetKeyOf(target)
    if (key !== null && denyRoots.some((root) => isUnderRoot(key, root))) {
      deny('target is inside the Sage data root')
    }
  }
  const originalResolve = fs.resolve as ((...args: unknown[]) => Promise<unknown>) | undefined
  if (typeof originalResolve === 'function') {
    fs.resolve = async (...args: unknown[]) => {
      const target = await originalResolve.apply(fs, args)
      check(target)
      return target
    }
  }
  for (const method of GUARDED_METHODS) {
    const original = fs[method] as ((...args: unknown[]) => Promise<unknown>) | undefined
    if (typeof original !== 'function') continue
    fs[method] = async (...args: unknown[]) => {
      check(args[0])
      return original.apply(fs, args)
    }
  }
  return true
}
