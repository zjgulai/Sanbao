#!/usr/bin/env node
/**
 * Stitch SageOS 2.7 视觉基线同步器（T-02）。
 *
 * ## 它做什么
 *
 * 从线上 Stitch 项目拉取**视觉真源**（design system 文档 + 133 份画板 HTML），按
 * `scripts/stitch/stitch-baseline.mjs` 的**唯一归一化口径**处理，写出机器可读的基线索引
 * `docs/specs/stitch-27-baseline-index.json`。
 *
 * ## 它为什么不入库 133 份 HTML
 *
 * 归一化后实测：133 屏原始字节 sha256 交集 0/133、归一化后 133/133 全等；其中
 * `tailwind.config.js` 与 `sage-craft.css` 两段共享块在 133 屏内**各自只有一个**唯一内容。
 * 因此索引只记「每屏归一化 sha + 共享块 sha + 屏特有部分的 sha」，体积在几十 KB 量级，
 * 而**画板 HTML 本体留在本地导出目录**（`sage_evo_v5/stitch_sageos/`）作可复现源。
 * 仓内保存「指纹」而不是「副本」，是为了不把 7.55 MB 第三方资产塞进对象库——
 * 本仓历史上已因体积型二进制入对象库出过三次事故（见 `.gitignore` 注释与
 * `docs/notes/implemented/process/2026-09-27-local-active-repository-baseline.md`）。
 *
 * ## 凭据
 *
 * 凭据只从环境变量 `STITCH_API_KEY` 读，**绝不写入仓库、索引或日志**。无凭据时
 * 脚本以 `--check` 语义退出（只校验既有索引是否仍与本地导出一致），不判红——
 * 这是「仪器读不到就说读不到」，不是「假绿」。
 *
 * ## 用法
 *
 * ```sh
 * STITCH_API_KEY=... node scripts/stitch/sync-baseline.mjs --out docs/specs/stitch-27-baseline-index.json
 * node scripts/stitch/sync-baseline.mjs --check --source <本地导出目录>   # 离线核对
 * ```
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { extractSharedBlocks, normalizeStitchHtml, stripSharedBlocks } from './stitch-baseline.mjs'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(SCRIPT_DIR, '..', '..')
const PROJECT_ID = '11167952065278097692'
const PROJECT_NAME = 'SageOS_APP_V2.0'
const PROJECT_RESOURCE = `projects/${PROJECT_ID}`
const DEFAULT_INDEX = 'docs/specs/stitch-27-baseline-index.json'
/** 网络瞬时故障的重试次数上限（含首次）。 */
const MAX_ATTEMPTS = 4
/** MCP 防断流并发上限：严格限制 <= 2。 */
const MAX_CONCURRENCY = 2

/** 归一化口径的版本号。规则变更必须递增，否则索引里的旧口径无法被察觉。 */
export const NORMALIZATION_VERSION = 1

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function parseArgs(argv) {
  const args = { out: DEFAULT_INDEX, source: null, check: false, endpoint: null, apiKey: null, emitDir: null, concurrency: MAX_CONCURRENCY }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--out') args.out = argv[++i]
    else if (token === '--source') args.source = argv[++i]
    else if (token === '--check') args.check = true
    else if (token === '--endpoint') args.endpoint = argv[++i]
    else if (token === '--api-key') args.apiKey = argv[++i]
    else if (token === '--emit-dir') args.emitDir = argv[++i]
    else if (token === '--concurrency') {
      const n = Number(argv[++i])
      if (!Number.isSafeInteger(n) || n < 1 || n > MAX_CONCURRENCY) {
        throw new Error(`--concurrency 必须为 1..${MAX_CONCURRENCY}（防 MCP 断流铁律）`)
      }
      args.concurrency = n
    }
    else throw new Error(`未知参数：${token}`)
  }
  if (args.apiKey === null) args.apiKey = process.env.STITCH_API_KEY ?? null
  return args
}

