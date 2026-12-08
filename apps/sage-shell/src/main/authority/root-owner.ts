/** BR-70 (RG08): the canonical root's owner record, written as one atomic transaction.
 *
 *  The record is `root-owner.json` (schema `sage.root-owner.v1`). The owner identity itself is
 *  sealed by the injected `sealIdentity` port — this module never sees plaintext on disk and
 *  never depends on Electron directly, so the transaction is unit-testable with synthetic ports.
 *
 *  Failure rules (BR-59/§3): a seal or atomic-write failure leaves NO record and answers a named
 *  failure; an unreadable/malformed record is residue and stays where it is; a record whose mode
 *  disagrees with the trial marker in the same root is a mixed state and refuses activation.
 */
import { lstatSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { readTrialRootMarker } from '../../profile/trial-root-marker.js'
import { quarantineCorruptFile, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

export const ROOT_OWNER_FILE = 'root-owner.json'
export const ROOT_OWNER_SCHEMA = 'sage.root-owner.v1'

export type RootOwnerMode = 'formal' | 'trial'

export interface RootOwnerRecord {
  readonly schemaVersion: typeof ROOT_OWNER_SCHEMA
  readonly mode: RootOwnerMode
  /** Ciphertext produced by the injected seal port; never a raw identity. */
  readonly sealedIdentity: string
  readonly createdAt: string
}

export type RootOwnerRead =
  | { readonly state: 'absent' }
  | { readonly state: 'valid', readonly owner: RootOwnerRecord }
  | { readonly state: 'invalid', readonly reason: string }
  | { readonly state: 'mixed', readonly reason: string }

export type RootOwnerWrite =
  | { readonly state: 'written', readonly owner: RootOwnerRecord }
  | { readonly state: 'refused', readonly code: 'owner-mode-conflict' | 'owner-seal-unavailable' | 'owner-write-failed' | 'owner-mixed-state' }

export interface RootOwnerPorts {
  /** OS-backed sealing (safeStorage / vault). Throwing means "cipher unavailable", not "store plaintext". */
  readonly sealIdentity: (plaintext: string) => string
}

export function rootOwnerPath(canonicalRoot: string): string {
  return join(canonicalRoot, ROOT_OWNER_FILE)
}

function parseOwner(raw: string): RootOwnerRecord | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object') return null
  const record = parsed as Partial<RootOwnerRecord>
  if (record.schemaVersion !== ROOT_OWNER_SCHEMA) return null
  if (record.mode !== 'formal' && record.mode !== 'trial') return null
  if (typeof record.sealedIdentity !== 'string' || record.sealedIdentity === '') return null
  if (typeof record.createdAt !== 'string' || Number.isNaN(Date.parse(record.createdAt))) return null
  return record as RootOwnerRecord
}

/** Read the owner record and compare it with the trial marker in the same root. */
export function readRootOwner(canonicalRoot: string, readFile: (path: string) => string): RootOwnerRead {
  let raw: string
  try {
    raw = readFile(rootOwnerPath(canonicalRoot))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'absent' }
    return { state: 'invalid', reason: 'unreadable' }
  }
  const owner = parseOwner(raw)
  if (owner === null) return { state: 'invalid', reason: 'malformed' }
  const marker = readTrialRootMarker(canonicalRoot)
  if (marker.state === 'invalid') return { state: 'mixed', reason: `trial-marker-${marker.reason}` }
  if (owner.mode === 'formal' && marker.state === 'trial') return { state: 'mixed', reason: 'formal-owner-with-trial-marker' }
  return { state: 'valid', owner }
}

/**
 * Write the owner record as one transaction. `existing` is what {@link readRootOwner} answered;
 * callers pass it so a conflicting mode or mixed state is refused before any byte is written.
 */
export function writeRootOwner(input: {
  readonly canonicalRoot: string
  readonly mode: RootOwnerMode
  readonly identity: string
  readonly existing: RootOwnerRead
  readonly ports: RootOwnerPorts
  readonly now?: () => string
}): RootOwnerWrite {
  if (input.existing.state === 'mixed') return { state: 'refused', code: 'owner-mixed-state' }
  if (input.existing.state === 'valid' && input.existing.owner.mode !== input.mode) {
    return { state: 'refused', code: 'owner-mode-conflict' }
  }
  const marker = readTrialRootMarker(input.canonicalRoot)
  if (marker.state === 'invalid') return { state: 'refused', code: 'owner-mixed-state' }
  if (input.mode === 'formal' && marker.state === 'trial') return { state: 'refused', code: 'owner-mixed-state' }

  let sealedIdentity: string
  try {
    sealedIdentity = input.ports.sealIdentity(input.identity)
  } catch {
    return { state: 'refused', code: 'owner-seal-unavailable' }
  }
  if (typeof sealedIdentity !== 'string' || sealedIdentity === '') {
    return { state: 'refused', code: 'owner-seal-unavailable' }
  }
  const owner: RootOwnerRecord = {
    schemaVersion: ROOT_OWNER_SCHEMA,
    mode: input.mode,
    sealedIdentity,
    createdAt: (input.now ?? (() => new Date().toISOString()))(),
  }
  const result = writeAtomicJson0600(rootOwnerPath(input.canonicalRoot), owner)
  if (!result.ok) return { state: 'refused', code: 'owner-write-failed' }
  return { state: 'written', owner }
}

/** Residue helper: an invalid record is moved aside by the shared quarantine, never rewritten. */
export function quarantineInvalidRootOwner(canonicalRoot: string): void {
  const path = rootOwnerPath(canonicalRoot)
  try {
    lstatSync(path)
  } catch {
    return
  }
  quarantineCorruptFile(path)
}

const ADMISSIBLE_UNSEALED_IDENTITY = /^(?:device:[A-Za-z0-9._:-]{1,200}|[^\s|\u0000-\u001f\u007f]+\|[^\s|\u0000-\u001f\u007f]+|[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255})$/u

export type RootOwnerSealVerification =
  | { readonly ok: true; readonly identity: string }
  | { readonly ok: false; readonly reason: 'owner-unseal-failed' | 'owner-identity-malformed' }

/** BR-58 / O15: verify OS cipher can unseal `sealedIdentity` to a non-empty valid owner subject. */
export function verifyRootOwnerSeal(
  owner: Pick<RootOwnerRecord, 'sealedIdentity'>,
  unsealIdentity: (sealed: string) => string,
): RootOwnerSealVerification {
  let plaintext: string
  try {
    plaintext = unsealIdentity(owner.sealedIdentity)
  } catch {
    return { ok: false, reason: 'owner-unseal-failed' }
  }
  if (
    typeof plaintext !== 'string'
    || plaintext === ''
    || plaintext.includes('\uFFFD')
    || !ADMISSIBLE_UNSEALED_IDENTITY.test(plaintext)
  ) {
    return { ok: false, reason: 'owner-identity-malformed' }
  }
  return { ok: true, identity: plaintext }
}

/** BR-76: remove `root-owner.json` only through the single-writer owner module after lock write. */
export function clearRootOwnerFile(
  canonicalRoot: string,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const path = rootOwnerPath(canonicalRoot)
  try {
    unlinkSync(path)
    return { ok: true }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true }
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}
