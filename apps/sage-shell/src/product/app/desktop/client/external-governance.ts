/** T-W7-02: renderer-side calls into the main-owned desktop governance transport.
 *
 * Every call rides the existing `/.sage/cloud-commerce` route. This module never names a
 * cloud host, never carries a bearer token and never sends `usageProtocol` as a range filter.
 */
import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { ExternalSourceRange } from '../../../../domain/evo-contracts.js'

export type ExternalRangeValidationRead = {
  readonly state: ExternalSourceRange['validationState']
  readonly reason?: string
}

export type ExternalResourceNodeRead = {
  readonly externalId: string
  readonly label: string
  readonly isDynamicContainer: boolean
  readonly containerId?: string
}

export type ExternalResourceTreeReadResult =
  | { readonly state: 'read'; readonly nodes: readonly ExternalResourceNodeRead[] }
  | { readonly state: 'unavailable'; readonly reason: string }

const RANGE_STATES: readonly ExternalSourceRange['validationState'][] = [
  'pending', 'verified', 'inaccessible', 'unsupported', 'stale',
]

function isRangeState(value: unknown): value is ExternalSourceRange['validationState'] {
  return typeof value === 'string' && (RANGE_STATES as readonly string[]).includes(value)
}

async function postGovernance(body: Record<string, unknown>): Promise<unknown> {
  const response = await fetch('/.sage/cloud-commerce', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) return { state: 'refused', code: `cloud-http-${String(response.status)}` }
  return response.json().catch(() => undefined)
}

export async function validateDesktopExternalRange(
  range: ExternalSourceRange,
  baseId?: string,
): Promise<ExternalRangeValidationRead> {
  try {
    const result = await postGovernance({
      action: 'knowledge-validate-range',
      ...(baseId === undefined ? {} : { baseId }),
      connectionId: range.connectionId,
      rangeMode: range.rangeMode,
      containerRefs: range.containerRefs.map((ref) => ({
        externalId: ref.externalId,
        isDynamicContainer: ref.isDynamicContainer,
        ...(ref.label === undefined ? {} : { label: ref.label }),
      })),
    })
    if (!isRecord(result)) return { state: 'unsupported', reason: 'range-validation-malformed' }
    if (isRangeState(result.validationState)) {
      return {
        state: result.validationState,
        ...(typeof result.code === 'string' ? { reason: result.code } : {}),
      }
    }
    if (typeof result.code === 'string') return { state: 'unsupported', reason: result.code }
    return { state: 'unsupported', reason: 'range-validation-malformed' }
  } catch {
    return { state: 'unsupported', reason: 'range-validation-unavailable' }
  }
}

export async function readDesktopResourceTree(connectionId: string): Promise<ExternalResourceTreeReadResult> {
  try {
    const response = await fetch(
      `/.sage/cloud-commerce?resource=knowledge-resource-tree&connectionId=${encodeURIComponent(connectionId)}`,
      { method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) },
    )
    if (!response.ok) return { state: 'unavailable', reason: `cloud-http-${String(response.status)}` }
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result) || !Array.isArray(result.nodes)) {
      return { state: 'unavailable', reason: 'resource-tree-malformed' }
    }
    const nodes: ExternalResourceNodeRead[] = []
    for (const raw of result.nodes) {
      if (!isRecord(raw)) return { state: 'unavailable', reason: 'resource-tree-malformed' }
      if (typeof raw.externalId !== 'string' || raw.externalId === '') {
        return { state: 'unavailable', reason: 'resource-tree-malformed' }
      }
      if (typeof raw.label !== 'string' || typeof raw.isDynamicContainer !== 'boolean') {
        return { state: 'unavailable', reason: 'resource-tree-malformed' }
      }
      nodes.push({
        externalId: raw.externalId,
        label: raw.label,
        isDynamicContainer: raw.isDynamicContainer,
        ...(typeof raw.containerId === 'string' ? { containerId: raw.containerId } : {}),
      })
    }
    return { state: 'read', nodes }
  } catch {
    return { state: 'unavailable', reason: 'resource-tree-unavailable' }
  }
}

export type OperationRecoveryRead =
  | { readonly state: 'read'; readonly operationSteps: readonly unknown[] }
  | { readonly state: 'unavailable'; readonly reason: string }

async function recoverOperation(body: Record<string, unknown>): Promise<OperationRecoveryRead> {
  try {
    const result = await postGovernance(body)
    if (!isRecord(result)) return { state: 'unavailable', reason: 'operation-recovery-malformed' }
    if (typeof result.code === 'string') return { state: 'unavailable', reason: result.code }
    if (!Array.isArray(result.operationSteps)) {
      return { state: 'unavailable', reason: 'operation-recovery-malformed' }
    }
    return { state: 'read', operationSteps: result.operationSteps }
  } catch {
    return { state: 'unavailable', reason: 'operation-recovery-unavailable' }
  }
}

export function retryDesktopOperation(operationId: string, stepKey: string): Promise<OperationRecoveryRead> {
  return recoverOperation({ action: 'operation-retry', operationId, stepKey })
}

export function reconcileDesktopOperation(operationId: string): Promise<OperationRecoveryRead> {
  return recoverOperation({ action: 'operation-reconcile', operationId })
}
