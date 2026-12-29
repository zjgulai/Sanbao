import { createHash, createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/files/excel-diff-window.js', () => ({
  createExcelDiffWindow: () => ({ open: () => true, current: () => null, close: () => undefined }),
}))

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import type { FileCandidateStatus } from '../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { canonicalJson } from '../src/base/canonical-json.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { ACCESS_PLAN_ENVELOPE_FORMAT, ACCESS_PLAN_SCHEMA_VERSION, ACCESS_PLAN_SIGNATURE_ALG, type AccessPlanItemWire, type StoreAccessPlanConfirmRead, type StoreAccessPlanPreviewRead } from '../src/domain/access-plan-contracts.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { loadOnDemandSkillBody } from '../src/main/commerce/expert-sop-skill-loader.js'
import { createMainAccessPlanSessionHandlers } from '../src/main/commerce/main-access-plan-wiring.js'
import { SYNTHETIC_BENCHMARK_URL, computeDocumentRevisionId } from '../src/main/commerce/store-files-and-deliverables.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { createExcelDiffWiring } from '../src/main/files/excel-diff-wiring.js'
import { readXlsxWorkbook } from '../src/main/files/ooxml.js'
import { readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { exportSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { createExcelDiffReviewRunner } from '../src/main/local-system-runners.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, readActiveProfilePointer, resolveSagePaths } from '../src/profile/paths.js'
import type { DesktopMatterLinks, DesktopMatterList, DesktopWorkspaceEntry } from '../src/product/app/desktop/client/client.js'
import { confirmDesktopExcelDiff, listDesktopExcelWritebackSnapshots, openDesktopExcelDiff } from '../src/product/app/desktop/composer/excel-diff.js'
import { listDesktopFileCandidates } from '../src/product/app/desktop/composer/files.js'
import { applyStoreReviewReplacement, confirmStoreReviewReplacement, estimateStoreSentiment, exportStoreDraft, quoteStoreWorkflow, readStoreDrafts, startStoreRun, uploadAndQuoteContentReview } from '../src/product/app/desktop/extensions/store-run-client.js'
import { DRAFT_LOCKED_TOOLTIP, chargeText, copyUnlocked, sampleNotice } from '../src/product/app/desktop/extensions/store-run-contract.js'
import { StoreContentReviewAuditCard } from '../src/product/app/desktop/extensions/store-run-lifecycle-cards.js'
import { StoreRunPanel } from '../src/product/app/desktop/extensions/store-run-panel.js'
import { DeliverablesAssetLibrarySection } from '../src/product/app/desktop/session/deliverables-asset-library.js'
import { StoreDeliverablesSection } from '../src/product/app/desktop/session/store-deliverables-section.js'
import { WorkspaceDetailView } from '../src/product/app/desktop/workspace/workspace-detail-view.js'
import { WorkspaceFilesTab } from '../src/product/app/desktop/workspace/workspace-files-tab.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const REAL_FETCH = globalThis.fetch.bind(globalThis)
const ACCOUNT_ID = '44444444-5555-4666-8777-888888888888'
const DRAFT_ID = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'
const RUN_INSUFFICIENT_ID = 'R400000101'
const RUN_DELIVERED_ID = 'R400000102'
const RUN_AUDIT_ID = 'R400000201'
const PLAN_ID = '99999999-aaaa-4bbb-8ccc-dddddddddddd'
const PLAN_CODE = 'AP-20261221-F4E2E'
const SERVER_AP_HMAC_KEY = 'sage20-wave-f4-e2e-ap-hmac'

/** Exact allowed payload keys from Sage-2.0 `backend/store_web.py:128-134`. */
const SAGE20_QUOTE_ALLOWED_KEYS = new Set([
  'workflow', 'category', 'file_ids', 'lang', 'product_ref', 'review_window_days',
  'diagnosis_input', 'account_ref', 'objective', 'platform', 'period_days',
  'target_metric', 'report_rows', 'query', 'keywords', 'max_records',
  'days', 'fields', 'category_scope', 'competitor_refs',
])

function makeDesktopStoreJwt(): string {
  const b64u = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
  return `${b64u({ alg: 'ES384', typ: 'at+jwt' })}.${b64u({ iss: 'https://auth.sagegogo.com/oidc', sub: 'usr_wave_f4_e2e', aud: 'https://api.store.sagegogo.com', scope: 'openid profile desktop.commerce.read desktop.store offline_access', exp: 4_102_444_800 })}.${Buffer.from('wave-f4-e2e-sig', 'utf8').toString('base64url')}`
}

function makePngBinary(payloadSize: number, seed: number): Uint8Array {
  const out = new Uint8Array(8 + payloadSize)
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  for (let i = 8; i < out.byteLength; i += 1) out[i] = (i * seed + 29) & 0xff
  return out
}

function buildOoxmlWorkbook(sheetXml: string, sharedStrings: readonly string[]): Buffer {
  return Buffer.from(zipSync({
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="利润核算" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst count="${String(sharedStrings.length)}" uniqueCount="${String(sharedStrings.length)}">${sharedStrings.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }, { mtime: new Date('2026-12-20T00:00:00.000Z') }))
}

function rawSha256Prefixed(bytes: Buffer): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

async function readRawRequest(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const raw = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(raw)) })
  res.end(raw)
}

function makePlanItem(slug: string, assetKind: AccessPlanItemWire['asset_kind'], bucket: AccessPlanItemWire['sanbao_bucket'], engineInterface: string, overrides?: Partial<AccessPlanItemWire>): AccessPlanItemWire {
  return { slug, asset_kind: assetKind, pinned_version: '1.0.0', capability_standard_version: '1.0.0', engine_interface_version: engineInterface, dependency_tier: 'all', required: true, permission_tier: 'read_only', sanbao_bucket: bucket, required_connectors: [], ...overrides }
}

