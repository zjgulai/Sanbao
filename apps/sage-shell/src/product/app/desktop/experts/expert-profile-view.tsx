import { useEffect, useState, type ReactNode } from 'react'

import { resolveExpertSealDomain } from '../../../experts/expert-seal-palette.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import { presetSkillHasBody } from '../../../experts/preset-skill-bodies.js'
import { resolveExpertToolPolicy, toolCategoryOf } from '../../../experts/expert-tool-policy.js'
import { deriveExpertDeliverableWorkflow, type ExpertDeliverableWorkflow } from '../../../commerce/overseas-commerce-engine.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { listScenariosForExpert } from '../../../../domain/business-scenarios-catalog.js'
import { listWorkbenchesForExpert } from '../../../../domain/evo-registry.js'
import { createDesktopKnowledgeBase, type DesktopMatterList, type DesktopReadoutKnowledge } from '../client/client.js'
import { fetchKnowledgeGraph, type DesktopGraphComputedEdge, type GraphComputedEdgeKind } from '../knowledge/graph-directory.js'
import type { DesktopMcpServer } from '../extensions/mcp-actions.js'
import { openDesktopExternalLink } from '../session/governance.js'
import { resolveExpertAvatarUrl, useActiveSageStyle } from '../ui/expert-avatar.js'
import { useDesktopCopy, useDesktopLocale } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { fetchCustomExperts, postExpertDirectory, type CustomExpertEntry } from './expert-directory.js'
import { buildExpertKnowledgePanelModel, resolveActiveExpertKnowledgeBaseIds } from './expert-kb-bridge.js'
import { ExpertKnowledgePanel, expertKnowledgeBindingState } from './expert-knowledge-panel.js'
import type { DesktopAgentPresetMetrics } from '../settings/route-metrics-parsers.js'
import { EXPERT_RUNTIME_LABEL, expertRuntimeState, resolveExpertPresetMetric, type DesktopExpertRoster } from './expert-runtime-state.js'

export const KIND_LABEL: Record<ExpertRecord['roleKind'], string> = { MGT: '管理身份', AGT: '岗位专家' }

// Frame 28: the profile keeps 资料概览 as the landing tab and puts the registry's group relations
// on the same page, instead of sending the reader back out to the standalone 协作网络 page.
const PROFILE_TABS = [
  { id: 'overview', label: '资料概览' },
  { id: 'network', label: '协作网络' },
] as const
export type ProfileTab = (typeof PROFILE_TABS)[number]['id']

export function splitTraits(personality: string): readonly string[] {
  return personality
    .split(/[、，,/\s]+/u)
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

const COLLAB_EDGE_LABELS: Readonly<Record<GraphComputedEdgeKind, string>> = {
  handoff: '交接计划',
  'executed-handoff': '实测交接',
  collaborates: '共评协作',
  'executed-collaborates': '实测协同',
}

/** 33: canonical 53-seat collaborator partner IDs matching Stitch 2.7 (`律·律衡 / 听·听澜 / 译·译境 / 知·知量`). */
const CANONICAL_PARTNER_IDS = ['AGT-043', 'AGT-006', 'AGT-028', 'AGT-016'] as const

const FLAT_SECTION_STYLE = {
  borderTop: '1px solid var(--sage-border-tertiary)',
  paddingTop: 14,
  marginTop: 14,
} as const

const AVATAR_CHAR_STYLE = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 'var(--sage-fs-sm)',
  fontWeight: 600,
  flexShrink: 0,
} as const

const PARTITION_LABELS: Readonly<Record<'action' | 'in-progress' | 'acceptance', string>> = {
  action: '收件待办',
  'in-progress': '进行中',
  acceptance: '待验收成果',
}

export interface ExpertProfileViewProps {
  readonly expert: ExpertRecord
  readonly directoryExperts: readonly ExpertRecord[]
  readonly customExperts: readonly CustomExpertEntry[]
  readonly customIds: ReadonlySet<string>
  readonly profileTab: ProfileTab
  readonly onProfileTabChange: (tab: ProfileTab) => void
  readonly onBack: () => void
  readonly onSelectPeer: (peerId: string) => void
  readonly promptText: string
  readonly expertRoster?: DesktopExpertRoster
  readonly agentPresetMetrics?: DesktopAgentPresetMetrics | null
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers: readonly DesktopMcpServer[]
  readonly matterList?: DesktopMatterList
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onStartChat?: (expert: ExpertRecord, promptText: string, agentPreset?: string, boundBaseIds?: readonly string[]) => void
  readonly onStartDeliverableWorkflow?: (expert: ExpertRecord, workflow: ExpertDeliverableWorkflow) => void
  readonly onKnowledgeChanged?: () => void
  readonly onOpenConnectorSetup?: (baseId: string) => void
  readonly onCustomExpertsChanged: (rows: readonly CustomExpertEntry[]) => void
}

