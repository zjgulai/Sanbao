/**
 * F05 (Figma 帧 41 · 638:2 / 2724:651): `资料详情` Document Detail view & `引用关闭态` switch.
 */
import { useState, type ReactNode } from 'react'
import { createDesktopKnowledgeBase } from '../client/client.js'
import { ExtensionDetailShell } from '../extensions/extension-items.js'
import type { DesktopKnowledgeEntry } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'

export const D97_SCANNED_PDF_WARNING = '未检测到可提取文字（疑似扫描件）'

export type D97KbEntryView = DesktopKnowledgeEntry & {
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

export function renderD97KbProgressLine(p: { readonly fileName?: string; readonly percent: number; readonly chapterCount?: number; readonly scannedPdfSuspected?: boolean; readonly extractWarning?: string }): ReactNode {
  const warn = p.scannedPdfSuspected === true
  const tone = warn ? 'warning' : p.percent < 100 ? 'brand' : 'success'
  const text = warn
    ? `${p.fileName ? `${p.fileName} · ` : ''}${p.extractWarning ?? D97_SCANNED_PDF_WARNING}`
    : p.percent < 100
      ? `解析与建立索引中… ${String(Math.max(0, Math.min(99, Math.round(p.percent))))}%`
      : `已索引 · ${String(p.chapterCount ?? 1)} 章节`
  return <span className="d97-kb-progress" role={warn ? 'alert' : 'status'} data-tone={tone}>
    <span className="d97-kb-dot" data-tone={tone} aria-hidden="true" />
    <span>{text}</span>
  </span>
}

export function inspectD97KbEntryStatus(entry: D97KbEntryView): {
  readonly scannedPdfSuspected: boolean
  readonly extractWarning: string | null
  readonly chapterCount: number
} {
  const validChars = entry.content.replace(/\s+/gu, '').length
  const scannedPdfSuspected = entry.scannedPdfSuspected === true
    || entry.content.includes(D97_SCANNED_PDF_WARNING)
    || entry.title.includes('疑似扫描件')
    || ((entry.title.toLowerCase().includes('.pdf') || (entry.sourceRef?.toLowerCase().includes('scanned') ?? false)) && validChars < 12)
  const headingCount = (entry.content.match(/^#{1,3}\s+\S/gmu) ?? []).length
  const chapterCount = entry.chapterCount && entry.chapterCount >= 1
    ? entry.chapterCount
    : Math.max(1, headingCount || Math.ceil(entry.content.length / 800))
  return {
    scannedPdfSuspected,
    extractWarning: scannedPdfSuspected ? (entry.extractWarning?.trim() || D97_SCANNED_PDF_WARNING) : null,
    chapterCount,
  }
}

export function KnowledgeDocumentDetail({
  baseName,
  baseCitationEnabled,
  entry,
  onBack,
  onChanged,
}: {
  readonly baseName: string
  readonly baseCitationEnabled: boolean
  readonly entry: DesktopKnowledgeEntry
  readonly onBack: () => void
  readonly onChanged?: (() => void) | undefined
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState(entry.title)
  const [draftContent, setDraftContent] = useState(entry.content)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const entryEnabled = entry.citationEnabled !== false
  const effectiveEnabled = baseCitationEnabled && entryEnabled
  const estimatedPages = Math.max(1, Math.ceil(entry.content.length / 800))
  const citedCount = entry.citationCount ?? 0
  const d97Status = inspectD97KbEntryStatus(entry as D97KbEntryView)

  const toggleCitation = () => {
    if (busy) return
    setBusy(true)
    setNote('')
    void createDesktopKnowledgeBase({
      kind: 'citation-toggle',
      baseId: entry.baseId,
      entryId: entry.entryId,
      citationEnabled: !entryEnabled,
    }).then((outcome) => {
      setBusy(false)
      if (outcome.ok) {
        onChanged?.()
        return
      }
      setNote(explainRefusal('引用状态修改未生效', outcome.code ?? 'knowledge-store-unavailable'))
    })
  }

  const saveEdit = () => {
    if (busy || draftTitle.trim() === '' || draftContent.trim() === '') return
    setBusy(true)
    setNote('')
    void createDesktopKnowledgeBase({
      kind: 'entry-update',
      baseId: entry.baseId,
      entryId: entry.entryId,
      title: draftTitle.trim(),
      content: draftContent.trim(),
    }).then((outcome) => {
      setBusy(false)
      if (outcome.ok) {
        setEditing(false)
        setNote('资料内容已保存。')
        onChanged?.()
        return
      }
      setNote(explainRefusal('编辑资料未生效', outcome.code ?? 'knowledge-store-unavailable'))
    })
  }

  const removeEntry = () => {
    if (busy) return
    setBusy(true)
    setNote('')
    void createDesktopKnowledgeBase({
      kind: 'entry-remove',
      baseId: entry.baseId,
      entryId: entry.entryId,
    }).then((outcome) => {
      setBusy(false)
      if (outcome.ok) {
        onChanged?.()
        onBack()
        return
      }
      setNote(explainRefusal('删除资料未生效', outcome.code ?? 'knowledge-store-unavailable'))
    })
  }

  const meta = [
    `知识中心 / ${baseName}`,
    `预估页数 ${String(estimatedPages)} 页`,
    d97Status.scannedPdfSuspected
      ? (d97Status.extractWarning ?? D97_SCANNED_PDF_WARNING)
      : effectiveEnabled ? `已索引 · ${String(d97Status.chapterCount)} 章节 · 允许引用` : '引用关闭态',
    `被引用 ${String(citedCount)} 次`,
    `来源 ${entry.sourceRef ?? '手动沉淀'}`,
    `更新于 ${entry.createdAt}`,
  ].join(' · ')

  return <ExtensionDetailShell
    backLabel={baseName === '' ? '知识库' : baseName}
    title={entry.title}
    meta={meta}
    ariaLabel={`资料详情 ${entry.title}`}
    onBack={onBack}>
    <div className="knowledge-detail-actions" aria-label="资料操作栏">
      <button type="button" className="text-button" aria-label={`编辑资料 ${entry.title}`}
        disabled={busy} onClick={() => { setDraftTitle(entry.title); setDraftContent(entry.content); setEditing((v) => !v); setConfirmRemove(false) }}>
        {editing ? '收起编辑' : '编辑资料'}
      </button>
      {confirmRemove
        ? <>
          <button type="button" className="danger-button" aria-label={`确认删除资料 ${entry.title}`}
            disabled={busy} onClick={removeEntry}>确认删除资料</button>
          <button type="button" className="text-button" aria-label={`取消删除资料 ${entry.title}`}
            disabled={busy} onClick={() => setConfirmRemove(false)}>取消</button>
        </>
        : <button type="button" className="text-button" aria-label={`删除资料 ${entry.title}`}
          disabled={busy} onClick={() => { setConfirmRemove(true); setEditing(false) }}>删除资料</button>}
    </div>
    {editing
      ? <section className="usage-card" aria-label="编辑资料表单">
        <label className="workspace-create-field">资料标题
          <input aria-label="资料标题" maxLength={256} value={draftTitle} disabled={busy}
            onChange={(event) => setDraftTitle(event.currentTarget.value)} />
        </label>
        <label className="workspace-create-field">资料正文
          <textarea aria-label="资料正文输入" rows={5} value={draftContent} disabled={busy}
            onChange={(event) => setDraftContent(event.currentTarget.value)} />
        </label>
        <div className="page-tools">
          <button type="button" className="primary-button" aria-label="保存资料修改"
            disabled={busy || draftTitle.trim() === '' || draftContent.trim() === ''}
            onClick={saveEdit}>保存修改</button>
          <button type="button" className="text-button" aria-label="取消资料编辑"
            disabled={busy} onClick={() => setEditing(false)}>取消</button>
        </div>
      </section>
      : null}
    <div className="settings-observed-row" aria-label="资料引用设置">
      <span className="settings-row-text">
        <strong>允许在对话中引用</strong>
        <small>
          {!baseCitationEnabled
            ? '所属知识库已暂停对话引用；开启知识库总开关后本资料即可生效。'
            : entryEnabled
              ? '发送消息时，Sage 会按工作区权限与混合语义检索自动召回本资料。'
              : '已关闭对话引用：发送消息时不会自动检索或注入本资料。'}
        </small>
      </span>
      <button
        type="button"
        role="switch"
        aria-label={`切换资料引用 ${entry.title}`}
        aria-checked={entryEnabled}
        disabled={busy}
        className={entryEnabled ? 'switch-pill active' : 'switch-pill'}
        onClick={toggleCitation}
      />
    </div>
    {d97Status.scannedPdfSuspected
      ? renderD97KbProgressLine({ percent: 100, scannedPdfSuspected: true, extractWarning: d97Status.extractWarning ?? D97_SCANNED_PDF_WARNING })
      : null}
    {!effectiveEnabled
      ? <p className="page-note" role="status" data-citation="disabled">当前处于引用关闭态：对话检索已跳过此资料。</p>
      : null}
    {note !== '' ? <p className="page-note" role="alert">{note}</p> : null}
    <section className="usage-card" aria-label="资料正文预览">
      <h2>资料正文</h2>
      <p className="knowledge-entry-full">{entry.content.trim() === '' ? '（本条没有正文）' : entry.content}</p>
    </section>
  </ExtensionDetailShell>
}
