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
  readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp' | 'text/csv' | 'application/x-ndjson'
  readonly expiresAt: string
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
      if (!isRecord(raw) || (raw.kind !== 'report' && raw.kind !== 'reviews' && raw.kind !== 'topics' && raw.kind !== 'audit_xlsx')) return null
      if (typeof raw.filename !== 'string' || typeof raw.size !== 'number') return null
      if (raw.url !== null && typeof raw.url !== 'string') return null
      deliverables.push({ kind: raw.kind, filename: raw.filename, size: raw.size, url: raw.url })
    }
    const workspaceFiles: StoreWorkspaceMaterializedFileView[] = []
    if (Array.isArray(entry.workspace_files)) {
      for (const wf of entry.workspace_files) {
        if (!isRecord(wf) || !isNonEmptyString(wf.filename) || !isNonEmptyString(wf.relative_path)) continue
        workspaceFiles.push({
          artifactId: isNonEmptyString(wf.artifact_id) ? wf.artifact_id : `store-${entry.run_id}-${wf.filename}`,
          kind: isNonEmptyString(wf.kind) ? wf.kind : 'report',
          filename: wf.filename,
          relativePath: wf.relative_path,
          size: isSafeCount(wf.size) ? wf.size : 0,
          sha256: isNonEmptyString(wf.sha256) ? wf.sha256 : '',
        })
      }
    }
    runs.push({
      runId: entry.run_id,
      ...(isNonEmptyString(entry.workflow) ? { workflow: entry.workflow } : {}),
      workflowName: entry.workflow_name_zh,
      finishedAt: entry.finished_at,
      deliverables,
      ...(workspaceFiles.length > 0 ? { workspaceFiles } : {}),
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
  ) return null
  if (!isNonEmptyString(f.expires_at)) return null
  return { id: f.id, filename: f.filename, size: f.size, contentType: f.content_type, expiresAt: f.expires_at }
}

export async function uploadStoreImageFiles(
  files: readonly StoreUploadableImageBlob[],
): Promise<StoreCall<{ readonly files: readonly StoreUploadedFileReceipt[]; readonly fileIds: readonly string[] }>> {
  if (files.length < 1 || files.length > STORE_IMAGE_MAX_BATCH) {
    return { state: 'refused', code: 'INPUT_INVALID' }
  }
  const buffers: Array<{ readonly name: string; readonly bytes: Uint8Array }> = []
  for (const file of files) {
    if (file.size <= 0 || file.size > STORE_IMAGE_MAX_BYTES) {
      return { state: 'refused', code: 'INPUT_INVALID' }
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const check = validateSelectedImageHeader(file.name, bytes.byteLength, bytes.subarray(0, 16))
    if (!check.ok) return { state: 'refused', code: 'INPUT_INVALID' }
    buffers.push({ name: file.name, bytes })
  }

  const uploaded: StoreUploadedFileReceipt[] = []
  for (const item of buffers) {
    if (item.bytes.byteLength <= CHUNK_RAW_BYTES) {
      const single = await action(
        { action: 'store-upload-file', filename: item.name, base64Data: encodeBytesBase64(item.bytes), purpose: 'input' },
        parseUploadedReceipt,
      )
      if (single.state !== 'read') return single
      uploaded.push(single.data)
      continue
    }
    const transferId = `up-${String(Date.now())}-${String(++clientTransferSeq)}`
    const totalChunks = Math.ceil(item.bytes.byteLength / CHUNK_RAW_BYTES)
    let finalFile: StoreUploadedFileReceipt | null = null
    for (let idx = 0; idx < totalChunks; idx += 1) {
      const slice = item.bytes.subarray(idx * CHUNK_RAW_BYTES, Math.min(item.bytes.byteLength, (idx + 1) * CHUNK_RAW_BYTES))
      const isLast = idx === totalChunks - 1
      if (!isLast) {
        const staged = await action(
          {
            action: 'store-upload-chunk',
            transferId,
            filename: item.name,
            chunkIndex: idx,
            totalChunks,
            base64Chunk: encodeBytesBase64(slice),
            purpose: 'input',
          },
          (d) => (isRecord(d) && d.staged === true ? d : null),
        )
        if (staged.state !== 'read') return staged
      } else {
        const done = await action(
          {
            action: 'store-upload-chunk',
            transferId,
            filename: item.name,
            chunkIndex: idx,
            totalChunks,
            base64Chunk: encodeBytesBase64(slice),
            purpose: 'input',
          },
          parseUploadedReceipt,
        )
        if (done.state !== 'read') return done
        finalFile = done.data
      }
    }
    if (finalFile === null) return { state: 'refused', code: 'cloud-response-invalid' }
    uploaded.push(finalFile)
  }
  return { state: 'read', data: { files: uploaded, fileIds: uploaded.map((f) => f.id) } }
}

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
  if (bytes.byteLength <= CHUNK_RAW_BYTES) {
    return action(
      { action: 'store-upload-file', filename: file.name, base64Data: encodeBytesBase64(bytes), purpose: 'voc_dataset' },
      parseUploadedReceipt,
    )
  }
  const transferId = `voc-${String(Date.now())}-${String(++clientTransferSeq)}`
  const totalChunks = Math.ceil(bytes.byteLength / CHUNK_RAW_BYTES)
  let finalFile: StoreUploadedFileReceipt | null = null
  for (let idx = 0; idx < totalChunks; idx += 1) {
    const slice = bytes.subarray(idx * CHUNK_RAW_BYTES, Math.min(bytes.byteLength, (idx + 1) * CHUNK_RAW_BYTES))
    const isLast = idx === totalChunks - 1
    if (!isLast) {
      const staged = await action(
        {
          action: 'store-upload-chunk',
          transferId,
          filename: file.name,
          chunkIndex: idx,
          totalChunks,
          base64Chunk: encodeBytesBase64(slice),
          purpose: 'voc_dataset',
        },
        (d) => (isRecord(d) && d.staged === true ? d : null),
      )
      if (staged.state !== 'read') return staged
    } else {
      const done = await action(
        {
          action: 'store-upload-chunk',
          transferId,
          filename: file.name,
          chunkIndex: idx,
          totalChunks,
          base64Chunk: encodeBytesBase64(slice),
          purpose: 'voc_dataset',
        },
        parseUploadedReceipt,
      )
      if (done.state !== 'read') return done
      finalFile = done.data
    }
  }
  return finalFile === null ? { state: 'refused', code: 'cloud-response-invalid' } : { state: 'read', data: finalFile }
}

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
    return action(
      {
        action: 'store-parse-review-sample',
        filename: file.name,
        days,
        base64Data: encodeBytesBase64(bytes),
      },
      parseSample,
    )
  }
  const transferId = `smp-${String(Date.now())}-${String(++clientTransferSeq)}`
  const totalChunks = Math.ceil(bytes.byteLength / CHUNK_RAW_BYTES)
  for (let idx = 0; idx < totalChunks; idx += 1) {
    const slice = bytes.subarray(idx * CHUNK_RAW_BYTES, Math.min(bytes.byteLength, (idx + 1) * CHUNK_RAW_BYTES))
    const staged = await action(
      {
        action: 'store-upload-chunk',
        transferId,
        filename: file.name,
        chunkIndex: idx,
        totalChunks,
        base64Chunk: encodeBytesBase64(slice),
        purpose: 'sample',
      },
      (d) => (isRecord(d) ? d : null),
    )
    if (staged.state !== 'read') return staged
  }
  return action(
    { action: 'store-parse-review-sample', filename: file.name, days, transferId },
    parseSample,
  )
}

