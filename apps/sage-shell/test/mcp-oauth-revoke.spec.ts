import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDeviceSealer, readSealedDocument } from '../src/main/matter/draft-store.js'
import { createMcpOAuthCoordinator, discoverMcpOAuthMetadata, type McpOAuthFetch } from '../src/main/extensions/mcp-oauth.js'
import { revokeDesktopMcpOAuth } from '../src/product/app/desktop/extensions/mcp-actions.js'
import { writeAtomicBytes0600 } from '../src/persistence/atomic-json-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'

const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-oauth-revoke-'))
  roots.push(root)
  return root
}

function sealerFor(root: string) {
  return createDeviceSealer({
    keyFile: join(root, 'extensions', '.device-key'),
    directory: join(root, 'extensions'),
    randomKey: () => Buffer.alloc(32, 7),
  })
}

function seedVault(root: string, servers: Record<string, unknown>): string {
  const file = join(root, DATA_FILES.extensionsMcpOAuth)
  writeAtomicBytes0600(file, sealerFor(root).seal({ schemaVersion: 'sage.mcp.oauth.v1', servers }))
  return file
}

const ACCESS = 'MCP_OAUTH_AMAZON_SELLER_ACCESS'
const REFRESH = 'MCP_OAUTH_AMAZON_SELLER_REFRESH'

describe('T-W2-02: local-first revocation port', () => {
  it('deletes the sealed vault and Host credentials, then reports the remote RFC 7009 success', async () => {
    const root = tempRoot()
    const vaultFile = seedVault(root, {
      'amazon-seller': {
        clientId: 'client-1',
        tokenEndpoint: 'https://api.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
        revocationEndpoint: 'https://api.example/revoke',
      },
    })
    const credentials = new Map([[ACCESS, 'Bearer access'], [REFRESH, 'refresh-1']])
    const unset: string[] = []
    const fetcher: McpOAuthFetch = async (url, init) => {
      expect(url).toBe('https://api.example/revoke')
      const body = new URLSearchParams(String(init?.body))
      expect(body.get('token')).toBe('refresh-1')
      expect(body.get('token_type_hint')).toBe('refresh_token')
      expect(body.get('client_id')).toBe('client-1')
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async (name) => {
        unset.push(name)
        return credentials.delete(name)
      },
      fetcher,
    })

    const outcome = await coordinator.revoke({ serverName: 'amazon-seller' })
    expect(outcome).toEqual({ state: 'revoked', remote: 'revoked', local: 'cleared' })
    expect(unset).toEqual([ACCESS, REFRESH])
    expect(credentials.size).toBe(0)

    const reopened = readSealedDocument(vaultFile, sealerFor(root), 'sage.mcp.oauth.v1', 256 * 1024)
    expect(reopened).toMatchObject({ schemaVersion: 'sage.mcp.oauth.v1', servers: {} })
  })

  it('does not invent a remote success when no revocation endpoint was published', async () => {
    const root = tempRoot()
    seedVault(root, {
      'amazon-seller': {
        clientId: 'client-1',
        tokenEndpoint: 'https://api.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
      },
    })
    let remoteCalls = 0
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async () => true,
      fetcher: async () => { remoteCalls += 1; return { ok: true, status: 200, json: async () => ({}) } },
    })

    const outcome = await coordinator.revoke({ serverName: 'amazon-seller' })
    expect(outcome).toMatchObject({ state: 'revoked', remote: 'unavailable', local: 'cleared', code: 'remote-revoke-unavailable' })
    expect(remoteCalls).toBe(0)
  })

  it('reports a failed remote call without rolling back the local deletion', async () => {
    const root = tempRoot()
    seedVault(root, {
      'amazon-seller': {
        clientId: 'client-1',
        tokenEndpoint: 'https://api.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
        revocationEndpoint: 'https://api.example/revoke',
      },
    })
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async () => true,
      fetcher: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    })

    const outcome = await coordinator.revoke({ serverName: 'amazon-seller' })
    expect(outcome).toMatchObject({ state: 'revoked', remote: 'failed', local: 'cleared', code: 'remote-revoke-failed' })
  })

  it('negative control: a failing credential delete is refused, never reported as revoked', async () => {
    const root = tempRoot()
    seedVault(root, {
      'amazon-seller': {
        clientId: 'client-1',
        tokenEndpoint: 'https://api.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
        revocationEndpoint: 'https://api.example/revoke',
      },
    })
    let remoteCalls = 0
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async () => false,
      fetcher: async () => { remoteCalls += 1; return { ok: true, status: 200, json: async () => ({}) } },
    })

    const outcome = await coordinator.revoke({ serverName: 'amazon-seller' })
    expect(outcome).toEqual({ state: 'refused', code: 'mcp-credential-unset-failed' })
    expect(remoteCalls).toBe(0)
  })

  it('clears known credential refs even when no sealed vault entry exists', async () => {
    const root = tempRoot()
    const unset: string[] = []
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async (name) => { unset.push(name); return true },
    })

    const outcome = await coordinator.revoke({ serverName: 'unknown-server' })
    expect(outcome).toMatchObject({ state: 'revoked', remote: 'unavailable', local: 'cleared' })
    expect(unset).toEqual(['MCP_OAUTH_UNKNOWN_SERVER_ACCESS', 'MCP_OAUTH_UNKNOWN_SERVER_REFRESH'])
  })

  it('reads the RFC 8414 revocation_endpoint during discovery', async () => {
    const fetcher: McpOAuthFetch = async (url) => {
      if (url.endsWith('/.well-known/oauth-protected-resource')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            resource: 'https://api.sagegogo.com/mcp',
            authorization_servers: ['https://auth.sagegogo.com'],
          }),
        }
      }
      if (url.endsWith('/.well-known/oauth-authorization-server')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authorization_endpoint: 'https://auth.sagegogo.com/authorize',
            token_endpoint: 'https://auth.sagegogo.com/token',
            revocation_endpoint: 'https://auth.sagegogo.com/revoke',
            code_challenge_methods_supported: ['S256'],
          }),
        }
      }
      return { ok: false, status: 404, json: async () => ({}) }
    }
    const discovered = await discoverMcpOAuthMetadata('https://api.sagegogo.com/mcp', fetcher)
    expect(discovered.ok).toBe(true)
    if (!discovered.ok) return
    expect(discovered.metadata.authorizationServer).toBe('https://auth.sagegogo.com')
    expect(discovered.metadata.revocationEndpoint).toBe('https://auth.sagegogo.com/revoke')
  })

  it('renderer: parses the revoked outcome and sends the oauth-revoke action', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'revoked',
      serverName: 'amazon-seller',
      remote: 'unavailable',
      local: 'cleared',
      code: 'remote-revoke-unavailable',
    }))
    vi.stubGlobal('fetch', fetchMock)
    const outcome = await revokeDesktopMcpOAuth('amazon-seller')
    expect(outcome).toMatchObject({
      kind: 'revoked',
      serverName: 'amazon-seller',
      remote: 'unavailable',
      local: 'cleared',
      code: 'remote-revoke-unavailable',
    })
    expect(fetchMock).toHaveBeenCalledWith('/.sage/extensions/mcp', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ action: 'oauth-revoke', serverName: 'amazon-seller' }),
    }))
  })
})
