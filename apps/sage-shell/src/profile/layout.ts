/** Where the profile seed and the built host runtime land inside a materialized profile. */

import { join, resolve } from 'node:path'
import { HOST_DIR_NAME, resolveSagePaths } from './paths.js'

export { HOST_DIR_NAME, PROFILE_LABEL } from './paths.js'

/** Profile directory name under `$DSH_HOME/profiles`. */
// `PROFILE_LABEL` and `HOST_DIR_NAME` are owned by paths.ts so all runtime
// consumers share the Sage identity rather than reconstructing legacy names.

/** Seed files copied verbatim onto the profile root. */
export const SEED_FILES = ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'cordis.yml', 'cordis.patch.yml'] as const

/** Built host modules relative to `lib/`; relative imports survive the copy because the layout is preserved. */
export const HOST_LIB_FILES = [
  'base/record.js',
  'base/probe-log.js',
  'base/safe-json.js',
  'base/redacting-ring-logger.js',
  'base/csv-pii-scrubber.js',
  'base/mcp-tool-classifier.js',
  'base/mcp-universal-contract.js',
  'base/expert-tool-policy-core.js',
  'base/expert-connector-bundles.js',
  'base/turn-mux-controller.js',
  'profile/paths.js',
  'profile/root-identity.js',
  'profile/trial-root-marker.js',
  'profile/digest.js',
  'protocol.js',
  'host/index.js',
  'host/bridge-endpoints.js',
  'host/session-page.js',
  'host/attachment-uploads.js',
  'host/user-questions-relay.js',
  'host/approval-relay.js',
  'host/mcp-tool-approval.js',
  'host/progressive-tool-disclosure.js',
  'host/mcp-circuit-breaker.js',
  'host/mcp-schema-normalizer.js',
  'host/universal-http-mcp-client.js',
  'host/stdio-mcp-sandbox.js',
  'host/mcp-governance-bridge.js',
  'host/mcp-smoke-check.js',
  'host/hardened-mcp-config.js',
  'host/hardened-mcp-clients.js',
  'host/hardened-mcp-connectors.js',
  'host/mcp-audit-ledger.js',
  'host/composition.js',
  'host/sage-fs.js',
  'host/sage-subprocess.js',
  'host/handler.js',
  'host/builtin-skills-materializer.js',
  'host/lazy-expert-presets.js',
  'host/runtime-effective.js',
  'host/sage-sandbox.js',
  'profile/sage-seatbelt.js',
] as const

/** Overlay source relative to the shell package root. */
export const HOST_CONFIG_FILE = 'config/shell.cordis.patch.yml'

/** A09: generated agent-preset rows, relative to the shell package root. */
export const EXPERT_PRESETS_FILE = 'config/sage-expert-presets.patch.yml'

/** Subdirectory of the profile carrying the shell-owned product packages. */
export const COMPOSED_DIR_NAME = '.composed'

interface ComposedPackage {
  readonly name: string
  readonly dir: string
}

/**
 * Repo packages this shell owns and composes into its profile.
 *
 * Paths are repository-root relative (see {@link repoRootOf}); they are copied
 * in rather than referenced by machine path. {@link composeProfileManifest}
 * then declares each one in the profile manifest (profile-local `file:`
 * dependency plus a bundle entry) — that pair is what puts both the host half
 * and the browser half of a package into the running app.
 */
export const COMPOSED_PACKAGES: readonly ComposedPackage[] = [
  // Admission needs BOTH criteria:
  // 1. Artifact contract: non-empty `files`, every entry covered by the copy
  //    plan (`lib/` or `cordis.patch.yml`), `main`/`exports` inside `lib/`, and
  //    no runtime dependencies.
  // 2. Data-root ownership: the host half must resolve its data root from
  //    `DSH_HOME` (the Host points it at the Sage root), never from the legacy
  //    `~/.dsh` — Sage runs on an independent data root.
  //
  // Currently empty: `@etony668/dsh-task-board` was the only admitted package
  // and was removed from assembly — its host half stayed pending and its client
  // half never loaded, so it shipped bytes no surface could reach. The assembly
  // machinery above stays: re-admission is a deliberate act, not a config tweak.
]

/**
 * Resolve the repository root composed package paths are relative to.
 * @param shellRoot - this shell package's own directory (`<repo>/apps/sage-shell`).
 * @returns the repository root.
 */
export function repoRootOf(shellRoot: string): string {
  return resolve(shellRoot, '..', '..')
}

