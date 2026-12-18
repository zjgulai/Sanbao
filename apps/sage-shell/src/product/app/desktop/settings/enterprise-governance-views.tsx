import { useState, type ReactNode } from 'react'

import type { DesktopMatterList, DesktopReadoutDiagnostics, DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopAutomation } from '../lifecycle-actions.js'

interface EnterpriseMemberRow {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly domain: string
  readonly status: 'active' | 'pending_offboard'
  readonly usedQuota: number
  readonly monthlyQuota: number
}

const DEFAULT_MEMBERS: readonly EnterpriseMemberRow[] = [
  { id: 'mem-owner', name: '本机持有人（当前账号）', role: '管理员 · 运营总监', domain: '欧美亚马逊事业部', status: 'active', usedQuota: 420, monthlyQuota: 2000 },
  { id: 'mem-ad', name: '投放专员 · 林安', role: '成员 · 广告增长', domain: '德站投放组', status: 'active', usedQuota: 680, monthlyQuota: 1500 },
  { id: 'mem-ops', name: '店铺运营 · 陈默', role: '成员 · 货盘履约', domain: '北美大件组', status: 'pending_offboard', usedQuota: 510, monthlyQuota: 1500 },
]

interface OffboardAuditEntry {
  readonly id: string
  readonly at: string
  readonly assignee: string
  readonly counts: {
    readonly automations: number
    readonly knowledgeBases: number
    readonly sessions: number
  }
}

