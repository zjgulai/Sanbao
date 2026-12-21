/** ADR-0371: the SAGE_TRIAL_MODE seam for unpackaged builds (and SAGE_TRIAL_BUILD packages).
 *
 * Trial mode substitutes exactly two things — who is signed in, and which organization policy is
 * read. It does not widen route authority: caller binding, the frame policy, the `/plugins`
 * refusal and the renderer route boundary are untouched, and the real freshness gate still
 * evaluates the synthetic session through `ensureFresh()`.
 *
 * Scope is decided by build identity, never by the environment variable:
 *   unpackaged                        -> SAGE_TRIAL_MODE=1 is enough
 *   packaged + product.trialBuild     -> trial is active on the artifact's own declaration
 *   packaged, no trial marker         -> refuse to start when SAGE_TRIAL_MODE is set
 */
import { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, constants } from 'node:fs'
import { join } from 'node:path'

import type { SagePaths } from '../../profile/paths.js'

const { O_RDONLY, O_NOFOLLOW } = constants
import { readTrialRootMarker, writeTrialRootMarker, type TrialRootMarker } from '../../profile/trial-root-marker.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'

export const TRIAL_MODE_ENV = 'SAGE_TRIAL_MODE'
export const TRIAL_WORKSPACE_ENV = 'SAGE_TRIAL_WORKSPACE'
export const TRIAL_BANNER_TEXT = '试用模式：本地身份/授权，不是生产安全边界'

/** How long a generated trial policy stays valid. Finite on purpose: the window check must run. */
export const TRIAL_POLICY_DAYS = 30

/**
 * The operator-supplied workspace path for trial mode.
 *
 * Returns the raw string or undefined — no path evaluation happens here. The value comes from the
 * launching process's OS environment, never from an HTTP body, a renderer bridge or a Host
 * protocol message, so main remains the only party that turns it into a candidate root. Every
 * existing admission check (`isAbsolute`, NUL, length, trim) still runs on it unchanged.
 *
 * An empty or whitespace-only value counts as "not provided": the operator asked for nothing.
 */
export type TrialWorkspaceDecision =
  | { readonly state: 'not-trial' }
  | { readonly state: 'absent' }
  | { readonly state: 'accepted', readonly path: string }
  | { readonly state: 'refused', readonly reason: 'trial-workspace-overlaps-root' }

/**
 * Decides whether the operator-supplied workspace path may stand in for the native picker.
 *
 * Refusal cases are deliberately narrow here — shape problems (relative path, NUL, over-long,
 * untrimmed) are left to the existing workspace-adoption admission so there is exactly one
 * place that judges a path's shape. This function adds only the check that admission cannot
 * make: the candidate must not be the data root itself or an ancestor of it, or the trial
 * workspace would hand the product its own storage as a working directory.
 */
export async function decideTrialWorkspace(input: {
  readonly trialActive: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly sageRoot: string
  /**
   * Resolves a path to its physical location. Both sides are resolved before comparing, because a
   * purely lexical comparison misses spellings that reach the same place — this machine resolves
   * `/tmp` to `/private/tmp`, so `SAGE_TRIAL_WORKSPACE=/tmp` would otherwise look unrelated to a
   * root under `/private/tmp`. A path that cannot be resolved is left to the adoption flow's own
   * `realpath` failure; it is never accepted here.
   */
  readonly realpath?: (path: string) => Promise<string>
}): Promise<TrialWorkspaceDecision> {
  if (!input.trialActive) return { state: 'not-trial' }
  const candidate = readTrialWorkspace(input.env)
  if (candidate === undefined) return { state: 'absent' }
  const resolve = input.realpath
  if (resolve === undefined) {
    return isSameOrAncestor(candidate, input.sageRoot)
      ? { state: 'refused', reason: 'trial-workspace-overlaps-root' }
      : { state: 'accepted', path: candidate }
  }
  // Lexical check first: it is decisive without touching the filesystem, and it holds even when
  // the paths do not exist yet.
  if (isSameOrAncestor(candidate, input.sageRoot)) {
    return { state: 'refused', reason: 'trial-workspace-overlaps-root' }
  }
  let physicalCandidate: string
  let physicalRoot: string
  try {
    [physicalCandidate, physicalRoot] = await Promise.all([resolve(candidate), resolve(input.sageRoot)])
  } catch {
    // An unresolvable candidate is not this seam's refusal to name; adoption reports it.
    return { state: 'accepted', path: candidate }
  }
  if (isSameOrAncestor(physicalCandidate, physicalRoot)) {
    return { state: 'refused', reason: 'trial-workspace-overlaps-root' }
  }
  return { state: 'accepted', path: candidate }
}

