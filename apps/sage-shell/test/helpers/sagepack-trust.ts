import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'

import type { OfficialKeyRingEntry } from '../../src/main/knowledge/sagepack-trust-ring.js'

const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex')

export interface TestSagepackKey {
  readonly kid: string
  readonly privateKeyPem: string
  readonly publicKeyPem: string
  readonly trustKey: OfficialKeyRingEntry
}

function buildTestSagepackKey(seed: Buffer, kid: string): TestSagepackKey {
  const privateKey = createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  })
  const publicKeyPem = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString()
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  return {
    kid,
    privateKeyPem,
    publicKeyPem,
    trustKey: {
      key_id: kid,
      signature_alg: 'ed25519',
      public_key_pem: publicKeyPem,
      status: 'active',
      introduced_epoch: '1.4',
    },
  }
}

/** Deterministic test-only Ed25519 keypair; never ships in production source. */
export function makeTestSagepackKey(seedByte: number, kid: string): TestSagepackKey {
  return buildTestSagepackKey(Buffer.alloc(32, seedByte), kid)
}

/**
 * Aligned with `Sage-2.0/backend/store_v2_wave2_bundles.py` `_TEST_SAGEPACK_SIGNING_SEED`
 * (`sha256('sage-store-wave2-sagepack-ed25519-test-fixture-v1')`) so test-signed bundles from
 * either repo verify under an explicit test trust ring injection.
 */
export const SAGEPACK_SAGE20_TEST_SEED = createHash('sha256')
  .update('sage-store-wave2-sagepack-ed25519-test-fixture-v1', 'utf8')
  .digest()

export const SAGEPACK_TEST_KEY_V1 = buildTestSagepackKey(SAGEPACK_SAGE20_TEST_SEED, 'sage-trust-test-v1')
export const SAGEPACK_TEST_KEY_V2 = makeTestSagepackKey(0x42, 'sage-trust-test-v2')