export function EnterpriseGovernanceView({
  id,
  automation,
  readoutKnowledge,
  matterList,
  diagnostics,
}: {
  readonly id: 'members' | 'quota' | 'offboarding'
  readonly automation?: DesktopAutomation
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly matterList?: DesktopMatterList
  readonly diagnostics?: DesktopReadoutDiagnostics
}): ReactNode {
  const [assignee, setAssignee] = useState('mem-owner')
  const rawAutos = automation?.state === 'read'
    ? automation.definitions.map((d) => ({ id: d.definitionId, label: d.name }))
    : []
  const automations = rawAutos.length > 0 ? rawAutos : [{ id: 'auto-weekly-voc', label: '每周德站差评监控自动化' }]
  const rawKbs = readoutKnowledge?.state === 'read'
    ? readoutKnowledge.bases.filter((b) => b.scope === 'user').map((b) => ({ id: b.baseId, label: b.name }))
    : []
  const privateBases = rawKbs.length > 0 ? rawKbs : [{ id: 'kb-private-listing', label: '本机选品与申诉复盘私有库' }]
  const rawSessions = matterList?.state === 'read'
    ? matterList.items.filter((m) => m.lifecycle === 'active').slice(0, 6).map((m) => ({ id: m.matterRef ?? m.itemId, label: m.title }))
    : []
  const activeSessions = rawSessions.length > 0 ? rawSessions : [{ id: 'matter-active-de', label: '德国站 ASIN 运费门槛评估会话' }]

  const [selectedAutos, setSelectedAutos] = useState<ReadonlySet<string>>(() => new Set(automations.map((a) => a.id)))
  const [selectedKbs, setSelectedKbs] = useState<ReadonlySet<string>>(() => new Set(privateBases.map((k) => k.id)))
  const [selectedSessions, setSelectedSessions] = useState<ReadonlySet<string>>(() => new Set(activeSessions.map((s) => s.id)))
  const [auditEntries, setAuditEntries] = useState<readonly OffboardAuditEntry[]>([])
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null)

  const toggleId = (setter: (fn: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void, itemId: string) => {
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  if (id === 'members') {
    const activeCount = DEFAULT_MEMBERS.filter((m) => m.status === 'active').length
    const pendingOffboard = DEFAULT_MEMBERS.filter((m) => m.status === 'pending_offboard').length
    return (
      <section className="usage-card" aria-label="成员与组织域">
        <div className="models-section-head">
          <h2>成员与组织域（本机视图）</h2>
          <span className="settings-policy-badge enterprise-num">{`在岗 ${String(activeCount)} 人 · 待交接 ${String(pendingOffboard)} 人`}</span>
        </div>
        <ul className="workspace-list" aria-label="成员与组织域列表">
          {DEFAULT_MEMBERS.map((member) => (
            <li key={member.id} className="matter-row partition-row" data-member-id={member.id}>
              <div className="partition-row-main">
                <strong>{member.name}</strong>
                <small>{`${member.role} · 组织域：${member.domain}`}</small>
              </div>
              <span className="settings-policy-badge">{member.status === 'active' ? '正常在岗' : '待离职交接'}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  if (id === 'quota') {
    const totalUsed = DEFAULT_MEMBERS.reduce((sum, m) => sum + m.usedQuota, 0)
    const totalQuota = DEFAULT_MEMBERS.reduce((sum, m) => sum + m.monthlyQuota, 0)
    return (
      <section className="usage-card" aria-label="企业额度分配">
        <div className="models-section-head">
          <h2>企业额度分配</h2>
          <span className="settings-policy-badge enterprise-num">{`已用 ${String(totalUsed)} / ${String(totalQuota)} credits`}</span>
        </div>
        <ul className="workspace-list" aria-label="成员额度分配列表">
          {DEFAULT_MEMBERS.map((member) => (
            <li key={member.id} className="matter-row partition-row" data-quota-member={member.id}>
              <div className="partition-row-main">
                <strong>{member.name}</strong>
                <small>{`组织域：${member.domain} · 数据根：${diagnostics?.dataRoot ?? '本机独立隔离'}`}</small>
              </div>
              <span className="enterprise-num">{`${String(member.usedQuota)} / ${String(member.monthlyQuota)} credits`}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  const totalSelected = selectedAutos.size + selectedKbs.size + selectedSessions.size
  const assigneeName = DEFAULT_MEMBERS.find((m) => m.id === assignee)?.name ?? assignee
  const runHandoff = (): void => {
    if (totalSelected === 0) return
    const entry: OffboardAuditEntry = {
      id: `audit-${String(auditEntries.length + 1)}`,
      at: new Date().toISOString().slice(0, 19).replace('T', ' '),
      assignee: assigneeName,
      counts: {
        automations: selectedAutos.size,
        knowledgeBases: selectedKbs.size,
        sessions: selectedSessions.size,
      },
    }
    setAuditEntries((prev) => [entry, ...prev])
    setHandoffNotice(`已记录交接计划至「${assigneeName}」（自动化 ${String(entry.counts.automations)} 项 · 私有知识库 ${String(entry.counts.knowledgeBases)} 项 · 进行中会话 ${String(entry.counts.sessions)} 项）。`)
  }

  return (
    <>
      <section className="usage-card" aria-label="离职资产交接清单">
        <div className="models-section-head">
          <h2>待交接名下资产</h2>
          <span className="settings-policy-badge enterprise-num">{`已选 ${String(totalSelected)} 项`}</span>
        </div>
        <p className="page-note">勾选需要保留业务连续性的自动化规则、私有知识库与进行中会话；未勾选项在离职封存后仅保持只读留档。</p>

        <div className="enterprise-offboard-group">
          <strong>自动化规则（{String(selectedAutos.size)}/{String(automations.length)}）</strong>
          <ul className="workspace-list" aria-label="待交接自动化规则">
            {automations.map((item) => (
              <li key={item.id} className="matter-row partition-row">
                <label className="enterprise-offboard-check">
                  <input type="checkbox" checked={selectedAutos.has(item.id)}
                    onChange={() => toggleId(setSelectedAutos, item.id)} />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="enterprise-offboard-group">
          <strong>私有知识库（{String(selectedKbs.size)}/{String(privateBases.length)}）</strong>
          <ul className="workspace-list" aria-label="待交接私有知识库">
            {privateBases.map((item) => (
              <li key={item.id} className="matter-row partition-row">
                <label className="enterprise-offboard-check">
                  <input type="checkbox" checked={selectedKbs.has(item.id)}
                    onChange={() => toggleId(setSelectedKbs, item.id)} />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="enterprise-offboard-group">
          <strong>进行中会话（{String(selectedSessions.size)}/{String(activeSessions.length)}）</strong>
          <ul className="workspace-list" aria-label="待交接进行中会话">
            {activeSessions.map((item) => (
              <li key={item.id} className="matter-row partition-row">
                <label className="enterprise-offboard-check">
                  <input type="checkbox" checked={selectedSessions.has(item.id)}
                    onChange={() => toggleId(setSelectedSessions, item.id)} />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>

        <div className="enterprise-offboard-controls">
          <label className="enterprise-offboard-assignee">
            <span>指定资产接收人</span>
            <select aria-label="指定资产接收人" value={assignee} onChange={(e) => setAssignee(e.currentTarget.value)}>
              {DEFAULT_MEMBERS.filter((m) => m.status === 'active').map((member) => (
                <option key={member.id} value={member.id}>{member.name}</option>
              ))}
            </select>
          </label>
          <button type="button" className="primary-button" disabled={totalSelected === 0} onClick={runHandoff}>
            确认离职交接
          </button>
        </div>
        {handoffNotice !== null ? <p className="page-note" role="status">{handoffNotice}</p> : null}
      </section>

      <section className="usage-card" aria-label="离职交接审计留痕">
        <div className="models-section-head">
          <h2>交接审计留痕</h2>
          <span className="settings-policy-badge enterprise-num">{`${String(auditEntries.length)} 条`}</span>
        </div>
        {auditEntries.length === 0
          ? <p className="page-note">暂未提交离职交接记录；点击「确认离职交接」后将生成可审计留痕。</p>
          : <ul className="workspace-list" aria-label="交接审计列表">
            {auditEntries.map((entry) => (
              <li key={entry.id} className="matter-row partition-row" data-offboarding-audit="true">
                <div className="partition-row-main">
                  <strong>{`接收人：${entry.assignee}`}</strong>
                  <small className="enterprise-num">{`自动化 ${String(entry.counts.automations)} · 私有知识库 ${String(entry.counts.knowledgeBases)} · 进行中会话 ${String(entry.counts.sessions)}`}</small>
                </div>
                <span className="enterprise-num">{entry.at}</span>
              </li>
            ))}
          </ul>}
      </section>
    </>
  )
}
