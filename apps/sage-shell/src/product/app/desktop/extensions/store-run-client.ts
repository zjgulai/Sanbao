/**
 * T-W4-02-WIRE & Wave F3: renderer half of the desktop Store transport.
 *
 * Every call rides `/.sage/cloud-commerce`, the one personal-cloud route whose caller, frame,
 * root generation and session lease are checked in main. This module is presentation-adjacent
 * only: it never invents an estimate, a quote, a run state or a deliverable URL.
 */
import { isNonEmptyString, isRecord, isSafeCount } from '../../../../base/record.js'
import {
  parseBillingAccountProjection,
  type BillingAccountProjection,
} from '../../../../domain/billing-account-state.js'
import {
  APPEAL_IMAGE_MAX_BYTES,
  APPEAL_IMAGE_MAX_FILES,
  validateAppealImageFile,
} from '../client/commerce-closure-parsers.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import {
  STORE_IMAGE_MAX_BATCH,
  STORE_IMAGE_MAX_BYTES,
  canonicalStoreWorkflowSlug,
  parseDrafts,
  parseEstimate,
  parseQuote,
  parseRun,
  parseStoreSignupReceipt,
  parseStoreWorkflowsSnapshot,
  validateAppealInput,
  validateSelectedImageHeader,
  type StoreCatalogSnapshotView,
  type StoreDeliverableKind,
  type StoreDraftView,
  type StoreEstimate,
  type StoreHandoffView,
  type StoreOccurrenceRefInput,
  type StoreOccurrenceReplacementView,
  type StoreQuoteFormInput,
  type StoreQuoteView,
  type StoreRunView,
  type StoreSampleTier,
  type StoreSignupReceiptView,
  type StoreWorkspaceMaterializedFileView,
} from './store-run-contract.js'
import { setDynamicWorkflowCatalogCache } from './store-workflow-catalog.js'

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
  readonly workflow?: string
  readonly workflowName: string
  readonly finishedAt: string | null
  readonly deliverables: readonly {
    readonly kind: StoreDeliverableKind
    readonly filename: string
    readonly size: number
    readonly url: string | null
  }[]
  readonly workspaceFiles?: readonly StoreWorkspaceMaterializedFileView[]
}

export interface StoreUploadableImageBlob {
  readonly name: string
  readonly size: number
  readonly arrayBuffer: () => Promise<ArrayBuffer>
  readonly slice?: (start?: number, end?: number) => Blob
}

export interface StoreUploadedFileReceipt {
  readonly id: string
  readonly filename: string
  readonly size: number
  readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp' | 'text/csv' | 'application/x-ndjson' | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  readonly expiresAt: string
}

export interface StoreWorkflowDetailField {
  readonly key: string; readonly title: string; readonly description?: string; readonly required: boolean
  readonly widget: 'wf_table' | 'select' | 'checkbox' | 'number' | 'date' | 'textarea' | 'text' | 'file_array' | 'enum_multi' | 'scalar_array' | 'json_array'
  readonly valueShape?: 'slot_object' | 'file_id'; readonly requiredColumns?: readonly string[]
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  readonly pattern?: string; readonly min?: number; readonly max?: number; readonly step?: number
  readonly minItems?: number; readonly maxItems?: number; readonly defaultValue?: unknown
}

export interface StoreWorkflowDetailView {
  readonly slug: string; readonly nameZh: string; readonly summaryZh?: string; readonly descriptionZh?: string
  readonly unitPrice?: number | null; readonly fields: readonly StoreWorkflowDetailField[]; readonly schemaValid: boolean
}

export interface StoreDraftExportView {
  readonly draftId: string
  readonly body: string
  readonly workspaceFile: {
    readonly filename: string
    readonly relativePath: string
    readonly bytes: number
  } | null
}

function refusalCode(body: unknown): string | null {
  if (!isRecord(body)) return null
  if (isRecord(body.error) && isNonEmptyString(body.error.code)) return body.error.code
  return body.state === 'refused' && isNonEmptyString(body.code) ? body.code : null
}

function isRelativeUrlEnvError(error: unknown): boolean {
  return error instanceof TypeError && /Failed to parse URL|Invalid URL/iu.test(error.message)
}

