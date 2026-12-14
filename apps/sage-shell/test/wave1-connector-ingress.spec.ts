import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { createMcpStore, type McpSaveRequest } from '../src/main/extensions/mcp.js'
import { createSealedCredentialStore, setActiveSealedCredentialStore } from '../src/main/authority/sealed-credential-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const roots: string[] = []
afterEach(() => {
  setActiveSealedCredentialStore(null)
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'sage-connector-ingress-')))
  roots.push(base)
  const root = join(base, 'sage')
  const home = join(base, 'home')
  mkdirSync(root, { mode: 0o700 })
  mkdirSync(home, { mode: 0o700 })
  mkdirSync(join(home, '.ssh'))
  const bridge = vi.fn(async (endpoint: string) => endpoint === 'mcp/tools'
    ? { ok: true, result: { servers: [] } }
    : endpoint === 'mcp/probe'
      ? { ok: true, result: { ok: true, durationMs: 1, toolNames: [] } }
      : { ok: true, result: { saved: true } })
  const store = createMcpStore({
    sageRoot: root, homeDir: home,
    paths: resolveSagePaths({ home, platform: 'darwin', root }),
    callBridge: bridge,
    remintLocalPatch: async input => input.writePatch()
      ? { kind: 'applied', generation: null }
      : { kind: 'refused', code: 'write-failed' },
  })
  const request: McpSaveRequest = { serverName: 'ingress', transport: 'stdio', command: 'node', args: ['server.mjs'] }
  return { root, home, bridge, store, request, file: join(root, 'cordis.local.patch.yml') }
}

describe('Wave 1 production connector ingress', () => {
  it.each([
    [{ args: ['--token=synthetic-value'] }, 'ERR_ARGV_SECRET_FORBIDDEN'],
    [{ env: { NODE_OPTIONS: '--import=./injected.mjs' } }, 'ERR_DANGEROUS_ENV_FORBIDDEN'],
    [{ env: { DYLD_INSERT_LIBRARIES: '/fake/module' } }, 'ERR_DANGEROUS_ENV_FORBIDDEN'],
    [{ env: { PYTHONPATH: '/fake/module' } }, 'ERR_DANGEROUS_ENV_FORBIDDEN'],
  ] as const)('refuses unsafe save and probe before effects (%j)', async (patch, code) => {
    const f = fixture()
    const input = { ...f.request, ...patch }
    expect(await f.store.save(input)).toMatchObject({ state: 'refused', code })
    expect(await f.store.probe(input)).toMatchObject({ state: 'refused', code })
    expect(f.bridge).not.toHaveBeenCalled()
    expect(existsSync(f.file)).toBe(false)
  })

  it('rejects sensitive working directories at the actual save boundary', async () => {
    const f = fixture()
    for (const cwd of [join(f.home, '.ssh'), f.root]) {
      expect(await f.store.save({ ...f.request, cwd })).toMatchObject({ state: 'refused', code: 'ERR_SENSITIVE_CWD_FORBIDDEN' })
    }
    expect(f.bridge).not.toHaveBeenCalled()
    expect(existsSync(f.file)).toBe(false)
  })

  it.each(['https://example.com/mcp?token=synthetic-value', 'https://user:synthetic-value@example.com/mcp'])('rejects URL credentials before saving %s', async url => {
    const f = fixture()
    expect(await f.store.save({ serverName: 'ingress', transport: 'streamable-http', url })).toMatchObject({ state: 'refused' })
    expect(f.bridge).not.toHaveBeenCalled()
    expect(existsSync(f.file)).toBe(false)
  })

  it('converts plaintext secret env to credential refs while retaining non-secret settings', async () => {
    const f = fixture()
    const secret = 'unit-test-private-token-value'
    const outcome = await f.store.save({ ...f.request, env: { API_KEY: secret, MODE: 'analysis', EMPTY: '' } })
    expect(outcome.state).toBe('saved')
    const raw = readFileSync(f.file, 'utf8')
    expect(raw).not.toContain(secret)
    const row = JSON.parse(raw)[0].insert[0]
    expect(row.config.env.API_KEY).toMatch(/^\$\{credential:MCP_[A-Z0-9_]+\}$/)
    expect(row.config.env).toMatchObject({ MODE: 'analysis', EMPTY: '' })
    expect(row.config.expandTemplates).toBe(true)
    expect(f.bridge.mock.calls.some(([endpoint]) => endpoint === 'credentials/set')).toBe(true)
    expect(JSON.stringify(outcome)).not.toContain(secret)
  })

  it('seals connector credentials in the main vault and removes them on connector deletion', async () => {
    const f = fixture()
    const sealed = createSealedCredentialStore({
      sageRoot: f.root,
      cipher: {
        isEncryptionAvailable: () => true,
        encryptString: (plain) => Buffer.from(plain, 'utf8').map((byte) => byte ^ 0x5a),
        decryptString: (bytes) => Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString('utf8'),
      },
    })
    setActiveSealedCredentialStore(sealed)
    const secret = '{{SECRET_9m0u0d7m}}'
    expect(await f.store.save({ ...f.request, env: { API_KEY: secret } })).toMatchObject({ state: 'saved' })
    expect(f.bridge.mock.calls.some(([endpoint]) => endpoint === 'credentials/setSealed')).toBe(true)
    expect(f.bridge.mock.calls.some(([endpoint]) => endpoint === 'credentials/set')).toBe(false)
    const vaultText = readFileSync(join(f.root, DATA_FILES.authorityInstanceSecretsVault), 'utf8')
    expect(vaultText).not.toContain(secret)
    expect(sealed.exportDecryptedEntries()).toMatchObject({ MCP_INGRESS_ENV_API_KEY: secret })

    expect(await f.store.remove('mcp-client-ingress', { clearCredentials: true })).toMatchObject({ state: 'deleted' })
    expect(f.bridge.mock.calls.some(([endpoint]) => endpoint === 'credentials/unsetSealed')).toBe(true)
    expect(sealed.exportDecryptedEntries()).toEqual({})
  })

  it('refuses connector credentials when the main OS vault is unavailable', async () => {
    const f = fixture()
    setActiveSealedCredentialStore(createSealedCredentialStore({ sageRoot: f.root, cipher: null }))
    expect(await f.store.save({ ...f.request, env: { API_KEY: '{{SECRET_dcxxdbvq}}' } }))
      .toMatchObject({ state: 'refused', code: 'safe-storage-unavailable' })
    expect(f.bridge).not.toHaveBeenCalled()
    expect(existsSync(f.file)).toBe(false)
  })

  it('refuses a sealed credential store belonging to a different Sage root', async () => {
    const f = fixture()
    const foreign = fixture()
    setActiveSealedCredentialStore(createSealedCredentialStore({
      sageRoot: foreign.root,
      cipher: { isEncryptionAvailable: () => true, encryptString: () => Buffer.from('sealed'), decryptString: () => '' },
    }))
    expect(await f.store.save({ ...f.request, env: { API_KEY: '{{SECRET_dcxxdbvq}}' } }))
      .toMatchObject({ state: 'refused', code: 'mcp-secret-vault-scope-mismatch' })
    expect(f.bridge).not.toHaveBeenCalled()
    expect(existsSync(f.file)).toBe(false)
  })
})
