/** Personal cloud requests never carry a URL, bearer token or account selector.
 *
 *  T-W4-02-WIRE extends the same sealed personal-cloud transport with the desktop Store
 *  operations. A separate route would duplicate the caller/frame/root/lease admission for no
 *  gain, so the store rides `/.sage/cloud-commerce` and its operations are registered in the
 *  route-authority matrix as personal-cloud facts.
 */
export type CloudCommerceRequest =
  | { readonly resource: 'account' | 'billing' | 'subscriptions' }
  | { readonly resource: 'orders' | 'usage'; readonly offset: number }
  | { readonly resource: 'order-detail'; readonly orderId: string }
  | { readonly resource: 'store-runs' }
  | { readonly resource: 'store-run' | 'store-drafts'; readonly runId: string }

export type CloudCommerceAction =
  | { readonly action: 'open-website' }
  | { readonly action: 'store-estimate' | 'store-quote'; readonly productRef: string; readonly days: 30 | 90 }
  | { readonly action: 'store-start'; readonly quoteId: string }
  | { readonly action: 'store-appeal'; readonly runId: string; readonly reason: string }
  | { readonly action: 'store-draft-export'; readonly draftId: string; readonly format: 'copy' | 'export' }

const RUN_ID = /^R[0-9A-Z]{9}$/u
const QUOTE_ID = /^[0-9A-Z]{2,8}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

export function parseCloudCommerceRequest(params: URLSearchParams): CloudCommerceRequest | undefined {
  const resource = params.get('resource')
  const allowed = resource === 'orders' || resource === 'usage' ? ['resource', 'offset']
    : resource === 'order-detail' ? ['resource', 'orderId']
      : resource === 'store-run' || resource === 'store-drafts' ? ['resource', 'runId']
        : ['resource']
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return undefined
  }
  if (resource === 'account' || resource === 'billing' || resource === 'subscriptions') return { resource }
  if (resource === 'store-runs') return { resource }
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
  return undefined
}

/** The POST body grammar. Exactly one action, no extra keys, every value bounded. */
export function parseCloudCommerceAction(body: string): CloudCommerceAction | undefined {
  let value: unknown
  try { value = JSON.parse(body) } catch { return undefined }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const keys = Object.keys(record)
  if (keys.length === 1 && record.action === 'open-website') return { action: 'open-website' }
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
  return undefined
}

/** Kept as the narrow answer the settings surface already consumes. */
export function isCloudCommerceWebsiteAction(body: string): boolean {
  return parseCloudCommerceAction(body)?.action === 'open-website'
}
