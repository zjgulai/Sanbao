/** Personal cloud requests never carry a URL, bearer token or account selector.
 *
 *  T-W4-02-WIRE extends the same sealed personal-cloud transport with the desktop Store
 *  operations. A separate route would duplicate the caller/frame/root/lease admission for no
 *  gain, so the store rides `/.sage/cloud-commerce` and its operations are registered in the
 *  route-authority matrix as personal-cloud facts.
 *
 *  T-W7-02 adds the desktop governance operations (connector impact, knowledge range and
 *  operation recovery) to the same route. CB1, the personal-cloud policy and the route matrix
 *  are reused; no renderer gains a new authority path.
 */
import { ACCESS_PLAN_CODE_RE } from '../domain/access-plan-contracts.js'

export type CloudCommerceRequest =
  | { readonly resource: 'account' | 'billing' | 'subscriptions' }
  | { readonly resource: 'orders' | 'usage'; readonly offset: number }
  | { readonly resource: 'order-detail'; readonly orderId: string }
  | { readonly resource: 'store-runs' }
  | { readonly resource: 'store-run' | 'store-drafts'; readonly runId: string }
  | { readonly resource: 'connector-impact' | 'knowledge-resource-tree'; readonly connectionId: string }
  | { readonly resource: 'store-access-plan-pending' | 'store-access-plan-receipts' }
  | { readonly resource: 'store-access-plan-preview'; readonly code: string }

export type CloudCommerceContainerRef = {
  readonly externalId: string
  readonly isDynamicContainer: boolean
  readonly label?: string
}

export type CloudCommerceAction =
  | { readonly action: 'open-website'; readonly section?: 'billing-credits' }
  | { readonly action: 'store-estimate' | 'store-quote'; readonly productRef: string; readonly days: 30 | 90 }
  | { readonly action: 'store-start'; readonly quoteId: string }
  | { readonly action: 'store-appeal'; readonly runId: string; readonly reason: string }
  | { readonly action: 'store-draft-export'; readonly draftId: string; readonly format: 'copy' | 'export' }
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
const SHA256_HEX = /^[0-9a-f]{64}$/u
const MAX_QUERY = 400
const MAX_CONTAINER_REFS = 32

function containerRef(value: unknown): CloudCommerceContainerRef | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (!Object.keys(record).every((key) => key === 'externalId' || key === 'isDynamicContainer' || key === 'label')) return undefined
  const externalId = record.externalId
  const dynamic = record.isDynamicContainer
  if (typeof externalId !== 'string' || externalId.trim() === '' || externalId.length > 160) return undefined
  if (typeof dynamic !== 'boolean') return undefined
  if (record.label !== undefined && (typeof record.label !== 'string' || record.label.length > 200)) return undefined
  return {
    externalId,
    isDynamicContainer: dynamic,
    ...(record.label === undefined ? {} : { label: record.label }),
  }
}

export function parseCloudCommerceRequest(params: URLSearchParams): CloudCommerceRequest | undefined {
  const resource = params.get('resource')
  const allowed = resource === 'orders' || resource === 'usage' ? ['resource', 'offset']
    : resource === 'order-detail' ? ['resource', 'orderId']
      : resource === 'store-run' || resource === 'store-drafts' ? ['resource', 'runId']
        : resource === 'connector-impact' || resource === 'knowledge-resource-tree'
          ? ['resource', 'connectionId']
          : resource === 'store-access-plan-preview'
            ? ['resource', 'code']
            : ['resource']
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return undefined
  }
  if (resource === 'account' || resource === 'billing' || resource === 'subscriptions') return { resource }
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

/** The POST body grammar. Exactly one action, no extra keys, every value bounded. */
export function parseCloudCommerceAction(body: string): CloudCommerceAction | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (record.action === 'open-website') {
    if (keys.length === 1) return { action: 'open-website' }
    if (keys.length === 2 && record.section === 'billing-credits') return { action: 'open-website', section: 'billing-credits' }
    return undefined
  }
  if (record.action === 'store-estimate' || record.action === 'store-quote') {
    if (keys.length !== 3) return undefined
    const productRef = record.productRef
    const days = record.days
    if (typeof productRef !== 'string' || productRef.trim() === '' || productRef.length > 512) return undefined
    if (days !== 30 && days !== 90) return undefined
    return { action: record.action, productRef: productRef.trim(), days }
  }
  if (record.action === 'store-start') {
    if (keys.length !== 2 || typeof record.quoteId !== 'string' || !QUOTE_ID.test(record.quoteId)) return undefined
    return { action: 'store-start', quoteId: record.quoteId }
  }
  if (record.action === 'store-appeal') {
    if (keys.length !== 3 || typeof record.runId !== 'string' || !RUN_ID.test(record.runId)) return undefined
    if (typeof record.reason !== 'string' || record.reason.trim() === '' || record.reason.length > 2000) return undefined
    return { action: 'store-appeal', runId: record.runId, reason: record.reason.trim() }
  }
  if (record.action === 'store-draft-export') {
    if (keys.length !== 3 || typeof record.draftId !== 'string' || !UUID.test(record.draftId)) return undefined
    if (record.format !== 'copy' && record.format !== 'export') return undefined
    return { action: 'store-draft-export', draftId: record.draftId, format: record.format }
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
