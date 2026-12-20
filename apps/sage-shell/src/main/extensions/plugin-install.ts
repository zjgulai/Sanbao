/** T17 (ADR-0486): the generational plugin-install pipeline — the only honest answer to
 *  "install a plugin" inside a receipt-sealed profile (ADR-0479 D3).
 *
 *  A market install request is modeled as a NEW GENERATION INPUT, never a runtime change:
 *
 *    1. admit — packaged roots, duplicates (ledger + seed manifest), declared peer
 *       incompatibility and a busy pipeline are named refusals, not crashes;
 *    2. commit inputs — the install entry lands in `<root>/plugin-installs.json` and the
 *       mount row lands in `cordis.local.patch.yml` BEFORE the transaction runs, so an
 *       interrupted install still reads as intent (the loader reports the missing package
 *       rather than a silently inert dep);
 *    3. transact — `materializeProfile` rebuilds the generation from seed + the whole
 *       ledger through `applyInputs`; attestation and the receipt seal whatever resolves;
 *    4. settle — success flips the active pointer and answers `installed` with
 *       `restartRequired: true` (the running host stays on the previous generation until
 *       relaunch — an install can NEVER be live in the same boot); failure removes the
 *       mount row and the ledger entry it wrote and answers the pipeline stage's own
 *       named code (`incompatible-version`, `plugin-resolve-failed`, …).
 *
 *  Ordering note: the mount row deliberately lands before the transaction — it is the
 *  rollback-friendly write, while the activated generation is the point of no return. */

