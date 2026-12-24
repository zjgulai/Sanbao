/**
 * T-W6-01: the renderer half of the controlled chat business-action dispatch.
 *
 * A ready action is only a *request* to prepare one pending approval. The renderer never executes
 * anything: it posts the backend-issued declaration to `/.sage/actions/prepare`, where CB1, the
 * domain whitelist, the main-owned pending store and the C07 observation decide. A refusal keeps
 * the button's promise honest — no pending item, no green state, no fabricated receipt.
 */
import {
  BUSINESS_ACTION_INTENTS,
  isBusinessActionIntent,
  parseDiagnosticAction,
  type BusinessActionIntent,
  type DiagnosticAction,
} from '../../../../domain/evo-contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import type { SessionControlResult } from './session-controls.js'

export interface BusinessActionPrepareResult extends SessionControlResult {
  /** Present only when main minted a pending wait. */
  readonly requestId?: string
}

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request', 403: 'caller-denied', 405: 'method-not-allowed',
  413: 'request-too-large', 415: 'content-type-rejected',
}

export function businessActionIntentMeta(intent: string): (typeof BUSINESS_ACTION_INTENTS)[BusinessActionIntent] | null {
  if (!isBusinessActionIntent(intent)) return null
  return BUSINESS_ACTION_INTENTS[intent]
}

export async function prepareDesktopBusinessAction(
  matterRef: string,
  action: DiagnosticAction,
): Promise<BusinessActionPrepareResult> {
  // The renderer mirrors the same closed set main enforces. This is a local fast refusal, not the
  // authority: a forged call still meets the main-side check.
  const parsed = parseDiagnosticAction(action)
  if (parsed === null) return { ok: false, code: 'business-action-malformed', receiptState: null }
  if (parsed.availability !== 'ready') return { ok: false, code: 'business-action-unavailable', receiptState: null }
  if (businessActionIntentMeta(parsed.intent) === null) {
    return { ok: false, code: 'business-action-intent-not-whitelisted', receiptState: null }
  }
  if (matterRef === '') return { ok: false, code: 'business-action-invalid-matter', receiptState: null }
  try {
    const response = await fetch('/.sage/actions/prepare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef, businessAction: parsed }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { ok: false, code: transportRefusal, receiptState: null }
    if (!response.ok) return { ok: false, code: 'business-action-prepare-failed', receiptState: null }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { ok: false, code: 'business-action-prepare-failed', receiptState: null }
    if (result.state === 'prepared' && isRecord(result.card) && typeof result.card.requestId === 'string') {
      return { ok: true, code: null, receiptState: 'accepted', requestId: result.card.requestId }
    }
    return {
      ok: false,
      code: typeof result.code === 'string' && result.code !== '' ? result.code : 'business-action-prepare-failed',
      receiptState: null,
    }
  } catch {
    return { ok: false, code: 'business-action-prepare-failed', receiptState: null }
  }
}
