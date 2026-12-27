/** Wave U3 (ADR-0715): DS2-A10d Appeal Supplement Modal (480px, 14px radius, 65% oklab frosted scrim). */
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  APPEAL_IMAGE_MAX_FILES,
  validateAppealImageFile,
  type AppealSupplementAttachmentDTO,
} from '../client/commerce-closure-parsers.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { Button } from '../ui/button.js'
import { isImeComposing } from '../ui/keyboard-guards.js'

export interface AppealSupplementSubmitResult {
  readonly ok: boolean
  readonly error?: string
}

export interface AppealSupplementModalProps {
  readonly appealNumber: string
  readonly deadlineLabel: string
  readonly originalClaim: string
  readonly initialAttachments?: readonly AppealSupplementAttachmentDTO[]
  readonly initialNote?: string
  readonly busy?: boolean
  readonly onAttachFile?: (file: File) => Promise<AppealSupplementAttachmentDTO | null>
  readonly onSubmit: (payload: {
    readonly appealNumber: string
    readonly note: string
    readonly attachments: readonly AppealSupplementAttachmentDTO[]
  }) => void | AppealSupplementSubmitResult | Promise<void | AppealSupplementSubmitResult>
  readonly onCancel: () => void
}

export function AppealSupplementModal({
  appealNumber,
  deadlineLabel,
  originalClaim,
  initialAttachments = [],
  initialNote = '',
  busy = false,
  onAttachFile,
  onSubmit,
  onCancel,
}: AppealSupplementModalProps): ReactNode {
  const [attachments, setAttachments] = useState<readonly AppealSupplementAttachmentDTO[]>(initialAttachments)
  const [note, setNote] = useState(initialNote)
  const [submitting, setSubmitting] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [noteState, setNoteState] = useState<{ readonly err?: boolean; readonly text: string } | null>(null)
  const showMsg = (text: string, err = false) => setNoteState({ err, text })
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cancelRef = useRef(onCancel)
  cancelRef.current = onCancel
  const lockedRef = useRef(busy || submitting || uploading)
  lockedRef.current = busy || submitting || uploading

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event) || lockedRef.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (opener?.isConnected === true) opener.focus()
    }
  }, [])

  const locked = busy || submitting || uploading
  const canSubmit = !locked && (note.trim() !== '' || attachments.length > 0)

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || attachments.length >= APPEAL_IMAGE_MAX_FILES) return
    setNoteState(null)
    const head = await (file.slice ? file.slice(0, 16) : file).arrayBuffer()
    const check = validateAppealImageFile(file.name, file.size, new Uint8Array(head).subarray(0, 16))
    if (!check.ok) { showMsg(check.message, true); return }
    if (!onAttachFile) { showMsg('未接入附件上传通道。', true); return }
    setUploading(true)
    try {
      const up = await onAttachFile(file)
      if (!up) showMsg(`「${file.name}」上传未完成，请重试。`, true)
      else { setAttachments((p) => [...p, up]); showMsg(`已上传「${up.filename}」。`) }
    } catch (e) { showMsg(e instanceof Error && e.message ? e.message : `「${file.name}」上传失败。`, true) }
    finally { setUploading(false) }
  }
  const handlePickFile = () => {
    if (locked || attachments.length >= APPEAL_IMAGE_MAX_FILES || !fileInputRef.current) return
    fileInputRef.current.click()
    showMsg('仅支持 PNG / JPG / WEBP（≤5 MB，最多 5 份）。')
  }
  const handleRemove = (fileId: string) => {
    if (locked) return
    setAttachments((p) => p.filter((i) => i.fileId !== fileId))
    showMsg('已移除 1 份附件。')
  }
  const handleSubmit = async () => {
    if (!canSubmit) return
    setSubmitting(true); setNoteState(null)
    try {
      const res = await onSubmit({ appealNumber, note: note.trim(), attachments })
      if (res && res.ok === false) showMsg(res.error ?? '补充材料提交失败。', true)
    } catch (e) { showMsg(e instanceof Error && e.message ? e.message : '补充材料提交失败。', true) }
    finally { setSubmitting(false) }
  }

  return (
    <div
      className="u3-modal-scrim"
      role="presentation"
      data-ds2-modal="appeal-supplement"
      onClick={() => { if (!locked) onCancel() }}
    >
      <div
        className="ds1-modal-card is-switch-confirm u3-appeal-modal"
        role="dialog"
        aria-modal="true"
        aria-label="补充申诉材料"
        onClick={(event) => event.stopPropagation()}
      >
        <div>
          <h2><StatusDot tone="warning" /> 补充申诉材料</h2>
          <p className="ds1-num">{`申诉单 ${appealNumber} · ${deadlineLabel}`}</p>
        </div>

        <div className="u3-appeal-locked voucher-finance-well" aria-label="已提交申诉主张">
          <span className="u3-ledger-sub">已提交申诉主张（不可重复发起，支持补充举证）</span>
          <p>{originalClaim}</p>
        </div>

        <div className="u3-kv-row">
          <strong className="ds1-num">{`新增补充图片（${String(attachments.length)} / ${String(APPEAL_IMAGE_MAX_FILES)}）`}</strong>
          <Button
            variant="ghost"
            busy={uploading}
            busyLabel="上传中…"
            disabled={locked || attachments.length >= APPEAL_IMAGE_MAX_FILES}
            onClick={handlePickFile}
          >
            + 添加补充图片
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            aria-label="选择补充申诉图片"
            style={{ display: 'none' }}
            onChange={(event) => { void handleFileChange(event) }}
          />
        </div>

        {attachments.length > 0 ? (
          <ul className="u3-attach-list" aria-label="已选补充附件">
            {attachments.map((item) => (
              <li key={item.fileId} className="u3-attach-row">
                <div>
                  <strong>{item.filename}</strong>
                  <div className="u3-ledger-sub ds1-num">{`${item.sizeLabel} · ${item.note}`}</div>
                </div>
                <div className="sg-row-actions">
                  <span className="u3-status-pill" data-tone="success">{item.ready ? '已就绪' : '待上传'}</span>
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`移除 ${item.filename}`}
                    disabled={locked}
                    onClick={() => handleRemove(item.fileId)}
                  >
                    移除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        <label className="u3-textarea-field">
          <span>补充说明</span>
          <textarea
            className="u3-textarea"
            aria-label="补充说明"
            rows={3}
            value={note}
            disabled={locked}
            placeholder="请补充尺寸参照、规则依据或佐证说明"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        {noteState && <p className="control-note" role={noteState.err ? 'alert' : 'status'} data-testid={noteState.err ? 'appeal-supplement-error' : undefined}>{noteState.text}</p>}

        <div className="u3-card-foot">
          <span className="control-note">不额外扣除 credits</span>
          <div className="ds1-modal-actions">
            <Button variant="ghost" disabled={locked} onClick={onCancel}>取消</Button>
            <Button
              variant="primary"
              busy={submitting || busy}
              busyLabel="提交中…"
              disabled={!canSubmit}
              onClick={() => { void handleSubmit() }}
            >
              提交补充材料
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
