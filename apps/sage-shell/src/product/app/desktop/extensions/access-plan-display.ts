/**
 * Wave H2 SANBAO-11 / RT-026: seller-facing display labels for Store AccessPlan components.
 *
 * The current preview DTO only carries technical `slug` and `pinnedVersion`; mounting receipts
 * carry only `slug` (and `automationSlugs` is a bare string list). The drawer must never render
 * bare English slugs or fabricate versions such as `v1.0.0`:
 * - Prefer an explicit display name if a DTO supplies one (compatible with an optional future
 *   `displayName` / `nameZh` field without mutating the frozen shared contract here).
 * - Map known built-in seats and Store workflow slugs to their Chinese catalog names.
 * - When no Chinese name is available, state that explicitly instead of leaking the slug.
 * - Use the real preview `pinnedVersion`; when absent, state `版本信息未提供`.
 */
import type {
  AccessPlanAssetKind,
  StoreAccessPlanPreviewComponentDTO,
} from '../../../../domain/access-plan-contracts.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { canonicalStoreWorkflowSlug } from './store-run-contract.js'
import { STORE_WORKFLOW_ADMISSIONS, getDynamicWorkflowCatalogItems } from './store-workflow-catalog.js'

export const ACCESS_PLAN_NAME_UNAVAILABLE = '未提供中文名称'
export const ACCESS_PLAN_VERSION_UNAVAILABLE = '版本信息未提供'

export interface AccessPlanDisplaySource {
  readonly slug: string
  readonly bucketLabel?: string | undefined
  readonly assetKind?: AccessPlanAssetKind | string | undefined
  readonly pinnedVersion?: unknown
  readonly version?: unknown
  /** Optional future DTO fields; read defensively without relying on the shared contract type. */
  readonly displayName?: unknown
  readonly display_name?: unknown
  readonly nameZh?: unknown
  readonly name_zh?: unknown
  readonly name?: unknown
  readonly title?: unknown
}

export interface AccessPlanResolvedComponentView {
  readonly displayName: string
  readonly versionLabel: string
}

const ASSET_KIND_FALLBACK_LABEL: Readonly<Record<AccessPlanAssetKind, string>> = {
  workflow: '工作流',
  workbench: '专家',
  knowledge_base: '知识中心',
  extension_package: '扩展包',
  tool_service: '连接器',
  skill: '技能',
}

const EXPERT_LABEL_BY_ID: ReadonlyMap<string, string> = new Map(
  EXPERT_REGISTRY.experts.map((expert) => [expert.id, `${expert.alias} · ${expert.title}`] as const),
)

const STORE_WORKFLOW_TITLE_BY_SLUG: ReadonlyMap<string, string> = new Map(
  STORE_WORKFLOW_ADMISSIONS.flatMap((s) => [[s.slug, s.title] as const, [canonicalStoreWorkflowSlug(s.slug), s.title] as const]),
)
const dynamicTitles = new Map<string, string>()

export function registerDynamicStoreWorkflowTitles(items: readonly { readonly slug: string; readonly uiSlug?: string; readonly nameZh: string }[]): void {
  for (const it of items) {
    const t = it.nameZh.trim()
    if (!t) continue
    for (const k of [it.slug, canonicalStoreWorkflowSlug(it.slug), it.uiSlug]) if (k) dynamicTitles.set(k, t)
  }
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function pickExplicitDisplayName(source: AccessPlanDisplaySource | undefined): string | null {
  if (source === undefined) return null
  const slug = source.slug.trim().toLowerCase()
  for (const candidate of [
    source.displayName,
    source.display_name,
    source.nameZh,
    source.name_zh,
    source.name,
    source.title,
  ]) {
    const value = readNonEmptyString(candidate)
    if (value !== null && value.toLowerCase() !== slug) return value
  }
  return null
}

function resolveCatalogChineseName(slug: string): string | null {
  const s = slug.trim(), c = canonicalStoreWorkflowSlug(s)
  return s ? ((EXPERT_LABEL_BY_ID.get(s.toUpperCase()) ?? EXPERT_LABEL_BY_ID.get(s) ?? STORE_WORKFLOW_TITLE_BY_SLUG.get(s) ?? STORE_WORKFLOW_TITLE_BY_SLUG.get(c) ?? dynamicTitles.get(s) ?? dynamicTitles.get(c) ?? getDynamicWorkflowCatalogItems()?.find((e) => e.slug === s || e.uiSlug === s || canonicalStoreWorkflowSlug(e.slug) === c)?.nameZh.trim()) || null) : null
}

function resolveFallbackBucketLabel(source: AccessPlanDisplaySource): string {
  const bucket = readNonEmptyString(source.bucketLabel)
  if (bucket !== null) return bucket
  if (typeof source.assetKind === 'string' && Object.hasOwn(ASSET_KIND_FALLBACK_LABEL, source.assetKind)) {
    return ASSET_KIND_FALLBACK_LABEL[source.assetKind as AccessPlanAssetKind]
  }
  return '接入计划'
}

export function formatAccessPlanVersion(rawVersion: unknown): string {
  const trimmed = readNonEmptyString(rawVersion)
  if (trimmed === null) return ACCESS_PLAN_VERSION_UNAVAILABLE
  return /^\d/u.test(trimmed) ? `v${trimmed}` : trimmed
}

export function resolveAccessPlanDisplayName(source: AccessPlanDisplaySource): string {
  const explicit = pickExplicitDisplayName(source)
  if (explicit !== null) return explicit
  const catalogName = resolveCatalogChineseName(source.slug)
  if (catalogName !== null) return catalogName
  return `${ACCESS_PLAN_NAME_UNAVAILABLE}（${resolveFallbackBucketLabel(source)}组件）`
}

export function buildAccessPlanComponentLookup(
  components: readonly StoreAccessPlanPreviewComponentDTO[],
): ReadonlyMap<string, AccessPlanDisplaySource> {
  const lookup = new Map<string, AccessPlanDisplaySource>()
  for (const component of components) lookup.set(component.slug, component)
  return lookup
}

export function resolveAccessPlanItemView(
  source: AccessPlanDisplaySource,
  previewBySlug?: ReadonlyMap<string, AccessPlanDisplaySource>,
): AccessPlanResolvedComponentView {
  const matched = previewBySlug?.get(source.slug)
  const explicitName = pickExplicitDisplayName(source) ?? pickExplicitDisplayName(matched)
  const displayName = explicitName ?? resolveAccessPlanDisplayName({
    ...(matched ?? {}),
    ...source,
    slug: source.slug,
    bucketLabel: source.bucketLabel ?? matched?.bucketLabel,
    assetKind: source.assetKind ?? matched?.assetKind,
  })
  const versionSource = source.pinnedVersion ?? source.version ?? matched?.pinnedVersion ?? matched?.version
  return {
    displayName,
    versionLabel: formatAccessPlanVersion(versionSource),
  }
}
