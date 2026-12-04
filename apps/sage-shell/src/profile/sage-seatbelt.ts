/** BR-63/BR-64: the single SBPL Seatbelt profile generator and `sandbox-exec` argv
 *  wrapper shared by the Sage-owned `ctx.sandbox` provider (host/sage-sandbox.ts)
 *  and the MCP stdio save-time wrap (main/extensions/mcp.ts).
 *
 *  Writable-root derivation mirrors `@deepseek-ai/dsh-sandbox` `writableRoots()`
 *  semantics exactly — canonical workspace root plus explicit grants plus the host
 *  `/tmp` and per-user temp dir under `workspace-write`, nothing under `read-only`.
 *  The mirror exists because the Electron main process cannot import seed packages;
 *  parity with the pin helper is pinned by test/sage-seatbelt.spec.ts.
 *
 *  The generated profile is one SBPL document: `(allow default)` keeps every
 *  non-denied operation working, `(deny file-read* …)` removes the protected Sage
 *  data roots from the readable set (the BR-55 E6 / BR-56 production-seam proven
 *  shape), and `(deny file-write*)` plus the writable-root allows reproduce the
 *  provider's write contract. Seatbelt evaluates rules in order, so every deny
 *  precedes the allows that carve its exceptions.
 */
import { realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { relative, sep } from 'node:path'

const SEATBELT_EXTRA_ROOT_MAX_LEN = 512
const SEATBELT_SYSTEM_EXACT_ROOTS = [
  '/',
  '/System',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/private/etc',
  '/Library',
  '/Applications',
] as const

export type SeatbeltExtraRootValidation =
  | { readonly ok: true; readonly physical: string }
  | {
    readonly ok: false
    readonly code:
      | 'mcp-writable-root-forbidden'
      | 'mcp-writable-root-invalid'
      | 'mcp-writable-root-symlink'
    readonly path: string
  }

/** Absolute path of the macOS Seatbelt runner (same binary the pin provider execs). */
export const SANDBOX_EXEC = '/usr/bin/sandbox-exec'

/** stderr substrings a Seatbelt-denied file effect produces (pin `DENIAL_SIGNATURES.seatbelt`). */
export const SEATBELT_DENIAL_SIGNATURES: readonly string[] = ['operation not permitted']

/** Runner-owned fatal diagnostics for sandbox-exec (pin `RUNNER_FAILURE_RULES.seatbelt`). */
export const SEATBELT_RUNNER_FAILURE_RULES: readonly { readonly fatalSignatures: readonly string[] }[] = [
  { fatalSignatures: ['sandbox-exec: '] },
]

/** Thrown when confinement cannot be provided; mirrors pin `SandboxUnavailableError` (code SANDBOX_UNAVAILABLE). */
export class SageSandboxUnavailableError extends Error {
  readonly code = 'SANDBOX_UNAVAILABLE'
  constructor(mode: string, detail?: string) {
    super(
      `sandbox mode "${mode}" is requested but the Sage seatbelt backend is unusable on this host; refusing to run the command unconfined.`
        + (detail === undefined ? '' : ` Runner failure: ${detail}`),
    )
    this.name = 'SandboxUnavailableError'
  }
}

/** Thrown when a granted directory cannot be enforced; mirrors pin `SandboxInvalidRootError` (code SANDBOX_INVALID_ROOT). */
export class SageSandboxInvalidRootError extends Error {
  readonly code = 'SANDBOX_INVALID_ROOT'
  constructor(path: string, detail: string, subject = 'additional writable directory') {
    super(`Invalid ${subject} ${JSON.stringify(path)}: ${detail}`)
    this.name = 'SandboxInvalidRootError'
  }
}

/** The per-call file-effect policy shape `confine()` receives (pin `SandboxExecutionPolicy` subset). */
export interface SageSeatbeltPolicy {
  readonly mode: string
  readonly workspaceRoot: string
  readonly additionalWritableRoots?: readonly string[]
}

/** Lenient canonicalization — the physical path when it resolves, the caller's spelling otherwise. */
export function canonicalSandboxPath(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

function trimTrailingSlash(path: string): string {
  return path === '/' ? '/' : path.replace(/\/+$/u, '')
}

function matchesProtectedSeatbeltPath(candidate: string, sageRoot: string, homeDir: string): boolean {
  const normCandidate = trimTrailingSlash(candidate)
  if (sageRoot !== '') {
    const normSage = trimTrailingSlash(sageRoot)
    const canonSage = trimTrailingSlash(canonicalSandboxPath(normSage))
    for (const protectedRoot of new Set([normSage, canonSage])) {
      if (normCandidate === protectedRoot || normCandidate.startsWith(`${protectedRoot}${sep}`)) {
        return true
      }
    }
  }
  const exactForbidden = new Set<string>(SEATBELT_SYSTEM_EXACT_ROOTS)
  for (const sysRoot of SEATBELT_SYSTEM_EXACT_ROOTS) {
    exactForbidden.add(trimTrailingSlash(canonicalSandboxPath(sysRoot)))
  }
  if (homeDir !== '') {
    const normHome = trimTrailingSlash(homeDir)
    exactForbidden.add(normHome)
    exactForbidden.add(trimTrailingSlash(canonicalSandboxPath(normHome)))
  }
  return exactForbidden.has(normCandidate)
}

/**
 * MKB-05 (ADR-0588): Fail-closed validator for per-connector MCP stdio extra writable roots.
 * Rejects `$SAGE_ROOT`, OS/home protected roots, missing/non-directory paths, and symlink aliases.
 */
export function validateSeatbeltExtraRoot(
  rawPath: string,
  options: { readonly sageRoot: string; readonly homeDir?: string },
): SeatbeltExtraRootValidation {
  const trimmed = trimTrailingSlash(rawPath.trim())
  if (
    trimmed === ''
    || !trimmed.startsWith('/')
    || trimmed.includes('\u0000')
    || Buffer.byteLength(trimmed, 'utf8') > SEATBELT_EXTRA_ROOT_MAX_LEN
  ) {
    return { ok: false, code: 'mcp-writable-root-forbidden', path: rawPath }
  }
  const homeDir = options.homeDir ?? ''
  if (matchesProtectedSeatbeltPath(trimmed, options.sageRoot, homeDir)) {
    return { ok: false, code: 'mcp-writable-root-forbidden', path: rawPath }
  }
  let physical: string
  let isDir: boolean
  try {
    physical = realpathSync.native(trimmed)
    isDir = statSync(physical).isDirectory()
  } catch {
    return { ok: false, code: 'mcp-writable-root-invalid', path: rawPath }
  }
  if (!isDir) {
    return { ok: false, code: 'mcp-writable-root-invalid', path: rawPath }
  }
  if (matchesProtectedSeatbeltPath(physical, options.sageRoot, homeDir)) {
    return { ok: false, code: 'mcp-writable-root-forbidden', path: rawPath }
  }
  if (relative(trimmed, physical) !== '') {
    return { ok: false, code: 'mcp-writable-root-symlink', path: rawPath }
  }
  return { ok: true, physical }
}

/** Strict grant resolution — mirrors pin `additionalRoot`: existing directory, no symlink alias. */
function additionalRoot(path: string): string {
  let physical: string
  let directory: boolean
  try {
    physical = realpathSync.native(path)
    directory = statSync(physical).isDirectory()
  } catch (error) {
    throw new SageSandboxInvalidRootError(path, `cannot read the directory: ${String(error)}`)
  }
  if (!directory) throw new SageSandboxInvalidRootError(path, 'expected an existing directory')
  if (relative(path, physical) !== '') {
    throw new SageSandboxInvalidRootError(path, `use the physical directory path ${JSON.stringify(physical)}; symlinked grants are not supported`)
  }
  return physical
}

/** Writable roots for one policy — mirrors pin `writableRoots(policy)` exactly. */
export function sageWritableRoots(policy: SageSeatbeltPolicy): string[] {
  if (policy.mode !== 'workspace-write') return []
  const additional = (policy.additionalWritableRoots ?? []).map(additionalRoot)
  return [...new Set([
    canonicalSandboxPath(policy.workspaceRoot),
    ...additional,
    canonicalSandboxPath('/tmp'),
    canonicalSandboxPath(tmpdir()),
  ])]
}

function sbplString(path: string): string {
  return `"${path.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/**
 * Assemble the single SBPL document. `readDenyRoots` are canonical protected roots
 * removed from the readable set; `writableRoots` are the canonical write grants.
 * Order is load-bearing: `(allow default)` first, every deny before the write
 * allows that carve exceptions out of it.
 */
export function buildSageSeatbeltProfile(input: {
  readonly writableRoots: readonly string[]
  readonly readDenyRoots: readonly string[]
}): string {
  const forms = ['(version 1)', '(allow default)']
  const readDenies = input.readDenyRoots.map((root) => `(subpath ${sbplString(root)})`)
  if (readDenies.length > 0) forms.push(`(deny file-read* ${readDenies.join(' ')})`)
  forms.push('(deny file-write*)')
  forms.push(`(allow file-write* (literal ${sbplString('/dev/null')}))`)
  if (input.writableRoots.length > 0) {
    forms.push(`(allow file-write* ${input.writableRoots.map((root) => `(subpath ${sbplString(root)})`).join(' ')})`)
  }
  return forms.join('')
}

/** Wrap one argv in the single Seatbelt layer: `sandbox-exec -p <profile> -- <argv...>`. */
export function seatbeltConfinedArgv(argv: readonly string[], profile: string): string[] {
  return [SANDBOX_EXEC, '-p', profile, '--', ...argv]
}

