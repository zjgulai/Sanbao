import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { rootOwnerPath } from '../src/main/authority/root-owner.js'
import { ensureRootOwner, ensureRootOwnerAtBoot } from '../src/main/shell/root-owner-bootstrap.js'

const roots: string[] = []
const root = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-owner-boot-')))
  roots.push(dir)
  return dir
}
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const seal = (plain: string): string => `sealed:${Buffer.from(plain).toString('base64')}`

describe('first-launch owner binding', () => {
  it('writes a local device owner once and reads it back', () => {
    const canonical = root()
    const first = ensureRootOwner({ canonicalRoot: canonical, mode: 'formal', sealIdentity: seal })
    expect(first.state).toBe('ok')
    const raw = readFileSync(rootOwnerPath(canonical), 'utf8')
    expect(raw).not.toContain('device:')
    const second = ensureRootOwner({ canonicalRoot: canonical, mode: 'formal', sealIdentity: seal })
    expect(second).toMatchObject({ state: 'ok', owner: { state: 'valid' } })
    expect(readFileSync(rootOwnerPath(canonical), 'utf8')).toBe(raw)
  })

  it('refuses an unreadable record without rewriting it', () => {
    const canonical = root()
    writeFileSync(rootOwnerPath(canonical), '{not json')
    expect(ensureRootOwner({ canonicalRoot: canonical, mode: 'formal', sealIdentity: seal }))
      .toEqual({ state: 'refused', code: 'root-owner-invalid' })
    expect(readFileSync(rootOwnerPath(canonical), 'utf8')).toBe('{not json')
  })

  it('defers on an unsigned dev build and refuses when packaged', () => {
    const throwing = (): string => { throw new Error('safeStorage unavailable') }
    const dev = root()
    expect(ensureRootOwnerAtBoot({ canonicalRoot: dev, mode: 'formal', isPackaged: false, sealIdentity: throwing }))
      .toEqual({ state: 'deferred', code: 'owner-seal-unavailable' })
    const packaged = root()
    expect(ensureRootOwnerAtBoot({ canonicalRoot: packaged, mode: 'formal', isPackaged: true, sealIdentity: throwing }))
      .toEqual({ state: 'refused', code: 'owner-seal-unavailable' })
  })

  it('binds a trial root as trial so the marker and owner agree', () => {
    const canonical = root()
    writeFileSync(join(canonical, 'trial-root.json'), JSON.stringify({ schemaVersion: 'sage.trial-root.v1', mode: 'trial', createdAt: '2026-12-03T00:00:00.000Z' }))
    expect(ensureRootOwner({ canonicalRoot: canonical, mode: 'trial', sealIdentity: seal })).toMatchObject({ state: 'ok', owner: { state: 'valid' } })
    expect(ensureRootOwner({ canonicalRoot: canonical, mode: 'formal', sealIdentity: seal })).toEqual({ state: 'refused', code: 'root-mixed-state' })
  })
})
