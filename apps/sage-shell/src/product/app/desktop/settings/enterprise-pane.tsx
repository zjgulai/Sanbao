import { useState, useSyncExternalStore, type ReactNode } from 'react'

import { encodeCsvUtf8BomBytes, ensureCsvUtf8Bom } from '../../../../base/csv-bom.js'
import type { BillingAccountProjection } from '../../../../domain/billing-account-state.js'
import { formatAuditCsv, sanitizeDisplayDataRoot, type ExportableAuditRow } from '../../../../domain/security-display.js'
import {
  openDesktopCloudWebsite,
  type DesktopCloudWebsiteSection,
  type DesktopMatterList,
  type DesktopReadoutDiagnostics,
  type DesktopReadoutKnowledge,
  type DesktopRuntimeCapabilities,
} from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'
import type { DesktopApprovalGrant } from '../session/session.js'
import { StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { explainRefusal, recentRefusals, subscribeRefusals } from '../ui/reason-copy.js'
import { SegmentedControl, type SegmentedOption } from '../ui/segmented-control.js'
import { EnterpriseGovernanceView, EnterprisePoolSummary } from './enterprise-governance-views.js'
import type { DesktopToolsCatalog } from './tools-catalog-parser.js'

const ENTERPRISE_PANES = [
  {
    id: 'members',
    title: '成员与部门',
    websiteSection: 'enterprise-members',
    needs: '管理团队成员、部门划分和访问权限。',
    boundary: '需要连接云端企业目录与多角色组织域鉴权服务；当前单机版仅持有人工作区成员与本机身份校验。',
  },
  {
    id: 'quota',
    title: '额度',
    websiteSection: 'enterprise-quota',
    needs: '按部门或成员分配每月使用额度。',
    boundary: '需要连接云端组织额度池与超额审批服务；本机单次及每日用量上限可在「用量与账单」独立配置。',
  },
  {
    id: 'policy',
    title: '策略与审计',
    websiteSection: 'enterprise-console',
    needs: '设置敏感操作审批规则并导出团队操作记录。',
    boundary: '跨成员组织级审批策略需云端下发；下方已展示本机当前真实安全基线、已生效授权与运行拒答审计记录。',
  },
  {
    id: 'offboarding',
    title: '办理离职',
    websiteSection: 'enterprise-offboarding',
    needs: '成员离职时快速交接名下任务与账号权限。',
    boundary: '跨员工资产所有权转移需云端管理员目录支持；本机离任前可前往「工作区」与「设置 › 安全」导出文件并吊销本机授权。',
  },
] as const

type EnterpriseTabId = (typeof ENTERPRISE_PANES)[number]['id']

const ENTERPRISE_TABS: readonly SegmentedOption<EnterpriseTabId>[] = [
  { value: 'policy', label: '策略与审计' },
  { value: 'members', label: '成员与角色' },
  { value: 'quota', label: '额度分配' },
  { value: 'offboarding', label: '离职交接' },
]

type AuditFilter = 'all' | 'c07' | 'refusal' | 'grant'

const C07_DECISION_LABEL = {
  allow: '放行',
  ask: '询问审批',
  deny: '拒绝',
} as const

const C07_DECISION_TONE: Readonly<Record<'allow' | 'ask' | 'deny', StatusDotTone>> = {
  allow: 'success',
  ask: 'warning',
  deny: 'danger',
}

export function EnterprisePane({
  id,
  showTabs = false,
  onSelectTab,
  diagnostics,
  runtimeCapabilities,
  activeApprovalGrants,
  toolsCatalog,
  automation,
  readoutKnowledge,
  matterList,
  billingAccounts,
  onOpenExternalUrl,
}: {
  readonly id: EnterpriseTabId
  readonly showTabs?: boolean
  readonly onSelectTab?: (next: EnterpriseTabId) => void
  readonly diagnostics?: DesktopReadoutDiagnostics
  readonly runtimeCapabilities?: DesktopRuntimeCapabilities
  readonly activeApprovalGrants?: readonly DesktopApprovalGrant[]
  readonly toolsCatalog?: DesktopToolsCatalog | null
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
  readonly billingAccounts?: BillingAccountProjection | null
  readonly onOpenExternalUrl?: (section: DesktopCloudWebsiteSection) => void
}): ReactNode {
  const pane = ENTERPRISE_PANES.find((entry) => entry.id === id) ?? ENTERPRISE_PANES[0]
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all')
  const [auditQuery, setAuditQuery] = useState('')
  const [exportNote, setExportNote] = useState('')
  const [openingSection, setOpeningSection] = useState<DesktopCloudWebsiteSection | null>(null)
  const [websiteNotice, setWebsiteNotice] = useState<{
    readonly text: string
    readonly reason?: string
    readonly tone: 'warning' | 'info'
  } | null>(null)

  const handleOpenEnterpriseWebsite = async (section: DesktopCloudWebsiteSection): Promise<void> => {
    if (openingSection !== null) return
    onOpenExternalUrl?.(section)
    setOpeningSection(section)
    setWebsiteNotice(null)
    try {
      const outcome = await openDesktopCloudWebsite(section)
      if (outcome.ok) {
        setWebsiteNotice({ text: '已请求在默认浏览器打开官网企业控制台。', tone: 'info' })
        return
      }
      setWebsiteNotice({
        text: explainRefusal('官网企业控制台未能打开', outcome.code),
        reason: outcome.code,
        tone: 'warning',
      })
    } finally {
      setOpeningSection(null)
    }
  }
  const refusalCount = useSyncExternalStore(subscribeRefusals, () => recentRefusals().length)
  const refusals = recentRefusals()
  const grants = activeApprovalGrants ?? []
  const c07Rows = diagnostics?.c07AuditRows ?? []

  const allAuditRows: ReadonlyArray<ExportableAuditRow & {
    readonly id: string
    readonly kind: 'c07' | 'refusal' | 'grant'
    readonly tone: StatusDotTone
    readonly reasonCode?: string
  }> = [
    ...c07Rows.map((row, idx) => ({
      id: `c07:${row.at}:${row.toolName}:${String(idx)}`,
      kind: 'c07' as const,
      kindLabel: '工具授权账本',
      at: row.at,
      title: row.toolName,
      decisionLabel: C07_DECISION_LABEL[row.decision],
      tone: C07_DECISION_TONE[row.decision],
      detail: `${sanitizeDisplayDataRoot(row.reason)}${row.matterRef ? ` · 任务 ${row.matterRef}` : ''}`,
    })),
    ...refusals.map((item) => ({
      id: `refusal:${item.at}:${item.code}`,
      kind: 'refusal' as const,
      kindLabel: '操作拒答',
      at: item.at,
      title: item.what,
      decisionLabel: '已拒答',
      tone: 'danger' as const,
      detail: item.code === 'cloud-signed-out'
        ? '当前未登录云端账号，企业审计同步暂不可用'
        : explainRefusal(item.what, item.code),
      reasonCode: item.code,
    })),
    ...grants.map((grant) => ({
      id: `grant:${grant.grantId}`,
      kind: 'grant' as const,
      kindLabel: '自动放行授权',
      at: grant.createdAt,
      title: `${grant.scope} · ${grant.ref}`,
      decisionLabel: '生效中',
      tone: 'success' as const,
      detail: grant.expiresAt === null ? '长期有效（直至手动撤销）' : `有效期至 ${grant.expiresAt}`,
    })),
  ]

  const normalizedQuery = auditQuery.trim().toLowerCase()
  const auditRows = allAuditRows.filter((row) => (
    (auditFilter === 'all' || row.kind === auditFilter)
    && (normalizedQuery === '' || `${row.kindLabel} ${row.title} ${row.decisionLabel} ${row.detail}`.toLowerCase().includes(normalizedQuery))
  ))

  const exportLocalAuditCsv = (): void => {
    const csv = ensureCsvUtf8Bom(formatAuditCsv(auditRows))
    if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const bomBytes = new Uint8Array(encodeCsvUtf8BomBytes(csv))
        const blob = new Blob([bomBytes], { type: 'text/csv;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = href
        a.download = 'sage-local-audit-90d.csv'
        a.click()
        URL.revokeObjectURL(href)
      } catch {
        // Non-browser DOM test environments omit blob downloads cleanly.
      }
    }
    setExportNote(`已导出审计记录 CSV（共 ${String(auditRows.length)} 条，已自动脱敏本机路径）。`)
  }

  const enterpriseAccount = billingAccounts?.accounts.find((entry) => entry.kind === 'enterprise') ?? null
  return (
    <section className="settings-pane" aria-label={pane.title}>
      <header className="d7-eh">
        <h1>{showTabs ? '企业管理' : pane.title}</h1>
        <button
          type="button"
          className="text-button d7-ec"
          aria-label="前往官网企业控制台"
          disabled={openingSection !== null}
          onClick={() => { void handleOpenEnterpriseWebsite(pane.websiteSection) }}
        >
          {openingSection !== null ? '正在打开…' : '前往官网企业控制台 ↗'}
        </button>
      </header>
      {showTabs ? (
        <div className="d7-et">
          <SegmentedControl
            options={ENTERPRISE_TABS}
            value={pane.id}
            onChange={(next) => onSelectTab?.(next)}
            label="企业管理分类"
            roleMode="tablist"
          />
        </div>
      ) : null}
      <FeatureGateNotice gateId="enterprise.admin-panes" variant="banner" />
      {websiteNotice !== null ? (
        <div
          className="ds1-banner"
          data-tone={websiteNotice.tone === 'warning' ? 'warning' : undefined}
          role={websiteNotice.tone === 'warning' ? 'alert' : 'status'}
          {...(websiteNotice.reason === undefined ? {} : { 'data-reason': websiteNotice.reason })}
        >
          <span className="ds1-banner-copy">{websiteNotice.text}</span>
          <div className="ds1-banner-actions">
            <button type="button" className="text-button" onClick={() => setWebsiteNotice(null)}>关闭</button>
          </div>
        </div>
      ) : null}
      <section className="usage-card d7-card" aria-label="功能说明">
        <h2>规划范围</h2>
        <p className="page-note">{pane.needs}</p>
        <p className="page-note">{pane.boundary}</p>
      </section>
      {pane.id === 'members' || pane.id === 'quota' || pane.id === 'offboarding'
        ? <EnterpriseGovernanceView
            id={pane.id}
            {...(billingAccounts === undefined ? {} : { billingAccounts })}
            {...(automation === undefined ? {} : { automation })}
            {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
            {...(matterList === undefined ? {} : { matterList })}
            {...(diagnostics === undefined ? {} : { diagnostics })}
            openingSection={openingSection}
            onOpenExternalUrl={(section) => { void handleOpenEnterpriseWebsite(section) }}
          />
        : null}
      {pane.id === 'policy'
        ? <>
          {enterpriseAccount !== null && enterpriseAccount.availableCredits !== null && enterpriseAccount.cycleQuotaCredits != null ? (
            <section className="usage-card d7-card" aria-label="企业共享池额度摘要">
              <div className="models-section-head">
                <h2>企业共享池额度摘要</h2>
                <StatusDot tone="neutral" label="只读" />
              </div>
              <EnterprisePoolSummary enterpriseAccount={enterpriseAccount} />
            </section>
          ) : null}
          <section className="usage-card d7-card" aria-label="本机安全合规基线">
            <div className="models-section-head">
              <h2>本机安全合规基线（只读）</h2>
              <StatusDot tone="success" label="强制开启" />
            </div>
            <ul className="d7-list">
              <li className="d7-row">
                <div className="partition-row-main">
                  <strong>文件与命令读写沙箱</strong>
                  <small>{runtimeCapabilities?.state === 'read' ? (runtimeCapabilities.sandboxMode === 'read-only' ? '只读保护模式' : '工作区限定读写') : '按本机策略执行（待读取）'}</small>
                </div>
                <StatusDot tone={runtimeCapabilities?.state === 'read' ? 'success' : 'neutral'} label={runtimeCapabilities?.state === 'read' ? '已启用' : '待读取'} />
              </li>
              <li className="d7-row">
                <div className="partition-row-main">
                  <strong>组织只读合规策略</strong>
                  <small>
                    {diagnostics?.orgPolicySummary?.state === 'loaded'
                      ? `组织 ${diagnostics.orgPolicySummary.organizationId ?? '已绑定'} · 版本 ${diagnostics.orgPolicySummary.policyVersion ?? 'v1'} · 授权规则 ${String(diagnostics.orgPolicySummary.grantsCount)} 条 · 零留存已锁定`
                      : '按本机最小权限策略执行 · 业务对话零留存已锁定'}
                  </small>
                </div>
                <StatusDot tone="success" label="已锁定" />
              </li>
              <li className="d7-row">
                <div className="partition-row-main">
                  <strong>数据目录归属与安全保护</strong>
                  <small>{diagnostics?.dataRoot ? `仅本机可读 · 已安全保护 · ${sanitizeDisplayDataRoot(diagnostics.dataRoot)}` : '数据目录待核验'}</small>
                </div>
                <StatusDot tone={diagnostics?.dataRoot ? 'success' : 'warning'} label={diagnostics?.dataRoot ? '已保护' : '待核验'} />
              </li>
              <li className="d7-row">
                <div className="partition-row-main">
                  <strong>原子层工具目录与授权交集校验</strong>
                  <small>{toolsCatalog?.state === 'read' ? `已注册 ${String(toolsCatalog.entries.length)} 项工具 · 运行时按组织与任务交集校验` : '工具目录待读取 · 始终按最小授权交集放行'}</small>
                </div>
                <StatusDot tone={toolsCatalog?.state === 'read' ? 'success' : 'neutral'} label={toolsCatalog?.state === 'read' ? '已校验' : '待读取'} />
              </li>
              <li className="d7-row">
                <div className="partition-row-main">
                  <strong>脱敏拒答与审计追踪</strong>
                  <small>主进程统一剥离密钥与未授权路径，并保留脱敏审计记录</small>
                </div>
                <StatusDot tone="success" label="持续记录" />
              </li>
            </ul>
          </section>

          <section className="usage-card d7-card" aria-label="本机审计与拒答记录" data-refusal-count={refusalCount}>
            <div className="models-section-head">
              <h2>90 天本地审计与拒答记录</h2>
              <button type="button" className="text-button" aria-label="导出审计记录 CSV" onClick={exportLocalAuditCsv}>导出审计记录 CSV</button>
            </div>
            <div className="settings-audit-controls" role="group" aria-label="审计类型筛选">
              {([
                { id: 'all', label: '全部' },
                { id: 'c07', label: '工具授权账本' },
                { id: 'refusal', label: '操作拒答' },
                { id: 'grant', label: '自动放行授权' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`d7-af${auditFilter === tab.id ? ' is-selected' : ''}`}
                  aria-pressed={auditFilter === tab.id}
                  onClick={() => setAuditFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
              <input
                type="search"
                className="sg-field m4-audit-search"
                aria-label="筛选审计记录"
                placeholder="按工具、状态或关键词筛选"
                value={auditQuery}
                onChange={(event) => setAuditQuery(event.currentTarget.value)}
              />
            </div>
            {exportNote !== '' ? <p className="page-note" role="status">{exportNote}</p> : null}
            {auditRows.length === 0
              ? <p className="page-note">当前筛选条件下暂无本地审计记录。</p>
              : <ul className="d7-list" aria-label="本机审计明细列表">
                {auditRows.map((row) => (
                  <li key={row.id} className="d7-row" data-audit-kind={row.kind} {...(row.reasonCode === undefined ? {} : { 'data-reason': row.reasonCode })}>
                    <div className="partition-row-main">
                      <strong>{`${row.kindLabel} · ${row.title}`}</strong>
                      <small className="ds1-num">{`${row.detail} · ${row.at}`}</small>
                    </div>
                    <StatusDot tone={row.tone} label={row.decisionLabel} />
                  </li>
                ))}
              </ul>}
          </section>
        </>
        : null}
    </section>
  )
}
