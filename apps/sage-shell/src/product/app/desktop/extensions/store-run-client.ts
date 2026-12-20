/**
 * T-W4-02-WIRE & Wave F3: renderer half of the desktop Store transport.
 *
 * Every call rides `/.sage/cloud-commerce`, the one personal-cloud route whose caller, frame,
 * root generation and session lease are checked in main. This module is presentation-adjacent
 * only: it never invents an estimate, a quote, a run state or a deliverable URL.
 */
import { isNonEmptyString, isRecord } from '../../../../base/record.js'
import {
  parseBillingAccountProjection,
  type BillingAccountProjection,
} from '../../../../domain/billing-account-state.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import {
  canonicalStoreWorkflowSlug,
  parseDrafts,
  parseEstimate,
  parseQuote,
  parseRun,
  parseStoreSignupReceipt,
  parseStoreWorkflowsSnapshot,
  validateAppealInput,
  type StoreCatalogSnapshotView,
  type StoreDraftView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreQuoteFormInput,
  type StoreQuoteView,
  type StoreRunView,
  type StoreSignupReceiptView,
} from './store-run-contract.js'

const ROUTE = '/.sage/cloud-commerce'

export type StoreWebsiteSection =
  | 'billing-credits'
  | 'enterprise-console'
  | 'enterprise-members'
  | 'enterprise-quota'
  | 'enterprise-offboarding'
  | 'store-apply'

export type StoreCall<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: string }

export type StoreWorkflowsCall =
  | { readonly state: 'read'; readonly data: StoreCatalogSnapshotView }
  | { readonly state: 'refused'; readonly code: string; readonly cacheState: 'empty-unreachable' | 'unwired-env' }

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

function refusalCode(body: unknown): string | null {
  if (!isRecord(body)) return null
  if (isRecord(body.error) && isNonEmptyString(body.error.code)) return body.error.code
  return body.state === 'refused' && isNonEmptyString(body.code) ? body.code : null
}

function isRelativeUrlEnvError(error: unknown): boolean {
  return error instanceof TypeError && /Failed to parse URL|Invalid URL/iu.test(error.message)
}

async function read<T>(path: string, parse: (input: unknown) => T | null): Promise<StoreCall<T>> {
  try {
    const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) })
    const body: unknown = await response.json().catch(() => undefined)
    const code = refusalCode(body)
    if (code !== null) return { state: 'refused', code }
    if (!response.ok || !isRecord(body) || body.state !== 'read') return { state: 'refused', code: 'cloud-response-invalid' }
    const data = parse(body.data)
    return data === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data }
  } catch {
    return { state: 'refused', code: 'cloud-unreachable' }
  }
}

async function action<T>(payload: Readonly<Record<string, unknown>>, parse: (input: unknown) => T | null): Promise<StoreCall<T>> {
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
    if (!response.ok || !isRecord(body) || body.state !== 'read') return { state: 'refused', code: 'cloud-response-invalid' }
    const data = parse(body.data)
    return data === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data }
  } catch {
    return { state: 'refused', code: 'cloud-unreachable' }
  }
}

