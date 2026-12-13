import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resolveOidcConfig, resolveOidcConfigFile, resolveOidcConfigForLaunch } from '../src/main/authority/oidc-config.js'

const ENV = {
  SAGE_OIDC_ISSUER: 'https://auth.example.test/oidc',
  SAGE_OIDC_CLIENT_ID: 'desktop-client',
  SAGE_OIDC_REDIRECT_URI: 'http://127.0.0.1:3000/callback',
  SAGE_OIDC_RESOURCE: 'https://api.example.test',
  SAGE_OIDC_SCOPES: 'openid profile offline_access',
}

describe('OIDC deployment config', () => {
  it('derives one complete config from environment values', () => {
    const result = resolveOidcConfig(ENV)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.config).toMatchObject({
      issuer: 'https://auth.example.test/oidc',
      clientId: 'desktop-client',
      redirectUri: 'http://127.0.0.1:3000/callback',
      resource: 'https://api.example.test',
      loopbackPort: 3000,
      discoveryUrl: 'https://auth.example.test/oidc/.well-known/openid-configuration',
      revocationEndpoint: 'https://auth.example.test/oidc/token/revocation',
    })
  })

  it('reads the packaged config document and ignores unknown keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-oidc-config-'))
    try {
      const file = join(dir, 'oidc-config.json')
      writeFileSync(file, JSON.stringify({ ...ENV, UNTRUSTED: 'value' }))
      const result = resolveOidcConfigFile(file)
      expect(result.ok).toBe(true)
      if (result.ok) expect(result.config.clientId).toBe(ENV.SAGE_OIDC_CLIENT_ID)
      writeFileSync(file, '{not-json')
      expect(resolveOidcConfigFile(file).ok).toBe(false)
      expect(resolveOidcConfigFile(join(dir, 'missing.json')).ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('uses the packaged document when packaged and env otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-oidc-launch-'))
    try {
      writeFileSync(join(dir, 'oidc-config.json'), JSON.stringify({ ...ENV, SAGE_OIDC_CLIENT_ID: 'packaged-client' }))
      const packaged = resolveOidcConfigForLaunch({ isPackaged: true, resourcesPath: dir, env: {} })
      expect(packaged.ok).toBe(true)
      if (packaged.ok) expect(packaged.config.clientId).toBe('packaged-client')
      const dev = resolveOidcConfigForLaunch({ isPackaged: false, resourcesPath: dir, env: ENV })
      expect(dev.ok).toBe(true)
      if (dev.ok) expect(dev.config.clientId).toBe(ENV.SAGE_OIDC_CLIENT_ID)

      const ephemeral = resolveOidcConfig({ ...ENV, SAGE_OIDC_REDIRECT_URI: 'http://127.0.0.1:0/callback' })
      expect(ephemeral.ok).toBe(true)
      if (ephemeral.ok) expect(ephemeral.config.loopbackPort).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails closed when any required value is missing or malformed', () => {
    for (const [key, value] of [
      ['SAGE_OIDC_ISSUER', undefined],
      ['SAGE_OIDC_ISSUER', 'http://auth.example.test/oidc'],
      ['SAGE_OIDC_ISSUER', 'https://auth.example.test/oidc/'],
      ['SAGE_OIDC_CLIENT_ID', ''],
      ['SAGE_OIDC_REDIRECT_URI', 'https://auth.example.test/callback'],
      ['SAGE_OIDC_REDIRECT_URI', 'http://localhost:3000/callback'],
      ['SAGE_OIDC_RESOURCE', 'https://api.example.test/'],
      ['SAGE_OIDC_SCOPES', 'profile offline_access'],
    ] as const) {
      const result = resolveOidcConfig({ ...ENV, [key]: value })
      expect(result.ok, `${key}=${String(value)}`).toBe(false)
      if (!result.ok) expect(result.missing).toContain(key)
    }
  })
})