/**
 * 调一次 Stitch MCP 工具。
 *
 * 用 `fetch` 直连而不是依赖 MCP 客户端：本仓根包没有 MCP 依赖，而本脚本只在
 * 「刷新基线」时需要联网，不该为一个离线也要跑的校验器引入依赖。
 */
/**
 * 发一个 JSON-RPC POST，返回响应文本。
 *
 * ## 为什么不用全局 `fetch`
 *
 * 本机环境设了 `HTTPS_PROXY=http://127.0.0.1:7890`。Node 的 `fetch`（undici）**不读**
 * `HTTPS_PROXY` 环境变量，会直连并在受限网络里超时（实测 `UND_ERR_CONNECT_TIMEOUT`）；
 * 而 `curl` 与 Python `urllib` 读代理变量，于是同一台机器上「一边通一边不通」。这是
 * **仪器差异**，不是服务不可用——不修就会让同一个脚本在代理环境与 CI 直连环境给出两种结论。
 *
 * ## 传输形态：HTTP 转发，不是 CONNECT 隧道
 *
 * 实测本机代理（127.0.0.1:7890）**只支持 HTTP 转发**（向代理发普通 POST、路径写成绝对
 * URL、`Host` 指真实主机），**不支持 CONNECT**（隧道请求发出去后无响应，表现为 Node 的
 * `unsettled top-level await`）。所以这里走转发模式；无代理时直连。两条路径共用同一套
 * 错误口径：连接失败、超时、非 2xx 都抛出带工具名的错误，不返回空串。
 *
 * 不引入第三方依赖：本仓根包只有 `@poyoapi/cli` 一个依赖。
 */
function postJson(endpoint, apiKey, body, timeoutMs = 120_000) {
  const target = new URL(endpoint)
  const proxy = readProxyFromEnv()
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = {
    'X-Goog-Api-Key': apiKey,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'Content-Length': Buffer.byteLength(raw),
  }
  const payload = Buffer.from(raw, 'utf8')
  const port = target.port === '' ? 443 : Number(target.port)

  return new Promise((resolve, reject) => {
    const done = (err, text) => {
      if (err !== null) reject(err)
      else resolve(text)
    }
    const onResponse = (res) => {
      const status = res.statusCode ?? 0
      if (status >= 400) {
        res.resume()
        done(new Error(`Stitch MCP 返回 HTTP ${status}`), '')
        return
      }
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')))
    }
    const onError = (err) => done(err, '')

    if (proxy === null) {
      const request = https.request(
        { method: 'POST', host: target.hostname, port, path: `${target.pathname}${target.search}`, headers },
        onResponse,
      )
      request.setTimeout(timeoutMs, () => request.destroy(new Error(`请求超时（${timeoutMs} ms）`)))
      request.on('error', onError)
      request.end(payload)
      return
    }

    // HTTP 转发模式：路径写成绝对 URL，Host 指真实主机。
    const request = http.request(
      {
        method: 'POST',
        host: proxy.hostname,
        port: proxy.port === '' ? 80 : Number(proxy.port),
        path: target.toString(),
        headers: { ...headers, Host: `${target.hostname}${port === 443 ? '' : `:${port}`}` },
      },
      onResponse,
    )
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`请求超时（${timeoutMs} ms）`)))
    request.on('error', onError)
    request.end(payload)
  })
}

