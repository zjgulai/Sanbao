/** Personal cloud requests never carry a URL, bearer token or raw external origin.
 *
 *  T-W4-02-WIRE extends the same sealed personal-cloud transport with the desktop Store
 *  operations. A separate route would duplicate the caller/frame/root/lease admission for no
 *  gain, so the store rides `/.sage/cloud-commerce` and its operations are registered in the
 *  route-authority matrix as personal-cloud facts.
 *
 *  T-W7-02 adds the desktop governance operations (connector impact, knowledge range and
 *  operation recovery) to the same route. CB1, the personal-cloud policy and the route matrix
 *  are reused; no renderer gains a new authority path.
 *
 *  Wave F3 (ADR-0700) adds persisted multi-billing-account selection/fallback, dynamic Store
 *  workflow catalog & demand signups, enterprise website sections, generalized Store quotes,
 *  and run cancel/accept/1000-char appeal lifecycle operations on the same sealed route.
 */
import { isRecord } from '../base/record.js'
import { ACCESS_PLAN_CODE_RE } from '../domain/access-plan-contracts.js'
import {
  STORE_APPEAL_MAX_ITEM_LENGTH,
  STORE_APPEAL_MAX_REASON_LENGTH,
} from '../domain/billing-account-state.js'

export const CLOUD_COMMERCE_WEBSITE_SECTIONS = [
  'account-activate',
  'billing-credits',
  'enterprise-console',
  'enterprise-members',
  'enterprise-quota',
  'enterprise-offboarding',
  'store-apply',
] as const

export type CloudCommerceWebsiteSection = (typeof CLOUD_COMMERCE_WEBSITE_SECTIONS)[number]

export type CloudCommerceRequest =
  | { readonly resource: 'account' }
  | { readonly resource: 'billing' }
  | { readonly resource: 'billing-accounts' }
  | { readonly resource: 'subscriptions' }
  | { readonly resource: 'store-workflows' }
  | { readonly resource: 'store-workflow-detail'; readonly slug: string }
  | { readonly resource: 'usage-ledger'; readonly offset?: number }
  | { readonly resource: 'orders'; readonly offset: number }
  | { readonly resource: 'usage'; readonly offset: number }
  | { readonly resource: 'order-detail'; readonly orderId: string }
  | { readonly resource: 'store-runs' }
  | { readonly resource: 'store-run'; readonly runId: string }
  | { readonly resource: 'store-drafts'; readonly runId: string }
  | { readonly resource: 'connector-impact'; readonly connectionId: string }
  | { readonly resource: 'knowledge-resource-tree'; readonly connectionId: string }
  | { readonly resource: 'store-access-plan-pending' }
  | { readonly resource: 'store-access-plan-receipts' }
  | { readonly resource: 'store-access-plan-preview'; readonly code: string }

export type CloudCommerceContainerRef = {
  readonly externalId: string
  readonly isDynamicContainer: boolean
  readonly label?: string
}

export interface CloudCommerceOccurrenceRefInput {
  readonly filePath: string
  readonly revisionId: string
  readonly startLine: number
  readonly endLine: number
  readonly exactQuote: string
}

export type CloudCommerceStoreQuoteAction = {
  readonly action: 'store-quote'
  readonly workflow?: string
  readonly productRef?: string
  readonly days?: 30 | 90
  readonly category?: string
  readonly fileIds?: readonly string[]
  readonly imageCount?: number
  readonly estimatedReviews?: number
  readonly diagnosisInput?: Readonly<Record<string, unknown>>
  readonly lang?: 'zh' | 'en'
  readonly maxRecords?: number
  readonly query?: string
  readonly platform?: string
  readonly categoryScope?: string
  readonly competitorRefs?: readonly string[]
  readonly inputs?: Readonly<Record<string, unknown>>
}