async function callStore<T>(
  path: string,
  payload: Readonly<Record<string, unknown>> | undefined,
  parse: (input: unknown) => T | null,
): Promise<StoreCall<T>> {
  try {
    const response = await fetch(path, {
      ...(payload === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }),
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
const read = <T>(path: string, parse: (input: unknown) => T | null) => callStore(path, undefined, parse)
const action = <T>(payload: Readonly<Record<string, unknown>>, parse: (input: unknown) => T | null) => callStore(ROUTE, payload, parse)

function mapWorkspaceFiles(raw: unknown, runId: string, sizeKey: 'size' | 'bytes'): StoreWorkspaceMaterializedFileView[] {
  if (!Array.isArray(raw)) return []
  const out: StoreWorkspaceMaterializedFileView[] = []
  for (const wf of raw) {
    if (!isRecord(wf) || !isNonEmptyString(wf.filename) || !isNonEmptyString(wf.relativePath ?? wf.relative_path)) continue
    const size = wf[sizeKey]
    out.push({
      artifactId: isNonEmptyString(wf.artifactId ?? wf.artifact_id) ? String(wf.artifactId ?? wf.artifact_id) : `store-${runId}-${wf.filename}`,
      kind: isNonEmptyString(wf.kind) ? wf.kind : 'report',
      filename: wf.filename,
      relativePath: String(wf.relativePath ?? wf.relative_path),
      size: isSafeCount(size) ? size : 0,
      sha256: isNonEmptyString(wf.sha256) ? wf.sha256 : '',
    })
  }
  return out
}

function parseLibrary(input: unknown): readonly StoreLibraryRun[] | null {
  if (!Array.isArray(input)) return null
  const runs: StoreLibraryRun[] = []
  for (const entry of input) {
    if (!isRecord(entry)) return null
    if (entry.state !== 'delivered') continue
    if (typeof entry.run_id !== 'string' || typeof entry.workflow_name_zh !== 'string') return null
    if (entry.finished_at !== null && typeof entry.finished_at !== 'string') return null
    if (!Array.isArray(entry.deliverables)) return null
    const deliverables: StoreLibraryRun['deliverables'][number][] = []
    for (const raw of entry.deliverables) {
      if (!isRecord(raw) || !['report', 'reviews', 'topics', 'audit_xlsx'].includes(String(raw.kind))) return null
      if (typeof raw.filename !== 'string' || typeof raw.size !== 'number' || (raw.url !== null && typeof raw.url !== 'string')) return null
      deliverables.push({ kind: raw.kind as StoreDeliverableKind, filename: raw.filename, size: raw.size, url: raw.url })
    }
    const workspaceFiles = mapWorkspaceFiles(entry.workspace_files, entry.run_id, 'size')
    runs.push({
      runId: entry.run_id,
      ...(isNonEmptyString(entry.workflow) ? { workflow: entry.workflow } : {}),
      workflowName: entry.workflow_name_zh,
      finishedAt: entry.finished_at,
      deliverables,
      ...(workspaceFiles.length ? { workspaceFiles } : {}),
    })
  }
  return runs
}

function parseDraftExport(input: unknown): StoreDraftExportView | null {
  if (!isRecord(input)) return null
  const draft = isRecord(input.draft) ? input.draft : input
  if (typeof draft.draft_id !== 'string' || typeof draft.body !== 'string' || draft.state !== 'reviewed_ready') return null
  const wf = isRecord(input.workspaceFile) ? input.workspaceFile : null
  const workspaceFile = wf !== null && isNonEmptyString(wf.filename) && isNonEmptyString(wf.relativePath) && isSafeCount(wf.bytes)
    ? { filename: wf.filename, relativePath: wf.relativePath, bytes: wf.bytes }
    : null
  return { draftId: draft.draft_id, body: draft.body, workspaceFile }
}

export async function readStoreWorkflows(): Promise<StoreWorkflowsCall> {
  const unwired = (code: string): StoreWorkflowsCall => ({ state: 'refused', code, cacheState: 'unwired-env' })
  const fail = (code: string): StoreWorkflowsCall => ({ state: 'refused', code, cacheState: 'empty-unreachable' })
  try {
    const res = await fetch(`${ROUTE}?resource=store-workflows`, { cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) })
    const body: unknown = await res.json().catch(() => undefined)
    if (isRecord(body) && body.state === 'unavailable') return unwired('cloud-env-unwired')
    const code = refusalCode(body)
    if (code) return code === 'cloud-not-configured' || code === 'cloud-signed-out' ? unwired(code) : fail(code)
    if (!res.ok || !isRecord(body) || body.state !== 'read') return res.status === 404 ? unwired('cloud-env-unwired') : fail('cloud-response-invalid')
    if (body.data === null) return unwired('cloud-env-unwired')
    const parsed = parseStoreWorkflowsSnapshot(body.data)
    if (parsed) setDynamicWorkflowCatalogCache(parsed.items)
    return parsed ? { state: 'read', data: parsed } : fail('cloud-response-invalid')
  } catch (err) {
    return isRelativeUrlEnvError(err) ? unwired('cloud-env-unwired') : fail('cloud-unreachable')
  }
}

export const readStoreWorkflowDetail = (slug: string): Promise<StoreCall<StoreWorkflowDetailView>> =>
  read(`${ROUTE}?resource=store-workflow-detail&slug=${encodeURIComponent(canonicalStoreWorkflowSlug(slug))}`, (d) =>
    isRecord(d) && Array.isArray(d.fields) && d.schemaValid !== undefined ? d as unknown as StoreWorkflowDetailView : null)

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
  const payload: Record<string, unknown> = { action: 'store-quote', workflow: canonicalStoreWorkflowSlug(input.workflow ?? 'user-sentiment-analysis') }
  for (const k of ['productRef', 'category', 'query', 'platform', 'categoryScope'] as const) {
    const v = input[k]?.trim()
    if (v) payload[k] = v
  }
  if (input.days === 30 || input.days === 90) payload.days = input.days
  if (input.lang === 'zh' || input.lang === 'en') payload.lang = input.lang
  if (input.diagnosisInput !== undefined) payload.diagnosisInput = input.diagnosisInput
  for (const [k, arr] of [['fileIds', input.fileIds], ['competitorRefs', input.competitorRefs]] as const) {
    const clean = arr?.map((x) => x.trim()).filter(Boolean)
    if (clean?.length) payload[k] = clean
  }
  for (const k of ['imageCount', 'maxRecords'] as const) {
    if (isSafeCount(input[k]) && input[k]! > 0) payload[k] = input[k]
  }
  if (isSafeCount(input.estimatedReviews)) payload.estimatedReviews = input.estimatedReviews
  if (isRecord(input.inputs)) payload.inputs = input.inputs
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

export function exportStoreDraft(draftId: string, format: 'copy' | 'export'): Promise<StoreCall<StoreDraftExportView>> {
  return action({ action: 'store-draft-export', draftId, format }, parseDraftExport)
}

const CHUNK_RAW_BYTES = 1800
const VOC_DATASET_MAX_BYTES = 10 * 1024 * 1024
let clientTransferSeq = 0

function encodeBytesBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i += 1) binary += String.fromCharCode(bytes[i]!)
  return btoa(binary)
}

