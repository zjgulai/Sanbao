/**
 * Request/response primitives shared by the desktop mutation modules (ADR-0564).
 *
 * Every mutation goes out as a POST to a `/.sage/*` route with the product timeout, and every
 * answer can arrive at the identity stage — the shell could not prove who the operator is.
 * Both facts are contract facts, so they are read once here rather than re-derived per module.
 */
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

/** The product timeout for a single `/.sage/*` request, as an AbortSignal. */
export function timeoutSignal(): AbortSignal {
  return AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS)
}

/**
 * The refusal code when an answer was refused at the identity stage, or `null` when the
 * answer was refused (or accepted) at any other stage. A missing or empty code is the honest
 * named cause `identity-refresh-unavailable` — never an empty string.
 */
export function identityRefusal(value: Record<string, unknown>): string | null {
  if (value.stage !== 'identity') return null
  return typeof value.code === 'string' && value.code.length > 0 ? value.code : 'identity-refresh-unavailable'
}
