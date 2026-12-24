/**
 * Shared local `127.0.0.1` ephemeral `node:http` mock servers and isolated temp `$SAGE_ROOT` /
 * temp `homeDir` builders for `wave-f5-full-product-8scenarios-e2e.spec.ts` (ADR-0702 / TKT-F5-02).
 * Zero fixture-UI harness imports, zero public HTTP calls, zero real host `~/Documents` access.
 */
import { createHash, createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'

import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import type { FileCandidateStatus } from '../../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../../src/appservice/route-skeleton.js'
import { canonicalJson } from '../../src/base/canonical-json.js'
import { createRootEligibility } from '../../src/base/root-eligibility.js'
import { ACCESS_PLAN_ENVELOPE_FORMAT, ACCESS_PLAN_SCHEMA_VERSION, ACCESS_PLAN_SIGNATURE_ALG, type AccessPlanItemWire } from '../../src/domain/access-plan-contracts.js'
import type { SageAppServiceOptions } from '../../src/main/app-service-options.js'
import type { SafeStorageCipherPort } from '../../src/main/authority/token-vault-persistence.js'
import { createTokenVault } from '../../src/main/authority/token-vault.js'
import { handleCommerceMcpMessage } from '../../src/main/commerce-mcp-server.js'
import { createCloudCommerceRunners } from '../../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../../src/main/commerce/cloud-commerce-session-service.js'
import type { createMainAccessPlanSessionHandlers } from '../../src/main/commerce/main-access-plan-wiring.js'
import { SYNTHETIC_BENCHMARK_URL } from '../../src/main/commerce/store-files-and-deliverables.js'
import { exportSagepack } from '../../src/main/knowledge/sagepack-bundle.js'
import { sha256Hex } from '../../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths, type SagePaths } from '../../src/profile/paths.js'
import { withProjectionReadTestAdmission } from '../support/projection-read-test-runner.js'
import type { CapturedLlmRequest, MockStreamingLlmServer } from '../support/wave-f2-mock-llm-rig.js'
import { SAGEPACK_TEST_KEY_V1 } from './sagepack-trust.js'

export const F5_PERSONAL_ACCOUNT_ID = '11111111-1111-4111-8111-000000000501'
export const F5_ENTERPRISE_ACCOUNT_ID = '22222222-2222-4222-8222-000000000502'
export const F5_SENTIMENT_DRAFT_ID = 'bbbbbbbb-cccc-4ddd-8eee-000000000504'
export const F5_RUN_SUB30_ID = 'R500000101'
export const F5_RUN_SENTIMENT_OK_ID = 'R500000102'
export const F5_RUN_CANCEL_ID = 'R500000201'
export const F5_RUN_AUDIT_XLSX_ID = 'R500000202'
export const F5_PLAN_ID = '99999999-aaaa-4bbb-8ccc-000000000506'
export const F5_PLAN_CODE = 'AP-20261221-F5E2E01'
export const F5_AP_HMAC_KEY = 'sage20-wave-f5-e2e-ap-hmac'
export const SAGE20_QUOTE_ALLOWED_WIRE_KEYS = new Set(['workflow', 'category', 'file_ids', 'lang', 'product_ref', 'review_window_days', 'diagnosis_input', 'account_ref', 'objective', 'platform', 'period_days', 'target_metric', 'report_rows', 'query', 'keywords', 'max_records', 'days', 'fields', 'category_scope', 'competitor_refs'])
export type CleanupRegistrar = (fn: () => void | Promise<void>) => void

export function createIsolatedF5Sandbox(prefix: string, registerCleanup: CleanupRegistrar, options?: { readonly emptyColdBoot?: boolean }): {
  readonly baseDir: string; readonly homeDir: string; readonly documentsDir: string; readonly root: string; readonly workspaceRoot: string; readonly paths: SagePaths
} {
  const baseDir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  registerCleanup(() => rmSync(baseDir, { recursive: true, force: true }))
  const homeDir = join(baseDir, 'home'), documentsDir = join(homeDir, 'Documents'), root = join(baseDir, 'sage-root'), workspaceRoot = join(baseDir, 'workspace-syn')
  for (const d of [homeDir, documentsDir, workspaceRoot]) mkdirSync(d, { recursive: true, mode: 0o700 })
  const paths = resolveSagePaths({ home: homeDir, platform: 'darwin', root })
  if (options?.emptyColdBoot !== true) {
    ensureSageDirectoriesSync(paths)
    for (const d of [join(root, 'sessions'), join(root, 'data', 'business-matter')]) mkdirSync(d, { recursive: true, mode: 0o700 })
  }
  return { baseDir, homeDir, documentsDir, root, workspaceRoot, paths }
}

export function makeMockSafeStorageCipher(available = true): SafeStorageCipherPort {
  const tag = Buffer.from('F5KEYCHAIN:')
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain: string) => Buffer.concat([tag, Buffer.from(plain, 'utf8')]),
    decryptString: (buf: Buffer) => {
      if (!buf.subarray(0, tag.byteLength).equals(tag)) throw new Error('cipher-tag-mismatch')
      return buf.subarray(tag.byteLength).toString('utf8')
    },
  }
}

