/** BR-65 / RG03: main-issued source tokens — expiry, kind binding, drift,
 *  protected-root re-check, single-use semantics, and the happy path. */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { issueSourceToken, verifySourceToken, type SourceTokenEntry } from '../src/main/source/source-token-store.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
})

function fixture(): { dir: string, protectedRoot: string } {
  const base = mkdtempSync(join(tmpdir(), 'sage-src-token-'))
  cleanups.push(() => rmSync(base, { recursive: true, force: true }))
  const dir = join(base, 'picked')
  const protectedRoot = join(base, 'sage-root')
  mkdirSync(dir, { recursive: true })
  mkdirSync(protectedRoot, { recursive: true })
  return { dir, protectedRoot: realpathSync(protectedRoot) }
}

function entryFor(abs: string, rel: string): SourceTokenEntry {
  const canonicalPath = realpathSync(abs)
  const stats = statSync(canonicalPath)
  const bytes = readFileSync(canonicalPath)
  return {
    rel, canonicalPath,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length, mtimeMs: stats.mtimeMs,
  }
}

describe('verifySourceToken', () => {
  it('verifies a fresh token and returns main-read file contents', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, '# admitted\n')
    const token = issueSourceToken('document-import', [entryFor(file, '')])
    const outcome = verifySourceToken(token, 'document-import', [protectedRoot])
    expect(outcome).toEqual({ state: 'verified', files: [{ path: '', content: '# admitted\n' }] })
  })

  it('refuses unknown and forged nonces', () => {
    const { protectedRoot } = fixture()
    expect(verifySourceToken('never-issued', 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-unknown' })
    expect(verifySourceToken('', 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-unknown' })
  })

  it('refuses an expired token', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, 'x\n')
    const issuedAt = 1_000_000
    const token = issueSourceToken('document-import', [entryFor(file, '')], issuedAt)
    // TTL is 10 minutes — verify past it.
    expect(verifySourceToken(token, 'document-import', [protectedRoot], issuedAt + 10 * 60 * 1000 + 1))
      .toEqual({ state: 'refused', code: 'source-token-expired' })
  })

  it('refuses a token issued for a different kind', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'SKILL.md')
    writeFileSync(file, '---\nname: x\n---\n')
    const token = issueSourceToken('skill-bundle', [entryFor(file, 'SKILL.md')])
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-kind' })
  })

  it('is single-use — a consumed nonce cannot be replayed', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, 'x\n')
    const token = issueSourceToken('document-import', [entryFor(file, '')])
    expect(verifySourceToken(token, 'document-import', [protectedRoot]).state).toBe('verified')
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-unknown' })
  })

  it('a refused token is also consumed — no retry with the same nonce', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, 'x\n')
    const token = issueSourceToken('document-import', [entryFor(file, '')])
    expect(verifySourceToken(token, 'skill-bundle', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-kind' })
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-token-unknown' })
  })

  it('refuses drift — content change, size change, mtime change, and path replacement', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, 'original\n')
    const token = issueSourceToken('document-import', [entryFor(file, '')])
    writeFileSync(file, 'tampered!!\n')
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-drifted' })

    // Path replaced by a different file with different bytes.
    const file2 = join(dir, 'other.md')
    writeFileSync(file2, 'other\n')
    const token2 = issueSourceToken('document-import', [entryFor(file2, '')])
    rmSync(file2)
    writeFileSync(file2, 'replaced\n')
    expect(verifySourceToken(token2, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-drifted' })
  })

  it('refuses a bound path inside the protected root — re-checked at verify, not just at pick', () => {
    const { protectedRoot } = fixture()
    const inside = join(protectedRoot, 'matters', 'secret.md')
    mkdirSync(join(protectedRoot, 'matters'), { recursive: true })
    writeFileSync(inside, 'protected bytes\n')
    const token = issueSourceToken('document-import', [entryFor(inside, '')])
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-protected-root' })
  })

  it('refuses when the bound file disappears or becomes unreadable', () => {
    const { dir, protectedRoot } = fixture()
    const file = join(dir, 'note.md')
    writeFileSync(file, 'x\n')
    const token = issueSourceToken('document-import', [entryFor(file, '')])
    rmSync(file)
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-unreadable' })
  })

  it('refuses when the bound canonical path is swapped for a symlink', () => {
    const { dir, protectedRoot } = fixture()
    const target = join(dir, 'real.md')
    const decoy = join(dir, 'decoy.md')
    writeFileSync(target, 'real\n')
    writeFileSync(decoy, 'decoy\n')
    // The token binds the RESOLVED path — `link` is never the authority.
    const token = issueSourceToken('document-import', [entryFor(target, '')])
    rmSync(target)
    symlinkSync(decoy, target)
    // realpathSync(canonicalPath) now resolves to `decoy` — canonical mismatch is drift.
    expect(verifySourceToken(token, 'document-import', [protectedRoot]))
      .toEqual({ state: 'refused', code: 'source-drifted' })
  })
})
