/** R10 main-side construction, kept out of `index.ts` so the entry file stays under its
 *  1680-line contract. Pure wiring over the notification ledger; nothing here reads Electron. */
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type { NotificationWriteRequest } from '../../appservice/contracts.js'
import type { SagePaths } from '../../profile/paths.js'

import { createNotificationStore } from './notification-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export function createNotificationWiring(paths: SagePaths) {
  const notifications = createNotificationStore({
    file: join(paths.root, DATA_FILES.notificationsRecords),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
  })
  return {
    notifications: () => notifications.snapshot(),
    notificationWrite: (request: NotificationWriteRequest) => notifications.write(request),
  }
}
