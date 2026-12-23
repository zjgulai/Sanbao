/** BR-66 search/runtime leg: every `ctx.subprocess.spawn` reaches this seam, including
 *  packaged ripgrep (`dsh-tool-fs-search`) which never passes through `ctx.sandbox.confine`.
 *  The `ctx.fs` read guard alone cannot stop `grep`/`glob`/arbitrary commands from reading
 *  the Sage data root, so this seam wraps every spawn in Seatbelt by default (fail closed).
 *
 *  Already-confined argv (`sandbox-exec -p <profile> ...`) is NOT trusted by prefix alone:
 *  the profile is parsed and must carry an effective protected-root file-read deny rule for
 *  every protected root. Nesting Seatbelt is a kernel-level failure (BR-55 E1), so a valid
 *  pre-confined command passes through unwrapped; an unverified or malformed one is refused.
 */
import { basename, posix } from 'node:path'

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

export class SageSubprocessSandboxError extends Error {
  readonly code = 'SUBPROCESS_SANDBOX_UNVERIFIED'
  constructor(detail: string) {
    super(`refusing to spawn unverified sandbox-exec command: ${detail}`)
    this.name = 'SageSubprocessSandboxError'
  }
}

interface ProfileAtom {
  readonly type: 'symbol' | 'string'
  readonly value: string
}
type ProfileExpr = ProfileAtom | ProfileExpr[]

interface ProfileRule {
  readonly action: 'allow' | 'deny'
  readonly operations: readonly string[]
  readonly filters: readonly { readonly kind: string; readonly value?: string }[]
}

function isSandboxExec(program: string): boolean {
  return program === SANDBOX_EXEC || basename(program) === 'sandbox-exec'
}

