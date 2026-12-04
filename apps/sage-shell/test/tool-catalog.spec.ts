import { describe, expect, it, vi } from 'vitest'

import { createToolsCatalogReader } from '../src/main/session/tool-catalog.js'

const grants = (rows: readonly unknown[] | null) => ({ list: () => rows as never })

const answer = (tools: unknown) => async () => ({ ok: true, result: { scope: 'global', tools } })

describe('A11 tool catalog reader', () => {
  it('splits mcp from shared by the name convention and joins connector grants', async () => {
    const read = createToolsCatalogReader({
      callBridge: answer([
        { name: 'mcp__files__read', description: 'Read a file', parameterNames: ['path'], requiredParameters: ['path'] },
        { name: 'bash', description: 'Run a command', parameterNames: ['command'], requiredParameters: [] },
      ]),
      grants: grants([
        { grantId: 'g1', scope: 'connector', ref: 'files', allowedOnce: false, expiresAt: null, createdAt: '2026-11-01T00:00:00Z' },
        { grantId: 'g2', scope: 'matter', ref: 'matter-1', allowedOnce: false, expiresAt: null, createdAt: '2026-11-01T00:00:00Z' },
      ]),
    })
    const status = await read()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.grantsState).toBe('read')
    expect(status.entries).toEqual([
      {
        name: 'mcp__files__read',
        description: 'Read a file',
        parameterNames: ['path'],
        requiredParameters: ['path'],
        source: 'mcp',
        connectorId: 'files',
        connectorGrants: 1,
        toolClass: 'readonly',
        connectorGrantsByClass: { readonly: 0, feedback: 0, write: 0, all: 1 },
      },
      { name: 'bash', description: 'Run a command', parameterNames: ['command'], requiredParameters: [], source: 'shared', connectorId: null, connectorGrants: null },
    ])
  })

  it('keeps an unreadable grant ledger distinct from "no grants"', async () => {
    const read = createToolsCatalogReader({
      callBridge: answer([{ name: 'mcp__files__read', description: '', parameterNames: [], requiredParameters: [] }]),
      grants: grants(null),
    })
    const status = await read()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.grantsState).toBe('unavailable')
    expect(status.entries[0]?.connectorGrants).toBeNull()
  })

  it('reports an absent ledger as unreadable rather than covering nothing', async () => {
    const read = createToolsCatalogReader({
      callBridge: answer([{ name: 'mcp__files__read', description: '', parameterNames: [], requiredParameters: [] }]),
    })
    const status = await read()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.grantsState).toBe('unavailable')
  })

  it('passes a bridge refusal code through and folds transport failures', async () => {
    const refused = createToolsCatalogReader({ callBridge: async () => ({ ok: false, code: 'bridge-provider-unavailable' }) })
    await expect(refused()).resolves.toEqual({ state: 'unavailable', source: 'tools-catalog', code: 'bridge-provider-unavailable' })
    const thrown = createToolsCatalogReader({ callBridge: async () => { throw new Error('ipc down') } })
    await expect(thrown()).resolves.toEqual({ state: 'unavailable', source: 'tools-catalog', code: 'tools-catalog-unavailable' })
  })

  it('refuses a malformed row instead of returning a partial catalog', async () => {
    const read = createToolsCatalogReader({
      callBridge: answer([
        { name: 'bash', description: '', parameterNames: [], requiredParameters: [] },
        { description: 'no name' },
      ]),
      grants: grants([]),
    })
    await expect(read()).resolves.toEqual({ state: 'unavailable', source: 'tools-catalog', code: 'tools-catalog-unreadable' })
  })

  it('does not consume grants: reading the catalog twice leaves allowedOnce grants listed', async () => {
    const list = vi.fn(() => [
      { grantId: 'g1', scope: 'connector', ref: 'files', allowedOnce: true, expiresAt: null, createdAt: '2026-11-01T00:00:00Z' },
    ])
    const read = createToolsCatalogReader({
      callBridge: answer([{ name: 'mcp__files__read', description: '', parameterNames: [], requiredParameters: [] }]),
      grants: { list },
    })
    await read()
    await read()
    expect(list).toHaveBeenCalledTimes(2)
    expect(list()).toHaveLength(1)
  })
})