import { randomUUID } from 'node:crypto'
import { writeAtomicBytes0600, writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { writeExtensionsCategoryLayer } from './extensions.js'
import { dshPeerOk } from '../../profile/dsh-peer-compat.js'
import { applyLocalPatchRemint, withLocalPatchMutex } from '../runtime/generation-remint.js'
import { GENERATION_MATRIX_OVERLAY_FILE } from '../runtime/generation-matrix-overlay.js'
import {
  computeDesiredDependencies,
  fetchNpmLatest,
  PLUGIN_READONLY_NAMES,
  updateVerdict,
} from './plugin-lifecycle.js'
import type { PluginInstallEntryView, PluginInstallJobView } from '../../appservice/contracts.js'
import type { OperationStepReceipt } from '../../domain/evo-contracts.js'
import type { OperationReceiptStore } from './operation-receipt-store.js'
import {
  LOCAL_PATCH_FILE,
  readActiveProfile,
  type SagePaths,
} from '../../profile/paths.js'
import { materializeProfile, type MaterializedProfile, type MaterializeProfileInput } from '../../profile/materialize.js'
import type { PackagedGenerationMaterializeInput } from '../../profile/packaged-plugin-generation.js'
import {
  PluginInstallError,
  createDesiredSetPluginApplyInputs,
  createPluginApplyInputs,
  readPluginInstallLedger,
  writePluginInstallLedger,
  type PluginInstallEntry,
} from '../../profile/plugin-generation-inputs.js'
import { isRecord } from '../../base/record.js'

export const PLUGIN_MOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u
/** Mount-row namespaces owned by other writers in the same patch file. */
const RESERVED_MOUNT_ID_PREFIXES = ['mcp-client-'] as const

export type PluginInstallJobPhase = 'running' | 'installed' | 'failed'

/** The wire shapes live in contracts.ts — one fact, one home. The contract's
 *  PluginInstallEntryView is structurally a PluginInstallEntry plus the fold verdict
 *  (`installed` = the dependency verifies inside the ACTIVE generation's manifest;
 *  `staged` = ledger intent not yet proven) and the mount-row declaration fact. */
export type { PluginInstallEntryView, PluginInstallJobView }

export type PluginInstallStatus =
  | { readonly state: 'read', readonly job: PluginInstallJobView | null, readonly installs: readonly PluginInstallEntryView[] }
  | { readonly state: 'unavailable', readonly code: string }

export type PluginInstallWriteOutcome =
  | { readonly state: 'accepted', readonly job: PluginInstallJobView, readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly state: 'refused' | 'unavailable', readonly code: string }

export interface PluginInstallRequest {
  readonly name: string
  readonly spec: string
  readonly mountId: string
  readonly peerRange?: string | null
}

export interface PluginInstallStoreDeps {
  readonly paths: SagePaths
  /** Packaged boots clone the ACTIVE generation (PM10) — there is no seed and no
   *  system pnpm, so the transaction runs through `materializePackaged` +
   *  `packagedInstall` instead of the dev seed pipeline. */
  readonly packaged: boolean
  readonly seedDir: string
  readonly shellRoot: string
  readonly repoRoot?: string
  readonly now: () => string
  /** The generation transaction; injectable so specs never spawn pnpm. */
  readonly materialize?: (input: MaterializeProfileInput) => Promise<MaterializedProfile>
  /** PM10: the packaged clone transaction (`materializePackagedPluginGeneration`). */
  readonly materializePackaged?: (input: PackagedGenerationMaterializeInput) => Promise<MaterializedProfile>
  /** PM10: packaged pnpm runner — `(profileDir, frozen)`; absent refuses packaged installs. */
  readonly packagedInstall?: (profileDir: string, frozen: boolean) => Promise<void>
  /** PM11: the local-patch remint seam toggle rides; defaults to `applyLocalPatchRemint`. */
  readonly applyLocalPatchRemint?: typeof applyLocalPatchRemint
  /** PM11: npm `latest` lookup; injectable so specs never touch the network. */
  readonly fetchNpmLatest?: typeof fetchNpmLatest
  /** PM10: receipt artifacts the packaged clone re-mints (attestation + generation overlay). */
  readonly resealedArtifacts?: readonly string[]
  /** Test seam: the ACTIVE generation's dependency specs — defaults to the sealed
   *  receipt-verified reader; specs inject a fixture map instead of a full generation. */
  readonly activeDependencySpecs?: (paths: SagePaths) => Promise<Readonly<Record<string, string>> | null>
  /** Compares a fresh artifact-set digest to the shipped compatibility recording —
   *  absent when the repo publications are unreachable (e.g. packaged lineage). */
  readonly pairDriftOf?: (artifactSetDigest: string) => boolean | undefined
  /** T19 (ADR-0490): forwarded verbatim into the generation transaction so the staged
   *  generation can mint its own compatibility overlay before the receipt seals. Absent
   *  (packaged lineage, specs) keeps shipped-only pairing — exactly the old behavior. */
  readonly mintCompatibilityOverlay?: MaterializeProfileInput['mintCompatibilityOverlay']
  readonly findBoundKnowledgeBaseIds?: (ref: string) => readonly string[] | undefined
  readonly operationReceipts?: OperationReceiptStore
}

const NAME_PATTERN = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,213}$/u
const SPEC_PATTERN = /^[A-Za-z0-9._~^<>=*@/+:#|-]{1,512}$/u
const NUL = String.fromCharCode(0)

/** A card sends the registry `installSpec` verbatim; a bare name is the `latest` tag. */
function normalizeSpec(name: string, spec: string): string | null {
  if (typeof spec !== 'string' || spec.trim() !== spec || spec === '' || spec.length > 512 || spec.includes(NUL)) return null
  if (spec === name || spec === '*' || spec === 'latest') return 'latest'
  if (!SPEC_PATTERN.test(spec)) return null
  return spec
}

function validName(name: unknown): name is string {
  return typeof name === 'string' && NAME_PATTERN.test(name)
}

function validMountId(mountId: unknown): mountId is string {
  return typeof mountId === 'string' && PLUGIN_MOUNT_ID_PATTERN.test(mountId)
    && !RESERVED_MOUNT_ID_PREFIXES.some((prefix) => mountId.startsWith(prefix))
}

/** Read one row array from the local patch layer (same JSON-row semantics as mcp.ts). */
async function readLocalPatchRows(root: string): Promise<readonly unknown[] | null> {
  const file = join(root, LOCAL_PATCH_FILE)
  if (!existsSync(file)) return []
  try {
    const bytes = await readFile(file)
    const content = bytes.toString('utf8')
    if (!Buffer.from(content, 'utf8').equals(bytes)) return null
    const stripped = content.split('\n').map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#')).join('')
    if (stripped === '' || stripped === '[]') return []
    const parsed: unknown = JSON.parse(stripped)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function declaredIdsOf(element: unknown): readonly string[] {
  const candidates = isRecord(element) && Object.hasOwn(element, 'insert') && Array.isArray(element.insert)
    ? element.insert : [element]
  const ids: string[] = []
  for (const candidate of candidates) {
    if (!isRecord(candidate) || typeof candidate.id !== 'string') return []
    ids.push(candidate.id)
  }
  return ids
}

/** ADR-0579: the async twin now rides the canonical fsync variant. The write stays synchronous
 *  underneath — every store in this process already writes synchronously and the file is small;
 *  the async signature is kept only because callers await it. Byte shape gains the canonical
 *  trailing newline; JSON.parse semantics are unchanged. */
async function writeLocalPatchRows(root: string, rows: readonly unknown[]): Promise<boolean> {
  const file = join(root, LOCAL_PATCH_FILE)
  return writeAtomicJson0600Fsync(file, rows).ok
}

/** Drop exactly the row this store wrote — one `insert` row whose only declared member
 *  carries our mountId and package name; anything else in the file is preserved verbatim. */
async function removePluginMountRow(root: string, mountId: string, name: string): Promise<boolean> {
  const rows = await readLocalPatchRows(root)
  if (rows === null) return false
  const next = rows.filter((element) => !mountRowMatches(element, mountId, name))
  return writeLocalPatchRows(root, next)
}

/** True when the patch element is exactly the mount row this store writes:
 *  `{ insert: [{ id: mountId, name }] }` with no extra member keys. */
function mountRowMatches(element: unknown, mountId: string, name: string): boolean {
  if (!isRecord(element) || !Array.isArray(element.insert) || element.insert.length !== 1) return false
  const row = element.insert[0]
  return isRecord(row) && row.id === mountId && row.name === name
    && Object.keys(row).every((key) => ['id', 'name'].includes(key))
}

/** Synchronous twin of `writeLocalPatchRows` — `applyLocalPatchRemint.writePatch` is a
 *  synchronous seam, so the toggle path cannot await inside it. */
function writeLocalPatchRowsSync(root: string, rows: readonly unknown[]): boolean {
  const file = join(root, LOCAL_PATCH_FILE)
  // ADR-0579: the sync seam reaches the same fsync durability through fsyncSync — the former
  // non-fsync twin was drift, not an intentional weaker contract.
  return writeAtomicJson0600Fsync(file, rows).ok
}

/** The version the ACTIVE generation actually carries for a ledger package — read from
 *  `node_modules/<name>/package.json`, never from the ledger spec (which may be a range). */
async function readInstalledPluginVersion(paths: SagePaths, name: string): Promise<string | null> {
  try {
    const active = await readActiveProfile(paths)
    if (active === null) return null
    const manifest: unknown = JSON.parse(readFileSync(join(active.profileDir, 'node_modules', name, 'package.json'), 'utf8'))
    if (!isRecord(manifest) || typeof manifest.version !== 'string') return null
    return manifest.version
  } catch {
    return null
  }
}

async function readSeedDependencyNames(seedDir: string): Promise<ReadonlySet<string> | null> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(seedDir, 'package.json'), 'utf8'))
    if (!isRecord(manifest) || !isRecord(manifest.dependencies)) return null
    return new Set(Object.keys(manifest.dependencies))
  } catch {
    return null
  }
}

