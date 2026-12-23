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
import { quarantineCorruptFile, writeAtomicBytes0600, writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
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
  setSecret(name: string, plaintext: string): { readonly ok: true; readonly last4: string } | { readonly ok: false; readonly code: 'safe-storage-unavailable' | 'vault-corrupt' | 'invalid-credential-name' | 'invalid-credential-value' | 'persistence-unavailable' }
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

type BoundedFileRead =
  | { readonly state: 'absent' }
  | { readonly state: 'read'; readonly raw: string }
  | { readonly state: 'corrupt' }

function readBoundedRegularFileStatus(filePath: string, maxBytes: number): BoundedFileRead {
  let st
  try {
    st = lstatSync(filePath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'absent' }
      : { state: 'corrupt' }
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > maxBytes) {
    return { state: 'corrupt' }
  }
  try {
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    try {
      return { state: 'read', raw: readFileSync(fd, 'utf8') }
    } finally {
      closeSync(fd)
    }
  } catch {
    return { state: 'corrupt' }
  }
}

function readBoundedRegularFile(filePath: string, maxBytes: number): string | null {
  const result = readBoundedRegularFileStatus(filePath, maxBytes)
  if (result.state === 'absent') return ''
  return result.state === 'read' ? result.raw : null
}

type StoredEntriesRead =
  | { readonly state: 'absent' }
  | { readonly state: 'read'; readonly entries: Record<string, StoredSealedEntry> }
  | { readonly state: 'corrupt' }

function readStoredEntries(filePath: string): StoredEntriesRead {
  const raw = readBoundedRegularFileStatus(filePath, MAX_VAULT_BYTES)
  if (raw.state === 'absent') return { state: 'absent' }
  if (raw.state === 'corrupt') return { state: 'corrupt' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.raw)
  } catch {
    return { state: 'corrupt' }
  }
  if (!isRecord(parsed) || parsed.schemaVersion !== INSTANCE_SECRETS_VAULT_SCHEMA || !isRecord(parsed.entries)) {
    return { state: 'corrupt' }
  }
  const entries: Record<string, StoredSealedEntry> = {}
  for (const [name, row] of Object.entries(parsed.entries)) {
    // A malformed row is never dropped: dropping it on the next write would delete a key.
    if (!VALID_CREDENTIAL_NAME_RE.test(name) || !isRecord(row)) return { state: 'corrupt' }
    if (typeof row.ciphertextBase64 !== 'string' || row.ciphertextBase64 === '') return { state: 'corrupt' }
    const last4 = typeof row.last4 === 'string' ? row.last4 : '****'
    const updatedAt = typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString()
    entries[name] = { ciphertextBase64: row.ciphertextBase64, last4, updatedAt }
  }
  return { state: 'read', entries }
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
  let corruptLatched = false

  // Detects corruption once, quarantines the original bytes to `.corrupt-*`, and latches so a
  // later write can never silently create an empty vault that hides the missing keys.
  const readEntries = (): StoredEntriesRead => {
    if (corruptLatched) return { state: 'corrupt' }
    const result = readStoredEntries(filePath)
    if (result.state === 'corrupt') {
      corruptLatched = true
      quarantineCorruptFile(filePath)
    }
    return result
  }
  const entriesOf = (result: StoredEntriesRead): Record<string, StoredSealedEntry> =>
    result.state === 'read' ? result.entries : {}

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
    const existing = readEntries()
    if (existing.state === 'corrupt') {
      return { ok: false, code: 'vault-corrupt' }
    }
    try {
      const ciphertextBase64 = input.cipher.encryptString(plaintext).toString('base64')
      const last4 = redactLast4(plaintext)
      const entries = { ...entriesOf(existing) }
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
    const entry = entriesOf(readEntries())[name]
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
    return Object.prototype.hasOwnProperty.call(entriesOf(readEntries()), name)
  }

  const deleteSecret: SealedCredentialStore['deleteSecret'] = (name) => {
    if (!VALID_CREDENTIAL_NAME_RE.test(name)) return false
    const read = readEntries()
    if (read.state === 'corrupt') return false
    const entries = { ...entriesOf(read) }
    if (!Object.prototype.hasOwnProperty.call(entries, name)) return false
    delete entries[name]
    return writeStoredEntries(filePath, entries)
  }

  const listMetadata: SealedCredentialStore['listMetadata'] = () =>
    Object.entries(entriesOf(readEntries())).map(([name, entry]) => ({
      name,
      last4: entry.last4,
      updatedAt: entry.updatedAt,
    }))

  const exportDecryptedEntries: SealedCredentialStore['exportDecryptedEntries'] = () => {
    const entries = Object.entries(entriesOf(readEntries()))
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
    // A corrupt vault must leave the original YAML and its bytes untouched.
    const vaultRead = readEntries()
    if (vaultRead.state === 'corrupt') return { migrated: 0, scrubbed: 0 }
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
        if (value !== null) {
          const setResult = setSecret(key, value)
          if (!setResult.ok && setResult.code === 'vault-corrupt') {
            return { migrated: 0, scrubbed: 0 }
          }
          if (setResult.ok) {
            migrated += 1
            scrubbed += 1
            continue
          }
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
