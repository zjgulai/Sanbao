import { useEffect, useState, type ReactNode } from 'react'

import { EditDraftsSection } from '../composer/edit-drafts-view.js'
import { createDesktopEditDraft, type DesktopEditDraftSlot } from '../composer/edit-drafts.js'
import {
  createDesktopFileReference,
  listDesktopFileCandidates,
  useDesktopFileReference,
  type DesktopFileCandidate,
} from '../composer/files.js'
import { Icon } from '../ui/icons.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'
import { openDesktopExcelDiff } from '../composer/excel-diff.js'
import { excelDiffRefusalText } from '../composer/excel-diff-copy.js'
import { UndoWritebackStack, type ExcelWritebackSnapshotView } from './undo-writeback-stack.js'
import { StorefrontDraftSection } from './storefront-draft-section.js'

export interface WorkspaceFilesTabProps {
  readonly workspaceRoot: string
  readonly workspaceId?: string
  readonly listFiles?: typeof listDesktopFileCandidates
  readonly editDrafts?: DesktopEditDraftSlot
  readonly excelSnapshots?: readonly ExcelWritebackSnapshotView[]
  readonly onRollbackExcelSnapshot?: (reviewId: string) => Promise<{ readonly ok: boolean; readonly receiptRef?: string; readonly code?: string }>
  readonly matterSelected?: boolean
  readonly matterRef?: string
  readonly defaultUndoStackOpen?: boolean
  readonly onDraftsChanged?: () => void
}

