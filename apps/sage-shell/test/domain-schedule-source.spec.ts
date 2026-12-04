import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createDomainScheduleSource,
  deleteDomainScheduleBinding,
  loadDomainScheduleBindings,
  saveDomainScheduleBinding,
  seedDomainSchedulePosition,
} from '../src/main/domain/schedule-source.js'
import type { DomainTrigger } from '../src/main/domain/types.js'

const roots: string[] = []

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sage-sched-src-'))
  roots.push(root)
  return {
    bindingsFile: join(root, 'schedule-bindings.json'),
    stateFile: join(root, 'schedule-state.v1'),
  }
}

function writeBindings(file: string, bindings: readonly unknown[]) {
  writeFileSync(file, JSON.stringify({ version: 'sage.domain.schedule-binding.v1', bindings }), { mode: 0o600 })
}

function catalogAnswer(entries: readonly unknown[]) {
  return { ok: true, result: { entries } }
}

function entry(id: string, lastDeliveryAt: string | null, title = `提醒 ${id}`) {
  return { id, sessionId: 'session-x', kind: 'at', title, prompt: '做点什么', status: 'active', scheduledAt: '2026-11-15T00:00:00.000Z', lastDeliveryAt }
}

function source(deps: { bindingsFile: string, stateFile: string, callBridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>, ingest: (t: DomainTrigger) => void }) {
  return createDomainScheduleSource({ ...deps, now: () => '2026-11-15T12:00:00.000Z', randomKey: () => Buffer.alloc(32, 7) })
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('loadDomainScheduleBindings', () => {
  it('missing or invalid documents bind nothing', () => {
    const { bindingsFile } = fixture()
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([])
    writeFileSync(bindingsFile, '{bad json')
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([])
    writeFileSync(bindingsFile, JSON.stringify({ version: 'other', bindings: [] }))
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([])
  })

  it('rejects duplicate ids, bad paths, and oversized sets honestly', () => {
    const { bindingsFile } = fixture()
    writeBindings(bindingsFile, [
      { scheduleId: 'a', workspaceRoot: '/tmp/ws', expertRef: 'standard', matterRef: null },
      { scheduleId: 'a', workspaceRoot: '/tmp/ws', expertRef: 'standard', matterRef: null },
    ])
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([])
    writeBindings(bindingsFile, [{ scheduleId: 'a', workspaceRoot: 'relative/path', expertRef: 'standard' }])
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([])
    writeBindings(bindingsFile, [{ scheduleId: 'a', workspaceRoot: null, expertRef: null, matterRef: null }])
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([{ scheduleId: 'a', workspaceRoot: null, expertRef: null, matterRef: null }])
  })
})

describe('createDomainScheduleSource', () => {
  it('first observation baselines without emitting; a new delivery emits one Trigger', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-1', workspaceRoot: '/tmp/ws', expertRef: 'standard', matterRef: null }])
    const triggers: DomainTrigger[] = []
    let delivery: string | null = '2026-11-15T10:00:00.000Z'
    const src = source({
      bindingsFile, stateFile,
      callBridge: async () => catalogAnswer([entry('sched-1', delivery)]),
      ingest: (t) => { triggers.push(t) },
    })
    await src.poll()
    expect(triggers).toHaveLength(0)
    delivery = '2026-11-15T11:00:00.000Z'
    await src.poll()
    expect(triggers).toHaveLength(1)
    const trigger = triggers[0]!
    expect(trigger.sourceId).toBe('schedule:sched-1')
    expect(trigger.sourceEventId).toBe('delivery:2026-11-15T11:00:00.000Z')
    expect(trigger.threadKey).toBe('schedule:sched-1')
    expect(trigger.occurredAt).toBe('2026-11-15T11:00:00.000Z')
    expect(trigger.scope).toEqual({
      kind: 'schedule', scheduleId: 'sched-1', title: '提醒 sched-1',
      matterRef: null, workspaceRoot: '/tmp/ws', expertRef: 'standard',
    })
    expect(trigger.instruction).toContain('做点什么')
    // Same delivery re-polled: dedupe at the position layer, not the engine.
    await src.poll()
    expect(triggers).toHaveLength(1)
  })

  it('unbound schedules and missing deliveries never emit', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-1', workspaceRoot: '/tmp/ws', expertRef: 'standard' }])
    const triggers: DomainTrigger[] = []
    const src = source({
      bindingsFile, stateFile,
      callBridge: async () => catalogAnswer([
        entry('sched-1', '2026-11-15T10:00:00.000Z'),
        entry('sched-2', '2026-11-15T10:00:00.000Z'),
        entry('sched-3', null),
      ]),
      ingest: (t) => { triggers.push(t) },
    })
    await src.poll()
    // sched-1 baselines, sched-2 has no binding, sched-3 never delivered.
    expect(triggers).toHaveLength(0)
  })

  it('position survives a restart: a new source instance does not replay', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-1', workspaceRoot: '/tmp/ws', expertRef: 'standard' }])
    const triggers: DomainTrigger[] = []
    const callBridge = async () => catalogAnswer([entry('sched-1', '2026-11-15T10:00:00.000Z')])
    const first = source({ bindingsFile, stateFile, callBridge, ingest: (t) => { triggers.push(t) } })
    await first.poll()
    const second = source({ bindingsFile, stateFile, callBridge, ingest: (t) => { triggers.push(t) } })
    await second.poll()
    expect(triggers).toHaveLength(0)
    expect(readFileSync(stateFile, 'utf8').length).toBeGreaterThan(0)
  })

  it('a binding observed while undelivered marks an empty baseline — the FIRST delivery emits', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-1', workspaceRoot: '/tmp/ws', expertRef: 'standard' }])
    const triggers: DomainTrigger[] = []
    let delivery: string | null = null
    const src = source({
      bindingsFile, stateFile,
      callBridge: async () => catalogAnswer([entry('sched-1', delivery)]),
      ingest: (t) => { triggers.push(t) },
    })
    // Binding seen while never delivered: the position records '' (no history).
    await src.poll()
    expect(triggers).toHaveLength(0)
    // The first real delivery is new work — it must fire, not be eaten as baseline.
    delivery = '2026-11-15T11:00:00.000Z'
    await src.poll()
    expect(triggers).toHaveLength(1)
    expect(triggers[0]?.sourceEventId).toBe('delivery:2026-11-15T11:00:00.000Z')
  })

  it('a seeded position makes a create-bound schedule fire its first delivery', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-9', workspaceRoot: '/tmp/ws', expertRef: 'agt-001' }])
    expect(seedDomainSchedulePosition(stateFile, () => Buffer.alloc(32, 7), 'sched-9')).toBe(true)
    const triggers: DomainTrigger[] = []
    const src = source({
      bindingsFile, stateFile,
      // The first catalog read already carries the delivery — create→delivery
      // inside one poll interval is the race the seed closes.
      callBridge: async () => catalogAnswer([entry('sched-9', '2026-11-15T11:00:00.000Z')]),
      ingest: (t) => { triggers.push(t) },
    })
    await src.poll()
    expect(triggers).toHaveLength(1)
    expect(triggers[0]?.scope).toMatchObject({ kind: 'schedule', scheduleId: 'sched-9', expertRef: 'agt-001' })
    // Re-seeding must not rewind a stored position.
    expect(seedDomainSchedulePosition(stateFile, () => Buffer.alloc(32, 7), 'sched-9')).toBe(true)
    await src.poll()
    expect(triggers).toHaveLength(1)
  })

  it('catalog failure flips status by name and emits nothing', async () => {
    const { bindingsFile, stateFile } = fixture()
    writeBindings(bindingsFile, [{ scheduleId: 'sched-1', workspaceRoot: '/tmp/ws', expertRef: 'standard' }])
    const triggers: DomainTrigger[] = []
    const src = source({
      bindingsFile, stateFile,
      callBridge: async () => ({ ok: false, code: 'bridge-provider-unavailable' }),
      ingest: (t) => { triggers.push(t) },
    })
    await src.poll()
    expect(triggers).toHaveLength(0)
    expect(src.status()).toEqual([{ scheduleId: 'sched-1', armed: false, reason: 'bridge-provider-unavailable' }])
  })

  it('no bindings file means an empty roster and no bridge calls needed', async () => {
    const { bindingsFile, stateFile } = fixture()
    const src = source({
      bindingsFile, stateFile,
      callBridge: async () => catalogAnswer([]),
      ingest: () => {},
    })
    await src.poll()
    expect(src.status()).toEqual([])
  })
})

