import { AutomationForm, BUILTIN_AUTOMATION_TEMPLATES } from '../automation/automation-form.js'
import { submitDesktopFeedback } from '../session/governance.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { createDesktopKnowledgeBase, type DesktopPlaybookRun, type DesktopReadoutKnowledge } from '../client/client.js'
import { readDesktopKnowledgeBase, type DesktopAutomation, type DesktopAutomationDefinition, type DesktopDomain, type DesktopKnowledgeBaseDetail, type DesktopScheduleCatalog } from '../lifecycle-actions.js'
import { AutomationRunsPanel } from '../automation/automation-runs-panel.js'
import { KnowledgeOwnershipGroups, accessTierText, readableOnly } from './knowledge-ownership-view.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { PageHeader } from '../ui/page-header.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import { DomainTicketsPanel } from '../matter/domain-tickets-panel.js'
import { SchedulePanel } from '../session/schedule-panel.js'
import { KnowledgeGraphView } from './knowledge-graph-view.js'
import { KB_SCOPE_LABEL, KnowledgeBaseDetail, type KnowledgeBaseSessionPick } from './knowledge-base-detail.js'
import { KnowledgeAuthScopeView } from './knowledge-auth-scope-view.js'
import { KnowledgeBaseActions } from './knowledge-base-actions.js'
import { RepoWikiSection } from './repo-wiki-section.js'
import { CreateMcpKnowledgeDialog } from './mcp-kb-create-dialog.js'
import { ExtensionCard } from '../extensions/extension-items.js'
import {
  AppendKnowledgeCardDialog,
  AutomationPlaybookCard,
  CreateKnowledgeDialog,
  knowledgeBaseCardFacts,
  KnowledgeToolbarAndFacets,
} from './observed-pages-sections.js'

export type { KnowledgeBaseSessionPick }

export interface KnowledgeWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

