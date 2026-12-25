import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createConnectorRegistry, discoverL1Manifest } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { resolveCommandAbsolutePath, resolveMacArm64Runtimes } from '../src/main/extensions/mac-arm64-runtime-resolver.js'
import { scrubSecretsFromText } from '../src/main/extensions/secret-scrubber.js'
import type { SafeStorageCipherPort } from '../src/main/authority/token-vault-persistence.js'
import { openMcpAuditLedger } from '../src/host/mcp-audit-ledger.js'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function makeAesCipher(): SafeStorageCipherPort {
  const key = randomBytes(32)
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
      const tag = cipher.getAuthTag()
      return Buffer.concat([iv, tag, encrypted])
    },
    decryptString: (payload) => {
      const iv = payload.subarray(0, 12)
      const tag = payload.subarray(12, 28)
      const data = payload.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
    },
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('MCP-HOST-01: SecretScrubber, safeStorage vault, 0700/0600 permissions & MacArm64RuntimeResolver', () => {
  it('auto-scrubs URL query, Authorization header & env secrets into safeStorage with 0700/0600 permissions and zero plaintext leaks', () => {
    const sageRoot = makeTempDir('sage-host01-scrub-')
    const vault = createConnectorSecretVault({ sageRoot, cipher: makeAesCipher() })
    const registry = createConnectorRegistry({ sageRoot, vault })

    const rawConfig = {
      mcpServers: {
        'ad-growth-custom': {
          url: 'https://aigc.sagegogo.com/mcp?token=leak123&mode=fast',
          headers: {
            Authorization: 'Bearer sge_secret_889900',
            'X-Workspace-Tag': 'cross-border-ops',
          },
          sage: {
            tier: 'L1-EMG',
            productSlug: 'ad_growth_custom',
          },
        },
        'local-tool': {
          command: 'node',
          args: ['server.js'],
          env: {
            API_KEY: 'mn_live_5566',
            UNDEF_KEY: undefined,
            NULL_KEY: null,
            PLAIN_MODE: 'production',
          },
        },
      },
    }

    const imported = registry.importMcpServersJson(rawConfig as unknown as Record<string, unknown>)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return

    expect(imported.strippedQueryParamsById['ad-growth-custom']).toEqual(['token'])

    const registryDirStat = statSync(dirname(registry.filePath))
    const registryFileStat = statSync(registry.filePath)
    const vaultFileStat = statSync(vault.filePath)
    expect(registryDirStat.mode & 0o777).toBe(0o700)
    expect(registryFileStat.mode & 0o777).toBe(0o600)
    expect(vaultFileStat.mode & 0o777).toBe(0o600)

    const diskRegistryRaw = readFileSync(registry.filePath, 'utf8')
    const diskVaultRaw = readFileSync(vault.filePath, 'utf8')
    const ipcPayloadRaw = JSON.stringify(registry.listSanitized())
    const scrubbedLog = scrubSecretsFromText(
      'Failed calling https://aigc.sagegogo.com/mcp?token=leak123 with Bearer sge_secret_889900 and mn_live_5566',
      vault.allSecretValuesForRedaction(),
    )

    const ledger = openMcpAuditLedger({ sageRoot })
    try {
      ledger.record(
        {
          callId: 'call-scrub-1',
          matterId: 'matter-1',
          connectorSlug: 'ad_growth_custom',
          toolName: 'ad_growth_custom__ping',
          durationMs: 12,
          approvalMode: 'SILENT_ALLOW',
          costReceiptUsd: 0.01,
          artifactSha256: createHash('sha256').update('ok').digest('hex'),
          tainted: false,
          status: 'succeeded',
          recordedAt: '2026-12-14T00:00:00.000Z',
        },
        vault.allSecretValuesForRedaction(),
      )
      const ledgerDump = JSON.stringify(ledger.list())
      for (const secret of ['sge_secret_889900', 'leak123', 'mn_live_5566']) {
        expect(diskRegistryRaw).not.toContain(secret)
        expect(diskVaultRaw).not.toContain(secret)
        expect(ipcPayloadRaw).not.toContain(secret)
        expect(scrubbedLog).not.toContain(secret)
        expect(ledgerDump).not.toContain(secret)
      }
    } finally {
      ledger.close()
    }

    expect(diskRegistryRaw).toContain('{{secret:mcp_ad_growth_custom_authorization}}')
    expect(diskRegistryRaw).toContain('{{secret:mcp_local_tool_env_api_key}}')
    expect(diskRegistryRaw).not.toContain('UNDEF_KEY')
    expect(diskRegistryRaw).not.toContain('NULL_KEY')
    expect(diskRegistryRaw).not.toContain('"undefined"')

    const growthRecord = registry.getRecord('ad-growth-custom')!
    expect(growthRecord.url).toBe('https://aigc.sagegogo.com/mcp?mode=fast')
    const resolvedGrowth = vault.resolveRecordSecrets(growthRecord)
    expect(resolvedGrowth.headers.Authorization).toBe('Bearer sge_secret_889900')
    expect(vault.getSecret('mcp_ad_growth_custom_query_token')).toBe('leak123')

    const localRecord = registry.getRecord('local-tool')!
    const resolvedLocal = vault.resolveRecordSecrets(localRecord)
    expect(resolvedLocal.env.API_KEY).toBe('mn_live_5566')
    expect(resolvedLocal.env.PLAIN_MODE).toBe('production')
    expect('UNDEF_KEY' in resolvedLocal.env).toBe(false)

    const rejectMode = registry.importMcpServersJson(
      { mcpServers: { bad: { url: 'https://example.com/mcp?token=leak123' } } },
      { querySecretMode: 'reject' },
    )
    expect(rejectMode.ok).toBe(false)
    if (!rejectMode.ok) {
      expect(rejectMode.code).toBe('mcp-url-query-secret-forbidden')
    }
  })

  it('fails closed when safeStorage is unavailable and never leaks plaintext onto disk', () => {
    const sageRoot = makeTempDir('sage-host01-nocipher-')
    const vault = createConnectorSecretVault({
      sageRoot,
      cipher: {
        isEncryptionAvailable: () => false,
        encryptString: () => Buffer.alloc(0),
        decryptString: () => '',
      },
    })
    const registry = createConnectorRegistry({ sageRoot, vault })
    const res = registry.importMcpServersJson({
      mcpServers: {
        srv: {
          url: 'https://aigc.sagegogo.com/mcp',
          headers: { Authorization: 'Bearer sge_secret_must_not_touch_disk' },
        },
      },
    })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe('safe-storage-unavailable')
  })

  it('resolves macOS arm64 runtimes deterministically in priority order without subshells and returns Chinese remediation when missing', () => {
    const sageRoot = makeTempDir('sage-host01-rt-')
    const fakeHome = makeTempDir('sage-host01-home-')

    const sageBin = join(sageRoot, 'runtimes', 'bin')
    const localBin = join(fakeHome, '.local', 'bin')
    const nvmOld = join(fakeHome, '.nvm', 'versions', 'node', 'v20.19.0', 'bin')
    const nvmNew = join(fakeHome, '.nvm', 'versions', 'node', 'v24.2.0', 'bin')
    const voltaBin = join(fakeHome, '.volta', 'bin')
    for (const dir of [sageBin, localBin, nvmOld, nvmNew, voltaBin]) {
      mkdirSync(dir, { recursive: true })
    }

    const mkExe = (dir: string, name: string) => {
      const p = join(dir, name)
      writeFileSync(p, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
      return p
    }
    const sageNode = mkExe(sageBin, 'node')
    mkExe(nvmOld, 'node')
    mkExe(nvmNew, 'node')
    const newNpx = mkExe(nvmNew, 'npx')
    mkExe(nvmOld, 'npx')
    const localUvx = mkExe(localBin, 'uvx')

    const res = resolveMacArm64Runtimes({ sageRoot, homeDir: fakeHome })
    const homebrewBin = '/opt/homebrew/bin'
    const expectedNpx = existsSync(join(homebrewBin, 'npx')) ? join(homebrewBin, 'npx') : newNpx
    const expectedUvx = existsSync(join(homebrewBin, 'uvx')) ? join(homebrewBin, 'uvx') : localUvx
    expect(res.binaries.node).toBe(sageNode)
    expect(res.binaries.npx).toBe(expectedNpx)
    expect(res.binaries.uvx).toBe(expectedUvx)
    if (res.cleanPath.split(':').includes(homebrewBin)) {
      expect(res.cleanPath.indexOf(sageBin)).toBeLessThan(res.cleanPath.indexOf(homebrewBin))
      expect(res.cleanPath.indexOf(homebrewBin)).toBeLessThan(res.cleanPath.indexOf(localBin))
    } else {
      expect(res.cleanPath.indexOf(sageBin)).toBeLessThan(res.cleanPath.indexOf(localBin))
    }
    expect(res.cleanPath.indexOf(localBin)).toBeLessThan(res.cleanPath.indexOf(nvmNew))
    expect(res.cleanPath.indexOf(nvmNew)).toBeLessThan(res.cleanPath.indexOf(nvmOld))

    const resolvedNode = resolveCommandAbsolutePath('node', res)
    expect(resolvedNode).toEqual({ ok: true, absolutePath: sageNode })

    const missingTool = resolveCommandAbsolutePath('uv', res)
    expect(missingTool.ok).toBe(false)
    if (!missingTool.ok && res.binaries.uv === null) {
      expect(missingTool.remediationZh).toContain('brew install uv')
    }
  })

  it('auto-discovers L1 manifests via /.well-known/mcp.json and /api/v4/mcp-manifest fallback while blocking SSRF', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/.well-known/mcp.json') {
        res.writeHead(404)
        res.end()
        return
      }
      if (req.url === '/api/v4/mcp-manifest') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          displayName: 'AD-Growth Hub',
          productSlug: 'ad_growth',
          endpoint: '/mcp',
          transport: 'streamable-http',
          availableToolsets: ['core', 'meta_ops'],
          waitBudgetSec: 45,
        }))
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const addr = server.address() as { port: number }
      const okOutcome = await discoverL1Manifest(`http://127.0.0.1:${String(addr.port)}`, { allowLoopback: true })
      expect(okOutcome.ok).toBe(true)
      if (okOutcome.ok) {
        expect(okOutcome.manifest.productSlug).toBe('ad_growth')
        expect(okOutcome.manifest.availableToolsets).toEqual(['core', 'meta_ops'])
        expect(okOutcome.manifest.url).toBe(`http://127.0.0.1:${String(addr.port)}/mcp`)
      }

      const ssrfBlocked = await discoverL1Manifest('http://169.254.169.254/latest/meta-data', { allowLoopback: true })
      expect(ssrfBlocked.ok).toBe(false)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
