import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { invokeDeterministicCalculatorTool } from '../src/main/commerce/deterministic-calculator-service.js'
import { computeCrossBorderMargin } from '../src/product/commerce/exact-commerce-math.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { materializeBuiltinPilotSkills } from '../src/host/builtin-skills-materializer.js'
import { runWaveF7MatterReplay } from './support/wave-f7-matter.js'
import {
  attachWindowStatePersistence,
  clampWindowBounds,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  type WindowBoundsTargetLike,
  type WindowDisplayLike,
  type WindowGeometryRect,
} from '../src/main/shell/window-state.js'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const { RUNTIME_ASSETS } = await import(pathToFileURL(join(root, 'packaging-sage/scripts/runtime-graph.mjs')).href) as { readonly RUNTIME_ASSETS: readonly string[] }
const dirs: string[] = []
function temporaryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-wave-f7-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const currencies = ['EUR', 'USD', 'GBP', 'JPY', 'CNY'] as const

describe('Epoch 1.3 pin and deterministic commerce', () => {
  it('validates the 36-entry consumer pin and all available Soul contract bytes', () => {
    const pin = JSON.parse(readFileSync(join(root, 'contracts-pin.json'), 'utf8')) as {
      contract_epoch: string; soul_commit: string; soul_pin_sha256: string; pin_state: string
      contracts: { file: string; contract_version: string; sha256: string }[]
    }
    expect(pin.contract_epoch).toBe('1.3')
    expect(pin.soul_commit).toBe('4c22a6a02e5e039a377bec34492d45c6e9a6ff1a')
    expect(pin.soul_pin_sha256).toBe('69eb1c7c0f392fc32049cb66b77e22acdb7f73b22e59dabe798cfe438efb4d14')
    expect(pin.pin_state).toBe('pinned')
    expect(pin.contracts).toHaveLength(36)
    expect(new Set(pin.contracts.map(entry => entry.file)).size).toBe(36)
    for (const entry of pin.contracts) {
      expect(entry.file).toMatch(/^docs\/contracts\//u)
      expect(entry.file.split('/')).not.toContain('..')
      expect(entry.contract_version).toMatch(/^\d+\.\d+$/u)
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/u)
    }
    // Contract presence follows the existing integrity test's CI fail-closed policy.
    const contractsDir = process.env.SAGE_CONTRACTS_DIR ?? resolve(root, '../Sage-Native-soul/docs/contracts')
    const soulPin = join(contractsDir, 'contracts-pin.json')
    let soulPinBytes: Buffer | undefined
    try { soulPinBytes = readFileSync(soulPin) } catch (error) {
      if (process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1' || process.env.SAGE_CONTRACTS_DIR) throw error
    }
    if (soulPinBytes !== undefined) {
      expect(createHash('sha256').update(soulPinBytes).digest('hex')).toBe(pin.soul_pin_sha256)
      const soulRoot = resolve(contractsDir, '../..')
      for (const entry of pin.contracts) {
        const actual = createHash('sha256').update(readFileSync(join(soulRoot, entry.file))).digest('hex')
        expect(actual, entry.file).toBe(entry.sha256)
      }
    }
  })

  it.each(currencies)('calculates %s gross margin and ROAS without freehand arithmetic', currency => {
    const result = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency,
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        selling_price: '0.30', landed_cogs: '0.10', platform_referral_fee: '0.05',
        fulfillment_fee: '0.03', return_reserve: '0.02', min_target_margin_pct: '33.3333',
      },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.code)
    expect(result.invocation.llm_freehand_arithmetic_allowed).toBe(false)
    expect(result.invocation.outputs).toEqual({
      gross_profit_before_ad: '0.10', gross_profit_minor_units: currency === 'JPY' ? 0 : 10,
      gross_margin_pct: '33.3333', breakeven_roas: '3.0000', meets_target_margin: true,
    })
  })

  it('prices 37 units at 19.99 CNY', () => {
    const result = invokeDeterministicCalculatorTool('tiered_1688_procurement_quote', {
      currency: 'CNY', unit_declarations: { quantity_unit: 'piece' },
      inputs: { order_qty: 37, moq: 10, price_brackets: [{ min_qty: 1, max_qty: null, unit_price: '19.99' }] },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.code)
    expect(result.invocation.outputs).toMatchObject({
      subtotal_amount: '739.63', total_quote_amount: '739.63', total_quote_minor_units: 73963,
      applied_unit_price: '19.99', landed_unit_cost: '19.9900', moq_satisfied: true,
    })
  })

  it('displays 0.1 + 0.2 exactly through the product calculator', () => {
    const result = computeCrossBorderMargin({
      priceUsd: 19.99, sourcingCostCny: 0.1, firstLegShippingCny: 0.2,
      fbaOrFulfillmentUsd: 1, platformFeeRate: 0.1, returnRate: 0, exchangeRate: 1,
    })
    expect(result.tableRows[1]?.[2]).toContain('0.30')
    expect(result.tableRows[1]?.[2]).not.toContain('0.30000000000000004')
  })
})

