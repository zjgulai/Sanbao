import { useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { createDesktopKnowledgeBase, type DesktopPlaybookRun } from '../client/client.js'
import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { Modal } from '../ui/dialog.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { SegmentedControl } from '../ui/segmented-control.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { KnowledgeCategoryFilter } from './knowledge-bases-view.js'
import type { KnowledgeWorkspaceOption } from './observed-pages.js'

export function knowledgeBaseCardFacts(base: DesktopKnowledgeBase): { readonly label: string, readonly value: string }[] {
  if (base.kind === 'mcp' && base.mcpBinding !== undefined) {
    const range = base.mcpBinding.sourceRange
    return [
      { label: '连接器', value: base.mcpBinding.mcpServerName },
      { label: '资料范围', value: range === undefined ? '未声明' : range.rangeMode === 'entire_connection' ? '整个连接' : '指定范围' },
      { label: '文档数', value: '未知' },
      { label: '更新', value: base.updatedAt },
    ]
  }
  const facts = [
    { label: '条目', value: `${String(base.documentCount)} 条` },
    { label: '更新', value: base.updatedAt },
  ]
  if (base.workspaceRefs.length > 0) facts.push({ label: '关联工作区', value: `${String(base.workspaceRefs.length)} 个` })
  return facts
}

export function CreateKnowledgeDialog({ workspaces, onClose, onCreated }: {
  readonly workspaces: readonly KnowledgeWorkspaceOption[]
  readonly onClose: () => void
  readonly onCreated?: () => void
}): ReactNode {
  const [name, setName] = useState('')
  const [scope, setScope] = useState<'user' | 'workspace'>('user')
  const [selected, setSelected] = useState<readonly string[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const createBlocked = busy
    ? '正在创建，请等待本次结果。'
    : scope === 'workspace' && selected.length === 0
      ? '至少选择一个可以使用此知识库的工作区。'
      : name.trim() === ''
        ? '填写知识库名称后可创建。'
        : null
  const canCreate = createBlocked === null
  return <Modal onClose={onClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label="创建知识库" className="knowledge-dialog"
    backdropClassName="settings-modal-backdrop"
    initialFocus='input[aria-label="知识库名称"]'>
    <header className="knowledge-dialog-header">
      <strong>创建知识库</strong>
      <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}><Icon name="close" size={16} /></button>
    </header>
    <label className="mcp-field">名称
      <input aria-label="知识库名称" placeholder="例如：工程手册" maxLength={50} value={name}
        onChange={(event) => setName(event.target.value)} />
    </label>
    <p className="page-note">{name.length}/50</p>
    <fieldset className="knowledge-scope" aria-label="生效范围">
      <label><input type="radio" name="knowledge-scope" aria-label="用户" checked={scope === 'user'}
        onChange={() => setScope('user')} />用户</label>
      <label><input type="radio" name="knowledge-scope" aria-label="工作区" checked={scope === 'workspace'}
        onChange={() => setScope('workspace')} />工作区</label>
    </fieldset>
    {scope === 'user'
      ? <p className="page-note">当前用户的所有现有及未来工作区均可使用此知识库。</p>
      : <div className="knowledge-workspace-scope">
        <button type="button" className="text-button" aria-label="选择工作区" aria-expanded={menuOpen}
          onClick={() => setMenuOpen(value => !value)}>选择工作区</button>
        {menuOpen
          ? <div className="small-menu knowledge-workspace-menu" role="menu" aria-label="工作区列表"
            onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMenuOpen(false) } }}>
            {workspaces.length === 0
              ? <p className="page-note">暂无工作区</p>
              : workspaces.map((workspace) => <button key={workspace.workspaceId} type="button" role="menuitemcheckbox"
                aria-label={`工作区选项 ${workspace.title}`} aria-checked={selected.includes(workspace.workspaceId)}
                onClick={() => setSelected(selected.includes(workspace.workspaceId)
                  ? selected.filter((id) => id !== workspace.workspaceId)
                  : [...selected, workspace.workspaceId])}>{workspace.title}</button>)}
          </div>
          : null}
        {selected.length > 0
          ? <div className="knowledge-chips" aria-label="已选工作区">
            {selected.map((id) => <span className="knowledge-chip" key={id}>
              {workspaces.find((workspace) => workspace.workspaceId === id)?.title ?? id}
            </span>)}
          </div>
          : null}
      </div>}
    {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
    {createBlocked !== null ? <p className="page-note" role="note">{createBlocked}</p> : null}
    <footer className="mcp-form-footer">
      <button type="button" className="text-button" aria-label="取消" onClick={onClose}>取消</button>
      <button type="button" className="primary-button" aria-label="创建" disabled={createBlocked !== null}
        title={createBlocked ?? undefined}
        onClick={() => {
          if (!canCreate) return
          setBusy(true)
          setNotice('')
          void createDesktopKnowledgeBase({
            name: name.trim(),
            scope,
            workspaceRefs: scope === 'user' ? [] : selected,
          }).then((outcome) => {
            setBusy(false)
            if (outcome.ok) {
              onCreated?.()
              onClose()
              return
            }
            setNotice(explainRefusal('知识库创建未生效', outcome.code ?? 'knowledge-store-unavailable', '未创建任何条目。'))
          })
        }}>创建</button>
    </footer>
  </Modal>
}

