/** Stable, enumerable, redacted service errors (spec §3.3). */

export const MAX_SAGE_ACTION_BYTES = 4 * 1024
export const MAX_SAGE_SESSION_SEND_BYTES = 256 * 1024
export const MAX_SAGE_SESSION_TEXT_CHARS = 65_536

export function serviceJson(value: unknown, status: number): Response {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
}
