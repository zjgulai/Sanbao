/**
 * AP-T02 (ADR-0687 D3): 5-category local `$SAGE_ROOT` component reuse inspector &
 * itemized idempotent mount executors for `AccessPlanCoordinator`.
 */
import type { AutomationSchedule, PlaybookStep } from '../../appservice/contracts.js'
import { parseSemVer } from '../../base/semver.js'
import { scanSkillContentSecurity } from '../../base/skill-ast-scanner.js'
import {
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  normalizeKnowledgeOwnershipScope,
  type AccessPlanItemWire,
  type AccessPlanOwnershipScopeInput,
  type AccessPlanResourceCategory,
  type AccessReceiptItemState,
} from '../../domain/access-plan-contracts.js'
import type { KnowledgeOwnershipScope } from '../../domain/evo-contracts.js'
import { EXPERT_REGISTRY } from '../../product/expert-registry.generated.js'
import type { SagePaths } from '../../profile/paths.js'
import type {
  CapabilityRegistryStateV1,
  CapabilitySevenDimVector,
} from '../../security/capability-registry.js'
import type { ConnectorRegistry } from '../extensions/connector-registry.js'
import {
  readExpertDirectory,
  upsertAccessPlanCustomExpert,
} from '../extensions/expert-directory-store.js'
import {
  readExtensionsUserLayer,
  writeExtensionsCategoryLayer,
} from '../extensions/extensions.js'
import {
  installSkillFiles,
  skillBodyExists,
  type SkillInstallFile,
} from '../extensions/skill-install.js'
import { setExpertKnowledgeBinding } from '../knowledge/expert-kb-bindings.js'
import {
  readKnowledgeBases,
  upsertAccessPlanKnowledgeBase,
} from '../knowledge/knowledge-store.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import { importSagepack, type SagepackBundle } from '../knowledge/sagepack-bundle.js'

const SUPPORTED_CAPABILITY_STANDARDS = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'v1', 'v2'])
const SUPPORTED_ENGINE_INTERFACES = new Set(['1', '1.0', '1.0.0', '2', '2.0', '2.0.0', 'cordis-v1', 'sage-v1', 'sage-v2'])
/**
 * Upstream `Sage-2.0/backend/store_v2_registry.py` tags mountable Store V2 assets with
 * domain-prefixed v1/v2 interface identifiers (e.g. `mcp-review-v1`, `desktop-wb-v1`,
 * `skill-cv-v1`, `sage-pack-v1`, `ext-rubric-v1`, `svc-collector-v1`), while explicit supply
 * gaps carry `gap-*-v*` and must remain non-mountable.
 */
const STORE_V2_ENGINE_INTERFACE_RE =
  /^(?:cordis|sage|mcp|desktop-wb|skill|sage-pack|ext|svc|storyboard-spec|remake-spec)(?:-[a-z0-9]+)*-v[12]$/u

export interface AccessPlanWorkflowBundleInput {
  readonly title?: string
  readonly steps?: readonly {
    readonly instruction: string
    readonly expertRef?: string | null
  }[]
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
  readonly entries?: readonly {
    readonly title: string
    readonly content: string
    readonly sourceRef?: string
  }[]
}

export interface AccessPlanSkillBundleInput {
  readonly name?: string
  readonly files?: readonly SkillInstallFile[]
}

export interface AccessPlanConnectorBundleInput {
  readonly url?: string
  readonly transport?: 'streamable-http' | 'sse' | 'stdio'
  readonly command?: string
  readonly args?: readonly string[]
  readonly authorizedAndActive?: boolean
  readonly simulateFailureCode?: string
}

export interface AccessPlanPluginBundleInput {
  readonly packageName?: string
  readonly installSpec?: string
  readonly mountId?: string
  readonly peerRange?: string | null
}