function parseUploadedReceipt(input: unknown): StoreUploadedFileReceipt | null {
  const f = isRecord(input) && isRecord(input.file) ? input.file : input
  if (!isRecord(f) || !isNonEmptyString(f.id) || !isNonEmptyString(f.filename) || !isSafeCount(f.size)) return null
  if (
    f.content_type !== 'image/png' && f.content_type !== 'image/jpeg' && f.content_type !== 'image/webp'
    && f.content_type !== 'text/csv' && f.content_type !== 'application/x-ndjson'
    && f.content_type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) return null
  if (!isNonEmptyString(f.expires_at)) return null
  return { id: f.id, filename: f.filename, size: f.size, contentType: f.content_type, expiresAt: f.expires_at }
}

async function stageChunks(prefix: string, filename: string, bytes: Uint8Array, purpose: 'input' | 'appeal' | 'voc_dataset' | 'wf_table' | 'sample', parseLast: (d: unknown) => unknown): Promise<StoreCall<{ readonly transferId: string; readonly last: unknown }>> {
  const transferId = `${prefix}-${Date.now()}-${++clientTransferSeq}`
  const totalChunks = Math.ceil(bytes.byteLength / CHUNK_RAW_BYTES)
  let last: unknown = null
  for (let i = 0; i < totalChunks; i += 1) {
    const base64Chunk = encodeBytesBase64(bytes.subarray(i * CHUNK_RAW_BYTES, Math.min(bytes.byteLength, (i + 1) * CHUNK_RAW_BYTES)))
    const isLast = i === totalChunks - 1
    const res = await action({ action: 'store-upload-chunk', transferId, filename, chunkIndex: i, totalChunks, base64Chunk, purpose }, isLast ? parseLast : (d) => (isRecord(d) && (purpose === 'sample' || d.staged === true) ? d : null))
    if (res.state !== 'read') return res
    last = res.data
  }
  return { state: 'read', data: { transferId, last } }
}

