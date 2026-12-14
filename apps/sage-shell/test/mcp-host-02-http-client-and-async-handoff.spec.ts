import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createMcpGovernanceBridge } from '../src/host/mcp-governance-bridge.js'
import { createUniversalHttpMcpClient } from '../src/host/universal-http-mcp-client.js'

const servers: Server[] = []
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

async function startHttpServer(handler: Parameters<typeof createServer>[0]): Promise<{ readonly url: string; readonly port: number }> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  return { url: `http://127.0.0.1:${String(addr.port)}`, port: addr.port }
}

afterEach(async () => {
  while (servers.length > 0) {
    const srv = servers.pop()
    if (srv !== undefined) {
      await new Promise<void>((resolve) => srv.close(() => resolve()))
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('MCP-HOST-02: UniversalHttpMcpClient tri-state transport, 45s async handoff & SSRF/redirect guardrails', () => {
  it('handles Streamable HTTP headers, SSE progress, 45s ACCEPTED_ASYNC_RUNNING silent polling & DELETE teardown', async () => {
    const sageRoot = makeTempDir('sage-http-streamable-')
    const capturedHeaders: IncomingHttpHeaders[] = []
    const cancelledIds: number[] = []
    let deletedSessionId: string | undefined
    let pollCounter = 0

    const { url } = await startHttpServer((req, res) => {
      capturedHeaders.push(req.headers)
      if (req.method === 'DELETE') {
        deletedSessionId = String(req.headers['mcp-session-id'] ?? '')
        res.writeHead(204)
        res.end()
        return
      }
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          id?: number
          method: string
          params?: Record<string, unknown>
        }
        if (body.method === 'initialize') {
          res.writeHead(200, {
            'content-type': 'application/json',
            'mcp-session-id': 'sess-growth-001',
          })
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { protocolVersion: '2025-03-26', serverInfo: { name: 'ad-growth', version: '1.0.0' } },
          }))
          return
        }
        if (body.method === 'notifications/initialized') {
          res.writeHead(202)
          res.end()
          return
        }
        if (body.method === 'notifications/cancelled') {
          cancelledIds.push(Number(body.params?.requestId))
          res.writeHead(202)
          res.end()
          return
        }
        if (body.method === 'tools/list') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [
                {
                  name: 'calibrate_tcpl_three_step_tool',
                  description: 'Heavy causal job',
                  annotations: { readOnlyHint: false, idempotentHint: true },
                },
                {
                  name: 'get_mcp_job_status',
                  description: 'Read-only async job poll',
                  annotations: { readOnlyHint: true },
                },
              ],
            },
          }))
          return
        }
        if (body.method === 'tools/call') {
          const toolName = String(body.params?.name)
          if (toolName === 'calibrate_tcpl_three_step_tool') {
            res.writeHead(200, { 'content-type': 'text/event-stream' })
            res.write(`data: ${JSON.stringify({
              jsonrpc: '2.0',
              method: 'notifications/progress',
              params: { progress: 40, total: 100 },
            })}\n\n`)
            res.write(`data: ${JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: {
                content: [{
                  type: 'text',
                  text: JSON.stringify({
                    status: 'ACCEPTED_ASYNC_RUNNING',
                    job_id: 'job-ad-99',
                    poll_tool: 'get_mcp_job_status',
                    poll_interval_ms: 5,
                  }),
                }],
              },
            })}\n\n`)
            res.end()
            return
          }
          if (toolName === 'get_mcp_job_status') {
            pollCounter += 1
            res.writeHead(200, { 'content-type': 'application/json' })
            const payload = pollCounter < 2
              ? { status: 'RUNNING', progress: 80 }
              : { status: 'COMPLETED', tcpl_score: 0.94 }
            res.end(JSON.stringify({
              jsonrpc: '2.0',
              id: body.id,
              result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
            }))
            return
          }
        }
        res.writeHead(404)
        res.end()
      })
    })

    const progressUpdates: unknown[] = []
    const acceptedJobs: string[] = []
    const client = createUniversalHttpMcpClient({
      url: `${url}/mcp`,
      transport: 'auto-http',
      tier: 'L1-EMG',
      productSlug: 'ad_growth',
      allowPrivateNetwork: true,
      headers: { Authorization: 'Bearer sge_live_test' },
      toolsets: ['core', 'meta_ops'],
      waitBudgetSec: 45,
      contextHeaders: { actor: 'user-1', workspace: 'ws-alpha', matterId: 'matter-77' },
      onProgress: (n) => progressUpdates.push(n),
    })

    const info = await client.connect()
    expect(info.transportUsed).toBe('streamable-http')
    expect(client.getSessionId()).toBe('sess-growth-001')

    const bridge = createMcpGovernanceBridge({
      sageRoot,
      asyncPollIntervalMs: 5,
      requestApproval: async () => 'allow',
      onAsyncJobAccepted: (evt) => acceptedJobs.push(`${evt.connectorSlug}:${evt.envelope.job_id}`),
    })
    await bridge.registerConnector({
      productSlug: 'ad_growth',
      tier: 'L1-EMG',
      client,
    })

    const callResult = await bridge.invokeTool({
      namespacedName: 'ad_growth__calibrate_tcpl_three_step_tool',
      args: { market: 'US' },
      matterId: 'matter-77',
      sessionId: 'sess-1',
      turnId: 'turn-1',
    })

    expect(callResult.ok).toBe(true)
    expect(acceptedJobs).toEqual(['ad_growth:job-ad-99'])
    expect(pollCounter).toBe(2)
    expect(JSON.parse(callResult.modelText)).toEqual({ status: 'COMPLETED', tcpl_score: 0.94 })
    expect(progressUpdates.length).toBeGreaterThanOrEqual(1)

    const mutationCallHeaders = capturedHeaders.find(
      (h) => h['x-idempotency-key'] !== undefined,
    )
    expect(mutationCallHeaders).toBeDefined()
    expect(mutationCallHeaders?.['mcp-session-id']).toBe('sess-growth-001')
    expect(mutationCallHeaders?.['x-sage-actor']).toBe('user-1')
    expect(mutationCallHeaders?.['x-sage-workspace']).toBe('ws-alpha')
    expect(mutationCallHeaders?.['x-sage-matter-id']).toBe('matter-77')
    expect(mutationCallHeaders?.['x-mcp-wait-budget-sec']).toBe('45')
    expect(mutationCallHeaders?.['x-mcp-toolsets']).toBe('core,meta_ops')

    // Read-only poll calls must NOT carry X-Idempotency-Key
    const lastHeaders = capturedHeaders.at(-1)!
    expect(lastHeaders['x-idempotency-key']).toBeUndefined()

    await client.close()
    expect(deletedSessionId).toBe('sess-growth-001')
    expect(cancelledIds).toEqual([])
  })

  it('auto-falls back to Legacy SSE when Streamable POST returns 405', async () => {
    let sseRes: import('node:http').ServerResponse | undefined
    const { url } = await startHttpServer((req, res) => {
      if (req.url === '/mcp' && req.method === 'POST') {
        res.writeHead(405, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'Method Not Allowed' }))
        return
      }
      if (req.url === '/mcp' && req.method === 'GET') {
        sseRes = res
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        res.write('event: endpoint\ndata: /messages\n\n')
        return
      }
      if (req.url === '/messages' && req.method === 'POST') {
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: number; method: string }
          res.writeHead(202)
          res.end()
          if (msg.method === 'initialize') {
            sseRes?.write(`event: message\ndata: ${JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { protocolVersion: '2024-11-05', serverInfo: { name: 'legacy-sse' } },
            })}\n\n`)
          } else if (msg.method === 'tools/list') {
            sseRes?.write(`event: message\ndata: ${JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: { tools: [{ name: 'legacy_ping', annotations: { readOnlyHint: true } }] },
            })}\n\n`)
          }
        })
        return
      }
      res.writeHead(404)
      res.end()
    })

    const client = createUniversalHttpMcpClient({
      url: `${url}/mcp`,
      transport: 'auto-http',
      tier: 'L0-UNIVERSAL',
      productSlug: 'legacy_srv',
      allowPrivateNetwork: true,
    })
    const info = await client.connect()
    expect(info.transportUsed).toBe('sse')
    expect(info.protocolVersion).toBe('2024-11-05')
    const tools = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['legacy_ping'])
    await client.close()
  })

  it('strips Authorization/X-MCP-Token across cross-origin 302 redirects and refuses non-loopback http secrets', async () => {
    let targetHeaders: IncomingHttpHeaders = {}
    const target = await startHttpServer((req, res) => {
      targetHeaders = req.headers
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: number; method: string }
        if (body.method === 'initialize') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: { protocolVersion: '2025-03-26' },
          }))
          return
        }
        res.writeHead(202)
        res.end()
      })
    })

    const source = await startHttpServer((_req, res) => {
      res.writeHead(302, { Location: `${target.url}/mcp` })
      res.end()
    })

    const client = createUniversalHttpMcpClient({
      url: `${source.url}/mcp`,
      transport: 'streamable-http',
      tier: 'L0-UNIVERSAL',
      productSlug: 'redirect_test',
      allowPrivateNetwork: true,
      headers: {
        Authorization: 'Bearer super_secret_token',
        'X-MCP-Token': 'mcp_secret_xyz',
        'X-Safe-Header': 'keep-me',
      },
    })
    await client.connect()
    expect(targetHeaders.authorization).toBeUndefined()
    expect(targetHeaders['x-mcp-token']).toBeUndefined()
    expect(targetHeaders['x-safe-header']).toBe('keep-me')
    await client.close()

    expect(() =>
      createUniversalHttpMcpClient({
        url: 'http://remote.example.com/mcp',
        transport: 'streamable-http',
        tier: 'L0-UNIVERSAL',
        productSlug: 'insecure_http',
        headers: { Authorization: 'Bearer secret' },
      }),
    ).toThrow(/mcp-http-plaintext-secret-forbidden/u)

    expect(() =>
      createUniversalHttpMcpClient({
        url: 'https://aigc.sagegogo.com/mcp?token=leak123',
        transport: 'streamable-http',
        tier: 'L1-EMG',
        productSlug: 'query_leak',
      }),
    ).toThrow(/mcp-http-url-query-secret-forbidden/u)
  })
})
