/**
 * Main-owned `safeStorage`-sealed credential vault for Universal MCP Connectors (MCP-HOST-01).
 *
 * Security invariants:
 * - Plaintext credentials NEVER touch disk. If `cipher` is absent or `isEncryptionAvailable()` is false,
 *   secret persistence fails closed (`safe-storage-unavailable`).
 * - Vault file and parent directory enforce strict `0700` dir / `0600` file permissions via
 *   `writeAtomicJson0600Fsync` (tmp + fsync + rename) and `O_NOFOLLOW` symlink rejection on read.
 */
import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { SECRET_PLACEHOLDER_EXACT_RE, SECRET_REF_ID_RE, type UniversalConnectorRecord } from '../../base/mcp-universal-contract.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { SafeStorageCipherPort } from '../authority/token-vault-persistence.js'

const { O_NOFOLLOW, O_RDONLY } = constants
const MAX_VAULT_BYTES = 1024 * 1024

export const CONNECTOR_SECRETS_VAULT_SCHEMA = 'sage.connectors.secrets.sealed.v1'

interface SealedVaultEnvelope {
  readonly schemaVersion: typeof CONNECTOR_SECRETS_VAULT_SCHEMA
  readonly updatedAt: string
  readonly entries: Record<string, string>
}

export type VaultWriteOutcome =
  | { readonly ok: true; readonly refId: string }
  | { readonly ok: false; readonly code: 'safe-storage-unavailable' | 'invalid-secret-ref' | 'invalid-secret-value' | 'persistence-unavailable' }

export interface ConnectorSecretVault {
  readonly filePath: string
  setSecret(refId: string, plaintext: string): VaultWriteOutcome
  getSecret(refId: string): string | null
  hasSecret(refId: string): boolean
  deleteSecret(refId: string): boolean
  listSecretRefs(): readonly string[]
  allSecretValuesForRedaction(): readonly string[]
  resolveRecordSecrets(record: UniversalConnectorRecord): {
    readonly headers: Record<string, string>
    readonly env: Record<string, string>
    readonly secretValues: readonly string[]
    readonly missingRefs: readonly string[]
  }
}

export function connectorSecretVaultPath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.connectorsSecretVault)
}

function isCipherReady(cipher: SafeStorageCipherPort | null): cipher is SafeStorageCipherPort {
  if (cipher === null) return false
  try {
    return cipher.isEncryptionAvailable() === true
  } catch {
    return false
  }
}

function readVaultEntries(filePath: string): Record<string, string> | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_VAULT_BYTES) {
    return null
  }
  let raw: string
  try {
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    try {
      raw = readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== CONNECTOR_SECRETS_VAULT_SCHEMA || !isRecord(parsed.entries)) {
      return null
    }
    const entries: Record<string, string> = {}
    for (const [key, val] of Object.entries(parsed.entries)) {
      if (SECRET_REF_ID_RE.test(key) && typeof val === 'string' && val.length > 0) {
        entries[key] = val
      }
    }
    return entries
  } catch {
    return null
  }
}

function writeVaultEntries(filePath: string, entries: Record<string, string>, nowIso: string): boolean {
  const dir = dirname(filePath)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
  } catch {
    return false
  }
  const envelope: SealedVaultEnvelope = {
    schemaVersion: CONNECTOR_SECRETS_VAULT_SCHEMA,
    updatedAt: nowIso,
    entries,
  }
  const written = writeAtomicJson0600Fsync(filePath, envelope)
  if (!written.ok) return false
  try {
    chmodSync(filePath, 0o600)
  } catch {
    return false
  }
  return true
}