export function AppendKnowledgeCardDialog({ baseId, baseName, onClose, onCreated }: {
  readonly baseId: string
  readonly baseName: string
  readonly onClose: () => void
  readonly onCreated?: () => void
}): ReactNode {
  const [title, setTitle] = useState('知识卡')
  const [content, setContent] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const blocked = busy
    ? '正在写入，请等待本次结果。'
    : content.trim() === ''
      ? '填写卡片正文后可写入。'
      : title.trim() === ''
        ? '填写卡片标题后可写入。'
        : null
  const canWrite = blocked === null
  return <Modal onClose={onClose} closeOnBackdrop={false} closeOnEsc={!busy}
    label={`沉淀知识卡片到 ${baseName}`} className="knowledge-dialog"
    backdropClassName="settings-modal-backdrop"
    initialFocus='input[aria-label="知识卡标题"]'>
      <h2>沉淀知识卡片</h2>
      <p className="page-note">写入知识库「{baseName}」，任务对话可以按需引用。</p>
      <label className="workspace-create-field">标题
        <input aria-label="知识卡标题" value={title} disabled={busy}
          onChange={(event) => setTitle(event.currentTarget.value)} />
      </label>
      <label className="workspace-create-field">正文
        <textarea aria-label="知识卡正文" rows={5} value={content} disabled={busy}
          placeholder="例如：这批货的清关资质红线与申诉话术" onChange={(event) => setContent(event.currentTarget.value)} />
      </label>
      {notice !== '' ? <p className="page-note knowledge-dialog-notice" role="status">{notice}</p> : null}
      {blocked !== null ? <p className="page-note" role="note">{blocked}</p> : null}
      <footer className="mcp-form-footer">
        <button type="button" className="text-button" aria-label="取消" onClick={onClose}>取消</button>
        <button type="button" className="primary-button" aria-label="写入知识卡" disabled={!canWrite}
          title={blocked ?? undefined}
          onClick={() => {
            if (!canWrite) return
            setBusy(true); setNotice('')
            void createDesktopKnowledgeBase({ kind: 'note-append', baseId, title: title.trim(), content: content.trim() }).then((outcome) => {
              setBusy(false)
              if (outcome.ok) { onCreated?.(); onClose(); return }
              setNotice(explainRefusal('知识卡片写入未生效', outcome.code ?? 'knowledge-store-unavailable', '未写入任何内容。'))
            })
          }}>写入</button>
      </footer>
  </Modal>
}