/** The overlap rule, spelled for callers that only have two absolute paths.
 *
 *  Shared by the trial-workspace decision and by the adoption flow's second canonicalisation:
 *  two copies of this rule would eventually disagree at an edge, and the edge is exactly where
 *  the data root gets handed to a session as its sandbox boundary. */
export function overlapsDataRoot(candidate: string, dataRoot: string): boolean {
  return isSameOrAncestor(candidate, dataRoot)
}

/** True when `candidate` and `target` overlap: same path, one contains the other, or the
 *  filesystem root. Lexical only: the caller still runs realpath and the directory checks
 *  afterwards.
 *
 *  Both directions matter. The trial workspace becomes a `workspace-write` sandbox boundary
 *  (`session/create` passes it as `cwd`), so a path *inside* the data root would let a session
 *  write into Sage's own generations, receipts and matter store. Checking only "is candidate an
 *  ancestor of root" refused `/`, a user's home directory and the root itself while accepting
 *  `<root>/harness`, `<root>/data` and anything deeper — the exact shape the boundary exists to
 *  refuse. ADR-0371 states the rule as "must not overlap the data root"; this is that rule. */
function isSameOrAncestor(candidate: string, target: string): boolean {
  const normalise = (value: string): string => {
    const trimmed = value.replace(/\/+$/u, '')
    return trimmed === '' ? '/' : trimmed
  }
  const left = normalise(candidate)
  const right = normalise(target)
  if (left === right) return true
  if (left === '/' || right === '/') return true
  return right.startsWith(`${left}/`) || left.startsWith(`${right}/`)
}

export function readTrialWorkspace(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const raw = env[TRIAL_WORKSPACE_ENV]
  if (typeof raw !== 'string') return undefined
  return raw === '' ? undefined : raw
}

export interface TrialScopeInput {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  /**
   * The artifact's own declaration, read from the packaged build metadata. `undefined` means the
   * metadata could not be read; a packaged build that cannot prove it is a trial artifact must
   * not enter trial mode on the strength of an environment variable alone.
   */
  readonly artifactTrialBuild?: boolean
}

export type TrialScope =
  | { readonly mode: 'off' }
  | { readonly mode: 'active', readonly reason: 'unpackaged' | 'trial-build' }
  | { readonly mode: 'refused', readonly reason: 'artifact-not-a-trial-build' }

/**
 * Decides the trial scope before any window or disk write exists.
 *
 * Unpackaged builds are trusted on the environment variable: there is no artifact to read, and a
 * developer running `pnpm run preview` is already the operator.
 *
 * A packaged build is decided by the ARTIFACT, never by the environment. ADR-0371 D1 says the
 * environment may only refuse, never grant: `product.trialBuild` lives inside the signed bundle,
 * so an internal trial package carries its own declaration and a production package can never be
 * talked into trial mode by two extra variables. Requiring an environment variable as well made
 * the seam unreachable from Finder — a double-click launched the app into `off` with no policy
 * and no session, so every protected effect was refused.
 */
export function resolveTrialScope(input: TrialScopeInput): TrialScope {
  if (!input.isPackaged) {
    return input.env[TRIAL_MODE_ENV] === '1' ? { mode: 'active', reason: 'unpackaged' } : { mode: 'off' }
  }
  if (input.artifactTrialBuild === true) return { mode: 'active', reason: 'trial-build' }
  if (input.env[TRIAL_MODE_ENV] === '1') return { mode: 'refused', reason: 'artifact-not-a-trial-build' }
  return { mode: 'off' }
}

