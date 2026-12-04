/** T17 (ADR-0486): the plugin-install ledger and the generation-input applier.
 *
 * The ledger (`<Sage root>/plugin-installs.json`) is the ONE durable record of the
 * third-party dependencies the user asked to compose into every future generation —
 * a generation input, not runtime state. It sits beside `cordis.local.patch.yml` at
 * the Sage root so it survives generation swaps and is never receipt-sealed.
 *
 * `createPluginApplyInputs` is the callback handed to `materializeProfile`'s
 * `applyInputs` seam: inside the stage it merges the ledger dependencies into the
 * copied manifest, resolves them with pnpm (updating the stage lockfile before the
 * owned-file snapshot), then re-judges every injected package's OWN resolved manifest
 * the way the pinned runtime does — `engines.dsh` decides alone, else every
 * `@deepseek-ai/dsh`/`dsh-*` peer range must satisfy the pin with prereleases
 * participating (upstream `evaluatePluginCompatibility` semantics, mirrored through
 * the repo's single range evaluator `dshPeerOk`). An unmet requirement aborts the
 * stage with `incompatible-version` — nothing attests, nothing activates.
 *
 * This module is deliberately electron-free so `scripts/materialize.mjs` replays the
 * identical ledger through the identical code path the app route uses.
 */

import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { dshPeerOk, SAGE_DSH_PEER_VERSION } from './dsh-peer-compat.js'
import { PLUGIN_INSTALLS_FILE } from './paths.js'
import { isRecord } from '../base/record.js'

export const PLUGIN_INSTALLS_SCHEMA = 'sage.plugin-installs.v1'

/** One desired third-party dependency plus the mount declaration that loads it. */
export interface PluginInstallEntry {
  /** The dependency key — the installed package's real `name`, resolvable under node_modules. */
  readonly name: string
  /** The pnpm dependency specifier verbatim (`latest`, `1.2.3`, `^1.0`, `github:org/repo[#…]`). */
  readonly spec: string
  /** The cordis mount-row id written into `cordis.local.patch.yml`. */
  readonly mountId: string
  readonly requestedAt: string
}

export type PluginInstallLedgerRead =
  | { readonly state: 'read', readonly entries: readonly PluginInstallEntry[] }
  | { readonly state: 'unreadable', readonly code: 'plugin-ledger-unreadable' }

export function pluginInstallLedgerPath(root: string): string {
  return join(root, PLUGIN_INSTALLS_FILE)
}

function isPluginInstallEntry(value: unknown): value is PluginInstallEntry {
  if (!isRecord(value)) return false
  const keys = Object.keys(value).sort()
  if (JSON.stringify(keys) !== JSON.stringify(['mountId', 'name', 'requestedAt', 'spec'].sort())) return false
  return typeof value.name === 'string' && typeof value.spec === 'string'
    && typeof value.mountId === 'string' && typeof value.requestedAt === 'string'
    && !Number.isNaN(Date.parse(value.requestedAt))
}

/** Read the install ledger. Missing file reads as an empty set; malformed fails closed. */
export async function readPluginInstallLedger(root: string): Promise<PluginInstallLedgerRead> {
  const file = pluginInstallLedgerPath(root)
  if (!existsSync(file)) return { state: 'read', entries: [] }
  let value: unknown
  try {
    value = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return { state: 'unreadable', code: 'plugin-ledger-unreadable' }
  }
  if (!isRecord(value) || value.schema !== PLUGIN_INSTALLS_SCHEMA || !Array.isArray(value.entries)
    || value.entries.length > 64 || !value.entries.every(isPluginInstallEntry)) {
    return { state: 'unreadable', code: 'plugin-ledger-unreadable' }
  }
  return { state: 'read', entries: value.entries }
}

