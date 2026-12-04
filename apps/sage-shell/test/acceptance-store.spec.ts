import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'

import { createAcceptanceStore } from '../src/main/matter/acceptance-store.js'

/**
 * TODO-B02 / R5: the device-local acceptance ledger's store-level invariants.
 *
 * The route parser repeats these rules before the store sees a request; these cases call
 * `decide` directly so a future port or harness cannot write what the route would have refused:
 * a `returned` without a reason, a `lock` that names no accepted version, a second decision
 * after the lock, and an unreadable ledger answering `unavailable` instead of an empty read.
 */

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function harness() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-acceptance-store-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'acceptance', 'decisions.v1')
  let tick = 0
  const store = createAcceptanceStore({
    file,
    now: () => `2026-11-14T00:00:${String(tick++).padStart(2, '0')}.000Z`,
    nextId: () => `id-${tick}`,
    randomKey: () => randomBytes(32),
  })
  return { store, file, dir }
}

describe('the acceptance ledger (B02)', () => {
  it('saves an accepted decision with its lock and rereads both as facts', async () => {
    const h = await harness()
    const outcome = h.store.decide({ matterRef: 'matter:1', outcome: 'accepted', reason: '', artifactVersion: 'artifact:0', lock: true })
    expect(outcome).toMatchObject({
      state: 'saved',
      decision: { matterRef: 'matter:1', outcome: 'accepted', artifactVersion: 'artifact:0' },
      lock: { matterRef: 'matter:1', artifactVersion: 'artifact:0' },
    })
    expect(h.store.snapshot()).toMatchObject({
      state: 'read',
      decisions: [{ outcome: 'accepted' }],
      locks: [{ matterRef: 'matter:1', artifactVersion: 'artifact:0' }],
    })
  })

  it('refuses a returned decision with a blank reason even when the route is bypassed', async () => {
    const h = await harness()
    expect(h.store.decide({ matterRef: 'matter:1', outcome: 'returned', reason: '   ', artifactVersion: 'artifact:0' }))
      .toEqual({ state: 'refused', code: 'acceptance-reason-required' })
    expect(h.store.snapshot()).toEqual({ state: 'read', decisions: [], locks: [] })
  })

  it('refuses a lock that does not name an accepted version', async () => {
    const h = await harness()
    expect(h.store.decide({ matterRef: 'matter:1', outcome: 'returned', reason: '重做', artifactVersion: 'artifact:0', lock: true }))
      .toEqual({ state: 'refused', code: 'acceptance-invalid' })
    expect(h.store.decide({ matterRef: 'matter:1', outcome: 'accepted', reason: '', artifactVersion: null, lock: true }))
      .toEqual({ state: 'refused', code: 'acceptance-invalid' })
    expect(h.store.snapshot()).toEqual({ state: 'read', decisions: [], locks: [] })
  })

  it('refuses every later decision once the matter is locked', async () => {
    const h = await harness()
    h.store.decide({ matterRef: 'matter:1', outcome: 'accepted', reason: '', artifactVersion: 'artifact:0', lock: true })
    expect(h.store.decide({ matterRef: 'matter:1', outcome: 'returned', reason: '还差一节', artifactVersion: 'artifact:0' }))
      .toEqual({ state: 'refused', code: 'acceptance-locked' })
    // A lock is per matter: another matter still decides.
    expect(h.store.decide({ matterRef: 'matter:2', outcome: 'returned', reason: '重做', artifactVersion: 'artifact:1' }))
      .toMatchObject({ state: 'saved', decision: { matterRef: 'matter:2', outcome: 'returned' } })
  })

  it('answers unavailable — never an empty read — when the ledger cannot be opened', async () => {
    const h = await harness()
    await mkdir(join(h.dir, 'acceptance'), { recursive: true })
    await writeFile(h.file, 'not-a-sealed-document')
    expect(h.store.snapshot()).toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
    expect(h.store.decide({ matterRef: 'matter:1', outcome: 'accepted', reason: '', artifactVersion: 'artifact:0' }))
      .toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
  })

  it('answers unavailable when the ledger grows past its read bound', async () => {
    const h = await harness()
    await mkdir(join(h.dir, 'acceptance'), { recursive: true })
    await writeFile(h.file, Buffer.alloc(256 * 1024 + 1, 0x41))
    expect(h.store.snapshot()).toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
  })
})
