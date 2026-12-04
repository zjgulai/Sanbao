import { mkdtempSync, mkdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { DATA_FILES } from '../src/persistence/data-files.js'
import {
  MCP_CREDENTIAL_NAME,
  MCP_MAX_WRITABLE_ROOTS,
  extractCredentialRefs,
  normalizeHttpHeadersToRefs,
  parseMcpServersJson,
  validateAdditionalWritableRoots,
} from '../src/main/extensions/mcp-config-codec.js'
import {
  MCP_METADATA_SCHEMA,
  createMcpMetadataStore,
  mcpMetadataPath,
} from '../src/main/extensions/mcp-metadata-store.js'

const tempDirs: string[] = []

function makeRealTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('mcp-config-codec (MKB-01)', () => {
  it('parses stdio cwd/args/env and streamable-http url/headers while flagging plaintext secrets and rejecting retired sse', () => {
    const adFixture = JSON.stringify({
      mcpServers: {
        'kb-agent-qa': {
          transport: 'stdio',
          command: '/opt/venv/bin/python',
          args: ['-m', 'kb_ops.mcp'],
          cwd: '/opt/ad-project/src',
          env: { PYTHONPATH: '/opt/ad-project/src' },
        },
        'kb-nativo': {
          type: 'streamable-http',
          url: 'https://agent.example.test/kb/mcp/',
          headers: {
            Authorization: 'Bearer fake-bearer-token-0000',
            'X-Workspace-Tag': 'sage-dev',
          },
        },
      },
    })

    const parsed = parseMcpServersJson(adFixture)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    expect(parsed.servers).toHaveLength(2)
    const ad = parsed.servers.find((s) => s.serverName === 'kb-agent-qa')
    const native = parsed.servers.find((s) => s.serverName === 'kb-nativo')

    expect(ad).toEqual({
      serverName: 'kb-agent-qa',
      transport: 'stdio',
      command: '/opt/venv/bin/python',
      args: ['-m', 'kb_ops.mcp'],
      cwd: '/opt/ad-project/src',
      env: { PYTHONPATH: '/opt/ad-project/src' },
      headerDrafts: [],
      credentialRefs: [],
    })

    expect(native?.transport).toBe('streamable-http')
    expect(native?.url).toBe('https://agent.example.test/kb/mcp/')
    expect(native?.headers).toEqual({
      Authorization: 'Bearer fake-bearer-token-0000',
      'X-Workspace-Tag': 'sage-dev',
    })
    expect(native?.headerDrafts).toEqual([
      {
        headerName: 'Authorization',
        suggestedCredentialRef: 'MCP_KB_NATIVO_AUTH',
        hasPlaintextValue: true,
        isSensitive: true,
      },
      {
        headerName: 'X-Workspace-Tag',
        suggestedCredentialRef: null,
        hasPlaintextValue: false,
        isSensitive: false,
      },
    ])

    // Rejects retired sse transport with named code
    const sseResult = parseMcpServersJson(JSON.stringify({
      mcpServers: {
        legacy: { type: 'sse', url: 'https://legacy.example.test/sse' },
      },
    }))
    expect(sseResult).toEqual({
      ok: false,
      code: 'mcp-transport-sse-retired',
      serverName: 'legacy',
    })
  })

  it('normalizes sensitive headers to ${credential:MCP_*} references without leaking plaintext values', () => {
    expect(MCP_CREDENTIAL_NAME.test('MCP_KB_NATIVO_AUTH')).toBe(true)
    expect(MCP_CREDENTIAL_NAME.test('OPENAI_API_KEY')).toBe(false)

    const normalized = normalizeHttpHeadersToRefs('kb-nativo', {
      Authorization: 'Bearer fake-bearer-token-0000',
      'X-Client': 'sage-desktop',
      'X-Api-Key': '${credential:MCP_CUSTOM_KEY}',
    })

    expect(normalized.sanitizedHeaders).toEqual({
      Authorization: '${credential:MCP_KB_NATIVO_AUTH}',
      'X-Client': 'sage-desktop',
      'X-Api-Key': '${credential:MCP_CUSTOM_KEY}',
    })
    expect(JSON.stringify(normalized.sanitizedHeaders)).not.toContain('fake-bearer-token-0000')
    expect(normalized.credentialWrites).toEqual({
      MCP_KB_NATIVO_AUTH: 'Bearer fake-bearer-token-0000',
    })
    expect(normalized.credentialRefs).toEqual(['MCP_CUSTOM_KEY', 'MCP_KB_NATIVO_AUTH'])

    expect(extractCredentialRefs({
      headers: normalized.sanitizedHeaders,
      env: { API_TOKEN: '${credential:MCP_STDIO_TOKEN}', PLAIN: 'non-secret' },
    })).toEqual(['MCP_CUSTOM_KEY', 'MCP_KB_NATIVO_AUTH', 'MCP_STDIO_TOKEN'])
  })

  it('validates additionalWritableRoots strictly against symlinks, $SAGE_ROOT, system roots, and 4-entry cap', () => {
    expect(MCP_MAX_WRITABLE_ROOTS).toBe(4)

    const parent = makeRealTempDir('sage-roots-')
    const sageRoot = join(parent, 'sage-root')
    const sageSub = join(sageRoot, 'knowledge')
    const homeDir = join(parent, 'home')
    const stagingDir = join(parent, 'ad-staging')
    const filePath = join(parent, 'not-a-dir.txt')
    const symlinkDir = join(parent, 'sym-staging')
    mkdirSync(sageSub, { recursive: true })
    mkdirSync(homeDir, { recursive: true })
    mkdirSync(stagingDir, { recursive: true })
    writeFileSync(filePath, 'hello')
    symlinkSync(stagingDir, symlinkDir, 'dir')

    const valid = validateAdditionalWritableRoots([stagingDir, stagingDir], sageRoot, homeDir)
    expect(valid).toEqual({ ok: true, roots: [stagingDir] })

    const extraDirs = [1, 2, 3, 4, 5].map((i) => {
      const p = join(parent, `d-${String(i)}`)
      mkdirSync(p, { recursive: true })
      return p
    })
    expect(validateAdditionalWritableRoots(extraDirs, sageRoot, homeDir)).toEqual({
      ok: false,
      code: 'mcp-writable-roots-limit-exceeded',
    })

    for (const forbidden of [sageRoot, sageSub, '/', homeDir, '/System', '/usr', '/etc']) {
      expect(validateAdditionalWritableRoots([forbidden], sageRoot, homeDir)).toMatchObject({
        ok: false,
        code: 'mcp-writable-root-forbidden',
      })
    }

    expect(validateAdditionalWritableRoots([symlinkDir], sageRoot, homeDir)).toMatchObject({
      ok: false,
      code: 'mcp-writable-root-symlink',
    })
    expect(validateAdditionalWritableRoots([filePath], sageRoot, homeDir)).toMatchObject({
      ok: false,
      code: 'mcp-writable-root-invalid',
    })
    expect(validateAdditionalWritableRoots([join(parent, 'missing')], sageRoot, homeDir)).toMatchObject({
      ok: false,
      code: 'mcp-writable-root-invalid',
    })
  })
})

describe('mcp-metadata-store (MKB-01)', () => {
  it('stores unwrapped connector metadata atomically, rejects plaintext secrets, and handles corrupt recovery safely', () => {
    const sageRoot = makeRealTempDir('sage-mcp-meta-')
    expect(mcpMetadataPath(sageRoot)).toBe(join(sageRoot, DATA_FILES.extensionsMcpMetadata))

    const store = createMcpMetadataStore(sageRoot)
    expect(store.read()).toEqual({ state: 'read', entries: [] })

    // Refuses plaintext Authorization header
    const plaintextRefused = store.upsert({
      serverName: 'kb-nativo',
      displayName: 'NativeAgent知识库',
      transport: 'streamable-http',
      http: {
        url: 'https://agent.example.test/kb/mcp/',
        headers: { Authorization: 'Bearer fake-bearer-token-0000' },
      },
      credentialRefs: ['MCP_KB_NATIVO_AUTH'],
      updatedAt: '2026-12-01T10:20:00.000Z',
    })
    expect(plaintextRefused).toEqual({
      state: 'refused',
      code: 'mcp-metadata-plaintext-secret-forbidden',
    })

    const saved = store.upsert({
      serverName: 'kb-nativo',
      displayName: 'NativeAgent知识库',
      transport: 'streamable-http',
      http: {
        url: 'https://agent.example.test/kb/mcp/',
        headers: { Authorization: '${credential:MCP_KB_NATIVO_AUTH}' },
      },
      credentialRefs: ['MCP_KB_NATIVO_AUTH'],
      allowFeedbackWithReadonly: false,
      updatedAt: '2026-12-01T10:21:00.000Z',
    })
    expect(saved.state).toBe('saved')
    expect(statSync(mcpMetadataPath(sageRoot)).mode & 0o777).toBe(0o600)

    const reread = store.read()
    expect(reread.state).toBe('read')
    if (reread.state === 'read') {
      expect(reread.entries).toHaveLength(1)
      expect(reread.entries[0]?.displayName).toBe('NativeAgent知识库')
    }

    const removed = store.remove('kb-nativo')
    expect(removed).toEqual({ state: 'deleted', serverName: 'kb-nativo' })
    expect(store.read()).toEqual({ state: 'read', entries: [] })

    // Corrupt store refusal + explicit recovery backup
    mkdirSync(join(mcpMetadataPath(sageRoot), '..'), { recursive: true })
    writeFileSync(mcpMetadataPath(sageRoot), JSON.stringify({ schemaVersion: MCP_METADATA_SCHEMA, bad: true }))
    expect(store.read()).toEqual({ state: 'unavailable', reason: 'mcp-metadata-store-unavailable' })
    expect(store.remove('kb-nativo')).toEqual({ state: 'unavailable', reason: 'mcp-metadata-store-unavailable' })

    const recovered = store.upsert(
      {
        serverName: 'kb-agent-qa',
        displayName: '广告投放知识库',
        transport: 'stdio',
        stdio: {
          command: '/opt/venv/bin/python',
          args: ['-m', 'kb_ops.mcp'],
          cwd: '/opt/ad-project/src',
          env: {},
          additionalWritableRoots: [],
        },
        credentialRefs: [],
        updatedAt: '2026-12-01T10:22:00.000Z',
      },
      { recoverCorrupt: true },
    )
    expect(recovered.state).toBe('saved')
    expect(store.read().state).toBe('read')
  })
})