/** 从环境读代理地址；未设或不可解析则返回 null（直连）。 */
function readProxyFromEnv() {
  const raw = process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy
  if (raw === undefined || raw.trim() === '') return null
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

/**
 * 调一次 Stitch MCP 工具（带重试）。
 *
 * ## 重试口径
 *
 * 只重试**瞬时故障**：网络错误与 HTTP 5xx（实测拉 133 屏时偶发 `502`）。4xx 不重试——
 * 它代表请求本身错了（参数、凭据、权限），重试只会把同一个错重复 N 次。
 * 退避为指数（500ms → 1s → 2s），最多 4 次尝试；仍失败则抛出，**不静默产出半份索引**。
 */
async function callTool(endpoint, apiKey, tool, toolArgs, id) {
  let lastError = null
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const raw = await postJson(endpoint, apiKey, {
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: tool, arguments: toolArgs },
      })
      return parseToolResult(raw, tool)
    } catch (error) {
      lastError = error
      if (!isTransient(error)) break
      if (attempt === MAX_ATTEMPTS) break
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (attempt - 1)))
    }
  }
  throw lastError
}

/** 判断一个错误是否值得重试。 */
function isTransient(error) {
  const message = error instanceof Error ? error.message : String(error)
  return /HTTP 5\d\d/u.test(message) || /ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN/u.test(message)
}

/** 从 MCP 响应里取出工具的文本结果。 */
function parseToolResult(raw, tool) {
  let payload = null
  if (raw.trimStart().startsWith('{')) payload = JSON.parse(raw)
  else {
    for (const line of raw.split('\n')) {
      if (line.startsWith('data:')) {
        payload = JSON.parse(line.slice(5).trim())
        break
      }
    }
  }
  if (payload === null) throw new Error(`Stitch MCP 返回无法解析的响应（工具 ${tool}）`)
  if (payload.error) throw new Error(`Stitch MCP 报错：${JSON.stringify(payload.error).slice(0, 300)}`)
  return (payload.result?.content ?? []).map((entry) => entry.text ?? '').join('')
}

async function fetchDesignSystem(endpoint, apiKey) {
  const text = await callTool(endpoint, apiKey, 'list_design_systems', { projectId: PROJECT_ID }, 1)
  const parsed = JSON.parse(text)
  const systems = parsed.designSystems ?? []
  if (systems.length === 0) throw new Error('线上项目没有 design system 对象')
  if (systems.length > 1) {
    throw new Error(`线上项目有 ${systems.length} 个 design system 对象，无法确定唯一真源`)
  }
  return systems[0]
}

async function fetchScreens(endpoint, apiKey) {
  const text = await callTool(endpoint, apiKey, 'list_screens', { projectId: PROJECT_ID }, 2)
  const parsed = JSON.parse(text)
  return parsed.screens ?? []
}

async function fetchHtml(endpoint, apiKey, fileName, id) {
  const text = await callTool(endpoint, apiKey, 'download_file', { name: fileName }, id)
  return JSON.parse(text).html
}

/**
 * 由一份屏 HTML 产出索引条目。
 *
 * 三层 sha 的分工：`rawSha256` 锚「线上原始字节」（抓取异常的证据）、`normalizedSha256`
 * 锚「可比内容」（跨导出形态稳定）、`screenOnlySha256` 锚「本屏特有部分」（共享块改动不影响
 * 单屏指纹）。
 */
export function buildScreenEntry(screen, rawHtml, shared) {
  const normalized = normalizeStitchHtml(rawHtml)
  const stripped = normalizeStitchHtml(stripSharedBlocks(rawHtml))
  return {
    screenId: screen.name.split('/').pop(),
    title: screen.title,
    viewport: { width: Number(screen.width), height: Number(screen.height) },
    deviceType: screen.deviceType,
    rawSha256: sha256(rawHtml),
    normalizedSha256: sha256(normalized),
    screenOnlySha256: sha256(stripped),
    shared: { tailwindConfig: shared.tailwindConfig, craftCss: shared.craftCss },
    contract: { status: 'pending', verdict: null },
  }
}

