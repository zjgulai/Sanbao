import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type M3ScenarioId =
  | 'ds1-a2-account-switcher'
  | 'ds1-a3-first-account-modal'
  | 'ds1-a4-switch-confirm-modal'
  | 'ds1-a5a-fallback-personal'
  | 'ds1-a5b-account-unavailable'
  | 'ds1-a5c-no-billing-account'
  | 'ds1-a6a-member-cap-reached'
  | 'ds1-a6b-member-org-low'
  | 'ds1-a6c-admin-org-low'
  | 'ds1-b1a-store-unreachable'
  | 'ds1-b1b-store-offline-readonly'
  | 'ds1-b2a-workflows-refresh-failed'
  | 'ds1-b2b-workflows-read-failed'
  | 'ds1-b3a-auth-link-error'
  | 'ds1-b3b-store-access-denied'
  | 'ds1-b4-store-slow-timeout'
  | 'ds1-b5-billing-sync-offline'

export const M3_SCENARIO_IDS: readonly M3ScenarioId[] = [
  'ds1-a2-account-switcher',
  'ds1-a3-first-account-modal',
  'ds1-a4-switch-confirm-modal',
  'ds1-a5a-fallback-personal',
  'ds1-a5b-account-unavailable',
  'ds1-a5c-no-billing-account',
  'ds1-a6a-member-cap-reached',
  'ds1-a6b-member-org-low',
  'ds1-a6c-admin-org-low',
  'ds1-b1a-store-unreachable',
  'ds1-b1b-store-offline-readonly',
  'ds1-b2a-workflows-refresh-failed',
  'ds1-b2b-workflows-read-failed',
  'ds1-b3a-auth-link-error',
  'ds1-b3b-store-access-denied',
  'ds1-b4-store-slow-timeout',
  'ds1-b5-billing-sync-offline',
]

export const M3_SCENARIO_DEFAULT_PAGE: Readonly<Record<M3ScenarioId, Page>> = {
  'ds1-a2-account-switcher': '用量与账单',
  'ds1-a3-first-account-modal': '新任务',
  'ds1-a4-switch-confirm-modal': '用量与账单',
  'ds1-a5a-fallback-personal': '工作流',
  'ds1-a5b-account-unavailable': '用量与账单',
  'ds1-a5c-no-billing-account': '用量与账单',
  'ds1-a6a-member-cap-reached': '新任务',
  'ds1-a6b-member-org-low': '新任务',
  'ds1-a6c-admin-org-low': '新任务',
  'ds1-b1a-store-unreachable': '扩展',
  'ds1-b1b-store-offline-readonly': '扩展',
  'ds1-b2a-workflows-refresh-failed': '工作流',
  'ds1-b2b-workflows-read-failed': '工作流',
  'ds1-b3a-auth-link-error': '用量与账单',
  'ds1-b3b-store-access-denied': '工作流',
  'ds1-b4-store-slow-timeout': '工作流',
  'ds1-b5-billing-sync-offline': '用量与账单',
}

