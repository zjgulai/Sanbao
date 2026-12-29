import { useState, type ReactNode } from 'react'

import { createDesktopKnowledgeBase, pickDesktopImportSource } from '../client/client.js'
import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import type { DesktopKnowledgeBaseDetail, DesktopKnowledgeEntry } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { ExtensionDetailShell } from '../extensions/extension-items.js'
import { D97_SCANNED_PDF_WARNING, KnowledgeDocumentDetail, inspectD97KbEntryStatus, renderD97KbProgressLine, type D97KbEntryView } from './knowledge-document-detail.js'
import { KnowledgeBaseActions } from './knowledge-base-actions.js'
import { ExternalKnowledgeBaseDetail } from './external-kb-detail.js'

export interface D97KbImportProgressView {
  readonly baseId?: string
  readonly fileName: string
  readonly percent: number
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

export const KB_SCOPE_LABEL: Record<string, string> = { user: '我的', workspace: '工作区' }

export interface KnowledgeBaseSessionPick {
  readonly baseId?: string
  readonly kind?: 'local' | 'mcp'
  readonly name: string
  readonly path: string
  readonly notes?: readonly string[]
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
export function KnowledgeBaseDetail({ base, detail, onBack, onUseKnowledgeBase, onAppendCard, onImported, onDeleted, importingProgress = null }: {
  readonly base: DesktopKnowledgeBase | null
  readonly detail: DesktopKnowledgeBaseDetail | null
  readonly onBack: () => void
  readonly onUseKnowledgeBase?: (base: KnowledgeBaseSessionPick) => void
  readonly onAppendCard?: (baseId: string, baseName: string) => void
  /** A06: the detail is its own read, so an import must re-read it, not just the state slot. */
  readonly onImported?: () => void
  readonly onDeleted?: () => void
  readonly importingProgress?: D97KbImportProgressView | null
}): ReactNode {
  const [entryQuery, setEntryQuery] = useState('')
  const [openEntryId, setOpenEntryId] = useState<string | null>(null)
  const [detailEntryId, setDetailEntryId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [localProgress, setLocalProgress] = useState<D97KbImportProgressView | null>(null)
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
    setLocalProgress({ baseId: base.baseId, fileName: '正在选择文件', percent: 15 })
    try {
      const pick = await pickDesktopImportSource()
      if (!pick.ok) {
        setLocalProgress(null)
        if (!pick.cancelled) setImportNote(explainRefusal('导入未生效', pick.code ?? 'source-pick-unavailable', '没有写入任何内容。'))
        return
      }
      const st = inspectD97KbEntryStatus({ entryId: '', baseId: base.baseId, title: pick.fileName, content: pick.text, createdAt: '', sourceRef: null })
      const isScannedPdf = st.scannedPdfSuspected
      const estChapters = st.chapterCount
      setLocalProgress({ baseId: base.baseId, fileName: pick.fileName, percent: 65, chapterCount: estChapters })
      const outcome = await createDesktopKnowledgeBase({ kind: 'document-import', baseId: base.baseId, fileName: pick.fileName, text: pick.text, sourceToken: pick.token })
      if (outcome.ok) {
        setLocalProgress({ baseId: base.baseId, fileName: pick.fileName, percent: 100, chapterCount: estChapters, scannedPdfSuspected: isScannedPdf, ...(isScannedPdf ? { extractWarning: D97_SCANNED_PDF_WARNING } : {}) })
        setImportNote(isScannedPdf ? D97_SCANNED_PDF_WARNING : `已导入「${pick.fileName}」 · 已索引 · ${String(estChapters)} 章节。`)
        onImported?.()
      } else {
        setLocalProgress(null)
        setImportNote(explainRefusal('导入未生效', outcome.code ?? 'knowledge-store-unavailable', '没有写入任何内容。'))
      }
    } catch {
      setLocalProgress(null)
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
                ? [`外部连接器：${base.mcpBinding.mcpServerName}`]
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
    {(importingProgress ?? localProgress) !== null ? renderD97KbProgressLine((importingProgress ?? localProgress)!) : null}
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
                      {(() => {
                        const d97Status = inspectD97KbEntryStatus(entry as D97KbEntryView)
                        if (d97Status.scannedPdfSuspected) {
                          return renderD97KbProgressLine({ percent: 100, scannedPdfSuspected: true, extractWarning: `${d97Status.extractWarning ?? D97_SCANNED_PDF_WARNING} · 更新于 ${entry.createdAt}` })
                        }
                        return [
                          entry.citationEnabled === false || !baseCitationEnabled
                            ? '引用关闭态'
                            : `已索引 · ${String(d97Status.chapterCount)} 章节`,
                          `被引用 ${String(entry.citationCount ?? 0)} 次`,
                          entry.sourceRef === null ? null : `来源 ${entry.sourceRef}`,
                          `更新于 ${entry.createdAt}`,
                        ].filter((part) => part !== null).join(' · ')
                      })()}
                    </small>
                  </li>
                })}
              </ul>}
          </>}
  </ExtensionDetailShell>
}
