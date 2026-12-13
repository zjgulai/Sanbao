import type { ReactNode } from 'react'
import type { DesktopAppUpdaterStatus } from '../client/client-readout-parsers.js'

/** Stitch 2.7 (`app_25b`): honest topline updater status pill when an update is actionable. */
export function ToplineUpdaterPill({
  updater,
  onOpenAbout,
}: {
  readonly updater?: DesktopAppUpdaterStatus | undefined
  readonly onOpenAbout: () => void
}): ReactNode {
  if (updater === undefined) return null
  if (
    updater.state !== 'available'
    && updater.state !== 'downloading'
    && updater.state !== 'downloaded'
    && updater.state !== 'error'
  ) {
    return null
  }
  const suffix = updater.availableVersion ? ` v${updater.availableVersion}` : ''
  const label = updater.state === 'available'
    ? `发现更新${suffix}`
    : updater.state === 'downloading'
      ? `下载更新中${suffix}`
      : updater.state === 'downloaded'
        ? '更新就绪 · 重启安装'
        : '更新检查异常'
  return (
    <button
      type="button"
      className="shell-status"
      data-updater-pill={updater.state}
      aria-label={label}
      onClick={onOpenAbout}
    >
      <span className="shell-status-dot" aria-hidden="true" />
      {label}
    </button>
  )
}
