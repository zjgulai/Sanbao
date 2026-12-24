/**
 * AP-T02 (ADR-0687 D3) + Wave F4 (`TKT-F4-03` / `B-04`):
 * 5-category local `$SAGE_ROOT` component reuse inspector & all 6 itemized idempotent
 * mount executors (`skill`, `workflow`, `knowledge_base`, `extension_package`,
 * `workbench` / `DutySlot`, `tool_service` / `connector`) for `AccessPlanCoordinator`.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AutomationSchedule } from '../../appservice/contracts.js'
import { canonicalJson } from '../../base/canonical-json.js'
import { extractSecretPlaceholders, normalizeProductSlug } from '../../base/mcp-universal-contract.js'
import { isRecord } from '../../base/record.js'
import { parseSemVer } from '../../base/semver.js'
import { scanSkillContentSecurity } from '../../base/skill-ast-scanner.js'
import {
  ACCESS_PLAN_SEAT_ID_RE,
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  normalizeKnowledgeOwnershipScope,
  resolveAccessPlanItemSeatId,
  type AccessPlanItemWire,
  type AccessPlanOwnershipScopeInput,
  type AccessPlanResourceCategory,
} from '../../domain/access-plan-contracts.js'
import type { KnowledgeOwnershipScope } from '../../domain/evo-contracts.js'
import { EXPERT_REGISTRY } from '../../product/expert-registry.generated.js'
import type { SagePaths } from '../../profile/paths.js'
import type { CapabilityRegistryStateV1, CapabilitySevenDimVector } from '../../security/capability-registry.js'
import type { ConnectorRegistry } from '../extensions/connector-registry.js'
import { readExpertDirectory } from '../extensions/expert-directory-store.js'
import { readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../extensions/extensions.js'
import { buildConnectorSecretRefId } from '../extensions/secret-scrubber.js'
import { installSkillFiles, skillBodyExists, type SkillInstallFile } from '../extensions/skill-install.js'
import { readKnowledgeBases } from '../knowledge/knowledge-store.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import { importSagepack, type SagepackArtifactKind, type SagepackBundle } from '../knowledge/sagepack-bundle.js'
import { writeControlledFile0600 } from './access-plan-write-guard.js'
export { writeControlledFile0600 }
import {
  cleanupExtensionOwnership,
  hasExtensionsLayerEntry,
  inspectSkillOwnership,
  snapshotExistingFile,
  type AccessPlanConnectorOwnershipReceipt,
  type AccessPlanExtensionOwnershipReceipt,
  type AccessPlanFileSnapshot,
  type AccessPlanSkillOwnershipReceipt,
} from './access-plan-ownership-rollback.js'

const SUPPORTED_CAPABILITY_STANDARDS = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'v1', 'v2'])
const SUPPORTED_ENGINE_INTERFACES = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'cordis-v1', 'sage-v1', 'sage-v2'])
const GENERATION_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u
const SAFE_COMPONENT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const STORE_V2_ENGINE_INTERFACE_RE =
  /^(?:cordis|sage|mcp|desktop-wb|skill|sage-pack|ext|svc|storyboard-spec|remake-spec)(?:-[a-z0-9]+)*-v[12]$/u

export interface AccessPlanWorkflowBundleInput {
  readonly title?: string
  readonly steps?: readonly { readonly instruction: string; readonly expertRef?: string | null }[]
}

export interface AccessPlanExpertBundleInput {
  readonly builtinExpertId?: string
  readonly name?: string
  readonly role?: string
  readonly duty?: string
  readonly style?: string
  readonly skills?: readonly string[]
  readonly tools?: readonly string[]
  readonly knowledge?: string
  readonly group?: string | null
  readonly boundKnowledgeBaseSlugs?: readonly string[]
}

export interface AccessPlanKnowledgeBundleInput {
  readonly name?: string
  readonly ownershipScope?: AccessPlanOwnershipScopeInput
  readonly sagepackBundle?: SagepackBundle | unknown
  readonly expectedSlug?: string
  readonly expectedArtifactKind?: SagepackArtifactKind
  readonly expectedArtifactSha256?: string
  readonly entries?: readonly { readonly title: string; readonly content: string; readonly sourceRef?: string }[]
}

export interface AccessPlanSkillBundleInput {
  readonly name?: string
  readonly files?: readonly SkillInstallFile[]
}

export interface AccessPlanConnectorBundleInput {
  readonly displayName?: string
  readonly url?: string
  readonly transport?: 'streamable-http' | 'sse' | 'stdio'
  readonly command?: string
  readonly args?: readonly string[]
  readonly authorizedAndActive?: boolean
}

export interface AccessPlanExtensionContributedCapabilities {
  readonly skills?: readonly { readonly id: string; readonly name?: string; readonly version?: string; readonly files?: readonly SkillInstallFile[] }[]
  readonly agents?: readonly { readonly id: string; readonly name?: string; readonly version?: string }[]
  readonly connectors?: readonly { readonly id: string; readonly name?: string; readonly version?: string; readonly url?: string }[]
}

export interface AccessPlanPluginBundleInput {
  readonly packageName?: string
  readonly displayName?: string
  readonly installSpec?: string
  readonly mountId?: string
  readonly peerRange?: string | null
  readonly requiresHostRestart?: boolean
  readonly sagepackBundle?: SagepackBundle | unknown
  readonly expectedSlug?: string
  readonly expectedArtifactKind?: SagepackArtifactKind
  readonly expectedArtifactSha256?: string
  readonly manifest?: Readonly<Record<string, unknown>>
  readonly files?: readonly { readonly path: string; readonly content: string | Uint8Array }[]
  readonly contributes?: AccessPlanExtensionContributedCapabilities
}

export interface AccessPlanAutomationBundleInput {
  readonly workflowSlug: string
  readonly name?: string
  readonly schedule?: AutomationSchedule
  readonly requestedEnabled?: boolean
}

export interface AccessPlanArtifactFailureRecord {
  readonly code: string
  readonly message: string
}

export interface AccessPlanComponentSupplementalSpecs {
  readonly workflows?: Readonly<Record<string, AccessPlanWorkflowBundleInput>>
  readonly experts?: Readonly<Record<string, AccessPlanExpertBundleInput>>
  readonly knowledgeBases?: Readonly<Record<string, AccessPlanKnowledgeBundleInput>>
  readonly skills?: Readonly<Record<string, AccessPlanSkillBundleInput>>
  readonly connectors?: Readonly<Record<string, AccessPlanConnectorBundleInput>>
  readonly extensionPackages?: Readonly<Record<string, AccessPlanPluginBundleInput>>
  readonly automations?: readonly AccessPlanAutomationBundleInput[]
  readonly capabilityStatesBySlug?: Readonly<Record<string, CapabilityRegistryStateV1>>
  readonly sevenDimOverridesBySlug?: Readonly<Record<string, Partial<CapabilitySevenDimVector>>>
  readonly artifactFailures?: Readonly<Record<string, AccessPlanArtifactFailureRecord>>
  readonly requireVerifiedArtifacts?: boolean
}

export type PluginMountAdapterOutcome =
  | { readonly state: 'active-in-current-generation'; readonly ownershipReceipt?: AccessPlanExtensionOwnershipReceipt }
  | { readonly state: 'staged-restart-required'; readonly restartRequired: true; readonly ownershipReceipt?: AccessPlanExtensionOwnershipReceipt }
  | { readonly state: 'failed'; readonly code: string; readonly ownershipReceipt?: AccessPlanExtensionOwnershipReceipt }
  | { readonly state: 'unknown_timeout'; readonly code?: string; readonly ownershipReceipt?: AccessPlanExtensionOwnershipReceipt }

export type ConnectorMountAdapterOutcome =
  | { readonly state: 'mounted-active'; readonly ownershipReceipt?: AccessPlanConnectorOwnershipReceipt }
  | { readonly state: 'pending-auth-or-restart'; readonly code?: string; readonly ownershipReceipt?: AccessPlanConnectorOwnershipReceipt }
  | { readonly state: 'failed'; readonly code: string; readonly ownershipReceipt?: AccessPlanConnectorOwnershipReceipt }
  | { readonly state: 'unknown_timeout'; readonly code?: string; readonly ownershipReceipt?: AccessPlanConnectorOwnershipReceipt }

export type AccessPlanConnectorRegistryPort =
  Pick<ConnectorRegistry, 'getAllRecords' | 'importMcpServersJson'>
  & Partial<Pick<ConnectorRegistry, 'listSanitized' | 'removeConnector'>>

export interface AccessPlanItemMounterContext {
  readonly paths: SagePaths
  readonly playbookStore: PlaybookStore
  readonly connectorRegistry?: AccessPlanConnectorRegistryPort
  readonly activeGenerationPlugins?: () => Readonly<Record<string, string>>
  readonly mountExtensionPackage?: (input: {
    readonly slug: string
    readonly packageName: string
    readonly spec: string
    readonly mountId: string
    readonly peerRange?: string | null
    readonly planCode?: string
    readonly item?: AccessPlanItemWire
    readonly bundle?: AccessPlanPluginBundleInput
  }) => Promise<PluginMountAdapterOutcome> | PluginMountAdapterOutcome
  readonly mountConnector?: (input: {
    readonly slug: string
    readonly version: string
    readonly bundle?: AccessPlanConnectorBundleInput
  }) => Promise<ConnectorMountAdapterOutcome> | ConnectorMountAdapterOutcome
}

function isSafeRelativeSubpath(relPath: string): boolean {
  if (relPath === '' || relPath.length > 240 || relPath.includes('\\') || relPath.includes('\u0000')) return false
  if (relPath.startsWith('/') || /^[A-Za-z]:/u.test(relPath)) return false
  return relPath.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && seg.length <= 80)
}

function extractGenerationFromProfileCurrentText(rawText: string): string | null {
  const trimmed = rawText.trim()
  if (trimmed === '') return null
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!isRecord(parsed)) return null
      for (const key of ['activeGeneration', 'generation', 'profileId'] as const) {
        const candidate = parsed[key]
        if (typeof candidate === 'string' && GENERATION_SLUG_RE.test(candidate.trim())) return candidate.trim()
      }
      return null
    } catch {
      return null
    }
  }
  return GENERATION_SLUG_RE.test(trimmed) ? trimmed : null
}

/**
 * Safely parses `profile-current.json` whether it is a JSON pointer object
 * (`{ schemaVersion, generation, manifestSha256, activatedAt }` / `{ activeGeneration / profileId / activeSeatId }`)
 * OR a plain generation slug, plus unpacked active (`requiresHostRestart: false`) extensions.
 */