/** SUI-09: extracted expert profile and collaboration-network subview from `experts.tsx`. */
export function ExpertProfileView({
  expert,
  directoryExperts,
  customExperts,
  customIds,
  profileTab,
  onProfileTabChange,
  onBack,
  onSelectPeer,
  promptText,
  expertRoster,
  agentPresetMetrics,
  readoutKnowledge,
  mcpServers,
  matterList,
  onOpenMatter,
  onStartChat,
  onStartDeliverableWorkflow,
  onKnowledgeChanged,
  onOpenConnectorSetup,
  onCustomExpertsChanged,
}: ExpertProfileViewProps): ReactNode {
  const locale = useDesktopLocale()
  const copy = useDesktopCopy()
  const activeStyle = useActiveSageStyle()
  const scenarioBindings = listScenariosForExpert(expert.id)
  const workbenchBindings = listWorkbenchesForExpert(expert.id)
  const [customEditing, setCustomEditing] = useState(false)
  const [customEditDraft, setCustomEditDraft] = useState<{ readonly name: string; readonly role: string; readonly duty: string }>({ name: '', role: '', duty: '' })
  const [customBusy, setCustomBusy] = useState(false)
  const [customNotice, setCustomNotice] = useState<string | null>(null)
  const [workbenchNotice, setWorkbenchNotice] = useState<string | null>(null)
  const [kbErrors, setKbErrors] = useState<Readonly<Record<string, { readonly message: string; readonly code?: string }>>>({})
  const [collabState, setCollabState] = useState<
    | 'idle'
    | 'loading'
    | 'unavailable'
    | { readonly state: 'read'; readonly edges: readonly DesktopGraphComputedEdge[] }
  >('idle')

  useEffect(() => {
    if (profileTab !== 'network') return
    let cancelled = false
    setCollabState('loading')
    void fetchKnowledgeGraph().then((graph) => {
      if (cancelled) return
      if (graph.state !== 'read') {
        setCollabState('unavailable')
        return
      }
      const expertNodeId = `expert:${expert.id}`
      const matching = graph.collaborationEdges.filter((edge) =>
        edge.fromId === expertNodeId || edge.toId === expertNodeId
        || edge.fromId === expert.id || edge.toId === expert.id)
      setCollabState({ state: 'read', edges: matching })
    }).catch(() => {
      if (!cancelled) setCollabState('unavailable')
    })
    return () => { cancelled = true }
  }, [profileTab, expert.id])
  const clearKbError = (baseId: string) => setKbErrors((prev) => {
    if (!(baseId in prev)) return prev
    const next = { ...prev }
    delete next[baseId]
    return next
  })
  const setKbError = (baseId: string, message: string, code?: string) => setKbErrors((prev) => ({
    ...prev,
    [baseId]: code === undefined ? { message } : { message, code },
  }))

  const traits = splitTraits(expert.personality)
  const presetMetric = resolveExpertPresetMetric(expert.id, agentPresetMetrics)
  const selectedBoundKbIds = resolveActiveExpertKnowledgeBaseIds(expert.id, readoutKnowledge)
  const kbModel = buildExpertKnowledgePanelModel(expert.id, readoutKnowledge, mcpServers)
  const expertConnectorBindings = kbModel.bindings.filter((binding) => binding.kind === 'mcp')
  const kbStateCounts = kbModel.bindings.reduce(
    (counts, binding) => { counts[expertKnowledgeBindingState(binding)] += 1; return counts },
    { recommended_unconnected: 0, bound_unavailable: 0, bound_queryable: 0 },
  )
  const coreSkillCount = EXPERT_PRESET_BUNDLES[expert.id]?.coreSkills.length ?? 0
  const coreSkillBodyCount = (EXPERT_PRESET_BUNDLES[expert.id]?.coreSkills ?? []).filter((skillId) => presetSkillHasBody(skillId)).length
  const customEntry = customIds.has(expert.id) ? customExperts.find((item) => item.expertId === expert.id) : undefined
  const relatedMatters = matterList?.state === 'read'
    ? matterList.items.filter((item) =>
        (item.expertIds?.includes(expert.id) ?? false)
        || item.title.includes(expert.alias)
        || item.title.includes(expert.title)).slice(0, 5)
    : []
  const peers = directoryExperts.filter(peer => peer.id !== expert.id
    && (expert.group === null ? peer.roleKind === 'MGT' : peer.group === expert.group))
  const canonicalPartners = CANONICAL_PARTNER_IDS
    .filter((id) => id !== expert.id)
    .map((id) => directoryExperts.find((entry) => entry.id === id))
    .filter((entry): entry is ExpertRecord => entry !== undefined)

  return <section className="experts-page sg-profile-page" aria-label="专家">
    <header className="sg-pagehead">
      <nav className="sg-breadcrumbs" aria-label="面包屑">
        <button type="button" className="text-button sg-breadcrumb-back" aria-label="返回专家目录"
          onClick={onBack}>
          <Icon name="back" size={16} />专家
        </button>
        <Icon name="right" size={16} />
        <span aria-current="page">专家资料</span>
      </nav>
    </header>
    <div className="sg-profile-scroll">
      <div className="page-tabs" role="tablist" aria-label="专家资料视图" onKeyDown={handleTablistKeyDown}>
        {PROFILE_TABS.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={profileTab === tab.id}
          id={`expert-profile-tab-${tab.id}`} aria-controls="expert-profile-panel"
          tabIndex={profileTab === tab.id ? 0 : -1}
          className={profileTab === tab.id ? 'active' : ''} onClick={() => onProfileTabChange(tab.id)}>{tab.label}</button>)}
      </div>
      <TabPanel id="expert-profile-panel" labelledBy={`expert-profile-tab-${profileTab}`}>
      {profileTab === 'network'
        ? <>
          <section className="sg-card" aria-label={`${expert.alias} 近90天实测协作`}>
            <span className="sg-badge">近 90 天实测协作</span>
            <h2>协作与交接记录</h2>
            {collabState === 'loading' || collabState === 'idle'
              ? <p className="sg-help">正在读取近 90 天实测协作记录…</p>
              : collabState === 'unavailable'
                ? <p className="sg-help">协作图谱暂不可用，下方仍显示同组静态同事关系。</p>
                : collabState.edges.length === 0
                  ? <p className="sg-help">近 90 天暂无实测协作交接记录。</p>
                  : <ul className="sg-profile-list" aria-label="近90天实测协作记录">
                    {collabState.edges.map((edge, idx) => {
                      const rawSelf = `expert:${expert.id}`
                      const rawOther = edge.fromId === rawSelf || edge.fromId === expert.id ? edge.toId : edge.fromId
                      const otherId = rawOther.replace(/^expert:/u, '')
                      const matched = directoryExperts.find((item) => item.id === otherId)
                      return <li key={`${edge.kind}:${otherId}:${String(idx)}`}>
                        <span>{String(idx + 1).padStart(2, '0')}</span>
                        <div>
                          <strong>{matched !== undefined ? `${matched.alias} · ${matched.title}` : otherId}</strong>
                          <p>{`${COLLAB_EDGE_LABELS[edge.kind]} · ${String(edge.count)} 次 · 最近 ${edge.lastSeenAt.slice(0, 10)}`}</p>
                        </div>
                        {matched !== undefined
                          ? <button type="button" className="text-button" aria-label={`切换到 ${matched.alias} 的资料`}
                            onClick={() => onSelectPeer(matched.id)}>资料</button>
                          : null}
                      </li>
                    })}
                  </ul>}
          </section>
          <section className="sg-card" aria-label={`${expert.alias} 协作网络`}>
            <span className="sg-badge">协作网络</span>
            <h2>{expert.group === null ? '管理身份同事' : `${expert.group} · 同事`}</h2>
            <p>同组关系来自注册表的分组字段；这不代表运行时协作，也不代表已交办任务。</p>
            <div className="sg-divider" />
            <ul className="sg-profile-list" aria-label="协作网络同事">
              {peers.map((peer) => <li key={peer.id} data-collaborator-id={peer.id}>
                <span className="expert-avatar-initial expert-mineral-seal" data-seal-domain={String(resolveExpertSealDomain(peer.id))} style={AVATAR_CHAR_STYLE} aria-hidden="true">{peer.alias.slice(0, 1)}</span>
                <div><strong>{`${peer.alias} · ${peer.title}`}</strong><p>{KIND_LABEL[peer.roleKind]}</p></div>
                <button type="button" className="text-button" aria-label={`切换到 ${peer.alias} 的资料`}
                  onClick={() => onSelectPeer(peer.id)}>资料</button>
              </li>)}
            </ul>
          </section>
        </>
        : <>
      <section className="sg-profile-hero" aria-label={`${expert.alias} 资料概览`}>
        {customIds.has(expert.id)
          ? <span className="expert-avatar-initial expert-avatar-initial--128 expert-mineral-seal" data-seal-domain={String(resolveExpertSealDomain(expert.id))} aria-hidden="true">{expert.alias.slice(0, 1)}</span>
          : <img className="expert-avatar sg-avatar--128 expert-mineral-seal" data-seal-domain={String(resolveExpertSealDomain(expert.id))} src={resolveExpertAvatarUrl(expert.id, activeStyle, expert.avatar)} alt={expert.alias} width={128} height={128} />}
        <div className="sg-profile-identity">
          <p className="sg-profile-kicker">{customIds.has(expert.id) ? '自建专家' : KIND_LABEL[expert.roleKind]}{expert.group === null || customIds.has(expert.id) ? '' : ` · ${expert.group}`}</p>
          <span className="sg-tag expert-runtime-tag" data-runtime-state={expertRuntimeState(expert.id, expertRoster)}>{EXPERT_RUNTIME_LABEL[expertRuntimeState(expert.id, expertRoster)]}</span>
          {isMgtAdvisoryRef(expert.id) ? <span className="sg-tag" data-mgt-advisory="true">{copy.experts.mgtAdvisoryBadge}</span> : null}
          <h1>{expert.title}</h1>
          <p className="sg-profile-name">{expert.alias}</p>
          <div className="sg-traits" aria-label="工作风格">
            {traits.map((trait) => <span key={trait} className="sg-tag">{trait}</span>)}
          </div>
        </div>
        <button type="button" className="sg-button"
          aria-label={`与 ${expert.alias} 对话`}
          aria-describedby="expert-catalogue-note"
          disabled={onStartChat === undefined}
          onClick={() => onStartChat?.(expert, promptText, EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(selectedBoundKbIds.length === 0 ? [] : [selectedBoundKbIds]))}>
          <Icon name="chat" size={18} />对话
        </button>
        {customIds.has(expert.id)
          ? <div className="page-tools">
            <button type="button" className="text-button" aria-label={`编辑自建专家 ${expert.alias}`} disabled={customBusy}
              onClick={() => {
                setCustomEditDraft({ name: expert.alias, role: expert.title, duty: expert.mission })
                setCustomEditing((open) => !open)
                setCustomNotice(null)
              }}>{customEditing ? '取消编辑' : '编辑资料'}</button>
            <button type="button" className="text-button danger-button" aria-label={`删除自建专家 ${expert.alias}`} disabled={customBusy}
              onClick={() => {
                setCustomBusy(true)
                setCustomNotice(null)
                void postExpertDirectory('/.sage/experts', { action: 'remove', expertId: expert.id }).then(async (res) => {
                  setCustomBusy(false)
                  if (res.state === 'saved') {
                    onCustomExpertsChanged(await fetchCustomExperts())
                    onBack()
                  } else {
                    setCustomNotice(res.message ?? '删除未完成：该专家可能仍被团队引用。')
                  }
                }).catch(() => { setCustomBusy(false); setCustomNotice('删除未完成。') })
              }}>删除专家</button>
          </div>
          : null}
      </section>
      {customNotice !== null ? <p className="workspace-note" role="status">{customNotice}</p> : null}
      {customEditing && customIds.has(expert.id)
        ? <section className="sg-card" aria-label="编辑自建专家资料">
          <label className="new-matter-field">专家名称
            <input aria-label="编辑专家名称" value={customEditDraft.name}
              onChange={(event) => setCustomEditDraft((prev) => ({ ...prev, name: event.currentTarget.value }))} />
          </label>
          <label className="new-matter-field">岗位名称
            <input aria-label="编辑岗位名称" value={customEditDraft.role}
              onChange={(event) => setCustomEditDraft((prev) => ({ ...prev, role: event.currentTarget.value }))} />
          </label>
          <label className="new-matter-field">职责描述
            <textarea aria-label="编辑职责描述" rows={2} value={customEditDraft.duty}
              onChange={(event) => setCustomEditDraft((prev) => ({ ...prev, duty: event.currentTarget.value }))} />
          </label>
          <div className="page-tools">
            <button type="button" className="text-button" aria-label="保存自建专家修改"
              disabled={customBusy || customEditDraft.name.trim() === '' || customEditDraft.role.trim() === '' || customEditDraft.duty.trim() === ''}
              onClick={() => {
                setCustomBusy(true)
                setCustomNotice(null)
                void postExpertDirectory('/.sage/experts', {
                  action: 'update',
                  expertId: expert.id,
                  name: customEditDraft.name.trim(),
                  role: customEditDraft.role.trim(),
                  duty: customEditDraft.duty.trim(),
                }).then(async (res) => {
                  setCustomBusy(false)
                  if (res.state === 'saved') {
                    setCustomEditing(false)
                    onCustomExpertsChanged(await fetchCustomExperts())
                    setCustomNotice('已保存专家资料。')
                  } else {
                    setCustomNotice(res.message ?? '保存未完成。')
                  }
                }).catch(() => { setCustomBusy(false); setCustomNotice('保存未完成。') })
              }}>保存修改</button>
          </div>
        </section>
        : null}
      <div className="sg-profile-layout">
        <div className="sg-mcp-v2">
        <section className="expert-metrics-strip" aria-label="专家能力与实绩概览">
          <h2>能力与实绩概览</h2>
          <dl className="expert-metrics-grid">
            <div><dt>运行轮次</dt><dd>{presetMetric !== null ? String(presetMetric.turns) : '未观测'}</dd></div>
            <div><dt>可执行技能</dt><dd>{customIds.has(expert.id) ? `${String(customEntry?.skills.length ?? 0)} 项` : `${String(coreSkillBodyCount)} / ${String(coreSkillCount)}`}</dd></div>
            <div><dt>已绑知识库</dt><dd>{`${String(selectedBoundKbIds.length)} 座`}</dd></div>
            <div><dt>关联事项</dt><dd>{matterList?.state === 'read' ? `${String(relatedMatters.length)} 项` : '未读取'}</dd></div>
          </dl>
        </section>
        {presetMetric !== null && presetMetric.turns > 0
          ? <section className="expert-metrics-strip" aria-label="运行指标" style={FLAT_SECTION_STYLE}>
            <h2>运行指标</h2>
            <dl className="expert-metrics-grid">
              <div><dt>运行轮次</dt><dd>{String(presetMetric.turns)}</dd></div>
              <div><dt>异常轮次</dt><dd>{String(presetMetric.failedTurns)}</dd></div>
              <div><dt>累计输入</dt><dd>{presetMetric.inputTokens.toLocaleString('zh-CN')}</dd></div>
              <div><dt>累计输出</dt><dd>{presetMetric.outputTokens.toLocaleString('zh-CN')}</dd></div>
              <div><dt>缓存命中</dt><dd>{presetMetric.cacheReadTokens.toLocaleString('zh-CN')}</dd></div>
            </dl>
          </section>
          : null}
        <section aria-label="专家三元组装边界" data-expert-assembly="three-part" style={FLAT_SECTION_STYLE}>
          <p className="sg-help">专家三元组装边界：岗位 SOP 职责 + 岗位默认知识库（解绑不删库）+ 声明取用的扩展能力（已选择 ≠ 已加载）。</p>
          <div data-assembly-boundary="sop" style={FLAT_SECTION_STYLE}>
            <h2>1. 岗位 SOP 职责</h2>
            <p>{expert.mission}</p>
            <ul className="sg-profile-list">
              <li><span>01</span><div><strong>先明确目标与边界</strong><p>先确认目标、约束与可用资料，再组织需要讨论的事项。</p></div></li>
              <li><span>02</span><div><strong>让依据与取舍清晰可见</strong><p>保留关键信息来源，将假设、依据与待确认内容分开呈现。</p></div></li>
              <li><span>03</span><div><strong>形成便于继续推进的结果</strong><p>用结论、备选方案和下一步清单组织交付内容。</p></div></li>
            </ul>
          </div>
          <div data-assembly-boundary="kb" style={FLAT_SECTION_STYLE}>
            <h2>2. 岗位默认知识库</h2>
            <p className="sg-help">解绑不删库 · 运行时与组织授权取交集；支持按角色持续沉淀。</p>
            {EXPERT_PRESET_BUNDLES[expert.id] !== undefined
              ? <p className="sg-help">推荐未接入 {String(kbStateCounts.recommended_unconnected)} · 已绑定不可用 {String(kbStateCounts.bound_unavailable)} · 已绑定可查询 {String(kbStateCounts.bound_queryable)}</p>
              : null}
            {customIds.has(expert.id) && (customEntry?.knowledge ?? '').trim() !== ''
              ? <p>{customEntry?.knowledge}</p>
              : null}
          </div>
          <div data-assembly-boundary="ext" style={FLAT_SECTION_STYLE}>
            <h2>3. 声明取用的扩展能力</h2>
            <p className="sg-help">已选择 ≠ 已加载（按需加载）{EXPERT_PRESET_BUNDLES[expert.id] !== undefined ? ` · Preset ${EXPERT_PRESET_BUNDLES[expert.id]!.presetId} · 技能 ${String(coreSkillCount)} 项（有正文 ${String(coreSkillBodyCount)} 项）` : ''}</p>
            {EXPERT_PRESET_BUNDLES[expert.id] !== undefined
              ? <>
                <div className="sg-traits" aria-label="专属技能包">
                  {EXPERT_PRESET_BUNDLES[expert.id]!.coreSkills.map((sk) => {
                    const hasBody = presetSkillHasBody(sk)
                    return <button key={sk} type="button" className="sg-tag text-button"
                      data-skill-body={hasBody ? 'body' : 'declaration-only'}
                      aria-label={hasBody ? `选用专家技能 ${sk}` : `${sk} 仅声明，无正文，不能使用`}
                      title={hasBody ? undefined : '该技能只有声明与 SOP 简报，没有可加载的正文'}
                      disabled={onStartChat === undefined || !hasBody}
                      onClick={() => onStartChat?.(expert, `[/skill:${sk}] ${promptText}`, EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(selectedBoundKbIds.length === 0 ? [] : [selectedBoundKbIds]))}>{hasBody ? sk : `${sk} · 仅声明`}</button>
                  })}
                </div>
                <h3 style={{ marginTop: 12, fontSize: 'var(--sage-fs-body-sm)' }}>汇总所需连接</h3>
                {expertConnectorBindings.length === 0
                  ? <p className="sg-help">未声明外部连接；运行时只使用本次任务指定的资料与内置工具。</p>
                  : <ul className="sg-list" aria-label="汇总所需连接">
                    {expertConnectorBindings.map((binding) => {
                      const connected = binding.configured && binding.mountState === 'mounted'
                      return <li key={binding.baseId} className="matter-row" data-connector-state={connected ? 'connected' : 'disconnected'}>
                        <span className="sg-count-badge sg-count-badge-brand">{connected ? '已连' : '未连'}</span>
                        <div><strong>{binding.name}</strong><p>{connected ? `${String(binding.toolCount ?? 0)} 个工具可用` : '尚未授权或未挂载，使用前需连接'}</p></div>
                        {!connected && onOpenConnectorSetup !== undefined
                          ? <button type="button" className="sg-inline-notice-action" aria-label={`去连接器处理 ${binding.name}`}
                            onClick={() => onOpenConnectorSetup(binding.baseId)}>去连接器</button>
                          : null}
                      </li>
                    })}
                  </ul>}
              </>
              : null}
            {customIds.has(expert.id)
              ? (() => {
                  const skills = customEntry?.skills ?? []
                  const tools = customEntry?.tools ?? []
                  const knowledge = customEntry?.knowledge ?? ''
                  if (skills.length === 0 && tools.length === 0 && knowledge.trim() === '') return null
                  const runtimePolicy = customEntry === undefined ? null : resolveExpertToolPolicy({ declaredCategories: tools.map(toolCategoryOf).filter((category): category is string => category !== null) })
                  return <>
                    {skills.length === 0 ? null : <div className="sg-traits" aria-label="自建技能">{skills.map((sk) => <span key={sk} className="sg-tag">{sk}</span>)}</div>}
                    {tools.length === 0 ? null : <div className="sg-traits" aria-label="工具与连接">{tools.map((tool) => <span key={tool} className="sg-tag">{tool}</span>)}</div>}
                    <small className="sg-help">{`运行时已接入上下文：技能 ${String(skills.length)} 项${runtimePolicy === null ? '' : ` · 工具权限档「${runtimePolicy.label}」`}${knowledge.trim() === '' ? '' : ' · 知识范围已按隔离引用注入'}`}</small>
                  </>
                })()
              : null}
          </div>
          {canonicalPartners.length > 0
            ? <div data-collaborator-network="overview" style={FLAT_SECTION_STYLE}>
              <h2>协作网络</h2>
              <p className="sg-help">常驻协同专家（来自 53 席注册表）；实测交接记录请切换至「协作网络」页签查看。</p>
              <ul className="sg-profile-list" aria-label="常驻协作专家">
                {canonicalPartners.map((partner) => (
                  <li key={partner.id} data-collaborator-id={partner.id}>
                    <span className="expert-avatar-initial expert-mineral-seal" data-seal-domain={String(resolveExpertSealDomain(partner.id))} style={AVATAR_CHAR_STYLE} aria-hidden="true">{partner.alias.slice(0, 1)}</span>
                    <div><strong>{`${partner.alias} · ${partner.title}`}</strong><p>{partner.group ?? KIND_LABEL[partner.roleKind]}</p></div>
                    <button type="button" className="text-button" aria-label={`切换到 ${partner.alias} 的资料`}
                      onClick={() => onSelectPeer(partner.id)}>资料</button>
                  </li>
                ))}
              </ul>
            </div>
            : null}
        </section>
        {scenarioBindings.length > 0
          ? <section className="sg-card" aria-label={copy.scenarios.frequentScenariosLabel}>
            <h2>{copy.scenarios.frequentScenariosLabel}</h2>
            <p className="sg-help">
              {locale === 'en'
                ? 'Canonical business scenarios and focus areas owned or co-worked by this expert.'
                : '按《经营场景对应表》聚合该专家牵头或协作的场景及细分方向，点击可直接带场景起盘。'}
            </p>
            <div className="sg-traits" aria-label={locale === 'en' ? 'Expert scenario tags' : '专家参与场景标签'}>
              {scenarioBindings.map((binding) => {
                const scenarioTitle = locale === 'en' ? binding.category.nameEn : binding.category.nameZh
                const roleLabel = binding.role === 'lead'
                  ? (locale === 'en' ? 'Lead' : '牵头')
                  : (locale === 'en' ? 'Co-work' : '协作')
                const focusPreview = binding.focusAreas.slice(0, 3).map((area) => (locale === 'en' ? area.nameEn : area.nameZh)).join(' · ')
                const scenarioPrompt = `请以「${expert.title}（${expert.alias}）」围绕经营场景「${binding.category.nameZh}」（重点细分：${focusPreview}）梳理当前目标、所需资料与下一步行动计划。`
                return <button
                  key={binding.category.id}
                  type="button"
                  className="sg-tag text-button"
                  data-scenario-id={binding.category.id}
                  data-scenario-role={binding.role}
                  disabled={onStartChat === undefined}
                  aria-label={`围绕${binding.category.nameZh}与 ${expert.alias} 对话`}
                  onClick={() => onStartChat?.(expert, scenarioPrompt, EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(selectedBoundKbIds.length === 0 ? [] : [selectedBoundKbIds]))}>
                  {`${scenarioTitle}（${roleLabel} · ${focusPreview}）`}
                </button>
              })}
            </div>
          </section>
          : null}
        {workbenchBindings.length > 0
          ? <section className="sg-card" aria-label={copy.scenarios.accessibleWorkbenchesLabel}>
            <h2>{copy.scenarios.accessibleWorkbenchesLabel}</h2>
            <p className="sg-help">
              {locale === 'en'
                ? 'Dedicated domain workbenches associated with this expert; unconfigured endpoints disclose honest preparation status.'
                : '该专家关联的独立业务工作台；未配置独立 HTTPS 部署地址时诚实显示准备中，不伪造链接。'}
            </p>
            <ul className="sg-list" aria-label="专家关联工作台列表">
              {workbenchBindings.map((wb) => {
                const wbTitle = locale === 'en' ? wb.titleEn : wb.titleZh
                return (
                  <li key={wb.id} className="matter-row" data-workbench-id={wb.id}>
                    <div>
                      <strong>{wbTitle}</strong>
                      <p className="sg-help">{locale === 'en' ? wb.summaryEn : wb.summaryZh}</p>
                    </div>
                    {wb.deploymentUrl === null
                      ? <span className="sg-tag" data-workbench-state="preparing">
                        {locale === 'en' ? wb.statusLabelEn : wb.statusLabelZh}
                      </span>
                      : <button
                        type="button"
                        className="sg-inline-notice-action"
                        data-workbench-state="ready"
                        aria-label={`${copy.scenarios.openWorkbenchButton} ${wbTitle}`}
                        onClick={() => {
                          const targetUrl = wb.deploymentUrl
                          if (targetUrl === null) return
                          setWorkbenchNotice(null)
                          void openDesktopExternalLink(targetUrl).then((outcome) => {
                            if (outcome.kind !== 'opened') {
                              setWorkbenchNotice(explainRefusal(
                                locale === 'en' ? 'Failed to open workbench' : '未能打开工作台',
                                outcome.kind === 'refused' ? outcome.code : 'external-open-unavailable',
                              ))
                            }
                          })
                        }}>
                        {copy.scenarios.openWorkbenchButton}
                      </button>}
                  </li>
                )
              })}
            </ul>
            {workbenchNotice !== null ? <p className="sg-help" role="alert">{workbenchNotice}</p> : null}
          </section>
          : null}
        {matterList?.state === 'read'
          ? <section className="sg-card" aria-label="关联事项记录">
            <h2>关联事项记录</h2>
            {relatedMatters.length === 0
              ? <p className="sg-help">当前没有与该专家名称或岗位直接关联的事项记录。</p>
              : <ul className="sg-list">
                {relatedMatters.map((matter) => (
                  <li key={matter.itemId} className="matter-row">
                    <div>
                      <strong>{matter.title}</strong>
                      <p className="sg-help">{matter.terminal === 'completed' ? '已完成' : matter.terminal === 'cancelled' ? '已中止' : PARTITION_LABELS[matter.partition]}</p>
                    </div>
                    {matter.matterRef !== null && onOpenMatter !== undefined
                      ? <button type="button" className="text-button" aria-label={`打开关联事项 ${matter.title}`}
                        onClick={() => onOpenMatter(matter.matterRef!)}>打开</button>
                      : null}
                  </li>
                ))}
              </ul>}
          </section>
          : null}
        {readoutKnowledge?.state === 'read'
          ? <>
            <ExpertKnowledgePanel
              expertId={expert.id}
              bindings={kbModel.bindings}
              availableBases={kbModel.availableBases}
              onToggleBinding={(baseId, enabled) => {
                const cur = kbModel.bindings.find((b) => b.baseId === baseId)
                clearKbError(baseId)
                void createDesktopKnowledgeBase({
                  kind: 'expert-binding-set',
                  expertId: expert.id,
                  baseId,
                  role: cur?.role ?? 'secondary',
                  enabled,
                  ...(cur?.origin === undefined ? {} : { origin: cur.origin }),
                }).then((outcome) => {
                  if (outcome.ok) onKnowledgeChanged?.()
                  else setKbError(baseId, explainRefusal('专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'), outcome.code ?? 'knowledge-store-unavailable')
                })
              }}
              onAddBinding={(baseId, role) => {
                clearKbError(baseId)
                void createDesktopKnowledgeBase({
                  kind: 'expert-binding-set',
                  expertId: expert.id,
                  baseId,
                  role,
                  enabled: true,
                  origin: 'user',
                }).then((outcome) => {
                  if (outcome.ok) onKnowledgeChanged?.()
                  else setKbError(baseId, explainRefusal('添加专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'), outcome.code ?? 'knowledge-store-unavailable')
                })
              }}
              onRemoveBinding={(baseId) => {
                clearKbError(baseId)
                void createDesktopKnowledgeBase({ kind: 'expert-binding-remove', expertId: expert.id, baseId })
                  .then((outcome) => {
                    if (outcome.ok) onKnowledgeChanged?.()
                    else setKbError(baseId, explainRefusal('移除专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'), outcome.code ?? 'knowledge-store-unavailable')
                  })
              }}
              bindingErrors={kbErrors}
              {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })}
            />
          </>
          : null}
        </div>
        <aside className="sg-card sg-assignment-card" aria-label="交办示例">
          <span className="sg-badge">交办示例</span>
          <h2>从一个具体目标开始</h2>
          <p>准备好目标、时间范围和资源约束，可以让首次对话更聚焦。</p>
          <div className="sg-assignment-prompt">{promptText}</div>
          <button type="button" className="sg-button"
            aria-label={`填入 ${expert.alias} 交办示例并对话`}
            disabled={onStartChat === undefined}
            onClick={() => onStartChat?.(expert, promptText, EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(selectedBoundKbIds.length === 0 ? [] : [selectedBoundKbIds]))}>
            <Icon name="chat" size={18} />对话
          </button>
          {(() => {
            const wf = deriveExpertDeliverableWorkflow(expert)
            return <div className="sg-deliverable-workflow" aria-label="专属交付物工作流">
              <div className="sg-divider" />
              <span className="sg-badge">标准交付物：{wf.deliverableName}</span>
              <span className="sg-tag" data-workflow-state={onStartDeliverableWorkflow !== undefined || onStartChat !== undefined ? 'callable' : 'catalogue_only'}>
                {onStartDeliverableWorkflow !== undefined || onStartChat !== undefined ? '可调用' : '仅目录展示'}
              </span>
              <h2>{wf.planTitle}</h2>
              <ul className="sg-profile-list">
                {wf.planSteps.map((st, idx) => <li key={idx}><span>{`0${String(idx + 1)}`}</span><div><p>{st}</p></div></li>)}
              </ul>
              <button type="button" className="text-button"
                aria-label={`生成 ${expert.alias} 计划与模板`}
                disabled={onStartChat === undefined && onStartDeliverableWorkflow === undefined}
                onClick={() => {
                  if (onStartDeliverableWorkflow !== undefined) {
                    onStartDeliverableWorkflow(expert, wf)
                    return
                  }
                  onStartChat?.(expert, `${promptText}\n\n【标准三步计划：${wf.planTitle}】\n${wf.planSteps.join('\n')}\n\n【交付物模板：${wf.deliverableName}】\n${wf.deliverableTemplate}`)
                }}>
                生成三步计划与模板
              </button>
            </div>
          })()}
          <p id="expert-catalogue-note" className="sg-help">员工形象用于识别身份，实际工作进展以任务和交付物为准。</p>
        </aside>
      </div>
        </>}
      </TabPanel>
    </div>
  </section>
}
