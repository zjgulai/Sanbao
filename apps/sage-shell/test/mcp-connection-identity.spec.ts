import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  ensureMcpConnectionIdentities,
  MCP_METADATA_SCHEMA,
  mcpMetadataPath,
  readMcpMetadata,
  setMcpMetadataAuthState,
  upsertMcpMetadata,
  type McpConnectorMetadataEntry,
} from '../src/main/extensions/mcp-metadata-store.js'

const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-conn-identity-'))
  mkdirSync(join(root, 'extensions'), { recursive: true })
  roots.push(root)
  return root
}

function httpEntry(input: Partial<McpConnectorMetadataEntry> & { readonly serverName: string }): McpConnectorMetadataEntry {
  return {
    displayName: input.serverName,
    transport: 'streamable-http',
    http: { url: `https://${input.serverName}.example/mcp`, headers: {} },
    credentialRefs: [],
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...input,
  }
}

describe('T-W2-02: (connectorType, accountId) stable connection identity', () => {
  it('lazily migrates a legacy serverName-only record once and keeps the same UUID', () => {
    const root = tempRoot()
    writeFileSync(mcpMetadataPath(root), JSON.stringify({
      schemaVersion: MCP_METADATA_SCHEMA,
      updatedAt: '2026-12-11T00:00:00.000Z',
      entries: [{
        ...httpEntry({ serverName: 'amazon-seller' }),
        credentialRefs: ['MCP_OAUTH_AMAZON_SELLER_ACCESS'],
      }],
    }), 'utf8')

    const first = ensureMcpConnectionIdentities(root, {
      generateId: () => '11111111-1111-4111-8111-111111111111',
      now: () => '2026-12-12T00:00:00.000Z',
    })
    expect(first.state).toBe('read')
    if (first.state !== 'read') return
    expect(first.entries[0]).toMatchObject({
      connectionId: '11111111-1111-4111-8111-111111111111',
      connectorType: 'mcp-server',
      accountId: 'amazon-seller',
      authState: 'authorized',
    })

    // A second read with a different generator must not mint a new identity.
    const second = ensureMcpConnectionIdentities(root, {
      generateId: () => '22222222-2222-4222-8222-222222222222',
    })
    expect(second.state).toBe('read')
    if (second.state !== 'read') return
    expect(second.entries[0]?.connectionId).toBe('11111111-1111-4111-8111-111111111111')
  })

  it('keeps two stores of the same connector type separate', () => {
    const root = tempRoot()
    const a: McpConnectorMetadataEntry = httpEntry({
      serverName: 'amazon-seller-a',
      connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      connectorType: 'amazon-seller',
      accountId: 'store-a',
      authState: 'authorized',
    })
    const b: McpConnectorMetadataEntry = httpEntry({
      serverName: 'amazon-seller-b',
      connectionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      connectorType: 'amazon-seller',
      accountId: 'store-b',
      authState: 'unauthorized',
    })
    expect(upsertMcpMetadata(root, a).state).toBe('saved')
    expect(upsertMcpMetadata(root, b).state).toBe('saved')

    const read = readMcpMetadata(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.entries).toHaveLength(2)
    expect(read.entries.map((entry) => entry.connectionId)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ])
    expect(read.entries.map((entry) => entry.accountId)).toEqual(['store-a', 'store-b'])
  })

  it('persists the authorization axis without rewriting the config updatedAt', () => {
    const root = tempRoot()
    const entry = httpEntry({
      serverName: 'amazon-seller-a',
      connectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      connectorType: 'amazon-seller',
      accountId: 'store-a',
      authState: 'authorized',
    })
    upsertMcpMetadata(root, entry)

    const outcome = setMcpMetadataAuthState(root, 'amazon-seller-a', 'revoked')
    expect(outcome.state).toBe('saved')
    if (outcome.state !== 'saved') return
    expect(outcome.entry.authState).toBe('revoked')
    expect(outcome.entry.updatedAt).toBe(entry.updatedAt)
    const persisted = JSON.parse(readFileSync(mcpMetadataPath(root), 'utf8')) as {
      entries: Array<{ authState: string; updatedAt: string }>
    }
    expect(persisted.entries[0]).toMatchObject({ authState: 'revoked', updatedAt: entry.updatedAt })
  })

  it('refuses a corrupted legacy file instead of fabricating identities', () => {
    const root = tempRoot()
    writeFileSync(mcpMetadataPath(root), JSON.stringify({ schemaVersion: MCP_METADATA_SCHEMA, entries: [{ serverName: 'x' }] }), 'utf8')
    expect(ensureMcpConnectionIdentities(root)).toEqual({ state: 'unavailable', reason: 'mcp-metadata-store-unavailable' })
  })
})
