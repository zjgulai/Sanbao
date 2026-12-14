/**
 * Loopback Digital-Twin Server & Wave 1 Test Fixtures (`ADR-0666`):
 * - `startLoopbackAdGrowthTwin`: 51 annotated tools across 6 toolsets, Streamable HTTP
 *   `Mcp-Session-Id`, container hot-reload (`404`), `45s` `ACCEPTED_ASYNC_RUNNING` +
 *   `get_mcp_job_status`, `BLOCKED_VETO`, `401 WWW-Authenticate`, `ERR_MCP_JOB_QUEUE_FULL`,
 *   and `cost_micro_usd` receipts.
 * - `startLegacySseAndRedirectFixtures`: `405` Legacy SSE fallback & cross-origin `302` redirect.
 * - `writeSplitUtf8StdioScript`: multi-chunk split UTF-8 Chinese + grandchild PGID test script.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { SafeStorageCipherPort } from '../../src/main/authority/token-vault-persistence.js'

const TOOLSET_COUNTS: readonly [string, number][] = [
  ['core', 9],
  ['meta_ops', 9],
  ['creative_compliance', 8],
  ['omnichannel', 9],
  ['causal_defense', 8],
  ['data_hub_admin', 8],
]

export interface TwinToolRecord {
  readonly name: string
  readonly toolset: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly annotations: {
    readonly readOnlyHint: boolean
    readonly destructiveHint?: boolean
    readonly idempotentHint?: boolean
    readonly openWorldHint?: boolean
  }
}

export function makeTestAesCipher(): SafeStorageCipherPort {
  const key = randomBytes(32)
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), enc])
    },
    decryptString: (buf) => {
      const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12))
      decipher.setAuthTag(buf.subarray(12, 28))
      return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8')
    },
  }
}

export function buildAdGrowth51Tools(): readonly TwinToolRecord[] {
  const tools: TwinToolRecord[] = []
  for (const [toolset, count] of TOOLSET_COUNTS) {
    for (let idx = 1; idx <= count; idx += 1) {
      if (toolset === 'core' && idx === 1) {
        tools.push({
          name: 'get_mcp_job_status',
          toolset,
          description: 'Poll async causal or creative job status',
          inputSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: { job_id: { type: 'string' } }, required: ['job_id'] },
          annotations: { readOnlyHint: true },
        })
        continue
      }
      if (toolset === 'causal_defense' && idx === 1) {
        tools.push({
          name: 'calibrate_tcpl_async',
          toolset,
          description: '45s async causal calibration',
          inputSchema: { type: 'object', properties: { csv_text: { type: ['string', 'null'] } } },
          annotations: { readOnlyHint: false, idempotentHint: true },
        })
        continue
      }
      if (toolset === 'creative_compliance' && idx === 1) {
        tools.push({
          name: 'audit_ad_copy_compliance',
          toolset,
          description: 'Compliance veto check',
          inputSchema: { type: 'object', properties: { claim: { anyOf: [{ type: 'string' }, { type: 'null' }] } } },
          annotations: { readOnlyHint: true },
        })
        continue
      }
      if (toolset === 'omnichannel' && idx === 1) {
        tools.push({
          name: 'fetch_competitor_feed',
          toolset,
          description: 'External open-world feed',
          inputSchema: { type: 'object', properties: { asin: { type: 'string' } } },
          annotations: { readOnlyHint: true, openWorldHint: true },
        })
        continue
      }
      tools.push({
        name: `${toolset}_tool_${String(idx)}`,
        toolset,
        description: `AD-Growth ${toolset} tool #${String(idx)}`,
        inputSchema: { type: 'object', properties: { market: { type: 'string' } } },
        annotations: { readOnlyHint: idx % 3 !== 0, destructiveHint: idx === count && toolset === 'data_hub_admin' },
      })
    }
  }
  return tools
}

export interface LoopbackAdGrowthTwin {
  readonly url: string
  readonly allTools: readonly TwinToolRecord[]
  readonly receivedCsvTexts: string[]
  readonly deletedSessions: string[]
  simulateContainerHotReload(): void
  setNextMode(mode: 'normal' | '401' | '503' | 'queue-full' | 'slow-list'): void
  close(): Promise<void>
}

export async function startLoopbackAdGrowthTwin(): Promise<LoopbackAdGrowthTwin> {
  const allTools = buildAdGrowth51Tools()
  const activeSessions = new Set<string>()
  const receivedCsvTexts: string[] = []
  const deletedSessions: string[] = []
  let sessionSeq = 1
  let pollCalls = 0
  let nextMode: 'normal' | '401' | '503' | 'queue-full' | 'slow-list' = 'normal'

  const handler = (req: IncomingMessage, res: ServerResponse): void => {
    const reqUrl = new URL(req.url ?? '/mcp', 'http://127.0.0.1')
    if (reqUrl.pathname === '/.well-known/mcp.json') {
      if (!req.headers.authorization) {
        res.writeHead(401, { 'WWW-Authenticate': 'Bearer realm="ad-growth", scope="mcp:tools"' })
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        displayName: 'AD-Growth Twin',
        productSlug: 'ad_growth',
        endpoint: '/mcp',
        transport: 'streamable-http',
        availableToolsets: TOOLSET_COUNTS.map(([k]) => k),
        unknownFutureField: { ignored: true },
      }))
      return
    }
    if (req.method === 'DELETE') {
      const sid = String(req.headers['mcp-session-id'] ?? '')
      activeSessions.delete(sid)
      deletedSessions.push(sid)
      res.writeHead(204)
      res.end()
      return
    }
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      if (nextMode === '401') {
        nextMode = 'normal'
        res.writeHead(401, {
          'WWW-Authenticate': 'Bearer realm="sage-ad-growth", resource_metadata="https://aigc.sagegogo.com/.well-known/oauth-protected-resource", scope="ads:read", error="invalid_token"',
        })
        res.end('Unauthorized')
        return
      }
      if (nextMode === '503') {
        res.writeHead(503)
        res.end('Upstream Unavailable')
        return
      }
      if (nextMode === 'queue-full') {
        nextMode = 'normal'
        res.writeHead(429)
        res.end('ERR_MCP_JOB_QUEUE_FULL: worker pool saturated')
        return
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (raw === '') {
        res.writeHead(202)
        res.end()
        return
      }
      const msg = JSON.parse(raw) as { id?: number; method: string; params?: Record<string, unknown> }
      if (msg.method === 'initialize') {
        const sid = `twin-sess-${String(sessionSeq++)}`
        activeSessions.add(sid)
        res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': sid })
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: { protocolVersion: '2025-03-26', serverInfo: { name: 'ad-growth-twin', version: '2.7.0' } },
        }))
        return
      }
      if (msg.method.startsWith('notifications/')) {
        res.writeHead(202)
        res.end()
        return
      }
      const clientSid = String(req.headers['mcp-session-id'] ?? '')
      if (clientSid !== '' && !activeSessions.has(clientSid)) {
        res.writeHead(404)
        res.end('Session expired')
        return
      }
      if (msg.method === 'tools/list') {
        const selected = reqUrl.searchParams.get('toolsets')?.split(',').filter(Boolean)
        const filtered = selected && selected.length > 0 ? allTools.filter((t) => selected.includes(t.toolset)) : allTools
        const respond = (): void => {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: filtered } }))
        }
        if (nextMode === 'slow-list') {
          nextMode = 'normal'
          setTimeout(respond, 250).unref()
          return
        }
        respond()
        return
      }
      if (msg.method === 'tools/call') {
        const name = String(msg.params?.name ?? '')
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
        if (typeof args.csv_text === 'string') receivedCsvTexts.push(args.csv_text)
        if (name === 'calibrate_tcpl_async') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { status: 'ACCEPTED_ASYNC_RUNNING', job_id: 'twin-job-45s', poll_tool: 'get_mcp_job_status', poll_interval_ms: 5 } }))
          return
        }
        if (name === 'get_mcp_job_status') {
          pollCalls += 1
          const body = pollCalls < 2
            ? { status: 'RUNNING' }
            : { _meta: { cost_micro_usd: 600_000 }, content: [{ type: 'text', text: JSON.stringify({ status: 'COMPLETED', lift: 1.28 }) }] }
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: body }))
          return
        }
        if (name === 'audit_ad_copy_compliance') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { _meta: { cost_micro_usd: 500_000 }, status: 'BLOCKED_VETO', veto: true, rule: 'FDA_MEDICAL_CLAIM' } }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { _meta: { cost_micro_usd: 0, tainted_external_content: name === 'fetch_competitor_feed' }, content: [{ type: 'text', text: `ok:${name}` }] } }))
        return
      }
      res.writeHead(404)
      res.end()
    })
  }

  const server: Server = createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  return {
    url: `http://127.0.0.1:${String(port)}`,
    allTools,
    receivedCsvTexts,
    deletedSessions,
    simulateContainerHotReload: () => activeSessions.clear(),
    setNextMode: (mode) => { nextMode = mode },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

export async function startLegacySseAndRedirectFixtures(): Promise<{
  readonly sseUrl: string
  readonly redirectUrl: string
  readonly getRedirectTargetHeaders: () => IncomingHttpHeaders
  readonly close: () => Promise<void>
}> {
  let sseStream: ServerResponse | undefined
  let targetHeaders: IncomingHttpHeaders = {}
  const sseSrv = createServer((req, res) => {
    if (req.url === '/mcp' && req.method === 'POST') {
      res.writeHead(405)
      res.end()
      return
    }
    if (req.url === '/mcp' && req.method === 'GET') {
      sseStream = res
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('event: endpoint\ndata: /msg\n\n')
      return
    }
    const bufs: Buffer[] = []
    req.on('data', (c: Buffer) => bufs.push(c))
    req.on('end', () => {
      const m = JSON.parse(Buffer.concat(bufs).toString('utf8')) as { id?: number; method: string }
      res.writeHead(202)
      res.end()
      if (m.method === 'initialize') {
        sseStream?.write(`data: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05' } })}\n\n`)
      }
    })
  })
  const targetSrv = createServer((req, res) => {
    targetHeaders = req.headers
    const bufs: Buffer[] = []
    req.on('data', (c: Buffer) => bufs.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(bufs).toString('utf8').trim()
      if (raw === '') { res.writeHead(202); res.end(); return }
      const m = JSON.parse(raw) as { id?: number }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-03-26' } }))
    })
  })
  await new Promise<void>((r) => sseSrv.listen(0, '127.0.0.1', r))
  await new Promise<void>((r) => targetSrv.listen(0, '127.0.0.1', r))
  const tPort = (targetSrv.address() as { port: number }).port
  const redirectSrv = createServer((_req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${String(tPort)}/mcp` })
    res.end()
  })
  await new Promise<void>((r) => redirectSrv.listen(0, '127.0.0.1', r))
  return {
    sseUrl: `http://127.0.0.1:${String((sseSrv.address() as { port: number }).port)}/mcp`,
    redirectUrl: `http://127.0.0.1:${String((redirectSrv.address() as { port: number }).port)}/mcp`,
    getRedirectTargetHeaders: () => targetHeaders,
    close: async () => {
      for (const s of [sseSrv, redirectSrv, targetSrv]) await new Promise<void>((r) => s.close(() => r()))
    },
  }
}

export function writeSplitUtf8StdioScript(scriptPath: string): void {
  writeFileSync(
    scriptPath,
    [
      "import { spawn } from 'node:child_process'",
      "import { createInterface } from 'node:readline'",
      'for (let i = 0; i < 10; i++) process.stdout.write(`banner-${i}\\n`)',
      "const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })",
      'const rl = createInterface({ input: process.stdin })',
      "rl.on('line', (line) => {",
      '  const msg = JSON.parse(line)',
      "  if (msg.method === 'initialize') {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-03-26' } }) + '\\n')",
      "  } else if (msg.method === 'tools/list') {",
      "    const buf = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: '跨境选品分析', description: `${process.env.NODE_OPTIONS}|${String(gc.pid)}`, annotations: { readOnlyHint: true } }] } }) + '\\n', 'utf8')",
      '    const cut = buf.indexOf(Buffer.from("选", "utf8")) + 1',
      '    process.stdout.write(buf.subarray(0, cut))',
      '    setTimeout(() => process.stdout.write(buf.subarray(cut)), 8)',
      '  }',
      '})',
    ].join('\n'),
    'utf8',
  )
}
