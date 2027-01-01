/**
 * AP-T03 (ADR-0687 D2/D3/D4) + Wave F4 (`TKT-F4-03` / `B-04`):
 * Main-process `/.sage/cloud-commerce` session handlers for Store V2 `AccessPlan`
 * pending trigger consumption, zero-write Dry-Run preview diff, TOCTOU-guarded
 * `/artifacts/<slug>` verified download + confirmation mount, `AccessReceipt`
 * retry-queue flush, and primary-window DOM wake dispatch.
 */
import { createHash } from 'node:crypto'

import { isRecord } from '../../base/record.js'
import { canonicalizeStoreWorkflowSlug } from '../../domain/billing-account-state.js'
import type {
  AccessPlanAssetKind,
  AccessPlanItemWire,
  AccessPlanOwnershipScopeInput,
  AccessPlanSanbaoBucketLabel,
  DesktopStoreAccessPlanArtifactResponse,
  DesktopStoreAccessPlanPullResponse,
  PendingAccessPlanTrigger,
  StoreAccessPlanConfirmRead,
  StoreAccessPlanMountedItemDTO,
  StoreAccessPlanPendingRead,
  StoreAccessPlanPreviewComponentDTO,
  StoreAccessPlanPreviewRead,
  StoreAccessPlanReceiptSyncDTO,
  StoreAccessPlanReceiptsRead,
} from '../../domain/access-plan-contracts.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import type { SagePaths } from '../../profile/paths.js'
import type { AutomationStore } from '../domain/automation-store.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import type { SkillInstallFile } from '../extensions/skill-install.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import { importSagepack } from '../knowledge/sagepack-bundle.js'
import type { DeepLinkWindowHost } from '../session/session-ux-wiring.js'
import type { StoreDeepLinkIntake } from '../shell/store-deeplink-intake.js'
import { PRODUCTION_CLOUD_COMMERCE_BASE_URL } from './cloud-commerce-client.js'
import {
  createAccessPlanCoordinator,
  type AccessPlanComponentSupplementalSpecs,
  type AccessPlanConnectorBundleInput,
  type AccessPlanDryRunDiffEntry,
  type AccessPlanExpertBundleInput,
  type AccessPlanKnowledgeBundleInput,
  type AccessPlanMountedItemOutcome,
  type AccessPlanPluginBundleInput,
  type AccessPlanSkillBundleInput,
  type AccessPlanWorkflowBundleInput,
} from './access-plan-coordinator.js'
import {
  inspectExistingAccessPlanComponent,
  readActiveProfileGenerationPlugins,
  type AccessPlanArtifactFailureRecord,
  type AccessPlanConnectorRegistryPort,
  type AccessPlanExtensionContributedCapabilities,
  type AccessPlanItemMounterContext,
} from './access-plan-item-mounters.js'
import {
  createAccessPlanReceiptQueue,
  recordRedactedAccessPlanAudit,
  type AccessPlanReceiptQueue,
  type AccessPlanReceiptQueueEntry,
} from './access-plan-receipt-queue.js'
import {
  ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED,
  verifyDownloadedAccessPlanArtifact,
  verifyFrozenPlanSnapshot,
} from './desktop-store-access-plan.js'
import type { DesktopStoreClient } from './desktop-store-client.js'
import { getCachedWorkflowDetail } from './store-workflow-schema.js'

const MAX_CACHED_PLANS = 16

export type AccessPlanArtifactPullFn = (
  planCode: string,
  slug: string,
  options?: { readonly billingAccountId?: string; readonly nowMs?: number },
) => Promise<
  | { readonly state: 'read'; readonly data: DesktopStoreAccessPlanArtifactResponse }
  | { readonly state: 'refused'; readonly code: string; readonly retryAfterSeconds?: number | null }
>

export type ArtifactPullCapableStoreClient = DesktopStoreClient & {
  readonly getAccessPlanArtifact?: AccessPlanArtifactPullFn
}

export interface PlaybookWiringSurface {
  readonly playbooks: PlaybookStore['list']
  readonly playbookRuns: PlaybookStore['runs']
  readonly playbookSave: PlaybookStore['save']
  readonly playbookUpdate: PlaybookStore['update']
  readonly playbookDelete: PlaybookStore['delete']
  readonly playbookRun: PlaybookStore['run']
}

export function adaptPlaybookWiringToStore(wiring: PlaybookWiringSurface): PlaybookStore {
  return {
    list: () => wiring.playbooks(),
    runs: () => wiring.playbookRuns(),
    save: (req) => wiring.playbookSave(req),
    update: (req) => wiring.playbookUpdate(req),
    delete: (req) => wiring.playbookDelete(req),
    run: (req) => wiring.playbookRun(req),
  }
}

export function dispatchStoreAccessPlanDeepLink(
  getWindow: () => DeepLinkWindowHost | null | undefined,
  trigger: PendingAccessPlanTrigger,
): boolean {
  const win = getWindow()
  if (win === null || win === undefined || win.isDestroyed()) return false
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  const detail = JSON.stringify({
    planCode: trigger.planCode,
    source: trigger.source,
    receivedAt: trigger.receivedAt,
  })
  void win.webContents.executeJavaScript(
    `window.__SAGE_PENDING_STORE_ACCESS_PLAN__ = ${detail}; window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', { detail: ${detail} }))`,
  ).catch(() => undefined)
  return true
}

function deriveStableHostInstanceId(sageRoot: string): string {
  const digest = createHash('sha256').update(`sage-access-plan-host:${sageRoot}`).digest('hex').slice(0, 16)
  return `sage-desktop-${digest}`
}

function bucketLabelForAssetKind(kind: AccessPlanAssetKind): AccessPlanSanbaoBucketLabel {
  if (kind === 'workflow') return '工作流'
  if (kind === 'workbench') return '专家'
  if (kind === 'knowledge_base') return '知识中心'
  return '扩展'
}

