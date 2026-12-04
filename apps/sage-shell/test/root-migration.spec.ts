import { describe, expect, it } from 'vitest'

import { decideControlledRecovery, planMappingDeletion } from '../src/main/shell/root-migration.js'
import { decideRollbackTarget } from '../src/main/shell/rollback-guard.js'
import { planRootActivation } from '../src/main/shell/root-activation.js'

describe('BR-76 mapping deletion order', () => {
  it('writes the lock record before clearing the ciphertext', () => {
    expect(planMappingDeletion({ revision: 'r1', ciphertextPresent: true })).toEqual({
      state: 'run',
      steps: ['write-lock-record', 'clear-ciphertext'],
    })
  })

  it('re-enters idempotently and finishes only the remaining step', () => {
    expect(planMappingDeletion({ revision: 'r1', lockedRevision: 'r1', ciphertextPresent: true })).toMatchObject({ state: 'run', steps: ['clear-ciphertext'] })
    expect(planMappingDeletion({ revision: 'r1', lockedRevision: 'r1', ciphertextPresent: false })).toEqual({ state: 'already-complete' })
  })

  it('turns ciphertext-without-lock-record into recovery, never a fabricated record', () => {
    expect(planMappingDeletion({ revision: 'r1', ciphertextPresent: false })).toEqual({
      state: 'recovery-required',
      reason: 'ciphertext-missing-without-lock-record',
    })
  })

  it('requires the lock and independent proof for controlled recovery', () => {
    expect(decideControlledRecovery({ lockHeld: false, independentOwnershipProof: true })).toEqual({ state: 'refused', code: 'recovery-lock-missing' })
    expect(decideControlledRecovery({ lockHeld: true, independentOwnershipProof: false })).toEqual({ state: 'refused', code: 'recovery-proof-missing' })
    expect(decideControlledRecovery({ lockHeld: true, independentOwnershipProof: true })).toEqual({ state: 'allowed' })
  })
})

describe('BR-77 rollback target guard compatibility', () => {
  it('accepts only a target that reads the owner record and holds the root lock', () => {
    expect(decideRollbackTarget({ version: '0.2.2', readsRootOwner: true, holdsRootLock: true })).toEqual({ state: 'compatible', version: '0.2.2' })
    expect(decideRollbackTarget({ version: '0.2.1', readsRootOwner: true, holdsRootLock: false })).toEqual({
      state: 'refused', code: 'target-lacks-root-guard', missing: ['root-lock'],
    })
    expect(decideRollbackTarget({ version: '0.2.0', readsRootOwner: false, holdsRootLock: false })).toEqual({
      state: 'refused', code: 'target-lacks-root-guard', missing: ['root-owner', 'root-lock'],
    })
  })
})

describe('BR-78 activation assembly', () => {
  it('activates only proven shapes and refuses everything else by name', () => {
    expect(planRootActivation({ shape: 'formal', owner: 'valid' })).toMatchObject({ state: 'activate' })
    expect(planRootActivation({ shape: 'ordinary', owner: 'absent' })).toMatchObject({ state: 'activate' })
    expect(planRootActivation({ shape: 'trial', owner: 'valid' })).toMatchObject({ state: 'activate' })
    expect(planRootActivation({ shape: 'migration-required', owner: 'absent' })).toEqual({ state: 'refuse', code: 'root-migration-required' })
    expect(planRootActivation({ shape: 'legacy-unbound', owner: 'absent' })).toEqual({ state: 'refuse', code: 'root-migration-required' })
    expect(planRootActivation({ shape: 'legacy-unbound', owner: 'valid' })).toMatchObject({ state: 'activate' })
    expect(planRootActivation({ shape: 'formal', owner: 'mixed' })).toEqual({ state: 'refuse', code: 'root-mixed-state' })
    expect(planRootActivation({ shape: 'formal', owner: 'invalid' })).toEqual({ state: 'refuse', code: 'root-owner-invalid' })
  })
})