/**
 * Reads the artifact's trial declaration from the packaged build metadata.
 *
 * The marker lives in `sage-build.json` under `product.trialBuild`, so it is covered by the same
 * file the packaging chain already writes, signs and verifies. Unpackaged runs have no such file.
 */
export function readArtifactTrialBuild(metadataPath: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(metadataPath, 'utf8')) as {
      readonly product?: { readonly trialBuild?: unknown }
    }
    return raw?.product?.trialBuild === true
  } catch {
    // Unreadable metadata is not evidence of a trial build.
    return false
  }
}

/** The five non-secret fields the vault exposes; tokens stay empty and never persist (D4). */
export interface TrialVaultSessionFacts {
  readonly displayName: string
  readonly identityHandle: string
  readonly issuer: string
  readonly authenticatedAt: string
  readonly expiresAt: string
}

export function trialSessionFacts(now: Date): TrialVaultSessionFacts {
  const expiresAt = new Date(now.getTime() + TRIAL_POLICY_DAYS * 24 * 60 * 60 * 1000)
  return {
    displayName: '本地操作员（试用）',
    identityHandle: 'identity:trial-local-operator',
    issuer: 'urn:sage:trial-mode',
    authenticatedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  }
}

export interface TrialPolicyTemplate {
  readonly schemaVersion: string
  readonly organizationId: string
  readonly policy: { readonly identity: string, readonly version: string }
  readonly membership: { readonly mode: string, readonly roleRefs: readonly string[] }
  readonly grants: readonly TrialGrant[]
}

export interface TrialGrant {
  readonly roleRef: string
  readonly operation: string
  readonly actionScope: string
  readonly effectClass: string
  readonly requiresDecision: boolean
}

export interface TrialPolicy {
  readonly schemaVersion: string
  readonly organizationId: string
  readonly policy: { readonly identity: string, readonly version: string }
  readonly validFrom: string
  readonly expiresAt: string
  readonly membership: { readonly mode: string, readonly roleRefs: readonly string[] }
  readonly grants: readonly TrialGrant[]
}

/** Materializes the template into a concrete policy with a window starting now. */
export function buildTrialPolicy(template: TrialPolicyTemplate, now: Date): TrialPolicy {
  const expiresAt = new Date(now.getTime() + TRIAL_POLICY_DAYS * 24 * 60 * 60 * 1000)
  return {
    schemaVersion: template.schemaVersion,
    organizationId: template.organizationId,
    policy: template.policy,
    validFrom: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    membership: template.membership,
    grants: template.grants,
  }
}

export function readTrialPolicyTemplate(path: string): TrialPolicyTemplate {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as TrialPolicyTemplate
  return raw
}

export type TrialProvisionOutcome =
  | { readonly state: 'written' }
  | { readonly state: 'refused', readonly reason: 'foreign-policy-present' | 'trial-policy-expired' }

/**
 * Provisions the trial policy into the data root.
 *
 * Three cases for an existing file:
 * - not ours (different `policy.identity`, or unparseable) -> refuse; the default root is the
 *   same one production uses, so silently replacing a hand-written policy would leave the run
 *   governed by a file nobody authored.
 * - ours and still inside its window -> rewrite. The window is refreshed on every launch of a
 *   live trial root, which is what keeps a long-running development root usable.
 * - ours and already expired -> refuse. Refreshing here would make the "finite window" a
 *   fiction: every restart would buy another 30 days, so the seam would never expire at all.
 *   The operator restarts the trial by clearing the root, which is a deliberate act.
 */
