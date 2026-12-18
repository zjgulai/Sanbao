/**
 * AP-T03 (ADR-0687 D2/D3/D4): Main-process `/.sage/cloud-commerce` session handlers for
 * Store V2 `AccessPlan` pending trigger consumption, Dry-Run preview diff, TOCTOU-guarded
 * confirmation mount, `AccessReceipt` retry-queue flush, and primary-window DOM wake dispatch.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import type {
  AccessPlanAssetKind,
  AccessPlanSanbaoBucketLabel,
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
import type { ConnectorRegistry } from '../extensions/connector-registry.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import type { DeepLinkWindowHost } from '../session/session-ux-wiring.js'
import type { StoreDeepLinkIntake } from '../shell/store-deeplink-intake.js'
import {
  createAccessPlanCoordinator,
  type AccessPlanComponentSupplementalSpecs,
  type AccessPlanDryRunDiffEntry,
  type AccessPlanMountedItemOutcome,
} from './access-plan-coordinator.js'
import type { AccessPlanItemMounterContext } from './access-plan-item-mounters.js'
import {
  createAccessPlanReceiptQueue,
  type AccessPlanReceiptQueue,
  type AccessPlanReceiptQueueEntry,
} from './access-plan-receipt-queue.js'
import { verifyFrozenPlanSnapshot } from './desktop-store-access-plan.js'
import type { DesktopStoreClient } from './desktop-store-client.js'

const MAX_CACHED_PLANS = 16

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

function readDefaultActiveGenerationPlugins(paths: SagePaths): Readonly<Record<string, string>> {
  try {
    if (!existsSync(paths.activeProfileFile)) return {}
    const generation = readFileSync(paths.activeProfileFile, 'utf8').trim()
    if (generation === '' || !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(generation)) return {}
    const pkgFile = join(paths.profilesDir, generation, 'package.json')
    if (!existsSync(pkgFile)) return {}
    const parsed: unknown = JSON.parse(readFileSync(pkgFile, 'utf8'))
    if (!isRecord(parsed) || !isRecord(parsed.dependencies)) return {}
    const out: Record<string, string> = {}
    for (const [name, version] of Object.entries(parsed.dependencies)) {
      if (typeof version === 'string') out[name] = version
    }
    return out
  } catch {
    return {}
  }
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
  const accountLabel = typeof scope.account_label === 'string' && scope.account_label.trim() !== ''
    ? scope.account_label.trim()
    : typeof scope.account_name === 'string' && scope.account_name.trim() !== ''
      ? scope.account_name.trim()
      : payload.account_id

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
): StoreAccessPlanPreviewComponentDTO {
  return {
    slug: entry.slug,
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

function toMountedItemDTO(item: AccessPlanMountedItemOutcome): StoreAccessPlanMountedItemDTO {
  return {
    slug: item.slug,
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

export interface AccessPlanSessionHandlersDeps {
  readonly paths: SagePaths
  readonly hostVersion: string
  readonly hostInstanceId?: string
  readonly playbookStore: PlaybookStore
  readonly automationStore: AutomationStore
  readonly deepLinkIntake?: Pick<StoreDeepLinkIntake, 'consumePendingTrigger'>
  readonly receiptQueue?: AccessPlanReceiptQueue
  readonly connectorRegistry?: Pick<ConnectorRegistry, 'getAllRecords' | 'importMcpServersJson'>
  readonly activeGenerationPlugins?: () => Readonly<Record<string, string>>
  readonly mountExtensionPackage?: AccessPlanItemMounterContext['mountExtensionPackage']
  readonly mountConnector?: AccessPlanItemMounterContext['mountConnector']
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

  const coordinator = createAccessPlanCoordinator({
    paths: deps.paths,
    hostInstanceId: deps.hostInstanceId ?? deriveStableHostInstanceId(deps.paths.root),
    hostVersion: deps.hostVersion,
    playbookStore: deps.playbookStore,
    automationStore: deps.automationStore,
    receiptQueue,
    ...(deps.connectorRegistry === undefined ? {} : { connectorRegistry: deps.connectorRegistry }),
    activeGenerationPlugins: deps.activeGenerationPlugins ?? (() => readDefaultActiveGenerationPlugins(deps.paths)),
    ...(deps.mountExtensionPackage === undefined ? {} : { mountExtensionPackage: deps.mountExtensionPackage }),
    ...(deps.mountConnector === undefined ? {} : { mountConnector: deps.mountConnector }),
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
          toPreviewComponentDTO(entry, requiredConnectorsBySlug),
        ),
        addedComponents: diff.addedComponents.map((entry) =>
          toPreviewComponentDTO(entry, requiredConnectorsBySlug),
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

      const supplemental = deps.supplementalSpecsForPlan?.(pulled)
      const previousClient = activeStoreClient
      activeStoreClient = storeClient
      let mounted
      try {
        mounted = await coordinator.confirmAndMount({
          planCode: input.code,
          expectedFrozenPlanDigest: input.frozenPlanDigest,
          pulledPlan: pulled,
          retainSafeComponents: input.retainSafeComponents,
          ...(supplemental === undefined ? {} : { specs: supplemental }),
        })
      } finally {
        activeStoreClient = previousClient
      }
      if (!mounted.ok) {
        return { state: 'refused', code: mounted.code }
      }

      const latestEntry = receiptQueue.listEntries().find((item) => item.planCode === input.code)
        ?? mounted.summary.receiptQueueEntry

      return {
        state: 'mounted',
        planCode: mounted.summary.planCode,
        frozenPlanDigest: mounted.summary.frozenPlanDigest,
        overallState: mounted.summary.overallState,
        retainSafeComponents: mounted.summary.retainSafeComponents,
        retainedSafeComponents: mounted.summary.retainedSafeComponents,
        items: mounted.summary.items.map(toMountedItemDTO),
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