describe('matter lifecycle SQLite replay', () => {
  it('Test 3: replays persisted main-process events and preserves refusal boundaries', async () => {
    const evidence = await runWaveF7MatterReplay(temporaryDir())
    const { events, sqliteReplay, sqliteAudit, beforeRestart, afterRestart, operations: op } = evidence

    expect(evidence.complete).toBe(false)
    expect(evidence).toMatchObject({ eventCount: 8, eventTypeCount: 4, appendCount: 7 })
    expect(op.creation.receiptRef).toBe(evidence.matterId)
    expect(events.map(({ eventType }) => eventType)).toEqual([
      'matter-created', 'revision-entered', 'revision-entered', 'session-op-recorded',
      'session-op-recorded', 'session-op-recorded', 'session-op-recorded', 'clarification-requested',
    ])
    expect(events.map(({ streamVersion }) => streamVersion)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(new Set(events.map(({ eventId }) => eventId)).size).toBe(8)
    expect(events.every(({ origin }) => origin === 'main-production-port')).toBe(true)

    expect(op.plan.created).toMatchObject({ state: 'ok' })
    expect(op.plan.revised).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'appended' } })
    expect(op.plan.accepted).toMatchObject({ state: 'ok' })
    expect(op.plan.retry).toMatchObject({ outcome: { state: 'ok' }, lifecycle: { kind: 'replayed' } })

    expect(op.approvals.read).toMatchObject({ state: 'no-session', pending: [], receipts: [] })
    expect(op.approvals.answer).toEqual({ state: 'refused', code: 'approval-no-session' })
    expect(op.relayClarifications.read).toMatchObject({ state: 'no-session', pending: [], receipts: [] })
    expect(op.relayClarifications.answer).toEqual({ state: 'refused', code: 'clarification-no-session' })
    expect(op.quote).toEqual({ state: 'refused', code: 'cloud-signed-out' })
    expect(op.bridgeCalls).toBe(0)
    expect(op.networkCalls).toBe(0)

    expect(op.review.created).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    expect(op.review.applied).toMatchObject({ state: 'saved', lifecycle: 'appended' })
    expect(op.review.duplicate).toMatchObject({ state: 'rejected', code: 'finding-closed' })
    expect(op.review.retry).toEqual([])
    expect(op.excel.write).toMatchObject({ state: 'written', ledger: 'recorded', canonical: { kind: 'appended' } })
    expect(op.excel.rollback).toMatchObject({ state: 'undone', ledger: 'recorded', canonical: { kind: 'appended' } })
    expect(op.excel.retryWrite).toMatchObject({ kind: 'replayed' })
    expect(op.excel.retryRollback).toMatchObject({ kind: 'replayed' })
    expect(op.excel.originalHash).toBe(op.excel.restoredHash)
    expect(op.excel.candidateHash).toBe(op.excel.writtenHash)
    expect(op.excel.originalHash).not.toBe(op.excel.candidateHash)

    expect(op.acceptance.returned).toMatchObject({
      state: 'saved', lock: null,
      decision: { matterRef: evidence.matterId, outcome: 'returned', artifactVersion: null },
    })
    expect(op.acceptance.invalid).toMatchObject({ state: 'refused', code: 'acceptance-invalid' })
    expect(op.acceptance.snapshot).toMatchObject({ state: 'read', locks: [] })
    expect(op.acceptance.canonicalReceipt).toBe('not-submitted-missing-trusted-context')

    const latest = 'state' in op.clarificationRequested ? op.clarificationRequested.state : undefined
    if (latest === undefined) throw new Error('Main lifecycle did not return a persisted state')
    expect(op.clarificationRequested).toMatchObject({ kind: 'appended' })
    expect(op.retryClarification).toMatchObject({ kind: 'replayed' })
    expect(op.conflictingClarification).toEqual({ kind: 'blocked' })
    expect(op.stopped).toEqual({ kind: 'blocked' })

    expect(beforeRestart).toEqual(afterRestart)
    expect(beforeRestart.version).toBe(8)
    expect(beforeRestart.projection).toMatchObject({
      matterId: evidence.matterId, stage: 'clarification', outcome: 'none',
      decisions: [], attempts: [], artifacts: [], receipts: [], outcomeReviews: [],
    })
    expect(beforeRestart.projection.pendingClarification?.eventId).toBe(events[7]?.eventId)
    expect(beforeRestart.projection.currentRevisionId).toBe(beforeRestart.projection.revisions[1]?.revisionId)
    expect(beforeRestart.projection.revisions[1]?.predecessorRevisionId).toBe('revision:1')
    expect(beforeRestart.projection.activeAttemptId).toBeUndefined()
    expect(beforeRestart.projection.conclusion).toBeUndefined()
    expect(beforeRestart.projection.sessionOps.map(({ op: operation }) => operation)).toEqual([
      'review.report-create', 'review.finding-apply', 'excel-writeback', 'excel-rollback',
    ])

    expect(sqliteReplay.source).toBe('business_matter_events')
    expect(sqliteReplay.matterId).toBe(evidence.matterId)
    expect(sqliteReplay.version).toBe(8)
    expect(sqliteReplay.events).toEqual(events.map(({ origin: _origin, ...event }) => event))
    expect(sqliteReplay.projection).toEqual(latest)
    expect(sqliteReplay.projection).toEqual(beforeRestart.projection)
    expect(sqliteReplay.projection).toEqual(afterRestart.projection)

    for (const audit of Object.values(sqliteAudit)) {
      expect(audit).toMatchObject({
        eventCount: 8, appendCount: 7,
        stream: { matterId: evidence.matterId, currentVersion: 8, headDigestBytes: 32, headMatchesLastDigest: true },
        digestChainValid: true, rowsMatchCodec: true, appendRangesCoverStream: true,
      })
      expect(audit.appendRanges).toHaveLength(7)
      expect(audit.appendRanges.every(range => range.requestFingerprintBytes === 32)).toBe(true)
    }
    expect(sqliteAudit.afterRestart).toEqual(sqliteAudit.beforeRestart)
    expect(sqliteAudit.afterRetries).toEqual(sqliteAudit.beforeRestart)

    expect(evidence.canonicalInventory).toHaveLength(15)
    expect(Object.fromEntries(evidence.canonicalInventory.map(({ type, count }) => [type, count]))).toEqual({
      'matter-created': 1, 'revision-entered': 2, 'clarification-requested': 1,
      'decision-recorded': 0, 'session-op-recorded': 4, 'decision-revoked': 0,
      'attempt-started': 0, 'attempt-failed': 0, 'attempt-succeeded': 0, 'attempt-dispatch-unknown': 0,
      'revision-reconfirmed': 0, 'artifact-recorded': 0, 'receipt-recorded': 0,
      'matter-outcome-reviewed': 0, 'matter-stopped': 0,
    })
  }, 30_000)
})

