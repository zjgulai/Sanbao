import { appendFileSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createMatterLinkAdmission, type MatterLinkAdmissionPorts } from '../src/main/matter/matter-link-admission.js'
import { createMatterLinkStore, type MatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import type { MatterLinkState, WorkspaceListStatus } from '../src/appservice/contracts.js'

const request = { action: 'link' as const, matterRef: 'matter:one', workspaceRef: 'ws-one' }
const readLinks = (): MatterLinkState => ({ state: 'read', links: [], trail: [] })
const workspaces: WorkspaceListStatus = {
  source: 'workspace-follow', state: 'read', reason: null,
  entries: [{ workspaceId: 'ws-one', path: '/work/one', title: 'One', createdAt: 't', updatedAt: 't', sessionCount: 0 }],
  order: ['ws-one'], archivedSessions: 0, frames: 1, unapplied: 0,
}

type LinkWrite = MatterLinkAdmissionPorts['write']

function harness(overrides: Partial<Pick<MatterLinkAdmissionPorts, 'readLinks' | 'write'>> = {}) {
  let caller: string | undefined = 'bound-caller'
  let session: { sessionRef: string; identityHandle: string } | null = { sessionRef: 'session:one', identityHandle: 'identity:one' }
  let frame = { ready: true, contaminated: false, generation: 1 }
  let readGrant: 'allowed' | 'denied' | undefined = 'allowed'
  let actionGrant: 'allowed' | 'denied' | undefined = 'allowed'
  let revision: string | undefined = 'revision:one'
  let fold = workspaces
  let links: MatterLinkState = readLinks()
  const defaultWrite: LinkWrite = (effect) => {
    const item = { matterRef: effect.matterRef, workspaceRef: effect.workspaceRef ?? '', workspacePath: effect.workspacePath ?? '', linkedAt: 't', isDefault: effect.operation === 'matter.link.default.set' }
    links = { state: 'read', links: effect.operation === 'matter.link.remove' ? [] : [item], trail: [] }
    return links
  }
  const write = vi.fn(overrides.write ?? defaultWrite)
  const authorizeAction = vi.fn((_operation: string) => actionGrant === undefined
    ? undefined
    : actionGrant === 'denied' ? { state: 'denied' as const } : { state: 'allowed' as const, actorRef: 'actor:verified' })
  const run = createMatterLinkAdmission({
    readCaller: () => caller,
    readIdentitySession: () => session,
    readFrame: () => frame,
    authorizeMatterRead: () => readGrant === undefined ? undefined : { state: readGrant },
    resolveCurrentMatter: () => revision === undefined ? undefined : { revisionId: revision },
    authorizeAction,
    readWorkspaces: async () => fold,
    readLinks: overrides.readLinks ?? (() => links),
    write,
  })
  return {
    run, write, authorizeAction,
    setCaller: (next: string | undefined) => { caller = next },
    setSession: (next: typeof session) => { session = next },
    setFrame: (next: typeof frame) => { frame = next },
    setReadGrant: (next: typeof readGrant) => { readGrant = next },
    setActionGrant: (next: typeof actionGrant) => { actionGrant = next },
    setRevision: (next: typeof revision) => { revision = next },
    setFold: (next: WorkspaceListStatus) => { fold = next },
    setLinks: (next: MatterLinkState) => { links = next },
  }
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function freshLinkStore() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-matter-links-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  let counter = 0
  const store = createMatterLinkStore({ linksDir: dir, now: () => '2026-10-15T00:00:00.000Z', nextId: () => `n${++counter}` })
  return { dir, store }
}

/** Mirrors the main-process write port: one operation, one synchronous store call. */
function storeWrite(store: MatterLinkStore): LinkWrite {
  return ({ operation, matterRef, workspaceRef, workspacePath, actorRef }) => {
    if (operation === 'matter.link.default.clear') return store.clearDefault({ matterRef, actorRef })
    if (workspaceRef === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
    if (operation === 'matter.link.add') {
      if (workspacePath === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
      return store.link({ matterRef, workspaceRef, workspacePath, actorRef })
    }
    if (operation === 'matter.link.remove') return store.unlink({ matterRef, workspaceRef, actorRef })
    return store.setDefault({ matterRef, workspaceRef, actorRef })
  }
}

describe('first selection matter link admission', () => {
  it('links a formal matter while the active context is inactive and uses the granted actor', async () => {
    const h = harness()
    const outcome = await h.run(request)
    expect(outcome).toMatchObject({ state: 'read', links: [{ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one' }] })
    expect(h.write).toHaveBeenCalledWith({ operation: 'matter.link.add', matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one', actorRef: 'actor:verified' })
    expect(h.authorizeAction).toHaveBeenCalledWith('matter.link.add')
  })

  it('checks the read grant without minting another actor scope', async () => {
    const h = harness()
    const outcome = await h.run(request)
    expect(outcome.state).toBe('read')
    expect(h.authorizeAction).toHaveBeenCalledTimes(3)
  })

  it('returns only the authorized Matter links and trail after a successful write', async () => {
    const h = harness()
    h.setLinks({ state: 'read', links: [
      { matterRef: 'matter:other', workspaceRef: 'ws-secret', workspacePath: '/other/private', linkedAt: 't', isDefault: true },
    ], trail: [{ linkId: 'other-link', at: 't', action: 'linked', matterRef: 'matter:other', workspaceRef: 'ws-secret', actorRef: 'actor:other' }] })
    h.write.mockImplementationOnce(() => ({ state: 'read', links: [
      { matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one', linkedAt: 't', isDefault: false },
      { matterRef: 'matter:other', workspaceRef: 'ws-secret', workspacePath: '/other/private', linkedAt: 't', isDefault: true },
    ], trail: [
      { linkId: 'self-link', at: 't', action: 'linked', matterRef: 'matter:one', workspaceRef: 'ws-one', actorRef: 'actor:verified' },
      { linkId: 'other-link', at: 't', action: 'linked', matterRef: 'matter:other', workspaceRef: 'ws-secret', actorRef: 'actor:other' },
    ] }))
    const response = await h.run(request)
    expect(response).toMatchObject({ state: 'read', links: [{ matterRef: 'matter:one' }], trail: [{ matterRef: 'matter:one' }] })
    expect(response.links).toHaveLength(1)
    expect(response.trail).toHaveLength(1)
    expect(JSON.stringify(response)).not.toContain('/other/private')
  })

  it('requires caller, session, frame, independent matter read grant, formal revision and exact action grant before any write', async () => {
    for (const remove of [
      (h: ReturnType<typeof harness>) => h.setCaller(undefined),
      (h: ReturnType<typeof harness>) => h.setSession(null),
      (h: ReturnType<typeof harness>) => h.setFrame({ ready: false, contaminated: false, generation: 1 }),
      (h: ReturnType<typeof harness>) => h.setReadGrant('denied'),
      (h: ReturnType<typeof harness>) => h.setRevision(undefined),
      (h: ReturnType<typeof harness>) => h.setActionGrant('denied'),
    ]) {
      const h = harness()
      remove(h)
      expect(await h.run(request)).toMatchObject({ state: 'unavailable', links: [], trail: [] })
      expect(h.write).not.toHaveBeenCalled()
    }
  })

  it('checks fresh workspace identity and path; a partial fold never grants a link', async () => {
    for (const fold of [
      { ...workspaces, state: 'unavailable' as const },
      { ...workspaces, unapplied: 1 },
      { ...workspaces, entries: [{ ...workspaces.entries[0]!, workspaceId: 'ws-other' }] },
      { ...workspaces, entries: [workspaces.entries[0]!, workspaces.entries[0]!] },
      { ...workspaces, entries: [{ ...workspaces.entries[0]!, path: 'relative/path' }] },
    ]) {
      const h = harness()
      h.setFold(fold)
      expect(await h.run(request)).toMatchObject({ state: 'unavailable' })
      expect(h.write).not.toHaveBeenCalled()
    }
  })

  it('rechecks authority and matter after an awaited workspace read before the synchronous write', async () => {
    for (const changed of [
      (h: ReturnType<typeof harness>) => h.setSession({ sessionRef: 'session:two', identityHandle: 'identity:two' }),
      (h: ReturnType<typeof harness>) => h.setFrame({ ready: true, contaminated: false, generation: 2 }),
      (h: ReturnType<typeof harness>) => h.setReadGrant('denied'),
      (h: ReturnType<typeof harness>) => h.setActionGrant('denied'),
      (h: ReturnType<typeof harness>) => h.setRevision('revision:two'),
    ]) {
      const h = harness()
      h.authorizeAction.mockImplementationOnce(() => {
        changed(h)
        return { state: 'allowed', actorRef: 'actor:verified' }
      })
      expect(await h.run(request)).toMatchObject({ state: 'unavailable' })
      expect(h.write).not.toHaveBeenCalled()
    }
  })

  it('requires an existing association to set default and refuses stale path bindings', async () => {
    const h = harness()
    expect(await h.run({ action: 'set-default', matterRef: 'matter:one', workspaceRef: 'ws-one' })).toMatchObject({ state: 'unavailable' })
    expect(h.write).not.toHaveBeenCalled()
    h.setLinks({ state: 'read', links: [{ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/old/path', linkedAt: 't', isDefault: false }], trail: [] })
    expect(await h.run({ action: 'set-default', matterRef: 'matter:one', workspaceRef: 'ws-one' })).toMatchObject({ state: 'unavailable' })
    expect(h.write).not.toHaveBeenCalled()
  })

  it('allows clearing a default even if the registered workspace has since gone away', async () => {
    const h = harness()
    h.setLinks({ state: 'read', links: [{ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one', linkedAt: 't', isDefault: true }], trail: [] })
    h.setFold({ ...workspaces, entries: [], order: [] })
    h.write.mockImplementationOnce(() => ({ state: 'read', links: [], trail: [] }))
    expect(await h.run({ action: 'set-default', matterRef: 'matter:one' })).toMatchObject({ state: 'read' })
    expect(h.write).toHaveBeenCalledWith({ operation: 'matter.link.default.clear', matterRef: 'matter:one', actorRef: 'actor:verified' })
  })

  it('treats a trail the store reads as unavailable as fatal and never reaches the write', async () => {
    // Control: the same wiring does reach the write while the store still reads a valid trail.
    const control = await freshLinkStore()
    const controlHarness = harness({ readLinks: () => control.store.snapshot(), write: storeWrite(control.store) })
    expect(await controlHarness.run(request)).toMatchObject({ state: 'read' })
    expect(controlHarness.write).toHaveBeenCalledTimes(1)

    // One corrupt line after a valid record: the store refuses the whole trail, and the admission
    // must refuse before the port write, leaving the bytes on disk untouched.
    const corrupt = await freshLinkStore()
    corrupt.store.link({ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one', actorRef: 'actor:one' })
    appendFileSync(join(corrupt.dir, 'trail.jsonl'), '{"linkId":"truncated\n')
    expect(corrupt.store.snapshot()).toMatchObject({ state: 'unavailable', links: [], trail: [] })
    const before = readFileSync(join(corrupt.dir, 'trail.jsonl'), 'utf8')
    const h = harness({ readLinks: () => corrupt.store.snapshot(), write: storeWrite(corrupt.store) })
    expect(await h.run(request)).toMatchObject({ state: 'unavailable', links: [], trail: [] })
    expect(h.write).not.toHaveBeenCalled()
    expect(readFileSync(join(corrupt.dir, 'trail.jsonl'), 'utf8')).toBe(before)
  })

  it('returns matter-link-outcome-unknown and never re-dispatches when the store write throws', async () => {
    const h = harness()
    h.write.mockImplementationOnce(() => { throw new Error('sage shell: matter link history unavailable') })
    const outcome = await h.run(request)
    expect(outcome).toMatchObject({ state: 'unavailable', code: 'matter-link-outcome-unknown', links: [], trail: [] })
    expect(h.write).toHaveBeenCalledTimes(1)
  })

  it('never reports read when the store write returns an unavailable result', async () => {
    const h = harness()
    h.write.mockImplementationOnce(() => ({ state: 'unavailable' as const, links: [], trail: [] }))
    const outcome = await h.run(request)
    expect(outcome).toMatchObject({ state: 'unavailable', code: 'matter-link-outcome-unknown', links: [], trail: [] })
    expect(h.write).toHaveBeenCalledTimes(1)
  })

  it('does not append a repeat trail record when the same link is admitted twice', async () => {
    const { dir, store } = await freshLinkStore()
    const h = harness({ readLinks: () => store.snapshot(), write: storeWrite(store) })
    const first = await h.run(request)
    expect(first).toMatchObject({ state: 'read', links: [{ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/work/one' }], trail: [{ action: 'linked' }] })
    const second = await h.run(request)
    expect(second.state).toBe('read')
    expect(second.links).toEqual(first.links)
    expect(second.trail).toEqual(first.trail)
    expect(store.snapshot().links).toHaveLength(1)
    expect(store.snapshot().trail).toHaveLength(1)
    expect(readFileSync(join(dir, 'trail.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1)
  })
})
