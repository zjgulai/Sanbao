import { useEffect, useState, type ReactNode } from 'react'

import {
  adoptDesktopWorkspace,
  pickDesktopWorkspace,
  type DesktopWorkspacePickOutcome,
} from '../matter/adopt.js'
import { Button } from '../ui/button.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import { Modal } from '../ui/dialog.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { WorkspaceAppearancePicker, type WorkspaceAppearanceDraft } from './workspace-appearance-picker.js'
import { mutateDesktopWorkspace, WORKSPACE_TITLE_MAX_LENGTH } from './workspace-mutations.js'

export interface AdoptedWorkspaceReceipt {
  readonly workspaceId: string
  readonly title: string
  readonly path: string
}

export interface WorkspaceAdoptDialogProps {
  readonly open: boolean
  readonly onCancel: () => void
  readonly onAdopted: (outcome: AdoptedWorkspaceReceipt) => void
  readonly pick?: typeof pickDesktopWorkspace
  readonly adopt?: typeof adoptDesktopWorkspace
  readonly mutate?: typeof mutateDesktopWorkspace
}

type PickedCandidate = Extract<DesktopWorkspacePickOutcome, { readonly state: 'picked' }>

/** WSX-05 (ADR-0587 / BR-11 frame 09): pick-and-preview local folder first, commit adopt only on confirm. */
export function WorkspaceAdoptDialog({
  open,
  onCancel,
  onAdopted,
  pick = pickDesktopWorkspace,
  adopt = adoptDesktopWorkspace,
  mutate = mutateDesktopWorkspace,
}: WorkspaceAdoptDialogProps): ReactNode {
  const [picked, setPicked] = useState<PickedCandidate | null>(null)
  const [committedWorkspace, setCommittedWorkspace] = useState<AdoptedWorkspaceReceipt | null>(null)
  const [title, setTitle] = useState('')
  const [appearance, setAppearance] = useState<WorkspaceAppearanceDraft>({ icon: '', color: '', description: '' })
  const [picking, setPicking] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [noticeText, setNoticeText] = useState('')
  const [errorText, setErrorText] = useState('')
  const [errorCode, setErrorCode] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setPicked(null)
    setCommittedWorkspace(null)
    setTitle('')
    setAppearance({ icon: '', color: '', description: '' })
    setPicking(false)
    setCommitting(false)
    setNoticeText('')
    setErrorText('')
    setErrorCode(null)
  }, [open])

  if (!open) return null

  const busy = picking || committing
  const trimmedTitle = title.trim()

  const handlePick = async (): Promise<void> => {
    if (busy) return
    setPicking(true)
    setNoticeText('')
    setErrorText('')
    setErrorCode(null)
    try {
      const outcome = await pick()
      if (outcome.state === 'cancelled') {
        setNoticeText('已取消目录选择；没有创建或绑定任何工作区。')
        return
      }
      if (outcome.state === 'refused') {
        setErrorCode(outcome.code)
        const suffix = outcome.code === 'workspace-overlaps-sage-root'
          ? '，不能选择 Sage 应用数据目录，没有创建或绑定任何工作区。'
          : '，没有创建或绑定任何工作区。'
        setErrorText(explainRefusal('本次未接入', outcome.code, suffix))
        return
      }
      setPicked(outcome)
      setCommittedWorkspace(null)
      setTitle(outcome.existingWorkspace?.title ?? outcome.suggestedTitle)
      setAppearance((current) => ({
        icon: outcome.existingWorkspace?.icon ?? current.icon,
        color: outcome.existingWorkspace?.color ?? current.color,
        description: outcome.existingWorkspace?.description ?? current.description,
      }))
    } finally {
      setPicking(false)
    }
  }

  const handleConfirm = async (): Promise<void> => {
    if (busy || picked === null || trimmedTitle === '') return
    setCommitting(true)
    setNoticeText('')
    setErrorText('')
    setErrorCode(null)
    try {
      let committed = committedWorkspace
      if (committed === null) {
        const adopted = await adopt({ candidateToken: picked.candidateToken })
        if (adopted.state === 'cancelled') {
          setNoticeText('已取消目录选择；没有创建或绑定任何工作区。')
          return
        }
        if (adopted.state === 'refused') {
          setErrorCode(adopted.code)
          const expired = adopted.code === 'workspace-pick-expired' || adopted.code === 'workspace-authority-stale'
          setErrorText(explainRefusal(
            '本次未接入',
            adopted.code,
            expired ? '，请重新选择文件夹。' : '，没有创建或绑定任何工作区。',
          ))
          if (expired) setPicked(null)
          return
        }
        committed = { workspaceId: adopted.workspaceId, title: adopted.title, path: adopted.path }
        setCommittedWorkspace(committed)
      }

      if (trimmedTitle !== committed.title) {
        const renamed = await mutate({ kind: 'rename', workspaceId: committed.workspaceId, title: trimmedTitle })
        if (renamed.state !== 'settled') {
          const code = renamed.code ?? 'workspace-mutation-failed'
          setErrorCode(code)
          setErrorText(explainRefusal('保存工作区信息未完成', code))
          return
        }
        committed = { ...committed, title: trimmedTitle }
        setCommittedWorkspace(committed)
      }

      const prevMeta = picked.existingWorkspace
      const metaPatch: { icon?: string; color?: string; description?: string } = {}
      const nextIcon = appearance.icon.trim()
      const nextColor = appearance.color.trim()
      const nextDesc = appearance.description.trim()
      if (nextIcon !== '' && nextIcon !== (prevMeta?.icon ?? '')) metaPatch.icon = nextIcon
      if (nextColor !== '' && nextColor !== (prevMeta?.color ?? '')) metaPatch.color = nextColor
      if (nextDesc !== '' && nextDesc !== (prevMeta?.description ?? '')) metaPatch.description = nextDesc

      if (Object.keys(metaPatch).length > 0) {
        const updated = await mutate({ kind: 'meta', workspaceId: committed.workspaceId, meta: metaPatch })
        if (updated.state !== 'settled') {
          const code = updated.code ?? 'workspace-mutation-failed'
          setErrorCode(code)
          setErrorText(explainRefusal('保存工作区信息未完成', code))
          return
        }
      }

      onAdopted({ workspaceId: committed.workspaceId, title: committed.title, path: committed.path })
    } finally {
      setCommitting(false)
    }
  }

  return (
    <Modal label={DESKTOP_COPY.workspace.adoptButton} onClose={onCancel} closeOnBackdrop={!busy} closeOnEsc={!busy}>
      <h2>{DESKTOP_COPY.workspace.adoptButton}</h2>

      <section className="ws-adopt-card" aria-label="目标文件夹">
        {picked === null ? (
          <>
            <p className="sg-dialog-message">{DESKTOP_COPY.workspace.adoptPickPrompt}</p>
            <div className="ws-toolbar">
              <Button
                variant="secondary"
                aria-label={DESKTOP_COPY.workspace.pickFolderButton}
                busy={picking}
                disabled={committing}
                onClick={() => { void handlePick() }}
              >
                {DESKTOP_COPY.workspace.pickFolderButton}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="ws-toolbar">
              <div className="ws-card-identity">
                <strong>{picked.existingWorkspace?.title ?? picked.suggestedTitle}</strong>
                <span className="ws-adopt-verified">{DESKTOP_COPY.workspace.adoptPickVerified}</span>
                <span className="ws-card-path" title={picked.displayPath}>{picked.displayPath}</span>
              </div>
              <Button
                variant="ghost"
                aria-label={DESKTOP_COPY.workspace.changeFolderButton}
                busy={picking}
                disabled={committing}
                onClick={() => { void handlePick() }}
              >
                {DESKTOP_COPY.workspace.changeFolderButton}
              </Button>
            </div>
            {!picked.alreadyAdopted ? null : (
              <p className="workspace-note" role="status">{DESKTOP_COPY.workspace.adoptDuplicateHint}</p>
            )}
          </>
        )}
      </section>

      <label className="ws-dialog-field">
        <span className="page-note">工作区名称</span>
        <input
          type="text"
          className="sg-field"
          aria-label="工作区名称"
          maxLength={WORKSPACE_TITLE_MAX_LENGTH}
          placeholder="选择文件夹后可自定义显示名称"
          value={title}
          disabled={committing}
          onChange={(event) => setTitle(event.currentTarget.value)}
        />
      </label>

      <WorkspaceAppearancePicker value={appearance} onChange={setAppearance} disabled={committing} />

      {noticeText === '' ? null : (
        <p className="workspace-note workspace-adopt-note" role="status">{noticeText}</p>
      )}

      {errorText === '' ? null : (
        <p
          className="workspace-note workspace-adopt-note"
          role="alert"
          {...(errorCode === null ? {} : { 'data-reason': errorCode })}
        >
          {errorText}
        </p>
      )}

      <div className="sg-dialog-actions">
        <Button variant="ghost" onClick={onCancel} disabled={committing}>
          {DESKTOP_COPY.common.cancel}
        </Button>
        <Button
          variant="primary"
          aria-label={DESKTOP_COPY.workspace.confirmAdoptButton}
          busy={committing}
          disabled={picked === null || trimmedTitle === '' || picking}
          onClick={() => { void handleConfirm() }}
        >
          {DESKTOP_COPY.workspace.confirmAdoptButton}
        </Button>
      </div>
    </Modal>
  )
}