function listWorkspaceDirectoryOnDisk(req: { readonly workspaceRoot: string; readonly path: string; readonly includeDirectories?: boolean }): FileCandidateStatus {
  const rel = req.path.replace(/^\/+|\/+$/gu, '')
  const targetDir = rel === '' ? req.workspaceRoot : join(req.workspaceRoot, rel)
  if (!existsSync(targetDir)) return { state: 'read', entries: [], truncated: false, path: rel }
  const dirents = readdirSync(targetDir, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.') && !d.name.endsWith('.tmp'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const entries: Array<{ readonly name: string; readonly path: string }> = []
  for (const d of dirents) {
    if (d.isDirectory() && req.includeDirectories === true) {
      entries.push({ name: `${d.name}/`, path: rel === '' ? `${d.name}/` : `${rel}/${d.name}/` })
    } else if (d.isFile()) {
      entries.push({ name: d.name, path: rel === '' ? d.name : `${rel}/${d.name}` })
    }
  }
  return { state: 'read', entries, truncated: false, path: rel }
}

const cleanups: Array<() => Promise<void> | void> = []

async function startLocalServer(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>): Promise<{ server: Server; localBase: string }> {
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return { server, localBase: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}` }
}

function wireCommerceAppService(input: {
  readonly sageRoot: string
  readonly workspaceRoot?: string
  readonly bearerJwt: string
  readonly localBase: string
  readonly correlation: string
  readonly accessPlanHandlers?: ReturnType<typeof createMainAccessPlanSessionHandlers>
}) {
  const vault = createTokenVault({ mintSessionRef: () => `sess-${input.correlation}` })
  vault.signIn(vault.beginPending()!, {
    accessToken: input.bearerJwt,
    idToken: `id-${input.correlation}`,
    displayName: 'Wave F4 E2E',
    identityHandle: 'usr_wave_f4_e2e',
    issuer: 'https://auth.sagegogo.com/oidc',
    authenticatedAt: '2026-12-21T01:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
  })
  const rootEligibility = createRootEligibility()
  rootEligibility.activate(input.sageRoot)
  const forwardFetch = (targetUrl: string, init: RequestInit) =>
    REAL_FETCH(targetUrl.replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, input.localBase), init)

  const sessionService = createCloudCommerceSessionService({
    isPackaged: false,
    env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
    sageRoot: input.sageRoot,
    ...(input.workspaceRoot === undefined ? {} : { resolveWorkspaceRoot: () => input.workspaceRoot! }),
    vault,
    identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
    rootEligibility,
    openExternal: async () => undefined,
    ...(input.accessPlanHandlers === undefined ? {} : { accessPlanHandlers: input.accessPlanHandlers }),
    fetchImpl: forwardFetch,
  })
  const callerBinding = { correlation: input.correlation, frameGeneration: 1, sessionRef: vault.sessionLease()!.sessionRef }
  const runners = createCloudCommerceRunners({
    vault,
    rootEligibility,
    callerBinding,
    framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
    cloudCommerceRead: sessionService.read,
    cloudCommerceAction: sessionService.action,
  } as unknown as SageAppServiceOptions)
  const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
    ...runners,
    artifactVersions: async (req) => Response.json(req.scope === 'all' ? { state: 'read', cards: [] } : { state: 'unavailable', reason: 'artifact-unknown' }),
    listFileCandidates: async (req) => listWorkspaceDirectoryOnDisk(req),
  }))

  const routeFetch = async (urlInput: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = String(urlInput)
    if (urlStr.startsWith('/.sage/')) {
      const reqInit: RequestInit = { method: init?.method ?? 'GET' }
      if (init?.headers !== undefined) reqInit.headers = init.headers
      if (init?.body !== undefined && init?.body !== null) reqInit.body = init.body
      return handleSageServiceRequest(new Request(`dsh-app://app${urlStr}`, reqInit), { callerBinding, providers })
    }
    return forwardFetch(urlStr, init ?? {})
  }
  vi.stubGlobal('fetch', vi.fn(routeFetch))
  return { callerBinding, providers, routeFetch }
}

async function selectInitialBillingAccount(): Promise<void> {
  const accRes = await fetch('/.sage/cloud-commerce?resource=billing-accounts')
  expect(accRes.status).toBe(200)
  await fetch('/.sage/cloud-commerce', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'billing-account-select', accountId: ACCOUNT_ID, confirmInitial: true }),
  })
}

async function flushUi(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  }
}

async function mountUi(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

beforeEach(() => {
  setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
  vi.stubGlobal('window', dom.window)
  vi.stubGlobal('document', dom.window.document)
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement)
  vi.stubGlobal('Node', dom.window.Node)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn()
  setSagepackTrustRingForTests(null)
  vi.unstubAllGlobals()
})

