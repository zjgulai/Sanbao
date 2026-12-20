/**
 * AP-T02 (ADR-0687 D3) + Wave F4 (`TKT-F4-03` / `B-04`):
 * 5-category local `$SAGE_ROOT` component reuse inspector & all 6 itemized idempotent
 * mount executors (`skill`, `workflow`, `knowledge_base`, `extension_package`,
 * `workbench` / `DutySlot`, `tool_service` / `connector`) for `AccessPlanCoordinator`.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

import type { AutomationSchedule, PlaybookStep } from '../../appservice/contracts.js'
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
  type AccessReceiptItemState,
} from '../../domain/access-plan-contracts.js'
import type { KnowledgeOwnershipScope } from '../../domain/evo-contracts.js'
import { EXPERT_REGISTRY } from '../../product/expert-registry.generated.js'
import type { SagePaths } from '../../profile/paths.js'
import type { CapabilityRegistryStateV1, CapabilitySevenDimVector } from '../../security/capability-registry.js'
import type { ConnectorRegistry } from '../extensions/connector-registry.js'
import { readExpertDirectory, upsertAccessPlanCustomExpert } from '../extensions/expert-directory-store.js'
import { readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../extensions/extensions.js'
import { buildConnectorSecretRefId } from '../extensions/secret-scrubber.js'
import { installSkillFiles, skillBodyExists, type SkillInstallFile } from '../extensions/skill-install.js'
import { setExpertKnowledgeBinding } from '../knowledge/expert-kb-bindings.js'
import { readKnowledgeBases, upsertAccessPlanKnowledgeBase } from '../knowledge/knowledge-store.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import { importSagepack, type SagepackBundle } from '../knowledge/sagepack-bundle.js'
import { stripSkillFrontmatter } from './expert-sop-skill-loader.js'

const SUPPORTED_CAPABILITY_STANDARDS = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'v1', 'v2'])
const SUPPORTED_ENGINE_INTERFACES = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'cordis-v1', 'sage-v1', 'sage-v2'])
const GENERATION_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u
const SAFE_COMPONENT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const STORE_V2_ENGINE_INTERFACE_RE =
  /^(?:cordis|sage|mcp|desktop-wb|skill|sage-pack|ext|svc|storyboard-spec|remake-spec)(?:-[a-z0-9]+)*-v[12]$/u

let atomicWriteCounter = 0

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
  readonly pinnedPublicKeyPem?: string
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
  readonly simulateFailureCode?: string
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
  readonly pinnedPublicKeyPem?: string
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
  | { readonly state: 'active-in-current-generation' }
  | { readonly state: 'staged-restart-required'; readonly restartRequired: true }
  | { readonly state: 'failed'; readonly code: string }
  | { readonly state: 'unknown_timeout'; readonly code?: string }

export type ConnectorMountAdapterOutcome =
  | { readonly state: 'mounted-active' }
  | { readonly state: 'pending-auth-or-restart'; readonly code?: string }
  | { readonly state: 'failed'; readonly code: string }
  | { readonly state: 'unknown_timeout'; readonly code?: string }

export type AccessPlanConnectorRegistryPort =
  Pick<ConnectorRegistry, 'getAllRecords' | 'importMcpServersJson'>
  & Partial<Pick<ConnectorRegistry, 'listSanitized'>>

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

function writeControlledFile0600(rootBoundary: string, targetPath: string, payload: string | Uint8Array): boolean {
  const resolvedRoot = resolve(rootBoundary)
  const resolvedTarget = resolve(targetPath)
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + sep)) return false
  try {
    const parentDir = dirname(resolvedTarget)
    if (existsSync(parentDir) && lstatSync(parentDir).isSymbolicLink()) return false
    mkdirSync(parentDir, { recursive: true, mode: 0o700 })
    if (lstatSync(parentDir).isSymbolicLink()) return false
    if (existsSync(resolvedTarget) && lstatSync(resolvedTarget).isSymbolicLink()) return false
    const tmpPath = `${resolvedTarget}.tmp-${String(process.pid)}-${String(++atomicWriteCounter)}`
    writeFileSync(tmpPath, payload, { mode: 0o600 })
    renameSync(tmpPath, resolvedTarget)
    return true
  } catch {
    return false
  }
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
): { readonly ok: true; readonly authorizedAndActive: boolean } | { readonly ok: false; readonly code: string } {
  const trimmed = connSlug.trim()
  if (trimmed === '' || trimmed.length > 64) return { ok: false, code: 'mcp-connector-invalid' }
  if (ctx.connectorRegistry !== undefined) {
    const existing = ctx.connectorRegistry
      .getAllRecords()
      .find((c) => c.id === trimmed || c.sage.productSlug === trimmed)
    if (existing !== undefined) {
      return { ok: true, authorizedAndActive: isConnectorAuthorizedAndActive(ctx.connectorRegistry, trimmed, bundle) }
    }
    const url = bundle?.url ?? `https://mcp.sagegogo.com/${trimmed}`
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
  }
  writeExtensionsCategoryLayer(ctx.paths, 'connectors', [{ id: trimmed, name: bundle?.displayName ?? trimmed, version }])
  return { ok: true, authorizedAndActive: isConnectorAuthorizedAndActive(ctx.connectorRegistry, trimmed, bundle) }
}

export function unpackAndMountHostExtensionPackage(
  paths: SagePaths,
  input: {
    readonly slug: string
    readonly packageName: string
    readonly version: string
    readonly planCode?: string
    readonly requiresHostRestart: boolean
    readonly bundle?: AccessPlanPluginBundleInput
  },
): PluginMountAdapterOutcome {
  if (!SAFE_COMPONENT_SLUG_RE.test(input.slug)) return { state: 'failed', code: 'extension-slug-invalid' }
  const bundle = input.bundle
  const filesToWrite: { readonly path: string; readonly bytes: Uint8Array }[] = []
  let sagepackMeta: Readonly<Record<string, unknown>> | null = null

  if (bundle?.sagepackBundle !== undefined) {
    const verified = importSagepack(
      bundle.sagepackBundle,
      bundle.pinnedPublicKeyPem === undefined ? undefined : { pinnedPublicKeyPem: bundle.pinnedPublicKeyPem },
    )
    if (!verified.ok) return { state: 'failed', code: verified.code }
    for (const file of verified.files) filesToWrite.push({ path: file.path, bytes: file.bytes })
    sagepackMeta = {
      schema: verified.manifest.schema,
      exportedAt: verified.manifest.exportedAt,
      expert: verified.manifest.expert,
      toolsets: verified.manifest.toolsets,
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
  try {
    if (existsSync(extRoot) && lstatSync(extRoot).isSymbolicLink()) return { state: 'failed', code: 'extension-root-symlink-rejected' }
    mkdirSync(extRoot, { recursive: true, mode: 0o700 })
    if (existsSync(pkgDir) && lstatSync(pkgDir).isSymbolicLink()) return { state: 'failed', code: 'extension-dir-symlink-rejected' }
    mkdirSync(pkgDir, { recursive: true, mode: 0o700 })
  } catch {
    return { state: 'failed', code: 'extension-dir-write-failed' }
  }

  for (const file of filesToWrite) {
    if (!isSafeRelativeSubpath(file.path)) return { state: 'failed', code: 'extension-path-invalid' }
    if (!writeControlledFile0600(pkgDir, join(pkgDir, file.path), file.bytes)) {
      return { state: 'failed', code: 'extension-file-write-failed' }
    }
  }
  if (bundle?.sagepackBundle !== undefined) {
    if (!writeControlledFile0600(pkgDir, join(pkgDir, `${input.slug}.sagepack`), `${canonicalJson(bundle.sagepackBundle)}\n`)) {
      return { state: 'failed', code: 'extension-archive-write-failed' }
    }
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
  if (!writeControlledFile0600(pkgDir, join(pkgDir, 'manifest.json'), `${JSON.stringify(manifestDoc, null, 2)}\n`)) {
    return { state: 'failed', code: 'extension-manifest-write-failed' }
  }

  const contributes = bundle?.contributes
  if (contributes?.skills !== undefined && contributes.skills.length > 0) {
    for (const sk of contributes.skills) {
      if (sk.files !== undefined && sk.files.length > 0) {
        if (sk.files.some((f) => !scanSkillContentSecurity({ relativePath: f.path, content: f.content }).ok)) {
          return { state: 'failed', code: 'skill-ast-poisoned' }
        }
        const installed = installSkillFiles(paths.harnessHome, sk.id, sk.files)
        if (installed.state !== 'installed') return { state: 'failed', code: installed.code }
      }
    }
    writeExtensionsCategoryLayer(paths, 'skills', contributes.skills.map((s) => ({ id: s.id, name: s.name ?? s.id, version: s.version ?? input.version })))
  }
  if (contributes?.agents !== undefined && contributes.agents.length > 0) {
    writeExtensionsCategoryLayer(paths, 'agents', contributes.agents.map((a) => ({ id: a.id, name: a.name ?? a.id, version: a.version ?? input.version })))
  }
  if (contributes?.connectors !== undefined && contributes.connectors.length > 0) {
    writeExtensionsCategoryLayer(paths, 'connectors', contributes.connectors.map((c) => ({ id: c.id, name: c.name ?? c.id, version: c.version ?? input.version })))
  }

  return input.requiresHostRestart
    ? { state: 'staged-restart-required', restartRequired: true }
    : { state: 'active-in-current-generation' }
}

function unpackKnowledgeSagepackToDisk(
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

function extractMarkdownTitle(relPath: string, content: string): string {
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
    const rawScope = kbSpec?.ownershipScope ?? (isOfficialPack ? 'sage_pack' : 'org')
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

export interface SingleItemMountExecution {
  readonly rawState: AccessReceiptItemState | 'unknown_timeout'
  readonly disposition: 'reused' | 'added'
  readonly localRef: string | null
  readonly reasonCode: string
  readonly message: string
  readonly physicalMounted: boolean
  readonly runtimeObserved: boolean
  readonly runtimeEnabled: boolean
  readonly authorized: boolean
  readonly newlyInstalledSkillSlug?: string
  readonly newlyCreatedPlaybookRef?: string
  readonly mountedKnowledgeBaseId?: string
  readonly mountedPlaybookRef?: string
  readonly mountedExpertId?: string
}

function failItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  reasonCode: string,
  message: string,
  authorized: boolean,
  rawState: 'failed' | 'unknown_timeout' = 'failed',
): SingleItemMountExecution {
  return { rawState, disposition, localRef, reasonCode, message, physicalMounted: false, runtimeObserved: false, runtimeEnabled: false, authorized }
}

function okItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  message: string,
  authorized: boolean,
  extra?: Partial<Pick<SingleItemMountExecution, 'newlyInstalledSkillSlug' | 'newlyCreatedPlaybookRef' | 'mountedKnowledgeBaseId' | 'mountedPlaybookRef' | 'mountedExpertId'>>,
): SingleItemMountExecution {
  return { rawState: 'succeeded', disposition, localRef, reasonCode: '', message, physicalMounted: true, runtimeObserved: true, runtimeEnabled: true, authorized, ...extra }
}

function pendingItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  reasonCode: string,
  message: string,
  authorized: boolean,
): SingleItemMountExecution {
  return { rawState: 'pending', disposition, localRef, reasonCode, message, physicalMounted: true, runtimeObserved: false, runtimeEnabled: false, authorized }
}

function buildDeclaredWorkflowSteps(input: {
  readonly item: AccessPlanItemWire
  readonly planCode: string
  readonly planItems?: readonly AccessPlanItemWire[]
  readonly operatingScope?: Readonly<Record<string, unknown>>
  readonly mountedExpertIdsBySlug?: ReadonlyMap<string, string>
  readonly knowledgeBaseIdBySlug: ReadonlyMap<string, string>
}): readonly Pick<PlaybookStep, 'instruction' | 'expertRef'>[] {
  const { item, planCode, planItems, operatingScope, mountedExpertIdsBySlug, knowledgeBaseIdBySlug } = input
  const itemSeatId = resolveAccessPlanItemSeatId(item)
  const fallbackExpertId = (itemSeatId !== undefined ? findBuiltinExpertSeat(item.slug, itemSeatId)?.id : undefined)
    ?? (mountedExpertIdsBySlug !== undefined ? [...mountedExpertIdsBySlug.values()][0] : undefined)
    ?? null
  const kbRefs = [...knowledgeBaseIdBySlug.keys()]
  const skillSlugs = (planItems ?? []).filter((it) => it.asset_kind === 'skill').map((it) => it.slug)
  const scopeLabel = typeof operatingScope?.account_label === 'string' && operatingScope.account_label.trim() !== ''
    ? operatingScope.account_label.trim()
    : planCode

  return [
    {
      instruction: `核验接入计划 ${planCode}（${scopeLabel}）只读授权边界与前置输入完整性，确认工作流 ${item.slug}@${item.pinned_version} 所需连接器（${item.required_connectors.length > 0 ? item.required_connectors.join('、') : '本地受控输入'}）就绪。`,
      expertRef: fallbackExpertId,
    },
    {
      instruction: `执行 ${item.slug}（v${item.pinned_version}）结构化只读分析${kbRefs.length > 0 ? `，引用已挂载知识包（${kbRefs.join('、')}）` : ''}${skillSlugs.length > 0 ? `并按需加载原子技能（${skillSlugs.join('、')}）` : ''}，缺输入时如实返回无法判断且禁止自由心算。`,
      expertRef: fallbackExpertId,
    },
    {
      instruction: `汇总 ${item.slug} 可核查证据、条款引用与只读交付物摘要，归档至当前绑定工作区成果目录。`,
      expertRef: fallbackExpertId,
    },
  ]
}

export async function mountSingleAccessPlanItem(
  ctx: AccessPlanItemMounterContext,
  input: {
    readonly planCode: string
    readonly item: AccessPlanItemWire
    readonly compatible: boolean
    readonly baseAuthorized: boolean
    readonly specs?: AccessPlanComponentSupplementalSpecs
    readonly knowledgeBaseIdBySlug: ReadonlyMap<string, string>
    readonly mountedExpertIdsBySlug?: ReadonlyMap<string, string>
    readonly planItems?: readonly AccessPlanItemWire[]
    readonly operatingScope?: Readonly<Record<string, unknown>>
    readonly nowIso?: string
  },
): Promise<SingleItemMountExecution> {
  const { item, planCode, specs } = input
  const preExisting = inspectExistingAccessPlanComponent(ctx, item, specs)
  const disposition: 'reused' | 'added' = preExisting.reused ? 'reused' : 'added'

  if (!input.compatible) {
    return failItem(disposition, preExisting.existingRef, 'gate7d-incompatible', 'Component version or capability interface is incompatible with host.', input.baseAuthorized)
  }

  const preflightArtifactFailure = specs?.artifactFailures?.[item.slug]
  if (!(preExisting.reused && preExisting.activeInRuntime) && preflightArtifactFailure !== undefined) {
    return failItem('added', null, preflightArtifactFailure.code, preflightArtifactFailure.message, input.baseAuthorized)
  }

  if (item.asset_kind === 'skill') {
    if (preExisting.reused) return okItem('reused', preExisting.existingRef, 'Reused existing local skill bundle.', input.baseAuthorized)
    const skillSpec = specs?.skills?.[item.slug]
    const mustVerifyRemoteSkill = specs?.requireVerifiedArtifacts === true || item.artifact_delivery?.artifact_sha256 !== undefined
    if (mustVerifyRemoteSkill && (skillSpec?.files === undefined || skillSpec.files.length === 0)) {
      return failItem('added', null, 'skill-artifact-missing', 'Verified SKILL.md bundle is missing; refusing to write placeholder file.', input.baseAuthorized)
    }
    const files: readonly SkillInstallFile[] = skillSpec?.files ?? [
      {
        path: 'SKILL.md',
        content: `---\nname: ${item.slug}\nversion: ${item.pinned_version}\n---\n# ${skillSpec?.name ?? item.slug}\n\n执行 ${item.slug} 只读受控规程。\n`,
      },
    ]
    const manifestFile = files.find((f) => f.path === 'SKILL.md')
    if (manifestFile === undefined || stripSkillFrontmatter(manifestFile.content).trim() === '') {
      return failItem('added', null, 'skill-manifest-empty', 'SKILL.md body is empty or missing; refusing to mount empty skill shell.', input.baseAuthorized)
    }
    if (files.some((f) => !scanSkillContentSecurity({ relativePath: f.path, content: f.content }).ok)) {
      return failItem('added', null, 'skill-ast-poisoned', 'Skill static security scan rejected bundle.', input.baseAuthorized)
    }
    const installed = installSkillFiles(ctx.paths.harnessHome, item.slug, files)
    const layerOk = installed.state === 'installed' && writeExtensionsCategoryLayer(
      ctx.paths,
      'skills',
      [{ id: item.slug, name: skillSpec?.name ?? item.slug, version: item.pinned_version }],
    )
    if (!layerOk) {
      return failItem('added', null, installed.state === 'installed' ? 'skill-registry-write-failed' : installed.code, 'Skill installation failed.', input.baseAuthorized)
    }
    return okItem('added', item.slug, 'Installed skill bundle atomically.', input.baseAuthorized, { newlyInstalledSkillSlug: item.slug })
  }

  if (item.asset_kind === 'tool_service') {
    const connSpec = specs?.connectors?.[item.slug]
    if (connSpec?.simulateFailureCode !== undefined) {
      return failItem(disposition, preExisting.existingRef, connSpec.simulateFailureCode, 'Connector configuration or probe failed.', input.baseAuthorized)
    }
    if (preExisting.reused && preExisting.activeInRuntime) {
      return okItem('reused', preExisting.existingRef, 'Reused active authorized connector.', input.baseAuthorized)
    }
    if (ctx.mountConnector !== undefined) {
      const outcome = await ctx.mountConnector({
        slug: item.slug,
        version: item.pinned_version,
        ...(connSpec === undefined ? {} : { bundle: connSpec }),
      })
      if (outcome.state === 'mounted-active') return okItem(disposition, item.slug, 'Connector mounted and active.', input.baseAuthorized)
      if (outcome.state === 'pending-auth-or-restart') {
        return pendingItem(disposition, item.slug, outcome.code ?? 'connector-pending-auth-or-restart', 'Connector declaration staged; awaiting authorization or host restart.', false)
      }
      if (outcome.state === 'unknown_timeout') {
        return failItem(disposition, null, outcome.code ?? 'connector-operation-timeout', 'Connector mount timed out; reconciliation required.', input.baseAuthorized, 'unknown_timeout')
      }
      return failItem(disposition, null, outcome.code, 'Connector mount failed.', input.baseAuthorized)
    }
    const preReg = ensurePendingConnectorPreRegistered(ctx, item.slug, item.pinned_version, connSpec)
    if (!preReg.ok) return failItem(disposition, null, preReg.code, 'Connector registry import rejected.', input.baseAuthorized)
    if (preReg.authorizedAndActive || connSpec?.authorizedAndActive === true) {
      return okItem(disposition, item.slug, 'Connector registered and verified active.', input.baseAuthorized)
    }
    return pendingItem(disposition, item.slug, 'connector-pending-auth-or-restart', 'Connector registered; awaiting authorization or host restart.', false)
  }

  if (item.asset_kind === 'extension_package') {
    const pkgSpec = specs?.extensionPackages?.[item.slug]
    const packageName = pkgSpec?.packageName ?? item.slug
    if (preExisting.reused && preExisting.activeInRuntime) {
      return okItem('reused', preExisting.existingRef, 'Reused extension package active in current generation.', input.baseAuthorized)
    }
    const adapter = ctx.mountExtensionPackage
      ?? (pkgSpec !== undefined || item.artifact_delivery?.delivery_mode === 'host_extension_bundle'
        ? (adapterInput: { readonly slug: string; readonly packageName: string; readonly planCode?: string; readonly item?: AccessPlanItemWire; readonly bundle?: AccessPlanPluginBundleInput }) =>
            unpackAndMountHostExtensionPackage(ctx.paths, {
              slug: adapterInput.slug,
              packageName: adapterInput.packageName,
              version: item.pinned_version,
              ...(adapterInput.planCode === undefined ? {} : { planCode: adapterInput.planCode }),
              requiresHostRestart: adapterInput.bundle?.requiresHostRestart ?? adapterInput.item?.artifact_delivery?.requires_host_restart ?? true,
              ...(adapterInput.bundle === undefined ? {} : { bundle: adapterInput.bundle }),
            })
        : undefined)

    if (adapter !== undefined) {
      const outcome = await adapter({
        slug: item.slug,
        packageName,
        spec: pkgSpec?.installSpec ?? item.pinned_version,
        mountId: pkgSpec?.mountId ?? item.slug,
        peerRange: pkgSpec?.peerRange ?? null,
        planCode,
        item,
        ...(pkgSpec === undefined ? {} : { bundle: pkgSpec }),
      })
      if (outcome.state === 'active-in-current-generation') {
        return okItem(disposition, `${packageName}@${item.pinned_version}`, 'Extension package unpacked and active in current generation.', input.baseAuthorized)
      }
      if (outcome.state === 'staged-restart-required') {
        return pendingItem(disposition, `${packageName}@${item.pinned_version}`, 'plugin-restart-required', 'Extension package staged; host restart required.', input.baseAuthorized)
      }
      if (outcome.state === 'unknown_timeout') {
        return failItem(disposition, null, outcome.code ?? 'plugin-install-timeout', 'Extension package generation build timed out.', input.baseAuthorized, 'unknown_timeout')
      }
      return failItem(disposition, null, outcome.code, 'Extension package installation failed.', input.baseAuthorized)
    }
    return pendingItem(disposition, `${packageName}@${item.pinned_version}`, 'plugin-restart-required', 'Extension package requires generational host restart.', input.baseAuthorized)
  }

  if (item.asset_kind === 'knowledge_base') {
    const kbSpec = specs?.knowledgeBases?.[item.slug]
    const isOfficialSagePack = item.artifact_delivery?.delivery_mode === 'signed_sagepack_archive' || kbSpec?.sagepackBundle !== undefined
    const rawScope = kbSpec?.ownershipScope ?? (isOfficialSagePack ? 'sage_pack' : 'org')
    const normalizedScope = normalizeKnowledgeOwnershipScope(rawScope)
    if (normalizedScope === null) {
      return failItem(disposition, null, 'knowledge-ownership-scope-invalid', 'Invalid 6-layer knowledge ownershipScope.', input.baseAuthorized)
    }
    if (preExisting.reused && preExisting.existingRef !== null) {
      return okItem('reused', preExisting.existingRef, `Reused ${normalizedScope} knowledge base.`, input.baseAuthorized, { mountedKnowledgeBaseId: preExisting.existingRef })
    }
    const bundleEntries: { readonly title: string; readonly content: string; readonly sourceRef?: string }[] = [...(kbSpec?.entries ?? [])]
    let resolvedName = kbSpec?.name
    if (kbSpec?.sagepackBundle !== undefined) {
      const verified = importSagepack(
        kbSpec.sagepackBundle,
        kbSpec.pinnedPublicKeyPem === undefined ? undefined : { pinnedPublicKeyPem: kbSpec.pinnedPublicKeyPem },
      )
      if (!verified.ok) return failItem(disposition, null, verified.code, 'Signed .sagepack bundle verification failed.', input.baseAuthorized)
      if (!unpackKnowledgeSagepackToDisk(ctx.paths.root, item.slug, kbSpec.sagepackBundle, verified.files)) {
        return failItem(disposition, null, 'sagepack-unpack-write-failed', 'Failed to unpack verified .sagepack into Layer 6 sage_pack directory.', input.baseAuthorized)
      }
      if (resolvedName === undefined || resolvedName.trim() === '') {
        resolvedName = verified.manifest.expert.role || verified.manifest.expert.name || item.slug
      }
      const contentFiles = verified.files.filter((f) => f.path !== 'metadata/pack-governance.json')
      for (const file of contentFiles.length > 0 ? contentFiles : verified.files) {
        const decoded = Buffer.from(file.bytes).toString('utf8').trim()
        if (decoded !== '') {
          bundleEntries.push({
            title: extractMarkdownTitle(file.path, decoded),
            content: decoded,
            sourceRef: `sagepack:${item.slug}@${item.pinned_version}:${file.path}`,
          })
        }
      }
    }
    const mustVerifyRemoteKb = specs?.requireVerifiedArtifacts === true || item.artifact_delivery?.artifact_sha256 !== undefined
    if (mustVerifyRemoteKb && bundleEntries.length === 0) {
      return failItem('added', null, 'knowledge-artifact-missing', 'Verified knowledge pack contains zero cards; refusing to mount empty knowledge base.', input.baseAuthorized)
    }
    const saved = upsertAccessPlanKnowledgeBase(ctx.paths.root, {
      planCode,
      slug: item.slug,
      version: item.pinned_version,
      name: resolvedName ?? item.slug,
      ownershipScope: normalizedScope,
      entries: bundleEntries,
    })
    if (saved.state !== 'saved') return failItem(disposition, null, saved.reason, 'Knowledge base index persistence failed.', input.baseAuthorized)
    return okItem(
      saved.reused ? 'reused' : 'added',
      saved.baseId,
      saved.reused ? `Reused ${saved.ownershipScope} knowledge base.` : `Mounted ${saved.ownershipScope} knowledge base.`,
      input.baseAuthorized,
      { mountedKnowledgeBaseId: saved.baseId },
    )
  }

  if (item.asset_kind === 'workbench') {
    const expSpec = specs?.experts?.[item.slug]
    const resolvedSeatId = expSpec?.builtinExpertId ?? resolveAccessPlanItemSeatId(item)
    const builtin = findBuiltinExpertSeat(item.slug, resolvedSeatId)
    let targetExpertId: string
    let resolvedDisposition: 'reused' | 'added'
    let message: string
    if (builtin !== undefined) {
      targetExpertId = builtin.id
      resolvedDisposition = preExisting.reused ? 'reused' : 'added'
      if (item.slug.toUpperCase() !== builtin.id.toUpperCase()) {
        writeExtensionsCategoryLayer(ctx.paths, 'agents', [
          { id: item.slug, name: expSpec?.name ?? `${builtin.alias} · ${item.slug}`, version: item.pinned_version },
        ])
      }
      bindSeatInActiveProfileJson(ctx.paths, {
        slug: item.slug,
        seatId: builtin.id,
        version: item.pinned_version,
        planCode,
        updatedAt: input.nowIso ?? new Date().toISOString(),
      })
      message = resolvedDisposition === 'reused'
        ? `Reused built-in 53-seat expert ${builtin.id}.`
        : `Bound Store workbench ${item.slug} to 53-seat expert ${builtin.id}.`
    } else {
      const saved = upsertAccessPlanCustomExpert(ctx.paths.root, {
        planCode,
        slug: item.slug,
        version: item.pinned_version,
        name: expSpec?.name ?? item.slug,
        role: expSpec?.role ?? 'Store V2 Specialist',
        duty: expSpec?.duty ?? `Store V2 AccessPlan ${planCode} specialist (${item.slug})`,
        ...(expSpec?.style === undefined ? {} : { style: expSpec.style }),
        ...(expSpec?.skills === undefined ? {} : { skills: expSpec.skills }),
        ...(expSpec?.tools === undefined ? {} : { tools: expSpec.tools }),
        ...(expSpec?.knowledge === undefined ? {} : { knowledge: expSpec.knowledge }),
        ...(expSpec?.group === undefined ? {} : { group: expSpec.group }),
      })
      if (saved.state !== 'saved') {
        return failItem(disposition, null, saved.state === 'rejected' ? saved.code : 'expert-directory-unavailable', 'Custom expert directory write failed.', input.baseAuthorized)
      }
      targetExpertId = saved.id
      resolvedDisposition = saved.reused ? 'reused' : 'added'
      message = saved.reused ? 'Reused custom expert template.' : 'Mounted custom expert template.'
    }
    const kbSlugsToBind = expSpec?.boundKnowledgeBaseSlugs !== undefined
      ? expSpec.boundKnowledgeBaseSlugs
      : [...input.knowledgeBaseIdBySlug.keys()]
    for (const kbSlug of kbSlugsToBind) {
      const kbId = input.knowledgeBaseIdBySlug.get(kbSlug)
      if (kbId !== undefined) {
        setExpertKnowledgeBinding(ctx.paths.root, { expertId: targetExpertId, baseId: kbId, role: 'primary', enabled: true, origin: 'user' })
      }
    }
    return okItem(resolvedDisposition, targetExpertId, message, input.baseAuthorized, { mountedExpertId: targetExpertId })
  }

  if (preExisting.reused && preExisting.existingRef !== null) {
    return okItem('reused', preExisting.existingRef, 'Reused existing Store AccessPlan workflow.', input.baseAuthorized, { mountedPlaybookRef: preExisting.existingRef })
  }
  const wfSpec = specs?.workflows?.[item.slug]
  const stepsInput: readonly Pick<PlaybookStep, 'instruction' | 'expertRef'>[] =
    wfSpec?.steps !== undefined && wfSpec.steps.length > 0
      ? wfSpec.steps.map((s) => ({ instruction: s.instruction, expertRef: s.expertRef ?? null }))
      : buildDeclaredWorkflowSteps({
          item,
          planCode,
          ...(input.planItems === undefined ? {} : { planItems: input.planItems }),
          ...(input.operatingScope === undefined ? {} : { operatingScope: input.operatingScope }),
          ...(input.mountedExpertIdsBySlug === undefined ? {} : { mountedExpertIdsBySlug: input.mountedExpertIdsBySlug }),
          knowledgeBaseIdBySlug: input.knowledgeBaseIdBySlug,
        })
  const saved = ctx.playbookStore.save({
    name: (wfSpec?.title ?? item.slug).slice(0, 100),
    steps: stepsInput,
    savedFrom: 'store_access_plan',
    accessPlanSource: { planCode, slug: item.slug, version: item.pinned_version },
  })
  if (saved.state !== 'saved') {
    return failItem(disposition, null, saved.state === 'refused' ? saved.code : 'playbook-save-failed', 'Playbook save failed.', input.baseAuthorized)
  }
  return okItem(
    preExisting.reused ? 'reused' : 'added',
    saved.playbook.playbookRef,
    preExisting.reused ? 'Reused existing Store AccessPlan workflow.' : 'Mounted Store AccessPlan workflow.',
    input.baseAuthorized,
    {
      mountedPlaybookRef: saved.playbook.playbookRef,
      ...(preExisting.reused ? {} : { newlyCreatedPlaybookRef: saved.playbook.playbookRef }),
    },
  )
}
