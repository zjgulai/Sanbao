import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import type { TokenVault } from '../src/main/authority/token-vault.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import {
  STORE_UPLOAD_MAX_FILE_BYTES,
  SYNTHETIC_BENCHMARK_URL,
  computeDocumentRevisionId,
  parseLocalReviewSampleBytes,
  validateStoreUploadBatch,
  validateStoreUploadFile,
} from '../src/main/commerce/store-files-and-deliverables.js'
import { readXlsxWorkbook } from '../src/main/files/ooxml.js'

const ACCOUNT_UUID = '11111111-2222-4333-8444-555555555555'
const DRAFT_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SENTIMENT_RUN_ID = 'R100000101'
const AUDIT_RUN_ID = 'R200000202'

function makeScopedJwt(scope = 'openid profile desktop.store'): string {
  const b64u = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
  return `${b64u({ alg: 'EdDSA', typ: 'JWT' })}.${b64u({ sub: 'u-f4', scope, exp: 4_102_444_800 })}.sig`
}

function makePngBytes(payloadSize = 64): Uint8Array {
  const out = new Uint8Array(8 + payloadSize)
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  for (let i = 8; i < out.byteLength; i += 1) out[i] = (i * 17) & 0xff
  return out
}

function makeJpegBytes(payloadSize = 48): Uint8Array {
  const out = new Uint8Array(3 + payloadSize)
  out.set([0xff, 0xd8, 0xff], 0)
  for (let i = 3; i < out.byteLength; i += 1) out[i] = (i * 31) & 0xff
  return out
}

function makeWebpBytes(payloadSize = 36): Uint8Array {
  const out = new Uint8Array(12 + payloadSize)
  out.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0)
  for (let i = 12; i < out.byteLength; i += 1) out[i] = (i * 13) & 0xff
  return out
}