function extractPermissionAndQuotaSummary(pulled: DesktopStoreAccessPlanPullResponse): {
  readonly accountLabel: string
  readonly reservedCredits: number | null
  readonly scopeNotes: readonly string[]
  readonly requestedConnectors: readonly string[]
} {
  const payload = pulled.envelope.payload
  const scope = payload.operating_scope
  const accountLabel = payload.account_id

  let reservedCredits: number | null = null
  for (const key of ['reserved_credits', 'credit_reservation', 'quota_credits', 'budget_credits']) {
    const candidate = scope[key]
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      reservedCredits = candidate
      break
    }
  }

  const scopeNotes: string[] = []
  if (typeof scope.summary === 'string' && scope.summary.trim() !== '') {
    scopeNotes.push(scope.summary.trim().slice(0, 160))
  }
  if (Array.isArray(scope.allowed_domains)) {
    const domains = scope.allowed_domains.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    if (domains.length > 0) scopeNotes.push(`受控域名范围：${domains.slice(0, 6).join('、')}`)
  }
  if (typeof scope.daily_run_quota === 'number' && Number.isFinite(scope.daily_run_quota)) {
    scopeNotes.push(`单日运行配额上限：${String(scope.daily_run_quota)} 次`)
  }
  if (scopeNotes.length === 0) {
    scopeNotes.push('仅授予只读数据拉取与本地归口装配权限，零静默后台派发')
  }

  const connectorSet = new Set<string>()
  for (const item of payload.items) {
    for (const conn of item.required_connectors) {
      if (conn.trim() !== '') connectorSet.add(conn.trim())
    }
  }

  return {
    accountLabel,
    reservedCredits,
    scopeNotes,
    requestedConnectors: [...connectorSet],
  }
}

function toReceiptSyncDTO(entry: AccessPlanReceiptQueueEntry): StoreAccessPlanReceiptSyncDTO {
  return {
    planCode: entry.planCode,
    overallState: entry.overallState,
    syncState: entry.syncState === 'synced'
      ? 'synced'
      : entry.syncState === 'failed_terminal'
        ? 'failed_terminal'
        : 'pending',
    attemptCount: entry.attemptCount,
    lastErrorCode: entry.lastErrorCode,
    remoteReceiptId: entry.remoteReceiptId,
    updatedAt: entry.updatedAt,
  }
}

function toPreviewComponentDTO(
  entry: AccessPlanDryRunDiffEntry,
  requiredConnectorsBySlug: ReadonlyMap<string, readonly string[]>,
  displayNamesBySlug?: ReadonlyMap<string, string>,
): StoreAccessPlanPreviewComponentDTO {
  const displayName = displayNamesBySlug?.get(entry.slug)
    ?? displayNamesBySlug?.get(canonicalizeStoreWorkflowSlug(entry.slug))
  return {
    slug: entry.slug,
    ...(displayName ? { displayName } : {}),
    assetKind: entry.assetKind,
    category: entry.category,
    bucketLabel: bucketLabelForAssetKind(entry.assetKind),
    pinnedVersion: entry.pinnedVersion,
    required: entry.required,
    disposition: entry.disposition,
    existingRef: entry.existingRef,
    requiredConnectors: requiredConnectorsBySlug.get(entry.slug) ?? [],
    preflightSevenDim: entry.preflightSevenDim,
    unmetDimensions: entry.unmetDimensions,
  }
}

function toMountedItemDTO(
  item: AccessPlanMountedItemOutcome,
  displayNamesBySlug?: ReadonlyMap<string, string>,
): StoreAccessPlanMountedItemDTO {
  const displayName = displayNamesBySlug?.get(item.slug)
    ?? displayNamesBySlug?.get(canonicalizeStoreWorkflowSlug(item.slug))
  return {
    slug: item.slug,
    ...(displayName ? { displayName } : {}),
    assetKind: item.assetKind,
    category: item.category,
    bucketLabel: bucketLabelForAssetKind(item.assetKind),
    required: item.required,
    disposition: item.disposition,
    state: item.state,
    retainedSafe: item.retainedSafe,
    reasonCode: item.reasonCode,
    message: item.message,
    sevenDim: item.sevenDim,
    sevenDimPassed: item.sevenDimPassed,
    unmetDimensions: item.unmetDimensions,
  }
}

function parseSkillFilesArray(raw: unknown): readonly SkillInstallFile[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 32) return null
  const out: SkillInstallFile[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.path !== 'string' || typeof entry.content !== 'string') return null
    if (entry.path.trim() === '' || entry.content.trim() === '') return null
    out.push({ path: entry.path, content: entry.content })
  }
  return out
}

function parseExtensionContributes(raw: unknown): AccessPlanExtensionContributedCapabilities | undefined {
  if (!isRecord(raw)) return undefined
  const skills = Array.isArray(raw.skills)
    ? raw.skills.flatMap((s) => {
        if (!isRecord(s) || typeof s.id !== 'string' || s.id.trim() === '') return []
        const files = s.files === undefined ? undefined : parseSkillFilesArray(s.files) ?? undefined
        return [{
          id: s.id.trim(),
          ...(typeof s.name === 'string' ? { name: s.name } : {}),
          ...(typeof s.version === 'string' ? { version: s.version } : {}),
          ...(files === undefined ? {} : { files }),
        }]
      })
    : undefined
  const agents = Array.isArray(raw.agents)
    ? raw.agents.flatMap((a) => (
        isRecord(a) && typeof a.id === 'string' && a.id.trim() !== ''
          ? [{
              id: a.id.trim(),
              ...(typeof a.name === 'string' ? { name: a.name } : {}),
              ...(typeof a.version === 'string' ? { version: a.version } : {}),
            }]
          : []
      ))
    : undefined
  const connectors = Array.isArray(raw.connectors)
    ? raw.connectors.flatMap((c) => (
        isRecord(c) && typeof c.id === 'string' && c.id.trim() !== ''
          ? [{
              id: c.id.trim(),
              ...(typeof c.name === 'string' ? { name: c.name } : {}),
              ...(typeof c.version === 'string' ? { version: c.version } : {}),
              ...(typeof c.url === 'string' ? { url: c.url } : {}),
            }]
          : []
      ))
    : undefined
  return {
    ...(skills === undefined ? {} : { skills }),
    ...(agents === undefined ? {} : { agents }),
    ...(connectors === undefined ? {} : { connectors }),
  }
}

