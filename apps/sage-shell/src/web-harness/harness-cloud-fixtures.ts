import type {
  StoreAccessPlanConfirmRead,
  StoreAccessPlanPendingRead,
  StoreAccessPlanPreviewRead,
  StoreAccessPlanReceiptsRead,
} from '../domain/access-plan-contracts.js'

const ISSUED_AT = '2026-12-19T00:00:00.000Z'
const EXPIRES_AT = '2026-12-26T00:00:00.000Z'
const FROZEN_DIGEST = '4c8e1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7'

export function createDemoAccessPlanPending(planCode: string): StoreAccessPlanPendingRead {
  return {
    state: 'read',
    pending: {
      planCode,
      receivedAt: ISSUED_AT,
      source: 'open-url',
    },
  }
}

export function createDemoAccessPlanPreview(planCode: string): StoreAccessPlanPreviewRead {
  return {
    state: 'read',
    planId: 'plan-demo-20261219',
    planCode,
    planKind: 'initial',
    accountId: 'acct-demo-01',
    accountLabel: '个人经营账户 · 示例站点',
    issuedAt: ISSUED_AT,
    expiresAt: EXPIRES_AT,
    frozenPlanDigest: FROZEN_DIGEST,
    payloadSha256: FROZEN_DIGEST,
    maxPermissionTier: 'read_only',
    reusedComponents: [
      {
        slug: 'listing-compliance-baseline',
        assetKind: 'skill',
        category: 'knowledge',
        bucketLabel: '知识中心',
        pinnedVersion: '1.0.0',
        required: true,
        disposition: 'reused',
        existingRef: 'kb:eu-compliance',
        requiredConnectors: [],
        preflightSevenDim: {
          mounted: true,
          observed: true,
          enabled: true,
          approved: true,
          compatible: true,
          authorized: true,
          available: true,
        },
        unmetDimensions: [],
      },
    ],
    addedComponents: [
      {
        slug: 'new-product-launch-flow',
        assetKind: 'workflow',
        category: 'workflow',
        bucketLabel: '工作流',
        pinnedVersion: '2.1.0',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: [],
        preflightSevenDim: {
          mounted: false,
          observed: true,
          enabled: true,
          approved: true,
          compatible: true,
          authorized: true,
          available: true,
        },
        unmetDimensions: ['mounted'],
      },
      {
        slug: 'amazon-ads-connector-ro',
        assetKind: 'tool_service',
        category: 'extension',
        bucketLabel: '扩展',
        pinnedVersion: '1.4.0',
        required: true,
        disposition: 'added',
        existingRef: null,
        requiredConnectors: ['amazon-ads'],
        preflightSevenDim: {
          mounted: false,
          observed: false,
          enabled: false,
          approved: true,
          compatible: true,
          authorized: false,
          available: false,
        },
        unmetDimensions: ['mounted', 'observed', 'enabled', 'authorized', 'available'],
      },
    ],
    automationSlugs: ['weekly-restock-check'],
    permissionSummary: {
      maxPermissionTier: 'read_only',
      requestedConnectors: ['amazon-ads'],
      scopeNotes: ['全部挂载能力锁定只读上限', '部分连接器授权待完成后激活'],
    },
    quotaSummary: {
      reservedCredits: 180,
      addedCount: 2,
      reusedCount: 1,
      requiredCount: 3,
    },
    preflightAllRequiredReady: false,
  }
}

export function createDemoAccessPlanConfirm(planCode: string, retainSafeComponents: boolean): StoreAccessPlanConfirmRead {
  return {
    state: 'mounted',
    planCode,
    frozenPlanDigest: FROZEN_DIGEST,
    overallState: 'partial_blocked',
    retainSafeComponents,
    retainedSafeComponents: retainSafeComponents,
    items: [
      {
        slug: 'listing-compliance-baseline',
        assetKind: 'skill',
        category: 'knowledge',
        bucketLabel: '知识中心',
        required: true,
        disposition: 'reused',
        state: 'succeeded',
        retainedSafe: true,
        reasonCode: 'reused_verified',
        message: '已复用现有只读知识库并完成校验',
        sevenDim: { mounted: true, observed: true, enabled: true, approved: true, compatible: true, authorized: true, available: true },
        sevenDimPassed: true,
        unmetDimensions: [],
      },
      {
        slug: 'new-product-launch-flow',
        assetKind: 'workflow',
        category: 'workflow',
        bucketLabel: '工作流',
        required: true,
        disposition: 'added',
        state: 'pending',
        retainedSafe: true,
        reasonCode: 'pending_restart_or_auth',
        message: '已写入本地目录，待激活后生效',
        sevenDim: { mounted: true, observed: false, enabled: true, approved: true, compatible: true, authorized: true, available: false },
        sevenDimPassed: false,
        unmetDimensions: ['observed', 'available'],
      },
      {
        slug: 'amazon-ads-connector-ro',
        assetKind: 'tool_service',
        category: 'extension',
        bucketLabel: '扩展',
        required: true,
        disposition: 'added',
        state: 'failed',
        retainedSafe: false,
        reasonCode: 'connector_auth_required',
        message: '缺少广告连接器只读凭据授权',
        sevenDim: { mounted: false, observed: false, enabled: false, approved: true, compatible: true, authorized: false, available: false },
        sevenDimPassed: false,
        unmetDimensions: ['mounted', 'observed', 'enabled', 'authorized', 'available'],
      },
      {
        slug: 'weekly-restock-check',
        assetKind: 'workbench',
        category: 'automation',
        bucketLabel: '自动化',
        required: false,
        disposition: 'added',
        state: 'unknown',
        retainedSafe: retainSafeComponents,
        reasonCode: 'locked_by_partial_block',
        message: '因必选组件未全绿，自动化保持锁定禁跑',
        sevenDim: { mounted: true, observed: false, enabled: false, approved: false, compatible: true, authorized: true, available: false },
        sevenDimPassed: false,
        unmetDimensions: ['observed', 'enabled', 'approved', 'available'],
      },
    ],
    automations: [
      {
        definitionId: 'auto-restock-01',
        workflowSlug: 'weekly-restock-check',
        enabled: false,
        lockedByPartialBlock: true,
      },
    ],
    receiptSync: {
      planCode,
      overallState: 'partial_blocked',
      syncState: 'synced',
      attemptCount: 1,
      lastErrorCode: null,
      remoteReceiptId: 'rcpt-demo-20261219',
      updatedAt: ISSUED_AT,
    },
  }
}

export function createDemoAccessPlanReceipts(planCode: string): StoreAccessPlanReceiptsRead {
  return {
    state: 'read',
    entries: [
      {
        planCode,
        overallState: 'partial_blocked',
        syncState: 'synced',
        attemptCount: 1,
        lastErrorCode: null,
        remoteReceiptId: 'rcpt-demo-20261219',
        updatedAt: ISSUED_AT,
      },
    ],
  }
}
