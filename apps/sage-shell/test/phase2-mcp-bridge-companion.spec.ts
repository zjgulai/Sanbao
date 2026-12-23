import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleCommerceMcpMessage } from '../src/main/commerce-mcp-server.js'
import { createMobileApprovalBridge } from '../src/main/session/mobile-approval-bridge.js'
import { updateRuntimeCapabilities } from '../src/main/runtime/runtime-capabilities-store.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Phase 2 runtime wiring: A22+ Commerce Stdio MCP Server + B03d+ Mobile Approval HTTP Bridge', () => {
  it('A22+: speaks JSON-RPC 2.0 MCP over real spawned stdio child process and mounts cleanly into cordis.local.patch.yml', async () => {
    // 1. Pure in-process framing checks
    const initResp = handleCommerceMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    expect(initResp?.result).toMatchObject({ protocolVersion: '2024-11-05', serverInfo: { name: 'sage-commerce-operators' } })
    expect(handleCommerceMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()

    // 2. Real spawned child process over stdio (`lib/main/commerce-mcp-server.js`)
    const serverScript = resolve(process.cwd(), 'lib/main/commerce-mcp-server.js')
    const responses = await new Promise<Array<Record<string, unknown>>>((resolveAll, rejectAll) => {
      const child = spawn(process.execPath, [serverScript], { stdio: ['pipe', 'pipe', 'pipe'] })
      const out: Array<Record<string, unknown>> = []
      let buf = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        buf += chunk
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (line.trim() !== '') out.push(JSON.parse(line) as Record<string, unknown>)
        }
        if (out.length >= 2) {
          child.kill('SIGTERM')
          resolveAll(out)
        }
      })
      child.once('error', rejectAll)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'commerce_margin_calc', arguments: { salePriceUsd: 39.99, unitCostCny: 54, fxUsdToCny: 7.2, firstLegFreightUsd: 1.8, fbaFeeUsd: 4.5, platformReferralRate: 0.15, adAcosRate: 0.15, returnAllowanceRate: 0.04 } } })}\n`)
      child.stdin.end()
    })

    const listResult = responses.find((r) => r.id === 1)?.result as { tools: Array<{ name: string }> }
    expect(listResult.tools.map((t) => t.name)).toEqual([
      'commerce_margin_calc',
      'commerce_freight_calc',
      'commerce_1688_sourcing_calc',
      'commerce_compliance_check',
      'companion_web_extract',
      'workspace_memory_read',
      'workspace_memory_write',
      'gross_margin_breakeven_roas',
      'first_leg_dimensional_freight',
      'listing_compliance_threshold',
      'tiered_1688_procurement_quote',
    ])
    const callResult = responses.find((r) => r.id === 2)?.result as { content: Array<{ text: string }>; isError: boolean }
    expect(callResult.isError).toBe(false)
    const payload = JSON.parse(callResult.content[0]!.text) as { ok: boolean; metrics: { cogsUsd: number }; verdict: string }
    expect(payload).toMatchObject({ ok: true, metrics: { cogsUsd: 7.5 }, verdict: '利润健康' })

    // 3. cordis.local.patch.yml mounting via runtime-capabilities-store
    const base = mkdtempSync(join(tmpdir(), 'sage-mcp-cap-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)
    const updated = await updateRuntimeCapabilities(
      paths,
      { commerceOperatorsMcpEnabled: true },
      async ({ writePatch }) => (writePatch() ? { kind: 'reminted', generation: 'gen-mcp' } : { kind: 'refused', code: 'write-failed' }),
    )
    expect(updated.ok).toBe(true)
    const patchText = readFileSync(join(paths.root, LOCAL_PATCH_FILE), 'utf8')
    expect(patchText).toContain('mcp-client-sage-commerce-operators')
    expect(patchText).toContain('commerce-mcp-server.js')
  })

  it('B03d+: binds ephemeral loopback HTTP bridge, enforces single-use 6-digit OTP + Bearer, dispatches approval, and tears down cleanly on revoke', async () => {
    const answered: Array<{ requestId: string; outcome: string }> = []
    const bridge = createMobileApprovalBridge({
      host: '127.0.0.1',
      listPendingApprovals: () => [{ requestId: 'req-77', toolName: 'bash', reason: 'pnpm build', riskLevel: 'high' }],
      answerApproval: (req) => { answered.push(req); return { ok: true } },
    })

    try {
      expect(bridge.status().running).toBe(false)
      const minted = await bridge.mintPairing('482913')
      expect(minted.running).toBe(true)
      expect(minted.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u)

      // Unauthenticated approval read is 401
      const unauth = await fetch(`${minted.url!}/api/approvals`)
      expect(unauth.status).toBe(401)

      // Wrong OTP is 401
      const wrongOtp = await fetch(`${minted.url!}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '000000' }),
      })
      expect(wrongOtp.status).toBe(401)

      // Valid OTP exchanges for Bearer token AND burns OTP immediately!
      const paired = await fetch(`${minted.url!}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '482913' }),
      })
      expect(paired.status).toBe(200)
      const { token } = await paired.json() as { token: string }
      expect(token.length).toBeGreaterThanOrEqual(32)

      // Replaying the same OTP fails 401!
      const replay = await fetch(`${minted.url!}/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '482913' }),
      })
      expect(replay.status).toBe(401)

      // Authenticated read + single-decision answer works
      const listResp = await fetch(`${minted.url!}/api/approvals`, {
        headers: { authorization: `Bearer ${token}` },
      })
      const listData = await listResp.json() as { pending: Array<{ requestId: string }> }
      expect(listData.pending[0]?.requestId).toBe('req-77')

      const ansResp = await fetch(`${minted.url!}/api/approvals/answer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId: 'req-77', outcome: 'allowed-once' }),
      })
      expect(ansResp.status).toBe(200)
      expect(answered).toEqual([{ requestId: 'req-77', outcome: 'allowed-once' }])

      // Revoke immediately closes socket & clears state
      const revoked = await bridge.revoke()
      expect(revoked.running).toBe(false)
      expect(bridge.status().running).toBe(false)
    } finally {
      await bridge.revoke()
    }
  })
})