function resolveLocalDisplayName(
  item: AccessPlanItemWire,
  specs: AccessPlanComponentSupplementalSpecs | undefined,
): string | undefined {
  const fromSpec = item.asset_kind === 'tool_service'
    ? specs?.connectors?.[item.slug]?.displayName
    : item.asset_kind === 'workflow'
      ? specs?.workflows?.[item.slug]?.title
      : item.asset_kind === 'workbench'
        ? specs?.experts?.[item.slug]?.name
        : item.asset_kind === 'skill'
          ? specs?.skills?.[item.slug]?.name
          : item.asset_kind === 'knowledge_base'
            ? specs?.knowledgeBases?.[item.slug]?.name
            : specs?.extensionPackages?.[item.slug]?.displayName
  if (typeof fromSpec === 'string' && fromSpec.trim() !== '') return sanitizeSellerOutputText(fromSpec.trim())
  const cached = getCachedWorkflowDetail(canonicalizeStoreWorkflowSlug(item.slug)) ?? getCachedWorkflowDetail(item.slug)
  if (cached?.nameZh) return sanitizeSellerOutputText(cached.nameZh)
  return undefined
}

async function collectItemDisplayNames(
  items: readonly AccessPlanItemWire[],
  specs: AccessPlanComponentSupplementalSpecs | undefined,
  storeClient: DesktopStoreClient,
): Promise<ReadonlyMap<string, string>> {
  const map = new Map<string, string>()
  const missingWorkflows: string[] = []
  for (const item of items) {
    const local = resolveLocalDisplayName(item, specs)
    if (local !== undefined) {
      map.set(item.slug, local)
      map.set(canonicalizeStoreWorkflowSlug(item.slug), local)
    } else if (item.asset_kind === 'workflow') {
      missingWorkflows.push(item.slug)
    }
  }
  if (missingWorkflows.length > 0 && typeof storeClient.catalogDetail === 'function') {
    await Promise.all(missingWorkflows.map(async (slug) => {
      try {
        const res = await storeClient.catalogDetail!(slug)
        if (res.state === 'read' && res.data.nameZh.trim() !== '') {
          const safe = sanitizeSellerOutputText(res.data.nameZh.trim())
          map.set(slug, safe)
          map.set(canonicalizeStoreWorkflowSlug(slug), safe)
        }
      } catch {
        // Leave absent; renderer keeps explicit unavailable wording.
      }
    }))
  }
  return map
}

function isSignedSagepackArchiveItem(item: AccessPlanItemWire): boolean {
  return (item.asset_kind === 'knowledge_base' || item.asset_kind === 'tool_service')
    && item.artifact_delivery?.delivery_mode === 'signed_sagepack_archive'
}

function parseSafeConnectorDescriptorUrl(
  transport: Record<string, unknown>,
  storeOrigin: string,
): { readonly ok: true; readonly url: string; readonly transport: 'streamable-http' | 'sse' } | { readonly ok: false; readonly code: string } {
  if (
    transport.mode === 'stdio'
    || transport.type === 'stdio'
    || typeof transport.command === 'string'
  ) {
    return { ok: false, code: 'connector-transport-stdio-forbidden' }
  }
  const mode = typeof transport.mode === 'string' ? transport.mode : (typeof transport.type === 'string' ? transport.type : '')
  const resolvedTransport: 'streamable-http' | 'sse' | null =
    mode === 'sse' ? 'sse' : (mode === 'streamable-http' || mode === 'controlled_bridge' ? 'streamable-http' : null)
  if (resolvedTransport === null) return { ok: false, code: 'connector-transport-unsupported' }

  if (typeof transport.url === 'string' && transport.url.trim() !== '') {
    try {
      const parsed = new URL(transport.url.trim())
      if (parsed.protocol !== 'https:') return { ok: false, code: 'connector-endpoint-invalid' }
      return { ok: true, url: parsed.toString(), transport: resolvedTransport }
    } catch {
      return { ok: false, code: 'connector-endpoint-invalid' }
    }
  }
  if (typeof transport.bridge_endpoint === 'string' && transport.bridge_endpoint.trim() !== '') {
    const ep = transport.bridge_endpoint.trim()
    if (!ep.startsWith('/') || ep.startsWith('//') || ep.includes('..') || ep.includes('\\') || ep.includes('://') || /[\u0000-\u001f]/u.test(ep)) {
      return { ok: false, code: 'connector-endpoint-invalid' }
    }
    try {
      const base = new URL(storeOrigin)
      if (base.protocol !== 'https:') return { ok: false, code: 'connector-endpoint-invalid' }
      const resolved = new URL(ep, base.origin)
      if (resolved.origin !== base.origin || resolved.protocol !== 'https:') {
        return { ok: false, code: 'connector-endpoint-invalid' }
      }
      return { ok: true, url: resolved.toString(), transport: resolvedTransport }
    } catch {
      return { ok: false, code: 'connector-endpoint-invalid' }
    }
  }
  return { ok: false, code: 'connector-endpoint-invalid' }
}

