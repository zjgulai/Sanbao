/**
 * AP-T02 (ADR-0687 D2/D3): `AccessPlanCoordinator` — orchestrates `$SAGE_ROOT` 5-category
 * Dry-Run reuse diff, TOCTOU-guarded itemized idempotent mounting (`0700` dirs / `0600` files),
 * `WP-D08-10` 7-dimension independent boolean gate (`[mounted, observed, enabled, approved,
 * compatible, authorized, available]`), `partial_blocked` automation hard-lock, persistent
 * `AccessReceipt` queueing, and redacted SQLite audit checkpoints.
 */
import { isRecord } from '../../base/record.js'
import {
  normalizeAccessReceiptItemState,
  type AccessPlanItemWire,
  type AccessPlanResourceCategory,
  type AccessReceiptItemReportWire,
  type AccessReceiptItemState,
  type AccessReceiptOverallState,
  type AccessReceiptReportRequestWire,
  type DesktopStoreAccessPlanPullResponse,
} from '../../domain/access-plan-contracts.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import {
  computeCapabilitySevenDimVector,
  evaluateCapabilitySevenDimGate,
  type CapabilityRegistryStateV1,
  type CapabilitySevenDimensionKey,
  type CapabilitySevenDimTuple,
  type CapabilitySevenDimVector,
} from '../../security/capability-registry.js'
import type { AutomationStore } from '../domain/automation-store.js'
import {
  ensurePendingConnectorPreRegistered,
  inspectExistingAccessPlanComponent,
  isAccessPlanItemCompatible,
  isConnectorAuthorizedAndActive,
  mapAssetKindToCategory,
  type AccessPlanAutomationBundleInput,
  type AccessPlanComponentSupplementalSpecs,
  type AccessPlanItemMounterContext,
} from './access-plan-item-mounters.js'
import {
  mountSingleAccessPlanItem,
} from './access-plan-item-mount-executor.js'
import {
  rollbackAccessPlanOwnership,
  type AccessPlanConnectorOwnershipReceipt,
  type AccessPlanItemOwnershipReceipt,
  type AccessPlanOwnershipRollbackResult,
} from './access-plan-ownership-rollback.js'
import {
  buildAccessReceiptIdempotencyKey,
  recordRedactedAccessPlanAudit,
  type AccessPlanReceiptQueue,
  type AccessPlanReceiptQueueEntry,
} from './access-plan-receipt-queue.js'
import {
  computeFrozenPlanDigest,
  verifyFrozenPlanSnapshot,
} from './desktop-store-access-plan.js'

export type {
  AccessPlanAutomationBundleInput,
  AccessPlanComponentSupplementalSpecs,
  AccessPlanConnectorBundleInput,
  AccessPlanExpertBundleInput,
  AccessPlanKnowledgeBundleInput,
  AccessPlanPluginBundleInput,
  AccessPlanSkillBundleInput,
  AccessPlanWorkflowBundleInput,
  ConnectorMountAdapterOutcome,
  PluginMountAdapterOutcome,
} from './access-plan-item-mounters.js'

export interface AccessPlanCoordinatorDeps extends AccessPlanItemMounterContext {
  readonly hostInstanceId: string
  readonly hostVersion: string
  readonly automationStore: AutomationStore
  readonly receiptQueue: AccessPlanReceiptQueue
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly knownSecrets?: () => readonly string[]
  readonly nowMs?: () => number
}

export interface AccessPlanDryRunDiffEntry {
  readonly slug: string
  readonly assetKind: AccessPlanItemWire['asset_kind']
  readonly category: AccessPlanResourceCategory
  readonly pinnedVersion: string
  readonly required: boolean
  readonly disposition: 'reused' | 'added'
  readonly existingRef: string | null
  readonly preflightSevenDim: CapabilitySevenDimVector
  readonly preflightTuple: CapabilitySevenDimTuple
  readonly unmetDimensions: readonly CapabilitySevenDimensionKey[]
}

export interface AccessPlanDryRunPreview {
  readonly planCode: string
  readonly frozenPlanDigest: string
  readonly accountId: string
  readonly expiresAt: string
  readonly reusedComponents: readonly AccessPlanDryRunDiffEntry[]
  readonly addedComponents: readonly AccessPlanDryRunDiffEntry[]
  readonly automationSlugs: readonly string[]
  readonly preflightAllRequiredReady: boolean
}