/**
 * 建立「归一化 sha → 本地导出目录名」映射。
 *
 * 线上 `screenId`（`node_…`）与本地导出目录名（`app_03` 等）是**两个命名空间**，
 * 实测靠归一化 sha 一一对应（133/133）。所以离线核对按 sha 扫描导出目录，而不是按
 * screenId 猜路径——后者在两个命名空间不一致时会直接报「找不到文件」，看起来像漂移。
 * @param {string} sourceDir 本地导出根目录
 * @param {(path: string) => string} readFile
 * @param {(path: string, options: {withFileTypes: true}) => Array<{name: string, isDirectory(): boolean}>} [readDir]
 * @returns {Map<string, string>} 归一化 sha → 目录名
 */
export function indexLocalSource(sourceDir, readFile, readDir = readdirSync) {
  const mapping = new Map()
  for (const entry of readDir(sourceDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    let raw
    try {
      raw = readFile(join(sourceDir, entry.name, 'code.html'))
    } catch {
      continue
    }
    mapping.set(sha256(normalizeStitchHtml(raw)), entry.name)
  }
  return mapping
}

export function buildIndex({ screens, entries, shared, fetchedAt, authority }) {
  return {
    schema: 'sage.stitch-baseline.v1',
    title: 'Stitch SageOS 2.7 视觉基线索引（机器可读）',
    status: 'active',
    authority,
    normalizationVersion: NORMALIZATION_VERSION,
    normalization: [
      'strip data-stitch-original-{src,href}',
      'apply data-stitch-vh A===B then strip',
    ],
    sharedAssets: {
      tailwindConfig: { sha256: shared.tailwindConfig, bytes: shared.tailwindConfigBytes },
      craftCss: { sha256: shared.craftCss, bytes: shared.craftCssBytes },
    },
    fetchedAt,
    counts: aggregateCounts(entries),
    screens: entries,
  }
}

/**
 * 从逐屏 `contract.status` **聚合**出分母计数。
 *
 * 为什么必须聚合而不是写死：写死的 `verified: 0, waived: 0, pending: entries.length`
 * 在「全部 pending」时与聚合值相同，于是**测试也绿**——但一旦有人把某屏标成 verified，
 * 写死版本会谎报 verified=0，掩盖真实进度；反过来若有人改 `verified` 而忘了同步
 * `pending`，分母就不再守恒。所以计数必须由数据算出来。
 *
 * 分母守恒（ADR-0015 / P-02）：`expected = pending + implementing + verified + waived + blocked`。
 */
export function aggregateCounts(entries) {
  const buckets = { pending: 0, implementing: 0, verified: 0, waived: 0, blocked: 0 }
  for (const entry of entries) {
    const status = entry?.contract?.status
    if (typeof status !== 'string' || !(status in buckets)) {
      throw new Error(`屏 ${entry?.screenId ?? '?'} 的 contract.status 非法：${String(status)}`)
    }
    buckets[status] += 1
  }
  const total = Object.values(buckets).reduce((sum, n) => sum + n, 0)
  if (total !== entries.length) {
    throw new Error(`分母不守恒：状态桶合计 ${total} != 屏数 ${entries.length}`)
  }
  return {
    expected: entries.length,
    synced: entries.length,
    ...buckets,
  }
}

/**
 * 离线核对：本地导出目录是否仍与既有索引一致。
 *
 * 这是无凭据环境里唯一能跑的路径，也是「基线是否漂移」的日常判据。
 */
export function checkAgainstSource(index, sourceDir, readFile, readDir = readdirSync) {
  const violations = []
  let checked = 0
  const mapping = indexLocalSource(sourceDir, readFile, readDir)
  for (const entry of index.screens ?? []) {
    const dirName = mapping.get(entry.normalizedSha256)
    if (dirName === undefined) {
      violations.push(`本地导出里找不到与屏 ${entry.screenId} 归一化内容匹配的目录（sha ${entry.normalizedSha256.slice(0, 12)}）`)
      continue
    }
    checked += 1
  }
  // 反向：导出目录里多出来的屏（不在索引里）也算漂移，否则导出多一份文件不会被发现。
  const known = new Set((index.screens ?? []).map((entry) => entry.normalizedSha256))
  for (const [digest, dirName] of mapping) {
    if (!known.has(digest)) {
      violations.push(`本地导出目录 ${dirName} 的归一化内容不在索引里（sha ${digest.slice(0, 12)}）`)
    }
  }
  return { checked, violations }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const outPath = resolve(REPO_ROOT, args.out)

  if (args.check) {
    if (args.source === null) throw new Error('--check 需要 --source <本地导出目录>')
    const index = JSON.parse(readFileSync(outPath, 'utf8'))
    const result = checkAgainstSource(index, resolve(args.source), (p) => readFileSync(p, 'utf8'), readdirSync)
    if (result.violations.length > 0) {
      for (const violation of result.violations) process.stderr.write(`${violation}\n`)
      process.exitCode = 1
      return
    }
    process.stdout.write(`基线与本地导出一致：${result.checked} 屏\n`)
    return
  }

  if (args.apiKey === null) {
    process.stderr.write('缺少 STITCH_API_KEY：无法刷新基线（凭据不得写入仓库）\n')
    process.exitCode = 2
    return
  }
  const endpoint = args.endpoint ?? 'https://stitch.googleapis.com/mcp'

  const designSystem = await fetchDesignSystem(endpoint, args.apiKey)
  const screens = await fetchScreens(endpoint, args.apiKey)
  const rawHtmls = new Array(screens.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(args.concurrency, MAX_CONCURRENCY, Math.max(1, screens.length)) }, async () => {
    while (true) {
      const idx = nextIdx++
      if (idx >= screens.length) return
      rawHtmls[idx] = await fetchHtml(endpoint, args.apiKey, screens[idx].htmlCode.name, 100 + idx)
    }
  })
  await Promise.all(workers)
  const entries = []
  let shared = { tailwindConfig: null, craftCss: null }
  for (let i = 0; i < screens.length; i += 1) {
    const screen = screens[i]
    const html = rawHtmls[i]
    const blocks = extractSharedBlocks(html)
    if (shared.tailwindConfig === null) {
      if (blocks.tailwindConfig === null || blocks.craftCss === null) {
        throw new Error(`屏 ${entries.length} 缺少共享块导出标记；不得把空内容 sha256('') 当成共享块指纹（假绿）`)
      }
      shared = {
        tailwindConfig: sha256(blocks.tailwindConfig),
        craftCss: sha256(blocks.craftCss),
        tailwindConfigBytes: Buffer.byteLength(blocks.tailwindConfig),
        craftCssBytes: Buffer.byteLength(blocks.craftCss),
      }
    }
    const entry = buildScreenEntry(screen, html, shared)
    if (args.emitDir !== null) {
      // 落盘的是**线上原始字节**，不做任何归一化：归一化后的形态由门禁现场重算，
      // 避免「一份内容两个家」。文件名用 screenId，可直接回溯到线上资源。
      const target = join(resolve(REPO_ROOT, args.emitDir), `${entry.screenId}.html`)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, html, 'utf8')
      entry.sourcePath = `${args.emitDir}/${entry.screenId}.html`
    }
    entries.push(entry)
  }

  const index = buildIndex({
    screens,
    entries,
    shared,
    fetchedAt: new Date().toISOString(),
    authority: {
      project: PROJECT_RESOURCE,
      projectId: PROJECT_ID,
      projectName: PROJECT_NAME,
      mcpEndpoint: endpoint,
      designSystemAsset: designSystem.name,
      designMdSha256: sha256(designSystem.designSystem.theme.designMd),
      designMdBytes: Buffer.byteLength(designSystem.designSystem.theme.designMd),
      layer: 'designSystems[].designSystem + screens[].htmlCode',
    },
  })

  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, `${JSON.stringify(index, null, 2)}\n`)
  process.stdout.write(`基线索引已写出：${outPath}（${entries.length} 屏）\n`)
}

if (process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`) {
  await main()
}