function hasPresentSagepackBundle(value: unknown): boolean {
  return value !== undefined && value !== null
}

function hasLocalSupplementalBundle(
  item: AccessPlanItemWire,
  specs: AccessPlanComponentSupplementalSpecs | undefined,
): boolean {
  if (specs === undefined) return false
  if (item.asset_kind === 'skill') {
    return (specs.skills?.[item.slug]?.files?.length ?? 0) > 0
  }
  if (item.asset_kind === 'knowledge_base') {
    const kb = specs.knowledgeBases?.[item.slug]
    if (isSignedSagepackArchiveItem(item)) return hasPresentSagepackBundle(kb?.sagepackBundle)
    return kb?.sagepackBundle !== undefined || (kb?.entries?.length ?? 0) > 0
  }
  if (item.asset_kind === 'extension_package') {
    const ext = specs.extensionPackages?.[item.slug]
    return ext?.sagepackBundle !== undefined || (ext?.files?.length ?? 0) > 0 || ext?.manifest !== undefined
  }
  if (item.asset_kind === 'workflow') {
    return (specs.workflows?.[item.slug]?.steps?.length ?? 0) > 0
  }
  if (item.asset_kind === 'workbench') {
    return specs.experts?.[item.slug] !== undefined
  }
  if (item.asset_kind === 'tool_service' && isSignedSagepackArchiveItem(item)) return false
  return specs.connectors?.[item.slug] !== undefined
}

function isNotAvailable404Code(code: string): boolean {
  return code === 'ARTIFACT_BUNDLE_NOT_AVAILABLE' || code === 'store-http-404' || code === 'NOT_FOUND'
}

