/**
 * Main-owned `safeStorage`-sealed vault for instance credentials (`DEEPSEEK_API_KEY`,
 * platform bot credentials, and custom model route API keys).
 *
 * Security invariants:
 * - When `cipher.isEncryptionAvailable()` is true, plaintext secrets are sealed at `0600` in
 *   `$SAGE_ROOT/authority/instance-secrets.vault.json` and scrubbed from `$SAGE_ROOT/harness/.credentials.yaml`.
 * - Reads reject symlinks via `lstatSync` + `O_NOFOLLOW` and inspect only bounded regular files.
 * - Redacted metadata exposes at most `last4` and `updatedAt`; secrets never appear in errors or logs.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { writeAtomicBytes0600, writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { BridgeAnswer, BridgeCaller } from '../runtime/bridge-answer.js'
import type { CredentialResolveOutcome } from './instance-credential.js'
import type { CredentialOutcome } from '../../appservice/contracts.js'
import { createCredentialResolver, createCredentials } from './instance-credential.js'
import type { SafeStorageCipherPort } from './token-vault-persistence.js'

const { O_NOFOLLOW, O_RDONLY } = constants
const MAX_VAULT_BYTES = 256 * 1024
const MAX_HARNESS_CREDENTIALS_BYTES = 256 * 1024
const VALID_CREDENTIAL_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u

export const INSTANCE_SECRETS_VAULT_SCHEMA = 'sage.authority.instance-secrets.sealed.v1'

export interface SealedSecretMetadata {
  readonly name: string
  readonly last4: string
  readonly updatedAt: string
}

interface StoredSealedEntry {
  readonly ciphertextBase64: string
  readonly last4: string
  readonly updatedAt: string
}

interface SealedVaultDocument {
  readonly schemaVersion: typeof INSTANCE_SECRETS_VAULT_SCHEMA
  readonly updatedAt: string
  readonly entries: Record<string, StoredSealedEntry>
}

export interface SealedCredentialStore {
  readonly filePath: string
  isAvailable(): boolean
  setSecret(name: string, plaintext: string): { readonly ok: true; readonly last4: string } | { readonly ok: false; readonly code: 'safe-storage-unavailable' | 'invalid-credential-name' | 'invalid-credential-value' | 'persistence-unavailable' }
  getSecret(name: string): string | null
  hasSecret(name: string): boolean
  deleteSecret(name: string): boolean
  listMetadata(): readonly SealedSecretMetadata[]
  exportDecryptedEntries(): Record<string, string>
  migrateAndScrubHarnessCredentialsYaml(harnessHome: string): { readonly migrated: number; readonly scrubbed: number }
}

function isCipherReady(cipher: SafeStorageCipherPort | null): cipher is SafeStorageCipherPort {
  if (cipher === null) return false
  try {
    return cipher.isEncryptionAvailable() === true
  } catch {
    return false
  }
}

function redactLast4(value: string): string {
  return value.length <= 4 ? '*'.repeat(value.length) : `...${value.slice(-4)}`
}

function readBoundedRegularFile(filePath: string, maxBytes: number): string | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? '' : null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) {
    return null
  }
  if (st.size === 0) return ''
  try {
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    try {
      return readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

function readStoredEntries(filePath: string): Record<string, StoredSealedEntry> {
  const raw = readBoundedRegularFile(filePath, MAX_VAULT_BYTES)
  if (raw === null || raw === '') return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== INSTANCE_SECRETS_VAULT_SCHEMA || !isRecord(parsed.entries)) {
      return {}
    }
    const entries: Record<string, StoredSealedEntry> = {}
    for (const [name, row] of Object.entries(parsed.entries)) {
      if (!VALID_CREDENTIAL_NAME_RE.test(name) || !isRecord(row)) continue
      if (typeof row.ciphertextBase64 !== 'string' || row.ciphertextBase64 === '') continue
      const last4 = typeof row.last4 === 'string' ? row.last4 : '****'
      const updatedAt = typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString()
      entries[name] = { ciphertextBase64: row.ciphertextBase64, last4, updatedAt }
    }
    return entries
  } catch {
    return {}
  }
}

function writeStoredEntries(filePath: string, entries: Record<string, StoredSealedEntry>): boolean {
  const doc: SealedVaultDocument = {
    schemaVersion: INSTANCE_SECRETS_VAULT_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries,
  }
  return writeAtomicJson0600Fsync(filePath, doc).ok
}

function unquoteYamlScalar(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') return null
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      return typeof parsed === 'string' ? parsed : null
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  if (trimmed.startsWith('\'') && trimmed.endsWith('\'') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/gu, '\'')
  }
  const commentIdx = trimmed.indexOf(' #')
  return (commentIdx >= 0 ? trimmed.slice(0, commentIdx) : trimmed).trim()
}

export function createSealedCredentialStore(input: {
  readonly sageRoot: string
  readonly cipher: SafeStorageCipherPort | null
}): SealedCredentialStore {
  const filePath = join(input.sageRoot, DATA_FILES.authorityInstanceSecretsVault)

  const setSecret: SealedCredentialStore['setSecret'] = (name, plaintext) => {
    if (!VALID_CREDENTIAL_NAME_RE.test(name)) {
      return { ok: false, code: 'invalid-credential-name' }
    }
    if (typeof plaintext !== 'string' || plaintext.length < 8 || plaintext.length > 512 || /[\u0000-\u001f\u007f]/u.test(plaintext)) {
      return { ok: false, code: 'invalid-credential-value' }
    }
    if (!isCipherReady(input.cipher)) {
      return { ok: false, code: 'safe-storage-unavailable' }
    }
    try {
      const ciphertextBase64 = input.cipher.encryptString(plaintext).toString('base64')
      const last4 = redactLast4(plaintext)
      const entries = readStoredEntries(filePath)
      entries[name] = { ciphertextBase64, last4, updatedAt: new Date().toISOString() }
      if (!writeStoredEntries(filePath, entries)) {
        return { ok: false, code: 'persistence-unavailable' }
      }
      return { ok: true, last4 }
    } catch {
      return { ok: false, code: 'safe-storage-unavailable' }
    }
  }

  const getSecret: SealedCredentialStore['getSecret'] = (name) => {
    if (!VALID_CREDENTIAL_NAME_RE.test(name)) return null
    const entry = readStoredEntries(filePath)[name]
    if (entry === undefined) return null
    if (!isCipherReady(input.cipher)) return null
    try {
      const plain = input.cipher.decryptString(Buffer.from(entry.ciphertextBase64, 'base64'))
      return plain.length > 0 ? plain : null
    } catch {
      return null
    }
  }

  const hasSecret: SealedCredentialStore['hasSecret'] = (name) => {
    if (!VALID_CREDENTIAL_NAME_RE.test(name)) return false
    return Object.prototype.hasOwnProperty.call(readStoredEntries(filePath), name)
  }

  const deleteSecret: SealedCredentialStore['deleteSecret'] = (name) => {
    if (!VALID_CREDENTIAL_NAME_RE.test(name)) return false
    const entries = readStoredEntries(filePath)
    if (!Object.prototype.hasOwnProperty.call(entries, name)) return false
    delete entries[name]
    return writeStoredEntries(filePath, entries)
  }

  const listMetadata: SealedCredentialStore['listMetadata'] = () =>
    Object.entries(readStoredEntries(filePath)).map(([name, entry]) => ({
      name,
      last4: entry.last4,
      updatedAt: entry.updatedAt,
    }))

  const exportDecryptedEntries: SealedCredentialStore['exportDecryptedEntries'] = () => {
    const entries = Object.entries(readStoredEntries(filePath))
    if (entries.length === 0 || !isCipherReady(input.cipher)) return {}
    const out: Record<string, string> = {}
    for (const [name, entry] of entries) {
      try {
        const plain = input.cipher.decryptString(Buffer.from(entry.ciphertextBase64, 'base64'))
        if (plain.length > 0) out[name] = plain
      } catch {
        // Skip entries sealed by another OS keychain identity rather than failing boot.
      }
    }
    return out
  }

  const migrateAndScrubHarnessCredentialsYaml: SealedCredentialStore['migrateAndScrubHarnessCredentialsYaml'] = (harnessHome) => {
    const yamlPath = join(harnessHome, '.credentials.yaml')
    const raw = readBoundedRegularFile(yamlPath, MAX_HARNESS_CREDENTIALS_BYTES)
    if (raw === null || raw.trim() === '' || !isCipherReady(input.cipher)) return { migrated: 0, scrubbed: 0 }
    const keptLines: string[] = []
    let migrated = 0
    let scrubbed = 0
    for (const line of raw.split(/\r?\n/u)) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/u.exec(line)
      if (match === null) {
        keptLines.push(line)
        continue
      }
      const key = match[1]!
      const value = unquoteYamlScalar(match[2] ?? '')
      if (!hasSecret(key)) {
        if (value !== null && setSecret(key, value).ok) {
          migrated += 1
          scrubbed += 1
          continue
        }
        keptLines.push(line)
        continue
      }
      scrubbed += 1
    }
    if (scrubbed > 0) {
      const nextBody = keptLines.join('\n').trim()
      const payload = nextBody.length === 0
        ? '# Credentials sealed in Sage authority vault\n'
        : `${keptLines.join('\n').replace(/\n+$/u, '')}\n`
      writeAtomicBytes0600(yamlPath, payload)
    }
    return { migrated, scrubbed }
  }

  return {
    filePath,
    isAvailable: () => isCipherReady(input.cipher),
    setSecret,
    getSecret,
    hasSecret,
    deleteSecret,
    listMetadata,
    exportDecryptedEntries,
    migrateAndScrubHarnessCredentialsYaml,
  }
}

let activeSealedCredentialStore: SealedCredentialStore | null = null

export function setActiveSealedCredentialStore(store: SealedCredentialStore | null): void {
  activeSealedCredentialStore = store
}

export function getActiveSealedCredentialStore(): SealedCredentialStore | null {
  return activeSealedCredentialStore
}

export function createMainSealedCredentialWiring(input: {
  readonly sageRoot: string
  readonly harnessHome: string
  readonly cipher: SafeStorageCipherPort | null
  readonly callBridge: BridgeCaller
  readonly identitySession: () => unknown | null
  readonly stageBootCredentials?: (entries: Readonly<Record<string, string>>) => number
  readonly isHostActive?: () => boolean
}): {
  readonly sealedStore: SealedCredentialStore
  readonly credentialsPort: (request: { readonly action: 'describe' | 'set' | 'unset'; readonly name: string; readonly value?: string }) => Promise<CredentialOutcome>
  readonly credentialResolver: (name: string) => Promise<CredentialResolveOutcome>
  hydrateHostOnBoot(): Promise<{ readonly hydrated: number; readonly migrated: number; readonly scrubbed: number }>
} {
  const sealedStore = createSealedCredentialStore({ sageRoot: input.sageRoot, cipher: input.cipher })
  setActiveSealedCredentialStore(sealedStore)
  const credentialsPort = createCredentials(input.callBridge, input.identitySession, {
    sealedStore,
    harnessHome: input.harnessHome,
  })
  const credentialResolver = createCredentialResolver(input.callBridge, input.identitySession)
  return {
    sealedStore,
    credentialsPort,
    credentialResolver,
    async hydrateHostOnBoot() {
      const { migrated, scrubbed } = sealedStore.migrateAndScrubHarnessCredentialsYaml(input.harnessHome)
      const entries = sealedStore.exportDecryptedEntries()
      const count = Object.keys(entries).length
      if (count > 0) {
        if (input.stageBootCredentials !== undefined && (input.isHostActive === undefined || !input.isHostActive())) {
          const staged = input.stageBootCredentials(entries)
          return { hydrated: staged, migrated, scrubbed }
        }
        const answer = (await input.callBridge('credentials/hydrate', [{ entries }])) as BridgeAnswer
        if (!answer.ok) return { hydrated: 0, migrated, scrubbed }
      }
      return { hydrated: count, migrated, scrubbed }
    },
  }
}