function buildMinimalReviewXlsx(reviewCount: number): Uint8Array {
  const rowXml: string[] = [
    '<row r="1"><c r="A1" t="inlineStr"><is><t>rating</t></is></c><c r="B1" t="inlineStr"><is><t>date</t></is></c><c r="C1" t="inlineStr"><is><t>text</t></is></c></row>',
  ]
  for (let i = 1; i <= reviewCount; i += 1) {
    const r = String(i + 1)
    rowXml.push(
      `<row r="${r}"><c r="A${r}"><v>5</v></c><c r="B${r}" t="inlineStr"><is><t>2026-12-15</t></is></c><c r="C${r}" t="inlineStr"><is><t>Sample review #${String(i)} for SYN0000101</t></is></c></row>`,
    )
  }
  const contentTypes = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
  const rootRels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
  const workbook = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Reviews" sheetId="1" r:id="rId1"/></sheets></workbook>'
  const wbRels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml.join('')}</sheetData></worksheet>`
  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(wbRels),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  })
}

async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

function createStubVault(token: string): TokenVault {
  const lease = { sessionRef: 'sess-f4', epoch: 1 }
  return {
    state: () => 'unlocked',
    sessionLease: () => lease,
    identitySession: () => ({ identityHandle: 'id-f4', issuer: 'https://auth.sagegogo.com' }),
    refreshMaterial: () => ({ accessToken: token, refreshToken: 'rt-f4', expiresAtMs: Date.now() + 3_600_000 }),
    store: () => lease,
    rotate: () => lease,
    clear: () => undefined,
  } as unknown as TokenVault
}

const cleanups: Array<() => Promise<void> | void> = []
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()
    await fn?.()
  }
})

describe('Wave F4 Store Workflows, Multipart File Uploads, C6 Review Gate & Workspace Deliverables', () => {
  it('validates upload file bounds, magic bytes, and local CSV/XLSX 3-tier review samples', () => {
    expect(validateStoreUploadBatch([]).ok).toBe(false)
    const twentyOne = Array.from({ length: 21 }, (_, idx) => ({ filename: `p-${String(idx)}.png`, bytes: makePngBytes(12) }))
    expect(validateStoreUploadBatch(twentyOne).ok).toBe(false)
    expect(validateStoreUploadFile({ filename: 'empty.png', bytes: new Uint8Array(0) }).ok).toBe(false)
    expect(validateStoreUploadFile({ filename: 'huge.png', bytes: new Uint8Array(STORE_UPLOAD_MAX_FILE_BYTES + 1) }).ok).toBe(false)
    expect(validateStoreUploadFile({ filename: 'spoof.png', bytes: Buffer.from('not-an-image', 'utf8') }).ok).toBe(false)
    expect(validateStoreUploadFile({ filename: 'mismatch.jpg', bytes: makePngBytes(16) }).ok).toBe(false)

    expect(validateStoreUploadFile({ filename: 'ok.png', bytes: makePngBytes(16) })).toMatchObject({ ok: true, contentType: 'image/png' })
    expect(validateStoreUploadFile({ filename: 'ok.jpg', bytes: makeJpegBytes(16) })).toMatchObject({ ok: true, contentType: 'image/jpeg' })
    expect(validateStoreUploadFile({ filename: 'ok.webp', bytes: makeWebpBytes(16) })).toMatchObject({ ok: true, contentType: 'image/webp' })

    const csv12 = ['rating,date,text', ...Array.from({ length: 12 }, (_, idx) => `4,2026-12-18,"Review ${String(idx + 1)}"`)].join('\n')
    const tierInsufficient = parseLocalReviewSampleBytes({
      filename: 'sample-12.csv',
      bytes: Buffer.from(csv12, 'utf8'),
      days: 30,
      nowMs: Date.parse('2026-12-20T00:00:00Z'),
    })
    expect(tierInsufficient).toMatchObject({
      ok: true,
      data: { validReviews: 12, tier: 'insufficient', suggest90Days: true, productRef: SYNTHETIC_BENCHMARK_URL },
    })

    const xlsx35 = buildMinimalReviewXlsx(35)
    const tierLow = parseLocalReviewSampleBytes({
      filename: 'sample-35.xlsx',
      bytes: xlsx35,
      days: 90,
      nowMs: Date.parse('2026-12-20T00:00:00Z'),
    })
    expect(tierLow).toMatchObject({ ok: true, data: { validReviews: 35, tier: 'low', suggest90Days: false } })

    const xlsx55 = buildMinimalReviewXlsx(55)
    const tierOk = parseLocalReviewSampleBytes({
      filename: 'sample-55.xlsx',
      bytes: xlsx55,
      days: 90,
      nowMs: Date.parse('2026-12-20T00:00:00Z'),
    })
    expect(tierOk).toMatchObject({ ok: true, data: { validReviews: 55, tier: 'ok', suggest90Days: false } })
  })

  it('executes real node:http multipart /files upload, content-review .xlsx landing, occurrence replacement, sentiment 3-deliverables landing, C6 gate, and getAccessPlanArtifact', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sage-f4-store-e2e-'))
    const sageRoot = join(tempDir, 'sage-root')
    const workspaceRoot = join(tempDir, 'bound-workspace')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(workspaceRoot, { recursive: true })
    cleanups.push(() => { rmSync(tempDir, { recursive: true, force: true }) })

    const listingFile = join(workspaceRoot, 'listing.md')
    const initialListing = '# Breast Pump Kit\n- 100% 医疗级无菌材质\n- Quiet motor for daily use\n'
    writeFileSync(listingFile, initialListing, 'utf8')
    const initialRevisionId = computeDocumentRevisionId(initialListing)

    const uploadedFiles: Array<{
      readonly id: string
      readonly purpose: string
      readonly filename: string
      readonly contentType: string
      readonly byteLength: number
      readonly magicHead: readonly number[]
      readonly billingAccount: string
    }> = []
    const quotePayloads: Array<Record<string, unknown>> = []
    let draftReviewed = false
    const seenPaths: string[] = []

    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      seenPaths.push(`${req.method ?? 'GET'} ${url.pathname}`)
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(body))
      }

      if (url.pathname === '/deliverables/report.md') {
        res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' })
        res.end(`# Sentiment Report (${SYNTHETIC_BENCHMARK_URL})\n\nClustered 64 verified reviews.\n`)
        return
      }
      if (url.pathname === '/deliverables/reviews.csv') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' })
        res.end(`review_id,rating,source_url,text\n"r-1",5,"${SYNTHETIC_BENCHMARK_URL}","Quiet and easy to clean"\n`)
        return
      }
      if (url.pathname === '/deliverables/topics.csv') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' })
        res.end('topic,sentiment,count\n"Cleaning ease","positive",38\n')
        return
      }

      if (url.pathname === '/api/desktop/store/accounts') {
        json(200, {
          accounts: [{ id: ACCOUNT_UUID, name: '个人主账户', kind: 'personal', role: 'owner', status: 'active', available_credits: 1200 }],
        })
        return
      }

      if (url.pathname === '/api/desktop/store/access-plans/AP-20261221-ABCD12/artifacts/voc-sentiment-cluster') {
        expect(req.headers.authorization).toMatch(/^Bearer /u)
        expect(req.headers['x-billing-account']).toBe(ACCOUNT_UUID)
        json(200, {
          plan_code: 'AP-20261221-ABCD12',
          artifact_delivery: { delivery_mode: 'atomic_skill_bundle', artifact_sha256: 'c'.repeat(64) },
          bundle: { slug: 'voc-sentiment-cluster', skill_md: '# Skill Body\n' },
        })
        return
      }

      if (url.pathname === '/api/desktop/store/files' && req.method === 'POST') {
        const contentType = String(req.headers['content-type'] ?? '')
        const boundaryMatch = /boundary=([^\s;]+)/u.exec(contentType)
        if (boundaryMatch === null) {
          json(400, { error: { code: 'INPUT_INVALID' } })
          return
        }
        const raw = await readRawBody(req)
        const latin = raw.toString('latin1')
        const boundaryToken = `--${boundaryMatch[1]!}`
        const parts = latin.split(boundaryToken).slice(1, -1)
        let purpose = ''
        let filename = ''
        let partContentType = ''
        let fileBytes = Buffer.alloc(0)
        for (const part of parts) {
          const trimmed = part.startsWith('\r\n') ? part.slice(2) : part
          const sep = trimmed.indexOf('\r\n\r\n')
          if (sep < 0) continue
          const headerBlock = trimmed.slice(0, sep)
          const bodyLatin = trimmed.slice(sep + 4, trimmed.endsWith('\r\n') ? trimmed.length - 2 : trimmed.length)
          if (headerBlock.includes('name="purpose"')) {
            purpose = bodyLatin.trim()
          } else if (headerBlock.includes('name="file"')) {
            const fnMatch = /filename="([^"]+)"/u.exec(headerBlock)
            const ctMatch = /Content-Type:\s*([^\r\n]+)/iu.exec(headerBlock)
            filename = fnMatch?.[1] ?? 'unknown'
            partContentType = ctMatch?.[1]?.trim() ?? ''
            fileBytes = Buffer.from(bodyLatin, 'latin1')
          }
        }
        const id = `33333333-3333-4333-8333-${String(uploadedFiles.length + 1).padStart(12, '0')}`
        uploadedFiles.push({
          id,
          purpose,
          filename,
          contentType: partContentType,
          byteLength: fileBytes.byteLength,
          magicHead: [...fileBytes.subarray(0, 4)],
          billingAccount: String(req.headers['x-billing-account'] ?? ''),
        })
        json(201, {
          file: {
            id,
            filename,
            size: fileBytes.byteLength,
            content_type: partContentType,
            expires_at: '2026-12-22T00:00:00Z',
          },
        })
        return
      }

      if (url.pathname === '/api/desktop/store/quotes' && req.method === 'POST') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8')) as Record<string, unknown>
        quotePayloads.push(body)
        const wf = String(body.workflow ?? 'user-sentiment-analysis')
        json(201, {
          quote: {
            quote_id: wf === 'content-review' ? 'QCR101' : 'QSA101',
            workflow: wf,
            ...(typeof body.category === 'string' ? { category: body.category } : {}),
            units: Array.isArray(body.file_ids) ? body.file_ids.length : 1,
            unit_price: wf === 'content-review' ? 20 : 200,
            trial_units: wf === 'content-review' ? 1 : 0,
            paid_units: wf === 'content-review' ? 2 : 1,
            max_credits: wf === 'content-review' ? 40 : 200,
            beta: false,
            blocked: null,
            summary: wf === 'content-review' ? '3 张图片预审（含免费抵扣 1 张）' : 'SYN0000101 近 90 天评论情绪分析',
          },
        })
        return
      }

      const port = (server.address() as AddressInfo).port
      const sentimentRunPayload = {
        run_id: SENTIMENT_RUN_ID,
        workflow: 'user-sentiment-analysis',
        workflow_name_zh: '用户情绪分析',
        state: 'delivered',
        sample_size: 64,
        sample_tier: 'ok',
        failure_code: '',
        charged: 200,
        beta: false,
        appeal_deadline: '2026-12-25T00:00:00Z',
        finished_at: '2026-12-21T03:00:00Z',
        deliverables: [
          { kind: 'report', filename: 'sentiment-report.md', size: 80, url: `http://127.0.0.1:${String(port)}/deliverables/report.md` },
          { kind: 'reviews', filename: 'reviews.csv', size: 96, url: `http://127.0.0.1:${String(port)}/deliverables/reviews.csv` },
          { kind: 'topics', filename: 'topic-coding.csv', size: 52, url: `http://127.0.0.1:${String(port)}/deliverables/topics.csv` },
        ],
      }

      const auditRunPayload = {
        run_id: AUDIT_RUN_ID,
        workflow: 'content-review',
        workflow_name_zh: '商品内容合规预审',
        state: 'delivered',
        sample_size: null,
        sample_tier: '',
        failure_code: '',
        charged: 20,
        beta: false,
        appeal_deadline: '2026-12-25T00:00:00Z',
        finished_at: '2026-12-21T03:05:00Z',
        deliverables: [],
        summary_csv: { zh: 'https://sagegogo.com/dl/summary-zh.csv', en: null },
        unit_rows: [
          {
            position: 1,
            unit_id: 'u1',
            filename: 'pump-claim.png',
            state: 'reviewed',
            billable: true,
            free: false,
            items: [{
              item_no: '1',
              category: 'legal',
              verdict: 'not_compliant',
              rule_ref: { control_code: 'CLAIM-MED-01' },
              explanation: { zh: '禁止使用医疗级无菌绝对化用语' },
              suggestion: { zh: '食品接触级清洁材质' },
              location: {
                kind: 'text_span',
                quote: '100% 医疗级无菌材质',
                file_path: 'listing.md',
                start_line: 2,
                end_line: 2,
                revision_id: initialRevisionId,
              },
            }],
          },
          {
            position: 2,
            unit_id: 'u2',
            filename: 'blurry-bg.jpg',
            state: 'no_content',
            billable: false,
            free: false,
            reason: '纯背景无文字主体',
            items: [],
          },
          {
            position: 3,
            unit_id: 'u3',
            filename: 'motor-spec.webp',
            state: 'reviewed',
            billable: true,
            free: true,
            items: [],
          },
        ],
      }

      if (url.pathname === '/api/desktop/store/runs' && req.method === 'POST') {
        const body = JSON.parse((await readRawBody(req)).toString('utf8')) as { quote_id?: string }
        json(201, { run: body.quote_id === 'QCR101' ? auditRunPayload : sentimentRunPayload })
        return
      }
      if (url.pathname === '/api/desktop/store/runs' && req.method === 'GET') {
        json(200, { items: [sentimentRunPayload, auditRunPayload] })
        return
      }
      if (url.pathname === `/api/desktop/store/runs/${SENTIMENT_RUN_ID}`) {
        json(200, { run: sentimentRunPayload })
        return
      }
      if (url.pathname === `/api/desktop/store/runs/${AUDIT_RUN_ID}`) {
        json(200, { run: auditRunPayload })
        return
      }
      if (url.pathname === `/api/desktop/store/runs/${SENTIMENT_RUN_ID}/drafts`) {
        json(200, {
          drafts: [{
            draft_id: DRAFT_UUID,
            insight_key: 'narrative',
            expert_id: 'AGT-030',
            state: draftReviewed ? 'reviewed_ready' : 'lvh_reviewing',
            title: '吸奶器清洁卖点草稿',
            can_copy: draftReviewed,
          }],
          handoffs: [{ key: 'narrative', expert_id: 'AGT-030', expert_name: '叙事', label: '品牌叙事', gated: true }],
        })
        return
      }
      if (
        url.pathname === `/api/desktop/store/drafts/${DRAFT_UUID}/copy`
        || url.pathname === `/api/desktop/store/drafts/${DRAFT_UUID}/export`
      ) {
        if (!draftReviewed) {
          json(403, { error: { code: 'REVIEW_REQUIRED', message: '律衡复核通过前禁止复制或导出' } })
          return
        }
        json(200, {
          draft: {
            draft_id: DRAFT_UUID,
            title: '吸奶器清洁卖点草稿',
            body: `# 已复核卖点草稿\n\n基准样本：${SYNTHETIC_BENCHMARK_URL}\n`,
            expert_id: 'AGT-030',
            state: 'reviewed_ready',
          },
        })
        return
      }
      json(404, { error: { code: 'NOT_FOUND' } })
    })

    await new Promise<void>((resolveListen) => { server.listen(0, '127.0.0.1', () => resolveListen()) })
    cleanups.push(() => new Promise<void>((resolveClose) => { server.close(() => resolveClose()) }))
    const port = (server.address() as AddressInfo).port
    const localBase = `http://127.0.0.1:${String(port)}`

    const forwardFetch = (targetUrl: string, init: RequestInit) =>
      fetch(targetUrl.replace('https://sagegogo.com', localBase), init)

    // 1. Direct DesktopStoreClient seam verification for @f4-access-plan
    const directClient = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => makeScopedJwt('openid desktop.store'),
      billingAccountId: () => ACCOUNT_UUID,
      rootGeneration: () => 1,
      fetchImpl: forwardFetch,
    })
    const artifactOutcome = await directClient.getAccessPlanArtifact('AP-20261221-ABCD12', 'voc-sentiment-cluster')
    expect(artifactOutcome).toEqual({
      state: 'read',
      data: {
        plan_code: 'AP-20261221-ABCD12',
        artifact_delivery: { delivery_mode: 'atomic_skill_bundle', artifact_sha256: 'c'.repeat(64) },
        bundle: { slug: 'voc-sentiment-cluster', skill_md: '# Skill Body\n' },
      },
    })

    const unscopedClient = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => makeScopedJwt('openid profile'),
      billingAccountId: () => ACCOUNT_UUID,
      rootGeneration: () => 1,
      fetchImpl: forwardFetch,
    })
    expect(await unscopedClient.getAccessPlanArtifact('AP-20261221-ABCD12', 'voc-sentiment-cluster'))
      .toEqual({ state: 'refused', code: 'desktop-token-scope-denied' })

    // 2. Full sealed `/.sage/cloud-commerce` session service wiring
    const rootEligibility = createRootEligibility()
    rootEligibility.activate(sageRoot)
    const sessionSvc = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://sagegogo.com' },
      sageRoot,
      resolveWorkspaceRoot: () => workspaceRoot,
      vault: createStubVault(makeScopedJwt('openid desktop.store')),
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      rootEligibility,
      openExternal: async () => undefined,
      fetchImpl: forwardFetch,
    })
    const providers = createUnavailableFirstService(null, {
      cloudCommerceRead: (q) => sessionSvc.read(q),
      cloudCommerceAction: (a) => sessionSvc.action(a),
    })
    const postAction = async (payload: Record<string, unknown>) => {
      const resp = await handleSageServiceRequest(
        new Request('dsh-app://app/.sage/cloud-commerce', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        }),
        { callerBinding: { correlation: 'cloud:f4-e2e' }, providers },
      )
      return { status: resp.status, json: (await resp.json()) as Record<string, unknown> }
    }
    const getResource = async (query: string) => {
      const resp = await handleSageServiceRequest(
        new Request(`dsh-app://app/.sage/cloud-commerce${query}`, { method: 'GET' }),
        { callerBinding: { correlation: 'cloud:f4-e2e' }, providers },
      )
      return { status: resp.status, json: (await resp.json()) as Record<string, unknown> }
    }

    // 3. TKT-F4-02: Real binary multipart uploads (including >1800B chunked transfer under 4KB route cap + disk batch)
    const largePng = makePngBytes(3800)
    const chunk0 = Buffer.from(largePng.subarray(0, 1800)).toString('base64')
    const chunk1 = Buffer.from(largePng.subarray(1800, 3600)).toString('base64')
    const chunk2 = Buffer.from(largePng.subarray(3600)).toString('base64')
    expect((await postAction({
      action: 'store-upload-chunk', transferId: 'tx-png-1', filename: 'pump-claim.png', chunkIndex: 0, totalChunks: 3, base64Chunk: chunk0,
    })).json).toMatchObject({ state: 'read', data: { staged: true, receivedChunks: 1 } })
    expect((await postAction({
      action: 'store-upload-chunk', transferId: 'tx-png-1', filename: 'pump-claim.png', chunkIndex: 1, totalChunks: 3, base64Chunk: chunk1,
    })).json).toMatchObject({ state: 'read', data: { staged: true, receivedChunks: 2 } })
    const finalChunkRes = await postAction({
      action: 'store-upload-chunk', transferId: 'tx-png-1', filename: 'pump-claim.png', chunkIndex: 2, totalChunks: 3, base64Chunk: chunk2,
    })
    expect(finalChunkRes.json).toMatchObject({
      state: 'read',
      data: { staged: false, file: { filename: 'pump-claim.png', size: largePng.byteLength, content_type: 'image/png' } },
    })

    const jpgDiskPath = join(tempDir, 'blurry-bg.jpg')
    const webpDiskPath = join(tempDir, 'motor-spec.webp')
    writeFileSync(jpgDiskPath, makeJpegBytes(90))
    writeFileSync(webpDiskPath, makeWebpBytes(90))
    const batchUploadRes = await postAction({ action: 'store-upload-files', filePaths: [jpgDiskPath, webpDiskPath] })
    expect(batchUploadRes.json).toMatchObject({ state: 'read' })

    expect(uploadedFiles).toHaveLength(3)
    expect(uploadedFiles.map((u) => [u.purpose, u.filename, u.contentType, u.billingAccount])).toEqual([
      ['input', 'pump-claim.png', 'image/png', ACCOUNT_UUID],
      ['input', 'blurry-bg.jpg', 'image/jpeg', ACCOUNT_UUID],
      ['input', 'motor-spec.webp', 'image/webp', ACCOUNT_UUID],
    ])
    expect(uploadedFiles[0]?.byteLength).toBe(largePng.byteLength)

    // Feed real file_ids into generalized store-quote (verifying UI count fields are stripped on wire)
    const allFileIds = uploadedFiles.map((u) => u.id)
    const crQuote = await postAction({
      action: 'store-quote',
      workflow: 'content-review',
      category: '吸奶器',
      fileIds: allFileIds,
      imageCount: 3,
    })
    expect(crQuote.json).toMatchObject({ state: 'read', data: { quote_id: 'QCR101', workflow: 'content-review', max_credits: 40 } })
    expect(quotePayloads[0]).toEqual({ workflow: 'content-review', category: '吸奶器', file_ids: allFileIds, lang: 'zh' })

    // Start content-review run -> auto-lands .xlsx Audit Summary Workbook & verifies OOXML workbook cells
    const crStart = await postAction({ action: 'store-start', quoteId: 'QCR101' })
    expect(crStart.json).toMatchObject({ state: 'read', data: { run_id: AUDIT_RUN_ID, state: 'delivered' } })
    const auditXlsxPath = join(workspaceRoot, 'deliverables', AUDIT_RUN_ID, `audit-summary-${AUDIT_RUN_ID}.xlsx`)
    expect(existsSync(auditXlsxPath)).toBe(true)
    const parsedWorkbook = readXlsxWorkbook(readFileSync(auditXlsxPath))
    expect(parsedWorkbook.state).toBe('read')
    if (parsedWorkbook.state === 'read') {
      const values = [...parsedWorkbook.sheets[0]!.cells.values()].map((c) => c.value)
      expect(values).toContain('不符合')
      expect(values).toContain('无法判断·未计费')
      expect(values).toContain('符合')
      expect(values).toContain('CLAIM-MED-01')
      expect(values).toContain('原文：100% 医疗级无菌材质')
    }

    // 4. TKT-F4-02: occurrenceRefs + revisionId edit-draft replacement stays amber awaiting_revision_receipt until confirmed
    const staleAttempt = await postAction({
      action: 'store-apply-review-replacement',
      runId: AUDIT_RUN_ID,
      proposalId: 'u1-1',
      filePath: 'listing.md',
      revisionId: 'rev-000000000000',
      replacementText: '食品接触级清洁材质',
      occurrenceRefs: [{ filePath: 'listing.md', revisionId: 'rev-000000000000', startLine: 2, endLine: 2, exactQuote: '100% 医疗级无菌材质' }],
    })
    expect(staleAttempt.json).toEqual({ state: 'refused', code: 'REVISION_MISMATCH' })

    const stagedEdit = await postAction({
      action: 'store-apply-review-replacement',
      runId: AUDIT_RUN_ID,
      proposalId: 'u1-1',
      filePath: 'listing.md',
      revisionId: initialRevisionId,
      replacementText: '食品接触级清洁材质',
      ruleCitation: 'CLAIM-MED-01',
      occurrenceRefs: [{ filePath: 'listing.md', revisionId: initialRevisionId, startLine: 2, endLine: 2, exactQuote: '100% 医疗级无菌材质' }],
    })
    expect(stagedEdit.json).toMatchObject({
      state: 'read',
      data: {
        proposalId: 'u1-1',
        filePath: 'listing.md',
        basedRevisionId: initialRevisionId,
        status: 'awaiting_revision_receipt',
        newRevisionId: null,
      },
    })
    // Live file is NOT mutated while awaiting_revision_receipt!
    expect(readFileSync(listingFile, 'utf8')).toBe(initialListing)

    const editDraftId = String((stagedEdit.json.data as { draftId: string }).draftId)
    const confirmedEdit = await postAction({
      action: 'store-confirm-review-replacement',
      draftId: editDraftId,
      expectedRevisionId: initialRevisionId,
    })
    const updatedListing = readFileSync(listingFile, 'utf8')
    const expectedNewRev = computeDocumentRevisionId(updatedListing)
    expect(updatedListing).toContain('食品接触级清洁材质')
    expect(updatedListing).not.toContain('100% 医疗级无菌材质')
    expect(confirmedEdit.json).toMatchObject({
      state: 'read',
      data: { draftId: editDraftId, basedRevisionId: initialRevisionId, newRevisionId: expectedNewRev, status: 'confirmed' },
    })
    expect(expectedNewRev).not.toBe(initialRevisionId)

    // 5. TKT-F4-01: Sentiment run delivery -> atomic 3-deliverable landing + 54 成果 ledger projection
    const saQuote = await postAction({
      action: 'store-quote',
      workflow: 'user-sentiment-analysis',
      productRef: SYNTHETIC_BENCHMARK_URL,
      days: 90,
    })
    expect(saQuote.json).toMatchObject({ state: 'read', data: { quote_id: 'QSA101' } })
    const saStart = await postAction({ action: 'store-start', quoteId: 'QSA101' })
    expect(saStart.json).toMatchObject({ state: 'read', data: { run_id: SENTIMENT_RUN_ID, state: 'delivered' } })

    const sentimentDir = join(workspaceRoot, 'deliverables', SENTIMENT_RUN_ID)
    expect(readdirSync(sentimentDir).sort()).toEqual(['reviews.csv', 'sentiment-report.md', 'topic-coding.csv'])
    expect(readFileSync(join(sentimentDir, 'sentiment-report.md'), 'utf8')).toContain('SYN0000101')
    expect(readFileSync(join(sentimentDir, 'reviews.csv'), 'utf8')).toContain('Quiet and easy to clean')
    expect(readFileSync(join(sentimentDir, 'topic-coding.csv'), 'utf8')).toContain('Cleaning ease')

    const runsLibrary = await getResource('?resource=store-runs')
    expect(runsLibrary.json).toMatchObject({ state: 'read' })
    const libraryItems = runsLibrary.json.data as Array<{ run_id: string; workspace_files?: Array<{ relative_path: string }> }>
    const saItem = libraryItems.find((r) => r.run_id === SENTIMENT_RUN_ID)
    const crItem = libraryItems.find((r) => r.run_id === AUDIT_RUN_ID)
    expect(saItem?.workspace_files?.map((f) => f.relative_path).sort()).toEqual([
      `deliverables/${SENTIMENT_RUN_ID}/reviews.csv`,
      `deliverables/${SENTIMENT_RUN_ID}/sentiment-report.md`,
      `deliverables/${SENTIMENT_RUN_ID}/topic-coding.csv`,
    ])
    expect(crItem?.workspace_files?.map((f) => f.relative_path)).toEqual([
      `deliverables/${AUDIT_RUN_ID}/audit-summary-${AUDIT_RUN_ID}.xlsx`,
    ])

    // 6. TKT-F4-01 C6 律衡 independent review gate (D-07: zero self-approve; 403 REVIEW_REQUIRED -> server reviewed_ready -> workspace export)
    const lockedDrafts = await getResource(`?resource=store-drafts&runId=${SENTIMENT_RUN_ID}`)
    expect(lockedDrafts.json).toMatchObject({
      state: 'read',
      data: { drafts: [{ draft_id: DRAFT_UUID, state: 'lvh_reviewing', can_copy: false }] },
    })
    expect((await postAction({ action: 'store-draft-export', draftId: DRAFT_UUID, format: 'copy' })).json)
      .toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })
    expect((await postAction({ action: 'store-draft-export', draftId: DRAFT_UUID, format: 'export' })).json)
      .toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })
    expect(existsSync(join(workspaceRoot, 'deliverables', 'drafts'))).toBe(false)

    // Server independently transitions draft to reviewed_ready; client refreshes store-drafts (never calling any self-approve path)
    draftReviewed = true
    const refreshedDrafts = await getResource(`?resource=store-drafts&runId=${SENTIMENT_RUN_ID}`)
    expect(refreshedDrafts.json).toMatchObject({
      state: 'read',
      data: { drafts: [{ draft_id: DRAFT_UUID, state: 'reviewed_ready', can_copy: true }] },
    })
    const exportedDraft = await postAction({ action: 'store-draft-export', draftId: DRAFT_UUID, format: 'export' })
    expect(exportedDraft.json).toMatchObject({
      state: 'read',
      data: {
        draft_id: DRAFT_UUID,
        state: 'reviewed_ready',
        workspaceFile: { relativePath: expect.stringMatching(/^deliverables\/drafts\/.+\.md$/u) },
      },
    })
    const draftRelPath = (exportedDraft.json.data as { workspaceFile: { relativePath: string } }).workspaceFile.relativePath
    expect(readFileSync(join(workspaceRoot, draftRelPath), 'utf8')).toContain(SYNTHETIC_BENCHMARK_URL)
    expect(seenPaths.some((p) => /\/drafts\/[^/]+\/(?:review|approve|replace|verify)/iu.test(p))).toBe(false)
  })
})
