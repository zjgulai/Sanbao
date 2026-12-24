import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { canonicalJson } from '../src/base/canonical-json.js'
import {
  exportSagepack,
  importSagepack,
  SAGEPACK_SCHEMA,
  stripSagepackSensitiveText,
  type SagepackBundle,
  type SagepackManifest,
} from '../src/main/knowledge/sagepack-bundle.js'
import {
  getActiveSagepackKeyRing,
  SAGEPACK_OFFICIAL_KEY_RING,
  SAGEPACK_OFFICIAL_TRUST_KID,
  SAGEPACK_OFFICIAL_TRUST_RING,
  SAGEPACK_TEST_TRUST_KID,
  setSagepackTrustRingForTests,
} from '../src/main/knowledge/sagepack-trust-ring.js'
import { sha256Hex } from '../src/profile/digest.js'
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

function decodePayload(bundle: { readonly payload: string }): Record<string, unknown> {
  return JSON.parse(Buffer.from(bundle.payload, 'base64').toString('utf8')) as Record<string, unknown>
}

function signBundleWithPayload(
  base: SagepackBundle,
  unsignedOverrides: Record<string, unknown>,
  payloadBase64: string,
  privateKeyPem: string,
): SagepackBundle {
  const unsigned: Record<string, unknown> = { ...base.manifest, ...unsignedOverrides }
  delete unsigned.signature
  const key = createPrivateKey(privateKeyPem)
  const signatureHex = sign(null, Buffer.from(canonicalJson(unsigned), 'utf8'), key).toString('hex')
  return {
    manifest: {
      ...unsigned,
      signature: {
        signature_alg: 'ed25519',
        key_id: base.manifest.signature.key_id,
        signature_hex: signatureHex,
      },
    } as unknown as SagepackManifest,
    payload: payloadBase64,
  }
}

function rebuildSignedBundle(
  base: SagepackBundle,
  mutatePayload: (payload: Record<string, unknown>) => void,
  privateKeyPem: string,
): SagepackBundle {
  const payloadObject = decodePayload(base)
  mutatePayload(payloadObject)
  const payloadBytes = Buffer.from(canonicalJson(payloadObject), 'utf8')
  return signBundleWithPayload(
    base,
    { bundle_sha256: sha256Hex(payloadBytes) },
    payloadBytes.toString('base64'),
    privateKeyPem,
  )
}

