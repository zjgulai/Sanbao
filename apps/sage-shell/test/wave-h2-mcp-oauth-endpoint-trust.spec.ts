import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import {
  createMcpOAuthCoordinator,
  discoverMcpOAuthMetadata,
  refreshMcpOAuthToken,
  type McpOAuthFetch,
} from '../src/main/extensions/mcp-oauth.js'
import { writeAtomicBytes0600 } from '../src/persistence/atomic-json-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'

const roots: string[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-mcp-oauth-trust-'))
  roots.push(root)
  return root
}

function sealerFor(root: string) {
  return createDeviceSealer({
    keyFile: join(root, 'extensions', '.device-key'),
    directory: join(root, 'extensions'),
    randomKey: () => Buffer.alloc(32, 9),
  })
}

function seedVault(root: string, servers: Record<string, unknown>): void {
  const file = join(root, DATA_FILES.extensionsMcpOAuth)
  writeAtomicBytes0600(file, sealerFor(root).seal({ schemaVersion: 'sage.mcp.oauth.v1', servers }))
}

function metadataFetcher(input: {
  readonly resource?: string
  readonly authorizationServers?: readonly string[]
  readonly authorizationEndpoint?: string
  readonly tokenEndpoint?: string
  readonly revocationEndpoint?: string
  readonly registrationEndpoint?: string
}): { readonly fetcher: McpOAuthFetch; readonly calls: string[] } {
  const calls: string[] = []
  const fetcher: McpOAuthFetch = async (url) => {
    calls.push(url)
    if (url.endsWith('/.well-known/oauth-protected-resource/mcp') || url.endsWith('/.well-known/oauth-protected-resource')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ...(input.resource === undefined ? {} : { resource: input.resource }),
          authorization_servers: input.authorizationServers ?? ['https://auth.sagegogo.com'],
        }),
      }
    }
    if (url.includes('/.well-known/oauth-authorization-server') || url.endsWith('/.well-known/openid-configuration')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          authorization_endpoint: input.authorizationEndpoint ?? 'https://auth.sagegogo.com/authorize',
          token_endpoint: input.tokenEndpoint ?? 'https://auth.sagegogo.com/token',
          ...(input.revocationEndpoint === undefined ? {} : { revocation_endpoint: input.revocationEndpoint }),
          ...(input.registrationEndpoint === undefined ? {} : { registration_endpoint: input.registrationEndpoint }),
          code_challenge_methods_supported: ['S256'],
        }),
      }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }
  return { fetcher, calls }
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('Wave H2 MCP OAuth endpoint trust (SANBAO-41)', () => {
  it('allows same-origin authorization endpoints for a custom MCP server', async () => {
    const { fetcher } = metadataFetcher({
      resource: 'https://api.example/mcp',
      authorizationServers: ['https://api.example'],
      authorizationEndpoint: 'https://api.example/authorize',
      tokenEndpoint: 'https://api.example/token',
      revocationEndpoint: 'https://api.example/revoke',
    })
    const discovered = await discoverMcpOAuthMetadata('https://api.example/mcp', fetcher)
    expect(discovered.ok).toBe(true)
    if (!discovered.ok) return
    expect(discovered.metadata.authorizationEndpoint).toBe('https://api.example/authorize')
    expect(discovered.metadata.tokenEndpoint).toBe('https://api.example/token')
    expect(discovered.metadata.revocationEndpoint).toBe('https://api.example/revoke')
  })

  it('allows trusted official sagegogo/luteos domains across subdomains', async () => {
    const { fetcher } = metadataFetcher({
      resource: 'https://ad.sagegogo.com/mcp/',
      authorizationServers: ['https://auth.luteos.com'],
      authorizationEndpoint: 'https://auth.luteos.com/authorize',
      tokenEndpoint: 'https://auth.luteos.com/token',
    })
    const discovered = await discoverMcpOAuthMetadata('https://ad.sagegogo.com/mcp/', fetcher)
    expect(discovered.ok).toBe(true)
  })

  it('rejects arbitrary third-party authorization servers and never calls them', async () => {
    const { fetcher, calls } = metadataFetcher({
      resource: 'https://api.example/mcp',
      authorizationServers: ['https://evil.example'],
      authorizationEndpoint: 'https://evil.example/authorize',
      tokenEndpoint: 'https://evil.example/token',
    })
    const discovered = await discoverMcpOAuthMetadata('https://api.example/mcp', fetcher)
    expect(discovered).toEqual({ ok: false, code: 'mcp-oauth-as-missing' })
    expect(calls.some((url) => url.includes('evil.example'))).toBe(false)
  })

  it('rejects cross-origin third-party token/authorization endpoints even when the AS host is official', async () => {
    const { fetcher } = metadataFetcher({
      resource: 'https://api.sagegogo.com/mcp',
      authorizationServers: ['https://auth.sagegogo.com'],
      authorizationEndpoint: 'https://auth.sagegogo.com/authorize',
      tokenEndpoint: 'https://evil.example/token',
    })
    const discovered = await discoverMcpOAuthMetadata('https://api.sagegogo.com/mcp', fetcher)
    expect(discovered).toEqual({ ok: false, code: 'mcp-oauth-as-metadata-invalid' })
  })

  it('rejects private, link-local, metadata and loopback targets for public discovery', async () => {
    const { fetcher, calls } = metadataFetcher({})
    for (const target of [
      'https://10.0.0.1/mcp',
      'https://192.168.1.10/mcp',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/mcp',
      'http://api.example/mcp',
    ]) {
      const discovered = await discoverMcpOAuthMetadata(target, fetcher)
      expect(discovered, target).toEqual({ ok: false, code: 'mcp-oauth-url-invalid' })
    }
    expect(calls).toHaveLength(0)
  })

  it('rejects private or lookalike official-host endpoints inside metadata', async () => {
    for (const badHost of [
      'https://10.0.0.2/authorize',
      'https://169.254.169.254/authorize',
      'https://sagegogo.com.evil.example/authorize',
      'https://evil-sagegogo.com/authorize',
    ]) {
      const { fetcher } = metadataFetcher({
        resource: 'https://api.example/mcp',
        authorizationServers: ['https://api.example'],
        authorizationEndpoint: badHost,
        tokenEndpoint: 'https://api.example/token',
      })
      const discovered = await discoverMcpOAuthMetadata('https://api.example/mcp', fetcher)
      expect(discovered, badHost).toEqual({ ok: false, code: 'mcp-oauth-as-metadata-invalid' })
    }
  })

  it('refresh refuses a stored third-party token endpoint without sending credentials', async () => {
    const root = tempRoot()
    seedVault(root, {
      'custom-mcp': {
        clientId: 'client-1',
        tokenEndpoint: 'https://evil.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
      },
    })
    const calls: string[] = []
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      fetcher: async (url) => {
        calls.push(url)
        return { ok: true, status: 200, json: async () => ({ access_token: 'access' }) }
      },
    })
    const outcome = await coordinator.refresh({ serverName: 'custom-mcp', url: 'https://api.example/mcp' })
    expect(outcome).toEqual({ state: 'refused', code: 'mcp-oauth-url-invalid' })
    expect(calls).toHaveLength(0)
  })

  it('exported refreshMcpOAuthToken rejects third-party token endpoints and accepts same-origin ones', async () => {
    const calls: string[] = []
    const fetcher: McpOAuthFetch = async (url) => {
      calls.push(url)
      return { ok: true, status: 200, json: async () => ({ access_token: 'token-ok' }) }
    }
    const refused = await refreshMcpOAuthToken({
      tokenEndpoint: 'https://evil.example/token',
      clientId: 'client-1',
      refreshToken: 'refresh-1',
      resource: 'https://api.example/mcp',
      fetcher,
    })
    expect(refused).toEqual({ ok: false, code: 'mcp-oauth-url-invalid' })
    expect(calls).toHaveLength(0)

    const accepted = await refreshMcpOAuthToken({
      tokenEndpoint: 'https://api.example/token',
      clientId: 'client-1',
      refreshToken: 'refresh-1',
      resource: 'https://api.example/mcp',
      fetcher,
    })
    expect(accepted).toMatchObject({ ok: true, token: { accessToken: 'token-ok' } })
    expect(calls).toEqual(['https://api.example/token'])
  })

  it('revoke stays local-first but skips untrusted third-party revocation endpoints', async () => {
    const root = tempRoot()
    seedVault(root, {
      'custom-mcp': {
        clientId: 'client-1',
        tokenEndpoint: 'https://api.example/token',
        resource: 'https://api.example/mcp',
        refreshToken: 'refresh-1',
        revocationEndpoint: 'https://evil.example/revoke',
      },
    })
    const calls: string[] = []
    const coordinator = createMcpOAuthCoordinator({
      sageRoot: root,
      openExternal: async () => {},
      setCredential: async () => true,
      unsetCredential: async () => true,
      fetcher: async (url) => {
        calls.push(url)
        return { ok: true, status: 200, json: async () => ({}) }
      },
    })
    const outcome = await coordinator.revoke({ serverName: 'custom-mcp' })
    expect(outcome).toEqual({ state: 'revoked', remote: 'unavailable', local: 'cleared', code: 'remote-revoke-unavailable' })
    expect(calls).toHaveLength(0)
  })
})