describe('Wave F4 Real-File + node:http Sage-2.0 End-to-End Verification (ADR-0701)', () => {
  it('Test 1 (TKT-F4-01): settles <30 SYN0000101 reviews at 0 credits with 100% hold release, enforces 403 REVIEW_REQUIRED on lvh_reviewing drafts, and lands 3 deliverables + reviewed_ready draft into workspace disk, 54 asset library, and 16c file list', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sage-f4-e2e-t1-'))
    const sageRoot = join(tempDir, 'sage-root')
    const workspaceRoot = join(tempDir, 'workspace-t1')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceRoot, { recursive: true })
    cleanups.push(() => rmSync(tempDir, { recursive: true, force: true }))

    const bearerJwt = makeDesktopStoreJwt()
    let availableCredits = 1200
    let reservedHold = 0
    let draftState: 'lvh_reviewing' | 'reviewed_ready' = 'lvh_reviewing'
    const seenEndpoints: string[] = []
    const startedRuns: Record<string, unknown>[] = []

    const reportMdPayload = `# 用户情绪与主题分析报告 (SYN0000101)\n\n- 基准商品：${SYNTHETIC_BENCHMARK_URL}\n- 有效公开评论：62 条\n`
    const reviewsCsvPayload = `review_id,rating,source_url,text\n"rv-01",5,"${SYNTHETIC_BENCHMARK_URL}","Easy disassembly and quiet motor."\n`
    const topicsCsvPayload = 'topic,sentiment,count\n"拆洗便利度","positive",41\n'
    const reviewedDraftBody = `# 已通过律衡合规复核卖点草稿\n\n基准引用：${SYNTHETIC_BENCHMARK_URL}\n建议表述：日常拆洗省时且运行安静。\n`

    const { server, localBase } = await startLocalServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      seenEndpoints.push(`${req.method ?? 'GET'} ${url.pathname}`)

      if (url.pathname === '/dl/sentiment-report.md') { res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }); res.end(reportMdPayload); return }
      if (url.pathname === '/dl/reviews.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' }); res.end(reviewsCsvPayload); return }
      if (url.pathname === '/dl/topic-coding.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' }); res.end(topicsCsvPayload); return }

      if (req.headers.authorization !== `Bearer ${bearerJwt}`) { sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Bearer token required' } }); return }
      if (url.pathname === '/api/desktop/store/accounts' && req.method === 'GET') {
        sendJson(res, 200, { accounts: [{ id: ACCOUNT_ID, name: '合成基准主账户', kind: 'personal', role: 'owner', status: 'active', available_credits: availableCredits }] })
        return
      }
      if (req.headers['x-billing-account'] !== ACCOUNT_ID) { sendJson(res, 409, { error: { code: 'ACCOUNT_CHANGED', message: 'Billing account header required' } }); return }

      if (url.pathname === '/api/desktop/store/sentiment/estimate' && req.method === 'POST') {
        const body = JSON.parse((await readRawRequest(req)).toString('utf8')) as { product_ref: string; review_window_days?: number }
        expect(body.product_ref).toBe(SYNTHETIC_BENCHMARK_URL)
        const windowDays = body.review_window_days ?? 30
        const count = windowDays === 30 ? 18 : 62
        sendJson(res, 200, { estimate: { state: 'ok', estimated_reviews: count, tier: count < 30 ? 'insufficient' : 'ok', suggest_90_days: count < 30 && windowDays === 30 } })
        return
      }
      if (url.pathname === '/api/desktop/store/quotes' && req.method === 'POST') {
        const body = JSON.parse((await readRawRequest(req)).toString('utf8')) as Record<string, unknown>
        for (const k of Object.keys(body)) expect(SAGE20_QUOTE_ALLOWED_KEYS.has(k)).toBe(true)
        expect(body.product_ref).toBe(SYNTHETIC_BENCHMARK_URL)
        const windowDays = body.review_window_days === 30 ? 30 : 90
        sendJson(res, 201, { quote: { quote_id: windowDays === 30 ? 'QSA301' : 'QSA902', workflow: 'user-sentiment-analysis', units: 1, unit_price: 200, trial_units: 0, paid_units: 1, max_credits: 200, beta: false, blocked: null, summary: `SYN0000101 近 ${String(windowDays)} 天评论情绪分析` } })
        return
      }

      const port = (server.address() as AddressInfo).port
      const deliveredRunPayload = {
        run_id: RUN_DELIVERED_ID, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
        state: 'delivered', sample_size: 62, sample_tier: 'ok', failure_code: '',
        reserved: 0, max_credits: 200, charged: 200, list_charge: 200,
        billable_units: 1, free_units: 0, beta: false,
        appeal_deadline: '2026-12-28T00:00:00Z', finished_at: '2026-12-21T03:00:00Z',
        deliverables: [
          { kind: 'report', filename: 'sentiment-report.md', size: Buffer.byteLength(reportMdPayload), url: `http://127.0.0.1:${String(port)}/dl/sentiment-report.md` },
          { kind: 'reviews', filename: 'reviews.csv', size: Buffer.byteLength(reviewsCsvPayload), url: `http://127.0.0.1:${String(port)}/dl/reviews.csv` },
          { kind: 'topics', filename: 'topic-coding.csv', size: Buffer.byteLength(topicsCsvPayload), url: `http://127.0.0.1:${String(port)}/dl/topic-coding.csv` },
        ],
      }

      if (url.pathname === '/api/desktop/store/runs' && req.method === 'POST') {
        const body = JSON.parse((await readRawRequest(req)).toString('utf8')) as { quote_id: string }
        reservedHold += 200
        availableCredits -= 200
        if (body.quote_id === 'QSA301') {
          reservedHold -= 200
          availableCredits += 200
          const insufficientRun = {
            run_id: RUN_INSUFFICIENT_ID, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析',
            state: 'failed', sample_size: 18, sample_tier: 'insufficient', failure_code: 'SAMPLE_INSUFFICIENT',
            reserved: 0, max_credits: 200, charged: 0, list_charge: 0,
            billable_units: 0, free_units: 0, beta: false, appeal_deadline: null,
            finished_at: '2026-12-21T02:55:00Z', deliverables: [],
          }
          startedRuns.push(insufficientRun)
          sendJson(res, 201, { run: insufficientRun })
          return
        }
        reservedHold -= 200
        startedRuns.push(deliveredRunPayload)
        sendJson(res, 201, { run: deliveredRunPayload })
        return
      }
      if (url.pathname === '/api/desktop/store/runs' && req.method === 'GET') { sendJson(res, 200, { items: startedRuns }); return }
      if (url.pathname === `/api/desktop/store/runs/${RUN_DELIVERED_ID}` && req.method === 'GET') { sendJson(res, 200, { run: deliveredRunPayload }); return }
      if (url.pathname === `/api/desktop/store/runs/${RUN_DELIVERED_ID}/drafts` && req.method === 'GET') {
        sendJson(res, 200, {
          drafts: [{
            draft_id: DRAFT_ID, insight_key: 'narrative', expert_id: 'AGT-030',
            state: draftState, title: '宣称风险提示',
            body: draftState === 'reviewed_ready' ? reviewedDraftBody : '',
            can_copy: draftState === 'reviewed_ready',
          }],
          handoffs: [{ key: 'narrative', expert_id: 'AGT-030', expert_name: '叙事', label: '品牌叙事', gated: true }],
        })
        return
      }
      if ((url.pathname === `/api/desktop/store/drafts/${DRAFT_ID}/copy` || url.pathname === `/api/desktop/store/drafts/${DRAFT_ID}/export`) && req.method === 'POST') {
        if (draftState !== 'reviewed_ready') {
          sendJson(res, 403, { error: { code: 'REVIEW_REQUIRED', message: '对外文案还没通过复核，暂不能复制或导出。' } })
          return
        }
        sendJson(res, 200, { draft: { draft_id: DRAFT_ID, title: '宣称风险提示', body: reviewedDraftBody, expert_id: 'AGT-030', state: 'reviewed_ready' } })
        return
      }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } })
    })

    wireCommerceAppService({ sageRoot, workspaceRoot, bearerJwt, localBase, correlation: 'f4-e2e:t1' })
    await selectInitialBillingAccount()

    // 1A. < 30 valid reviews for SYN0000101 -> charged === 0 and 100% hold release!
    expect(await estimateStoreSentiment(SYNTHETIC_BENCHMARK_URL, 30)).toEqual({
      state: 'read',
      data: { state: 'ok', estimatedReviews: 18, tier: 'insufficient', suggest90Days: true },
    })
    const quote30 = await quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: SYNTHETIC_BENCHMARK_URL, days: 30, estimatedReviews: 18 })
    expect(quote30).toMatchObject({ state: 'read', data: { quoteId: 'QSA301', maxCredits: 200 } })

    const run30 = await startStoreRun('QSA301')
    expect(run30.state).toBe('read')
    if (run30.state !== 'read') return
    expect(run30.data.charged).toBe(0)
    expect(run30.data.reserved).toBe(0)
    expect(run30.data.maxCredits).toBe(200)
    expect(run30.data.releasedCredits).toBe(200)
    expect(run30.data.sampleTier).toBe('insufficient')
    expect(run30.data.failureCode).toBe('SAMPLE_INSUFFICIENT')
    expect(reservedHold).toBe(0)
    expect(availableCredits).toBe(1200)
    expect(chargeText(run30.data)).toBe('未计费')
    expect(sampleNotice(run30.data)?.detail).toContain('100% 全额解冻退回')

    // 1B. 90-day SYN0000101 run -> 3 deliverables materialized on disk + C6 lvh_reviewing hard gate!
    expect(await quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: SYNTHETIC_BENCHMARK_URL, days: 90 }))
      .toMatchObject({ state: 'read', data: { quoteId: 'QSA902', maxCredits: 200 } })
    const run90 = await startStoreRun('QSA902')
    expect(run90.state).toBe('read')
    if (run90.state !== 'read') return
    expect(run90.data.state).toBe('delivered')
    expect(availableCredits).toBe(1000)

    const draftsLocked = await readStoreDrafts(RUN_DELIVERED_ID)
    expect(draftsLocked.state).toBe('read')
    if (draftsLocked.state !== 'read') return
    expect(draftsLocked.data.drafts[0]?.state).toBe('lvh_reviewing')
    expect(copyUnlocked(draftsLocked.data.drafts[0]!)).toBe(false)
    expect(await exportStoreDraft(DRAFT_ID, 'copy')).toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })
    expect(await exportStoreDraft(DRAFT_ID, 'export')).toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })
    expect(existsSync(join(workspaceRoot, 'deliverables', 'drafts'))).toBe(false)

    const lockedPanel = await mountUi(createElement(StoreRunPanel, {
      estimate: null, quote: null, run: run90.data, drafts: draftsLocked.data.drafts, handoffs: draftsLocked.data.handoffs,
      busy: false, message: null, onEstimate: vi.fn(), onQuote: vi.fn(), onStart: vi.fn(), onReset: vi.fn(),
    }))
    const copyBtnLocked = lockedPanel.querySelector<HTMLButtonElement>('button[aria-label="复制草稿 宣称风险提示"]')
    const exportBtnLocked = lockedPanel.querySelector<HTMLButtonElement>('button[aria-label="导出文件 宣称风险提示"]')
    expect(copyBtnLocked?.disabled).toBe(true)
    expect(exportBtnLocked?.disabled).toBe(true)
    expect(copyBtnLocked?.className).toContain('ds1-solid-disabled')
    expect(exportBtnLocked?.className).toContain('ds1-solid-disabled')
    expect(copyBtnLocked?.getAttribute('title')).toBe(DRAFT_LOCKED_TOOLTIP)
    expect(lockedPanel.textContent).not.toContain('查看执行台账')

    // Server transitions draft to reviewed_ready -> unlock & export reviewed draft to workspace disk!
    draftState = 'reviewed_ready'
    const draftsReady = await readStoreDrafts(RUN_DELIVERED_ID)
    expect(draftsReady.state).toBe('read')
    if (draftsReady.state !== 'read') return
    expect(copyUnlocked(draftsReady.data.drafts[0]!)).toBe(true)

    const exported = await exportStoreDraft(DRAFT_ID, 'export')
    expect(exported.state).toBe('read')
    if (exported.state !== 'read' || exported.data.workspaceFile === null) {
      expect.unreachable('expected reviewed_ready draft export to materialize workspace file')
    }
    expect(seenEndpoints.some((e) => /\/drafts\/[^/]+\/(?:review|approve|verdict|verify)/iu.test(e))).toBe(false)

    const runDeliverableDir = join(workspaceRoot, 'deliverables', RUN_DELIVERED_ID)
    expect(readdirSync(runDeliverableDir).sort()).toEqual(['reviews.csv', 'sentiment-report.md', 'topic-coding.csv'])
    expect(readFileSync(join(runDeliverableDir, 'sentiment-report.md'), 'utf8')).toBe(reportMdPayload)
    expect(readFileSync(join(runDeliverableDir, 'reviews.csv'), 'utf8')).toBe(`\ufeff${reviewsCsvPayload}`)
    expect(readFileSync(join(runDeliverableDir, 'topic-coding.csv'), 'utf8')).toBe(`\ufeff${topicsCsvPayload}`)
    const exportedDraftDiskPath = join(workspaceRoot, exported.data.workspaceFile.relativePath)
    expect(readFileSync(exportedDraftDiskPath, 'utf8')).toBe(reviewedDraftBody)

    // Verify all 3 deliverables + exported reviewed draft appear in 54 deliverables asset library!
    const libraryHost = await mountUi(createElement('div', null, createElement(DeliverablesAssetLibrarySection), createElement(StoreDeliverablesSection)))
    await flushUi()
    await act(async () => { libraryHost.querySelector<HTMLButtonElement>('button[aria-label="切换跨任务成果"]')?.click() })
    await flushUi()
    const surface54 = libraryHost.querySelector('[data-surface="54"]')!
    expect(surface54.textContent).toContain('sentiment-report.md')
    expect(surface54.textContent).toContain('reviews.csv')
    expect(surface54.textContent).toContain('topic-coding.csv')
    expect(surface54.textContent).toContain(exported.data.workspaceFile.filename)

    // Verify all 3 deliverables + exported reviewed draft appear in 16c workspace file list!
    expect(await listDesktopFileCandidates(workspaceRoot, `deliverables/${RUN_DELIVERED_ID}`)).toEqual({
      state: 'read',
      truncated: false,
      entries: [
        { name: 'reviews.csv', path: `deliverables/${RUN_DELIVERED_ID}/reviews.csv` },
        { name: 'sentiment-report.md', path: `deliverables/${RUN_DELIVERED_ID}/sentiment-report.md` },
        { name: 'topic-coding.csv', path: `deliverables/${RUN_DELIVERED_ID}/topic-coding.csv` },
      ],
    })
    expect(await listDesktopFileCandidates(workspaceRoot, 'deliverables/drafts')).toEqual({
      state: 'read',
      truncated: false,
      entries: [{ name: exported.data.workspaceFile.filename, path: exported.data.workspaceFile.relativePath }],
    })

    const files16c = await mountUi(createElement(WorkspaceFilesTab, { workspaceRoot }))
    await flushUi()
    await act(async () => { [...files16c.querySelectorAll('button')].find((b) => b.textContent?.includes('deliverables'))?.click() })
    await flushUi()
    expect(files16c.textContent).toContain(RUN_DELIVERED_ID)
    expect(files16c.textContent).toContain('drafts')
    await act(async () => { [...files16c.querySelectorAll('button')].find((b) => b.textContent?.includes(RUN_DELIVERED_ID))?.click() })
    await flushUi()
    expect(files16c.textContent).toContain('sentiment-report.md')
    expect(files16c.textContent).toContain('reviews.csv')
    expect(files16c.textContent).toContain('topic-coding.csv')
  })

  it('Test 2 (TKT-F4-02): uploads 3 real binary PNG files via multipart/form-data to POST /api/desktop/store/files, chains file_ids into store-quote, lands readable OOXML .xlsx summary, and holds occurrenceRefs + revisionId edit-draft replacement in 状态待核定 until confirmed', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sage-f4-e2e-t2-'))
    const sageRoot = join(tempDir, 'sage-root')
    const workspaceRoot = join(tempDir, 'workspace-t2')
    const uploadSourceDir = join(tempDir, 'png-inputs')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceRoot, { recursive: true })
    mkdirSync(uploadSourceDir, { recursive: true })
    cleanups.push(() => rmSync(tempDir, { recursive: true, force: true }))

    const pngSpecs = [
      { name: 'hero-claim.png', bytes: makePngBinary(2400, 17) },
      { name: 'backdrop-blank.png', bytes: makePngBinary(420, 31) },
      { name: 'spec-table.png', bytes: makePngBinary(640, 53) },
    ] as const
    const pngBlobs = pngSpecs.map((spec) => {
      const diskPath = join(uploadSourceDir, spec.name)
      writeFileSync(diskPath, spec.bytes)
      const diskBuf = readFileSync(diskPath)
      return {
        name: spec.name,
        size: diskBuf.byteLength,
        expectedBytes: Buffer.from(diskBuf),
        arrayBuffer: async () => diskBuf.buffer.slice(diskBuf.byteOffset, diskBuf.byteOffset + diskBuf.byteLength),
      }
    })

    const copyDocPath = join(workspaceRoot, 'product-copy.md')
    const initialCopy = '# Portable Blender\n- 100% 临床零菌保障\n- USB-C rechargeable\n'
    writeFileSync(copyDocPath, initialCopy, 'utf8')
    const initialRevisionId = computeDocumentRevisionId(initialCopy)

    const bearerJwt = makeDesktopStoreJwt()
    const receivedMultipartFiles: Array<{ id: string; purpose: string; filename: string; contentType: string; bytes: Buffer }> = []
    const receivedQuoteBodies: Record<string, unknown>[] = []

    const { localBase } = await startLocalServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.headers.authorization !== `Bearer ${bearerJwt}`) { sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Bearer required' } }); return }
      if (url.pathname === '/api/desktop/store/accounts' && req.method === 'GET') {
        sendJson(res, 200, { accounts: [{ id: ACCOUNT_ID, name: '审图企业账户', kind: 'enterprise', role: 'owner', status: 'active', available_credits: 800 }] })
        return
      }
      if (req.headers['x-billing-account'] !== ACCOUNT_ID) { sendJson(res, 409, { error: { code: 'ACCOUNT_CHANGED', message: 'Account mismatch' } }); return }

      if (url.pathname === '/api/desktop/store/files' && req.method === 'POST') {
        const boundaryMatch = /boundary=([^\s;]+)/u.exec(String(req.headers['content-type'] ?? ''))
        expect(boundaryMatch).not.toBeNull()
        const latin = (await readRawRequest(req)).toString('latin1')
        const parts = latin.split(`--${boundaryMatch![1]!}`).slice(1, -1)
        let purpose = ''
        let filename = ''
        let partCt = ''
        let fileBuf = Buffer.alloc(0)
        for (const part of parts) {
          const trimmed = part.startsWith('\r\n') ? part.slice(2) : part
          const sep = trimmed.indexOf('\r\n\r\n')
          if (sep < 0) continue
          const head = trimmed.slice(0, sep)
          const bodyLatin = trimmed.slice(sep + 4, trimmed.endsWith('\r\n') ? trimmed.length - 2 : trimmed.length)
          if (head.includes('name="purpose"')) purpose = bodyLatin.trim()
          else if (head.includes('name="file"')) {
            filename = /filename="([^"]+)"/u.exec(head)?.[1] ?? ''
            partCt = /Content-Type:\s*([^\r\n]+)/iu.exec(head)?.[1]?.trim() ?? ''
            fileBuf = Buffer.from(bodyLatin, 'latin1')
          }
        }
        const id = `77777777-8888-4999-8aaa-${String(receivedMultipartFiles.length + 1).padStart(12, '0')}`
        receivedMultipartFiles.push({ id, purpose, filename, contentType: partCt, bytes: fileBuf })
        sendJson(res, 201, { file: { id, filename, size: fileBuf.byteLength, content_type: partCt, expires_at: '2026-12-22T00:00:00Z' } })
        return
      }
      if (url.pathname === '/api/desktop/store/quotes' && req.method === 'POST') {
        const body = JSON.parse((await readRawRequest(req)).toString('utf8')) as Record<string, unknown>
        for (const k of Object.keys(body)) expect(SAGE20_QUOTE_ALLOWED_KEYS.has(k)).toBe(true)
        receivedQuoteBodies.push(body)
        sendJson(res, 201, {
          quote: {
            quote_id: 'QCR402', workflow: 'content-review', category: body.category,
            units: Array.isArray(body.file_ids) ? body.file_ids.length : 0,
            unit_price: 20, trial_units: 1, paid_units: 2, max_credits: 40,
            beta: false, blocked: null, summary: '3 张图片合规预审（含 1 张免费试用）',
          },
        })
        return
      }

      const auditRunWire = {
        run_id: RUN_AUDIT_ID, workflow: 'content-review', workflow_name_zh: '商品内容合规预审',
        state: 'delivered', sample_size: null, sample_tier: '', failure_code: '',
        charged: 20, beta: false, appeal_deadline: '2026-12-28T00:00:00Z', finished_at: '2026-12-21T03:15:00Z',
        deliverables: [],
        unit_rows: [
          {
            position: 1, unit_id: 'u1', filename: 'hero-claim.png', state: 'reviewed', billable: true, free: false,
            items: [{
              item_no: '1', category: 'legal', verdict: 'not_compliant',
              rule_ref: { control_code: 'CLAIM-STERILE-02' },
              explanation: { zh: '不得使用临床零菌绝对化承诺' },
              suggestion: { zh: '食品接触级易清洗材质' },
              location: { kind: 'text_span', quote: '100% 临床零菌保障', file_path: 'product-copy.md', start_line: 2, end_line: 2, revision_id: initialRevisionId },
            }],
          },
          { position: 2, unit_id: 'u2', filename: 'backdrop-blank.png', state: 'no_content', billable: false, free: false, reason: '纯色背景图无可审主体，不计费', items: [] },
          { position: 3, unit_id: 'u3', filename: 'spec-table.png', state: 'reviewed', billable: true, free: true, items: [] },
        ],
      }
      if (url.pathname === '/api/desktop/store/runs' && req.method === 'POST') { sendJson(res, 201, { run: auditRunWire }); return }
      if (url.pathname === `/api/desktop/store/runs/${RUN_AUDIT_ID}` && req.method === 'GET') { sendJson(res, 200, { run: auditRunWire }); return }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } })
    })

    wireCommerceAppService({ sageRoot, workspaceRoot, bearerJwt, localBase, correlation: 'f4-e2e:t2' })
    await selectInitialBillingAccount()

    const chainedQuote = await uploadAndQuoteContentReview({ category: '便携榨汁杯', files: pngBlobs })
    expect(chainedQuote.state).toBe('read')
    if (chainedQuote.state !== 'read') return
    expect(chainedQuote.data.fileIds).toHaveLength(3)
    expect(chainedQuote.data.quote.quoteId).toBe('QCR402')

    expect(receivedMultipartFiles).toHaveLength(3)
    for (let i = 0; i < 3; i += 1) {
      expect(receivedMultipartFiles[i]?.purpose).toBe('input')
      expect(receivedMultipartFiles[i]?.filename).toBe(pngBlobs[i]!.name)
      expect(receivedMultipartFiles[i]?.contentType).toBe('image/png')
      expect(receivedMultipartFiles[i]?.bytes.equals(pngBlobs[i]!.expectedBytes)).toBe(true)
    }
    expect(receivedQuoteBodies).toEqual([{ workflow: 'content-review', category: '便携榨汁杯', file_ids: chainedQuote.data.fileIds, lang: 'zh' }])

    const started = await startStoreRun('QCR402')
    expect(started.state).toBe('read')
    if (started.state !== 'read') return
    expect(started.data.unitRows?.map((u) => u.verdictBadge)).toEqual(['not_compliant', 'cannot_judge', 'compliant'])

    const xlsxDiskPath = join(workspaceRoot, 'deliverables', RUN_AUDIT_ID, `audit-summary-${RUN_AUDIT_ID}.xlsx`)
    expect(existsSync(xlsxDiskPath)).toBe(true)
    const xlsxRaw = readFileSync(xlsxDiskPath)
    expect(Object.keys(unzipSync(new Uint8Array(xlsxRaw)))).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']))

    const parsedWb = readXlsxWorkbook(xlsxRaw)
    expect(parsedWb.state).toBe('read')
    if (parsedWb.state === 'read') {
      const allCellStrings = [...parsedWb.sheets[0]!.cells.values()].map((c) => c.value)
      expect(allCellStrings).toEqual(expect.arrayContaining(['不符合', '无法判断·未计费', '符合', 'CLAIM-STERILE-02']))
    }

    const staged = await applyStoreReviewReplacement({
      runId: RUN_AUDIT_ID, proposalId: 'u1-1', filePath: 'product-copy.md', revisionId: initialRevisionId,
      replacementText: '食品接触级易清洗材质', ruleCitation: 'CLAIM-STERILE-02',
      occurrenceRefs: [{ filePath: 'product-copy.md', revisionId: initialRevisionId, startLine: 2, endLine: 2, exactQuote: '100% 临床零菌保障' }],
    })
    expect(staged).toMatchObject({ state: 'read', data: { proposalId: 'u1-1', basedRevisionId: initialRevisionId, newRevisionId: null, status: 'awaiting_revision_receipt' } })
    if (staged.state !== 'read') return
    expect(readFileSync(copyDocPath, 'utf8')).toBe(initialCopy)

    const cardPending = await mountUi(createElement(StoreContentReviewAuditCard, {
      run: started.data, busy: false, replacements: { 'u1-1': staged.data }, onApplyReplacement: vi.fn(), onConfirmReplacement: vi.fn(),
    }))
    expect(cardPending.textContent).toContain('不符合')
    expect(cardPending.textContent).toContain('无法判断·未计费')
    expect(cardPending.textContent).toContain('符合')
    expect(cardPending.querySelector('[data-testid="store-replacement-status-u1-1"]')?.textContent).toContain('状态待核定')

    const confirmed = await confirmStoreReviewReplacement(staged.data.draftId, initialRevisionId)
    expect(confirmed.state).toBe('read')
    if (confirmed.state !== 'read') return
    const updatedDiskCopy = readFileSync(copyDocPath, 'utf8')
    const expectedNewRev = computeDocumentRevisionId(updatedDiskCopy)
    expect(confirmed.data.status).toBe('confirmed')
    expect(confirmed.data.newRevisionId).toBe(expectedNewRev)
    expect(expectedNewRev).not.toBe(initialRevisionId)
    expect(updatedDiskCopy).toContain('食品接触级易清洗材质')
    expect(updatedDiskCopy).not.toContain('100% 临床零菌保障')
  })

  it('Test 3 (B-04 / TKT-F4-03): writes 0 files during AccessPlan preview, pulls real /artifacts/<slug> bundles on confirm, loads SKILL.md via Wave F2 loadOnDemandSkillBody, locks partial_blocked automations, and posts 4-state AccessReceipt', async () => {
    const tmpBase = mkdtempSync(join(tmpdir(), 'sage-f4-e2e-t3-'))
    const paths = resolveSagePaths({ home: join(tmpBase, 'home'), platform: 'darwin', root: join(tmpBase, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    cleanups.push(() => rmSync(tmpBase, { recursive: true, force: true }))

    const activeGen = 'sage-shell-gen-f4-e2e'
    mkdirSync(join(paths.generationsDir, activeGen), { recursive: true, mode: 0o700 })
    writeFileSync(join(paths.generationsDir, activeGen, 'package.json'), JSON.stringify({ name: 'sage-shell-profile', dependencies: {} }, null, 2), { mode: 0o600 })
    const pointerBefore = `${JSON.stringify({ schemaVersion: 1, generation: activeGen, manifestSha256: 'b'.repeat(64), activatedAt: '2026-12-20T00:00:00.000Z' }, null, 2)}\n`
    writeFileSync(paths.activeProfileFile, pointerBefore, { mode: 0o600 })

    const serverSkillMd = [
      '---', 'name: claim-margin-auditor', 'version: 1.0.0', 'description: 商品画面安全边距核查技能', 'permission_ceiling: read_only', '---',
      '', '# 商品画面安全边距核查技能', '', '## 执行规程', '1. 核对主视觉前景边界与四周留白阈值 `safe_margin_ratio >= 0.06`。',
    ].join('\n')
    const skillBundle = { slug: 'claim-margin-auditor', asset_kind: 'skill', pinned_version: '1.0.0', name: '商品画面安全边距核查技能', files: [{ path: 'SKILL.md', content: serverSkillMd }] }
    const skillSha = sha256Hex(Buffer.from(canonicalJson(skillBundle.files), 'utf8'))

    const kbClauseMd = '# 跨境主图与禁用宣称核查基线\n\n1. 主图四边安全留白比例不得低于 6.0%。\n'
    const kbPack = exportSagepack({ exportedAt: '2026-12-20T00:00:00Z', expert: { id: 'compliance-steward', name: '安界', role: '合规规则只读复核' }, sop: ['只读引用官方商品图文合规导则。'], toolsets: ['knowledge_readonly_retrieve'], approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only', 'sage_pack'] }, bundleId: 'general-listing-compliance-pack', artifactKind: 'knowledge_base', files: [{ path: 'clauses/baseline.md', content: kbClauseMd }] }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(kbPack.ok).toBe(true)
    if (!kbPack.ok) return
    const kbBundle = { slug: 'general-listing-compliance-pack', asset_kind: 'knowledge_base', pinned_version: '1.0.0', name: '通用图文合规规则包', ownershipScope: 'sage_pack', sagepackBundle: kbPack.bundle }
    const kbSha = sha256Hex(Buffer.from(canonicalJson(kbBundle.sagepackBundle), 'utf8'))

    const extLexiconJson = JSON.stringify({ region: 'NA', restricted: ['miracle cure'] })
    const extPack = exportSagepack({ exportedAt: '2026-12-20T00:00:00Z', expert: { id: 'glossary-helper', name: '译境', role: '多站点词表校验' }, sop: ['只读返回禁用宣称替换词表。'], toolsets: ['glossary_lookup'], approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only'] }, bundleId: 'na-claim-lexicon-ext', artifactKind: 'extension_package', files: [{ path: 'lexicon/terms.json', content: extLexiconJson }] }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(extPack.ok).toBe(true)
    if (!extPack.ok) return
    const extBundle = {
      slug: 'na-claim-lexicon-ext', asset_kind: 'extension_package', pinned_version: '1.0.0', name: '北美宣称词表扩展包',
      requiresHostRestart: false, sagepackBundle: extPack.bundle,
    }
    const extSha = sha256Hex(Buffer.from(canonicalJson(extBundle.sagepackBundle), 'utf8'))

    const planItems: readonly AccessPlanItemWire[] = [
      makePlanItem('claim-margin-auditor', 'skill', '扩展', 'skill-cv-v1', {
        artifact_delivery: { delivery_mode: 'atomic_skill_bundle', signature_alg: 'hmac-sha256', artifact_sha256: skillSha, target_mount_subpath: 'harness/skills/claim-margin-auditor/SKILL.md', requires_host_restart: false },
      }),
      makePlanItem('general-listing-compliance-pack', 'knowledge_base', '知识中心', 'sage-pack-v1', {
        artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519', artifact_sha256: kbSha, target_mount_subpath: 'knowledge/sage_pack/general-listing-compliance-pack.sagepack', requires_host_restart: false },
      }),
      makePlanItem('na-claim-lexicon-ext', 'extension_package', '扩展', 'ext-glossary-v1', {
        artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'ed25519', artifact_sha256: extSha, target_mount_subpath: 'extensions/na-claim-lexicon-ext/manifest.json', requires_host_restart: false },
      }),
      makePlanItem('creative-compliance-workbench', 'workbench', '专家', 'desktop-wb-v1', {
        seat_id: 'AGT-030',
        artifact_delivery: { delivery_mode: 'claim_check_workbench', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
      makePlanItem('public-review-collector-service', 'tool_service', '扩展', 'svc-collector-v1', {
        artifact_delivery: { delivery_mode: 'connector_descriptor', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
      makePlanItem('content-review', 'workflow', '工作流', 'mcp-review-v1', {
        required_connectors: ['public-review-collector-service', 'storefront-readonly-connector'],
        seat_id: 'AGT-030',
        artifact_delivery: { delivery_mode: 'remote_managed_run', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
    ]

    const operatingScope = { schema_version: '1.0', brand: ['acme'], market: ['US'], channel: ['shopify'], product: ['sku-core-001'], period: { mode: 'unbounded' }, campaign: '*' }
    const planPayload = {
      schema_version: ACCESS_PLAN_SCHEMA_VERSION, plan_id: PLAN_ID, plan_code: PLAN_CODE, plan_kind: 'initial' as const,
      account_id: ACCOUNT_ID, created_by_user_id: 'usr_wave_f4_e2e', issued_at: '2026-12-21T01:00:00Z', expires_at: '2026-12-28T01:00:00Z',
      max_permission_tier: 'read_only' as const, operating_scope: operatingScope,
      operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')),
      sanbao_resource_mapping: {
        工作流: ['content-review'], 专家: ['creative-compliance-workbench'], 知识中心: ['general-listing-compliance-pack'],
        扩展: ['claim-margin-auditor', 'na-claim-lexicon-ext', 'public-review-collector-service'], 自动化: ['content-review'],
      },
      items: [...planItems],
    }
    const canonicalPayload = canonicalJson(planPayload)
    const payloadSha256 = sha256Hex(Buffer.from(canonicalPayload, 'utf8'))
    const envelopeSig = createHmac('sha256', SERVER_AP_HMAC_KEY).update(canonicalPayload, 'utf8').digest('hex')
    const artifactsBySlug: Record<string, { readonly delivery: unknown; readonly bundle: unknown }> = {
      'claim-margin-auditor': { delivery: planItems[0]!.artifact_delivery, bundle: skillBundle },
      'general-listing-compliance-pack': { delivery: planItems[1]!.artifact_delivery, bundle: kbBundle },
      'na-claim-lexicon-ext': { delivery: planItems[2]!.artifact_delivery, bundle: extBundle },
    }

    const bearerJwt = makeDesktopStoreJwt()
    const pulledSlugs: string[] = []
    const postedReceipts: Record<string, unknown>[] = []

    const { localBase } = await startLocalServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.headers.authorization !== `Bearer ${bearerJwt}`) { sendJson(res, 401, { state: 'refused', code: 'desktop-bearer-required' }); return }
      if (url.pathname === '/api/desktop/store/accounts' && req.method === 'GET') {
        sendJson(res, 200, { accounts: [{ id: ACCOUNT_ID, name: '合成基准验证账户', kind: 'enterprise', role: 'owner' }] }); return
      }
      if (req.headers['x-billing-account'] !== ACCOUNT_ID) { sendJson(res, 403, { error: { code: 'ACCOUNT_MISMATCH', message: 'Account mismatch' } }); return }
      if (url.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}` && req.method === 'GET') {
        sendJson(res, 200, {
          plan_id: PLAN_ID, plan_code: PLAN_CODE, account_id: ACCOUNT_ID, plan_state: 'issued', receipt_overall_state: 'pending',
          envelope: { format: ACCESS_PLAN_ENVELOPE_FORMAT, payload: planPayload, payload_sha256: payloadSha256, signing_key_id: 'sage-store-ap-k1', signature_alg: ACCESS_PLAN_SIGNATURE_ALG, signature: envelopeSig },
          verification_hint: { expected_account_id: ACCOUNT_ID, expected_payload_sha256: payloadSha256, max_permission_tier: 'read_only' },
        })
        return
      }
      const artMatch = /^\/api\/desktop\/store\/access-plans\/([A-Za-z0-9-]+)\/artifacts\/([A-Za-z0-9._-]+)$/u.exec(url.pathname)
      if (req.method === 'GET' && artMatch !== null) {
        const [, code, slug] = artMatch
        pulledSlugs.push(`${code}:${slug}`)
        const found = code === PLAN_CODE && slug !== undefined ? artifactsBySlug[slug] : undefined
        if (found === undefined) { sendJson(res, 404, { error: { code: 'ARTIFACT_BUNDLE_NOT_AVAILABLE', message: 'Not available' } }); return }
        sendJson(res, 200, { plan_code: code, artifact_delivery: found.delivery, bundle: found.bundle })
        return
      }
      if (url.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}/receipt` && req.method === 'POST') {
        const body = JSON.parse((await readRawRequest(req)).toString('utf8')) as Record<string, unknown>
        postedReceipts.push(body)
        sendJson(res, 200, {
          plan_code: PLAN_CODE, plan_state: 'partial_blocked', idempotent_replay: false,
          receipt: {
            receipt_id: 'rcpt-f4-e2e-01', overall_state: 'partial_blocked',
            retained_safe_components: Boolean(body.retained_safe_components),
            host_instance_id: body.host_instance_id, host_version: body.host_version,
            plan_sha256: body.plan_sha256, items: body.items,
            reported_at: body.reported_at, created_at: '2026-12-21T03:30:00Z',
          },
        })
        return
      }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } })
    })

    const ledger = openLedgerSqliteStore({ sageRoot: paths.root, knownSecrets: [bearerJwt] })
    cleanups.push(() => ledger.close())
    const guardQueue = createAccessPlanReceiptQueue({ sageRoot: paths.root, reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }) })
    let seq = 0
    const playbookStore = createPlaybookStore({
      filePath: join(paths.root, DATA_FILES.playbooksPlaybooks), runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
      now: () => '2026-12-21T03:30:00.000Z', nextId: () => `pb-e2e-${String(++seq)}`, isRunBlocked: (pb) => guardQueue.isPlaybookBlocked(pb),
    })
    let silentAutomationDispatched = false
    const automationStore = createAutomationStore({
      definitionsFile: join(paths.root, DATA_FILES.automationDefinitions), runsFile: join(paths.root, DATA_FILES.automationRuns),
      now: () => '2026-12-21T03:30:00.000Z', nextId: () => `auto-e2e-${String(++seq)}`, randomKey: () => Buffer.alloc(32, 0x42),
      checkAccessPlanBlock: (def) => guardQueue.isAutomationBlocked(def),
      execute: async (ref) => { silentAutomationDispatched = true; return { ok: true, runRef: `run-${ref}` } },
    })
    const connectorRegistry = createConnectorRegistry({ sageRoot: paths.root, vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: null }) })
    const vault = createTokenVault({ mintSessionRef: () => 'sess-f4-t3' })
    vault.signIn(vault.beginPending()!, {
      accessToken: bearerJwt, idToken: 'id-f4-t3', displayName: 'Wave F4 Pairing', identityHandle: 'usr_wave_f4_e2e',
      issuer: 'https://auth.sagegogo.com/oidc', authenticatedAt: '2026-12-21T03:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate(paths.root)
    const forwardFetch = (targetUrl: string, init: RequestInit) =>
      REAL_FETCH(targetUrl.replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, localBase), init)

    const accessPlanHandlers = createMainAccessPlanSessionHandlers({
      paths, hostInstanceId: 'sage-f4-e2e-host', hostVersion: '0.2.12', isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
      vault, rootEligibility, connectorRegistry, playbookStore, automationStore,
      fetchImpl: forwardFetch, ledgerStore: ledger, nowMs: () => Date.parse('2026-12-21T03:30:00.000Z'),
      supplementalSpecsForPlan: () => ({
        connectors: {
          'public-review-collector-service': {
            displayName: 'Public Review Collector',
            url: 'https://mcp.example.test/public-review-collector',
            authorizedAndActive: false,
          },
          'storefront-readonly-connector': {
            displayName: 'Storefront Readonly Connector',
            url: 'https://mcp.example.test/storefront-readonly',
            authorizedAndActive: false,
          },
        },
      }),
    })
    const { routeFetch } = wireCommerceAppService({
      sageRoot: paths.root, bearerJwt, localBase, correlation: 'f4-e2e:t3', accessPlanHandlers,
    })

    // 1. Preview dry-run -> hard-assert ZERO files written to mount directories under $SAGE_ROOT!
    const previewRes = await routeFetch(`/.sage/cloud-commerce?resource=store-access-plan-preview&code=${PLAN_CODE}`)
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as StoreAccessPlanPreviewRead
    expect(preview.state).toBe('read')
    expect(pulledSlugs).toEqual([])
    for (const target of [join(paths.harnessHome, 'skills'), join(paths.root, 'knowledge', 'sage_pack'), join(paths.root, DATA_FILES.knowledgeBasesIndex), join(paths.root, 'extensions'), join(paths.root, DATA_FILES.playbooksPlaybooks), join(paths.root, DATA_FILES.automationDefinitions), join(paths.root, DATA_FILES.connectorsRegistry), join(paths.root, DATA_FILES.commerceAccessPlanReceipts)]) {
      expect(existsSync(target)).toBe(false)
    }
    expect(readFileSync(paths.activeProfileFile, 'utf8')).toBe(pointerBefore)

    // 2. Confirm -> pulls /artifacts/<slug>, mounts all 6 asset kinds byte-identically, loads via Wave F2 loadOnDemandSkillBody, blocks automation, and posts 4-state receipt!
    const confirmRes = await routeFetch('/.sage/cloud-commerce', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'store-access-plan-confirm', code: PLAN_CODE, frozenPlanDigest: preview.frozenPlanDigest, retainSafeComponents: true }),
    })
    expect(confirmRes.status).toBe(200)
    const confirmed = (await confirmRes.json()) as StoreAccessPlanConfirmRead
    expect(confirmed.state).toBe('mounted')
    expect(confirmed.overallState).toBe('partial_blocked')
    expect(pulledSlugs).toEqual([
      `${PLAN_CODE}:claim-margin-auditor`,
      `${PLAN_CODE}:general-listing-compliance-pack`,
      `${PLAN_CODE}:na-claim-lexicon-ext`,
    ])

    const skillDiskPath = join(paths.harnessHome, 'skills', 'claim-margin-auditor', 'SKILL.md')
    expect(readFileSync(skillDiskPath, 'utf8')).toBe(serverSkillMd)
    const loadedSkill = loadOnDemandSkillBody(paths, 'claim-margin-auditor')
    expect(loadedSkill?.source).toBe('harness-skills')
    expect(loadedSkill?.rawContent).toBe(serverSkillMd)
    expect(loadedSkill?.methodBody).toContain('safe_margin_ratio >= 0.06')

    const kbClausePath = join(paths.root, 'knowledge', 'sage_pack', 'general-listing-compliance-pack', 'clauses', 'baseline.md')
    expect(readFileSync(kbClausePath, 'utf8')).toBe(kbClauseMd)
    const kbs = readKnowledgeBases(paths.root)
    expect(kbs.state).toBe('read')
    if (kbs.state === 'read') {
      const pack = kbs.bases.find((b) => b.accessPlanSource?.slug === 'general-listing-compliance-pack')
      expect(pack?.ownershipScope).toBe('sage_pack')
      expect(readKnowledgeEntries(paths.root, pack!.baseId)?.[0]?.content).toContain('不得低于 6.0%')
    }

    expect(readFileSync(join(paths.root, 'extensions', 'na-claim-lexicon-ext', 'lexicon', 'terms.json'), 'utf8')).toBe(extLexiconJson)
    expect(playbookStore.list().playbooks[0]?.steps[0]?.expertRef).toBe('AGT-030')

    const pointerJson = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8')) as Record<string, unknown>
    expect(pointerJson.activeSeatId).toBe('AGT-030')
    expect((await readActiveProfilePointer(paths))?.generation).toBe(activeGen)

    // partial_blocked must not write disabled "junk" automation definitions; the playbook
    // remains refuse-locked via the durable receipt queue.
    expect(confirmed.automations).toEqual([])
    expect(automationStore.read()?.definitions ?? []).toEqual([])
    const savedPlaybook = playbookStore.list().playbooks[0]!
    expect(await playbookStore.run({ playbookRef: savedPlaybook.playbookRef })).toEqual({
      state: 'refused',
      code: 'access-plan-partial-blocked',
    })
    expect(silentAutomationDispatched).toBe(false)

    expect(postedReceipts).toHaveLength(1)
    const receiptItems = postedReceipts[0]!.items as Array<{ slug: string; state: string }>
    const validFourStates = new Set(['succeeded', 'failed', 'pending', 'unknown'])
    for (const item of receiptItems) expect(validFourStates.has(item.state)).toBe(true)
    expect(new Map(receiptItems.map((i) => [i.slug, i.state]))).toEqual(new Map([
      ['claim-margin-auditor', 'succeeded'],
      ['general-listing-compliance-pack', 'succeeded'],
      ['na-claim-lexicon-ext', 'succeeded'],
      ['creative-compliance-workbench', 'succeeded'],
      ['public-review-collector-service', 'pending'],
      ['content-review', 'pending'],
    ]))
  })

  it('Test 4 (B-09 / TKT-F4-04): writes back real .xlsx via 55b (sha256_after !== sha256_before, UndoWritebackStack +1) and restores 100% byte-for-byte sha256_rolled_back === sha256_before on one-click 16c rollback', async () => {
    const tempBase = mkdtempSync(join(tmpdir(), 'sage-f4-e2e-t4-'))
    const workspaceRoot = join(tempBase, 'workspace-xlsx')
    const dataRoot = join(tempBase, 'sage-root')
    mkdirSync(workspaceRoot, { recursive: true })
    mkdirSync(join(dataRoot, 'matter-links'), { recursive: true })
    cleanups.push(() => rmSync(tempBase, { recursive: true, force: true }))
    writeFileSync(join(dataRoot, 'matter-links/workspace-paths.json'), JSON.stringify({ 'ws-f4-xlsx': workspaceRoot }), 'utf8')

    const sharedStrings = ['单价', '净利率', '预估销量'] as const
    const beforeBytes = buildOoxmlWorkbook(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$24.90</v></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>21.5%</v></c></row>'
      + '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>320</v></c><c r="C3"><f>B3*2</f><v>640</v></c></row>',
      sharedStrings,
    )
    const draftBytes = buildOoxmlWorkbook(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$29.90</v></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>26.8%</v></c></row>'
      + '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>410</v></c><c r="C3"><f>B3*3</f><v>1230</v></c></row>',
      sharedStrings,
    )
    const targetXlsx = join(workspaceRoot, 'margin-sheet.xlsx')
    writeFileSync(targetXlsx, beforeBytes)
    writeFileSync(join(workspaceRoot, 'margin-sheet.draft.xlsx'), draftBytes)

    const sha256Before = rawSha256Prefixed(readFileSync(targetXlsx))
    const wiring = createExcelDiffWiring({
      dataRoot, parentWindow: () => null,
      trustedWorkspaceRoot: (matterRef) => (matterRef === 'm-f4-xlsx' ? workspaceRoot : undefined),
      artifactOf: () => undefined,
    })
    const callerBinding = { correlation: 'f4-e2e:t4' }
    const providers = createUnavailableFirstService(null, {
      excelDiffReview: createExcelDiffReviewRunner({
        callerBinding,
        framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
        excelDiffLocal: wiring.providers.excelDiffLocal,
      }),
      excelDiffConfirm: wiring.providers.excelDiffConfirm,
    })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const reqInit: RequestInit = { method: init?.method ?? 'GET' }
      if (init?.headers !== undefined) reqInit.headers = init.headers
      if (init?.body !== undefined && init?.body !== null) reqInit.body = init.body
      return handleSageServiceRequest(new Request(`dsh-app://app${String(input)}`, reqInit), { callerBinding, providers } as never)
    }))

    expect(await listDesktopExcelWritebackSnapshots({ workspaceId: 'ws-f4-xlsx', matterRef: 'm-f4-xlsx' }))
      .toEqual({ state: 'snapshots-listed', snapshots: [] })

    const opened = await openDesktopExcelDiff({ matterRef: 'm-f4-xlsx', path: 'margin-sheet.xlsx' })
    expect(opened.state).toBe('opened')
    if (opened.state !== 'opened') return
    expect((await confirmDesktopExcelDiff(opened.review.reviewId)).state).toBe('written')

    const sha256After = rawSha256Prefixed(readFileSync(targetXlsx))
    expect(sha256After).not.toBe(sha256Before)

    const afterStack = await listDesktopExcelWritebackSnapshots({ workspaceId: 'ws-f4-xlsx', matterRef: 'm-f4-xlsx' })
    expect(afterStack.state).toBe('snapshots-listed')
    if (afterStack.state !== 'snapshots-listed') return
    expect(afterStack.snapshots).toHaveLength(1)

    const wsEntry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-f4-xlsx', path: workspaceRoot, title: 'Margin Workbook Workspace',
      sessionCount: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z',
    }
    const matterList: DesktopMatterList = { state: 'read', code: null, counts: { action: 0, inProgress: 1, acceptance: 0 }, items: [] }
    const matterLinks: DesktopMatterLinks = {
      state: 'read', code: null,
      links: [{ matterRef: 'm-f4-xlsx', workspaceRef: 'ws-f4-xlsx', workspacePath: workspaceRoot, linkedAt: '2026-12-01T00:00:00.000Z', isDefault: true }],
    }
    const host = await mountUi(createElement(WorkspaceDetailView, {
      entry: wsEntry, activeTab: 'files', onSelectTab: vi.fn(), onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(), onEditWorkspace: vi.fn(), onRemoveWorkspace: vi.fn(),
      matterList, matterLinks, activeMatterRef: null, onOpenMatter: vi.fn(),
      listFiles: async () => ({ state: 'read', truncated: false, entries: [{ name: 'margin-sheet.xlsx', path: 'margin-sheet.xlsx' }] }),
    }))
    await flushUi()

    const stackSection = host.querySelector('section[aria-label="撤销写回堆栈"]')!
    expect(stackSection.textContent).toContain('1 条可回滚')
    await act(async () => { stackSection.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click() })
    await flushUi()
    await act(async () => { stackSection.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 margin-sheet.xlsx"]')?.click() })
    await flushUi()

    const rolledBackBytes = readFileSync(targetXlsx)
    const sha256RolledBack = rawSha256Prefixed(rolledBackBytes)
    expect(sha256RolledBack).toBe(sha256Before)
    expect(rolledBackBytes.equals(beforeBytes)).toBe(true)
    expect(stackSection.textContent).toContain('已全部回滚（1）')
  })
})