/** Atomically rewrite the ledger — tmp + rename, mode 0600, same discipline as the pointer. */
export async function writePluginInstallLedger(
  root: string,
  entries: readonly PluginInstallEntry[],
): Promise<boolean> {
  const file = pluginInstallLedgerPath(root)
  const temporary = join(dirname(file), `.plugin-installs-${randomUUID()}.tmp`)
  let handle: Awaited<ReturnType<typeof open>> | undefined
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    handle = await open(temporary, 'wx', 0o600)
    await handle.writeFile(`${JSON.stringify({ schema: PLUGIN_INSTALLS_SCHEMA, entries }, null, 2)}\n`)
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(temporary, file)
    return true
  } catch {
    return false
  } finally {
    await handle?.close()
    await rm(temporary, { force: true })
  }
}

/** The named failure the generation transaction reports instead of a bare Error. */
export class PluginInstallError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'PluginInstallError'
    this.code = code
  }
}

/**
 * The pinned runtime's requirement semantics on one resolved plugin manifest:
 * `engines.dsh` decides alone; otherwise every `@deepseek-ai/dsh` or
 * `@deepseek-ai/dsh-*` peer range must satisfy the pin. `workspace:^`/`~`/`*` peers
 * mean the current runtime (upstream exempts them explicitly); an absent, unparsable
 * or unsatisfied range is unmet — the same fail-closed reading upstream's
 * `satisfies` produces. Returns the unmet map, empty when compatible.
 */
export function unmetDshRequirements(
  manifest: unknown,
  runtimeVersion: string = SAGE_DSH_PEER_VERSION,
): Record<string, string> {
  if (!isRecord(manifest)) {
    throw new PluginInstallError('plugin-manifest-unreadable', 'resolved plugin manifest is not an object')
  }
  const fields = manifest
  if (isRecord(fields.engines) && Object.hasOwn(fields.engines, 'dsh')) {
    const range = fields.engines.dsh
    if (typeof range !== 'string') {
      throw new PluginInstallError('plugin-manifest-unreadable', 'plugin manifest engines.dsh must be a string')
    }
    return range.trim() !== '' && dshPeerOk(range) === 'ok' ? {} : { 'engines.dsh': range }
  }
  if (!isRecord(fields.peerDependencies)) return {}
  const unmet: Record<string, string> = {}
  for (const [name, range] of Object.entries(fields.peerDependencies)) {
    if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
    if (typeof range !== 'string') {
      throw new PluginInstallError('plugin-manifest-unreadable', `plugin manifest peerDependencies[${JSON.stringify(name)}] must be a string`)
    }
    if (range === 'workspace:^' || range === 'workspace:~' || range === 'workspace:*') continue
    if (range.trim() === '' || dshPeerOk(range) !== 'ok') unmet[name] = range
  }
  return unmet
}

export type PluginStageInstall = (profileDir: string) => Promise<void>

function runPnpmInstall(profileDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['install', '--dir', profileDir, '--prod', '--ignore-scripts'], {
      cwd: profileDir,
      // Both streams are captured: a route-triggered install has no terminal the user
      // watches, so the report rides the failure detail instead of the void.
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => { stdout += chunk })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => { stderr += chunk })
    child.once('error', (error) => {
      reject(new PluginInstallError('pnpm-unavailable', `pnpm failed to start: ${error.message}`))
    })
    child.once('close', (code) => {
      if (code !== 0) {
        const report = `${stderr.trim()}\n${stdout.trim()}`.trim()
        reject(new PluginInstallError(
          'plugin-resolve-failed',
          `pnpm install failed with ${String(code)}: ${report.slice(-512)}`,
        ))
        return
      }
      resolve()
    })
  })
}

async function readResolvedPluginManifest(profileDir: string, name: string): Promise<unknown> {
  const manifestPath = join(profileDir, 'node_modules', name, 'package.json')
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch {
    throw new PluginInstallError('plugin-manifest-unreadable', `resolved plugin manifest is not readable: ${name}`)
  }
}

/**
 * Build the `applyInputs` callback for one generation: merge the ledger dependency
 * set into the staged manifest, resolve it into the staged lockfile and modules,
 * then gate every injected package's resolved manifest on the pinned peer semantics.
 * Refuses to overwrite a dependency the manifest already carries under a different
 * specifier — a collision is named, never silently rewritten.
 */
