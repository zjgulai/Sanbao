/**
 * SANBAO-02: versioned, owner-scoped persistence envelope for commerce caches and outbound queues.
 *
 * Files under `$SAGE_ROOT/commerce/` store one `owners` map keyed by:
 *   - `sha256Hex(issuer + '|' + subject)` for a logged-in account;
 *   - `legacy-unowned` for pre-envelope legacy files (never silently assigned to a new login).
 *
 * Every read/write/flush resolves the current owner dynamically. A named owner can never read or
 * overwrite another owner's slot; other slots are preserved verbatim on write. Legacy old-schema
 * files are only readable in the unowned mode and are never auto-flushed.
 */
import { chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { isRecord } from '../../base/record.js'
import { sha256Hex } from '../../profile/digest.js'
import type { TokenVault } from '../authority/token-vault.js'

export const COMMERCE_OWNER_ENVELOPE_SCHEMA = 'sage.commerce.owner-envelope.v1' as const
export const COMMERCE_OWNER_ENVELOPE_VERSION = 1 as const
export const LEGACY_UNOWNED_OWNER_KEY = 'legacy-unowned' as const
export const MAX_OWNER_ENVELOPE_BYTES = 4 * 1024 * 1024

const HEX_64_RE = /^[0-9a-f]{64}$/u
let envelopeAtomicSeq = 0

export interface CommerceOwnerIdentity {
  readonly issuer: string
  readonly subject: string
}

export interface OwnerEnvelopeSlot {
  readonly schemaVersion: string
  readonly ownerKey: string
  readonly payload: unknown
}

export interface PersistedOwnerEnvelopeDocument {
  readonly schemaVersion: typeof COMMERCE_OWNER_ENVELOPE_SCHEMA
  readonly envelopeVersion: typeof COMMERCE_OWNER_ENVELOPE_VERSION
  readonly updatedAt: string
  readonly owners: Readonly<Record<string, OwnerEnvelopeSlot>>
}

export type OwnerEnvelopeRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'legacy'; readonly doc: unknown }
  | { readonly kind: 'envelope'; readonly doc: PersistedOwnerEnvelopeDocument }

export interface ResolvedCommerceOwner {
  readonly ownerKey: string
  /** True for a real logged-in OIDC/local owner (issuer + subject). */
  readonly named: boolean
  /** True when no named owner exists and operations target the legacy-unowned slot. */
  readonly legacyUnowned: boolean
}

/** `ownerKey = sha256(issuer + '|' + subject)`; never lowercased or truncated. */
export function computeCommerceOwnerKey(identity: CommerceOwnerIdentity): string {
  return sha256Hex(Buffer.from(`${identity.issuer}|${identity.subject}`, 'utf8'))
}

/** Resolve the current owner from the live token vault; OIDC verified claims are authoritative. */
export function ownerIdentityFromVault(
  vault: Pick<TokenVault, 'identitySession' | 'refreshMaterial'> | null | undefined,
): CommerceOwnerIdentity | null {
  if (vault === null || vault === undefined) return null
  const session = vault.identitySession()
  if (session === null) return null
  const claims = vault.refreshMaterial()?.verifiedClaims
  if (
    claims !== undefined
    && claims !== null
    && typeof claims.issuer === 'string'
    && claims.issuer.trim() !== ''
    && typeof claims.subject === 'string'
    && claims.subject.trim() !== ''
  ) {
    return { issuer: claims.issuer, subject: claims.subject }
  }
  // Trial/local-byok and test sessions may omit verifiedClaims; their identityHandle is still
  // issuer-scoped, so keep them isolated from OIDC accounts without attributing them to them.
  if (session.issuer.trim() !== '' && session.identityHandle.trim() !== '') {
    return { issuer: session.issuer, subject: session.identityHandle }
  }
  return null
}

export function resolveCommerceOwner(
  resolveOwner: (() => CommerceOwnerIdentity | null) | undefined,
): ResolvedCommerceOwner {
  const identity = resolveOwner?.() ?? null
  const named = identity !== null && identity.issuer.trim() !== '' && identity.subject.trim() !== ''
  if (!named) {
    return { ownerKey: LEGACY_UNOWNED_OWNER_KEY, named: false, legacyUnowned: true }
  }
  return { ownerKey: computeCommerceOwnerKey(identity), named: true, legacyUnowned: false }
}

function isValidOwnerKey(key: string): boolean {
  return key === LEGACY_UNOWNED_OWNER_KEY || HEX_64_RE.test(key)
}

function parseEnvelope(raw: unknown): PersistedOwnerEnvelopeDocument | null {
  if (!isRecord(raw) || raw.schemaVersion !== COMMERCE_OWNER_ENVELOPE_SCHEMA) return null
  if (raw.envelopeVersion !== COMMERCE_OWNER_ENVELOPE_VERSION || !isRecord(raw.owners) || typeof raw.updatedAt !== 'string') {
    return null
  }
  const owners: Record<string, OwnerEnvelopeSlot> = {}
  for (const [ownerKey, slot] of Object.entries(raw.owners)) {
    if (!isValidOwnerKey(ownerKey) || !isRecord(slot)) return null
    if (typeof slot.schemaVersion !== 'string' || slot.schemaVersion === '') return null
    if (!('payload' in slot)) return null
    owners[ownerKey] = {
      schemaVersion: slot.schemaVersion,
      ownerKey,
      payload: slot.payload,
    }
  }
  return {
    schemaVersion: COMMERCE_OWNER_ENVELOPE_SCHEMA,
    envelopeVersion: COMMERCE_OWNER_ENVELOPE_VERSION,
    updatedAt: raw.updatedAt,
    owners,
  }
}

