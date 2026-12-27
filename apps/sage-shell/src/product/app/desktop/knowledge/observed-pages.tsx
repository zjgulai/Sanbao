import { AutomationForm, BUILTIN_AUTOMATION_TEMPLATES } from '../automation/automation-form.js'
import { submitDesktopFeedback } from '../session/governance.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { createDesktopKnowledgeBase, type DesktopPlaybookRun, type DesktopReadoutKnowledge } from '../client/client.js'
import { readDesktopKnowledgeBase, type DesktopAutomation, type DesktopAutomationDefinition, type DesktopDomain, type DesktopKnowledgeBaseDetail, type DesktopScheduleCatalog } from '../lifecycle-actions.js'
import { AutomationRunsPanel } from '../automation/automation-runs-panel.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { PageHeader } from '../ui/page-header.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { SegmentedControl } from '../ui/segmented-control.js'
import { TabPanel } from '../ui/tab-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { DomainTicketsPanel } from '../matter/domain-tickets-panel.js'
import { SchedulePanel } from '../session/schedule-panel.js'
import { KnowledgeGraphView } from './knowledge-graph-view.js'
import { KnowledgeBaseDetail, type KnowledgeBaseSessionPick } from './knowledge-base-detail.js'
import { KnowledgeAuthScopeView } from './knowledge-auth-scope-view.js'
import { CreateMcpKnowledgeDialog } from './mcp-kb-create-dialog.js'
import { KnowledgeBasesView, type KnowledgeCategoryFilter, type KnowledgeWorkspaceOption } from './knowledge-bases-view.js'
import {
  AppendKnowledgeCardDialog,
  AutomationPlaybookCard,
  CreateKnowledgeDialog,
  KnowledgeToolbarAndFacets,
} from './observed-pages-sections.js'

export type { KnowledgeBaseSessionPick }
export type { KnowledgeWorkspaceOption }

export function KnowledgePage({ readoutKnowledge, sessionRedactedCount = null, workspaces = [], singlePlayer = true, onKnowledgeChanged, onUseKnowledgeBase, onOpenConnectors }: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly sessionRedactedCount?: number | null
  readonly workspaces?: readonly KnowledgeWorkspaceOption[]
  /** ADR-0709 (SANBAO-46): single-player default collapses org/company layers; enterprise passes false. */
  readonly singlePlayer?: boolean
  readonly onKnowledgeChanged?: () => void
  readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
  readonly onOpenConnectors?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [kbQuery, setKbQuery] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filter, setFilter] = useState<string>('全部工作区')
  const [categoryFilter, setCategoryFilter] = useState<KnowledgeCategoryFilter>('all')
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
  const engineLocalCount = readoutKnowledge?.state === 'read'
    ? readoutKnowledge.bases.filter((base) => base.kind !== 'mcp').length
    : null
  const engineMcpCount = readoutKnowledge?.state === 'read'
    ? readoutKnowledge.bases.filter((base) => base.kind === 'mcp').length
    : null
  const engineEnabledCount = readoutKnowledge?.state === 'read'
    ? readoutKnowledge.bases.filter((base) => base.citationEnabled !== false).length
    : null
  return <section className="knowledge-page" aria-label="知识中心">
    <PageHeader
      title="知识中心"
      subtitle="集中管理本机与外部知识库，对话时按需引用。"
      infoTooltip="本地知识库采用 FTS5 全文 + 向量 RRF 混合检索，离线可用；外部 MCP 连接器按需实时查询，未知文档数统一显示「未知」。六层归属权限不向上冒：每座知识库仅归属单一层级，Sage 知识包（官方只读）恒定只读。"
      infoTooltipLabel="知识检索与权限说明"
      showZone0={false}
      secondaryActions={<div className="page-tools">
        <StatusDot tone="success" label="已就绪" className="kb-header-status" />
        <button type="button" className="text-button" aria-label="刷新" title="刷新知识库列表"
          onClick={() => {
            if (onKnowledgeChanged !== undefined) {
              onKnowledgeChanged()
              if (openedBaseId !== null) openBase(openedBaseId)
              setTopNote('已刷新资料库列表。')
            } else {
              setTopNote('暂不能在这里刷新。')
            }
          }}>刷新</button>
        <button type="button" className="text-button" aria-label="问题反馈" title="提交知识中心问题反馈"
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
            <button type="button" className="text-button" aria-label="创建外部连接知识库" title="创建外部连接知识库" onClick={() => setCreatingMcp(true)}>+ {copy.knowledge.createMcpButton}</button>
            <button type="button" className="primary-button" aria-label="创建知识库" title="创建本地知识库" onClick={() => setCreating(true)}><Icon name="plus" size={16} />创建知识库</button>
          </div>
          : null}
      </div>}
    />
    <KnowledgeToolbarAndFacets
      engineTotalCount={engineTotalCount}
      engineLocalCount={engineLocalCount}
      engineMcpCount={engineMcpCount}
      engineEnabledCount={engineEnabledCount}
      knowledgeView={knowledgeView}
      onSelectView={(view) => { setKnowledgeView(view); setTopNote(''); closeBase() }}
      openedBaseId={openedBaseId}
      categoryFilter={categoryFilter}
      setCategoryFilter={setCategoryFilter}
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
        <KnowledgeBasesView
          readoutKnowledge={readoutKnowledge}
          query={kbQuery}
          filter={filter}
          categoryFilter={categoryFilter}
          citationFacet={citationFacet}
          workspaces={workspaces}
          singlePlayer={singlePlayer}
          onOpenBase={openBase}
          onAppendDiskCard={(baseId, baseName) => setCardTarget({ baseId, name: baseName })}
          onCreate={() => setCreating(true)}
          onToggleBaseCitation={toggleSingleBaseCitation}
          onTopNote={setTopNote}
          copy={copy}
          {...(onKnowledgeChanged === undefined ? {} : { onKnowledgeChanged })}
          {...(onUseKnowledgeBase === undefined ? {} : { onUseKnowledgeBase })}
        />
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
      infoTooltip="需 Mac 开机且 Sage 运行时才执行（也可在规则高级设置开启系统后台定时唤醒）。结果三路分流：正常完成存入成果；触发阈值同时推送收件；样本不足或失败仅记历史且不扣费。"
      infoTooltipLabel="自动化运行与分流说明"
      showZone0={tab === '规则' && !creating && editingDef === null}
      primaryAction={{ label: '新建自动化', icon: 'plus', ariaLabel: '新建自动化', onClick: () => { setPrefillName(null); setPrefillTask(null); setEditingDef(null); setCreating(true) } }}
      secondaryActions={<div className="page-tools">
        {onOpenOrchestration === undefined ? null : <button type="button" className="text-button" aria-label="管理协作流程" onClick={onOpenOrchestration}>管理协作流程</button>}
        <button type="button" className="text-button" onClick={onBack}>{copy.common.backHome}</button>
      </div>}
    />
    <div className="sg-toolbar market-filter-row">
      <SegmentedControl
        roleMode="tablist"
        label="自动化视图"
        value={tab}
        onChange={setTab}
        options={(['规则', '运行记录', '模板'] as const).map((label) => ({
          value: label,
          label,
          id: `automation-view-tab-${label}`,
          ariaControls: 'automation-view-panel',
          ariaLabel: `自动化页签 ${label}`,
        }))}
      />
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
          onCreateFirst={() => { setPrefillName(null); setPrefillTask(null); setEditingDef(null); setCreating(true) }}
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
