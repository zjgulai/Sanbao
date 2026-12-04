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
    title: '云端账号登录（Logto OIDC）',
    honestSummary: '当前版本未接入生产云端身份认证服务端，暂不支持远程账号登录与组织同步。',
    fallbackGuidance: '可直接使用本机工作区与本地配置开展全部任务；如需验证登录边界，可通过命令行试用环境变量启动受控试用态。',
  },
  'billing.cloud-quota': {
    id: 'billing.cloud-quota',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 (BR-19..22)',
    title: '云端套餐额度与权益配额',
    honestSummary: '当前版本尚未连接云端商业账户服务，无法读取官方实时套餐额度或剩余 Credits。',
    fallbackGuidance: '请在「设置 → 用量与账单」查看基于本机 runs.jsonl 汇总的 Token 统计与参考用量。',
  },
  'billing.invoices-topup': {
    id: 'billing.invoices-topup',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 (BR-23..25)',
    title: '在线充值与发票管理',
    honestSummary: '当前桌面端暂未接入云端收银台与官方发票开具接口。',
    fallbackGuidance: '本机仅保留按参考单价生成的用量预估台账（明确标注为估算值），非官方扣费账单。',
  },
  'billing.cloud-task-ledger': {
    id: 'billing.cloud-task-ledger',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0542 / ADR-0586 (NA-01)',
    title: '云端任务消费账单明细',
    honestSummary: '云端扣费明细服务尚未接入，当前无法拉取跨设备托管任务账单流水。',
    fallbackGuidance: '请在本地用量明细中查看依据 ADR-0586 NA-01 runs.jsonl 记录统计的本机 Token 消耗。',
  },
  'app.auto-updater': {
    id: 'app.auto-updater',
    state: 'deferred',
    ownerAdr: 'ADR-0538 / ADR-0539 / ADR-0590',
    title: '应用内自动检查与静默更新',
    honestSummary: '当前内测分发阶段暂未启用应用内在线自动更新渠道。',
    fallbackGuidance: '请通过已签名公证的 DMG 安装包分发渠道获取新版本并覆盖安装。',
  },
  'notifications.email': {
    id: 'notifications.email',
    state: 'cloud-pending',
    ownerAdr: 'ADR-0590',
    title: '邮件通知投递通道',
    honestSummary: '邮件外发投递服务尚未接入云端发信通道，暂不可开启邮件送达。',
    fallbackGuidance: '建议开启桌面通知与系统通知中心，或接入企业微信本地 Webhook 回调接收及时提醒。',
  },
  'enterprise.admin-panes': {
    id: 'enterprise.admin-panes',
    state: 'deferred',
    ownerAdr: 'ADR-0542 (Q8)',
    title: '企业组织与部门配额管理台',
    honestSummary: '企业级多部门成员编排、配额划拨与审计后台保留在后续版本，本版本暂未开放。',
    fallbackGuidance: '本机工作区规则、本地组织策略对账与诊断导出功能均可正常使用，不受影响。',
  },
  'workspace.member-sharing': {
    id: 'workspace.member-sharing',
    state: 'deferred',
    ownerAdr: 'ADR-0542 (Q8) / ADR-0587',
    title: '工作区多人协作共享',
    honestSummary: '多成员实时共享工作区与协作者权限管理按基线排期延后，暂不开放配置。',
    fallbackGuidance: '当前每个工作区仅绑定本机物理目录，支持独立规则版本与事务化修改草稿。',
  },
  'automation.computer-use': {
    id: 'automation.computer-use',
    state: 'deferred',
    ownerAdr: 'ADR-0590',
    title: '高敏桌面鼠标键盘自动接管',
    honestSummary: '出于本机安全边界控制，通用 GUI 桌面自动接管能力尚未开放。',
    fallbackGuidance: '自动化任务支持按协作流程（Playbook）或固定指令调度，并通过文件监听与 Webhook 触发。',
  },
  'i18n.english-pack': {
    id: 'i18n.english-pack',
    state: 'deferred',
    ownerAdr: 'ADR-0590',
    title: '英文界面语言包（English UI）',
    honestSummary: '全量英文词典与多语校准尚未完成交付，当前版本仅提供中文界面。',
    fallbackGuidance: '所有卖家术语、按钮与状态说明当前统一按简体中文目录输出，待全量校准后再解锁切换。',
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