export function createConnectorSecretVault(options: {
  readonly sageRoot: string
  readonly cipher: SafeStorageCipherPort | null
  readonly now?: () => string
}): ConnectorSecretVault {
  const filePath = connectorSecretVaultPath(options.sageRoot)
  const now = options.now ?? (() => new Date().toISOString())

  const decryptEntry = (cipherBase64: string): string | null => {
    if (!isCipherReady(options.cipher)) return null
    try {
      const buf = Buffer.from(cipherBase64, 'base64')
      if (buf.byteLength === 0) return null
      const plain = options.cipher.decryptString(buf)
      return typeof plain === 'string' && plain.length > 0 ? plain : null
    } catch {
      return null
    }
  }

  return {
    filePath,

    setSecret(refId, plaintext) {
      if (!SECRET_REF_ID_RE.test(refId)) {
        return { ok: false, code: 'invalid-secret-ref' }
      }
      if (typeof plaintext !== 'string' || plaintext.length === 0 || plaintext.includes('\u0000')) {
        return { ok: false, code: 'invalid-secret-value' }
      }
      if (!isCipherReady(options.cipher)) {
        return { ok: false, code: 'safe-storage-unavailable' }
      }
      let encrypted: Buffer
      try {
        encrypted = options.cipher.encryptString(plaintext)
      } catch {
        return { ok: false, code: 'safe-storage-unavailable' }
      }
      if (!Buffer.isBuffer(encrypted) || encrypted.byteLength === 0) {
        return { ok: false, code: 'safe-storage-unavailable' }
      }
      const existing = readVaultEntries(filePath)
      if (existing === null) {
        return { ok: false, code: 'persistence-unavailable' }
      }
      const nextEntries: Record<string, string> = {
        ...existing,
        [refId]: encrypted.toString('base64'),
      }
      if (!writeVaultEntries(filePath, nextEntries, now())) {
        return { ok: false, code: 'persistence-unavailable' }
      }
      return { ok: true, refId }
    },

    getSecret(refId) {
      if (!SECRET_REF_ID_RE.test(refId)) return null
      const entries = readVaultEntries(filePath)
      if (entries === null) return null
      const cipherBase64 = entries[refId]
      if (typeof cipherBase64 !== 'string') return null
      return decryptEntry(cipherBase64)
    },

    hasSecret(refId) {
      if (!SECRET_REF_ID_RE.test(refId)) return false
      const entries = readVaultEntries(filePath)
      return entries !== null && typeof entries[refId] === 'string' && entries[refId]!.length > 0
    },

    deleteSecret(refId) {
      if (!SECRET_REF_ID_RE.test(refId)) return false
      const entries = readVaultEntries(filePath)
      if (entries === null || !Object.hasOwn(entries, refId)) return false
      const nextEntries: Record<string, string> = { ...entries }
      delete nextEntries[refId]
      return writeVaultEntries(filePath, nextEntries, now())
    },

    listSecretRefs() {
      const entries = readVaultEntries(filePath)
      if (entries === null) return []
      return Object.keys(entries).sort((a, b) => a.localeCompare(b, 'en'))
    },

    allSecretValuesForRedaction() {
      const entries = readVaultEntries(filePath)
      if (entries === null) return []
      const values: string[] = []
      for (const cipherBase64 of Object.values(entries)) {
        const plain = decryptEntry(cipherBase64)
        if (plain !== null) values.push(plain)
      }
      return values
    },

    resolveRecordSecrets(record) {
      const headers: Record<string, string> = {}
      const resolvedEnv: Record<string, string> = {}
      const secretValues: string[] = []
      const missingRefs: string[] = []

      const resolveTemplate = (rawVal: string): string => {
        const exact = SECRET_PLACEHOLDER_EXACT_RE.exec(rawVal.trim())
        if (exact !== null && exact[2] !== undefined) {
          const refId = exact[2]
          const plain = this.getSecret(refId)
          if (plain === null) {
            missingRefs.push(refId)
            return rawVal
          }
          secretValues.push(plain)
          const prefix = exact[1] ?? ''
          // Avoid double "Bearer Bearer ..." if vaulted token already starts with Bearer.
          if (prefix !== '' && /^Bearer\s+/iu.test(plain)) {
            return plain
          }
          return `${prefix}${plain}`
        }
        return rawVal.replace(/\{\{secret:(mcp_[a-z0-9_]{2,80})\}\}/gu, (full, refId: string) => {
          const plain = this.getSecret(refId)
          if (plain === null) {
            missingRefs.push(refId)
            return full
          }
          secretValues.push(plain)
          return plain
        })
      }

      if (record.headers !== undefined) {
        for (const [key, val] of Object.entries(record.headers)) {
          headers[key] = resolveTemplate(val)
        }
      }
      if (record.env !== undefined) {
        for (const [key, val] of Object.entries(record.env)) {
          resolvedEnv[key] = resolveTemplate(val)
        }
      }

      return {
        headers,
        env: resolvedEnv,
        secretValues: [...new Set(secretValues)],
        missingRefs: [...new Set(missingRefs)],
      }
    },
  }
}