export interface AccessPlanMountedItemOutcome {
  readonly slug: string
  readonly assetKind: AccessPlanItemWire['asset_kind']
  readonly category: AccessPlanResourceCategory
  readonly required: boolean
  readonly disposition: 'reused' | 'added'
  readonly state: AccessReceiptItemState
  readonly retainedSafe: boolean
  readonly localRef: string | null
  readonly reasonCode: string
  readonly message: string
  readonly sevenDim: CapabilitySevenDimVector
  readonly sevenDimTuple: CapabilitySevenDimTuple
  readonly sevenDimPassed: boolean
  readonly unmetDimensions: readonly CapabilitySevenDimensionKey[]
  readonly ownershipReceipt: AccessPlanItemOwnershipReceipt | null
}

export interface AccessPlanMountSummary {
  readonly planCode: string
  readonly frozenPlanDigest: string
  readonly overallState: AccessReceiptOverallState
  readonly retainSafeComponents: boolean
  readonly retainedSafeComponents: boolean
  readonly items: readonly AccessPlanMountedItemOutcome[]
  readonly rollback: AccessPlanOwnershipRollbackResult | null
  readonly automations: readonly {
    readonly definitionId: string
    readonly workflowSlug: string
    readonly playbookRef: string | null
    readonly enabled: boolean
    readonly lockedByPartialBlock: boolean
  }[]
  readonly receiptQueueEntry: AccessPlanReceiptQueueEntry
}

export type AccessPlanConfirmOutcome =
  | { readonly ok: true; readonly summary: AccessPlanMountSummary }
  | {
    readonly ok: false
    readonly code: 'PLAN_SNAPSHOT_MISMATCH' | 'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED' | 'CAPABILITY_GATE_CONFLATION'
    readonly message: string
  }

const TOPOLOGICAL_ASSET_ORDER: Readonly<Record<AccessPlanItemWire['asset_kind'], number>> = {
  skill: 1,
  tool_service: 2,
  extension_package: 3,
  knowledge_base: 4,
  workbench: 5,
  workflow: 6,
}

