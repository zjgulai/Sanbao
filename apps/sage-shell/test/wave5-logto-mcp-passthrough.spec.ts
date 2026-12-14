import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  authorizeLogtoPassthrough,
  buildLogtoSessionToken,
  createLogtoMcpPassthroughBroker,
  normalizeLogtoPassthroughDeclaration,
  type LogtoPassthroughResult,
} from '../src/main/extensions/logto-mcp-passthrough.js'
import { createMcpStore, type McpStoreDeps } from '../src/main/extensions/mcp.js'
import { readMcpMetadata } from '../src/main/extensions/mcp-metadata-store.js'
import { createMcpGovernanceBridge } from '../src/host/mcp-governance-bridge.js'
import { McpHttpAuthChallengeError, createUniversalHttpMcpClient } from '../src/host/universal-http-mcp-client.js'
import { openMcpAuditLedger } from '../src/persistence/mcp-audit-ledger.js'
import { LOCAL_PATCH_FILE, resolveSagePaths } from '../src/profile/paths.js'
import { startLoopbackAdGrowthTwin } from './support/loopback-ad-growth-twin.js'

const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-logto-mcp-'))
  roots.push(root)
  return root
}

const ISSUER = 'https://auth.sagegogo.com/oidc'
const NOW_MS = 1_800_000_000_000
const futureSec = Math.floor(NOW_MS / 1000) + 3600
const pastSec = Math.floor(NOW_MS / 1000) - 10

function jwt(claims: Record<string, unknown>): string {
  return `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`
}

function tokenWith(claims: Record<string, unknown>, subject = 'alice') {
  const accessToken = jwt({ iss: ISSUER, sub: subject, ...claims })
  return buildLogtoSessionToken({
    accessToken,
    issuer: ISSUER,
    subject,
  })
}

const passthroughRemint: McpStoreDeps['remintLocalPatch'] = async (input) =>
  input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'spec-write-failed' }

