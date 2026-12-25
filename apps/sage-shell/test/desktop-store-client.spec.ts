import { describe, expect, it, vi } from 'vitest'

import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'

const ACCOUNT = '12345678-1234-1234-1234-123456789abc'
const DRAFT = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const RUN = 'R123456789'

function clientWith(handler: (url: string, init: RequestInit) => Promise<Response>) {
  const requests: { readonly url: string; readonly init: RequestInit }[] = []
  const client = createDesktopStoreClient({
    baseUrl: 'https://store.example.test',
    accessToken: () => 'test-token',
    rootGeneration: () => 1,
    fetchImpl: (url, init) => {
      requests.push({ url, init })
      return handler(url, init)
    },
  })
  return { client, requests }
}

function accountsThen(payload: Response): (url: string) => Promise<Response> {
  return async (url) => url.endsWith('/api/desktop/store/accounts')
    ? Response.json({ user: { id: 'u', display_name: 'U' }, accounts: [{ id: ACCOUNT, name: '店', kind: 'personal', role: 'owner' }] })
    : payload
}

describe('desktop store main transport', () => {
  it('resolves the billing account once and sends it only as a header', async () => {
    const { client, requests } = clientWith(accountsThen(Response.json({
      estimate: { state: 'ok', estimated_reviews: 42, tier: 'low', suggest_90_days: false },
    })))
    const result = await client.act({ action: 'store-estimate', productRef: 'SYN0000101', days: 90 })
    expect(result).toEqual({ state: 'read', data: { state: 'ok', estimated_reviews: 42, tier: 'low', suggest_90_days: false } })
    expect(requests).toHaveLength(2)
    expect(requests[1]?.url).toBe('https://store.example.test/api/desktop/store/sentiment/estimate')
    const headers = requests[1]?.init.headers as Record<string, string>
    expect(headers.authorization).toBe('Bearer test-token')
    expect(headers['x-billing-account']).toBe(ACCOUNT)
    expect(JSON.parse(String(requests[1]?.init.body))).toEqual({ product_ref: 'SYN0000101', review_window_days: 90 })
  })

  it('passes the 403 REVIEW_REQUIRED gate through unchanged', async () => {
    const { client } = clientWith(accountsThen(Response.json({
      error: { code: 'REVIEW_REQUIRED', message: '对外文案还没通过复核，暂不能复制或导出。' },
    }, { status: 403 })))
    const result = await client.act({ action: 'store-draft-export', draftId: DRAFT, format: 'copy' })
    expect(result).toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })
  })

  it('refuses locally when no active billing account exists', async () => {
    const { client, requests } = clientWith(async () => Response.json({ accounts: [] }))
    expect(await client.runs()).toEqual({ state: 'refused', code: 'store-account-unavailable' })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toContain('/api/desktop/store/accounts')
  })

  it('uses the selected activeBillingAccountId for personal or enterprise accounts', async () => {
    const OTHER = '87654321-4321-4321-4321-cba987654321'
    for (const selected of [ACCOUNT, OTHER]) {
      const requests: Array<{ readonly url: string; readonly init: RequestInit }> = []
      const client = createDesktopStoreClient({
        baseUrl: 'https://store.example.test',
        accessToken: () => 'test-token',
        rootGeneration: () => 1,
        billingAccountId: () => selected,
        fetchImpl: async (url, init) => {
          requests.push({ url, init })
          return url.endsWith('/api/desktop/store/accounts')
            ? Response.json({ accounts: [
                { id: ACCOUNT, name: '公司', kind: 'business', role: 'owner', status: 'active' },
                { id: OTHER, name: '我', kind: 'personal', role: 'owner', status: 'active' },
              ] })
            : Response.json({ items: [] })
        },
      })
      expect(await client.runs()).toEqual({ state: 'read', data: [] })
      expect(requests).toHaveLength(1)
      expect((requests[0]?.init.headers as Record<string, string>)['x-billing-account']).toBe(selected)
    }
  })

  it('refuses with store-account-selection-required when multiple active accounts (personal and business) exist and none is selected', async () => {
    const PERSONAL = '87654321-4321-4321-4321-cba987654321'
    const { client, requests } = clientWith(async (url) => url.endsWith('/api/desktop/store/accounts')
      ? Response.json({ accounts: [
        { id: ACCOUNT, name: '公司', kind: 'business', role: 'owner', status: 'active' },
        { id: PERSONAL, name: '我', kind: 'personal', role: 'owner', status: 'active' },
      ] })
      : Response.json({ items: [] }))
    expect(await client.runs()).toEqual({ state: 'refused', code: 'store-account-selection-required' })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toContain('/api/desktop/store/accounts')
  })

  it('refuses with store-account-selection-required when two personal accounts exist and none is selected', async () => {
    const OTHER = '87654321-4321-4321-4321-cba987654321'
    const { client, requests } = clientWith(async (url) => url.endsWith('/api/desktop/store/accounts')
      ? Response.json({ accounts: [
        { id: ACCOUNT, name: '我 A', kind: 'personal', role: 'owner' },
        { id: OTHER, name: '我 B', kind: 'personal', role: 'owner' },
      ] })
      : Response.json({ items: [] }))
    expect(await client.runs()).toEqual({ state: 'refused', code: 'store-account-selection-required' })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toContain('/api/desktop/store/accounts')
  })

  it('allows a single business account or explicit enterprise billingAccountId in X-Billing-Account', async () => {
    const { client, requests } = clientWith(async (url) => url.endsWith('/api/desktop/store/accounts')
      ? Response.json({ accounts: [
        { id: ACCOUNT, name: '公司', kind: 'business', role: 'owner' },
      ] })
      : Response.json({ items: [] }))
    expect(await client.runs()).toEqual({ state: 'read', data: [] })
    expect(requests).toHaveLength(2)
    expect((requests[1]?.init.headers as Record<string, string>)['x-billing-account']).toBe(ACCOUNT)

    const ENT_UUID = '22222222-2222-4222-8222-000000000002'
    const explicitRequests: Array<{ url: string; init: RequestInit }> = []
    const explicitClient = createDesktopStoreClient({
      baseUrl: 'https://store.sagegogo.com',
      accessToken: () => 'test-token',
      billingAccountId: () => ENT_UUID,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        explicitRequests.push({ url, init })
        return Response.json({ items: [] })
      },
    })
    expect(await explicitClient.runs()).toEqual({ state: 'read', data: [] })
    expect(explicitRequests[0]?.url).toBe('https://sagegogo.com/api/desktop/store/runs?offset=0')
    expect((explicitRequests[0]?.init.headers as Record<string, string>)['x-billing-account']).toBe(ENT_UUID)
  })
  it('reads a delivered run with three signed deliverables', async () => {
    const run = {
      run_id: RUN, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
      state: 'delivered', sample_size: 60, sample_tier: 'ok', failure_code: '', charged: 200,
      beta: false, appeal_deadline: '2026-12-15T00:00:00Z', finished_at: '2026-12-12T00:00:00Z',
      deliverables: [
        { kind: 'report', filename: 'report.md', size: 10, content_type: 'text/markdown', url: 'https://store.example.test/report' },
        { kind: 'reviews', filename: 'reviews.csv', size: 11, content_type: 'text/csv', url: 'https://store.example.test/reviews' },
        { kind: 'topics', filename: 'topics.csv', size: 12, content_type: 'text/csv', url: 'https://store.example.test/topics' },
      ],
    }
    const { client } = clientWith(accountsThen(Response.json({ run })))
    const result = await client.run(RUN)
    expect(result.state).toBe('read')
    if (result.state !== 'read') return
    expect(result.data.deliverables.map((item) => item.kind)).toEqual(['report', 'reviews', 'topics'])
    expect(result.data.deliverables[0]?.url).toBe('https://store.example.test/report')
  })

  it('normalizes the Sage-2.0 empty sample_tier to null while a run is in flight', async () => {
    const run = {
      run_id: RUN, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
      state: 'running', sample_size: null, sample_tier: '', failure_code: '', charged: 0,
      beta: false, appeal_deadline: null, finished_at: null, deliverables: [],
    }
    const { client } = clientWith(accountsThen(Response.json({ run })))
    const result = await client.run(RUN)
    expect(result.state).toBe('read')
    if (result.state !== 'read') return
    expect(result.data.sample_tier).toBeNull()
  })

  it('rejects a non-empty unknown sample_tier', async () => {
    const run = {
      run_id: RUN, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
      state: 'running', sample_size: null, sample_tier: 'bogus', failure_code: '', charged: 0,
      beta: false, appeal_deadline: null, finished_at: null, deliverables: [],
    }
    const { client } = clientWith(accountsThen(Response.json({ run })))
    expect(await client.run(RUN)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('reads a mixed run list: in-flight, failed and count-based deliveries do not refuse the page', async () => {
    const base = { workflow_name_zh: '运行', sample_size: null, failure_code: '', charged: 0, beta: false,
      appeal_deadline: null, finished_at: null, deliverables: [] }
    const items = [
      { ...base, run_id: 'R000000001', workflow: 'user-sentiment-analysis', state: 'queued', sample_tier: '' },
      { ...base, run_id: 'R000000002', workflow: 'voc-nps-estimation', state: 'failed', sample_tier: 'insufficient',
        failure_code: 'SAMPLE_INSUFFICIENT', sample_size: 3 },
      { ...base, run_id: 'R000000003', workflow: 'ad-diagnosis', state: 'delivered', sample_tier: '3_items',
        sample_size: 3, charged: 200, finished_at: '2026-12-12T00:00:00Z' },
      { ...base, run_id: 'R000000004', workflow: 'data-collect', state: 'delivered', sample_tier: '12_items',
        sample_size: 12, charged: 12, finished_at: '2026-12-12T00:00:00Z' },
    ]
    const { client } = clientWith(accountsThen(Response.json({ items })))
    const result = await client.runs()
    expect(result.state).toBe('read')
    if (result.state !== 'read') return
    expect(result.data.map((run) => [run.run_id, run.state, run.sample_tier]))
      .toEqual([['R000000001', 'queued', null], ['R000000002', 'failed', 'insufficient'],
        ['R000000003', 'delivered', null], ['R000000004', 'delivered', null]])
  })
  it('rejects a malformed action before any network call', async () => {
    const { client, requests } = clientWith(async () => Response.json({}))
    expect(await client.act({ action: 'store-start', quoteId: 'x' })).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    expect(await client.run('../../x')).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    expect(requests).toHaveLength(0)
  })

  it('keeps a signed-out or closed-root call local', async () => {
    const signedOut = createDesktopStoreClient({
      baseUrl: 'https://store.example.test', accessToken: () => null, rootGeneration: () => 1,
    })
    expect(await signedOut.runs()).toEqual({ state: 'refused', code: 'cloud-signed-out' })
    const closed = createDesktopStoreClient({
      baseUrl: 'https://store.example.test', accessToken: () => 'token', rootGeneration: () => null,
    })
    expect(await closed.runs()).toEqual({ state: 'refused', code: 'cloud-root-closed' })
  })

  it('turns a malformed body into cloud-response-invalid, never a partial run', async () => {
    const { client } = clientWith(accountsThen(Response.json({ run: { run_id: RUN, workflow: 'x', state: 'delivered' } })))
    expect(await client.run(RUN)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('normalizes the Sage-2.0 blocked field: null is affordable, a reason string is blocked', async () => {
    const baseQuote = {
      quote_id: 'AB12CD', workflow: 'user-sentiment-analysis', summary: '预计消耗 200 credits',
      unit_price: 200, max_credits: 200, beta: false,
    }
    const affordable = clientWith(accountsThen(Response.json({ quote: { ...baseQuote, blocked: null } })))
    expect(await affordable.client.act({ action: 'store-quote', productRef: 'amazon-ref', days: 90 }))
      .toEqual({ state: 'read', data: { ...baseQuote, blocked: false } })
    const blocked = clientWith(accountsThen(Response.json({ quote: { ...baseQuote, blocked: 'INSUFFICIENT_CREDITS' } })))
    expect(await blocked.client.act({ action: 'store-quote', productRef: 'amazon-ref', days: 90 }))
      .toEqual({ state: 'read', data: { ...baseQuote, blocked: true, block_reason: 'personal_balance_insufficient' } })
  })

  it('still refuses a quote without the blocked field', async () => {
    const { client } = clientWith(accountsThen(Response.json({
      quote: { quote_id: 'AB12CD', workflow: 'user-sentiment-analysis', summary: 's', unit_price: 200, max_credits: 200, beta: false },
    })))
    expect(await client.act({ action: 'store-quote', productRef: 'amazon-ref', days: 90 }))
      .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('retries nothing: one action is one request after the account read', async () => {
    const network = vi.fn(async () => { throw new Error('offline') })
    const { client } = clientWith(network)
    expect(await client.act({ action: 'store-start', quoteId: 'AB12CD' })).toEqual({ state: 'refused', code: 'cloud-unreachable' })
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('generalizes store-quote strictly to Sage-2.0 allowed keys and supports cancel, accept, and 1000-char appeals', async () => {
    const FILE_1 = '11111111-1111-4111-8111-000000000011'
    const FILE_2 = '11111111-1111-4111-8111-000000000012'
    const seenBodies: Array<{ url: string; body: Record<string, unknown> }> = []
    const client = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => `${Buffer.from('{"alg":"EdDSA"}').toString('base64url')}.${Buffer.from('{"scope":"openid desktop.store"}').toString('base64url')}.sig`,
      billingAccountId: () => ACCOUNT,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        const parsedBody = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        seenBodies.push({ url, body: parsedBody })
        if (url.endsWith('/api/desktop/store/quotes')) {
          return Response.json({
            quote: {
              quote_id: 'Q23456',
              workflow: 'content-review',
              category: '消费电子',
              units: 2,
              unit_price: 20,
              trial_units: 2,
              paid_units: 0,
              list_max: 0,
              max_credits: 0,
              estimated_credits: 0,
              beta: false,
              expires_at: '2026-12-21T04:00:00Z',
              expired: false,
              needs_confirm: false,
              funding: { scope: 'account', available: '500', seat: null, shared: null, cap: null, seatless: false },
              blocked: null,
              summary: '首次免费试用 2 张：本次 0 credit',
            },
          }, { status: 201 })
        }
        if (url.endsWith(`/runs/${RUN}/cancel`)) {
          return Response.json({
            run: {
              run_id: RUN,
              workflow: 'content-review',
              workflow_name_zh: '工业级内容审核',
              state: 'cancelled',
              sample_size: null,
              sample_tier: '',
              failure_code: '',
              units: 10,
              unit_price: 20,
              reserved: 0,
              max_credits: 200,
              charged: 60,
              refunded: 0,
              billable_units: 3,
              free_units: 0,
              progress: { done: 3, total: 10 },
              beta: false,
              appeal_deadline: '2026-12-24T00:00:00Z',
              finished_at: '2026-12-21T03:10:00Z',
              accepted_at: null,
              can_cancel: false,
              can_accept: true,
              can_appeal: true,
              appeal: null,
              deliverables: [],
              unit_rows: [
                { position: 1, state: 'reviewed' },
                { position: 2, state: 'reviewed' },
                { position: 3, state: 'reviewed' },
                { position: 4, state: 'cancelled' },
              ],
            },
          })
        }
        if (url.endsWith(`/runs/${RUN}/accept`)) {
          return Response.json({
            run: {
              run_id: RUN,
              workflow: 'content-review',
              workflow_name_zh: '工业级内容审核',
              state: 'delivered',
              sample_size: null,
              sample_tier: '',
              failure_code: '',
              charged: 60,
              beta: false,
              appeal_deadline: '2026-12-24T00:00:00Z',
              finished_at: '2026-12-21T03:10:00Z',
              accepted_at: '2026-12-21T03:20:00Z',
              can_cancel: false,
              can_accept: false,
              can_appeal: false,
              appeal: null,
              deliverables: [],
            },
          })
        }
        return Response.json({
          run: {
            run_id: RUN,
            workflow: 'content-review',
            workflow_name_zh: '工业级内容审核',
            state: 'delivered',
            sample_size: null,
            sample_tier: '',
            failure_code: '',
            charged: 60,
            beta: false,
            appeal_deadline: '2026-12-24T00:00:00Z',
            finished_at: '2026-12-21T03:10:00Z',
            accepted_at: null,
            can_cancel: false,
            can_accept: false,
            can_appeal: false,
            appeal: {
              number: 'A123456789',
              state: 'open',
              units: ['1', '2'],
              item: '误判违规',
              reason: String(parsedBody.reason ?? ''),
              created_at: '2026-12-21T03:25:00Z',
              decisions: null,
              decision_reason: '',
              decided_at: null,
              refund_credits: 0,
            },
            deliverables: [],
          },
        })
      },
    })

    const quoteRes = await client.act({
      action: 'store-quote',
      workflow: 'industrial-content-audit',
      category: '消费电子',
      fileIds: [FILE_1, FILE_2],
      imageCount: 2,
      estimatedReviews: 80,
    })
    expect(quoteRes.state).toBe('read')
    expect(seenBodies[0]?.body).toEqual({
      workflow: 'content-review',
      category: '消费电子',
      file_ids: [FILE_1, FILE_2],
      lang: 'zh',
    })
    expect(seenBodies[0]?.body).not.toHaveProperty('imageCount')
    expect(seenBodies[0]?.body).not.toHaveProperty('estimatedReviews')

    const cancelRes = await client.act({ action: 'store-cancel', runId: RUN })
    expect(cancelRes).toMatchObject({
      state: 'read',
      data: {
        state: 'cancelled',
        charged: 60,
        released_credits: 140,
        delivered_units: 3,
        unit_rows_summary: { total: 4, delivered: 3, reviewed: 3, cancelled: 1, failed: 0 },
      },
    })

    const acceptRes = await client.act({ action: 'store-accept', runId: RUN })
    expect(acceptRes).toMatchObject({
      state: 'read',
      data: { accepted_at: '2026-12-21T03:20:00Z', can_accept: false, can_appeal: false },
    })

    expect(await client.act({ action: 'store-appeal', runId: RUN, reason: '字'.repeat(1001) }))
      .toEqual({ state: 'refused', code: 'cloud-request-invalid' })

    const appealOk = await client.act({
      action: 'store-appeal',
      runId: RUN,
      reason: '字'.repeat(1000),
      item: '误判违规',
      units: ['1', '2'],
    })
    expect(appealOk).toMatchObject({
      state: 'read',
      data: {
        can_appeal: false,
        appeal_status: 'appealing',
        appeal: { number: 'A123456789', state: 'open', item: '误判违规', units: ['1', '2'] },
      },
    })
  })

  it('uploads PNG/JPEG/WEBP binary files via multipart/form-data and fetches AccessPlan artifacts', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])
    const seen: Array<{ url: string; headers: Record<string, string>; rawText: string }> = []
    const client = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => `${Buffer.from('{"alg":"EdDSA"}').toString('base64url')}.${Buffer.from('{"scope":"openid desktop.store"}').toString('base64url')}.sig`,
      billingAccountId: () => ACCOUNT,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        const headers = (init.headers ?? {}) as Record<string, string>
        const rawText = init.body instanceof Uint8Array ? Buffer.from(init.body).toString('latin1') : String(init.body ?? '')
        seen.push({ url, headers, rawText })
        if (url.endsWith('/api/desktop/store/files')) {
          return Response.json({
            file: {
              id: '22222222-2222-4222-8222-000000000099',
              filename: 'hero.png',
              size: pngBytes.byteLength,
              content_type: 'image/png',
              expires_at: '2026-12-22T00:00:00Z',
            },
          }, { status: 201 })
        }
        return Response.json({
          plan_code: 'AP-20261221-ABCD12',
          artifact_delivery: { mode: 'bundle_json', sha256: 'a'.repeat(64) },
          bundle: { slug: 'voc-sentiment-cluster', kind: 'skill' },
        })
      },
    })

    expect(await client.uploadFiles([])).toEqual({ state: 'refused', code: 'INPUT_INVALID' })
    expect(await client.uploadFile({ filename: 'fake.png', bytes: new Uint8Array([1, 2, 3, 4]) }))
      .toEqual({ state: 'refused', code: 'INPUT_INVALID' })

    const uploaded = await client.uploadFiles([{ filename: 'hero.png', bytes: pngBytes }])
    expect(uploaded).toEqual({
      state: 'read',
      data: {
        files: [{
          id: '22222222-2222-4222-8222-000000000099',
          filename: 'hero.png',
          size: pngBytes.byteLength,
          content_type: 'image/png',
          expires_at: '2026-12-22T00:00:00Z',
        }],
        fileIds: ['22222222-2222-4222-8222-000000000099'],
      },
    })
    expect(seen[0]?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/u)
    expect(seen[0]?.headers['x-billing-account']).toBe(ACCOUNT)
    expect(seen[0]?.rawText).toContain('name="purpose"\r\n\r\ninput')
    expect(seen[0]?.rawText).toContain('name="file"; filename="hero.png"')

    const artifact = await client.getAccessPlanArtifact('AP-20261221-ABCD12', 'voc-sentiment-cluster')
    expect(artifact).toEqual({
      state: 'read',
      data: {
        plan_code: 'AP-20261221-ABCD12',
        artifact_delivery: { mode: 'bundle_json', sha256: 'a'.repeat(64) },
        bundle: { slug: 'voc-sentiment-cluster', kind: 'skill' },
      },
    })
    expect(seen[1]?.url).toBe('https://sagegogo.com/api/desktop/store/access-plans/AP-20261221-ABCD12/artifacts/voc-sentiment-cluster')
  })

  it('supports store-appeal-supplement, store-retry (201 quote), and unauthenticated publicCatalog', async () => {
    const seen: Array<{ url: string; headers: Record<string, string>; body: unknown }> = []
    const fileUuid = '22222222-2222-4222-8222-000000000077'
    const client = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-1',
      billingAccountId: () => ACCOUNT,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        const headers = (init.headers ?? {}) as Record<string, string>
        seen.push({ url, headers, body: init.body ? JSON.parse(String(init.body)) : undefined })
        if (url.endsWith('/materials')) {
          return Response.json({
            run: {
              run_id: RUN, workflow: 'content-review', workflow_name_zh: '内容审核', state: 'delivered',
              sample_size: null, sample_tier: null, failure_code: '', charged: 10, beta: false,
              appeal_deadline: null, finished_at: null, deliverables: [],
            },
          })
        }
        if (url.endsWith('/retry')) {
          return Response.json({
            quote: { quote_id: 'RTY123', workflow: 'content-review', summary: '重试报价', unit_price: 10, max_credits: 20, beta: false, blocked: false },
          }, { status: 201 })
        }
        return Response.json({
          items: [{
            slug: 'storyboard', canonical_slug: 'storyboard', asset_kind: 'workflow',
            name_zh: '分镜视频', name_en: 'Storyboard', declared_supply_state: 'preparing', executor_wired: false,
            pricing: { unit_price_credits: 300, unit_label: '每套', price_placeholder: true, display_text: '300 credits / 套（占位价）', trial_available: false },
          }],
        })
      },
    })

    const sup = await client.act({ action: 'store-appeal-supplement', runId: RUN, note: '补充截图说明', fileIds: [fileUuid] })
    expect(sup.state).toBe('read')
    expect(seen[0]?.url).toBe(`https://sagegogo.com/api/desktop/store/runs/${RUN}/materials`)
    expect(seen[0]?.body).toEqual({ note: '补充截图说明', file_ids: [fileUuid] })

    const retried = await client.act({ action: 'store-retry', runId: RUN, lang: 'zh' })
    expect(retried).toMatchObject({ state: 'read', data: { quote_id: 'RTY123', unit_price: 10, max_credits: 20 } })
    expect(seen[1]?.url).toBe(`https://sagegogo.com/api/desktop/store/runs/${RUN}/retry`)

    const pub = await client.publicCatalog()
    expect(pub).toMatchObject({
      state: 'read',
      data: {
        authenticated: false,
        items: [{ slug: 'storyboard', uiSlug: 'product-storyboard', status: 'preparing', unit_price: 300, display_text: '300 credits / 套（占位价）', price_placeholder: true }],
      },
    })
    expect(seen[2]?.url).toBe('https://sagegogo.com/api/store/v1/catalog?asset_type=workflow')
    expect(seen[2]?.headers.authorization).toBeUndefined()
    expect(seen[2]?.headers['x-billing-account']).toBeUndefined()
  })
})
