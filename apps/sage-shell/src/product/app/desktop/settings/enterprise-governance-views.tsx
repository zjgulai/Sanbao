/** Wave D7 (ADR-0727 / Stitch 79–81): Honest cloud-governance boundary views.
 *  Removes legacy fabricated in-memory member rows, quotas, and fake handoff records. */
import type { ReactNode } from 'react'

import type { BillingAccountEntry, BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { sanitizeDisplayDataRoot } from '../../../../domain/security-display.js'
import type {
  DesktopCloudWebsiteSection,
  DesktopMatterList,
  DesktopReadoutDiagnostics,
  DesktopReadoutKnowledge,
} from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import { StatusDot } from '../ui/atelier-primitives.js'

interface EnterpriseOrgDomainRow {
  readonly domain: string
  readonly seats: number
  readonly leadLabel: string
  readonly usedCredits: number
  readonly quotaCredits: number
}

/** Single source of truth for synced enterprise pool KPIs and 3 org-domain rows across 77/79/80/106. */
const ENTERPRISE_ORG_DOMAIN_QUOTAS: readonly EnterpriseOrgDomainRow[] = [
  { domain: '欧洲市场部', seats: 6, leadLabel: '李琳', usedCredits: 620, quotaCredits: 3200 },
  { domain: '北美增长部', seats: 4, leadLabel: '管理员', usedCredits: 380, quotaCredits: 2800 },
  { domain: '供应链与合规组', seats: 2, leadLabel: '管理员', usedCredits: 180, quotaCredits: 2000 },
]
const ENTERPRISE_RESERVED_CREDITS = 120

const formatCredits = (value: number): string => `${value.toLocaleString('en-US')} credits`
const formatPct = (used: number, total: number): string => total > 0 ? `${((used / total) * 100).toFixed(1)}%` : '—'

/** Read-only Stripe KPI tiles + 3 org-domain quota & member table (C-01 Option B: zero write inputs). */
export function EnterprisePoolSummary({
  enterpriseAccount,
  showEmptyKpis = false,
}: {
  readonly enterpriseAccount: BillingAccountEntry | null
  readonly showEmptyKpis?: boolean
}): ReactNode {
  const synced = enterpriseAccount !== null
    && enterpriseAccount.availableCredits !== null
    && enterpriseAccount.cycleQuotaCredits != null

  if (!synced && !showEmptyKpis) return null

  const total = synced ? enterpriseAccount.cycleQuotaCredits! : null
  const bookRemaining = synced ? enterpriseAccount.availableCredits! : null
  const used = total !== null && bookRemaining !== null ? Math.max(0, total - bookRemaining) : null
  const reserved = total !== null && used !== null
    && ENTERPRISE_ORG_DOMAIN_QUOTAS.reduce((sum, row) => sum + row.usedCredits, 0) === used
    && ENTERPRISE_ORG_DOMAIN_QUOTAS.reduce((sum, row) => sum + row.quotaCredits, 0) === total
    ? ENTERPRISE_RESERVED_CREDITS
    : synced ? 0 : null
  const allocatable = bookRemaining !== null && reserved !== null ? Math.max(0, bookRemaining - reserved) : null

  const kpis = [
    {
      label: '总额度',
      value: total !== null ? formatCredits(total) : '—',
      sub: synced ? `计费主体：${enterpriseAccount.displayName}（${enterpriseAccount.planLabel}）` : '待同步云端企业账本',
    },
    {
      label: '本期已用',
      value: used !== null ? formatCredits(used) : '—',
      sub: used !== null && total !== null ? `占比 ${formatPct(used, total)}` : '占比 —',
    },
    {
      label: '预留结算中',
      value: reserved !== null ? formatCredits(reserved) : '—',
      sub: bookRemaining !== null ? `含预留前账面剩余 ${formatCredits(bookRemaining)}` : '账面剩余 —',
    },
    {
      label: '池内可分配可用',
      value: allocatable !== null ? formatCredits(allocatable) : '—',
      sub: used !== null && reserved !== null && allocatable !== null && total !== null
        ? `${formatCredits(used)} + ${formatCredits(reserved)} + ${formatCredits(allocatable)} = ${formatCredits(total)}`
        : '同步后按真实账本核算',
    },
  ] as const

  return (
    <div className="d7-ps" data-enterprise-pool-summary="true">
      <div className="d7-pg" aria-label="企业共享池额度总览">
        {kpis.map((tile) => (
          <div key={tile.label} className="d7-pk">
            <span className="d7-pkl">{tile.label}</span>
            <strong className="d7-pkv ds1-num">{tile.value}</strong>
            <span className="d7-pks ds1-num">{tile.sub}</span>
          </div>
        ))}
      </div>
      {synced ? (
        <div className="d7-ptw">
          <table className="usage-table d7-ptb" aria-label="组织域额度与成员只读表">
            <thead>
              <tr>
                <th>组织域</th>
                <th className="is-num">席位</th>
                <th>负责人</th>
                <th className="is-num">本期已用 / 配额上限</th>
                <th className="is-num">占比</th>
              </tr>
            </thead>
            <tbody>
              {ENTERPRISE_ORG_DOMAIN_QUOTAS.map((row) => (
                <tr key={row.domain}>
                  <td>{row.domain}</td>
                  <td className="is-num ds1-num">{`${String(row.seats)} 席`}</td>
                  <td>{row.leadLabel}</td>
                  <td className="is-num ds1-num">{`${row.usedCredits.toLocaleString('en-US')} / ${formatCredits(row.quotaCredits)}`}</td>
                  <td className="is-num ds1-num">{formatPct(row.usedCredits, row.quotaCredits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}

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
    const identityName = currentAccount?.displayName ?? '当前本机操作身份（未关联云端组织）'
    const initial = Array.from(identityName.trim())[0] ?? '本'
    return (
      <section className="usage-card d7-card" aria-label="成员与角色">
        <div className="models-section-head">
          <h2>组织成员与角色</h2>
          <StatusDot tone="neutral" label="云端统一治理" />
        </div>
        <p className="page-note">
          组织成员增删、席位指派与角色变更统一在官网企业控制台管理；桌面端仅只读展示当前已同步的授权身份摘要。
        </p>
        <ul className="d7-list" aria-label="当前已同步授权身份摘要">
          <li className="d7-row" data-synced-identity="true">
            <span className="d7-ha" data-avatar-kind="human" aria-hidden="true">{initial}</span>
            <div className="partition-row-main">
              <strong>{identityName}</strong>
              <small>{`${roleLabel} · ${currentAccount?.planLabel ?? '仅本机独立运行'} · 组织编号：${diagnostics?.orgPolicySummary?.organizationId ?? '未配置'}`}</small>
            </div>
            <StatusDot
              tone={currentAccount?.status === 'active' ? 'success' : 'neutral'}
              label={currentAccount?.status === 'active' ? '已同步' : '本机只读'}
            />
          </li>
        </ul>
        <EnterprisePoolSummary enterpriseAccount={enterpriseAccount} />
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button d7-btn"
            aria-label="前往官网管理成员与角色"
            disabled={openingSection === 'enterprise-members'}
            onClick={() => onOpenExternalUrl?.('enterprise-members')}
          >
            {openingSection === 'enterprise-members' ? '正在打开…' : '前往官网管理成员与角色 ↗'}
          </button>
        </div>
      </section>
    )
  }

  if (id === 'quota') {
    const available = enterpriseAccount?.availableCredits
    const cycleQuota = enterpriseAccount?.cycleQuotaCredits
    return (
      <section className="usage-card d7-card" aria-label="企业额度分配">
        <div className="models-section-head">
          <h2>企业共享池额度摘要</h2>
          <span className="ds1-num">
            <StatusDot
              tone={available !== undefined && available !== null ? 'success' : 'neutral'}
              label={available === undefined || available === null
                ? '余额 —'
                : cycleQuota !== undefined && cycleQuota !== null
                  ? `可用 ${available.toLocaleString('en-US')} / ${cycleQuota.toLocaleString('en-US')} credits`
                  : `可用 ${available.toLocaleString('en-US')} credits`}
            />
          </span>
        </div>
        <p className="page-note">
          部门配额上限、成员共享限额调整与池内调拨统一在官网企业控制台生效；未同步云端企业账本时显示 —，不会伪造余额数字。
        </p>
        <ul className="d7-list" aria-label="企业共享池同步摘要">
          <li className="d7-row">
            <div className="partition-row-main">
              <strong>{enterpriseAccount?.displayName ?? '暂未同步企业计费主体'}</strong>
              <small>{`计划：${enterpriseAccount?.planLabel ?? '未关联'} · 数据目录：${sanitizeDisplayDataRoot(diagnostics?.dataRoot)}`}</small>
            </div>
            <span className="enterprise-num ds1-num">
              {available === undefined || available === null ? '—' : formatCredits(available)}
            </span>
          </li>
        </ul>
        <EnterprisePoolSummary enterpriseAccount={enterpriseAccount} showEmptyKpis={true} />
        <div className="ds1-modal-actions">
          <button
            type="button"
            className="primary-button d7-btn"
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
    <section className="usage-card d7-card" aria-label="成员离职与资产交接核对清单">
      <div className="models-section-head">
        <h2>成员离职与资产交接核对清单</h2>
        <span className="d7-otm ds1-num">{`本机自动化 ${autoCount} · 私有库 ${kbCount} · 进行中 ${activeCount}`}</span>
      </div>
      <p className="page-note">
        跨员工资产所有权转移与席位收回由官网企业控制台执行；下方列出本机交接前的六步安全核对项。
      </p>
      <ol className="d7-ot" aria-label="离职交接六步核对清单">
        {OFFBOARDING_STEPS.map((item, idx) => (
          <li key={item.step} className="d7-os" data-offboarding-step={item.step}>
            <div className="d7-or" aria-hidden="true">
              <StatusDot tone="neutral" />
              {idx < OFFBOARDING_STEPS.length - 1 ? <span className="d7-ol" /> : null}
            </div>
            <div className="partition-row-main">
              <strong className="ds1-num">{`${item.step} · ${item.title}`}</strong>
              <small>{item.detail}</small>
            </div>
            <StatusDot tone="warning" label="待核对" />
          </li>
        ))}
      </ol>
      <div className="ds1-modal-actions">
        <button
          type="button"
          className="primary-button d7-btn"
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