function knowledgeBasesView(
  slot: DesktopReadoutKnowledge | undefined,
  options: {
    readonly query: string
    readonly filter: string
    readonly citationFacet: 'all' | 'enabled' | 'disabled'
    readonly workspaces: readonly KnowledgeWorkspaceOption[]
    readonly onOpenBase: (baseId: string) => void
    readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
    readonly onAppendDiskCard?: (baseId: string, baseName: string) => void
    readonly onCreate?: () => void
    readonly onToggleBaseCitation?: (baseId: string, nextEnabled: boolean) => void
    readonly onKnowledgeChanged?: () => void
    readonly onTopNote?: (text: string) => void
    readonly copy?: DesktopCopyCatalog
  },
): ReactNode {
  const copy = options.copy ?? DESKTOP_COPY
  if (slot === undefined) {
    return <div className="empty-card"><p className="page-note" role="status">知识库列表尚未读取。</p></div>
  }
  if (slot.state === 'unavailable') {
    return <div className="empty-card"><p className="page-note" role="status" data-reason={slot.reason}>知识库暂时读不出来，这不代表没有知识库。</p></div>
  }
  const selectedWorkspaceId = options.filter === '全部工作区'
    ? null
    : options.workspaces.find((workspace) => workspace.title === options.filter)?.workspaceId ?? options.filter
  const workspaceFiltered = selectedWorkspaceId === null
    ? slot.bases
    : slot.bases.filter((base) => base.scope === 'user' || base.workspaceRefs.includes(selectedWorkspaceId))
  const citationFiltered = options.citationFacet === 'all'
    ? workspaceFiltered
    : workspaceFiltered.filter((base) => options.citationFacet === 'disabled' ? base.citationEnabled === false : base.citationEnabled !== false)
  const needle = options.query.trim().toLowerCase()
  const visibleBases = needle === ''
    ? citationFiltered
    : citationFiltered.filter((base) => base.name.toLowerCase().includes(needle) || base.path.toLowerCase().includes(needle))
  const wikiSection = <RepoWikiSection projects={slot.repoWiki.projects}
    {...(options.onKnowledgeChanged === undefined ? {} : { onGenerated: options.onKnowledgeChanged })} />
  if (visibleBases.length === 0) {
    const empty = slot.bases.length === 0
      ? <StatePanel tone="empty" icon="book" title="还没有知识库"
        detail="把产品资料、流程和经验整理成知识库，任务对话可以按需引用其中内容。"
        {...(options.onCreate === undefined ? {} : { primary: { label: '创建知识库', ariaLabel: '创建知识库', onClick: options.onCreate } })} />
      : <div className="empty-card"><p className="page-note" role="status">{needle !== '' && workspaceFiltered.length > 0 ? '没有匹配的知识库——换个关键词试试。' : '当前筛选下没有知识库——换个工作区或清除筛选试试。'}</p></div>
    return <>{empty}{wikiSection}</>
  }
  return <>
    <KnowledgeOwnershipGroups bases={visibleBases} renderBase={(base) => {
        const isMcp = base.kind === 'mcp'
        const disconnected = isMcp && base.mcpBinding?.connectorRemoved === true
        return <li key={base.baseId} data-knowledge-base-id={base.baseId} data-kb-kind={isMcp ? 'mcp' : 'local'} data-citation={base.citationEnabled === false ? 'disabled' : 'enabled'}>
          <ExtensionCard id={base.baseId} title={base.name}
            badges={[
              { label: isMcp ? copy.knowledge.kindMcp : copy.knowledge.kindLocal, badge: 'info' },
              { label: KB_SCOPE_LABEL[base.scope] ?? base.scope, badge: 'origin' },
              { label: accessTierText(base), badge: 'state' },
              ...(disconnected ? [{ label: copy.knowledge.mcpDisconnected, badge: 'state' as const }] : []),
              ...(base.citationEnabled === false ? [{ label: '引用关闭态', badge: 'state' as const }] : []),
            ]}
            note={isMcp && base.mcpBinding !== undefined ? `连接器：${base.mcpBinding.mcpServerName}` : base.path}
            facts={knowledgeBaseCardFacts(base)}
            onOpen={() => options.onOpenBase(base.baseId)}>
            {options.onToggleBaseCitation !== undefined
              ? <button type="button" className="text-button" aria-label={`${base.citationEnabled === false ? '开启引用' : '暂停引用'} ${base.name}`}
                onClick={() => options.onToggleBaseCitation!(base.baseId, base.citationEnabled === false)}>
                  {base.citationEnabled === false ? '开启引用' : '暂停引用'}
                </button>
              : null}
            {!isMcp && !readableOnly(base) && options.onAppendDiskCard !== undefined
              ? <button type="button" className="text-button" aria-label={`沉淀知识卡片 ${base.name}`}
                onClick={() => options.onAppendDiskCard!(base.baseId, base.name)}>沉淀卡片</button>
              : null}
            {options.onUseKnowledgeBase !== undefined
              ? <button type="button" className="text-button" aria-label={`带入知识库 ${base.name}`}
                onClick={() => options.onUseKnowledgeBase!({
                  baseId: base.baseId, kind: isMcp ? 'mcp' : 'local', name: base.name, path: base.path,
                  notes: isMcp && base.mcpBinding !== undefined ? [`外部连接器：${base.mcpBinding.mcpServerName}`] : [`已落盘条目数：${String(base.documentCount)}`],
                })}>带入会话</button>
              : null}
            <KnowledgeBaseActions baseId={base.baseId} baseName={base.name}
              {...(options.onKnowledgeChanged === undefined ? {} : { onRenamed: options.onKnowledgeChanged, onDeleted: options.onKnowledgeChanged, onRefresh: options.onKnowledgeChanged })}
              {...(options.onTopNote === undefined ? {} : { onStatus: options.onTopNote })} />
          </ExtensionCard>
        </li>
    }} />
    {wikiSection}
  </>
}