export type CloudCommerceAction =
  | { readonly action: 'open-website'; readonly section?: CloudCommerceWebsiteSection }
  | { readonly action: 'billing-account-select'; readonly accountId: string; readonly confirmInitial?: boolean }
  | { readonly action: 'billing-account-dismiss-fallback' }
  | { readonly action: 'store-signup'; readonly workflow: string; readonly notify?: boolean }
  | { readonly action: 'store-estimate'; readonly productRef: string; readonly days: 30 | 90 }
  | CloudCommerceStoreQuoteAction
  | { readonly action: 'store-start'; readonly quoteId: string }
  | { readonly action: 'store-cancel'; readonly runId: string }
  | { readonly action: 'store-accept'; readonly runId: string }
  | {
    readonly action: 'store-appeal'
    readonly runId: string
    readonly reason: string
    readonly item?: string
    readonly units?: readonly string[]
  }
  | {
    readonly action: 'store-appeal-supplement'
    readonly runId: string
    readonly note: string
    readonly fileIds?: readonly string[]
    readonly appealNumber?: string
  }
  | { readonly action: 'store-retry'; readonly runId: string; readonly lang?: 'zh' | 'en' }
  | { readonly action: 'store-draft-export'; readonly draftId: string; readonly format: 'copy' | 'export' }
  | {
    readonly action: 'store-upload-file'
    readonly filename: string
    readonly base64Data: string
    readonly purpose?: 'input' | 'appeal' | 'voc_dataset' | 'wf_table'
  }
  | {
    readonly action: 'store-upload-chunk'
    readonly transferId: string
    readonly filename: string
    readonly chunkIndex: number
    readonly totalChunks: number
    readonly base64Chunk: string
    readonly purpose?: 'input' | 'appeal' | 'sample' | 'voc_dataset' | 'wf_table'
  }
  | {
    readonly action: 'store-upload-files'
    readonly filePaths: readonly string[]
    readonly purpose?: 'input' | 'appeal' | 'voc_dataset' | 'wf_table'
  }
  | {
    readonly action: 'store-parse-review-sample'
    readonly filename: string
    readonly days: 30 | 90
    readonly filePath?: string
    readonly base64Data?: string
    readonly transferId?: string
  }
  | { readonly action: 'store-materialize-deliverables'; readonly runId: string }
  | { readonly action: 'store-export-audit-xlsx'; readonly runId: string }
  | {
    readonly action: 'store-apply-review-replacement'
    readonly runId: string
    readonly proposalId: string
    readonly filePath: string
    readonly revisionId: string
    readonly replacementText: string
    readonly ruleCitation?: string
    readonly occurrenceRefs: readonly CloudCommerceOccurrenceRefInput[]
  }
  | {
    readonly action: 'store-confirm-review-replacement'
    readonly draftId: string
    readonly expectedRevisionId: string
  }
  | {
    readonly action: 'knowledge-validate-range'
    readonly baseId: string
    readonly connectionId: string
    readonly rangeMode: 'entire_connection' | 'scoped_containers'
    readonly containerRefs: readonly CloudCommerceContainerRef[]
  }
  | { readonly action: 'knowledge-query-preview'; readonly baseId: string; readonly query: string }
  | { readonly action: 'operation-retry'; readonly operationId: string; readonly stepKey: CloudOperationStepKey }
  | { readonly action: 'operation-reconcile'; readonly operationId: string }
  | {
    readonly action: 'store-access-plan-confirm'
    readonly code: string
    readonly frozenPlanDigest: string
    readonly retainSafeComponents: boolean
  }
  | { readonly action: 'store-access-plan-receipt-flush'; readonly code?: string }

export type CloudOperationStepKey =
  | 'save_connection'
  | 'verify_auth'
  | 'register_kb'
  | 'validate_range'
  | 'bind_expert'
  | 'verify_runtime'

const OPERATION_STEP_KEYS: readonly CloudOperationStepKey[] = [
  'save_connection', 'verify_auth', 'register_kb', 'validate_range', 'bind_expert', 'verify_runtime',
]

const RUN_ID = /^R[0-9A-Z]{9}$/u
const QUOTE_ID = /^[0-9A-Z]{2,8}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const SAFE_ACCOUNT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const WORKFLOW_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/u
const SAFE_FILE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u
const SHA256_HEX = /^[0-9a-f]{64}$/u
const MAX_QUERY = 400
const MAX_CONTAINER_REFS = 32
const MAX_STORE_UNITS = 20
const MAX_DIAGNOSIS_JSON_BYTES = 32 * 1024
const MAX_QUOTE_INPUTS_JSON_BYTES = 3072
const MAX_QUOTE_INPUTS_DEPTH = 6
const FORBIDDEN_INPUT_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function hasValidInputsTree(node: unknown, depth: number): boolean {
  if (depth > MAX_QUOTE_INPUTS_DEPTH) return false
  if (Array.isArray(node)) {
    return node.every((item) => hasValidInputsTree(item, depth + 1))
  }
  if (!isRecord(node)) return true
  for (const key of Object.getOwnPropertyNames(node)) {
    if (FORBIDDEN_INPUT_KEYS.has(key)) return false
    if (!hasValidInputsTree(node[key], depth + 1)) return false
  }
  return true
}

