import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createSealedCredentialStore, INSTANCE_SECRETS_VAULT_SCHEMA, type SealedSecretMetadata } from '../src/main/authority/sealed-credential-store.js'

const roots: string[] = []
function freshRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const xorCipher = {
  isEncryptionAvailable: () => true,
  encryptString: (plain: string) => Buffer.from(plain, 'utf8').map((byte) => byte ^ 0x5a),
  decryptString: (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString('utf8'),
}

describe('sealed credential store corrupt-vault resilience', () => {
  it('reads/writes normally for an absent or valid vault', () => {
    const root = freshRoot('sage-sealed-ok-')
    const store = createSealedCredentialStore({ sageRoot: root, cipher: xorCipher })
    expect(store.setSecret('DEEPSEEK_API_KEY', 'sk-valid-secret-0001')).toMatchObject({ ok: true, last4: '...0001' })
    expect(store.getSecret('DEEPSEEK_API_KEY')).toBe('sk-valid-secret-0001')
    expect(store.hasSecret('DEEPSEEK_API_KEY')).toBe(true)
    expect(store.deleteSecret('DEEPSEEK_API_KEY')).toBe(true)
    expect(store.hasSecret('DEEPSEEK_API_KEY')).toBe(false)
  })

  it('quarantines a corrupt vault, returns vault-corrupt on setSecret, and never wipes the bytes', () => {
    const root = freshRoot('sage-sealed-corrupt-')
    const store = createSealedCredentialStore({ sageRoot: root, cipher: xorCipher })
    mkdirSync(dirname(store.filePath), { recursive: true })
    const corruptBytes = '{"schemaVersion":"sage.authority.instance-secrets.vault.v1","entries":'
    writeFileSync(store.filePath, corruptBytes, { mode: 0o600 })

    expect(store.setSecret('DEEPSEEK_API_KEY', 'sk-new-secret-9999')).toEqual({ ok: false, code: 'vault-corrupt' })
    expect(existsSync(store.filePath)).toBe(false)
    const quarantined = readdirSync(dirname(store.filePath)).filter((name) => name.includes('.corrupt-'))
    expect(quarantined).toHaveLength(1)
    expect(readFileSync(join(dirname(store.filePath), quarantined[0]!), 'utf8')).toBe(corruptBytes)

    // The corruption latch also prevents a later write from silently creating a fresh vault.
    expect(store.setSecret('DEEPSEEK_API_KEY', 'sk-new-secret-9999')).toEqual({ ok: false, code: 'vault-corrupt' })
    expect(store.deleteSecret('DEEPSEEK_API_KEY')).toBe(false)
    expect(existsSync(store.filePath)).toBe(false)
  })

  it('treats a malformed entry row as corrupt instead of silently dropping keys', () => {
    const root = freshRoot('sage-sealed-row-')
    const store = createSealedCredentialStore({ sageRoot: root, cipher: xorCipher })
    mkdirSync(dirname(store.filePath), { recursive: true })
    writeFileSync(store.filePath, JSON.stringify({
      schemaVersion: INSTANCE_SECRETS_VAULT_SCHEMA,
      updatedAt: '2026-12-23T00:00:00.000Z',
      entries: {
        DEEPSEEK_API_KEY: { ciphertextBase64: 'abc', last4: '0001', updatedAt: '2026-12-23T00:00:00.000Z' },
        broken: { ciphertextBase64: '', last4: '****', updatedAt: '2026-12-23T00:00:00.000Z' },
      },
    }), { mode: 0o600 })
    expect(store.setSecret('OTHER_SECRET', 'sk-another-secret-0002')).toEqual({ ok: false, code: 'vault-corrupt' })
    expect(store.listMetadata()).toEqual([])
    expect(store.exportDecryptedEntries()).toEqual({})
  })

  it('leaves harness .credentials.yaml byte-for-byte untouched when the vault is corrupt', () => {
    const root = freshRoot('sage-sealed-yaml-')
    const harnessHome = freshRoot('sage-sealed-home-')
    const store = createSealedCredentialStore({ sageRoot: root, cipher: xorCipher })
    mkdirSync(dirname(store.filePath), { recursive: true })
    writeFileSync(store.filePath, 'not-json-at-all', { mode: 0o600 })
    const yamlPath = join(harnessHome, '.credentials.yaml')
    const originalYaml = 'DEEPSEEK_API_KEY: "sk-legacy-plaintext-0001"\n'
    writeFileSync(yamlPath, originalYaml, 'utf8')

    expect(store.migrateAndScrubHarnessCredentialsYaml(harnessHome)).toEqual({ migrated: 0, scrubbed: 0 })
    expect(readFileSync(yamlPath, 'utf8')).toBe(originalYaml)
    expect(readdirSync(dirname(store.filePath)).filter((name) => name.includes('.corrupt-'))).toHaveLength(1)
  })
})

describe('vault recovery copy', () => {
  it('provides recovery guidance for vault-corrupt and keychain/cipher errors', async () => {
    const { describeReasonFamily } = await import('../src/product/app/desktop/ui/reason-copy.js')
    for (const code of ['vault-corrupt', 'cipher-unavailable', 'cipher-decrypt-failed']) {
      const copy = describeReasonFamily(code)
      expect(copy).toContain('钥匙串')
      expect(copy).toContain('.corrupt-')
    }
  })
})

// Keep the metadata type referenced for compile-time drift detection.
void (null as unknown as SealedSecretMetadata)
