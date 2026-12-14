import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createMatterLinkStore, foldLinks, type MatterLinkRecord } from '../src/main/matter/matter-workspace-links.js'
import { createUnavailableFirstService, PRODUCTION_FAIL_CLOSED_PORTS } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

/**
 * Ticket 011 (US-065~070).
 *
 * The acceptance lines that live here: every link operation leaves a named record, the link action
 * reads no content, and a dispatch whose chosen environment is gone is blocked instead of sliding
 * to another workspace.
 */

const cleanups = useCleanupStack()

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-links-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  let counter = 0
  const store = createMatterLinkStore({
    linksDir: dir,
    now: () => new Date(1_700_000_000_000 + counter * 1000).toISOString(),
    nextId: () => `op-${String(++counter)}`,
  })
  return { store, dir }
}

const post = (body: string, providers: ReturnType<typeof createUnavailableFirstService>) => handleSageServiceRequest(
  new Request('dsh-app://app/.sage/matter/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
  { callerBinding: { correlation: 'c-011' }, providers } as never,
)

describe('the trail is the store', () => {
  it('records every link, unlink and default change with actor and instant, and folds to the current set', async () => {
    const { store, dir } = await freshStore()
    store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/Users/someone/a', actorRef: 'session:verified' })
    store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-2', workspacePath: '/Users/someone/b', actorRef: 'session:verified' })
    let state = store.snapshot()
    expect(state.links.map((link) => link.workspaceRef).sort()).toEqual(['ws-1', 'ws-2'])
    expect(state.links.every((link) => link.isDefault === false)).toBe(true)

    store.setDefault({ matterRef: 'receipt:1', workspaceRef: 'ws-2', actorRef: 'session:verified' })
    state = store.snapshot()
    expect(state.links.find((link) => link.workspaceRef === 'ws-2')?.isDefault).toBe(true)
    expect(state.links.find((link) => link.workspaceRef === 'ws-1')?.workspacePath).toBe('/Users/someone/a')

    store.unlink({ matterRef: 'receipt:1', workspaceRef: 'ws-2', actorRef: 'session:verified' })
    state = store.snapshot()
    expect(state.links.map((link) => link.workspaceRef)).toEqual(['ws-1'])
    // Unlinking the default clears it rather than sliding to the remaining workspace.
    expect(state.links.some((link) => link.isDefault)).toBe(false)
    expect(store.defaultOf('receipt:1')).toEqual({ state: 'read', workspaceRef: undefined })

    // Every step is a record; the file is append-only JSONL with the actor named.
    expect(state.trail.map((record) => record.action)).toEqual(['linked', 'linked', 'default-set', 'unlinked'])
    expect(state.trail.every((record) => record.actorRef === 'session:verified' && record.linkId !== '')).toBe(true)
    const bytes = await readFile(join(dir, 'trail.jsonl'), 'utf8')
    expect(bytes.trim().split('\n')).toHaveLength(4)
  })

  it('does not append a second record for the same link or default request', async () => {
    const { store, dir } = await freshStore()
    const link = { matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/a', actorRef: 'actor:one' }
    store.link(link)
    store.link(link)
    store.setDefault({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'actor:one' })
    store.setDefault({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'actor:one' })
    const current = store.snapshot()
    expect(current.trail.map(({ action }) => action)).toEqual(['linked', 'default-set'])
    store.clearDefault({ matterRef: 'receipt:1', actorRef: 'actor:one' })
    store.clearDefault({ matterRef: 'receipt:1', actorRef: 'actor:one' })
    store.unlink({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'actor:one' })
    store.unlink({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'actor:one' })
    expect(store.snapshot().trail.map(({ action }) => action)).toEqual(['linked', 'default-set', 'default-cleared', 'unlinked'])
    expect((await readFile(join(dir, 'trail.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(4)
  })

  it('refuses to make an unlinked workspace the default and fails closed for corrupt history', async () => {
    const { store, dir } = await freshStore()
    store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/a', actorRef: 'session:verified' })
    store.setDefault({ matterRef: 'receipt:1', workspaceRef: 'ws-9', actorRef: 'session:verified' })
    expect(store.defaultOf('receipt:1')).toEqual({ state: 'read', workspaceRef: undefined })

    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'trail.jsonl'), '{"linkId":"x"\nnot json\n')
    const state = store.snapshot()
    expect(state).toMatchObject({ state: 'unavailable', links: [], trail: [] })
  })

  it('clears a default with a valid trail record and never treats corrupt history as an empty set', async () => {
    const { store, dir } = await freshStore()
    store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/a', actorRef: 'session:verified' })
    store.setDefault({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'session:verified' })
    const cleared = store.clearDefault({ matterRef: 'receipt:1', actorRef: 'session:verified' })
    expect(cleared).toMatchObject({ state: 'read', links: [{ workspaceRef: 'ws-1', isDefault: false }] })
    expect(cleared.trail.at(-1)).toMatchObject({ action: 'default-cleared', matterRef: 'receipt:1' })
    expect(cleared.trail.at(-1)).not.toHaveProperty('workspaceRef')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'trail.jsonl'), '{bad json\n')
    expect(store.snapshot()).toMatchObject({ state: 'unavailable', links: [], trail: [] })
    // Not `undefined`: an unreadable trail cannot prove there is no default. The old expectation
    // here locked in exactly the fail-open answer that let `verifyEnvironment` skip its check.
    expect(store.defaultOf('receipt:1')).toEqual({ state: 'unavailable', code: 'matter-link-trail-unreadable' })
    // A state, not an exception: the caller's port contract answers states, and its catch-all
    // would flatten a throw into `matter-link-outcome-unknown` — which tells the user to read back
    // and retry, when the truth is that nothing happened and the trail needs repair.
    expect(store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-2', workspacePath: '/b', actorRef: 'session:verified' }))
      .toMatchObject({ state: 'unavailable', code: 'matter-link-trail-unreadable' })
  })

  /**
   * A readable table in a directory that cannot be written. This is the ONLY case that reaches
   * `rememberPath`'s failure branch: an unreadable table is refused earlier, by the snapshot
   * guard, so a mutation there proves nothing about the write path.
   */
  it('refuses with the write-failure name when the paths table is readable but unwritable', async () => {
    const { store, dir } = await freshStore()
    const { readFileSync, writeFileSync, chmodSync } = await import('node:fs')
    const pathsFile = join(dir, 'workspace-paths.json')
    writeFileSync(pathsFile, JSON.stringify({ 'ws-1': '/a/one' }), { mode: 0o600 })
    const before = readFileSync(pathsFile)
    chmodSync(dir, 0o500)
    try {
      // The table reads fine, so the snapshot guard does not fire — the write is what fails.
      expect(store.snapshot()).toMatchObject({ state: 'read' })
      expect(store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-9', workspacePath: '/a/nine', actorRef: 'session:verified' }))
        .toMatchObject({ state: 'unavailable', code: 'workspace-paths-write-failed' })
    } finally {
      chmodSync(dir, 0o700)
    }
    // Nothing was half-written: the table is exactly as it was.
    expect(readFileSync(pathsFile)).toEqual(before)
  })

  /**
   * The defect this pins: `readPaths` folded every failure to `{}`, and `rememberPath` rewrote the
   * whole table from that empty base. Measured before the fix — a truncated file holding three
   * entries became `{"ws-9": "/a/nine"}` after one ordinary link, with `snapshot().state` still
   * saying `read`. The three rows existed and were silently dropped.
   */
  it('refuses a link when the paths file is unreadable instead of rewriting it from an empty base', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readFileSync, readdirSync } = await import('node:fs')
    const pathsFile = join(dir, 'workspace-paths.json')
    writeFileSync(pathsFile, '{"ws-1":"/a/one","ws-2":"/a/t')
    const before = readFileSync(pathsFile)

    expect(store.snapshot()).toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })
    expect(store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-9', workspacePath: '/a/nine', actorRef: 'session:verified' }))
      .toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })
    // The original bytes are untouched — not repaired, not replaced, not renamed away.
    expect(readFileSync(pathsFile)).toEqual(before)
    // And exactly one 0600 archive holds them, so the file is recoverable.
    const archives = readdirSync(dir).filter((name) => name.startsWith('workspace-paths.json.corrupt-'))
    expect(archives).toHaveLength(1)
    expect(readFileSync(join(dir, archives[0]!))).toEqual(before)
  })

  it('treats invalid UTF-8 in the paths file as unreadable rather than freezing U+FFFD into it', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readFileSync } = await import('node:fs')
    const pathsFile = join(dir, 'workspace-paths.json')
    const raw = Buffer.concat([Buffer.from('{"ws-1":"/a/'), Buffer.from([0xff]), Buffer.from('"}')])
    writeFileSync(pathsFile, raw)

    // JSON.parse succeeds on the lossy decode, so only a byte round-trip catches this.
    expect(store.snapshot()).toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })
    expect(readFileSync(pathsFile)).toEqual(raw)
  })

  it('treats invalid UTF-8 in trail.jsonl as unreadable rather than folding a lossy U+FFFD decode', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readFileSync } = await import('node:fs')
    const trailFile = join(dir, 'trail.jsonl')
    const raw = Buffer.concat([
      Buffer.from('{"linkId":"l1","at":"t1","action":"linked","matterRef":"m-'),
      Buffer.from([0xff]),
      Buffer.from('","workspaceRef":"w1","actorRef":"a"}\n'),
    ])
    writeFileSync(trailFile, raw)
    expect(store.snapshot()).toMatchObject({ state: 'unavailable', code: 'matter-link-trail-unreadable' })
    expect(store.defaultOf('m-1')).toEqual({ state: 'unavailable', code: 'matter-link-trail-unreadable' })
    expect(readFileSync(trailFile)).toEqual(raw)
  })

  it('does not stack archives when the same unreadable bytes are read repeatedly', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readdirSync } = await import('node:fs')
    writeFileSync(join(dir, 'workspace-paths.json'), '{bad json')
    store.snapshot()
    store.snapshot()
    store.snapshot()
    expect(readdirSync(dir).filter((name) => name.startsWith('workspace-paths.json.corrupt-'))).toHaveLength(1)
  })

  it('refuses a paths file with a non-string entry instead of dropping it, and archives distinct corrupt payloads at the same clock tick (ADR-0426 D6)', async () => {
    const { store, dir } = await freshStore()
    const { writeFileSync, readFileSync, readdirSync } = await import('node:fs')
    const pathsFile = join(dir, 'workspace-paths.json')
    const malformed = '{"ws-1":42,"ws-2":"/a/two"}'
    writeFileSync(pathsFile, malformed, { mode: 0o600 })

    expect(store.snapshot()).toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })
    expect(store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-3', workspacePath: '/a/three', actorRef: 'session:verified' }))
      .toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })
    expect(readFileSync(pathsFile, 'utf8')).toBe(malformed)

    const secondMalformed = '{"ws-1":"","ws-2":"/a/two"}'
    writeFileSync(pathsFile, secondMalformed, { mode: 0o600 })
    expect(store.snapshot()).toMatchObject({ state: 'unavailable', code: 'workspace-paths-unreadable' })

    const archives = readdirSync(dir).filter((name) => name.startsWith('workspace-paths.json.corrupt-'))
    expect(archives).toHaveLength(2)
    expect(archives.map((name) => readFileSync(join(dir, name), 'utf8')).sort()).toEqual([malformed, secondMalformed].sort())
  })

  it('keeps every other workspace path when one more link is recorded', async () => {
    const { store, dir } = await freshStore()
    store.link({ matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/a/one', actorRef: 'session:verified' })
    store.link({ matterRef: 'receipt:2', workspaceRef: 'ws-2', workspacePath: '/a/two', actorRef: 'session:verified' })
    const { readFileSync } = await import('node:fs')
    expect(JSON.parse(readFileSync(join(dir, 'workspace-paths.json'), 'utf8'))).toEqual({ 'ws-1': '/a/one', 'ws-2': '/a/two' })
  })

  it('folds a hand-written trail the same way (the fold is the only reader)', () => {
    const trail: MatterLinkRecord[] = [
      { linkId: 'l1', at: 't1', action: 'linked', matterRef: 'm', workspaceRef: 'w1', actorRef: 'a' },
      { linkId: 'l2', at: 't2', action: 'linked', matterRef: 'm', workspaceRef: 'w1', actorRef: 'a' },
      { linkId: 'l3', at: 't3', action: 'default-set', matterRef: 'm', workspaceRef: 'w1', actorRef: 'a' },
      { linkId: 'l4', at: 't4', action: 'linked', matterRef: 'm', workspaceRef: 'w2', actorRef: 'a' },
      { linkId: 'l5', at: 't5', action: 'default-cleared', matterRef: 'm', actorRef: 'a' },
      { linkId: 'l6', at: 't6', action: 'unlinked', matterRef: 'm', workspaceRef: 'w2', actorRef: 'a' },
    ]
    const folded = foldLinks(trail)
    expect(folded.links.map((link) => link.workspaceRef)).toEqual(['w1'])
    expect(folded.defaults.size).toBe(0)
  })
})

