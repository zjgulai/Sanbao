/** T-W2-06: pure parser and summary for `OperationStepReceipt`. Kept free of React so client
 *  modules can validate Host receipts without pulling UI code into their import graph. */
import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { isRecord } from '../../../../base/record.js'

export const OPERATION_STEP_LABELS: Readonly<Record<OperationStepReceipt['stepKey'], string>> = {
  save_connection: '保存连接',
  verify_auth: '核对授权',
  register_kb: '登记知识库',
  validate_range: '校验资料范围',
  bind_expert: '绑定专家',
  verify_runtime: '核对运行状态',
}

export const OPERATION_STEP_STATE_LABELS: Readonly<Record<OperationStepReceipt['state'], string>> = {
  succeeded: '已生效',
  failed: '失败',
  pending: '等待后续步骤',
  unknown_timeout: '结果未知（超时）',
}

export function parseOperationStepReceipts(value: unknown): readonly OperationStepReceipt[] | null {
  if (!Array.isArray(value) || value.length > 16) return null
  const receipts: OperationStepReceipt[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return null
    if (typeof entry.operationId !== 'string' || entry.operationId.trim() === '' || entry.operationId.length > 128) return null
    if (typeof entry.stepKey !== 'string' || !(entry.stepKey in OPERATION_STEP_LABELS)) return null
    if (entry.state !== 'succeeded' && entry.state !== 'failed' && entry.state !== 'pending' && entry.state !== 'unknown_timeout') return null
    if (typeof entry.retryableSingleStep !== 'boolean') return null
    if (entry.retainedObjectSummary !== undefined
      && (typeof entry.retainedObjectSummary !== 'string' || entry.retainedObjectSummary.length > 200)) return null
    if (entry.reasonCode !== undefined && (typeof entry.reasonCode !== 'string' || entry.reasonCode.length > 80)) return null
    receipts.push({
      operationId: entry.operationId,
      stepKey: entry.stepKey as OperationStepReceipt['stepKey'],
      state: entry.state,
      retryableSingleStep: entry.retryableSingleStep,
      ...(entry.retainedObjectSummary === undefined ? {} : { retainedObjectSummary: entry.retainedObjectSummary }),
      ...(entry.reasonCode === undefined ? {} : { reasonCode: entry.reasonCode }),
    })
  }
  return receipts
}

export interface OperationReceiptSummary {
  readonly operationId: string | null
  readonly consistent: boolean
  readonly succeeded: readonly OperationStepReceipt[]
  readonly failed: readonly OperationStepReceipt[]
  readonly pending: readonly OperationStepReceipt[]
  readonly unknown: readonly OperationStepReceipt[]
  readonly partial: boolean
  readonly retryable: readonly OperationStepReceipt[]
  readonly reconcile: readonly OperationStepReceipt[]
}

export function summarizeOperationReceipts(receipts: readonly OperationStepReceipt[]): OperationReceiptSummary {
  const operationIds = new Set(receipts.map((receipt) => receipt.operationId))
  const succeeded = receipts.filter((receipt) => receipt.state === 'succeeded')
  const failed = receipts.filter((receipt) => receipt.state === 'failed')
  const pending = receipts.filter((receipt) => receipt.state === 'pending')
  const unknown = receipts.filter((receipt) => receipt.state === 'unknown_timeout')
  return {
    operationId: operationIds.size === 1 ? [...operationIds][0]! : null,
    consistent: operationIds.size <= 1,
    succeeded,
    failed,
    pending,
    unknown,
    partial: succeeded.length > 0 && receipts.length > succeeded.length,
    retryable: failed.filter((receipt) => receipt.retryableSingleStep),
    reconcile: unknown,
  }
}
