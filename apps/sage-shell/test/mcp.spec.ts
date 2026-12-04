/** T6 (dsh-mcp-client 挂载): the main MCP layer + the renderer halves.
 *
 *  Named refusals being pinned: `mcp-input-invalid` (shape re-judged against the plugin's own
 *  config contract), `mcp-name-taken` (one serverName per namespace), `mcp-not-listed` (delete
 *  only touches listed rows), `mcp-layer-unreadable` (a file we cannot parse is unavailable,
 *  never an empty list), and the mount-state fold (saved / mounted / saved-no-tools).
 */
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { createMcpStore, MCP_CLIENT_PACKAGE, type McpStoreDeps } from '../src/main/extensions/mcp.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import type { LocalPatchWriteOutcome } from '../src/main/runtime/generation-remint.js'
import { readDesktopMcpServers, writeDesktopMcp } from '../src/product/app/desktop/lifecycle-actions.js'

/** Passthrough remint port: performs the write and reports applied — the generation
 *  pairing itself is covered by generation-remint.spec.ts. */
const passthroughRemint = async (input: { readonly patchBytes: Buffer | undefined, readonly writePatch: () => boolean }): Promise<LocalPatchWriteOutcome> =>
  input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'spec-write-failed' }

function fixture(options: { readonly rows?: readonly unknown[], readonly tools?: Record<string, readonly string[]>, readonly bridgeFails?: boolean, readonly remintLocalPatch?: McpStoreDeps['remintLocalPatch'] }) {
  const root = mkdtempSync(join(tmpdir(), 'sage-mcp-'))
  const file = join(root, 'cordis.local.patch.yml')
  if (options.rows !== undefined) writeFileSync(file, JSON.stringify(options.rows))
  const callBridge = vi.fn(async (endpoint: string, _payload: readonly unknown[]) => {
    if (options.bridgeFails === true) throw new Error('down')
    if (endpoint !== 'mcp/tools') return { ok: false, code: 'bridge-endpoint-unsupported' }
    return {
      ok: true,
      result: {
        servers: Object.entries(options.tools ?? {}).map(([serverName, tools]) => ({ serverName, tools })),
      },
    }
  })
  return {
    store: createMcpStore({
      sageRoot: root,
      paths: resolveSagePaths({ home: join(tmpdir(), 'sage-spec-home'), platform: 'darwin', root }),
      callBridge,
      remintLocalPatch: options.remintLocalPatch ?? passthroughRemint,
    }),
    file,
  }
}

const STDIO = { action: 'save' as const, serverName: 'probe', transport: 'stdio' as const, command: 'node', args: ['server.mjs'] }