export function scanDirForPlaintext(dir: string, needle: string): string[] {
  const hits: string[] = []
  const visit = (cur: string): void => {
    for (const entry of readdirSync(cur)) {
      const full = join(cur, entry), st = statSync(full)
      if (st.isDirectory()) visit(full)
      else if (st.isFile() && st.size <= 2 * 1024 * 1024 && readFileSync(full, 'utf8').includes(needle)) hits.push(full)
    }
  }
  if (existsSync(dir)) visit(dir)
  return hits
}

export function makeDesktopStoreBearerJwt(): string {
  const b64u = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
  return `${b64u({ alg: 'ES384', typ: 'at+jwt' })}.${b64u({ iss: 'https://auth.sagegogo.com/oidc', sub: 'usr_wave_f5_e2e', aud: 'https://api.store.sagegogo.com', scope: 'openid profile desktop.commerce.read desktop.store offline_access', exp: 4_102_444_800 })}.${Buffer.from('wave-f5-e2e-sig', 'utf8').toString('base64url')}`
}

export function makeDeterministicPngBytes(payloadSize: number, seed: number): Uint8Array {
  const out = new Uint8Array(8 + payloadSize)
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  for (let i = 8; i < out.byteLength; i += 1) out[i] = (i * seed + 29) & 0xff
  return out
}

export function buildOoxmlTestWorkbook(sheetXml: string, sharedStrings: readonly string[]): Buffer {
  return Buffer.from(zipSync({
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="利润核算" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst count="${String(sharedStrings.length)}" uniqueCount="${String(sharedStrings.length)}">${sharedStrings.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }, { mtime: new Date('2026-12-21T00:00:00.000Z') }))
}

export const sha256Prefixed = (bytes: Buffer): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

export async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks)
}

export function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const raw = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(raw)) }).end(raw)
}

export async function startLoopbackServer(registerCleanup: CleanupRegistrar, handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>): Promise<{ readonly baseUrl: string }> {
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve()) })
  registerCleanup(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return { baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}` }
}

export interface F5LocalLlmAndProbeServer extends MockStreamingLlmServer {
  readonly probeHits: Array<{ readonly auth: string | undefined; readonly status: number }>
  setAsyncReplyResolver(fn: (req: CapturedLlmRequest) => string | Promise<string>): void
}

export async function startF5LocalLlmAndProbeServer(
  registerCleanup: CleanupRegistrar,
  expectedApiKey = 'sk-f5-live-valid-key-200',
): Promise<F5LocalLlmAndProbeServer> {
  const requests: CapturedLlmRequest[] = []
  const probeHits: Array<{ readonly auth: string | undefined; readonly status: number }> = []
  let seq = 0
  let streamDelayMs = 10
  let resolver: (req: CapturedLlmRequest) => string | Promise<string> = (req) =>
    `已按席位规程完成 SYN0000101 核算回执（#${String(req.seq)}）`

  const server = createServer(async (req, res) => {
    const url = req.url ?? '/'
    if (req.method === 'GET' && url === '/v1/models') {
      const ok = req.headers.authorization === `Bearer ${expectedApiKey}`
      probeHits.push({ auth: req.headers.authorization, status: ok ? 200 : 401 })
      writeJson(res, ok ? 200 : 401, ok ? { object: 'list', data: [{ id: 'deepseek-chat' }] } : { error: { message: 'invalid api key' } })
      return
    }
    const rawBody = (await readRawBody(req)).toString('utf8')
    let parsed: Record<string, unknown> = {}
    try { parsed = JSON.parse(rawBody) as Record<string, unknown> } catch { writeJson(res, 400, { error: 'bad-json' }); return }
    const messages = Array.isArray(parsed.messages) ? (parsed.messages as ReadonlyArray<{ readonly role: string; readonly content: string }>) : []
    const sysFromMsgs = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
    const system = [typeof parsed.system === 'string' ? parsed.system : '', sysFromMsgs].filter(Boolean).join('\n')
    const tools = Array.isArray(parsed.tools)
      ? (parsed.tools as ReadonlyArray<Record<string, unknown>>).map((t) => {
          const fn = typeof t.function === 'object' && t.function !== null ? (t.function as Record<string, unknown>) : t
          return { name: String(fn.name ?? ''), ...(typeof fn.description === 'string' ? { description: fn.description } : {}) }
        })
      : []
    const captured: CapturedLlmRequest = {
      seq: ++seq, url, authorization: req.headers.authorization,
      model: typeof parsed.model === 'string' ? parsed.model : 'deepseek-chat',
      stream: parsed.stream === true, system, messages, tools, rawBody, aborted: false,
    }
    requests.push(captured)
    let settled = false
    const onAbort = (): void => { if (!settled) captured.aborted = true }
    req.on('aborted', onAbort)
    res.on('close', onAbort)

    const replyText = await resolver(captured)
    if (res.writableEnded || res.destroyed) return
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const mid = Math.max(1, Math.floor(replyText.length / 2))
    const chunk = (delta: string | null, finish: string | null) =>
      `data: ${JSON.stringify({ id: `chatcmpl-f5-${String(captured.seq)}`, object: 'chat.completion.chunk', choices: [{ index: 0, delta: delta === null ? {} : { role: 'assistant', content: delta }, finish_reason: finish }] })}\n\n`
    res.write(chunk(replyText.slice(0, mid), null))
    const timer = setTimeout(() => {
      if (settled || res.writableEnded || res.destroyed) return
      settled = true
      res.write(chunk(replyText.slice(mid), null))
      res.write(chunk(null, 'stop'))
      res.write('data: [DONE]\n\n')
      res.end()
    }, streamDelayMs)
    res.on('close', () => clearTimeout(timer))
  })

  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve()) })
  registerCleanup(() => new Promise<void>((resolve) => server.close(() => resolve())))
  return {
    server, baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    requests, probeHits, requestCount: () => requests.length,
    setStreamDelayMs: (ms) => { streamDelayMs = ms },
    setReplyResolver: (fn) => { resolver = fn },
    setAsyncReplyResolver: (fn) => { resolver = fn },
  }
}

