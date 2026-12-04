import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  ROOT_OWNER_FILE,
  quarantineInvalidRootOwner,
  readRootOwner,
  rootOwnerPath,
  writeRootOwner,
} from '../src/main/authority/root-owner.js'

const roots: string[] = []
function root(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-root-owner-')))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const read = (canonical: string) => readRootOwner(canonical, (path) => readFileSync(path, 'utf8'))
const sealed = { sealIdentity: (plain: string) => `sealed:${Buffer.from(plain).toString('base64')}` }
const now = () => '2026-12-03T00:00:00.000Z'

describe('BR-70 root owner record', () => {
  it('writes one atomic 0600 record and reads it back', () => {
    const canonical = root()
    expect(read(canonical)).toEqual({ state: 'absent' })
    const written = writeRootOwner({ canonicalRoot: canonical, mode: 'formal', identity: 'issuer|subject', existing: { state: 'absent' }, ports: sealed, now })
    expect(written.state).toBe('written')
    const owner = read(canonical)
    expect(owner.state).toBe('valid')
    if (owner.state !== 'valid') return
    expect(owner.owner.mode).toBe('formal')
    expect(owner.owner.sealedIdentity).not.toContain('subject')
    expect(statSync(rootOwnerPath(canonical)).mode & 0o777).toBe(0o600)
  })

  it('leaves no record when the OS seal is unavailable', () => {
    const canonical = root()
    const refused = writeRootOwner({
      canonicalRoot: canonical,
      mode: 'formal',
      identity: 'issuer|subject',
      existing: { state: 'absent' },
      ports: { sealIdentity: () => { throw new Error('safeStorage unavailable') } },
      now,
    })
    expect(refused).toEqual({ state: 'refused', code: 'owner-seal-unavailable' })
    expect(existsSync(rootOwnerPath(canonical))).toBe(false)
  })

  it('refuses a mode change and keeps the existing record byte-identical', () => {
    const canonical = root()
    writeRootOwner({ canonicalRoot: canonical, mode: 'formal', identity: 'a', existing: { state: 'absent' }, ports: sealed, now })
    const before = readFileSync(rootOwnerPath(canonical), 'utf8')
    const refused = writeRootOwner({ canonicalRoot: canonical, mode: 'trial', identity: 'a', existing: read(canonical), ports: sealed, now })
    expect(refused).toEqual({ state: 'refused', code: 'owner-mode-conflict' })
    expect(readFileSync(rootOwnerPath(canonical), 'utf8')).toBe(before)
  })

  it('refuses a formal owner in a root that already carries a trial marker', () => {
    const canonical = root()
    writeFileSync(join(canonical, 'trial-root.json'), JSON.stringify({
      schemaVersion: 'sage.trial-root.v1', mode: 'trial', createdAt: '2026-12-03T00:00:00.000Z',
    }))
    const refused = writeRootOwner({ canonicalRoot: canonical, mode: 'formal', identity: 'a', existing: read(canonical), ports: sealed, now })
    expect(refused).toEqual({ state: 'refused', code: 'owner-mixed-state' })
    expect(existsSync(rootOwnerPath(canonical))).toBe(false)
  })

  it('reports a malformed record as invalid and quarantines it without rewriting', () => {
    const canonical = root()
    writeFileSync(rootOwnerPath(canonical), '{not json')
    expect(read(canonical)).toEqual({ state: 'invalid', reason: 'malformed' })
    quarantineInvalidRootOwner(canonical)
    expect(existsSync(rootOwnerPath(canonical))).toBe(false)
    expect(readdirSync(canonical).some((name) => name.startsWith(`${ROOT_OWNER_FILE}.corrupt-`))).toBe(true)
  })
})
