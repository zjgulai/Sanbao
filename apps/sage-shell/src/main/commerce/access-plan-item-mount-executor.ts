/**
 * AP-T02 (ADR-0687 D3) + Wave H2 (SANBAO-10 / RT-025 / XREPO-05/13): the single-item
 * `AccessPlan` mount executor.
 *
 * Split out of `access-plan-item-mounters.ts` so both files stay under the 1000-line
 * delivery budget. Every branch returns an ownership receipt describing exactly what this
 * mount newly created, so `retainSafeComponents=false` can roll back only this mount's
 * additions and never touches reused resources or built-in 53 seats.
 */
import type { PlaybookStep } from '../../appservice/contracts.js'
import { scanSkillContentSecurity } from '../../base/skill-ast-scanner.js'
import {
  normalizeKnowledgeOwnershipScope,
  resolveAccessPlanItemSeatId,
  type AccessPlanItemWire,
  type AccessReceiptItemState,
} from '../../domain/access-plan-contracts.js'
import { readExpertDirectory, upsertAccessPlanCustomExpert } from '../extensions/expert-directory-store.js'
import { writeExtensionsCategoryLayer } from '../extensions/extensions.js'
import { installSkillFiles, type SkillInstallFile } from '../extensions/skill-install.js'
import { readExpertKnowledgeBindings, setExpertKnowledgeBinding } from '../knowledge/expert-kb-bindings.js'
import { readKnowledgeBases, readKnowledgeEntries, upsertAccessPlanKnowledgeBase } from '../knowledge/knowledge-store.js'
import { importSagepack } from '../knowledge/sagepack-bundle.js'
import {
  bindSeatInActiveProfileJson,
  ensurePendingConnectorPreRegistered,
  extractMarkdownTitle,
  findBuiltinExpertSeat,
  inspectExistingAccessPlanComponent,
  readActiveProfileSeatBindings,
  unpackAndMountHostExtensionPackage,
  unpackKnowledgeSagepackToDisk,
  type AccessPlanComponentSupplementalSpecs,
  type AccessPlanItemMounterContext,
  type AccessPlanPluginBundleInput,
} from './access-plan-item-mounters.js'
import {
  cleanupSagepackOwnership,
  createItemOwnershipReceipt,
  hasExtensionsLayerEntry,
  inspectSagepackOwnership,
  inspectSkillOwnership,
  rollbackAccessPlanOwnership,
  toPersistableKnowledgeRecord,
  type AccessPlanConnectorOwnershipReceipt,
  type AccessPlanCustomExpertOwnershipReceipt,
  type AccessPlanExpertKbBindingOwnershipReceipt,
  type AccessPlanItemOwnershipReceipt,
  type AccessPlanKnowledgeBaseOwnershipReceipt,
  type AccessPlanSagepackOwnershipReceipt,
  type AccessPlanSeatBindingOwnershipReceipt,
} from './access-plan-ownership-rollback.js'
import { stripSkillFrontmatter } from './expert-sop-skill-loader.js'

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
  readonly mountedKnowledgeBaseId?: string
  readonly mountedPlaybookRef?: string
  readonly mountedExpertId?: string
  readonly ownershipReceipt?: AccessPlanItemOwnershipReceipt | null
}

function failItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  reasonCode: string,
  message: string,
  authorized: boolean,
  rawState: 'failed' | 'unknown_timeout' = 'failed',
  ownershipReceipt: AccessPlanItemOwnershipReceipt | null = null,
): SingleItemMountExecution {
  return { rawState, disposition, localRef, reasonCode, message, physicalMounted: false, runtimeObserved: false, runtimeEnabled: false, authorized, ownershipReceipt }
}

function okItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  message: string,
  authorized: boolean,
  extra?: Partial<Pick<SingleItemMountExecution, 'mountedKnowledgeBaseId' | 'mountedPlaybookRef' | 'mountedExpertId' | 'ownershipReceipt'>>,
): SingleItemMountExecution {
  return { rawState: 'succeeded', disposition, localRef, reasonCode: '', message, physicalMounted: true, runtimeObserved: true, runtimeEnabled: true, authorized, ...extra }
}

function pendingItem(
  disposition: 'reused' | 'added',
  localRef: string | null,
  reasonCode: string,
  message: string,
  authorized: boolean,
  ownershipReceipt: AccessPlanItemOwnershipReceipt | null = null,
): SingleItemMountExecution {
  return { rawState: 'pending', disposition, localRef, reasonCode, message, physicalMounted: true, runtimeObserved: false, runtimeEnabled: false, authorized, ownershipReceipt }
}

