import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportSagepack, importSagepack, SAGEPACK_SCHEMA, stripSagepackSensitiveText } from '../src/main/knowledge/sagepack-bundle.js'
import {
  SAGEPACK_OFFICIAL_TRUST_KID,
  SAGEPACK_OFFICIAL_TRUST_RING,
  setSagepackTrustRingForTests,
} from '../src/main/knowledge/sagepack-trust-ring.js'
import { adapterForPlatform, isShippedPlatform, OPTIONAL_PLATFORM_DESCRIPTORS, SHIPPED_PLATFORM_ADAPTER } from '../src/base/platform-adapter-port.js'
import { SAGEPACK_TEST_KEY_V1, SAGEPACK_TEST_KEY_V2 } from './helpers/sagepack-trust.js'

const INPUT = {
  exportedAt: '2026-12-14T12:00:00.000Z',
  expert: { id: 'amz-ops-director', name: '亚马逊运营总监', role: 'amazon-operator' },
  sop: ['先核对库存再改价', '改价前确认净利率 >= 20%'],
  toolsets: ['ad_growth__run_cross_domain_trigger_hub', 'store__orders_read'],
  approvalPolicy: { mode: 'ask-every-write' as const, scopes: ['store.price.update'] },
  files: [{ path: 'templates/pricing-sheet.json', content: '{"formula":"ROUND(price*0.85,2)"}' }],
}

describe('Wave 5 SAGE-W5-03 .sagepack signed bundle', () => {
  beforeEach(() => {
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
  })
  afterEach(() => {
    setSagepackTrustRingForTests(null)
  })
  it('exports an Ed25519 signed bundle and imports it back with verified digest and signature', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    expect(exported.bundle.manifest.schema).toBe(SAGEPACK_SCHEMA)
    expect(exported.bundle.kid).toBe(SAGEPACK_TEST_KEY_V1.kid)
    expect(exported.bundle.signature).not.toBe('')
    expect(JSON.stringify(exported.bundle)).not.toContain('PRIVATE KEY')

    const imported = importSagepack(exported.bundle)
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
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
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

  it('refuses a tampered manifest, a tampered file digest and an untrusted self-signed bundle', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const tampered = structuredClone(exported.bundle)
    ;(tampered.manifest.expert as { name: string }).name = '被篡改的专家'
    expect(importSagepack(tampered)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const badFile = structuredClone(exported.bundle)
    ;(badFile.manifest.files[0] as { contentBase64: string }).contentBase64 = Buffer.from('{"formula":"0"}').toString('base64')
    expect(importSagepack(badFile)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const selfSigned = exportSagepack(INPUT)
    expect(selfSigned.ok).toBe(true)
    if (!selfSigned.ok) return
    expect(selfSigned.bundle.publicKeyPem).not.toBe(SAGEPACK_TEST_KEY_V1.publicKeyPem)
    expect(importSagepack(selfSigned.bundle)).toEqual({ ok: false, code: 'sagepack-public-key-untrusted' })

    const foreign = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V2.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(foreign.ok).toBe(true)
    if (!foreign.ok) return
    expect(importSagepack(foreign.bundle)).toEqual({ ok: false, code: 'sagepack-public-key-mismatch' })

    expect(importSagepack({ ...exported.bundle, kid: 'unknown-kid' })).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
  })

  it('verifies rotated keys via kid and keeps compiled official ring as the production anchor', () => {
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey, SAGEPACK_TEST_KEY_V2.trustKey])
    const v1 = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    const v2 = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V2.privateKeyPem, kid: SAGEPACK_TEST_KEY_V2.kid })
    expect(v1.ok && v2.ok).toBe(true)
    if (!v1.ok || !v2.ok) return
    expect(importSagepack(v1.bundle).ok).toBe(true)
    expect(importSagepack(v2.bundle).ok).toBe(true)

    const noKid = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem })
    expect(noKid.ok).toBe(true)
    if (!noKid.ok) return
    expect(importSagepack(noKid.bundle).ok).toBe(true)

    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    expect(importSagepack(v2.bundle)).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
    expect(importSagepack(v1.bundle).ok).toBe(true)

    setSagepackTrustRingForTests(null)
    expect(SAGEPACK_OFFICIAL_TRUST_RING.length).toBeGreaterThan(0)
    expect(SAGEPACK_OFFICIAL_TRUST_RING[0]).toMatchObject({
      kid: SAGEPACK_OFFICIAL_TRUST_KID,
      algorithm: 'ed25519',
      keyOrigin: 'official',
    })
    expect(SAGEPACK_OFFICIAL_TRUST_RING[0]!.publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----')).toBe(true)
    expect(importSagepack(v1.bundle)).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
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
