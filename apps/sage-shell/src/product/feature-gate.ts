/**
 * E2E-01 (ADR-0590): Single source of truth for Bucket B / D feature gates across Sage desktop.
 *
 * Pure declaration and query helpers in `product/` (must never import `product/app/`). Every
 * cloud-pending, deferred, or retired capability surface consumes `FEATURE_GATES` through
 * `FeatureGateNotice` rather than scattering ad-hoc hardcoded placeholders.
 */

export type FeatureGateState = 'wired' | 'cloud-pending' | 'deferred' | 'retired'

export type FeatureGateId =
  | 'auth.oidc-cloud'
  | 'billing.cloud-quota'
  | 'billing.invoices-topup'
  | 'billing.cloud-task-ledger'
  | 'app.auto-updater'
  | 'notifications.email'
  | 'enterprise.admin-panes'
  | 'workspace.member-sharing'
  | 'automation.computer-use'
  | 'i18n.english-pack'

export interface FeatureGateSpec {
  readonly id: FeatureGateId
  readonly state: FeatureGateState
  readonly ownerAdr: string
  readonly title: string
  readonly honestSummary: string
  readonly fallbackGuidance: string
}

export const FEATURE_GATES: Readonly<Record<FeatureGateId, FeatureGateSpec>> = Object.freeze({
  'auth.oidc-cloud': {
    id: 'auth.oidc-cloud',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0541 / ADR-0543',
    title: '云端身份与组织同步',
    honestSummary: '公证发行版已支持远程账号 OIDC 登录；跨设备组织策略与云端工作区同步尚未接入。',
    fallbackGuidance: '登录后可绑定本机数据根使用；未登录或离线时也可在受支持模式下使用本机工作区。',
  },
  'billing.cloud-quota': {
    id: 'billing.cloud-quota',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 (BR-19..22)',
    title: '云端套餐额度与配额',
    honestSummary: '当前版本尚未连接云端商业账户服务，无法读取实时套餐额度。',
    fallbackGuidance: '请在「设置 → 用量与账单」查看本机运行汇总的用量统计与参考估算。',
  },
  'billing.invoices-topup': {
    id: 'billing.invoices-topup',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 (BR-23..25)',
    title: '在线充值与发票管理',
    honestSummary: '当前版本暂未接入云端充值与发票服务。',
    fallbackGuidance: '本机仅保留按参考单价生成的估算台账，非官方扣费账单。',
  },
  'billing.cloud-task-ledger': {
    id: 'billing.cloud-task-ledger',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 / ADR-0586 (NA-01)',
    title: '云端任务消费明细',
    honestSummary: '云端扣费明细服务尚未接入，暂不支持跨设备账单流水。',
    fallbackGuidance: '请在本地用量明细中查看按本机运行记录汇总的消耗统计。',
  },
  'app.auto-updater': {
    id: 'app.auto-updater',
    state: 'wired',
    ownerAdr: 'ADR-0538 / ADR-0539 / ADR-0590 / BC-20',
    title: '应用内自动更新',
    honestSummary: '已接入 macOS 公证发行版 Squirrel.Mac 更新通道（非公证/内测构建自动降级为只读说明）。',
    fallbackGuidance: '公证正式版可在 设置 → 关于 Sage 检查并重启安装更新；开发与内测包请通过新安装包覆盖升级。',
  },
  'notifications.email': {
    id: 'notifications.email',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0590',
    title: '邮件通知投递',
    honestSummary: '邮件外发投递服务尚未接入云端发信通道，暂不可开启。',
    fallbackGuidance: '可开启桌面弹窗通知，或通过企业微信 Webhook 接收提醒。',
  },
  'enterprise.admin-panes': {
    id: 'enterprise.admin-panes',
    state: 'deferred',
    ownerAdr: 'ADR-0542 (Q8)',
    title: '企业组织与配额管理',
    honestSummary: '企业级多部门成员编排与配额管理暂未开放。',
    fallbackGuidance: '本机工作区规则、本地策略对账与诊断导出均可正常使用。',
  },
  'workspace.member-sharing': {
    id: 'workspace.member-sharing',
    state: 'deferred',
    ownerAdr: 'ADR-0542 (Q8) / ADR-0587',
    title: '工作区多人共享',
    honestSummary: '多成员共享工作区与协作者权限暂未开放。',
    fallbackGuidance: '当前每个工作区绑定本机目录，支持独立规则与修改草稿。',
  },
  'automation.computer-use': {
    id: 'automation.computer-use',
    state: 'deferred',
    ownerAdr: 'ADR-0590',
    title: '桌面键鼠自动接管',
    honestSummary: '出于本机安全边界控制，通用桌面键鼠自动接管暂未开放。',
    fallbackGuidance: '自动化支持协作流程、固定指令调度，以及文件监听与 Webhook 触发。',
  },
  'i18n.english-pack': {
    id: 'i18n.english-pack',
    state: 'deferred',
    ownerAdr: 'ADR-0590 / ADR-0693',
    title: '多语言界面包（筹备中）',
    honestSummary: 'English (US) 与 Deutsch 界面语言包筹备中，启用前保持锁定以避免中英混排。',
    fallbackGuidance: '当前完整支持简体中文；多语言包补齐后将解除锁定。',
  },
})

export const FEATURE_GATE_IDS: readonly FeatureGateId[] = Object.freeze(
  Object.keys(FEATURE_GATES) as FeatureGateId[],
)

/** Look up the authoritative gate specification for a FeatureGate identifier. */
export function getFeatureGate(id: FeatureGateId): FeatureGateSpec {
  return FEATURE_GATES[id]
}

/** True only when the gated capability is wired end-to-end. */
export function isFeatureWired(id: FeatureGateId): boolean {
  return FEATURE_GATES[id].state === 'wired'
}

/** List all declared gates matching a given delivery state in declaration order. */
export function listFeatureGatesByState(state: FeatureGateState): readonly FeatureGateSpec[] {
  return FEATURE_GATE_IDS
    .map((id) => FEATURE_GATES[id])
    .filter((spec) => spec.state === state)
}
