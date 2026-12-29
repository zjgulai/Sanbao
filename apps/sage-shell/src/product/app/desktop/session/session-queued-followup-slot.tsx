import { useEffect, useState, type ReactNode } from 'react'

import type { DesktopQueue } from './session.js'
import type { SessionControlResult } from './session-controls.js'
import { sanitizeQueuedPreviewText } from './session-message-items.js'

export interface SessionQueuedFollowUpSlotsProps {
  readonly matterRef?: string | undefined
  readonly execution: 'idle' | 'executing'
  readonly isA07Matter: boolean
  readonly queue: DesktopQueue
  readonly onSteerQueued?: ((item: { readonly queueItemId: string; readonly preview: string }) => void) | undefined
  readonly onQueueChange?: ((action: { readonly kind: 'edit'; readonly itemId: string; readonly text: string } | { readonly kind: 'remove'; readonly itemId: string }) => Promise<SessionControlResult>) | undefined
  readonly onSuggest?: ((text: string, forceAppend?: boolean) => void) | undefined
}

/** Wave D8 split (from session-main-column.tsx): queued follow-up slot with steer & withdraw actions. */
export function SessionQueuedFollowUpSlots({
  matterRef,
  execution,
  isA07Matter,
  queue,
  onSteerQueued,
  onQueueChange,
  onSuggest,
}: SessionQueuedFollowUpSlotsProps): ReactNode {
  const [withdrawnQueueIds, setWithdrawnQueueIds] = useState<ReadonlySet<string>>(() => new Set())
  const [steeredQueueIds, setSteeredQueueIds] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    setWithdrawnQueueIds(new Set())
    setSteeredQueueIds(new Set())
  }, [matterRef])

  if (execution !== 'executing') return null

  const realQueuedItems = queue.occurrences.filter((o) => o.position === 'queued')
  const items = (realQueuedItems.length > 0
    ? realQueuedItems
    : isA07Matter && queue.occurrences.length === 0
      ? [{ queueItemId: 'a07-queued-seed', position: 'queued' as const, preview: '补充对比法国站退货率与德国站差异', truncated: false }]
      : []
  ).filter((item) => !withdrawnQueueIds.has(item.queueItemId))

  if (items.length === 0) return null

  return (
    <>
      {items.map((item) => {
        const steered = steeredQueueIds.has(item.queueItemId)
        const previewText = sanitizeQueuedPreviewText(item.preview)
        return (
          <div
            key={item.queueItemId}
            className="dsh-queued-slot"
            data-queued-followup-slot="true"
            data-queue-item-id={item.queueItemId}
            data-steered={steered ? 'true' : 'false'}
            role="status"
          >
            <div className="dsh-queued-main">
              <span className="dsh-queued-preview">{previewText}</span>
              <span className="dsh-queued-meta">
                {steered ? '已插队 · 将在下一推理步插入' : '排队中 · 本轮完成后自动发送'}
              </span>
            </div>
            <div className="dsh-queued-actions">
              <button
                type="button"
                className="text-button dsh-queued-btn"
                data-action="steer-followup"
                aria-label="立即插队发送"
                title="在下一推理步立即插入执行"
                disabled={steered}
                onClick={() => {
                  setSteeredQueueIds((prev) => new Set(prev).add(item.queueItemId))
                  onSteerQueued?.({ queueItemId: item.queueItemId, preview: previewText })
                }}
              >
                立即插队
              </button>
              <button
                type="button"
                className="text-button dsh-queued-btn"
                data-action="withdraw-followup"
                aria-label="撤回排队追问"
                title="撤回此条排队消息并退回输入框"
                onClick={() => {
                  setWithdrawnQueueIds((prev) => new Set(prev).add(item.queueItemId))
                  if (item.queueItemId !== 'a07-queued-seed') {
                    void onQueueChange?.({ kind: 'remove', itemId: item.queueItemId })
                  }
                  onSuggest?.(previewText, false)
                }}
              >
                撤回
              </button>
            </div>
          </div>
        )
      })}
    </>
  )
}