function parseProfile(profile: string): ProfileExpr[] | null {
  let index = 0
  const skipTrivia = (): void => {
    while (index < profile.length) {
      const ch = profile[index]!
      if (/\s/u.test(ch)) {
        index += 1
        continue
      }
      if (ch === ';') {
        while (index < profile.length && profile[index] !== '\n') index += 1
        continue
      }
      break
    }
  }
  const parseString = (): ProfileAtom | null => {
    index += 1 // opening quote
    let value = ''
    while (index < profile.length) {
      const ch = profile[index]!
      index += 1
      if (ch === '"') return { type: 'string', value }
      if (ch === '\\') {
        if (index >= profile.length) return null
        const escaped = profile[index]!
        index += 1
        value += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped
        continue
      }
      value += ch
    }
    return null
  }
  const parseList = (): ProfileExpr | null => {
    index += 1 // '('
    const items: ProfileExpr[] = []
    while (true) {
      skipTrivia()
      if (index >= profile.length) return null
      const ch = profile[index]!
      if (ch === ')') {
        index += 1
        return items
      }
      const parsed = parseExpr()
      if (parsed === null) return null
      items.push(parsed)
    }
  }
  const parseExpr = (): ProfileExpr | null => {
    skipTrivia()
    if (index >= profile.length) return null
    const ch = profile[index]!
    if (ch === '(') return parseList()
    if (ch === '"') return parseString()
    if (ch === ')') return null
    const start = index
    while (index < profile.length && !/[\s()";]/u.test(profile[index]!)) index += 1
    if (index === start) return null
    return { type: 'symbol', value: profile.slice(start, index) }
  }
  const forms: ProfileExpr[] = []
  while (true) {
    skipTrivia()
    if (index >= profile.length) break
    const parsed = parseExpr()
    if (parsed === null) return null
    forms.push(parsed)
  }
  return forms
}

function atomSymbol(expr: ProfileExpr | undefined): string | null {
  return expr !== undefined && !Array.isArray(expr) && expr.type === 'symbol' ? expr.value : null
}

function ruleOf(expr: ProfileExpr): ProfileRule | null {
  if (!Array.isArray(expr) || expr.length === 0) return null
  const action = atomSymbol(expr[0])
  if (action !== 'allow' && action !== 'deny') return null
  const operations: string[] = []
  const filters: { readonly kind: string; readonly value?: string }[] = []
  for (let i = 1; i < expr.length; i += 1) {
    const item = expr[i]!
    if (!Array.isArray(item)) {
      if (item.type === 'symbol' && filters.length === 0) operations.push(item.value)
      continue
    }
    const kind = atomSymbol(item[0])
    if (kind === null) {
      filters.push({ kind: 'unknown' })
      continue
    }
    const arg = item[1]
    const value = arg !== undefined && !Array.isArray(arg) && arg.type === 'string' ? arg.value : undefined
    filters.push(value === undefined ? { kind } : { kind, value })
  }
  return { action, operations, filters }
}

function touchesFileRead(rule: ProfileRule): boolean {
  return rule.operations.some((op) =>
    op === 'default' || op === 'all' || op === 'file*' || op === 'file-read*' || op.startsWith('file-read'),
  )
}

function normalizeProfilePath(path: string): string {
  const normalized = posix.normalize(path)
  return normalized.length > 1 ? normalized.replace(/\/+$/u, '') : normalized
}

function subpathCovers(deniedPath: string, protectedRoot: string): boolean {
  const denied = normalizeProfilePath(deniedPath)
  const root = normalizeProfilePath(protectedRoot)
  if (denied === '/') return root.startsWith('/')
  return root === denied || root.startsWith(`${denied}/`)
}

function filterCoversRoot(filter: { readonly kind: string; readonly value?: string }, root: string): boolean {
  if (filter.kind === 'subpath') return filter.value !== undefined && subpathCovers(filter.value, root)
  if (filter.kind === 'literal') return filter.value !== undefined && normalizeProfilePath(filter.value) === normalizeProfilePath(root)
  return false
}

function pathsIntersect(filterPath: string, protectedRoot: string): boolean {
  const filter = normalizeProfilePath(filterPath)
  const root = normalizeProfilePath(protectedRoot)
  if (filter === '/' || root === '/') return true
  return filter === root || root.startsWith(`${filter}/`) || filter.startsWith(`${root}/`)
}

/**
 * An allow rule intersects the protected root when it targets the root itself, a child path,
 * an ancestor path, or uses an opaque/regex filter we cannot prove disjoint. Any such allow
 * after a covering deny opens a read hole because Seatbelt evaluates rules last-match-wins.
 */
function filterIntersectsRoot(filter: { readonly kind: string; readonly value?: string }, root: string): boolean {
  if (filter.kind === 'subpath' || filter.kind === 'literal') {
    return filter.value !== undefined && pathsIntersect(filter.value, root)
  }
  return true
}

function profileProtectsRoot(rules: readonly ProfileRule[], root: string): boolean {
  let explicitSubpathDeny = false
  let effectiveReadDenied = false
  for (const rule of rules) {
    if (!touchesFileRead(rule)) continue
    const noFilters = rule.filters.length === 0
    if (rule.action === 'deny') {
      if (!noFilters && !rule.filters.some((filter) => filterCoversRoot(filter, root))) continue
      effectiveReadDenied = true
      if (rule.filters.some((filter) => filter.kind === 'subpath' && filter.value !== undefined && subpathCovers(filter.value, root))) {
        explicitSubpathDeny = true
      }
      continue
    }
    // An allow rule before any covering deny cannot reopen it, but any intersecting allow after
    // a covering deny reopens a hole and must be refused.
    if (noFilters || rule.filters.some((filter) => filterIntersectsRoot(filter, root))) {
      effectiveReadDenied = false
    }
  }
  return explicitSubpathDeny && effectiveReadDenied
}

function unverifiedSandboxExecReason(argv: readonly string[], protectedRoots: readonly string[]): string | null {
  if (argv.length < 4 || argv[1] !== '-p' || typeof argv[2] !== 'string' || argv[2].trim() === '') {
    return 'sandbox-exec must use -p <profile>'
  }
  let commandIndex = 3
  if (argv[3] === '--') commandIndex = 4
  if (commandIndex >= argv.length) return 'sandbox-exec missing command'
  const forms = parseProfile(argv[2])
  if (forms === null) return 'sandbox-exec profile is malformed'
  const rules = forms.map(ruleOf).filter((rule): rule is ProfileRule => rule !== null)
  for (const protectedRoot of protectedRoots) {
    if (!profileProtectsRoot(rules, protectedRoot)) {
      return `sandbox-exec profile lacks a protected-root deny rule for ${protectedRoot}`
    }
  }
  return null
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
  // A profile without the subprocess service has no subprocess consumers to confine.
  if (service === undefined || typeof service.spawn !== 'function') return false
  const original = service.spawn.bind(service) as Spawn
  const protectedRoots = [...input.protectedRoots]
  service.spawn = (spec: SpawnSpec) => {
    const [program] = spec.argv
    if (program === undefined) throw new SageSubprocessSandboxError('missing argv[0]')
    if (isSandboxExec(program)) {
      const reason = unverifiedSandboxExecReason(spec.argv, protectedRoots)
      if (reason !== null) throw new SageSubprocessSandboxError(reason)
      return original(spec)
    }
    const profile = buildSageSeatbeltProfile({
      readDenyRoots: protectedRoots,
      writableRoots: sageWritableRoots({ mode: 'workspace-write', workspaceRoot: spec.cwd ?? process.cwd() }),
    })
    return original({ ...spec, argv: seatbeltConfinedArgv(spec.argv, profile) })
  }
  return true
}