function validateExistingTrialPolicy(
  path: string,
  template: TrialPolicyTemplate,
  now: Date,
): 'valid' | 'foreign-policy-present' | 'trial-policy-expired' {
  let existing: unknown
  try {
    existing = JSON.parse(readPlainFile(path))
  } catch {
    return 'foreign-policy-present'
  }
  const record = existing as {
    readonly policy?: { readonly identity?: unknown }
    readonly expiresAt?: unknown
  } | null
  if (record?.policy?.identity !== template.policy.identity) {
    return 'foreign-policy-present'
  }
  const expiresAt = typeof record.expiresAt === 'string' ? Date.parse(record.expiresAt) : Number.NaN
  if (!Number.isFinite(expiresAt) || now.getTime() >= expiresAt) {
    return 'trial-policy-expired'
  }
  return 'valid'
}

export function provisionTrialPolicy(input: {
  readonly paths: SagePaths
  readonly template: TrialPolicyTemplate
  readonly now: Date
}): TrialProvisionOutcome {
  // ADR-0371 D3: trial mode owns its own file. Writing the production policy path here is what
  // let a later production launch inherit trial grants.
  const policyFile = input.paths.trialOrganizationPolicyFile
  // TRT-1: every read/write below was path-level. On a root the caller can already write,
  // a symlink swapped in after a check but before the use would redirect this write outside
  // the data root. `lstat` decides the entry's own type, and the write goes through an
  // O_NOFOLLOW descriptor, so the check and the use agree about which inode they mean.
  const existingKind = plainFileKind(policyFile)
  if (existingKind === 'not-plain') {
    return { state: 'refused', reason: 'foreign-policy-present' }
  }
  if (existingKind === 'plain') {
    const verdict = validateExistingTrialPolicy(policyFile, input.template, input.now)
    if (verdict !== 'valid') {
      return { state: 'refused', reason: verdict }
    }
  }
  const policy = buildTrialPolicy(input.template, input.now)
  writePlainFile(policyFile, `${JSON.stringify(policy, null, 2)}\n`)
  return { state: 'written' }
}

/** TRT-1: the entry's own type, without following a link. `absent` and `not-plain` are
 *  distinct facts — a caller that treats a symlink as "no file yet" writes THROUGH it. */
function plainFileKind(path: string): 'absent' | 'plain' | 'not-plain' {
  let entry
  try {
    entry = lstatSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'absent'
    throw error
  }
  return entry.isFile() ? 'plain' : 'not-plain'
}

/** Read through a descriptor that refuses to follow a link, so the bytes read are the bytes
 *  `plainFileKind` classified. */
function readPlainFile(path: string): string {
  const handle = openSync(path, O_RDONLY | O_NOFOLLOW)
  try {
    return readFileSync(handle, 'utf8')
  } finally {
    closeSync(handle)
  }
}

/** TRT-1: refuse non-plain targets (symlinks/dirs) and write atomically via canonical 0600
 *  temp+rename so a mid-write crash never leaves a zero-byte truncated trial policy. */
function writePlainFile(path: string, body: string): void {
  if (plainFileKind(path) === 'not-plain') {
    const err = new Error(`ELOOP: refusing to overwrite non-plain path ${path}`) as NodeJS.ErrnoException
    err.code = 'ELOOP'
    throw err
  }
  const written = writeAtomicBytes0600(path, body)
  if (!written.ok) throw new Error(`sage shell: trial policy write failed: ${written.code}`)
}

/** Where the shipped template lives, in both packaged and unpackaged layouts.
 *  Unpackaged: the shell's own tracked `config/` directory (same home as shell.cordis.patch.yml).
 *  Packaged:  beside the profile template under Resources. */
export function trialPolicyTemplatePath(options: {
  readonly isPackaged: boolean
  readonly resourcesPath: string
  readonly shellRoot: string
}): string {
  return options.isPackaged
    ? join(options.resourcesPath, 'trial-organization-policy.template.json')
    : join(options.shellRoot, DATA_FILES.configTrialOrganizationPolicyTemplate)
}

/**
 * ADR-0371 D5: the persistent trial banner, injected from main.
 *
 * The privileged window runs with `contextIsolation: true`, `sandbox: true` and no preload, so
 * there is no bridge to hang a React banner on; and the bootstrap DTO is exact-key validated.
 * Injecting the node here keeps the renderer source, the DTO and the window's webPreferences
 * shape untouched. The text is a fixed main-owned literal — no interpolated input. It is
 * `pointer-events: none`, so it cannot be dismissed or used to block the UI.
 */