describe('main/mcp', () => {
  it('save writes one mcp-client row into the local patch and reports saved pending restart', async () => {
    const { store } = fixture({ tools: {} })
    const outcome = await store.save(STDIO)
    expect(outcome).toMatchObject({ state: 'saved', server: { id: 'mcp-client-probe', state: 'saved' } })
    const catalog = await store.catalog()
    expect(catalog.state).toBe('read')
    expect(catalog).toMatchObject({ servers: [{ id: 'mcp-client-probe', serverName: 'probe', transport: 'stdio', state: 'saved', tools: [] }] })
  })

  it('BR-64: a stdio save persists the sandbox-exec wrapped command/args with the shared profile', async () => {
    const { store, file } = fixture({ tools: {} })
    const cwd = mkdtempSync(join(tmpdir(), 'sage-mcp-cwd-'))
    const outcome = await store.save({ ...STDIO, cwd })
    expect(outcome.state).toBe('saved')
    const rows = JSON.parse(readFileSync(file, 'utf8')) as { insert?: { id?: string, config?: Record<string, unknown> }[] }[]
    const config = rows.flatMap((row) => row.insert ?? []).find((entry) => entry.id === 'mcp-client-probe')?.config
    expect(config?.command).toBe('/usr/bin/sandbox-exec')
    const args = config?.args as string[]
    expect(args[0]).toBe('-p')
    expect(args[1]).toContain('(version 1)(allow default)')
    expect(args[1]).toContain('(deny file-read* (subpath "')
    expect(args[1]).toContain('(deny file-write*)')
    expect(args[2]).toBe('--')
    expect(args.slice(3)).toEqual(['node', 'server.mjs'])
    // The configured cwd became the writable workspace grant.
    expect(args[1]).toContain(`(subpath "${realpathSync.native(cwd)}")`)
  })

  it('a live registry fold marks mounted servers model-visible', async () => {
    const { store } = fixture({ tools: { probe: ['mcp__probe__ping'] } })
    await store.save(STDIO)
    const catalog = await store.catalog()
    expect(catalog).toMatchObject({ servers: [{ serverName: 'probe', state: 'mounted', tools: ['mcp__probe__ping'] }] })
  })

  it('an unreadable layer is unavailable by name — never an empty list', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-mcp-'))
    writeFileSync(join(root, 'cordis.local.patch.yml'), '{not json')
    const store = createMcpStore({
      sageRoot: root,
      paths: resolveSagePaths({ home: join(tmpdir(), 'sage-spec-home'), platform: 'darwin', root }),
      callBridge: async () => ({ ok: true, result: { servers: [] } }),
      remintLocalPatch: passthroughRemint,
    })
    expect(await store.catalog()).toEqual({ state: 'unavailable', code: 'mcp-layer-unreadable' })
    expect(await store.save(STDIO)).toEqual({ state: 'unavailable', code: 'mcp-layer-unreadable' })
  })

  it('refuses an invalid shape and a taken serverName by name', async () => {
    const { store } = fixture({
      rows: [{ insert: [{ id: 'mcp-client-other', name: MCP_CLIENT_PACKAGE, config: { serverName: 'probe', transport: 'stdio', command: 'x' } }] }],
      tools: {},
    })
    expect(await store.save({ ...STDIO, command: '' })).toEqual({ state: 'refused', code: 'mcp-input-invalid' })
    expect(await store.save({ ...STDIO, serverName: 'has space' })).toEqual({ state: 'refused', code: 'mcp-input-invalid' })
    expect(await store.save(STDIO)).toEqual({ state: 'refused', code: 'mcp-name-taken' })
  })

  it('delete removes only the listed row and refuses unlisted ids', async () => {
    const { store } = fixture({
      rows: [
        { insert: [{ id: 'mcp-client-probe', name: MCP_CLIENT_PACKAGE, config: { serverName: 'probe', transport: 'stdio', command: 'x' } }] },
        { insert: [{ id: 'other-plugin', name: '@deepseek-ai/dsh-other' }] },
      ],
      tools: {},
    })
    expect(await store.remove('mcp-client-never')).toEqual({ state: 'refused', code: 'mcp-not-listed' })
    expect(await store.remove('not-mcp')).toEqual({ state: 'refused', code: 'mcp-input-invalid' })
    expect(await store.remove('mcp-client-probe')).toEqual({ state: 'deleted', id: 'mcp-client-probe' })
    const catalog = await store.catalog()
    expect(catalog).toMatchObject({ servers: [] })
  })

  it('non-mcp rows in the same file survive a save untouched', async () => {
    const { store, file } = fixture({
      rows: [{ insert: [{ id: 'keep-me', name: '@deepseek-ai/dsh-other' }] }],
      tools: {},
    })
    await store.save(STDIO)
    const written = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8')) as unknown[]
    expect(written.some((row) => JSON.stringify(row).includes('keep-me'))).toBe(true)
    expect(written.some((row) => JSON.stringify(row).includes('mcp-client-probe'))).toBe(true)
  })

  it('ADR-0518: save routes the post-write bytes through the remint port before writing', async () => {
    const seen: { patchBytes?: Buffer, wrote: boolean } = { wrote: false }
    const { store, file } = fixture({
      tools: {},
      remintLocalPatch: async (input) => {
        seen.patchBytes = input.patchBytes
        seen.wrote = input.writePatch()
        return { kind: 'applied', generation: 'remint-test' }
      },
    })
    const outcome = await store.save(STDIO)
    expect(outcome.state).toBe('saved')
    expect(seen.wrote).toBe(true)
    expect(seen.patchBytes?.toString('utf8')).toBe(readFileSync(file, 'utf8'))
    expect(JSON.parse(seen.patchBytes!.toString('utf8'))).toEqual(JSON.parse(readFileSync(file, 'utf8')))
  })

  it('ADR-0518: a remint refusal leaves the patch file untouched and reports refused', async () => {
    const { store, file } = fixture({
      rows: [{ insert: [{ id: 'keep-me', name: '@deepseek-ai/dsh-other' }] }],
      tools: {},
      remintLocalPatch: async () => ({ kind: 'refused', code: 'remint-stage-failed' }),
    })
    const before = readFileSync(file, 'utf8')
    expect(await store.save(STDIO)).toEqual({ state: 'refused', code: 'remint-stage-failed' })
    expect(readFileSync(file, 'utf8')).toBe(before)
  })

  it('ADR-0518: an identical save is a no-op — the remint port is not consulted', async () => {
    const remintLocalPatch = vi.fn(passthroughRemint)
    const { store } = fixture({ tools: {}, remintLocalPatch })
    await store.save(STDIO)
    expect(remintLocalPatch).toHaveBeenCalledTimes(1)
    await store.save(STDIO)
    expect(remintLocalPatch).toHaveBeenCalledTimes(1)
  })

  it('ADR-0518: removing the last server deletes the patch file — never writes []', async () => {
    const { store, file } = fixture({
      rows: [{ insert: [{ id: 'mcp-client-probe', name: MCP_CLIENT_PACKAGE, config: { serverName: 'probe', transport: 'stdio', command: 'x' } }] }],
      tools: {},
    })
    expect(await store.remove('mcp-client-probe')).toEqual({ state: 'deleted', id: 'mcp-client-probe' })
    expect(existsSync(file)).toBe(false)
  })

  it('ADR-0518: removing one of several servers still routes through the remint port', async () => {
    const remintLocalPatch = vi.fn(passthroughRemint)
    const { store, file } = fixture({
      rows: [
        { insert: [{ id: 'mcp-client-probe', name: MCP_CLIENT_PACKAGE, config: { serverName: 'probe', transport: 'stdio', command: 'x' } }] },
        { insert: [{ id: 'mcp-client-other', name: MCP_CLIENT_PACKAGE, config: { serverName: 'other', transport: 'stdio', command: 'y' } }] },
      ],
      tools: {},
      remintLocalPatch,
    })
    expect(await store.remove('mcp-client-probe')).toEqual({ state: 'deleted', id: 'mcp-client-probe' })
    expect(remintLocalPatch).toHaveBeenCalledTimes(1)
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('mcp-client-other')
  })
})

