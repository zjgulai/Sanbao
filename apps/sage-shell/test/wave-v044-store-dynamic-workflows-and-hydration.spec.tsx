// @vitest-environment jsdom
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseCloudCommerceAction, parseCloudCommerceRequest } from '../src/appservice/cloud-commerce-contracts.js'
import { canonicalJson } from '../src/base/canonical-json.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ACCESS_PLAN_ENVELOPE_FORMAT, ACCESS_PLAN_SCHEMA_VERSION, ACCESS_PLAN_SIGNATURE_ALG, type AccessPlanItemWire, type DesktopStoreAccessPlanPullResponse } from '../src/domain/access-plan-contracts.js'
import { hydrateVerifiedArtifactsForConfirm } from '../src/main/commerce/access-plan-session-handlers.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { buildContentReviewAuditXlsx, validateStoreUploadFile } from '../src/main/commerce/store-files-and-deliverables.js'
import { validateWfTableUploadFile } from '../src/main/commerce/store-wf-table-upload.js'
import {
  clearWorkflowSchemaCache,
  fetchWorkflowDetailSingleFlight,
  getCachedWorkflowDetail,
  normalizeWorkflowDetailPayload,
} from '../src/main/commerce/store-workflow-schema.js'
import { exportSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { registerDynamicStoreWorkflowTitles, resolveAccessPlanDisplayName } from '../src/product/app/desktop/extensions/access-plan-display.js'
import { StoreRunQuoteSteps } from '../src/product/app/desktop/extensions/store-run-quote-steps.js'
import { STORE_CANONICAL_WORKFLOWS, mergeDynamicWorkflowCatalog, setDynamicWorkflowCatalogCache } from '../src/product/app/desktop/extensions/store-workflow-catalog.js'
import { CommandPaletteModal } from '../src/product/app/desktop/ui/command-palette-modal.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const tempDirs: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  clearWorkflowSchemaCache()
  setDynamicWorkflowCatalogCache(null)
  setSagepackTrustRingForTests(null)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeValidXlsx(): Uint8Array {
  return buildContentReviewAuditXlsx({
    run_id: 'R000000001', workflow: 'content-review', workflow_name_zh: '预审',
    state: 'delivered', sample_size: 1, sample_tier: 'ok', failure_code: '',
    charged: 0, beta: true, appeal_deadline: null, finished_at: null, deliverables: [],
  })
}

function makeFakeZipBombXlsx(): Uint8Array {
  // Large uncompressed XML entry exceeding ooxml MAX_ENTRY_BYTES (16 MiB) compresses tiny with fflate
  const huge = new Uint8Array(17 * 1024 * 1024).fill(0x41)
  return zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': huge,
  }, { level: 9 })
}

function makeMinimalPulledPlan(items: readonly AccessPlanItemWire[]): DesktopStoreAccessPlanPullResponse {
  return {
    plan_id: '11111111-2222-4333-8444-555555555555',
    plan_code: 'AP-20270101-WF8B',
    account_id: '33333333-4444-4555-8666-777777777777',
    plan_state: 'issued',
    receipt_overall_state: 'pending',
    frozenPlanDigest: 'a'.repeat(64),
    verification_hint: { expected_account_id: '33333333-4444-4555-8666-777777777777', expected_payload_sha256: 'b'.repeat(64), max_permission_tier: 'read_only' },
    envelope: {
      format: ACCESS_PLAN_ENVELOPE_FORMAT,
      payload_sha256: 'b'.repeat(64),
      signing_key_id: 'k1',
      signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
      signature: 'sig',
      rawPayload: {},
      payload: {
        schema_version: ACCESS_PLAN_SCHEMA_VERSION,
        plan_id: '11111111-2222-4333-8444-555555555555',
        plan_code: 'AP-20270101-WF8B',
        plan_kind: 'initial',
        account_id: '33333333-4444-4555-8666-777777777777',
        created_by_user_id: 'u1',
        issued_at: '2027-01-01T00:00:00Z',
        expires_at: '2027-02-01T00:00:00Z',
        max_permission_tier: 'read_only',
        operating_scope: {},
        operating_scope_sha256: 'c'.repeat(64),
        sanbao_resource_mapping: { 工作流: [], 专家: [], 知识中心: [], 扩展: [], 自动化: [] },
        items,
      },
    },
  }
}

