import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { exportSagepack, importSagepack, SAGEPACK_SCHEMA, stripSagepackSensitiveText } from '../src/main/knowledge/sagepack-bundle.js'
import { adapterForPlatform, isShippedPlatform, OPTIONAL_PLATFORM_DESCRIPTORS, SHIPPED_PLATFORM_ADAPTER } from '../src/base/platform-adapter-port.js'

const INPUT = {
  exportedAt: '2026-12-14T12:00:00.000Z',
  expert: { id: 'amz-ops-director', name: '亚马逊运营总监', role: 'amazon-operator' },
  sop: ['先核对库存再改价', '改价前确认净利率 >= 20%'],
  toolsets: ['ad_growth__run_cross_domain_trigger_hub', 'store__orders_read'],
  approvalPolicy: { mode: 'ask-every-write' as const, scopes: ['store.price.update'] },
  files: [{ path: 'templates/pricing-sheet.json', content: '{"formula":"ROUND(price*0.85,2)"}' }],
}

describe('Wave 5 SAGE-W5-03 .sagepack signed bundle', () => {
  it('exports an Ed25519 signed bundle and imports it back with verified digest and signature', () => {
    const { privateKey } = generateKeyPairSync('ed25519')
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const exported = exportSagepack(INPUT, { privateKeyPem })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    expect(exported.bundle.manifest.schema).toBe(SAGEPACK_SCHEMA)
    expect(exported.bundle.signature).not.toBe('')
    expect(JSON.stringify(exported.bundle)).not.toContain('PRIVATE KEY')

    const imported = importSagepack(exported.bundle, { pinnedPublicKeyPem: exported.bundle.publicKeyPem })
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.signatureValid).toBe(true)
    expect(imported.manifest.expert.name).toBe('亚马逊运营总监')
    expect(Buffer.from(imported.files[0]!.bytes).toString('utf8')).toBe(INPUT.files[0]!.content)
  })

  it('physically strips private keys, cookies, tokens and home paths before signing', () => {
    const exported = exportSagepack({
      ...INPUT,
      sop: [
        '日志位于 /Users/pray/project/orders.csv',
        'Cookie: session-id=abc123; csrftoken=zzz',
        'Use Bearer abcdefghijklmnop and sk-abcdefghijklmnop',
        '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----',
      ],
    })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const text = JSON.stringify(exported.bundle)
    expect(text).not.toContain('/Users/pray')
    expect(text).not.toContain('session-id=abc123')
    expect(text).not.toContain('abcdefghijklmnop')
    expect(text).not.toContain('BEGIN PRIVATE KEY')
    expect(exported.stripped).toEqual(expect.arrayContaining(['private-key', 'bearer', 'api-token', 'cookie', 'home-path']))
    const imported = importSagepack(exported.bundle)
    expect(imported.ok).toBe(true)
    expect(stripSagepackSensitiveText('hello', [])).toBe('hello')
  })

  it('refuses a tampered manifest, a tampered file digest and a foreign pinned key', () => {
    const exported = exportSagepack(INPUT)
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const tampered = structuredClone(exported.bundle)
    ;(tampered.manifest.expert as { name: string }).name = '被篡改的专家'
    expect(importSagepack(tampered)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const badFile = structuredClone(exported.bundle)
    ;(badFile.manifest.files[0] as { contentBase64: string }).contentBase64 = Buffer.from('{"formula":"0"}').toString('base64')
    expect(importSagepack(badFile)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const other = exportSagepack(INPUT)
    if (!other.ok) return
    expect(importSagepack(exported.bundle, { pinnedPublicKeyPem: other.bundle.publicKeyPem }))
      .toEqual({ ok: false, code: 'sagepack-public-key-mismatch' })
  })

  it('rejects absolute or traversal paths and unsupported schema', () => {
    expect(exportSagepack({ ...INPUT, files: [{ path: '../evil.sh', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(exportSagepack({ ...INPUT, files: [{ path: '/etc/passwd', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(exportSagepack({ ...INPUT, files: [{ path: 'a\\b', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(importSagepack({ manifest: { schema: 'sage.sagepack.v0' }, publicKeyPem: 'x', signature: 'y' }))
      .toEqual({ ok: false, code: 'sagepack-schema-unsupported' })
  })
})

describe('Wave 5 DA-09/DA-11 PlatformAdapterPort boundary', () => {
  it('keeps macOS arm64 as the only shipped adapter while describing optional platforms', () => {
    expect(SHIPPED_PLATFORM_ADAPTER).toMatchObject({ platform: 'darwin-arm64', secretStore: 'os-keychain', isShipped: true })
    expect(isShippedPlatform('darwin-arm64')).toBe(true)
    expect(adapterForPlatform('win32-x64')).toBeNull()
    expect(OPTIONAL_PLATFORM_DESCRIPTORS.map((d) => [d.platform, d.shipped, d.secretStore, d.resourceUnpacker])).toEqual([
      ['win32-x64', false, 'dpapi', 'win-resources-tar'],
      ['linux-x64', false, 'libsecret-or-file', 'absent'],
    ])
  })
})