export function readOwnerEnvelopeFile(filePath: string, maxBytes = MAX_OWNER_ENVELOPE_BYTES): OwnerEnvelopeRead {
  if (!existsSync(filePath)) return { kind: 'absent' }
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > maxBytes) return { kind: 'unreadable' }
    const fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(fd, 'utf8'))
    } finally {
      closeSync(fd)
    }
    if (isRecord(parsed) && parsed.schemaVersion === COMMERCE_OWNER_ENVELOPE_SCHEMA) {
      const envelope = parseEnvelope(parsed)
      return envelope === null ? { kind: 'unreadable' } : { kind: 'envelope', doc: envelope }
    }
    return { kind: 'legacy', doc: parsed }
  } catch {
    return { kind: 'unreadable' }
  }
}

export function readOwnerSlot(
  filePath: string,
  owner: ResolvedCommerceOwner,
  maxBytes = MAX_OWNER_ENVELOPE_BYTES,
): {
  readonly slot: OwnerEnvelopeSlot | null
  readonly legacyDoc: unknown
  readonly legacySchema: boolean
  readonly fileKind: OwnerEnvelopeRead['kind']
} {
  const read = readOwnerEnvelopeFile(filePath, maxBytes)
  if (read.kind === 'absent' || read.kind === 'unreadable') {
    return { slot: null, legacyDoc: null, legacySchema: false, fileKind: read.kind }
  }
  if (read.kind === 'envelope') {
    return {
      slot: read.doc.owners[owner.ownerKey] ?? null,
      legacyDoc: null,
      legacySchema: false,
      fileKind: 'envelope',
    }
  }
  // A pre-envelope legacy file is only visible in unowned mode; a named owner never inherits it.
  return {
    slot: null,
    legacyDoc: owner.named ? null : read.doc,
    legacySchema: !owner.named,
    fileKind: 'legacy',
  }
}

function writeEnvelope0600(filePath: string, payload: PersistedOwnerEnvelopeDocument): boolean {
  const dir = dirname(filePath)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const dirStat = lstatSync(dir)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false
    chmodSync(dir, 0o700)
    if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) return false
  } catch {
    return false
  }
  const serialized = `${JSON.stringify(payload, null, 2)}\n`
  if (Buffer.byteLength(serialized, 'utf8') > MAX_OWNER_ENVELOPE_BYTES) return false
  const partPath = `${filePath}.part-${String(process.pid)}-${String(++envelopeAtomicSeq)}`
  try {
    writeFileSync(partPath, serialized, { encoding: 'utf8', mode: 0o600 })
    chmodSync(partPath, 0o600)
    renameSync(partPath, filePath)
    chmodSync(filePath, 0o600)
    return true
  } catch {
    try { unlinkSync(partPath) } catch { /* best-effort cleanup */ }
    return false
  }
}

/**
 * Persist one owner's payload inside the versioned envelope, preserving every other owner slot.
 * A legacy old-schema file is preserved under `legacy-unowned` instead of being assigned to the
 * current owner. Unreadable/corrupt files are never overwritten.
 */
export function writeOwnerSlot(input: {
  readonly filePath: string
  readonly owner: ResolvedCommerceOwner
  readonly schemaVersion: string
  readonly payload: unknown
  readonly updatedAt: string
}): boolean {
  const read = readOwnerEnvelopeFile(input.filePath)
  let owners: Record<string, OwnerEnvelopeSlot>
  if (read.kind === 'unreadable') return false
  if (read.kind === 'absent') {
    owners = {}
  } else if (read.kind === 'envelope') {
    owners = { ...read.doc.owners }
  } else {
    const legacySchema = isRecord(read.doc) && typeof read.doc.schemaVersion === 'string'
      ? read.doc.schemaVersion
      : 'sage.commerce.legacy-unowned.v1'
    owners = {
      [LEGACY_UNOWNED_OWNER_KEY]: {
        schemaVersion: legacySchema,
        ownerKey: LEGACY_UNOWNED_OWNER_KEY,
        payload: read.doc,
      },
    }
  }
  owners[input.owner.ownerKey] = {
    schemaVersion: input.schemaVersion,
    ownerKey: input.owner.ownerKey,
    payload: input.payload,
  }
  const doc: PersistedOwnerEnvelopeDocument = {
    schemaVersion: COMMERCE_OWNER_ENVELOPE_SCHEMA,
    envelopeVersion: COMMERCE_OWNER_ENVELOPE_VERSION,
    updatedAt: input.updatedAt,
    owners,
  }
  return writeEnvelope0600(input.filePath, doc)
}

/** Relative directories holding transient session residue; never durable owner-scoped caches. */
export const SESSION_RESIDUE_CACHE_DIRS = [
  'cache',
  'pending-inputs',
  'attachments/adopt',
  'session-suggestions',
  'kickoff-planning',
  'scratch',
] as const
