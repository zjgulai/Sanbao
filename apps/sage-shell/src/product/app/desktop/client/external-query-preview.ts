/** T-W2-03 (UI-06 / Stitch 39 / 42): controlled external query preview.
 *
 * The knowledge page never scans an external connection on open. A preview runs only after
 * the user presses the button, and the request carries the base id + query only — never the
 * free-text `usageProtocol`, which is a retrieval instruction, not a server-side range filter.
 */
import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

export interface ExternalQueryPreviewItem {
  readonly docId: string
  readonly title: string
  readonly excerpt: string
}

export type ExternalQueryPreviewOutcome =
  | { readonly state: 'hit'; readonly total: number; readonly items: readonly ExternalQueryPreviewItem[] }
  | { readonly state: 'empty' }
  | { readonly state: 'partial'; readonly total: number; readonly items: readonly ExternalQueryPreviewItem[]; readonly reason: string }
  | { readonly state: 'denied'; readonly reason: string }
  | { readonly state: 'timeout'; readonly reason: string }
  | { readonly state: 'unknown'; readonly reason: string }

function reasonOf(input: Record<string, unknown>, fallback: string): string {
  return typeof input.reason === 'string' && input.reason !== '' ? input.reason : fallback
}

function parseItems(value: unknown): readonly ExternalQueryPreviewItem[] | null {
  if (!Array.isArray(value)) return null
  const items: ExternalQueryPreviewItem[] = []
  for (const raw of value) {
    if (!isRecord(raw)) return null
    if (typeof raw.docId !== 'string' || raw.docId === '') return null
    if (typeof raw.title !== 'string') return null
    if (typeof raw.excerpt !== 'string') return null
    items.push({ docId: raw.docId, title: raw.title, excerpt: raw.excerpt })
  }
  return items
}

export function classifyExternalQueryPreview(input: unknown): ExternalQueryPreviewOutcome {
  if (!isRecord(input)) return { state: 'unknown', reason: 'mcp-preview-malformed' }
  if (input.state === 'empty') return { state: 'empty' }
  if (input.state === 'denied') return { state: 'denied', reason: reasonOf(input, 'mcp-preview-denied') }
  if (input.state === 'timeout') return { state: 'timeout', reason: reasonOf(input, 'mcp-preview-timeout') }
  if (input.state === 'hit' || input.state === 'partial') {
    const items = parseItems(input.items)
    if (items === null) return { state: 'unknown', reason: 'mcp-preview-malformed' }
    const total = typeof input.total === 'number' && Number.isSafeInteger(input.total) && input.total >= 0
      ? input.total : items.length
    return input.state === 'partial'
      ? { state: 'partial', total, items, reason: reasonOf(input, 'mcp-preview-partial') }
      : { state: 'hit', total, items }
  }
  return { state: 'unknown', reason: reasonOf(input, 'mcp-preview-unknown') }
}

export async function previewDesktopExternalKnowledge(input: {
  readonly baseId: string
  readonly query: string
}): Promise<ExternalQueryPreviewOutcome> {
  try {
    const response = await fetch('/.sage/cloud-commerce', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'knowledge-query-preview', baseId: input.baseId, query: input.query }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { state: 'unknown', reason: `mcp-preview-http-${String(response.status)}` }
    const result: unknown = await response.json().catch(() => undefined)
    return classifyExternalQueryPreview(result)
  } catch {
    return { state: 'unknown', reason: 'mcp-preview-unavailable' }
  }
}
