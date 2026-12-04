import { describe, expect, it } from 'vitest'

import {
  NOTIFICATION_DEFAULTS,
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUsageThresholdValues,
  type NotificationCategory,
  type NotificationSettingsValues,
  type NotificationWriteOutcome,
  type NotificationWriteRequest,
} from '../src/appservice/contracts.js'
import { createNotificationDelivery } from '../src/main/notification/notification-delivery.js'
import type { SettingsSnapshot } from '../src/main/settings/settings.js'

const families = (notifications: Partial<NotificationSettingsValues>) => ({
  general: readGeneralSettingsValues(null),
  shortcuts: readShortcutSettingsValues(null),
  usage: readUsageThresholdValues(null),
  onboarding: readOnboardingSettingsValues(null),
  notifications: readNotificationSettingsValues({ ...NOTIFICATION_DEFAULTS, ...notifications }),
})

const snapshot = (notifications: Partial<NotificationSettingsValues> = {}): SettingsSnapshot => ({
  families: families(notifications),
  savedAt: '2026-11-12T00:00:00.000Z',
  readState: 'read',
  code: null,
})

interface Harness {
  readonly writes: NotificationWriteRequest[]
  readonly pushed: { title: string, body: string }[]
  readonly badges: number[]
  readonly deliver: (input: { category: NotificationCategory, kind: 'task' | 'service' | 'system', title: string, body: string }) => void
  readonly refreshBadge: (pendingActionCount: number | null) => void
  readonly setPrefs: (next: Partial<NotificationSettingsValues>) => void
}

function harness(initial: Partial<NotificationSettingsValues> = {}, at = new Date('2026-11-12T12:00:00')): Harness {
  const writes: NotificationWriteRequest[] = []
  const pushed: { title: string, body: string }[] = []
  const badges: number[] = []
  const state = { prefs: initial }
  const write = (request: NotificationWriteRequest): NotificationWriteOutcome => {
    writes.push(request)
    return { state: 'saved', record: null, changed: request.operation === 'record' ? 1 : 0 }
  }
  const delivery = createNotificationDelivery({
    record: write,
    settings: () => snapshot(state.prefs),
    push: (title, body) => { pushed.push({ title, body }) },
    setBadge: (count) => { badges.push(count) },
    now: () => at,
  })
  return {
    writes, pushed, badges,
    deliver: delivery.deliver,
    refreshBadge: delivery.refreshBadge,
    setPrefs: (next) => { state.prefs = { ...state.prefs, ...next } },
  }
}

const billingEvent = { category: 'billing' as const, kind: 'service' as const, title: '账单估算已生成', body: '2026-11 · CNY 12.5' }

describe('notification delivery', () => {
  it('writes the in-app ledger record under defaults and never pushes', () => {
    const h = harness()
    h.deliver(billingEvent)
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]).toMatchObject({ operation: 'record', category: 'billing', kind: 'service' })
    expect(h.pushed).toHaveLength(0)
  })

  it('fires the OS push only when the matrix push key is on', () => {
    const h = harness({ billingPush: true })
    h.deliver(billingEvent)
    expect(h.pushed).toEqual([{ title: '账单估算已生成', body: '2026-11 · CNY 12.5' }])
  })

  it('suppresses push inside the DND window but still records in-app', () => {
    const h = harness({ billingPush: true, dndEnabled: true, dndStart: '09:00', dndEnd: '17:00' }, new Date('2026-11-12T12:00:00'))
    h.deliver(billingEvent)
    expect(h.pushed).toHaveLength(0)
    expect(h.writes).toHaveLength(1)
  })

  it('lets the needsAction push through the DND window per the pane copy', () => {
    const h = harness({ needsActionPush: true, dndEnabled: true, dndStart: '09:00', dndEnd: '17:00' }, new Date('2026-11-12T12:00:00'))
    h.deliver({ category: 'needsAction', kind: 'task', title: '需要处理', body: '有一条待确认' })
    expect(h.pushed).toEqual([{ title: '需要处理', body: '有一条待确认' }])
  })

  it('honours a DND window that wraps midnight', () => {
    const night = harness({ billingPush: true, dndEnabled: true, dndStart: '22:00', dndEnd: '08:00' }, new Date('2026-11-12T23:30:00'))
    night.deliver(billingEvent)
    expect(night.pushed).toHaveLength(0)
    const noon = harness({ billingPush: true, dndEnabled: true, dndStart: '22:00', dndEnd: '08:00' }, new Date('2026-11-12T12:00:00'))
    noon.deliver(billingEvent)
    expect(noon.pushed).toHaveLength(1)
  })

  it('skips the ledger write when the in-app key is off but still pushes', () => {
    const h = harness({ billingInApp: false, billingPush: true })
    h.deliver(billingEvent)
    expect(h.writes).toHaveLength(0)
    expect(h.pushed).toHaveLength(1)
  })

  it('badges the matter-list action count and clears when the pref is off', () => {
    const h = harness()
    h.refreshBadge(3)
    expect(h.badges).toEqual([3])
    h.setPrefs({ badgeNeedsAction: false })
    h.refreshBadge(3)
    expect(h.badges).toEqual([3, 0])
  })

  it('clears the badge when the pref is off even if the matter list is unavailable', () => {
    const h = harness({ badgeNeedsAction: false })
    h.refreshBadge(null)
    expect(h.badges).toEqual([0])
  })

  it('leaves the badge untouched when the matter list is unavailable', () => {
    const h = harness()
    h.refreshBadge(null)
    expect(h.badges).toHaveLength(0)
  })

  it('delivers without a push or badge surface without failing', () => {
    const writes: NotificationWriteRequest[] = []
    const delivery = createNotificationDelivery({
      record: (request) => { writes.push(request); return { state: 'saved', record: null, changed: 1 } },
      settings: () => snapshot({ billingPush: true }),
    })
    expect(() => delivery.deliver(billingEvent)).not.toThrow()
    expect(writes).toHaveLength(1)
  })
})
