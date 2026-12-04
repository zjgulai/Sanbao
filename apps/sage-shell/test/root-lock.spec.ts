import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { acquireRootLock, ROOT_LOCK_FILE, rootLockPath } from '../src/main/shell/root-lock.js'
import { acquireStartupLock, releaseStartupLock } from '../src/main/shell/root-lock-startup.js'

const roots: string[] = []
function root(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-root-lock-')))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('BR-69 canonical-root exclusivity', () => {
  it('binds the lock to the canonical root and lets exactly one holder win', () => {
    const canonical = root()
    const first = acquireRootLock({ canonicalRoot: canonical, pid: 101, now: () => '2026-12-03T00:00:00.000Z' })
    expect(first.state).toBe('held')
    if (first.state !== 'held') return
    expect(JSON.parse(readFileSync(rootLockPath(canonical), 'utf8'))).toEqual(first.holder)
    const second = acquireRootLock({ canonicalRoot: canonical, pid: 202 })
    expect(second).toEqual({ state: 'busy', holder: first.holder })
    // Carrier proof: a raw O_EXCL create on the same path cannot win either.
    expect(() => closeSync(openSync(join(canonical, ROOT_LOCK_FILE), 'wx', 0o600))).toThrow()
  })

  it('keeps a live holder and refuses timeout-style takeover', () => {
    const canonical = root()
    const first = acquireRootLock({ canonicalRoot: canonical, pid: 11 })
    expect(first.state).toBe('held')
    // Even with a proof callback, a live holder is never displaced by this API's caller alone.
    const contender = acquireRootLock({ canonicalRoot: canonical, pid: 12, isProcessAlive: () => true, oldWritersStopped: () => true })
    expect(contender.state).toBe('busy')
  })

  it('answers recovery-required for a dead holder until the caller proves the old writers stopped', () => {
    const canonical = root()
    const first = acquireRootLock({ canonicalRoot: canonical, pid: 21 })
    expect(first.state).toBe('held')
    if (first.state !== 'held') return
    const noProof = acquireRootLock({ canonicalRoot: canonical, pid: 22, isProcessAlive: () => false })
    expect(noProof.state).toBe('busy')
    const proved = acquireRootLock({
      canonicalRoot: canonical,
      pid: 22,
      isProcessAlive: () => false,
      oldWritersStopped: (holder) => holder.token === first.holder.token,
    })
    expect(proved.state).toBe('held')
    if (proved.state !== 'held') return
    expect(proved.holder.token).not.toBe(first.holder.token)
    // The old token can no longer release the new record.
    expect(first.state === 'held' ? first.release() : true).toBe(false)
  })

  it('preserves a malformed record as residue instead of reclaiming it', () => {
    const canonical = root()
    const path = rootLockPath(canonical)
    writeFileSync(path, '{not json')
    const outcome = acquireRootLock({ canonicalRoot: canonical, pid: 31, isProcessAlive: () => false, oldWritersStopped: () => true })
    expect(outcome).toEqual({ state: 'recovery-required', holder: null, reason: 'lock-record-invalid' })
    expect(readFileSync(path, 'utf8')).toBe('{not json')
  })

  it('releases only the matching token', () => {
    const canonical = root()
    const first = acquireRootLock({ canonicalRoot: canonical, pid: 41 })
    expect(first.state).toBe('held')
    if (first.state !== 'held') return
    expect(first.release()).toBe(true)
    expect(first.release()).toBe(false)
    expect(acquireRootLock({ canonicalRoot: canonical, pid: 42 }).state).toBe('held')
  })
})

describe('startup lock slice', () => {
  it('holds once and releases on request', () => {
    const canonical = root()
    const first = acquireStartupLock(canonical)
    expect(first.state).toBe('held')
    const second = acquireStartupLock(canonical)
    expect(second.state).toBe('refused')
    releaseStartupLock()
    expect(acquireStartupLock(canonical).state).toBe('held')
    releaseStartupLock()
  })

  it('refuses a leftover lock and names the lock file', () => {
    const canonical = root()
    writeFileSync(join(canonical, ROOT_LOCK_FILE), '{not json')
    const refused = acquireStartupLock(canonical)
    expect(refused.state).toBe('refused')
    expect(refused.state === 'refused' ? refused.lockPath : '').toBe(rootLockPath(canonical))
    releaseStartupLock()
  })

  it('treats a symlinked spelling of one root as the same lock, so no second holder appears', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'sage-lock-link-')))
    const link = join(dirname(root), `${basename(root)}-link`)
    symlinkSync(root, link)
    const first = acquireRootLock({ canonicalRoot: root, pid: 9001 })
    expect(first.state).toBe('held')
    const second = acquireRootLock({ canonicalRoot: realpathSync(link), pid: 9002 })
    expect(second.state).toBe('busy')
    if (first.state === 'held') first.release()
  })

  it('keeps a cold-restart residue locked until the caller proves the crashed writers stopped', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'sage-lock-cold-')))
    const first = acquireRootLock({ canonicalRoot: root, pid: 9101 })
    expect(first.state).toBe('held')
    const holder = JSON.parse(readFileSync(rootLockPath(root), 'utf8')) as { token: string }
    // No release: the previous process died holding the lock.
    expect(acquireRootLock({ canonicalRoot: root, pid: 9102, isProcessAlive: () => false }).state).toBe('busy')
    const takeover = acquireRootLock({
      canonicalRoot: root,
      pid: 9102,
      isProcessAlive: () => false,
      oldWritersStopped: (previous) => previous.token === holder.token,
    })
    expect(takeover.state).toBe('held')
  })
})