/** Files a composed package ships, relative to its own directory. */
const COMPOSED_PACKAGE_FILES = ['package.json', 'cordis.patch.yml'] as const

/** Directories a composed package ships whole, relative to its own directory. */
const COMPOSED_PACKAGE_DIRS = ['lib'] as const

/** Where one composed package lands inside a profile. */
export function composedPackageDir(profileDir: string, name: string): string {
  return join(profileDir, COMPOSED_DIR_NAME, name)
}

/** The parts of a profile manifest this shell composes into. */
export interface ProfileManifest {
  readonly dependencies?: Record<string, string>
  readonly dsh?: { readonly profile?: { readonly bundles?: readonly string[] } }
}

/**
 * Add every composed package to a profile manifest.
 *
 * The seed deliberately stays free of these entries: their `file:` targets only
 * exist inside a materialized profile, so a seed that declared them could never
 * resolve its own lockfile.
 * @param manifest - the seed manifest as copied into the profile.
 * @returns a new manifest carrying the composed dependencies and bundles.
 */
export function composeProfileManifest(manifest: ProfileManifest): ProfileManifest {
  const dependencies = { ...manifest.dependencies }
  const bundles = [...(manifest.dsh?.profile?.bundles ?? [])]
  for (const pkg of COMPOSED_PACKAGES) {
    dependencies[pkg.name] = `file:./${COMPOSED_DIR_NAME}/${pkg.name}`
    if (!bundles.includes(pkg.name)) bundles.push(pkg.name)
  }
  return {
    ...manifest,
    dependencies,
    dsh: { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles } },
  }
}

/** Quote a YAML mapping key only when pnpm would (scoped package names). */
function lockKey(name: string): string {
  return name.startsWith('@') ? `'${name}'` : name
}

/** Lockfile key for one composed package's directory resolution. */
function lockPackageKey(name: string): string {
  const key = `${name}@file:${COMPOSED_DIR_NAME}/${name}`
  return name.startsWith('@') ? `'${key}'` : key
}

/** Last line belonging to the top-level section that starts at `headerIndex`. */
function lockSectionEnd(lines: readonly string[], headerIndex: number): number {
  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line !== undefined && line !== '' && !line.startsWith(' ') && !line.startsWith('#')) return index
  }
  return lines.length
}

/**
 * Append one entry to a top-level `packages:` / `snapshots:` section.
 *
 * The seed lock is written by pnpm, which sorts entries; appending is
 * semantically identical and keeps this derivation independent of package
 * names or versions that happen to surround the insertion point.
 */
function insertLockSectionEntry(lines: string[], header: string, entry: readonly string[]): void {
  const headerIndex = lines.indexOf(header)
  if (headerIndex < 0) throw new Error(`sage shell: profile lockfile has no ${header} section`)
  const end = lockSectionEnd(lines, headerIndex)
  const keyLine = entry[0]
  if (keyLine === undefined) throw new Error('sage shell: composed lock entry is empty')
  for (let index = headerIndex + 1; index < end; index += 1) {
    if (lines[index] === keyLine) return
  }
  let at = end
  while (at > headerIndex + 1 && lines[at - 1] === '') at -= 1
  lines.splice(at, 0, '', ...entry)
}

/** Append one dependency to the root importer's `dependencies` block. */
function insertLockImporterDependency(lines: string[], pkg: ComposedPackage): void {
  const importersAt = lines.indexOf('importers:')
  if (importersAt < 0) throw new Error('sage shell: profile lockfile has no importers section')
  const rootAt = lines.findIndex((line, index) => index > importersAt && line === '  .:')
  if (rootAt < 0) throw new Error('sage shell: profile lockfile has no root importer')
  const dependenciesAt = lines.findIndex((line, index) => index > rootAt && line === '    dependencies:')
  if (dependenciesAt < 0) throw new Error('sage shell: profile lockfile root importer has no dependencies')
  const key = lockKey(pkg.name)
  let end = dependenciesAt + 1
  while (end < lines.length) {
    const line = lines[end]
    if (line === undefined || line === '' || line.length - line.trimStart().length <= 4) break
    end += 1
  }
  for (let index = dependenciesAt + 1; index < end; index += 1) {
    if (lines[index] === `      ${key}:`) return
  }
  lines.splice(end, 0,
    `      ${key}:`,
    `        specifier: file:./${COMPOSED_DIR_NAME}/${pkg.name}`,
    `        version: file:${COMPOSED_DIR_NAME}/${pkg.name}`)
}