export const M3_SCENARIO_META: ReadonlyArray<{
  readonly id: M3ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: 'ds1-a2-account-switcher', label: '34 · DS1-A2 计费账户选择器展开', defaultPage: '用量与账单', summary: '设置双栏下 10px 圆角多账户选择下拉与实色禁用行' },
  { id: 'ds1-a3-first-account-modal', label: '35 · DS1-A3 首次计费账户引导', defaultPage: '新任务', summary: '560px 14px 圆角首次默认账户选择模态框' },
  { id: 'ds1-a4-switch-confirm-modal', label: '36 · DS1-A4 切换计费账户确认', defaultPage: '用量与账单', summary: '480px 14px 圆角切换前后对比确认框' },
  { id: 'ds1-a5a-fallback-personal', label: '37 · DS1-A5a 账户失效回退个人', defaultPage: '工作流', summary: '企业授权失效自动回退个人横幅与登记需求按钮' },
  { id: 'ds1-a5b-account-unavailable', label: '38 · DS1-A5b 计费账户不可用', defaultPage: '用量与账单', summary: '企业冻结/未选态 StatePanel 与切回个人' },
  { id: 'ds1-a5c-no-billing-account', label: '39 · DS1-A5c 无可用计费账户', defaultPage: '用量与账单', summary: '零可用计费主体引导前往官网开通' },
  { id: 'ds1-a6a-member-cap-reached', label: '40 · DS1-A6a 成员共享上限用完', defaultPage: '新任务', summary: '律衡主责会话三栏 + 成员共享限额用完报价卡' },
  { id: 'ds1-a6b-member-org-low', label: '41 · DS1-A6b 成员遇企业余额不足', defaultPage: '新任务', summary: '律衡主责会话三栏 + 提醒管理员加购或切个人' },
  { id: 'ds1-a6c-admin-org-low', label: '42 · DS1-A6c 管理员余额不足', defaultPage: '新任务', summary: '律衡主责会话三栏 + 直达官网加购 Credits' },
  { id: 'ds1-b1a-store-unreachable', label: '43 · DS1-B1a 能力市场连不上', defaultPage: '扩展', summary: '无缓存整板 StatePanel 与本地扩展入口' },
  { id: 'ds1-b1b-store-offline-readonly', label: '44 · DS1-B1b 能力市场断网只读', defaultPage: '扩展', summary: '保留缓存目录 + 琥珀横幅 + 实色禁用安装按钮' },
  { id: 'ds1-b2a-workflows-refresh-failed', label: '45 · DS1-B2a 工作流刷新失败保留列表', defaultPage: '工作流', summary: '单行刷新失败条且完整保留卡片与登记需求' },
  { id: 'ds1-b2b-workflows-read-failed', label: '46 · DS1-B2b 工作流无法读取整板', defaultPage: '工作流', summary: '诚实 StatePanel，不伪装成空列表' },
  { id: 'ds1-b3a-auth-link-error', label: '47 · DS1-B3a 登录与账户关联异常', defaultPage: '用量与账单', summary: '云端登录过期与重新登录引导' },
  { id: 'ds1-b3b-store-access-denied', label: '48 · DS1-B3b Store 权限与环境异常', defaultPage: '工作流', summary: '未开通内测资格与本机能力可用说明' },
  { id: 'ds1-b4-store-slow-timeout', label: '49 · DS1-B4 Store 慢连接与超时取消', defaultPage: '工作流', summary: '静态骨架 + 12s 慢连接提示卡与真实 AbortController 取消' },
  { id: 'ds1-b5-billing-sync-offline', label: '50 · DS1-B5 余额同步失败与离线禁写', defaultPage: '用量与账单', summary: '显示 — 禁伪 0 + 离线禁写实色按钮' },
]

export const M3_STREAM_FRAMES: Readonly<Record<M3ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  M3_SCENARIO_IDS.map((id) => [id, [{ text: `已加载剧本 ${id}。` }]]),
) as unknown as Record<M3ScenarioId, readonly Record<string, unknown>[]>

const AT_1 = '2026-12-20T06:00:00.000Z'
const AT_2 = '2026-12-20T06:00:04.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

const BASE_ACCOUNTS = [
  {
    accountId: '11111111-1111-4111-8111-000000000001',
    kind: 'personal',
    displayName: '李琳 · 个人',
    planLabel: 'Pro+ 个人主力版',
    role: 'owner',
    availableCredits: 4820,
    cycleQuotaCredits: 6000,
    status: 'active',
  },
  {
    accountId: '22222222-2222-4222-8222-000000000002',
    kind: 'enterprise',
    displayName: '众妙之门 · 企业',
    planLabel: 'Teams 企业版',
    role: 'member',
    availableCredits: 6820,
    cycleQuotaCredits: 10000,
    status: 'active',
  },
  {
    accountId: '33333333-3333-4333-8333-000000000003',
    kind: 'enterprise',
    displayName: '华东分部 · 企业',
    planLabel: 'Teams 企业版',
    role: 'member',
    availableCredits: 0,
    status: 'disabled',
    disabledReason: '席位已停用，请联系企业管理员重新分配',
  },
] as const