describe('Wave 5 SAGE-W5-03 .sagepack signed bundle', () => {
  beforeEach(() => {
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
  })
  afterEach(() => {
    setSagepackTrustRingForTests(null)
  })
  it('exports a schema-conformant Ed25519 signed manifest + canonical payload and imports it back', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return

    const manifest = exported.manifest
    expect(manifest.format).toBe(SAGEPACK_SCHEMA)
    expect(Object.keys(manifest).sort()).toEqual([
      'artifact_kind',
      'bundle_id',
      'bundle_sha256',
      'bundle_version',
      'created_at',
      'files',
      'format',
      'issued_by',
      'payload_encoding',
      'signature',
    ])
    expect(manifest.bundle_id).toBe('amz-ops-director')
    expect(manifest.bundle_version).toBe('1.0.0')
    expect(manifest.artifact_kind).toBe('knowledge_base')
    expect(manifest.created_at).toBe(INPUT.exportedAt)
    expect(manifest.payload_encoding).toBe('base64')
    expect(manifest.signature).toMatchObject({
      signature_alg: 'ed25519',
      key_id: SAGEPACK_TEST_KEY_V1.kid,
    })
    expect(manifest.signature.signature_hex).toMatch(/^[0-9a-f]{128}$/u)
    expect(manifest.files).toEqual([{
      path: 'templates/pricing-sheet.json',
      sha256: sha256Hex(Buffer.from(INPUT.files[0]!.content, 'utf8')),
      size_bytes: Buffer.byteLength(INPUT.files[0]!.content, 'utf8'),
    }])

    const payloadBytes = Buffer.from(exported.payload, 'base64')
    expect(manifest.bundle_sha256).toBe(sha256Hex(payloadBytes))
    const decodedPayloadText = payloadBytes.toString('utf8')
    const decodedPayload = JSON.parse(decodedPayloadText) as Record<string, unknown>
    expect(decodedPayloadText).toBe(canonicalJson(decodedPayload))
    expect(decodedPayload).toMatchObject({
      schema: SAGEPACK_SCHEMA,
      exportedAt: INPUT.exportedAt,
      expert: INPUT.expert,
      toolsets: INPUT.toolsets,
    })
    expect(exported.bundle).toEqual({ manifest, payload: exported.payload })
    expect(exported.payload).toBe(exported.bundle.payload)

    const unsigned: Record<string, unknown> = { ...manifest }
    delete unsigned.signature
    expect(verify(
      null,
      Buffer.from(canonicalJson(unsigned), 'utf8'),
      createPublicKey(SAGEPACK_TEST_KEY_V1.publicKeyPem),
      Buffer.from(manifest.signature.signature_hex, 'hex'),
    )).toBe(true)

    const serialized = JSON.stringify(exported.bundle)
    expect(serialized).not.toContain('PRIVATE KEY')
    expect(serialized).not.toContain('publicKeyPem')
    expect(serialized).not.toContain('pinnedPublicKeyPem')
    expect(serialized).not.toContain('trustSelfSigned')

    const imported = importSagepack(exported.bundle)
    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.signatureValid).toBe(true)
    expect(imported.manifest).toEqual(manifest)
    expect(imported.verification).toEqual({
      bundle_id: manifest.bundle_id,
      verified: true,
      key_id: SAGEPACK_TEST_KEY_V1.kid,
      key_ring_source: 'host_compiled_official_public_key_ring',
    })
    expect(imported.metadata).toEqual({
      schema: SAGEPACK_SCHEMA,
      exportedAt: INPUT.exportedAt,
      expert: INPUT.expert,
      toolsets: INPUT.toolsets,
    })
    expect(Buffer.from(imported.files[0]!.bytes).toString('utf8')).toBe(INPUT.files[0]!.content)
    expect(importSagepack(exported).ok).toBe(true)
  })

  it('honors explicit schema metadata fields when supplied', () => {
    const exported = exportSagepack({
      ...INPUT,
      bundleId: 'kb.custom-pack',
      bundleVersion: '2.3.4-beta.1',
      artifactKind: 'extension_package',
      issuedBy: 'sage-official',
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    expect(exported.manifest).toMatchObject({
      bundle_id: 'kb.custom-pack',
      bundle_version: '2.3.4-beta.1',
      artifact_kind: 'extension_package',
      issued_by: 'sage-official',
    })
    expect(importSagepack(exported.bundle).ok).toBe(true)
  })

  it('rejects validly re-signed bundles with non-canonical payload bytes or unverifiable canonical_json_sha256', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const payloadObject = decodePayload(exported.bundle)

    // Valid signature + matching bundle_sha256, but top-level keys are not canonical-ordered.
    const reversedPayload = Object.fromEntries(Object.entries(payloadObject).reverse())
    const reversedBytes = Buffer.from(JSON.stringify(reversedPayload), 'utf8')
    expect(reversedBytes.toString('utf8')).not.toBe(canonicalJson(reversedPayload))
    const nonCanonicalOrder = signBundleWithPayload(
      exported.bundle,
      { bundle_sha256: sha256Hex(reversedBytes) },
      reversedBytes.toString('base64'),
      SAGEPACK_TEST_KEY_V1.privateKeyPem,
    )
    expect(importSagepack(nonCanonicalOrder)).toEqual({ ok: false, code: 'sagepack-payload-noncanonical' })

    // Valid signature + matching bundle_sha256, but payload bytes contain non-canonical whitespace.
    const prettyBytes = Buffer.from(JSON.stringify(payloadObject, null, 2), 'utf8')
    const nonCanonicalWhitespace = signBundleWithPayload(
      exported.bundle,
      { bundle_sha256: sha256Hex(prettyBytes) },
      prettyBytes.toString('base64'),
      SAGEPACK_TEST_KEY_V1.privateKeyPem,
    )
    expect(importSagepack(nonCanonicalWhitespace)).toEqual({ ok: false, code: 'sagepack-payload-noncanonical' })

    // Schema does not define what canonical_json_sha256 covers; any manifest carrying it fails closed.
    const withCanonicalDigest = signBundleWithPayload(
      exported.bundle,
      { canonical_json_sha256: 'f'.repeat(64) },
      exported.bundle.payload,
      SAGEPACK_TEST_KEY_V1.privateKeyPem,
    )
    expect(importSagepack(withCanonicalDigest)).toEqual({ ok: false, code: 'sagepack-canonical-digest-unverified' })

    const malformedCanonicalDigest = signBundleWithPayload(
      exported.bundle,
      { canonical_json_sha256: 'abc' },
      exported.bundle.payload,
      SAGEPACK_TEST_KEY_V1.privateKeyPem,
    )
    expect(importSagepack(malformedCanonicalDigest)).toEqual({ ok: false, code: 'sagepack-bundle-invalid' })
  })

  it('physically strips private keys, cookies, tokens and home paths before signing', () => {
    const exported = exportSagepack({
      ...INPUT,
      sop: [
        '日志位于 /Users/pray/project/orders.csv',
        'Cookie: session-id=abc123',
        'Use Bearer abcdefghijklmnop and sk-abcdefghijklmnop',
        '-----BEGIN PRIVATE KEY-----\nFAKE-KEY-MATERIAL\n-----END PRIVATE KEY-----',
      ],
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const text = JSON.stringify(exported.bundle)
    const decodedText = JSON.stringify(decodePayload(exported.bundle))
    for (const serialized of [text, decodedText]) {
      expect(serialized).not.toContain('/Users/pray')
      expect(serialized).not.toContain('session-id=abc123')
      expect(serialized).not.toContain('abcdefghijklmnop')
      expect(serialized).not.toContain('BEGIN PRIVATE KEY')
    }
    expect(decodedText).toContain('[redacted:home-path]')
    expect(exported.stripped).toEqual(expect.arrayContaining(['private-key', 'bearer', 'api-token', 'cookie', 'home-path']))
    const imported = importSagepack(exported.bundle)
    expect(imported.ok).toBe(true)
    expect(stripSagepackSensitiveText('hello', [])).toBe('hello')
  })

  it('refuses a tampered manifest, tampered payload/file digest/length and untrusted self-signed bundle', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return

    const tamperedManifest = structuredClone(exported.bundle)
    ;(tamperedManifest.manifest as { created_at: string }).created_at = '2026-12-15T00:00:00.000Z'
    expect(importSagepack(tamperedManifest)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const tamperedPayloadBundle = structuredClone(exported.bundle)
    const tamperedPayload = decodePayload(tamperedPayloadBundle)
    const payloadFiles = tamperedPayload.files as { contentBase64: string }[]
    payloadFiles[0]!.contentBase64 = Buffer.from('{"formula":"0"}').toString('base64')
    tamperedPayloadBundle.payload = Buffer.from(canonicalJson(tamperedPayload), 'utf8').toString('base64')
    expect(importSagepack(tamperedPayloadBundle)).toEqual({ ok: false, code: 'sagepack-bundle-digest-mismatch' })

    const digestMismatch = rebuildSignedBundle(exported.bundle, (payload) => {
      const files = payload.files as { contentBase64: string }[]
      const originalBytes = Buffer.from(INPUT.files[0]!.content, 'utf8')
      files[0]!.contentBase64 = Buffer.alloc(originalBytes.byteLength, 0x78).toString('base64')
    }, SAGEPACK_TEST_KEY_V1.privateKeyPem)
    expect(importSagepack(digestMismatch)).toEqual({ ok: false, code: 'sagepack-digest-mismatch' })

    const lengthMismatch = rebuildSignedBundle(exported.bundle, (payload) => {
      const files = payload.files as { contentBase64: string }[]
      files[0]!.contentBase64 = Buffer.from('x', 'utf8').toString('base64')
    }, SAGEPACK_TEST_KEY_V1.privateKeyPem)
    expect(importSagepack(lengthMismatch)).toEqual({ ok: false, code: 'sagepack-content-invalid' })

    const selfSigned = exportSagepack(INPUT)
    expect(selfSigned.ok).toBe(true)
    if (!selfSigned.ok) return
    expect(selfSigned.bundle.manifest.signature.key_id).not.toBe(SAGEPACK_TEST_KEY_V1.kid)
    expect(JSON.stringify(selfSigned.bundle)).not.toContain('BEGIN PUBLIC KEY')
    expect(importSagepack(selfSigned.bundle)).toEqual({ ok: false, code: 'sagepack-kid-unknown' })

    const foreign = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V2.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(foreign.ok).toBe(true)
    if (!foreign.ok) return
    expect(importSagepack(foreign.bundle)).toEqual({ ok: false, code: 'sagepack-signature-invalid' })

    const unknownKid = structuredClone(exported.bundle)
    ;(unknownKid.manifest.signature as { key_id: string }).key_id = 'unknown-kid'
    expect(importSagepack(unknownKid)).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
  })

  it('rejects trust-root fields recursively at response, bundle and decoded payload levels even with a test ring', () => {
    const exported = exportSagepack(INPUT, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return

    expect(importSagepack({ ...exported.bundle, pinnedPublicKeyPem: SAGEPACK_TEST_KEY_V1.publicKeyPem }))
      .toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })
    expect(importSagepack({ ...exported.bundle, publicKeyPem: SAGEPACK_TEST_KEY_V1.publicKeyPem }))
      .toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })
    expect(importSagepack({ ...exported.bundle, response: { nested: [{ trustSelfSigned: true }] } }))
      .toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })

    const manifestTrustField = structuredClone(exported.bundle) as unknown as Record<string, unknown>
    ;(manifestTrustField.manifest as Record<string, unknown>).trustSelfSigned = true
    expect(importSagepack(manifestTrustField)).toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })

    const payloadTrustField = rebuildSignedBundle(exported.bundle, (payload) => {
      payload.nested = { pinnedPublicKeyPem: SAGEPACK_TEST_KEY_V1.publicKeyPem }
    }, SAGEPACK_TEST_KEY_V1.privateKeyPem)
    expect(importSagepack(payloadTrustField)).toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })

    expect(importSagepack({
      manifest: { schema: 'sage.sagepack.v0' },
      publicKeyPem: 'x',
      signature: 'y',
    })).toEqual({ ok: false, code: 'sagepack-trust-field-forbidden' })
  })

  it('verifies rotated keys via key_id and enforces status and validity windows', () => {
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
    expect(noKid.bundle.manifest.signature.key_id).toBe(SAGEPACK_TEST_KEY_V1.kid)
    expect(importSagepack(noKid.bundle).ok).toBe(true)

    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    expect(importSagepack(v2.bundle)).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
    expect(importSagepack(v1.bundle).ok).toBe(true)

    setSagepackTrustRingForTests([{ ...SAGEPACK_TEST_KEY_V1.trustKey, status: 'rotated' }])
    expect(importSagepack(v1.bundle)).toEqual({ ok: false, code: 'sagepack-kid-rotated' })
    setSagepackTrustRingForTests([{ ...SAGEPACK_TEST_KEY_V1.trustKey, status: 'revoked' }])
    expect(importSagepack(v1.bundle)).toEqual({ ok: false, code: 'sagepack-kid-revoked' })

    setSagepackTrustRingForTests([{
      ...SAGEPACK_TEST_KEY_V1.trustKey,
      not_before: '2026-12-01T00:00:00Z',
      not_after: '2026-12-31T00:00:00Z',
    }])
    expect(importSagepack(v1.bundle, { now: '2026-11-30T23:59:59Z' })).toEqual({ ok: false, code: 'sagepack-kid-not-yet-valid' })
    expect(importSagepack(v1.bundle, { now: '2027-01-01T00:00:00Z' })).toEqual({ ok: false, code: 'sagepack-kid-expired' })
    expect(importSagepack(v1.bundle, { now: '2026-12-15T00:00:00Z' }).ok).toBe(true)

    setSagepackTrustRingForTests(null)
    expect(SAGEPACK_OFFICIAL_KEY_RING.keys.map((key) => key.key_id)).not.toContain(SAGEPACK_TEST_TRUST_KID)
    expect(getActiveSagepackKeyRing({ includeTestKey: false }).keys.map((key) => key.key_id)).not.toContain(SAGEPACK_TEST_TRUST_KID)
    expect(SAGEPACK_OFFICIAL_KEY_RING.ring_version).toBe('1')
    expect(SAGEPACK_OFFICIAL_TRUST_RING).toBe(SAGEPACK_OFFICIAL_KEY_RING.keys)
    expect(SAGEPACK_OFFICIAL_KEY_RING.keys.length).toBeGreaterThan(0)
    const officialKey = SAGEPACK_OFFICIAL_KEY_RING.keys[0]!
    expect(officialKey).toMatchObject({
      key_id: SAGEPACK_OFFICIAL_TRUST_KID,
      signature_alg: 'ed25519',
      status: 'active',
      introduced_epoch: '1.4',
    })
    expect(Object.keys(officialKey).sort()).toEqual([
      'introduced_epoch',
      'key_id',
      'public_key_pem',
      'signature_alg',
      'status',
    ])
    expect(officialKey.public_key_pem.startsWith('-----BEGIN PUBLIC KEY-----')).toBe(true)
    expect(createPublicKey(officialKey.public_key_pem).asymmetricKeyType).toBe('ed25519')
    expect(importSagepack(v1.bundle, { trustRing: SAGEPACK_OFFICIAL_KEY_RING })).toEqual({ ok: false, code: 'sagepack-kid-unknown' })
    expect(importSagepack({ manifest: v1.bundle.manifest })).toEqual({ ok: false, code: 'sagepack-bundle-invalid' })
  })

  it('rejects absolute or traversal paths and unsupported schema', () => {
    expect(exportSagepack({ ...INPUT, files: [{ path: '../evil.sh', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(exportSagepack({ ...INPUT, files: [{ path: '/etc/passwd', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(exportSagepack({ ...INPUT, files: [{ path: 'a\\b', content: 'x' }] })).toEqual({ ok: false, code: 'sagepack-path-invalid' })
    expect(exportSagepack({ ...INPUT, files: [] })).toEqual({ ok: false, code: 'sagepack-bundle-invalid' })
    expect(importSagepack({ manifest: { schema: 'sage.sagepack.v0' }, payload: 'e30=' }))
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