export function createPluginApplyInputs(
  dependencies: Readonly<Record<string, string>>,
  options: { readonly install?: PluginStageInstall } = {},
): (profileDir: string) => Promise<void> {
  const install = options.install ?? runPnpmInstall
  const additions = Object.entries(dependencies).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return async (profileDir: string): Promise<void> => {
    if (additions.length === 0) return
    const manifestPath = join(profileDir, 'package.json')
    let manifest: unknown
    try {
      manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    } catch {
      throw new PluginInstallError('plugin-manifest-unreadable', 'staged profile manifest is not readable')
    }
    if (!isRecord(manifest)) {
      throw new PluginInstallError('plugin-manifest-unreadable', 'staged profile manifest is not an object')
    }
    const existing = isRecord(manifest.dependencies) ? manifest.dependencies : {}
    for (const [name, spec] of additions) {
      const held = existing[name]
      if (typeof held === 'string' && held !== spec) {
        throw new PluginInstallError('plugin-dep-conflict', `profile already depends on ${name} via ${held}`)
      }
      existing[name] = spec
    }
    manifest.dependencies = existing
    // The stage is disposable: a torn write here dies with the stage, never in a generation.
    await writeStageManifest(manifestPath, manifest)
    await install(profileDir)
    for (const [name] of additions) {
      const resolved = await readResolvedPluginManifest(profileDir, name)
      const unmet = unmetDshRequirements(resolved)
      if (Object.keys(unmet).length > 0) {
        throw new PluginInstallError(
          'incompatible-version',
          `${name} is incompatible with dsh ${SAGE_DSH_PEER_VERSION}: ${JSON.stringify(unmet)}`,
        )
      }
    }
  }
}

/**
 * PM10/PM11 (ADR-0534): the packaged-lineage applier. A cloned generation already carries
 * every previously installed plugin dep, so additive merge cannot express uninstall or
 * downgrade — this variant REWRITES `dependencies` to the exact desired set the caller
 * computed (base deps minus retired ledger names, plus the current ledger). `judge`
 * names the ledger packages whose resolved manifests get the pinned peer re-check;
 * base deps are already attested inside the cloned generation and are not re-judged.
 */
export function createDesiredSetPluginApplyInputs(
  input: {
    readonly dependencies: Readonly<Record<string, string>>
    readonly judge: readonly string[]
  },
  options: { readonly install?: PluginStageInstall } = {},
): (profileDir: string) => Promise<void> {
  const install = options.install ?? runPnpmInstall
  const desired = Object.fromEntries(
    Object.entries(input.dependencies).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  )
  const judge = [...input.judge].sort()
  return async (profileDir: string): Promise<void> => {
    const manifestPath = join(profileDir, 'package.json')
    let manifest: unknown
    try {
      manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    } catch {
      throw new PluginInstallError('plugin-manifest-unreadable', 'staged profile manifest is not readable')
    }
    if (!isRecord(manifest)) {
      throw new PluginInstallError('plugin-manifest-unreadable', 'staged profile manifest is not an object')
    }
    manifest.dependencies = desired
    await writeStageManifest(manifestPath, manifest)
    await install(profileDir)
    for (const name of judge) {
      if (desired[name] === undefined) continue
      const resolved = await readResolvedPluginManifest(profileDir, name)
      const unmet = unmetDshRequirements(resolved)
      if (Object.keys(unmet).length > 0) {
        throw new PluginInstallError(
          'incompatible-version',
          `${name} is incompatible with dsh ${SAGE_DSH_PEER_VERSION}: ${JSON.stringify(unmet)}`,
        )
      }
    }
  }
}

async function writeStageManifest(manifestPath: string, manifest: Record<string, unknown>): Promise<void> {
  const handle = await open(manifestPath, 'w', 0o600)
  try {
    await handle.writeFile(`${JSON.stringify(manifest, null, 2)}\n`)
  } finally {
    await handle.close()
  }
}
