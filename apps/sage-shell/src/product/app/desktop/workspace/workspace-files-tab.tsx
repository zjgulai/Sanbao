import { useEffect, useState, type ReactNode } from 'react'

import { EditDraftsSection } from '../composer/edit-drafts-view.js'
import type { DesktopEditDraftSlot } from '../composer/edit-drafts.js'
import { listDesktopFileCandidates, type DesktopFileCandidate } from '../composer/files.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { Icon } from '../ui/icons.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { StatePanel } from '../ui/state-panel.js'

export interface WorkspaceFilesTabProps {
  readonly workspaceRoot: string
  readonly listFiles?: typeof listDesktopFileCandidates
  readonly editDrafts?: DesktopEditDraftSlot
  readonly matterSelected?: boolean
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

function isDirectoryEntry(entry: DesktopFileCandidate): boolean {
  return entry.name.endsWith('/') || entry.path.endsWith('/')
}

/** WSX-03 (ADR-0587): read-only workspace directory browser paired with controlled EditDraftsSection. */
export function WorkspaceFilesTab({
  workspaceRoot,
  listFiles = listDesktopFileCandidates,
  editDrafts,
  matterSelected = false,
  onDraftsChanged,
}: WorkspaceFilesTabProps): ReactNode {
  const [currentPath, setCurrentPath] = useState('')
  const [loading, setLoading] = useState(true)
  const [entries, setEntries] = useState<readonly DesktopFileCandidate[]>([])
  const [truncated, setTruncated] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [errorText, setErrorText] = useState('')
  const [navNotice, setNavNotice] = useState<{ readonly code: string; readonly text: string } | null>(null)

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
    const outcome = await listFiles(workspaceRoot, normalized)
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
      <section className="workspace-block" aria-label="目录文件只读浏览">
        <p className="workspace-note" role="status">{DESKTOP_COPY.workspace.filesReadOnlyNotice}</p>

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
              label: DESKTOP_COPY.common.retry,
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
              return (
                <li key={entry.path} className="ws-files-row">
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
                    <span>
                      <Icon name="file" size={14} />
                      <span>{` ${entry.name}`}</span>
                    </span>
                  )}
                  <span className="page-note">{dir ? '文件夹' : '只读文件'}</span>
                </li>
              )
            })}
          </ul>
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