async function uploadSingleChunkedFile(prefix: string, filename: string, bytes: Uint8Array, purpose: 'input' | 'appeal' | 'voc_dataset' | 'wf_table'): Promise<StoreCall<StoreUploadedFileReceipt>> {
  if (bytes.byteLength <= CHUNK_RAW_BYTES) {
    return action({ action: 'store-upload-file', filename, base64Data: encodeBytesBase64(bytes), purpose }, parseUploadedReceipt)
  }
  const done = await stageChunks(prefix, filename, bytes, purpose, parseUploadedReceipt)
  if (done.state !== 'read') return done
  return done.data.last === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data: done.data.last as StoreUploadedFileReceipt }
}

async function uploadValidatedImageBatch(
  files: readonly StoreUploadableImageBlob[],
  prefix: 'up' | 'apl',
  purpose: 'input' | 'appeal',
  maxCount: number,
  maxBytes: number,
  checkHeader: (name: string, size: number, head: Uint8Array) => { readonly ok: boolean },
): Promise<StoreCall<{ readonly files: readonly StoreUploadedFileReceipt[]; readonly fileIds: readonly string[] }>> {
  if (files.length < 1 || files.length > maxCount) return { state: 'refused', code: 'INPUT_INVALID' }
  const buffers: Array<{ readonly name: string; readonly bytes: Uint8Array }> = []
  for (const f of files) {
    if (f.size <= 0 || f.size > maxBytes) return { state: 'refused', code: 'INPUT_INVALID' }
    const bytes = new Uint8Array(await f.arrayBuffer())
    if (!checkHeader(f.name, bytes.byteLength, bytes.subarray(0, 16)).ok) return { state: 'refused', code: 'INPUT_INVALID' }
    buffers.push({ name: f.name, bytes })
  }
  const uploaded: StoreUploadedFileReceipt[] = []
  for (const item of buffers) {
    const res = await uploadSingleChunkedFile(prefix, item.name, item.bytes, purpose)
    if (res.state !== 'read') return res
    uploaded.push(res.data)
  }
  return { state: 'read', data: { files: uploaded, fileIds: uploaded.map((f) => f.id) } }
}

export const uploadStoreImageFiles = (files: readonly StoreUploadableImageBlob[]) =>
  uploadValidatedImageBatch(files, 'up', 'input', STORE_IMAGE_MAX_BATCH, STORE_IMAGE_MAX_BYTES, validateSelectedImageHeader)

export function uploadStoreLocalFilePaths(
  filePaths: readonly string[],
): Promise<StoreCall<{ readonly files: readonly StoreUploadedFileReceipt[]; readonly fileIds: readonly string[] }>> {
  return action({ action: 'store-upload-files', filePaths, purpose: 'input' }, (d) => {
    if (!isRecord(d) || !Array.isArray(d.files) || !Array.isArray(d.fileIds)) return null
    const files: StoreUploadedFileReceipt[] = []
    for (const raw of d.files) {
      const parsed = parseUploadedReceipt(raw)
      if (parsed === null) return null
      files.push(parsed)
    }
    const fileIds = d.fileIds.filter((id): id is string => isNonEmptyString(id))
    return fileIds.length === files.length ? { files, fileIds } : null
  })
}

export async function uploadAndQuoteContentReview(input: {
  readonly category: string
  readonly files?: readonly StoreUploadableImageBlob[]
  readonly filePaths?: readonly string[]
}): Promise<StoreCall<{ readonly quote: StoreQuoteView; readonly fileIds: readonly string[] }>> {
  const category = input.category.trim()
  if (category === '') return { state: 'refused', code: 'INPUT_INVALID' }
  const uploadRes = input.files !== undefined && input.files.length > 0
    ? await uploadStoreImageFiles(input.files)
    : input.filePaths !== undefined && input.filePaths.length > 0
      ? await uploadStoreLocalFilePaths(input.filePaths)
      : { state: 'refused' as const, code: 'INPUT_INVALID' }
  if (uploadRes.state !== 'read') return uploadRes
  const quoteRes = await action(
    {
      action: 'store-quote',
      workflow: 'content-review',
      category,
      fileIds: uploadRes.data.fileIds,
    },
    parseQuote,
  )
  if (quoteRes.state !== 'read') return quoteRes
  return { state: 'read', data: { quote: quoteRes.data, fileIds: uploadRes.data.fileIds } }
}