function parseLibrary(input: unknown): readonly StoreLibraryRun[] | null {
  if (!Array.isArray(input)) return null
  const runs: StoreLibraryRun[] = []
  for (const entry of input) {
    if (!isRecord(entry)) return null
    if (entry.state !== 'delivered') continue
    if (typeof entry.run_id !== 'string') return null
    if (typeof entry.workflow_name_zh !== 'string') return null
    if (entry.finished_at !== null && typeof entry.finished_at !== 'string') return null
    if (!Array.isArray(entry.deliverables)) return null
    const deliverables: StoreLibraryRun['deliverables'][number][] = []
    for (const raw of entry.deliverables) {
      if (!isRecord(raw) || (raw.kind !== 'report' && raw.kind !== 'reviews' && raw.kind !== 'topics')) return null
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
  if (!isRecord(input) || !isRecord(input.draft)) return null
  const draft = input.draft
  if (typeof draft.draft_id !== 'string' || typeof draft.body !== 'string' || draft.state !== 'reviewed_ready') return null
  return { draftId: draft.draft_id, body: draft.body }
}

export async function readStoreWorkflows(): Promise<StoreWorkflowsCall> {
  try {
    const response = await fetch(`${ROUTE}?resource=store-workflows`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (isRecord(body) && body.state === 'unavailable') {
      return { state: 'refused', code: 'cloud-env-unwired', cacheState: 'unwired-env' }
    }
    const code = refusalCode(body)
    if (code !== null) {
      if (code === 'cloud-not-configured' || code === 'cloud-signed-out') {
        return { state: 'refused', code, cacheState: 'unwired-env' }
      }
      return { state: 'refused', code, cacheState: 'empty-unreachable' }
    }
    if (!response.ok || !isRecord(body) || body.state !== 'read') {
      return {
        state: 'refused',
        code: response.status === 404 ? 'cloud-env-unwired' : 'cloud-response-invalid',
        cacheState: response.status === 404 ? 'unwired-env' : 'empty-unreachable',
      }
    }
    if (body.data === null) {
      return { state: 'refused', code: 'cloud-env-unwired', cacheState: 'unwired-env' }
    }
    const parsed = parseStoreWorkflowsSnapshot(body.data)
    if (parsed === null) {
      return { state: 'refused', code: 'cloud-response-invalid', cacheState: 'empty-unreachable' }
    }
    return { state: 'read', data: parsed }
  } catch (error) {
    if (isRelativeUrlEnvError(error)) {
      return { state: 'refused', code: 'cloud-env-unwired', cacheState: 'unwired-env' }
    }
    return { state: 'refused', code: 'cloud-unreachable', cacheState: 'empty-unreachable' }
  }
}

export function signupStoreWorkflow(workflow: string, notify = true): Promise<StoreCall<StoreSignupReceiptView>> {
  const canonical = canonicalStoreWorkflowSlug(workflow)
  return action(
    { action: 'store-signup', workflow: canonical, notify },
    (data) => parseStoreSignupReceipt(data, canonical),
  )
}

export function estimateStoreSentiment(productRef: string, days: 30 | 90): Promise<StoreCall<StoreEstimate>> {
  return action({ action: 'store-estimate', productRef, days }, parseEstimate)
}

export function quoteStoreWorkflow(input: StoreQuoteFormInput): Promise<StoreCall<StoreQuoteView>> {
  const workflow = canonicalStoreWorkflowSlug(input.workflow ?? 'user-sentiment-analysis')
  const payload: Record<string, unknown> = { action: 'store-quote', workflow }
  if (isNonEmptyString(input.productRef?.trim())) payload.productRef = input.productRef!.trim()
  if (input.days === 30 || input.days === 90) payload.days = input.days
  if (isNonEmptyString(input.category?.trim())) payload.category = input.category!.trim()
  if (input.fileIds !== undefined) {
    const cleanFiles = input.fileIds.map((id) => id.trim()).filter((id) => id !== '')
    if (cleanFiles.length > 0) payload.fileIds = cleanFiles
  }
  if (typeof input.imageCount === 'number' && Number.isSafeInteger(input.imageCount) && input.imageCount > 0) {
    payload.imageCount = input.imageCount
  }
  if (typeof input.estimatedReviews === 'number' && Number.isSafeInteger(input.estimatedReviews) && input.estimatedReviews >= 0) {
    payload.estimatedReviews = input.estimatedReviews
  }
  if (input.diagnosisInput !== undefined) payload.diagnosisInput = input.diagnosisInput
  if (input.lang === 'zh' || input.lang === 'en') payload.lang = input.lang
  if (typeof input.maxRecords === 'number' && Number.isSafeInteger(input.maxRecords) && input.maxRecords > 0) {
    payload.maxRecords = input.maxRecords
  }
  if (isNonEmptyString(input.query?.trim())) payload.query = input.query!.trim()
  if (isNonEmptyString(input.platform?.trim())) payload.platform = input.platform!.trim()
  if (isNonEmptyString(input.categoryScope?.trim())) payload.categoryScope = input.categoryScope!.trim()
  if (input.competitorRefs !== undefined) {
    const refs = input.competitorRefs.map((ref) => ref.trim()).filter((ref) => ref !== '')
    if (refs.length > 0) payload.competitorRefs = refs
  }
  return action(payload, parseQuote)
}

export function quoteStoreSentiment(
  productRef: string,
  days: 30 | 90,
  estimatedReviews?: number,
): Promise<StoreCall<StoreQuoteView>> {
  return quoteStoreWorkflow({
    workflow: 'user-sentiment-analysis',
    productRef,
    days,
    ...(estimatedReviews !== undefined ? { estimatedReviews } : {}),
  })
}

export function startStoreRun(quoteId: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-start', quoteId }, parseRun)
}

export function cancelRun(runId: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-cancel', runId }, parseRun)
}

export const cancelStoreRun = cancelRun

export function acceptRun(runId: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-accept', runId }, parseRun)
}

export const acceptStoreRun = acceptRun

export function readStoreRun(runId: string): Promise<StoreCall<StoreRunView>> {
  return read(`${ROUTE}?resource=store-run&runId=${encodeURIComponent(runId)}`, parseRun)
}

export function readStoreDrafts(runId: string): Promise<StoreCall<{ drafts: readonly StoreDraftView[]; handoffs: readonly StoreHandoffView[] }>> {
  return read(`${ROUTE}?resource=store-drafts&runId=${encodeURIComponent(runId)}`, parseDrafts)
}

export async function appealStoreRun(
  runId: string,
  reason: string,
  options?: { readonly item?: string; readonly units?: readonly string[] },
): Promise<StoreCall<StoreRunView>> {
  const check = validateAppealInput({
    reason,
    ...(options?.item !== undefined ? { item: options.item } : {}),
  })
  if (!check.ok) {
    return { state: 'refused', code: 'INPUT_INVALID' }
  }
  const cleanUnits = options?.units?.map((u) => u.trim()).filter((u) => u !== '') ?? []
  return action(
    {
      action: 'store-appeal',
      runId,
      reason: check.reason,
      ...(check.item !== '' ? { item: check.item } : {}),
      ...(cleanUnits.length > 0 ? { units: cleanUnits } : {}),
    },
    parseRun,
  )
}

export function exportStoreDraft(draftId: string, format: 'copy' | 'export'): Promise<StoreCall<{ draftId: string; body: string }>> {
  return action({ action: 'store-draft-export', draftId, format }, parseDraftExport)
}

export function readStoreDeliverables(): Promise<StoreCall<readonly StoreLibraryRun[]>> {
  return read(`${ROUTE}?resource=store-runs`, parseLibrary)
}

export function readStoreBillingAccounts(): Promise<StoreCall<BillingAccountProjection>> {
  return read(`${ROUTE}?resource=billing-accounts`, parseBillingAccountProjection)
}

export function selectStoreBillingAccount(
  accountId: string,
  confirmInitial?: boolean,
): Promise<StoreCall<BillingAccountProjection>> {
  return action(
    {
      action: 'billing-account-select',
      accountId,
      ...(confirmInitial !== undefined ? { confirmInitial } : {}),
    },
    parseBillingAccountProjection,
  )
}

export function dismissBillingFallbackNotice(): Promise<StoreCall<BillingAccountProjection>> {
  return action({ action: 'billing-account-dismiss-fallback' }, parseBillingAccountProjection)
}

export async function openStoreWebsite(
  section?: StoreWebsiteSection,
): Promise<{ readonly state: 'opened' } | { readonly state: 'refused'; readonly code: string }> {
  try {
    const response = await fetch(ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(section === undefined ? { action: 'open-website' } : { action: 'open-website', section }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    const code = refusalCode(body)
    if (code !== null) return { state: 'refused', code }
    if (!response.ok || !isRecord(body) || body.state !== 'opened') {
      return { state: 'refused', code: 'cloud-website-open-failed' }
    }
    return { state: 'opened' }
  } catch {
    return { state: 'refused', code: 'cloud-unreachable' }
  }
}