const STORE_QUOTE_ALLOWED_KEYS = new Set([
  'action',
  'workflow',
  'productRef',
  'days',
  'category',
  'fileIds',
  'imageCount',
  'estimatedReviews',
  'diagnosisInput',
  'lang',
  'maxRecords',
  'query',
  'platform',
  'categoryScope',
  'competitorRefs',
  'inputs',
])

function containerRef(value: unknown): CloudCommerceContainerRef | undefined {
  if (!isRecord(value)) return undefined
  if (!Object.keys(value).every((key) => key === 'externalId' || key === 'isDynamicContainer' || key === 'label')) return undefined
  const externalId = value.externalId
  const dynamic = value.isDynamicContainer
  if (typeof externalId !== 'string' || externalId.trim() === '' || externalId.length > 160) return undefined
  if (typeof dynamic !== 'boolean') return undefined
  if (value.label !== undefined && (typeof value.label !== 'string' || value.label.length > 200)) return undefined
  return {
    externalId,
    isDynamicContainer: dynamic,
    ...(value.label === undefined ? {} : { label: value.label }),
  }
}

export function parseCloudCommerceRequest(params: URLSearchParams): CloudCommerceRequest | undefined {
  const resource = params.get('resource')
  const allowed = resource === 'orders' || resource === 'usage' || resource === 'usage-ledger' ? ['resource', 'offset']
    : resource === 'order-detail' ? ['resource', 'orderId']
      : resource === 'store-run' || resource === 'store-drafts' ? ['resource', 'runId']
        : resource === 'connector-impact' || resource === 'knowledge-resource-tree'
          ? ['resource', 'connectionId']
          : resource === 'store-access-plan-preview'
            ? ['resource', 'code']
            : resource === 'store-workflow-detail'
              ? ['resource', 'slug']
              : ['resource']
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return undefined
  }
  if (
    resource === 'account'
    || resource === 'billing'
    || resource === 'billing-accounts'
    || resource === 'subscriptions'
    || resource === 'store-workflows'
  ) return { resource }
  if (resource === 'usage-ledger') {
    const raw = params.get('offset')
    if (raw === null) return { resource }
    if (!/^(0|[1-9][0-9]{0,8})$/u.test(raw)) return undefined
    return { resource, offset: Number(raw) }
  }
  if (resource === 'store-workflow-detail') {
    const slug = params.get('slug')
    if (slug === null || !WORKFLOW_SLUG.test(slug)) return undefined
    return { resource, slug }
  }
  if (resource === 'store-runs') return { resource }
  if (resource === 'store-access-plan-pending' || resource === 'store-access-plan-receipts') return { resource }
  if (resource === 'store-access-plan-preview') {
    const code = params.get('code')
    if (code === null || !ACCESS_PLAN_CODE_RE.test(code)) return undefined
    return { resource, code }
  }
  if (resource === 'orders' || resource === 'usage') {
    const raw = params.get('offset') ?? '0'
    if (!/^(0|[1-9][0-9]{0,8})$/u.test(raw)) return undefined
    return { resource, offset: Number(raw) }
  }
  if (resource === 'order-detail') {
    const orderId = params.get('orderId')
    if (orderId === null || !UUID.test(orderId)) return undefined
    return { resource, orderId }
  }
  if (resource === 'store-run' || resource === 'store-drafts') {
    const runId = params.get('runId')
    if (runId === null || !RUN_ID.test(runId)) return undefined
    return { resource, runId }
  }
  if (resource === 'connector-impact' || resource === 'knowledge-resource-tree') {
    const connectionId = params.get('connectionId')
    if (connectionId === null || !UUID.test(connectionId)) return undefined
    return { resource, connectionId }
  }
  return undefined
}

