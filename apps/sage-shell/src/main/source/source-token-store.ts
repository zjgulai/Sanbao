import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { sep } from 'node:path'

/**
 * BR-65 / RG03: main-issued source tokens (BR-57 semantics).
 *
 * Renderer file picks cannot carry provenance — `File.path` does not exist on
 * Electron ≥32 and the privileged window has no preload. The only honest seam is
 * the attachments pattern: main owns the pick (`dialog.showOpenDialog`), main
 * admits and fingerprints the source, and hands the renderer an opaque nonce.
 * At submit time main re-reads every bound file and compares sha256/size/mtime —
 * drift, forgery and expiry are named refusals, and the renderer's echoed bytes
 * are never the content authority.
 */

export type SourceTokenKind = 'document-import' | 'skill-bundle'

export interface SourceTokenEntry {
  readonly rel: string
  readonly canonicalPath: string
  readonly sha256: string
  readonly size: number
  readonly mtimeMs: number
}

export type SourceTokenRefusal =
  | 'source-token-unknown'
  | 'source-token-expired'
  | 'source-token-kind'
  | 'source-protected-root'
  | 'source-unreadable'
  | 'source-drifted'

interface IssuedToken {
  readonly kind: SourceTokenKind
  readonly expiresAt: number
  readonly entries: readonly SourceTokenEntry[]
  readonly archiveExtractor?: (bytes: Buffer) => readonly { readonly path: string; readonly bytes: Buffer }[] | null
}

/** Pick→submit is one user gesture; ten minutes covers a slow folder review. */
const TOKEN_TTL_MS = 10 * 60 * 1000
const MAX_ENTRIES = 64

const issued = new Map<string, IssuedToken>()

function sweep(now: number): void {
  for (const [nonce, token] of issued) {
    if (token.expiresAt <= now) issued.delete(nonce)
  }
}

export function issueSourceToken(
  kind: SourceTokenKind,
  entries: readonly SourceTokenEntry[],
  now: number = Date.now(),
): string {
  sweep(now)
  if (entries.length === 0 || entries.length > MAX_ENTRIES) {
    throw new Error('source token requires 1..64 entries')
  }
  const nonce = randomUUID()
  issued.set(nonce, { kind, expiresAt: now + TOKEN_TTL_MS, entries })
  return nonce
}

export function issueSourceArchiveToken(
  kind: SourceTokenKind,
  entry: SourceTokenEntry,
  archiveExtractor: (bytes: Buffer) => readonly { readonly path: string; readonly bytes: Buffer }[] | null,
  now: number = Date.now(),
): string {
  sweep(now)
  const nonce = randomUUID()
  issued.set(nonce, { kind, expiresAt: now + TOKEN_TTL_MS, entries: [entry], archiveExtractor })
  return nonce
}

function isInsideRoot(canonical: string, root: string): boolean {
  return canonical === root || canonical.startsWith(root.endsWith(sep) ? root : root + sep)
}

export type SourceTokenVerify =
  | { readonly state: 'verified'; readonly files: readonly { readonly path: string, readonly content: string }[] }
  | { readonly state: 'refused'; readonly code: SourceTokenRefusal }

export type SourceTokenBytesVerify =
  | { readonly state: 'verified'; readonly files: readonly { readonly path: string, readonly bytes: Buffer }[] }
  | { readonly state: 'refused'; readonly code: SourceTokenRefusal }

/**
 * Re-verify a presented token and return raw verified Buffers. Single-use — a
 * verified or refused token is consumed so a nonce cannot be replayed.
 */
export function verifySourceTokenBytes(
  token: string,
  expectedKind: SourceTokenKind,
  protectedRoots: readonly string[],
  now: number = Date.now(),
): SourceTokenBytesVerify {
  const record = issued.get(token)
  if (record === undefined) return { state: 'refused', code: 'source-token-unknown' }
  issued.delete(token)
  if (record.expiresAt <= now) return { state: 'refused', code: 'source-token-expired' }
  if (record.kind !== expectedKind) return { state: 'refused', code: 'source-token-kind' }
  const files: { path: string, bytes: Buffer }[] = []
  for (const entry of record.entries) {
    let canonical: string
    try {
      canonical = realpathSync(entry.canonicalPath)
    } catch {
      return { state: 'refused', code: 'source-unreadable' }
    }
    if (canonical !== entry.canonicalPath) return { state: 'refused', code: 'source-drifted' }
    if (protectedRoots.some((root) => isInsideRoot(canonical, root))) {
      return { state: 'refused', code: 'source-protected-root' }
    }
    let stats
    try {
      stats = statSync(canonical)
    } catch {
      return { state: 'refused', code: 'source-unreadable' }
    }
    if (!stats.isFile() || stats.size !== entry.size || stats.mtimeMs !== entry.mtimeMs) {
      return { state: 'refused', code: 'source-drifted' }
    }
    let bytes: Buffer
    try {
      bytes = readFileSync(canonical)
    } catch {
      return { state: 'refused', code: 'source-unreadable' }
    }
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      return { state: 'refused', code: 'source-drifted' }
    }
    if (record.archiveExtractor !== undefined) {
      const extracted = record.archiveExtractor(bytes)
      if (extracted === null || extracted.length === 0) {
        return { state: 'refused', code: 'source-drifted' }
      }
      for (const item of extracted) {
        files.push({ path: item.path, bytes: item.bytes })
      }
    } else {
      files.push({ path: entry.rel, bytes })
    }
  }
  return { state: 'verified', files }
}

/**
 * Re-verify a presented token: lookup, expiry, kind, then re-read every bound
 * file and compare the fingerprint recorded at pick time.
 */
export function verifySourceToken(
  token: string,
  expectedKind: SourceTokenKind,
  protectedRoots: readonly string[],
  now: number = Date.now(),
): SourceTokenVerify {
  const verified = verifySourceTokenBytes(token, expectedKind, protectedRoots, now)
  if (verified.state === 'refused') return verified
  return {
    state: 'verified',
    files: verified.files.map((file) => ({ path: file.path, content: file.bytes.toString('utf8') })),
  }
}