export function KnowledgePage({ readoutKnowledge, sessionRedactedCount = null, workspaces = [], onKnowledgeChanged, onUseKnowledgeBase, onOpenConnectors }: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly sessionRedactedCount?: number | null
  readonly workspaces?: readonly KnowledgeWorkspaceOption[]
  readonly onKnowledgeChanged?: () => void
  readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
  readonly onOpenConnectors?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [kbQuery, setKbQuery] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filter, setFilter] = useState<string>('全部工作区')
  const [citationFacet, setCitationFacet] = useState<'all' | 'enabled' | 'disabled'>('all')
  const [creating, setCreating] = useState(false)
  const [creatingMcp, setCreatingMcp] = useState(false)
  const [cardTarget, setCardTarget] = useState<{ readonly baseId: string, readonly name: string } | null>(null)
  const [topNote, setTopNote] = useState('')
  const [openedBaseId, setOpenedBaseId] = useState<string | null>(null)
  const [baseDetail, setBaseDetail] = useState<DesktopKnowledgeBaseDetail | null>(null)
  const detailSeq = useRef(0)
  const openBase = (baseId: string) => {
    const seq = ++detailSeq.current
    setOpenedBaseId(baseId)
    setBaseDetail(null)
    void readDesktopKnowledgeBase(baseId).then((result) => {
      if (detailSeq.current === seq) setBaseDetail(result)
    })
  }
  const closeBase = () => {
    detailSeq.current += 1
    setOpenedBaseId(null)
    setBaseDetail(null)
  }
  const openedBase = openedBaseId !== null && readoutKnowledge !== undefined && readoutKnowledge.state === 'read'
    ? readoutKnowledge.bases.find((base) => base.baseId === openedBaseId) ?? null
    : null
  const [knowledgeView, setKnowledgeView] = useState<'知识库' | '知识图谱' | '授权范围'>('知识库')
  const toggleSingleBaseCitation = (baseId: string, nextEnabled: boolean): void => {
    void createDesktopKnowledgeBase({ kind: 'citation-toggle', baseId, citationEnabled: nextEnabled }).then((outcome) => {
      if (outcome.ok) onKnowledgeChanged?.()
      else setTopNote(explainRefusal('引用开关更新未生效', outcome.code ?? 'knowledge-store-unavailable'))
    })
  }
  const toggleAllCitations = async (nextEnabled: boolean): Promise<void> => {
    if (readoutKnowledge?.state !== 'read') return
    const targets = readoutKnowledge.bases.filter((base) => (base.citationEnabled !== false) !== nextEnabled)
    if (targets.length === 0) return
    let updated = 0
    let firstFailureCode: string | null = null
    for (const target of targets) {
      const outcome = await createDesktopKnowledgeBase({ kind: 'citation-toggle', baseId: target.baseId, citationEnabled: nextEnabled })
      if (outcome.ok) updated += 1
      else if (firstFailureCode === null) firstFailureCode = outcome.code ?? 'knowledge-store-unavailable'
    }
    if (updated > 0) onKnowledgeChanged?.()
    if (firstFailureCode === null) {
      setTopNote(nextEnabled ? `已恢复 ${String(updated)} 座知识库的对话引用。` : `已暂停 ${String(updated)} 座知识库的对话引用。`)
    } else {
      setTopNote(explainRefusal(`批量更新完成 ${String(updated)}/${String(targets.length)}`, firstFailureCode))
    }
  }
  const engineTotalCount = readoutKnowledge?.state === 'read' ? readoutKnowledge.bases.length : null
  const engineEnabledCount = readoutKnowledge?.state === 'read'
    ? readoutKnowledge.bases.filter((base) => base.citationEnabled !== false).length
    : null
  return <section className="knowledge-page" aria-label="知识中心">
    <PageHeader
      title="知识中心"
      subtitle="集中管理本机与外部知识库，对话时按需引用。"
      secondaryActions={<div className="page-tools">
        <button type="button" className="text-button" aria-label="刷新"
          onClick={() => {
            if (onKnowledgeChanged !== undefined) {
              onKnowledgeChanged()
              if (openedBaseId !== null) openBase(openedBaseId)
              setTopNote('已刷新资料库列表。')
            } else {
              setTopNote('暂不能在这里刷新。')
            }
          }}>刷新</button>
        <button type="button" className="text-button" aria-label="问题反馈"
          onClick={() => {
            void submitDesktopFeedback({ text: '知识中心页面问题反馈' }).then((outcome) => {
              if (outcome.kind === 'accepted') {
                setTopNote('反馈已保存，感谢反馈。')
              } else if (outcome.kind === 'unavailable') {
                setTopNote(explainRefusal('反馈没发出去', outcome.code, '内容未保存。'))
              } else if (outcome.kind === 'unknown') {
                setTopNote('反馈超时了，请稍后重试。')
              } else {
                setTopNote(explainRefusal('反馈没成功', outcome.code))
              }
            })
          }}>问题反馈</button>
        {knowledgeView === '知识库' && openedBaseId === null
          ? <div className="page-tools" aria-label="知识库工具">
            <button type="button" className="text-button" aria-label="创建外部连接知识库" onClick={() => setCreatingMcp(true)}>+ {copy.knowledge.createMcpButton}</button>
            <button type="button" className="primary-button" aria-label="创建知识库" onClick={() => setCreating(true)}><Icon name="plus" size={16} />创建知识库</button>
          </div>
          : null}
      </div>}
    />
    <KnowledgeToolbarAndFacets
      engineTotalCount={engineTotalCount}
      engineEnabledCount={engineEnabledCount}
      knowledgeView={knowledgeView}
      onSelectView={(view) => { setKnowledgeView(view); setTopNote(''); closeBase() }}
      openedBaseId={openedBaseId}
      filter={filter}
      setFilter={setFilter}
      filterOpen={filterOpen}
      setFilterOpen={setFilterOpen}
      workspaces={workspaces}
      kbQuery={kbQuery}
      setKbQuery={setKbQuery}
      citationFacet={citationFacet}
      setCitationFacet={setCitationFacet}
    />
    {knowledgeView === '知识图谱'
      ? <TabPanel id="knowledge-view-panel" labelledBy="knowledge-view-tab-graph"><>
          {readoutKnowledge?.state === 'read' && readoutKnowledge.bases.some((b) => b.citationEnabled === false)
            ? <p className="page-note" role="status" data-citation="disabled">{`当前有 ${String(readoutKnowledge.bases.filter((b) => b.citationEnabled === false).length)} 个知识库处于引用关闭态，对话召回已自动跳过相关资料。`}</p>
            : null}
          <KnowledgeGraphView />
        </></TabPanel>
      : knowledgeView === '授权范围'
        ? <TabPanel id="knowledge-view-panel" labelledBy="knowledge-view-tab-auth"><>
            {topNote !== '' ? <p className="page-note" role="status">{topNote}</p> : null}
            <KnowledgeAuthScopeView
              {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
              sessionRedactedCount={sessionRedactedCount}
              onToggleBaseCitation={toggleSingleBaseCitation}
              onToggleAllCitations={toggleAllCitations}
              onOpenBase={(baseId) => { setKnowledgeView('知识库'); openBase(baseId) }}
            />
          </></TabPanel>
      : openedBaseId !== null
      ? <TabPanel id="knowledge-view-panel" labelledBy="knowledge-view-tab-list"><KnowledgeBaseDetail base={openedBase} detail={baseDetail} onBack={closeBase}
        {...(onUseKnowledgeBase === undefined ? {} : { onUseKnowledgeBase })}
        onAppendCard={(baseId, baseName) => setCardTarget({ baseId, name: baseName })}
        onImported={() => {
          if (openedBaseId !== null) openBase(openedBaseId)
          if (onKnowledgeChanged !== undefined) onKnowledgeChanged()
        }}
        onDeleted={() => {
          closeBase()
          onKnowledgeChanged?.()
        }} /></TabPanel>
      : (<TabPanel id="knowledge-view-panel" labelledBy="knowledge-view-tab-list"><>
        {knowledgeBasesView(readoutKnowledge, {
          query: kbQuery,
          filter,
          citationFacet,
          workspaces,
          onOpenBase: openBase,
          onAppendDiskCard: (baseId, baseName) => setCardTarget({ baseId, name: baseName }),
          onCreate: () => setCreating(true),
          onToggleBaseCitation: toggleSingleBaseCitation,
          onTopNote: setTopNote,
          copy,
          ...(onKnowledgeChanged === undefined ? {} : { onKnowledgeChanged }),
          ...(onUseKnowledgeBase === undefined ? {} : { onUseKnowledgeBase }),
        })}
        {topNote !== '' ? <p className="page-note" role="status">{topNote}</p> : null}
        {creating ? <CreateKnowledgeDialog workspaces={workspaces} onClose={() => setCreating(false)}
          {...(onKnowledgeChanged === undefined ? {} : { onCreated: onKnowledgeChanged })} /> : null}
        {creatingMcp ? <CreateMcpKnowledgeDialog workspaces={workspaces} onClose={() => setCreatingMcp(false)}
          {...(onOpenConnectors === undefined ? {} : { onOpenConnectors })}
          {...(onKnowledgeChanged === undefined ? {} : { onCreated: onKnowledgeChanged })} /> : null}
        {cardTarget !== null ? <AppendKnowledgeCardDialog baseId={cardTarget.baseId} baseName={cardTarget.name}
          onClose={() => setCardTarget(null)}
          {...(onKnowledgeChanged === undefined ? {} : { onCreated: () => { setCardTarget(null); onKnowledgeChanged() } })} /> : null}
      </></TabPanel>)}
  </section>
}