function isSafeRelativeDir(relativePath: string): boolean {
  if (relativePath === '') return true
  if (relativePath.includes('\u0000') || relativePath.startsWith('/') || relativePath.startsWith('\\') || relativePath.includes('\\')) {
    return false
  }
  return relativePath.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

function stripTrailingSlash(path: string): string {
  return path.endsWith('/') ? path.slice(0, -1) : path
}

const PREVIEW_PAGE_LINES = 200

interface FilePreviewState {
  readonly name: string
  readonly path: string
  readonly referenceId: string
  readonly version: string
  readonly offset: number
  readonly limit: number
  readonly text: string | null
  readonly lines: number
  readonly eof: boolean
  readonly loading: boolean
  readonly error: string | null
}

function isDirectoryEntry(entry: DesktopFileCandidate): boolean {
  return entry.name.endsWith('/') || entry.path.endsWith('/')
}

/** WSX-03 (ADR-0587): read-only workspace directory browser paired with controlled EditDraftsSection. */
export function WorkspaceFilesTab({
  workspaceRoot,
  workspaceId,
  listFiles = listDesktopFileCandidates,
  editDrafts,
  excelSnapshots,
  onRollbackExcelSnapshot,
  matterSelected = false,
  matterRef,
  defaultUndoStackOpen = false,
  onDraftsChanged,
}: WorkspaceFilesTabProps): ReactNode {
  const copy = useDesktopCopy()
  const [currentPath, setCurrentPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [entries, setEntries] = useState<readonly DesktopFileCandidate[]>([])
  const [truncated, setTruncated] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [errorText, setErrorText] = useState('')
  const [navNotice, setNavNotice] = useState<{ readonly code: string; readonly text: string } | null>(null)
  const [draftActionBusy, setDraftActionBusy] = useState<string | null>(null)
  const [draftActionNote, setDraftActionNote] = useState<string | null>(null)
  const [preview, setPreview] = useState<FilePreviewState | null>(null)

  const loadPreviewPage = async (referenceId: string, name: string, path: string, version: string, offset: number): Promise<void> => {
    setPreview((prev) => ({
      name,
      path,
      referenceId,
      version,
      offset,
      limit: PREVIEW_PAGE_LINES,
      text: prev?.referenceId === referenceId ? prev.text : null,
      lines: 0,
      eof: false,
      loading: true,
      error: null,
    }))
    const used = await useDesktopFileReference(referenceId, { offset, limit: PREVIEW_PAGE_LINES })
    if (used.kind === 'live') {
      const text = used.text ?? ''
      const lineCount = used.lines ?? (text === '' ? 0 : text.split('\n').length)
      setPreview({
        name,
        path,
        referenceId,
        version: used.reference.version,
        offset: used.offset ?? offset,
        limit: used.limit ?? PREVIEW_PAGE_LINES,
        text,
        lines: lineCount,
        eof: used.eof ?? lineCount < PREVIEW_PAGE_LINES,
        loading: false,
        error: null,
      })
      return
    }
    if (used.kind === 'stale') {
      setPreview({
        name,
        path,
        referenceId,
        version: used.reference.version,
        offset,
        limit: PREVIEW_PAGE_LINES,
        text: null,
        lines: 0,
        eof: false,
        loading: false,
        error: explainRefusal('原文件已发生变化，已清空旧预览', used.code),
      })
      return
    }
    setPreview({
      name,
      path,
      referenceId,
      version,
      offset,
      limit: PREVIEW_PAGE_LINES,
      text: null,
      lines: 0,
      eof: false,
      loading: false,
      error: used.kind === 'unknown' ? '读取预览超时，请重试。' : explainRefusal('读取预览未成功', used.code),
    })
  }

  const openFilePreview = async (entry: DesktopFileCandidate): Promise<void> => {
    if (draftActionBusy !== null) return
    setDraftActionBusy(`preview:${entry.path}`)
    setDraftActionNote(null)
    try {
      const refRes = await createDesktopFileReference(workspaceRoot, entry.path)
      if (refRes.kind !== 'created') {
        setDraftActionNote(refRes.kind === 'unknown' ? '读取文件引用超时，请重试。' : explainRefusal('无法预览该文件', refRes.code))
        return
      }
      await loadPreviewPage(refRes.reference.referenceId, entry.name, entry.path, refRes.reference.version, 1)
    } finally {
      setDraftActionBusy(null)
    }
  }

  /** T-W3-04: the workbook review entry. It opens the isolated window; this tab only reports
   *  whether that window was requested, never claims a diff was shown. */
  const openExcelReview = async (entry: DesktopFileCandidate): Promise<void> => {
    if (draftActionBusy !== null) return
    if (matterRef === undefined) {
      setDraftActionNote('请先在当前任务里选中一个事项，再打开单元格对比。')
      return
    }
    setDraftActionBusy(`excel:${entry.path}`)
    setDraftActionNote(null)
    try {
      const outcome = await openDesktopExcelDiff({ matterRef, path: entry.path })
      if (outcome.state === 'opened') {
        setDraftActionNote(`已打开「${entry.name}」的单元格对比窗口。`)
        return
      }
      setDraftActionNote(excelDiffRefusalText(outcome.code))
    } finally {
      setDraftActionBusy(null)
    }
  }

  const openFileForDraft = async (entry: DesktopFileCandidate): Promise<void> => {
    if (draftActionBusy !== null) return
    if (!matterSelected) {
      setDraftActionNote('请先关联一个进行中的事项，再为该文件创建修改草稿。')
      return
    }
    setDraftActionBusy(entry.path)
    setDraftActionNote(null)
    try {
      const refRes = await createDesktopFileReference(workspaceRoot, entry.path)
      if (refRes.kind !== 'created') {
        setDraftActionNote(refRes.kind === 'unknown' ? '引用文件超时，请重试。' : explainRefusal('无法引用该文件', refRes.code))
        return
      }
      const draftRes = await createDesktopEditDraft(refRes.reference.referenceId)
      if (draftRes.kind === 'created') {
        setDraftActionNote(`已为「${entry.name}」生成修改草稿。`)
        onDraftsChanged?.()
      } else {
        setDraftActionNote(draftRes.kind === 'unknown' ? '生成草稿超时，请刷新确认。' : explainRefusal('未生成修改草稿', draftRes.code))
      }
    } finally {
      setDraftActionBusy(null)
    }
  }

  const loadDirectory = async (nextPath: string): Promise<void> => {
    const normalized = stripTrailingSlash(nextPath)
    if (!isSafeRelativeDir(normalized)) {
      setNavNotice({
        code: 'file-path-outside-workspace',
        text: explainRefusal('读取目录未完成', 'file-path-outside-workspace'),
      })
      return
    }
    setNavNotice(null)
    setLoading(true)
    setErrorCode(null)
    setErrorText('')
    const outcome = await listFiles(workspaceRoot, normalized, { includeDirectories: true })
    setLoading(false)
    if (outcome.state === 'refused') {
      setEntries([])
      setTruncated(false)
      setErrorCode(outcome.code)
      setErrorText(explainRefusal('读取目录未完成', outcome.code))
      return
    }
    setCurrentPath(normalized)
    setEntries(outcome.entries)
    setTruncated(outcome.truncated)
  }

  useEffect(() => {
    void loadDirectory('')
  }, [workspaceRoot, listFiles])

  const segments = currentPath === '' ? [] : currentPath.split('/')

  return (
    <div className="ws-files-panel" aria-label="工作区文件与草稿">
      <UndoWritebackStack
        defaultOpen={defaultUndoStackOpen}
        {...(editDrafts === undefined ? {} : { slot: editDrafts })}
        {...(excelSnapshots === undefined ? {} : { excelSnapshots })}
        {...(onRollbackExcelSnapshot === undefined ? {} : { onRollbackExcelSnapshot })}
        {...(onDraftsChanged === undefined ? {} : { onChanged: onDraftsChanged })}
      />
      {workspaceId === undefined ? null : <StorefrontDraftSection workspaceId={workspaceId} />}
      <section className="workspace-block" aria-label="目录文件只读浏览">
        <p className="workspace-note" role="status">{copy.workspace.filesReadOnlyNotice}</p>

        <nav className="ws-files-breadcrumbs" aria-label="目录路径面包屑">
          <button
            type="button"
            className="text-button"
            aria-label="返回根目录"
            disabled={loading}
            onClick={() => { void loadDirectory('') }}
          >
            根目录
          </button>
          {segments.map((segment, index) => {
            const target = segments.slice(0, index + 1).join('/')
            return (
              <span key={target}>
                {' / '}
                <button
                  type="button"
                  className="text-button"
                  disabled={loading}
                  onClick={() => { void loadDirectory(target) }}
                >
                  {segment}
                </button>
              </span>
            )
          })}
        </nav>

        {navNotice === null ? null : (
          <p className="workspace-note" role="alert" data-reason={navNotice.code}>
            {navNotice.text}
          </p>
        )}

        {errorCode !== null ? (
          <StatePanel
            tone="unavailable"
            icon="refresh"
            reason={errorCode}
            title="目录暂不可读"
            detail={errorText}
            primary={{
              label: copy.common.retry,
              onClick: () => { void loadDirectory(currentPath) },
            }}
          />
        ) : loading ? (
          <p className="workspace-note" role="status">正在读取目录文件…</p>
        ) : entries.length === 0 ? (
          <p className="workspace-note" role="status">当前目录暂无可列出文件。</p>
        ) : (
          <ul className="ws-files-list" aria-label="目录文件清单">
            {entries.map((entry) => {
              const dir = isDirectoryEntry(entry)
              const depth = entry.path.replace(/\/$/u, '').split('/').filter(Boolean).length - 1
              return (
                <li key={entry.path} className="ws-files-row" data-depth={Math.min(4, Math.max(0, depth))}>
                  {dir ? (
                    <button
                      type="button"
                      className="text-button"
                      aria-label={`打开目录 ${entry.name}`}
                      onClick={() => { void loadDirectory(entry.path) }}
                    >
                      <Icon name="folder" size={14} />
                      <span>{entry.name}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`为 ${entry.name} 创建修改草稿`}
                        disabled={draftActionBusy !== null}
                        onClick={() => { void openFileForDraft(entry) }}
                      >
                        <Icon name="file" size={14} />
                        <span>{entry.name}</span>
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        aria-label={`只读预览 ${entry.name}`}
                        disabled={draftActionBusy !== null}
                        onClick={() => { void openFilePreview(entry) }}
                      >
                        预览
                      </button>
                      {entry.name.toLowerCase().endsWith('.xlsx') ? (
                        <button
                          type="button"
                          className="text-button"
                          aria-label={`对比 ${entry.name} 的单元格修改稿`}
                          disabled={draftActionBusy !== null}
                          onClick={() => { void openExcelReview(entry) }}
                        >
                          {draftActionBusy === `excel:${entry.path}` ? '打开中…' : '单元格对比'}
                        </button>
                      ) : null}
                    </>
                  )}
                  <span className="page-note">{dir ? '文件夹' : matterSelected ? '点击创建草稿' : '只读文件'}</span>
                </li>
              )
            })}
          </ul>
        )}
        {draftActionNote === null ? null : <p className="workspace-note" role="status">{draftActionNote}</p>}

        {preview === null ? null : (
          <section className="ws-file-preview" aria-label="文件只读预览">
            <div className="sage-chat-card-head">
              <strong>{preview.path} · 版本 <code>{preview.version.slice(0, 12)}</code></strong>
              <span className="page-note">
                {preview.lines > 0
                  ? `第 ${String(preview.offset)}–${String(preview.offset + preview.lines - 1)} 行`
                  : '只读分页'}
              </span>
            </div>
            {preview.error !== null
              ? <p className="workspace-note" role="alert">{preview.error}</p>
              : preview.loading && preview.text === null
                ? <p className="workspace-note" role="status">正在分页读取文件内容…</p>
                : <pre className="edit-draft-diff-body">{(preview.text ?? '').split('\n').map((line, i) => `${String(preview.offset + i).padStart(4, ' ')} | ${line}`).join('\n')}</pre>}
            <div className="control-actions">
              <button type="button" className="text-button" aria-label="文件预览上一页"
                disabled={preview.loading || preview.offset <= 1}
                onClick={() => { void loadPreviewPage(preview.referenceId, preview.name, preview.path, preview.version, Math.max(1, preview.offset - PREVIEW_PAGE_LINES)) }}>
                上一页
              </button>
              <button type="button" className="text-button" aria-label="文件预览下一页"
                disabled={preview.loading || preview.eof || preview.error !== null}
                onClick={() => { void loadPreviewPage(preview.referenceId, preview.name, preview.path, preview.version, preview.offset + PREVIEW_PAGE_LINES) }}>
                下一页
              </button>
              <button type="button" className="text-button" aria-label="关闭文件预览"
                onClick={() => setPreview(null)}>
                关闭预览
              </button>
            </div>
          </section>
        )}

        {!truncated ? null : (
          <p className="page-note" role="status">文件较多，当前仅展示前一段列表，可点击子目录继续浏览。</p>
        )}
      </section>

      <EditDraftsSection
        {...(editDrafts === undefined ? {} : { slot: editDrafts })}
        matterSelected={matterSelected}
        {...(onDraftsChanged === undefined ? {} : { onChanged: onDraftsChanged })}
      />
    </div>
  )
}