function parseGeneralizedStoreQuote(record: Record<string, unknown>, keys: readonly string[]): CloudCommerceStoreQuoteAction | undefined {
  if (!keys.every((key) => STORE_QUOTE_ALLOWED_KEYS.has(key))) return undefined

  let workflow: string | undefined
  if (record.workflow !== undefined) {
    if (typeof record.workflow !== 'string') return undefined
    const trimmed = record.workflow.trim()
    if (!WORKFLOW_SLUG.test(trimmed)) return undefined
    workflow = trimmed
  }

  let productRef: string | undefined
  if (record.productRef !== undefined) {
    if (typeof record.productRef !== 'string' || record.productRef.trim() === '' || record.productRef.length > 512) {
      return undefined
    }
    productRef = record.productRef.trim()
  }

  let days: 30 | 90 | undefined
  if (record.days !== undefined) {
    if (record.days !== 30 && record.days !== 90) return undefined
    days = record.days
  }

  let category: string | undefined
  if (record.category !== undefined) {
    if (typeof record.category !== 'string' || record.category.trim() === '' || record.category.length > 120) {
      return undefined
    }
    category = record.category.trim()
  }

  let fileIds: string[] | undefined
  if (record.fileIds !== undefined) {
    if (!Array.isArray(record.fileIds) || record.fileIds.length === 0 || record.fileIds.length > MAX_STORE_UNITS) {
      return undefined
    }
    const parsedIds: string[] = []
    for (const rawId of record.fileIds) {
      if (typeof rawId !== 'string' || !SAFE_FILE_ID.test(rawId.trim())) return undefined
      parsedIds.push(rawId.trim())
    }
    fileIds = parsedIds
  }

  let imageCount: number | undefined
  if (record.imageCount !== undefined) {
    if (typeof record.imageCount !== 'number' || !Number.isSafeInteger(record.imageCount) || record.imageCount < 1 || record.imageCount > MAX_STORE_UNITS) {
      return undefined
    }
    imageCount = record.imageCount
  }

  let estimatedReviews: number | undefined
  if (record.estimatedReviews !== undefined) {
    if (typeof record.estimatedReviews !== 'number' || !Number.isSafeInteger(record.estimatedReviews) || record.estimatedReviews < 0 || record.estimatedReviews > 1_000_000) {
      return undefined
    }
    estimatedReviews = record.estimatedReviews
  }

  let diagnosisInput: Readonly<Record<string, unknown>> | undefined
  if (record.diagnosisInput !== undefined) {
    if (!isRecord(record.diagnosisInput)) return undefined
    let serialized: string
    try { serialized = JSON.stringify(record.diagnosisInput) } catch { return undefined }
    if (Buffer.byteLength(serialized, 'utf8') > MAX_DIAGNOSIS_JSON_BYTES) return undefined
    diagnosisInput = record.diagnosisInput
  }

  let lang: 'zh' | 'en' | undefined
  if (record.lang !== undefined) {
    if (record.lang !== 'zh' && record.lang !== 'en') return undefined
    lang = record.lang
  }

  let maxRecords: number | undefined
  if (record.maxRecords !== undefined) {
    if (typeof record.maxRecords !== 'number' || !Number.isSafeInteger(record.maxRecords) || record.maxRecords < 1 || record.maxRecords > 500) {
      return undefined
    }
    maxRecords = record.maxRecords
  }

  let query: string | undefined
  if (record.query !== undefined) {
    if (typeof record.query !== 'string' || record.query.trim() === '' || record.query.length > 200) return undefined
    query = record.query.trim()
  }

  let platform: string | undefined
  if (record.platform !== undefined) {
    if (typeof record.platform !== 'string' || record.platform.trim() === '' || record.platform.length > 40) return undefined
    platform = record.platform.trim()
  }

  let categoryScope: string | undefined
  if (record.categoryScope !== undefined) {
    if (typeof record.categoryScope !== 'string' || record.categoryScope.trim() === '' || record.categoryScope.length > 200) {
      return undefined
    }
    categoryScope = record.categoryScope.trim()
  }

  let competitorRefs: string[] | undefined
  if (record.competitorRefs !== undefined) {
    if (!Array.isArray(record.competitorRefs) || record.competitorRefs.length > 5) return undefined
    const refs: string[] = []
    for (const entry of record.competitorRefs) {
      if (typeof entry !== 'string' || entry.trim() === '' || entry.length > 200) return undefined
      refs.push(entry.trim())
    }
    competitorRefs = refs
  }

  let inputs: Readonly<Record<string, unknown>> | undefined
  if (record.inputs !== undefined) {
    if (!isRecord(record.inputs) || !hasValidInputsTree(record.inputs, 0)) return undefined
    let serialized: string
    try { serialized = JSON.stringify(record.inputs) } catch { return undefined }
    if (Buffer.byteLength(serialized, 'utf8') > MAX_QUOTE_INPUTS_JSON_BYTES) return undefined
    inputs = record.inputs
  }

  if (workflow === undefined && productRef === undefined) return undefined
  if (workflow === undefined && days === undefined) return undefined

  return {
    action: 'store-quote',
    ...(workflow === undefined ? {} : { workflow }),
    ...(productRef === undefined ? {} : { productRef }),
    ...(days === undefined ? {} : { days }),
    ...(category === undefined ? {} : { category }),
    ...(fileIds === undefined ? {} : { fileIds }),
    ...(imageCount === undefined ? {} : { imageCount }),
    ...(estimatedReviews === undefined ? {} : { estimatedReviews }),
    ...(diagnosisInput === undefined ? {} : { diagnosisInput }),
    ...(lang === undefined ? {} : { lang }),
    ...(maxRecords === undefined ? {} : { maxRecords }),
    ...(query === undefined ? {} : { query }),
    ...(platform === undefined ? {} : { platform }),
    ...(categoryScope === undefined ? {} : { categoryScope }),
    ...(competitorRefs === undefined ? {} : { competitorRefs }),
    ...(inputs === undefined ? {} : { inputs }),
  }
}

