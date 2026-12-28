/**
 * Wave D8.5 (69b): Persistent workspace security lock store (`0600` atomic JSON).
 *
 * Security invariants:
 * - Persists lock state (`locked`, `reason`, `lockedAt`) under `$SAGE_ROOT/security/workspace-lock.json`
 *   so reloading the window never bypasses an active lock.
 * - Passphrases are stored strictly as salted scrypt digests (`passphraseSalt` + `passphraseHash`)
 *   and verified with `timingSafeEqual`. Plaintext passphrases never hit disk, responses, or logs.
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

const LOCK_SCHEMA = 'sage.workspace-lock.v1'
const SCRYPT_KEYLEN = 64
const MIN_PASSPHRASE_LENGTH = 4
const MAX_PASSPHRASE_LENGTH = 256

interface PersistedWorkspaceLock {
  readonly schema: typeof LOCK_SCHEMA
  readonly locked: boolean
  readonly reason: string | null
  readonly lockedAt: string | null
  readonly updatedAt: string
  readonly passphraseSalt: string | null
  readonly passphraseHash: string | null
}

export interface WorkspaceLockView {
  readonly locked: boolean
  readonly reason: string | null
  readonly lockedAt: string | null
  readonly hasPassphrase: boolean
}

export type WorkspaceLockRequest = {
  readonly kind: 'workspace-lock'
  readonly op: 'read' | 'lock' | 'unlock' | 'set-passphrase'
  readonly reason?: string
  readonly passphrase?: string
  readonly currentPassphrase?: string
}

export type WorkspaceLockOutcome =
  | { readonly ok: true; readonly savedAt: string; readonly workspaceLock: WorkspaceLockView }
  | { readonly ok: false; readonly reason: 'workspace-lock-passphrase-required' | 'workspace-lock-passphrase-too-short' | 'workspace-lock-invalid-passphrase' | 'workspace-lock-store-unavailable' }

export function workspaceLockPath(root: string): string {
  return join(root, DATA_FILES.securityWorkspaceLock)
}

function hashPassphrase(passphrase: string, saltHex: string): string {
  return scryptSync(passphrase, Buffer.from(saltHex, 'hex'), SCRYPT_KEYLEN).toString('hex')
}

function verifyPassphrase(passphrase: string, saltHex: string, expectedHashHex: string): boolean {
  try {
    const actual = Buffer.from(hashPassphrase(passphrase, saltHex), 'hex')
    const expected = Buffer.from(expectedHashHex, 'hex')
    if (actual.length !== expected.length || actual.length === 0) return false
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

function defaultState(nowIso: string): PersistedWorkspaceLock {
  return {
    schema: LOCK_SCHEMA,
    locked: false,
    reason: null,
    lockedAt: null,
    updatedAt: nowIso,
    passphraseSalt: null,
    passphraseHash: null,
  }
}

function readPersisted(root: string, nowIso: string): PersistedWorkspaceLock {
  const file = workspaceLockPath(root)
  if (!existsSync(file)) return defaultState(nowIso)
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(parsed) || parsed.schema !== LOCK_SCHEMA) return defaultState(nowIso)
    const locked = parsed.locked === true
    const reason = typeof parsed.reason === 'string' && parsed.reason.trim() !== '' ? parsed.reason.trim().slice(0, 64) : null
    const lockedAt = typeof parsed.lockedAt === 'string' && parsed.lockedAt.trim() !== '' ? parsed.lockedAt.trim().slice(0, 64) : null
    const updatedAt = typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim() !== '' ? parsed.updatedAt.trim().slice(0, 64) : nowIso
    const salt = typeof parsed.passphraseSalt === 'string' && /^[0-9a-f]{32}$/u.test(parsed.passphraseSalt) ? parsed.passphraseSalt : null
    const hash = typeof parsed.passphraseHash === 'string' && /^[0-9a-f]{128}$/u.test(parsed.passphraseHash) ? parsed.passphraseHash : null
    return {
      schema: LOCK_SCHEMA,
      locked,
      reason: locked ? (reason ?? 'manual') : null,
      lockedAt: locked ? (lockedAt ?? updatedAt) : null,
      updatedAt,
      passphraseSalt: salt !== null && hash !== null ? salt : null,
      passphraseHash: salt !== null && hash !== null ? hash : null,
    }
  } catch {
    return defaultState(nowIso)
  }
}

function toView(state: PersistedWorkspaceLock): WorkspaceLockView {
  return {
    locked: state.locked,
    reason: state.reason,
    lockedAt: state.lockedAt,
    hasPassphrase: state.passphraseSalt !== null && state.passphraseHash !== null,
  }
}

export function readWorkspaceLockView(root: string): WorkspaceLockView {
  return toView(readPersisted(root, new Date().toISOString()))
}

function writePersisted(root: string, next: PersistedWorkspaceLock): boolean {
  return writeAtomicJson0600(workspaceLockPath(root), next).ok
}

export function handleWorkspaceLockRequest(
  root: string,
  request: WorkspaceLockRequest,
  now: () => string = () => new Date().toISOString(),
): WorkspaceLockOutcome {
  const nowIso = now()
  const current = readPersisted(root, nowIso)

  if (request.op === 'read') {
    return { ok: true, savedAt: current.updatedAt, workspaceLock: toView(current) }
  }

  if (request.op === 'set-passphrase') {
    const nextPass = typeof request.passphrase === 'string' ? request.passphrase : ''
    if (nextPass.trim() === '') return { ok: false, reason: 'workspace-lock-passphrase-required' }
    if (nextPass.length < MIN_PASSPHRASE_LENGTH || nextPass.length > MAX_PASSPHRASE_LENGTH) {
      return { ok: false, reason: 'workspace-lock-passphrase-too-short' }
    }
    if (current.passphraseSalt !== null && current.passphraseHash !== null) {
      const curPass = typeof request.currentPassphrase === 'string' ? request.currentPassphrase : ''
      if (curPass === '' || !verifyPassphrase(curPass, current.passphraseSalt, current.passphraseHash)) {
        return { ok: false, reason: 'workspace-lock-invalid-passphrase' }
      }
    }
    const salt = randomBytes(16).toString('hex')
    const hash = hashPassphrase(nextPass, salt)
    const next: PersistedWorkspaceLock = {
      ...current,
      updatedAt: nowIso,
      passphraseSalt: salt,
      passphraseHash: hash,
    }
    if (!writePersisted(root, next)) return { ok: false, reason: 'workspace-lock-store-unavailable' }
    return { ok: true, savedAt: nowIso, workspaceLock: toView(next) }
  }

  if (request.op === 'lock') {
    const reason = typeof request.reason === 'string' && request.reason.trim() !== '' ? request.reason.trim().slice(0, 64) : 'manual'
    let passphraseSalt = current.passphraseSalt
    let passphraseHash = current.passphraseHash
    if (typeof request.passphrase === 'string' && request.passphrase !== '') {
      if (request.passphrase.length < MIN_PASSPHRASE_LENGTH || request.passphrase.length > MAX_PASSPHRASE_LENGTH) {
        return { ok: false, reason: 'workspace-lock-passphrase-too-short' }
      }
      if (passphraseSalt === null || passphraseHash === null) {
        passphraseSalt = randomBytes(16).toString('hex')
        passphraseHash = hashPassphrase(request.passphrase, passphraseSalt)
      }
    }
    const next: PersistedWorkspaceLock = {
      schema: LOCK_SCHEMA,
      locked: true,
      reason,
      lockedAt: nowIso,
      updatedAt: nowIso,
      passphraseSalt,
      passphraseHash,
    }
    if (!writePersisted(root, next)) return { ok: false, reason: 'workspace-lock-store-unavailable' }
    return { ok: true, savedAt: nowIso, workspaceLock: toView(next) }
  }

  // op === 'unlock'
  const candidate = typeof request.passphrase === 'string' ? request.passphrase : ''
  if (current.passphraseSalt !== null && current.passphraseHash !== null) {
    if (candidate === '') return { ok: false, reason: 'workspace-lock-passphrase-required' }
    if (!verifyPassphrase(candidate, current.passphraseSalt, current.passphraseHash)) {
      return { ok: false, reason: 'workspace-lock-invalid-passphrase' }
    }
  } else if (candidate.trim() === '') {
    return { ok: false, reason: 'workspace-lock-passphrase-required' }
  }
  const next: PersistedWorkspaceLock = {
    ...current,
    locked: false,
    reason: null,
    lockedAt: null,
    updatedAt: nowIso,
  }
  if (!writePersisted(root, next)) return { ok: false, reason: 'workspace-lock-store-unavailable' }
  return { ok: true, savedAt: nowIso, workspaceLock: toView(next) }
}