export function readActiveProfileGenerationPlugins(paths: SagePaths): Readonly<Record<string, string>> {
  const out: Record<string, string> = {}
  try {
    if (existsSync(paths.activeProfileFile) && !lstatSync(paths.activeProfileFile).isSymbolicLink()) {
      const generation = extractGenerationFromProfileCurrentText(readFileSync(paths.activeProfileFile, 'utf8'))
      if (generation !== null) {
        for (const baseDir of [paths.generationsDir, paths.profilesDir]) {
          const pkgFile = join(baseDir, generation, 'package.json')
          if (!existsSync(pkgFile) || lstatSync(pkgFile).isSymbolicLink()) continue
          const parsed: unknown = JSON.parse(readFileSync(pkgFile, 'utf8'))
          if (!isRecord(parsed) || !isRecord(parsed.dependencies)) continue
          for (const [name, version] of Object.entries(parsed.dependencies)) {
            if (typeof version === 'string' && out[name] === undefined) out[name] = version
          }
        }
      }
    }
  } catch {
    // Ignore unreadable pointer and inspect unpacked extensions.
  }
  try {
    const extRoot = join(paths.root, 'extensions')
    if (existsSync(extRoot) && !lstatSync(extRoot).isSymbolicLink() && lstatSync(extRoot).isDirectory()) {
      for (const entry of readdirSync(extRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || !SAFE_COMPONENT_SLUG_RE.test(entry.name)) continue
        const manifestFile = join(extRoot, entry.name, 'manifest.json')
        if (!existsSync(manifestFile) || lstatSync(manifestFile).isSymbolicLink()) continue
        const parsed: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'))
        if (!isRecord(parsed) || parsed.requiresHostRestart !== false) continue
        if (typeof parsed.version === 'string' && parsed.version !== '') {
          const pkgName = typeof parsed.packageName === 'string' && parsed.packageName !== '' ? parsed.packageName : entry.name
          if (out[pkgName] === undefined) out[pkgName] = parsed.version
          if (out[entry.name] === undefined) out[entry.name] = parsed.version
        }
      }
    }
  } catch {
    // Ignore malformed extension subdirectories.
  }
  return out
}

