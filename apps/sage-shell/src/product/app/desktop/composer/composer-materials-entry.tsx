import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ComposerKnowledgeSubmenu, type ComposerKnowledgeItem } from './composer-knowledge-submenu.js'
import { createDesktopEditDraft } from './edit-drafts.js'
import { createDesktopFileReference, listDesktopFileCandidates, useDesktopFileReference, type DesktopFileCandidate } from './files.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'

/** ADR-0311: the observed file-candidates submenu state (O02.files.menu.open). */
type FilesMenuState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'read'; readonly entries: readonly DesktopFileCandidate[]; readonly truncated: boolean }
  | { readonly kind: 'refused'; readonly code: string }

/**
 * Figma composer entry 「资料」: one chip owning both material channels —
 * 上传附件 (OS picker → candidate chips → per-item upload) and
 * 工作区文件 (search → reference → read/edit-draft). The two channels stay
 * distinct inside the menu because their honesty contracts differ: an upload
 * candidate is not yet stored; a reference is run-local and reports 已引用.
 */
export function ComposerMaterialsEntry({ open, onOpenChange, notice, workspaceRoot, matterRef, onPickAttachments, attachmentsBusy, onInsertFileText, onRefreshState, badgeCount, onAddWorkspace, addWorkspaceDisabledReason, knowledgeItems, activeExpertName, onToggleKnowledgeBase }: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly notice: (message: string) => void
  /** In-play attachment items (candidate through stored); 0 or absent renders no badge. */
  readonly badgeCount?: number
  readonly workspaceRoot?: string
  readonly matterRef?: string
  /** Composer-owned pick flow; absent = the upload channel is not wired here. */
  readonly onPickAttachments?: () => void
  readonly attachmentsBusy?: boolean
  readonly onInsertFileText?: (name: string, text: string) => void
  readonly onRefreshState?: () => void
  /** C1: adopt any local directory as the next task's workspace. Absent = the flow is not
   *  wired here; `addWorkspaceDisabledReason` names why the entry is inert. */
  readonly onAddWorkspace?: () => void
  readonly addWorkspaceDisabledReason?: string
  readonly knowledgeItems?: readonly ComposerKnowledgeItem[]
  readonly activeExpertName?: string | null
  readonly onToggleKnowledgeBase?: (baseId: string, nextSelected: boolean) => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [filesOpen, setFilesOpen] = useState(false)
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const [filesQuery, setFilesQuery] = useState('')
  const [files, setFiles] = useState<FilesMenuState>({ kind: 'idle' })
  const [referenceBusy, setReferenceBusy] = useState<string | null>(null)
  const [referenceNote, setReferenceNote] = useState<string | null>(null)
  const [reference, setReference] = useState<{ readonly referenceId: string; readonly name: string } | null>(null)
  const [useNote, setUseNote] = useState<string | null>(null)
  const [useBusy, setUseBusy] = useState(false)
  const filesItem = useRef<HTMLButtonElement>(null)
  const knowledgeItem = useRef<HTMLButtonElement>(null)
  const filesInput = useRef<HTMLInputElement>(null)
  const filesEpoch = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const resetSubmenu = () => {
    setFilesOpen(false); setKnowledgeOpen(false); setFilesQuery(''); setFiles({ kind: 'idle' }); filesEpoch.current += 1
    setReference(null); setReferenceNote(null); setUseNote(null)
  }
  const close = () => { onOpenChange(false); resetSubmenu(); opener.current?.focus() }
  const openFilesMenu = () => {
    if (workspaceRoot === undefined) return
    setKnowledgeOpen(false)
    setFilesOpen(true)
    setFilesQuery('')
    setFiles({ kind: 'loading' })
    const epoch = ++filesEpoch.current
    void listDesktopFileCandidates(workspaceRoot, '').then((result) => {
      if (epoch !== filesEpoch.current) return
      setFiles(result.state === 'read'
        ? { kind: 'read', entries: result.entries, truncated: result.truncated }
        : { kind: 'refused', code: result.code })
    })
  }
  const backToRoot = () => { resetSubmenu(); filesItem.current?.focus() }
  const takeReference = async (entry: DesktopFileCandidate) => {
    if (workspaceRoot === undefined || matterRef === undefined) return
    if (referenceBusy !== null) return
    setReferenceBusy(entry.path)
    setReferenceNote(null)
    try {
      const outcome = await createDesktopFileReference(workspaceRoot, entry.path)
      if (outcome.kind === 'created') {
        setReference({ referenceId: outcome.reference.referenceId, name: entry.name })
        setUseNote(null)
        setReferenceNote(`已引用：${entry.name}（引用只在本次运行有效，重启后失效）。`)
      } else if (outcome.kind === 'unknown') {
        setReferenceNote('引用超时了，草稿内容已保留。')
      } else {
        setReferenceNote(explainRefusal('引用文件没成功', outcome.code, '草稿内容已保留。'))
      }
    } finally {
      setReferenceBusy(null)
    }
  }
  const useReference = async () => {
    if (reference === null || useBusy) return
    setUseBusy(true)
    setUseNote(null)
    try {
      const outcome = await useDesktopFileReference(reference.referenceId)
      if (outcome.kind === 'live') {
        if (outcome.text !== null && onInsertFileText !== undefined) {
          onInsertFileText(reference.name, outcome.text)
        }
        setUseNote(outcome.text === null
          ? '该文件不是纯文本，无法直接插入内容。'
          : `已读取 ${String(outcome.text.length)} 个字符。`)
      } else if (outcome.kind === 'stale') {
        setUseNote(explainRefusal('原文件已变更', outcome.code, '旧引用已失效，请重新选择文件。'))
        setReference(null)
      } else if (outcome.kind === 'unknown') {
        setUseNote('读取文件超时了，请重试。')
      } else {
        setUseNote(explainRefusal('读取文件没成功', outcome.code, '引用可能已失效，请重新选择。'))
      }
    } finally {
      setUseBusy(false)
    }
  }
  useEffect(() => { if (filesOpen) filesInput.current?.focus() }, [filesOpen])
  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      onOpenChange(false)
      resetSubmenu()
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { onOpenChange(false); resetSubmenu() }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', outside)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (filesOpen) {
      if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); backToRoot() }
      return
    }
    if (knowledgeOpen) {
      if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); setKnowledgeOpen(false); knowledgeItem.current?.focus() }
      return
    }
    if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
    if (!items.length) return
    event.preventDefault()
    const index = items.findIndex(item => item === document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  const filesReady = workspaceRoot !== undefined && matterRef !== undefined
  return <div className="relative" ref={root} onKeyDown={open ? keys : undefined}>
    <button type="button" className="composer-entry" aria-label="资料" aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? 'composer-materials-menu' : undefined} ref={opener}
      onClick={() => { if (open) close(); else { resetSubmenu(); onOpenChange(true) } }}>
      <Icon name="attachment" size={16} />资料
      {badgeCount !== undefined && badgeCount > 0
        ? <span className="composer-entry-badge" aria-hidden="true" title={`${String(badgeCount)} 项附件`}>{badgeCount > 99 ? '99+' : badgeCount}</span>
        : null}
    </button>
    {open && <div className={`small-menu context-menu composer-entry-menu${filesOpen || knowledgeOpen ? ' files-open' : ''}`} id="composer-materials-menu" ref={menu} role="menu" aria-label="资料">
      <button type="button" role="menuitem" aria-label="上传附件"
        disabled={onPickAttachments === undefined || attachmentsBusy === true}
        onClick={() => {
          if (onPickAttachments === undefined) { notice('暂不支持在这里上传附件，草稿已保留。'); return }
          close()
          onPickAttachments()
        }}>
        <span className="composer-context-item"><Icon name="attachment" size={16} />上传附件</span>
        {attachmentsBusy === true ? <small>选择中…</small> : null}
      </button>
      <button type="button" role="menuitem" aria-label="添加文件夹"
        disabled={onAddWorkspace === undefined || addWorkspaceDisabledReason !== undefined}
        title={addWorkspaceDisabledReason}
        onClick={() => {
          if (onAddWorkspace === undefined || addWorkspaceDisabledReason !== undefined) return
          close()
          onAddWorkspace()
        }}>
        <span className="composer-context-item"><Icon name="folder" size={16} />添加文件夹…</span>
      </button>
      {addWorkspaceDisabledReason !== undefined
        ? <p className="composer-menu-note" role="status">{addWorkspaceDisabledReason}</p>
        : null}
      {workspaceRoot !== undefined
        ? <div className="context-files">
          <button type="button" role="menuitem" ref={filesItem} aria-label="工作区文件" aria-haspopup="menu"
            aria-expanded={filesOpen} className={filesOpen ? 'active' : ''}
            onClick={() => { if (filesOpen) backToRoot(); else openFilesMenu() }}>
            <span className="composer-context-item"><Icon name="folder" size={16} />工作区文件</span>
          </button>
          {filesOpen && <div className="small-menu context-files-menu" aria-label="工作区文件">
            <input ref={filesInput} className="context-files-search" aria-label="搜索工作区文件"
              placeholder="搜索工作区文件" value={filesQuery} aria-controls="context-files-rows"
              onChange={(event) => setFilesQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') { event.stopPropagation(); if (filesQuery === '') { event.preventDefault(); backToRoot() } }
              }} />
            {files.kind === 'loading' ? <p className="context-files-note" role="status">正在读取文件候选……</p> : null}
            {files.kind === 'refused'
              ? <p className="context-files-note" role="status" data-reason={files.code}>文件候选暂时读不出来。</p>
              : null}
            {files.kind === 'read'
              ? (() => {
                const query = filesQuery.trim().toLowerCase()
                const rows = query === '' ? files.entries : files.entries.filter((entry) => entry.name.toLowerCase().includes(query))
                return <>
                  {rows.length === 0
                    ? <p className="context-files-note" role="status">没有匹配的文件</p>
                    : <div id="context-files-rows" role="menu" aria-label="文件候选">
                      {rows.map((entry) => <button type="button" role="menuitem" key={entry.path} aria-label={`选择文件 ${entry.name}`}
                        disabled={!filesReady || referenceBusy !== null}
                        onClick={() => { void takeReference(entry) }}>
                        <span className="composer-context-item"><Icon name="file" size={16} />{entry.name}</span>
                        {referenceBusy === entry.path ? <small>读取中…</small> : null}
                      </button>)}
                    </div>}
                  {files.truncated ? <p className="context-files-note">仅显示前 {files.entries.length} 项。</p> : null}
                  {referenceNote !== null ? <p className="context-files-note" role="status">{referenceNote}</p> : null}
                  {reference !== null
                    ? <div className="context-files-use">
                      <button type="button" className="text-button" aria-label={`读取引用内容 ${reference.name}`}
                        disabled={useBusy} onClick={() => { void useReference() }}>
                        {useBusy ? '读取中…' : `读取「${reference.name}」的内容`}
                      </button>
                      <button type="button" className="text-button" aria-label={`生成修改稿 ${reference.name}`}
                        disabled={useBusy}
                        onClick={() => {
                          if (useBusy) return
                          setUseBusy(true)
                          setUseNote(null)
                          void createDesktopEditDraft(reference.referenceId).then((outcome) => {
                            setUseBusy(false)
                            if (outcome.kind === 'created') {
                              setUseNote(`已生成修改稿 ${outcome.draft.draftId}（可在工作区页查看与比对差异）。`)
                              onRefreshState?.()
                              setTimeout(() => { close() }, 500)
                            } else if (outcome.kind === 'unknown') {
                              setUseNote('生成修改草稿超时了，请重试。')
                            } else {
                              setUseNote(explainRefusal('生成修改草稿没成功', outcome.code))
                            }
                          })
                        }}>生成修改稿</button>
                      {useNote !== null ? <p className="context-files-note" role="status">{useNote}</p> : null}
                    </div>
                    : null}
                </>
              })()
              : null}
          </div>}
        </div>
        : <button type="button" role="menuitem" aria-label="工作区文件：暂不可用"
          onClick={() => { notice('请先绑定文件夹后再引用文件，草稿已保留。'); close() }}>
          <span className="composer-context-item"><Icon name="folder" size={16} />工作区文件</span><small>需先绑文件夹</small>
        </button>}
      {onToggleKnowledgeBase !== undefined
        ? <div className="context-files">
          <button type="button" role="menuitem" ref={knowledgeItem} aria-label={copy.knowledge.composerSubmenuLabel}
            aria-haspopup="menu" aria-expanded={knowledgeOpen} className={knowledgeOpen ? 'active' : ''}
            onClick={() => {
              if (knowledgeOpen) { setKnowledgeOpen(false); knowledgeItem.current?.focus() }
              else { resetSubmenu(); setKnowledgeOpen(true) }
            }}>
            <span className="composer-context-item"><Icon name="grid" size={16} />{copy.knowledge.composerSubmenuLabel}</span>
          </button>
          {knowledgeOpen && <div className="small-menu context-files-menu" aria-label={copy.knowledge.composerSubmenuLabel}>
            <ComposerKnowledgeSubmenu activeExpertName={activeExpertName ?? null} items={knowledgeItems ?? []} onToggleBase={onToggleKnowledgeBase} />
          </div>}
        </div>
        : null}
      {!filesReady ? <p className="context-files-note" role="status">先开始或打开一个任务，才能附加文件。</p> : null}
    </div>}
  </div>
}
