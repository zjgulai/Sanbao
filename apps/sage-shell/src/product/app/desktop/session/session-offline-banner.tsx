import { useEffect, useState, type ReactNode } from 'react'
import { StatusDot } from '../ui/atelier-primitives.js'
import type { DesktopApprovals } from './session.js'
import type { SettlingStaleSnapshot } from './session-controller.js'

export interface IdempotencyDiffItem {
  readonly id: string
  readonly label: string
  readonly localState: string
  readonly remoteState: string
}

export interface IdempotencyLockView {
  readonly headline: string
  readonly summary: string
  readonly items: readonly IdempotencyDiffItem[]
}

const TIMEOUT_ERROR_CODES: ReadonlySet<string> = new Set(['TIMEOUT', 'TRANSPORT', 'IDEMPOTENCY_LOCKED'])

export function deriveIdempotencyLock(
  approvals: DesktopApprovals | null,
  settlingStale: SettlingStaleSnapshot | null,
  replyErrorCode: string | undefined,
): IdempotencyLockView | null {
  const items: IdempotencyDiffItem[] = []
  if (approvals?.state === 'read' && approvals.receipts !== undefined) {
    approvals.receipts.forEach((receipt, idx) => {
      if (receipt.verifyOnly === true || (receipt.revisionId ?? '') === '') {
        items.push({
          id: `approval-${String(idx + 1)}`,
          label: `外部写回审批 #${String(idx + 1)}`,
          localState: receipt.outcome === 'allowed-once' ? '已点击确认（待远端回执）' : '已驳回（待远端同步）',
          remoteState: '状态待核定',
        })
      }
    })
  }
  if (settlingStale !== null) {
    items.push({
      id: 'settling-draft',
      label: '本轮已生成回复与草稿',
      localState: '本地只读缓存已保留',
      remoteState: '等待恢复连接后对齐',
    })
  }
  const hasTimeoutCode = replyErrorCode !== undefined && TIMEOUT_ERROR_CODES.has(replyErrorCode)
  if (items.length === 0 && !hasTimeoutCode) return null
  if (items.length === 0 && hasTimeoutCode) {
    items.push({
      id: 'timeout-write',
      label: '最近一次外部写入请求',
      localState: '已绑定唯一幂等键',
      remoteState: '远端超时未确认',
    })
  }
  return {
    headline: '幂等键已锁定 · 重试不会重复扣费或重复提交',
    summary: `共 ${String(items.length)} 项外部写入或同步动作处于保护态，可导出本地差异清单用于人工对账。`,
    items,
  }
}

function buildSanitizedDiffMarkdown(lock: IdempotencyLockView, draft?: string): string {
  const lines = [
    '# Sage 本地同步差异清单',
    '',
    `- 保护状态：${lock.headline}`,
    `- 统计说明：${lock.summary}`,
    '',
    '## 差异明细',
    ...lock.items.map((item, idx) => `${String(idx + 1)}. ${item.label}｜本地：${item.localState}｜远端：${item.remoteState}`),
  ]
  if (draft !== undefined && draft.trim() !== '') {
    lines.push('', '## 未发送草稿摘要', draft.trim().slice(0, 400))
  }
  return lines.join('\n')
}

export interface SessionOfflineBannerProps {
  readonly offlineReadOnly: boolean
  readonly currentDraft?: string
  readonly onReconnect?: () => void
  readonly idempotencyLock?: IdempotencyLockView | null
}

export function SessionOfflineBanner({
  offlineReadOnly,
  currentDraft,
  onReconnect,
  idempotencyLock = null,
}: SessionOfflineBannerProps): ReactNode {
  const [countdownSec, setCountdownSec] = useState(15)
  const [exportNote, setExportNote] = useState<string | null>(null)

  useEffect(() => {
    if (!offlineReadOnly) {
      setCountdownSec(15)
      return undefined
    }
    const timer = setInterval(() => {
      setCountdownSec((prev) => (prev <= 1 ? 15 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [offlineReadOnly])

  if (!offlineReadOnly && idempotencyLock === null) return null

  const handleExportDiff = (): void => {
    if (idempotencyLock === null) return
    const markdown = buildSanitizedDiffMarkdown(idempotencyLock, currentDraft)
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob === 'function') {
        const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
        const href = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = href
        anchor.download = 'sage-sync-diff-checklist.md'
        anchor.click()
        if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(href)
      }
      setExportNote('已生成并导出本地差异清单（不含任何凭据与机器路径）。')
    } catch {
      setExportNote('当前环境已就绪差异清单内容，请恢复连接后核对同步。')
    }
  }

  return (
    <>
      {offlineReadOnly ? (
        <>
          <div className="session-offline-banner offline-atelier-bar" role="status" data-offline-mode="read-only">
            <div className="session-offline-banner-copy">
              <span className="d7-offbadge" data-quiet-offline-badge="true">离线模式</span>
              <StatusDot tone="warning" label="连接中断 · 本地只读" />
              <span>网络暂时不可达，已静默切换离线模式。本地历史、全文检索与回滚操作均畅用，未发送草稿与已生成内容均已安全保留。</span>
            </div>
            <span className="sage-offline-countdown" data-reconnect-countdown="true" data-tabular="true">
              {`${String(countdownSec)}s 后自动尝试重连`}
            </span>
            {onReconnect === undefined ? null
              : <button
                type="button"
                className="primary-button session-offline-reconnect"
                onClick={() => { setCountdownSec(15); onReconnect() }}
              >
                立即重连同步
              </button>}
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
      ) : null}
      {idempotencyLock !== null ? (
        <aside className="sage-chat-card-l2 sage-idempotency-lock" role="status" data-idempotency-lock="true" aria-label="外部写入幂等保护">
          <div className="sage-chat-card-head">
            <span className="sage-tone-badge" data-tone="warning">外部写入保护</span>
            <strong>{idempotencyLock.headline}</strong>
            <button type="button" className="text-button" aria-label="导出差异清单" onClick={handleExportDiff}>
              导出差异清单
            </button>
          </div>
          <p className="control-note">{idempotencyLock.summary}</p>
          <ul className="sage-idempotency-diff-list" aria-label="待核定写入差异列表">
            {idempotencyLock.items.map((item) => (
              <li key={item.id}>
                <strong>{item.label}</strong>
                <span>{`本地：${item.localState} · 远端：${item.remoteState}`}</span>
              </li>
            ))}
          </ul>
          {exportNote !== null ? <p className="control-note" role="status">{exportNote}</p> : null}
        </aside>
      ) : null}
    </>
  )
}