export function materializeStoreRunDeliverables(
  runId: string,
): Promise<StoreCall<{ readonly runId: string; readonly files: readonly StoreWorkspaceMaterializedFileView[] }>> {
  return action({ action: 'store-materialize-deliverables', runId }, (d) => {
    if (!isRecord(d) || !isNonEmptyString(d.runId) || !Array.isArray(d.files)) return null
    const files: StoreWorkspaceMaterializedFileView[] = []
    for (const f of d.files) {
      if (!isRecord(f) || !isNonEmptyString(f.filename) || !isNonEmptyString(f.relativePath)) continue
      files.push({
        artifactId: isNonEmptyString(f.artifactId) ? f.artifactId : `store-${d.runId}-${f.filename}`,
        kind: isNonEmptyString(f.kind) ? f.kind : 'report',
        filename: f.filename,
        relativePath: f.relativePath,
        size: isSafeCount(f.bytes) ? f.bytes : 0,
        sha256: isNonEmptyString(f.sha256) ? f.sha256 : '',
      })
    }
    return { runId: d.runId, files }
  })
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

export function retryStoreRun(runId: string): Promise<StoreCall<StoreRunView>> {
  return action({ action: 'store-retry', runId }, parseRun)
}

export async function uploadAppealSupplementFiles(
  files: readonly StoreUploadableImageBlob[],
): Promise<StoreCall<{ readonly files: readonly StoreUploadedFileReceipt[]; readonly fileIds: readonly string[] }>> {
  if (files.length < 1 || files.length > 5) return { state: 'refused', code: 'INPUT_INVALID' }
  const uploaded: StoreUploadedFileReceipt[] = []
  for (const file of files) {
    if (file.size <= 0 || file.size > STORE_IMAGE_MAX_BYTES) return { state: 'refused', code: 'INPUT_INVALID' }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const res = await action(
      { action: 'store-upload-file', filename: file.name, base64Data: encodeBytesBase64(bytes), purpose: 'appeal' },
      parseUploadedReceipt,
    )
    if (res.state !== 'read') return res
    uploaded.push(res.data)
  }
  return { state: 'read', data: { files: uploaded, fileIds: uploaded.map((f) => f.id) } }
}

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
