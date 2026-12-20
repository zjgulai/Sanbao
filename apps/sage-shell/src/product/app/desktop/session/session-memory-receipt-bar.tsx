/** Wave M4 (ADR-0695 / Stitch A08): Single-line 12px post-delivery memory receipt bar.
 *  Lets the seller immediately retract a newly distilled long-term memory after a turn closes. */
import { useState, type ReactNode } from 'react'

import { postMemory } from '../settings/memory-directory.js'

export interface NewMemoryReceipt {
  readonly memoryId: string
  readonly summary: string
}

export function SessionMemoryReceiptBar({
  receipt,
  onRetracted,
}: {
  readonly receipt: NewMemoryReceipt
  readonly onRetracted?: (memoryId: string) => void
}): ReactNode {
  const [busy, setBusy] = useState(false)
  const [retracted, setRetracted] = useState(false)
  const [note, setNote] = useState('')

  const handleRetract = async (): Promise<void> => {
    if (busy || retracted) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await postMemory({ action: 'item-remove', memoryId: receipt.memoryId })
      if (outcome.state === 'saved' || outcome.state === 'removed') {
        setRetracted(true)
        onRetracted?.(receipt.memoryId)
      } else {
        setNote('撤回未成功，请前往「设置 › 记忆」核对。')
      }
    } catch {
      setNote('撤回请求未完成，请前往「设置 › 记忆」核对。')
    } finally {
      setBusy(false)
    }
  }

  if (retracted) {
    return (
      <div className="m4-memory-bar is-retracted" role="status" data-memory-receipt="retracted">
        <span>{note !== '' ? note : '已撤回这条新记忆，后续任务不会再参考。'}</span>
      </div>
    )
  }

  return (
    <div className="m4-memory-bar" role="status" data-memory-receipt="active">
      <span>{`已新增长期记忆：${receipt.summary}`}</span>
      <div className="ds1-banner-actions">
        <button
          type="button"
          className="text-button"
          aria-label="撤回这条新记忆"
          disabled={busy}
          onClick={() => { void handleRetract() }}
        >
          {busy ? '撤回中…' : '撤回这条新记忆'}
        </button>
      </div>
      {note !== '' ? <small>{note}</small> : null}
    </div>
  )
}
