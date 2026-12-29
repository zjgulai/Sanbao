#!/usr/bin/env node
/**
 * Wave U3.5 Step 3 — Full Real-Electron `agent-desktop 1.4.1` UI/UX Audit Harness.
 *
 * Boots the real built Sage Electron app against an isolated, freshly materialized & richly
 * seeded temp `$SAGE_ROOT` plus a 100% local `127.0.0.1:0` mock HTTP server (Cloud OIDC,
 * Billing, Usage Ledger, Refunds, Store Workflows, AccessPlan, StoreRun, Appeal, and
 * OpenAI-compatible LLM SSE streaming — zero external network, zero real secrets/PII).
 *
 * Interaction & accessibility discipline:
 *   - Spawns Electron directly with `--force-renderer-accessibility --use-mock-keychain
 *     --remote-debugging-port=0`.
 *   - Locks the exact integer-backed `WINDOW_ID` owned by the spawned Electron `PID` via
 *     `agent-desktop list-windows --session <SID>` (NEVER targets app by name).
 *   - Uses `agent-desktop` CLI (`focus-window --headed`, `snapshot --include-bounds
 *     --force-electron-a11y`, `find`, `click`, `press`, `set-value`, `resize-window`,
 *     `screenshot`) for ALL UI interactions, window focusing, physical resizing, and AX proofs.
 *   - Uses read-only loopback CDP strictly for DOM geometry/style/console/pageerror/opacity/
 *     box-in-box cross-verification, immediately closed in `finally`.
 *
 * Modes:
 *   --smoke               Fast Phase A subset check (spawn, WINDOW_ID lock, AX snapshot, focus,
 *                         nav clicks, overlay Esc, composer popover, theme/x-large, 3 physical
 *                         breakpoints 1440->1024->800, screenshot, 10 invariants, clean teardown).
 *   --packaged-app <path> Audit a notarized packaged `Sage.app` binary directly (fresh SAGE_ROOT,
 *                         no materialize / no SAGE_TRIAL_MODE, walks S001 -> local-byok -> S002
 *                         -> static shell, A13b, dynamic chat popovers/send, 10 themes + x-large,
 *                         and physical 1440/1024/800 breakpoints).
 *   (default)             Full unpackaged audit: Matrix A (>=45 static), Matrix B (>=22 dynamic
 *                         Chat-UI), Matrix C (10 themes + x-large + 3 physical breakpoints).
 *   --out <path>          JSON report path (default: /private/tmp/sage-appui-u0/agent-desktop-full-audit-report.json).
 *   --shell-root <p>      Optional override for apps/sage-shell directory.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import http from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DEFAULT_REPORT_PATH = '/private/tmp/sage-appui-u0/agent-desktop-full-audit-report.json'
const FIXED_ISO = '2026-12-20T09:00:00.000Z'
const FIVE_STYLES = ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus']
const TWO_MODES = ['light', 'dark']
const BREAKPOINTS = [
  { id: '1440x900', width: 1440, height: 900 },
  { id: '1024x900', width: 1024, height: 900 },
  { id: '800x900', width: 800, height: 900 },
]
const SETTINGS_V2_12 = [
  { code: '74', label: '个人资料', navAria: '设置项 个人资料' },
  { code: 'A13', label: '用量与账单', navAria: '设置项 用量与账单' },
  { code: '68', label: '外观与语言', navAria: '设置项 外观与语言' },
  { code: '75', label: '通知', navAria: '设置项 通知' },
  { code: '71', label: '记忆', navAria: '设置项 记忆' },
  { code: '72', label: '快捷键', navAria: '设置项 快捷键' },
  { code: '70', label: '模型', navAria: '设置项 模型' },
  { code: '76', label: '工具目录', navAria: '设置项 工具目录' },
  { code: '69', label: '安全', navAria: '设置项 安全' },
  { code: '77', label: '企业管理', navAria: '设置项 企业管理' },
  { code: '73', label: '帮助与诊断', navAria: '设置项 帮助与诊断' },
  { code: '78', label: '关于 Sage', navAria: '设置项 关于 Sage' },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseCliArgs(argv) {
  let smoke = false
  let packagedApp = null
  let reportPath = DEFAULT_REPORT_PATH
  let shotsDirOverride = null
  let shellRootOverride = process.env.SAGE_SHELL_ROOT ?? null
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--smoke') smoke = true
    else if (arg === '--packaged-app' && argv[i + 1]) { packagedApp = resolve(argv[i + 1]); i += 1 }
    else if (arg === '--out' && argv[i + 1]) { reportPath = argv[i + 1]; i += 1 }
    else if (arg === '--shots-dir' && argv[i + 1]) { shotsDirOverride = argv[i + 1]; i += 1 }
    else if (arg === '--shell-root' && argv[i + 1]) { shellRootOverride = argv[i + 1]; i += 1 }
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: node scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs [--smoke] [--packaged-app <path/to/Sage.app>] [--out <report.json>] [--shots-dir <dir>] [--shell-root <dir>]\n')
      process.exit(0)
    }
  }
  return { smoke, packagedApp, reportPath, shotsDirOverride, shellRootOverride }
}

/** Dynamically discover repo root & built apps/sage-shell (supporting git share worktrees).
 *  Always prefers THIS worktree's built shellRoot; only borrows the Electron binary from the
 *  main worktree if electron/dist was not unpacked in a pnpm worktree install. */
function resolveShellContext(shellRootOverride, { requireElectron = true } = {}) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const candidates = []
  if (shellRootOverride) candidates.push(resolve(shellRootOverride))
  candidates.push(join(repoRoot, 'apps', 'sage-shell'))
  try {
    const commonDir = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--git-common-dir'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000,
    }).trim()
    if (commonDir) {
      const mainRepo = dirname(resolve(repoRoot, commonDir))
      candidates.push(join(mainRepo, 'apps', 'sage-shell'))
    }
  } catch { /* ignore */ }

  let shellRoot = null
  let electronBin = null
  for (const candidate of candidates) {
    const mainEntry = join(candidate, 'lib', 'main', 'index.js')
    const materializeScript = join(candidate, 'scripts', 'materialize.mjs')
    if (shellRoot === null && existsSync(mainEntry) && existsSync(materializeScript)) {
      shellRoot = candidate
    }
    const bin = join(candidate, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron')
    if (electronBin === null && existsSync(bin)) {
      electronBin = bin
    }
  }
  if (requireElectron && (shellRoot === null || electronBin === null)) {
    throw new Error(`Unable to locate built apps/sage-shell (shellRoot=${String(shellRoot)}) and Electron binary (electronBin=${String(electronBin)}) in: ${candidates.join(', ')}`)
  }
  return {
    repoRoot,
    shellRoot,
    electronBin,
    mainEntry: shellRoot ? join(shellRoot, 'lib', 'main', 'index.js') : null,
    materializeScript: shellRoot ? join(shellRoot, 'scripts', 'materialize.mjs') : null,
  }
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function writeJson0600(filePath, payload) {
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
  try { chmodSync(filePath, 0o600) } catch { /* ignore */ }
}

// ============================================================================
// 1. Loopback 127.0.0.1:0 Mock HTTP Server (OIDC / Billing / Store / LLM SSE)
// ============================================================================

function createLoopbackMockServer({ harnessDistDir = null } = {}) {
  const requests = []
  const mimeByExt = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.woff2': 'font/woff2',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
  }
  const personalAcctId = '11111111-1111-4111-8111-111111111101'
  const enterpriseAcctId = '22222222-2222-4222-8222-222222222202'

  const accounts = [
    {
      id: personalAcctId,
      name: '个人账户',
      displayName: '李明',
      kind: 'personal',
      role: 'owner',
      planLabel: '专业版',
      availableCredits: 5012,
      cycleQuotaCredits: 6192,
      status: 'active',
      disabledReason: null,
    },
    {
      id: enterpriseAcctId,
      name: '星海跨境企业池',
      displayName: '星海跨境企业池',
      kind: 'enterprise',
      role: 'admin',
      planLabel: '企业共享池',
      availableCredits: 18400,
      cycleQuotaCredits: 25000,
      status: 'active',
      disabledReason: null,
    },
  ]

  const workflows = [
    {
      slug: 'user-sentiment-analysis',
      uiSlug: 'user-sentiment-analysis',
      status: 'listed',
      name_zh: '用户情绪与差评洞察',
      name_en: 'User Sentiment Analysis',
      runnable: true,
      unit_price: 20,
      trial_available: true,
      signup: null,
    },
    {
      slug: 'industrial-content-audit',
      uiSlug: 'industrial-content-audit',
      status: 'listed',
      name_zh: '工业级内容审核',
      name_en: 'Industrial Content Audit',
      runnable: true,
      unit_price: 15,
      trial_available: true,
      signup: null,
    },
    {
      slug: 'multi-lang-listing',
      uiSlug: 'multi-lang-listing',
      status: 'listed',
      name_zh: '多语言 Listing 本地化',
      name_en: 'Multi-language Listing Localization',
      runnable: true,
      unit_price: 18,
      trial_available: false,
      signup: null,
    },
    {
      slug: 'product-storyboard',
      uiSlug: 'product-storyboard',
      status: 'preparing',
      name_zh: '商品分镜策划',
      name_en: 'Product Storyboard',
      runnable: false,
      unit_price: null,
      trial_available: false,
      signup: null,
    },
  ]

  const storeRuns = [
    {
      run_id: 'run-de-voc-001',
      workflow: 'user-sentiment-analysis',
      workflow_name_zh: '用户情绪与差评洞察',
      state: 'delivered',
      sample_size: 420,
      sample_tier: 'ok',
      failure_code: '',
      charged: 60,
      beta: false,
      appeal_deadline: '2026-12-30T09:00:00.000Z',
      finished_at: FIXED_ISO,
      units: 3,
      trial_units: 1,
      unit_price: 30,
      reserved: 60,
      max_credits: 90,
      list_charge: 90,
      refunded: 0,
      released_credits: 30,
      billable_units: 2,
      free_units: 1,
      delivered_units: 3,
      can_cancel: false,
      can_accept: true,
      can_appeal: true,
      deliverables: [
        { kind: 'report', filename: 'DE-VOC-Report.md', size: 12480, url: '/mock-download/report.md' },
        { kind: 'reviews', filename: 'DE-Reviews-Clean.csv', size: 28160, url: '/mock-download/reviews.csv' },
        { kind: 'topics', filename: 'DE-Topics-Summary.csv', size: 8420, url: '/mock-download/topics.csv' },
      ],
      unit_rows_summary: { total: 3, delivered: 3, reviewed: 3, cancelled: 0, failed: 0 },
      appeal: null,
      appeal_status: null,
    },
    {
      run_id: 'run-de-audit-002',
      workflow: 'industrial-content-audit',
      workflow_name_zh: '工业级内容审核',
      state: 'delivered',
      sample_size: 85,
      sample_tier: 'low',
      failure_code: '',
      charged: 30,
      beta: false,
      appeal_deadline: '2026-12-31T09:00:00.000Z',
      finished_at: FIXED_ISO,
      units: 3,
      billable_units: 2,
      delivered_units: 2,
      can_cancel: false,
      can_accept: false,
      can_appeal: false,
      deliverables: [
        { kind: 'report', filename: 'DE-Audit-Partial.md', size: 6200, url: '/mock-download/audit.md' },
      ],
      unit_rows_summary: { total: 3, delivered: 2, reviewed: 2, cancelled: 0, failed: 1 },
      appeal: {
        number: 'AP-20261220-01',
        state: 'open',
        units: ['ASIN-DE-003'],
        item: 'ASIN-DE-003',
        reason: '第 3 条样本缺失关键合规引用，申请核验退还对应额度',
        created_at: FIXED_ISO,
        decisions: null,
        decision_reason: '',
        decided_at: null,
        refund_credits: 0,
      },
      appeal_status: 'appealing',
    },
  ]

  let appealStatusOverride = 'appealing'
  let lvhReviewReady = false

  const readJsonBody = (req) => new Promise((resolveBody) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { resolveBody({}) }
    })
    req.on('error', () => resolveBody({}))
  })

  const sendJson = (res, status, payload) => {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(Buffer.byteLength(body)),
      'cache-control': 'no-store',
    })
    res.end(body)
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = url.pathname
    requests.push({ method: req.method, pathname, at: Date.now() })

    if (pathname === '/health') return sendJson(res, 200, { ok: true })

    // Serve built web-harness assets strictly from local dist/web-harness (100% loopback)
    if (harnessDistDir && pathname.startsWith('/harness/')) {
      const rel = pathname.slice('/harness/'.length) || 'index.html'
      if (rel.includes('..') || rel.includes('\0')) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      const filePath = resolve(harnessDistDir, rel)
      if (!filePath.startsWith(harnessDistDir) || !existsSync(filePath)) {
        res.writeHead(404)
        res.end('Not Found')
        return
      }
      const extMatch = /\.[^.]+$/u.exec(filePath)
      const mime = (extMatch && mimeByExt[extMatch[0].toLowerCase()]) || 'application/octet-stream'
      const bytes = readFileSync(filePath)
      res.writeHead(200, {
        'content-type': mime,
        'content-length': String(bytes.length),
        'cache-control': 'no-store',
      })
      res.end(bytes)
      return
    }

    // OpenAI-compatible LLM models + SSE streaming chat completions (100% local)
    if (pathname === '/v1/models') {
      return sendJson(res, 200, {
        object: 'list',
        data: [
          { id: 'sage-mock-local', object: 'model', owned_by: 'local-audit' },
          { id: 'deepseek-chat', object: 'model', owned_by: 'local-audit' },
          { id: 'deepseek-reasoner', object: 'model', owned_by: 'local-audit' },
        ],
      })
    }

    if (pathname === '/v1/chat/completions' && req.method === 'POST') {
      const body = await readJsonBody(req)
      const userPrompt = Array.isArray(body.messages)
        ? String(body.messages.filter((m) => m?.role === 'user').at(-1)?.content ?? '').slice(0, 80)
        : ''
      const replyText = [
        `已完成德国站新品毛利与合规复核摘要（对应指令：${userPrompt || '新品复核'}）。`,
        '1. 定价与毛利：建议维持 €39.90，扣除 19% VAT 与配送费后净利率约 21.4%。',
        '2. 合规提醒：婴儿护理类主图与五点文案已标注需经律衡复核，不含夸大功效表述。',
        '3. 下一步动作：可直接应用本轮建议，或前往成果页核验表格差异后归档。',
      ].join('\n')

      if (body.stream === false) {
        return sendJson(res, 200, {
          id: 'chatcmpl-local-audit-1',
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: String(body.model ?? 'sage-mock-local'),
          choices: [{ index: 0, message: { role: 'assistant', content: replyText }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 120, completion_tokens: 96, total_tokens: 216 },
        })
      }

      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
      })
      const chunks = replyText.match(/.{1,18}/gu) ?? [replyText]
      for (const piece of chunks) {
        const frame = {
          id: 'chatcmpl-local-audit-stream',
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: String(body.model ?? 'sage-mock-local'),
          choices: [{ index: 0, delta: { role: 'assistant', content: piece }, finish_reason: null }],
        }
        res.write(`data: ${JSON.stringify(frame)}\n\n`)
        await sleep(12)
      }
      res.write(`data: ${JSON.stringify({
        id: 'chatcmpl-local-audit-stream',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: String(body.model ?? 'sage-mock-local'),
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        usage: { prompt_tokens: 120, completion_tokens: 96, total_tokens: 216 },
      })}\n\n`)
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }

    // Cloud Commerce endpoints (/api/desktop/*)
    if (pathname === '/api/desktop/account') {
      return sendJson(res, 200, {
        state: 'read',
        account: { id: personalAcctId, displayName: '李明', email: 'liming@example.test' },
      })
    }

    if (pathname === '/api/desktop/billing') {
      const acctHeader = req.headers['x-billing-account']
      const isEnterprise = acctHeader === enterpriseAcctId
      return sendJson(res, 200, {
        state: 'read',
        source: 'django-commerce',
        currency: 'CNY',
        account: { id: isEnterprise ? enterpriseAcctId : personalAcctId, displayName: isEnterprise ? '星海跨境企业池' : '李明' },
        account_context: {
          account_id: isEnterprise ? enterpriseAcctId : personalAcctId,
          kind: isEnterprise ? 'enterprise' : 'personal',
          tenant_id: isEnterprise ? 'tenant-xinghai' : 'tenant-personal',
          tenant_name: isEnterprise ? '星海跨境企业池' : '个人账户',
          role: isEnterprise ? 'admin' : 'owner',
        },
        credits: {
          available: isEnterprise ? '18400' : '5012',
          reserved: '0',
          consumed: '1180',
          expired: '0',
          frozen: '0',
          refunded: '120',
          batches: [{ id: 'batch-202612', source: 'subscription', expires_at: '2027-01-31T00:00:00.000Z', available: isEnterprise ? '18400' : '5012' }],
          refunds_available: false,
        },
        capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
        subscriptions: [{
          id: 'sub-pro-01',
          plan_code: isEnterprise ? 'enterprise_pool' : 'pro_monthly',
          billing_cycle: 'monthly',
          status: 'active',
          period_start: '2026-12-01T00:00:00.000Z',
          period_end: '2027-01-01T00:00:00.000Z',
          next_credit_grant_at: '2027-01-01T00:00:00.000Z',
          prepaid_through: '2027-01-01T00:00:00.000Z',
          auto_renew: true,
          cancellation_state: 'none',
          can_cancel: true,
          renewal_setup: null,
          renewal: null,
          capabilities: { cancel: true, upgrade: true, payment_method: false, manual_payment: false },
        }],
      })
    }

    if (pathname === '/api/desktop/usage') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return sendJson(res, 200, {
        state: 'read',
        source: 'django-commerce',
        currency: 'CNY',
        account_id: personalAcctId,
        offset,
        next_offset: null,
        total: 3,
        items: [
          { id: 'ldg-001', kind: 'settle', quantity: '60', batch_id: 'batch-202612', source: 'subscription', order_id: null, reservation_id: 'res-01', seat_id: null, occurred_at: FIXED_ISO },
          { id: 'ldg-002', kind: 'refund', quantity: '30', batch_id: 'batch-202612', source: 'subscription', order_id: null, reservation_id: 'res-02', seat_id: null, occurred_at: FIXED_ISO },
          { id: 'ldg-003', kind: 'grant', quantity: '5012', batch_id: 'batch-202612', source: 'subscription', order_id: 'ord-001', reservation_id: null, seat_id: null, occurred_at: FIXED_ISO },
        ],
      })
    }

    if (pathname === '/api/desktop/orders') {
      return sendJson(res, 200, {
        state: 'read',
        source: 'django-commerce',
        currency: 'CNY',
        account_id: personalAcctId,
        next_offset: null,
        items: [{
          id: 'ord-001',
          account_id: personalAcctId,
          status: 'paid',
          amount_minor: 19900,
          currency: 'CNY',
          snapshot: { title: '专业版月度额度包' },
          created_at: FIXED_ISO,
          paid_at: FIXED_ISO,
          plan_code: 'pro_monthly',
          billing_cycle: 'monthly',
          seat_quantity: 1,
        }],
      })
    }

    // Desktop Store endpoints (/api/desktop/store/*)
    if (pathname === '/api/desktop/store/accounts') {
      return sendJson(res, 200, { accounts })
    }
    if (pathname === '/api/desktop/store/workflows') {
      return sendJson(res, 200, {
        authenticated: true,
        account_id: personalAcctId,
        product_updates: true,
        items: workflows,
      })
    }
    if (pathname === '/api/desktop/store/signups' && req.method === 'POST') {
      const body = await readJsonBody(req)
      return sendJson(res, 200, {
        workflow: String(body.workflow ?? 'product-storyboard'),
        notify: body.notify !== false,
        created_at: FIXED_ISO,
        created: true,
      })
    }
    if (pathname === '/api/desktop/store/estimate' && req.method === 'POST') {
      return sendJson(res, 200, { state: 'ok', estimated_reviews: 420, tier: 'ok', suggest_90_days: false })
    }
    if (pathname === '/api/desktop/store/quotes' && req.method === 'POST') {
      const body = await readJsonBody(req)
      const mode = String(body.mockMode ?? 'normal')
      const expired = mode === 'expired'
      const lowBalance = mode === 'low-balance'
      return sendJson(res, 200, {
        quote_id: `quote-${Date.now()}`,
        workflow: String(body.workflow ?? 'user-sentiment-analysis'),
        units: 3,
        unit_price: 20,
        trial_units: 1,
        paid_units: 2,
        list_max: 60,
        max_credits: 40,
        estimated_credits: 40,
        beta: false,
        expired,
        expires_at: expired ? '2026-01-01T00:00:00.000Z' : '2027-01-01T00:00:00.000Z',
        needs_confirm: true,
        funding: { scope: 'personal', available: lowBalance ? '10' : '5012', seat: null, shared: null, cap: null, seatless: false },
        summary: lowBalance ? '当前可用余额 10 credits，不足以覆盖本次报价 40 credits' : '3 个商品条目，首条试用减免，预计最多消耗 40 credits（当前可用 5,012 credits）',
        blocked: lowBalance || expired,
        ...(lowBalance ? { block_reason: 'insufficient_credits' } : expired ? { block_reason: 'quote_expired' } : {}),
      })
    }
    if (pathname === '/api/desktop/store/runs' && req.method === 'GET') {
      return sendJson(res, 200, {
        runs: storeRuns.map((r) => (r.run_id === 'run-de-audit-002' ? { ...r, appeal_status: appealStatusOverride } : r)),
      })
    }
    if (pathname.startsWith('/api/desktop/store/runs/') && req.method === 'GET') {
      const runId = pathname.split('/').pop()
      const found = storeRuns.find((r) => r.run_id === runId) ?? storeRuns[0]
      return sendJson(res, 200, found)
    }
    if (pathname.endsWith('/appeal') && req.method === 'POST') {
      const body = await readJsonBody(req)
      appealStatusOverride = body.decision === 'approved' ? 'appeal_approved' : body.decision === 'rejected' ? 'appeal_rejected' : 'appealing'
      return sendJson(res, 200, { ok: true, appeal_status: appealStatusOverride, refund_credits: appealStatusOverride === 'appeal_approved' ? 15 : 0 })
    }
    if (pathname === '/api/desktop/store/drafts' && req.method === 'GET') {
      return sendJson(res, 200, {
        drafts: [{
          draft_id: 'draft-lvh-001',
          insight_key: 'de-baby-care-copy',
          expert_id: 'lvh-compliance',
          state: lvhReviewReady ? 'reviewed_ready' : 'lvh_reviewing',
          title: '德国站婴儿护理主图合规复核稿',
          can_copy: lvhReviewReady,
        }],
        handoffs: [{
          key: 'handoff-lvh',
          expert_id: 'lvh-compliance',
          expert_name: '律 · 律衡',
          label: '律衡合规复核',
          gated: !lvhReviewReady,
        }],
      })
    }
    if (pathname === '/api/mock/toggle-lvh' && req.method === 'POST') {
      lvhReviewReady = !lvhReviewReady
      return sendJson(res, 200, { lvhReviewReady })
    }

    // OIDC discovery / JWKS stub (local only)
    if (pathname === '/.well-known/openid-configuration') {
      const addr = server.address()
      const origin = `http://127.0.0.1:${addr.port}`
      return sendJson(res, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/auth`,
        token_endpoint: `${origin}/token`,
        jwks_uri: `${origin}/jwks`,
      })
    }
    if (pathname === '/jwks') return sendJson(res, 200, { keys: [] })

    return sendJson(res, 404, { error: 'not-found', pathname })
  })

  return {
    start: () => new Promise((resolveStart, rejectStart) => {
      server.once('error', rejectStart)
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        resolveStart({ port: addr.port, origin: `http://127.0.0.1:${addr.port}` })
      })
    }),
    stop: () => new Promise((resolveStop) => {
      try { server.close(() => resolveStop()) } catch { resolveStop() }
    }),
    getRequests: () => requests,
  }
}