/** name → specifier map of the ACTIVE generation's manifest; null when unprovable.
 *  The packaged transaction needs the specs (not just names) to compute the desired
 *  dependency set a clone-stage install must produce (PM10). */
async function readActiveDependencySpecs(paths: SagePaths): Promise<Readonly<Record<string, string>> | null> {
  try {
    const active = await readActiveProfile(paths)
    if (active === null) return null
    const manifest: unknown = JSON.parse(await readFile(join(active.profileDir, 'package.json'), 'utf8'))
    if (!isRecord(manifest) || !isRecord(manifest.dependencies)) return null
    const specs: Record<string, string> = {}
    for (const [name, spec] of Object.entries(manifest.dependencies)) {
      if (typeof spec === 'string') specs[name] = spec
    }
    return specs
  } catch {
    return null
  }
}

/** PM12 (ADR-0534): bounded diagnostics for install/update failures — `$SAGE_ROOT/logs/
 *  plugin-install.log`, tail-truncated past 256 KiB. Diagnostics never break the pipeline. */
const PLUGIN_INSTALL_LOG_LIMIT = 256 * 1024
async function appendPluginInstallLog(paths: SagePaths, message: string): Promise<void> {
  try {
    const file = join(paths.root, DATA_FILES.logsPluginInstall)
    await mkdir(dirname(file), { recursive: true, mode: 0o700 })
    const line = `${new Date().toISOString()} ${message}\n`
    const info = await stat(file).catch(() => null)
    if (info !== null && info.size > PLUGIN_INSTALL_LOG_LIMIT) {
      const content = await readFile(file, 'utf8')
      const tail = content.slice(-Math.floor(PLUGIN_INSTALL_LOG_LIMIT / 2))
      // ADR-0579: verbatim bytes rotation; a failed rotation skips the append exactly as before.
      if (!writeAtomicBytes0600(file, tail).ok) return
    }
    await appendFile(file, line, { mode: 0o600 })
  } catch { /* diagnostics are best-effort by contract */ }
}

