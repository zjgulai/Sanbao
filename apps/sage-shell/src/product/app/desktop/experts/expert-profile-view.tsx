import { useState, type ReactNode } from 'react'

import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import { resolveExpertToolPolicy } from '../../../experts/expert-tool-policy.js'
import { deriveExpertDeliverableWorkflow, type ExpertDeliverableWorkflow } from '../../../commerce/overseas-commerce-engine.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { createDesktopKnowledgeBase, type DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopMcpServer } from '../extensions/mcp-actions.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { fetchCustomExperts, postExpertDirectory, type CustomExpertEntry } from './expert-directory.js'
import { buildExpertKnowledgePanelModel, resolveActiveExpertKnowledgeBaseIds } from './expert-kb-bridge.js'
import { ExpertKnowledgePanel } from './expert-knowledge-panel.js'
import { EXPERT_RUNTIME_LABEL, expertRuntimeState, type DesktopExpertRoster } from './expert-runtime-state.js'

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
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers: readonly DesktopMcpServer[]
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
  readoutKnowledge,
  mcpServers,
  onStartChat,
  onStartDeliverableWorkflow,
  onKnowledgeChanged,
  onOpenConnectorSetup,
  onCustomExpertsChanged,
}: ExpertProfileViewProps): ReactNode {
  const [customEditing, setCustomEditing] = useState(false)
  const [customEditDraft, setCustomEditDraft] = useState<{ readonly name: string; readonly role: string; readonly duty: string }>({ name: '', role: '', duty: '' })
  const [customBusy, setCustomBusy] = useState(false)
  const [customNotice, setCustomNotice] = useState<string | null>(null)
  const [kbNotice, setKbNotice] = useState<string | null>(null)

  const traits = splitTraits(expert.personality)
  const selectedBoundKbIds = resolveActiveExpertKnowledgeBaseIds(expert.id, readoutKnowledge)
  const kbModel = buildExpertKnowledgePanelModel(expert.id, readoutKnowledge, mcpServers)
  const peers = directoryExperts.filter(peer => peer.id !== expert.id
    && (expert.group === null ? peer.roleKind === 'MGT' : peer.group === expert.group))

  return <section className="experts-page sg-profile-page" aria-label="专家">
    <header className="sg-pagehead">
      <nav className="sg-breadcrumbs" aria-label="面包屑">
        <button type="button" className="text-button sg-breadcrumb-back" aria-label="返回专家目录"
          onClick={onBack}>
          <Icon name="back" size={16} />专家
        </button>
        <Icon name="right" size={16} />
        <span aria-current="page">员工资料</span>
      </nav>
    </header>
    <div className="sg-profile-scroll">
      <div className="page-tabs" role="tablist" aria-label="员工资料视图">
        {PROFILE_TABS.map(tab => <button key={tab.id} type="button" role="tab" aria-selected={profileTab === tab.id}
          className={profileTab === tab.id ? 'active' : ''} onClick={() => onProfileTabChange(tab.id)}>{tab.label}</button>)}
      </div>
      {profileTab === 'network'
        ? <section className="sg-card" aria-label={`${expert.alias} 协作网络`}>
          <span className="sg-badge">协作网络</span>
          <h2>{expert.group === null ? '管理身份同事' : `${expert.group} · 同事`}</h2>
          <p>同组关系来自注册表的分组字段；这不代表运行时协作，也不代表已交办任务。</p>
          <div className="sg-divider" />
          <ul className="sg-profile-list" aria-label="协作网络同事">
            {peers.map((peer, position) => <li key={peer.id}>
              <span>{String(position + 1).padStart(2, '0')}</span>
              <div><strong>{peer.title}</strong><p>{`${peer.alias} · ${KIND_LABEL[peer.roleKind]}`}</p></div>
              <button type="button" className="text-button" aria-label={`切换到 ${peer.alias} 的资料`}
                onClick={() => onSelectPeer(peer.id)}>资料</button>
            </li>)}
          </ul>
        </section>
        : <>
      <section className="sg-profile-hero" aria-label={`${expert.alias} 资料概览`}>
        {customIds.has(expert.id)
          ? <span className="expert-avatar-initial expert-avatar-initial--128" aria-hidden="true">{expert.alias.slice(0, 1)}</span>
          : <img className="expert-avatar sg-avatar--128" src={expert.avatar} alt={expert.alias} width={128} height={128} />}
        <div className="sg-profile-identity">
          <p className="sg-profile-kicker">{customIds.has(expert.id) ? '自建专家' : KIND_LABEL[expert.roleKind]}{expert.group === null || customIds.has(expert.id) ? '' : ` · ${expert.group}`}</p>
          <span className="sg-tag expert-runtime-tag" data-runtime-state={expertRuntimeState(expert.id, expertRoster)}>{EXPERT_RUNTIME_LABEL[expertRuntimeState(expert.id, expertRoster)]}</span>
          {isMgtAdvisoryRef(expert.id) ? <span className="sg-tag" data-mgt-advisory="true">{DESKTOP_COPY.experts.mgtAdvisoryBadge}</span> : null}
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
        <section className="sg-card" aria-label="负责事项与工作方式">
          <h2>负责事项</h2>
          <p>{expert.mission}</p>
          {EXPERT_PRESET_BUNDLES[expert.id] !== undefined
            ? <>
              <div className="sg-divider" />
              <h2>岗位 Preset 与专属垂类技能包（{EXPERT_PRESET_BUNDLES[expert.id]!.presetId}）</h2>
              <div className="sg-traits" aria-label="专属技能包">
                {EXPERT_PRESET_BUNDLES[expert.id]!.coreSkills.map((sk) => <button key={sk} type="button" className="sg-tag text-button" aria-label={`选用专家技能 ${sk}`} disabled={onStartChat === undefined} onClick={() => onStartChat?.(expert, `[/skill:${sk}] ${promptText}`, EXPERT_PRESET_BUNDLES[expert.id]?.presetId, ...(selectedBoundKbIds.length === 0 ? [] : [selectedBoundKbIds]))}>{sk}</button>)}
              </div>
            </>
            : null}
          {customIds.has(expert.id)
            ? (() => {
                const entry = customExperts.find((item) => item.expertId === expert.id)
                const skills = entry?.skills ?? []
                const tools = entry?.tools ?? []
                const knowledge = entry?.knowledge ?? ''
                const hasAny = skills.length > 0 || tools.length > 0 || knowledge.trim() !== ''
                const runtimePolicy = entry === undefined ? null : resolveExpertToolPolicy(`${entry.role} ${entry.duty} ${tools.join(' ')}`)
                return !hasAny ? null : <>
                  {skills.length === 0 ? null : <>
                    <div className="sg-divider" />
                    <h2>自建技能</h2>
                    <div className="sg-traits" aria-label="自建技能">
                      {skills.map((sk) => <span key={sk} className="sg-tag">{sk}</span>)}
                    </div>
                  </>}
                  {tools.length === 0 ? null : <>
                    <div className="sg-divider" />
                    <h2>工具与连接</h2>
                    <div className="sg-traits" aria-label="工具与连接">
                      {tools.map((tool) => <span key={tool} className="sg-tag">{tool}</span>)}
                    </div>
                  </>}
                  {knowledge.trim() === '' ? null : <>
                    <div className="sg-divider" />
                    <h2>知识范围</h2>
                    <p>{knowledge}</p>
                  </>}
                  <small className="sg-help">{`运行时已接入上下文：技能 ${String(skills.length)} 项${runtimePolicy === null ? '' : ` · 工具权限档「${runtimePolicy.label}」`}${knowledge.trim() === '' ? '' : ' · 知识范围已按隔离引用注入'}`}</small>
                </>
              })()
            : null}
          <div className="sg-divider" />
          <h2>工作方式</h2>
          <ul className="sg-profile-list">
            <li><span>01</span><div><strong>先明确目标与边界</strong><p>先确认目标、约束与可用资料，再组织需要讨论的事项。</p></div></li>
            <li><span>02</span><div><strong>让依据与取舍清晰可见</strong><p>保留关键信息来源，将假设、依据与待确认内容分开呈现。</p></div></li>
            <li><span>03</span><div><strong>形成便于继续推进的结果</strong><p>用结论、备选方案和下一步清单组织交付内容。</p></div></li>
          </ul>
          <small className="sg-help">工作方式为资料页内容设计说明，实际进展以任务和交付物为准。</small>
        </section>
        {readoutKnowledge?.state === 'read'
          ? <>
            <ExpertKnowledgePanel
              expertId={expert.id}
              bindings={kbModel.bindings}
              availableBases={kbModel.availableBases}
              onToggleBinding={(baseId, enabled) => {
                const cur = kbModel.bindings.find((b) => b.baseId === baseId)
                setKbNotice(null)
                void createDesktopKnowledgeBase({
                  kind: 'expert-binding-set',
                  expertId: expert.id,
                  baseId,
                  role: cur?.role ?? 'secondary',
                  enabled,
                  ...(cur?.origin === undefined ? {} : { origin: cur.origin }),
                }).then((outcome) => {
                  if (outcome.ok) onKnowledgeChanged?.()
                  else setKbNotice(explainRefusal('专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'))
                })
              }}
              onAddBinding={(baseId, role) => {
                setKbNotice(null)
                void createDesktopKnowledgeBase({
                  kind: 'expert-binding-set',
                  expertId: expert.id,
                  baseId,
                  role,
                  enabled: true,
                  origin: 'user',
                }).then((outcome) => {
                  if (outcome.ok) onKnowledgeChanged?.()
                  else setKbNotice(explainRefusal('添加专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'))
                })
              }}
              onRemoveBinding={(baseId) => {
                setKbNotice(null)
                void createDesktopKnowledgeBase({ kind: 'expert-binding-remove', expertId: expert.id, baseId })
                  .then((outcome) => {
                    if (outcome.ok) onKnowledgeChanged?.()
                    else setKbNotice(explainRefusal('移除专家知识库绑定未生效', outcome.code ?? 'knowledge-store-unavailable'))
                  })
              }}
              {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })}
            />
            {kbNotice !== null ? <p className="page-note" role="status">{kbNotice}</p> : null}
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
    </div>
  </section>
}
