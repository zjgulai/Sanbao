/** Personal cloud requests never carry a URL, bearer token or account selector. */
export type CloudCommerceRequest =
  | { readonly resource: 'account' | 'billing' | 'subscriptions' }
  | { readonly resource: 'orders' | 'usage'; readonly offset: number }
  | { readonly resource: 'order-detail'; readonly orderId: string }

export function parseCloudCommerceRequest(params: URLSearchParams): CloudCommerceRequest | undefined {
  const resource = params.get('resource')
  const allowed = resource === 'orders' || resource === 'usage' ? ['resource', 'offset']
    : resource === 'order-detail' ? ['resource', 'orderId'] : ['resource']
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) return undefined
  }
  if (resource === 'account' || resource === 'billing' || resource === 'subscriptions') return { resource }
  if (resource === 'orders' || resource === 'usage') {
    const raw = params.get('offset') ?? '0'
    if (!/^(0|[1-9][0-9]{0,8})$/u.test(raw)) return undefined
    return { resource, offset: Number(raw) }
  }
  if (resource === 'order-detail') {
    const orderId = params.get('orderId')
    if (orderId === null || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(orderId)) return undefined
    return { resource, orderId }
  }
  return undefined
}

export function isCloudCommerceWebsiteAction(body: string): boolean {
  let value: unknown
  try { value = JSON.parse(body) } catch { return false }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return Object.keys(record).length === 1 && record.action === 'open-website'
}