/** The POST body grammar. Exactly one action, no extra keys, every value bounded. */
export function parseCloudCommerceAction(body: string): CloudCommerceAction | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (!isRecord(value)) return undefined
  const record = value
  const keys = Object.keys(record)
  if (record.action === 'open-website') {
    if (keys.length === 1) return { action: 'open-website' }
    if (
      keys.length === 2
      && typeof record.section === 'string'
      && (CLOUD_COMMERCE_WEBSITE_SECTIONS as readonly string[]).includes(record.section)
    ) {
      return { action: 'open-website', section: record.section as CloudCommerceWebsiteSection }
    }
    return undefined
  }
  if (record.action === 'billing-account-select') {
    if (!keys.every((key) => key === 'action' || key === 'accountId' || key === 'confirmInitial')) return undefined
    if (typeof record.accountId !== 'string' || !SAFE_ACCOUNT_ID.test(record.accountId.trim())) return undefined
    if (record.confirmInitial !== undefined && typeof record.confirmInitial !== 'boolean') return undefined
    return {
      action: 'billing-account-select',
      accountId: record.accountId.trim(),
      ...(record.confirmInitial === undefined ? {} : { confirmInitial: record.confirmInitial }),
    }
  }
  if (record.action === 'billing-account-dismiss-fallback') {
    if (keys.length !== 1) return undefined
    return { action: 'billing-account-dismiss-fallback' }
  }
  if (record.action === 'store-signup') {
    if (!keys.every((key) => key === 'action' || key === 'workflow' || key === 'notify')) return undefined
    if (typeof record.workflow !== 'string' || !WORKFLOW_SLUG.test(record.workflow.trim())) return undefined
    if (record.notify !== undefined && typeof record.notify !== 'boolean') return undefined
    return {
      action: 'store-signup',
      workflow: record.workflow.trim(),
      ...(record.notify === undefined ? {} : { notify: record.notify }),
    }
  }
  if (record.action === 'store-estimate') {
    if (keys.length !== 3) return undefined
    const productRef = record.productRef
    const days = record.days
    if (typeof productRef !== 'string' || productRef.trim() === '' || productRef.length > 512) return undefined
    if (days !== 30 && days !== 90) return undefined
    return { action: 'store-estimate', productRef: productRef.trim(), days }
  }
  if (record.action === 'store-quote') {
    return parseGeneralizedStoreQuote(record, keys)
  }
  if (record.action === 'store-start') {
    if (keys.length !== 2 || typeof record.quoteId !== 'string' || !QUOTE_ID.test(record.quoteId)) return undefined
    return { action: 'store-start', quoteId: record.quoteId }
  }
  if (record.action === 'store-cancel' || record.action === 'store-accept') {
    if (keys.length !== 2 || typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    return { action: record.action, runId: record.runId }
  }
  if (record.action === 'store-appeal') {
    if (!keys.every((key) => key === 'action' || key === 'runId' || key === 'reason' || key === 'item' || key === 'units')) {
      return undefined
    }
    if (typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    if (typeof record.reason !== 'string') return undefined
    const reason = record.reason.trim()
    if (reason === '' || reason.length > STORE_APPEAL_MAX_REASON_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(reason)) {
      return undefined
    }
    let item: string | undefined
    if (record.item !== undefined) {
      if (typeof record.item !== 'string') return undefined
      const trimmedItem = record.item.trim()
      if (trimmedItem.length > STORE_APPEAL_MAX_ITEM_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(trimmedItem)) {
        return undefined
      }
      if (trimmedItem !== '') item = trimmedItem
    }
    let units: string[] | undefined
    if (record.units !== undefined) {
      if (!Array.isArray(record.units) || record.units.length === 0 || record.units.length > MAX_STORE_UNITS) {
        return undefined
      }
      const parsedUnits: string[] = []
      for (const rawUnit of record.units) {
        if (typeof rawUnit !== 'string' || rawUnit.trim() === '' || rawUnit.trim().length > 120) return undefined
        parsedUnits.push(rawUnit.trim())
      }
      units = parsedUnits
    }
    return {
      action: 'store-appeal',
      runId: record.runId,
      reason,
      ...(item === undefined ? {} : { item }),
      ...(units === undefined ? {} : { units }),
    }
  }
  if (record.action === 'store-appeal-supplement') {
    if (!keys.every((key) => key === 'action' || key === 'runId' || key === 'note' || key === 'fileIds' || key === 'appealNumber')) {
      return undefined
    }
    if (typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    if (typeof record.note !== 'string') return undefined
    const note = record.note.trim()
    if (note.length > STORE_APPEAL_MAX_REASON_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(note)) {
      return undefined
    }
    let appealNumber: string | undefined
    if (record.appealNumber !== undefined) {
      if (typeof record.appealNumber !== 'string') return undefined
      const trimmedAppeal = record.appealNumber.trim()
      if (trimmedAppeal.length > 32 || /[\u0000-\u001f]/u.test(trimmedAppeal)) return undefined
      if (trimmedAppeal !== '') appealNumber = trimmedAppeal
    }
    let fileIds: string[] | undefined
    if (record.fileIds !== undefined) {
      if (!Array.isArray(record.fileIds) || record.fileIds.length === 0 || record.fileIds.length > 5) return undefined
      const parsedIds: string[] = []
      for (const rawId of record.fileIds) {
        if (typeof rawId !== 'string' || !UUID.test(rawId.trim())) return undefined
        parsedIds.push(rawId.trim())
      }
      fileIds = parsedIds
    }
    if (note === '' && fileIds === undefined) return undefined
    return {
      action: 'store-appeal-supplement',
      runId: record.runId,
      note,
      ...(fileIds === undefined ? {} : { fileIds }),
      ...(appealNumber === undefined ? {} : { appealNumber }),
    }
  }
  if (record.action === 'store-retry') {
    if (!keys.every((key) => key === 'action' || key === 'runId' || key === 'lang')) return undefined
    if (typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    if (record.lang !== undefined && record.lang !== 'zh' && record.lang !== 'en') return undefined
    return { action: 'store-retry', runId: record.runId, ...(record.lang === undefined ? {} : { lang: record.lang }) }
  }
  if (record.action === 'store-draft-export') {
    if (keys.length !== 3 || typeof record.draftId !== 'string' || !UUID.test(record.draftId)) return undefined
    if (record.format !== 'copy' && record.format !== 'export') return undefined
    return { action: 'store-draft-export', draftId: record.draftId, format: record.format }
  }
  if (record.action === 'store-upload-file') {
    if (!keys.every((k) => k === 'action' || k === 'filename' || k === 'base64Data' || k === 'purpose')) return undefined
    if (typeof record.filename !== 'string' || record.filename.trim() === '' || record.filename.length > 120) return undefined
    if (typeof record.base64Data !== 'string' || record.base64Data === '' || !/^[A-Za-z0-9+/=]+$/u.test(record.base64Data)) return undefined
    if (record.purpose !== undefined && record.purpose !== 'input' && record.purpose !== 'appeal' && record.purpose !== 'voc_dataset' && record.purpose !== 'wf_table') return undefined
    return {
      action: 'store-upload-file',
      filename: record.filename.trim(),
      base64Data: record.base64Data,
      ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    }
  }
  if (record.action === 'store-upload-chunk') {
    if (!keys.every((k) => k === 'action' || k === 'transferId' || k === 'filename' || k === 'chunkIndex' || k === 'totalChunks' || k === 'base64Chunk' || k === 'purpose')) {
      return undefined
    }
    if (typeof record.transferId !== 'string' || !SAFE_FILE_ID.test(record.transferId)) return undefined
    if (typeof record.filename !== 'string' || record.filename.trim() === '' || record.filename.length > 120) return undefined
    if (typeof record.totalChunks !== 'number' || !Number.isSafeInteger(record.totalChunks) || record.totalChunks < 1 || record.totalChunks > 12_000) return undefined
    if (typeof record.chunkIndex !== 'number' || !Number.isSafeInteger(record.chunkIndex) || record.chunkIndex < 0 || record.chunkIndex >= record.totalChunks) return undefined
    if (typeof record.base64Chunk !== 'string' || record.base64Chunk === '' || record.base64Chunk.length > 3600 || !/^[A-Za-z0-9+/=]+$/u.test(record.base64Chunk)) return undefined
    if (record.purpose !== undefined && record.purpose !== 'input' && record.purpose !== 'appeal' && record.purpose !== 'sample' && record.purpose !== 'voc_dataset' && record.purpose !== 'wf_table') return undefined
    return {
      action: 'store-upload-chunk',
      transferId: record.transferId,
      filename: record.filename.trim(),
      chunkIndex: record.chunkIndex,
      totalChunks: record.totalChunks,
      base64Chunk: record.base64Chunk,
      ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    }
  }
  if (record.action === 'store-upload-files') {
    if (!keys.every((k) => k === 'action' || k === 'filePaths' || k === 'purpose')) return undefined
    if (!Array.isArray(record.filePaths) || record.filePaths.length < 1 || record.filePaths.length > 20) return undefined
    const paths: string[] = []
    for (const entry of record.filePaths) {
      if (typeof entry !== 'string' || entry.trim() === '' || entry.length > 512 || entry.includes('\u0000')) return undefined
      paths.push(entry.trim())
    }
    if (record.purpose !== undefined && record.purpose !== 'input' && record.purpose !== 'appeal' && record.purpose !== 'voc_dataset' && record.purpose !== 'wf_table') return undefined
    return {
      action: 'store-upload-files',
      filePaths: paths,
      ...(record.purpose === undefined ? {} : { purpose: record.purpose }),
    }
  }
  if (record.action === 'store-parse-review-sample') {
    if (!keys.every((k) => k === 'action' || k === 'filename' || k === 'days' || k === 'filePath' || k === 'base64Data' || k === 'transferId')) return undefined
    if (typeof record.filename !== 'string' || record.filename.trim() === '' || record.filename.length > 120) return undefined
    if (record.days !== 30 && record.days !== 90) return undefined
    if (record.filePath !== undefined && (typeof record.filePath !== 'string' || record.filePath.trim() === '' || record.filePath.length > 512)) return undefined
    if (record.base64Data !== undefined && (typeof record.base64Data !== 'string' || record.base64Data === '' || !/^[A-Za-z0-9+/=]+$/u.test(record.base64Data))) return undefined
    if (record.transferId !== undefined && (typeof record.transferId !== 'string' || !SAFE_FILE_ID.test(record.transferId))) return undefined
    return {
      action: 'store-parse-review-sample',
      filename: record.filename.trim(),
      days: record.days,
      ...(record.filePath === undefined ? {} : { filePath: record.filePath.trim() }),
      ...(record.base64Data === undefined ? {} : { base64Data: record.base64Data }),
      ...(record.transferId === undefined ? {} : { transferId: record.transferId }),
    }
  }
  if (record.action === 'store-materialize-deliverables' || record.action === 'store-export-audit-xlsx') {
    if (keys.length !== 2 || typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    return { action: record.action, runId: record.runId }
  }
  if (record.action === 'store-apply-review-replacement') {
    if (!keys.every((k) => k === 'action' || k === 'runId' || k === 'proposalId' || k === 'filePath' || k === 'revisionId' || k === 'replacementText' || k === 'ruleCitation' || k === 'occurrenceRefs')) {
      return undefined
    }
    if (typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    if (typeof record.proposalId !== 'string' || record.proposalId.trim() === '' || record.proposalId.length > 120) return undefined
    if (typeof record.filePath !== 'string' || record.filePath.trim() === '' || record.filePath.length > 260 || record.filePath.includes('\u0000')) return undefined
    if (typeof record.revisionId !== 'string' || record.revisionId.trim() === '' || record.revisionId.length > 120) return undefined
    if (typeof record.replacementText !== 'string' || record.replacementText.length > 1200) return undefined
    if (record.ruleCitation !== undefined && (typeof record.ruleCitation !== 'string' || record.ruleCitation.length > 160)) return undefined
    if (!Array.isArray(record.occurrenceRefs) || record.occurrenceRefs.length === 0 || record.occurrenceRefs.length > 16) return undefined
    const refs: CloudCommerceOccurrenceRefInput[] = []
    for (const rawRef of record.occurrenceRefs) {
      if (!isRecord(rawRef)) return undefined
      if (!Object.keys(rawRef).every((k) => k === 'filePath' || k === 'revisionId' || k === 'startLine' || k === 'endLine' || k === 'exactQuote')) return undefined
      if (typeof rawRef.filePath !== 'string' || rawRef.filePath.trim() === '' || rawRef.filePath.length > 260) return undefined
      if (typeof rawRef.revisionId !== 'string' || rawRef.revisionId.trim() === '' || rawRef.revisionId.length > 120) return undefined
      if (typeof rawRef.startLine !== 'number' || !Number.isSafeInteger(rawRef.startLine) || rawRef.startLine < 1) return undefined
      if (typeof rawRef.endLine !== 'number' || !Number.isSafeInteger(rawRef.endLine) || rawRef.endLine < rawRef.startLine) return undefined
      if (typeof rawRef.exactQuote !== 'string' || rawRef.exactQuote.length > 1200) return undefined
      refs.push({
        filePath: rawRef.filePath.trim(),
        revisionId: rawRef.revisionId.trim(),
        startLine: rawRef.startLine,
        endLine: rawRef.endLine,
        exactQuote: rawRef.exactQuote,
      })
    }
    return {
      action: 'store-apply-review-replacement',
      runId: record.runId,
      proposalId: record.proposalId.trim(),
      filePath: record.filePath.trim(),
      revisionId: record.revisionId.trim(),
      replacementText: record.replacementText,
      ...(record.ruleCitation === undefined ? {} : { ruleCitation: record.ruleCitation }),
      occurrenceRefs: refs,
    }
  }
  if (record.action === 'store-confirm-review-replacement') {
    if (keys.length !== 3) return undefined
    if (typeof record.draftId !== 'string' || !SAFE_FILE_ID.test(record.draftId.trim())) return undefined
    if (typeof record.expectedRevisionId !== 'string' || record.expectedRevisionId.trim() === '' || record.expectedRevisionId.length > 120) return undefined
    return {
      action: 'store-confirm-review-replacement',
      draftId: record.draftId.trim(),
      expectedRevisionId: record.expectedRevisionId.trim(),
    }
  }
  if (record.action === 'knowledge-validate-range') {
    if (keys.length !== 5) return undefined
    if (typeof record.baseId !== 'string' || !UUID.test(record.baseId)) return undefined
    if (typeof record.connectionId !== 'string' || !UUID.test(record.connectionId)) return undefined
    if (record.rangeMode !== 'entire_connection' && record.rangeMode !== 'scoped_containers') return undefined
    if (!Array.isArray(record.containerRefs) || record.containerRefs.length > MAX_CONTAINER_REFS) return undefined
    const refs: CloudCommerceContainerRef[] = []
    for (const raw of record.containerRefs) {
      const ref = containerRef(raw)
      if (ref === undefined) return undefined
      refs.push(ref)
    }
    if (record.rangeMode === 'scoped_containers' && refs.length === 0) return undefined
    return {
      action: 'knowledge-validate-range', baseId: record.baseId,
      connectionId: record.connectionId, rangeMode: record.rangeMode, containerRefs: refs,
    }
  }
  if (record.action === 'knowledge-query-preview') {
    if (keys.length !== 3) return undefined
    if (typeof record.baseId !== 'string' || !UUID.test(record.baseId)) return undefined
    if (typeof record.query !== 'string' || record.query.trim() === '' || record.query.length > MAX_QUERY) return undefined
    return { action: 'knowledge-query-preview', baseId: record.baseId, query: record.query.trim() }
  }
  if (record.action === 'operation-retry') {
    if (keys.length !== 3 || typeof record.operationId !== 'string' || !UUID.test(record.operationId)) return undefined
    if (typeof record.stepKey !== 'string' || !(OPERATION_STEP_KEYS as readonly string[]).includes(record.stepKey)) return undefined
    return { action: 'operation-retry', operationId: record.operationId, stepKey: record.stepKey as CloudOperationStepKey }
  }
  if (record.action === 'operation-reconcile') {
    if (keys.length !== 2 || typeof record.operationId !== 'string' || !UUID.test(record.operationId)) return undefined
    return { action: 'operation-reconcile', operationId: record.operationId }
  }
  if (record.action === 'store-access-plan-confirm') {
    if (keys.length !== 4) return undefined
    if (typeof record.code !== 'string' || !ACCESS_PLAN_CODE_RE.test(record.code)) return undefined
    if (typeof record.frozenPlanDigest !== 'string' || !SHA256_HEX.test(record.frozenPlanDigest)) return undefined
    if (typeof record.retainSafeComponents !== 'boolean') return undefined
    return {
      action: 'store-access-plan-confirm',
      code: record.code,
      frozenPlanDigest: record.frozenPlanDigest,
      retainSafeComponents: record.retainSafeComponents,
    }
  }
  if (record.action === 'store-access-plan-receipt-flush') {
    if (keys.length === 1) return { action: 'store-access-plan-receipt-flush' }
    if (keys.length === 2 && typeof record.code === 'string' && ACCESS_PLAN_CODE_RE.test(record.code)) {
      return { action: 'store-access-plan-receipt-flush', code: record.code }
    }
    return undefined
  }
  return undefined
}

/** Kept as the narrow answer the settings surface already consumes. */
export function isCloudCommerceWebsiteAction(body: string): boolean {
  return parseCloudCommerceAction(body)?.action === 'open-website'
}