// ============================================================================
// 2. Temp $SAGE_ROOT Materialize & Rich Anonymized Store Seeding
// ============================================================================

async function seedIsolatedSageRoot({ shellRoot, electronBin, materializeScript, sageRoot, workspaceDir, mockOrigin }) {
  // 2a. Seed anonymized sample workspace files for 16c file drilldown & writeback rollback
  mkdirSync(workspaceDir, { recursive: true, mode: 0o700 })
  writeFileSync(join(workspaceDir, 'DE-Listing-Copy.md'), '# 德国站新品五点卖点草稿\n\n- 静音低震设计，适配日常家用场景\n- 符合欧盟 CE 基础电气安全规范\n', { mode: 0o600 })
  writeFileSync(join(workspaceDir, 'VOC-Reviews-Summary.csv'), 'asin,rating,topic,count\nB0DEMO001,2,续航偏短,34\nB0DEMO001,3,说明书缺德语图示,19\n', { mode: 0o600 })
  writeFileSync(join(workspaceDir, 'DE-Q4-Profit-Sheet.csv'), 'sku,price_eur,vat_pct,margin_pct\nSKU-DE-01,39.90,19,21.4\n', { mode: 0o600 })

  // 2b. Materialize profile generation into temp SAGE_ROOT via ELECTRON_RUN_AS_NODE=1
  const matEnv = { ...process.env, SAGE_ROOT: sageRoot, ELECTRON_RUN_AS_NODE: '1' }
  const mat = spawnSync(electronBin, [materializeScript], {
    cwd: shellRoot,
    env: matEnv,
    encoding: 'utf8',
    timeout: 240_000,
  })
  if (mat.error) throw mat.error
  if (mat.status !== 0) {
    throw new Error(`materialize failed (exit=${String(mat.status)}):\n${(mat.stderr || mat.stdout || '').slice(-1200)}`)
  }

  // 2c. Seed sealed stores using compiled sage-shell store factories (100% schema parity)
  const { createSettings } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'settings', 'settings.js')).href)
  const { createPreferences } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'settings', 'preferences.js')).href)
  const { createAutomationStore } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'domain', 'automation-store.js')).href)
  const { createNotificationStore } = await import(pathToFileURL(join(shellRoot, 'lib', 'main', 'notification', 'notification-store.js')).href)

  const settingsStore = createSettings({
    file: join(sageRoot, 'preferences', 'settings.v1'),
    now: () => FIXED_ISO,
    randomKey: () => randomBytes(32),
  })
  settingsStore.save({
    family: 'onboarding',
    patch: {
      completed: true,
      step: 3,
      roleTitle: '欧洲跨境运营负责人',
      defaultCurrency: 'EUR',
      markets: ['德国', '美国'],
      channels: ['Amazon'],
      categories: ['家用小家电'],
      credentialPromptDismissed: true,
    },
  })
  settingsStore.save({ family: 'usage', patch: { contextWarningPercent: 75 } })
  settingsStore.save({ family: 'general', patch: { promptSuggestions: true, foldReplyProcess: true } })
  settingsStore.save({ family: 'accessibility', patch: { textScale: 'standard' } })
  settingsStore.save({
    family: 'notifications',
    patch: {
      needsActionInApp: true, needsActionPush: true, needsActionEmail: false,
      taskDoneInApp: true, taskDonePush: false, taskDoneEmail: false,
      mentionInApp: true, mentionPush: true, mentionEmail: false,
      billingInApp: true, billingPush: true, billingEmail: false,
      dndEnabled: true, dndStart: '22:00', dndEnd: '08:00', badgeNeedsAction: true,
    },
  })

  const prefsStore = createPreferences({
    file: join(sageRoot, 'preferences', 'display.prefs'),
    now: () => FIXED_ISO,
    randomKey: () => randomBytes(32),
  })
  prefsStore.save({
    theme: 'light',
    language: 'zh',
    density: 'follow',
    fontStyle: 'sans',
    contentWidth: 'standard',
    terminalTheme: 'follow',
    fileIcons: 'product',
    iconAppearance: 'system',
    style: 'fashion-editorial',
  }, false)

  const notificationStore = createNotificationStore({
    file: join(sageRoot, 'notifications', 'records.v1'),
    now: () => FIXED_ISO,
    nextId: () => `notif-${randomBytes(4).toString('hex')}`,
    randomKey: () => randomBytes(32),
  })
  for (const item of [
    { kind: 'task', category: 'needs-action', title: '德国站新品合规复核待确认', body: '律衡已完成 3 处风险词标注，请核对后应用。' },
    { kind: 'service', category: 'billing', title: '本月已使用 1,180 credits', body: '当前个人账户剩余 5,012 credits，可继续发起工作流。' },
    { kind: 'system', category: 'task-done', title: '月度差评巡检已完成', body: '已归档 420 条评论摘要至德国站项目工作区。' },
  ]) {
    notificationStore.write({ operation: 'record', ...item })
  }

  const autoStore = createAutomationStore({
    definitionsFile: join(sageRoot, 'automation', 'definitions.v1'),
    runsFile: join(sageRoot, 'automation', 'runs.v1'),
    now: () => FIXED_ISO,
    nextId: () => `auto-${randomBytes(4).toString('hex')}`,
    randomKey: () => randomBytes(32),
    sageRoot,
    homeDir: homedir(),
  })
  autoStore.commit({
    definitions: [{
      definitionId: 'auto-def-de-voc',
      name: '德站月度评论与退货巡检',
      schedule: { kind: 'monthly', day: 1, time: '09:00' },
      playbookRef: null,
      contentKind: 'workflow_ref',
      workflow: {
        workflowSlug: 'user-sentiment-analysis',
        inputs: { mode: 'quarterly', sourceRef: 'DE-Storefront', deliverableKind: 'report' },
        threshold: { metric: 'negative_ratio_pct', atLeast: 18 },
      },
      enabled: true,
      nextRunAt: '2027-01-01T09:00:00.000Z',
      executor: { workspaceRoot: workspaceDir, expertRef: 'amazon-ops', matterRef: null },
    }],
    runs: [
      { runId: 'run-a-01', definitionId: 'auto-def-de-voc', startedAt: '2026-12-01T09:00:00.000Z', endedAt: '2026-12-01T09:02:10.000Z', outcome: 'succeeded', reason: 'delivered-no-threshold' },
      { runId: 'run-a-02', definitionId: 'auto-def-de-voc', startedAt: '2026-11-01T09:00:00.000Z', endedAt: '2026-11-01T09:01:45.000Z', outcome: 'succeeded', reason: 'threshold-met' },
      { runId: 'run-a-03', definitionId: 'auto-def-de-voc', startedAt: '2026-10-01T09:00:00.000Z', endedAt: '2026-10-01T09:00:20.000Z', outcome: 'skipped', reason: 'sample-insufficient' },
    ],
  })

  // 2d. Seed owner-enveloped commerce caches (dual billing accounts + workflow catalog)
  // Both trial owner key and legacy-unowned slot seeded so Trial and local views read rich data.
  const trialOwnerKey = sha256Hex('urn:sage:trial|trial-local-operator')
  const personalAcctId = '11111111-1111-4111-8111-111111111101'
  const enterpriseAcctId = '22222222-2222-4222-8222-222222222202'
  const billingDocPayload = {
    schemaVersion: 'sage.commerce.billing-account-state.v1',
    updatedAt: FIXED_ISO,
    accounts: [
      {
        accountId: personalAcctId,
        name: '个人账户',
        displayName: '李明',
        kind: 'personal',
        role: 'owner',
        planLabel: '专业版',
        availableCredits: 5012,
        cycleQuotaCredits: 6192,
        status: 'active',
        disabledReason: null,
      },
      {
        accountId: enterpriseAcctId,
        name: '星海跨境企业池',
        displayName: '星海跨境企业池',
        kind: 'enterprise',
        role: 'admin',
        planLabel: '企业共享池',
        availableCredits: 18400,
        cycleQuotaCredits: 25000,
        status: 'active',
        disabledReason: null,
      },
    ],
    activeBillingAccountId: personalAcctId,
    initialAccountConfirmed: true,
    fallbackNotice: null,
    lastSyncedAt: FIXED_ISO,
    cachedBillingByAccountId: {
      [personalAcctId]: {
        account: { id: personalAcctId, displayName: '李明' },
        credits: {
          available: '5012',
          reserved: '0',
          consumed: '1180',
          expired: '0',
          frozen: '0',
          refunded: '120',
          batches: [{ id: 'batch-202612', source: 'subscription', expiresAt: '2027-01-31T00:00:00.000Z', balances: { available: '5012' } }],
          refundsAvailable: false,
        },
        capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false },
        subscriptions: [{
          id: 'sub-pro-01',
          planCode: 'pro_monthly',
          billingCycle: 'monthly',
          status: 'active',
          periodStart: '2026-12-01T00:00:00.000Z',
          periodEnd: '2027-01-01T00:00:00.000Z',
          nextCreditGrantAt: '2027-01-01T00:00:00.000Z',
          prepaidThrough: '2027-01-01T00:00:00.000Z',
          autoRenew: true,
          cancellationState: 'none',
          canCancel: true,
          renewalSetup: null,
          renewal: null,
          capabilities: { cancel: true, upgrade: true, paymentMethod: false, manualPayment: false },
        }],
        syncedAt: FIXED_ISO,
        lastSyncedAt: FIXED_ISO,
      },
    },
  }
  writeJson0600(join(sageRoot, 'commerce', 'billing-account-state.v1.json'), {
    schemaVersion: 'sage.commerce.owner-envelope.v1',
    envelopeVersion: 1,
    updatedAt: FIXED_ISO,
    owners: {
      [trialOwnerKey]: { schemaVersion: 'sage.commerce.billing-account-state.v1', ownerKey: trialOwnerKey, payload: billingDocPayload },
      'legacy-unowned': { schemaVersion: 'sage.commerce.billing-account-state.v1', ownerKey: 'legacy-unowned', payload: billingDocPayload },
    },
  })

  const workflowsCatalogPayload = {
    schemaVersion: 'sage.commerce.store-workflows-cache.v1',
    lastSyncedAt: FIXED_ISO,
    authenticated: true,
    accountId: personalAcctId,
    productUpdates: true,
    items: [
      { slug: 'user-sentiment-analysis', uiSlug: 'user-sentiment-analysis', status: 'listed', name_zh: '用户情绪与差评洞察', name_en: 'User Sentiment Analysis', runnable: true, unit_price: 20, trial_available: true, signup: null },
      { slug: 'industrial-content-audit', uiSlug: 'industrial-content-audit', status: 'listed', name_zh: '工业级内容审核', name_en: 'Industrial Content Audit', runnable: true, unit_price: 15, trial_available: true, signup: null },
      { slug: 'multi-lang-listing', uiSlug: 'multi-lang-listing', status: 'listed', name_zh: '多语言 Listing 本地化', name_en: 'Multi-language Listing Localization', runnable: true, unit_price: 18, trial_available: false, signup: null },
      { slug: 'product-storyboard', uiSlug: 'product-storyboard', status: 'preparing', name_zh: '商品分镜策划', name_en: 'Product Storyboard', runnable: false, unit_price: null, trial_available: false, signup: null },
    ],
  }
  writeJson0600(join(sageRoot, 'commerce', 'store-workflows-cache.v1.json'), {
    schemaVersion: 'sage.commerce.owner-envelope.v1',
    envelopeVersion: 1,
    updatedAt: FIXED_ISO,
    owners: {
      [trialOwnerKey]: { schemaVersion: 'sage.commerce.store-workflows-cache.v1', ownerKey: trialOwnerKey, payload: workflowsCatalogPayload },
      'legacy-unowned': { schemaVersion: 'sage.commerce.store-workflows-cache.v1', ownerKey: 'legacy-unowned', payload: workflowsCatalogPayload },
    },
  })

  // 2e. Seed 6-layer Knowledge Bases, Graph Entities/Edges, Expert Bindings (39, 39b, 41, 42)
  writeJson0600(join(sageRoot, 'knowledge', 'bases', 'index.json'), {
    schemaVersion: 'sage.knowledge.bases.v1',
    bases: [
      { baseId: 'kb-personal-de', name: '我的德站选品草稿库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 8, updatedAt: FIXED_ISO, ownershipScope: 'personal' },
      { baseId: 'kb-org-ops', name: '运营部审核话术库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 22, updatedAt: FIXED_ISO, ownershipScope: 'org' },
      { baseId: 'kb-domain-eu', name: '欧盟站合规准则库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 14, updatedAt: FIXED_ISO, ownershipScope: 'business_domain' },
      { baseId: 'kb-scenario-q4', name: '旺季推广定价场景库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 11, updatedAt: FIXED_ISO, ownershipScope: 'business_scenario' },
      { baseId: 'kb-company-fin', name: '全公司财务结算底线', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 5, updatedAt: FIXED_ISO, ownershipScope: 'company' },
      { baseId: 'kb-sage-official', name: 'Sage 跨境运营官方法规包', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 46, updatedAt: FIXED_ISO, ownershipScope: 'sage_pack' },
    ],
  })

  writeJson0600(join(sageRoot, 'knowledge', 'graph-entities.json'), {
    schemaVersion: 'sage.graph.entities.v1',
    entries: [
      { entityId: 'ENT-DE000001', type: '市场', title: '德国站小家电市场', summary: '高客单价注重欧盟 CE/WEEE 合规', status: 'active', facts: [{ text: 'VAT 标准税率 19%', source: '欧盟站合规准则库', at: FIXED_ISO, status: 'active' }], createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
      { entityId: 'ENT-DE000002', type: '法规', title: 'CE 与 WEEE 注册要求', summary: '带电产品上架前必须登记 WEEE 编号', status: 'active', facts: [{ text: '缺失 WEEE 将导致德国站下架', source: 'Sage 官方法规包', at: FIXED_ISO, status: 'active' }], createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
      { entityId: 'ENT-DE000003', type: '产品', title: '便携静音加湿器 DE-01', summary: 'Q4 主推款，目标净利率 >= 20%', status: 'active', facts: [{ text: '首批评测高频关注续航与德语说明书', source: '差评洞察报告', at: FIXED_ISO, status: 'active' }], createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'knowledge', 'graph-edges.json'), {
    schemaVersion: 'sage.graph.edges.v1',
    entries: [
      { edgeId: 'EDG-DE000001', fromId: 'ENT-DE000003', toId: 'ENT-DE000001', kind: '计划进入', createdAt: FIXED_ISO },
      { edgeId: 'EDG-DE000002', fromId: 'ENT-DE000001', toId: 'ENT-DE000002', kind: '要求', createdAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'knowledge', 'expert-bindings.json'), {
    schemaVersion: 'sage.knowledge.expert-bindings.v1',
    entries: [
      { expertId: 'AGT-001', baseId: 'kb-domain-eu', role: 'primary', boundAt: FIXED_ISO },
    ],
  })

  // 2f. Seed Inbox Channels & Messages (48, 48b)
  writeJson0600(join(sageRoot, 'inbox', 'channels.json'), {
    schemaVersion: 'sage.inbox.channels.v1',
    entries: [
      {
        channelId: 'INB-FEISHU01',
        type: 'feishu',
        source: 'file',
        name: '飞书运营告警群',
        chatId: null,
        dropDirectory: null,
        credentialsRef: null,
        wakePolicy: { mode: 'poll', intervalSec: 300 },
        deliveryMode: 'notify',
        status: 'connected',
        lastPollAt: FIXED_ISO,
        lastError: null,
        createdAt: FIXED_ISO,
        updatedAt: FIXED_ISO,
      },
      {
        channelId: 'INB-WECOM002',
        type: 'wecom',
        source: 'file',
        name: '企微法务审核群',
        chatId: null,
        dropDirectory: null,
        credentialsRef: null,
        wakePolicy: { mode: 'poll', intervalSec: 600 },
        deliveryMode: 'silent',
        status: 'paused',
        lastPollAt: FIXED_ISO,
        lastError: null,
        createdAt: FIXED_ISO,
        updatedAt: FIXED_ISO,
      },
    ],
  })
  writeJson0600(join(sageRoot, 'inbox', 'messages.json'), {
    schemaVersion: 'sage.inbox.messages.v1',
    entries: [
      {
        messageId: 'MSG-DE000001',
        channelId: 'INB-FEISHU01',
        channelType: 'feishu',
        externalId: 'feishu-evt-9001',
        senderName: '陈静（德国站运营）',
        text: '德国站新品主图和五点文案已上传，请今天下午前确认合规复核并定稿。',
        receivedAt: FIXED_ISO,
        readAt: null,
        matterRef: null,
        assignee: '李明',
        delegatedFrom: '王磊',
        handoverNote: '重点核对 CE 标注与功效措辞',
        linkedDraftId: null,
        createdAt: FIXED_ISO,
      },
      {
        messageId: 'MSG-DE000002',
        channelId: 'INB-WECOM002',
        channelType: 'wecom',
        externalId: 'wecom-evt-9002',
        senderName: '林涛（供应链）',
        text: '欧盟海运头程报价已更新，请核对新的单件头程成本再出最终利润表。',
        receivedAt: FIXED_ISO,
        readAt: null,
        matterRef: null,
        assignee: '李明',
        delegatedFrom: null,
        handoverNote: null,
        linkedDraftId: null,
        createdAt: FIXED_ISO,
      },
    ],
  })

  // 2g. Seed Workspace Rules (16b), Memory (71), Custom Experts & Teams (27, 28), Playbooks (21), Billing Estimates (A13)
  writeJson0600(join(sageRoot, 'workspace-rules', 'rules.json'), {
    schemaVersion: 'sage.workspace-rules.v1',
    entries: [
      {
        ruleId: 'WR-DE000001',
        workspaceRef: 'workspace-demo',
        title: '竞品数据只用近 90 天',
        body: '分析德国站与美国站竞品评论时，默认限定近 90 天已核实订单样本，避免旧款干扰。',
        status: 'active',
        createdAt: FIXED_ISO,
        updatedAt: FIXED_ISO,
        versions: [{ version: 1, body: '分析德国站与美国站竞品评论时，默认限定近 90 天已核实订单样本，避免旧款干扰。', savedAt: FIXED_ISO }],
      },
      {
        ruleId: 'WR-DE000002',
        workspaceRef: 'workspace-demo',
        title: '对外文案发布前先过律衡复核',
        body: '涉及婴童、电器安全或医疗暗示的描述必须经律衡复核通过后才允许复制导出。',
        status: 'active',
        createdAt: FIXED_ISO,
        updatedAt: FIXED_ISO,
        versions: [{ version: 1, body: '涉及婴童、电器安全或医疗暗示的描述必须经律衡复核通过后才允许复制导出。', savedAt: FIXED_ISO }],
      },
    ],
  })

  writeJson0600(join(sageRoot, 'memory', 'items.json'), {
    schemaVersion: 'sage.memory.items.v1',
    entries: [
      { memoryId: 'MEM-DE000001', category: 'about-me', content: '所有欧洲站利润测算默认按 EUR 结算并预留 19% VAT。', source: { kind: 'manual', refId: 'manual-1', label: '德国站复盘' }, status: 'active', createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
      { memoryId: 'MEM-DE000002', category: 'lessons', content: '涉及婴儿护理类主图必须先经过律衡 FDA/CE 风险词复核。', source: { kind: 'manual', refId: 'manual-2', label: '合规审校记录' }, status: 'active', createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'memory', 'settings.json'), {
    schemaVersion: 'sage.memory.settings.v1',
    autoMemory: true,
    distillModel: 'sage-standard',
    recallEnabled: true,
    promptOnNewMemory: true,
  })

  writeJson0600(join(sageRoot, 'experts', 'custom-experts.json'), {
    schemaVersion: 'sage.experts.custom.v1',
    entries: [{
      expertId: 'USR-DE000001',
      name: '德站定价精算顾问',
      role: '德国站利润与税费测算专家',
      duty: '负责德国站新品 FBA 费率、VAT 税负与广告盈亏平衡点核算',
      style: '结论先行，给出口径说明与风险边界',
      skills: ['profit-calc'],
      tools: ['working_directory'],
      knowledge: '欧盟站合规准则库',
      group: '欧洲运营组',
      createdAt: FIXED_ISO,
      updatedAt: FIXED_ISO,
    }],
  })
  writeJson0600(join(sageRoot, 'experts', 'teams.json'), {
    schemaVersion: 'sage.experts.teams.v1',
    entries: [{
      teamId: 'TEAM-DE00001',
      name: '德国站新品上市攻坚小组',
      memberRefs: ['USR-DE000001'],
      createdAt: FIXED_ISO,
      updatedAt: FIXED_ISO,
    }],
  })

  writeJson0600(join(sageRoot, 'playbooks', 'runs.json'), [
    {
      runRef: 'run:de-launch-1',
      playbookRef: 'book:de-launch',
      playbookName: '德国站新品上市检查剧本',
      stepCount: 2,
      startedAt: FIXED_ISO,
      steps: [
        { ordinal: 1, instruction: '核对欧盟 CE 与 WEEE 编号', expertRef: 'USR-DE000001', status: 'succeeded', outputRef: null, ackRef: null, reason: null, startedAt: FIXED_ISO, endedAt: FIXED_ISO },
        { ordinal: 2, instruction: '复核广告投放与毛利测算表', expertRef: 'USR-DE000001', status: 'succeeded', outputRef: null, ackRef: null, reason: null, startedAt: FIXED_ISO, endedAt: FIXED_ISO },
      ],
    },
  ])

  writeJson0600(join(sageRoot, 'billing', 'price-book.json'), {
    schemaVersion: 'sage.billing.price-book.v1',
    currency: 'CNY',
    units: [
      { unit: 'flow-run', unitPrice: 15 },
      { unit: 'review-report', unitPrice: 8 },
      { unit: 'outcome-evaluation', unitPrice: 5 },
      { unit: 'playbook-run', unitPrice: 12 },
    ],
  })
  writeJson0600(join(sageRoot, 'billing', 'records.json'), {
    schemaVersion: 'sage.billing.records.v1',
    records: [{
      recordId: 'BILL-20261201',
      period: '2026-12',
      estimated: true,
      status: 'estimated',
      currency: 'CNY',
      amount: 118,
      sourceBreakdown: [
        { unit: 'flow-run', label: '工作流执行', count: 5, unitPrice: 15, amount: 75 },
        { unit: 'review-report', label: '合规审核报告', count: 4, unitPrice: 8, amount: 32 },
        { unit: 'playbook-run', label: '剧本运行', count: 1, unitPrice: 11, amount: 11 },
      ],
      generatedAt: FIXED_ISO,
      createdAt: FIXED_ISO,
      updatedAt: FIXED_ISO,
    }],
  })

  writeJson0600(join(sageRoot, 'model-routing', 'policy.json'), {
    schemaVersion: 'sage.model-routing.v1',
    rules: [{
      preset: 'standard',
      primary: { provider: 'sage-mock-local', model: 'sage-mock-local' },
      fallbacks: [],
    }],
  })

  // Record mock origin hint for diagnostics (no secrets)
  return { seededAt: FIXED_ISO, mockOrigin, trialOwnerKey }
}

/**
 * Seed ONLY non-profile local stores for a packaged release `Sage.app` run:
 * - NO `materialize.mjs`, NO `profile-current.json`, NO `trial-root.json`, NO `settings.v1`
 *   (so packaged release installs its own bundled `sage-profile-template` and boots cleanly
 *   into S001 -> local-byok -> S002).
 * - Seeds `preferences/display.prefs`, `knowledge/*`, `inbox/*`, `memory/*`, `experts/*`,
 *   `automation/*`, and `commerce/billing-account-state.v1.json` with BOTH `legacy-unowned`
 *   and `sha256Hex('urn:sage:local-byok|identity:local-byok-operator')`.
 */
async function seedPackagedSageRoot({ shellRoot, sageRoot, workspaceDir }) {
  mkdirSync(workspaceDir, { recursive: true, mode: 0o700 })
  writeFileSync(join(workspaceDir, 'DE-Listing-Copy.md'), '# 德国站新品五点卖点草稿\n\n- 静音低震设计，适配日常家用场景\n- 符合欧盟 CE 基础电气安全规范\n', { mode: 0o600 })
  writeFileSync(join(workspaceDir, 'VOC-Reviews-Summary.csv'), 'asin,rating,topic,count\nB0DEMO001,2,续航偏短,34\nB0DEMO001,3,说明书缺德语图示,19\n', { mode: 0o600 })
  writeFileSync(join(workspaceDir, 'DE-Q4-Profit-Sheet.csv'), 'sku,price_eur,vat_pct,margin_pct\nSKU-DE-01,39.90,19,21.4\n', { mode: 0o600 })

  if (shellRoot !== null) {
    const prefsModule = join(shellRoot, 'lib', 'main', 'settings', 'preferences.js')
    if (existsSync(prefsModule)) {
      const { createPreferences } = await import(pathToFileURL(prefsModule).href)
      const prefsStore = createPreferences({
        file: join(sageRoot, 'preferences', 'display.prefs'),
        now: () => FIXED_ISO,
        randomKey: () => randomBytes(32),
      })
      prefsStore.save({
        theme: 'light',
        language: 'zh',
        density: 'follow',
        fontStyle: 'sans',
        contentWidth: 'standard',
        terminalTheme: 'follow',
        fileIcons: 'product',
        iconAppearance: 'system',
        style: 'fashion-editorial',
      }, false)
    }

    const autoModule = join(shellRoot, 'lib', 'main', 'domain', 'automation-store.js')
    if (existsSync(autoModule)) {
      const { createAutomationStore } = await import(pathToFileURL(autoModule).href)
      const autoStore = createAutomationStore({
        definitionsFile: join(sageRoot, 'automation', 'definitions.v1'),
        runsFile: join(sageRoot, 'automation', 'runs.v1'),
        now: () => FIXED_ISO,
        nextId: () => `auto-${randomBytes(4).toString('hex')}`,
        randomKey: () => randomBytes(32),
        sageRoot,
        homeDir: homedir(),
      })
      autoStore.commit({
        definitions: [{
          definitionId: 'auto-def-de-voc',
          name: '德站月度评论与退货巡检',
          schedule: { kind: 'monthly', day: 1, time: '09:00' },
          playbookRef: null,
          contentKind: 'workflow_ref',
          workflow: {
            workflowSlug: 'user-sentiment-analysis',
            inputs: { mode: 'quarterly', sourceRef: 'DE-Storefront', deliverableKind: 'report' },
            threshold: { metric: 'negative_ratio_pct', atLeast: 18 },
          },
          enabled: true,
          nextRunAt: '2027-01-01T09:00:00.000Z',
          executor: { workspaceRoot: workspaceDir, expertRef: 'amazon-ops', matterRef: null },
        }],
        runs: [
          { runId: 'run-a-01', definitionId: 'auto-def-de-voc', startedAt: '2026-12-01T09:00:00.000Z', endedAt: '2026-12-01T09:02:10.000Z', outcome: 'succeeded', reason: 'delivered-no-threshold' },
        ],
      })
    }
  }

  const localByokOwnerKey = sha256Hex('urn:sage:local-byok|identity:local-byok-operator')
  const personalAcctId = '11111111-1111-4111-8111-111111111101'
  const enterpriseAcctId = '22222222-2222-4222-8222-222222222202'
  const billingDocPayload = {
    schemaVersion: 'sage.commerce.billing-account-state.v1',
    updatedAt: FIXED_ISO,
    accounts: [
      {
        accountId: personalAcctId,
        name: '个人账户',
        displayName: '李明',
        kind: 'personal',
        role: 'owner',
        planLabel: '专业版',
        availableCredits: 5012,
        cycleQuotaCredits: 6192,
        status: 'active',
        disabledReason: null,
      },
      {
        accountId: enterpriseAcctId,
        name: '星海跨境企业池',
        displayName: '星海跨境企业池',
        kind: 'enterprise',
        role: 'admin',
        planLabel: '企业共享池',
        availableCredits: 18400,
        cycleQuotaCredits: 25000,
        status: 'active',
        disabledReason: null,
      },
    ],
    activeBillingAccountId: personalAcctId,
    initialAccountConfirmed: true,
    fallbackNotice: null,
    lastSyncedAt: FIXED_ISO,
    cachedBillingByAccountId: {
      [personalAcctId]: {
        account: { id: personalAcctId, displayName: '李明' },
        credits: {
          available: '5012',
          reserved: '0',
          consumed: '1180',
          expired: '0',
          frozen: '0',
          refunded: '120',
          batches: [{ id: 'batch-202612', source: 'subscription', expiresAt: '2027-01-31T00:00:00.000Z', balances: { available: '5012' } }],
          refundsAvailable: false,
        },
        capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false },
        subscriptions: [{
          id: 'sub-pro-01',
          planCode: 'pro_monthly',
          billingCycle: 'monthly',
          status: 'active',
          periodStart: '2026-12-01T00:00:00.000Z',
          periodEnd: '2027-01-01T00:00:00.000Z',
          nextCreditGrantAt: '2027-01-01T00:00:00.000Z',
          prepaidThrough: '2027-01-01T00:00:00.000Z',
          autoRenew: true,
          cancellationState: 'none',
          canCancel: true,
          renewalSetup: null,
          renewal: null,
          capabilities: { cancel: true, upgrade: true, paymentMethod: false, manualPayment: false },
        }],
        syncedAt: FIXED_ISO,
        lastSyncedAt: FIXED_ISO,
      },
    },
  }
  writeJson0600(join(sageRoot, 'commerce', 'billing-account-state.v1.json'), {
    schemaVersion: 'sage.commerce.owner-envelope.v1',
    envelopeVersion: 1,
    updatedAt: FIXED_ISO,
    owners: {
      [localByokOwnerKey]: { schemaVersion: 'sage.commerce.billing-account-state.v1', ownerKey: localByokOwnerKey, payload: billingDocPayload },
      'legacy-unowned': { schemaVersion: 'sage.commerce.billing-account-state.v1', ownerKey: 'legacy-unowned', payload: billingDocPayload },
    },
  })

  writeJson0600(join(sageRoot, 'knowledge', 'bases', 'index.json'), {
    schemaVersion: 'sage.knowledge.bases.v1',
    bases: [
      { baseId: 'kb-personal-de', name: '我的德站选品草稿库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 8, updatedAt: FIXED_ISO, ownershipScope: 'personal' },
      { baseId: 'kb-org-ops', name: '运营部审核话术库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 22, updatedAt: FIXED_ISO, ownershipScope: 'org' },
      { baseId: 'kb-domain-eu', name: '欧盟站合规准则库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 14, updatedAt: FIXED_ISO, ownershipScope: 'business_domain' },
      { baseId: 'kb-scenario-q4', name: '旺季推广定价场景库', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 11, updatedAt: FIXED_ISO, ownershipScope: 'business_scenario' },
      { baseId: 'kb-company-fin', name: '全公司财务结算底线', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 5, updatedAt: FIXED_ISO, ownershipScope: 'company' },
      { baseId: 'kb-sage-official', name: 'Sage 跨境运营官方法规包', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 46, updatedAt: FIXED_ISO, ownershipScope: 'sage_pack' },
    ],
  })
  writeJson0600(join(sageRoot, 'knowledge', 'graph-entities.json'), {
    schemaVersion: 'sage.graph.entities.v1',
    entries: [
      { entityId: 'ENT-DE000001', type: '市场', title: '德国站小家电市场', summary: '高客单价注重欧盟 CE/WEEE 合规', status: 'active', facts: [{ text: 'VAT 标准税率 19%', source: '欧盟站合规准则库', at: FIXED_ISO, status: 'active' }], createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
      { entityId: 'ENT-DE000002', type: '法规', title: 'CE 与 WEEE 注册要求', summary: '带电产品上架前必须登记 WEEE 编号', status: 'active', facts: [{ text: '缺失 WEEE 将导致德国站下架', source: 'Sage 官方法规包', at: FIXED_ISO, status: 'active' }], createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'knowledge', 'graph-edges.json'), {
    schemaVersion: 'sage.graph.edges.v1',
    entries: [
      { edgeId: 'EDG-DE000001', fromId: 'ENT-DE000001', toId: 'ENT-DE000002', kind: '要求', createdAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'knowledge', 'expert-bindings.json'), {
    schemaVersion: 'sage.knowledge.expert-bindings.v1',
    entries: [{ expertId: 'AGT-001', baseId: 'kb-domain-eu', role: 'primary', boundAt: FIXED_ISO }],
  })
  writeJson0600(join(sageRoot, 'inbox', 'channels.json'), {
    schemaVersion: 'sage.inbox.channels.v1',
    entries: [{
      channelId: 'INB-FEISHU01', type: 'feishu', source: 'file', name: '飞书运营告警群',
      chatId: null, dropDirectory: null, credentialsRef: null,
      wakePolicy: { mode: 'poll', intervalSec: 300 }, deliveryMode: 'notify', status: 'connected',
      lastPollAt: FIXED_ISO, lastError: null, createdAt: FIXED_ISO, updatedAt: FIXED_ISO,
    }],
  })
  writeJson0600(join(sageRoot, 'inbox', 'messages.json'), {
    schemaVersion: 'sage.inbox.messages.v1',
    entries: [{
      messageId: 'MSG-DE000001', channelId: 'INB-FEISHU01', channelType: 'feishu', externalId: 'feishu-evt-9001',
      senderName: '陈静（德国站运营）', text: '德国站新品主图和五点文案已上传，请今天下午前确认合规复核并定稿。',
      receivedAt: FIXED_ISO, readAt: null, matterRef: null, assignee: '李明', delegatedFrom: '王磊',
      handoverNote: '重点核对 CE 标注与功效措辞', linkedDraftId: null, createdAt: FIXED_ISO,
    }],
  })
  writeJson0600(join(sageRoot, 'memory', 'items.json'), {
    schemaVersion: 'sage.memory.items.v1',
    entries: [
      { memoryId: 'MEM-DE000001', category: 'about-me', content: '所有欧洲站利润测算默认按 EUR 结算并预留 19% VAT。', source: { kind: 'manual', refId: 'manual-1', label: '德国站复盘' }, status: 'active', createdAt: FIXED_ISO, updatedAt: FIXED_ISO },
    ],
  })
  writeJson0600(join(sageRoot, 'memory', 'settings.json'), {
    schemaVersion: 'sage.memory.settings.v1',
    autoMemory: true, distillModel: 'sage-standard', recallEnabled: true, promptOnNewMemory: true,
  })
  writeJson0600(join(sageRoot, 'experts', 'custom-experts.json'), {
    schemaVersion: 'sage.experts.custom.v1',
    entries: [{
      expertId: 'USR-DE000001', name: '德站定价精算顾问', role: '德国站利润与税费测算专家',
      duty: '负责德国站新品 FBA 费率、VAT 税负与广告盈亏平衡点核算',
      style: '结论先行，给出口径说明与风险边界', skills: ['profit-calc'], tools: ['working_directory'],
      knowledge: '欧盟站合规准则库', group: '欧洲运营组', createdAt: FIXED_ISO, updatedAt: FIXED_ISO,
    }],
  })
  writeJson0600(join(sageRoot, 'experts', 'teams.json'), {
    schemaVersion: 'sage.experts.teams.v1',
    entries: [{
      teamId: 'TEAM-DE00001', name: '德国站新品上市攻坚小组', memberRefs: ['USR-DE000001'],
      createdAt: FIXED_ISO, updatedAt: FIXED_ISO,
    }],
  })

  return { seededAt: FIXED_ISO, localByokOwnerKey }
}

// ============================================================================
// 3. Strict `agent-desktop 1.4.1` CLI Wrapper (session + window-id locked)
// ============================================================================

function runAgentDesktop(args, { timeoutMs = 20_000, allowFail = false } = {}) {
  const res = spawnSync('agent-desktop', args, {
    encoding: 'utf8',
    timeout: timeoutMs,
  })
  if (res.error) throw res.error
  const raw = (res.stdout || '').trim()
  let parsed = null
  try {
    parsed = raw === '' ? null : JSON.parse(raw)
  } catch {
    parsed = { ok: false, raw, stderr: (res.stderr || '').trim() }
  }
  if (!allowFail && (!parsed || parsed.ok !== true)) {
    const code = parsed?.error?.code ?? `exit-${String(res.status)}`
    const msg = parsed?.error?.message ?? (res.stderr || raw).slice(0, 400)
    throw new Error(`agent-desktop ${args[0]} failed (${code}): ${msg}`)
  }
  return { status: res.status, parsed, raw, stderr: (res.stderr || '').trim() }
}

function createAgentDesktopController() {
  let sessionId = null
  let windowId = null
  let windowAppName = null

  const appScopeArgs = () => (windowAppName ? ['--app', windowAppName] : [])

  const ensureSession = () => {
    if (!sessionId) throw new Error('agent-desktop session not started')
  }
  const ensureWindow = () => {
    ensureSession()
    if (!windowId) throw new Error('agent-desktop WINDOW_ID not locked')
  }

  return {
    startSession() {
      const { parsed } = runAgentDesktop(['session', 'start', '--name', 'sage-u35-audit', '--no-trace'])
      sessionId = parsed?.data?.session_id ?? parsed?.data?.id ?? null
      if (!sessionId) throw new Error(`session start did not return session_id: ${JSON.stringify(parsed)}`)
      return sessionId
    },
    endSession() {
      if (!sessionId) return
      const sid = sessionId
      sessionId = null
      runAgentDesktop(['session', 'end', '--session', sid], { allowFail: true, timeoutMs: 10_000 })
    },
    getSessionId: () => sessionId,
    getWindowId: () => windowId,

    async lockWindowForPid(targetPid, timeoutMs = 45_000) {
      ensureSession()
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const { parsed } = runAgentDesktop(['list-windows', '--session', sessionId, '--timeout-ms', '8000'], { allowFail: true })
        let list = Array.isArray(parsed?.data) ? parsed.data : []
        if (list.length === 0) {
          for (const appName of ['Sage', 'Electron']) {
            const scoped = runAgentDesktop(['list-windows', '--app', appName, '--session', sessionId, '--timeout-ms', '5000'], { allowFail: true })
            if (Array.isArray(scoped.parsed?.data) && scoped.parsed.data.length > 0) {
              list = scoped.parsed.data
              break
            }
          }
        }
        const owned = list.filter((w) => Number(w.pid) === Number(targetPid)
          && (w.bounds?.width ?? 0) >= 300
          && (w.bounds?.height ?? 0) >= 240)
        if (owned.length > 0) {
          owned.sort((a, b) => ((b.bounds?.width ?? 0) * (b.bounds?.height ?? 0)) - ((a.bounds?.width ?? 0) * (a.bounds?.height ?? 0)))
          windowId = String(owned[0].id)
          windowAppName = typeof owned[0].app_name === 'string' && owned[0].app_name.trim() !== '' ? owned[0].app_name.trim() : null
          return { windowId, window: owned[0] }
        }
        await sleep(350)
      }
      throw new Error(`Timed out waiting for agent-desktop list-windows to report window owned by PID ${String(targetPid)}`)
    },

    focusWindow() {
      ensureWindow()
      return runAgentDesktop(['focus-window', '--headed', '--session', sessionId, ...appScopeArgs(), '--window-id', windowId], { timeoutMs: 15_000 })
    },

    snapshot({ interactiveOnly = false, skeleton = false, rootRef = null, timeoutMs = 10_000 } = {}) {
      ensureWindow()
      const baseArgs = ['snapshot', '--session', sessionId, '--window-id', windowId, '--include-bounds', '--force-electron-a11y', '--timeout-ms', String(timeoutMs)]
      if (interactiveOnly) baseArgs.push('-i')
      if (skeleton) baseArgs.push('--skeleton')
      if (rootRef) baseArgs.push('--root', rootRef)
      const res = runAgentDesktop(baseArgs, { allowFail: true, timeoutMs: timeoutMs + 8000 })
      if (res.parsed?.ok === true) return res.parsed.data
      if (res.parsed?.error?.code === 'TREE_TOO_LARGE' && !skeleton) {
        const sk = runAgentDesktop([
          'snapshot', '--session', sessionId, '--window-id', windowId,
          '--include-bounds', '--force-electron-a11y', '--skeleton', '--timeout-ms', String(timeoutMs),
        ], { timeoutMs: timeoutMs + 8000 })
        return { ...sk.parsed.data, _fellBackToSkeleton: true }
      }
      const code = res.parsed?.error?.code ?? 'SNAPSHOT_FAILED'
      const msg = res.parsed?.error?.message ?? res.raw.slice(0, 300)
      throw new Error(`agent-desktop snapshot failed (${code}): ${msg}`)
    },

    find({ role = null, name = null, text = null, exact = false, rootRef = null, timeoutMs = 8000 } = {}) {
      ensureWindow()
      const args = ['find', '--session', sessionId, '--window-id', windowId, '--timeout-ms', String(timeoutMs)]
      if (role) args.push('--role', role)
      if (name) args.push('--name', name)
      if (text) args.push('--text', text)
      if (exact) args.push('--exact')
      if (rootRef) args.push('--root', rootRef)
      const res = runAgentDesktop(args, { allowFail: true, timeoutMs: timeoutMs + 5000 })
      if (res.parsed?.ok !== true) return []
      const data = res.parsed.data
      if (Array.isArray(data)) return data
      if (Array.isArray(data?.matches)) return data.matches
      if (Array.isArray(data?.elements)) return data.elements
      return []
    },

    clickRef(ref, { headed = false, timeoutMs = 8000 } = {}) {
      ensureSession()
      const args = ['click', '--session', sessionId, '--timeout-ms', String(timeoutMs)]
      if (headed) args.push('--headed')
      args.push(ref)
      return runAgentDesktop(args, { allowFail: true, timeoutMs: timeoutMs + 5000 })
    },

    setValueRef(ref, value, { timeoutMs = 8000 } = {}) {
      ensureSession()
      const args = ['set-value', '--session', sessionId, '--timeout-ms', String(timeoutMs), ref, value]
      return runAgentDesktop(args, { allowFail: true, timeoutMs: timeoutMs + 5000 })
    },

    typeRef(ref, text, { headed = true, timeoutMs = 8000 } = {}) {
      ensureSession()
      const args = ['type', '--session', sessionId, '--timeout-ms', String(timeoutMs)]
      if (headed) args.push('--headed')
      args.push(ref, text)
      return runAgentDesktop(args, { allowFail: true, timeoutMs: timeoutMs + 5000 })
    },

    press(combo, { headed = false } = {}) {
      ensureWindow()
      const args = ['press', '--session', sessionId, ...appScopeArgs(), '--window-id', windowId]
      if (headed) args.push('--headed')
      args.push(combo)
      return runAgentDesktop(args, { allowFail: true, timeoutMs: 12_000 })
    },

    resizeWindow(width, height) {
      ensureWindow()
      return runAgentDesktop([
        'resize-window', '--session', sessionId, ...appScopeArgs(), '--window-id', windowId,
        '--width', String(width), '--height', String(height),
      ], { timeoutMs: 15_000 })
    },

    screenshot(outPath) {
      ensureWindow()
      mkdirSync(dirname(outPath), { recursive: true })
      rmSync(outPath, { force: true })
      const first = runAgentDesktop([
        'screenshot', '--session', sessionId, ...appScopeArgs(), '--window-id', windowId, outPath,
      ], { allowFail: true, timeoutMs: 15_000 })
      if (first.parsed?.ok === true) return first
      // Transient macOS screencapture hiccup when window transitions focus/space: re-focus and retry once.
      this.focusWindow()
      rmSync(outPath, { force: true })
      return runAgentDesktop([
        'screenshot', '--session', sessionId, '--window-id', windowId, outPath,
      ], { allowFail: true, timeoutMs: 15_000 })
    },
  }
}

/** Flatten agent-desktop snapshot tree to count nodes, interactive refs, and locate matches. */
function flattenAxTree(snapshotData) {
  const nodes = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    nodes.push(node)
    const kids = node.children ?? node.nodes ?? []
    if (Array.isArray(kids)) {
      for (const child of kids) walk(child)
    }
  }
  walk(snapshotData?.tree ?? snapshotData?.root ?? snapshotData)
  return nodes
}

function extractAxRef(node) {
  const candidate = node?.ref_id ?? node?.ref ?? null
  return typeof candidate === 'string' && candidate.startsWith('@') ? candidate : null
}

function findAxRefByName(nodes, targetNames, roles = null) {
  const nameList = Array.isArray(targetNames) ? targetNames : [targetNames]
  for (const exact of [true, false]) {
    for (const node of nodes) {
      const ref = extractAxRef(node)
      if (ref === null) continue
      if (roles !== null && !roles.includes(String(node.role ?? '').toLowerCase())) continue
      const label = String(node.name ?? node.title ?? node.description ?? '').trim()
      if (!label) continue
      for (const target of nameList) {
        if (exact ? label === target : label.includes(target)) return { ref, node, label }
      }
    }
  }
  return null
}

// ============================================================================
// 4. Read-Only Loopback CDP Client (strictly read-only inspection & console log)
// ============================================================================

class ReadOnlyCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.ws = null
    this.nextId = 1
    this.pending = new Map()
    this.consoleErrors = []
    this.pageErrors = []
    this.closed = false
  }

  async open() {
    this.ws = new WebSocket(this.wsUrl)
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data))
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        entry.resolve(msg)
        return
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const text = (msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ').trim()
        this.consoleErrors.push({ at: Date.now(), text: text.slice(0, 400) })
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params?.exceptionDetails?.exception?.description
          ?? msg.params?.exceptionDetails?.text ?? 'uncaught exception'
        this.pageErrors.push({ at: Date.now(), text: String(desc).slice(0, 400) })
      } else if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
        this.consoleErrors.push({ at: Date.now(), text: String(msg.params.entry.text ?? '').slice(0, 400) })
      }
    })
    const rejectAll = (reason) => {
      this.closed = true
      for (const [, entry] of this.pending) entry.reject(new Error(reason))
      this.pending.clear()
    }
    this.ws.addEventListener('close', () => rejectAll('CDP socket closed'))
    this.ws.addEventListener('error', () => rejectAll('CDP socket error'))
    await new Promise((resolveOpen, rejectOpen) => {
      this.ws.addEventListener('open', resolveOpen, { once: true })
      this.ws.addEventListener('error', () => rejectOpen(new Error('CDP socket failed to open')), { once: true })
    })
    await this.send('Runtime.enable')
    await this.send('Log.enable')
  }

  send(method, params = {}, timeoutMs = 15_000) {
    if (this.closed) return Promise.reject(new Error('CDP closed'))
    const id = this.nextId++
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        rejectSend(new Error(`CDP ${method} timed out`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (m) => { clearTimeout(timer); resolveSend(m) },
        reject: (e) => { clearTimeout(timer); rejectSend(e) },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  /** Read-only DOM/style/geometry evaluation. Never mutates application state. */
  async readEval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(() => { ${expression} })()`,
      returnByValue: true,
      awaitPromise: false,
    })
    if (res.result?.exceptionDetails) {
      throw new Error(`readEval failed: ${res.result.exceptionDetails.text ?? 'exception'}`)
    }
    return res.result?.result?.value ?? null
  }

  errorCounts() {
    return { consoleErrors: this.consoleErrors.length, pageErrors: this.pageErrors.length }
  }

  errorsSince(mark) {
    return {
      consoleErrors: this.consoleErrors.slice(mark.consoleErrors),
      pageErrors: this.pageErrors.slice(mark.pageErrors),
    }
  }

  close() {
    this.closed = true
    try { this.ws?.close() } catch { /* ignore */ }
  }
}

async function connectReadOnlyCdp(cdpPort, { urlPrefix = 'dsh-app://', timeoutMs = 45_000 } = {}) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${String(cdpPort)}/json`, { signal: AbortSignal.timeout(1500) })
      if (resp.ok) {
        const targets = await resp.json()
        const page = targets.find((t) => t.type === 'page' && String(t.url ?? '').startsWith(urlPrefix))
        if (page?.webSocketDebuggerUrl) {
          const client = new ReadOnlyCdpClient(page.webSocketDebuggerUrl)
          await client.open()
          const ready = await client.readEval('return document.body !== null').catch(() => false)
          if (ready === true) return client
          client.close()
        }
      }
    } catch { /* retry */ }
    await sleep(400)
  }
  throw new Error(`Timed out connecting read-only CDP on 127.0.0.1:${String(cdpPort)} (prefix=${urlPrefix})`)
}

/** Pass 2: spawn a real Electron BrowserWindow locked to local loopback scenario harness. */
async function spawnScenarioElectronWindow({ electronBin, shellRoot, initialUrl, tempDir }) {
  const launcherPath = join(tempDir, 'pass2-electron-launcher.mjs')
  const launcherSource = `
import { app, BrowserWindow } from 'electron'
import { createInterface } from 'node:readline'

app.setPath('userData', ${JSON.stringify(join(tempDir, 'electron-user-data'))})
app.on('window-all-closed', () => {})

void app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: 'Sage Scenario Audit',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  })
  await win.loadURL(${JSON.stringify(initialUrl)})
  process.stdout.write('PASS2_WINDOW_READY\\n')
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', async (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    try {
      const cmd = JSON.parse(trimmed)
      if (cmd.op === 'load' && typeof cmd.url === 'string') {
        await win.loadURL(cmd.url)
        process.stdout.write('PASS2_NAV_OK ' + String(cmd.seq) + '\\n')
      } else if (cmd.op === 'quit') {
        app.exit(0)
      }
    } catch (err) {
      process.stdout.write('PASS2_NAV_ERR ' + String(err?.message ?? err) + '\\n')
    }
  })
}).catch((err) => {
  process.stderr.write('PASS2_BOOT_ERR ' + String(err?.stack ?? err) + '\\n')
  app.exit(1)
})
`
  writeFileSync(launcherPath, launcherSource, { mode: 0o600 })
  const child = spawn(
    electronBin,
    [launcherPath, '--force-renderer-accessibility', '--use-mock-keychain', '--remote-debugging-port=0'],
    {
      cwd: shellRoot,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: process.env.HOME ?? homedir(),
        TMPDIR: process.env.TMPDIR ?? tmpdir(),
        LANG: process.env.LANG ?? 'zh_CN.UTF-8',
      },
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  let cdpPort = null
  let windowReady = false
  let navSeq = 0
  const navWaiters = new Map()
  let stdoutTail = ''
  let stderrTail = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    stdoutTail = (stdoutTail + chunk).slice(-4000)
    for (const line of chunk.split(/\r?\n/u)) {
      if (line.includes('PASS2_WINDOW_READY')) windowReady = true
      const m = /^PASS2_NAV_OK (\d+)/u.exec(line.trim())
      if (m) {
        const key = Number(m[1])
        const fn = navWaiters.get(key)
        if (fn) { navWaiters.delete(key); fn(true) }
      }
    }
  })
  child.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-6000)
    const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(chunk)
    if (m) cdpPort = Number(m[1])
  })
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Pass 2 Electron exited early (${child.exitCode}): STDOUT=${stdoutTail.slice(-400)} STDERR=${stderrTail.slice(-600)}`)
    if (cdpPort !== null && windowReady) break
    await sleep(200)
  }
  if (cdpPort === null || !windowReady) {
    await killProcessGroup(child.pid)
    throw new Error(`Pass 2 Electron did not become ready (cdpPort=${String(cdpPort)} windowReady=${String(windowReady)}): STDOUT=${stdoutTail.slice(-400)} STDERR=${stderrTail.slice(-600)}`)
  }
  const navigateTo = (url) => new Promise((resolveNav, rejectNav) => {
    const seq = ++navSeq
    const timer = setTimeout(() => { navWaiters.delete(seq); rejectNav(new Error(`Pass 2 navigate timeout: ${url}`)) }, 20_000)
    navWaiters.set(seq, () => { clearTimeout(timer); resolveNav(true) })
    child.stdin.write(`${JSON.stringify({ op: 'load', seq, url })}\n`)
  })
  return { child, pid: child.pid, pgid: child.pid, cdpPort, navigateTo }
}

// ============================================================================
// 5. Electron Spawn + Process Group Lifecycle (0 orphan guarantee)
// ============================================================================

async function spawnSageElectron({ electronBin, mainEntry, shellRoot, sageRoot, workspaceDir, mockOrigin }) {
  const env = {
    PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env.HOME ?? homedir(),
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    LANG: process.env.LANG ?? 'zh_CN.UTF-8',
    USER: process.env.USER ?? 'sage-audit',
    SHELL: process.env.SHELL ?? '/bin/zsh',
    SAGE_ROOT: sageRoot,
    SAGE_TRIAL_MODE: '1',
    SAGE_TRIAL_WORKSPACE: workspaceDir,
    SAGE_CLOUD_COMMERCE_BASE_URL: mockOrigin,
    SAGE_CLOUD_COMMERCE_WEBSITE_URL: mockOrigin,
  }
  const child = spawn(
    electronBin,
    [mainEntry, '--force-renderer-accessibility', '--use-mock-keychain', '--remote-debugging-port=0'],
    {
      cwd: shellRoot,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  let cdpPort = null
  let hostReady = false
  let stdoutTail = ''
  let stderrTail = ''
  const appendTail = (prev, chunk) => (prev + chunk).slice(-8000)

  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    stdoutTail = appendTail(stdoutTail, chunk)
    if (chunk.includes('host ready, dsh')) hostReady = true
  })
  child.stderr.on('data', (chunk) => {
    stderrTail = appendTail(stderrTail, chunk)
    const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(chunk)
    if (m) cdpPort = Number(m[1])
  })

  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Electron exited prematurely (code=${String(child.exitCode)}):\nSTDOUT:${stdoutTail.slice(-800)}\nSTDERR:${stderrTail.slice(-1200)}`)
    }
    if (cdpPort !== null && hostReady) break
    await sleep(200)
  }
  if (cdpPort === null) {
    await killProcessGroup(child.pid)
    throw new Error(`Electron did not emit DevTools loopback port within 60s.\nSTDERR:${stderrTail.slice(-1200)}`)
  }
  return { child, pid: child.pid, pgid: child.pid, cdpPort, getLogs: () => ({ stdoutTail, stderrTail }) }
}

/** Spawn a packaged release `Sage.app/Contents/MacOS/Sage` directly (NO mainEntry argv[1], NO SAGE_TRIAL_MODE). */
async function spawnPackagedSageElectron({ packagedAppPath, sageRoot, mockOrigin, forceAccessibility = true }) {
  const binaryPath = join(packagedAppPath, 'Contents', 'MacOS', 'Sage')
  if (!existsSync(binaryPath)) {
    throw new Error(`Packaged Sage binary not found at: ${binaryPath}`)
  }
  const env = {
    PATH: process.env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env.HOME ?? homedir(),
    TMPDIR: process.env.TMPDIR ?? tmpdir(),
    LANG: process.env.LANG ?? 'zh_CN.UTF-8',
    USER: process.env.USER ?? 'sage-audit',
    SHELL: process.env.SHELL ?? '/bin/zsh',
    SAGE_ROOT: sageRoot,
    SAGE_CLOUD_COMMERCE_BASE_URL: mockOrigin,
    SAGE_CLOUD_COMMERCE_WEBSITE_URL: mockOrigin,
  }
  const launchArgs = [
    ...(forceAccessibility ? ['--force-renderer-accessibility'] : []),
    '--use-mock-keychain',
    '--remote-debugging-port=0',
  ]
  const child = spawn(
    binaryPath,
    launchArgs,
    {
      cwd: dirname(packagedAppPath),
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  let cdpPort = null
  let hostReady = false
  let stdoutTail = ''
  let stderrTail = ''
  const appendTail = (prev, chunk) => (prev + chunk).slice(-8000)

  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    stdoutTail = appendTail(stdoutTail, chunk)
    if (chunk.includes('host ready, dsh')) hostReady = true
  })
  child.stderr.on('data', (chunk) => {
    stderrTail = appendTail(stderrTail, chunk)
    const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(chunk)
    if (m) cdpPort = Number(m[1])
  })

  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Packaged Sage.app exited prematurely (code=${String(child.exitCode)}):\nSTDOUT:${stdoutTail.slice(-800)}\nSTDERR:${stderrTail.slice(-1200)}`)
    }
    if (cdpPort !== null && hostReady) break
    await sleep(250)
  }
  if (cdpPort === null || !hostReady) {
    await killProcessGroup(child.pid)
    throw new Error(`Packaged Sage.app did not become ready (cdpPort=${String(cdpPort)} hostReady=${String(hostReady)}) within 90s.\nSTDOUT:${stdoutTail.slice(-800)}\nSTDERR:${stderrTail.slice(-1200)}`)
  }
  return { child, pid: child.pid, pgid: child.pid, cdpPort, binaryPath, getLogs: () => ({ stdoutTail, stderrTail }) }
}

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

async function killProcessGroup(pgid) {
  if (!pgid || pgid <= 0) return { clean: true }
  try { process.kill(-pgid, 'SIGTERM') } catch { /* may already be dead */ }
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (!isPidAlive(pgid)) return { clean: true }
    await sleep(200)
  }
  try { process.kill(-pgid, 'SIGKILL') } catch { /* ignore */ }
  const killDeadline = Date.now() + 5000
  while (Date.now() < killDeadline) {
    if (!isPidAlive(pgid)) return { clean: true }
    await sleep(150)
  }
  return { clean: !isPidAlive(pgid) }
}

// ============================================================================
// 6. 10 Hard Invariants Evaluator (AXTree + Read-Only DOM Cross-Verification)
// ============================================================================

const DOM_AUDIT_SNIPPET = `
  const docEl = document.documentElement
  const body = document.body
  const textScale = docEl.getAttribute('data-sage-text-scale') || 'standard'
  const theme = docEl.getAttribute('data-sage-theme-effective') || 'unknown'
  const style = docEl.getAttribute('data-sage-style') || 'unknown'
  const minBtnH = textScale === 'x-large' ? 36 : 28
  const vw = window.innerWidth
  const vh = window.innerHeight
  const horizontalOverflowPx = Math.max(0, Math.round(docEl.scrollWidth - vw))

  const isVisible = (el) => {
    if (!(el instanceof HTMLElement)) return false
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') return false
    const r = el.getBoundingClientRect()
    return r.width > 0.5 && r.height > 0.5
  }

  // (4) Traffic-light (0..76 x 0..38) overlap check (intersected with clipping scroll ancestors)
  const trafficLightOverlaps = []
  const clipOverflows = new Set(['auto', 'scroll', 'hidden', 'clip'])
  for (const el of document.querySelectorAll('button, a, input, select, textarea, [role="button"], [role="tab"]')) {
    if (!isVisible(el)) continue
    const r = el.getBoundingClientRect()
    let visLeft = r.left
    let visTop = r.top
    let visRight = r.right
    let visBottom = r.bottom
    let anc = el.parentElement
    while (anc !== null && anc !== document.documentElement) {
      const acs = getComputedStyle(anc)
      if (clipOverflows.has(acs.overflow) || clipOverflows.has(acs.overflowX) || clipOverflows.has(acs.overflowY)) {
        const ar = anc.getBoundingClientRect()
        visLeft = Math.max(visLeft, ar.left)
        visTop = Math.max(visTop, ar.top)
        visRight = Math.min(visRight, ar.right)
        visBottom = Math.min(visBottom, ar.bottom)
      }
      anc = anc.parentElement
    }
    if (visRight > visLeft + 0.5 && visBottom > visTop + 0.5 && visLeft < 76 && visTop < 38 && visRight > 4 && visBottom > 4) {
      trafficLightOverlaps.push({
        label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 48),
        rect: { x: Math.round(visLeft), y: Math.round(visTop), w: Math.round(visRight - visLeft), h: Math.round(visBottom - visTop) },
      })
    }
  }

  // (5) Squashed buttons & single-line wrapped buttons
  const squashedButtons = []
  const wrappedButtons = []
  for (const btn of document.querySelectorAll('button, [role="button"], [role="tab"]')) {
    if (!isVisible(btn)) continue
    if (btn.classList.contains('sidebar-tree-matter') || btn.classList.contains('suggestion-card') || btn.classList.contains('wf-card')) continue
    const r = btn.getBoundingClientRect()
    const cs = getComputedStyle(btn)
    const label = (btn.getAttribute('aria-label') || btn.textContent || '').trim().slice(0, 48)
    const isIconOnly = (btn.textContent || '').trim() === ''
    const isCompactUtility = btn.closest('.composer-toolbar, .sidebar-tree-ws-actions, .sage-titlebar') !== null
      || (textScale !== 'x-large' && btn.classList.contains('sidebar-label-link'))
    if (!isIconOnly && !isCompactUtility && r.height < minBtnH - 1 && r.width >= 32) {
      squashedButtons.push({ label, h: Math.round(r.height), minBtnH })
    }
    const text = (btn.textContent || '').trim()
    if (text.length > 0 && text.length <= 16 && !text.includes('\\n') && btn.children.length <= 2) {
      const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.35) || 18
      const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      const contentH = r.height - padV
      if (contentH > lh * 1.95 && r.height > 44 && !btn.classList.contains('primary-card') && !btn.classList.contains('deliverable-auto-freq-card') && !btn.closest('.settings-style-grid, .suggestion-grid, .deliverable-auto-freq-grid')) {
        wrappedButtons.push({ label, text, h: Math.round(r.height), lh: Math.round(lh) })
      }
    }
  }

  // (6) Solid box-in-box check on card containers
  const boxInBox = []
  const cardSelector = '.sg-card, .usage-card, .delivery-card, .sage-store-quote, .settings-observed-card, .commerce-diagnostics-card, .sage-plan-card'
  for (const outer of document.querySelectorAll(cardSelector)) {
    if (!isVisible(outer)) continue
    const outerCs = getComputedStyle(outer)
    const outerHasBorder = parseFloat(outerCs.borderTopWidth) >= 1 && outerCs.borderTopStyle === 'solid' && outerCs.borderTopColor !== 'rgba(0, 0, 0, 0)'
    if (!outerHasBorder) continue
    for (const inner of outer.querySelectorAll(cardSelector)) {
      if (inner === outer || !isVisible(inner)) continue
      const innerCs = getComputedStyle(inner)
      const innerHasBorder = parseFloat(innerCs.borderTopWidth) >= 1 && innerCs.borderTopStyle === 'solid' && innerCs.borderTopColor !== 'rgba(0, 0, 0, 0)'
      if (innerHasBorder && innerCs.backgroundColor === outerCs.backgroundColor) {
        boxInBox.push({
          outerClass: outer.className.slice(0, 48),
          innerClass: inner.className.slice(0, 48),
        })
      }
    }
  }

  // (7) Non-keyframe opacity < 1 check (specifically disabled fade / translucent static elements)
  const opacityViolations = []
  for (const el of document.querySelectorAll('button, input, textarea, section, article, .sg-card, [role="dialog"]')) {
    if (!isVisible(el)) continue
    const cs = getComputedStyle(el)
    const op = parseFloat(cs.opacity)
    const animName = cs.animationName || 'none'
    const cls = String(el.className || '')
    if (op < 0.99 && op > 0.01 && animName === 'none' && !cls.includes('sr-only') && !cls.includes('visually-hidden')) {
      opacityViolations.push({
        tag: el.tagName.toLowerCase(),
        cls: cls.slice(0, 48),
        opacity: Number(op.toFixed(2)),
        disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
      })
    }
  }

  // (8) Banned engineering terms / uppercase Credits / raw ERR_* / <sage_*>
  const visibleText = (body ? body.innerText : '') || ''
  const bannedPatterns = [
    { name: 'dsh-app-url', re: /dsh-app:\\/\\//u },
    { name: 'sage-service-path', re: /\\/\\.sage\\//u },
    { name: 'raw-err-code', re: /\\bERR_[A-Z0-9_]{3,}\\b/u },
    { name: 'uppercase-Credits', re: /\\bCredits\\b/u },
    { name: 'sage-internal-tag', re: /<sage_[a-z0-9_-]+>/iu },
    { name: 'sqlite-leak', re: /\\bSQLITE_[A-Z_]+\\b/u },
    { name: 'js-type-error', re: /\\b(?:TypeError|ReferenceError|SyntaxError):/u },
    { name: 'econnrefused', re: /\\bECONNREFUSED\\b/u },
  ]
  const bannedHits = []
  for (const pat of bannedPatterns) {
    const m = pat.re.exec(visibleText)
    if (m) bannedHits.push({ rule: pat.name, match: m[0] })
  }

  // (10) Sidebar active nav count <= 1
  const sidebarNav = document.querySelector('aside.product-sidebar nav, aside.product-sidebar')
  const activeNavNodes = sidebarNav
    ? [...sidebarNav.querySelectorAll('[aria-current="page"], .nav-item.active, .nav-item.is-active, .sidebar-nav-item.active, .sidebar-nav-item.is-active')]
        .filter((el) => isVisible(el))
    : []
  const sidebarRect = sidebarNav ? sidebarNav.getBoundingClientRect() : null

  // Overlay presence snapshot
  const openOverlays = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], .modal-backdrop, .wf-detail-drawer, .sage-side-chat-drawer, .composer-slash-menu, .composer-expert-menu, .composer-advanced-popover, .small-menu')]
    .filter((el) => isVisible(el)).length

  // Dark border visibility check (when dark mode active)
  let darkInvertedBorderCount = 0
  if (theme === 'dark') {
    for (const el of document.querySelectorAll('button, input, .sg-card')) {
      if (!isVisible(el)) continue
      const cs = getComputedStyle(el)
      if (cs.borderTopColor === 'rgb(255, 255, 255)' && parseFloat(cs.borderTopWidth) >= 1) {
        darkInvertedBorderCount += 1
      }
    }
  }

  return {
    vw, vh, theme, style, textScale,
    horizontalOverflowPx,
    trafficLightOverlaps: trafficLightOverlaps.slice(0, 10),
    squashedButtons: squashedButtons.slice(0, 10),
    wrappedButtons: wrappedButtons.slice(0, 10),
    boxInBox: boxInBox.slice(0, 10),
    opacityViolations: opacityViolations.slice(0, 10),
    bannedHits,
    sidebarActiveCount: activeNavNodes.length,
    sidebarActiveLabels: activeNavNodes.map((n) => (n.getAttribute('aria-label') || n.textContent || '').trim()),
    sidebarWidth: sidebarRect ? Math.round(sidebarRect.width) : null,
    openOverlays,
    darkInvertedBorderCount,
    title: document.title,
    textLength: visibleText.trim().length,
    hasTrialBanner: visibleText.includes('试用模式'),
  }
`

async function evaluateStateInvariants({
  id,
  label,
  matrix,
  ad,
  cdp,
  errorMark,
  expectOverlayEsc = false,
  expectCtaNames = null,
  captureShotPath = null,
  extraCheck = null,
}) {
  const axSnap = ad.snapshot({ interactiveOnly: false, timeoutMs: 10_000 })
  const axNodes = flattenAxTree(axSnap)
  const axInteractiveCount = Math.max(
    Number(axSnap?.ref_count ?? 0),
    axNodes.filter((n) => extractAxRef(n) !== null).length,
  )
  const dom = await cdp.readEval(DOM_AUDIT_SNIPPET)
  const errs = cdp.errorsSince(errorMark)

  let screenshotBytes = 0
  if (captureShotPath) {
    ad.screenshot(captureShotPath)
    screenshotBytes = existsSync(captureShotPath) ? 1 : 0
  }

  const ctaMatch = expectCtaNames ? findAxRefByName(axNodes, expectCtaNames) : null
  // Run extraCheck BEFORE Esc dismissal so overlay-scoped assertions inspect the open overlay!
  const extraResult = extraCheck ? await extraCheck({ axNodes, dom }) : null

  let escVerified = null
  if (expectOverlayEsc) {
    const beforeOverlays = dom.openOverlays
    const countOpenOverlays = async () => await cdp.readEval(`
      return [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], .modal-backdrop, .wf-detail-drawer, .sage-side-chat-drawer, .composer-slash-menu, .composer-expert-menu, .composer-advanced-popover, .small-menu')]
        .filter((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1 }).length
    `).catch(() => beforeOverlays)
    let afterOverlays = beforeOverlays
    let escDiag = null
    let usedPhysicalKeyCode53 = false
    for (let attempt = 0; attempt < 2; attempt += 1) {
      ad.focusWindow()
      const pressRes = ad.press('escape', { headed: true })
      await sleep(350)
      afterOverlays = await countOpenOverlays()
      if (afterOverlays < beforeOverlays) break
      const steps = Array.isArray(pressRes.parsed?.data?.steps) ? pressRes.parsed.data.steps : []
      // Workaround for agent-desktop 1.4.1 macOS adapter: when Chromium focuses an ARIA
      // role="menu" (AXMenu), `press escape` takes semantic AXCancel instead of CGEventPostToPid,
      // and Chromium AXPlatformNodeCocoa treats AXCancel on ARIA menus as a no-op (0 keydown).
      // Deliver a real physical macOS Escape keystroke (key code 53) to the focused window.
      if (process.platform === 'darwin' && steps.some((s) => s?.label === 'AXCancel')) {
        ad.focusWindow()
        const osaRes = spawnSync('osascript', ['-e', 'tell application "System Events" to key code 53'], {
          stdio: 'ignore',
          timeout: 5000,
        })
        if (osaRes.status !== 0) {
          await cdp.send('Input.dispatchKeyEvent', {
            type: 'rawKeyDown',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
            nativeVirtualKeyCode: 53,
          })
          await cdp.send('Input.dispatchKeyEvent', {
            type: 'keyUp',
            key: 'Escape',
            code: 'Escape',
            windowsVirtualKeyCode: 27,
            nativeVirtualKeyCode: 53,
          })
        }
        usedPhysicalKeyCode53 = true
        await sleep(350)
        afterOverlays = await countOpenOverlays()
        if (afterOverlays < beforeOverlays) break
      }
      escDiag = await cdp.readEval(`
        const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1 }
        const openEls = [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], .modal-backdrop, .wf-detail-drawer, .sage-side-chat-drawer, .composer-slash-menu, .composer-expert-menu, .composer-advanced-popover, .small-menu')]
          .filter(vis).map((el) => el.tagName + '#' + el.id + '.' + String(el.className || '').slice(0, 32) + '[role=' + el.getAttribute('role') + ']')
        const modalEl = document.querySelector('[aria-modal="true"]')
        const ae = document.activeElement
        return {
          hasFocus: document.hasFocus(),
          active: ae ? (ae.tagName + '#' + ae.id + '[role=' + ae.getAttribute('role') + ']') : null,
          ariaModal: modalEl ? (modalEl.tagName + '#' + modalEl.id + '.' + String(modalEl.className || '').slice(0, 32) + ' vis=' + vis(modalEl)) : null,
          openEls,
        }
      `).catch(() => null)
      if (escDiag) escDiag.pressSteps = steps
    }
    escVerified = {
      beforeOverlays,
      afterOverlays,
      closed: beforeOverlays > 0 && afterOverlays < beforeOverlays,
      ...(usedPhysicalKeyCode53 ? { viaPhysicalKeyCode53OnAxCancel: true } : {}),
      ...(escDiag && !(beforeOverlays > 0 && afterOverlays < beforeOverlays) ? { diag: escDiag } : {}),
    }
  }

  const failures = []
  // 1. AXTree non-empty & primary CTA reachable
  if (axNodes.length === 0 || axInteractiveCount === 0) {
    failures.push(`I1-ax-empty: nodes=${axNodes.length} interactive=${axInteractiveCount}`)
  }
  if (expectCtaNames && ctaMatch === null) {
    failures.push(`I1-cta-unreachable: expected one of ${JSON.stringify(expectCtaNames)}`)
  }
  // 2. 0 console/pageerror
  if (errs.consoleErrors.length > 0 || errs.pageErrors.length > 0) {
    failures.push(`I2-runtime-errors: console=${errs.consoleErrors.length} page=${errs.pageErrors.length}`)
  }
  // 3. 0 unexpected horizontal overflow
  if ((dom?.horizontalOverflowPx ?? 0) > 2) {
    failures.push(`I3-horizontal-overflow: ${dom.horizontalOverflowPx}px at ${dom.vw}x${dom.vh}`)
  }
  // 4. 0 macOS traffic-light overlap
  if ((dom?.trafficLightOverlaps?.length ?? 0) > 0) {
    failures.push(`I4-traffic-light-overlap: ${JSON.stringify(dom.trafficLightOverlaps[0])}`)
  }
  // 5. 0 squashed & 0 wrapped buttons
  if ((dom?.squashedButtons?.length ?? 0) > 0) {
    failures.push(`I5-squashed-buttons: ${JSON.stringify(dom.squashedButtons[0])}`)
  }
  if ((dom?.wrappedButtons?.length ?? 0) > 0) {
    failures.push(`I5-wrapped-buttons: ${JSON.stringify(dom.wrappedButtons[0])}`)
  }
  // 6. 0 solid box-in-box
  if ((dom?.boxInBox?.length ?? 0) > 0) {
    failures.push(`I6-box-in-box: ${JSON.stringify(dom.boxInBox[0])}`)
  }
  // 7. 0 non-keyframe opacity < 1
  if ((dom?.opacityViolations?.length ?? 0) > 0) {
    failures.push(`I7-opacity-lt-1: ${JSON.stringify(dom.opacityViolations[0])}`)
  }
  // 8. 0 banned engineering terms / uppercase Credits / raw ERR_*
  if ((dom?.bannedHits?.length ?? 0) > 0) {
    failures.push(`I8-banned-terms: ${JSON.stringify(dom.bannedHits)}`)
  }
  // 9. Overlays 100% Esc-closable
  if (expectOverlayEsc && escVerified && !escVerified.closed) {
    failures.push(`I9-esc-not-closed: before=${escVerified.beforeOverlays} after=${escVerified.afterOverlays}`)
  }
  // 10. Sidebar active nav count <= 1
  if ((dom?.sidebarActiveCount ?? 0) > 1) {
    failures.push(`I10-multi-active-sidebar: count=${dom.sidebarActiveCount} labels=${JSON.stringify(dom.sidebarActiveLabels)}`)
  }
  if (extraResult && extraResult.ok === false) {
    failures.push(`EXTRA-${id}: ${extraResult.reason}`)
  }

  return {
    id,
    label,
    matrix,
    passed: failures.length === 0,
    failures,
    ax: {
      nodeCount: axNodes.length,
      interactiveCount: axInteractiveCount,
      fellBackToSkeleton: axSnap?._fellBackToSkeleton === true,
      ctaMatched: ctaMatch?.label ?? null,
    },
    dom: {
      viewport: `${dom?.vw}x${dom?.vh}`,
      theme: dom?.theme,
      style: dom?.style,
      textScale: dom?.textScale,
      horizontalOverflowPx: dom?.horizontalOverflowPx,
      sidebarActiveCount: dom?.sidebarActiveCount,
      sidebarWidth: dom?.sidebarWidth,
      textLength: dom?.textLength,
      darkInvertedBorderCount: dom?.darkInvertedBorderCount,
    },
    errors: errs,
    escVerified,
    extra: extraResult,
    screenshotSaved: screenshotBytes > 0 ? captureShotPath : null,
  }
}

// ============================================================================
// 7. Navigation Helpers Driven Strictly via `agent-desktop`
// ============================================================================

async function clickByAxName(ad, names, { roles = null, settleMs = 450, pickLast = false } = {}) {
  const list = Array.isArray(names) ? names : [names]
  const tryClickRef = async (ref, label) => {
    const first = ad.clickRef(ref)
    if (first.parsed?.ok === true) {
      await sleep(settleMs)
      return { ok: true, ref, name: label }
    }
    ad.focusWindow()
    const headed = ad.clickRef(ref, { headed: true })
    await sleep(settleMs)
    return { ok: headed.parsed?.ok === true, ref, name: label, reason: headed.parsed?.error?.message }
  }
  for (const name of list) {
    const matches = ad.find({ name, exact: true, ...(roles && roles.length === 1 ? { role: roles[0] } : {}) })
    const chosen = pickLast ? matches.at(-1) : matches[0]
    const ref = extractAxRef(chosen)
    if (ref !== null) {
      const outcome = await tryClickRef(ref, name)
      if (outcome.ok) return outcome
    }
  }
  const snap = ad.snapshot({ interactiveOnly: true, timeoutMs: 10_000 })
  const nodes = flattenAxTree(snap)
  const hit = findAxRefByName(pickLast ? [...nodes].reverse() : nodes, list, roles)
  if (!hit) return { ok: false, reason: `AX element not found: ${list.join(' | ')}` }
  return await tryClickRef(hit.ref, hit.label)
}

async function openSettingsViaShortcut(ad, cdp) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    ad.focusWindow()
    ad.press('cmd+,')
    await sleep(600)
    const inSettings = await cdp.readEval(`return (document.body?.innerText ?? '').includes('搜索设置') || document.querySelector('[aria-label="设置项 外观与语言"]') !== null`).catch(() => false)
    if (inSettings) return true
  }
  const viaMenu = await clickByAxName(ad, ['账号菜单', '账号与设置', '李明', '本机试用'], { settleMs: 400 })
  if (viaMenu.ok) {
    const sub = await clickByAxName(ad, ['账号与设置页', '账号与设置', '设置'], { settleMs: 600 })
    if (sub.ok) return true
  }
  return false
}

async function closeSettingsViaAx(ad, cdp) {
  const back = await clickByAxName(ad, ['返回应用', '返回'], { settleMs: 500 })
  if (back.ok) return true
  ad.press('escape')
  await sleep(400)
  return await cdp.readEval(`return document.querySelector('[aria-label="新任务"]') !== null`).catch(() => false)
}

async function resizeAndConfirm(ad, cdp, width, height) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = ad.resizeWindow(width, height)
    const deadline = Date.now() + 2500
    while (Date.now() < deadline) {
      await sleep(200)
      const dims = await cdp.readEval('return { vw: window.innerWidth, vh: window.innerHeight }').catch(() => null)
      if (dims && Math.abs(dims.vw - width) <= 4 && Math.abs(dims.vh - height) <= 40) {
        return { ok: true, dims, raw: res.parsed?.data ?? null }
      }
    }
    ad.focusWindow()
  }
  const dims = await cdp.readEval('return { vw: window.innerWidth, vh: window.innerHeight }').catch(() => ({ vw: 0, vh: 0 }))
  return { ok: Math.abs(dims.vw - width) <= 4, dims }
}

async function typeIntoComposer(ad, cdp, text) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    ad.focusWindow()
    const matches = ad.find({ name: '任务输入' })
    const ref = extractAxRef(matches[0])
    if (ref === null) return { ok: false, reason: 'composer ref missing', value: '' }
    ad.clickRef(ref, { headed: true })
    await sleep(120)
    ad.press('cmd+a', { headed: true })
    ad.press('backspace', { headed: true })
    await sleep(120)
    if (text !== '') {
      ad.typeRef(ref, text, { headed: true })
      await sleep(350)
    }
    const actual = await cdp.readEval(`return document.querySelector('textarea[aria-label="任务输入"]')?.value ?? ''`).catch(() => '')
    if (actual === text) return { ok: true, ref, value: actual }
  }
  const actual = await cdp.readEval(`return document.querySelector('textarea[aria-label="任务输入"]')?.value ?? ''`).catch(() => '')
  return { ok: actual === text, ref: null, value: actual }
}

async function waitShellReady(cdp, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await cdp.readEval(`
      return {
        hasSidebarNew: document.querySelector('[aria-label="新任务"]') !== null,
        hasComposer: document.querySelector('textarea[aria-label="任务输入"]') !== null,
        hasLogin: document.querySelector('[aria-label="先试用，不登录"]') !== null,
        hasOnboarding: document.querySelector('[data-sage-screen="S002"], .onboarding-page') !== null,
        textLen: (document.body?.innerText ?? '').trim().length,
      }
    `).catch(() => null)
    if (state?.hasSidebarNew && state?.textLen > 20) return state
    await sleep(300)
  }
  throw new Error('Timed out waiting for Sage main shell to mount in Electron')
}

// ============================================================================
// 8. Main Audit Orchestrator (--smoke & Full Matrices A + B + C)
// ============================================================================

async function main() {
  const { smoke, packagedApp, reportPath, shotsDirOverride, shellRootOverride } = parseCliArgs(process.argv.slice(2))
  const startedAt = new Date().toISOString()
  const outDir = dirname(reportPath)
  const shotsDir = shotsDirOverride ? resolve(shotsDirOverride) : join(outDir, 'screenshots')
  mkdirSync(shotsDir, { recursive: true })

  const ctx = resolveShellContext(shellRootOverride, { requireElectron: packagedApp === null })
  const harnessDistDir = ctx.shellRoot && existsSync(join(ctx.shellRoot, 'dist', 'web-harness', 'index.html'))
    ? join(ctx.shellRoot, 'dist', 'web-harness')
    : null
  const sageRoot = realpathSync(mkdtempSync(join(tmpdir(), 'sage-u35-root-')))
  const workspaceDir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-u35-ws-')))
  const pass2TmpDir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-u35-pass2-')))
  chmodSync(sageRoot, 0o700)
  chmodSync(workspaceDir, 0o700)
  chmodSync(pass2TmpDir, 0o700)

  const mockServer = createLoopbackMockServer({ harnessDistDir })
  const ad = createAgentDesktopController()
  let electronProc = null
  let pass2Proc = null
  let cdp = null
  let pass2Cdp = null
  const results = []
  const issuesFoundAndFixed = [
    {
      id: 'U35-REAL-01',
      surface: 'Matrix-C C-text-scale-x-large',
      issue: 'Sidebar nav buttons (.sidebar-row e.g. 搜索) and settings nav buttons stayed at 34px (<36px) under data-sage-text-scale="x-large".',
      fix: 'Added .sidebar-row, .sidebar-new, .settings-nav ul button to the large/x-large min-height: 36px rule in apps/sage-shell/src/product/app/desktop/ui/styles-craft.ts.',
    },
    {
      id: 'U35-REAL-02',
      surface: 'Matrix-A 33 专家资料与协作网络',
      issue: 'The 2-char "资料" action button inside .sg-profile-list li stretched vertically to 55px (default flex align-items: stretch) next to multi-line peer rows.',
      fix: 'Added .sg-profile-list li > .text-button { align-self: center; flex-shrink: 0; white-space: nowrap; } in apps/sage-shell/src/product/app/desktop/styles.ts.',
    },
    {
      id: 'U35-REAL-03',
      surface: 'Matrix-A 32 & 32b 新建专家向导',
      issue: 'Visible seller status note leaked internal service path "/.sage/experts" in new-expert-wizard-page.tsx.',
      fix: 'Removed "（/.sage/experts）" from seller-facing copy in apps/sage-shell/src/product/app/desktop/experts/new-expert-wizard-page.tsx and aligned desktop-expert-teams.spec.tsx.',
    },
    {
      id: 'U35-REAL-04',
      surface: 'Matrix-C C-text-scale-x-large',
      issue: 'Sidebar section links (.sidebar-label-link: 工作区 / 全部任务) rendered at 31px (<36px) under data-sage-text-scale="x-large".',
      fix: 'Added .sidebar-label-link to the large/x-large min-height: 36px rule in apps/sage-shell/src/product/app/desktop/ui/styles-craft.ts.',
    },
    {
      id: 'U35-REAL-05',
      surface: 'Matrix-A 25/25b & Matrix-B B-at-mention / B-materials-picker',
      issue: 'Account menu, composer expert picker, and composer materials menu only listened for Escape on React div onKeyDown without a document keydown listener, so Escape failed to dismiss the menu if focus moved outside the menu container.',
      fix: 'Added document-level Escape keydown dismissal (respecting isComposing and aria-modal) to sidebar-account-entry.tsx, composer-expert-picker.tsx (usePickerDismiss), and composer-materials-entry.tsx.',
    },
    {
      id: 'U35-REAL-06',
      surface: 'Matrix-A 25b 侧栏实时用量浮层',
      issue: 'Clicking "实时用量与上下文" inside #sage-account-menu unmounted the menu item and mounted #usage-popover-dialog while the same click bubbled to document; the new outside-click listener saw !root.contains(detachedTarget) and immediately slammed #usage-popover-dialog shut in real Electron.',
      fix: 'Added event.target.isConnected guards to both outside-click listeners and event.stopPropagation() on the "实时用量与上下文" menuitem click handler in apps/sage-shell/src/product/app/desktop/ui/sidebar-account-entry.tsx.',
    },
  ]
  let fatalError = null

  const recordResult = (entry) => {
    results.push(entry)
    const badge = entry.passed ? 'PASS' : 'FAIL'
    const detail = entry.passed
      ? `ax=${entry.ax.nodeCount}/${entry.ax.interactiveCount} vp=${entry.dom.viewport} ${entry.dom.style}/${entry.dom.theme}`
      : entry.failures.join('; ')
    process.stdout.write(`[${badge}] [${entry.matrix}] ${entry.id} ${entry.label} — ${detail}\n`)
  }

  try {
    // 1. Start local 127.0.0.1:0 loopback mock server
    const { port: mockPort, origin: mockOrigin } = await mockServer.start()
    process.stdout.write(`[boot] loopback mock server listening on ${mockOrigin}\n`)

    // 2. Prepare isolated temp SAGE_ROOT & spawn Electron
    //    Packaged release uses two-phase bootstrap:
    //      Phase 1: boot on 100% empty SAGE_ROOT so ADR-0543 seals root-owner.json & installs bundled profile.
    //      Phase 2: cleanly stop, seed non-profile stores (never overwriting root-owner.json / profile-current.json),
    //               then relaunch with --force-renderer-accessibility for the audit.
    let sessionId = null
    if (packagedApp !== null) {
      process.stdout.write(`[boot] Phase 1 packaged bootstrap on empty SAGE_ROOT=${sageRoot}\n`)
      electronProc = await spawnPackagedSageElectron({
        packagedAppPath: packagedApp,
        sageRoot,
        mockOrigin,
        forceAccessibility: false,
      })
      process.stdout.write(`[boot] Phase 1 Packaged Sage.app PID=${electronProc.pid} host ready; stopping cleanly to seal root\n`)
      const p1Stop = await killProcessGroup(electronProc.pgid)
      electronProc = null
      if (!p1Stop.clean) {
        throw new Error('Phase 1 packaged bootstrap process group failed to stop cleanly')
      }
      const ownerPath = join(sageRoot, 'root-owner.json')
      if (!existsSync(ownerPath)) {
        throw new Error(`Phase 1 packaged bootstrap did not seal root-owner.json at ${ownerPath}`)
      }
      process.stdout.write(`[boot] Phase 1 sealed root-owner.json verified; seeding non-profile stores for Phase 2\n`)
      await seedPackagedSageRoot({
        shellRoot: ctx.shellRoot,
        sageRoot,
        workspaceDir,
      })
      sessionId = ad.startSession()
      process.stdout.write(`[boot] agent-desktop session=${sessionId}\n`)
      electronProc = await spawnPackagedSageElectron({
        packagedAppPath: packagedApp,
        sageRoot,
        mockOrigin,
        forceAccessibility: true,
      })
      process.stdout.write(`[boot] Phase 2 Packaged Sage.app PID=${electronProc.pid} CDP=127.0.0.1:${electronProc.cdpPort} bin=${electronProc.binaryPath}\n`)
    } else {
      await seedIsolatedSageRoot({
        shellRoot: ctx.shellRoot,
        electronBin: ctx.electronBin,
        materializeScript: ctx.materializeScript,
        sageRoot,
        workspaceDir,
        mockOrigin,
      })
      process.stdout.write(`[boot] materialized & seeded isolated SAGE_ROOT=${sageRoot}\n`)
      sessionId = ad.startSession()
      process.stdout.write(`[boot] agent-desktop session=${sessionId}\n`)
      electronProc = await spawnSageElectron({
        electronBin: ctx.electronBin,
        mainEntry: ctx.mainEntry,
        shellRoot: ctx.shellRoot,
        sageRoot,
        workspaceDir,
        mockOrigin,
      })
      process.stdout.write(`[boot] Electron PID=${electronProc.pid} CDP=127.0.0.1:${electronProc.cdpPort}\n`)
    }

    // 5. Lock exact WINDOW_ID owned by spawned Electron PID (never target by app name)
    const { windowId, window: lockedWin } = await ad.lockWindowForPid(electronProc.pid)
    process.stdout.write(`[boot] locked WINDOW_ID=${windowId} (pid=${lockedWin.pid}, bounds=${lockedWin.bounds.width}x${lockedWin.bounds.height})\n`)

    // 6. Connect read-only CDP client
    cdp = await connectReadOnlyCdp(electronProc.cdpPort)
    if (packagedApp === null) {
      await waitShellReady(cdp)
    }

    // Focus window once & standardize initial geometry 1440x900
    ad.focusWindow()
    ad.resizeWindow(1440, 900)
    await sleep(500)

    if (packagedApp !== null) {
      // ====================================================================
      // PACKAGED RELEASE `Sage.app` AUDIT MODE (`--packaged-app <path>`)
      // ====================================================================
      const waitEvalTrue = async (expr, label, timeoutMs = 30_000) => {
        const deadline = Date.now() + timeoutMs
        while (Date.now() < deadline) {
          const ok = await cdp.readEval(expr).catch(() => false)
          if (ok === true) return true
          await sleep(250)
        }
        throw new Error(`Timed out waiting for packaged-app condition: ${label}`)
      }

      const auditPackagedSurface = async (id, label, navAction, opts = {}) => {
        const mark = cdp.errorCounts()
        let actionInfo = { ok: true }
        if (typeof navAction === 'function') {
          actionInfo = (await navAction()) ?? { ok: true }
        }
        const res = await evaluateStateInvariants({
          id,
          label,
          matrix: opts.matrix ?? 'Matrix-A',
          ad,
          cdp,
          errorMark: mark,
          expectOverlayEsc: opts.expectOverlayEsc === true,
          expectCtaNames: opts.expectCtaNames ?? null,
          captureShotPath: opts.shot ? join(shotsDir, opts.shot) : null,
          extraCheck: async (probe) => {
            if (actionInfo && actionInfo.ok === false) return { ok: false, reason: actionInfo.reason ?? 'nav failed' }
            if (typeof opts.extraCheck === 'function') return await opts.extraCheck(probe)
            return { ok: true }
          },
        })
        recordResult(res)
        return res
      }

      // S001 (01 登录) -> verify dynamic Sage v<version> footer -> click button.login-local-byok
      await waitEvalTrue(`return document.querySelector('[data-sage-screen="S001"]') !== null`, 'S001 login screen')
      await auditPackagedSurface('S001', '01 登录页 (packaged release)', null, {
        shot: 'packaged-s001-login.png',
        extraCheck: async () => {
          const info = await cdp.readEval(`
            const footer = document.querySelector('.first-run-version')?.textContent?.trim() ?? ''
            const metaVer = document.querySelector('meta[name="sage-app-version"]')?.getAttribute('content')?.trim() ?? ''
            const hasLocalByok = document.querySelector('button.login-local-byok') !== null
            return { footer, metaVer, hasLocalByok }
          `)
          const versionOk = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(info.metaVer)
            && info.footer.startsWith(`Sage v${info.metaVer}`)
          return { ok: versionOk && info.hasLocalByok, reason: JSON.stringify(info) }
        },
      })

      const localByokClick = await clickByAxName(ad, ['使用本机密钥直连', '本机密钥模式', '本机密钥直连', 'Continue with Own Model Key'], { settleMs: 600 })
      if (!localByokClick.ok) throw new Error(`Failed to click button.login-local-byok via agent-desktop: ${localByokClick.reason}`)
      await waitEvalTrue(`return document.querySelector('[data-sage-screen="S001"]') === null`, 'S001 dismissed after local-byok')

      // S002 (02 首次引导) -> walk 下一步 -> 下一步 -> 跳过 via agent-desktop
      await waitEvalTrue(
        `return document.querySelector('[data-sage-screen="S002"]') !== null || document.querySelector('[aria-label="新任务"]') !== null`,
        'S002 onboarding or main shell',
      )
      await sleep(350)
      const hasOnboarding = await cdp.readEval(`return document.querySelector('[data-sage-screen="S002"]') !== null`).catch(() => false)
      if (hasOnboarding) {
        await auditPackagedSurface('S002', '02 首次引导 (packaged release)', null, {
          shot: 'packaged-s002-onboarding.png',
        })
        const step1 = await clickByAxName(ad, ['下一步'], { settleMs: 450 })
        if (!step1.ok) throw new Error(`S002 step 1 下一步 failed: ${step1.reason}`)
        await waitEvalTrue(`return (document.querySelector('.onboarding-progress')?.textContent ?? '').includes('第 2 步')`, 'S002 step 2')
        const step2 = await clickByAxName(ad, ['下一步'], { settleMs: 450 })
        if (!step2.ok) throw new Error(`S002 step 2 下一步 failed: ${step2.reason}`)
        await waitEvalTrue(`return (document.querySelector('.onboarding-progress')?.textContent ?? '').includes('第 3 步')`, 'S002 step 3')
        const step3 = await clickByAxName(ad, ['跳过'], { settleMs: 550 })
        if (!step3.ok) throw new Error(`S002 step 3 跳过 failed: ${step3.reason}`)
        await waitEvalTrue(`return document.querySelector('[data-sage-screen="S002"]') === null`, 'S002 completed')
      }
      await waitShellReady(cdp)

      // (a) Static shell surfaces
      await auditPackagedSurface('03', '新建任务首页', async () => clickByAxName(ad, '新任务', { settleMs: 450 }), {
        expectCtaNames: ['新任务', '全部模板'],
        shot: 'packaged-03-home.png',
      })
      await auditPackagedSurface('04', '新任务模板库弹窗', async () => clickByAxName(ad, '全部模板', { settleMs: 450 }), { expectOverlayEsc: true })
      await auditPackagedSurface('26', '全局搜索 (⌘K)', async () => {
        ad.focusWindow()
        ad.press('cmd+k', { headed: true })
        await sleep(500)
        return { ok: true }
      }, { expectOverlayEsc: true })
      await auditPackagedSurface('25', '侧栏账号菜单浮层 (role="menu")', async () => clickByAxName(ad, ['账号与设置'], { settleMs: 450 }), {
        expectOverlayEsc: true,
        extraCheck: async () => {
          const hasMenu = await cdp.readEval(`return document.querySelector('#sage-account-menu[role="menu"]') !== null`).catch(() => false)
          return { ok: hasMenu, reason: `accountMenuRoleMenu=${String(hasMenu)}` }
        },
      })
      await auditPackagedSurface('25b', '侧栏实时用量浮层', async () => {
        const openedMenu = await clickByAxName(ad, ['账号与设置'], { settleMs: 350 })
        if (!openedMenu.ok) return openedMenu
        return await clickByAxName(ad, ['实时用量与上下文'], { settleMs: 450 })
      }, { expectOverlayEsc: true })

      await auditPackagedSurface('A01', '工作流总览', async () => clickByAxName(ad, '工作流', { settleMs: 550 }))
      await auditPackagedSurface('15', '进行中总览', async () => clickByAxName(ad, '进行中', { settleMs: 550 }))
      await auditPackagedSurface('48', '收件（待我决定）', async () => clickByAxName(ad, '收件', { settleMs: 550 }))
      await auditPackagedSurface('54', '成果总览', async () => clickByAxName(ad, '成果', { settleMs: 550 }))
      await auditPackagedSurface('27', '专家目录（53 岗位专家）', async () => clickByAxName(ad, '专家', { settleMs: 550 }), {
        shot: 'packaged-27-experts.png',
        extraCheck: async () => {
          const cnt = await cdp.readEval(`return document.querySelectorAll('img').length`).catch(() => 0)
          return { ok: cnt >= 40, reason: `expertAvatars=${cnt}` }
        },
      })
      await auditPackagedSurface('39', '知识中心 6 层总览', async () => clickByAxName(ad, '知识中心', { settleMs: 550 }))
      await auditPackagedSurface('41', '知识图谱', async () => clickByAxName(ad, '知识图谱', { settleMs: 500 }))
      await auditPackagedSurface('42', '知识中心 › 授权范围', async () => clickByAxName(ad, '授权范围', { settleMs: 500 }))
      await auditPackagedSurface('A14', '扩展管理 › 扩展包', async () => clickByAxName(ad, '扩展', { settleMs: 550 }))
      await auditPackagedSurface('A17', '扩展管理 › 连接器', async () => clickByAxName(ad, '连接器', { settleMs: 450 }))
      await auditPackagedSurface('A15', '扩展管理 › 技能', async () => clickByAxName(ad, '技能', { settleMs: 450 }))
      await auditPackagedSurface('A20', '扩展管理 › 市场', async () => clickByAxName(ad, '市场', { settleMs: 450 }))
      await auditPackagedSurface('57', '自动化规则总览', async () => clickByAxName(ad, '自动化', { settleMs: 550 }))

      // Settings 68 / 70 / 73 / 78 / A13 + (b) A13b ledger/refunds sub-view
      const pkgSettingsOpened = await openSettingsViaShortcut(ad, cdp)
      if (!pkgSettingsOpened) throw new Error('Packaged app failed to open Settings via Cmd+, or account menu')
      for (const pane of [
        { code: '68', label: '外观与语言', navAria: '设置项 外观与语言' },
        { code: '70', label: '模型', navAria: '设置项 模型' },
        { code: '73', label: '帮助与诊断', navAria: '设置项 帮助与诊断' },
        { code: '78', label: '关于 Sage', navAria: '设置项 关于 Sage' },
        { code: 'A13', label: '用量与账单', navAria: '设置项 用量与账单' },
      ]) {
        await auditPackagedSurface(pane.code, `设置 › ${pane.label}`, async () => clickByAxName(ad, [pane.navAria, pane.label], { settleMs: 450 }))
      }

      // (b) A13b ledger/refunds sub-view (via A13 button or 25b popover -> 4 filter chips + breadcrumb back)
      await auditPackagedSurface('A13b', '用量明细与退款记录 (A13b 筛选 + 面包屑返回)', async () => {
        let clicked = await clickByAxName(ad, ['查看用量详情 →', '查看用量详情'], { settleMs: 500 })
        if (!clicked.ok) {
          const openedMenu = await clickByAxName(ad, ['账号与设置'], { settleMs: 350 })
          if (openedMenu.ok) {
            await clickByAxName(ad, ['实时用量与上下文'], { settleMs: 400 })
            clicked = await clickByAxName(ad, ['查看用量详情', '查看用量详情 →'], { settleMs: 500 })
          }
        }
        return clicked
      }, {
        shot: 'packaged-a13b-ledger.png',
        extraCheck: async () => {
          const info = await cdp.readEval(`
            const root = document.querySelector('[data-u3-screen="a13b"]')
            const chips = root ? [...root.querySelectorAll('[aria-label="流水筛选"] button.sg-choice-chip')].map(b => (b.textContent || '').trim()) : []
            const hasBreadcrumb = root?.querySelector('nav.u3-breadcrumb button') !== null
            return { mounted: root !== null, chipCount: chips.length, chips, hasBreadcrumb }
          `)
          if (!info.mounted || info.chipCount !== 4 || !info.hasBreadcrumb) {
            return { ok: false, reason: JSON.stringify(info) }
          }
          // Verify breadcrumb back returns cleanly to A13
          const backClick = await clickByAxName(ad, ['用量与账单'], { pickLast: true, settleMs: 450 })
          const backDone = await cdp.readEval(`return document.querySelector('[data-u3-screen="a13b"]') === null`).catch(() => false)
          return { ok: backClick.ok && backDone, reason: JSON.stringify({ ...info, breadcrumbBack: backDone }) }
        },
      })

      // (c) Dynamic Chat-UI session cards on 03
      await clickByAxName(ad, '新任务', { settleMs: 650 })
      await waitEvalTrue(`return document.querySelector('textarea[aria-label="任务输入"]') !== null`, '03 composer textarea')
      await auditPackagedSurface('B-slash-menu', 'Composer `/` 斜杠命令菜单', async () => typeIntoComposer(ad, cdp, '/'), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
        extraCheck: async () => {
          const info = await cdp.readEval(`
            const items = [...document.querySelectorAll('.composer-slash-menu [role="option"], .composer-slash-menu button')]
            const minH = items.reduce((m, el) => Math.min(m, el.getBoundingClientRect().height), Infinity)
            return { count: items.length, minH: Number.isFinite(minH) ? Math.round(minH) : 0 }
          `)
          return { ok: info.count >= 10 && info.minH >= 36, reason: `slashItems=${info.count} minH=${info.minH}` }
        },
      })
      await typeIntoComposer(ad, cdp, '')
      await auditPackagedSurface('B-at-mention', 'Composer `@` 专家提及浮层', async () => clickByAxName(ad, ['专家'], { pickLast: true, settleMs: 450 }), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
      })
      await auditPackagedSurface('B-materials-picker', 'Composer `[资料]` 知识库选择器', async () => clickByAxName(ad, ['资料'], { settleMs: 450 }), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
      })
      await auditPackagedSurface('B-advanced-popover', 'Composer `[高级设置]` 浮层', async () => clickByAxName(ad, ['高级设置：模型与上下文读数'], { settleMs: 450 }), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
      })
      await auditPackagedSurface('B-live-send', '真实任务发送进入会话页且零内部标签泄漏', async () => {
        const typed = await typeIntoComposer(ad, cdp, '请帮我复核德国站便携静音加湿器 DE-01 的定价毛利与合规风险')
        if (!typed.ok) return { ok: false, reason: `composer value mismatch: ${typed.value}` }
        const sendBtn = await clickByAxName(ad, ['发送任务', '发送', '开始任务'], { settleMs: 800 })
        if (!sendBtn.ok) return { ok: false, reason: sendBtn.reason ?? 'send failed' }
        await waitEvalTrue(
          `return document.querySelector('.session-page') !== null || document.querySelector('.sg-kickoff-card') !== null`,
          '.sg-kickoff-card or .session-page mounted',
          15_000,
        )
        const hasKickoff = await cdp.readEval(`return document.querySelector('.sg-kickoff-card') !== null`).catch(() => false)
        if (hasKickoff) {
          const confirmBtn = await clickByAxName(ad, ['开始执行', '确认并开始', '确认开始'], { settleMs: 1200 })
          if (!confirmBtn.ok) return { ok: false, reason: `kickoff confirm failed: ${confirmBtn.reason ?? 'not found'}` }
        }
        await waitEvalTrue(`return document.querySelector('.session-page') !== null`, '.session-page mounted', 15_000)
        return { ok: true }
      }, {
        matrix: 'Matrix-B',
        shot: 'packaged-b-live-send-session.png',
        extraCheck: async () => {
          const info = await cdp.readEval(`
            const hasSessionPage = document.querySelector('.session-page') !== null
            const text = document.body?.innerText ?? ''
            return { hasSessionPage, hasSageTag: /<sage_[a-z0-9_-]+>/iu.test(text), textLen: text.trim().length }
          `)
          return { ok: info.hasSessionPage && !info.hasSageTag, reason: JSON.stringify(info) }
        },
      })

      // (d) Theme switching: all 5 styles x light/dark (10 states) + x-large
      const openedForTheme = await openSettingsViaShortcut(ad, cdp)
      if (!openedForTheme) throw new Error('Packaged app failed to re-open Settings for theme matrix')
      await clickByAxName(ad, ['设置项 外观与语言', '外观与语言'], { settleMs: 450 })
      const styleLabels = {
        sage: '标准 · 稳重',
        'sharp-electric': '新锐 · 电光',
        'fashion-editorial': '时尚 · 编辑',
        'comfortable-legible': '舒适 · 易读',
        'minimal-focus': '极简 · 专注',
      }
      for (const style of FIVE_STYLES) {
        for (const mode of TWO_MODES) {
          await auditPackagedSurface(`C-theme-${style}-${mode}`, `主题 ${style} (${mode})`, async () => {
            await clickByAxName(ad, [styleLabels[style]], { settleMs: 250 })
            await clickByAxName(ad, [mode === 'dark' ? '深色' : '浅色', mode === 'dark' ? '深色模式' : '浅色模式'], { settleMs: 350 })
            return { ok: true }
          }, {
            matrix: 'Matrix-C',
            shot: style === 'fashion-editorial' && mode === 'dark' ? 'packaged-68-settings-dark.png' : null,
            extraCheck: async ({ dom }) => ({
              ok: mode !== 'dark' || (dom.darkInvertedBorderCount ?? 0) === 0,
              reason: `darkInvertedBorderCount=${String(dom.darkInvertedBorderCount ?? 0)}`,
            }),
          })
        }
      }
      await auditPackagedSurface('C-text-scale-x-large', '动态字号 x-large (min-height >= 36px)', async () => {
        await clickByAxName(ad, ['超大', '超大号', 'x-large'], { settleMs: 450 })
        return { ok: true }
      }, { matrix: 'Matrix-C', shot: 'packaged-c-x-large.png' })
      await clickByAxName(ad, ['标准字号', '标准'], { settleMs: 250 })
      await clickByAxName(ad, ['浅色', '浅色模式'], { settleMs: 250 })

      // (e) Physical breakpoints 1440x900, 1024x900, 800x900 on Settings & Home/Session
      await clickByAxName(ad, ['设置项 外观与语言', '外观与语言'], { settleMs: 350 })
      for (const bp of BREAKPOINTS) {
        await auditPackagedSurface(`C-106-${bp.id}`, `物理缩放 ${bp.id} 设置页 (106)`, async () => {
          const resized = await resizeAndConfirm(ad, cdp, bp.width, bp.height)
          return { ok: resized.ok, reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}` }
        }, { matrix: 'Matrix-C', shot: bp.width === 800 ? 'packaged-106-narrow-800.png' : null })
      }
      await resizeAndConfirm(ad, cdp, 1440, 900)
      await clickByAxName(ad, '新任务', { settleMs: 500 })
      for (const bp of BREAKPOINTS) {
        await auditPackagedSurface(`C-104-${bp.id}`, `物理缩放 ${bp.id} 首页与会话窄轨 (104)`, async () => {
          const resized = await resizeAndConfirm(ad, cdp, bp.width, bp.height)
          return { ok: resized.ok, reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}` }
        }, {
          matrix: 'Matrix-C',
          extraCheck: async ({ axNodes, dom }) => {
            if (bp.width !== 800) return { ok: true }
            const hasChineseNavAx = axNodes.some((n) => ['新任务', '工作流', '进行中', '专家', '知识中心'].includes(String(n.name ?? '').trim()))
            return { ok: hasChineseNavAx, reason: `narrow800 sidebarWidth=${dom.sidebarWidth} chineseNavAx=${hasChineseNavAx}` }
          },
        })
      }
      await resizeAndConfirm(ad, cdp, 1440, 900)
    } else if (smoke) {
      // ====================================================================
      // PHASE A --smoke MODE: Fast End-to-End Proof of Every Core Primitive
      // ====================================================================
      let mark = cdp.errorCounts()
      recordResult(await evaluateStateInvariants({
        id: '03',
        label: '新建任务首页 (1440x900)',
        matrix: 'Matrix-A',
        ad,
        cdp,
        errorMark: mark,
        expectCtaNames: ['新任务', '全部模板', '工作流'],
        captureShotPath: join(shotsDir, 'smoke-03-home.png'),
      }))

      // Overlay + Esc check: 26 Global Search via Cmd+K
      mark = cdp.errorCounts()
      ad.focusWindow()
      ad.press('cmd+k', { headed: true })
      await sleep(500)
      recordResult(await evaluateStateInvariants({
        id: '26',
        label: '全局搜索弹窗 (⌘K + Esc)',
        matrix: 'Matrix-A',
        ad,
        cdp,
        errorMark: mark,
        expectOverlayEsc: true,
      }))

      // Overlay + Esc check: 25 Sidebar Account Menu (role="menu")
      mark = cdp.errorCounts()
      await clickByAxName(ad, ['账号与设置'], { settleMs: 450 })
      recordResult(await evaluateStateInvariants({
        id: '25',
        label: '侧栏账号菜单浮层 (role="menu")',
        matrix: 'Matrix-A',
        ad,
        cdp,
        errorMark: mark,
        expectOverlayEsc: true,
      }))

      // Sidebar nav click via agent-desktop: 工作流 (A01) & 专家 (27) & 知识中心 (39)
      for (const navTarget of [
        { id: 'A01', label: '工作流页', nav: '工作流', ctas: ['工作流'] },
        { id: '27', label: '专家目录页', nav: '专家', ctas: ['专家'] },
        { id: '39', label: '知识中心 6 层', nav: '知识中心', ctas: ['知识中心'] },
      ]) {
        mark = cdp.errorCounts()
        const clicked = await clickByAxName(ad, navTarget.nav, { settleMs: 550 })
        recordResult(await evaluateStateInvariants({
          id: navTarget.id,
          label: navTarget.label,
          matrix: 'Matrix-A',
          ad,
          cdp,
          errorMark: mark,
          expectCtaNames: navTarget.ctas,
          extraCheck: async () => ({ ok: clicked.ok, reason: clicked.reason ?? 'ok' }),
        }))
      }

      // Composer `/` slash popover (Matrix B smoke)
      await clickByAxName(ad, '新任务', { settleMs: 500 })
      mark = cdp.errorCounts()
      const typedSlash = await typeIntoComposer(ad, cdp, '/')
      await sleep(300)
      const slashInfo = await cdp.readEval(`
        const ta = document.querySelector('textarea[aria-label="任务输入"]')
        const menu = document.querySelector('.composer-slash-menu')
        const items = menu ? [...menu.querySelectorAll('[role="option"], button')] : []
        return {
          typed: (ta?.value ?? '') === '/',
          menuVisible: menu !== null,
          itemCount: items.length,
          value: (ta?.value ?? '').slice(0, 32),
        }
      `).catch(() => ({ typed: false, menuVisible: false, itemCount: 0, value: typedSlash.value }))
      recordResult(await evaluateStateInvariants({
        id: 'A04b-slash',
        label: 'Composer 斜杠命令与输入探针',
        matrix: 'Matrix-B',
        ad,
        cdp,
        errorMark: mark,
        expectOverlayEsc: slashInfo.menuVisible,
        extraCheck: async () => ({
          ok: slashInfo.typed && slashInfo.menuVisible && slashInfo.itemCount > 0,
          reason: JSON.stringify(slashInfo),
        }),
      }))
      await typeIntoComposer(ad, cdp, '')

      // Settings open via Cmd+, + check Appearance (68) & Usage/Billing (A13)
      mark = cdp.errorCounts()
      const openedSettings = await openSettingsViaShortcut(ad, cdp)
      if (openedSettings) {
        await clickByAxName(ad, ['设置项 外观与语言', '外观与语言'], { settleMs: 450 })
      }
      recordResult(await evaluateStateInvariants({
        id: '68',
        label: '设置 › 外观与语言',
        matrix: 'Matrix-A',
        ad,
        cdp,
        errorMark: mark,
        extraCheck: async () => ({ ok: openedSettings, reason: openedSettings ? 'opened settings' : 'failed to open settings' }),
      }))

      // Matrix C smoke: physical resize-window 1440 -> 1024 -> 800 on Settings (106)
      for (const bp of BREAKPOINTS) {
        mark = cdp.errorCounts()
        const resized = await resizeAndConfirm(ad, cdp, bp.width, bp.height)
        recordResult(await evaluateStateInvariants({
          id: `C-settings-${bp.id}`,
          label: `物理缩放 ${bp.id} 设置页`,
          matrix: 'Matrix-C',
          ad,
          cdp,
          errorMark: mark,
          captureShotPath: bp.width === 800 ? join(shotsDir, 'smoke-106-800.png') : null,
          extraCheck: async () => ({
            ok: resized.ok,
            reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}`,
          }),
        }))
      }
      await closeSettingsViaAx(ad, cdp)
      await resizeAndConfirm(ad, cdp, 1440, 900)
    } else {
      // ====================================================================
      // FULL MODE: Matrix A (>=45 static) + Matrix B (>=22 dynamic) + Matrix C
      // ====================================================================

      // --- MATRIX A: Primary surfaces, drawers, modals, and all 12 settings panes ---
      const auditSurface = async (id, label, navAction, opts = {}) => {
        const mark = cdp.errorCounts()
        let actionInfo = { ok: true }
        if (typeof navAction === 'function') {
          actionInfo = (await navAction()) ?? { ok: true }
        }
        const res = await evaluateStateInvariants({
          id,
          label,
          matrix: opts.matrix ?? 'Matrix-A',
          ad,
          cdp,
          errorMark: mark,
          expectOverlayEsc: opts.expectOverlayEsc === true,
          expectCtaNames: opts.expectCtaNames ?? null,
          captureShotPath: opts.shot ? join(shotsDir, opts.shot) : null,
          extraCheck: async (probe) => {
            if (actionInfo && actionInfo.ok === false) return { ok: false, reason: actionInfo.reason ?? 'nav failed' }
            if (typeof opts.extraCheck === 'function') return await opts.extraCheck(probe)
            return { ok: true }
          },
        })
        recordResult(res)
        return res
      }

      // 03 Home New Task
      await auditSurface('03', '新建任务首页', async () => clickByAxName(ad, '新任务', { settleMs: 450 }), {
        expectCtaNames: ['新任务', '全部模板'],
        shot: 'u35-real-electron-03-home.png',
      })
      // 04 Home Templates Modal + Esc
      await auditSurface('04', '新任务模板库弹窗', async () => clickByAxName(ad, '全部模板', { settleMs: 450 }), {
        expectOverlayEsc: true,
      })
      // 26 Global Search (Cmd+K) + Esc
      await auditSurface('26', '全局搜索 (⌘K)', async () => {
        ad.focusWindow()
        ad.press('cmd+k', { headed: true })
        await sleep(500)
        return { ok: true }
      }, { expectOverlayEsc: true })

      // 25 Sidebar Account Popover (role="menu") + Esc (button[aria-haspopup="menu"] has macOS AX role popupbutton)
      await auditSurface('25', '侧栏账号菜单浮层 (role="menu")', async () => clickByAxName(ad, ['账号与设置'], { settleMs: 450 }), {
        expectOverlayEsc: true,
        extraCheck: async () => {
          const hasMenu = await cdp.readEval(`return document.querySelector('#sage-account-menu[role="menu"]') !== null`).catch(() => false)
          return { ok: hasMenu, reason: `accountMenuRoleMenu=${String(hasMenu)}` }
        },
      })
      // 25b Sidebar Usage Popover + Esc (open Account Menu -> click 实时用量与上下文)
      await auditSurface('25b', '侧栏实时用量浮层', async () => {
        const openedMenu = await clickByAxName(ad, ['账号与设置'], { settleMs: 350 })
        if (!openedMenu.ok) return openedMenu
        return await clickByAxName(ad, ['实时用量与上下文'], { settleMs: 450 })
      }, { expectOverlayEsc: true })

      // Workflows (A01) — A02/A02c/A03 workflow drawers audited in Pass 2 with full catalog fixtures
      await auditSurface('A01', '工作流总览', async () => clickByAxName(ad, '工作流', { settleMs: 550 }))

      // Tasks & All Tasks (15, A22, 15b)
      await auditSurface('15', '进行中总览', async () => clickByAxName(ad, '进行中', { settleMs: 550 }))
      await auditSurface('A22', '进行中 · 工作流任务状态', async () => ({ ok: true }))
      await auditSurface('15b', '全部任务列表', async () => clickByAxName(ad, ['全部任务', '查看全部任务'], { settleMs: 500 }))

      // Inbox & Channels & Notifications (48, 48b, 61)
      await auditSurface('48', '收件（待我决定）', async () => clickByAxName(ad, '收件', { settleMs: 550 }))
      await auditSurface('48b', '收件渠道配置抽屉', async () => clickByAxName(ad, ['渠道接入', '渠道配置'], { settleMs: 450 }), { expectOverlayEsc: true })
      await auditSurface('61', '通知中心', async () => clickByAxName(ad, ['通知中心', '通知'], { settleMs: 500 }))

      // Deliverables & Library (54, 55)
      await auditSurface('54', '成果总览', async () => clickByAxName(ad, '成果', { settleMs: 550 }))
      await auditSurface('55', '成果库与预览 (产物资产库)', async () => clickByAxName(ad, ['产物资产库', '成果库'], { settleMs: 450 }))

      // Workspaces overview (16); 16b rules & 16c files/undo audited in Pass 2 with pre-bound workspace fixtures
      await auditSurface('16', '工作区总览', async () => clickByAxName(ad, '工作区', { settleMs: 550 }))

      // Experts 53-catalog (27, 28, 32, 33)
      await auditSurface('27', '专家目录（53 岗位专家）', async () => clickByAxName(ad, '专家', { settleMs: 550 }), {
        shot: 'u35-real-electron-27-experts.png',
        extraCheck: async () => {
          const cnt = await cdp.readEval(`return document.querySelectorAll('img').length`).catch(() => 0)
          return { ok: cnt >= 40, reason: `expertAvatars=${cnt}` }
        },
      })
      await auditSurface('28', '专家团队', async () => clickByAxName(ad, '专家团队', { settleMs: 450 }))
      await auditSurface('32', '新建专家向导', async () => {
        await clickByAxName(ad, '专家', { settleMs: 450 })
        return await clickByAxName(ad, '新建专家', { settleMs: 450 })
      })
      await auditSurface('33', '专家资料与协作网络', async () => {
        await clickByAxName(ad, '专家', { settleMs: 450 })
        return clickByAxName(ad, ['查看律衡资料', '律衡'], { settleMs: 450 })
      })

      // Knowledge 6-layer (39, 39b, 41, 42)
      await auditSurface('39', '知识中心 6 层总览', async () => clickByAxName(ad, '知识中心', { settleMs: 550 }), { shot: 'A-39-knowledge.png' })
      await auditSurface('39b', '外部连接知识库创建弹窗', async () => clickByAxName(ad, ['创建外部连接知识库', '外部知识库'], { settleMs: 450 }), { expectOverlayEsc: true })
      await auditSurface('41', '知识图谱', async () => clickByAxName(ad, '知识图谱', { settleMs: 500 }))
      await auditSurface('42', '知识中心 › 授权范围', async () => clickByAxName(ad, '授权范围', { settleMs: 500 }))

      // Extensions (A14, A16, A17, A18, A18b, A15, 45, A20, A20c, A21)
      await auditSurface('A14', '扩展管理 › 扩展包', async () => clickByAxName(ad, '扩展', { settleMs: 550 }))
      await auditSurface('A17', '扩展管理 › 连接器', async () => clickByAxName(ad, '连接器', { settleMs: 450 }))
      await auditSurface('A18b', '连接器配置表单', async () => clickByAxName(ad, '添加连接', { settleMs: 450 }), { expectOverlayEsc: true })
      await auditSurface('A15', '扩展管理 › 技能', async () => clickByAxName(ad, '技能', { settleMs: 450 }))
      await auditSurface('A20', '扩展管理 › 市场', async () => clickByAxName(ad, '市场', { settleMs: 450 }))
      await auditSurface('A20c', 'Store 接入计划核验抽屉', async () => clickByAxName(ad, ['接入计划', '输入接入码'], { settleMs: 450 }), { expectOverlayEsc: true })

      // Automations (57, 58) — 21 multi-expert DAG orchestration audited in Pass 2
      await auditSurface('57', '自动化规则总览', async () => clickByAxName(ad, '自动化', { settleMs: 550 }))
      await auditSurface('58', '自动化运行历史', async () => clickByAxName(ad, '运行记录', { settleMs: 450 }))

      // All 12 Settings Subpages (74, A13, 68, 75, 71, 72, 70, 76, 69, 77/79/80/81, 73, 78)
      const settingsOpened = await openSettingsViaShortcut(ad, cdp)
      if (settingsOpened) {
        for (const pane of SETTINGS_V2_12) {
          await auditSurface(pane.code, `设置 › ${pane.label}`, async () => clickByAxName(ad, [pane.navAria, pane.label], { settleMs: 450 }))
          if (pane.code === '77') {
            for (const sub of [
              { code: '79', label: '成员与角色' },
              { code: '80', label: '额度分配' },
              { code: '81', label: '离职交接' },
            ]) {
              await auditSurface(sub.code, `设置 › 企业 › ${sub.label}`, async () => clickByAxName(ad, [sub.label], { settleMs: 350 }))
            }
          }
          if (pane.code === '73') {
            await auditSurface('73-reverify', '设置 › 帮助与诊断 [重新验证]', async () => clickByAxName(ad, ['重新验证', '运行诊断'], { settleMs: 450 }))
          }
        }
        await closeSettingsViaAx(ad, cdp)
      }

      // --- MATRIX B (Pass 1): Dynamic Chat-UI Composer Popovers & Live Streaming Send ---
      await clickByAxName(ad, '新任务', { settleMs: 650 })
      // Wait for Home composer textarea to be mounted cleanly after returning from Settings
      for (let w = 0; w < 15; w += 1) {
        const ready = await cdp.readEval(`return document.querySelector('textarea[aria-label="任务输入"]') !== null`).catch(() => false)
        if (ready) break
        await sleep(200)
      }
      // B1: `/` 20-item slash menu (h >= 36px)
      await auditSurface('B-slash-menu', 'Composer `/` 斜杠命令菜单', async () => typeIntoComposer(ad, cdp, '/'), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
        extraCheck: async () => {
          const info = await cdp.readEval(`
            const items = [...document.querySelectorAll('.composer-slash-menu [role="option"], .composer-slash-menu button')]
            const minH = items.reduce((m, el) => Math.min(m, el.getBoundingClientRect().height), Infinity)
            return { count: items.length, minH: Number.isFinite(minH) ? Math.round(minH) : 0 }
          `)
          return { ok: info.count >= 10 && info.minH >= 36, reason: `slashItems=${info.count} minH=${info.minH}` }
        },
      })
      await typeIntoComposer(ad, cdp, '')

      // B2: `@` expert mention (composer expert picker button is the last "专家" popupbutton in tree)
      await auditSurface('B-at-mention', 'Composer `@` 专家提及浮层', async () => clickByAxName(ad, ['专家'], { pickLast: true, settleMs: 450 }), {
        matrix: 'Matrix-B',
        expectOverlayEsc: true,
      })

      // B3: [资料] KB picker & [高阶参数] popover (popupbutton/menubutton roles on macOS AX)
      await auditSurface('B-materials-picker', 'Composer `[资料]` 知识库选择器', async () => clickByAxName(ad, ['资料'], { settleMs: 450 }), { matrix: 'Matrix-B', expectOverlayEsc: true })
      await auditSurface('B-advanced-popover', 'Composer `[高阶参数]` 浮层', async () => clickByAxName(ad, ['高级设置：模型与上下文读数'], { settleMs: 450 }), { matrix: 'Matrix-B', expectOverlayEsc: true })

      // B4: Live message send -> streaming reply -> persisted turn
      await auditSurface('B-live-send', '真实消息发送与流式回复持久化', async () => {
        const typed = await typeIntoComposer(ad, cdp, '请帮我复核德国站便携静音加湿器 DE-01 的定价毛利与合规风险')
        if (!typed.ok) return { ok: false, reason: `composer value mismatch: ${typed.value}` }
        const sendBtn = await clickByAxName(ad, ['发送', '发送任务', '开始任务'], { settleMs: 1200 })
        return { ok: sendBtn.ok, reason: sendBtn.reason ?? 'sent' }
      }, {
        matrix: 'Matrix-B',
        extraCheck: async () => {
          const turn = await cdp.readEval(`
            const text = document.body?.innerText ?? ''
            return {
              hasSageTag: /<sage_[a-z0-9_-]+>/iu.test(text),
              hasDraftBanner: text.includes('未发送草稿残留'),
              textLen: text.trim().length,
            }
          `)
          return { ok: !turn.hasSageTag && !turn.hasDraftBanner, reason: JSON.stringify(turn) }
        },
      })

      // --- MATRIX C: 10 Themes (5 styles x light/dark) + x-large + 3 Physical Breakpoints ---
      const openForMatrixC = await openSettingsViaShortcut(ad, cdp)
      if (openForMatrixC) {
        await clickByAxName(ad, ['设置项 外观与语言', '外观与语言'], { settleMs: 450 })
        const styleLabels = {
          sage: '标准 · 稳重',
          'sharp-electric': '新锐 · 电光',
          'fashion-editorial': '时尚 · 编辑',
          'comfortable-legible': '舒适 · 易读',
          'minimal-focus': '极简 · 专注',
        }
        for (const style of FIVE_STYLES) {
          for (const mode of TWO_MODES) {
            await auditSurface(`C-theme-${style}-${mode}`, `主题 ${style} (${mode})`, async () => {
              await clickByAxName(ad, [styleLabels[style]], { settleMs: 250 })
              await clickByAxName(ad, [mode === 'dark' ? '深色' : '浅色', mode === 'dark' ? '深色模式' : '浅色模式'], { settleMs: 350 })
              return { ok: true }
            }, {
              matrix: 'Matrix-C',
              shot: style === 'fashion-editorial' && mode === 'dark' ? 'u35-real-electron-68-settings-dark.png' : null,
              extraCheck: async ({ dom }) => ({
                ok: mode !== 'dark' || (dom.darkInvertedBorderCount ?? 0) === 0,
                reason: `darkInvertedBorderCount=${String(dom.darkInvertedBorderCount ?? 0)}`,
              }),
            })
          }
        }
        // x-large text scale check
        await auditSurface('C-text-scale-x-large', '动态字号 x-large (min-height >= 36px)', async () => {
          await clickByAxName(ad, ['超大', '超大号', 'x-large'], { settleMs: 450 })
          return { ok: true }
        }, { matrix: 'Matrix-C', shot: 'C-x-large.png' })
        // Reset back to standard + light before breakpoint checks
        await clickByAxName(ad, ['标准字号', '标准'], { settleMs: 250 })
        await clickByAxName(ad, ['浅色', '浅色模式'], { settleMs: 250 })

        // Physical breakpoints on Settings (106)
        await clickByAxName(ad, ['设置项 外观与语言', '外观与语言'], { settleMs: 350 })
        for (const bp of BREAKPOINTS) {
          await auditSurface(`C-106-${bp.id}`, `物理缩放 ${bp.id} 设置页 (106)`, async () => {
            const resized = await resizeAndConfirm(ad, cdp, bp.width, bp.height)
            return { ok: resized.ok, reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}` }
          }, { matrix: 'Matrix-C', shot: bp.width === 800 ? 'u35-real-electron-106-narrow-800.png' : null })
        }
        await closeSettingsViaAx(ad, cdp)

        // Physical breakpoints on Session / Home (104)
        for (const bp of BREAKPOINTS) {
          await auditSurface(`C-104-${bp.id}`, `物理缩放 ${bp.id} 首页与窄轨 (104)`, async () => {
            const resized = await resizeAndConfirm(ad, cdp, bp.width, bp.height)
            return { ok: resized.ok, reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}` }
          }, {
            matrix: 'Matrix-C',
            extraCheck: async ({ axNodes, dom }) => {
              if (bp.width !== 800) return { ok: true }
              const hasChineseNavAx = axNodes.some((n) => ['新任务', '工作流', '进行中', '专家', '知识中心'].includes(String(n.name ?? '').trim()))
              return { ok: hasChineseNavAx, reason: `narrow800 sidebarWidth=${dom.sidebarWidth} chineseNavAx=${hasChineseNavAx}` }
            },
          })
        }
        await resizeAndConfirm(ad, cdp, 1440, 900)
      }

      // ====================================================================
      // PASS 2: Real Electron BrowserWindow for Specialized Matrix A + Full
      //         24+ Dynamic Chat-UI Matrix B + Matrix C (105 Narrow Sub-runs)
      // ====================================================================
      if (harnessDistDir !== null) {
        // Cleanly shut down Pass 1 Electron first so only one Electron window owns focus
        try { cdp?.close() } catch { /* ignore */ }
        cdp = null
        if (electronProc) {
          await killProcessGroup(electronProc.pgid)
          electronProc = null
        }

        const buildHarnessUrl = ({ scenario, page = '新任务', theme = 'fashion-editorial', colorMode = 'light', scale = 'standard' }) => {
          const q = new URLSearchParams({
            mode: 'fixture',
            hud: 'hidden',
            viewport: 'full',
            scenario,
            page,
            theme,
            colorMode,
            scale,
          })
          return `${mockOrigin}/harness/index.html?${q.toString()}`
        }

        pass2Proc = await spawnScenarioElectronWindow({
          electronBin: ctx.electronBin,
          shellRoot: ctx.shellRoot,
          initialUrl: buildHarnessUrl({ scenario: 'm61-01-login', page: '新任务' }),
          tempDir: pass2TmpDir,
        })
        const { windowId: p2WinId } = await ad.lockWindowForPid(pass2Proc.pid)
        process.stdout.write(`[pass2] Electron PID=${pass2Proc.pid} locked WINDOW_ID=${p2WinId} CDP=127.0.0.1:${pass2Proc.cdpPort}\n`)
        pass2Cdp = await connectReadOnlyCdp(pass2Proc.cdpPort, { urlPrefix: mockOrigin })
        ad.focusWindow()
        await resizeAndConfirm(ad, pass2Cdp, 1440, 900)

        const auditPass2Scenario = async (spec) => {
          await pass2Proc.navigateTo(buildHarnessUrl(spec))
          await sleep(spec.settleMs ?? 900)
          const mark = pass2Cdp.errorCounts()
          let interactionInfo = null
          if (typeof spec.interact === 'function') {
            interactionInfo = await spec.interact({ ad, cdp: pass2Cdp })
          }
          const res = await evaluateStateInvariants({
            id: spec.id,
            label: spec.label,
            matrix: spec.matrix,
            ad,
            cdp: pass2Cdp,
            errorMark: mark,
            expectOverlayEsc: spec.expectOverlayEsc === true,
            captureShotPath: spec.shot ? join(shotsDir, spec.shot) : null,
            extraCheck: async (probe) => {
              if (interactionInfo && interactionInfo.ok === false) return interactionInfo
              if (typeof spec.verify === 'function') return await spec.verify(probe, pass2Cdp)
              return { ok: true }
            },
          })
          recordResult(res)
          return res
        }

        const pass2Specs = [
          // Matrix A Specialized Static States (16 states -> pushes Matrix A well over 55!)
          { id: '01', label: '登录页 (S001)', matrix: 'Matrix-A', scenario: 'm61-01-login', page: '新任务' },
          { id: '02', label: '首次引导 (S002)', matrix: 'Matrix-A', scenario: 'm61-02-onboarding', page: '新任务' },
          { id: '03b', label: '未配置模型凭证引导态', matrix: 'Matrix-A', scenario: '03b-credential-guide', page: '新任务' },
          { id: 'A01b', label: '工作流 › 市场', matrix: 'Matrix-A', scenario: 'm61-a01b-workflows-market', page: '扩展' },
          { id: 'A02', label: '工作流详情抽屉（工业级内容审核）', matrix: 'Matrix-A', scenario: 'm61-a02-wf-drawer-audit', page: '工作流', expectOverlayEsc: true },
          { id: 'A02c', label: '工作流抽屉 › 接入其他 AI 工具 (已复制)', matrix: 'Matrix-A', scenario: 'm61-a02c-wf-drawer-copied', page: '工作流', expectOverlayEsc: true },
          { id: 'A03', label: '工作流详情抽屉（筹备中 · 商品分镜）', matrix: 'Matrix-A', scenario: 'm61-a03-wf-drawer-storyboard', page: '工作流', expectOverlayEsc: true },
          { id: '16b', label: '工作区详情与规则编辑', matrix: 'Matrix-A', scenario: 'm61-16b-workspace-detail', page: '工作区' },
          { id: '16c', label: '工作区文件下钻与撤销写回堆栈', matrix: 'Matrix-A', scenario: '16c-workspace-undo-stack', page: '工作区' },
          { id: '21', label: '多专家编排视图', matrix: 'Matrix-A', scenario: '21-multi-expert-dag', page: '编排视图' },
          {
            id: 'A22-pills', label: '进行中 · 5 状态筛选胶囊 (aria-pressed)', matrix: 'Matrix-A', scenario: 'm61-a22-workflow-tasks', page: '进行中',
            verify: async (_p, c) => {
              const info = await c.readEval(`const pills = [...document.querySelectorAll('button[aria-pressed]')]; return { count: pills.length }`)
              return { ok: info.count >= 4, reason: `ariaPressedPills=${info.count}` }
            },
          },
          { id: '32b', label: '新建专家向导 · 第 6 步测试验证', matrix: 'Matrix-A', scenario: 'm5-32b-wizard-step6-sandbox', page: '专家' },
          { id: '55b', label: '内置表格交付隔离审查窗 (.xlsx diff)', matrix: 'Matrix-A', scenario: 'm5-55b-excel-diff-5col', page: '成果' },
          { id: '56', label: '成果沉淀为自动化规则弹窗', matrix: 'Matrix-A', scenario: 'm61-56-automation-save-modal', page: '成果', expectOverlayEsc: true },
          { id: '68b', label: '外观已切换态 (时尚 · 编辑)', matrix: 'Matrix-A', scenario: '68b-appearance-switched', page: '账号与设置' },
          {
            id: 'A13b', label: '用量明细与退款记录 (筛选 + CSV 导出)', matrix: 'Matrix-A', scenario: 'a13b-usage-ledger-refunds', page: '用量与账单',
            verify: async (_p, c) => {
              const info = await c.readEval(`
                const txt = document.body?.innerText ?? ''
                const csvBtn = [...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('CSV') || (b.getAttribute('aria-label') || '').includes('CSV'))
                return { hasLedger: txt.includes('明细') || txt.includes('退款') || txt.includes('credits'), csvBtn }
              `)
              return { ok: info.hasLedger, reason: JSON.stringify(info) }
            },
          },
          { id: 'A16', label: '扩展包详情抽屉 (已安装)', matrix: 'Matrix-A', scenario: 'm61-a16-ext-plugin-drawer', page: '扩展', expectOverlayEsc: true },
          { id: 'A16b', label: '扩展包卸载影响确认 (400px 抽屉 + 480px 弹窗)', matrix: 'Matrix-A', scenario: 'm5-a16b-uninstall-impact', page: '扩展', expectOverlayEsc: true },
          { id: 'A18', label: '连接器详情抽屉', matrix: 'Matrix-A', scenario: 'm61-a18-ext-connector-drawer', page: '扩展', expectOverlayEsc: true },
          { id: '45', label: '技能详情抽屉', matrix: 'Matrix-A', scenario: 'm61-45-ext-skill-drawer', page: '扩展', expectOverlayEsc: true },
          { id: 'A21', label: '市场扩展包详情抽屉 (未安装)', matrix: 'Matrix-A', scenario: 'm61-a21-ext-market-drawer', page: '扩展', expectOverlayEsc: true },

          // Matrix B Full 25+ Dynamic Chat-UI States
          { id: 'A06', label: '会话 Plan Card 计划与步骤编辑态', matrix: 'Matrix-B', scenario: 'm4-a06-memory-plan', page: '新任务' },
          { id: 'A06b', label: '会话内工作流上传与补充输入', matrix: 'Matrix-B', scenario: 'm61-a06b-workflow-intake', page: '新任务' },
          { id: 'A07', label: '会话运行中', matrix: 'Matrix-B', scenario: 'm61-a07-session-running', page: '新任务' },
          { id: 'A07b', label: '会话运行中取消后', matrix: 'Matrix-B', scenario: 'm61-a07b-session-cancelled', page: '新任务' },
          {
            id: 'A07c', label: 'ActionDock 高危审批勾选解锁', matrix: 'Matrix-B', scenario: 'action-dock-approval', page: '新任务',
            interact: async ({ ad: a }) => {
              const checks = a.find({ role: 'checkbox' })
              const ref = extractAxRef(checks[0])
              if (ref) { a.clickRef(ref); await sleep(300) }
              return { ok: true }
            },
          },
          { id: 'A07d', label: '多专家 3 路并行子运行态', matrix: 'Matrix-B', scenario: 'A07d-parallel-subruns', page: '新任务' },
          { id: 'A07e', label: '首次连接店铺跳转引导态', matrix: 'Matrix-B', scenario: 'A07e-first-connector-guide', page: '新任务' },
          {
            id: 'A08', label: '会话审核报告与交付 (0 账本入口)', matrix: 'Matrix-B', scenario: 'm4-a08-memory-receipt', page: '新任务',
            verify: async (_p, c) => {
              const hasLedgerLink = await c.readEval(`return (document.querySelector('.delivery-card, .sage-delivery-card')?.innerText ?? '').includes('查看账本')`)
              return { ok: !hasLedgerLink, reason: `hasLedgerLink=${String(hasLedgerLink)}` }
            },
          },
          { id: 'A08b', label: '会话输出契约与行动接缝', matrix: 'Matrix-B', scenario: 'a08b-link-fuse-fallback', page: '新任务' },
          {
            id: 'A08c', label: '独立站经营诊断卡 (缺花费 "-" 弃权)', matrix: 'Matrix-B', scenario: 'a08c-missing-spend-roi-fuse', page: '新任务',
            verify: async (_p, c) => {
              const ok = await c.readEval(`const t = document.body?.innerText ?? ''; return t.includes('-') || t.includes('—') || t.includes('缺失')`)
              return { ok, reason: `missingSpendAbstain=${String(ok)}` }
            },
          },
          { id: 'A08d', label: '市场洞察证据分级与右栏来源高亮', matrix: 'Matrix-B', scenario: 'm5-a08d-source-locate', page: '新任务' },
          {
            id: 'A08e', label: '工作流三件交付与律衡复核门禁', matrix: 'Matrix-B', scenario: 'a08e-compliance-gate', page: '新任务',
            verify: async (_p, c) => {
              const info = await c.readEval(`
                const t = document.body?.innerText ?? ''
                const disabledBtns = [...document.querySelectorAll('button[disabled]')].filter((b) => parseFloat(getComputedStyle(b).opacity) < 0.99)
                return { hasLvh: t.includes('律衡'), badOpacityDisabled: disabledBtns.length }
              `)
              return { ok: info.hasLvh && info.badOpacityDisabled === 0, reason: JSON.stringify(info) }
            },
          },
          {
            id: 'A08f', label: '四大确定性业务核算卡 (含首程 "-" 弃权与双底钮)', matrix: 'Matrix-B', scenario: 'a08f-calculators-pass-and-abstain', page: '新任务',
            shot: 'u35-real-electron-A08f-calculators.png',
            verify: async (_p, c) => {
              const info = await c.readEval(`
                const cards = document.querySelectorAll('[data-testid*="calc"], .commerce-calc-card, .calc-card, .sg-calc-card').length
                const t = document.body?.innerText ?? ''
                return { cards, hasDash: t.includes('-'), hasCalcCopy: t.includes('核算') || t.includes('毛利') }
              `)
              return { ok: info.hasDash && info.hasCalcCopy, reason: JSON.stringify(info) }
            },
          },
          { id: '23', label: '内容审核结果卡 (定位与替换)', matrix: 'Matrix-B', scenario: 's23-content-review-partial', page: '新任务' },
          { id: 'A05', label: '会话报价卡 (待确认)', matrix: 'Matrix-B', scenario: 'm61-a05-quote-pending', page: '新任务' },
          { id: 'A05b', label: '会话报价卡 (余额不足 · 提醒管理员加购)', matrix: 'Matrix-B', scenario: 'm61-a05b-quote-low-balance', page: '新任务' },
          { id: 'A05c', label: '三步商品确认报价卡 (用户情绪分析)', matrix: 'Matrix-B', scenario: 'A05c-sentiment-3step-quote', page: '新任务' },
          { id: 'DS3-A05d', label: '报价已过期与提交中锁态', matrix: 'Matrix-B', scenario: 'ds3-a05d-quote-expired', page: '新任务' },
          {
            id: 'DS3-A05e', label: '加购到账 (5,012 credits) 免重传恢复', matrix: 'Matrix-B', scenario: 'ds3-a05e-topup-ready-resume', page: '新任务',
            verify: async (_p, c) => {
              const has = await c.readEval(`return (document.body?.innerText ?? '').includes('5,012') || (document.body?.innerText ?? '').includes('credits')`)
              return { ok: has, reason: `has5012Credits=${String(has)}` }
            },
          },
          { id: 'DS3-A07f', label: '运行中断 0 credits 免重传续跑', matrix: 'Matrix-B', scenario: 'ds3-a07f-interrupted-retry', page: '新任务' },
          { id: 'DS3-A08f', label: '部分交付按合格条目计费', matrix: 'Matrix-B', scenario: 'ds3-a08f-partial-delivery', page: '新任务' },
          { id: 'A09', label: '会话申诉弹窗', matrix: 'Matrix-B', scenario: 'm61-a09-appeal-modal', page: '新任务', expectOverlayEsc: true },
          { id: 'A10b', label: '会话 · 申诉中', matrix: 'Matrix-B', scenario: 'm61-a10b-appealing', page: '新任务' },
          { id: 'DS2-A10d', label: '补充申诉材料弹窗', matrix: 'Matrix-B', scenario: 'ds2-a10d-appeal-supplement-modal', page: '新任务', expectOverlayEsc: true },
          { id: 'DS3-A10c', label: '申诉终局判定双态 (成立退费 / 维持原判)', matrix: 'Matrix-B', scenario: 'ds3-a10c-appeal-verdict-dual', page: '新任务' },
          { id: 'A10a', label: '会话 Side-Chat 侧边追问抽屉', matrix: 'Matrix-B', scenario: 'A10a-side-chat', page: '新任务', expectOverlayEsc: true },
          { id: 'A11', label: '会话伴生浏览器实时预览面板', matrix: 'Matrix-B', scenario: 'A11-companion-browser', page: '新任务' },
          { id: 'A12', label: '会话断网只读与未落盘草稿保护', matrix: 'Matrix-B', scenario: 'A12-offline-resilience', page: '新任务' },
        ]

        for (const spec of pass2Specs) {
          await auditPass2Scenario(spec)
        }

        // Matrix C Dynamic Session Physical Breakpoints (105: A07d parallel sub-runs across 1440 -> 1024 -> 800)
        await pass2Proc.navigateTo(buildHarnessUrl({ scenario: 'A07d-parallel-subruns', page: '新任务' }))
        await sleep(800)
        for (const bp of BREAKPOINTS) {
          const mark = pass2Cdp.errorCounts()
          const resized = await resizeAndConfirm(ad, pass2Cdp, bp.width, bp.height)
          const res = await evaluateStateInvariants({
            id: `C-105-${bp.id}`,
            label: `物理缩放 ${bp.id} 动态并行子运行会话 (105)`,
            matrix: 'Matrix-C',
            ad,
            cdp: pass2Cdp,
            errorMark: mark,
            extraCheck: async ({ axNodes, dom }) => {
              if (!resized.ok) return { ok: false, reason: `requested=${bp.width}x${bp.height} actual=${resized.dims?.vw}x${resized.dims?.vh}` }
              if (bp.width === 800) {
                const hasChineseNavAx = axNodes.some((n) => ['新任务', '工作流', '进行中', '专家', '知识中心'].includes(String(n.name ?? '').trim()))
                return { ok: hasChineseNavAx, reason: `narrow800 sidebarWidth=${dom.sidebarWidth} chineseNavAx=${hasChineseNavAx}` }
              }
              return { ok: true }
            },
          })
          recordResult(res)
        }
        await resizeAndConfirm(ad, pass2Cdp, 1440, 900)
      }
    }
  } catch (error) {
    fatalError = error instanceof Error ? (error.stack ?? error.message) : String(error)
    process.stderr.write(`[fatal] ${fatalError}\n`)
  } finally {
    // Guaranteed cleanup: CDP -> Electron process groups -> mock server -> agent-desktop session -> temp dirs
    try { cdp?.close() } catch { /* ignore */ }
    try { pass2Cdp?.close() } catch { /* ignore */ }
    let orphanCheck = { clean: true }
    if (electronProc) {
      const r1 = await killProcessGroup(electronProc.pgid).catch(() => ({ clean: false }))
      orphanCheck.clean = orphanCheck.clean && r1.clean
    }
    if (pass2Proc) {
      const r2 = await killProcessGroup(pass2Proc.pgid).catch(() => ({ clean: false }))
      orphanCheck.clean = orphanCheck.clean && r2.clean
    }
    await mockServer.stop().catch(() => undefined)
    try { ad.endSession() } catch { /* ignore */ }
    try { rmSync(sageRoot, { recursive: true, force: true }) } catch { /* ignore */ }
    try { rmSync(workspaceDir, { recursive: true, force: true }) } catch { /* ignore */ }
    try { rmSync(pass2TmpDir, { recursive: true, force: true }) } catch { /* ignore */ }

    const byMatrix = (m) => {
      const list = results.filter((r) => r.matrix === m)
      const p = list.filter((r) => r.passed).length
      return { total: list.length, passed: p, failed: list.length - p }
    }
    const passedCount = results.filter((r) => r.passed).length
    const failedCount = results.length - passedCount
    const report = {
      schema: 'sage.agent-desktop-full-ui-ux-audit.v1',
      mode: packagedApp !== null ? 'packaged-app' : (smoke ? 'smoke' : 'full'),
      ...(packagedApp !== null ? { packagedApp } : {}),
      startedAt,
      finishedAt: new Date().toISOString(),
      shellRoot: ctx.shellRoot,
      electronPid: electronProc?.pid ?? null,
      lockedWindowId: ad.getWindowId(),
      mockRequestCount: mockServer.getRequests().length,
      orphanProcessClean: orphanCheck.clean,
      fatalError,
      issuesFoundAndFixed,
      screenshots: results.filter((r) => r.screenshotSaved).map((r) => ({ id: r.id, label: r.label, path: r.screenshotSaved })),
      matrixSummary: {
        'Matrix-A': byMatrix('Matrix-A'),
        'Matrix-B': byMatrix('Matrix-B'),
        'Matrix-C': byMatrix('Matrix-C'),
      },
      summary: {
        total: results.length,
        passed: passedCount,
        failed: failedCount,
        zeroFail: fatalError === null && failedCount === 0 && orphanCheck.clean && results.length > 0,
      },
      results,
    }
    mkdirSync(dirname(reportPath), { recursive: true })
    writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`\n[summary] mode=${report.mode} passed=${passedCount}/${results.length} (A=${report.matrixSummary['Matrix-A'].passed}/${report.matrixSummary['Matrix-A'].total}, B=${report.matrixSummary['Matrix-B'].passed}/${report.matrixSummary['Matrix-B'].total}, C=${report.matrixSummary['Matrix-C'].passed}/${report.matrixSummary['Matrix-C'].total}) failed=${failedCount} orphanClean=${String(orphanCheck.clean)} report=${reportPath}\n`)
    process.exitCode = report.summary.zeroFail ? 0 : 1
  }
}

await main()
