/** BR-70/78: first-launch owner binding for the canonical root.
 *
 *  2026-12-03 user decision: a formal root binds to a local device identity (no account,
 *  not portable), upgradeable later through the approved maintenance path. Existing installs
 *  have no owner record, so an absent record is written once here; anything unreadable or in a
 *  mixed state refuses startup and leaves the bytes untouched.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { writeRootOwner, readRootOwner, type RootOwnerRead } from '../authority/root-owner.js'

export type OwnerBootstrap =
  | { readonly state: 'ok', readonly owner: RootOwnerRead }
  | { readonly state: 'refused', readonly code: 'root-owner-invalid' | 'root-mixed-state' | 'owner-seal-unavailable' | 'owner-write-failed' }

export function ensureRootOwner(input: {
  readonly canonicalRoot: string
  readonly mode: 'formal' | 'trial'
  readonly sealIdentity: (plaintext: string) => string
}): OwnerBootstrap {
  const existing = readRootOwner(input.canonicalRoot, (path) => readFileSync(path, 'utf8'))
  if (existing.state === 'valid') {
    if (existing.owner.mode !== input.mode) return { state: 'refused', code: 'root-mixed-state' }
    return { state: 'ok', owner: existing }
  }
  if (existing.state === 'invalid') return { state: 'refused', code: 'root-owner-invalid' }
  if (existing.state === 'mixed') return { state: 'refused', code: 'root-mixed-state' }
  const written = writeRootOwner({
    canonicalRoot: input.canonicalRoot,
    mode: input.mode,
    identity: `device:${randomUUID()}`,
    existing,
    ports: { sealIdentity: input.sealIdentity },
  })
  if (written.state !== 'written') {
    return {
      state: 'refused',
      code: written.code === 'owner-mixed-state' ? 'root-mixed-state'
        : written.code === 'owner-seal-unavailable' ? 'owner-seal-unavailable'
          : written.code === 'owner-mode-conflict' ? 'root-mixed-state' : 'owner-write-failed',
    }
  }
  return { state: 'ok', owner: { state: 'valid', owner: written.owner } }
}

export type OwnerBootDecision = OwnerBootstrap | { readonly state: 'deferred', readonly code: 'owner-seal-unavailable' }

/** Packaged builds fail closed without OS sealing; unsigned dev builds defer the owner record
 *  rather than refuse every launch, and record that fact as `deferred`. */
export function ensureRootOwnerAtBoot(input: {
  readonly canonicalRoot: string
  readonly mode: 'formal' | 'trial'
  readonly isPackaged: boolean
  readonly sealIdentity: (plaintext: string) => string
}): OwnerBootDecision {
  // Never ask the OS for sealing material in an unsigned build: on macOS the request itself raises
  // the keychain dialog (and blocks the window) in any HOME without the app's keychain item.
  if (!input.isPackaged) return { state: 'deferred', code: 'owner-seal-unavailable' }
  return ensureRootOwner({ canonicalRoot: input.canonicalRoot, mode: input.mode, sealIdentity: input.sealIdentity })
}
