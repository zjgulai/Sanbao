import { useRef, useState, type ReactNode } from 'react'

import { useAtelierFocusTrap } from '../ui/atelier-a11y-hooks.js'

/** Wave D7 (ADR-0727 / 69b): non-escapable z-lockscreen (80) frosted workspace lock modal.
 *  Traps Tab/Shift+Tab inside the lock card and strictly blocks Escape in document capture phase. */
export function WorkspaceLockModal({
  reason,
  onUnlock,
}: {
  readonly reason: string | null
  readonly onUnlock: (passphrase?: string) => void | Promise<void | { readonly ok: boolean; readonly message?: string }>
}): ReactNode {
  const [passphrase, setPassphrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useAtelierFocusTrap({
    open: true,
    containerRef: overlayRef,
    initialFocusRef: inputRef,
    allowEscape: false,
    restoreFocus: false,
  })

  const subReason = reason === 'idle-timeout'
    ? '已闲置超过 15 分钟，已自动启用安全锁屏。'
    : reason === 'system-lock' || reason === 'system-suspend'
      ? '检测到系统锁屏或休眠，已自动启用安全锁屏。'
      : null

  const submitUnlock = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setErrorText(null)
    try {
      const outcome = await onUnlock(passphrase)
      if (outcome !== undefined && outcome !== null && outcome.ok === false) {
        setErrorText(outcome.message ?? '解锁口令不正确，工作区保持锁定。')
        setPassphrase('')
        inputRef.current?.focus()
        return
      }
      setPassphrase('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      className="sage-lockscreen-overlay d7-lo"
      role="dialog"
      aria-modal="true"
      aria-label="工作区已锁定"
      data-workspace-lock="true"
      onClick={(event) => { event.stopPropagation() }}
      onPointerDown={(event) => { event.stopPropagation() }}
    >
      <div className="sage-lockscreen-card">
        <div className="d7-li" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" focusable="false">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            <circle cx="12" cy="16" r="1" />
          </svg>
        </div>
        <h2 className="d7-ltl">工作区已锁定</h2>
        {subReason !== null ? <p className="d7-ls">{subReason}</p> : null}
        <p className="d7-ln">锁定期间自动化规则仍在后台按计划执行，未保存的草稿与会话状态已完整保留。</p>
        <form
          className="d7-lf"
          onSubmit={(event) => {
            event.preventDefault()
            void submitUnlock()
          }}
        >
          <input
            ref={inputRef}
            type="password"
            className="d7-lin"
            aria-label="解锁密码"
            placeholder="输入解锁口令以恢复会话"
            autoComplete="current-password"
            disabled={busy}
            value={passphrase}
            onChange={(event) => {
              setErrorText(null)
              setPassphrase(event.currentTarget.value)
            }}
          />
          <button
            type="submit"
            className="primary-button d7-btn d7-lsub"
            aria-label="解锁工作台"
            disabled={busy}
          >
            {busy ? '正在校验…' : '解锁工作区'}
          </button>
        </form>
        {errorText !== null ? <p className="d7-ls" role="alert" data-lock-error="true">{errorText}</p> : null}
        <p className="d7-lc">安全锁屏不支持 Esc 跳过</p>
      </div>
    </div>
  )
}
