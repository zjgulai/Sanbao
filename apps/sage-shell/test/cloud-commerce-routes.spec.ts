import { describe, expect, it, vi } from 'vitest'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { shouldGateIdentity } from '../src/appservice/identity-route-gate.js'

const read = vi.fn(async () => Response.json({ state: 'ok' }))
const act = vi.fn(async () => Response.json({ state: 'opened' }))
function call(query = '', method = 'GET', body?: unknown, configured = true) {
  const providers = createUnavailableFirstService(null, configured ? { cloudCommerceRead: read, cloudCommerceAction: act } : {})
  return handleSageServiceRequest(new Request(`dsh-app://app/.sage/cloud-commerce${query}`, {
    method, headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { callerBinding: { correlation: 'cloud:test' }, providers })
}
describe('cloud commerce sealed route', () => {
  it('requires the identity gate', () => { expect(shouldGateIdentity('/.sage/cloud-commerce')).toBe(true) })
  it.each(['account', 'billing', 'billing-accounts', 'subscriptions', 'store-workflows', 'usage-ledger', 'orders', 'usage', 'store-runs'])('dispatches %s without a caller-selected URL', async resource => {
    read.mockClear()
    expect((await call(`?resource=${resource}`)).status).toBe(200)
    expect(read).toHaveBeenCalledWith({ resource, ...(['orders', 'usage'].includes(resource) ? { offset: 0 } : {}) })
  })
  it('dispatches connector impact and knowledge resource tree by connection id', async () => {
    const id = '12345678-1234-1234-1234-123456789abc'
    for (const resource of ['connector-impact', 'knowledge-resource-tree']) {
      read.mockClear()
      expect((await call(`?resource=${resource}&connectionId=${id}`)).status).toBe(200)
      expect(read).toHaveBeenLastCalledWith({ resource, connectionId: id })
    }
  })
  it('accepts bounded pagination, canonical UUID and store run ids', async () => {
    await call('?resource=orders&offset=999999999')
    expect(read).toHaveBeenLastCalledWith({ resource: 'orders', offset: 999999999 })
    await call('?resource=usage-ledger&offset=50')
    expect(read).toHaveBeenLastCalledWith({ resource: 'usage-ledger', offset: 50 })
    await call('?resource=order-detail&orderId=12345678-1234-1234-1234-123456789abc')
    expect(read).toHaveBeenLastCalledWith({ resource: 'order-detail', orderId: '12345678-1234-1234-1234-123456789abc' })
    await call('?resource=store-run&runId=R123456789')
    expect(read).toHaveBeenLastCalledWith({ resource: 'store-run', runId: 'R123456789' })
    await call('?resource=store-drafts&runId=R123456789')
    expect(read).toHaveBeenLastCalledWith({ resource: 'store-drafts', runId: 'R123456789' })
  })
  it.each(['', '?resource=nope', '?resource=account&url=https://evil.test', '?resource=orders&offset=-1', '?resource=orders&offset=1000000000', '?resource=usage&offset=1.5', '?resource=usage&offset=1e2', '?resource=usage&offset=', '?resource=usage-ledger&offset=-1', '?resource=account&offset=0', '?resource=account&resource=account', '?resource=orders&offset=1&offset=2', '?resource=order-detail', '?resource=order-detail&orderId=../../x', '?resource=order-detail&orderId=12345678-1234-1234-1234-123456789ABC', '?resource=store-run', '?resource=store-run&runId=../../x', '?resource=store-run&runId=r123456789', '?resource=store-drafts&runId=R1', '?resource=store-runs&offset=0', '?resource=connector-impact', '?resource=connector-impact&connectionId=../../x', '?resource=knowledge-resource-tree', '?resource=knowledge-resource-tree&connectionId=12345678-1234-1234-1234-123456789abc&extra=1'])('rejects malformed query %s before provider', async query => {
    read.mockClear()
    expect((await call(query)).status).toBe(400)
    expect(read).not.toHaveBeenCalled()
  })
  it('accepts the named website action and the store actions without query or URL', async () => {
    act.mockClear()
    const bodies = [
      { action: 'open-website' },
      { action: 'open-website', section: 'account-activate' },
      { action: 'open-website', section: 'billing-credits' },
      { action: 'open-website', section: 'enterprise-console' },
      { action: 'open-website', section: 'enterprise-members' },
      { action: 'open-website', section: 'enterprise-quota' },
      { action: 'open-website', section: 'enterprise-offboarding' },
      { action: 'open-website', section: 'store-apply' },
      { action: 'billing-account-select', accountId: '12345678-1234-1234-1234-123456789abc', confirmInitial: true },
      { action: 'billing-account-select', accountId: 'acct-personal-01' },
      { action: 'billing-account-dismiss-fallback' },
      { action: 'store-signup', workflow: 'product-storyboard', notify: true },
      { action: 'store-estimate', productRef: 'SYN0000101', days: 90 },
      { action: 'store-quote', productRef: 'SYN0000101', days: 30 },
      { action: 'store-quote', workflow: 'industrial-content-audit', category: '消费电子', imageCount: 4 },
      { action: 'store-start', quoteId: 'AB12CD' },
      { action: 'store-cancel', runId: 'R123456789' },
      { action: 'store-accept', runId: 'R123456789' },
      { action: 'store-appeal', runId: 'R123456789', reason: '样本与报告不一致', item: '结果偏差', units: ['1'] },
      { action: 'store-appeal-supplement', runId: 'R123456789', note: '补充截图', fileIds: ['12345678-1234-1234-1234-123456789abc'], appealNumber: 'A123456789' },
      { action: 'store-retry', runId: 'R123456789' },
      { action: 'store-retry', runId: 'R123456789', lang: 'en' },
      { action: 'store-draft-export', draftId: '12345678-1234-1234-1234-123456789abc', format: 'copy' },
      { action: 'store-upload-file', filename: 'item-1.png', base64Data: 'iVBORw0KGgo=', purpose: 'input' },
      { action: 'store-upload-chunk', transferId: 'up-1001', filename: 'item-1.png', chunkIndex: 0, totalChunks: 2, base64Chunk: 'iVBORw0KGgo=', purpose: 'input' },
      { action: 'store-upload-files', filePaths: ['/tmp/item-1.png'] },
      { action: 'store-parse-review-sample', filename: 'reviews.csv', days: 90, base64Data: 'cmV2aWV3X2lkLHRleHQK' },
      { action: 'store-materialize-deliverables', runId: 'R123456789' },
      { action: 'store-export-audit-xlsx', runId: 'R123456789' },
      {
        action: 'store-apply-review-replacement',
        runId: 'R123456789',
        proposalId: 'u1-1',
        filePath: 'listing.md',
        revisionId: 'rev-112233445566',
        replacementText: '支持日常清洁护理',
        occurrenceRefs: [{ filePath: 'listing.md', revisionId: 'rev-112233445566', startLine: 1, endLine: 1, exactQuote: '100% 医疗级无菌' }],
      },
      { action: 'store-confirm-review-replacement', draftId: 'ed-1234567890abcdef', expectedRevisionId: 'rev-112233445566' },
      { action: 'knowledge-validate-range', baseId: '12345678-1234-1234-1234-123456789abc',
        connectionId: '12345678-1234-1234-1234-123456789abc', rangeMode: 'entire_connection', containerRefs: [] },
      { action: 'knowledge-query-preview', baseId: '12345678-1234-1234-1234-123456789abc', query: '退货' },
      { action: 'operation-retry', operationId: '12345678-1234-1234-1234-123456789abc', stepKey: 'verify_auth' },
      { action: 'operation-reconcile', operationId: '12345678-1234-1234-1234-123456789abc' },
    ]
    for (const body of bodies) expect((await call('', 'POST', body)).status, JSON.stringify(body)).toBe(200)
    expect(act).toHaveBeenCalledTimes(bodies.length)
    for (const body of [
      { action: 'open-website', url: 'https://evil.test' },
      { action: 'open-website', section: 'https://evil.test' },
      {}, [], { action: 'other' },
      { action: 'billing-account-select', accountId: '../evil' },
      { action: 'billing-account-dismiss-fallback', extra: true },
      { action: 'store-signup', workflow: 'UPPERCASE' },
      { action: 'store-estimate', productRef: '', days: 90 },
      { action: 'store-estimate', productRef: 'SYN0000101', days: 60 },
      { action: 'store-quote' },
      { action: 'store-quote', workflow: 'content-review', unknownField: 1 },
      { action: 'store-start', quoteId: 'ab' },
      { action: 'store-cancel', runId: 'r123' },
      { action: 'store-accept', runId: '../x' },
      { action: 'store-appeal', runId: 'R123456789', reason: '' },
      { action: 'store-appeal', runId: 'R123456789', reason: '字'.repeat(1001) },
      { action: 'store-appeal', runId: 'R123456789', reason: '原因', item: '字'.repeat(21) },
      { action: 'store-appeal-supplement', runId: 'R123456789', note: '' },
      { action: 'store-appeal-supplement', runId: 'R123456789', note: 'x', fileIds: ['not-a-uuid'] },
      { action: 'store-appeal-supplement', runId: 'R123456789', note: 'x', fileIds: Array.from({ length: 6 }, () => '12345678-1234-1234-1234-123456789abc') },
      { action: 'store-retry', runId: 'bad' },
      { action: 'store-retry', runId: 'R123456789', lang: 'fr' },
      { action: 'store-draft-export', draftId: '../../x', format: 'copy' },
      { action: 'store-draft-export', draftId: '12345678-1234-1234-1234-123456789abc', format: 'delete' },
      { action: 'store-upload-files', filePaths: [] },
      { action: 'store-upload-files', filePaths: Array.from({ length: 21 }, (_, idx) => `/tmp/p-${String(idx)}.png`) },
      { action: 'store-apply-review-replacement', runId: 'R123456789', proposalId: 'p1', filePath: 'a.md', revisionId: 'rev-1', replacementText: 'x', occurrenceRefs: [] },
      { action: 'knowledge-validate-range', baseId: '12345678-1234-1234-1234-123456789abc',
        connectionId: '12345678-1234-1234-1234-123456789abc', rangeMode: 'scoped_containers', containerRefs: [] },
      { action: 'knowledge-query-preview', baseId: '12345678-1234-1234-1234-123456789abc', query: '' },
      { action: 'knowledge-query-preview', baseId: '12345678-1234-1234-1234-123456789abc', query: 'x', usageProtocol: 'all' },
      { action: 'operation-retry', operationId: '12345678-1234-1234-1234-123456789abc', stepKey: 'delete_everything' },
      { action: 'operation-reconcile', operationId: '../../x' },
    ]) {
      act.mockClear()
      expect((await call('', 'POST', body)).status).toBe(400)
      expect(act).not.toHaveBeenCalled()
    }
    expect((await call('?resource=account', 'POST', { action: 'open-website' })).status).toBe(400)
    expect((await call('', 'DELETE')).status).toBe(405)
  })
  it('fails closed when the main provider is absent', async () => {
    for (const [query, method, body] of [
      ['?resource=account', 'GET', undefined],
      ['', 'POST', { action: 'open-website' }],
      ['', 'POST', { action: 'store-estimate', productRef: 'SYN0000101', days: 90 }],
    ] as const) {
      expect(await (await call(query, method, body, false)).json()).toEqual({ state: 'refused', code: 'cloud-not-configured' })
    }
  })
})
