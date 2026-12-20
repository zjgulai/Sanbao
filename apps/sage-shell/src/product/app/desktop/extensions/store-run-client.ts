/**
 * T-W4-02-WIRE: renderer half of the desktop Store transport.
 *
 * Every call rides `/.sage/cloud-commerce`, the one personal-cloud route whose caller, frame,
 * root generation and session lease are checked in main. This module is presentation-adjacent
 * only: it never invents an estimate, a quote, a run state or a deliverable URL.
 *
 * The envelope contract is main's: `{ state:'read', data }` or `{ state:'refused', code }`.
 * The data shape below `data` is the Sage-2.0 snake_case JSON, parsed by the T-W4-02 contract
 * parsers so a wire change cannot update one half silently.
 */
import type { CloudCommerceAction } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import {
  parseDrafts,
  parseEstimate,
  parseRun,
  type StoreDraftView,
  type StoreQuoteView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreRunView,
} from './store-run-contract.js'

const ROUTE = '/.sage/cloud-commerce'

export type StoreCall<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: string }

export interface StoreLibraryRun {
  readonly runId: string
  readonly workflowName: string
  readonly finishedAt: string | null
  readonly deliverables: readonly {
    readonly kind: 'report' | 'reviews' | 'topics'
    readonly filename: string
    readonly size: number
    readonly url: string | null
  }[]
}

function record(value: unknown): value is Record<string, unknown> {
  return isRecord(value)
}

function refusalCode(body: unknown): string | null {
  if (!record(body)) return null
  if (record(body.error) && typeof body.error.code === 'string' && body.error.code !== '') return body.error.code
  return body.state === 'refused' && typeof body.code === 'string' && body.code !== '' ? body.code : null
}

async function read<T>(path: string, parse: (input: unknown) => T | null): Promise<StoreCall<T>> {
  try {
    const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) })
    const body: unknown = await response.json().catch(() => undefined)
    const code = refusalCode(body)
    if (code !== null) return { state: 'refused', code }
    if (!response.ok || !record(body) || body.state !== 'read') return { state: 'refused', code: 'cloud-response-invalid' }
    const data = parse(body.data)
    return data === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data }
  } catch {
    return { state: 'refused', code: 'cloud-unreachable' }
  }
}

async function action<T>(payload: CloudCommerceAction, parse: (input: unknown) => T | null): Promise<StoreCall<T>> {
  try {
    const response = await fetch(ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    const code = refusalCode(body)
    if (code !== null) return { state: 'refused', code }
    if (!response.ok || !record(body) || body.state !== 'read') return { state: 'refused', code: 'cloud-response-invalid' }
    const data = parse(body.data)
    return data === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data }
  } catch {
    return { state: 'refused', code: 'cloud-unreachable' }
  }
}

function parseQuote(input: unknown): StoreQuoteView | null {
  if (!record(input)) return null
  const { quote_id: quoteId, workflow, summary, unit_price: unitPrice, max_credits: maxCredits, beta, blocked, block_reason: blockReason } = input
  if (typeof quoteId !== 'string' || quoteId === '' || typeof workflow !== 'string' || typeof summary !== 'string') return null
  if (typeof unitPrice !== 'number' || typeof maxCredits !== 'number' || typeof beta !== 'boolean' || typeof blocked !== 'boolean') return null
  return {
    quoteId, workflow, summary, unitPrice, maxCredits, beta, blocked,
    ...(typeof blockReason === 'string' && blockReason !== '' ? { blockReason } : {}),
  }
}

function parseRunEnvelope(input: unknown): StoreRunView | null {
  return parseRun(input)
}

function parseDraftsEnvelope(input: unknown): { drafts: readonly StoreDraftView[]; handoffs: readonly StoreHandoffView[] } | null {
  return parseDrafts(input)
}

function parseLibrary(input: unknown): readonly StoreLibraryRun[] | null {
  if (!Array.isArray(input)) return null
  const runs: StoreLibraryRun[] = []
  for (const entry of input) {
    if (!record(entry)) return null
    // Main returns every recent run; only delivered ones belong in the library.
    if (entry.state !== 'delivered') continue
    if (typeof entry.run_id !== 'string') return null
    if (typeof entry.workflow_name_zh !== 'string') return null
    if (entry.finished_at !== null && typeof entry.finished_at !== 'string') return null
    if (!Array.isArray(entry.deliverables)) return null
    const deliverables: StoreLibraryRun['deliverables'][number][] = []
    for (const raw of entry.deliverables) {
      if (!record(raw) || (raw.kind !== 'report' && raw.kind !== 'reviews' && raw.kind !== 'topics')) return null
      if (typeof raw.filename !== 'string' || typeof raw.size !== 'number') return null
      if (raw.url !== null && typeof raw.url !== 'string') return null
      deliverables.push({ kind: raw.kind, filename: raw.filename, size: raw.size, url: raw.url })
    }
    runs.push({
      runId: entry.run_id,
      workflowName: entry.workflow_name_zh,
      finishedAt: entry.finished_at,
      deliverables,
    })
  }
  return runs
}

function parseDraftExport(input: unknown): { draftId: string; body: string } | null {
  if (!record(input) || !record(input.draft)) return null
  const draft = input.draft
  if (typeof draft.draft_id !== 'string' || typeof draft.body !== 'string' || draft.state !== 'reviewed_ready') return null
  return { draftId: draft.draft_id, body: draft.body }
}

export function estimateStoreSentiment(productRef: string, days: 30 | 90): Promise<StoreCall<StoreEstimate>> {
  return action({ action: 'store-estimate', productRef, days }, parseEstimate)
}

export function quoteStoreSentiment(productRef: string, days: 30 | 90): Promise<StoreCall<StoreQuoteView>> {
  return action({ action: 'store-quote', productRef, days }, parseQuote)
}

export function startStoreRun(quoteId: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-start', quoteId }, parseRunEnvelope)
}

export function readStoreRun(runId: string): Promise<StoreCall<StoreRunView>> {
  return read(`${ROUTE}?resource=store-run&runId=${encodeURIComponent(runId)}`, parseRunEnvelope)
}

export function readStoreDrafts(runId: string): Promise<StoreCall<{ drafts: readonly StoreDraftView[]; handoffs: readonly StoreHandoffView[] }>> {
  return read(`${ROUTE}?resource=store-drafts&runId=${encodeURIComponent(runId)}`, parseDraftsEnvelope)
}

export function appealStoreRun(runId: string, reason: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-appeal', runId, reason }, parseRunEnvelope)
}

export function exportStoreDraft(draftId: string, format: 'copy' | 'export'): Promise<StoreCall<{ draftId: string; body: string }>> {
  return action({ action: 'store-draft-export', draftId, format }, parseDraftExport)
}

export function readStoreDeliverables(): Promise<StoreCall<readonly StoreLibraryRun[]>> {
  return read(`${ROUTE}?resource=store-runs`, parseLibrary)
}