export function createAccessPlanCoordinator(deps: AccessPlanCoordinatorDeps) {
  const nowMs = deps.nowMs ?? (() => Date.now())

  function evaluateSevenDim(
    evidence: {
      readonly mounted: boolean
      readonly observed: boolean
      readonly enabled: boolean
      readonly approved: boolean
      readonly compatible: boolean
      readonly authorized: boolean
      readonly available: boolean
      readonly registryState?: CapabilityRegistryStateV1
    },
    overrides?: Partial<CapabilitySevenDimVector>,
  ) {
    const baseVector = computeCapabilitySevenDimVector(evidence)
    const rawCandidate = overrides === undefined ? baseVector : { ...baseVector, ...overrides }
    const gate = evaluateCapabilitySevenDimGate(rawCandidate)
    return gate.ok ? gate.value : null
  }

  function previewDiff(
    pulledPlan: DesktopStoreAccessPlanPullResponse,
    specs?: AccessPlanComponentSupplementalSpecs,
  ): AccessPlanDryRunPreview {
    const currentMs = nowMs()
    const tsIso = new Date(currentMs).toISOString()
    const planNotExpired = Date.parse(pulledPlan.envelope.payload.expires_at) > currentMs
      && pulledPlan.plan_state !== 'superseded'
    const digestIntact = computeFrozenPlanDigest(pulledPlan.envelope.rawPayload) === pulledPlan.frozenPlanDigest

    const reusedComponents: AccessPlanDryRunDiffEntry[] = []
    const addedComponents: AccessPlanDryRunDiffEntry[] = []
    const fallbackVec = computeCapabilitySevenDimVector({
      mounted: false, observed: false, enabled: false, approved: false,
      compatible: false, authorized: false, available: false,
    })

    for (const item of pulledPlan.envelope.payload.items) {
      const existing = inspectExistingAccessPlanComponent(deps, item, specs)
      const compatible = isAccessPlanItemCompatible(item)
      const regState = specs?.capabilityStatesBySlug?.[item.slug]
      const preflightConnectorsReady = item.required_connectors.every((connSlug) =>
        isConnectorAuthorizedAndActive(deps.connectorRegistry, connSlug, specs?.connectors?.[connSlug]),
      )
      const evalResult = evaluateSevenDim(
        {
          mounted: existing.reused,
          observed: existing.activeInRuntime,
          enabled: existing.activeInRuntime,
          approved: false,
          compatible,
          authorized: item.permission_tier === 'read_only' && pulledPlan.envelope.payload.max_permission_tier === 'read_only',
          available: planNotExpired && digestIntact && existing.activeInRuntime && preflightConnectorsReady,
          ...(regState === undefined ? {} : { registryState: regState }),
        },
        specs?.sevenDimOverridesBySlug?.[item.slug],
      )
      const entry: AccessPlanDryRunDiffEntry = {
        slug: item.slug,
        assetKind: item.asset_kind,
        category: mapAssetKindToCategory(item.asset_kind),
        pinnedVersion: item.pinned_version,
        required: item.required || item.dependency_tier === 'all',
        disposition: existing.reused ? 'reused' : 'added',
        existingRef: existing.existingRef,
        preflightSevenDim: evalResult?.vector ?? fallbackVec,
        preflightTuple: evalResult?.tuple ?? [false, false, false, false, false, false, false],
        unmetDimensions: evalResult?.unmetDimensions ?? ['mounted', 'observed', 'enabled', 'approved', 'compatible', 'authorized', 'available'],
      }
      if (existing.reused) reusedComponents.push(entry)
      else addedComponents.push(entry)
    }

    const automationSlugs = [
      ...new Set([
        ...pulledPlan.envelope.payload.sanbao_resource_mapping['自动化'],
        ...(specs?.automations?.map((a) => a.workflowSlug) ?? []),
      ]),
    ]

    recordRedactedAccessPlanAudit(deps.ledgerStore, {
      eventId: `ap-preview-${pulledPlan.plan_code}-${String(currentMs)}`,
      planCode: pulledPlan.plan_code,
      checkpoint: 'INITIATED',
      toolOrAction: 'store.access_plan.pulled',
      artifactSha256: pulledPlan.frozenPlanDigest,
      details: {
        addedCount: addedComponents.length,
        automationCount: automationSlugs.length,
        planCode: pulledPlan.plan_code,
        reusedCount: reusedComponents.length,
      },
      recordedAt: tsIso,
      knownSecrets: deps.knownSecrets?.() ?? [],
    })

    return {
      planCode: pulledPlan.plan_code,
      frozenPlanDigest: pulledPlan.frozenPlanDigest,
      accountId: pulledPlan.account_id,
      expiresAt: pulledPlan.envelope.payload.expires_at,
      reusedComponents,
      addedComponents,
      automationSlugs,
      preflightAllRequiredReady: [...reusedComponents, ...addedComponents]
        .filter((e) => e.required)
        .every((e) => e.preflightSevenDim.compatible && e.preflightSevenDim.authorized),
    }
  }

  async function confirmAndMount(input: {
    readonly planCode: string
    readonly expectedFrozenPlanDigest: string
    readonly pulledPlan: DesktopStoreAccessPlanPullResponse
    readonly retainSafeComponents?: boolean
    readonly enableAutomationsWhenReady?: boolean
    readonly specs?: AccessPlanComponentSupplementalSpecs
    readonly actor?: string
  }): Promise<AccessPlanConfirmOutcome> {
    const currentMs = nowMs()
    const tsIso = new Date(currentMs).toISOString()
    const secrets = deps.knownSecrets?.() ?? []
    const retainSafe = input.retainSafeComponents ?? true

    const livePayloadDigest = computeFrozenPlanDigest(input.pulledPlan.envelope.rawPayload)
    const snapshotCheck = livePayloadDigest === null
      ? { ok: false as const, code: 'PLAN_SNAPSHOT_MISMATCH' as const }
      : verifyFrozenPlanSnapshot({
          expectedPlanCode: input.planCode,
          expectedFrozenPlanDigest: input.expectedFrozenPlanDigest,
          actualPlanCode: input.pulledPlan.plan_code,
          actualFrozenPlanDigest: livePayloadDigest,
        })
    const envelopeCheck = livePayloadDigest === null
      ? { ok: false as const, code: 'PLAN_SNAPSHOT_MISMATCH' as const }
      : verifyFrozenPlanSnapshot({
          expectedPlanCode: input.planCode,
          expectedFrozenPlanDigest: input.pulledPlan.frozenPlanDigest,
          actualPlanCode: input.pulledPlan.envelope.payload.plan_code,
          actualFrozenPlanDigest: livePayloadDigest,
        })

    if (livePayloadDigest === null || !snapshotCheck.ok || !envelopeCheck.ok) {
      recordRedactedAccessPlanAudit(deps.ledgerStore, {
        eventId: `ap-mismatch-${input.planCode}-${String(currentMs)}`,
        planCode: input.planCode,
        checkpoint: 'TERMINAL',
        ...(input.actor === undefined ? {} : { actor: input.actor }),
        toolOrAction: 'store.access_plan.snapshot_mismatch',
        artifactSha256: input.expectedFrozenPlanDigest,
        details: { code: 'PLAN_SNAPSHOT_MISMATCH', planCode: input.planCode },
        recordedAt: tsIso,
        knownSecrets: secrets,
      })
      return {
        ok: false,
        code: 'PLAN_SNAPSHOT_MISMATCH',
        message: 'Frozen AccessPlan digest or plan_code changed between preview and confirmation.',
      }
    }

    const planNotExpired = Date.parse(input.pulledPlan.envelope.payload.expires_at) > currentMs
      && input.pulledPlan.plan_state !== 'superseded'
    if (!planNotExpired) {
      return {
        ok: false,
        code: 'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED',
        message: 'AccessPlan has expired or been superseded.',
      }
    }

    recordRedactedAccessPlanAudit(deps.ledgerStore, {
      eventId: `ap-confirm-${input.planCode}-${String(currentMs)}`,
      planCode: input.planCode,
      checkpoint: 'APPROVED',
      ...(input.actor === undefined ? {} : { actor: input.actor }),
      toolOrAction: 'store.access_plan.confirmed',
      artifactSha256: livePayloadDigest,
      details: {
        enableAutomationsWhenReady: input.enableAutomationsWhenReady === true,
        itemCount: input.pulledPlan.envelope.payload.items.length,
        planCode: input.planCode,
        retainSafeComponents: retainSafe,
      },
      recordedAt: tsIso,
      knownSecrets: secrets,
    })

    const sortedItems = [...input.pulledPlan.envelope.payload.items].sort(
      (a, b) => TOPOLOGICAL_ASSET_ORDER[a.asset_kind] - TOPOLOGICAL_ASSET_ORDER[b.asset_kind],
    )

    const mountedOutcomesBySlug = new Map<string, AccessPlanMountedItemOutcome>()
    const knowledgeBaseIdBySlug = new Map<string, string>()
    const mountedExpertIdsBySlug = new Map<string, string>()
    const playbookRefByWorkflowSlug = new Map<string, string>()
    const itemOwnershipReceipts: AccessPlanItemOwnershipReceipt[] = []
    const preRegisteredConnectorReceipts: AccessPlanConnectorOwnershipReceipt[] = []
    const planItemSlugs = new Set(sortedItems.map((it) => it.slug))

    if (deps.connectorRegistry !== undefined) {
      const preRegConnectors = new Set<string>()
      for (const item of sortedItems) {
        for (const connSlug of item.required_connectors) {
          const trimmed = connSlug.trim()
          if (trimmed !== '' && !planItemSlugs.has(trimmed) && !preRegConnectors.has(trimmed)) {
            preRegConnectors.add(trimmed)
            const preReg = ensurePendingConnectorPreRegistered(
              deps,
              trimmed,
              item.pinned_version,
              input.specs?.connectors?.[trimmed],
            )
            if (preReg.ok && preReg.ownershipReceipt !== undefined) {
              preRegisteredConnectorReceipts.push(preReg.ownershipReceipt)
            }
          }
        }
      }
    }

    for (const item of sortedItems) {
      const category = mapAssetKindToCategory(item.asset_kind)
      const required = item.required || item.dependency_tier === 'all'
      const compatible = isAccessPlanItemCompatible(item)
      const baseAuthorized = item.permission_tier === 'read_only'
        && input.pulledPlan.envelope.payload.max_permission_tier === 'read_only'

      const exec = await mountSingleAccessPlanItem(deps, {
        planCode: input.planCode,
        item,
        compatible,
        baseAuthorized,
        ...(input.specs === undefined ? {} : { specs: input.specs }),
        knowledgeBaseIdBySlug,
        mountedExpertIdsBySlug,
        planItems: input.pulledPlan.envelope.payload.items,
        nowIso: tsIso,
      })

      if (exec.mountedKnowledgeBaseId !== undefined) knowledgeBaseIdBySlug.set(item.slug, exec.mountedKnowledgeBaseId)
      if (exec.mountedExpertId !== undefined) mountedExpertIdsBySlug.set(item.slug, exec.mountedExpertId)
      if (exec.mountedPlaybookRef !== undefined) playbookRefByWorkflowSlug.set(item.slug, exec.mountedPlaybookRef)
      if (exec.ownershipReceipt !== undefined && exec.ownershipReceipt !== null) {
        itemOwnershipReceipts.push(exec.ownershipReceipt)
      }

      const requiredConnectorsReady = item.required_connectors.every((connSlug) => {
        const mountedConn = mountedOutcomesBySlug.get(connSlug)
        if (mountedConn !== undefined) return mountedConn.state === 'succeeded' && mountedConn.sevenDimPassed
        return isConnectorAuthorizedAndActive(
          deps.connectorRegistry,
          connSlug,
          input.specs?.connectors?.[connSlug],
        )
      })

      const regState = input.specs?.capabilityStatesBySlug?.[item.slug]
      const sevenDimEval = evaluateSevenDim(
        {
          mounted: exec.physicalMounted,
          observed: exec.runtimeObserved,
          enabled: exec.runtimeEnabled,
          approved: true,
          compatible,
          authorized: exec.authorized,
          available: planNotExpired && exec.physicalMounted && exec.runtimeObserved && requiredConnectorsReady,
          ...(regState === undefined ? {} : { registryState: regState }),
        },
        input.specs?.sevenDimOverridesBySlug?.[item.slug],
      )
      if (sevenDimEval === null) {
        return {
          ok: false,
          code: 'CAPABILITY_GATE_CONFLATION',
          message: `7-dimension gate rejected conflated or malformed vector for ${item.slug}.`,
        }
      }

      let normalizedState = normalizeAccessReceiptItemState(exec.rawState)
      let reasonCode = exec.reasonCode
      let message = exec.message
      if (normalizedState === 'succeeded' && !sevenDimEval.allPassed) {
        normalizedState = sevenDimEval.vector.mounted ? 'pending' : 'failed'
        reasonCode = reasonCode || `gate7d-unmet:${sevenDimEval.unmetDimensions.join(',')}`
        message = `7-dim gate unmet (${sevenDimEval.unmetDimensions.join(', ')}).`
      }

      mountedOutcomesBySlug.set(item.slug, {
        slug: item.slug,
        assetKind: item.asset_kind,
        category,
        required,
        disposition: exec.disposition,
        state: normalizedState,
        retainedSafe: normalizedState === 'succeeded',
        localRef: exec.localRef,
        reasonCode: reasonCode.slice(0, 80),
        message: message.slice(0, 300),
        sevenDim: sevenDimEval.vector,
        sevenDimTuple: sevenDimEval.tuple,
        sevenDimPassed: sevenDimEval.allPassed,
        unmetDimensions: sevenDimEval.unmetDimensions,
        ownershipReceipt: exec.ownershipReceipt ?? null,
      })
    }

    let itemOutcomes: AccessPlanMountedItemOutcome[] = input.pulledPlan.envelope.payload.items.map(
      (it) => mountedOutcomesBySlug.get(it.slug)!,
    )

    const anyRequiredUnready = itemOutcomes.some((it) => it.required && (it.state !== 'succeeded' || !it.sevenDimPassed))
    const anyItemUnready = itemOutcomes.some((it) => it.state !== 'succeeded' || !it.sevenDimPassed)

    let rollbackResult: AccessPlanOwnershipRollbackResult | null = null
    if (!retainSafe && anyItemUnready) {
      rollbackResult = rollbackAccessPlanOwnership(
        {
          paths: deps.paths,
          playbookStore: deps.playbookStore,
          ...(deps.connectorRegistry === undefined ? {} : { connectorRegistry: deps.connectorRegistry }),
        },
        itemOwnershipReceipts,
        preRegisteredConnectorReceipts,
      )
      itemOutcomes = itemOutcomes.map((it) => ({ ...it, retainedSafe: false }))
    }

    const retainedSafeAny = retainSafe && itemOutcomes.some((it) => it.retainedSafe)
    const succeededCount = itemOutcomes.filter((it) => it.state === 'succeeded' && it.sevenDimPassed).length
    const allFailed = itemOutcomes.length > 0 && itemOutcomes.every((it) => it.state === 'failed')
    const anyPending = itemOutcomes.some((it) => it.state === 'pending')
    const allReady = itemOutcomes.length > 0 && !anyRequiredUnready && !anyItemUnready
    const overallState: AccessReceiptOverallState = allReady
      ? 'succeeded'
      : succeededCount > 0
        ? 'partial_blocked'
        : allFailed
          ? 'failed'
          : anyPending
            ? 'pending'
            : 'failed'

    const declaredAutomationSpecs: AccessPlanAutomationBundleInput[] = [...(input.specs?.automations ?? [])]
    for (const autoWfSlug of input.pulledPlan.envelope.payload.sanbao_resource_mapping['自动化']) {
      if (!declaredAutomationSpecs.some((a) => a.workflowSlug === autoWfSlug)) {
        declaredAutomationSpecs.push({
          workflowSlug: autoWfSlug,
          name: `Store Plan · ${autoWfSlug}`,
          requestedEnabled: true,
        })
      }
    }

    const lockedByPartialBlock = overallState !== 'succeeded'
    const existingLedger = deps.automationStore.read()
    const mountedAutomations: {
      readonly definitionId: string
      readonly workflowSlug: string
      readonly playbookRef: string | null
      readonly enabled: boolean
      readonly lockedByPartialBlock: boolean
    }[] = []
    const automationFailedReasonCodes: string[] = []

    for (const autoSpec of declaredAutomationSpecs) {
      // Never write disabled "junk" definitions when the plan did not reach `succeeded`.
      if (overallState !== 'succeeded') {
        automationFailedReasonCodes.push('automation-plan-not-succeeded')
        continue
      }
      if (autoSpec.schedule === undefined) {
        automationFailedReasonCodes.push('automation-schedule-missing')
        continue
      }
      const targetPlaybookRef = playbookRefByWorkflowSlug.get(autoSpec.workflowSlug) ?? null
      if (targetPlaybookRef === null) {
        automationFailedReasonCodes.push('automation-playbook-unavailable')
        continue
      }
      const autoName = (autoSpec.name ?? `Store Plan · ${autoSpec.workflowSlug}`).slice(0, 200)
      const existingDef = existingLedger?.definitions.find(
        (d) => d.playbookRef === targetPlaybookRef || d.name === autoName,
      )
      const allowEnable = !lockedByPartialBlock
        && input.enableAutomationsWhenReady === true
        && autoSpec.requestedEnabled === true
      const savedAuto = deps.automationStore.writeRequest({
        operation: 'save',
        definition: {
          ...(existingDef === undefined ? {} : { definitionId: existingDef.definitionId }),
          name: autoName,
          schedule: autoSpec.schedule,
          playbookRef: targetPlaybookRef,
          enabled: allowEnable,
        },
      })
      if (savedAuto.state === 'saved') {
        mountedAutomations.push({
          definitionId: savedAuto.definition.definitionId,
          workflowSlug: autoSpec.workflowSlug,
          playbookRef: savedAuto.definition.playbookRef,
          enabled: savedAuto.definition.enabled,
          lockedByPartialBlock,
        })
      } else {
        automationFailedReasonCodes.push(savedAuto.state === 'refused' ? savedAuto.code : 'automation-store-unavailable')
      }
    }

    const wireItems: AccessReceiptItemReportWire[] = itemOutcomes.map((it) => ({
      slug: it.slug,
      asset_kind: it.assetKind,
      required: it.required,
      state: it.state,
      retained_safe: retainSafe ? it.retainedSafe : false,
      reason_code: it.reasonCode,
      message: it.message,
    }))
    const idempotencyKey = buildAccessReceiptIdempotencyKey({
      planCode: input.planCode,
      planSha256: livePayloadDigest,
      accountId: input.pulledPlan.account_id,
      retainSafeComponents: retainSafe,
      items: wireItems,
    })
    const receiptRequest: AccessReceiptReportRequestWire = {
      idempotency_key: idempotencyKey,
      host_instance_id: deps.hostInstanceId,
      host_version: deps.hostVersion,
      plan_sha256: livePayloadDigest,
      retain_safe_components: retainSafe,
      retained_safe_components: retainedSafeAny,
      reported_at: tsIso,
      items: wireItems,
    }

    const blockedAutomationIds = lockedByPartialBlock ? mountedAutomations.map((a) => a.definitionId) : []
    const blockedPlaybookRefs = lockedByPartialBlock ? [...playbookRefByWorkflowSlug.values()] : []
    const blockedWorkflowSlugs = lockedByPartialBlock
      ? input.pulledPlan.envelope.payload.items.filter((i) => i.asset_kind === 'workflow').map((i) => i.slug)
      : []

    const queueEntry = await deps.receiptQueue.enqueueAndReport({
      planCode: input.planCode,
      accountId: input.pulledPlan.account_id,
      overallState,
      receiptRequest,
      blockedAutomationIds,
      blockedPlaybookRefs,
      blockedWorkflowSlugs,
    })

    recordRedactedAccessPlanAudit(deps.ledgerStore, {
      eventId: `ap-mount-${input.planCode}-${String(nowMs())}`,
      planCode: input.planCode,
      checkpoint: overallState === 'succeeded' ? 'TERMINAL' : 'ASYNC_HANDOFF',
      ...(input.actor === undefined ? {} : { actor: input.actor }),
      toolOrAction: 'store.access_plan.mounted',
      artifactSha256: livePayloadDigest,
      details: {
        automationSkippedReasonCodes: automationFailedReasonCodes,
        automationsLocked: lockedByPartialBlock,
        idempotencyKey,
        itemStates: itemOutcomes.map((i) => ({
          disposition: i.disposition,
          sevenDimPassed: i.sevenDimPassed,
          slug: i.slug,
          state: i.state,
        })),
        overallState,
        planCode: input.planCode,
        receiptSyncState: queueEntry.syncState,
        retainedSafeComponents: retainedSafeAny,
        rolledBack: rollbackResult !== null,
        rollback: rollbackResult === null
          ? null
          : {
              errors: [...rollbackResult.errors],
              removedConnectors: [...rollbackResult.removedConnectors],
              removedExtensions: [...rollbackResult.removedExtensions],
              removedKnowledgeBases: [...rollbackResult.removedKnowledgeBases],
              removedPlaybooks: [...rollbackResult.removedPlaybooks],
              removedSagepacks: [...rollbackResult.removedSagepacks],
              removedSkills: [...rollbackResult.removedSkills],
              restoredCustomExperts: [...rollbackResult.restoredCustomExperts],
              restoredKbBindings: [...rollbackResult.restoredKbBindings],
              restoredSeatBindings: [...rollbackResult.restoredSeatBindings],
            },
      },
      recordedAt: new Date(nowMs()).toISOString(),
      knownSecrets: secrets,
    })

    return {
      ok: true,
      summary: {
        planCode: input.planCode,
        frozenPlanDigest: livePayloadDigest,
        overallState,
        retainSafeComponents: retainSafe,
        retainedSafeComponents: retainedSafeAny,
        items: itemOutcomes,
        rollback: rollbackResult,
        automations: mountedAutomations,
        receiptQueueEntry: queueEntry,
      },
    }
  }

  return { previewDiff, confirmAndMount }
}

export function isAccessPlanMountSummary(value: unknown): value is AccessPlanMountSummary {
  return isRecord(value) && typeof value.planCode === 'string' && Array.isArray(value.items)
}