const sensitive = ['/Users/alice/secret', 'AGT-005', 'MGT-006', 'BVS-01', 'D04-05', 'A3'] as const
const matterRef = 'matter:wave-f7'
const turnStart = { type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } }
function durableFrames(text: string) {
  return [turnStart,
    { type: 'event', event: { type: 'assistant/message', seq: 2, time: 1, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text }] }, stream: [] } } },
    { type: 'event', event: { type: 'turn/end', seq: 3, time: 1, data: { turn: 1, reason: { kind: 'error', error: { code: 'TRANSPORT', message: text } } } } },
  ]
}

// This adapter is a test fixture, not a production LLM HTTP connector. It translates an
// OpenAI-style SSE mock into the existing host session/follow frame protocol.
async function exerciseSession(secret: string) {
  const text = `正常开始 ${secret} 正常结束`
  const frames = durableFrames(text)
  const dir = temporaryDir()
  const bindingsFile = join(dir, 'bindings.json')
  writeFileSync(bindingsFile, JSON.stringify({ [matterRef]: 'session:live' }))
  let firstFrameBeforeEnd = false
  let serverEnded = false
  let releaseResponse: (() => void) | undefined
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return }
    req.resume()
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const events = Array.from(text).flatMap(character => [
      `data: ${JSON.stringify({ choices: [{ delta: { content: character } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: character } }] })}\n\n`,
    ])
    // Reject buffering to EOF; the timeout prevents a failing reader from hanging forever.
    const first = events.shift()!
    res.write(first.slice(0, 7))
    res.write(first.slice(7))
    const timeout = setTimeout(() => releaseResponse?.(), 250)
    releaseResponse = () => {
      clearTimeout(timeout)
      releaseResponse = undefined
      for (const event of events) res.write(event)
      serverEnded = true
      res.end('data: [DONE]\n\n')
    }
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  try {
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('missing local listener')
    let liveCalls = 0
    const channel = createSessionChannel(
      async endpoint => endpoint === 'session/page'
        ? { ok: true, result: { records: frames, hasMore: false } }
        : { ok: true, result: {} },
      {
        bindingsFile,
        now: () => '2026-12-22T00:00:00.000Z',
        nextId: () => 'wave-f7',
        streamCall: async (endpoint, _payload, onFrame) => {
          if (endpoint !== 'session/follow') return { ok: true, result: {} }
          liveCalls += 1
          if (liveCalls > 1) {
            onFrame({ type: 'snapshot', header: {}, cursor: 3, records: frames, hasMore: false, projections: {} })
            return { ok: true, result: {} }
          }
          const response = await fetch(`http://127.0.0.1:${address.port}/v1/chat/completions`, { method: 'POST' })
          if (!response.ok) throw new Error(`mock HTTP ${response.status}`)
          if (response.body === null) throw new Error('mock stream missing body')
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let pending = ''
          let index = 0
          let finished = false
          let stopped = false
          try {
            while (!finished && !stopped) {
              const { value, done } = await reader.read()
              pending += done ? decoder.decode() : decoder.decode(value, { stream: true })
              let boundary = pending.indexOf('\n\n')
              while (boundary !== -1) {
                const item = pending.slice(0, boundary)
                pending = pending.slice(boundary + 2)
                if (item === 'data: [DONE]') { finished = true; break }
                if (item.startsWith('data: ')) {
                  const delta = JSON.parse(item.slice(6)).choices[0].delta as { content?: string; reasoning_content?: string }
                  const frame = delta.content !== undefined
                    ? { type: 'assistant-stream', frame: { type: 'chunk', index, data: { text: delta.content } } }
                    : { type: 'assistant-stream', frame: { type: 'chunk', index, chunk: { type: 'reasoning-delta', index: 0, text: delta.reasoning_content } } }
                  index += 1
                  stopped = !onFrame(frame)
                  if (index === 1) {
                    firstFrameBeforeEnd = !serverEnded
                    releaseResponse?.()
                  }
                  if (stopped) break
                }
                boundary = pending.indexOf('\n\n')
              }
              if (done) break
            }
            if (!stopped && !finished) throw new Error('mock stream ended without DONE')
            if (!stopped) onFrame(frames[2])
            return { ok: true, result: {} }
          } finally {
            await reader.cancel().catch(() => undefined)
            reader.releaseLock()
          }
        },
      },
    )
    const textDeltas: string[] = []
    const reasoningDeltas: string[] = []
    await channel.followLive({ matterRef, signal: new AbortController().signal,
      onDelta: delta => textDeltas.push(delta), onReasoning: delta => reasoningDeltas.push(delta) })
    const status = await channel.read({ matterRef })
    return { textDeltas, reasoningDeltas, status, liveCalls, firstFrameBeforeEnd }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()))
  }
}