export interface ActiveProfileSeatBindingEntry {
  readonly seatId: string
  readonly version: string
  readonly planCode: string
  readonly updatedAt: string
}

export function readActiveProfileSeatBindings(
  paths: SagePaths,
): { readonly activeSeatId: string | null; readonly seatBindings: Readonly<Record<string, ActiveProfileSeatBindingEntry>> } {
  try {
    if (!existsSync(paths.activeProfileFile) || lstatSync(paths.activeProfileFile).isSymbolicLink()) return { activeSeatId: null, seatBindings: {} }
    const raw = readFileSync(paths.activeProfileFile, 'utf8').trim()
    if (!raw.startsWith('{')) return { activeSeatId: null, seatBindings: {} }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { activeSeatId: null, seatBindings: {} }
    const activeSeatId = typeof parsed.activeSeatId === 'string' && ACCESS_PLAN_SEAT_ID_RE.test(parsed.activeSeatId) ? parsed.activeSeatId : null
    const seatBindings: Record<string, ActiveProfileSeatBindingEntry> = {}
    if (isRecord(parsed.seatBindings)) {
      for (const [slug, val] of Object.entries(parsed.seatBindings)) {
        if (isRecord(val) && typeof val.seatId === 'string' && ACCESS_PLAN_SEAT_ID_RE.test(val.seatId)
          && typeof val.version === 'string' && typeof val.planCode === 'string' && typeof val.updatedAt === 'string') {
          seatBindings[slug] = { seatId: val.seatId, version: val.version, planCode: val.planCode, updatedAt: val.updatedAt }
        }
      }
    }
    return { activeSeatId, seatBindings }
  } catch {
    return { activeSeatId: null, seatBindings: {} }
  }
}

