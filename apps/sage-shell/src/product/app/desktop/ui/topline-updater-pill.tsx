import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DesktopAppUpdaterStatus } from '../client/client-readout-parsers.js'
import { runDesktopUpdaterAction } from '../session/governance.js'
import { isImeComposing } from './keyboard-guards.js'

export function hasActiveUpdaterState(updater?: DesktopAppUpdaterStatus): updater is DesktopAppUpdaterStatus {
  return updater !== undefined && (
    updater.state === 'available'
    || updater.state === 'downloading'
    || updater.state === 'downloaded'
    || updater.state === 'error'
  )
}

/** Wave M2 (`app_25` / ADR-0693): 4-state topline updater pill with inline restart confirmation. */
export function ToplineUpdaterPill({
  updater,
  onOpenAbout,
}: {
  readonly updater?: DesktopAppUpdaterStatus | undefined
  readonly onOpenAbout: () => void
}): ReactNode {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const isPopoverOpen = updater?.state === 'downloaded' && confirmOpen

  useEffect(() => {
    if (!isPopoverOpen) return undefined
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : triggerRef.current
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event)) return
      event.preventDefault()
      event.stopPropagation()
      setConfirmOpen(false)
      if (opener?.isConnected === true) opener.focus()
      else triggerRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isPopoverOpen])

  if (!hasActiveUpdaterState(updater)) {
    return null
  }
  const suffix = updater.availableVersion ? ` v${updater.availableVersion}` : ''
  const pct = typeof updater.downloadPercent === 'number' ? updater.downloadPercent : null
  const label = updater.state === 'available'
    ? `发现更新${suffix}`
    : updater.state === 'downloading'
      ? `下载中 ${pct !== null ? `${String(pct)}%` : '…'}`
      : updater.state === 'downloaded'
        ? `更新已就绪${suffix}`
        : '更新失败 · 重试'

  const handleClick = (): void => {
    if (updater.state === 'downloaded') {
      setConfirmOpen((prev) => !prev)
      return
    }
    if (updater.state === 'error') {
      setBusy(true)
      void runDesktopUpdaterAction({ action: 'check' }).finally(() => setBusy(false))
      return
    }
    onOpenAbout()
  }

  return (
    <span className="updater-popover-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="shell-status"
        data-updater-pill={updater.state}
        data-updater-reason={updater.state === 'error' && updater.reason ? updater.reason : undefined}
        title={updater.state === 'error' && updater.reason ? updater.reason : undefined}
        aria-label={label}
        aria-expanded={updater.state === 'downloaded' ? confirmOpen : undefined}
        disabled={busy}
        onClick={handleClick}
      >
        <span className="shell-status-dot" aria-hidden="true" />
        {label}
      </button>
      {updater.state === 'downloaded' && confirmOpen ? (
        <div className="updater-popover" role="dialog" aria-label="确认重启更新">
          <strong>重启 Sage 以完成更新？</strong>
          <p>运行中任务将在重启后恢复。</p>
          <div className="updater-popover-actions">
            <button type="button" className="text-button" onClick={() => setConfirmOpen(false)}>稍后</button>
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void runDesktopUpdaterAction({ action: 'install' }).finally(() => {
                  setBusy(false)
                  setConfirmOpen(false)
                })
              }}
            >
              立即重启更新
            </button>
          </div>
        </div>
      ) : null}
    </span>
  )
}