describe('seller-safe session projection over a local mock LLM', () => {
  it.each(sensitive)('does not expose %s in live deltas, reasoning or durable error projections', async secret => {
    const { textDeltas, reasoningDeltas, status, liveCalls, firstFrameBeforeEnd } = await exerciseSession(secret)
    expect(liveCalls).toBe(2)
    expect(firstFrameBeforeEnd).toBe(true)
    for (const deltas of [textDeltas, reasoningDeltas]) {
      expect(deltas.length).toBeGreaterThan(0)
      for (const delta of deltas) expect(delta).not.toContain(secret)
      expect(deltas.join('')).not.toContain(secret)
      expect(deltas.join('')).toContain('正常开始')
      expect(deltas.join('')).toContain('正常结束')
    }
    expect(status.state).toBe('read')
    if (status.state !== 'read') throw new Error('session read unavailable')
    expect(status.reply.failed).toBe(true)
    expect(status.reply.error?.code).toBe('TRANSPORT')
    expect(status.reply.text).toContain('正常开始')
    expect(status.reply.error?.message).toContain('正常结束')
    expect(JSON.stringify({ reply: status.reply, transcript: status.transcript, turns: status.turns })).not.toContain(secret)
  })
})


describe('seller-safe connector errors over local HTTP', () => {
  it('projects commerce refusals and a tool error without exposing their raw messages', async () => {
    const message = '正常开始 /Users/alice/secret AGT-005 MGT-006 BVS-01 D04-05 A3 正常结束'
    const calls: string[] = []
    let status = 200
    let code = ''
    const server = createServer((request, response) => {
      calls.push(`${request.method} ${request.url}`)
      response.setHeader('content-type', 'application/json')
      if (request.method !== 'GET') { response.writeHead(405).end(); return }
      if (request.url === '/api/desktop/account') {
        response.writeHead(status, { 'retry-after': '5' })
        response.end(JSON.stringify(status === 200
          ? { state: 'read', account: { id: 'A3', displayName: message, email: 'seller@example.test' } }
          : { error: { code, message } }))
      } else if (request.url === '/fixture/tool') {
        response.writeHead(503).end(JSON.stringify({ code: 'HTTP_503', message }))
      } else response.writeHead(404).end()
    })
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolveListen)
    })
    try {
      const address = server.address()
      if (address === null || typeof address === 'string') throw new Error('missing local listener')
      const origin = `http://127.0.0.1:${address.port}`
      const vault = createTokenVault({ mintSessionRef: () => 'session-wave-f7' })
      vault.signIn(vault.beginPending()!, {
        accessToken: 'fixture-access-token', idToken: 'fixture-id', displayName: null,
        identityHandle: 'fixture-identity', issuer: 'fixture-issuer',
        authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
      })
      const rootEligibility = createRootEligibility()
      rootEligibility.activate('fixture-root')
      const service = createCloudCommerceSessionService({
        isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: origin },
        vault, rootEligibility, identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
        openExternal: async () => {}, sageRoot: temporaryDir(),
      })
      const account = await (await service.read({ resource: 'account' })).json() as {
        state: string; data: { id: string; displayName: string }
      }
      expect(account.state).toBe('read')
      expect(account.data.id).toBe('A3')
      expect(account.data.displayName).toContain('正常开始')
      expect(account.data.displayName).toContain('正常结束')
      for (const secret of sensitive) expect(account.data.displayName).not.toContain(secret)

      for (const failure of [
        { status: 400, code: 'ACCOUNT_CONTEXT_REQUIRED' },
        { status: 429, code: 'PROVISIONING_RATE_LIMITED' },
        { status: 503, code: 'desktop-jwks-unavailable' },
      ]) {
        status = failure.status
        code = failure.code
        const response = await service.read({ resource: 'account' })
        expect(response.status).toBe(200)
        const result = await response.json() as { state: string; code: string; retryAfterSeconds?: number }
        expect(result).toEqual(status === 429
          ? { state: 'refused', code, retryAfterSeconds: 5 }
          : { state: 'refused', code })
        expect(JSON.stringify(result)).not.toContain(message)
      }

      const toolResponse = await fetch(`${origin}/fixture/tool`)
      expect(toolResponse.status).toBe(503)
      const rawError = await toolResponse.json() as { code: string; message: string }
      expect(rawError.code).toBe('HTTP_503')
      // The fixture translates HTTP error JSON into a tool declaration. This does not
      // represent a production MCP transport; readState and the tool projection are real.
      const declarations = [{
        resultId: 'AGT-005', tool: 'mcp__diagnostics__read', title: '连接器错误',
        at: '2026-12-22T00:00:00.000Z', type: 'text', text: rawError.message,
      }]
      const toolResults = createToolResults({ declarations: () => declarations, artifactRecord: () => undefined })
      const appService = createSageAppServiceProviders({
        viewState: { status: 'ready', message: 'ready', retryable: false },
        vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }) } as never,
        adapter: {} as never, toolResults: () => toolResults.list(),
      })
      const projectedResponse = await appService.readState()
      expect(projectedResponse.status).toBe(200)
      const projected = await projectedResponse.json() as { toolResults: ReturnType<typeof toolResults.list> }
      if (projected.toolResults.state !== 'read') throw new Error('tool results unavailable')
      const result = projected.toolResults.results[0]
      if (result?.state !== 'read' || result.fields[0]?.kind !== 'text') throw new Error('tool text unavailable')
      expect(result.resultId).toBe('AGT-005')
      expect(result.tool).toBe('mcp__diagnostics__read')
      expect(result.fields[0].text).toContain('正常开始')
      expect(result.fields[0].text).toContain('正常结束')
      for (const secret of sensitive) expect(result.fields[0].text).not.toContain(secret)
      expect(declarations[0]!.text).toBe(message)
      expect(calls).toEqual([
        'GET /api/desktop/account', 'GET /api/desktop/account',
        'GET /api/desktop/account', 'GET /api/desktop/account', 'GET /fixture/tool',
      ])
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()))
    }
  })
})