export async function hydrateVerifiedArtifactsForConfirm(input: {
  readonly pulled: DesktopStoreAccessPlanPullResponse
  readonly baseSpecs: AccessPlanComponentSupplementalSpecs | undefined
  readonly mounterContext: AccessPlanItemMounterContext
  readonly pullArtifact: AccessPlanArtifactPullFn | undefined
  readonly storeOrigin?: string
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly knownSecrets?: readonly string[]
  readonly nowMs: () => number
}): Promise<AccessPlanComponentSupplementalSpecs> {
  const { pulled, baseSpecs, mounterContext, pullArtifact } = input
  const skills: Record<string, AccessPlanSkillBundleInput> = { ...(baseSpecs?.skills ?? {}) }
  const knowledgeBases: Record<string, AccessPlanKnowledgeBundleInput> = { ...(baseSpecs?.knowledgeBases ?? {}) }
  const extensionPackages: Record<string, AccessPlanPluginBundleInput> = { ...(baseSpecs?.extensionPackages ?? {}) }
  const workflows: Record<string, AccessPlanWorkflowBundleInput> = { ...(baseSpecs?.workflows ?? {}) }
  const experts: Record<string, AccessPlanExpertBundleInput> = { ...(baseSpecs?.experts ?? {}) }
  const connectors: Record<string, AccessPlanConnectorBundleInput> = { ...(baseSpecs?.connectors ?? {}) }
  const artifactFailures: Record<string, AccessPlanArtifactFailureRecord> = { ...(baseSpecs?.artifactFailures ?? {}) }
  const storeOrigin = input.storeOrigin ?? PRODUCTION_CLOUD_COMMERCE_BASE_URL

  // XREPO-04: signed_sagepack_archive items must never pass unsigned supplemental entries or connectors.
  for (const item of pulled.envelope.payload.items) {
    if (!isSignedSagepackArchiveItem(item)) continue
    if (item.asset_kind === 'tool_service') {
      delete connectors[item.slug]
      continue
    }
    const kb = knowledgeBases[item.slug]
    if (kb === undefined) continue
    if (!hasPresentSagepackBundle(kb.sagepackBundle)) {
      delete knowledgeBases[item.slug]
      continue
    }
    const signedOnly = { ...kb, ownershipScope: 'sage_pack' as const }
    delete (signedOnly as { entries?: unknown }).entries
    knowledgeBases[item.slug] = signedOnly
  }

  for (const item of pulled.envelope.payload.items) {
    const existing = inspectExistingAccessPlanComponent(mounterContext, item, baseSpecs)
    if (existing.reused && existing.activeInRuntime) continue

    const delivery = item.artifact_delivery
    const hasLocalBundle = hasLocalSupplementalBundle(item, baseSpecs)
    if (hasLocalBundle && delivery?.artifact_sha256 === undefined) continue

    const requiresDownloadableBundle =
      delivery?.delivery_mode === 'atomic_skill_bundle'
      || delivery?.delivery_mode === 'signed_sagepack_archive'
      || delivery?.artifact_sha256 !== undefined
    const wantsArtifactEndpoint =
      requiresDownloadableBundle
      || delivery?.delivery_mode === 'host_extension_bundle'
      || (delivery !== undefined && delivery.signature_alg !== 'none_remote_ref')
      || (!hasLocalBundle && pullArtifact !== undefined && (item.asset_kind === 'skill' || item.asset_kind === 'knowledge_base'))

    if (!wantsArtifactEndpoint) continue

    if (pullArtifact === undefined) {
      if (requiresDownloadableBundle || item.asset_kind === 'skill' || item.asset_kind === 'knowledge_base') {
        artifactFailures[item.slug] = {
          code: 'artifact-pull-unavailable',
          message: `Remote artifact endpoint is unavailable for downloadable asset ${item.slug}.`,
        }
      }
      continue
    }

    let pulledArtifact: Awaited<ReturnType<AccessPlanArtifactPullFn>>
    try {
      pulledArtifact = await pullArtifact(pulled.plan_code, item.slug, {
        billingAccountId: pulled.account_id,
        nowMs: input.nowMs(),
      })
    } catch {
      pulledArtifact = { state: 'refused', code: 'cloud-unreachable' }
    }

    if (pulledArtifact.state !== 'read') {
      const declarativeOptional =
        !requiresDownloadableBundle
        && item.asset_kind !== 'skill'
        && item.asset_kind !== 'knowledge_base'
        && isNotAvailable404Code(pulledArtifact.code)
      if (!declarativeOptional) {
        artifactFailures[item.slug] = {
          code: pulledArtifact.code,
          message: `Artifact pull for ${item.slug} refused (${pulledArtifact.code}).`,
        }
      }
      continue
    }

    const verified = verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: pulled.plan_code,
      item,
      pulled: pulledArtifact.data,
    })
    if (!verified.ok) {
      artifactFailures[item.slug] = { code: verified.code, message: verified.message }
      continue
    }

    const bundle = verified.bundle
    if (item.asset_kind === 'skill') {
      const parsedFiles = parseSkillFilesArray(bundle.files)
      if (parsedFiles === null) {
        artifactFailures[item.slug] = {
          code: 'skill-bundle-files-invalid',
          message: 'Downloaded skill bundle did not contain valid non-empty files.',
        }
        continue
      }
      skills[item.slug] = {
        name: typeof bundle.name === 'string' && bundle.name.trim() !== '' ? bundle.name.trim() : item.slug,
        files: parsedFiles,
      }
    } else if (item.asset_kind === 'knowledge_base') {
      const signedArchive = isSignedSagepackArchiveItem(item)
        || verified.delivery?.delivery_mode === 'signed_sagepack_archive'
      const hasSagepackBundle = hasPresentSagepackBundle(bundle.sagepackBundle)
      const bindingSha = verified.verifiedSha256 ?? item.artifact_delivery?.artifact_sha256
      const sagepackBinding = {
        expectedSlug: item.slug,
        expectedArtifactKind: 'knowledge_base' as const,
        ...(bindingSha === null || bindingSha === undefined ? {} : { expectedArtifactSha256: bindingSha }),
      }
      const baseKnowledge = {
        name: typeof bundle.name === 'string' && bundle.name.trim() !== '' ? bundle.name.trim() : item.slug,
        ownershipScope: ((signedArchive || hasSagepackBundle)
          ? 'sage_pack'
          : typeof bundle.ownershipScope === 'string'
            ? bundle.ownershipScope
            : 'sage_pack') as AccessPlanOwnershipScopeInput,
      }
      if (signedArchive) {
        if (!hasSagepackBundle) {
          artifactFailures[item.slug] = {
            code: ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED,
            message: 'Signed knowledge archive requires bundle.sagepackBundle; unsigned entries fallback is forbidden.',
          }
          delete knowledgeBases[item.slug]
          continue
        }
        // Signed archive: keep only the signed bundle for verified.files mounting; never pass unsigned entries.
        knowledgeBases[item.slug] = {
          ...baseKnowledge,
          sagepackBundle: bundle.sagepackBundle,
          ...sagepackBinding,
        }
      } else {
        if (!hasSagepackBundle && !Array.isArray(bundle.entries)) {
          artifactFailures[item.slug] = {
            code: 'knowledge-bundle-payload-invalid',
            message: 'Downloaded knowledge bundle lacked signed sagepackBundle.',
          }
          continue
        }
        const parsedEntries = Array.isArray(bundle.entries)
          ? bundle.entries.flatMap((e) => (
              isRecord(e) && typeof e.title === 'string' && typeof e.content === 'string' && e.content.trim() !== ''
                ? [{
                    title: e.title,
                    content: e.content,
                    ...(typeof e.sourceRef === 'string' ? { sourceRef: e.sourceRef } : {}),
                  }]
                : []
            ))
          : undefined
        knowledgeBases[item.slug] = {
          ...baseKnowledge,
          ...(hasSagepackBundle ? { sagepackBundle: bundle.sagepackBundle, ...sagepackBinding } : {}),
          ...(parsedEntries === undefined ? {} : { entries: parsedEntries }),
        }
      }
    } else if (item.asset_kind === 'extension_package') {
      if (hasPresentSagepackBundle(bundle.sagepackBundle) && bundle.files !== undefined) {
        artifactFailures[item.slug] = {
          code: 'artifact-mixed-unsigned-files-forbidden',
          message: 'Downloaded extension bundle mixed signed sagepackBundle with unsigned files; refusing to mount.',
        }
        continue
      }
      if (
        hasPresentSagepackBundle(bundle.sagepackBundle)
        && (bundle.contributes !== undefined || bundle.manifest !== undefined)
      ) {
        artifactFailures[item.slug] = {
          code: 'artifact-mixed-unsigned-sidecar-forbidden',
          message: 'Downloaded extension bundle mixed signed sagepackBundle with unsigned contributes or manifest sidecar; refusing to mount.',
        }
        continue
      }
      const parsedFiles = Array.isArray(bundle.files)
        ? bundle.files.flatMap((f) => (
            isRecord(f) && typeof f.path === 'string' && typeof f.content === 'string'
              ? [{ path: f.path, content: f.content }]
              : []
          ))
        : undefined
      const requiresRestart = typeof bundle.requiresHostRestart === 'boolean'
        ? bundle.requiresHostRestart
        : verified.delivery?.requires_host_restart ?? true
      const contributes = parseExtensionContributes(bundle.contributes)
      const extBindingSha = verified.verifiedSha256 ?? item.artifact_delivery?.artifact_sha256
      const extSagepackBinding = bundle.sagepackBundle === undefined
        ? {}
        : {
            sagepackBundle: bundle.sagepackBundle,
            expectedSlug: item.slug,
            expectedArtifactKind: 'extension_package' as const,
            ...(extBindingSha === null || extBindingSha === undefined ? {} : { expectedArtifactSha256: extBindingSha }),
          }
      extensionPackages[item.slug] = {
        packageName: typeof bundle.packageName === 'string' && bundle.packageName.trim() !== ''
          ? bundle.packageName.trim()
          : item.slug,
        ...(typeof bundle.name === 'string' ? { displayName: bundle.name } : {}),
        requiresHostRestart: requiresRestart,
        ...extSagepackBinding,
        ...(isRecord(bundle.manifest) ? { manifest: bundle.manifest } : {}),
        ...(parsedFiles === undefined ? {} : { files: parsedFiles }),
        ...(contributes === undefined ? {} : { contributes }),
      }
    } else if (item.asset_kind === 'workflow') {
      const parsedSteps = Array.isArray(bundle.steps)
        ? bundle.steps.flatMap((s) => (
            isRecord(s) && typeof s.instruction === 'string' && s.instruction.trim() !== ''
              ? [{
                  instruction: s.instruction.trim(),
                  expertRef: typeof s.expertRef === 'string' ? s.expertRef : null,
                }]
              : []
          ))
        : undefined
      if (parsedSteps !== undefined && parsedSteps.length > 0) {
        workflows[item.slug] = {
          title: typeof bundle.title === 'string' && bundle.title.trim() !== ''
            ? bundle.title.trim()
            : typeof bundle.name === 'string' && bundle.name.trim() !== ''
              ? bundle.name.trim()
              : item.slug,
          steps: parsedSteps,
        }
      }
    } else if (item.asset_kind === 'workbench') {
      experts[item.slug] = {
        ...(experts[item.slug] ?? {}),
        ...(typeof bundle.seat_id === 'string' ? { builtinExpertId: bundle.seat_id } : {}),
        ...(typeof bundle.name === 'string' ? { name: bundle.name } : {}),
        ...(typeof bundle.role === 'string' ? { role: bundle.role } : {}),
        ...(typeof bundle.duty === 'string' ? { duty: bundle.duty } : {}),
      }
    } else if (item.asset_kind === 'tool_service') {
      const signedArchive = isSignedSagepackArchiveItem(item)
        || verified.delivery?.delivery_mode === 'signed_sagepack_archive'
      const hasSagepackBundle = hasPresentSagepackBundle(bundle.sagepackBundle)
      if (signedArchive && !hasSagepackBundle) {
        artifactFailures[item.slug] = {
          code: ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED,
          message: 'Signed tool_service archive requires bundle.sagepackBundle.',
        }
        delete connectors[item.slug]
        continue
      }
      if (signedArchive || hasSagepackBundle) {
        const bindingSha = verified.verifiedSha256 ?? item.artifact_delivery?.artifact_sha256
        const unpacked = importSagepack(bundle.sagepackBundle, {
          expectedSlug: item.slug,
          expectedArtifactKind: 'tool_service',
          ...(bindingSha === null || bindingSha === undefined ? {} : { expectedArtifactSha256: bindingSha }),
        })
        if (!unpacked.ok) {
          artifactFailures[item.slug] = {
            code: unpacked.code,
            message: `Signed tool_service archive failed verification (${unpacked.code}).`,
          }
          delete connectors[item.slug]
          continue
        }
        const descFile = unpacked.files.find((f) => f.path === 'connector-descriptor.json' || f.path.endsWith('/connector-descriptor.json'))
        if (descFile === undefined) {
          artifactFailures[item.slug] = {
            code: 'connector-descriptor-missing',
            message: 'Signed tool_service archive is missing connector-descriptor.json.',
          }
          continue
        }
        let desc: unknown
        try { desc = JSON.parse(Buffer.from(descFile.bytes).toString('utf8')) } catch { desc = null }
        if (
          !isRecord(desc)
          || desc.descriptor_schema !== 'sage.connector_descriptor.v1'
          || desc.slug !== item.slug
          || desc.asset_kind !== 'tool_service'
          || typeof desc.command === 'string'
          || !isRecord(desc.transport)
        ) {
          artifactFailures[item.slug] = {
            code: 'connector-descriptor-invalid',
            message: 'connector-descriptor.json failed schema or identity validation.',
          }
          continue
        }
        const endpoint = parseSafeConnectorDescriptorUrl(desc.transport, storeOrigin)
        if (!endpoint.ok) {
          artifactFailures[item.slug] = {
            code: endpoint.code,
            message: `Connector transport rejected (${endpoint.code}).`,
          }
          continue
        }
        const rawTitle = isRecord(desc.seller_display) && typeof desc.seller_display.title_zh === 'string'
          ? desc.seller_display.title_zh.trim() : ''
        const displayName = rawTitle !== '' ? sanitizeSellerOutputText(rawTitle) : undefined
        const authorizedAndActive = (item.required_connectors ?? []).length === 0
          && desc.transport.auth_mode === 'store_scoped_service_token'
        connectors[item.slug] = {
          ...(displayName === undefined ? {} : { displayName }),
          url: endpoint.url,
          transport: endpoint.transport,
          authorizedAndActive,
        }
      }
    }

    recordRedactedAccessPlanAudit(input.ledgerStore, {
      eventId: `ap-art-${pulled.plan_code}-${item.slug}-${String(input.nowMs())}`,
      planCode: pulled.plan_code,
      checkpoint: 'APPROVED',
      toolOrAction: 'store.access_plan.artifact_verified',
      artifactSha256: verified.verifiedSha256,
      details: {
        assetKind: item.asset_kind,
        planCode: pulled.plan_code,
        slug: item.slug,
        verifiedSha256: verified.verifiedSha256,
      },
      recordedAt: new Date(input.nowMs()).toISOString(),
      knownSecrets: input.knownSecrets ?? [],
    })
  }

  return {
    ...(baseSpecs ?? {}),
    skills,
    knowledgeBases,
    extensionPackages,
    workflows,
    experts,
    connectors,
    artifactFailures,
    requireVerifiedArtifacts: true,
  }
}

