import { useEffect, useState, type ReactNode } from 'react'

import type { DesktopWorkspaceEntry } from '../client/client.js'
import { Button } from '../ui/button.js'
import { ConfirmDialog, Modal } from '../ui/dialog.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { WorkspaceAppearancePicker, type WorkspaceAppearanceDraft } from './workspace-appearance-picker.js'
import { mutateDesktopWorkspace, WORKSPACE_TITLE_MAX_LENGTH } from './workspace-mutations.js'

export interface WorkspaceEditDialogProps {
  readonly entry: DesktopWorkspaceEntry | null
  readonly open: boolean
  readonly onCancel: () => void
  readonly onSaved: () => void
  readonly mutate?: typeof mutateDesktopWorkspace
}

export interface WorkspaceRemoveDialogProps {
  readonly entry: DesktopWorkspaceEntry | null
  readonly busy?: boolean
  readonly onConfirm: (entry: DesktopWorkspaceEntry) => void
  readonly onCancel: () => void
}

/** WSX-02 (ADR-0587): modal editor combining rename and appearance meta in a single save flow. */
export function WorkspaceEditDialog({
  entry,
  open,
  onCancel,
  onSaved,
  mutate = mutateDesktopWorkspace,
}: WorkspaceEditDialogProps): ReactNode {
  const copy = useDesktopCopy()
  const [title, setTitle] = useState('')
  const [appearance, setAppearance] = useState<WorkspaceAppearanceDraft>({ icon: '', color: '', description: '' })
  const [busy, setBusy] = useState(false)
  const [errorText, setErrorText] = useState('')
  const [errorCode, setErrorCode] = useState<string | null>(null)

  useEffect(() => {
    if (!open || entry === null) return
    setTitle(entry.title)
    setAppearance({
      icon: entry.icon ?? '',
      color: entry.color ?? '',
      description: entry.description ?? '',
    })
    setErrorText('')
    setErrorCode(null)
    setBusy(false)
  }, [open, entry])

  if (!open || entry === null) return null

  const trimmedTitle = title.trim()

  const handleSave = async (): Promise<void> => {
    if (busy || trimmedTitle === '') return

    const titleChanged = trimmedTitle !== entry.title
    const metaPatch: { icon?: string; color?: string; description?: string } = {}
    const nextIcon = appearance.icon.trim()
    const nextColor = appearance.color.trim()
    const nextDesc = appearance.description.trim()

    if (nextIcon !== '' && nextIcon !== (entry.icon ?? '')) metaPatch.icon = nextIcon
    if (nextColor !== '' && nextColor !== (entry.color ?? '')) metaPatch.color = nextColor
    if (nextDesc !== '' && nextDesc !== (entry.description ?? '')) metaPatch.description = nextDesc

    const hasMetaPatch = Object.keys(metaPatch).length > 0
    if (!titleChanged && !hasMetaPatch) {
      onCancel()
      return
    }

    setBusy(true)
    setErrorText('')
    setErrorCode(null)

    try {
      if (titleChanged) {
        const renamed = await mutate({ kind: 'rename', workspaceId: entry.workspaceId, title: trimmedTitle })
        if (renamed.state !== 'settled') {
          const code = renamed.code ?? 'workspace-mutation-failed'
          setErrorCode(code)
          setErrorText(explainRefusal('保存工作区信息未完成', code))
          return
        }
      }

      if (hasMetaPatch) {
        const updated = await mutate({ kind: 'meta', workspaceId: entry.workspaceId, meta: metaPatch })
        if (updated.state !== 'settled') {
          const code = updated.code ?? 'workspace-mutation-failed'
          setErrorCode(code)
          setErrorText(explainRefusal('保存工作区信息未完成', code))
          return
        }
      }

      onSaved()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal label={`编辑工作区 ${entry.title}`} onClose={onCancel} closeOnBackdrop={!busy} closeOnEsc={!busy}>
      <h2>编辑名称与外观</h2>
      <p className="sg-dialog-message">{entry.path}</p>

      <label className="ws-dialog-field">
        <span className="page-note">工作区名称</span>
        <input
          type="text"
          className="sg-field"
          aria-label="工作区名称"
          maxLength={WORKSPACE_TITLE_MAX_LENGTH}
          value={title}
          disabled={busy}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
      </label>

      <WorkspaceAppearancePicker value={appearance} onChange={setAppearance} disabled={busy} />

      {errorText === '' ? null : (
        <p className="workspace-note" role="alert" {...(errorCode === null ? {} : { 'data-reason': errorCode })}>
          {errorText}
        </p>
      )}

      <div className="sg-dialog-actions">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>{copy.common.cancel}</Button>
        <Button
          variant="primary"
          aria-label="保存工作区信息"
          busy={busy}
          disabled={trimmedTitle === ''}
          onClick={() => { void handleSave() }}
        >
          {copy.common.save}
        </Button>
      </div>
    </Modal>
  )
}

/** WSX-02 (ADR-0587 / ADR-0453): explicit confirmation explaining disk directories and files remain untouched. */
export function WorkspaceRemoveDialog({
  entry,
  busy = false,
  onConfirm,
  onCancel,
}: WorkspaceRemoveDialogProps): ReactNode {
  const copy = useDesktopCopy()
  if (entry === null) return null

  return (
    <ConfirmDialog
      variant="danger"
      title={`移出「${entry.title}」？`}
      message={copy.workspace.removePreserveDiskNotice}
      confirmLabel="确认移出"
      cancelLabel={copy.common.cancel}
      busy={busy}
      onConfirm={() => onConfirm(entry)}
      onCancel={onCancel}
    />
  )
}