describe('the link route and its assertions', () => {
  it('parses the three named link actions but refuses raw provider calls without admission', async () => {
    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      matterLinkApply: (request) => {
        seen.push(`${request.action}:${request.matterRef}:${request.workspaceRef ?? ''}`)
        return { state: 'read', links: [], trail: [] }
      },
    })
    for (const candidate of [
      { action: 'link', matterRef: 'receipt:1', workspaceRef: 'ws-1' },
      { action: 'unlink', matterRef: 'receipt:1', workspaceRef: 'ws-1' },
      { action: 'set-default', matterRef: 'receipt:1', workspaceRef: 'ws-1' },
      { action: 'set-default', matterRef: 'receipt:1' },
    ]) {
      expect(await (await post(JSON.stringify(candidate), providers)).json()).toMatchObject({ state: 'unavailable' })
    }
    expect(seen).toEqual([])

    const refused: string[] = [
      'not json',
      JSON.stringify({ action: 'merge', matterRef: 'receipt:1', workspaceRef: 'ws-1' }),
      JSON.stringify({ action: 'link', matterRef: '' }),
      JSON.stringify({ action: 'link', matterRef: 'receipt:1' }),
      JSON.stringify({ action: 'link', matterRef: 'receipt:1', workspaceRef: 'ws-1', extra: 1 }),
      JSON.stringify({ action: 'set-default', matterRef: 'receipt:1', workspaceRef: 7 }),
    ]
    for (const body of refused) {
      expect((await post(body, providers)).status, body).toBe(400)
    }
    expect(seen).toHaveLength(0)
    expect(await (await post(JSON.stringify({ action: 'link', matterRef: 'm', workspaceRef: 'w' }), createUnavailableFirstService(null, {}))).json())
      .toMatchObject({ state: 'unavailable', links: [], trail: [] })
  })

  it('blocks a dispatch whose default environment is gone, without running the pipeline', async () => {
    let ran = 0
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
      // The gate answers "gone"; nothing else in the service may run.
      verifyEnvironment: () => ({ ok: false, code: 'environment-unavailable' }),
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => { ran += 1; return { kind: 'denied' as const, code: 'invalid-request' as const, reason: 'should not run' } },
      },
    }))
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matterId: 'receipt:1', revisionId: 'r1', actionType: 'pause', actionScope: 'matter', payload: {}, origin: 'renderer-action' }),
      }),
      { callerBinding: { correlation: 'c-011' }, providers } as never,
    )
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'environment-unavailable', stage: 'environment', retryable: true })
    expect(ran).toBe(0)
    // The same refusal lands in the classified command slot as not-ready (never "failed").
    const state = await (await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/state', { method: 'GET' }),
      { callerBinding: { correlation: 'c-011' }, providers } as never,
    )).json() as { service: { command: { outcome: string, retryable: boolean } } }
    expect(state.service.command).toMatchObject({ outcome: 'not-ready', retryable: true })
  })

  it('lets a dispatch through when no default was chosen, and when the default still exists', async () => {
    let ran = 0
    const providers = createUnavailableFirstService(null, {
      verifyEnvironment: () => ({ ok: true }),
      commandPorts: {
        ...PRODUCTION_FAIL_CLOSED_PORTS,
        resolveIdentityPolicy: () => { ran += 1; return undefined },
      },
    })
    const dispatch = () => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matterId: 'receipt:1', revisionId: 'r1', actionType: 'pause', actionScope: 'matter', payload: {}, origin: 'renderer-action' }),
      }),
      { callerBinding: { correlation: 'c-011' }, providers } as never,
    )
    expect((await (await dispatch()).json() as Record<string, unknown>).code).toBe('identity-unavailable')
    expect(ran).toBe(1)
    // The retry probe rides the availability branch (never resolveIdentityPolicy), so the counter
    // stays at one while the answer still comes from the availability check.
    expect((await (await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'retry' }) }),
      { callerBinding: { correlation: 'c-011' }, providers } as never,
    )).json() as Record<string, unknown>).code).toBe('identity-unavailable')
    expect(ran).toBe(1)
  })
})