export function KnowledgeToolbarAndFacets({
  engineTotalCount,
  engineLocalCount,
  engineMcpCount,
  engineEnabledCount,
  knowledgeView,
  onSelectView,
  openedBaseId,
  categoryFilter,
  setCategoryFilter,
  filter,
  setFilter,
  filterOpen,
  setFilterOpen,
  workspaces,
  kbQuery,
  setKbQuery,
  citationFacet,
  setCitationFacet,
}: {
  readonly engineTotalCount: number | null
  readonly engineLocalCount: number | null
  readonly engineMcpCount: number | null
  readonly engineEnabledCount: number | null
  readonly knowledgeView: '知识库' | '知识图谱' | '授权范围'
  readonly onSelectView: (view: '知识库' | '知识图谱' | '授权范围') => void
  readonly openedBaseId: string | null
  readonly categoryFilter: KnowledgeCategoryFilter
  readonly setCategoryFilter: (category: KnowledgeCategoryFilter) => void
  readonly filter: string
  readonly setFilter: (filter: string) => void
  readonly filterOpen: boolean
  readonly setFilterOpen: (updater: (prev: boolean) => boolean) => void
  readonly workspaces: readonly KnowledgeWorkspaceOption[]
  readonly kbQuery: string
  readonly setKbQuery: (query: string) => void
  readonly citationFacet: 'all' | 'enabled' | 'disabled'
  readonly setCitationFacet: (facet: 'all' | 'enabled' | 'disabled') => void
}): ReactNode {
  const hasFilters = filter !== '全部工作区' || categoryFilter !== 'all' || citationFacet !== 'all' || kbQuery.trim() !== ''
  return <>
    <div className="kb-engine-bar" aria-label="知识检索引擎概览">
      <StatusDot tone="success" label="全文与语义混合检索（离线可用）" />
      <span className="kb-engine-sep" aria-hidden="true">·</span>
      <span className="kb-engine-pill">
        {engineLocalCount !== null && engineMcpCount !== null
          ? `本地 ${String(engineLocalCount)} 座 · 外部 ${String(engineMcpCount)} 座${engineMcpCount > 0 ? '（文档数：未知）' : ''}`
          : '范围：本地库 + 外部按需查询（文档数：未知）'}
      </span>
      {engineTotalCount !== null && engineEnabledCount !== null
        ? <>
          <span className="kb-engine-sep" aria-hidden="true">·</span>
          <span className="kb-engine-pill kb-engine-pill-num">{`共 ${String(engineTotalCount)} 座 · 已开启引用 ${String(engineEnabledCount)} 座`}</span>
        </>
        : null}
    </div>
    <div className="sg-toolbar knowledge-topbar">
      <SegmentedControl
        roleMode="tablist"
        label="知识视图"
        value={knowledgeView}
        onChange={onSelectView}
        options={[
          { value: '知识库', label: '知识库', id: 'knowledge-view-tab-list', ariaControls: 'knowledge-view-panel', ariaLabel: '知识库' },
          { value: '知识图谱', label: '知识图谱', id: 'knowledge-view-tab-graph', ariaControls: 'knowledge-view-panel', ariaLabel: '知识图谱' },
          { value: '授权范围', label: '授权范围', id: 'knowledge-view-tab-auth', ariaControls: 'knowledge-view-panel', ariaLabel: '授权范围' },
        ]}
      />
      <div className="knowledge-topbar-tools">
        {knowledgeView === '知识库' && openedBaseId === null
          ? <div className="relative">
            <button type="button" className="text-button knowledge-filter-trigger" aria-label="全部工作区" title={`当前工作区筛选：${filter}`} aria-expanded={filterOpen}
              aria-haspopup="menu" onClick={() => setFilterOpen(value => !value)}>{filter}</button>
            {filterOpen
              ? <div className="small-menu" role="menu" aria-label="工作区筛选">
                {['全部工作区', ...workspaces.map((workspace) => workspace.title)].map((label) => <button
                  key={label} type="button" role="menuitemradio" aria-checked={filter === label}
                  onClick={() => { setFilter(label); setFilterOpen(() => false) }}>{label}</button>)}
              </div>
              : null}
          </div>
          : null}
        {knowledgeView !== '授权范围'
          ? <input aria-label="搜索知识库" placeholder="搜索知识库" value={kbQuery}
            onChange={(event) => setKbQuery(event.target.value)} />
          : null}
      </div>
    </div>
    {knowledgeView === '知识库' && openedBaseId === null
      ? <div className="kb-category-row">
        <SegmentedControl<KnowledgeCategoryFilter>
          label="知识库分类"
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={[
            { value: 'all', label: '全部', ariaLabel: '分类 全部' },
            { value: 'personal', label: '我的', ariaLabel: '分类 我的' },
            { value: 'workspace', label: '工作区', ariaLabel: '分类 工作区' },
            { value: 'mcp', label: '外部库', ariaLabel: '分类 外部库' },
            { value: 'sage_pack', label: '官方知识包', ariaLabel: '分类 官方知识包' },
          ]}
        />
        <div className="sg-facet-row" role="group" aria-label="知识库引用状态筛选">
          {([['all', '全部引用状态'], ['enabled', '引用已开启'], ['disabled', '引用已关闭']] as const).map(([key, label]) => (
            <button key={key} type="button" className="sg-facet-chip" aria-pressed={citationFacet === key}
              onClick={() => setCitationFacet(key)}>{label}</button>
          ))}
          {hasFilters
            ? <button type="button" className="text-button" aria-label="清空知识库筛选"
              onClick={() => { setFilter('全部工作区'); setCategoryFilter('all'); setCitationFacet('all'); setKbQuery('') }}>清空筛选</button>
            : null}
        </div>
      </div>
      : null}
  </>
}