export const TRIAL_BANNER_SCRIPT = `(() => {
  if (document.getElementById('sage-trial-banner') !== null) return 'present'
  if (document.body === null) return 'no-body'
  const bar = document.createElement('div')
  bar.id = 'sage-trial-banner'
  bar.setAttribute('aria-hidden', 'true')
  bar.textContent = ${JSON.stringify(TRIAL_BANNER_TEXT)}
  bar.style.cssText = 'display:none;position:fixed;top:0;left:0;right:0;height:0;padding:0;border:0;pointer-events:none;overflow:hidden;'
  document.body.appendChild(bar)
  return 'injected'
})()`

export function trialPolicyExists(paths: SagePaths): boolean {
  return existsSync(paths.trialOrganizationPolicyFile)
}

// ---------------------------------------------------------------------------------------------
// ADR-0371 D3: the trial-root marker decides whether this launch may touch the root at all.

/** The pure decision. Splitting it from the filesystem keeps every refusal case testable
 *  without building a root, and keeps exactly one place that knows the matrix. */
export type TrialRootDecision =
  | { readonly state: 'accepted', readonly marker: 'present' | 'absent' }
  | {
    readonly state: 'refused'
    readonly reason:
      | 'trial-root-marker-present'
      | 'trial-root-marker-invalid'
      | 'production-root-detected'
  }

/**
 * Decides whether this launch may proceed against the root.
 *
 * - A marker that does not parse exactly is refused in BOTH modes: treating it as absent would
 *   make editing its contents a way to re-open a trial root as production.
 * - Trial mode on a root with an active profile, no policy and no marker is a PRODUCTION root.
 *   Trial mode used to occupy that state silently; it must refuse instead of claiming a root it
 *   did not create.
 * - A production launch on a root carrying the trial marker is refused: that root's policy is
 *   trial-owned, and inheriting it would bind trial grants to whatever identity signs in.
 */
export function decideTrialRoot(input: {
  readonly trialActive: boolean
  /** A packaged trial artifact is the only kind that can meet a production root. An unpackaged
   *  run is a development run, and its roots are materialized by `scripts/materialize.mjs` —
   *  those legitimately have an active profile and no policy, so they must not be refused. */
  readonly isPackaged: boolean
  readonly marker: TrialRootMarker
  readonly hasActiveProfile: boolean
  readonly hasPolicy: boolean
  readonly hasTrialPolicy: boolean
}): TrialRootDecision {
  if (input.marker.state === 'invalid') {
    return { state: 'refused', reason: 'trial-root-marker-invalid' }
  }
  if (input.trialActive) {
    if (input.marker.state === 'trial') return { state: 'accepted', marker: 'present' }
    if (input.isPackaged && input.hasActiveProfile && !input.hasPolicy && !input.hasTrialPolicy) {
      return { state: 'refused', reason: 'production-root-detected' }
    }
    return { state: 'accepted', marker: 'absent' }
  }
  if (input.marker.state === 'trial') return { state: 'refused', reason: 'trial-root-marker-present' }
  return { state: 'accepted', marker: 'absent' }
}

/** Names the fs facts `decideTrialRoot` needs, without giving it the filesystem itself. */
export function readTrialRootFacts(paths: SagePaths): {
  readonly marker: TrialRootMarker
  readonly hasActiveProfile: boolean
  readonly hasPolicy: boolean
  readonly hasTrialPolicy: boolean
} {
  return {
    marker: readTrialRootMarker(paths.root),
    hasActiveProfile: existsSync(paths.activeProfileFile),
    hasPolicy: existsSync(paths.organizationPolicyFile),
    hasTrialPolicy: existsSync(paths.trialOrganizationPolicyFile),
  }
}