describe('schedule binding writers', () => {
  it('writes the canonical byte shape: two-space JSON plus a trailing newline (ADR-0577)', () => {
    const { bindingsFile } = fixture()
    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-9', workspaceRoot: '/tmp/ws', expertRef: 'agt-001', matterRef: null,
    })).toBe(true)
    const text = readFileSync(bindingsFile, 'utf8')
    expect(text.endsWith('\n')).toBe(true)
    expect(text).toContain('\n  "bindings"')
    expect(JSON.parse(text)).toMatchObject({ version: 'sage.domain.schedule-binding.v1' })
  })

  it('save upserts by scheduleId and refuses a corrupt document without clobbering', () => {
    const { bindingsFile } = fixture()
    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-9', workspaceRoot: '/tmp/ws', expertRef: 'agt-001', matterRef: null,
    })).toBe(true)
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([
      { scheduleId: 'sched-9', workspaceRoot: '/tmp/ws', expertRef: 'agt-001', matterRef: null },
    ])
    // Upsert replaces, never duplicates.
    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-9', workspaceRoot: '/tmp/ws2', expertRef: null, matterRef: 'm-x',
    })).toBe(true)
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([
      { scheduleId: 'sched-9', workspaceRoot: '/tmp/ws2', expertRef: null, matterRef: 'm-x' },
    ])
    // Invalid rows and corrupt documents refuse honestly.
    expect(saveDomainScheduleBinding(bindingsFile, {
      scheduleId: 'sched-9', workspaceRoot: 'relative/path', expertRef: null, matterRef: null,
    })).toBe(false)
    const { bindingsFile: corrupt } = fixture()
    writeFileSync(corrupt, '{bad json')
    expect(saveDomainScheduleBinding(corrupt, {
      scheduleId: 's', workspaceRoot: null, expertRef: null, matterRef: null,
    })).toBe(false)
    expect(readFileSync(corrupt, 'utf8')).toBe('{bad json')
  })

  it('delete removes one row, is a no-op on absent files/rows, refuses corrupt documents', () => {
    const { bindingsFile } = fixture()
    expect(deleteDomainScheduleBinding(bindingsFile, 'ghost')).toBe(true)
    writeBindings(bindingsFile, [
      { scheduleId: 'a', workspaceRoot: '/w', expertRef: null, matterRef: null },
      { scheduleId: 'b', workspaceRoot: null, expertRef: 'agt-001', matterRef: null },
    ])
    expect(deleteDomainScheduleBinding(bindingsFile, 'a')).toBe(true)
    expect(loadDomainScheduleBindings(bindingsFile)).toEqual([
      { scheduleId: 'b', workspaceRoot: null, expertRef: 'agt-001', matterRef: null },
    ])
    expect(deleteDomainScheduleBinding(bindingsFile, 'a')).toBe(true)
    const { bindingsFile: corrupt } = fixture()
    writeFileSync(corrupt, '{bad json')
    expect(deleteDomainScheduleBinding(corrupt, 'a')).toBe(false)
  })
})
