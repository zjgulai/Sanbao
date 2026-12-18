import type { ReactNode } from 'react'

export interface SessionOfflineBannerProps {
  readonly offlineReadOnly: boolean
  readonly currentDraft?: string
  readonly onReconnect?: () => void
}

export function SessionOfflineBanner({
  offlineReadOnly,
  currentDraft,
  onReconnect,
}: SessionOfflineBannerProps): ReactNode {
  if (!offlineReadOnly) return null
  return (
    <>
      <div className="session-offline-banner" role="status" data-offline-mode="read-only">
        <div className="session-offline-banner-copy">
          <span className="sage-tone-badge" data-tone="danger">连接中断 · 本地只读</span>
          <span>网络暂时不可达，当前以本地缓存只读展示对话记录。未发送草稿与已生成内容均已安全保留，恢复连接后将自动同步。</span>
        </div>
        {onReconnect === undefined ? null
          : <button type="button" className="primary-button session-offline-reconnect" onClick={onReconnect}>立即重连同步</button>}
      </div>
      {currentDraft !== undefined && currentDraft.trim() !== ''
        ? <div className="session-offline-draft" data-offline-draft="preserved">
          <div className="session-offline-draft-head">
            <span>未发送草稿已自动保存 · 恢复连接后可继续发送</span>
            <span className="sage-tone-badge">只读保护中</span>
          </div>
          <div className="session-offline-draft-body">{currentDraft}</div>
        </div>
        : null}
    </>
  )
}