export function bindSeatInActiveProfileJson(
  paths: SagePaths,
  input: { readonly slug: string; readonly seatId: string; readonly version: string; readonly planCode: string; readonly updatedAt: string },
): boolean {
  if (!ACCESS_PLAN_SEAT_ID_RE.test(input.seatId)) return false
  try {
    if (!existsSync(paths.activeProfileFile) || lstatSync(paths.activeProfileFile).isSymbolicLink()) return false
    const raw = readFileSync(paths.activeProfileFile, 'utf8').trim()
    if (!raw.startsWith('{')) return false
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return false
    const prev = isRecord(parsed.seatBindings) ? parsed.seatBindings : {}
    const nextDoc = { ...parsed, activeSeatId: input.seatId, seatBindings: { ...prev, [input.slug]: { seatId: input.seatId, version: input.version, planCode: input.planCode, updatedAt: input.updatedAt } } }
    return writeControlledFile0600(paths.root, paths.activeProfileFile, `${JSON.stringify(nextDoc, null, 2)}\n`)
  } catch {
    return false
  }
}

export function isConnectorAuthorizedAndActive(
  connectorRegistry: AccessPlanConnectorRegistryPort | undefined,
  connSlug: string,
  bundle?: AccessPlanConnectorBundleInput,
): boolean {
  if (connectorRegistry === undefined) return bundle?.authorizedAndActive === true
  const normSlug = normalizeProductSlug(connSlug)
  const record = connectorRegistry
    .getAllRecords()
    .find((c) => c.id === connSlug || c.sage.productSlug === connSlug || c.sage.productSlug === normSlug)
  if (record === undefined) return false
  if (bundle?.authorizedAndActive === true) return true
  if (bundle?.authorizedAndActive === false) return false
  if (typeof connectorRegistry.listSanitized === 'function') {
    const view = connectorRegistry.listSanitized().find((v) => v.id === record.id)
    if (view !== undefined) return view.secretEntries.every((entry) => entry.configured)
  }
  for (const val of [...Object.values(record.headers ?? {}), ...Object.values(record.env ?? {})]) {
    if (extractSecretPlaceholders(val).length > 0) return false
  }
  return true
}

export function ensurePendingConnectorPreRegistered(
  ctx: Pick<AccessPlanItemMounterContext, 'paths' | 'connectorRegistry'>,
  connSlug: string,
  version: string,
  bundle?: AccessPlanConnectorBundleInput,
): { readonly ok: true; readonly authorizedAndActive: boolean; readonly ownershipReceipt?: AccessPlanConnectorOwnershipReceipt } | { readonly ok: false; readonly code: string } {
  const trimmed = connSlug.trim()
  if (trimmed === '' || trimmed.length > 64) return { ok: false, code: 'mcp-connector-invalid' }
  const hadLayerEntry = hasExtensionsLayerEntry(ctx.paths, 'connectors', trimmed)
  let createdRegistryRecord = false
  if (ctx.connectorRegistry !== undefined) {
    const existing = ctx.connectorRegistry
      .getAllRecords()
      .find((c) => c.id === trimmed || c.sage.productSlug === trimmed)
    if (existing !== undefined) {
      return { ok: true, authorizedAndActive: isConnectorAuthorizedAndActive(ctx.connectorRegistry, trimmed, bundle) }
    }
    const url = typeof bundle?.url === 'string' ? bundle.url.trim() : ''
    if (url === '') return { ok: false, code: 'mcp-url-missing' }
    const secretRefId = buildConnectorSecretRefId(trimmed, 'authorization')
    const spec: Record<string, unknown> = {
      displayName: bundle?.displayName ?? trimmed,
      transport: bundle?.transport ?? 'streamable-http',
      url,
      ...(bundle?.authorizedAndActive === true ? {} : { headers: { Authorization: `Bearer {{secret:${secretRefId}}}` } }),
    }
    let imported = ctx.connectorRegistry.importMcpServersJson({ mcpServers: { [trimmed]: spec } })
    if (!imported.ok && imported.code === 'connector-slug-conflict') {
      const suffix = trimmed.replace(/[^a-zA-Z0-9]/gu, '').toLowerCase().slice(-6) || 'ap'
      const fallbackSlug = normalizeProductSlug(`${normalizeProductSlug(trimmed).slice(0, Math.max(2, 23 - suffix.length))}_${suffix}`)
      imported = ctx.connectorRegistry.importMcpServersJson({
        mcpServers: { [trimmed]: { ...spec, sage: { productSlug: fallbackSlug } } },
      })
    }
    if (!imported.ok) return { ok: false, code: imported.code }
    createdRegistryRecord = true
  }
  const layerOk = writeExtensionsCategoryLayer(ctx.paths, 'connectors', [{ id: trimmed, name: bundle?.displayName ?? trimmed, version }])
  if (!layerOk) {
    if (createdRegistryRecord && ctx.connectorRegistry?.removeConnector !== undefined) {
      ctx.connectorRegistry.removeConnector(trimmed, { clearSecrets: true })
    }
    return { ok: false, code: 'connector-layer-write-failed' }
  }
  const ownershipReceipt: AccessPlanConnectorOwnershipReceipt = {
    connectorSlug: trimmed,
    createdRegistryRecord,
    addedConnectorsLayerEntry: !hadLayerEntry,
  }
  return { ok: true, authorizedAndActive: isConnectorAuthorizedAndActive(ctx.connectorRegistry, trimmed, bundle), ownershipReceipt }
}

