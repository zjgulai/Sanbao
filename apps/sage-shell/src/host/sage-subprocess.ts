/** BR-66 search leg: the packaged ripgrep runs as a plain `ctx.subprocess.spawn` call
 *  (`dsh-tool-fs-search`), which never passes through `ctx.sandbox.confine` — so the
 *  `ctx.fs` read guard alone cannot stop `grep`/`glob` from reading the Sage data root.
 *
 *  This wraps only ripgrep-shaped spawns with the same single Seatbelt layer the BR-63
 *  provider and BR-64 MCP wrap use. Already-confined argv (`sandbox-exec ...`) is left
 *  alone: nesting Seatbelt is a kernel-level failure (BR-55 E1), and hooks/MCP/PTY reach
 *  this seam already wrapped.
 */
import { basename } from 'node:path'

import { buildSageSeatbeltProfile, sageWritableRoots, seatbeltConfinedArgv, SANDBOX_EXEC } from '../profile/sage-seatbelt.js'

/** Service shape used here only; the pin package cannot be imported by the shell. */
interface SubprocessService {
  spawn?: (spec: SpawnSpec) => unknown
}

interface SpawnSpec {
  readonly argv: readonly string[]
  readonly cwd?: string
}

type Spawn = (spec: SpawnSpec) => unknown

const RIPGREP_PROGRAM = /^(?:rg|ripgrep)(?:\.exe)?$/u

function isRipgrep(program: string): boolean {
  return RIPGREP_PROGRAM.test(basename(program))
}

export function installSageSubprocessGuard(
  ctx: { readonly subprocess?: SubprocessService; get?: (name: string) => unknown },
  input: { readonly protectedRoots: readonly string[] },
): boolean {
  const holder = ctx as unknown as { readonly subprocess?: SubprocessService; get?: (name: string) => unknown }
  let service = holder.subprocess
  if (service === undefined) {
    try {
      service = holder.get?.('subprocess') as SubprocessService | undefined
    } catch {
      service = undefined
    }
  }
  // A profile without the subprocess service has no search consumers to confine.
  if (service === undefined || typeof service.spawn !== 'function') return false
  const original = service.spawn.bind(service) as Spawn
  service.spawn = (spec: SpawnSpec) => {
    const [program] = spec.argv
    if (program === undefined || program === SANDBOX_EXEC || !isRipgrep(program)) return original(spec)
    const profile = buildSageSeatbeltProfile({
      readDenyRoots: input.protectedRoots,
      writableRoots: sageWritableRoots({ mode: 'workspace-write', workspaceRoot: spec.cwd ?? process.cwd() }),
    })
    return original({ ...spec, argv: seatbeltConfinedArgv(spec.argv, profile) })
  }
  return true
}