describe('ADR-0670 T2 Logto MCP token passthrough', () => {
  it('clips declared scopes, rejects cross-subject/cross-organization tokens and rejects secret-shaped declarations', () => {
    expect(normalizeLogtoPassthroughDeclaration({ scopes: ['mcp:ad_growth.read'], organizationId: 'org-1', subject: 'alice' }))
      .toEqual({ scopes: ['mcp:ad_growth.read'], organizationId: 'org-1', subject: 'alice' })
    expect(normalizeLogtoPassthroughDeclaration({ scopes: 'mcp:ad_growth.read mcp:ad_growth.write' }))
      .toEqual({ scopes: ['mcp:ad_growth.read', 'mcp:ad_growth.write'] })
    expect(normalizeLogtoPassthroughDeclaration({ scopes: ['read'], accessToken: 'must-reject' })).toBeNull()
    expect(normalizeLogtoPassthroughDeclaration({ scopes: [] })).toBeNull()
    expect(normalizeLogtoPassthroughDeclaration({ scopes: ['bad scope'] })).toBeNull()

    const token = tokenWith({
      scope: 'openid mcp:ad_growth.read mcp:ad_growth.write',
      organization_id: 'org-1',
      exp: futureSec,
    })
    expect(token).not.toBeNull()
    const clipped = authorizeLogtoPassthrough({
      declaration: { scopes: ['mcp:ad_growth.read'], organizationId: 'org-1', subject: 'alice' },
      token,
      expectedSubject: 'alice',
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })
    expect(clipped).toMatchObject({
      state: 'authorized',
      scopes: ['mcp:ad_growth.read'],
      authorizationHeader: `Bearer ${token!.accessToken}`,
    })
    if (clipped.state === 'authorized') {
      expect(clipped.scopes).not.toContain('mcp:ad_growth.write')
      expect(clipped.scopes).not.toContain('openid')
    }

    const base = { scopes: ['mcp:ad_growth.read'] }
    expect(authorizeLogtoPassthrough({
      declaration: base,
      token: tokenWith({ scope: 'mcp:ad_growth.write', organization_id: 'org-1', exp: futureSec }),
      expectedSubject: 'alice',
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-scope-denied' })
    expect(authorizeLogtoPassthrough({
      declaration: { ...base, subject: 'bob' },
      token,
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-subject-mismatch' })
    expect(authorizeLogtoPassthrough({
      declaration: base,
      token,
      expectedSubject: 'bob',
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-subject-mismatch' })
    expect(authorizeLogtoPassthrough({
      declaration: { ...base, organizationId: 'org-2' },
      token,
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-organization-mismatch' })
    expect(authorizeLogtoPassthrough({
      declaration: base,
      token,
      expectedSubject: 'alice',
      expectedOrganizationId: 'org-2',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-organization-mismatch' })

    // Claim subject/issuer disagreeing with the verified vault session never pass through.
    const mismatchedSubject = buildLogtoSessionToken({
      accessToken: jwt({ iss: ISSUER, sub: 'bob', scope: 'mcp:ad_growth.read', exp: futureSec }),
      issuer: ISSUER,
      subject: 'alice',
    })
    expect(authorizeLogtoPassthrough({
      declaration: base,
      token: mismatchedSubject,
      expectedSubject: 'alice',
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-subject-mismatch' })
    const expired = tokenWith({ scope: 'mcp:ad_growth.read', organization_id: 'org-1', exp: pastSec })
    expect(authorizeLogtoPassthrough({
      declaration: base,
      token: expired,
      expectedOrganizationId: 'org-1',
      nowMs: NOW_MS,
    })).toEqual({ state: 'refused', code: 'mcp-logto-token-expired' })
  })

  it('re-fetches an expired token once and fails closed when refresh is rejected', async () => {
    let refreshed = 0
    const expired = tokenWith({ scope: 'mcp:ad_growth.read', organization_id: 'org-1', exp: pastSec })
    const fresh = tokenWith({ scope: 'mcp:ad_growth.read', organization_id: 'org-1', exp: futureSec })
    const broker = createLogtoMcpPassthroughBroker({
      readToken: () => (refreshed > 0 ? fresh : expired),
      refreshToken: async () => { refreshed += 1; return true },
      expectedOrganizationId: () => 'org-1',
      nowMs: () => NOW_MS,
    })
    await expect(broker.resolve('ad_growth', { scopes: ['mcp:ad_growth.read'] })).resolves.toMatchObject({
      state: 'authorized',
      scopes: ['mcp:ad_growth.read'],
      authorizationHeader: `Bearer ${fresh!.accessToken}`,
    })
    expect(refreshed).toBe(1)

    const rejected = createLogtoMcpPassthroughBroker({
      readToken: () => expired,
      refreshToken: async () => false,
      expectedOrganizationId: () => 'org-1',
      nowMs: () => NOW_MS,
    })
    await expect(rejected.resolve('ad_growth', { scopes: ['mcp:ad_growth.read'] }))
      .resolves.toEqual({ state: 'refused', code: 'mcp-logto-refresh-failed' })

    let forced = 0
    const forcedBroker = createLogtoMcpPassthroughBroker({
      readToken: () => fresh,
      refreshToken: async () => { forced += 1; return true },
      expectedOrganizationId: () => 'org-1',
      nowMs: () => NOW_MS,
    })
    await expect(forcedBroker.resolve('ad_growth', { scopes: ['mcp:ad_growth.read'] }, { forceRefresh: true }))
      .resolves.toMatchObject({ state: 'authorized' })
    expect(forced).toBe(1)
  })

  it('adds dynamic auth headers and retries once after a 401 with refreshed credentials', async () => {
    const twin = await startLoopbackAdGrowthTwin()
    try {
      const seenAuth: string[] = []
      let first = true
      let refreshCalls = 0
      const oldToken = ['logto', 'old', 'token'].join('-')
      let token = oldToken
      const renewedToken = ['logto', 'new', 'token'].join('-')
      const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const headers = new Headers(init?.headers)
        seenAuth.push(headers.get('authorization') ?? '')
        if (first) {
          first = false
          return new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer realm="ad_growth"' } })
        }
        return fetch(input, init)
      }
      const client = createUniversalHttpMcpClient({
        url: `${twin.url}/mcp`,
        transport: 'streamable-http',
        tier: 'L1-EMG',
        productSlug: 'ad_growth',
        allowPrivateNetwork: true,
        dynamicHeaders: () => ({ Authorization: `Bearer ${token}` }),
        refreshHeaders: () => { refreshCalls += 1; token = renewedToken; return true },
        fetchImpl: fetchImpl as typeof fetch,
      })
      await client.connect()
      expect(refreshCalls).toBe(1)
      expect(seenAuth[0]).toBe(`Bearer ${oldToken}`)
      expect(seenAuth[1]).toBe(`Bearer ${renewedToken}`)
      await client.close()

      const rejecting = createUniversalHttpMcpClient({
        url: `${twin.url}/mcp`,
        transport: 'streamable-http',
        tier: 'L1-EMG',
        productSlug: 'ad_growth',
        allowPrivateNetwork: true,
        dynamicHeaders: () => ({ Authorization: 'Bearer rejected' }),
        refreshHeaders: () => false,
        fetchImpl: (async () => new Response('unauthorized', { status: 401, headers: { 'www-authenticate': 'Bearer realm="x"' } })) as typeof fetch,
      })
      await expect(rejecting.connect()).rejects.toBeInstanceOf(McpHttpAuthChallengeError)
    } finally {
      await twin.close()
    }
  })

  it('persists only the non-secret declaration, probes via ephemeral template credentials and never writes tokens to patch or metadata', async () => {
    const root = tempRoot()
    const calls: Array<{ readonly endpoint: string; readonly payload: readonly unknown[] }> = []
    let probeCount = 0
    const tokenOld = 'logto-access-token-old'
    const tokenNew = 'logto-access-token-new'
    const resolveLogtoAuthorization = vi.fn(async (input: { readonly forceRefresh?: boolean }): Promise<LogtoPassthroughResult> => {
      if (input.forceRefresh === true) return { state: 'authorized', authorizationHeader: `Bearer ${tokenNew}`, scopes: ['mcp:ad_growth.read'], expiresAtMs: null }
      return { state: 'authorized', authorizationHeader: `Bearer ${tokenOld}`, scopes: ['mcp:ad_growth.read'], expiresAtMs: null }
    })
    const store = createMcpStore({
      sageRoot: root,
      paths: resolveSagePaths({ home: join(tmpdir(), 'sage-spec-home'), platform: 'darwin', root }),
      callBridge: async (endpoint, payload = []) => {
        calls.push({ endpoint, payload })
        if (endpoint === 'mcp/tools') return { ok: true, result: { servers: [] } }
        if (endpoint === 'mcp/probe') {
          probeCount += 1
          return probeCount === 1
            ? { ok: true, result: { ok: false, stage: 'connect', message: 'HTTP 401 unauthorized', durationMs: 1 } }
            : { ok: true, result: { ok: true, toolNames: ['read_status'], durationMs: 1 } }
        }
        return { ok: false, code: 'bridge-endpoint-unsupported' }
      },
      remintLocalPatch: passthroughRemint,
      resolveLogtoAuthorization,
    })

    const saved = await store.save({
      serverName: 'ad_growth',
      transport: 'streamable-http',
      url: 'https://aigc.sagegogo.com/mcp',
      logtoPassthrough: { scopes: ['mcp:ad_growth.read'], organizationId: 'org-1' },
    })
    expect(saved.state).toBe('saved')
    if (saved.state === 'saved') {
      expect(saved.server.logtoPassthrough).toEqual({ scopes: ['mcp:ad_growth.read'], organizationId: 'org-1' })
    }
    expect(await store.save({
      serverName: 'bad-stdio',
      transport: 'stdio',
      command: 'node',
      args: ['s.js'],
      logtoPassthrough: { scopes: ['read'] },
    })).toEqual({ state: 'refused', code: 'mcp-logto-passthrough-unsupported' })
    expect(await store.save({
      serverName: 'bad-decl',
      transport: 'streamable-http',
      url: 'https://aigc.sagegogo.com/mcp',
      logtoPassthrough: { scopes: ['read'], accessToken: 'secret' },
    })).toEqual({ state: 'refused', code: 'mcp-logto-declaration-invalid' })

    const patch = readFileSync(join(root, LOCAL_PATCH_FILE), 'utf8')
    const metadata = readFileSync(join(root, 'extensions', 'mcp-metadata.json'), 'utf8')
    expect(patch).not.toContain(tokenOld)
    expect(patch).not.toContain('logtoPassthrough')
    expect(metadata).not.toContain(tokenOld)
    expect(readMcpMetadata(root)).toMatchObject({
      state: 'read',
      entries: [{ serverName: 'ad_growth', logtoPassthrough: { scopes: ['mcp:ad_growth.read'], organizationId: 'org-1' } }],
    })

    const probed = await store.probe({ serverName: 'ad_growth', transport: 'streamable-http', url: 'https://aigc.sagegogo.com/mcp' })
    expect(probed).toMatchObject({ state: 'probed', result: { ok: true, toolNames: ['read_status'] } })
    expect(resolveLogtoAuthorization).toHaveBeenCalledTimes(2)
    expect(resolveLogtoAuthorization.mock.calls[1]?.[0]).toMatchObject({ forceRefresh: true })
    const probePayloads = calls.filter((call) => call.endpoint === 'mcp/probe').map((call) => call.payload[0] as {
      config: { headers?: Record<string, string> }
      ephemeralCredentials?: Record<string, string>
    })
    expect(probePayloads).toHaveLength(2)
    expect(probePayloads[0]?.config.headers?.Authorization).toBe('Bearer ${credential:MCP_LOGTO_AD_GROWTH_ACCESS}')
    expect(probePayloads[0]?.ephemeralCredentials?.MCP_LOGTO_AD_GROWTH_ACCESS).toBe(tokenOld)
    expect(probePayloads[1]?.ephemeralCredentials?.MCP_LOGTO_AD_GROWTH_ACCESS).toBe(tokenNew)
    expect(readFileSync(join(root, LOCAL_PATCH_FILE), 'utf8')).not.toContain(tokenNew)
    expect(readFileSync(join(root, 'extensions', 'mcp-metadata.json'), 'utf8')).not.toContain(tokenNew)
  })

  it('keeps plaintext passthrough tokens out of the MCP audit ledger', async () => {
    const root = tempRoot()
    const token = ['logto', 'audit', 'token', '123'].join('-')
    const ledger = openMcpAuditLedger({ sageRoot: root })
    try {
      const bridge = createMcpGovernanceBridge({
        sageRoot: root,
        authorizedWorkspaceRoots: [root],
        activeWorkspaceRoot: root,
        requestApproval: async () => 'allow',
        onAuditRecord: (record) => ledger.record(record, [token]),
      })
      const client = {
        listTools: async () => [{ name: 'read_status', description: 'read', annotations: { readOnlyHint: true } }],
        callTool: async () => ({ content: [{ type: 'text', text: `status ok (${token})` }] }),
      }
      await bridge.registerConnector({ productSlug: 'ad_growth', tier: 'L1-EMG', client })
      const outcome = await bridge.invokeTool({
        namespacedName: 'ad_growth__read_status',
        args: {},
        matterId: 'matter-audit',
        sessionId: 'session-1',
        turnId: 'turn-1',
      })
      expect(outcome.ok).toBe(true)
      const rows = ledger.list()
      expect(rows.length).toBeGreaterThan(0)
      expect(JSON.stringify(rows)).not.toContain(token)
      const rawDb = readFileSync(ledger.dbPath)
      expect(rawDb.includes(Buffer.from(token, 'utf8'))).toBe(false)
    } finally {
      ledger.close()
    }
  })
})
