import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BRIDGE_ENDPOINTS, MCP_CREDENTIAL_NAME } from '../src/protocol.js'
import { resolveBridgeCall } from '../src/host/bridge-endpoints.js'
import { createMcpStore } from '../src/main/extensions/mcp.js'
import { mcpMetadataPath } from '../src/main/extensions/mcp-metadata-store.js'
import { validateSeatbeltExtraRoot } from '../src/profile/sage-seatbelt.js'
import { LOCAL_PATCH_FILE, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
function makeRealTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

const seedProfileDir = join(import.meta.dirname, '..', 'seed')

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('MKB-05: Host MCP_* credentials & mcp/probe bridge', () => {
  it('allows write-only describe/set/unset for MCP_* while strictly blocking credentials/resolve', async () => {
    const vault = new Map<string, string>()
    const resolveMock = vi.fn(async (ref: unknown) => {
      const val = vault.get(String(ref))
      return val === undefined ? undefined : { value: val, source: 'file' }
    })
    const ctx = {
      get: (name: string) => {
        if (name !== 'credentials') return undefined
        return {
          describe: async (ref: unknown) => ({
            configured: vault.has(String(ref)),
            source: vault.has(String(ref)) ? 'file' : null,
            writable: true,
          }),
          set: async (ref: unknown, value: string) => {
            vault.set(String(ref), value)
          },
          unset: async (ref: unknown) => {
            vault.delete(String(ref))
          },
          resolve: resolveMock,
        }
      },
    }

    expect(BRIDGE_ENDPOINTS['mcp/probe']).toBe('read')
    expect(MCP_CREDENTIAL_NAME.test('MCP_KB_NATIVO_AUTH')).toBe(true)

    const setRes = await resolveBridgeCall(ctx, 'credentials/set', [{
      name: 'MCP_KB_NATIVO_AUTH',
      value: 'Bearer sk-nativo-test-secret-0001',
    }])
    expect(setRes).toEqual({ ok: true, result: { saved: true } })
    expect(JSON.stringify(setRes)).not.toContain('sk-nativo-test-secret-0001')

    const descRes = await resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'MCP_KB_NATIVO_AUTH' }])
    expect(descRes).toEqual({ ok: true, result: { configured: true, source: 'file', writable: true } })
    expect(JSON.stringify(descRes)).not.toContain('sk-nativo-test-secret-0001')

    const resolveRefused = await resolveBridgeCall(ctx, 'credentials/resolve', [{ name: 'MCP_KB_NATIVO_AUTH' }])
    expect(resolveRefused).toEqual({ ok: false, code: 'bridge-credential-name-refused' })
    expect(resolveMock).not.toHaveBeenCalled()

    for (const badName of ['ARBITRARY_SECRET', 'OPENAI_API_KEY', 'mcp_lowercase', 'MCP_X']) {
      expect(await resolveBridgeCall(ctx, 'credentials/describe', [{ name: badName }]))
        .toEqual({ ok: false, code: 'bridge-credential-name-refused' })
    }

    expect(await resolveBridgeCall(ctx, 'credentials/unset', [{ name: 'MCP_KB_NATIVO_AUTH' }]))
      .toEqual({ ok: true, result: { removed: true } })
    expect(await resolveBridgeCall(ctx, 'credentials/describe', [{ name: 'MCP_KB_NATIVO_AUTH' }]))
      .toEqual({ ok: true, result: { configured: false, source: null, writable: true } })
  })

  it('probes a mock HTTP MCP server with ephemeralCredentials and redacts secrets in error text', async () => {
    let sawAuth = ''
    let failStage: 'none' | 'init' | 'list' = 'none'
    const server = createServer((req, res) => {
      sawAuth = String(req.headers.authorization ?? '')
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        const rpc = raw === '' ? null : JSON.parse(raw) as { id?: number; method?: string }
        if (rpc === null || rpc.method === 'notifications/initialized') {
          res.writeHead(202)
          res.end()
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        if (rpc.method === 'initialize') {
          if (failStage === 'init') {
            res.end(JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              error: { code: -32001, message: `rejected auth ${sawAuth}` },
            }))
            return
          }
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'mock-kb-nativo', version: '1.0.0' },
            },
          }))
          return
        }
        if (rpc.method === 'tools/list') {
          if (failStage === 'list') {
            res.end(JSON.stringify({
              jsonrpc: '2.0',
              id: rpc.id,
              error: { code: -32603, message: `list failed for auth=${sawAuth}` },
            }))
            return
          }
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              tools: [
                { name: 'kb_search', description: 'search', inputSchema: { type: 'object' } },
                { name: 'kb_read', description: 'read', inputSchema: { type: 'object' } },
              ],
            },
          }))
          return
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: {} }))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo

    try {
      const secret = 'Bearer sk-nativo-probe-secret-9876'
      const hostCtx = { get: () => undefined }
      const okOutcome = await resolveBridgeCall(hostCtx, 'mcp/probe', [{
        config: {
          transport: 'streamable-http',
          serverName: 'kb_nativo',
          url: `http://127.0.0.1:${String(port)}/mcp`,
          headers: { Authorization: '${credential:MCP_KB_NATIVO_AUTH}' },
          expandTemplates: true,
        },
        ephemeralCredentials: { MCP_KB_NATIVO_AUTH: secret },
        timeoutMs: 5_000,
      }], { profileDir: seedProfileDir })

      expect(sawAuth).toBe(secret)
      expect(okOutcome).toMatchObject({
        ok: true,
        result: {
          ok: true,
          serverInfo: { name: 'mock-kb-nativo', version: '1.0.0' },
          toolNames: ['kb_search', 'kb_read'],
          truncated: false,
        },
      })

      failStage = 'list'
      const listFailOutcome = await resolveBridgeCall(hostCtx, 'mcp/probe', [{
        config: {
          transport: 'streamable-http',
          serverName: 'kb_nativo',
          url: `http://127.0.0.1:${String(port)}/mcp`,
          headers: { Authorization: '${credential:MCP_KB_NATIVO_AUTH}' },
          expandTemplates: true,
        },
        ephemeralCredentials: { MCP_KB_NATIVO_AUTH: secret },
        timeoutMs: 5_000,
      }], { profileDir: seedProfileDir })

      expect(listFailOutcome.ok).toBe(true)
      const listFailResult = (listFailOutcome as { ok: true; result: { ok: boolean; stage?: string; message?: string } }).result
      expect(listFailResult.ok).toBe(false)
      expect(listFailResult.stage).toBe('list')
      expect(listFailResult.message).toContain('[redacted]')
      expect(JSON.stringify(listFailOutcome)).not.toContain('sk-nativo-probe-secret-9876')

      failStage = 'init'
      const connectFailOutcome = await resolveBridgeCall(hostCtx, 'mcp/probe', [{
        config: {
          transport: 'streamable-http',
          serverName: 'kb_nativo',
          url: `http://127.0.0.1:${String(port)}/mcp`,
          headers: { Authorization: '${credential:MCP_KB_NATIVO_AUTH}' },
          expandTemplates: true,
        },
        ephemeralCredentials: { MCP_KB_NATIVO_AUTH: secret },
        timeoutMs: 5_000,
      }], { profileDir: seedProfileDir })

      expect(connectFailOutcome.ok).toBe(true)
      const connectFailResult = (connectFailOutcome as { ok: true; result: { ok: boolean; stage?: string; message?: string } }).result
      expect(connectFailResult.ok).toBe(false)
      expect(connectFailResult.stage).toBe('connect')
      expect(connectFailResult.message).toContain('[redacted]')
      expect(JSON.stringify(connectFailOutcome)).not.toContain('sk-nativo-probe-secret-9876')

      expect(await resolveBridgeCall(hostCtx, 'mcp/probe', [{
        config: { transport: 'streamable-http', serverName: 'kb_nativo', url: 'http://127.0.0.1:1/mcp', headers: {} },
        ephemeralCredentials: { BAD_KEY: 'value-123456' },
      }])).toEqual({ ok: false, code: 'bridge-payload-invalid' })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})