export function AutomationPage({ onBack, onOpenOrchestration, workspaces, playbooks, playbookRuns, onRunPlaybook, automation, domain, schedule, scheduleMatterRef, onAutomationChanged, workflowOptions, initialWorkflowSlug, initialDraft, onConsumedDraft, lastSampleSize, onOpenWorkflow }: {
  readonly onBack: () => void
  readonly onOpenOrchestration?: () => void
  readonly workspaces?: readonly KnowledgeWorkspaceOption[]
  readonly playbooks?: readonly { readonly playbookRef: string, readonly name: string, readonly steps: readonly unknown[] }[]
  readonly playbookRuns?: readonly DesktopPlaybookRun[]
  readonly onRunPlaybook?: (playbookRef: string) => Promise<string | null>
  readonly automation?: DesktopAutomation
  readonly domain?: DesktopDomain
  readonly schedule?: DesktopScheduleCatalog
  readonly scheduleMatterRef?: string | null
  readonly onAutomationChanged?: () => void | Promise<void>
  readonly workflowOptions?: readonly { readonly workflowSlug: string, readonly name: string }[]
  readonly initialWorkflowSlug?: string | null
  readonly initialDraft?: { readonly name: string, readonly instruction: string } | null
  readonly onConsumedDraft?: () => void
  readonly lastSampleSize?: number | null
  readonly onOpenWorkflow?: (workflowSlug: string) => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [tab, setTab] = useState<'规则' | '运行记录' | '模板'>('规则')
  const [creating, setCreating] = useState(initialDraft != null)
  const [editingDef, setEditingDef] = useState<DesktopAutomationDefinition | null>(null)
  const [prefillName, setPrefillName] = useState<string | null>(initialDraft?.name ?? null)
  const [prefillTask, setPrefillTask] = useState<string | null>(initialDraft?.instruction ?? null)
  useEffect(() => {
    if (initialDraft == null) return
    setPrefillName(initialDraft.name); setPrefillTask(initialDraft.instruction); setEditingDef(null); setCreating(true)
  }, [initialDraft])
  const panelView = tab === '模板' ? null : tab === '运行记录' ? 'runs' as const : 'all' as const
  return <section className="automation-page" aria-label="自动化"
    data-automation-tab={tab}
    data-automation-workspaces={workspaces === undefined ? 'unverified' : String(workspaces.length)}>
    <PageHeader
      title="自动化"
      subtitle="按计划自动执行任务，并集中查看每次运行结果。"
      primaryAction={{ label: '新建自动化', icon: 'plus', ariaLabel: '新建自动化', onClick: () => { setPrefillName(null); setPrefillTask(null); setEditingDef(null); setCreating(true) } }}
      secondaryActions={<div className="page-tools">
        {onOpenOrchestration === undefined ? null : <button type="button" className="text-button" aria-label="管理协作流程" onClick={onOpenOrchestration}>管理协作流程</button>}
        <button type="button" className="text-button" onClick={onBack}>{copy.common.backHome}</button>
      </div>}
    />
    <div className="sg-toolbar market-filter-row">
      <div className="page-tabs" role="tablist" aria-label="自动化视图" onKeyDown={handleTablistKeyDown}>
        {(['规则', '运行记录', '模板'] as const).map((label) => <button key={label} type="button" role="tab"
          aria-label={`自动化页签 ${label}`} id={`automation-view-tab-${label}`} aria-controls="automation-view-panel"
          aria-selected={tab === label} tabIndex={tab === label ? 0 : -1} className={tab === label ? 'active' : ''}
          onClick={() => setTab(label)}>{label}</button>)}
      </div>
    </div>
    <TabPanel id="automation-view-panel" labelledBy={`automation-view-tab-${tab}`}>
    {panelView === null || automation === undefined
      ? <section className="empty-card outstanding-feature" role="status">
        <p>{tab === '模板'
          ? '先选用下面的跨境常用模板，快速建立定时巡检。'
          : copy.automation.pendingNote}</p>
      </section>
      : null}
    {panelView !== null && automation !== undefined
      ? <AutomationRunsPanel automation={automation} view={panelView} onRefresh={onAutomationChanged}
          onEdit={(def) => { setPrefillName(null); setPrefillTask(null); setEditingDef(def); setCreating(true) }}
          {...(playbooks === undefined ? {} : { playbooks })}
          {...(initialWorkflowSlug == null ? {} : { workflowSlugFilter: initialWorkflowSlug })}
          {...(onOpenWorkflow === undefined ? {} : { onOpenWorkflow })}
          {...(onRunPlaybook === undefined ? {} : { onRunPlaybook })} />
      : null}
    {tab === '模板'
      ? <ul className="workspace-list" aria-label="自动化起步模板列表">
        {BUILTIN_AUTOMATION_TEMPLATES.map((tpl) => <li key={tpl.id} className="matter-row">
          <strong>{tpl.name}</strong>
          <small>{tpl.task}</small>
          <button type="button" className="text-button" aria-label={`选用自动化模板 ${tpl.name}`}
            onClick={() => { setPrefillName(tpl.name); setPrefillTask(tpl.task); setEditingDef(null); setCreating(true) }}>选用此模板</button>
        </li>)}
      </ul>
      : null}
    </TabPanel>
    <AutomationPlaybookCard
      copy={copy}
      playbooks={playbooks}
      playbookRuns={playbookRuns}
      onRunPlaybook={onRunPlaybook}
      onOpenOrchestration={onOpenOrchestration}
    />
    {schedule === undefined ? null : <SchedulePanel catalog={schedule} matterRef={scheduleMatterRef ?? null} onRefresh={onAutomationChanged} />}
    <DomainTicketsPanel {...(domain === undefined ? {} : { domain })}
      {...(workspaces === undefined ? {} : { workspaces })}
      onChanged={onAutomationChanged} />
    {workspaces !== undefined
      ? <p className="page-note automation-workspace-status">{`已读取可用工作区：${String(workspaces.length)} 个`}</p>
      : null}
    {creating ? <AutomationForm
      onClose={() => { setEditingDef(null); setPrefillName(null); setPrefillTask(null); setCreating(false); onConsumedDraft?.() }}
      {...(playbooks === undefined ? {} : { playbooks })}
      {...(prefillName === null ? {} : { initialName: prefillName })}
      {...(prefillTask === null ? {} : { initialInstruction: prefillTask })}
      {...(editingDef === null ? {} : { editingDefinition: editingDef })}
      {...(workflowOptions === undefined ? {} : { workflowOptions })}
      {...(initialWorkflowSlug == null ? {} : { initialWorkflowSlug })}
      {...(lastSampleSize === undefined ? {} : { lastSampleSize })}
      {...(onAutomationChanged === undefined ? {} : { onSaved: onAutomationChanged })} /> : null}
  </section>
}
