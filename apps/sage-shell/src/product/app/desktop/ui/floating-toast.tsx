/**
 * Wave R4 (Stitch 2.7 `app_82`): 右下角唯一浮动确认 / 撤销 / 失败提示条。
 *
 * Rules aligned with `app_82`:
 * - Undo/info toasts auto-dismiss after `autoDismissMs` (default 5000ms) with 1s countdown.
 * - Danger/failure toasts stay visible (`role="alert"`) until manually dismissed or retried.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { shouldSuppressNetworkErrorToast } from '../client/network-status.js'

export function FloatingToast({
  tone,
  message,
  actionLabel,
  onAction,
  actionBusy = false,
  autoDismissMs = 5000,
  suppressWhenOffline = true,
  onDismiss,
}: {
  readonly tone: 'undo' | 'info' | 'danger'
  readonly message: string
  readonly actionLabel?: string
  readonly onAction?: () => void
  readonly actionBusy?: boolean
  readonly autoDismissMs?: number
  readonly suppressWhenOffline?: boolean
  readonly onDismiss: () => void
}): ReactNode {
  const initialSeconds = tone === 'danger' || autoDismissMs <= 0 ? 0 : Math.ceil(autoDismissMs / 1000)
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds)

  useEffect(() => {
    setSecondsLeft(initialSeconds)
    if (tone === 'danger' || autoDismissMs <= 0) return undefined
    const countdownTimer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    const dismissTimer = setTimeout(() => {
      onDismiss()
    }, autoDismissMs)
    return () => {
      clearInterval(countdownTimer)
      clearTimeout(dismissTimer)
    }
  }, [tone, autoDismissMs, initialSeconds, message, onDismiss])

  if (suppressWhenOffline && tone === 'danger' && shouldSuppressNetworkErrorToast(message)) {
    return null
  }

  return (
    <div
      className="sg-toast"
      role={tone === 'danger' ? 'alert' : 'status'}
      data-toast-tone={tone}
      aria-label={tone === 'danger' ? '失败提示条' : '操作提示条'}
    >
      <span className="sg-toast-message">{message}</span>
      <div className="sg-toast-actions">
        {tone === 'undo' && secondsLeft > 0 ? (
          <span className="sg-toast-countdown">{`${String(secondsLeft)}s`}</span>
        ) : null}
        {actionLabel !== undefined && onAction !== undefined ? (
          <button
            type="button"
            className={`sg-toast-action${actionBusy ? ' ds1-solid-disabled' : ''}`}
            disabled={actionBusy}
            aria-disabled={actionBusy || undefined}
            aria-label={actionLabel}
            onClick={onAction}
          >
            {actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          className="sg-toast-close"
          aria-label="关闭提示"
          title="关闭提示"
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
      {tone !== 'danger' && autoDismissMs > 0 ? (
        <span
          className="sg-toast-timer-bar"
          aria-hidden="true"
          style={{ animationDuration: `${String(autoDismissMs)}ms` }}
        />
      ) : null}
    </div>
  )
}
