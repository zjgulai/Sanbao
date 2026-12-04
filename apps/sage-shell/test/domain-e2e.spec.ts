/** T9 / Wave B end-to-end: 文件落入监听目录 → Trigger → Thread → Eval accept →
 *  待办卡 → 确认 → Assignment dispatch → Ticket ended.
 *
 *  Every seam in this chain is the production object — the sealed ticket store,
 *  the real engine, the real watch Source over a real directory, the real
 *  notification ledger + delivery matrix, the real `/.sage/domain` decide port
 *  shape (`providers.domainDecide`). The one scripted seam is
 *  `sessionChannel.send` — the Electron+Host bridge cannot run under vitest —
 *  and it only *records* the exact send the dispatch port would have made
 *  (matterRef, workspaceRoot, instruction, agentPreset). Session execution
 *  itself is proven by session-channel's own specs, not re-claimed here.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'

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

function systemUnderTest(root: string) {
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
  const sends: readonly unknown[] = []
  const recorded: { matterRef?: string, workspaceRoot?: string, text?: string, agentPreset?: string }[] = []
  const wiring = createDomainAutomationWiring({
    paths: { root } as never,
    notify: (input) => delivery.deliver(input),
    send: async (request) => {
      recorded.push(request)
      return { state: 'accepted', sessionId: 'sess-e2e-1', requestId: 'req-e2e-1', mode: 'queue' }
    },
  })
  return { notifications, wiring, recorded, sends }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A write can land before the OS watcher finishes arming — fs.watch exposes no
 *  "armed" signal, and the Source deliberately tolerates the gap (the next event's
 *  diff picks it up). The test mirrors that tolerance: keep rewriting — each write
 *  is a new version — until a diff sees one, bounded by the vitest timeout. */
async function untilLanded(write: () => void, landed: () => boolean, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    write()
    const stepDeadline = Math.min(Date.now() + 600, deadline)
    while (Date.now() < stepDeadline) {
      if (landed()) return true
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  return landed()
}

describe('T9 end-to-end: watch file → ticket → card → confirm → ended', () => {
  it('runs the whole chain over real stores and reports each hop by name', { timeout: 25_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-domain-e2e-'))
    roots.push(root)
    const watched = join(root, 'watched')
    mkdirSync(watched, { recursive: true })
    mkdirSync(join(root, 'domain'), { recursive: true })
    writeFileSync(join(root, 'domain', 'watch-sources.json'), JSON.stringify({
      version: 'sage.domain.watch.v1',
      rules: [{
        watchId: 'inbox-drop',
        name: '收件箱落盘',
        directory: watched,
        instruction: '检查新到的文件并给出处理建议。',
        workspaceRoot: '/tmp/executor-root',
        expertRef: 'preset-swe',
        matterRef: null,
      }],
    }), { mode: 0o600 })

    const sut = systemUnderTest(root)

    // Hop 1: the Source armed against the declared directory.
    const before = sut.wiring.providers.domain()
    expect(before.state).toBe('read')
    if (before.state !== 'read') return
    expect(before.sources).toEqual([
      { kind: 'fs-watch', watchId: 'inbox-drop', directory: watched, armed: true, reason: null },
    ])
    expect(before.tickets).toEqual([])

    // Hop 2: a file lands → fs.watch → debounced diff → Trigger → Eval accept → Ticket.
    let version = 0
    expect(await untilLanded(
      () => { version += 1; writeFileSync(join(watched, 'dropped.csv'), `a,b\n${version},2\n`) },
      () => {
        const read = sut.wiring.providers.domain()
        return read.state === 'read' && read.tickets.length === 1
      },
    )).toBe(true)

    const after = sut.wiring.providers.domain()
    if (after.state !== 'read') throw new Error('domain read unavailable')
    expect(after.tickets).toHaveLength(1)
    const ticket = after.tickets[0]
    expect(ticket?.state).toBe('pending')
    expect(ticket?.threadKey).toBe('watch:inbox-drop')
    expect(ticket?.mandate.policyVersion).toBe('sage.domain.policy.v1')
    expect(ticket?.mandate.scope).toMatchObject({ kind: 'fs-watch', workspaceRoot: '/tmp/executor-root', expertRef: 'preset-swe' })

    // Hop 3: the pending card is a real ledger row carrying the Ticket action.
    const notice = sut.notifications.snapshot()
    expect(notice.state).toBe('read')
    if (notice.state !== 'read') return
    const card = notice.items.find((item) => item.action?.kind === 'domain-ticket')
    expect(card?.title).toContain('待确认')
    expect(card?.action?.ticketId).toBe(ticket?.ticketId)

    // Hop 4: human confirm → Assignment dispatch → Ticket ended 'succeeded'.
    const decided = await sut.wiring.providers.domainDecide({
      operation: 'decide', ticketId: ticket?.ticketId ?? '', action: 'confirm',
    })
    expect(decided.state).toBe('saved')
    if (decided.state !== 'saved') return
    expect(decided.ticket.state).toBe('ended')
    expect(decided.ticket.endReason).toBe('succeeded')
    expect(decided.ticket.decidedAt).not.toBeNull()

    // Hop 5: the exact send the Executor channel received (recorded seam).
    expect(sut.recorded).toHaveLength(1)
    expect(sut.recorded[0]).toEqual({
      matterRef: 'domain:fs-watch:inbox-drop',
      workspaceRoot: '/tmp/executor-root',
      text: decided.ticket.instruction,
      agentPreset: 'preset-swe',
    })

    // Hop 6: the done card landed and the Channel wrote the end fact back to the Ticket.
    const doneNotice = sut.notifications.snapshot()
    if (doneNotice.state !== 'read') throw new Error('notifications unavailable')
    expect(doneNotice.items.filter((item) => item.title.startsWith('已完成'))).toHaveLength(1)
    expect(decided.ticket.lastDispatch).toEqual({ at: decided.ticket.lastDispatch?.at, code: null })

    // Hop 7: restart — the Ticket survives ended, the read position does not replay.
    sut.wiring.stop()
    const restarted = systemUnderTest(root)
    const reread = restarted.wiring.providers.domain()
    if (reread.state !== 'read') throw new Error('domain read unavailable after restart')
    expect(reread.tickets).toHaveLength(1)
    expect(reread.tickets[0]?.state).toBe('ended')
    expect(restarted.recorded).toEqual([])
    await sleep(1200)
    expect(restarted.wiring.providers.domain().state === 'read'
      ? restarted.wiring.providers.domain()
      : { tickets: [] }).toMatchObject({ tickets: [{ state: 'ended' }] })
    restarted.wiring.stop()
  })
})