export function createPluginInstallStore(deps: PluginInstallStoreDeps) {
  const materialize = deps.materialize ?? materializeProfile
  const now = deps.now
  const root = deps.paths.root
  /** At most one generation transaction runs: a second request is a named refusal. */
  let job: PluginInstallJobView | null = null

  const settle = (patch: Partial<PluginInstallJobView> & Pick<PluginInstallJobView, 'phase'>): void => {
    if (job === null) return
    job = { ...job, ...patch, finishedAt: now() }
  }

  /** Restore the durable inputs a failed transaction must undo. Install removes the
   *  mount row it wrote; update only restores the ledger (the mount row never changed);
   *  uninstall re-appends the row it removed before restoring the ledger. */
  const runGeneration = async (
    entry: PluginInstallEntry,
    undo: () => Promise<void>,
    retiredLedgerNames: ReadonlySet<string>,
    operation: 'install' | 'update' | 'uninstall' = 'install',
  ): Promise<void> => {
    try {
      // The generation is built from the WHOLE ledger at materialize time — an install
      // never drops a sibling's plugin.
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') throw new PluginInstallError('plugin-ledger-unreadable', 'install ledger unreadable during transaction')
      const dependencies = Object.fromEntries(ledger.entries.map((row) => [row.name, row.spec]))
      let profile: MaterializedProfile
      if (deps.packaged) {
        // PM10: clone the ACTIVE generation — the packaged lineage has no seed and no
        // system pnpm. The desired dep set = active deps minus the PRE-op ledger names
        // plus the CURRENT ledger, so install/update/uninstall share one transaction.
        if (deps.materializePackaged === undefined || deps.packagedInstall === undefined) {
          throw new PluginInstallError('plugin-packaged-pipeline-unavailable', 'packaged generation pipeline is not wired')
        }
        const activeSpecMap = await activeSpecs()
        if (activeSpecMap === null) {
          throw new PluginInstallError('plugin-active-manifest-unreadable', 'active generation manifest is unreadable')
        }
        const desired = computeDesiredDependencies({
          activeDependencies: activeSpecMap,
          retiredLedgerNames,
          ledgerDependencies: dependencies,
        })
        const packagedInstall = deps.packagedInstall
        profile = await deps.materializePackaged({
          paths: deps.paths,
          applyInputs: createDesiredSetPluginApplyInputs(
            { dependencies: desired, judge: ledger.entries.map((row) => row.name) },
            { install: (dir) => packagedInstall(dir, false) },
          ),
          install: (dir) => packagedInstall(dir, true),
          ...(deps.mintCompatibilityOverlay === undefined
            ? {}
            : { mintCompatibilityOverlay: deps.mintCompatibilityOverlay }),
          resealedArtifacts: deps.resealedArtifacts ?? [GENERATION_MATRIX_OVERLAY_FILE],
        })
      } else {
        profile = await materialize({
          seedDir: deps.seedDir,
          shellRoot: deps.shellRoot,
          paths: deps.paths,
          ...(deps.repoRoot === undefined ? {} : { repoRoot: deps.repoRoot }),
          applyInputs: createPluginApplyInputs(dependencies),
          ...(deps.mintCompatibilityOverlay === undefined
            ? {}
            : { mintCompatibilityOverlay: deps.mintCompatibilityOverlay }),
        })
      }
      const pairDrift = deps.pairDriftOf?.(profile.artifactSetDigest) ?? null
      settle({
        phase: 'installed',
        generation: profile.generation,
        code: null,
        detail: operation === 'uninstall' ? 'uninstalled' : null,
        artifactSetDigest: profile.artifactSetDigest,
        pairDrift,
      })
      void appendPluginInstallLog(deps.paths, `${operation === 'uninstall' ? 'uninstalled' : 'installed'} ${entry.name}@${entry.spec} generation=${profile.generation}`)
    } catch (error) {
      const code = error instanceof PluginInstallError ? error.code : 'materialize-failed'
      const detail = error instanceof Error ? error.message.slice(0, 512) : String(error).slice(0, 512)
      await undo()
      settle({ phase: 'failed', code, detail })
      void appendPluginInstallLog(deps.paths, `failed ${entry.name}@${entry.spec} code=${code} detail=${detail}`)
    }
  }

  const activeSpecs = (): Promise<Readonly<Record<string, string>> | null> =>
    deps.activeDependencySpecs === undefined
      ? readActiveDependencySpecs(deps.paths)
      : deps.activeDependencySpecs(deps.paths)
  const activeNames = async (): Promise<ReadonlySet<string> | null> => {
    const specs = await activeSpecs()
    return specs === null ? null : new Set(Object.keys(specs))
  }

  return {
    async install(request: PluginInstallRequest): Promise<PluginInstallWriteOutcome> {
      if (job?.phase === 'running') return { state: 'refused', code: 'plugin-install-busy' }
      // PM10: a packaged lineage without the clone transaction or the bundled pnpm is a
      // named refusal BEFORE any durable input commits — never a half-written install.
      if (deps.packaged && (deps.materializePackaged === undefined || deps.packagedInstall === undefined)) {
        return { state: 'refused', code: 'plugin-packaged-pipeline-unavailable' }
      }
      if (!validName(request.name) || !validMountId(request.mountId)) {
        return { state: 'refused', code: 'plugin-input-invalid' }
      }
      const spec = normalizeSpec(request.name, request.spec)
      if (spec === null) return { state: 'refused', code: 'plugin-input-invalid' }
      if (typeof request.peerRange === 'string' && request.peerRange.trim() !== ''
        && dshPeerOk(request.peerRange) === 'incompatible') {
        return { state: 'refused', code: 'incompatible-version' }
      }
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
      if (ledger.entries.some((row) => row.name === request.name || row.mountId === request.mountId)) {
        return { state: 'refused', code: 'already-installed' }
      }
      if (deps.packaged) {
        // The packaged lineage has no seed manifest — the ACTIVE generation's deps are
        // the base set, so a name already carried there (Tier-0 preinstall included)
        // is a named refusal, never a silent overwrite.
        const activeSpecMap = await activeSpecs()
        if (activeSpecMap !== null && activeSpecMap[request.name] !== undefined) {
          return { state: 'refused', code: 'already-installed' }
        }
      } else {
        const seedNames = await readSeedDependencyNames(deps.seedDir)
        if (seedNames !== null && seedNames.has(request.name)) {
          return { state: 'refused', code: 'already-installed' }
        }
      }
      const entry: PluginInstallEntry = { name: request.name, spec, mountId: request.mountId, requestedAt: now() }
      // Commit the durable inputs BEFORE the transaction (see the header ordering note).
      if (!await writePluginInstallLedger(root, [...ledger.entries, entry])) {
        return { state: 'unavailable', code: 'plugin-ledger-write-failed' }
      }
      if (!writeExtensionsCategoryLayer(deps.paths, 'plugins', [{ id: entry.mountId, name: entry.name }])) {
        await writePluginInstallLedger(root, ledger.entries)
        return { state: 'unavailable', code: 'plugin-mount-write-failed' }
      }
      job = {
        id: randomUUID(), name: entry.name, spec: entry.spec, mountId: entry.mountId,
        phase: 'running', startedAt: now(), finishedAt: null, generation: null, code: null,
        detail: null, artifactSetDigest: null, pairDrift: null,
      }
      const retired = new Set(ledger.entries.map((row) => row.name))
      void runGeneration(entry, async () => {
        await removePluginMountRow(root, entry.mountId, entry.name)
        await writePluginInstallLedger(root, ledger.entries)
      }, retired)
      return { state: 'accepted', job }
    },

    /** PM11 (ADR-0534): flip the mount row in `cordis.local.patch.yml` and remint the
     *  generation descriptor — no dependency rebuild; the package stays installed and
     *  merely unmounts until re-enabled. Read-only packages refuse by name. */
    async toggle(request: { readonly name: string }): Promise<Record<string, unknown>> {
      return withLocalPatchMutex(root, async () => {
        if (job?.phase === 'running') return { state: 'refused', code: 'plugin-install-busy' }
        const ledger = await readPluginInstallLedger(root)
        if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
        const entry = ledger.entries.find((row) => row.name === request.name)
        if (entry === undefined) return { state: 'refused', code: 'plugin-not-installed' }
        if (PLUGIN_READONLY_NAMES.has(entry.name)) return { state: 'refused', code: 'plugin-readonly' }
        const rows = await readLocalPatchRows(root)
        if (rows === null) return { state: 'unavailable', code: 'plugin-patch-unreadable' }
        const enabled = rows.some((row) => mountRowMatches(row, entry.mountId, entry.name))
        const next = enabled
          ? rows.filter((row) => !mountRowMatches(row, entry.mountId, entry.name))
          : [...rows, { insert: [{ id: entry.mountId, name: entry.name }] }]
        // BUG-5.1: include trailing newline matching writeAtomicJson0600Fsync so remint-context SHA-256 matches disk.
        const patchBytes = Buffer.from(`${JSON.stringify(next, null, 2)}\n`)
        const remint = deps.applyLocalPatchRemint ?? applyLocalPatchRemint
        const outcome = await remint({
          paths: deps.paths,
          patchBytes,
          writePatch: () => writeLocalPatchRowsSync(root, next),
        })
        if (outcome.kind === 'refused') {
          return { state: 'refused', code: outcome.code, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }) }
        }
        void appendPluginInstallLog(deps.paths, `toggle ${entry.name} enabled=${String(!enabled)}`)
        return { state: 'saved', name: entry.name, enabled: !enabled }
      })
    },

    /** PM11: registry-truth check — npm `latest` must be an exact stable non-deprecated
     *  non-prerelease version whose `engines.dsh` satisfies the `0.2.2-rc.5` pin. */
    async checkUpdate(request: { readonly name: string }): Promise<Record<string, unknown>> {
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
      const entry = ledger.entries.find((row) => row.name === request.name)
      if (entry === undefined) return { state: 'refused', code: 'plugin-not-installed' }
      const lookup = deps.fetchNpmLatest ?? fetchNpmLatest
      const latest = await lookup(entry.name)
      const installedVersion = await readInstalledPluginVersion(deps.paths, entry.name)
      const verdict = updateVerdict({ spec: entry.spec, latest, installedVersion })
      if (verdict.state === 'refused') return { state: 'refused', code: verdict.code }
      return {
        state: 'read',
        name: entry.name,
        installedVersion,
        latestVersion: latest.version ?? null,
        updatable: verdict.state === 'updatable',
      }
    },

    /** PM11: two-phase update — re-reads npm `latest` (the check-update answer is never
     *  trusted), then rewrites the ledger spec and reruns the whole generation
     *  transaction. Failure restores the previous ledger; the old version stays. */
    async update(request: { readonly name: string }): Promise<PluginInstallWriteOutcome> {
      if (job?.phase === 'running') return { state: 'refused', code: 'plugin-install-busy' }
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
      const entry = ledger.entries.find((row) => row.name === request.name)
      if (entry === undefined) return { state: 'refused', code: 'plugin-not-installed' }
      if (PLUGIN_READONLY_NAMES.has(entry.name)) return { state: 'refused', code: 'plugin-readonly' }
      const lookup = deps.fetchNpmLatest ?? fetchNpmLatest
      const latest = await lookup(entry.name)
      const installedVersion = await readInstalledPluginVersion(deps.paths, entry.name)
      const verdict = updateVerdict({ spec: entry.spec, latest, installedVersion })
      if (verdict.state === 'refused') return { state: 'refused', code: verdict.code }
      if (verdict.state === 'current') return { state: 'refused', code: 'plugin-already-latest' }
      const ledgerBefore = ledger.entries
      const ledgerAfter = ledgerBefore.map((row) => row.name === entry.name ? { ...row, spec: verdict.version } : row)
      if (!await writePluginInstallLedger(root, ledgerAfter)) {
        return { state: 'unavailable', code: 'plugin-ledger-write-failed' }
      }
      const updated: PluginInstallEntry = { ...entry, spec: verdict.version }
      job = {
        id: randomUUID(), name: entry.name, spec: verdict.version, mountId: entry.mountId,
        phase: 'running', startedAt: now(), finishedAt: null, generation: null, code: null,
        detail: null, artifactSetDigest: null, pairDrift: null,
      }
      const retired = new Set(ledgerBefore.map((row) => row.name))
      void runGeneration(updated, async () => {
        await writePluginInstallLedger(root, ledgerBefore)
      }, retired)
      return { state: 'accepted', job }
    },

    /** PM11: uninstall — drop the ledger entry and the mount row, then rerun the
     *  generation transaction so the next activation simply lacks the package.
     *  Read-only packages refuse by name; failure restores both durable inputs. */
    async uninstall(request: { readonly name: string }): Promise<PluginInstallWriteOutcome> {
      if (job?.phase === 'running') return { state: 'refused', code: 'plugin-install-busy' }
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
      const entry = ledger.entries.find((row) => row.name === request.name)
      if (entry === undefined) return { state: 'refused', code: 'plugin-not-installed' }
      if (PLUGIN_READONLY_NAMES.has(entry.name)) return { state: 'refused', code: 'plugin-readonly' }
      const rows = await readLocalPatchRows(root)
      if (rows === null) return { state: 'unavailable', code: 'plugin-patch-unreadable' }
      const removedRows = rows.filter((row) => mountRowMatches(row, entry.mountId, entry.name))
      const next = rows.filter((row) => !mountRowMatches(row, entry.mountId, entry.name))
      const ledgerBefore = ledger.entries
      const ledgerAfter = ledgerBefore.filter((row) => row.name !== entry.name)
      if (!await writePluginInstallLedger(root, ledgerAfter)) {
        return { state: 'unavailable', code: 'plugin-ledger-write-failed' }
      }
      // BUG-5.2: await writeLocalPatchRows so a write failure actually triggers ledger rollback.
      if (!await writeLocalPatchRows(root, next)) {
        await writePluginInstallLedger(root, ledgerBefore)
        return { state: 'unavailable', code: 'plugin-mount-write-failed' }
      }
      job = {
        id: randomUUID(), name: entry.name, spec: entry.spec, mountId: entry.mountId,
        phase: 'running', startedAt: now(), finishedAt: null, generation: null, code: null,
        detail: 'uninstalling', artifactSetDigest: null, pairDrift: null,
      }
      let operationSteps: readonly OperationStepReceipt[] | undefined
      if (deps.operationReceipts !== undefined) {
        const operationId = `plugin-uninstall:${entry.name}:${job.id.slice(0, 8)}`
        const impactedKbs = [
          ...(deps.findBoundKnowledgeBaseIds?.(entry.mountId) ?? []),
          ...(deps.findBoundKnowledgeBaseIds?.(entry.name) ?? []),
        ]
        const uniqueKbCount = new Set(impactedKbs).size
        const steps: OperationStepReceipt[] = [
          {
            operationId,
            stepKey: 'register_kb',
            state: 'succeeded',
            retainedObjectSummary: uniqueKbCount > 0
              ? `关联知识库检查：${String(uniqueKbCount)} 个关联知识库保留原数据，已解除挂载`
              : '关联知识库检查：无关联知识库受影响',
            retryableSingleStep: false,
          },
          {
            operationId,
            stepKey: 'verify_runtime',
            state: 'pending',
            retainedObjectSummary: `正在重构扩展运行时环境以卸载 ${entry.name}`,
            retryableSingleStep: false,
          },
        ]
        const recorded = deps.operationReceipts.record({ operationId, targetType: 'plugin', targetRef: entry.name, steps })
        operationSteps = recorded?.steps ?? steps
      }
      const retired = new Set(ledgerBefore.map((row) => row.name))
      void runGeneration(entry, async () => {
        const current = await readLocalPatchRows(root)
        if (current !== null) {
          await writeLocalPatchRows(root, [...current, ...removedRows])
        }
        await writePluginInstallLedger(root, ledgerBefore)
      }, retired, 'uninstall')
      return {
        state: 'accepted',
        job,
        ...(operationSteps === undefined ? {} : { operationSteps }),
      }
    },

    async status(): Promise<PluginInstallStatus> {
      const ledger = await readPluginInstallLedger(root)
      if (ledger.state !== 'read') return { state: 'unavailable', code: 'plugin-ledger-unreadable' }
      const [activeNameSet, patchRows] = await Promise.all([
        activeNames(),
        readLocalPatchRows(root),
      ])
      const declaredIds = new Set((patchRows ?? []).flatMap((row) => declaredIdsOf(row)))
      return {
        state: 'read',
        job,
        installs: ledger.entries.map((entry) => ({
          ...entry,
          state: activeNameSet !== null && activeNameSet.has(entry.name) ? 'installed' as const : 'staged' as const,
          mountDeclared: declaredIds.has(entry.mountId),
        })),
      }
    },
  }
}