export async function startF5LocalCommerceMcpServer(registerCleanup: CleanupRegistrar): Promise<{
  readonly mcpUrl: string
  readonly toolCalls: Array<{ readonly name: string; readonly arguments: Record<string, unknown> }>
}> {
  const toolCalls: Array<{ readonly name: string; readonly arguments: Record<string, unknown> }> = []
  const { baseUrl } = await startLoopbackServer(registerCleanup, async (req, res) => {
    const rpc = JSON.parse((await readRawBody(req)).toString('utf8') || '{}') as { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }
    if (rpc.method === 'tools/call' && typeof rpc.params?.name === 'string') {
      toolCalls.push({ name: rpc.params.name, arguments: rpc.params.arguments ?? {} })
    }
    writeJson(res, 200, handleCommerceMcpMessage(rpc) ?? { jsonrpc: '2.0', id: null, result: {} })
  })
  return { mcpUrl: `${baseUrl}/mcp`, toolCalls }
}

export function buildF5AccessPlanFixture() {
  const serverSkillMd = [
    '---', 'name: claim-margin-auditor', 'version: 1.0.0', 'description: 商品画面安全边距核查技能', 'permission_ceiling: read_only', '---',
    '', '# 商品画面安全边距核查技能', '', '## 执行规程', '1. 核对主视觉前景边界与四周留白阈值 `safe_margin_ratio >= 0.06`。',
  ].join('\n')
  const skillBundle = { slug: 'claim-margin-auditor', asset_kind: 'skill', pinned_version: '1.0.0', name: '商品画面安全边距核查技能', files: [{ path: 'SKILL.md', content: serverSkillMd }] }
  const skillSha = sha256Hex(Buffer.from(canonicalJson(skillBundle.files), 'utf8'))

  const kbClauseMd = '# 跨境主图与禁用宣称核查基线\n\n1. 主图四边安全留白比例不得低于 6.0%。\n'
  const kbPack = exportSagepack({ exportedAt: '2026-12-21T00:00:00Z', expert: { id: 'compliance-steward', name: '安界', role: '合规规则只读复核' }, sop: ['只读引用官方商品图文合规导则。'], toolsets: ['knowledge_readonly_retrieve'], approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only', 'sage_pack'] }, bundleId: 'general-listing-compliance-pack', artifactKind: 'knowledge_base', files: [{ path: 'clauses/baseline.md', content: kbClauseMd }] }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
  if (!kbPack.ok) throw new Error('kbPack export failed')
  const kbBundle = { slug: 'general-listing-compliance-pack', asset_kind: 'knowledge_base', pinned_version: '1.0.0', name: '通用图文合规规则包', ownershipScope: 'sage_pack', sagepackBundle: kbPack.bundle }
  const kbSha = sha256Hex(Buffer.from(canonicalJson(kbBundle.sagepackBundle), 'utf8'))

  const extLexiconJson = JSON.stringify({ region: 'NA', restricted: ['miracle cure'] })
  const extPack = exportSagepack({ exportedAt: '2026-12-21T00:00:00Z', expert: { id: 'glossary-helper', name: '译境', role: '多站点词表校验' }, sop: ['只读返回禁用宣称替换词表。'], toolsets: ['glossary_lookup'], approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only'] }, bundleId: 'na-claim-lexicon-ext', artifactKind: 'extension_package', files: [{ path: 'lexicon/terms.json', content: extLexiconJson }] }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
  if (!extPack.ok) throw new Error('extPack export failed')
  const extBundle = { slug: 'na-claim-lexicon-ext', asset_kind: 'extension_package', pinned_version: '1.0.0', name: '北美宣称词表扩展包', requiresHostRestart: false, sagepackBundle: extPack.bundle }
  const extSha = sha256Hex(Buffer.from(canonicalJson(extBundle.sagepackBundle), 'utf8'))

  const item = (slug: string, assetKind: AccessPlanItemWire['asset_kind'], bucket: AccessPlanItemWire['sanbao_bucket'], engine: string, over?: Partial<AccessPlanItemWire>): AccessPlanItemWire => ({ slug, asset_kind: assetKind, pinned_version: '1.0.0', capability_standard_version: '1.0.0', engine_interface_version: engine, dependency_tier: 'all', required: true, permission_tier: 'read_only', sanbao_bucket: bucket, required_connectors: [], ...over })
  const items: readonly AccessPlanItemWire[] = [
    item('claim-margin-auditor', 'skill', '扩展', 'skill-cv-v1', { artifact_delivery: { delivery_mode: 'atomic_skill_bundle', signature_alg: 'hmac-sha256', artifact_sha256: skillSha, target_mount_subpath: 'harness/skills/claim-margin-auditor/SKILL.md', requires_host_restart: false } }),
    item('general-listing-compliance-pack', 'knowledge_base', '知识中心', 'sage-pack-v1', { artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519', artifact_sha256: kbSha, target_mount_subpath: 'knowledge/sage_pack/general-listing-compliance-pack.sagepack', requires_host_restart: false } }),
    item('na-claim-lexicon-ext', 'extension_package', '扩展', 'ext-glossary-v1', { artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'ed25519', artifact_sha256: extSha, target_mount_subpath: 'extensions/na-claim-lexicon-ext/manifest.json', requires_host_restart: false } }),
    item('creative-compliance-workbench', 'workbench', '专家', 'desktop-wb-v1', { seat_id: 'AGT-030', artifact_delivery: { delivery_mode: 'claim_check_workbench', signature_alg: 'none_remote_ref', requires_host_restart: false } }),
    item('public-review-collector-service', 'tool_service', '扩展', 'svc-collector-v1', { artifact_delivery: { delivery_mode: 'connector_descriptor', signature_alg: 'none_remote_ref', requires_host_restart: false } }),
    item('content-review', 'workflow', '工作流', 'mcp-review-v1', { required_connectors: ['public-review-collector-service', 'storefront-readonly-connector'], seat_id: 'AGT-030', artifact_delivery: { delivery_mode: 'remote_managed_run', signature_alg: 'none_remote_ref', requires_host_restart: false } }),
  ]
  const operatingScope = { schema_version: '1.0', brand: ['acme'], market: ['US'], channel: ['shopify'], product: ['sku-core-001'], period: { mode: 'unbounded' }, campaign: '*' }
  const payload = { schema_version: ACCESS_PLAN_SCHEMA_VERSION, plan_id: F5_PLAN_ID, plan_code: F5_PLAN_CODE, plan_kind: 'initial' as const, account_id: F5_PERSONAL_ACCOUNT_ID, created_by_user_id: 'usr_wave_f5_e2e', issued_at: '2026-12-21T01:00:00Z', expires_at: '2099-12-28T01:00:00Z', max_permission_tier: 'read_only' as const, operating_scope: operatingScope, operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')), sanbao_resource_mapping: { 工作流: ['content-review'], 专家: ['creative-compliance-workbench'], 知识中心: ['general-listing-compliance-pack'], 扩展: ['claim-margin-auditor', 'na-claim-lexicon-ext', 'public-review-collector-service'], 自动化: ['content-review'] }, items: [...items] }
  const canonicalPayload = canonicalJson(payload), payloadSha256 = sha256Hex(Buffer.from(canonicalPayload, 'utf8'))
  const signature = createHmac('sha256', F5_AP_HMAC_KEY).update(canonicalPayload, 'utf8').digest('hex')
  return {
    serverSkillMd, kbClauseMd, extLexiconJson,
    wirePlan: { plan_id: F5_PLAN_ID, plan_code: F5_PLAN_CODE, account_id: F5_PERSONAL_ACCOUNT_ID, plan_state: 'issued', receipt_overall_state: 'pending', envelope: { format: ACCESS_PLAN_ENVELOPE_FORMAT, payload, payload_sha256: payloadSha256, signing_key_id: 'sage-store-ap-k1', signature_alg: ACCESS_PLAN_SIGNATURE_ALG, signature }, verification_hint: { expected_account_id: F5_PERSONAL_ACCOUNT_ID, expected_payload_sha256: payloadSha256, max_permission_tier: 'read_only' } },
    artifactsBySlug: { 'claim-margin-auditor': { delivery: items[0]!.artifact_delivery, bundle: skillBundle }, 'general-listing-compliance-pack': { delivery: items[1]!.artifact_delivery, bundle: kbBundle }, 'na-claim-lexicon-ext': { delivery: items[2]!.artifact_delivery, bundle: extBundle } } as Record<string, { readonly delivery: unknown; readonly bundle: unknown }>,
  }
}

export async function startF5MockSage20Server(registerCleanup: CleanupRegistrar, options: { readonly bearerJwt: string; readonly copyInitialRevisionId?: string }) {
  const apFixture = buildF5AccessPlanFixture()
  const reportMd = `# 用户情绪与主题分析报告 (SYN0000101)\n基准：${SYNTHETIC_BENCHMARK_URL}\n有效评论：64 条\n`
  const reviewsCsv = 'review_id,rating,text\n"rv-1",5,"Quiet motor and easy rinse."\n'
  const topicsCsv = 'topic,sentiment,count\n"拆洗便利","positive",42\n'
  const reviewedDraftMd = `# 已复核卖点草稿\n基准：${SYNTHETIC_BENCHMARK_URL}\n日常清洗省时且低噪运行。\n`
  const state = {
    enterpriseDisabled: false, personalCredits: 1280, reservedHold: 0,
    draftState: 'lvh_reviewing' as 'lvh_reviewing' | 'reviewed_ready', cancelCalled: false, appealHits: 0,
    appealRecord: null as Record<string, unknown> | null,
    seenBillingHeaders: [] as Array<{ readonly path: string; readonly account: string | undefined }>,
    uploadedFiles: [] as Array<{ readonly id: string; readonly purpose: string; readonly filename: string; readonly bytes: Buffer }>,
    pulledSlugs: [] as string[], receipts: [] as Record<string, unknown>[], startedRuns: [] as Record<string, unknown>[],
  }

  let baseUrl = ''
  const server = await startLoopbackServer(registerCleanup, async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const acct = typeof req.headers['x-billing-account'] === 'string' ? req.headers['x-billing-account'] : undefined
    state.seenBillingHeaders.push({ path: url.pathname, account: acct })

    if (url.pathname === '/dl/sentiment-report.md') { res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(reportMd); return }
    if (url.pathname === '/dl/reviews.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' }).end(reviewsCsv); return }
    if (url.pathname === '/dl/topic-coding.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' }).end(topicsCsv); return }

    if (req.headers.authorization !== `Bearer ${options.bearerJwt}`) { writeJson(res, 401, { error: { code: 'UNAUTHORIZED' } }); return }
    if (url.pathname === '/api/desktop/store/accounts' && req.method === 'GET') {
      writeJson(res, 200, {
        accounts: [
          { id: F5_PERSONAL_ACCOUNT_ID, name: '林晓个人工作台', kind: 'personal', role: 'owner', status: 'active', available_credits: state.personalCredits },
          { id: F5_ENTERPRISE_ACCOUNT_ID, name: '远航跨境企业组', kind: 'business', role: 'billing_admin', status: state.enterpriseDisabled ? 'disabled' : 'active', available_credits: 6400, ...(state.enterpriseDisabled ? { disabled_reason: '企业席位已吊销' } : {}) },
        ],
      })
      return
    }
    if (!acct || (acct === F5_ENTERPRISE_ACCOUNT_ID && state.enterpriseDisabled)) {
      writeJson(res, 403, { error: { code: 'ACCOUNT_UNAVAILABLE', message: '账户已不可用' }, request_id: 'req-f5-403' })
      return
    }
    if (url.pathname === '/api/desktop/billing' && req.method === 'GET') {
      const isEnt = acct === F5_ENTERPRISE_ACCOUNT_ID
      writeJson(res, 200, {
        state: 'read', source: 'django-commerce', currency: 'CNY',
        account: { id: acct, displayName: isEnt ? '远航跨境企业组' : '林晓个人工作台' },
        account_context: { account_id: acct, kind: isEnt ? 'business' : 'personal', tenant_id: acct, tenant_name: isEnt ? '远航跨境企业组' : '林晓个人工作台', role: isEnt ? 'billing_admin' : 'owner' },
        credits: { available: isEnt ? '6400' : String(state.personalCredits), reserved: String(state.reservedHold), consumed: '0', expired: '0', frozen: '0', refunded: '0', batches: [], refunds_available: false },
        capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false }, subscriptions: [],
      })
      return
    }
    if (url.pathname === '/api/desktop/store/workflows' && req.method === 'GET') {
      writeJson(res, 200, {
        authenticated: true, account_id: acct, product_updates: true,
        items: [
          { slug: 'user-sentiment-analysis', status: 'listed', name_zh: '用户情绪分析', name_en: 'User sentiment analysis', runnable: true, unit_price: 200, trial_available: false, signup: null },
          { slug: 'content-review', status: 'listed', name_zh: '工业级内容审核', name_en: 'Industrial-grade content review', runnable: true, unit_price: 10, trial_available: false, signup: null },
        ],
      })
      return
    }
    if (url.pathname === '/api/desktop/store/files' && req.method === 'POST') {
      const boundary = /boundary=([^\s;]+)/u.exec(String(req.headers['content-type'] ?? ''))![1]!
      const latin = (await readRawBody(req)).toString('latin1')
      let purpose = ''; let filename = ''; let fileBuf = Buffer.alloc(0)
      for (const part of latin.split(`--${boundary}`).slice(1, -1)) {
        const trimmed = part.startsWith('\r\n') ? part.slice(2) : part
        const sep = trimmed.indexOf('\r\n\r\n')
        if (sep < 0) continue
        const head = trimmed.slice(0, sep)
        const bodyLatin = trimmed.slice(sep + 4, trimmed.endsWith('\r\n') ? trimmed.length - 2 : trimmed.length)
        if (head.includes('name="purpose"')) purpose = bodyLatin.trim()
        else if (head.includes('name="file"')) { filename = /filename="([^"]+)"/u.exec(head)?.[1] ?? ''; fileBuf = Buffer.from(bodyLatin, 'latin1') }
      }
      const id = `77777777-8888-4999-8aaa-${String(state.uploadedFiles.length + 1).padStart(12, '0')}`
      state.uploadedFiles.push({ id, purpose, filename, bytes: fileBuf })
      writeJson(res, 201, { file: { id, filename, size: fileBuf.byteLength, content_type: 'image/png', expires_at: '2026-12-22T00:00:00Z' } })
      return
    }
    if (url.pathname === '/api/desktop/store/sentiment/estimate' && req.method === 'POST') {
      const body = JSON.parse((await readRawBody(req)).toString('utf8')) as Record<string, unknown>
      const count = body.review_window_days === 30 ? 18 : 64
      writeJson(res, 200, { estimate: { state: 'ok', estimated_reviews: count, tier: count < 30 ? 'insufficient' : 'ok', suggest_90_days: count < 30 } })
      return
    }
    if (url.pathname === '/api/desktop/store/quotes' && req.method === 'POST') {
      const body = JSON.parse((await readRawBody(req)).toString('utf8')) as Record<string, unknown>
      if (Object.keys(body).some((k) => !SAGE20_QUOTE_ALLOWED_WIRE_KEYS.has(k))) { writeJson(res, 400, { error: { code: 'INVALID_REQUEST' } }); return }
      if (body.workflow === 'user-sentiment-analysis') {
        const qid = body.review_window_days === 30 ? 'QS430' : 'QS490'
        writeJson(res, 201, { quote: { quote_id: qid, workflow: 'user-sentiment-analysis', units: 1, unit_price: 200, trial_units: 0, paid_units: 1, max_credits: 200, beta: false, blocked: null, summary: '情绪分析报价' } })
        return
      }
      const files = Array.isArray(body.file_ids) ? body.file_ids : []
      writeJson(res, 201, { quote: { quote_id: files.length === 5 ? 'QS5CNL5' : 'QS5FUL3', workflow: 'content-review', category: body.category, units: files.length, unit_price: 10, trial_units: 0, paid_units: files.length, list_max: files.length * 10, max_credits: files.length * 10, beta: false, blocked: null, summary: '内容审核报价' } })
      return
    }
    const sentimentDelivered = {
      run_id: F5_RUN_SENTIMENT_OK_ID, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析', state: 'delivered',
      sample_size: 64, sample_tier: 'ok', failure_code: '', reserved: 0, max_credits: 200, charged: 200, list_charge: 200, billable_units: 1, free_units: 0, beta: false,
      appeal_deadline: '2026-12-28T00:00:00Z', finished_at: '2026-12-21T04:00:00Z',
      deliverables: [
        { kind: 'report', filename: 'sentiment-report.md', size: Buffer.byteLength(reportMd), url: `${baseUrl}/dl/sentiment-report.md` },
        { kind: 'reviews', filename: 'reviews.csv', size: Buffer.byteLength(reviewsCsv), url: `${baseUrl}/dl/reviews.csv` },
        { kind: 'topics', filename: 'topic-coding.csv', size: Buffer.byteLength(topicsCsv), url: `${baseUrl}/dl/topic-coding.csv` },
      ],
    }
    const buildCancelRun = () => ({
      run_id: F5_RUN_CANCEL_ID, workflow: 'content-review', workflow_name_zh: '工业级内容审核',
      state: state.cancelCalled ? 'cancelled' : 'running', cancel_requested: state.cancelCalled, category: '家用小家电',
      units: 5, progress: { done: state.cancelCalled ? 5 : 2, total: 5 }, beta: false, trial_units: 0, unit_price: 10,
      reserved: state.cancelCalled ? 0 : 50, max_credits: 50, charged: state.cancelCalled ? 20 : 0, list_charge: state.cancelCalled ? 20 : 0,
      refunded: 0, billable_units: 2, free_units: 0, failure_code: '', sample_size: null, sample_tier: '', deliverables: [],
      finished_at: state.cancelCalled ? '2026-12-21T04:10:00Z' : null, appeal_deadline: null, accepted_at: null,
      can_cancel: !state.cancelCalled, can_accept: false, can_appeal: false, appeal: null,
      unit_rows: [1, 2, 3, 4, 5].map((pos) => ({ position: pos, unit_id: String(pos), filename: `img-${String(pos)}.png`, state: pos <= 2 ? 'reviewed' : state.cancelCalled ? 'cancelled' : 'queued', reason: pos > 2 && state.cancelCalled ? 'user_cancelled' : '', billable: pos <= 2, free: false })),
    })
    const buildAuditRun = () => ({
      run_id: F5_RUN_AUDIT_XLSX_ID, workflow: 'content-review', workflow_name_zh: '工业级内容审核', state: 'delivered',
      units: 3, progress: { done: 3, total: 3 }, beta: false, trial_units: 0, unit_price: 10, reserved: 0, max_credits: 20, charged: 20, list_charge: 20, billable_units: 2, free_units: 0, failure_code: '', sample_size: null, sample_tier: '',
      appeal_deadline: '2026-12-28T00:00:00Z', finished_at: '2026-12-21T04:15:00Z', accepted_at: null, can_cancel: false, can_accept: state.appealRecord === null, can_appeal: state.appealRecord === null, appeal: state.appealRecord, deliverables: [],
      unit_rows: [
        { position: 1, unit_id: 'u1', filename: 'claim-1.png', state: 'reviewed', billable: true, free: false, items: [{ item_no: '1', category: 'legal', verdict: 'not_compliant', rule_ref: { control_code: 'CLAIM-STERILE-02' }, explanation: { zh: '禁止绝对化零菌承诺' }, suggestion: { zh: '食品接触级易洗材质' }, location: { kind: 'text_span', quote: '100% 临床零菌保障', file_path: 'listing-copy.md', start_line: 2, end_line: 2, revision_id: options.copyInitialRevisionId ?? '' } }] },
        { position: 2, unit_id: 'u2', filename: 'blank-2.png', state: 'no_content', billable: false, free: false, reason: '纯色背景不计费', items: [] },
        { position: 3, unit_id: 'u3', filename: 'spec-3.png', state: 'reviewed', billable: true, free: false, items: [] },
      ],
    })
    if (url.pathname === '/api/desktop/store/runs' && req.method === 'POST') {
      const body = JSON.parse((await readRawBody(req)).toString('utf8')) as { quote_id: string }
      if (body.quote_id === 'QS430') {
        const sub30 = { run_id: F5_RUN_SUB30_ID, workflow: 'user-sentiment-analysis', workflow_name_zh: '用户情绪分析', state: 'failed', sample_size: 18, sample_tier: 'insufficient', failure_code: 'SAMPLE_INSUFFICIENT', reserved: 0, max_credits: 200, charged: 0, list_charge: 0, billable_units: 0, free_units: 0, beta: false, appeal_deadline: null, finished_at: '2026-12-21T03:55:00Z', deliverables: [] }
        state.startedRuns.push(sub30); writeJson(res, 201, { run: sub30 }); return
      }
      if (body.quote_id === 'QS490') { state.personalCredits -= 200; state.startedRuns.push(sentimentDelivered); writeJson(res, 201, { run: sentimentDelivered }); return }
      writeJson(res, 201, { run: body.quote_id === 'QS5CNL5' ? buildCancelRun() : buildAuditRun() }); return
    }
    if (url.pathname === '/api/desktop/store/runs' && req.method === 'GET') { writeJson(res, 200, { items: state.startedRuns }); return }
    if (url.pathname === `/api/desktop/store/runs/${F5_RUN_SENTIMENT_OK_ID}` && req.method === 'GET') { writeJson(res, 200, { run: sentimentDelivered }); return }
    if (url.pathname === `/api/desktop/store/runs/${F5_RUN_SENTIMENT_OK_ID}/drafts` && req.method === 'GET') {
      writeJson(res, 200, { drafts: [{ draft_id: F5_SENTIMENT_DRAFT_ID, insight_key: 'narrative', expert_id: 'AGT-030', state: state.draftState, title: '宣称合规草稿', body: state.draftState === 'reviewed_ready' ? reviewedDraftMd : '', can_copy: state.draftState === 'reviewed_ready' }], handoffs: [] }); return
    }
    if ((url.pathname === `/api/desktop/store/drafts/${F5_SENTIMENT_DRAFT_ID}/copy` || url.pathname === `/api/desktop/store/drafts/${F5_SENTIMENT_DRAFT_ID}/export`) && req.method === 'POST') {
      if (state.draftState !== 'reviewed_ready') { writeJson(res, 403, { error: { code: 'REVIEW_REQUIRED', message: '未通过律衡复核' } }); return }
      writeJson(res, 200, { draft: { draft_id: F5_SENTIMENT_DRAFT_ID, title: '宣称合规草稿', body: reviewedDraftMd, expert_id: 'AGT-030', state: 'reviewed_ready' } }); return
    }
    if (url.pathname === `/api/desktop/store/runs/${F5_RUN_CANCEL_ID}/cancel` && req.method === 'POST') { state.cancelCalled = true; writeJson(res, 200, { run: buildCancelRun() }); return }
    if (url.pathname === `/api/desktop/store/runs/${F5_RUN_AUDIT_XLSX_ID}` && req.method === 'GET') { writeJson(res, 200, { run: buildAuditRun() }); return }
    if (url.pathname === `/api/desktop/store/runs/${F5_RUN_AUDIT_XLSX_ID}/appeal` && req.method === 'POST') {
      state.appealHits += 1
      const body = JSON.parse((await readRawBody(req)).toString('utf8')) as Record<string, unknown>
      state.appealRecord = { number: 'A500000001', state: 'open', units: body.units ?? ['1'], item: body.item ?? '判定偏差', reason: String(body.reason ?? '').trim(), files: 0, created_at: '2026-12-21T04:20:00Z', materials: [], decisions: null, decision_reason: '', decided_at: null, refund_credits: 0 }
      writeJson(res, 200, { run: buildAuditRun() }); return
    }
    if (url.pathname === `/api/desktop/store/access-plans/${F5_PLAN_CODE}` && req.method === 'GET') { writeJson(res, 200, apFixture.wirePlan); return }
    const art = /^\/api\/desktop\/store\/access-plans\/([A-Za-z0-9-]+)\/artifacts\/([A-Za-z0-9._-]+)$/u.exec(url.pathname)
    if (req.method === 'GET' && art !== null) {
      state.pulledSlugs.push(`${art[1]!}:${art[2]!}`)
      const found = apFixture.artifactsBySlug[art[2]!]
      if (found === undefined) { writeJson(res, 404, { error: { code: 'NOT_AVAILABLE' } }); return }
      writeJson(res, 200, { plan_code: art[1], artifact_delivery: found.delivery, bundle: found.bundle }); return
    }
    if (url.pathname === `/api/desktop/store/access-plans/${F5_PLAN_CODE}/receipt` && req.method === 'POST') {
      const body = JSON.parse((await readRawBody(req)).toString('utf8')) as Record<string, unknown>
      state.receipts.push(body)
      writeJson(res, 200, { plan_code: F5_PLAN_CODE, plan_state: 'partial_blocked', idempotent_replay: false, receipt: { receipt_id: 'rcpt-f5-s6-01', overall_state: 'partial_blocked', retained_safe_components: Boolean(body.retained_safe_components), host_instance_id: body.host_instance_id, host_version: body.host_version, plan_sha256: body.plan_sha256, items: body.items, reported_at: body.reported_at, created_at: '2026-12-21T04:30:00Z' } }); return
    }
    writeJson(res, 404, { error: { code: 'NOT_FOUND' } })
  })
  baseUrl = server.baseUrl
  return { baseUrl, state, apFixture, payloads: { reportMd, reviewsCsv, topicsCsv, reviewedDraftMd } }
}