export function unpackAndMountHostExtensionPackage(
  paths: SagePaths,
  input: {
    readonly slug: string
    readonly packageName: string
    readonly version: string
    readonly planCode?: string
    readonly requiresHostRestart: boolean
    readonly expectedSlug?: string
    readonly expectedArtifactKind?: SagepackArtifactKind
    readonly expectedArtifactSha256?: string
    readonly bundle?: AccessPlanPluginBundleInput
  },
): PluginMountAdapterOutcome {
  if (!SAFE_COMPONENT_SLUG_RE.test(input.slug)) return { state: 'failed', code: 'extension-slug-invalid' }
  if (input.bundle?.sagepackBundle !== undefined && input.bundle?.files !== undefined) {
    return { state: 'failed', code: 'extension-mixed-unsigned-files-forbidden' }
  }
  if (
    input.bundle?.sagepackBundle !== undefined
    && (input.bundle?.contributes !== undefined || input.bundle?.manifest !== undefined)
  ) {
    return { state: 'failed', code: 'extension-mixed-unsigned-sidecar-forbidden' }
  }
  const bundle = input.bundle
  const filesToWrite: { readonly path: string; readonly bytes: Uint8Array }[] = []
  let sagepackMeta: Readonly<Record<string, unknown>> | null = null

  if (bundle?.sagepackBundle !== undefined) {
    const expectedArtifactSha256 = input.expectedArtifactSha256 ?? bundle.expectedArtifactSha256
    const verified = importSagepack(bundle.sagepackBundle, {
      expectedArtifactKind: 'extension_package',
      expectedSlug: input.slug,
      ...(expectedArtifactSha256 === undefined ? {} : { expectedArtifactSha256 }),
    })
    if (!verified.ok) return { state: 'failed', code: verified.code }
    for (const file of verified.files) filesToWrite.push({ path: file.path, bytes: file.bytes })
    sagepackMeta = {
      schema: verified.metadata.schema,
      exportedAt: verified.metadata.exportedAt,
      expert: verified.metadata.expert,
      toolsets: verified.metadata.toolsets,
    }
  }
  if (bundle?.files !== undefined) {
    for (const file of bundle.files) {
      if (!isSafeRelativeSubpath(file.path)) return { state: 'failed', code: 'extension-path-invalid' }
      filesToWrite.push({
        path: file.path,
        bytes: typeof file.content === 'string' ? Buffer.from(file.content, 'utf8') : file.content,
      })
    }
  }

  const extRoot = join(paths.root, 'extensions')
  const pkgDir = join(extRoot, input.slug)
  const pkgExistedBefore = existsSync(pkgDir)
  const createdRelativePaths: string[] = []
  const overwrittenRelativeFiles: AccessPlanFileSnapshot[] = []
  const touchedRelativePaths = new Set<string>()
  const contributedSkills: AccessPlanSkillOwnershipReceipt[] = []
  const addedAgentsLayerIds: string[] = []
  const addedConnectorsLayerIds: string[] = []
  const makeExtensionReceipt = (): AccessPlanExtensionOwnershipReceipt => ({
    slug: input.slug,
    createdExtensionDir: !pkgExistedBefore,
    createdRelativePaths,
    overwrittenRelativeFiles,
    contributedSkills,
    addedAgentsLayerIds,
    addedConnectorsLayerIds,
  })
  const failWithCleanup = (code: string): PluginMountAdapterOutcome => {
    cleanupExtensionOwnership(paths, makeExtensionReceipt())
    return { state: 'failed', code }
  }
  const trackCreatedRelativePath = (relPath: string): void => {
    if (pkgExistedBefore && !createdRelativePaths.includes(relPath)) createdRelativePaths.push(relPath)
  }
  const captureOverwritten = (relPath: string): void => {
    if (!pkgExistedBefore || touchedRelativePaths.has(relPath)) return
    const segments = relPath.split('/')
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return
    touchedRelativePaths.add(relPath)
    const snapshot = snapshotExistingFile(join(pkgDir, ...segments), relPath)
    if (snapshot !== null) overwrittenRelativeFiles.push(snapshot)
  }
  try {
    if (existsSync(extRoot) && lstatSync(extRoot).isSymbolicLink()) return { state: 'failed', code: 'extension-root-symlink-rejected' }
    mkdirSync(extRoot, { recursive: true, mode: 0o700 })
    if (existsSync(pkgDir) && lstatSync(pkgDir).isSymbolicLink()) return { state: 'failed', code: 'extension-dir-symlink-rejected' }
    mkdirSync(pkgDir, { recursive: true, mode: 0o700 })
  } catch {
    return failWithCleanup('extension-dir-write-failed')
  }

  for (const file of filesToWrite) {
    if (!isSafeRelativeSubpath(file.path)) return failWithCleanup('extension-path-invalid')
    const targetPath = join(pkgDir, file.path)
    const existedBefore = existsSync(targetPath)
    captureOverwritten(file.path)
    if (!writeControlledFile0600(pkgDir, targetPath, file.bytes)) {
      return failWithCleanup('extension-file-write-failed')
    }
    if (!existedBefore) trackCreatedRelativePath(file.path)
  }
  if (bundle?.sagepackBundle !== undefined) {
    const archiveRel = `${input.slug}.sagepack`
    const archivePath = join(pkgDir, archiveRel)
    const archiveExistedBefore = existsSync(archivePath)
    captureOverwritten(archiveRel)
    if (!writeControlledFile0600(pkgDir, archivePath, `${canonicalJson(bundle.sagepackBundle)}\n`)) {
      return failWithCleanup('extension-archive-write-failed')
    }
    if (!archiveExistedBefore) trackCreatedRelativePath(archiveRel)
  }

  const manifestDoc: Record<string, unknown> = {
    ...(isRecord(bundle?.manifest) ? bundle.manifest : {}),
    slug: input.slug,
    packageName: input.packageName,
    displayName: bundle?.displayName ?? input.packageName,
    version: input.version,
    ...(input.planCode === undefined ? {} : { planCode: input.planCode }),
    requiresHostRestart: input.requiresHostRestart,
    unpackedFiles: filesToWrite.map((f) => f.path),
    ...(sagepackMeta === null ? {} : { sagepack: sagepackMeta }),
    mountedAt: new Date().toISOString(),
  }
  const manifestPath = join(pkgDir, 'manifest.json')
  const manifestExistedBefore = existsSync(manifestPath)
  captureOverwritten('manifest.json')
  if (!writeControlledFile0600(pkgDir, manifestPath, `${JSON.stringify(manifestDoc, null, 2)}\n`)) {
    return failWithCleanup('extension-manifest-write-failed')
  }
  if (!manifestExistedBefore) trackCreatedRelativePath('manifest.json')

  const contributes = bundle?.contributes
  if (contributes?.skills !== undefined && contributes.skills.length > 0) {
    for (const sk of contributes.skills) {
      const skillOwnership = inspectSkillOwnership(paths.harnessHome, sk.id, sk.files ?? [])
      if (sk.files !== undefined && sk.files.length > 0) {
        if (sk.files.some((f) => !scanSkillContentSecurity({ relativePath: f.path, content: f.content }).ok)) {
          return failWithCleanup('skill-ast-poisoned')
        }
        const installed = installSkillFiles(paths.harnessHome, sk.id, sk.files)
        if (installed.state !== 'installed') return failWithCleanup(installed.code)
      }
      contributedSkills.push({
        slug: sk.id,
        createdSkillDir: skillOwnership.createdSkillDir,
        createdFilePaths: skillOwnership.createdFilePaths,
        overwrittenFiles: skillOwnership.overwrittenFiles,
        addedSkillsLayerEntry: !hasExtensionsLayerEntry(paths, 'skills', sk.id),
      })
    }
    const wroteSkillsLayer = writeExtensionsCategoryLayer(paths, 'skills', contributes.skills.map((s) => ({ id: s.id, name: s.name ?? s.id, version: s.version ?? input.version })))
    if (!wroteSkillsLayer) return failWithCleanup('extension-skill-layer-write-failed')
  }
  if (contributes?.agents !== undefined && contributes.agents.length > 0) {
    const addedIds = contributes.agents.map((a) => a.id).filter((id) => !hasExtensionsLayerEntry(paths, 'agents', id))
    if (!writeExtensionsCategoryLayer(paths, 'agents', contributes.agents.map((a) => ({ id: a.id, name: a.name ?? a.id, version: a.version ?? input.version })))) {
      return failWithCleanup('extension-agents-layer-write-failed')
    }
    addedAgentsLayerIds.push(...addedIds)
  }
  if (contributes?.connectors !== undefined && contributes.connectors.length > 0) {
    const addedIds = contributes.connectors.map((c) => c.id).filter((id) => !hasExtensionsLayerEntry(paths, 'connectors', id))
    if (!writeExtensionsCategoryLayer(paths, 'connectors', contributes.connectors.map((c) => ({ id: c.id, name: c.name ?? c.id, version: c.version ?? input.version })))) {
      return failWithCleanup('extension-connectors-layer-write-failed')
    }
    addedConnectorsLayerIds.push(...addedIds)
  }

  return input.requiresHostRestart
    ? { state: 'staged-restart-required', restartRequired: true, ownershipReceipt: makeExtensionReceipt() }
    : { state: 'active-in-current-generation', ownershipReceipt: makeExtensionReceipt() }
}

