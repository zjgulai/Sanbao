import { useState, type ReactNode } from 'react'
import { createDesktopKnowledgeBase } from '../client/client.js'
import { explainRefusal } from '../ui/reason-copy.js'
import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { OperationReceiptPanel } from './operation-receipts-view.js'

/** A06 / E2E-12: inline rename + two-step confirmed delete controls for one knowledge base. */
export function KnowledgeBaseActions({ baseId, baseName, onRenamed, onDeleted, onStatus, onRefresh }: {
  readonly baseId: string
  readonly baseName: string
  readonly onRenamed?: () => void
  readonly onDeleted?: () => void
  readonly onStatus?: (text: string) => void
  readonly onRefresh?: () => void
}): ReactNode {
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState(baseName)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [receipts, setReceipts] = useState<readonly OperationStepReceipt[] | null | undefined>(undefined)

  const submitRename = async (): Promise<void> => {
    const clean = draftName.trim()
    if (clean === '' || busy) return
    setBusy(true)
    const outcome = await createDesktopKnowledgeBase({ kind: 'base-rename', baseId, name: clean })
    setBusy(false)
    setReceipts(outcome.operationSteps ?? null)
    if (outcome.ok) {
      setRenaming(false)
      onStatus?.(`已重命名知识库为「${clean}」。`)
      onRenamed?.()
      return
    }
    onStatus?.(explainRefusal('重命名未生效', outcome.code ?? 'knowledge-store-unavailable'))
  }

  const submitDelete = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    const outcome = await createDesktopKnowledgeBase({ kind: 'base-delete', baseId })
    setBusy(false)
    setReceipts(outcome.operationSteps ?? null)
    if (outcome.ok) {
      setConfirmingDelete(false)
      onStatus?.(`已删除知识库「${baseName}」。`)
      onDeleted?.()
      return
    }
    onStatus?.(explainRefusal('删除知识库未生效', outcome.code ?? 'knowledge-store-unavailable'))
  }

  const receiptNode = <OperationReceiptPanel receipts={receipts}
    onReconcile={() => { onRefresh?.(); onStatus?.('已重新读取知识库列表，请按最新结果核对。') }} />

  if (renaming) {
    return <>
      <span className="page-tools" aria-label={`重命名知识库 ${baseName}`}>
        <input aria-label={`新知识库名称 ${baseName}`} value={draftName} maxLength={50} disabled={busy}
          onChange={(event) => setDraftName(event.currentTarget.value)} />
        <button type="button" className="text-button" aria-label={`保存知识库名称 ${baseName}`}
          disabled={busy || draftName.trim() === ''} onClick={() => void submitRename()}>保存名称</button>
        <button type="button" className="text-button" aria-label={`取消重命名 ${baseName}`}
          disabled={busy} onClick={() => { setRenaming(false); setDraftName(baseName) }}>取消</button>
      </span>
      {receiptNode}
    </>
  }

  if (confirmingDelete) {
    return <>
      <span className="page-tools" aria-label={`确认删除知识库 ${baseName}`}>
        <button type="button" className="danger-button" aria-label={`确认删除知识库 ${baseName}`}
          disabled={busy} onClick={() => void submitDelete()}>确认删除</button>
        <button type="button" className="text-button" aria-label={`取消删除知识库 ${baseName}`}
          disabled={busy} onClick={() => setConfirmingDelete(false)}>取消</button>
      </span>
      {receiptNode}
    </>
  }

  return <>
    <button type="button" className="text-button" aria-label={`重命名 ${baseName}`}
      onClick={() => { setDraftName(baseName); setRenaming(true); setConfirmingDelete(false) }}>重命名</button>
    <button type="button" className="text-button" aria-label={`删除知识库 ${baseName}`}
      onClick={() => { setConfirmingDelete(true); setRenaming(false) }}>删除</button>
    {receiptNode}
  </>
}