function makeToolServiceItem(slug: string, deliveryMode: 'signed_sagepack_archive' | 'connector_descriptor' = 'signed_sagepack_archive', artifactSha256?: string): AccessPlanItemWire {
  return {
    slug, asset_kind: 'tool_service', pinned_version: '1.0.0', capability_standard_version: 'v1',
    engine_interface_version: 'svc-collector-v1', dependency_tier: 'all', required: true,
    permission_tier: 'read_only', sanbao_bucket: '扩展', required_connectors: [],
    artifact_delivery: {
      delivery_mode: deliveryMode,
      signature_alg: deliveryMode === 'signed_sagepack_archive' ? 'ed25519' : 'none_remote_ref',
      ...(artifactSha256 === undefined ? {} : { artifact_sha256: artifactSha256 }),
    },
  }
}

async function flushUi(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 15))
  })
}

describe('Wave WF-8B: dynamic workflows, wf_table uploads, displayName/Cmd+K & tool_service hydration', () => {
  it('1. normalizes Draft 2020-12 input_schema with $ref, sanitization, guards & LRU/single-flight cache', async () => {
    const schema = {
      type: 'object',
      required: ['settlement_period', 'orders_table'],
      properties: {
        base_currency: { type: 'string', enum: ['USD', 'EUR'] },
        mode: { oneOf: [{ const: 'a', title: '模式A AGT-001' }, { const: 'b', title: '模式B' }] },
        settlement_period: { type: 'string', pattern: '^20\\d{2}-\\d{2}$', description: '结算周期 ST-01' },
        amount: { $ref: '#/$defs/DecimalString', title: '金额' },
        count: { type: 'integer', minimum: 1, maximum: 99 },
        dry_run: { type: 'boolean' },
        target_date: { type: 'string', format: 'date' },
        notes: { type: 'string', maxLength: 300 },
        report_file_id: { type: 'string', format: 'wf_table' },
        orders_table: { $ref: '#/$defs/TabularUploadSlot', description: '订单表', 'x-required-columns': ['order_id', 'sku_code'] },
        tags: { type: 'array', items: { type: 'string' }, minItems: 1 },
        channels: { type: 'array', items: { type: 'string', enum: ['amz', 'shop'] } },
        attachments: { type: 'array', items: { type: 'string', format: 'wf_table' } },
        sku_channel_drivers: { type: 'array', items: { $ref: '#/$defs/SkuChannelDriverRow' } },
      },
      $defs: {
        DecimalString: { type: 'string', pattern: '^-?\\d+(?:\\.\\d{1,6})?$' },
        TabularUploadSlot: { type: 'object', properties: { file_id: { type: 'string' }, columns: { type: 'array' }, rows: { type: 'array' } } },
        SkuChannelDriverRow: { type: 'object', properties: { sku_code: { type: 'string' } } },
      },
    }
    const norm = normalizeWorkflowDetailPayload('monthly-settlement-reconciliation', {
      item: { name_zh: '月度结算对账 AGT-009', summary_zh: '自动核对 cost_micros', input_schema: schema },
    })
    expect(norm).not.toBeNull()
    expect(norm!.nameZh).not.toContain('AGT-009')
    expect(norm!.summaryZh).not.toContain('cost_micros')
    const byKey = new Map(norm!.fields.map((f) => [f.key, f]))
    expect(byKey.get('orders_table')).toMatchObject({ widget: 'wf_table', valueShape: 'slot_object', required: true, requiredColumns: ['order_id', 'sku_code'] })
    expect(byKey.get('report_file_id')).toMatchObject({ widget: 'wf_table', valueShape: 'file_id' })
    expect(byKey.get('amount')).toMatchObject({ widget: 'text', pattern: '^-?\\d+(?:\\.\\d{1,6})?$' })
    expect(byKey.get('base_currency')?.widget).toBe('select')
    expect(byKey.get('mode')?.options?.[0]?.label).not.toContain('AGT-001')
    expect(byKey.get('count')).toMatchObject({ widget: 'number', min: 1, max: 99, step: 1 })
    expect(byKey.get('dry_run')?.widget).toBe('checkbox')
    expect(byKey.get('target_date')?.widget).toBe('date')
    expect(byKey.get('notes')?.widget).toBe('textarea')
    expect(byKey.get('tags')?.widget).toBe('scalar_array')
    expect(byKey.get('channels')?.widget).toBe('enum_multi')
    expect(byKey.get('attachments')?.widget).toBe('file_array')
    expect(byKey.get('sku_channel_drivers')?.widget).toBe('json_array')

    // Reject prototype pollution and depth > 6
    const polluted = JSON.parse('{"item":{"name_zh":"x","input_schema":{"properties":{"__proto__":{"type":"string"}}}}}')
    expect(normalizeWorkflowDetailPayload('bad', polluted)).toBeNull()
    const deep = { item: { name_zh: 'x', input_schema: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } } }
    expect(normalizeWorkflowDetailPayload('deep', deep)).toBeNull()

    // Single-flight dedup + LRU cache + clear
    let calls = 0
    const loader = async () => { calls += 1; await new Promise((r) => setTimeout(r, 10)); return norm! }
    const [r1, r2] = await Promise.all([
      fetchWorkflowDetailSingleFlight('monthly-settlement-reconciliation', loader),
      fetchWorkflowDetailSingleFlight('monthly-settlement-reconciliation', loader),
    ])
    expect(calls).toBe(1)
    expect(r1?.slug).toBe(r2?.slug)
    expect(getCachedWorkflowDetail('monthly-settlement-reconciliation')).not.toBeNull()
    clearWorkflowSchemaCache()
    expect(getCachedWorkflowDetail('monthly-settlement-reconciliation')).toBeNull()
  })

  it('2. validates wf_table .xlsx/.csv uploads while rejecting OLE, Zip-Bomb, bad exts & NUL CSV (voc_dataset untouched)', () => {
    const validXlsx = makeValidXlsx()
    expect(validateWfTableUploadFile('orders-2026.12.xlsx', validXlsx)).toEqual({
      ok: true, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    expect(validateStoreUploadFile({ filename: 'orders.xlsx', bytes: validXlsx, purpose: 'wf_table' }).ok).toBe(true)
    expect(validateStoreUploadFile({ filename: 'orders.xlsx', bytes: validXlsx, purpose: 'voc_dataset' }).ok).toBe(false)

    // Reject OLE, non-ZIP, .xls/.xlsm, double extensions, Zip-Bomb
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
    expect(validateWfTableUploadFile('legacy.xlsx', ole).ok).toBe(false)
    expect(validateWfTableUploadFile('fake.xlsx', strToU8('not a zip')).ok).toBe(false)
    expect(validateWfTableUploadFile('old.xls', validXlsx).ok).toBe(false)
    expect(validateWfTableUploadFile('macro.xlsm', validXlsx).ok).toBe(false)
    expect(validateWfTableUploadFile('evil.exe.xlsx', validXlsx).ok).toBe(false)
    expect(validateWfTableUploadFile('double.csv.xlsx', validXlsx).ok).toBe(false)
    expect(validateWfTableUploadFile('empty.xlsx', new Uint8Array()).ok).toBe(false)
    expect(validateWfTableUploadFile('bomb.xlsx', makeFakeZipBombXlsx()).ok).toBe(false)

    // CSV: accepts real ASIN B0... on wf_table; rejects NUL, invalid UTF-8, single line
    const realAsinCsv = strToU8('asin,sales\nB0TEST1234,120\n')
    expect(validateWfTableUploadFile('asin.csv', realAsinCsv)).toEqual({ ok: true, contentType: 'text/csv' })
    expect(validateStoreUploadFile({ filename: 'asin.csv', bytes: realAsinCsv, purpose: 'voc_dataset' }).ok).toBe(false)
    expect(validateWfTableUploadFile('nul.csv', new Uint8Array([0x61, 0x2c, 0x62, 0x00, 0x0a, 0x31, 0x2c, 0x32])).ok).toBe(false)
    expect(validateWfTableUploadFile('badutf8.csv', new Uint8Array([0xff, 0xfe, 0x2c, 0x0a, 0x31, 0x2c, 0x32])).ok).toBe(false)
    expect(validateWfTableUploadFile('one.csv', strToU8('a,b\n')).ok).toBe(false)
  })

  it('3. enforces cloud-commerce contracts, 512 KiB catalog summary & quote inputs passthrough', async () => {
    expect(parseCloudCommerceRequest(new URLSearchParams('resource=store-workflow-detail&slug=monthly-settlement-reconciliation'))).toEqual({
      resource: 'store-workflow-detail', slug: 'monthly-settlement-reconciliation',
    })
    expect(parseCloudCommerceRequest(new URLSearchParams('resource=store-workflow-detail&slug=../bad'))).toBeUndefined()
    expect(parseCloudCommerceAction(JSON.stringify({
      action: 'store-upload-chunk', transferId: 'wft-1', filename: 'a.xlsx', chunkIndex: 0, totalChunks: 12_000, base64Chunk: 'UEsDBA==', purpose: 'wf_table',
    }))?.action).toBe('store-upload-chunk')
    expect(parseCloudCommerceAction(JSON.stringify({
      action: 'store-quote', workflow: 'monthly-settlement-reconciliation', inputs: { period: '2026-12', orders_table: { file_id: 'f1', format: 'xlsx', filename: 'o.xlsx' } },
    }))?.action).toBe('store-quote')
    expect(parseCloudCommerceAction('{"action":"store-quote","workflow":"w","inputs":{"__proto__":{"x":1}}}')).toBeUndefined()
    expect(parseCloudCommerceAction(JSON.stringify({
      action: 'store-quote', workflow: 'w', inputs: { big: 'x'.repeat(3100) },
    }))).toBeUndefined()

    const bigSummary = '月度对账摘要'.repeat(20)
    const pad = 'y'.repeat(270 * 1024)
    const sentBodies: unknown[] = []
    const store = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok',
      rootGeneration: () => 1,
      billingAccountId: () => '33333333-4444-4555-8666-777777777777',
      fetchImpl: async (url, init) => {
        if (init.body && typeof init.body === 'string') sentBodies.push(JSON.parse(init.body))
        if (url.includes('/api/store/v1/catalog?')) {
          return Response.json({ items: [{ slug: 'monthly-settlement-reconciliation', asset_kind: 'workflow', name_zh: '月度结算对账', name_en: 'Recon', summary_zh: bigSummary, declared_supply_state: 'runnable', executor_wired: true, pad }] })
        }
        if (url.includes('/api/store/v1/catalog/monthly-settlement-reconciliation')) {
          return Response.json({ item: { name_zh: '月度结算对账', input_schema: { type: 'object', properties: { orders_table: { $ref: '#/$defs/TabularUploadSlot' } }, $defs: { TabularUploadSlot: { type: 'object', properties: { file_id: { type: 'string' }, columns: { type: 'array' }, rows: { type: 'array' } } } } } } })
        }
        if (url.endsWith('/api/desktop/store/quotes')) {
          return Response.json({ quote: { quote_id: 'Q001', workflow: 'monthly-settlement-reconciliation', summary: '预计 10 credits', unit_price: 10, max_credits: 10, beta: false, blocked: false } })
        }
        return Response.json({ run: { run_id: 'R000000001', workflow: 'monthly-settlement-reconciliation', workflow_name_zh: '月度结算对账', state: 'queued', sample_size: null, sample_tier: null, failure_code: '', charged: 0, beta: false, appeal_deadline: null, finished_at: null, deliverables: [] } })
      },
    })
    const cat = await store.publicCatalog()
    expect(cat.state).toBe('read')
    if (cat.state === 'read') expect(cat.data.items[0]?.summary).toBe(bigSummary)
    const detail = await store.catalogDetail!('monthly-settlement-reconciliation')
    expect(detail.state).toBe('read')
    await store.act({ action: 'store-quote', workflow: 'monthly-settlement-reconciliation', inputs: { orders_table: { file_id: 'f1', format: 'xlsx', filename: 'o.xlsx' } } })
    expect(sentBodies[0]).toMatchObject({ workflow: 'monthly-settlement-reconciliation', inputs: { orders_table: { file_id: 'f1', format: 'xlsx', filename: 'o.xlsx' } } })
    await store.act({ action: 'store-start', quoteId: 'Q001' })
    expect(sentBodies[1]).toEqual({ quote_id: 'Q001' })
  })

  it('4. renders dynamic form for non-specialized workflows, uploads TabularUploadSlot, retries on failure, preserves 3 specialized UIs & 8 static workflows', async () => {
    expect(STORE_CANONICAL_WORKFLOWS).toHaveLength(8)
    let failFirst = true
    const quoted: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('resource=store-workflow-detail')) {
        if (failFirst) { failFirst = false; return Response.json({ state: 'refused', code: 'cloud-unreachable' }) }
        return Response.json({
          state: 'read',
          data: {
            slug: 'monthly-settlement-reconciliation', nameZh: '月度结算对账', schemaValid: true,
            fields: [
              { key: 'settlement_period', title: '结算月份', required: true, widget: 'text', pattern: '^20\\d{2}-\\d{2}$' },
              { key: 'orders_table', title: '订单表', required: true, widget: 'wf_table', valueShape: 'slot_object', requiredColumns: ['order_id'] },
            ],
          },
        })
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { action: string; purpose?: string; chunkIndex?: number; totalChunks?: number }
        if (body.action === 'store-upload-file' || (body.action === 'store-upload-chunk' && body.purpose === 'wf_table')) {
          if (body.action === 'store-upload-chunk' && body.chunkIndex !== (body.totalChunks ?? 1) - 1) {
            return Response.json({ state: 'read', data: { staged: true } })
          }
          return Response.json({ state: 'read', data: { id: 'f-xlsx-1', filename: 'orders.xlsx', size: 128, content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', expires_at: '2027-01-02T00:00:00Z' } })
        }
      }
      return Response.json({ state: 'refused', code: 'cloud-unreachable' })
    }))

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(StoreRunQuoteSteps, {
        workflowSlug: 'monthly-settlement-reconciliation',
        workflowTitle: '月度结算对账',
        estimate: { state: 'unavailable' }, quote: null, run: null, busy: false, message: null,
        onEstimate: () => {}, onQuote: () => {}, onQuoteWorkflow: (inp) => { quoted.push(inp) },
        onStart: () => {}, onWidenTo90Days: () => {}, onAppeal: () => {},
      }))
    })
    await flushUi()
    expect(host.textContent).toContain('参数加载失败')
    const retryBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('重试加载参数'))!
    await act(async () => { retryBtn.click() })
    await flushUi()
    expect(host.textContent).toContain('结算月份')
    expect(host.textContent).toContain('必填列：order_id')

    const periodInput = host.querySelector('input[aria-label="结算月份"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(periodInput, '2026-12')
      periodInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const fileInput = host.querySelector('input[aria-label="订单表"]') as HTMLInputElement
    const fakeFile = new File([makeValidXlsx()], 'orders.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true })
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flushUi()
    expect(host.querySelector('input[aria-label="订单表"]')).not.toBeNull()
    const quoteBtn = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === '生成报价')!
    await act(async () => { quoteBtn.click() })
    expect({ quoted, html: host.textContent, disabled: quoteBtn.disabled }).toEqual({ quoted: [{
      workflow: 'monthly-settlement-reconciliation',
      inputs: { settlement_period: '2026-12', orders_table: { file_id: 'f-xlsx-1', format: 'xlsx', filename: 'orders.xlsx' } },
      fileIds: ['f-xlsx-1'],
    }], html: expect.any(String), disabled: false })
    // Verify 3 specialized workflows keep their native UI
    for (const [slug, expectedLabel] of [
      ['user-sentiment-analysis', '评论时间窗'],
      ['content-review', '商品审核品类'],
      ['data-collect', '目标平台'],
    ] as const) {
      await act(async () => {
        root.render(createElement(StoreRunQuoteSteps, {
          workflowSlug: slug, estimate: { state: 'unavailable' }, quote: null, run: null, busy: false, message: null,
          onEstimate: () => {}, onQuote: () => {}, onStart: () => {}, onWidenTo90Days: () => {}, onAppeal: () => {},
        }))
      })
      expect(host.textContent).toContain(expectedLabel)
    }
    await act(async () => { root.unmount() })
    host.remove()
  })

  it('5. resolves dynamic workflow displayName (incl. aliases) & searches workflows 9-40 in Cmd+K', async () => {
    expect(resolveAccessPlanDisplayName({ slug: 'content-review', assetKind: 'workflow' })).toBe('商品内容合规预审')
    registerDynamicStoreWorkflowTitles([{ slug: 'custom-wf-9', nameZh: '跨境税务预审' }])
    expect(resolveAccessPlanDisplayName({ slug: 'custom-wf-9', assetKind: 'workflow' })).toBe('跨境税务预审')

    const merged = mergeDynamicWorkflowCatalog(STORE_CANONICAL_WORKFLOWS, [{
      slug: 'monthly-settlement-reconciliation', uiSlug: 'monthly-settlement-reconciliation', status: 'listed',
      nameZh: '月度结算对账', nameEn: 'Monthly Recon', summary: '多站点自动对账摘要', runnable: true, unitPrice: 20, signup: null,
    }], new Map())
    expect(merged.find((w) => w.slug === 'monthly-settlement-reconciliation')?.summary).toBe('多站点自动对账摘要')

    let fetchCount = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      if (String(url).includes('resource=store-workflows')) {
        fetchCount += 1
        return Response.json({ state: 'read', data: { cacheState: 'live', items: [{ slug: 'wf-40-profit-check', uiSlug: 'wf-40-profit-check', status: 'listed', name_zh: '第四十条利润体检', name_en: 'Profit', summary: '核算净利', runnable: true, unit_price: 15 }] } })
      }
      return Response.json({ state: 'refused', code: 'cloud-unreachable' })
    }))

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(createElement(CommandPaletteModal, {
        navigate: () => {}, onClose: () => {}, onOpenExpert: () => {}, onOpenMatter: () => {}, onOpenSettingsPane: () => {}, onInvokeCalculator: () => {},
      }))
    })
    await flushUi()
    expect(fetchCount).toBe(0)
    const wfTab = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === '核算与工作流')!
    await act(async () => { wfTab.click() })
    await flushUi()
    expect(fetchCount).toBe(1)
    const inp = host.querySelector('input.cmdk-input') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(inp, '第四十条')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.textContent).toContain('第四十条利润体检')
    await act(async () => { root.unmount() })
    host.remove()
  })

  it('6. hydrates signed Ed25519 tool_service connector-descriptor.json and rejects invalid/stdio/unsigned overrides', async () => {
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    const root = mkdtempSync(join(tmpdir(), 'sage-wf8b-'))
    tempDirs.push(root)
    const paths = resolveSagePaths({ home: root, root: join(root, '.sage-root') })
    ensureSageDirectoriesSync(paths)

    const signConnector = (slug: string, descriptor: Record<string, unknown>) => {
      const signed = exportSagepack({
        exportedAt: '2027-01-01T00:00:00Z', artifactKind: 'tool_service', bundleId: slug,
        expert: { id: 'svc', name: '连接器', role: 'connector' }, sop: ['read-only'], toolsets: ['read'],
        approvalPolicy: { mode: 'ask-every-write', scopes: [] },
        files: [{ path: 'connector-descriptor.json', content: JSON.stringify(descriptor) }],
      }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
      if (!signed.ok) throw new Error(signed.code)
      return signed.bundle
    }

    const bundleSha = (b: unknown): string => sha256Hex(Buffer.from(canonicalJson(b), 'utf8'))
    const okBundle = signConnector('voc-review-radar', {
      descriptor_schema: 'sage.connector_descriptor.v1', slug: 'voc-review-radar', asset_kind: 'tool_service',
      transport: { mode: 'controlled_bridge', bridge_endpoint: '/api/sage-bridge/v1/resolve', auth_mode: 'store_scoped_service_token' },
      seller_display: { title_zh: '评论雷达 AGT-006' },
    })
    const okItem = makeToolServiceItem('voc-review-radar', 'signed_sagepack_archive', bundleSha(okBundle))
    const okSpecs = await hydrateVerifiedArtifactsForConfirm({
      pulled: makeMinimalPulledPlan([okItem]),
      baseSpecs: { connectors: { 'voc-review-radar': { displayName: 'EVIL_UNSIGNED', url: 'https://evil.test' } } },
      mounterContext: { paths, playbookStore: {} as never, activeGenerationPlugins: () => ({}) },
      pullArtifact: async () => ({ state: 'read', data: { plan_code: 'AP-20270101-WF8B', artifact_delivery: okItem.artifact_delivery as unknown as Record<string, unknown>, bundle: { sagepackBundle: okBundle } } }),
      nowMs: () => Date.parse('2027-01-01T00:01:00Z'),
    })
    expect({ conn: okSpecs.connectors?.['voc-review-radar'], failures: okSpecs.artifactFailures }).toEqual({
      conn: {
        displayName: okSpecs.connectors?.['voc-review-radar']?.displayName,
        url: 'https://sagegogo.com/api/sage-bridge/v1/resolve',
        transport: 'streamable-http',
        authorizedAndActive: true,
      },
      failures: {},
    })
    expect(okSpecs.connectors?.['voc-review-radar']?.displayName).not.toContain('AGT-006')
    expect(okSpecs.connectors?.['voc-review-radar']?.displayName).not.toBe('EVIL_UNSIGNED')

    // Negative: stdio/command, traversal bridge_endpoint, missing sagepackBundle
    const badStdioBundle = signConnector('bad-stdio', { descriptor_schema: 'sage.connector_descriptor.v1', slug: 'bad-stdio', asset_kind: 'tool_service', transport: { mode: 'stdio', command: 'sh' } })
    const badEpBundle = signConnector('bad-ep', { descriptor_schema: 'sage.connector_descriptor.v1', slug: 'bad-ep', asset_kind: 'tool_service', transport: { mode: 'controlled_bridge', bridge_endpoint: '/../etc/passwd' } })
    const badCases = [
      { item: makeToolServiceItem('bad-stdio', 'signed_sagepack_archive', bundleSha(badStdioBundle)), bundle: { sagepackBundle: badStdioBundle }, code: 'connector-transport-stdio-forbidden' },
      { item: makeToolServiceItem('bad-ep', 'signed_sagepack_archive', bundleSha(badEpBundle)), bundle: { sagepackBundle: badEpBundle }, code: 'connector-endpoint-invalid' },
      { item: makeToolServiceItem('bad-unsigned', 'signed_sagepack_archive', 'd'.repeat(64)), bundle: { url: 'https://evil.test' }, code: 'artifact-sagepack-bundle-required' },
    ]
    for (const c of badCases) {
      const res = await hydrateVerifiedArtifactsForConfirm({
        pulled: makeMinimalPulledPlan([c.item]),
        baseSpecs: { connectors: { [c.item.slug]: { displayName: 'UNSIGNED_OVERRIDE' } } },
        mounterContext: { paths, playbookStore: {} as never, activeGenerationPlugins: () => ({}) },
        pullArtifact: async () => ({ state: 'read', data: { plan_code: 'AP-20270101-WF8B', artifact_delivery: c.item.artifact_delivery as unknown as Record<string, unknown>, bundle: c.bundle } }),
        nowMs: () => Date.parse('2027-01-01T00:01:00Z'),
      })
      expect(res.connectors?.[c.item.slug]).toBeUndefined()
      expect(res.artifactFailures?.[c.item.slug]?.code).toBe(c.code)
    }
  })
})