export function unpackKnowledgeSagepackToDisk(
  root: string,
  slug: string,
  sagepackBundle: unknown,
  verifiedFiles: readonly { readonly path: string; readonly bytes: Uint8Array }[],
): boolean {
  if (!SAFE_COMPONENT_SLUG_RE.test(slug)) return false
  const packRoot = join(root, 'knowledge', 'sage_pack')
  const slugDir = join(packRoot, slug)
  try {
    if (existsSync(packRoot) && lstatSync(packRoot).isSymbolicLink()) return false
    mkdirSync(packRoot, { recursive: true, mode: 0o700 })
    if (existsSync(slugDir) && lstatSync(slugDir).isSymbolicLink()) return false
    mkdirSync(slugDir, { recursive: true, mode: 0o700 })
  } catch {
    return false
  }
  if (!writeControlledFile0600(packRoot, join(packRoot, `${slug}.sagepack`), `${canonicalJson(sagepackBundle)}\n`)) return false
  for (const file of verifiedFiles) {
    if (!isSafeRelativeSubpath(file.path) || !writeControlledFile0600(slugDir, join(slugDir, file.path), file.bytes)) return false
  }
  return true
}

export function extractMarkdownTitle(relPath: string, content: string): string {
  const headingMatch = /^#\s+(.+)$/mu.exec(content)
  return headingMatch?.[1] !== undefined && headingMatch[1].trim() !== '' ? headingMatch[1].trim().slice(0, 120) : relPath
}

