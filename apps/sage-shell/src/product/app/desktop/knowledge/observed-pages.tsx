import { AutomationForm, BUILTIN_AUTOMATION_TEMPLATES } from '../automation/automation-form.js'
import { submitDesktopFeedback } from '../session/governance.js'
/**
 * 观测页面的壳：知识库、自动化，以及创建知识库对话框。
 *
 * 为什么单独成文件：这些页面与 DesktopPage 的组合根无关，各自只在路由选择处被引用一次；
 * 它们的变化原因是「源产品的某一页长什么样」，不是「壳如何装配页面」。混在同一个 2500 行
 * 文件里时，改一页的观察形状要在装配代码里翻找。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import { createDesktopKnowledgeBase, pickDesktopImportSource, type DesktopPlaybookRun, type DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import { readDesktopKnowledgeBase, type DesktopAutomation, type DesktopAutomationDefinition, type DesktopDomain, type DesktopKnowledgeBaseDetail, type DesktopKnowledgeEntry, type DesktopScheduleCatalog } from '../lifecycle-actions.js'
import { AutomationRunsPanel } from '../automation/automation-runs-panel.js'
import { KnowledgeOwnershipGroups, accessTierText, readableOnly } from './knowledge-ownership-view.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { PageHeader } from '../ui/page-header.js'
import { Modal } from '../ui/dialog.js'
import { handleTablistKeyDown } from '../ui/tablist.js'
import { TabPanel } from '../ui/tab-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import { DomainTicketsPanel } from '../matter/domain-tickets-panel.js'
import { SchedulePanel } from '../session/schedule-panel.js'
import { KnowledgeGraphView } from './knowledge-graph-view.js'
import { KnowledgeDocumentDetail } from './knowledge-document-detail.js'
import { KnowledgeBaseActions } from './knowledge-base-actions.js'
import { RepoWikiSection } from './repo-wiki-section.js'
import { CreateMcpKnowledgeDialog } from './mcp-kb-create-dialog.js'
import { ExternalKnowledgeBaseDetail } from './external-kb-detail.js'
import { ExtensionCard, ExtensionDetailShell } from '../extensions/extension-items.js'

const KB_SCOPE_LABEL: Record<string, string> = { user: '我的', workspace: '工作区' }

function knowledgeBaseCardFacts(base: DesktopKnowledgeBase): { readonly label: string, readonly value: string }[] {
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

export type KnowledgeBaseSessionPick = {
  readonly baseId?: string
  readonly kind?: 'local' | 'mcp'
  readonly name: string
  readonly path: string
  readonly notes?: readonly string[]
}

/** T09 knowledge list: `read` renders the real local bases as matrix cards plus the Repo Wiki
 *  projection; an empty index is its own honest phrase, not the unavailable note. `unavailable`
 *  keeps the named reason and zero rows. `undefined`（尚未读取）只说「尚未读取」且不带原因；
 *  未读取不是失败读取。 */
