/** Shared wire-parse guards for the desktop session model — split out of session.ts so the
 *  per-domain parsers (session-approvals.ts, …) share one home without a circular import. */
import { isRecord } from '../../../../base/record.js'

export function reference(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256
}

export function generation(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** QDR.S12: the reply's failure scalars, narrowed rather than cast. A shapeless error reads as
 *  absent, so the surface never renders a guessed cause. */
export function parseReplyError(reply: unknown): { readonly code: string, readonly message: string } | null {
  if (!isRecord(reply)) return null
  const error = reply.error
  if (!isRecord(error)) return null
  return typeof error.code === 'string' && typeof error.message === 'string'
    ? { code: error.code, message: error.message }
    : null
}