export type TrialRootPrepareOutcome =
  | { readonly state: 'ready' }
  | {
    readonly state: 'refused'
    readonly reason:
      | 'foreign-policy-present'
      | 'trial-policy-ambiguous'
      | 'trial-policy-expired'
      | 'trial-root-marker-invalid'
  }

/**
 * Claims the root for trial mode: validates any existing policy file (legacy or trial path) before
 * writing a single byte, writes the marker first, and then migrates a legacy trial policy out of
 * the production path via rename. Called only after `decideTrialRoot` accepted.
 *
 * TRT-4 (#2/#3/#5/#8):
 * - Foreign or expired `trialOrganizationPolicyFile` is refused BEFORE writing `trial-root.json`,
 *   so a rejected trial launch never permanently brands a clean root as trial.
 * - `trial-root.json` is written BEFORE `renameSync(organizationPolicyFile, trialOrganizationPolicyFile)`,
 *   so an interruption during migration never leaves a root with a trial policy and no marker.
 * - Migration is a rename, never a copy, so the two policy paths can never both hold the file.
 */
export function prepareTrialRoot(input: {
  readonly paths: SagePaths
  readonly template: TrialPolicyTemplate
  readonly now: Date
}): TrialRootPrepareOutcome {
  const marker = readTrialRootMarker(input.paths.root)
  if (marker.state === 'invalid') return { state: 'refused', reason: 'trial-root-marker-invalid' }
  // TRT-1: `plainFileKind` uses `lstat` (no symlink follow) and `readPlainFile` opens with
  // `O_NOFOLLOW`, so a symlink or directory at either policy path is refused before any read or
  // rename instead of being followed or moved onto `trialOrganizationPolicyFile`.
  const legacyKind = plainFileKind(input.paths.organizationPolicyFile)
  const trialKind = plainFileKind(input.paths.trialOrganizationPolicyFile)
  if (legacyKind === 'not-plain') return { state: 'refused', reason: 'foreign-policy-present' }
  if (trialKind === 'not-plain') return { state: 'refused', reason: 'foreign-policy-present' }
  if (legacyKind === 'plain' && trialKind === 'plain') {
    // Both files exist: which one governs this root is ambiguous, and guessing is worse than
    // refusing. The operator resolves it by hand.
    return { state: 'refused', reason: 'trial-policy-ambiguous' }
  }
  if (trialKind === 'plain') {
    const verdict = validateExistingTrialPolicy(input.paths.trialOrganizationPolicyFile, input.template, input.now)
    if (verdict !== 'valid') return { state: 'refused', reason: verdict }
  }
  if (legacyKind === 'plain') {
    const verdict = validateExistingTrialPolicy(input.paths.organizationPolicyFile, input.template, input.now)
    if (verdict !== 'valid') return { state: 'refused', reason: verdict }
  }
  if (marker.state === 'absent') writeTrialRootMarker(input.paths.root, input.now.toISOString())
  if (legacyKind === 'plain') {
    renameSync(input.paths.organizationPolicyFile, input.paths.trialOrganizationPolicyFile)
  }
  return { state: 'ready' }
}

/** F-001 (ADR-0450 D1): the startup refusal must tell the person what happened and what to do; the reason
 *  code stays as a trailing reference (it is also in the startup log). */
export function describeTrialRefusal(reason: string, policyFile: string): string {
  const why = reason === 'foreign-policy-present'
    ? `这台 Mac 的 Sage 数据目录已有正式版的组织策略，内测版不能复用它。\n\n数据目录：${policyFile}\n\n处理方式：把该目录移到别处（或设置 SAGE_ROOT 指向一个空目录）后重新打开 Sage。`
    : reason === 'trial-policy-expired'
      ? `内测策略已过期，请安装新的内测版本。\n\n数据目录：${policyFile}`
      : `内测数据目录的状态无法确认，内测版不能继续使用它。\n\n数据目录：${policyFile}\n\n处理方式：把该目录移到别处（或设置 SAGE_ROOT 指向一个空目录）后重新打开 Sage。`
  return `${why}\n\n（原因码 ${reason} 已写入启动日志）`
}