export async function uploadStoreVocDatasetFile(
  file: StoreUploadableImageBlob,
): Promise<StoreCall<StoreUploadedFileReceipt>> {
  const lower = file.name.toLowerCase()
  if (!lower.endsWith('.csv') && !lower.endsWith('.jsonl')) {
    return { state: 'refused', code: 'INPUT_INVALID' }
  }
  if (file.size <= 0 || file.size > VOC_DATASET_MAX_BYTES) {
    return { state: 'refused', code: 'INPUT_INVALID' }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  return uploadSingleChunkedFile('voc', file.name, bytes, 'voc_dataset')
}

export const uploadStoreWorkflowTableFile = async (file: StoreUploadableImageBlob): Promise<StoreCall<StoreUploadedFileReceipt>> =>
  /\.(csv|xlsx)$/i.test(file.name) && file.size > 0 && file.size <= VOC_DATASET_MAX_BYTES
    ? uploadSingleChunkedFile('wft', file.name, new Uint8Array(await file.arrayBuffer()), 'wf_table')
    : { state: 'refused', code: 'INPUT_INVALID' }

export async function parseLocalSentimentReviewSample(
  file: StoreUploadableImageBlob,
  days: 30 | 90,
): Promise<StoreCall<{
  readonly validReviews: number
  readonly tier: StoreSampleTier
  readonly suggest90Days: boolean
  readonly productRef: string
}>> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const lowerName = file.name.toLowerCase()
  const maxBytes = lowerName.endsWith('.csv') || lowerName.endsWith('.jsonl')
    ? VOC_DATASET_MAX_BYTES
    : 8 * 1024 * 1024
  if (bytes.byteLength <= 0 || bytes.byteLength > maxBytes) {
    return { state: 'refused', code: 'INPUT_INVALID' }
  }
  const parseSample = (d: unknown) => {
    if (!isRecord(d) || !isSafeCount(d.validReviews)) return null
    if (d.tier !== 'insufficient' && d.tier !== 'low' && d.tier !== 'ok') return null
    if (typeof d.suggest90Days !== 'boolean' || !isNonEmptyString(d.productRef)) return null
    const tier: StoreSampleTier = d.tier
    return {
      validReviews: d.validReviews,
      tier,
      suggest90Days: d.suggest90Days,
      productRef: d.productRef,
    }
  }
  if (bytes.byteLength <= CHUNK_RAW_BYTES) {
    return action({ action: 'store-parse-review-sample', filename: file.name, days, base64Data: encodeBytesBase64(bytes) }, parseSample)
  }
  const staged = await stageChunks('smp', file.name, bytes, 'sample', (d) => (isRecord(d) ? d : null))
  if (staged.state !== 'read') return staged
  return action({ action: 'store-parse-review-sample', filename: file.name, days, transferId: staged.data.transferId }, parseSample)
}

export function materializeStoreRunDeliverables(
  runId: string,
): Promise<StoreCall<{ readonly runId: string; readonly files: readonly StoreWorkspaceMaterializedFileView[] }>> {
  return action({ action: 'store-materialize-deliverables', runId }, (d) => (
    !isRecord(d) || !isNonEmptyString(d.runId) || !Array.isArray(d.files)
      ? null
      : { runId: d.runId, files: mapWorkspaceFiles(d.files, d.runId, 'bytes') }
  ))
}

export function exportStoreAuditXlsx(
  runId: string,
): Promise<StoreCall<{ readonly runId: string; readonly filename: string; readonly relativePath: string | null; readonly bytes: number; readonly base64Xlsx: string }>> {
  return action({ action: 'store-export-audit-xlsx', runId }, (d) => {
    if (!isRecord(d) || !isNonEmptyString(d.runId) || !isNonEmptyString(d.filename) || !isSafeCount(d.bytes) || !isNonEmptyString(d.base64Xlsx)) return null
    const relativePath = isNonEmptyString(d.relativePath) ? d.relativePath : null
    return { runId: d.runId, filename: d.filename, relativePath, bytes: d.bytes, base64Xlsx: d.base64Xlsx }
  })
}

