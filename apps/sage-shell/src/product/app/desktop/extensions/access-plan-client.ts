/**
 * AP-T03 (ADR-0687 D2/D4): Renderer-side client for Store V2 `AccessPlan` operations over
 * the sealed `dsh-app://app/.sage/cloud-commerce` route.
 *
 * Obeys `LAYER_RULES.renderer`: imports only from `base/`, `domain/`, and `product/`.
 * Never touches `ipcRenderer`, `preload`, bearer tokens, or remote Store URLs.
 */
import { isRecord } from '../../../../base/record.js'
import {
  ACCESS_PLAN_CODE_RE,
  type StoreAccessPlanConfirmRead,
  type StoreAccessPlanPendingRead,
  type StoreAccessPlanPreviewRead,
  type StoreAccessPlanReceiptsRead,
} from '../../../../domain/access-plan-contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

export type AccessPlanAuthIssue = 'login_required' | 'scope_denied'

export type AccessPlanClientOutcome<T> =
  | { readonly kind: 'ok'; readonly data: T }
  | { readonly kind: 'auth_required'; readonly authIssue: AccessPlanAuthIssue; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }

function classifyAuthIssue(code: string, stage?: unknown): AccessPlanAuthIssue | null {
  if (code === 'desktop-token-scope-denied') return 'scope_denied'
  if (
    stage === 'identity'
    || code === 'cloud-signed-out'
    || code === 'desktop-bearer-required'
    || code.startsWith('identity')
    || (code.startsWith('desktop-token-') && code !== 'desktop-token-scope-denied')
  ) {
    return 'login_required'
  }
  return null
}

function parseFailureOutcome<T>(status: number, body: unknown): AccessPlanClientOutcome<T> {
  if (isRecord(body)) {
    const rawCode = typeof body.code === 'string' && body.code !== ''
      ? body.code
      : typeof body.reason === 'string' && body.reason !== ''
        ? body.reason
        : status === 401 || status === 403
          ? 'identity-session-required'
          : `cloud-http-${String(status)}`
    const authIssue = classifyAuthIssue(rawCode, body.stage)
    if (authIssue !== null) return { kind: 'auth_required', authIssue, code: rawCode }
    return { kind: 'refused', code: rawCode }
  }
  if (status === 401) {
    return { kind: 'auth_required', authIssue: 'login_required', code: 'identity-session-required' }
  }
  return { kind: 'refused', code: `cloud-http-${String(status)}` }
}

export async function readPendingStoreAccessPlan(): Promise<StoreAccessPlanPendingRead | null> {
  try {
    const response = await fetch('/.sage/cloud-commerce?resource=store-access-plan-pending', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body: unknown = await response.json().catch(() => undefined)
    if (!isRecord(body) || body.state !== 'read') return null
    const pending = body.pending
    if (pending === null) return { state: 'read', pending: null }
    if (
      isRecord(pending)
      && typeof pending.planCode === 'string'
      && ACCESS_PLAN_CODE_RE.test(pending.planCode)
      && typeof pending.receivedAt === 'string'
      && (pending.source === 'open-url' || pending.source === 'second-instance' || pending.source === 'startup-argv')
    ) {
      return {
        state: 'read',
        pending: {
          planCode: pending.planCode,
          receivedAt: pending.receivedAt,
          source: pending.source,
        },
      }
    }
    return null
  } catch {
    return null
  }
}

export async function previewStoreAccessPlan(
  rawCode: string,
): Promise<AccessPlanClientOutcome<StoreAccessPlanPreviewRead>> {
  const code = rawCode.trim().toUpperCase()
  if (!ACCESS_PLAN_CODE_RE.test(code)) {
    return { kind: 'refused', code: 'invalid-plan-code' }
  }
  try {
    const response = await fetch(
      `/.sage/cloud-commerce?resource=store-access-plan-preview&code=${encodeURIComponent(code)}`,
      {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      },
    )
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return parseFailureOutcome(response.status, body)
    if (!isRecord(body)) return { kind: 'refused', code: 'cloud-response-invalid' }
    if (body.state === 'read' && typeof body.planCode === 'string' && typeof body.frozenPlanDigest === 'string') {
      return { kind: 'ok', data: body as unknown as StoreAccessPlanPreviewRead }
    }
    return parseFailureOutcome(response.status, body)
  } catch {
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}

export async function confirmStoreAccessPlan(input: {
  readonly code: string
  readonly frozenPlanDigest: string
  readonly retainSafeComponents: boolean
}): Promise<AccessPlanClientOutcome<StoreAccessPlanConfirmRead>> {
  const code = input.code.trim().toUpperCase()
  if (!ACCESS_PLAN_CODE_RE.test(code)) {
    return { kind: 'refused', code: 'invalid-plan-code' }
  }
  try {
    const response = await fetch('/.sage/cloud-commerce', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'store-access-plan-confirm',
        code,
        frozenPlanDigest: input.frozenPlanDigest,
        retainSafeComponents: input.retainSafeComponents,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return parseFailureOutcome(response.status, body)
    if (!isRecord(body)) return { kind: 'refused', code: 'cloud-response-invalid' }
    if (body.state === 'mounted' && typeof body.planCode === 'string') {
      return { kind: 'ok', data: body as unknown as StoreAccessPlanConfirmRead }
    }
    return parseFailureOutcome(response.status, body)
  } catch {
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}

export async function readStoreAccessPlanReceipts(): Promise<AccessPlanClientOutcome<StoreAccessPlanReceiptsRead>> {
  try {
    const response = await fetch('/.sage/cloud-commerce?resource=store-access-plan-receipts', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return parseFailureOutcome(response.status, body)
    if (isRecord(body) && body.state === 'read' && Array.isArray(body.entries)) {
      return { kind: 'ok', data: body as unknown as StoreAccessPlanReceiptsRead }
    }
    return parseFailureOutcome(response.status, body)
  } catch {
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}

export async function flushStoreAccessPlanReceipts(
  code?: string,
): Promise<AccessPlanClientOutcome<StoreAccessPlanReceiptsRead>> {
  try {
    const payload = code !== undefined && ACCESS_PLAN_CODE_RE.test(code)
      ? { action: 'store-access-plan-receipt-flush', code }
      : { action: 'store-access-plan-receipt-flush' }
    const response = await fetch('/.sage/cloud-commerce', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return parseFailureOutcome(response.status, body)
    if (isRecord(body) && body.state === 'read' && Array.isArray(body.entries)) {
      return { kind: 'ok', data: body as unknown as StoreAccessPlanReceiptsRead }
    }
    return parseFailureOutcome(response.status, body)
  } catch {
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}
