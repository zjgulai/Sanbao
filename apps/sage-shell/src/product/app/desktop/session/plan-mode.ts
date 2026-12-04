import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'

const PLAN_MODE_PATH = '/.sage/session/plan-mode'
const UNRECOGNISED = 'plan-mode-result-unrecognised'

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

export type DesktopPlanModeOutcome =
  | {
    readonly kind: 'settled'
    readonly outcome: 'committed' | 'queued' | 'cancelled' | 'noop'
    readonly family: 'applied' | 'pending' | 'unchanged'
    readonly view: { readonly active: boolean; readonly pending: boolean } | null
    readonly viewCode: string | null
    readonly at: string
  }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export function classifyPlanModeSwitch(input: unknown): DesktopPlanModeOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'settled') return { kind: 'refused', code: UNRECOGNISED }
  if (input.outcome !== 'committed' && input.outcome !== 'queued' && input.outcome !== 'cancelled' && input.outcome !== 'noop') {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  if (input.family !== 'applied' && input.family !== 'pending' && input.family !== 'unchanged') {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  if (typeof input.at !== 'string' || input.at === '') return { kind: 'refused', code: UNRECOGNISED }
  let view: { readonly active: boolean; readonly pending: boolean } | null = null
  if (input.view !== null && input.view !== undefined) {
    if (!isRecord(input.view) || typeof input.view.active !== 'boolean' || typeof input.view.pending !== 'boolean') {
      return { kind: 'refused', code: UNRECOGNISED }
    }
    view = { active: input.view.active, pending: input.view.pending }
  }
  const viewCode = input.viewCode === null || input.viewCode === undefined
    ? null
    : typeof input.viewCode === 'string' ? input.viewCode : undefined
  if (viewCode === undefined) return { kind: 'refused', code: UNRECOGNISED }
  return {
    kind: 'settled',
    outcome: input.outcome,
    family: input.family,
    view,
    viewCode,
    at: input.at,
  }
}

export async function switchDesktopPlanMode(active: boolean): Promise<DesktopPlanModeOutcome> {
  try {
    const response = await fetch(PLAN_MODE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ active }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'refused', code: UNRECOGNISED }
    return classifyPlanModeSwitch(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}
