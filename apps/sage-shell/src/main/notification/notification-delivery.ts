/**
 * S069/ADR-0466: the notification delivery path behind the persisted preference matrix.
 *
 * One main-side dispatcher sits between a producer event and the three channels the Figma
 * settings pane exposes:
 *
 *   inApp  → the sealed notification ledger (the center list IS the in-app reminder)
 *   push   → the OS notification surface (Electron `Notification`, injected by index.ts)
 *   email  → injected relay (BC-19); without one the pref stays stored and delivery never claims it
 *
 * Rules this file keeps:
 *  1. Preferences are read fresh on every delivery — a settings save applies to the next
 *     event, never to a cached copy.
 *  2. The matrix key is `<category><Channel>` (needsActionPush, billingInApp, …). A category
 *     the record does not carry cannot be delivered — producers always pass one.
 *  3. DND suppresses push for taskDone/mention/billing but never needsAction — the pane copy
 *     promises 「勿扰期间只保留需要我处理的系统推送」, so the urgent category is the one
 *     channel that still rings. The in-app ledger record always lands regardless: the center
 *     is the user's own log, and silencing it would hide events the user never asked to lose.
 *     The window is wall-clock local time and may wrap midnight (22:00 → 08:00).
 *  4. `badgeNeedsAction` gates the dock badge; the count is the matter list's `action`
 *     partition (待我处理), supplied by the caller on every matter-list projection read.
 *     `null` means the matter list is unavailable — the badge stays untouched rather than
 *     showing a fabricated zero.
 *  5. An unreadable settings snapshot already folds to product defaults inside
 *     `settings.ts` (push/email off), so delivery under defaults can never fire a channel
 *     the user might have disabled — only the in-app log, which is the safe default.
 */
import {
  type NotificationCategory,
  type NotificationRecord,
  type NotificationSettingsValues,
  type NotificationWriteOutcome,
  type NotificationWriteRequest,
} from '../../appservice/contracts.js'

import type { SettingsSnapshot } from '../settings/settings.js'

/** CUX-15 (B5): notification click deep-link payload pointing back to the triggering matter/wait. */
export interface NotificationDeepLink {
  readonly matterRef: string
  readonly requestId?: string | null
}

export interface NotificationDeliveryDeps {
  /** The ledger write — the caller passes the raw store write. */
  readonly record: (request: NotificationWriteRequest) => NotificationWriteOutcome
  /** Fresh settings read for the preference matrix. */
  readonly settings: () => SettingsSnapshot
  /** OS push surface; absent means the platform cannot notify (honest gap, not an error). */
  readonly push?: (title: string, body: string, deepLink?: NotificationDeepLink) => void
  /** BC-19: outbound email relay. Absent means no relay is configured — the pref stays stored but
   *  delivery never claims it (fail-closed named skip, not an error). A throwing relay is isolated. */
  readonly email?: (title: string, body: string, deepLink?: NotificationDeepLink) => void
  /** Dock badge setter; count 0 clears. Absent means the platform has no badge. */
  readonly setBadge?: (count: number) => void
  /** Wall clock for the DND window; tests inject a fixed instant. */
  readonly now?: () => Date
}

export interface NotificationDelivery {
  /** Fan one producer event out to the channels its category allows. Never throws: a failed
   *  ledger write or a refused push leaves the event unrecorded by name, not by crash. */
  readonly deliver: (input: {
    readonly category: NotificationCategory
    readonly kind: NotificationRecord['kind']
    readonly title: string
    readonly body: string
    /** T9: optional Panel linkage minted by the producer (a domain Ticket card).
     *  Like `category` it is main-only — the route parser never accepts it. */
    readonly action?: { readonly kind: 'domain-ticket'; readonly ticketId: string }
    /** CUX-15: optional click target restoring/focusing the matter's Action Dock. */
    readonly deepLink?: NotificationDeepLink
    /** Explicit safety/approval gate override: `true` bypasses quiet-hours DND; `false` forces DND obedience. */
    readonly bypassDnd?: boolean
  }) => void
  /** Re-apply the dock badge from the matter list's action-partition count. `null` means
   *  the matter list read unavailable — the badge stays untouched rather than showing a
   *  fabricated zero. Called on every matter-list projection read. */
  readonly refreshBadge: (pendingActionCount: number | null) => void
}

type MatrixChannelKey = `${NotificationCategory}${'InApp' | 'Push' | 'Email'}`

const matrixKey = (category: NotificationCategory, channel: 'InApp' | 'Push' | 'Email'): MatrixChannelKey =>
  `${category}${channel}`

export const DEFAULT_QUIET_HOURS_START = '22:00'
export const DEFAULT_QUIET_HOURS_END = '08:00'
const CLOCK_HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/u

function parseClockMinutes(clock: string | undefined, fallback: string): number {
  const candidate = typeof clock === 'string' && CLOCK_HH_MM_RE.test(clock.trim()) ? clock.trim() : fallback
  const match = CLOCK_HH_MM_RE.exec(candidate)
  if (match === null) return 0
  return Number(match[1]) * 60 + Number(match[2])
}

export function isInQuietHoursWindow(
  values: { readonly dndEnabled: boolean; readonly dndStart?: string; readonly dndEnd?: string },
  at: Date,
): boolean {
  if (!values.dndEnabled) return false
  const start = parseClockMinutes(values.dndStart, DEFAULT_QUIET_HOURS_START)
  const end = parseClockMinutes(values.dndEnd, DEFAULT_QUIET_HOURS_END)
  if (start === end) return false
  const now = at.getHours() * 60 + at.getMinutes()
  return start < end ? now >= start && now < end : now >= start || now < end
}

export function createNotificationDelivery(deps: NotificationDeliveryDeps): NotificationDelivery {
  const now = deps.now ?? (() => new Date())
  const values = (): NotificationSettingsValues => deps.settings().families.notifications

  const refreshBadge = (pendingActionCount: number | null): void => {
    if (deps.setBadge === undefined) return
    if (!values().badgeNeedsAction) {
      deps.setBadge(0)
      return
    }
    if (pendingActionCount === null) return
    deps.setBadge(pendingActionCount)
  }

  return {
    deliver(input) {
      const prefs = values()
      if (prefs[matrixKey(input.category, 'InApp')]) {
        deps.record({
          operation: 'record', kind: input.kind, title: input.title, body: input.body, category: input.category,
          ...(input.action === undefined ? {} : { action: input.action }),
        })
      }
      const bypassesDnd = input.bypassDnd === true
        || (input.bypassDnd !== false && input.category === 'needsAction' && input.kind !== 'system')
      const dndSilences = isInQuietHoursWindow(prefs, now()) && !bypassesDnd
      if (prefs[matrixKey(input.category, 'Push')] && !dndSilences && deps.push !== undefined) {
        deps.push(input.title, input.body, input.deepLink)
      }
      if (prefs[matrixKey(input.category, 'Email')] && !dndSilences && deps.email !== undefined) {
        try {
          deps.email(input.title, input.body, input.deepLink)
        } catch {
          // A failing relay must not block the ledger or push that already ran.
        }
      }
    },
    refreshBadge,
  }
}
