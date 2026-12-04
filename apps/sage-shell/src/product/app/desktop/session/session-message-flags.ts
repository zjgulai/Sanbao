import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** A2-5 (Figma 回复菜单「标为重要」): the renderer half of `/.sage/session/message-flags`.
 *  The target is typed — a user row's durable requestId or the assistant reply's turn number —
 *  and main composts the stored key; the renderer never sends an opaque blob. */

const SESSION_MESSAGE_FLAGS_PATH = '/.sage/session/message-flags'
const UNRECOGNISED = 'session-message-flags-result-unrecognised'

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

export type DesktopMessageFlagKind = 'user-message' | 'assistant-reply'

export type DesktopMessageFlagOutcome =
  | { readonly kind: 'settled'; readonly state: 'flagged' | 'unflagged' | 'unchanged'; readonly flags: readonly string[] }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

function classify(input: unknown): DesktopMessageFlagOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'flagged' && input.state !== 'unflagged' && input.state !== 'unchanged') {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  if (!Array.isArray(input.flags) || !input.flags.every((f) => typeof f === 'string')) {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  return { kind: 'settled', state: input.state, flags: input.flags as readonly string[] }
}

export async function setDesktopMessageFlag(
  action: 'flag' | 'unflag',
  kind: DesktopMessageFlagKind,
  ref: string,
): Promise<DesktopMessageFlagOutcome> {
  const trimmed = ref.trim()
  if (trimmed === '' || trimmed.length > 200) return { kind: 'refused', code: 'invalid-session-request' }
  if (kind === 'assistant-reply' && !/^\d{1,10}$/.test(trimmed)) return { kind: 'refused', code: 'invalid-session-request' }
  try {
    const response = await fetch(SESSION_MESSAGE_FLAGS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, kind, ref: trimmed }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'refused', code: UNRECOGNISED }
    return classify(await response.json())
  } catch {
    return { kind: 'unknown' }
  }
}