/**
 * Add every composed package's resolution to a profile lockfile.
 *
 * The seed deliberately stays free of these entries: their `file:` targets only
 * exist inside a materialized profile, so a seed lock that declared them would
 * be read against a seed manifest that cannot resolve them. The profile lock is
 * therefore derived from the seed lock after the copy plan has placed the
 * composed packages, which is also the only moment a frozen install can match
 * the composed manifest.
 * @param lockText - the seed `pnpm-lock.yaml` copied into the profile.
 * @returns a new lock text with one importer, package and snapshot entry per
 * composed package; entries that are already present are left untouched.
 */
export function composeProfileLock(lockText: string): string {
  const lines = lockText.split('\n')
  for (const pkg of COMPOSED_PACKAGES) {
    insertLockImporterDependency(lines, pkg)
    insertLockSectionEntry(lines, 'packages:', [
      `  ${lockPackageKey(pkg.name)}:`,
      `    resolution: {directory: ${COMPOSED_DIR_NAME}/${pkg.name}, type: directory}`,
    ])
    insertLockSectionEntry(lines, 'snapshots:', [
      `  ${lockPackageKey(pkg.name)}: {}`,
    ])
  }
  return lines.join('\n')
}

/** One planned copy. */
export interface CopyPlanEntry {
  readonly from: string
  readonly to: string
  /** Directories are copied whole; files are copied one to one. */
  readonly recursive?: boolean
  /** Where a missing source is attributed when the plan is asserted. */
  readonly kind: 'seed' | 'host-runtime' | 'composed-package'
}

/** One planned file copy. */
export interface CopyPlan {
  readonly entries: readonly CopyPlanEntry[]
}

/**
 * Resolve the Sage-owned Harness profile parent for one home directory.
 *
 * @deprecated Runtime callers must resolve paths and read the active pointer;
 * materialization never writes directly to this parent.
 */
export function defaultProfileDir(homedir: string): string {
  return resolveSagePaths({ home: homedir }).profilesDir
}

/** Absolute host child-process entry inside one materialized profile. */
export function hostEntryPath(profileDir: string): string {
  return join(profileDir, HOST_DIR_NAME, 'host', 'index.js')
}

/** Absolute overlay patch file inside one materialized profile. */
export function overlayPath(profileDir: string): string {
  return join(profileDir, HOST_DIR_NAME, 'shell.cordis.patch.yml')
}

/** A09: absolute generated expert-preset file inside one materialized profile. */
export function expertPresetsPath(profileDir: string): string {
  return join(profileDir, HOST_DIR_NAME, 'sage-expert-presets.patch.yml')
}

/**
 * Plan every copy the materializer performs.
 * @param input - seed directory, shell package root, target profile directory, and
 * the repository root composed package paths are relative to.
 * @returns ordered copy entries, seed files first.
 */
export function planMaterialize(input: { seedDir: string; shellRoot: string; profileDir: string; repoRoot?: string }): CopyPlan {
  const repoRoot = input.repoRoot ?? repoRootOf(input.shellRoot)
  return {
    entries: [
      ...SEED_FILES.map(name => ({ from: join(input.seedDir, name), to: join(input.profileDir, name), kind: 'seed' as const })),
      ...HOST_LIB_FILES.map(name => ({
        from: join(input.shellRoot, 'lib', name),
        to: join(input.profileDir, HOST_DIR_NAME, name),
        kind: 'host-runtime' as const,
      })),
      { from: join(input.shellRoot, HOST_CONFIG_FILE), to: overlayPath(input.profileDir), kind: 'host-runtime' as const },
      { from: join(input.shellRoot, EXPERT_PRESETS_FILE), to: expertPresetsPath(input.profileDir), kind: 'host-runtime' as const },
      ...COMPOSED_PACKAGES.flatMap(pkg => {
        const from = join(repoRoot, pkg.dir)
        const to = composedPackageDir(input.profileDir, pkg.name)
        return [
          ...COMPOSED_PACKAGE_FILES.map(name => ({ from: join(from, name), to: join(to, name), kind: 'composed-package' as const })),
          ...COMPOSED_PACKAGE_DIRS.map(name => ({ from: join(from, name), to: join(to, name), kind: 'composed-package' as const, recursive: true })),
        ]
      }),
    ],
  }
}
