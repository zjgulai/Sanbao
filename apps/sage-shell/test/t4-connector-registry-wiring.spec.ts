import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmpdir() },
  shell: { openExternal: async () => undefined },
}))

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSessionSatellitesWiring } from '../src/main/main-session-satellites.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import type { SagePaths } from '../src/profile/paths.js'
import { makeTestAesCipher } from './support/loopback-ad-growth-twin.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

function makeRoot(): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 't4-connector-registry-')))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  return root
}

describe('T4-4: connector-registry production wiring through the extensions MCP route', () => {
  it('exports sanitized connectors, revokes secrets, and refuses SSRF discovery through the real provider path', async () => {
    const root = makeRoot()
    const cipher = makeTestAesCipher()
    const vault = createConnectorSecretVault({ sageRoot: root, cipher })
    const seedRegistry = createConnectorRegistry({ sageRoot: root, vault })
    const plaintext = ['sge', 'live', 'secret', 'token', '123456'].join('_')
    const imported = seedRegistry.upsertConnector('demo', {
      displayName: 'Demo connector',
      type: 'streamable-http',
      url: 'https://demo.example.test/mcp',
      headers: { Authorization: `Bearer ${plaintext}` },
      sage: { tier: 'L1-EMG', productSlug: 'demo', transport: 'streamable-http' },
    })
    expect(imported.ok).toBe(true)
    expect(vault.listSecretRefs().length).toBeGreaterThan(0)

    const satellites = createSessionSatellitesWiring({
      paths: { root } as SagePaths,
      host: {
        bridgeCall: async () => ({ ok: true, result: { tools: [] } }),
        readSnapshot: () => ({ kind: 'unavailable' }),
      } as never,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
      pendingInputs: {} as never,
      sessionChannel: { send: async () => ({ state: 'accepted' }) } as never,
      trustedDefaultWorkspaceRoot: () => root,
      drafts: {} as never,
      signedIn: () => true,
      scopedMatterRef: () => 'matter-1',
      commerceToolResultsByMatter: { set: () => undefined, get: () => undefined } as never,
      connectorSecretCipher: () => cipher,
    })
    const registryProvider = satellites.capabilityWiring.mcpConnectorRegistry
    expect(typeof registryProvider).toBe('function')

    const exported = await registryProvider({ action: 'connector-export' })
    expect(exported.state).toBe('connector-registry')
    if (exported.state === 'connector-registry') {
      expect(exported.operation).toBe('export')
      expect(JSON.stringify(exported.payload)).toContain('demo')
      expect(JSON.stringify(exported.payload)).not.toContain(plaintext)
      expect(JSON.stringify(exported.payload)).not.toContain('{{secret:')
    }

    const discovered = await registryProvider({ action: 'connector-discover', baseUrl: 'http://127.0.0.1:9/mcp' })
    expect(discovered).toMatchObject({ state: 'refused' })
    if (discovered.state === 'refused') expect(discovered.code.startsWith('ssrf-')).toBe(true)

    const refused = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/extensions/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'connector-discover', baseUrl: 'http://127.0.0.1:9/mcp' }),
      }),
      {
        callerBinding: { correlation: 't4-registry' },
        providers: {
          mcpWrite: async (request: unknown) => Response.json(
            await registryProvider(request as Parameters<typeof registryProvider>[0]),
          ),
        } as never,
      },
    )
    expect(refused.status).toBe(200)
    expect(await refused.json()).toMatchObject({ state: 'refused' })

    const bad = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/extensions/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'connector-revoke', id: '' }),
      }),
      {
        callerBinding: { correlation: 't4-registry' },
        providers: { mcpWrite: async () => Response.json({ state: 'unexpected' }) } as never,
      },
    )
    expect(bad.status).toBe(400)

    const revoked = await registryProvider({ action: 'connector-revoke', id: 'demo' })
    expect(revoked.state).toBe('connector-registry')
    if (revoked.state === 'connector-registry') {
      expect(revoked.operation).toBe('revoke')
      expect(revoked.payload.ok).toBe(true)
      expect(Array.isArray(revoked.payload.purgedSecretRefs)).toBe(true)
      expect((revoked.payload.purgedSecretRefs as readonly string[]).length).toBeGreaterThan(0)
    }
    const afterVault = createConnectorSecretVault({ sageRoot: root, cipher })
    expect(afterVault.listSecretRefs()).toEqual([])
    const afterRegistry = createConnectorRegistry({ sageRoot: root, vault: afterVault })
    expect(afterRegistry.getRecord('demo')).toBeUndefined()
  })
})
