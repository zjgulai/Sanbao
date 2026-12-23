import assert from 'node:assert/strict'
import test from 'node:test'

import {
  deriveVerificationFlags,
  parseArgs,
  resolveKeychainMode,
} from './root-ownership-matrix.mjs'

const COMMIT = 'a'.repeat(40)

function rows(verifiedCount, total = 22) {
  return Array.from({ length: total }, (_, index) => ({
    id: `O${String(index + 1).padStart(2, '0')}`,
    status: index < verifiedCount ? 'verified' : 'partial',
  }))
}

test('root-ownership-matrix parseArgs exposes explicit mockKeychain and keychainMode', () => {
  const plain = parseArgs(['--expect-source-commit', COMMIT])
  assert.equal(plain.mockKeychain, false)
  assert.equal(plain.keychainMode, 'system')
  assert.equal(plain.keepTemp, false)
  assert.match(plain.expectCommit, /^[a-f0-9]{40}$/u)

  const mocked = parseArgs(['--expect-source-commit', COMMIT, '--use-mock-keychain', '--keep-temp'])
  assert.equal(mocked.mockKeychain, true)
  assert.equal(mocked.keychainMode, 'mock')
  assert.equal(mocked.keepTemp, true)
  assert.throws(() => parseArgs([]), /--expect-source-commit is required/u)
  assert.throws(() => parseArgs(['--expect-source-commit', 'abc']), /40 lowercase hex/u)
  assert.throws(() => resolveKeychainMode('mock'), /boolean/u)
})

test('releaseVerified is true only when artifactValid, all 22 O criteria verified, and system keychain is used', () => {
  const verified = deriveVerificationFlags({
    oMatrix: rows(22),
    mockKeychain: false,
    artifactValid: true,
  })
  assert.deepEqual(verified, {
    mockKeychain: false,
    keychainMode: 'system',
    artifactValid: true,
    allCriteriaVerified: true,
    releaseVerified: true,
    passed: true,
  })
})

test('mock keychain never marks the matrix releaseVerified or passed even when artifact and 22 O criteria are green', () => {
  const mocked = deriveVerificationFlags({
    oMatrix: rows(22),
    mockKeychain: true,
    artifactValid: true,
  })
  assert.equal(mocked.mockKeychain, true)
  assert.equal(mocked.keychainMode, 'mock')
  assert.equal(mocked.artifactValid, true)
  assert.equal(mocked.allCriteriaVerified, true)
  assert.equal(mocked.releaseVerified, false)
  assert.equal(mocked.passed, false)
})

test('partial O matrix (6 verified / 16 partial and gap rows) never passes even on real keychain', () => {
  const partial = deriveVerificationFlags({
    oMatrix: rows(6),
    mockKeychain: false,
    artifactValid: true,
  })
  assert.equal(partial.artifactValid, true)
  assert.equal(partial.allCriteriaVerified, false)
  assert.equal(partial.releaseVerified, false)
  assert.equal(partial.passed, false)

  const withGap = rows(21)
  withGap[21] = { id: 'O22', status: 'gap' }
  const gap = deriveVerificationFlags({ oMatrix: withGap, mockKeychain: false, artifactValid: true })
  assert.equal(gap.allCriteriaVerified, false)
  assert.equal(gap.releaseVerified, false)
  assert.equal(gap.passed, false)

  const extraRow = [...rows(22), { id: 'O23', status: 'verified' }]
  const overCount = deriveVerificationFlags({ oMatrix: extraRow, mockKeychain: false, artifactValid: true })
  assert.equal(overCount.allCriteriaVerified, false)
  assert.equal(overCount.releaseVerified, false)
})

test('invalid artifact splits artifactValid from releaseVerified', () => {
  const invalidArtifact = deriveVerificationFlags({
    oMatrix: rows(22),
    mockKeychain: false,
    artifactValid: false,
  })
  assert.equal(invalidArtifact.artifactValid, false)
  assert.equal(invalidArtifact.allCriteriaVerified, true)
  assert.equal(invalidArtifact.releaseVerified, false)
  assert.equal(invalidArtifact.passed, false)
})
