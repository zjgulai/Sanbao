import { useEffect, useState, type ReactNode } from 'react'
import { resolveExpertSealDomain } from '../../../experts/expert-seal-palette.js'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import { fetchCustomExperts, fetchExpertTeams, postExpertDirectory, type CustomExpertEntry, type ExpertTeamEntry } from './expert-directory.js'
import { fetchKnowledgeGraph, type DesktopKnowledgeGraph } from '../knowledge/graph-directory.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { Button } from '../ui/button.js'
import { PageHeader } from '../ui/page-header.js'

/** 专家团队（帧 30）与专家协作网络（帧 29）。
 *
 *  两者都只呈现注册表里**真实存在**的结构，不做推断：
 *  - 团队 = `assets/experts/expert-registry.json` 的 `groups`（8 个经营域）加 3 席无组的
 *    管理身份。成员数与注册表逐条对应，不另算一份。
 *  - 协作网络 = 同一 group 的成员关系（组织事实），加上 MGT 对全部业务组的「管理身份」边
 *    （注册表用 `group: null` 表达它们不属于任何一个经营域，这是它唯一的真实含义）。
 *
 *  两者**都不表示**运行时协作或交办关系：注册表是 `design_only`，`productionAuthorized` 为
 *  false（构建脚本会拒绝其它值）。所以这里不画「正在协作」「已交办」这类需要运行时事实的
 *  状态——那会是一条假的关系。 */

const UNGROUPED_LABEL = '管理身份（不属于单一经营域）'
const SIGNATURE_TEAM_CHAIN_IDS = ['AGT-007', 'AGT-006', 'AGT-043', 'AGT-003'] as const

function groupsOf(experts: readonly ExpertRecord[]): { readonly name: string, readonly members: readonly ExpertRecord[] }[] {
  const order: string[] = []
  const byGroup = new Map<string, ExpertRecord[]>()
  for (const expert of experts) {
    const key = expert.group ?? UNGROUPED_LABEL
    if (!byGroup.has(key)) { byGroup.set(key, []); order.push(key) }
    byGroup.get(key)?.push(expert)
  }
  return order.map(name => ({ name, members: byGroup.get(name) ?? [] }))
}