export function mapAssetKindToCategory(kind: AccessPlanItemWire['asset_kind']): AccessPlanResourceCategory {
  if (kind === 'workflow') return 'workflow'
  if (kind === 'workbench') return 'expert'
  if (kind === 'knowledge_base') return 'knowledge'
  return 'extension'
}

export function isAccessPlanItemCompatible(item: AccessPlanItemWire): boolean {
  if (parseSemVer(item.pinned_version) === null) return false
  const capStd = item.capability_standard_version.trim().toLowerCase()
  const engVer = item.engine_interface_version.trim().toLowerCase()
  if (EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(engVer)) return false
  const capOk = SUPPORTED_CAPABILITY_STANDARDS.has(capStd) || parseSemVer(capStd) !== null
  const engOk = SUPPORTED_ENGINE_INTERFACES.has(engVer) || STORE_V2_ENGINE_INTERFACE_RE.test(engVer) || parseSemVer(engVer) !== null
  return capOk && engOk
}

export function findBuiltinExpertSeat(slug: string, explicitId?: string) {
  const candidates = [explicitId, slug, slug.toUpperCase()].filter((x): x is string => typeof x === 'string' && x !== '')
  for (const candidate of candidates) {
    const byId = EXPERT_REGISTRY.experts.find(
      (seat) => seat.id.toUpperCase() === candidate.toUpperCase() || seat.alias === candidate,
    )
    if (byId !== undefined) return byId
  }
  return undefined
}