function buildDeclaredWorkflowSteps(input: {
  readonly item: AccessPlanItemWire
  readonly planCode: string
  readonly planItems?: readonly AccessPlanItemWire[]
  readonly mountedExpertIdsBySlug?: ReadonlyMap<string, string>
  readonly knowledgeBaseIdBySlug: ReadonlyMap<string, string>
}): readonly Pick<PlaybookStep, 'instruction' | 'expertRef'>[] {
  const { item, planCode, planItems, mountedExpertIdsBySlug, knowledgeBaseIdBySlug } = input
  const itemSeatId = resolveAccessPlanItemSeatId(item)
  const fallbackExpertId = (itemSeatId !== undefined ? findBuiltinExpertSeat(item.slug, itemSeatId)?.id : undefined)
    ?? (mountedExpertIdsBySlug !== undefined ? [...mountedExpertIdsBySlug.values()][0] : undefined)
    ?? null
  const kbRefs = [...knowledgeBaseIdBySlug.keys()]
  const skillSlugs = (planItems ?? []).filter((it) => it.asset_kind === 'skill').map((it) => it.slug)

  return [
    {
      instruction: `核验接入计划 ${planCode} 只读授权边界与前置输入完整性，确认工作流 ${item.slug}@${item.pinned_version} 所需连接器（${item.required_connectors.length > 0 ? item.required_connectors.join('、') : '本地受控输入'}）就绪。`,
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
    if (skillSpec?.files === undefined || skillSpec.files.length === 0) {
      return failItem('added', null, 'skill-artifact-missing', 'Verified SKILL.md bundle is missing; refusing to mount unverified skill.', input.baseAuthorized)
    }
    const files: readonly SkillInstallFile[] = skillSpec.files
    const manifestFile = files.find((f) => f.path === 'SKILL.md')
    if (manifestFile === undefined || stripSkillFrontmatter(manifestFile.content).trim() === '') {
      return failItem('added', null, 'skill-manifest-empty', 'SKILL.md body is empty or missing; refusing to mount empty skill shell.', input.baseAuthorized)
    }
    if (files.some((f) => !scanSkillContentSecurity({ relativePath: f.path, content: f.content }).ok)) {
      return failItem('added', null, 'skill-ast-poisoned', 'Skill static security scan rejected bundle.', input.baseAuthorized)
    }
    const skillOwnership = inspectSkillOwnership(ctx.paths.harnessHome, item.slug, files)
    const addedSkillsLayerEntry = !hasExtensionsLayerEntry(ctx.paths, 'skills', item.slug)
    const installed = installSkillFiles(ctx.paths.harnessHome, item.slug, files)
    const layerOk = installed.state === 'installed' && writeExtensionsCategoryLayer(
      ctx.paths,
      'skills',
      [{ id: item.slug, name: skillSpec?.name ?? item.slug, version: item.pinned_version }],
    )
    const skillReceipt = createItemOwnershipReceipt({
      slug: item.slug,
      assetKind: item.asset_kind,
      disposition: 'added',
      skills: [{ slug: item.slug, ...skillOwnership, addedSkillsLayerEntry }],
    })
    if (!layerOk) {
      try {
        rollbackAccessPlanOwnership({ paths: ctx.paths, playbookStore: ctx.playbookStore }, [skillReceipt])
      } catch { /* best-effort */ }
      return failItem('added', null, installed.state === 'installed' ? 'skill-registry-write-failed' : installed.code, 'Skill installation failed.', input.baseAuthorized)
    }
    return okItem('added', item.slug, 'Installed skill bundle atomically.', input.baseAuthorized, { ownershipReceipt: skillReceipt })
  }

  if (item.asset_kind === 'tool_service') {
    const connSpec = specs?.connectors?.[item.slug]
    if (preExisting.reused && preExisting.activeInRuntime) {
      return okItem('reused', preExisting.existingRef, 'Reused active authorized connector.', input.baseAuthorized)
    }
    if (ctx.mountConnector !== undefined) {
      const outcome = await ctx.mountConnector({
        slug: item.slug,
        version: item.pinned_version,
        ...(connSpec === undefined ? {} : { bundle: connSpec }),
      })
      const connectorReceipts: readonly AccessPlanConnectorOwnershipReceipt[] =
        outcome.ownershipReceipt === undefined ? [] : [outcome.ownershipReceipt]
      const connectorOwnership = createItemOwnershipReceipt({
        slug: item.slug,
        assetKind: item.asset_kind,
        disposition,
        connectors: connectorReceipts,
      })
      if (outcome.state === 'mounted-active') {
        return okItem(disposition, item.slug, 'Connector mounted and active.', input.baseAuthorized, { ownershipReceipt: connectorOwnership })
      }
      if (outcome.state === 'pending-auth-or-restart') {
        return pendingItem(disposition, item.slug, outcome.code ?? 'connector-pending-auth-or-restart', 'Connector declaration staged; awaiting authorization or host restart.', false, connectorOwnership)
      }
      if (outcome.state === 'unknown_timeout') {
        return failItem(disposition, null, outcome.code ?? 'connector-operation-timeout', 'Connector mount timed out; reconciliation required.', input.baseAuthorized, 'unknown_timeout', connectorOwnership)
      }
      return failItem(disposition, null, outcome.code, 'Connector mount failed.', input.baseAuthorized, 'failed', connectorOwnership)
    }
    const preReg = ensurePendingConnectorPreRegistered(ctx, item.slug, item.pinned_version, connSpec)
    if (!preReg.ok) return failItem(disposition, null, preReg.code, 'Connector registry import rejected.', input.baseAuthorized)
    const preRegOwnership = createItemOwnershipReceipt({
      slug: item.slug,
      assetKind: item.asset_kind,
      disposition,
      connectors: preReg.ownershipReceipt === undefined ? [] : [preReg.ownershipReceipt],
    })
    if (preReg.authorizedAndActive || connSpec?.authorizedAndActive === true) {
      return okItem(disposition, item.slug, 'Connector registered and verified active.', input.baseAuthorized, { ownershipReceipt: preRegOwnership })
    }
    return pendingItem(disposition, item.slug, 'connector-pending-auth-or-restart', 'Connector registered; awaiting authorization or host restart.', false, preRegOwnership)
  }

  if (item.asset_kind === 'extension_package') {
    const pkgSpec = specs?.extensionPackages?.[item.slug]
    const packageName = pkgSpec?.packageName ?? item.slug
    if (preExisting.reused && preExisting.activeInRuntime) {
      return okItem('reused', preExisting.existingRef, 'Reused extension package active in current generation.', input.baseAuthorized)
    }
    const adapter = ctx.mountExtensionPackage
      ?? (pkgSpec !== undefined || item.artifact_delivery?.delivery_mode === 'host_extension_bundle'
        ? (adapterInput: { readonly slug: string; readonly packageName: string; readonly planCode?: string; readonly item?: AccessPlanItemWire; readonly bundle?: AccessPlanPluginBundleInput }) => {
            const extExpectedSha = item.artifact_delivery?.artifact_sha256
              ?? adapterInput.item?.artifact_delivery?.artifact_sha256
              ?? pkgSpec?.expectedArtifactSha256
              ?? adapterInput.bundle?.expectedArtifactSha256
            return unpackAndMountHostExtensionPackage(ctx.paths, {
              slug: adapterInput.slug,
              packageName: adapterInput.packageName,
              version: item.pinned_version,
              ...(adapterInput.planCode === undefined ? {} : { planCode: adapterInput.planCode }),
              requiresHostRestart: adapterInput.bundle?.requiresHostRestart ?? adapterInput.item?.artifact_delivery?.requires_host_restart ?? true,
              expectedSlug: item.slug,
              expectedArtifactKind: 'extension_package',
              ...(extExpectedSha === undefined ? {} : { expectedArtifactSha256: extExpectedSha }),
              ...(adapterInput.bundle === undefined ? {} : { bundle: adapterInput.bundle }),
            })
        }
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
      const extensionOwnership = createItemOwnershipReceipt({
        slug: item.slug,
        assetKind: item.asset_kind,
        disposition,
        extensions: outcome.ownershipReceipt === undefined ? [] : [outcome.ownershipReceipt],
      })
      if (outcome.state === 'active-in-current-generation') {
        return okItem(disposition, `${packageName}@${item.pinned_version}`, 'Extension package unpacked and active in current generation.', input.baseAuthorized, { ownershipReceipt: extensionOwnership })
      }
      if (outcome.state === 'staged-restart-required') {
        return pendingItem(disposition, `${packageName}@${item.pinned_version}`, 'plugin-restart-required', 'Extension package staged; host restart required.', input.baseAuthorized, extensionOwnership)
      }
      if (outcome.state === 'unknown_timeout') {
        return failItem(disposition, null, outcome.code ?? 'plugin-install-timeout', 'Extension package generation build timed out.', input.baseAuthorized, 'unknown_timeout', extensionOwnership)
      }
      return failItem(disposition, null, outcome.code, 'Extension package installation failed.', input.baseAuthorized, 'failed', extensionOwnership)
    }
    return pendingItem(disposition, `${packageName}@${item.pinned_version}`, 'plugin-restart-required', 'Extension package requires generational host restart.', input.baseAuthorized)
  }

  if (item.asset_kind === 'knowledge_base') {
    const kbSpec = specs?.knowledgeBases?.[item.slug]
    const isOfficialSagePack = item.artifact_delivery?.delivery_mode === 'signed_sagepack_archive' || kbSpec?.sagepackBundle !== undefined
    if (isOfficialSagePack && kbSpec?.sagepackBundle === undefined) {
      return failItem(disposition, null, 'sagepack-bundle-required', 'Signed knowledge pack is missing; refusing unverified content.', input.baseAuthorized)
    }
    // Verify even on the reuse path. A matching local slug is not signature evidence.
    const kbExpectedSha = item.artifact_delivery?.artifact_sha256 ?? kbSpec?.expectedArtifactSha256
    const verifiedSagepack = kbSpec?.sagepackBundle === undefined
      ? null
      : importSagepack(kbSpec.sagepackBundle, {
          expectedArtifactKind: 'knowledge_base',
          expectedSlug: item.slug,
          ...(kbExpectedSha === undefined ? {} : { expectedArtifactSha256: kbExpectedSha }),
        })
    if (verifiedSagepack !== null && !verifiedSagepack.ok) {
      return failItem(disposition, null, verifiedSagepack.code, 'Signed .sagepack bundle verification failed.', input.baseAuthorized)
    }
    const rawScope = isOfficialSagePack ? 'sage_pack' : (kbSpec?.ownershipScope ?? 'org')
    const normalizedScope = normalizeKnowledgeOwnershipScope(rawScope)
    if (normalizedScope === null) {
      return failItem(disposition, null, 'knowledge-ownership-scope-invalid', 'Invalid 6-layer knowledge ownershipScope.', input.baseAuthorized)
    }
    if (preExisting.reused && preExisting.existingRef !== null) {
      return okItem('reused', preExisting.existingRef, `Reused ${normalizedScope} knowledge base.`, input.baseAuthorized, { mountedKnowledgeBaseId: preExisting.existingRef })
    }
    const bundleEntries: { readonly title: string; readonly content: string; readonly sourceRef?: string }[] = isOfficialSagePack ? [] : [...(kbSpec?.entries ?? [])]
    let resolvedName = kbSpec?.name
    let sagepackReceipt: AccessPlanSagepackOwnershipReceipt | null = null
    if (verifiedSagepack?.ok && kbSpec?.sagepackBundle !== undefined) {
      const verified = verifiedSagepack
      const sagepackPrior = inspectSagepackOwnership(
        ctx.paths.root,
        item.slug,
        verified.files.map((file) => file.path),
      )
      if (!unpackKnowledgeSagepackToDisk(ctx.paths.root, item.slug, kbSpec.sagepackBundle, verified.files)) {
        try { cleanupSagepackOwnership(ctx.paths.root, sagepackPrior) } catch { /* best-effort cleanup */ }
        return failItem(disposition, null, 'sagepack-unpack-write-failed', 'Failed to unpack verified .sagepack into Layer 6 sage_pack directory.', input.baseAuthorized)
      }
      const sagepackChanged = sagepackPrior.createdArchiveFile
        || sagepackPrior.overwrittenArchive !== null
        || sagepackPrior.createdSlugDir
        || sagepackPrior.createdRelativeFiles.length > 0
        || sagepackPrior.overwrittenFiles.length > 0
      if (sagepackChanged) sagepackReceipt = sagepackPrior
      if (resolvedName === undefined || resolvedName.trim() === '') {
        resolvedName = verified.metadata.expert.role || verified.metadata.expert.name || item.slug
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
      if (sagepackReceipt !== null) {
        try { cleanupSagepackOwnership(ctx.paths.root, sagepackReceipt) } catch { /* best-effort cleanup */ }
      }
      return failItem('added', null, 'knowledge-artifact-missing', 'Verified knowledge pack contains zero cards; refusing to mount empty knowledge base.', input.baseAuthorized)
    }
    const priorBases = readKnowledgeBases(ctx.paths.root)
    const derivedBaseId = `kb-ap-${item.slug.replace(/[^A-Za-z0-9._-]/gu, '-').slice(0, 48)}`
    const priorBaseRecord = priorBases.state === 'read'
      ? (priorBases.bases.find((b) => b.baseId === derivedBaseId) ?? null)
      : null
    const priorEntryIds: readonly string[] | null = priorBaseRecord === null
      ? []
      : (readKnowledgeEntries(ctx.paths.root, derivedBaseId)?.map((entry) => entry.entryId) ?? null)
    const saved = upsertAccessPlanKnowledgeBase(ctx.paths.root, {
      planCode,
      slug: item.slug,
      version: item.pinned_version,
      name: resolvedName ?? item.slug,
      ownershipScope: normalizedScope,
      entries: bundleEntries,
    })
    if (saved.state !== 'saved') {
      if (sagepackReceipt !== null) {
        try { cleanupSagepackOwnership(ctx.paths.root, sagepackReceipt) } catch { /* best-effort cleanup */ }
      }
      return failItem(disposition, null, saved.reason, 'Knowledge base index persistence failed.', input.baseAuthorized)
    }
    const knowledgeBaseReceipts: AccessPlanKnowledgeBaseOwnershipReceipt[] =
      saved.reused && sagepackReceipt === null
        ? []
        : [{
            baseId: saved.baseId,
            createdBaseRecord: !saved.reused && priorBaseRecord === null,
            priorBaseRecord: priorBaseRecord === null ? null : toPersistableKnowledgeRecord(priorBaseRecord),
            priorEntryIds,
            sagepack: sagepackReceipt,
          }]
    const kbOwnership = createItemOwnershipReceipt({
      slug: item.slug,
      assetKind: item.asset_kind,
      disposition: saved.reused ? 'reused' : 'added',
      knowledgeBases: knowledgeBaseReceipts,
    })
    return okItem(
      saved.reused ? 'reused' : 'added',
      saved.baseId,
      saved.reused ? `Reused ${saved.ownershipScope} knowledge base.` : `Mounted ${saved.ownershipScope} knowledge base.`,
      input.baseAuthorized,
      { mountedKnowledgeBaseId: saved.baseId, ownershipReceipt: kbOwnership },
    )
  }

  if (item.asset_kind === 'workbench') {
    const expSpec = specs?.experts?.[item.slug]
    const resolvedSeatId = expSpec?.builtinExpertId ?? resolveAccessPlanItemSeatId(item)
    const builtin = findBuiltinExpertSeat(item.slug, resolvedSeatId)
    const seatBindings: AccessPlanSeatBindingOwnershipReceipt[] = []
    const customExperts: AccessPlanCustomExpertOwnershipReceipt[] = []
    const expertKbBindings: AccessPlanExpertKbBindingOwnershipReceipt[] = []
    let targetExpertId: string
    let resolvedDisposition: 'reused' | 'added'
    let message: string
    if (builtin !== undefined) {
      targetExpertId = builtin.id
      resolvedDisposition = preExisting.reused ? 'reused' : 'added'
      let addedAgentsLayerId: string | null = null
      if (item.slug.toUpperCase() !== builtin.id.toUpperCase()) {
        const hadAgentsEntry = hasExtensionsLayerEntry(ctx.paths, 'agents', item.slug)
        const wroteAgents = writeExtensionsCategoryLayer(ctx.paths, 'agents', [
          { id: item.slug, name: expSpec?.name ?? `${builtin.alias} · ${item.slug}`, version: item.pinned_version },
        ])
        if (wroteAgents && !hadAgentsEntry) addedAgentsLayerId = item.slug
      }
      const priorPointer = readActiveProfileSeatBindings(ctx.paths)
      const priorSeatBinding = priorPointer.seatBindings[item.slug] ?? null
      const profileMutated = bindSeatInActiveProfileJson(ctx.paths, {
        slug: item.slug,
        seatId: builtin.id,
        version: item.pinned_version,
        planCode,
        updatedAt: input.nowIso ?? new Date().toISOString(),
      })
      if (profileMutated || addedAgentsLayerId !== null) {
        seatBindings.push({
          slug: item.slug,
          boundSeatId: builtin.id,
          profileMutated,
          priorActiveSeatId: priorPointer.activeSeatId,
          priorSeatBinding,
          addedAgentsLayerId,
        })
      }
      message = resolvedDisposition === 'reused'
        ? `Reused built-in 53-seat expert ${builtin.id}.`
        : `Bound Store workbench ${item.slug} to 53-seat expert ${builtin.id}.`
    } else {
      const priorDirectory = readExpertDirectory(ctx.paths.root)
      const priorExpertRecord = priorDirectory.state === 'read'
        ? (priorDirectory.experts.find((e) => e.accessPlanSource?.slug === item.slug) ?? null)
        : null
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
      if (!saved.reused || priorExpertRecord !== null) {
        customExperts.push({
          expertId: saved.id,
          createdNewExpert: priorExpertRecord === null,
          priorExpertRecord,
        })
      }
      message = saved.reused ? 'Reused custom expert template.' : 'Mounted custom expert template.'
    }
    const kbSlugsToBind = expSpec?.boundKnowledgeBaseSlugs !== undefined
      ? expSpec.boundKnowledgeBaseSlugs
      : [...input.knowledgeBaseIdBySlug.keys()]
    const priorBindingsRead = readExpertKnowledgeBindings(ctx.paths.root)
    for (const kbSlug of kbSlugsToBind) {
      const kbId = input.knowledgeBaseIdBySlug.get(kbSlug)
      if (kbId !== undefined) {
        const priorBinding = priorBindingsRead.state === 'read'
          ? (priorBindingsRead.entries.find((b) => b.expertId === targetExpertId && b.baseId === kbId) ?? null)
          : null
        const bound = setExpertKnowledgeBinding(ctx.paths.root, { expertId: targetExpertId, baseId: kbId, role: 'primary', enabled: true, origin: 'user' })
        if (bound.state === 'saved') {
          expertKbBindings.push({ expertId: targetExpertId, baseId: kbId, priorBinding })
        }
      }
    }
    const workbenchOwnership = createItemOwnershipReceipt({
      slug: item.slug,
      assetKind: item.asset_kind,
      disposition: resolvedDisposition,
      seatBindings,
      customExperts,
      expertKbBindings,
    })
    return okItem(resolvedDisposition, targetExpertId, message, input.baseAuthorized, { mountedExpertId: targetExpertId, ownershipReceipt: workbenchOwnership })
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
          ...(input.mountedExpertIdsBySlug === undefined ? {} : { mountedExpertIdsBySlug: input.mountedExpertIdsBySlug }),
          knowledgeBaseIdBySlug: input.knowledgeBaseIdBySlug,
        })
  const priorPlaybooks = ctx.playbookStore.list()
  const priorPlaybookExists = priorPlaybooks.state === 'read'
    && priorPlaybooks.playbooks.some((b) => b.savedFrom === 'store_access_plan'
      && b.accessPlanSource?.slug === item.slug
      && b.accessPlanSource.version === item.pinned_version)
  const saved = ctx.playbookStore.save({
    name: (wfSpec?.title ?? item.slug).slice(0, 100),
    steps: stepsInput,
    savedFrom: 'store_access_plan',
    accessPlanSource: { planCode, slug: item.slug, version: item.pinned_version },
  })
  if (saved.state !== 'saved') {
    return failItem(disposition, null, saved.state === 'refused' ? saved.code : 'playbook-save-failed', 'Playbook save failed.', input.baseAuthorized)
  }
  const createdPlaybook = !priorPlaybookExists && !preExisting.reused
  const workflowOwnership = createItemOwnershipReceipt({
    slug: item.slug,
    assetKind: item.asset_kind,
    disposition: preExisting.reused ? 'reused' : 'added',
    playbooks: createdPlaybook ? [{ playbookRef: saved.playbook.playbookRef }] : [],
  })
  return okItem(
    preExisting.reused ? 'reused' : 'added',
    saved.playbook.playbookRef,
    preExisting.reused ? 'Reused existing Store AccessPlan workflow.' : 'Mounted Store AccessPlan workflow.',
    input.baseAuthorized,
    {
      mountedPlaybookRef: saved.playbook.playbookRef,
      ownershipReceipt: workflowOwnership,
    },
  )
}
