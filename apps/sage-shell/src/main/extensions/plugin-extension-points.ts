/**
 * WP10 (T-W2-01 / 验收 A10): the five declared extension points are the only seams a plugin
 * may contribute through. A declaration naming any other point is refused before the plugin
 * can reach the host — the guard fails closed, never "best effort".
 *
 * The point list itself lives in `domain/evo-registry.ts` (WP10.1) so renderer and main read
 * one source. This module adds only the main-process verdicts and the contribution list a
 * detail pane can render; it never invents a point name.
 */
import { EXTENSION_POINTS, isExtensionPoint, type ExtensionPoint } from '../../domain/evo-registry.js'

/** Wire code carried by every refusal. Visible copy belongs to the renderer (reason-copy). */
export const EXTENSION_POINT_UNDECLARED = 'extension-point-undeclared'

export type ExtensionPointVerdict =
  | { readonly ok: true; readonly points: readonly ExtensionPoint[] }
  | { readonly ok: false; readonly code: typeof EXTENSION_POINT_UNDECLARED; readonly undeclared: readonly string[] }

/**
 * Validate one declaration list. Absent declarations are legal (a plugin may contribute
 * nothing). A non-array declaration is refused: the writer shape is an array or nothing.
 */
export function validateExtensionPointDeclarations(declared: unknown): ExtensionPointVerdict {
  if (declared === undefined || declared === null) return { ok: true, points: [] }
  if (!Array.isArray(declared)) {
    return { ok: false, code: EXTENSION_POINT_UNDECLARED, undeclared: [typeof declared] }
  }
  const points: ExtensionPoint[] = []
  const undeclared: string[] = []
  for (const value of declared) {
    if (isExtensionPoint(value)) points.push(value)
    else undeclared.push(typeof value === 'string' ? value : JSON.stringify(value) ?? typeof value)
  }
  if (undeclared.length > 0) return { ok: false, code: EXTENSION_POINT_UNDECLARED, undeclared }
  return { ok: true, points }
}

/** A call into an undeclared point is refused; a declared point returns null. */
export function extensionPointCallRefusal(point: unknown): typeof EXTENSION_POINT_UNDECLARED | null {
  return isExtensionPoint(point) ? null : EXTENSION_POINT_UNDECLARED
}

/** Contribution list for one plugin: declared points, emitted in registry order (stable UI). */
export function describeExtensionPointContributions(declared: unknown): readonly ExtensionPoint[] {
  const verdict = validateExtensionPointDeclarations(declared)
  if (!verdict.ok) return []
  return EXTENSION_POINTS.filter((point) => verdict.points.includes(point))
}