describe('linking is a metadata-only act (US-070) and leaves references alone', () => {
  it('never touches the file surface: neither the store nor its wiring names workspaceFiles', async () => {
    const { readFile } = await import('node:fs/promises')
    const storeSource = await readFile(new URL('../src/main/matter/matter-workspace-links.ts', import.meta.url), 'utf8')
    const wiringSource = await readFile(new URL('../src/main/index.ts', import.meta.url), 'utf8')
    const wiring = wiringSource.slice(wiringSource.indexOf('const foldWorkspaces'), wiringSource.indexOf('// Ticket 013: one in-process reference store'))
    expect(wiring).toContain('foldWorkspaces')
    for (const banned of ['workspaceFiles', 'fetch(']) {
      expect(storeSource.includes(banned), `store: ${banned}`).toBe(false)
      expect(wiring.includes(banned), `wiring: ${banned}`).toBe(false)
    }
    // The fold the link path uses is the same follow-stream reader the state projection uses.
    // T-W1-03-DATA B3 added an optional second argument (the realpath resolver); the reader is
    // unchanged, so the assertion matches the call prefix rather than the closing paren.
    expect(wiring).toContain("readWorkspaceList((endpoint, payload, onFrame) => host.bridgeStream(endpoint, payload, onFrame)")
  })

  it('keeps an existing reference pointing at its original source version after an unlink', async () => {
    const { store: links } = await freshStore()
    const { createFileReferences } = await import('../src/main/workspace/workspace-files.js')
    const calls: string[] = []
    const references = createFileReferences(async (endpoint) => {
      calls.push(endpoint)
      if (endpoint === 'workspaceFiles/stat') return { ok: true, result: { absolutePath: '/Users/someone/a/notes.md', version: 'v1' } }
      return { ok: false, code: 'bridge-answer-unrecognised' }
    }, { now: () => '2026-10-02T12:00:00.000Z', nextId: () => 'ref-1' })

    links.link({ matterRef: 'receipt:1', workspaceRef: 'ws-1', workspacePath: '/Users/someone/a', actorRef: 'session:verified' })
    const created = await references.create({ matterRef: 'receipt:1', workspaceRoot: '/Users/someone/a', path: 'notes.md' })
    expect(created.state).toBe('created')
    const before = created.reference!
    expect(before.workspaceRoot).toBe('/Users/someone/a')

    links.unlink({ matterRef: 'receipt:1', workspaceRef: 'ws-1', actorRef: 'session:verified' })
    // The association is gone; the reference is not: it still names its workspace root and the
    // version of the moment it was created (nothing is re-resolved or re-pointed).
    const after = references.list().find((record) => record.referenceId === before.referenceId)
    expect(after).toEqual(before)
    expect(calls).toEqual(['workspaceFiles/stat'])
  })
})
