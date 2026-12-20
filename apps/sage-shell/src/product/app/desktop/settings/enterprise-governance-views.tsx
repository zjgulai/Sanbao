/** Wave M4 (ADR-0695 / Stitch 79–81): Honest cloud-governance boundary views.
 *  Removes legacy fabricated in-memory member rows, quotas, and fake handoff records. */
import type { ReactNode } from 'react'

import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import type {
  DesktopCloudWebsiteSection,
  DesktopMatterList,
  DesktopReadoutDiagnostics,
  DesktopReadoutKnowledge,
} from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'

const OFFBOARDING_STEPS: readonly { readonly step: string; readonly title: string; readonly detail: string }[] = [
  { step: '01', title: '本地工作区解绑', detail: '解除离职成员在本机绑定的业务目录索引与默认路径映射，保留本地原始文件。' },
  { step: '02', title: '店铺连接器凭证吊销', detail: '撤销已授权的平台店铺连接器会话与长期自动放行授权记录。' },
  { step: '03', title: '定时自动化接续', detail: '将运行中的定期巡检与报表自动化移交给接任管理员，避免任务中断。' },
  { step: '04', title: '共享知识库保留', detail: '团队共享知识库与已核验 SOP 保留在组织域内，仅回收离职成员个人访问权限。' },
  { step: '05', title: '企业席位回收', detail: '在官网企业控制台回收共享席位并冻结后续新建任务扣额资格。' },
  { step: '06', title: '审计归档封印', detail: '保留本机最近 90 天工具授权与操作拒答审计记录以备合规核查。' },
]

export function EnterpriseGovernanceView({
  id,
  billingAccounts,
  diagnostics,
  automation,
  readoutKnowledge,
  matterList,
  openingSection = null,
  onOpenExternalUrl,
}: {
  readonly id: 'members' | 'quota' | 'offboarding'
  readonly billingAccounts?: BillingAccountProjection | null
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
  readonly openingSection?: DesktopCloudWebsiteSection | null
  readonly onOpenExternalUrl?: (section: DesktopCloudWebsiteSection) => void
}): ReactNode {
  const enterpriseAccount = billingAccounts?.accounts.find((entry) => entry.kind === 'enterprise') ?? null
  const currentAccount = billingAccounts?.accounts.find((entry) => entry.accountId === billingAccounts.activeBillingAccountId) ?? enterpriseAccount ?? null

  if (id === 'members') {
    const roleLabel = currentAccount?.role === 'owner'
      ? '组织持有人'
      : currentAccount?.role === 'admin'
        ? '企业管理员'
        : currentAccount?.role === 'member'
          ? '企业成员'
          : '本机持有人'
    return (
      <section className="usage-card" aria-label="成员与角色">
        <div className="models-section-head">
          <h2>组织成员与角色</h2>
          <span className="settings-policy-badge">云端统一治理</span>
        </div>
        <p className="page-note">
          组织成员增删、席位指派与角色变更统一在官网企业控制台管理；桌面端仅只读展示当前已同步的授权身份摘要。
        </p>
        <ul className="workspace-list" aria-label="当前已同步授权身份摘要">
          <li className="matter-row partition-row" data-synced-identity="true">
            <div className="partition-row-main">
              <strong>{currentAccount?.displayName ?? '当前本机操作身份（未关联云端组织）'}</strong>
              <small>{`${roleLabel} · ${currentAccount?.planLabel ?? '仅本机独立运行'} · 组织编号：${diagnostics?.orgPolicySummary?.organizationId ?? '未配置'}`}</small>
            </div>
            <span className="settings-policy-badge">{currentAccount?.status === 'active' ? '已同步' : '本机只读'}</span>
          </li>
        </ul>
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button"
            aria-label="前往官网企业控制台"
            disabled={openingSection === 'enterprise-members'}
            onClick={() => onOpenExternalUrl?.('enterprise-members')}
          >
            {openingSection === 'enterprise-members' ? '正在打开…' : '前往官网企业控制台 ↗'}
          </button>
        </div>
      </section>
    )
  }

  if (id === 'quota') {
    const available = enterpriseAccount?.availableCredits
    const cycleQuota = enterpriseAccount?.cycleQuotaCredits
    return (
      <section className="usage-card" aria-label="企业额度分配">
        <div className="models-section-head">
          <h2>企业共享池额度摘要</h2>
          <span className="settings-policy-badge ds1-num">
            {available === undefined || available === null
              ? '余额 —'
              : cycleQuota !== undefined && cycleQuota !== null
                ? `可用 ${available.toLocaleString('en-US')} / ${cycleQuota.toLocaleString('en-US')} credits`
                : `可用 ${available.toLocaleString('en-US')} credits`}
          </span>
        </div>
        <p className="page-note">
          部门配额上限、成员共享限额调整与池内调拨统一在官网企业控制台生效；未同步云端企业账本时显示 —，不会伪造余额数字。
        </p>
        <ul className="workspace-list" aria-label="企业共享池同步摘要">
          <li className="matter-row partition-row">
            <div className="partition-row-main">
              <strong>{enterpriseAccount?.displayName ?? '暂未同步企业计费主体'}</strong>
              <small>{`计划：${enterpriseAccount?.planLabel ?? '未关联'} · 数据目录：${sanitizeDisplayDataRoot(diagnostics?.dataRoot)}`}</small>
            </div>
            <span className="enterprise-num ds1-num">
              {available === undefined || available === null ? '—' : `${available.toLocaleString('en-US')} credits`}
            </span>
          </li>
        </ul>
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button"
            aria-label="前往官网管理共享额度"
            disabled={openingSection === 'enterprise-quota'}
            onClick={() => onOpenExternalUrl?.('enterprise-quota')}
          >
            {openingSection === 'enterprise-quota' ? '正在打开…' : '前往官网管理共享额度 ↗'}
          </button>
        </div>
      </section>
    )
  }

  const autoCount = automation?.state === 'read' ? String(automation.definitions.length) : '—'
  const kbCount = readoutKnowledge?.state === 'read' ? String(readoutKnowledge.bases.filter((b) => b.scope === 'user').length) : '—'
  const activeCount = matterList?.state === 'read' ? String(matterList.items.filter((m) => m.lifecycle === 'active').length) : '—'

  return (
    <section className="usage-card" aria-label="成员离职与资产交接核对清单">
      <div className="models-section-head">
        <h2>成员离职与资产交接核对清单</h2>
        <span className="settings-policy-badge ds1-num">{`本机自动化 ${autoCount} · 私有库 ${kbCount} · 进行中 ${activeCount}`}</span>
      </div>
      <p className="page-note">
        跨员工资产所有权转移与席位收回由官网企业控制台执行；下方列出本机交接前的六步安全核对项。
      </p>
      <ol className="m4-checklist" aria-label="离职交接六步核对清单">
        {OFFBOARDING_STEPS.map((item) => (
          <li key={item.step} className="matter-row partition-row" data-offboarding-step={item.step}>
            <div className="partition-row-main">
              <strong>{`${item.step} · ${item.title}`}</strong>
              <small>{item.detail}</small>
            </div>
            <span className="settings-policy-badge">待核对</span>
          </li>
        ))}
      </ol>
      <div className="ds1-modal-actions">
        <button
          type="button"
          className="primary-button"
          aria-label="前往官网企业控制台办理交接"
          disabled={openingSection === 'enterprise-offboarding'}
          onClick={() => onOpenExternalUrl?.('enterprise-offboarding')}
        >
          {openingSection === 'enterprise-offboarding' ? '正在打开…' : '前往官网企业控制台办理交接 ↗'}
        </button>
      </div>
    </section>
  )
}
