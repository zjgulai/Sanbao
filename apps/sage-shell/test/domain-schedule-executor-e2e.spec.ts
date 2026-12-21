/** T15 end-to-end: schedule create 声明 executorRef → 绑定行+读位 → 送达 →
 *  Trigger → Ticket → 待办卡 → 确认 → Assignment dispatch（正确 agentPreset）→ ended.
 *
 *  The chain runs over the production objects — the real schedule store, the
 *  real bindings document + sealed read position, the real schedule Source,
 *  the real engine, the real `providers.domainDecide` shape. Scripted seams:
 *  `callBridge` (the upstream schedule service) and `sessionChannel.send`
 *  (records the exact Executor dispatch instead of touching a Host). */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createSchedule } from '../src/main/session/schedule.js'
import { saveDomainScheduleBinding, seedDomainSchedulePosition } from '../src/main/domain/schedule-source.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createNotificationDelivery } from '../src/main/notification/notification-delivery.js'
import { createNotificationStore } from '../src/main/notification/notification-store.js'
import {
  NOTIFICATION_DEFAULTS,
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUsageThresholdValues,
  type NotificationSettingsValues,
} from '../src/appservice/contracts.js'
import type { SettingsSnapshot } from '../src/main/settings/settings.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

const ROSTER = {
  kind: 'observed' as const,
  defaultPresetId: 'standard',
  presets: [
    { id: 'standard', isDefault: true },
    { id: 'agt-001', isDefault: false },
  ],
}

const snapshot = (notifications: Partial<NotificationSettingsValues> = {}): SettingsSnapshot => ({
  families: {
    general: readGeneralSettingsValues(null),
    shortcuts: readShortcutSettingsValues(null),
    usage: readUsageThresholdValues(null),
    onboarding: readOnboardingSettingsValues(null),
    notifications: readNotificationSettingsValues({ ...NOTIFICATION_DEFAULTS, ...notifications }),
  },
  savedAt: '2026-11-14T00:00:00.000Z',
  readState: 'read',
  code: null,
})

function systemUnderTest() {
  const root = mkdtempSync(join(tmpdir(), 'sage-sched-exec-e2e-'))
  roots.push(root)
  mkdirSync(join(root, 'sessions'), { recursive: true })
  mkdirSync(join(root, 'domain'), { recursive: true })
  writeFileSync(join(root, 'sessions', 'bindings.json'), JSON.stringify({ 'm-1': 's-1' }))

  const catalog = { entries: [] as unknown[] }
  const calls: { readonly endpoint: string; readonly payload: readonly unknown[] }[] = []
  const callBridge = async (endpoint: string, payload: readonly unknown[] = []) => {
    calls.push({ endpoint, payload })
    if (endpoint === 'schedule/create') {
      return { ok: true, result: { record: { id: 'sched-9', kind: 'after', title: '站会', scheduledAt: '2026-11-15T09:00:00.000Z' } } }
    }
    if (endpoint === 'schedule/catalog') return { ok: true, result: { entries: catalog.entries } }
    return { ok: false, code: 'bridge-provider-unavailable' }
  }

  const notifications = createNotificationStore({
    file: join(root, 'notifications', 'notifications.v1'),
    now: () => new Date().toISOString(),
    nextId: () => `n-${Math.random().toString(36).slice(2, 10)}`,
    randomKey: () => Buffer.alloc(32, 7),
  })
  const delivery = createNotificationDelivery({
    record: (request) => notifications.write(request),
    settings: () => snapshot({ needsActionInApp: true, taskDoneInApp: true, needsActionPush: false, taskDonePush: false }),
  })

  const recorded: { matterRef?: string, workspaceRoot?: string, text?: string, agentPreset?: string }[] = []
  const wiring = createDomainAutomationWiring({
    paths: { root } as never,
    notify: (input) => delivery.deliver(input),
    send: async (request) => {
      recorded.push(request)
      return { state: 'accepted', sessionId: 'sess-exec-1', requestId: 'req-exec-1', mode: 'queue' }
    },
    callBridge,
    runtimeEffective: () => ROSTER,
  })

  const schedule = createSchedule({
    callBridge,
    bindingsFile: join(root, 'sessions', 'bindings.json'),
    executor: {
      bindingsFile: join(root, 'domain', 'schedule-bindings.json'),
      stateFile: join(root, 'domain', 'schedule-state.v1'),
      workspaceRootOf: () => '/tmp/executor-root',
      runtimeEffective: () => ROSTER,
      randomKey: () => Buffer.alloc(32, 7),
    },
  })
  return { root, catalog, calls, notifications, wiring, recorded, schedule }
}