export function inspectExistingAccessPlanComponent(
  ctx: AccessPlanItemMounterContext,
  item: AccessPlanItemWire,
  specs?: AccessPlanComponentSupplementalSpecs,
): { readonly reused: boolean; readonly existingRef: string | null; readonly activeInRuntime: boolean } {
  if (item.asset_kind === 'skill') {
    const hasBody = skillBodyExists(ctx.paths.harnessHome, item.slug)
    const ext = readExtensionsUserLayer(ctx.paths).entries.skills
    const matched = ext.state === 'read' ? ext.items.find((e) => e.id === item.slug && e.version === item.pinned_version) : undefined
    const reused = hasBody && matched !== undefined
    return { reused, existingRef: reused ? item.slug : null, activeInRuntime: reused }
  }
  if (item.asset_kind === 'tool_service') {
    const normSlug = normalizeProductSlug(item.slug)
    const existing = ctx.connectorRegistry
      ?.getAllRecords()
      .find((c) => c.id === item.slug || c.sage.productSlug === item.slug || c.sage.productSlug === normSlug)
    const active = existing !== undefined && isConnectorAuthorizedAndActive(ctx.connectorRegistry, item.slug, specs?.connectors?.[item.slug])
    return { reused: existing !== undefined, existingRef: existing?.id ?? null, activeInRuntime: active }
  }
  if (item.asset_kind === 'extension_package') {
    const pkgName = specs?.extensionPackages?.[item.slug]?.packageName ?? item.slug
    const activePkgs = ctx.activeGenerationPlugins?.() ?? {}
    const activeVer = activePkgs[pkgName] ?? activePkgs[item.slug]
    const reused = activeVer === item.pinned_version
    return { reused, existingRef: reused ? `${pkgName}@${activeVer}` : null, activeInRuntime: reused }
  }
  if (item.asset_kind === 'knowledge_base') {
    const kbSpec = specs?.knowledgeBases?.[item.slug]
    const isOfficialPack = item.artifact_delivery?.delivery_mode === 'signed_sagepack_archive' || kbSpec?.sagepackBundle !== undefined
    const rawScope = isOfficialPack ? 'sage_pack' : (kbSpec?.ownershipScope ?? 'org')
    const normalizedScope: KnowledgeOwnershipScope = normalizeKnowledgeOwnershipScope(rawScope) ?? (isOfficialPack ? 'sage_pack' : 'org')
    const bases = readKnowledgeBases(ctx.paths.root)
    const matched = bases.state === 'read'
      ? bases.bases.find((b) => (
          b.accessPlanSource?.slug === item.slug
          && b.accessPlanSource.version === item.pinned_version
          && (b.ownershipScope ?? b.mcpBinding?.ownershipScope) === normalizedScope
          && (!isOfficialPack || b.documentCount > 0)
        ))
      : undefined
    return { reused: matched !== undefined, existingRef: matched?.baseId ?? null, activeInRuntime: matched !== undefined }
  }
  if (item.asset_kind === 'workbench') {
    const expSpec = specs?.experts?.[item.slug]
    const directBuiltin = findBuiltinExpertSeat(item.slug, expSpec?.builtinExpertId)
    if (directBuiltin !== undefined) return { reused: true, existingRef: directBuiltin.id, activeInRuntime: true }
    const wireSeatId = resolveAccessPlanItemSeatId(item)
    const mappedBuiltin = wireSeatId === undefined ? undefined : findBuiltinExpertSeat(item.slug, wireSeatId)
    if (mappedBuiltin !== undefined) {
      const agentsLayer = readExtensionsUserLayer(ctx.paths).entries.agents
      const agentMounted = agentsLayer.state === 'read'
        && agentsLayer.items.some((entry) => entry.id === item.slug && entry.version === item.pinned_version)
      const pointerSeats = readActiveProfileSeatBindings(ctx.paths)
      const pointerBound = pointerSeats.seatBindings[item.slug]?.seatId === mappedBuiltin.id
        && pointerSeats.seatBindings[item.slug]?.version === item.pinned_version
      return agentMounted || pointerBound
        ? { reused: true, existingRef: mappedBuiltin.id, activeInRuntime: true }
        : { reused: false, existingRef: null, activeInRuntime: false }
    }
    const dir = readExpertDirectory(ctx.paths.root)
    const matched = dir.state === 'read'
      ? dir.experts.find((e) => e.accessPlanSource?.slug === item.slug && e.accessPlanSource.version === item.pinned_version)
      : undefined
    return { reused: matched !== undefined, existingRef: matched?.expertId ?? null, activeInRuntime: matched !== undefined }
  }
  const listed = ctx.playbookStore.list()
  const matched = listed.state === 'read'
    ? listed.playbooks.find((b) => b.savedFrom === 'store_access_plan' && b.accessPlanSource?.slug === item.slug && b.accessPlanSource.version === item.pinned_version)
    : undefined
  return { reused: matched !== undefined, existingRef: matched?.playbookRef ?? null, activeInRuntime: matched !== undefined }
}