export interface AccessPlanAutomationBundleInput {
  readonly workflowSlug: string
  readonly name?: string
  readonly schedule?: AutomationSchedule
  readonly requestedEnabled?: boolean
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

export interface AccessPlanItemMounterContext {
  readonly paths: SagePaths
  readonly playbookStore: PlaybookStore
  readonly connectorRegistry?: Pick<ConnectorRegistry, 'getAllRecords' | 'importMcpServersJson'>
  readonly activeGenerationPlugins?: () => Readonly<Record<string, string>>
  readonly mountExtensionPackage?: (input: {
    readonly slug: string
    readonly packageName: string
    readonly spec: string
    readonly mountId: string
    readonly peerRange?: string | null
  }) => Promise<PluginMountAdapterOutcome> | PluginMountAdapterOutcome
  readonly mountConnector?: (input: {
    readonly slug: string
    readonly version: string
    readonly bundle?: AccessPlanConnectorBundleInput
  }) => Promise<ConnectorMountAdapterOutcome> | ConnectorMountAdapterOutcome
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
  const engOk =
    SUPPORTED_ENGINE_INTERFACES.has(engVer)
    || STORE_V2_ENGINE_INTERFACE_RE.test(engVer)
    || parseSemVer(engVer) !== null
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
    const matched = ext.state === 'read'
      ? ext.items.find((entry) => entry.id === item.slug && entry.version === item.pinned_version)
      : undefined
    const reused = hasBody && matched !== undefined
    return { reused, existingRef: reused ? item.slug : null, activeInRuntime: reused }
  }
  if (item.asset_kind === 'tool_service') {
    const existing = ctx.connectorRegistry
      ?.getAllRecords()
      .find((c) => c.id === item.slug || c.sage.productSlug === item.slug)
    const bundle = specs?.connectors?.[item.slug]
    const active = existing !== undefined && (bundle?.authorizedAndActive ?? true)
    return { reused: existing !== undefined, existingRef: existing?.id ?? null, activeInRuntime: active }
  }
  if (item.asset_kind === 'extension_package') {
    const pkgName = specs?.extensionPackages?.[item.slug]?.packageName ?? item.slug
    const activePkgs = ctx.activeGenerationPlugins?.() ?? {}
    const activeVer = activePkgs[pkgName]
    const reused = activeVer === item.pinned_version
    return { reused, existingRef: reused ? `${pkgName}@${activeVer}` : null, activeInRuntime: reused }
  }
  if (item.asset_kind === 'knowledge_base') {
    const kbSpec = specs?.knowledgeBases?.[item.slug]
    const rawScope = kbSpec?.ownershipScope ?? (kbSpec?.sagepackBundle !== undefined ? 'sage_pack' : 'org')
    const normalizedScope: KnowledgeOwnershipScope = normalizeKnowledgeOwnershipScope(rawScope) ?? 'org'
    const bases = readKnowledgeBases(ctx.paths.root)
    const matched = bases.state === 'read'
      ? bases.bases.find((b) => (
          b.accessPlanSource?.slug === item.slug
          && b.accessPlanSource.version === item.pinned_version
          && (b.ownershipScope ?? b.mcpBinding?.ownershipScope) === normalizedScope
        ))
      : undefined
    return { reused: matched !== undefined, existingRef: matched?.baseId ?? null, activeInRuntime: matched !== undefined }
  }
  if (item.asset_kind === 'workbench') {
    const expSpec = specs?.experts?.[item.slug]
    const builtin = findBuiltinExpertSeat(item.slug, expSpec?.builtinExpertId)
    if (builtin !== undefined) {
      return { reused: true, existingRef: builtin.id, activeInRuntime: true }
    }
    const dir = readExpertDirectory(ctx.paths.root)
    const matched = dir.state === 'read'
      ? dir.experts.find((e) => e.accessPlanSource?.slug === item.slug && e.accessPlanSource.version === item.pinned_version)
      : undefined
    return { reused: matched !== undefined, existingRef: matched?.expertId ?? null, activeInRuntime: matched !== undefined }
  }
  const listed = ctx.playbookStore.list()
  const matched = listed.state === 'read'
    ? listed.playbooks.find((b) => (
        b.savedFrom === 'store_access_plan'
        && b.accessPlanSource?.slug === item.slug
        && b.accessPlanSource.version === item.pinned_version
      ))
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
  },
): Promise<SingleItemMountExecution> {
  const { item, planCode, specs } = input
  const preExisting = inspectExistingAccessPlanComponent(ctx, item, specs)
  const disposition: 'reused' | 'added' = preExisting.reused ? 'reused' : 'added'

  if (!input.compatible) {
    return {
      rawState: 'failed',
      disposition,
      localRef: preExisting.existingRef,
      reasonCode: 'gate7d-incompatible',
      message: 'Component version or capability interface is incompatible with host.',
      physicalMounted: false,
      runtimeObserved: false,
      runtimeEnabled: false,
      authorized: input.baseAuthorized,
    }
  }

  if (item.asset_kind === 'skill') {
    if (preExisting.reused) {
      return {
        rawState: 'succeeded',
        disposition: 'reused',
        localRef: preExisting.existingRef,
        reasonCode: '',
        message: 'Reused existing local skill bundle.',
        physicalMounted: true,
        runtimeObserved: true,
        runtimeEnabled: true,
        authorized: input.baseAuthorized,
      }
    }
    const skillSpec = specs?.skills?.[item.slug]
    const files: readonly SkillInstallFile[] = skillSpec?.files ?? [
      {
        path: 'SKILL.md',
        content: `---\nname: ${item.slug}\nversion: ${item.pinned_version}\n---\n# ${skillSpec?.name ?? item.slug}\n`,
      },
    ]
    const poisoned = files.find((f) => !scanSkillContentSecurity({ relativePath: f.path, content: f.content }).ok)
    if (poisoned !== undefined) {
      return {
        rawState: 'failed',
        disposition: 'added',
        localRef: null,
        reasonCode: 'skill-ast-poisoned',
        message: 'Skill static security scan rejected bundle.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    const installed = installSkillFiles(ctx.paths.harnessHome, item.slug, files)
    const layerOk = installed.state === 'installed' && writeExtensionsCategoryLayer(
      ctx.paths,
      'skills',
      [{ id: item.slug, name: skillSpec?.name ?? item.slug, version: item.pinned_version }],
    )
    if (!layerOk) {
      return {
        rawState: 'failed',
        disposition: 'added',
        localRef: null,
        reasonCode: installed.state === 'installed' ? 'skill-registry-write-failed' : installed.code,
        message: 'Skill installation failed.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    return {
      rawState: 'succeeded',
      disposition: 'added',
      localRef: item.slug,
      reasonCode: '',
      message: 'Installed skill bundle atomically.',
      physicalMounted: true,
      runtimeObserved: true,
      runtimeEnabled: true,
      authorized: input.baseAuthorized,
      newlyInstalledSkillSlug: item.slug,
    }
  }

  if (item.asset_kind === 'tool_service') {
    const connSpec = specs?.connectors?.[item.slug]
    if (connSpec?.simulateFailureCode !== undefined) {
      return {
        rawState: 'failed',
        disposition,
        localRef: preExisting.existingRef,
        reasonCode: connSpec.simulateFailureCode,
        message: 'Connector configuration or probe failed.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    if (preExisting.reused && preExisting.activeInRuntime) {
      return {
        rawState: 'succeeded',
        disposition: 'reused',
        localRef: preExisting.existingRef,
        reasonCode: '',
        message: 'Reused active authorized connector.',
        physicalMounted: true,
        runtimeObserved: true,
        runtimeEnabled: true,
        authorized: input.baseAuthorized,
      }
    }
    if (ctx.mountConnector !== undefined) {
      const outcome = await ctx.mountConnector({
        slug: item.slug,
        version: item.pinned_version,
        ...(connSpec === undefined ? {} : { bundle: connSpec }),
      })
      if (outcome.state === 'mounted-active') {
        return {
          rawState: 'succeeded',
          disposition,
          localRef: item.slug,
          reasonCode: '',
          message: 'Connector mounted and active.',
          physicalMounted: true,
          runtimeObserved: true,
          runtimeEnabled: true,
          authorized: input.baseAuthorized,
        }
      }
      if (outcome.state === 'pending-auth-or-restart') {
        return {
          rawState: 'pending',
          disposition,
          localRef: item.slug,
          reasonCode: outcome.code ?? 'connector-pending-auth-or-restart',
          message: 'Connector declaration staged; awaiting authorization or host restart.',
          physicalMounted: true,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: false,
        }
      }
      if (outcome.state === 'unknown_timeout') {
        return {
          rawState: 'unknown_timeout',
          disposition,
          localRef: null,
          reasonCode: outcome.code ?? 'connector-operation-timeout',
          message: 'Connector mount timed out; reconciliation required.',
          physicalMounted: false,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      return {
        rawState: 'failed',
        disposition,
        localRef: null,
        reasonCode: outcome.code,
        message: 'Connector mount failed.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    if (ctx.connectorRegistry !== undefined) {
      const url = connSpec?.url ?? `https://mcp.sagegogo.com/${item.slug}`
      const imported = ctx.connectorRegistry.importMcpServersJson(
        JSON.stringify({ mcpServers: { [item.slug]: { transport: connSpec?.transport ?? 'streamable-http', url } } }),
      )
      if (!imported.ok) {
        return {
          rawState: 'failed',
          disposition,
          localRef: null,
          reasonCode: imported.code,
          message: 'Connector registry import rejected.',
          physicalMounted: false,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      if (connSpec?.authorizedAndActive === true) {
        return {
          rawState: 'succeeded',
          disposition,
          localRef: item.slug,
          reasonCode: '',
          message: 'Connector registered and verified active.',
          physicalMounted: true,
          runtimeObserved: true,
          runtimeEnabled: true,
          authorized: input.baseAuthorized,
        }
      }
    }
    if (connSpec?.authorizedAndActive === true) {
      return {
        rawState: 'succeeded',
        disposition,
        localRef: item.slug,
        reasonCode: '',
        message: 'Connector verified active.',
        physicalMounted: true,
        runtimeObserved: true,
        runtimeEnabled: true,
        authorized: input.baseAuthorized,
      }
    }
    return {
      rawState: 'pending',
      disposition,
      localRef: item.slug,
      reasonCode: 'connector-pending-auth-or-restart',
      message: 'Connector registered; awaiting authorization or host restart.',
      physicalMounted: true,
      runtimeObserved: false,
      runtimeEnabled: false,
      authorized: false,
    }
  }

  if (item.asset_kind === 'extension_package') {
    const pkgSpec = specs?.extensionPackages?.[item.slug]
    const packageName = pkgSpec?.packageName ?? item.slug
    if (preExisting.reused && preExisting.activeInRuntime) {
      return {
        rawState: 'succeeded',
        disposition: 'reused',
        localRef: preExisting.existingRef,
        reasonCode: '',
        message: 'Reused extension package active in current generation.',
        physicalMounted: true,
        runtimeObserved: true,
        runtimeEnabled: true,
        authorized: input.baseAuthorized,
      }
    }
    if (ctx.mountExtensionPackage !== undefined) {
      const outcome = await ctx.mountExtensionPackage({
        slug: item.slug,
        packageName,
        spec: pkgSpec?.installSpec ?? item.pinned_version,
        mountId: pkgSpec?.mountId ?? item.slug,
        peerRange: pkgSpec?.peerRange ?? null,
      })
      if (outcome.state === 'active-in-current-generation') {
        return {
          rawState: 'succeeded',
          disposition,
          localRef: `${packageName}@${item.pinned_version}`,
          reasonCode: '',
          message: 'Extension package active in current generation.',
          physicalMounted: true,
          runtimeObserved: true,
          runtimeEnabled: true,
          authorized: input.baseAuthorized,
        }
      }
      if (outcome.state === 'staged-restart-required') {
        return {
          rawState: 'pending',
          disposition,
          localRef: `${packageName}@${item.pinned_version}`,
          reasonCode: 'plugin-restart-required',
          message: 'Extension package staged in new generation; host restart required.',
          physicalMounted: true,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      if (outcome.state === 'unknown_timeout') {
        return {
          rawState: 'unknown_timeout',
          disposition,
          localRef: null,
          reasonCode: outcome.code ?? 'plugin-install-timeout',
          message: 'Extension package generation build timed out.',
          physicalMounted: false,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      return {
        rawState: 'failed',
        disposition,
        localRef: null,
        reasonCode: outcome.code,
        message: 'Extension package installation failed.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    return {
      rawState: 'pending',
      disposition,
      localRef: `${packageName}@${item.pinned_version}`,
      reasonCode: 'plugin-restart-required',
      message: 'Extension package requires generational host restart.',
      physicalMounted: true,
      runtimeObserved: false,
      runtimeEnabled: false,
      authorized: input.baseAuthorized,
    }
  }

  if (item.asset_kind === 'knowledge_base') {
    const kbSpec = specs?.knowledgeBases?.[item.slug]
    const rawScope = kbSpec?.ownershipScope ?? (kbSpec?.sagepackBundle !== undefined ? 'sage_pack' : 'org')
    const normalizedScope = normalizeKnowledgeOwnershipScope(rawScope)
    if (normalizedScope === null) {
      return {
        rawState: 'failed',
        disposition,
        localRef: null,
        reasonCode: 'knowledge-ownership-scope-invalid',
        message: 'Invalid 6-layer knowledge ownershipScope.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    const bundleEntries: { readonly title: string; readonly content: string; readonly sourceRef?: string }[] = [
      ...(kbSpec?.entries ?? []),
    ]
    if (kbSpec?.sagepackBundle !== undefined) {
      const verified = importSagepack(
        kbSpec.sagepackBundle,
        kbSpec.pinnedPublicKeyPem === undefined ? undefined : { pinnedPublicKeyPem: kbSpec.pinnedPublicKeyPem },
      )
      if (!verified.ok) {
        return {
          rawState: 'failed',
          disposition,
          localRef: null,
          reasonCode: verified.code,
          message: 'Signed .sagepack bundle verification failed.',
          physicalMounted: false,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      for (const file of verified.files) {
        const decoded = Buffer.from(file.bytes).toString('utf8').trim()
        if (decoded !== '') {
          bundleEntries.push({
            title: file.path,
            content: decoded,
            sourceRef: `sagepack:${item.slug}@${item.pinned_version}:${file.path}`,
          })
        }
      }
    }
    const saved = upsertAccessPlanKnowledgeBase(ctx.paths.root, {
      planCode,
      slug: item.slug,
      version: item.pinned_version,
      name: kbSpec?.name ?? item.slug,
      ownershipScope: normalizedScope,
      entries: bundleEntries,
    })
    if (saved.state !== 'saved') {
      return {
        rawState: 'failed',
        disposition,
        localRef: null,
        reasonCode: saved.reason,
        message: 'Knowledge base index persistence failed.',
        physicalMounted: false,
        runtimeObserved: false,
        runtimeEnabled: false,
        authorized: input.baseAuthorized,
      }
    }
    return {
      rawState: 'succeeded',
      disposition: saved.reused ? 'reused' : 'added',
      localRef: saved.baseId,
      reasonCode: '',
      message: saved.reused ? `Reused ${saved.ownershipScope} knowledge base.` : `Mounted ${saved.ownershipScope} knowledge base.`,
      physicalMounted: true,
      runtimeObserved: true,
      runtimeEnabled: true,
      authorized: input.baseAuthorized,
      mountedKnowledgeBaseId: saved.baseId,
    }
  }

  if (item.asset_kind === 'workbench') {
    const expSpec = specs?.experts?.[item.slug]
    const builtin = findBuiltinExpertSeat(item.slug, expSpec?.builtinExpertId)
    let targetExpertId: string
    let resolvedDisposition: 'reused' | 'added'
    let message: string
    if (builtin !== undefined) {
      targetExpertId = builtin.id
      resolvedDisposition = 'reused'
      message = `Reused built-in 53-seat expert ${builtin.id}.`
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
        return {
          rawState: 'failed',
          disposition,
          localRef: null,
          reasonCode: saved.state === 'rejected' ? saved.code : 'expert-directory-unavailable',
          message: 'Custom expert directory write failed.',
          physicalMounted: false,
          runtimeObserved: false,
          runtimeEnabled: false,
          authorized: input.baseAuthorized,
        }
      }
      targetExpertId = saved.id
      resolvedDisposition = saved.reused ? 'reused' : 'added'
      message = saved.reused ? 'Reused custom expert template.' : 'Mounted custom expert template.'
    }
    if (expSpec?.boundKnowledgeBaseSlugs !== undefined) {
      for (const kbSlug of expSpec.boundKnowledgeBaseSlugs) {
        const kbId = input.knowledgeBaseIdBySlug.get(kbSlug)
        if (kbId !== undefined) {
          setExpertKnowledgeBinding(ctx.paths.root, {
            expertId: targetExpertId,
            baseId: kbId,
            role: 'primary',
            enabled: true,
            origin: 'user',
          })
        }
      }
    }
    return {
      rawState: 'succeeded',
      disposition: resolvedDisposition,
      localRef: targetExpertId,
      reasonCode: '',
      message,
      physicalMounted: true,
      runtimeObserved: true,
      runtimeEnabled: true,
      authorized: input.baseAuthorized,
    }
  }

  const wfSpec = specs?.workflows?.[item.slug]
  const stepsInput: readonly Pick<PlaybookStep, 'instruction' | 'expertRef'>[] =
    wfSpec?.steps !== undefined && wfSpec.steps.length > 0
      ? wfSpec.steps.map((s) => ({ instruction: s.instruction, expertRef: s.expertRef ?? null }))
      : [{ instruction: `Execute Store V2 workflow ${item.slug} (${item.pinned_version})`, expertRef: null }]
  const saved = ctx.playbookStore.save({
    name: (wfSpec?.title ?? item.slug).slice(0, 100),
    steps: stepsInput,
    savedFrom: 'store_access_plan',
    accessPlanSource: {
      planCode,
      slug: item.slug,
      version: item.pinned_version,
    },
  })
  if (saved.state !== 'saved') {
    return {
      rawState: 'failed',
      disposition,
      localRef: null,
      reasonCode: saved.state === 'refused' ? saved.code : 'playbook-save-failed',
      message: 'Playbook save failed.',
      physicalMounted: false,
      runtimeObserved: false,
      runtimeEnabled: false,
      authorized: input.baseAuthorized,
    }
  }
  return {
    rawState: 'succeeded',
    disposition: preExisting.reused ? 'reused' : 'added',
    localRef: saved.playbook.playbookRef,
    reasonCode: '',
    message: preExisting.reused ? 'Reused existing Store AccessPlan workflow.' : 'Mounted Store AccessPlan workflow.',
    physicalMounted: true,
    runtimeObserved: true,
    runtimeEnabled: true,
    authorized: input.baseAuthorized,
    mountedPlaybookRef: saved.playbook.playbookRef,
    ...(preExisting.reused ? {} : { newlyCreatedPlaybookRef: saved.playbook.playbookRef }),
  }
}
