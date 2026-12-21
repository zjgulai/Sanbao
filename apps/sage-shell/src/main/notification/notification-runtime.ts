/** index.ts composition for the notification delivery path (kept out of index.ts for the
 *  main-file line budget): ledger wiring + Electron push/badge surfaces + the billing
 *  producer hook. ADR-0467. */
import { app, Notification } from 'electron'

import type { BillingWriteRequest } from '../../appservice/contracts.js'
import type { SagePaths } from '../../profile/paths.js'

import { getActiveSealedCredentialStore } from '../authority/sealed-credential-store.js'
import type { BillingRead, BillingWriteOutcome } from '../commerce/billing-store.js'
import { createConfigurableEmailRelay } from './email-delivery.js'
import { createNotificationDelivery, type NotificationDeepLink, type NotificationDelivery } from './notification-delivery.js'
import { createNotificationWiring } from './notification-wiring.js'
import type { SettingsSnapshot } from '../settings/settings.js'

export interface NotificationRuntimeBillingWiring {
  billingStoreRead: () => BillingRead | undefined
  billingStoreWrite: (request: BillingWriteRequest) => BillingWriteOutcome | undefined
}

export interface NotificationRuntime {
  readonly wiring: ReturnType<typeof createNotificationWiring>
  readonly delivery: NotificationDelivery
}

export function createNotificationRuntime(deps: {
  readonly paths: SagePaths
  readonly settings: () => SettingsSnapshot
  readonly billingWiring: NotificationRuntimeBillingWiring
  readonly onNotificationClick?: (deepLink: NotificationDeepLink) => void
  readonly now?: () => Date
  readonly push?: (title: string, body: string, deepLink?: NotificationDeepLink) => void
}): NotificationRuntime {
  const wiring = createNotificationWiring(deps.paths)
  // S069/ADR-0466: the delivery path reads the persisted preference matrix on every event.
  const delivery = createNotificationDelivery({
    record: wiring.notificationWrite,
    settings: deps.settings,
    ...(deps.now === undefined ? {} : { now: deps.now }),
    ...(deps.push !== undefined
      ? { push: deps.push }
      : Notification.isSupported()
        ? {
            push: (title: string, body: string, deepLink?: NotificationDeepLink) => {
              const notification = new Notification({ title, body })
              if (deepLink !== undefined && deps.onNotificationClick !== undefined) {
                notification.on('click', () => { deps.onNotificationClick?.(deepLink) })
              }
              notification.show()
            },
          }
        : {}),
    setBadge: (count) => {
      if (process.platform === 'darwin') app.dock?.setBadge(count === 0 ? '' : String(count))
      else if (typeof app.setBadgeCount === 'function') app.setBadgeCount(count)
    },
    email: createConfigurableEmailRelay({
      readSecret: () => getActiveSealedCredentialStore()?.getSecret('EMAIL_NOTIFICATION_CREDENTIAL') ?? null,
    }),
  })
  // The billing domain's one real producer this batch: a generated estimate is a service
  // event the matrix can gate. Other categories stay unwired until a real event exists.
  const rawBillingStoreWrite = deps.billingWiring.billingStoreWrite
  deps.billingWiring.billingStoreWrite = (request) => {
    const outcome = rawBillingStoreWrite(request)
    if (outcome?.state === 'saved' && request.kind === 'billing-generate') {
      const read = deps.billingWiring.billingStoreRead()
      const record = read?.state === 'read'
        ? read.records.find((item) => item.recordId === outcome.id)
        : undefined
      if (record !== undefined) {
        delivery.deliver({
          category: 'billing',
          kind: 'service',
          title: '账单估算已生成',
          body: `${record.period} · ${record.currency} ${String(record.amount)}`,
        })
      }
    }
    return outcome
  }
  return { wiring, delivery }
}