function fakeWindow(initial: WindowGeometryRect) {
  let bounds = { ...initial }
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  const setBounds = vi.fn((next: WindowGeometryRect) => { bounds = { ...next } })
  const win: WindowBoundsTargetLike = {
    isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false, isFullScreen: () => false,
    getBounds: () => ({ ...bounds }), getNormalBounds: () => ({ ...bounds }), setBounds, maximize: () => {},
    on: (event, fn) => { const handlers = listeners.get(String(event)) ?? new Set(); handlers.add(fn); listeners.set(String(event), handlers) },
    once: (event, fn) => { win.on(event, fn) },
    removeListener: (event, fn) => { listeners.get(String(event))?.delete(fn) },
  }
  return { win, setBounds }
}

describe('window and production resource declarations', () => {
  it.each([
    [{ x: 0, y: 0, width: 1920, height: 1080 }, null],
    [{ x: 0, y: 25, width: 1280, height: 760 }, { x: 0, y: 25, width: 1280, height: 760 }],
  ] as const)('restores first-launch bounds for %j', (area, expected) => {
    const display: WindowDisplayLike = { workArea: area, workAreaSize: { width: area.width, height: area.height } }
    const fake = fakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win, file: join(temporaryDir(), 'window-state.v1'),
      screen: { getAllDisplays: () => [display], getDisplayMatching: () => display, getPrimaryDisplay: () => display },
    })
    try {
      if (expected === null) {
        expect(fake.setBounds).not.toHaveBeenCalled()
        expect(fake.win.getBounds()).toEqual({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
        expect(fake.win.getBounds()).toMatchObject({ width: 1440, height: 900 })
      } else {
        expect(fake.setBounds).toHaveBeenCalledWith(expected)
        expect(fake.win.getBounds()).toEqual(expected)
      }
    } finally { handle.dispose() }
  })

  it('uses the 800 by 600 minimum for undersized saved bounds', () => {
    const display: WindowDisplayLike = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
    expect(MIN_WINDOW_WIDTH).toBe(800)
    expect(MIN_WINDOW_HEIGHT).toBe(600)
    expect(clampWindowBounds({ x: 20, y: 20, width: 640, height: 420 }, [display], display))
      .toEqual({ x: 20, y: 20, width: 800, height: 600 })
  })

  it('materializes 94 source skills and declares both runtime MCP entrypoints', () => {
    const result = materializeBuiltinPilotSkills({
      harnessHome: temporaryDir(), pilotSkillsDir: join(root, 'assets/experts/pilot-skills'),
    })
    expect(result).toMatchObject({ sourceKind: 'repo-dir', discoveredCount: 94, materializedCount: 94, rejectedCleanRoomIds: [] })
    expect(readdirSync(result.skillsRoot, { withFileTypes: true }).filter(entry => entry.isDirectory())).toHaveLength(94)
    expect(RUNTIME_ASSETS).toEqual(['lib/main/commerce-mcp-server.js', 'lib/main/knowledge/knowledge-recall-mcp.js'])
    const seats = JSON.parse(readFileSync(join(root, 'assets/experts/pilot/seat-runtime-registry.json'), 'utf8')) as {
      seat_count: { total: number }; seats: unknown[]
    }
    expect(seats.seat_count.total).toBe(53)
    expect(seats.seats).toHaveLength(53)
    const webpCount = ['avatars', 'themed-avatars'].reduce((sum, dir) =>
      sum + readdirSync(join(root, 'assets/experts', dir), { recursive: true }).filter(entry => String(entry).endsWith('.webp')).length, 0)
    expect(webpCount).toBe(318)
    expect(readdirSync(join(root, 'assets/fonts')).filter(entry => String(entry).endsWith('.woff2'))).toHaveLength(7)
  })
})
