import type { ReactNode } from 'react'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'

const ENTERPRISE_PANES = [
  { id: 'members', title: '成员与部门', needs: '管理团队成员、部门划分和访问权限。' },
  { id: 'quota', title: '额度', needs: '按部门或成员分配每月使用额度。' },
  { id: 'policy', title: '策略与审计', needs: '设置敏感操作审批规则并导出团队操作记录。' },
  { id: 'offboarding', title: '办理离职', needs: '成员离职时快速交接名下任务与账号权限。' },
] as const

export function EnterprisePane({ id }: { readonly id: (typeof ENTERPRISE_PANES)[number]['id'] }): ReactNode {
  const pane = ENTERPRISE_PANES.find(entry => entry.id === id) ?? ENTERPRISE_PANES[0]
  return <section className="settings-pane" aria-label={pane.title}>
    <h1>{pane.title}</h1>
    <FeatureGateNotice gateId="enterprise.admin-panes" variant="banner" />
    <section className="usage-card" aria-label="功能说明">
      <h2>规划范围</h2>
      <p className="page-note">{pane.needs}</p>
    </section>
  </section>
}