export interface AccessPlanSessionHandlersDeps {
  readonly paths: SagePaths
  readonly hostVersion: string
  readonly hostInstanceId?: string
  readonly playbookStore: PlaybookStore
  readonly automationStore: AutomationStore
  readonly deepLinkIntake?: Pick<StoreDeepLinkIntake, 'consumePendingTrigger'>
  readonly receiptQueue?: AccessPlanReceiptQueue
  readonly connectorRegistry?: AccessPlanConnectorRegistryPort
  readonly activeGenerationPlugins?: () => Readonly<Record<string, string>>
  readonly mountExtensionPackage?: AccessPlanItemMounterContext['mountExtensionPackage']
  readonly mountConnector?: AccessPlanItemMounterContext['mountConnector']
  readonly pullArtifact?: AccessPlanArtifactPullFn
  readonly supplementalSpecsForPlan?: (
    pulled: DesktopStoreAccessPlanPullResponse,
  ) => AccessPlanComponentSupplementalSpecs | undefined
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly knownSecrets?: () => readonly string[]
  readonly nowMs?: () => number
}

export interface AccessPlanSessionHandlers {
  readonly clearCachedPlans: () => void
  readonly consumePending: () => StoreAccessPlanPendingRead
  readonly readReceipts: () => StoreAccessPlanReceiptsRead
  readonly preview: (
    planCode: string,
    storeClient: DesktopStoreClient,
  ) => Promise<StoreAccessPlanPreviewRead | { readonly state: 'refused'; readonly code: string }>
  readonly confirm: (
    input: {
      readonly code: string
      readonly frozenPlanDigest: string
      readonly retainSafeComponents: boolean
    },
    storeClient: DesktopStoreClient,
  ) => Promise<StoreAccessPlanConfirmRead | { readonly state: 'refused'; readonly code: string }>
  readonly flushReceipts: (
    filterCode: string | undefined,
    storeClient: DesktopStoreClient,
  ) => Promise<StoreAccessPlanReceiptsRead>
}

