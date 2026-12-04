/** BR-76: root maintenance transactions (RG14).
 *
 *  Mapping deletion keeps a fixed order: first a lock record that carries no raw subject,
 *  then the ciphertext. Deleting the mapping first would leave an unowned non-empty root in
 *  the gap. Re-entry with the same revision is idempotent; residue where the ciphertext is
 *  gone but the lock record is missing is `recovery-required` — never silently rewritten.
 *  Controlled recovery needs the lock held AND independent ownership proof; a backup owner
 *  is history, not proof. Real operations are approved separately.
 */

export type MappingDeletionPlan =
  | { readonly state: 'run', readonly steps: readonly ('write-lock-record' | 'clear-ciphertext')[] }
  | { readonly state: 'already-complete' }
  | { readonly state: 'recovery-required', readonly reason: string }

export function planMappingDeletion(input: {
  readonly revision: string
  readonly lockedRevision?: string
  readonly ciphertextPresent: boolean
}): MappingDeletionPlan {
  if (input.lockedRevision !== undefined && input.lockedRevision === input.revision && !input.ciphertextPresent) {
    return { state: 'already-complete' }
  }
  if (input.lockedRevision !== undefined && input.lockedRevision === input.revision) {
    // Lock record landed, ciphertext still there: re-entry finishes only the remaining step.
    return { state: 'run', steps: ['clear-ciphertext'] }
  }
  if (!input.ciphertextPresent) {
    // Ciphertext gone without its lock record: do not fabricate one (it could hide tampering).
    return { state: 'recovery-required', reason: 'ciphertext-missing-without-lock-record' }
  }
  return { state: 'run', steps: ['write-lock-record', 'clear-ciphertext'] }
}

export type RecoveryDecision =
  | { readonly state: 'allowed' }
  | { readonly state: 'refused', readonly code: 'recovery-lock-missing' | 'recovery-proof-missing' }

export function decideControlledRecovery(input: {
  readonly lockHeld: boolean
  readonly independentOwnershipProof: boolean
}): RecoveryDecision {
  if (!input.lockHeld) return { state: 'refused', code: 'recovery-lock-missing' }
  if (!input.independentOwnershipProof) return { state: 'refused', code: 'recovery-proof-missing' }
  return { state: 'allowed' }
}