export function AutomationPlaybookCard({
  copy,
  playbooks,
  playbookRuns,
  onRunPlaybook,
  onOpenOrchestration,
}: {
  readonly copy: DesktopCopyCatalog
  readonly playbooks: readonly { readonly playbookRef: string, readonly name: string, readonly steps: readonly unknown[] }[] | undefined
  readonly playbookRuns: readonly DesktopPlaybookRun[] | undefined
  readonly onRunPlaybook: ((playbookRef: string) => Promise<string | null>) | undefined
  readonly onOpenOrchestration: (() => void) | undefined
}): ReactNode {
  const [playbookRef, setPlaybookRef] = useState('')
  const [runNote, setRunNote] = useState('')
  return <section className="usage-card" aria-label="运行内容">
    <h2>按协作流程运行</h2>
    {playbooks === undefined
      ? <p className="page-note" role="status">{copy.common.loading}</p>
      : playbooks.length === 0
        ? <p className="page-note" role="status">{copy.automation.noWorkflows}</p>
        : <div className="automation-playbook-row">
          <label className="workspace-create-field">协作流程
            <select aria-label="选择协作流程" value={playbookRef} onChange={(event) => setPlaybookRef(event.currentTarget.value)}>
              <option value="">选择协作流程</option>
              {playbooks.map(book => <option key={book.playbookRef} value={book.playbookRef}>{book.name}</option>)}
            </select>
          </label>
          <button type="button" className="text-button" aria-label="立即运行流程"
            disabled={playbookRef === '' || onRunPlaybook === undefined}
            onClick={() => {
              if (onRunPlaybook === undefined) return
              setRunNote('')
              void onRunPlaybook(playbookRef).then((code) => {
                setRunNote(code === null ? '已启动一次运行，结果会记在下方。' : explainRefusal('运行流程没成功', code))
              })
            }}>立即运行流程</button>
        </div>}
    {runNote !== '' ? <p className="page-note" role="status">{runNote}</p> : null}
    {playbookRuns !== undefined && playbookRuns.length > 0
      ? <ul className="workspace-list" aria-label="协作流程运行记录">
        {playbookRuns.map((run) => {
          const steps = run.steps ?? []
          const succeeded = steps.filter((s) => s.status === 'succeeded').length
          const failed = steps.filter((s) => s.status === 'failed').length
          const skipped = steps.filter((s) => s.status === 'skipped').length
          return <li key={run.runRef} className="matter-row partition-row">
            <div className="partition-row-main">
              <strong>{`${run.playbookName} · ${run.startedAt}`}</strong>
              <small>{`共 ${String(run.stepCount)} 步 · 完成 ${String(succeeded)} · 失败 ${String(failed)} · 跳过 ${String(skipped)}`}</small>
            </div>
            {onOpenOrchestration !== undefined
              ? <button type="button" className="text-button" aria-label={`查看 ${run.playbookName} 分工图`} onClick={onOpenOrchestration}>查看分工图</button>
              : null}
          </li>
        })}
      </ul>
      : null}
  </section>
}