function knowledgeBasesView(
  slot: DesktopReadoutKnowledge | undefined,
  options: {
    readonly query: string
    readonly filter: string
    readonly citationFacet: 'all' | 'enabled' | 'disabled'
    readonly workspaces: readonly KnowledgeWorkspaceOption[]
    /** R8: the whole card opens the base's own page; the card's action buttons do not. */
    readonly onOpenBase: (baseId: string) => void
    readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
    readonly onAppendDiskCard?: (baseId: string, baseName: string) => void
    readonly onCreate?: () => void
    readonly onToggleBaseCitation?: (baseId: string, nextEnabled: boolean) => void
    readonly onKnowledgeChanged?: () => void
    readonly onTopNote?: (text: string) => void
  },
): ReactNode {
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
              { label: isMcp ? DESKTOP_COPY.knowledge.kindMcp : DESKTOP_COPY.knowledge.kindLocal, badge: 'info' },
              { label: KB_SCOPE_LABEL[base.scope] ?? base.scope, badge: 'origin' },
              { label: accessTierText(base), badge: 'state' },
              ...(disconnected ? [{ label: DESKTOP_COPY.knowledge.mcpDisconnected, badge: 'state' as const }] : []),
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
                  notes: isMcp && base.mcpBinding !== undefined ? [`外部 MCP 连接器：${base.mcpBinding.mcpServerName}`] : [`已落盘条目数：${String(base.documentCount)}`],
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

const KNOWLEDGE_SUMMARY_CHARS = 120

/** R8: each entry's own text is the only summary that exists — it is the head of the entry, never
 *  a generated blurb. The full body stays one expand away: `content` is the real field. */
function knowledgeEntrySummary(entry: DesktopKnowledgeEntry): string {
  const text = entry.content.trim()
  if (text === '') return '（本条没有正文）'
  return text.length > KNOWLEDGE_SUMMARY_CHARS ? `${text.slice(0, KNOWLEDGE_SUMMARY_CHARS)}…` : text
}

/** R8 + K2: one named base's own page — full-page detail shell, real base facts, searchable
 *  entries whose full `content` expands in place. `unavailable` keeps the store's reason; a true
 *  empty read says 「还没有资料」 and offers no add action, because no add action is wired. */
function KnowledgeBaseDetail({ base, detail, onBack, onUseKnowledgeBase, onAppendCard, onImported, onDeleted }: {
  readonly base: DesktopKnowledgeBase | null
  readonly detail: DesktopKnowledgeBaseDetail | null
  readonly onBack: () => void
  readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
  readonly onAppendCard?: (baseId: string, baseName: string) => void
  /** A06: the detail is its own read, so an import must re-read it, not just the state slot. */
  readonly onImported?: () => void
  readonly onDeleted?: () => void
}): ReactNode {
  const [entryQuery, setEntryQuery] = useState('')
  const [openEntryId, setOpenEntryId] = useState<string | null>(null)
  const [detailEntryId, setDetailEntryId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [importNote, setImportNote] = useState('')
  const resolvedBase = detail !== null && detail.state === 'read' ? detail.base : base
  const baseCitationEnabled = resolvedBase?.citationEnabled !== false
  const name = base?.name ?? (detail !== null && detail.state === 'read' ? detail.base.name : '')
  const needle = entryQuery.trim().toLowerCase()
  const entries = detail !== null && detail.state === 'read'
    ? needle === '' ? detail.entries
      : detail.entries.filter((entry) => entry.title.toLowerCase().includes(needle) || entry.content.toLowerCase().includes(needle))
    : []
  const focusedEntry = detailEntryId !== null && detail !== null && detail.state === 'read'
    ? detail.entries.find((e) => e.entryId === detailEntryId) ?? null
    : null
  if (focusedEntry !== null) {
    return <KnowledgeDocumentDetail baseName={name} baseCitationEnabled={baseCitationEnabled} entry={focusedEntry}
      onBack={() => setDetailEntryId(null)} onChanged={onImported} />
  }
  const meta = base === null ? '' : [
    KB_SCOPE_LABEL[base.scope] ?? base.scope,
    base.workspaceRefs.length > 0 ? `关联工作区 ${String(base.workspaceRefs.length)} 个` : null,
    base.path,
    `更新于 ${base.updatedAt}`,
  ].filter((part): part is string => part !== null).join(' · ')
  // A06 + BR-65: the renderer asks main to pick; main owns the dialog, reads the
  // file itself and issues the submit token. The receipt is not the projection —
  // a success re-reads the base's own detail.
  const runImport = async (): Promise<void> => {
    if (base === null) return
    setImporting(true)
    setImportNote('')
    try {
      const pick = await pickDesktopImportSource()
      if (!pick.ok) {
        if (!pick.cancelled) setImportNote(explainRefusal('导入未生效', pick.code ?? 'source-pick-unavailable', '没有写入任何内容。'))
        return
      }
      const outcome = await createDesktopKnowledgeBase({ kind: 'document-import', baseId: base.baseId, fileName: pick.fileName, text: pick.text, sourceToken: pick.token })
      if (outcome.ok) {
        setImportNote(`已导入「${pick.fileName}」。条目数已更新。`)
        onImported?.()
      } else {
        setImportNote(explainRefusal('导入未生效', outcome.code ?? 'knowledge-store-unavailable', '没有写入任何内容。'))
      }
    } catch {
      setImportNote('读取文件失败——没有写入任何内容。')
    } finally {
      setImporting(false)
    }
  }
  return <ExtensionDetailShell backLabel="知识库" title={name === '' ? '知识库详情' : name}
    meta={meta} ariaLabel={name === '' ? '知识库详情' : `知识库详情 ${name}`} onBack={onBack}>
    {base !== null
      ? <div className="knowledge-detail-actions">
        {base.kind !== 'mcp'
          ? <>
            <button type="button" className="text-button" aria-label={`导入文件到 ${name}`}
              disabled={importing} onClick={() => void runImport()}>
              {importing ? '正在导入…' : '导入文件'}
            </button>
            {onAppendCard !== undefined
              ? <button type="button" className="text-button" aria-label={`沉淀知识卡片 ${name}`}
                onClick={() => onAppendCard(base.baseId, name)}>沉淀卡片</button>
              : null}
          </>
          : null}
        {onUseKnowledgeBase !== undefined
          ? <button type="button" className="text-button" aria-label={`带入知识库 ${name}`}
            onClick={() => {
              const realNotes = base.kind === 'mcp' && base.mcpBinding !== undefined
                ? [`外部 MCP 连接器：${base.mcpBinding.mcpServerName}`]
                : detail !== null && detail.state === 'read' && detail.entries.length > 0
                  ? detail.entries.slice(0, 5).map((entry) => `${entry.title}：${knowledgeEntrySummary(entry)}`)
                  : [`已落盘条目数：${String(base.documentCount)}`]
              onUseKnowledgeBase({ baseId: base.baseId, kind: base.kind ?? 'local', name: base.name, path: base.path, notes: realNotes })
            }}>带入会话</button>
          : null}
        <button type="button" role="switch" aria-label={`切换知识库对话引用 ${name}`} aria-checked={baseCitationEnabled}
          className={baseCitationEnabled ? 'switch-pill active' : 'switch-pill'}
          onClick={() => {
            void createDesktopKnowledgeBase({ kind: 'citation-toggle', baseId: base.baseId, citationEnabled: !baseCitationEnabled }).then((outcome) => {
              if (outcome.ok) onImported?.()
              else setImportNote(explainRefusal('引用开关更新未生效', outcome.code ?? 'knowledge-store-unavailable'))
            })
          }} />
        <KnowledgeBaseActions baseId={base.baseId} baseName={name}
          {...(onImported === undefined ? {} : { onRenamed: onImported, onRefresh: onImported })}
          onDeleted={onDeleted ?? onBack}
          onStatus={setImportNote} />
      </div>
      : null}
    {!baseCitationEnabled ? <p className="page-note" role="status" data-citation="disabled">当前知识库处于引用关闭态：发送消息时不会自动检索库内资料。</p> : null}
    {importNote !== '' ? <p className="page-note" role="status">{importNote}</p> : null}
    {resolvedBase?.kind === 'mcp' && resolvedBase.mcpBinding !== undefined
      ? <ExternalKnowledgeBaseDetail base={resolvedBase} {...(onImported === undefined ? {} : { onSaved: onImported })} />
      : detail === null
      ? <p className="page-note" role="status">{`正在读取知识库「${name}」…`}</p>
      : detail.state === 'unavailable'
        ? <div className="empty-card"><p className="page-note" role="status" data-reason={detail.reason}>{detail.reason === 'knowledge-base-not-found'
          ? '这个知识库已不存在——请返回列表刷新后重试。'
          : '知识库详情暂时读不出来——不据此断言没有资料。'}</p></div>
        : detail.entries.length === 0
          ? <div className="empty-card"><p className="page-note" role="status">还没有资料</p></div>
          : <>
            <input className="knowledge-entry-search" aria-label="搜索条目" placeholder="搜索条目标题或正文"
              value={entryQuery} onChange={(event) => setEntryQuery(event.currentTarget.value)} />
            {entries.length === 0
              ? <div className="empty-card"><p className="page-note" role="status">没有匹配的条目——换个关键词试试。</p></div>
              : <ul className="knowledge-entries" aria-label="知识库条目">
                {entries.map((entry) => {
                  const open = openEntryId === entry.entryId
                  return <li className="knowledge-entry" key={entry.entryId} data-knowledge-entry-id={entry.entryId} data-citation={entry.citationEnabled === false || !baseCitationEnabled ? 'disabled' : 'enabled'}>
                    <div className="settings-observed-row">
                      <button type="button" className="knowledge-entry-toggle" aria-expanded={open}
                        aria-label={`${open ? '收起' : '展开'}条目 ${entry.title}`}
                        onClick={() => setOpenEntryId(open ? null : entry.entryId)}>
                        <strong className="knowledge-entry-title">{entry.title}</strong>
                        {!open ? <span className="knowledge-entry-summary">{knowledgeEntrySummary(entry)}</span> : null}
                      </button>
                      <button type="button" className="text-button" aria-label={`资料详情 ${entry.title}`}
                        onClick={() => setDetailEntryId(entry.entryId)}>资料详情</button>
                    </div>
                    {open
                      ? <p className="knowledge-entry-full">{entry.content.trim() === '' ? '（本条没有正文）' : entry.content}</p>
                      : null}
                    <small className="page-note">
                      {[
                        entry.citationEnabled === false || !baseCitationEnabled ? '引用关闭态' : '已索引',
                        `被引用 ${String(entry.citationCount ?? 0)} 次`,
                        entry.sourceRef === null ? null : `来源 ${entry.sourceRef}`,
                        `更新于 ${entry.createdAt}`,
                      ].filter((part) => part !== null).join(' · ')}
                    </small>
                  </li>
                })}
              </ul>}
          </>}
  </ExtensionDetailShell>
}

export interface KnowledgeWorkspaceOption {
  readonly workspaceId: string
  readonly title: string
}

/** ADR-0308: the create-knowledge dialog (observed shape only) — the create action answers the
 *  honest T12 refusal; nothing is created. The workspace menu uses the real workspace titles. */
function CreateKnowledgeDialog({ workspaces, onClose, onCreated }: {
  readonly workspaces: readonly KnowledgeWorkspaceOption[]
  readonly onClose: () => void
  /** Called after the store committed. The list still comes from the next state read — the
   *  receipt is not a projection, and this dialog must not paint a row nobody has read back. */
  readonly onCreated?: () => void
}): ReactNode {
  const [name, setName] = useState('')
  const [scope, setScope] = useState<'user' | 'workspace'>('user')
  const [selected, setSelected] = useState<readonly string[]>([])
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  // Q3-28: every disabled primary action names its own blocker inline and in `title`.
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
              // Close on success: the created row belongs to the list, not to this dialog.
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

/** K3: 沉淀知识卡片的真实写入对话框——标题与正文都由用户填写，不再借用搜索框文字或
 *  硬编码兜底内容。写路由是既有的 note-append。 */
function AppendKnowledgeCardDialog({ baseId, baseName, onClose, onCreated }: {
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

export function KnowledgePage({ readoutKnowledge, workspaces = [], onKnowledgeChanged, onUseKnowledgeBase, onOpenConnectors }: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly workspaces?: readonly KnowledgeWorkspaceOption[]
  /** Re-read `/.sage/state` after a committed create. The receipt is not a projection. */
  readonly onKnowledgeChanged?: () => void
  readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
  readonly onOpenConnectors?: () => void
}): ReactNode {
  const [kbQuery, setKbQuery] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filter, setFilter] = useState<string>('全部工作区')
  const [citationFacet, setCitationFacet] = useState<'all' | 'enabled' | 'disabled'>('all')
  const [creating, setCreating] = useState(false)
  const [creatingMcp, setCreatingMcp] = useState(false)
  const [cardTarget, setCardTarget] = useState<{ readonly baseId: string, readonly name: string } | null>(null)
  const [topNote, setTopNote] = useState('')
  // R8: the open base and its own read. The sequence token drops a late answer for a base the
  // user already left — it must not paint under the next base's name.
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
  // S042: the graph is a second tab inside 知识中心 — same shell, separate read route.
  const [knowledgeView, setKnowledgeView] = useState<'知识库' | '知识图谱'>('知识库')
  return <section className="knowledge-page" aria-label="知识中心">
    <PageHeader
      title="知识中心"
      subtitle="集中管理本机与外部知识库，对话时按需引用。"
      secondaryActions={<div className="page-tools">
        <button type="button" className="text-button" aria-label="刷新"
          onClick={() => {
            if (onKnowledgeChanged !== undefined) {
              onKnowledgeChanged()
              // The open detail is its own read; a state refresh alone would leave it stale.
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
            <button type="button" className="text-button" aria-label="创建外部连接知识库" onClick={() => setCreatingMcp(true)}>+ {DESKTOP_COPY.knowledge.createMcpButton}</button>
            <button type="button" className="primary-button" aria-label="创建知识库" onClick={() => setCreating(true)}><Icon name="plus" size={16} />创建知识库</button>
          </div>
          : null}
      </div>}
    />
    <div className="sg-toolbar knowledge-topbar">
      <div className="page-tabs" role="tablist" aria-label="知识视图" onKeyDown={handleTablistKeyDown}>
        <button type="button" role="tab" aria-label="知识库" aria-selected={knowledgeView === '知识库'}
          id="knowledge-view-tab-list" aria-controls="knowledge-view-panel"
          tabIndex={knowledgeView === '知识库' ? 0 : -1}
          className={knowledgeView === '知识库' ? 'active' : ''}
          onClick={() => { setKnowledgeView('知识库'); setTopNote(''); closeBase() }}>知识库</button>
        <button type="button" role="tab" aria-label="知识图谱" aria-selected={knowledgeView === '知识图谱'}
          id="knowledge-view-tab-graph" aria-controls="knowledge-view-panel"
          tabIndex={knowledgeView === '知识图谱' ? 0 : -1}
          className={knowledgeView === '知识图谱' ? 'active' : ''}
          onClick={() => { setKnowledgeView('知识图谱'); setTopNote(''); closeBase() }}>知识图谱</button>
      </div>
      <div className="knowledge-topbar-tools">
        {knowledgeView === '知识库' && openedBaseId === null
          // The menu is `position: absolute; bottom: 100%`, so it keeps a positioned `.relative` ancestor.
          ? <div className="relative">
            <button type="button" className="text-button knowledge-filter-trigger" aria-label="全部工作区" title={`当前工作区筛选：${filter}`} aria-expanded={filterOpen}
              aria-haspopup="menu" onClick={() => setFilterOpen(value => !value)}>{filter}</button>
            {filterOpen
              ? <div className="small-menu" role="menu" aria-label="工作区筛选">
                {['全部工作区', ...workspaces.map((workspace) => workspace.title)].map((label) => <button
                  key={label} type="button" role="menuitemradio" aria-checked={filter === label}
                  onClick={() => { setFilter(label); setFilterOpen(false) }}>{label}</button>)}
              </div>
              : null}
          </div>
          : null}
        <input aria-label="搜索知识库" placeholder="搜索知识库" value={kbQuery}
          onChange={(event) => setKbQuery(event.target.value)} />
      </div>
    </div>
    {knowledgeView === '知识库' && openedBaseId === null
      ? <div className="sg-facet-row" role="group" aria-label="知识库引用状态筛选">
        {([['all', '全部引用状态'], ['enabled', '引用已开启'], ['disabled', '引用已关闭']] as const).map(([key, label]) => (
          <button key={key} type="button" className="sg-facet-chip" aria-pressed={citationFacet === key}
            onClick={() => setCitationFacet(key)}>{label}</button>
        ))}
        {filter !== '全部工作区' || citationFacet !== 'all' || kbQuery.trim() !== ''
          ? <button type="button" className="text-button" aria-label="清空知识库筛选"
            onClick={() => { setFilter('全部工作区'); setCitationFacet('all'); setKbQuery('') }}>清空筛选</button>
          : null}
      </div>
      : null}
    {knowledgeView === '知识图谱'
      ? <TabPanel id="knowledge-view-panel" labelledBy="knowledge-view-tab-graph"><>
          {readoutKnowledge?.state === 'read' && readoutKnowledge.bases.some((b) => b.citationEnabled === false)
            ? <p className="page-note" role="status" data-citation="disabled">{`当前有 ${String(readoutKnowledge.bases.filter((b) => b.citationEnabled === false).length)} 个知识库处于引用关闭态，对话召回已自动跳过相关资料。`}</p>
            : null}
          <KnowledgeGraphView />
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
          onToggleBaseCitation: (baseId, nextEnabled) => {
            void createDesktopKnowledgeBase({ kind: 'citation-toggle', baseId, citationEnabled: nextEnabled }).then((outcome) => {
              if (outcome.ok) onKnowledgeChanged?.()
              else setTopNote(explainRefusal('引用开关更新未生效', outcome.code ?? 'knowledge-store-unavailable'))
            })
          },
          onTopNote: setTopNote,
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
  /** ADR-0441 / B6 (frame 59): the Playbooks this device can run. */
  readonly playbooks?: readonly { readonly playbookRef: string, readonly name: string, readonly steps: readonly unknown[] }[]
  readonly playbookRuns?: readonly DesktopPlaybookRun[]
  readonly onRunPlaybook?: (playbookRef: string) => Promise<string | null>
  /** R11: the state slot (`state.automation`). The read half has no route of its own, so the
   *  page renders the honest unwired card until the caller forwards this slot. */
  readonly automation?: DesktopAutomation
  /** T9: the domain slot (`state.domain`) — tickets and armed Sources; undefined hides it. */
  readonly domain?: DesktopDomain
  /** T4: the Host schedule catalog (`state.scheduleCatalog`); undefined keeps the slot hidden. */
  readonly schedule?: DesktopScheduleCatalog
  /** T4: the admitted matter for schedule writes; null disables creating, undefined is hidden. */
  readonly scheduleMatterRef?: string | null
  readonly onAutomationChanged?: () => void | Promise<void>
  readonly workflowOptions?: readonly { readonly workflowSlug: string, readonly name: string }[]
  readonly initialWorkflowSlug?: string | null
  readonly initialDraft?: { readonly name: string, readonly instruction: string } | null
  readonly onConsumedDraft?: () => void
  readonly lastSampleSize?: number | null
  readonly onOpenWorkflow?: (workflowSlug: string) => void
}): ReactNode {
  const [tab, setTab] = useState<'规则' | '运行记录' | '模板'>('规则')
  const [creating, setCreating] = useState(initialDraft != null)
  const [editingDef, setEditingDef] = useState<DesktopAutomationDefinition | null>(null)
  const [prefillName, setPrefillName] = useState<string | null>(initialDraft?.name ?? null)
  const [prefillTask, setPrefillTask] = useState<string | null>(initialDraft?.instruction ?? null)
  const [playbookRef, setPlaybookRef] = useState('')
  const [runNote, setRunNote] = useState('')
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
        <button type="button" className="text-button" onClick={onBack}>{DESKTOP_COPY.common.backHome}</button>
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
          : DESKTOP_COPY.automation.pendingNote}</p>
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
    <section className="usage-card" aria-label="运行内容">
      <h2>按协作流程运行</h2>
      {playbooks === undefined
        ? <p className="page-note" role="status">{DESKTOP_COPY.common.loading}</p>
        : playbooks.length === 0
          ? <p className="page-note" role="status">{DESKTOP_COPY.automation.noWorkflows}</p>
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