function listDiskCandidates(req: { readonly workspaceRoot: string; readonly path: string; readonly includeDirectories?: boolean }): FileCandidateStatus {
  const rel = req.path.replace(/^\/+|\/+$/gu, '')
  const targetDir = rel === '' ? req.workspaceRoot : join(req.workspaceRoot, rel)
  if (!existsSync(targetDir)) return { state: 'read', entries: [], truncated: false, path: rel }
  const entries = readdirSync(targetDir, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('.') && !d.name.endsWith('.tmp'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((d) => d.isDirectory() && req.includeDirectories === true ? [{ name: `${d.name}/`, path: rel === '' ? `${d.name}/` : `${rel}/${d.name}/` }] : d.isFile() ? [{ name: d.name, path: rel === '' ? d.name : `${rel}/${d.name}` }] : [])
  return { state: 'read', entries, truncated: false, path: rel }
}

export function wireF5CommerceAppService(input: {
  readonly sageRoot: string; readonly workspaceRoot?: string; readonly bearerJwt: string; readonly localBase: string
  readonly correlation: string; readonly realFetch: typeof fetch; readonly accessPlanHandlers?: ReturnType<typeof createMainAccessPlanSessionHandlers>
}) {
  const vault = createTokenVault({ mintSessionRef: () => `sess-${input.correlation}` })
  vault.signIn(vault.beginPending()!, { accessToken: input.bearerJwt, idToken: `id-${input.correlation}`, displayName: 'Wave F5 E2E', identityHandle: 'usr_wave_f5_e2e', issuer: 'https://auth.sagegogo.com/oidc', authenticatedAt: '2026-12-21T01:00:00Z', expiresAt: '2099-01-01T00:00:00Z' })
  const rootEligibility = createRootEligibility()
  rootEligibility.activate(input.sageRoot)
  const forwardFetch = (targetUrl: string, init: RequestInit) => input.realFetch(targetUrl.replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, input.localBase), init)
  const sessionService = createCloudCommerceSessionService({
    isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' }, sageRoot: input.sageRoot,
    ...(input.workspaceRoot === undefined ? {} : { resolveWorkspaceRoot: () => input.workspaceRoot! }),
    vault, identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) }, rootEligibility,
    openExternal: async () => undefined, ...(input.accessPlanHandlers === undefined ? {} : { accessPlanHandlers: input.accessPlanHandlers }), fetchImpl: forwardFetch,
  })
  const callerBinding = { correlation: input.correlation, frameGeneration: 1, sessionRef: vault.sessionLease()!.sessionRef }
  const runners = createCloudCommerceRunners({ vault, rootEligibility, callerBinding, framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }), cloudCommerceRead: sessionService.read, cloudCommerceAction: sessionService.action } as unknown as SageAppServiceOptions)
  const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
    ...runners,
    artifactVersions: async (req) => Response.json(req.scope === 'all' ? { state: 'read', cards: [] } : { state: 'unavailable', reason: 'artifact-unknown' }),
    listFileCandidates: async (req) => listDiskCandidates(req),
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
  return { vault, rootEligibility, callerBinding, providers, routeFetch, forwardFetch }
}