function parseOccurrenceReplacement(d: unknown): StoreOccurrenceReplacementView | null {
  if (!isRecord(d) || !isNonEmptyString(d.draftId) || !isNonEmptyString(d.runId) || !isNonEmptyString(d.proposalId)) return null
  if (!isNonEmptyString(d.filePath) || !isNonEmptyString(d.basedRevisionId)) return null
  if (d.status !== 'awaiting_revision_receipt' && d.status !== 'confirmed') return null
  const newRevisionId = isNonEmptyString(d.newRevisionId) ? d.newRevisionId : null
  const effectiveStatus = newRevisionId !== null && newRevisionId !== d.basedRevisionId ? d.status : 'awaiting_revision_receipt'
  return {
    draftId: d.draftId,
    runId: d.runId,
    proposalId: d.proposalId,
    filePath: d.filePath,
    basedRevisionId: d.basedRevisionId,
    newRevisionId: effectiveStatus === 'confirmed' ? newRevisionId : null,
    status: effectiveStatus,
  }
}

export function applyStoreReviewReplacement(input: {
  readonly runId: string
  readonly proposalId: string
  readonly filePath: string
  readonly revisionId: string
  readonly replacementText: string
  readonly ruleCitation?: string
  readonly occurrenceRefs: readonly StoreOccurrenceRefInput[]
}): Promise<StoreCall<StoreOccurrenceReplacementView>> {
  return action(
    {
      action: 'store-apply-review-replacement',
      runId: input.runId,
      proposalId: input.proposalId,
      filePath: input.filePath,
      revisionId: input.revisionId,
      replacementText: input.replacementText,
      ...(input.ruleCitation === undefined ? {} : { ruleCitation: input.ruleCitation }),
      occurrenceRefs: input.occurrenceRefs,
    },
    parseOccurrenceReplacement,
  )
}

export function confirmStoreReviewReplacement(
  draftId: string,
  expectedRevisionId: string,
): Promise<StoreCall<StoreOccurrenceReplacementView>> {
  return action(
    { action: 'store-confirm-review-replacement', draftId, expectedRevisionId },
    parseOccurrenceReplacement,
  )
}

export function retryStoreRun(runId: string, lang?: 'zh' | 'en'): Promise<StoreCall<StoreQuoteView>> {
  return action({ action: 'store-retry', runId, ...(lang !== undefined ? { lang } : {}) }, parseQuote)
}

export async function exportLocalDiagnosticsBundle(): Promise<StoreCall<Record<string, unknown>>> {
  try {
    const response = await fetch('/.sage/diagnostics/export', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok || !isRecord(body)) {
      const code = isRecord(body) && isNonEmptyString(body.code) ? body.code : 'diagnostics-unavailable'
      return { state: 'refused', code }
    }
    if (!isNonEmptyString(body.generatedAt) || !Array.isArray(body.checks)) {
      return { state: 'refused', code: isNonEmptyString(body.code) ? body.code : 'diagnostics-export-unreadable' }
    }
    return { state: 'read', data: body }
  } catch {
    return { state: 'refused', code: 'diagnostics-export-request-failed' }
  }
}

export const uploadAppealSupplementFiles = (files: readonly StoreUploadableImageBlob[]) =>
  uploadValidatedImageBatch(files, 'apl', 'appeal', APPEAL_IMAGE_MAX_FILES, APPEAL_IMAGE_MAX_BYTES, validateAppealImageFile)

export function submitAppealSupplement(input: {
  readonly runId: string
  readonly appealNumber?: string
  readonly note: string
  readonly fileIds?: readonly string[]
}): Promise<StoreCall<StoreRunView>> {
  const note = input.note.trim()
  const fileIds = (input.fileIds ?? []).map((id) => id.trim()).filter(Boolean)
  if (note === '' && fileIds.length === 0) return Promise.resolve({ state: 'refused', code: 'INPUT_INVALID' })
  return action(
    {
      action: 'store-appeal-supplement',
      runId: input.runId,
      ...(input.appealNumber ? { appealNumber: input.appealNumber } : {}),
      note,
      ...(fileIds.length > 0 ? { fileIds } : {}),
    },
    parseRun,
  )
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
    const res = await fetch(ROUTE, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'open-website', ...(section === undefined ? {} : { section }) }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await res.json().catch(() => undefined)
    const code = refusalCode(body)
    if (code) return { state: 'refused', code }
    return res.ok && isRecord(body) && body.state === 'opened' ? { state: 'opened' } : { state: 'refused', code: 'cloud-website-open-failed' }
  } catch { return { state: 'refused', code: 'cloud-unreachable' } }
}