describe('MKB-05: Seatbelt extra roots & unwrapped metadata decoupling', () => {
  it('allows staging additionalWritableRoots, denies protected roots/symlinks, and persists unwrapped metadata', async () => {
    const base = makeRealTempDir('sage-mkb05-stdio-')
    const homeDir = join(base, 'home')
    const sageRoot = join(base, 'sage-root')
    const projectSrc = join(base, 'ad-project', 'src')
    const stagingDir = join(base, 'ad-project', 'staging')
    const linkAlias = join(base, 'staging-link')
    mkdirSync(homeDir, { recursive: true })
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(projectSrc, { recursive: true })
    mkdirSync(stagingDir, { recursive: true })
    symlinkSync(stagingDir, linkAlias, 'dir')

    expect(validateSeatbeltExtraRoot(stagingDir, { sageRoot, homeDir })).toEqual({ ok: true, physical: stagingDir })
    expect(validateSeatbeltExtraRoot(sageRoot, { sageRoot, homeDir })).toMatchObject({ ok: false, code: 'mcp-writable-root-forbidden' })
    expect(validateSeatbeltExtraRoot('/', { sageRoot, homeDir })).toMatchObject({ ok: false, code: 'mcp-writable-root-forbidden' })
    expect(validateSeatbeltExtraRoot(homeDir, { sageRoot, homeDir })).toMatchObject({ ok: false, code: 'mcp-writable-root-forbidden' })
    expect(validateSeatbeltExtraRoot('/System', { sageRoot, homeDir })).toMatchObject({ ok: false, code: 'mcp-writable-root-forbidden' })
    expect(validateSeatbeltExtraRoot(linkAlias, { sageRoot, homeDir })).toMatchObject({ ok: false, code: 'mcp-writable-root-symlink' })

    const bridgeCalls: Array<{ endpoint: string; payload: readonly unknown[] }> = []
    const remintMock = vi.fn(async (input: { readonly writePatch: () => boolean }) => {
      return input.writePatch() ? { kind: 'applied' as const, generation: null } : { kind: 'refused' as const, code: 'write-fail' }
    })
    const store = createMcpStore({
      sageRoot,
      homeDir,
      paths: resolveSagePaths({ home: homeDir, platform: 'darwin', root: sageRoot }),
      callBridge: async (endpoint, payload) => {
        bridgeCalls.push({ endpoint, payload })
        if (endpoint === 'mcp/tools') return { ok: true, result: { servers: [] } }
        return { ok: false, code: 'bridge-endpoint-unsupported' }
      },
      remintLocalPatch: remintMock,
    })

    // Forbidden extra root must fail before writing patch or metadata
    expect(await store.save({
      serverName: 'kb_agent_qa',
      displayName: '广告投放知识库',
      transport: 'stdio',
      command: '/usr/bin/python3',
      args: ['-m', 'kb_ops.mcp'],
      cwd: projectSrc,
      additionalWritableRoots: [sageRoot],
    })).toEqual({ state: 'refused', code: 'mcp-writable-root-forbidden' })
    expect(existsSync(join(sageRoot, LOCAL_PATCH_FILE))).toBe(false)
    expect(existsSync(mcpMetadataPath(sageRoot))).toBe(false)

    // Probe must not touch patch file, remint, or metadata file
    const probeOutcome = await store.probe({
      serverName: 'kb_agent_qa',
      transport: 'stdio',
      command: '/usr/bin/python3',
      args: ['-m', 'kb_ops.mcp'],
      cwd: projectSrc,
      additionalWritableRoots: [stagingDir],
    })
    expect(probeOutcome).toEqual({ state: 'unavailable', code: 'bridge-endpoint-unsupported' })
    expect(bridgeCalls.some((c) => c.endpoint === 'mcp/probe')).toBe(true)
    expect(remintMock).not.toHaveBeenCalled()
    expect(existsSync(join(sageRoot, LOCAL_PATCH_FILE))).toBe(false)
    expect(existsSync(mcpMetadataPath(sageRoot))).toBe(false)

    // Valid stdio save wraps patch with cwd + staging and keeps unwrapped config in metadata
    const saved = await store.save({
      serverName: 'kb_agent_qa',
      displayName: '广告投放知识库',
      transport: 'stdio',
      command: '/usr/bin/python3',
      args: ['-m', 'kb_ops.mcp'],
      cwd: projectSrc,
      env: { WORKSPACE_LABEL: 'fixture-workspace' },
      additionalWritableRoots: [stagingDir],
      allowFeedbackWithReadonly: false,
    })
    expect(saved.state).toBe('saved')
    const patchRows = JSON.parse(readFileSync(join(sageRoot, LOCAL_PATCH_FILE), 'utf8')) as Array<{
      insert?: Array<{ config?: { command?: string; args?: string[] } }>
    }>
    const wrappedCfg = patchRows[0]?.insert?.[0]?.config
    expect(wrappedCfg?.command).toBe('/usr/bin/sandbox-exec')
    const sbplProfile = wrappedCfg?.args?.[1] ?? ''
    expect(sbplProfile).toContain(`(subpath "${projectSrc}")`)
    expect(sbplProfile).toContain(`(subpath "${stagingDir}")`)
    expect(sbplProfile).toContain(`(deny file-read* (subpath "${sageRoot}"))`)

    const metaRaw = JSON.parse(readFileSync(mcpMetadataPath(sageRoot), 'utf8')) as {
      entries: Array<{ serverName: string; displayName: string; stdio: { command: string; cwd: string; additionalWritableRoots: string[] } }>
    }
    expect(metaRaw.entries[0]).toMatchObject({
      serverName: 'kb_agent_qa',
      displayName: '广告投放知识库',
      stdio: {
        command: '/usr/bin/python3',
        cwd: projectSrc,
        additionalWritableRoots: [stagingDir],
      },
    })
    expect(statSync(mcpMetadataPath(sageRoot)).mode & 0o777).toBe(0o600)

    const catalog = await store.catalog()
    expect(catalog.state).toBe('read')
    if (catalog.state !== 'read') return
    expect(catalog.servers[0]).toMatchObject({
      serverName: 'kb_agent_qa',
      displayName: '广告投放知识库',
      editableConfig: {
        transport: 'stdio',
        command: '/usr/bin/python3',
        args: ['-m', 'kb_ops.mcp'],
        cwd: projectSrc,
        envKeys: ['WORKSPACE_LABEL'],
        additionalWritableRoots: [stagingDir],
      },
    })
  })

  it('writes HTTP secrets via credentials/set, replaces with ${credential:MCP_*}, sets expandTemplates, and keeps disk zero-plaintext', async () => {
    const base = makeRealTempDir('sage-mkb05-http-')
    const homeDir = join(base, 'home')
    const sageRoot = join(base, 'sage-root')
    mkdirSync(homeDir, { recursive: true })
    mkdirSync(sageRoot, { recursive: true })

    const writtenCreds: Array<{ name: string; value: string }> = []
    const unsetCreds: string[] = []
    const store = createMcpStore({
      sageRoot,
      homeDir,
      paths: resolveSagePaths({ home: homeDir, platform: 'darwin', root: sageRoot }),
      callBridge: async (endpoint, payload) => {
        if (endpoint === 'mcp/tools') return { ok: true, result: { servers: [] } }
        if (endpoint === 'credentials/set') {
          writtenCreds.push(payload[0] as { name: string; value: string })
          return { ok: true, result: { saved: true } }
        }
        if (endpoint === 'credentials/unset') {
          unsetCreds.push((payload[0] as { name: string }).name)
          return { ok: true, result: { removed: true } }
        }
        return { ok: false, code: 'bridge-endpoint-unsupported' }
      },
      remintLocalPatch: async (input) => (input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'write-fail' }),
    })

    const secretToken = 'Bearer sk-nativo-save-secret-1111'
    const outcome = await store.save({
      serverName: 'kb-nativo',
      displayName: 'NativeAgent知识库',
      transport: 'streamable-http',
      url: 'https://agent.sagegogo.com/kb/mcp/',
      headers: {
        Authorization: secretToken,
        'X-Client': 'sage-desktop',
      },
      allowFeedbackWithReadonly: false,
    })

    expect(outcome).toMatchObject({
      state: 'saved',
      restartRequired: true,
      server: {
        serverName: 'kb-nativo',
        displayName: 'NativeAgent知识库',
        expandTemplates: true,
        credentialRefs: ['MCP_KB_NATIVO_AUTH'],
        editableConfig: {
          transport: 'streamable-http',
          url: 'https://agent.sagegogo.com/kb/mcp/',
          headerEntries: [
            { name: 'Authorization', credentialRef: 'MCP_KB_NATIVO_AUTH', configured: true },
            { name: 'X-Client', value: 'sage-desktop' },
          ],
        },
      },
    })
    expect(writtenCreds).toEqual([{ name: 'MCP_KB_NATIVO_AUTH', value: secretToken }])

    const patchText = readFileSync(join(sageRoot, LOCAL_PATCH_FILE), 'utf8')
    const metaText = readFileSync(mcpMetadataPath(sageRoot), 'utf8')
    expect(patchText).toContain('${credential:MCP_KB_NATIVO_AUTH}')
    expect(patchText).toContain('"expandTemplates": true')
    expect(patchText).not.toContain('sk-nativo-save-secret-1111')
    expect(metaText).not.toContain('sk-nativo-save-secret-1111')

    expect(await store.remove('mcp-client-kb-nativo', { clearCredentials: true })).toEqual({
      state: 'deleted',
      id: 'mcp-client-kb-nativo',
    })
    expect(unsetCreds).toEqual(['MCP_KB_NATIVO_AUTH'])
  })

  it('T-W2-02: two stores of one connector type keep distinct stable identities', async () => {
    const base = makeRealTempDir('sage-mkb05-multistore-')
    const homeDir = join(base, 'home')
    const sageRoot = join(base, 'sage-root')
    mkdirSync(homeDir, { recursive: true })
    mkdirSync(sageRoot, { recursive: true })
    const store = createMcpStore({
      sageRoot,
      homeDir,
      paths: resolveSagePaths({ home: homeDir, platform: 'darwin', root: sageRoot }),
      callBridge: async (endpoint) => {
        if (endpoint === 'mcp/tools') return { ok: true, result: { servers: [] } }
        return { ok: false, code: 'bridge-endpoint-unsupported' }
      },
      remintLocalPatch: async (input) => input.writePatch()
        ? { kind: 'applied' as const, generation: null }
        : { kind: 'refused' as const, code: 'write-fail' },
    })

    const save = (suffix: string, accountId: string) => store.save({
      serverName: `amazon-seller-${suffix}`,
      displayName: `Amazon 店铺 ${suffix.toUpperCase()}`,
      transport: 'streamable-http',
      url: `https://${suffix}.example/mcp`,
      connectorType: 'amazon-seller',
      accountId,
      permissionTier: 'read_only',
    })
    const a = await save('a', 'store-a')
    const b = await save('b', 'store-b')
    expect(a.state).toBe('saved')
    expect(b.state).toBe('saved')
    if (a.state !== 'saved' || b.state !== 'saved') return
    expect(a.server.connectionId).not.toBe(b.server.connectionId)
    expect(a.server.connectorType).toBe('amazon-seller')
    expect(a.server.accountId).toBe('store-a')
    expect(b.server.accountId).toBe('store-b')

    const catalog = await store.catalog()
    expect(catalog.state).toBe('read')
    if (catalog.state !== 'read') return
    expect(catalog.servers).toHaveLength(2)
    expect(new Set(catalog.servers.map((server) => server.connectionId)).size).toBe(2)
    expect(catalog.servers.map((server) => server.accountId).sort()).toEqual(['store-a', 'store-b'])

    // A later display-name edit keeps the same connection identity.
    const renamed = await store.save({
      serverName: 'amazon-seller-a',
      displayName: 'Amazon 店铺 A（改名）',
      transport: 'streamable-http',
      url: 'https://a.example/mcp',
    })
    expect(renamed.state).toBe('saved')
    if (renamed.state !== 'saved') return
    expect(renamed.server.connectionId).toBe(a.server.connectionId)
    expect(renamed.server.accountId).toBe('store-a')
  })
})