describe('desktop mcp halves', () => {
  it('readDesktopMcpServers folds the closed wire shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      state: 'read',
      mountNote: 'note',
      servers: [{ id: 'mcp-client-probe', serverName: 'probe', transport: 'stdio', state: 'mounted', tools: ['mcp__probe__ping'] }],
    }), { status: 200 })))
    expect(await readDesktopMcpServers()).toMatchObject({ state: 'read', servers: [{ serverName: 'probe', state: 'mounted' }] })

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'mcp-store-unavailable' }), { status: 200 })))
    expect(await readDesktopMcpServers()).toEqual({ state: 'unavailable', code: 'mcp-store-unavailable' })
    vi.unstubAllGlobals()
  })

  it('writeDesktopMcp maps saved/refused/unavailable honestly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      state: 'saved',
      server: { id: 'mcp-client-probe', serverName: 'probe', transport: 'stdio', state: 'saved', tools: [] },
    }), { status: 200 })))
    expect(await writeDesktopMcp({ action: 'save', serverName: 'probe', transport: 'stdio', command: 'node' }))
      .toMatchObject({ kind: 'saved', server: { serverName: 'probe' } })

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'refused', code: 'mcp-name-taken' }), { status: 200 })))
    expect(await writeDesktopMcp({ action: 'save', serverName: 'probe', transport: 'stdio', command: 'node' }))
      .toEqual({ kind: 'refused', code: 'mcp-name-taken' })

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect(await writeDesktopMcp({ action: 'delete', id: 'mcp-client-probe' }))
      .toEqual({ kind: 'unavailable', code: 'mcp-store-unavailable' })
    vi.unstubAllGlobals()
  })
})
