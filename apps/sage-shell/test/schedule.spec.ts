/** T4 (dsh-schedule 挂载): the main schedule store and the renderer halves.
 *
 *  The named refusals being pinned: `schedule-no-session` (a matter without a bound Session can
 *  never name a Session id itself), `schedule-not-listed` (only catalog-visible rows may be
 *  deleted), `schedule-unrecognised` (a malformed provider answer is unavailable, never an empty
 *  catalog), and the service's own stable codes (`not_future` & friends) pass through.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { createSchedule } from '../src/main/session/schedule.js'
import { loadDomainScheduleBindings } from '../src/main/domain/schedule-source.js'
import { parseScheduleCatalog, writeDesktopSchedule } from '../src/product/app/desktop/lifecycle-actions.js'

const ENTRY = {
  id: 'sched-1', sessionId: 's-1', kind: 'after', title: '站会提醒', prompt: '提醒我写日报',
  status: 'active', scheduledAt: '2026-11-15T01:00:00.000Z', lastDeliveryAt: '2026-11-14T01:00:01.000Z',
}

const OBSERVED_ROSTER = {
  kind: 'observed' as const,
  defaultPresetId: 'standard',
  presets: [
    { id: 'standard', isDefault: true },
    { id: 'agt-001', isDefault: false },
    { id: 'agt-002', isDefault: false, broken: 'mount-failed' },
  ],
}

function fixture(bindings: Record<string, string> | null, answers: Record<string, unknown>, executor?: {
  readonly workspaceRootOf?: (matterRef: string) => string | undefined
  readonly runtimeEffective?: () => unknown
  readonly corruptBindings?: boolean
}) {
  const dir = mkdtempSync(join(tmpdir(), 'sage-schedule-'))
  const bindingsFile = join(dir, 'bindings.json')
  if (bindings !== null) writeFileSync(bindingsFile, JSON.stringify(bindings))
  const domainBindingsFile = join(dir, 'schedule-bindings.json')
  const domainStateFile = join(dir, 'schedule-state.v1')
  if (executor?.corruptBindings === true) writeFileSync(domainBindingsFile, '{bad json')
  const calls: { readonly endpoint: string; readonly payload: readonly unknown[] }[] = []
  const callBridge = vi.fn(async (endpoint: string, payload: readonly unknown[]) => {
    calls.push({ endpoint, payload })
    const value = answers[endpoint]
    if (value instanceof Error) throw value
    return value
  })
  const store = createSchedule({
    callBridge,
    bindingsFile,
    ...(executor === undefined ? {} : {
      executor: {
        bindingsFile: domainBindingsFile,
        stateFile: domainStateFile,
        workspaceRootOf: executor.workspaceRootOf ?? (() => '/tmp/matter-ws'),
        runtimeEffective: (executor.runtimeEffective ?? (() => OBSERVED_ROSTER)) as never,
        randomKey: () => Buffer.alloc(32, 7),
      },
    }),
  })
  return { store, calls, domainBindingsFile, domainStateFile }
}

describe('main/schedule', () => {
  it('catalog reads entries and reports provider absence by name', async () => {
    const { store } = fixture({}, {
      'schedule/catalog': { ok: true, result: { entries: [ENTRY, { bogus: true }] } },
    })
    const read = await store.catalog()
    expect(read.state).toBe('read')
    expect(read.entries).toEqual([ENTRY])

    const missing = fixture({}, { 'schedule/catalog': { ok: false, code: 'bridge-provider-unavailable' } })
    expect(await missing.store.catalog()).toEqual({ state: 'unavailable', reason: 'bridge-provider-unavailable', entries: [] })
  })

  it('create binds the admitted matter to its stored Session; a matter without one refuses by name', async () => {
    const { store, calls } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-9', kind: 'after', title: 'x', scheduledAt: '2026-11-15T01:00:00.000Z' } } },
    })
    const created = await store.create({ matterRef: 'm-1', title: '站会', prompt: '提醒我写日报', selector: { after_seconds: 90 } })
    expect(created).toMatchObject({ state: 'created', record: { id: 'sched-9', kind: 'after' } })
    expect(calls[0]).toEqual({ endpoint: 'schedule/create', payload: [{ sessionId: 's-1', title: '站会', prompt: '提醒我写日报', after_seconds: 90 }] })

    const denied = await store.create({ matterRef: 'm-other', title: '站会', prompt: 'x', selector: { after_seconds: 90 } })
    expect(denied).toEqual({ state: 'refused', code: 'schedule-no-session' })
    expect(calls).toHaveLength(1)
  })

  it('the service stable codes pass through as refusals', async () => {
    const { store } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: false, code: 'not_future' },
    })
    expect(await store.create({ matterRef: 'm-1', title: 'x', prompt: 'y', selector: { after_seconds: 5 } }))
      .toEqual({ state: 'refused', code: 'not_future' })
  })

  it('create with executorRef writes the Executor binding and seeds the read position', async () => {
    const { store, calls, domainBindingsFile } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-9', kind: 'after', title: 'x', scheduledAt: '2026-11-15T01:00:00.000Z' } } },
    }, {})
    const created = await store.create({
      matterRef: 'm-1', title: '站会', prompt: '提醒我写日报',
      selector: { after_seconds: 90 }, executorRef: 'agt-001',
    })
    expect(created).toMatchObject({ state: 'created', record: { id: 'sched-9' } })
    // executorRef never leaks into the upstream create payload.
    expect(calls[0]).toEqual({ endpoint: 'schedule/create', payload: [{ sessionId: 's-1', title: '站会', prompt: '提醒我写日报', after_seconds: 90 }] })
    expect(loadDomainScheduleBindings(domainBindingsFile)).toEqual([
      { scheduleId: 'sched-9', workspaceRoot: '/tmp/matter-ws', expertRef: 'agt-001', matterRef: null },
    ])
  })

  it("create with executorRef 'default' binds the workspace with a null expert (deployment default at dispatch)", async () => {
    const { store, domainBindingsFile } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-8', kind: 'after', title: 'x', scheduledAt: '2026-11-15T01:00:00.000Z' } } },
    }, {})
    const created = await store.create({
      matterRef: 'm-1', title: '站会', prompt: 'x', selector: { after_seconds: 90 }, executorRef: 'default',
    })
    expect(created.state).toBe('created')
    expect(loadDomainScheduleBindings(domainBindingsFile)).toEqual([
      { scheduleId: 'sched-8', workspaceRoot: '/tmp/matter-ws', expertRef: null, matterRef: null },
    ])
  })

  it('invalid or roster-unknown executorRef refuses by name — never a fake binding', async () => {
    const { store, calls, domainBindingsFile } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-9' } } },
    }, {})
    expect(await store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'Bad Ref',
    })).toEqual({ state: 'refused', code: 'executor-ref-invalid' })
    expect(await store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'gone-99',
    })).toEqual({ state: 'refused', code: 'executor-ref-unknown' })
    expect(await store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-002',
    })).toEqual({ state: 'refused', code: 'executor-preset-broken' })
    expect(calls).toHaveLength(0)
    expect(loadDomainScheduleBindings(domainBindingsFile)).toEqual([])
  })

  it('an unobserved roster accepts the ref unverified; missing workspace or executor port refuse', async () => {
    const { store } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-9' } } },
    }, { runtimeEffective: () => undefined })
    expect((await store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-009',
    })).state).toBe('created')

    const noWorkspace = fixture({ 'm-1': 's-1' }, {}, { workspaceRootOf: () => undefined })
    expect(await noWorkspace.store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-001',
    })).toEqual({ state: 'refused', code: 'executor-workspace-unavailable' })

    const noPort = fixture({ 'm-1': 's-1' }, {})
    expect(await noPort.store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-001',
    })).toEqual({ state: 'refused', code: 'schedule-executor-unavailable' })
  })

  it('a corrupt bindings document refuses before the reminder is created', async () => {
    const { store, calls } = fixture({ 'm-1': 's-1' }, {
      'schedule/create': { ok: true, result: { record: { id: 'sched-9' } } },
    }, { corruptBindings: true })
    expect(await store.create({
      matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-001',
    })).toEqual({ state: 'refused', code: 'schedule-bindings-unreadable' })
    expect(calls).toHaveLength(0)
  })

  it('delete removes the binding row alongside the reminder', async () => {
    const { store, domainBindingsFile } = fixture({ 'm-1': 's-1' }, {
      'schedule/catalog': { ok: true, result: { entries: [{ ...ENTRY, id: 'sched-9' }] } },
      'schedule/create': { ok: true, result: { record: { id: 'sched-9' } } },
      'schedule/delete': { ok: true, result: { id: 'sched-9', deleted: true } },
    }, {})
    await store.create({ matterRef: 'm-1', title: 't', prompt: 'p', selector: { after_seconds: 90 }, executorRef: 'agt-001' })
    expect(loadDomainScheduleBindings(domainBindingsFile)).toHaveLength(1)
    await store.catalog()
    expect(await store.remove({ sessionId: 's-1', id: 'sched-9' })).toEqual({ state: 'deleted', id: 'sched-9' })
    expect(loadDomainScheduleBindings(domainBindingsFile)).toEqual([])
  })

  it('delete refuses ids that the catalog never listed, then deletes a listed row', async () => {
    const { store, calls } = fixture({ 'm-1': 's-1' }, {
      'schedule/catalog': { ok: true, result: { entries: [ENTRY] } },
      'schedule/delete': { ok: true, result: { id: 'sched-1', deleted: true } },
    })
    expect(await store.remove({ sessionId: 's-1', id: 'sched-never' })).toEqual({ state: 'refused', code: 'schedule-not-listed' })
    await store.catalog()
    expect(await store.remove({ sessionId: 's-1', id: 'sched-1' })).toEqual({ state: 'deleted', id: 'sched-1' })
    expect(calls.filter((call) => call.endpoint === 'schedule/delete')).toHaveLength(1)
  })

  it('a malformed provider answer is unavailable, never an empty catalog', async () => {
    const { store } = fixture({}, { 'schedule/catalog': { ok: true, result: { entries: 'no' } } })
    expect(await store.catalog()).toEqual({ state: 'unavailable', reason: 'schedule-unrecognised', entries: [] })
  })
})

describe('desktop schedule halves', () => {
  it('parseScheduleCatalog keeps the named unavailable and rejects malformed entries', () => {
    expect(parseScheduleCatalog({ state: 'unavailable', reason: 'schedule-provider-unavailable' }))
      .toEqual({ state: 'unavailable', reason: 'schedule-provider-unavailable' })
    expect(parseScheduleCatalog({ state: 'read', entries: [ENTRY] })).toEqual({ state: 'read', entries: [ENTRY] })
    expect(parseScheduleCatalog({ state: 'read', entries: [{ id: 1 }] })).toBeNull()
    expect(parseScheduleCatalog('x')).toBeNull()
  })

  it('writeDesktopSchedule maps the three honest outcomes', async () => {
    const seen: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { readonly body?: string }) => {
      seen.push(JSON.parse(init.body ?? '{}'))
      return new Response(JSON.stringify({ state: 'created', record: { id: 's-9', scheduledAt: '2026-11-15T01:00:00.000Z' } }), { status: 200 })
    }))
    const created = await writeDesktopSchedule({ action: 'create', matterRef: 'm-1', title: 't', prompt: 'p', after_seconds: 600 })
    expect(created).toEqual({ kind: 'created', id: 's-9', scheduledAt: '2026-11-15T01:00:00.000Z' })
    expect(seen[0]).toMatchObject({ action: 'create', matterRef: 'm-1', after_seconds: 600 })

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'refused', code: 'schedule-not-listed' }), { status: 200 })))
    expect(await writeDesktopSchedule({ action: 'delete', matterRef: 'm-1', sessionId: 's-1', id: 'sched-1' }))
      .toEqual({ kind: 'refused', code: 'schedule-not-listed' })

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down') }))
    expect(await writeDesktopSchedule({ action: 'delete', matterRef: 'm-1', sessionId: 's-1', id: 'sched-1' }))
      .toEqual({ kind: 'unavailable', code: null })
    vi.unstubAllGlobals()
  })
})