export function ExpertTeamsPage({
  onOpenExpert,
  onStartTeamChat,
  onConvertTeamToPlaybook,
  onBack,
}: {
  readonly onOpenExpert?: (expert: ExpertRecord) => void
  readonly onStartTeamChat?: (team: ExpertTeamEntry) => void
  readonly onConvertTeamToPlaybook?: (
    team: ExpertTeamEntry,
    members: readonly { readonly id: string; readonly title: string; readonly alias: string }[],
  ) => void
  readonly onBack?: () => void
}): ReactNode {
  const [openGroup, setOpenGroup] = useState<string | null>(null)
  const groups = groupsOf(EXPERT_REGISTRY.experts)
  const { managers, agents, total } = EXPERT_REGISTRY.counts

  // 自建团队来自 device-local store（/.sage/teams），成员可混内置注册表与 USR- 自建专家。
  // 目录团队仍是组织事实，不代表运行时协作或已交办任务。
  const [userTeams, setUserTeams] = useState<readonly ExpertTeamEntry[]>([])
  const [customExperts, setCustomExperts] = useState<readonly CustomExpertEntry[]>([])
  const [createOpen, setCreateOpen] = useState(false)
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null)
  const [teamName, setTeamName] = useState('')
  const [memberIds, setMemberIds] = useState<readonly string[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [enabledMap, setEnabledMap] = useState<Readonly<Record<string, boolean>>>({})
  const isTeamEnabled = (key: string): boolean => enabledMap[key] !== false
  const toggleTeamEnabled = (key: string) => {
    setEnabledMap((prev) => ({ ...prev, [key]: prev[key] === false }))
  }
  const signatureChain = SIGNATURE_TEAM_CHAIN_IDS
    .map((id) => EXPERT_REGISTRY.experts.find((entry) => entry.id === id))
    .filter((entry): entry is ExpertRecord => entry !== undefined)

  const reload = async () => {
    const [teams, experts] = await Promise.all([fetchExpertTeams(), fetchCustomExperts()])
    setUserTeams((current) => current.length === teams.length
      && current.every((entry, index) => {
        const next = teams[index]
        return next !== undefined
          && entry.teamId === next.teamId
          && entry.name === next.name
          && entry.updatedAt === next.updatedAt
          && entry.memberRefs.join(',') === next.memberRefs.join(',')
      }) ? current : teams)
    setCustomExperts((current) => current.length === experts.length
      && current.every((entry, index) => {
        const next = experts[index]
        return next !== undefined
          && entry.expertId === next.expertId
          && entry.name === next.name
          && entry.role === next.role
          && entry.updatedAt === next.updatedAt
      }) ? current : experts)
  }
  useEffect(() => { void reload() }, [])

  const memberOptions = [
    ...EXPERT_REGISTRY.experts.map((expert) => ({ id: expert.id, label: `${expert.title} · ${expert.alias}`, custom: false })),
    ...customExperts.map((entry) => ({ id: entry.expertId, label: `${entry.name} · ${entry.role}`, custom: true })),
  ]
  const memberLabel = (ref: string): { readonly title: string, readonly alias: string } => {
    const builtin = EXPERT_REGISTRY.experts.find((expert) => expert.id === ref)
    if (builtin !== undefined) return { title: builtin.title, alias: builtin.alias }
    const custom = customExperts.find((entry) => entry.expertId === ref)
    if (custom !== undefined) return { title: custom.name, alias: custom.role }
    return { title: ref, alias: '' }
  }
  const memberDisplayName = (ref: string): string => {
    const builtin = EXPERT_REGISTRY.experts.find((expert) => expert.id === ref)
    if (builtin !== undefined) return builtin.alias || builtin.title
    const custom = customExperts.find((entry) => entry.expertId === ref)
    if (custom !== undefined) return custom.name || custom.role
    return ref
  }
  const resolveMemberRecord = (ref: string): ExpertRecord | null => {
    const builtin = EXPERT_REGISTRY.experts.find((expert) => expert.id === ref)
    if (builtin !== undefined) return builtin
    const custom = customExperts.find((entry) => entry.expertId === ref)
    if (custom === undefined) return null
    return {
      id: custom.expertId,
      roleKind: 'AGT',
      group: custom.group,
      alias: custom.name,
      title: custom.role,
      mission: custom.duty,
      personality: custom.style,
      avatar: '',
      designStatus: 'design_only',
    }
  }

  const toggleMember = (id: string) => {
    setMemberIds((current) => current.includes(id) ? current.filter((ref) => ref !== id) : [...current, id])
  }

  const promoteLead = (id: string) => {
    setMemberIds((current) => [id, ...current.filter((ref) => ref !== id)])
  }

  const closeForm = () => {
    setCreateOpen(false)
    setEditingTeamId(null)
    setTeamName('')
    setMemberIds([])
  }

  const startEditTeam = (team: ExpertTeamEntry) => {
    setCreateOpen(false)
    setEditingTeamId(team.teamId)
    setTeamName(team.name)
    setMemberIds([...team.memberRefs])
    setNotice(null)
  }

  const saveTeam = async () => {
    if (busy || teamName.trim() === '' || memberIds.length === 0) return
    setBusy(true)
    setNotice(null)
    const isEdit = editingTeamId !== null
    try {
      const payload = isEdit
        ? { action: 'update', teamId: editingTeamId, name: teamName.trim(), memberRefs: [...memberIds] }
        : { action: 'create', name: teamName.trim(), memberRefs: [...memberIds] }
      const result = await postExpertDirectory('/.sage/teams', payload)
      if (result.state === 'saved') {
        closeForm()
        setNotice(isEdit ? '团队已更新，保存在本机专家目录。' : '团队已创建，保存在本机专家目录。')
        await reload()
      } else {
        setNotice(result.state === 'rejected' ? (result.message ?? (isEdit ? '更新被拒绝' : '创建被拒绝')) : '专家目录暂不可用，请稍后重试。')
      }
    } catch {
      setNotice('专家目录暂不可用，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const promoteTeamLead = async (team: ExpertTeamEntry, memberRef: string) => {
    if (busy || team.memberRefs[0] === memberRef) return
    const nextRefs = [memberRef, ...team.memberRefs.filter((ref) => ref !== memberRef)]
    setBusy(true)
    setNotice(null)
    try {
      const result = await postExpertDirectory('/.sage/teams', { action: 'update', teamId: team.teamId, memberRefs: nextRefs })
      if (result.state === 'saved') {
        const label = memberDisplayName(memberRef)
        setNotice(`已将「${label}」设为「${team.name}」主责专家。`)
        await reload()
      } else {
        setNotice(result.state === 'rejected' ? (result.message ?? '调整主责被拒绝') : '专家目录暂不可用，请稍后重试。')
      }
    } catch {
      setNotice('专家目录暂不可用，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const removeTeam = async (teamId: string) => {
    if (busy) return
    setBusy(true)
    setNotice(null)
    try {
      const result = await postExpertDirectory('/.sage/teams', { action: 'remove', teamId })
      if (result.state === 'saved') {
        if (editingTeamId === teamId) closeForm()
        setNotice('团队已删除。')
        await reload()
      } else {
        setNotice(result.state === 'rejected' ? (result.message ?? '删除被拒绝') : '专家目录暂不可用，请稍后重试。')
      }
    } catch {
      setNotice('专家目录暂不可用，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const formOpen = createOpen || editingTeamId !== null

  return <section className="welcome-content partition-page team-page-root" aria-label="专家团队">
    <PageHeader
      title="专家团队"
      subtitle={`设计目录 · 共 ${String(total)} 位内置专家（管理身份 ${String(managers)} · 岗位专家 ${String(agents)}），不代表权限。`}
      infoTooltip="分组来自注册表的组织事实，不代表权限、在岗状态或已交办任务。自建团队保存在本机专家目录，与内置分组互不影响。"
      infoTooltipLabel="专家团队说明"
      showZone0={false}
      {...(onBack === undefined ? {} : {
        secondaryActions: <Button variant="ghost" aria-label="返回专家目录" onClick={onBack}>返回专家目录</Button>,
      })}
    />
    {signatureChain.length === 0 ? null : (
      <section className="team-chain-banner" aria-label="典型协作编排链">
        <div className="team-chain-track">
          {signatureChain.map((member, idx) => (
            <span key={member.id} className="team-chain-node">
              <span
                className="team-chain-seal expert-mineral-seal is-fallback"
                data-seal-domain={String(resolveExpertSealDomain(member.id))}
                data-avatar-kind="expert"
                aria-hidden="true">
                <span className="expert-seal-glyph">{Array.from(member.alias.trim())[0] ?? '专'}</span>
              </span>
              <span>{member.alias}</span>
              {idx < signatureChain.length - 1 ? <span className="team-chain-arrow" aria-hidden="true">→</span> : null}
            </span>
          ))}
        </div>
        <span className="team-chain-caption">多专家接力编排示意 · 望 → 听 → 律 → 明</span>
      </section>
    )}
    {notice === null ? null : <p className="workspace-note" role="status">{notice}</p>}
    <section className="team-section-card" aria-label="自建团队">
      <div className="team-create-head">
        <h2>自建团队</h2>
        <button type="button" className="text-button" aria-expanded={formOpen}
          onClick={() => {
            if (formOpen) closeForm()
            else {
              setEditingTeamId(null)
              setTeamName('')
              setMemberIds([])
              setCreateOpen(true)
            }
          }}>{formOpen ? '收起' : `新建团队${userTeams.length === 0 ? '' : `（${String(userTeams.length)}）`}`}</button>
      </div>
      {userTeams.length === 0
        ? <p className="partition-row-note">还没有自建团队。成员可从内置专家与自建专家中选择。</p>
        : <ul className="workspace-list partition-list" aria-label="自建团队列表">
          {userTeams.map((team) => {
            const open = openGroup === team.teamId
            const leadRef = team.memberRefs[0]
            const leadName = leadRef === undefined ? null : memberDisplayName(leadRef)
            const enabled = isTeamEnabled(team.teamId)
            return <li key={team.teamId} className="matter-row partition-row team-row">
              <div className="team-seal-stack" aria-hidden="true">
                {team.memberRefs.slice(0, 4).map((ref) => (
                  <span
                    key={ref}
                    className="team-stack-seal expert-mineral-seal is-fallback"
                    data-seal-domain={String(resolveExpertSealDomain(ref))}
                    data-avatar-kind="expert">
                    <span className="expert-seal-glyph">{Array.from(memberDisplayName(ref).trim())[0] ?? '专'}</span>
                  </span>
                ))}
              </div>
              <div className="partition-row-main">
                <strong>{team.name}</strong>
                <small>
                  {leadName === null
                    ? `${String(team.memberRefs.length)} 位成员`
                    : `${String(team.memberRefs.length)} 位成员 · 主责：${leadName}`}
                </small>
              </div>
              <div className="team-row-actions">
                <button
                  type="button"
                  role="switch"
                  className={`switch-pill${enabled ? ' active' : ''}`}
                  aria-checked={enabled}
                  aria-label={`启用团队 ${team.name}`}
                  title={enabled ? `暂停 ${team.name}` : `启用 ${team.name}`}
                  onClick={() => toggleTeamEnabled(team.teamId)}
                />
                <button type="button" className="team-edit-flow-btn" disabled={busy}
                  aria-label={onConvertTeamToPlaybook !== undefined ? `将团队 ${team.name} 转为协作流程` : `编辑编排 ${team.name}`}
                  onClick={() => {
                    if (onConvertTeamToPlaybook !== undefined) {
                      onConvertTeamToPlaybook(team, team.memberRefs.map((ref) => ({ id: ref, ...memberLabel(ref) })))
                    } else {
                      startEditTeam(team)
                    }
                  }}>编辑编排</button>
                <button type="button" className="text-button" aria-label={`展开 ${team.name}`} aria-expanded={open}
                  onClick={() => setOpenGroup(open ? null : team.teamId)}>{open ? '收起' : '展开'}</button>
                <button type="button" className="text-button" disabled={busy} aria-label={`编辑团队 ${team.name}`}
                  onClick={() => startEditTeam(team)}>编辑</button>
                {onStartTeamChat === undefined
                  ? null
                  : <button type="button" className="text-button" aria-label={`与团队 ${team.name} 对话`}
                    onClick={() => onStartTeamChat(team)}>发起会话</button>}
                <button type="button" className="text-button" disabled={busy} aria-label={`删除团队 ${team.name}`}
                  onClick={() => { void removeTeam(team.teamId) }}>删除</button>
              </div>
              {open
                ? <ul className="workspace-list team-members" aria-label={`${team.name} 成员`}>
                  {team.memberRefs.map((ref, idx) => {
                    const member = memberLabel(ref)
                    const record = onOpenExpert === undefined ? null : resolveMemberRecord(ref)
                    return <li key={ref} className="matter-row">
                      <ExpertPortrait expertId={ref} alias={member.alias || member.title} size={20} />
                      <span>{member.title}</span>
                      {member.alias === '' ? null : <small>{member.alias}</small>}
                      {idx === 0 ? <span className="control-item-badge team-lead-badge">主责</span> : null}
                      {idx > 0 ? (
                        <button type="button" className="text-button" disabled={busy}
                          aria-label={`设 ${memberDisplayName(ref)} 为 ${team.name} 主责`}
                          onClick={() => { void promoteTeamLead(team, ref) }}>设为主责</button>
                      ) : null}
                      {record === null || onOpenExpert === undefined
                        ? null
                        : <button type="button" className="text-button" aria-label={`查看 ${record.alias} 资料`} onClick={() => onOpenExpert(record)}>资料</button>}
                    </li>
                  })}
                </ul>
                : null}
            </li>
          })}
        </ul>}
      {formOpen
        ? <div className="team-create-form" aria-label={editingTeamId === null ? '新建自建团队表单' : '编辑自建团队表单'}>
          <label className="team-create-field">
            <span>团队名称</span>
            <input type="text" value={teamName} maxLength={60} placeholder="例如：新品上市攻坚组"
              onChange={(event) => setTeamName(event.currentTarget.value)} />
          </label>
          {memberIds.length === 0 ? null : (
            <div className="team-selected-strip" aria-label="已选成员与主责顺序">
              {memberIds.map((id, idx) => {
                const label = memberDisplayName(id)
                return idx === 0 ? (
                  <span key={id} className="control-item-badge team-lead-badge">{`主责：${label}`}</span>
                ) : (
                  <button key={id} type="button" className="sg-facet-chip" disabled={busy}
                    onClick={() => promoteLead(id)}>{`${label} · 设为主责`}</button>
                )
              })}
            </div>
          )}
          <fieldset className="team-member-picker">
            <legend>成员（内置 {String(EXPERT_REGISTRY.experts.length)} 位 · 自建 {String(customExperts.length)} 位）</legend>
            {memberOptions.map((option) => <label key={option.id} className="team-member-option">
              <input type="checkbox" checked={memberIds.includes(option.id)} onChange={() => toggleMember(option.id)} />
              <span>{option.label}{option.custom ? '（自建）' : ''}</span>
            </label>)}
          </fieldset>
          <div className="team-create-actions">
            <button type="button" className="sg-button" disabled={busy || teamName.trim() === '' || memberIds.length === 0}
              onClick={() => { void saveTeam() }}>{busy ? '保存中…' : editingTeamId === null ? '创建团队' : '保存修改'}</button>
            <button type="button" className="text-button" disabled={busy} onClick={closeForm}>取消</button>
            <span className="partition-row-note">{memberIds.length === 0 ? '至少选择一位成员' : `已选 ${String(memberIds.length)} 位`}</span>
          </div>
        </div>
        : null}
    </section>
    <section className="team-section-card" aria-label="内置经营域分组">
      <ul className="workspace-list partition-list" aria-label="专家分组">
        {groups.map(group => {
          const open = openGroup === group.name
          const enabled = isTeamEnabled(group.name)
          return <li key={group.name} className="matter-row partition-row team-row">
            <div className="team-seal-stack" aria-hidden="true">
              {group.members.slice(0, 4).map((member) => (
                <span
                  key={member.id}
                  className="team-stack-seal expert-mineral-seal is-fallback"
                  data-seal-domain={String(resolveExpertSealDomain(member.id))}
                  data-avatar-kind="expert">
                  <span className="expert-seal-glyph">{Array.from(member.alias.trim())[0] ?? '专'}</span>
                </span>
              ))}
            </div>
            <div className="partition-row-main">
              <strong>{group.name}</strong>
              <small>{`${String(group.members.length)} 位`}</small>
            </div>
            <div className="team-row-actions">
              <button
                type="button"
                role="switch"
                className={`switch-pill${enabled ? ' active' : ''}`}
                aria-checked={enabled}
                aria-label={`启用分组 ${group.name}`}
                title={enabled ? `暂停 ${group.name}` : `启用 ${group.name}`}
                onClick={() => toggleTeamEnabled(group.name)}
              />
              <button type="button" className="team-edit-flow-btn"
                aria-label={`编辑编排 ${group.name}`}
                onClick={() => {
                  const seedTeam: ExpertTeamEntry = {
                    teamId: `BUILTIN-${group.name}`,
                    name: group.name,
                    memberRefs: group.members.map((member) => member.id),
                    createdAt: '',
                    updatedAt: '',
                  }
                  if (onConvertTeamToPlaybook !== undefined) {
                    onConvertTeamToPlaybook(seedTeam, group.members.map((member) => ({ id: member.id, title: member.title, alias: member.alias })))
                  } else {
                    setOpenGroup(open ? null : group.name)
                  }
                }}>编辑编排</button>
              <button type="button" className="text-button" aria-label={`展开 ${group.name}`} aria-expanded={open}
                onClick={() => setOpenGroup(open ? null : group.name)}>{open ? '收起' : '展开'}</button>
            </div>
            {open
              ? <ul className="workspace-list team-members" aria-label={`${group.name} 成员`}>
                {group.members.map(member => <li key={member.id} className="matter-row">
                  <ExpertPortrait expertId={member.id} alias={member.alias} fallbackUrl={member.avatar} size={20} />
                  <span>{member.title}</span>
                  <small>{member.alias}</small>
                  {onOpenExpert === undefined
                    ? null
                    : <button type="button" className="text-button" aria-label={`查看 ${member.alias} 资料`} onClick={() => onOpenExpert(member)}>资料</button>}
                </li>)}
              </ul>
              : null}
          </li>
        })}
      </ul>
    </section>
  </section>
}

const COLLAB_EDGE_KIND_LABEL = {
  'executed-handoff': '运行交接',
  'executed-collaborates': '运行协作',
  handoff: '声明交接',
  collaborates: '声明协作',
} as const

export function ExpertNetworkPage({ onOpenExpert, onBack }: { readonly onOpenExpert?: (expert: ExpertRecord) => void; readonly onBack?: () => void }): ReactNode {
  const groups = groupsOf(EXPERT_REGISTRY.experts)
  const managers = EXPERT_REGISTRY.experts.filter(expert => expert.roleKind === 'MGT')
  const [graph, setGraph] = useState<DesktopKnowledgeGraph | null>(null)
  useEffect(() => {
    let cancelled = false
    void fetchKnowledgeGraph().then((res) => { if (!cancelled) setGraph(res) })
    return () => { cancelled = true }
  }, [])

  const resolveExpertAlias = (nodeId: string): string => {
    if (graph?.state === 'read') {
      const found = graph.expertNodes.find((n) => n.nodeId === nodeId)
      if (found !== undefined) return `${found.alias}（${found.title}）`
    }
    const rawId = nodeId.startsWith('expert:') ? nodeId.slice('expert:'.length) : nodeId
    const builtin = EXPERT_REGISTRY.experts.find((e) => e.id === rawId)
    return builtin !== undefined ? `${builtin.alias}（${builtin.title}）` : rawId
  }
  const collabEdges = graph?.state === 'read' ? graph.collaborationEdges : []

  return <section className="welcome-content partition-page" aria-label="专家协作网络">
    <PageHeader
      title="专家协作网络"
      subtitle="管理身份与各经营域的对应关系，以及运行时与事项协作记录。"
      {...(onBack === undefined ? {} : {
        secondaryActions: <Button variant="ghost" aria-label="返回专家目录" onClick={onBack}>返回专家目录</Button>,
      })}
    />
    <p className="workspace-note" role="status">
      下方按店铺经营领域列出专家分工；多人协作流程跑通后，真实交接记录会显示在这里。
    </p>
    <section className="usage-card" aria-label="真实协作记录">
      <h2>真实协作记录</h2>
      {collabEdges.length === 0
        ? <p className="partition-row-note">还没有协作交接记录。运行多专家协作流程后，这里会记录专家之间的配合情况。</p>
        : <ul className="workspace-list" aria-label="协作边记录列表">
          {collabEdges.map((edge) => <li key={`${edge.fromId}-${edge.toId}-${edge.kind}`} className="matter-row partition-row">
            <div className="partition-row-main">
              <strong>{`${resolveExpertAlias(edge.fromId)} → ${resolveExpertAlias(edge.toId)}`}</strong>
              <small>{`${COLLAB_EDGE_KIND_LABEL[edge.kind]} · 累计 ${String(edge.count)} 次 · 来源 ${edge.sources.join(', ')}`}</small>
            </div>
            <span className="control-item-badge">{COLLAB_EDGE_KIND_LABEL[edge.kind]}</span>
          </li>)}
        </ul>}
    </section>
    <section className="usage-card" aria-label="管理身份">
      <h2>管理身份</h2>
      <ul className="workspace-list" aria-label="管理身份列表">
        {managers.map(manager => <li key={manager.id} className="matter-row">
          <span>{manager.title}</span>
          <small>{manager.alias}</small>
          {onOpenExpert === undefined
            ? null
            : <button type="button" className="text-button" aria-label={`查看 ${manager.alias} 资料`} onClick={() => onOpenExpert(manager)}>资料</button>}
        </li>)}
      </ul>
    </section>
    <section className="usage-card" aria-label="经营域">
      <h2>经营域</h2>
      <ul className="workspace-list" aria-label="经营域列表">
        {groups.filter(group => group.name !== UNGROUPED_LABEL).map(group => <li key={group.name} className="matter-row partition-row">
          <div className="partition-row-main">
            <strong>{group.name}</strong>
            <small>{group.members.map(member => member.alias).join(' · ')}</small>
          </div>
          <Icon name="expert" size={16} />
        </li>)}
      </ul>
    </section>
  </section>
}