const BASE_QUOTE_SESSION = {
  execution: 'idle' as const,
  lastTurnEnd: 'completed',
  streamBroken: false,
  transcript: [
    { role: 'user' as const, text: '帮我审核这 5 张吸奶器主图和场景图，看看能不能上 Amazon 北美站。', source: 'history' as const, at: AT_1, attachments: [], messageRef: 'req-ds1-u1' },
    { role: 'assistant' as const, text: '律衡已读取 5 张图片规格，当前等待确认本次工业级内容审核工作流报价。', source: 'history' as const, at: AT_2, attachments: [] },
  ],
  turns: [],
  toolResults: { state: 'read' as const, results: [] },
  sessionApprovals: EMPTY_APPROVALS,
  suggestions: ['切换为个人计费账户继续审核'],
  agentPreset: 'AGT-008',
}

export function buildM3ScenarioWireState(scenarioId: M3ScenarioId): HarnessScenarioWireOverrides {
  const base: HarnessScenarioWireOverrides = {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: [],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: [],
  }

  switch (scenarioId) {
    case 'ds1-a2-account-switcher':
      return {
        ...base,
        billingAccounts: {
          accounts: BASE_ACCOUNTS,
          activeBillingAccountId: BASE_ACCOUNTS[1].accountId,
          initialAccountConfirmed: true,
          initialModal: 'switcher',
          lastSyncedAt: AT_2,
        },
      }
    case 'ds1-a3-first-account-modal':
      return {
        ...base,
        billingAccounts: {
          accounts: BASE_ACCOUNTS.slice(0, 2),
          activeBillingAccountId: BASE_ACCOUNTS[0].accountId,
          initialAccountConfirmed: false,
          initialModal: 'first-select',
          lastSyncedAt: AT_2,
        },
      }
    case 'ds1-a4-switch-confirm-modal':
      return {
        ...base,
        billingAccounts: {
          accounts: BASE_ACCOUNTS.slice(0, 2),
          activeBillingAccountId: BASE_ACCOUNTS[0].accountId,
          initialAccountConfirmed: true,
          initialModal: 'switch-confirm',
          pendingSwitchAccountId: BASE_ACCOUNTS[1].accountId,
          lastSyncedAt: AT_2,
        },
      }
    case 'ds1-a5a-fallback-personal':
      return {
        ...base,
        billingAccounts: {
          accounts: [BASE_ACCOUNTS[0], BASE_ACCOUNTS[2]],
          activeBillingAccountId: BASE_ACCOUNTS[2].accountId,
          initialAccountConfirmed: true,
          fallbackNotice: {
            previousAccountName: '华东分部 · 企业',
            fallbackAccountName: '李琳 · 个人（Pro+）',
            reason: '授权已失效',
          },
          lastSyncedAt: AT_2,
        },
      }
    case 'ds1-a5b-account-unavailable':
      return {
        ...base,
        billingAccounts: {
          accounts: [BASE_ACCOUNTS[0], { ...BASE_ACCOUNTS[1], status: 'frozen', disabledReason: '企业账单冻结中' }],
          activeBillingAccountId: BASE_ACCOUNTS[1].accountId,
          initialAccountConfirmed: true,
          accountState: 'unavailable',
          lastSyncedAt: AT_2,
        },
      }
    case 'ds1-a5c-no-billing-account':
      return {
        ...base,
        billingAccounts: {
          accounts: [],
          activeBillingAccountId: null,
          initialAccountConfirmed: true,
          accountState: 'none_available',
        },
      }
    case 'ds1-a6a-member-cap-reached':
      return {
        ...BASE_QUOTE_SESSION,
        billingAccounts: {
          accounts: BASE_ACCOUNTS.slice(0, 2),
          activeBillingAccountId: BASE_ACCOUNTS[1].accountId,
          initialAccountConfirmed: true,
          activeQuoteBlock: {
            reason: 'member_shared_cap_reached',
            workflowTitle: '工业级内容审核 · 5 张',
            requiredCredits: 50,
            availableCredits: 0,
            sharedCapUsed: 500,
            sharedCapTotal: 500,
            leadExpertAlias: '律衡',
            billingAccountName: '众妙之门 · 企业',
            roleLabel: '成员',
            billingSource: '优先席位额度，超出用企业共享额度',
          },
        },
      }
    case 'ds1-a6b-member-org-low':
      return {
        ...BASE_QUOTE_SESSION,
        billingAccounts: {
          accounts: BASE_ACCOUNTS.slice(0, 2),
          activeBillingAccountId: BASE_ACCOUNTS[1].accountId,
          initialAccountConfirmed: true,
          activeQuoteBlock: {
            reason: 'member_enterprise_balance_insufficient',
            workflowTitle: '工业级内容审核 · 5 张',
            requiredCredits: 50,
            availableCredits: 12,
            sharedCapUsed: 120,
            sharedCapTotal: 500,
            leadExpertAlias: '律衡',
            billingAccountName: '众妙之门 · 企业',
            roleLabel: '成员',
            billingSource: '席位 + 企业共享额度（共享上限已用 120 / 500）',
          },
        },
      }
    case 'ds1-a6c-admin-org-low':
      return {
        ...BASE_QUOTE_SESSION,
        billingAccounts: {
          accounts: [BASE_ACCOUNTS[0], { ...BASE_ACCOUNTS[1], role: 'admin', availableCredits: 12 }],
          activeBillingAccountId: BASE_ACCOUNTS[1].accountId,
          initialAccountConfirmed: true,
          activeQuoteBlock: {
            reason: 'admin_enterprise_balance_insufficient',
            workflowTitle: '工业级内容审核 · 5 张',
            requiredCredits: 50,
            availableCredits: 12,
            leadExpertAlias: '律衡',
            billingAccountName: '众妙之门 · 企业',
            roleLabel: '计费管理员（无席位）',
            billingSource: '从企业共享额度扣除',
          },
        },
      }
    case 'ds1-b1a-store-unreachable':
      return { ...base, storeResilience: { mode: 'market_unreachable' } }
    case 'ds1-b1b-store-offline-readonly':
      return { ...base, storeResilience: { mode: 'market_offline_readonly', lastSyncedAt: AT_1 } }
    case 'ds1-b2a-workflows-refresh-failed':
      return { ...base, storeResilience: { mode: 'workflows_refresh_failed', lastSyncedAt: AT_1 } }
    case 'ds1-b2b-workflows-read-failed':
      return { ...base, storeResilience: { mode: 'workflows_read_failed' } }
    case 'ds1-b3a-auth-link-error':
      return {
        ...base,
        billingAccounts: {
          accounts: [],
          activeBillingAccountId: null,
          initialAccountConfirmed: true,
          syncState: 'auth_error',
          syncErrorKind: 'token_expired',
        },
      }
    case 'ds1-b3b-store-access-denied':
      return { ...base, storeResilience: { mode: 'workflows_access_denied', subVariant: 'no_beta' } }
    case 'ds1-b4-store-slow-timeout':
      return { ...base, storeResilience: { mode: 'workflows_slow_loading', subVariant: 'slow_timeout', waitedSeconds: 12 } }
    case 'ds1-b5-billing-sync-offline':
      return {
        ...base,
        usage: { state: 'unavailable', code: 'cloud-unreachable' },
        billingAccounts: {
          accounts: BASE_ACCOUNTS.slice(0, 2),
          activeBillingAccountId: BASE_ACCOUNTS[0].accountId,
          initialAccountConfirmed: true,
          syncState: 'failed',
          syncErrorKind: 'network_failed',
          lastSyncedAt: AT_1,
        },
      }
  }
}
