/** The seam every main-side provider uses to call the Host bridge (ADR-0562).
 *
 *  A bridge call resolves to an answer the Host wrote. Main never trusts its shape: the raw
 *  value is folded into `BridgeAnswer` here, and an answer that is neither a success nor a
 *  named refusal becomes a refusal with its own code. */

export type BridgeCaller = (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>

export type BridgeAnswer =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly code: string }

export function asBridgeAnswer(value: unknown): BridgeAnswer {
  if (value !== null && typeof value === 'object' && (value as { ok?: unknown }).ok === true) {
    return { ok: true, result: (value as { result?: unknown }).result }
  }
  if (value !== null && typeof value === 'object' && (value as { ok?: unknown }).ok === false
    && typeof (value as { code?: unknown }).code === 'string') {
    return { ok: false, code: (value as { code: string }).code }
  }
  // An unreadable answer is a refusal with its own code: it is never treated as a result.
  return { ok: false, code: 'bridge-answer-unrecognised' }
}
