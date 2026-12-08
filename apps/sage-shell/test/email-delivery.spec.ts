import { describe, expect, it, vi } from 'vitest'

import { NOTIFICATION_DEFAULTS, type NotificationSettingsValues } from '../src/appservice/contracts.js'
import { createNotificationDelivery } from '../src/main/notification/notification-delivery.js'

function settings(over: Partial<NotificationSettingsValues>) {
  return () => ({ families: { notifications: { ...NOTIFICATION_DEFAULTS, ...over } } }) as never
}

function harness(over: Partial<NotificationSettingsValues>, withEmail = true, now = new Date('2026-12-08T12:00:00'))  {
  const email = vi.fn()
  const record = vi.fn(() => ({ state: 'saved' }) as never)
  const delivery = createNotificationDelivery({
    record,
    settings: settings(over),
    now: () => now,
    ...(withEmail ? { email } : {}),
  })
  return { delivery, email, record }
}

const event = { category: 'billing', kind: 'service', title: 'T', body: 'B' } as const

describe('BC-19 email delivery channel', () => {
  it('sends email only when the matrix key is on', () => {
    const on = harness({ billingEmail: true })
    on.delivery.deliver(event)
    expect(on.email).toHaveBeenCalledWith('T', 'B', undefined)

    const off = harness({ billingEmail: false })
    off.delivery.deliver(event)
    expect(off.email).not.toHaveBeenCalled()
  })

  it('stays silent and never throws when no email adapter is configured', () => {
    const h = harness({ billingEmail: true }, false)
    expect(() => h.delivery.deliver(event)).not.toThrow()
    expect(h.record).toHaveBeenCalledTimes(1)
  })

  it('DND suppresses email for non-urgent categories but not needsAction', () => {
    const dnd = { dndEnabled: true, dndStart: '22:00', dndEnd: '08:00' } as const
    const night = new Date('2026-12-08T23:30:00')
    const bill = harness({ billingEmail: true, ...dnd }, true, night)
    bill.delivery.deliver(event)
    expect(bill.email).not.toHaveBeenCalled()

    const urgent = harness({ needsActionEmail: true, ...dnd }, true, night)
    urgent.delivery.deliver({ ...event, category: 'needsAction' })
    expect(urgent.email).toHaveBeenCalledTimes(1)
  })

  it('a throwing email adapter never blocks the in-app ledger or push', () => {
    const record = vi.fn(() => ({ state: 'saved' }) as never)
    const push = vi.fn()
    const delivery = createNotificationDelivery({
      record,
      settings: settings({ billingEmail: true, billingPush: true }),
      push,
      email: () => { throw new Error('relay down') },
    })
    expect(() => delivery.deliver(event)).not.toThrow()
    expect(record).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(1)
  })
})