const catalogEntry = (id: string, lastDeliveryAt: string | null) => ({
  id, sessionId: 's-1', kind: 'after', title: '站会提醒', prompt: '提醒我写日报',
  status: 'active', scheduledAt: '2026-11-15T09:00:00.000Z', lastDeliveryAt,
})

describe('T15 end-to-end: schedule executorRef → trigger → ticket → confirm → dispatch', () => {
  it('declared executorRef lands the binding, the delivery mints a Ticket, and confirm dispatches the named preset', async () => {
    const sut = systemUnderTest()

    // 1. create with executorRef → upstream reminder + binding row + seeded position.
    const created = await sut.schedule.create({
      matterRef: 'm-1', title: '站会', prompt: '提醒我写日报',
      selector: { after_seconds: 60 }, executorRef: 'agt-001',
    })
    expect(created.state).toBe('created')
    expect(readFileSync(join(sut.root, 'domain', 'schedule-bindings.json'), 'utf8')).toContain('sched-9')

    // 2. delivery lands in the catalog → one poll → Trigger → pending Ticket + card.
    sut.catalog.entries.push(catalogEntry('sched-9', '2026-11-15T10:00:00.000Z'))
    await sut.wiring.domainSources.schedule.poll()
    const read = sut.wiring.providers.domain()
    if (read.state !== 'read') throw new Error('domain read unavailable')
    expect(read.tickets).toHaveLength(1)
    const ticket = read.tickets[0]!
    expect(ticket.state).toBe('pending')
    expect(ticket.threadKey).toBe('schedule:sched-9')
    expect(ticket.mandate.scope).toMatchObject({ kind: 'schedule', scheduleId: 'sched-9', workspaceRoot: '/tmp/executor-root', expertRef: 'agt-001' })
    const notice = sut.notifications.snapshot()
    if (notice.state !== 'read') throw new Error('notifications unavailable')
    const card = notice.items.find((item) => item.action?.kind === 'domain-ticket')
    expect(card?.body).toContain('执行专家：agt-001')

    // 3. confirm → Assignment dispatch with the declared preset → ended succeeded.
    const decided = await sut.wiring.providers.domainDecide({ operation: 'decide', ticketId: ticket.ticketId, action: 'confirm' })
    if (decided.state !== 'saved') throw new Error('decide refused')
    expect(decided.ticket.endReason).toBe('succeeded')
    expect(sut.recorded).toEqual([{
      matterRef: 'domain:schedule:sched-9',
      workspaceRoot: '/tmp/executor-root',
      text: ticket.instruction,
      agentPreset: 'agt-001',
    }])

    // 4. idempotent: re-polling the same delivery mints nothing.
    await sut.wiring.domainSources.schedule.poll()
    const reread = sut.wiring.providers.domain()
    if (reread.state !== 'read') throw new Error('domain read unavailable')
    expect(reread.tickets).toHaveLength(1)
    sut.wiring.stop()
  })

  it('redacts automation ticket text on read and confirmation, not the executor instruction or references', async () => {
    const sut = systemUnderTest()
    try {
      const name = '巡检 AGT-005 D04-05 A3 /Users/alice/secret'
      const executor = { workspaceRoot: sut.root, expertRef: 'agt-001', matterRef: 'matter-AGT-005' }
      const saved = sut.wiring.providers.automationWrite({
        operation: 'save',
        definition: { name, schedule: { kind: 'manual' }, playbookRef: 'book-A3', enabled: true, executor },
      })
      if (saved.state !== 'saved') throw new Error(`automation save: ${saved.state}`)
      const { definitionId } = saved.definition
      expect(sut.wiring.providers.automationWrite({ operation: 'run-now', definitionId }).state).toBe('ran')
      const read = sut.wiring.providers.domain()
      if (read.state !== 'read') throw new Error('domain read unavailable')
      expect(read.tickets).toHaveLength(1)
      const ticket = read.tickets[0]!
      expect(ticket.mandate.scope).toMatchObject({ ...executor, kind: 'automation', definitionId, playbookRef: 'book-A3' })
      const decided = await sut.wiring.providers.domainDecide({ operation: 'decide', ticketId: ticket.ticketId, action: 'confirm' })
      if (decided.state !== 'saved') throw new Error('decide refused')
      expect(sut.recorded[0]?.text).toContain(name)
      expect(sut.recorded[0]?.matterRef).toBe(executor.matterRef)
      for (const record of [ticket, decided.ticket]) {
        expect(record.summary).toBe('巡检 [REDACTED] [REDACTED] [REDACTED] [REDACTED]')
        expect(record.instruction).toContain(`执行自动化「${record.summary}」`)
        expect(record.instruction).toContain('触发事实：')
      }
    } finally {
      sut.wiring.stop()
    }
  })

  it("a 'default' executorRef dispatches the deployment default preset", async () => {
    const sut = systemUnderTest()
    await sut.schedule.create({
      matterRef: 'm-1', title: '站会', prompt: 'x', selector: { after_seconds: 60 }, executorRef: 'default',
    })
    sut.catalog.entries.push(catalogEntry('sched-9', '2026-11-15T10:00:00.000Z'))
    await sut.wiring.domainSources.schedule.poll()
    const read = sut.wiring.providers.domain()
    if (read.state !== 'read') throw new Error('domain read unavailable')
    const decided = await sut.wiring.providers.domainDecide({ operation: 'decide', ticketId: read.tickets[0]!.ticketId, action: 'confirm' })
    if (decided.state !== 'saved') throw new Error('decide refused')
    expect(decided.ticket.endReason).toBe('succeeded')
    expect(sut.recorded[0]?.agentPreset).toBe('standard')
    sut.wiring.stop()
  })

  it('a stale binding ref refuses by name at dispatch — failed, never executor-unbound', async () => {
    const sut = systemUnderTest()
    // A hand-declared row the roster does not carry (e.g. expert deleted later).
    expect(saveDomainScheduleBinding(join(sut.root, 'domain', 'schedule-bindings.json'), {
      scheduleId: 'sched-7', workspaceRoot: '/tmp/executor-root', expertRef: 'gone-99', matterRef: null,
    })).toBe(true)
    // Hand-declared rows must seed like store.create does — otherwise the
    // first catalog observation is the baseline and nothing fires.
    expect(seedDomainSchedulePosition(join(sut.root, 'domain', 'schedule-state.v1'), () => Buffer.alloc(32, 7), 'sched-7')).toBe(true)
    sut.catalog.entries.push(catalogEntry('sched-7', '2026-11-15T10:00:00.000Z'))
    await sut.wiring.domainSources.schedule.poll()
    const read = sut.wiring.providers.domain()
    if (read.state !== 'read') throw new Error('domain read unavailable')
    const decided = await sut.wiring.providers.domainDecide({ operation: 'decide', ticketId: read.tickets[0]!.ticketId, action: 'confirm' })
    if (decided.state !== 'saved') throw new Error('decide refused')
    expect(decided.ticket.endReason).toBe('failed')
    expect(decided.ticket.lastDispatch?.code).toBe('executor-preset-unknown')
    expect(sut.recorded).toHaveLength(0)
    sut.wiring.stop()
  })
})
