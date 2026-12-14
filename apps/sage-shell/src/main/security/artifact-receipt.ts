/**
 * Canonical path containment & HMAC-SHA256 signed artifact receipt guard (`SAGE-W1-01`, `ADR-0666`).
 *
 * Wraps `assertSafePath` (`fs.realpathSync.native` + `isUnderRoot`) with typed
 * `SecurityBoundaryError` codes and enforces regular-file non-symlink + SHA-256 + optional
 * HMAC-SHA256 (`timingSafeEqual`) verification before any artifact path is trusted or read.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'

import { sha256Hex } from '../../profile/digest.js'
import { PathJailError, assertSafePath } from './path-jail.js'

const SHA256_HEX_RE = /^[a-f0-9]{64}$/iu

export type SecurityBoundaryErrorCode =
  | 'ERR_PATH_JAIL_ESCAPE'
  | 'ERR_ARTIFACT_RECEIPT_INVALID'
  | 'ERR_ARTIFACT_SHA256_MISMATCH'
  | 'ERR_ARTIFACT_SYMLINK_FORBIDDEN'

export class SecurityBoundaryError extends Error {
  readonly code: SecurityBoundaryErrorCode

  constructor(code: SecurityBoundaryErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'SecurityBoundaryError'
    this.code = code
  }
}

export interface SignedArtifactReceipt {
  readonly canonicalPath: string
  readonly sha256: string
  readonly signature: string
  readonly byteLength: number
}

export interface VerifiedArtifactReceipt {
  readonly ok: true
  readonly canonicalPath: string
  readonly sha256: string
  readonly byteLength: number
}

function computeReceiptHmacHex(canonicalPath: string, expectedSha256: string, secretKey: Buffer | string): string {
  return createHmac('sha256', secretKey)
    .update(`${canonicalPath}\n${expectedSha256.toLowerCase()}`, 'utf8')
    .digest('hex')
}

function isNonEmptySecretKey(secretKey: Buffer | string | undefined): secretKey is Buffer | string {
  if (secretKey === undefined) return false
  return typeof secretKey === 'string' ? secretKey.length > 0 : secretKey.byteLength > 0
}

/**
 * Assert that `candidatePath` resolves strictly inside `rootDir` after native symlink resolution.
 * Rejects sibling-prefix tricks (`/Sage-evil`), `..` traversal, relative paths, and symlink escapes.
 */
export function assertInsideRoot(rootDir: string, candidatePath: string): string {
  if (typeof rootDir !== 'string' || rootDir === '' || !isAbsolute(rootDir)) {
    throw new SecurityBoundaryError('ERR_PATH_JAIL_ESCAPE', `invalid rootDir: ${String(rootDir)}`)
  }
  try {
    return assertSafePath(candidatePath, {
      allowedRoots: [rootDir],
      realpath: realpathSync.native,
    })
  } catch (err) {
    if (err instanceof PathJailError) {
      throw new SecurityBoundaryError('ERR_PATH_JAIL_ESCAPE', err.message)
    }
    throw err
  }
}

function assertContainedRegularFile(
  filePath: string,
  allowedRoots: readonly string[],
): { readonly canonicalPath: string; readonly byteLength: number } {
  if (typeof filePath !== 'string' || filePath === '' || !isAbsolute(filePath)) {
    throw new SecurityBoundaryError('ERR_PATH_JAIL_ESCAPE', `path must be absolute: ${String(filePath)}`)
  }
  if (!Array.isArray(allowedRoots) || allowedRoots.length === 0) {
    throw new SecurityBoundaryError('ERR_PATH_JAIL_ESCAPE', 'allowedRoots must not be empty')
  }

  // First check raw path lstat if present so symlinks inside allowedRoots are explicitly refused.
  let rawStat
  try {
    rawStat = lstatSync(filePath)
  } catch {
    rawStat = null
  }

  let canonicalPath: string
  try {
    canonicalPath = assertSafePath(filePath, {
      allowedRoots,
      realpath: realpathSync.native,
    })
  } catch (err) {
    if (err instanceof PathJailError) {
      throw new SecurityBoundaryError('ERR_PATH_JAIL_ESCAPE', err.message)
    }
    throw err
  }

  if (rawStat === null) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', `artifact does not exist: ${filePath}`)
  }
  if (rawStat.isSymbolicLink()) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_SYMLINK_FORBIDDEN', `symlink artifact forbidden: ${filePath}`)
  }
  if (!rawStat.isFile()) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', `artifact is not a regular file: ${filePath}`)
  }

  const canonicalStat = lstatSync(canonicalPath)
  if (canonicalStat.isSymbolicLink()) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_SYMLINK_FORBIDDEN', `symlink canonical artifact forbidden: ${canonicalPath}`)
  }
  if (!canonicalStat.isFile()) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', `canonical target is not a regular file: ${canonicalPath}`)
  }

  return { canonicalPath, byteLength: canonicalStat.size }
}

export function issueSignedArtifactReceipt(input: {
  readonly filePath: string
  readonly allowedRoots: readonly string[]
  readonly secretKey: Buffer | string
}): SignedArtifactReceipt {
  if (!isNonEmptySecretKey(input.secretKey)) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', 'secretKey is required to issue artifact receipt')
  }
  const { canonicalPath, byteLength } = assertContainedRegularFile(input.filePath, input.allowedRoots)
  const actualSha256 = sha256Hex(readFileSync(canonicalPath))
  const signature = computeReceiptHmacHex(canonicalPath, actualSha256, input.secretKey)
  return {
    canonicalPath,
    sha256: actualSha256,
    signature,
    byteLength,
  }
}

export function verifySignedArtifactReceipt(input: {
  readonly filePath: string
  readonly expectedSha256: string
  readonly signature?: string
  readonly secretKey?: Buffer | string
  readonly allowedRoots: readonly string[]
}): VerifiedArtifactReceipt {
  if (typeof input.expectedSha256 !== 'string' || !SHA256_HEX_RE.test(input.expectedSha256)) {
    throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', 'expectedSha256 must be a 64-char hex digest')
  }

  const { canonicalPath, byteLength } = assertContainedRegularFile(input.filePath, input.allowedRoots)
  const normalizedExpected = input.expectedSha256.toLowerCase()

  if (input.secretKey !== undefined || input.signature !== undefined) {
    if (!isNonEmptySecretKey(input.secretKey) || typeof input.signature !== 'string' || !SHA256_HEX_RE.test(input.signature)) {
      throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', 'missing or malformed HMAC signature or secretKey')
    }
    const expectedHmac = Buffer.from(computeReceiptHmacHex(canonicalPath, normalizedExpected, input.secretKey), 'hex')
    const providedHmac = Buffer.from(input.signature.toLowerCase(), 'hex')
    if (expectedHmac.byteLength !== providedHmac.byteLength || !timingSafeEqual(expectedHmac, providedHmac)) {
      throw new SecurityBoundaryError('ERR_ARTIFACT_RECEIPT_INVALID', 'artifact receipt HMAC signature mismatch')
    }
  }

  const actualSha256 = sha256Hex(readFileSync(canonicalPath))
  if (actualSha256 !== normalizedExpected) {
    throw new SecurityBoundaryError(
      'ERR_ARTIFACT_SHA256_MISMATCH',
      `expected=${normalizedExpected} actual=${actualSha256}`,
    )
  }

  return {
    ok: true,
    canonicalPath,
    sha256: actualSha256,
    byteLength,
  }
}