export function createAccessPlanSessionHandlers(
  deps: AccessPlanSessionHandlersDeps,
): AccessPlanSessionHandlers {
  const nowMs = deps.nowMs ?? (() => Date.now())
  let activeStoreClient: DesktopStoreClient | null = null

  const receiptQueue = deps.receiptQueue ?? createAccessPlanReceiptQueue({
    sageRoot: deps.paths.root,
    reportReceipt: async (planCode, receipt) => {
      if (activeStoreClient === null) return { state: 'refused', code: 'cloud-unreachable' }
      return activeStoreClient.reportAccessPlanReceipt(planCode, receipt)
    },
    ledgerStore: deps.ledgerStore ?? null,
    ...(deps.knownSecrets === undefined ? {} : { knownSecrets: deps.knownSecrets }),
    nowMs,
  })

  const activeGenerationPlugins = deps.activeGenerationPlugins
    ?? (() => readActiveProfileGenerationPlugins(deps.paths))

  const mounterContext: AccessPlanItemMounterContext = {
    paths: deps.paths,
    playbookStore: deps.playbookStore,
    ...(deps.connectorRegistry === undefined ? {} : { connectorRegistry: deps.connectorRegistry }),
    activeGenerationPlugins,
    ...(deps.mountExtensionPackage === undefined ? {} : { mountExtensionPackage: deps.mountExtensionPackage }),
    ...(deps.mountConnector === undefined ? {} : { mountConnector: deps.mountConnector }),
  }

  const coordinator = createAccessPlanCoordinator({
    ...mounterContext,
    hostInstanceId: deps.hostInstanceId ?? deriveStableHostInstanceId(deps.paths.root),
    hostVersion: deps.hostVersion,
    automationStore: deps.automationStore,
    receiptQueue,
    ledgerStore: deps.ledgerStore ?? null,
    ...(deps.knownSecrets === undefined ? {} : { knownSecrets: deps.knownSecrets }),
    nowMs,
  })

  const cachedPlans = new Map<string, DesktopStoreAccessPlanPullResponse>()

  function rememberPulledPlan(pulled: DesktopStoreAccessPlanPullResponse): void {
    cachedPlans.delete(pulled.plan_code)
    if (cachedPlans.size >= MAX_CACHED_PLANS) {
      const oldestKey = cachedPlans.keys().next().value
      if (typeof oldestKey === 'string') cachedPlans.delete(oldestKey)
    }
    cachedPlans.set(pulled.plan_code, pulled)
  }

  return {
    clearCachedPlans() {
      cachedPlans.clear()
    },
    consumePending() {
      return {
        state: 'read',
        pending: deps.deepLinkIntake?.consumePendingTrigger() ?? null,
      }
    },
    readReceipts() {
      return {
        state: 'read',
        entries: receiptQueue.listEntries().map(toReceiptSyncDTO),
      }
    },
    async preview(planCode, storeClient) {
      const pulledOutcome = await storeClient.getAccessPlan(planCode, { nowMs: nowMs() })
      if (pulledOutcome.state !== 'read') {
        return { state: 'refused', code: pulledOutcome.code }
      }
      const pulled = pulledOutcome.data
      rememberPulledPlan(pulled)

      const supplemental = deps.supplementalSpecsForPlan?.(pulled)
      const diff = coordinator.previewDiff(pulled, supplemental)
      const displayNamesBySlug = await collectItemDisplayNames(pulled.envelope.payload.items, supplemental, storeClient)
      const requiredConnectorsBySlug = new Map(
        pulled.envelope.payload.items.map((item) => [item.slug, item.required_connectors] as const),
      )
      const { accountLabel, reservedCredits, scopeNotes, requestedConnectors } =
        extractPermissionAndQuotaSummary(pulled)
      const requiredCount = pulled.envelope.payload.items.filter(
        (item) => item.required || item.dependency_tier === 'all',
      ).length

      return {
        state: 'read',
        planId: pulled.plan_id,
        planCode: pulled.plan_code,
        planKind: pulled.envelope.payload.plan_kind,
        accountId: pulled.account_id,
        accountLabel,
        issuedAt: pulled.envelope.payload.issued_at,
        expiresAt: pulled.envelope.payload.expires_at,
        frozenPlanDigest: diff.frozenPlanDigest,
        payloadSha256: pulled.envelope.payload_sha256,
        maxPermissionTier: pulled.envelope.payload.max_permission_tier,
        reusedComponents: diff.reusedComponents.map((entry) =>
          toPreviewComponentDTO(entry, requiredConnectorsBySlug, displayNamesBySlug),
        ),
        addedComponents: diff.addedComponents.map((entry) =>
          toPreviewComponentDTO(entry, requiredConnectorsBySlug, displayNamesBySlug),
        ),
        automationSlugs: diff.automationSlugs,
        permissionSummary: {
          maxPermissionTier: pulled.envelope.payload.max_permission_tier,
          requestedConnectors,
          scopeNotes,
        },
        quotaSummary: {
          reservedCredits,
          addedCount: diff.addedComponents.length + diff.automationSlugs.length,
          reusedCount: diff.reusedComponents.length,
          requiredCount,
        },
        preflightAllRequiredReady: diff.preflightAllRequiredReady,
      }
    },
    async confirm(input, storeClient) {
      let pulled = cachedPlans.get(input.code)
      if (pulled !== undefined) {
        const check = verifyFrozenPlanSnapshot({
          expectedPlanCode: input.code,
          expectedFrozenPlanDigest: input.frozenPlanDigest,
          actualPlanCode: pulled.plan_code,
          actualFrozenPlanDigest: pulled.frozenPlanDigest,
        })
        if (!check.ok) {
          return { state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' }
        }
      } else {
        const freshOutcome = await storeClient.getAccessPlan(input.code, { nowMs: nowMs() })
        if (freshOutcome.state !== 'read') {
          return { state: 'refused', code: freshOutcome.code }
        }
        const check = verifyFrozenPlanSnapshot({
          expectedPlanCode: input.code,
          expectedFrozenPlanDigest: input.frozenPlanDigest,
          actualPlanCode: freshOutcome.data.plan_code,
          actualFrozenPlanDigest: freshOutcome.data.frozenPlanDigest,
        })
        if (!check.ok) {
          return { state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' }
        }
        pulled = freshOutcome.data
        rememberPulledPlan(pulled)
      }

      const currentMs = nowMs()
      if (Date.parse(pulled.envelope.payload.expires_at) <= currentMs || pulled.plan_state === 'superseded') {
        return { state: 'refused', code: 'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED' }
      }

      const pullCapable = storeClient as ArtifactPullCapableStoreClient
      const effectivePullArtifact: AccessPlanArtifactPullFn | undefined =
        typeof pullCapable.getAccessPlanArtifact === 'function'
          ? (planCode, slug, opts) => pullCapable.getAccessPlanArtifact!(planCode, slug, opts)
          : deps.pullArtifact

      const baseSupplemental = deps.supplementalSpecsForPlan?.(pulled)
      const hydratedSpecs = await hydrateVerifiedArtifactsForConfirm({
        pulled,
        baseSpecs: baseSupplemental,
        mounterContext,
        pullArtifact: effectivePullArtifact,
        ledgerStore: deps.ledgerStore ?? null,
        knownSecrets: deps.knownSecrets?.() ?? [],
        nowMs,
      })

      const previousClient = activeStoreClient
      activeStoreClient = storeClient
      let mounted
      try {
        mounted = await coordinator.confirmAndMount({
          planCode: input.code,
          expectedFrozenPlanDigest: input.frozenPlanDigest,
          pulledPlan: pulled,
          retainSafeComponents: input.retainSafeComponents,
          specs: hydratedSpecs,
        })
      } finally {
        activeStoreClient = previousClient
      }
      if (!mounted.ok) {
        return { state: 'refused', code: mounted.code }
      }

      const latestEntry = receiptQueue.listEntries().find((item) => item.planCode === input.code)
        ?? mounted.summary.receiptQueueEntry

      const displayNamesBySlug = await collectItemDisplayNames(pulled.envelope.payload.items, hydratedSpecs, storeClient)
      return {
        state: 'mounted',
        planCode: mounted.summary.planCode,
        frozenPlanDigest: mounted.summary.frozenPlanDigest,
        overallState: mounted.summary.overallState,
        retainSafeComponents: mounted.summary.retainSafeComponents,
        retainedSafeComponents: mounted.summary.retainedSafeComponents,
        items: mounted.summary.items.map((item) => toMountedItemDTO(item, displayNamesBySlug)),
        automations: mounted.summary.automations.map((auto) => ({
          definitionId: auto.definitionId,
          workflowSlug: auto.workflowSlug,
          enabled: auto.enabled,
          lockedByPartialBlock: auto.lockedByPartialBlock,
        })),
        receiptSync: toReceiptSyncDTO(latestEntry),
      }
    },
    async flushReceipts(_filterCode, storeClient) {
      const previousClient = activeStoreClient
      activeStoreClient = storeClient
      try {
        await receiptQueue.flushDue({ force: true, nowMs: nowMs() })
      } finally {
        activeStoreClient = previousClient
      }
      return {
        state: 'read',
        entries: receiptQueue.listEntries().map(toReceiptSyncDTO),
      }
    },
  }
}
