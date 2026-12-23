/** @vitest-environment node */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  NOTIFICATION_DEFAULTS,
  readAccessibilitySettingsValues,
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUiSessionSettingsValues,
  readUsageThresholdValues,
  type NotificationSettingsValues,
  type NotificationWriteOutcome,
  type NotificationWriteRequest,
} from '../src/appservice/contracts.js'
import { sanitizeDisplayDataRoot } from '../src/domain/security-display.js'
import { createApprovalGrantStore } from '../src/main/authority/approval-grants.js'
import { adoptablePath, expandAdoptablePath } from '../src/main/domain/declaration-fields.js'
import { handleDomainSourceWrite } from '../src/main/domain/domain-source-mutations.js'
import { createDomainWatchSource } from '../src/main/domain/watch-source.js'
import { mutateInboxChannels, readInboxChannels, subscribeInboxChannelChanges } from '../src/main/inbox/inbox-channel-store.js'
import { readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import {
  dispatchPlatformWebhookPush,
  sendMultiChannelReply,
} from '../src/main/inbox/inbox-platform-reply.js'
import {
  requestFeishuWsEndpoint,
} from '../src/main/inbox/inbox-provider-feishu-ws.js'
import {
  createInboxFileDropProvider,
  createInboxFileDropWatcher,
  FILE_DROP_SENDER_LABEL,
  inboxDropDir,
  isIgnoredInboxDropFile,
  isSupportedInboxBusinessFile,
} from '../src/main/inbox/inbox-provider-file.js'
import { createWecomWebhookReceiver } from '../src/main/inbox/inbox-provider-wecom-webhook.js'
import { createInboxWiring } from '../src/main/main-inbox-wiring.js'
import {
  createNotificationDelivery,
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  isInQuietHoursWindow,
} from '../src/main/notification/notification-delivery.js'
import type { SettingsSnapshot } from '../src/main/settings/settings.js'

const tempDirs: string[] = []
const teardowns: Array<() => Promise<void> | void> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (teardowns.length > 0) {
    const fn = teardowns.pop()
    if (fn !== undefined) await Promise.resolve(fn()).catch(() => undefined)
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('TKT-F5-01a (1): safe leading ~ / ~/ path expansion & system-root / $SAGE_ROOT blocks', () => {
  it('expands exact ~ and leading ~/ safely, resolves explicit symlinks, and round-trips ~/ display masking', () => {
    const fakeUsers = makeTempDir('sage-f5-users-')
    const fakeHome = join(fakeUsers, 'alice')
    const sageRoot = join(fakeHome, 'Library', 'Application Support', 'Sage')
    mkdirSync(sageRoot, { recursive: true })

    // Lexical expansion when target does not yet exist
    const nonExistentInbox = expandAdoptablePath('~/Documents/Sage-Inbox', {
      homeDir: fakeHome,
      sageRoot,
    })
    expect(nonExistentInbox).toBe(join(fakeHome, 'Documents', 'Sage-Inbox'))
    expect(adoptablePath('~/Documents/Sage-Inbox', { homeDir: fakeHome, sageRoot })).toBe(true)
    expect(adoptablePath('~', { homeDir: fakeHome, sageRoot })).toBe(true)
    expect(expandAdoptablePath('~', { homeDir: fakeHome, sageRoot })).toBe(fakeHome)

    // Real macOS /Users/<name> display redaction reuses sanitizeDisplayDataRoot without duplicating logic
    expect(sanitizeDisplayDataRoot('/Users/alice/Documents/Sage-Inbox')).toBe('~/Documents/Sage-Inbox')

    // Resolves valid user symlink when target exists
    const realTarget = join(fakeHome, 'Desktop', 'RealDrop')
    mkdirSync(realTarget, { recursive: true })
    mkdirSync(join(fakeHome, 'Documents'), { recursive: true })
    const linkPath = join(fakeHome, 'Documents', 'Linked-Inbox')
    symlinkSync(realTarget, linkPath)
    const expandedLink = expandAdoptablePath('~/Documents/Linked-Inbox', {
      homeDir: fakeHome,
      sageRoot,
    })
    expect(expandedLink).not.toBeNull()
    expect(expandedLink?.endsWith('/Desktop/RealDrop')).toBe(true)
  })

  it('strictly blocks .. traversal, system roots, NUL bytes, >4096 length, and $SAGE_ROOT private directories', () => {
    const fakeHome = makeTempDir('sage-f5-home-')
    const sageRoot = makeTempDir('sage-f5-root-')
    mkdirSync(join(sageRoot, 'approvals'), { recursive: true })

    const blockedInputs: unknown[] = [
      '',
      null,
      undefined,
      42,
      'relative/Documents/Sage-Inbox',
      '~otheruser/Documents/Sage-Inbox',
      '~/Documents/../../etc/passwd',
      '~/Documents/../Other',
      '/Users/alice/../bob/Documents',
      `~/Documents/bad\u0000file`,
      `/${'a'.repeat(4097)}`,
      '/',
      '/etc',
      '/etc/passwd',
      '/private/etc',
      '/private/etc/hosts',
      '/System',
      '/System/Library',
      '/usr',
      '/usr/local/bin',
      '/bin',
      '/sbin',
      '/Library',
      '/Library/Application Support',
      '/var',
      '/private/var',
      '/var/log',
      '/var/db',
      sageRoot,
      join(sageRoot, 'approvals'),
      join(sageRoot, 'preferences', 'settings.v1'),
    ]

    for (const candidate of blockedInputs) {
      expect(expandAdoptablePath(candidate, { homeDir: fakeHome, sageRoot })).toBeNull()
      expect(adoptablePath(candidate, { homeDir: fakeHome, sageRoot })).toBe(false)
    }

    // Blocks symlink escaping into /etc or $SAGE_ROOT
    const escapeEtc = join(fakeHome, 'escape-etc')
    symlinkSync('/etc', escapeEtc)
    expect(expandAdoptablePath('~/escape-etc', { homeDir: fakeHome, sageRoot })).toBeNull()
    expect(expandAdoptablePath('~/escape-etc/hosts', { homeDir: fakeHome, sageRoot })).toBeNull()

    const escapeSageRoot = join(fakeHome, 'escape-root')
    symlinkSync(sageRoot, escapeSageRoot)
    expect(expandAdoptablePath('~/escape-root/approvals', { homeDir: fakeHome, sageRoot })).toBeNull()
  })

  it('allows ~/... watch directory in handleDomainSourceWrite while rejecting $SAGE_ROOT self-watch', async () => {
    const sageRoot = makeTempDir('sage-f5-domain-root-')
    const watchSource = createDomainWatchSource({
      rulesFile: join(sageRoot, 'domain', 'watch-sources.json'),
      stateFile: join(sageRoot, 'domain', 'watch-state.v1'),
      ingest: () => {},
      now: () => '2026-12-21T01:00:00.000Z',
      randomKey: () => randomBytes(32),
    })
    teardowns.push(() => watchSource.stop())

    const stubSchedule = { reload: async () => {}, status: () => [] }
    const stubWebhook = { reload: () => {}, status: () => [] }

    const refusedRoot = await handleDomainSourceWrite(
      { root: sageRoot, watchSource, scheduleSource: stubSchedule, webhookSource: stubWebhook },
      {
        operation: 'source-save',
        sourceType: 'fs-watch',
        id: 'watch-self-root',
        directory: join(sageRoot, 'inbox'),
        instruction: 'should fail',
      },
    )
    expect(refusedRoot).toEqual({ state: 'refused', code: 'workspace-path-not-adoptable' })

    const acceptedTilde = await handleDomainSourceWrite(
      { root: sageRoot, watchSource, scheduleSource: stubSchedule, webhookSource: stubWebhook },
      {
        operation: 'source-save',
        sourceType: 'fs-watch',
        id: 'watch-sage-inbox',
        directory: '~/Documents/Sage-Inbox-F5-NonExistent-Probe',
        instruction: '整理投递文件',
      },
    )
    expect(acceptedTilde.state).toBe('sources-saved')
  })
})

describe('TKT-F5-01a (2): 48b Sage-Inbox live watcher -> 48 收件 pending 文件投递 items', () => {
  it('creates ~/Documents/Sage-Inbox with 0o700 on explicit enable, captures real business files & JSON, ignores temp/dotfiles, dedupes, and closes cleanly', { timeout: 30_000 }, async () => {
    const fakeHome = makeTempDir('sage-f5-inbox-home-')
    const sageRoot = makeTempDir('sage-f5-inbox-root-')

    const createdCh = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'file',
      name: '本地文件投递',
      credentialsRef: null,
      wakePolicy: { mode: 'poll', intervalSec: 300 },
      deliveryMode: 'realtime',
    })
    expect(createdCh.state).toBe('saved')
    if (createdCh.state !== 'saved') throw new Error('channel create failed')

    expect(isIgnoredInboxDropFile('.DS_Store')).toBe(true)
    expect(isIgnoredInboxDropFile('report.xlsx.crdownload')).toBe(true)
    expect(isIgnoredInboxDropFile('draft.tmp')).toBe(true)
    expect(isIgnoredInboxDropFile('.hidden.pdf')).toBe(true)
    expect(isIgnoredInboxDropFile('~$budget.xlsx')).toBe(true)

    for (const name of ['q4.xlsx', 'orders.csv', 'spec.pdf', 'sop.docx', 'note.md', 'shot.png', 'item.jpg', 'pack.zip']) {
      expect(isSupportedInboxBusinessFile(name)).toBe(true)
    }

    const arrivals: Array<{ externalId: string; senderName: string; text: string }> = []
    const watcher = createInboxFileDropWatcher({
      directory: '~/Documents/Sage-Inbox',
      homeDir: fakeHome,
      root: sageRoot,
      channelId: createdCh.id,
      enabled: true,
      createOnEnable: true,
      debounceMs: 40,
      stabilityMs: 30,
      onArrival: (msgs) => {
        for (const m of msgs) arrivals.push({ externalId: m.externalId, senderName: m.senderName, text: m.text })
      },
    })
    teardowns.push(() => watcher.close())

    expect(watcher.start()).toBe(true)
    expect(watcher.armed()).toBe(true)

    const dropDir = join(fakeHome, 'Documents', 'Sage-Inbox')
    expect(existsSync(dropDir)).toBe(true)
    expect(statSync(dropDir).mode & 0o777).toBe(0o700)

    // Write ignored noise files + real business files + legacy JSON message
    writeFileSync(join(dropDir, '.DS_Store'), 'noise')
    writeFileSync(join(dropDir, 'partial.xlsx.crdownload'), 'downloading')
    writeFileSync(join(dropDir, 'temp.tmp'), 'scratch')
    writeFileSync(join(dropDir, '.hidden.csv'), 'a,b')
    writeFileSync(join(dropDir, '2026Q4退货报表.xlsx'), Buffer.from('PK\x03\x04fake-xlsx-bytes'))
    writeFileSync(join(dropDir, 'sku-inventory.csv'), 'sku,qty\nA01,120\n', 'utf8')
    writeFileSync(
      join(dropDir, 'legacy-msg.json'),
      JSON.stringify({ externalId: 'json-msg-1', senderName: '仓储专员', text: '请核对退货批次' }),
      'utf8',
    )

    // macOS FSEvents can coalesce or delay directory events under heavy load; keep a generous
    // polling window below the 30s vitest timeout so the deterministic scanNow fallback has room.
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline && arrivals.length < 3) {
      await new Promise((r) => setTimeout(r, 50))
    }
    if (arrivals.length < 3) {
      // Fallback deterministic scan if OS FSEvents coalesced under CI load
      await watcher.scanNow()
    }

    const stored = readInboxMessages(sageRoot)
    expect(stored.state).toBe('read')
    if (stored.state !== 'read') throw new Error('inbox messages unreadable')
    expect(stored.messages).toHaveLength(3)

    const xlsxMsg = stored.messages.find((m) => m.text.includes('2026Q4退货报表.xlsx'))
    expect(xlsxMsg).toBeDefined()
    expect(xlsxMsg?.senderName).toBe(FILE_DROP_SENDER_LABEL)
    expect(xlsxMsg?.readAt).toBeNull()
    expect(xlsxMsg?.matterRef).toBeNull()

    const csvMsg = stored.messages.find((m) => m.text.includes('sku-inventory.csv'))
    expect(csvMsg?.senderName).toBe(FILE_DROP_SENDER_LABEL)

    const jsonMsg = stored.messages.find((m) => m.externalId === 'json-msg-1')
    expect(jsonMsg?.senderName).toBe('仓储专员')

    // Re-scan without content change produces zero duplicates
    const rescanned = await watcher.scanNow()
    expect(rescanned).toEqual([])
    const storedAgain = readInboxMessages(sageRoot)
    expect(storedAgain.state === 'read' ? storedAgain.messages.length : -1).toBe(3)

    // Clean teardown releases watcher and prevents post-close ingestion
    watcher.close()
    expect(watcher.armed()).toBe(false)
    writeFileSync(join(dropDir, 'after-close.pdf'), '%PDF-1.7')
    await new Promise((r) => setTimeout(r, 150))
    const afterClose = readInboxMessages(sageRoot)
    expect(afterClose.state === 'read' ? afterClose.messages.length : -1).toBe(3)
  })

  it('supports business drop files alongside JSON in per-channel createInboxFileDropProvider', async () => {
    const sageRoot = makeTempDir('sage-f5-provider-root-')
    const channelId = 'INB-00000099'
    const dir = inboxDropDir(sageRoot, channelId)
    mkdirSync(dir, { recursive: true })

    writeFileSync(join(dir, '.DS_Store'), 'x')
    writeFileSync(join(dir, 'pending.pdf.crdownload'), 'x')
    writeFileSync(join(dir, 'packing-list.pdf'), '%PDF-1.4 sample')
    writeFileSync(join(dir, 'note.json'), JSON.stringify({ externalId: 'm-1', senderName: '甲', text: '清单已上传' }))

    const provider = createInboxFileDropProvider({ root: sageRoot })
    const res = await provider({
      channel: {
        channelId,
        type: 'feishu',
        source: 'file',
        name: '投递通道',
        chatId: null,
        credentialsRef: null,
        wakePolicy: { mode: 'poll', intervalSec: 60 },
        deliveryMode: 'silent',
        status: 'active',
        lastPollAt: null,
        lastError: null,
        createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
      credentialsRef: null,
    })
    expect(res.state).toBe('fetched')
    if (res.state !== 'fetched') throw new Error('expected fetched')
    expect(res.messages).toHaveLength(2)
    expect(res.messages.some((m) => m.senderName === FILE_DROP_SENDER_LABEL && m.text.includes('packing-list.pdf'))).toBe(true)
    expect(res.messages.some((m) => m.externalId === 'm-1')).toBe(true)
  })

  it('wires createInboxWiring dynamically: cold boot with 0 file channels creates 0 dirs/watchers; enabling ~/... file channel arms 0o700 watcher, ingests .xlsx into 48 inbox, and closes cleanly on pause & stop()', { timeout: 30_000 }, async () => {
    const fakeHome = makeTempDir('sage-f5-wiring-home-')
    const sageRoot = makeTempDir('sage-f5-wiring-root-')
    const delivered: Array<{ title: string; body: string }> = []

    const wiring = createInboxWiring({
      root: sageRoot,
      homeDir: fakeHome,
      fileDropDebounceMs: 35,
      fileDropStabilityMs: 25,
      credentialPresence: async () => 'missing',
      deliver: (notice) => { delivered.push({ title: notice.title, body: notice.body }) },
      messageDeps: {
        knownChannel: (id) => {
          const snap = readInboxChannels(sageRoot)
          return snap.state === 'read' ? (snap.channels.find((c) => c.channelId === id)?.type ?? null) : null
        },
        knownMatter: () => false,
      },
    })
    teardowns.push(() => wiring.stop())

    // 1. Cold boot with zero active file channels: must NOT create ~/Documents/Sage-Inbox or arm fs.watch
    wiring.start()
    const expectedDropDir = join(fakeHome, 'Documents', 'Sage-Inbox')
    expect(existsSync(expectedDropDir)).toBe(false)
    expect(wiring.activeFileWatchChannelIds()).toEqual([])

    // 2. Enable a file channel with ~/Documents/Sage-Inbox via mutateInboxChannels (same writer POST /.sage/inbox/channels calls)
    //    -> subscription reconciles immediately without manual sync call!
    const chOutcome = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'file',
      name: '48b本地投递',
      dropDirectory: '~/Documents/Sage-Inbox',
      credentialsRef: null,
      wakePolicy: { mode: 'poll', intervalSec: 300 },
      deliveryMode: 'realtime',
    })
    expect(chOutcome.state).toBe('saved')
    if (chOutcome.state !== 'saved') throw new Error('failed to create channel')

    expect(existsSync(expectedDropDir)).toBe(true)
    expect(statSync(expectedDropDir).mode & 0o777).toBe(0o700)
    expect(wiring.activeFileWatchChannelIds()).toEqual([chOutcome.id])

    // 3. Drop real .xlsx file -> lands in 48 收件 queue + realtime arrival delivery.
    //    Keep a 20s window (below the 30s timeout) for macOS FSEvents jitter under load.
    writeFileSync(join(expectedDropDir, 'Q4_SKU_Restock.xlsx'), Buffer.from('PK\x03\x04restock-sheet'))
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      const snap = readInboxMessages(sageRoot)
      if (snap.state === 'read' && snap.messages.length >= 1) break
      await new Promise((r) => setTimeout(r, 50))
    }

    const messages = readInboxMessages(sageRoot)
    expect(messages.state).toBe('read')
    if (messages.state !== 'read') throw new Error('messages unreadable')
    expect(messages.messages).toHaveLength(1)
    expect(messages.messages[0]).toMatchObject({
      channelId: chOutcome.id,
      senderName: FILE_DROP_SENDER_LABEL,
      readAt: null,
      matterRef: null,
    })
    expect(messages.messages[0]?.text).toContain('Q4_SKU_Restock.xlsx')
    expect(delivered).toHaveLength(1)
    expect(delivered[0]?.title).toContain('48b本地投递')

    // 4. Pausing channel via mutateInboxChannels closes its fs.watch handle automatically
    expect(mutateInboxChannels(sageRoot, { kind: 'channel-update', channelId: chOutcome.id, status: 'paused' }).state).toBe('saved')
    expect(wiring.activeFileWatchChannelIds()).toEqual([])

    // 5. Re-enabling arms again automatically, and stop() tears down all watchers & listeners cleanly
    expect(mutateInboxChannels(sageRoot, { kind: 'channel-update', channelId: chOutcome.id, status: 'active' }).state).toBe('saved')
    expect(wiring.activeFileWatchChannelIds()).toEqual([chOutcome.id])
    wiring.stop()
    expect(wiring.activeFileWatchChannelIds()).toEqual([])
  })

  it('does not notify channel-config subscribers on channel-poll-record and preserves Feishu WS reconnect backoff on disconnect', async () => {
    const sageRoot = makeTempDir('sage-f5-ws-backoff-')
    let configEvents = 0
    const unsub = subscribeInboxChannelChanges(sageRoot, () => {
      configEvents += 1
    })
    teardowns.push(unsub)

    const ch = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'platform',
      name: '飞书长连接测试',
      credentialsRef: 'FEISHU_APP_CREDENTIAL',
      wakePolicy: { mode: 'websocket', intervalSec: 300 },
      deliveryMode: 'silent',
    })
    expect(ch.state).toBe('saved')
    if (ch.state !== 'saved') throw new Error('channel create failed')
    expect(configEvents).toBe(1)

    // channel-poll-record is a status telemetry write, NOT a config mutation — must not trigger config subscribers
    expect(mutateInboxChannels(sageRoot, { kind: 'channel-poll-record', channelId: ch.id, ok: true }).state).toBe('saved')
    expect(mutateInboxChannels(sageRoot, { kind: 'channel-poll-record', channelId: ch.id, ok: false, error: 'feishu-ws-closed' }).state).toBe('saved')
    expect(configEvents).toBe(1)

    // Verify Feishu WS disconnect inside createInboxWiring schedules backoff instead of zero-backoff reconnect loop
    let wsCreates = 0
    const closeListeners: Array<() => void> = []
    const wiring = createInboxWiring({
      root: sageRoot,
      credentialPresence: async () => 'configured',
      resolveCredential: async () => ({
        state: 'resolved',
        value: JSON.stringify({ appId: 'cli_test', appSecret: 'sec_test' }),
      }),
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          code: 0,
          data: { URL: 'ws://127.0.0.1:9999/ws?service_id=1', ClientConfig: { PingInterval: 120 } },
        }),
      }),
      createWebSocket: () => {
        wsCreates += 1
        return {
          addEventListener(type, listener) {
            if (type === 'close') closeListeners.push(listener as () => void)
          },
          send() {},
          close() {},
        }
      },
      deliver: () => {},
      messageDeps: {
        knownChannel: () => 'feishu',
        knownMatter: () => false,
      },
    })
    teardowns.push(() => wiring.stop())

    // Reset channel status to active before starting wiring
    mutateInboxChannels(sageRoot, { kind: 'channel-update', channelId: ch.id, status: 'active' })
    wiring.start()
    await wiring.syncFeishuWs()
    expect(wsCreates).toBe(1)

    // Simulate remote WebSocket disconnect: must NOT synchronously re-enter connectChannel (wsCreates stays 1 during backoff window)
    closeListeners[0]?.()
    await new Promise((r) => setTimeout(r, 50))
    expect(wsCreates).toBe(1)
    wiring.stop()
  })
})

describe('TKT-F5-01a (3): B03 sealed grant ledger readback, honest webhook receipts, and 75 quiet-hours DND', () => {
  it('enforces 0600 mode, atomic sealed write + readback verification, and fail-closed corruption/symlink rejection in approval-grants', () => {
    const dir = makeTempDir('sage-f5-b03-')
    const ledgerFile = join(dir, 'approvals', 'grants.v1')
    let seq = 0
    const store = createApprovalGrantStore({
      file: ledgerFile,
      now: () => '2026-12-21T02:00:00.000Z',
      nextId: () => String(++seq),
      randomKey: () => randomBytes(32),
    })

    const created = store.register({
      scope: 'connector',
      ref: 'shopify',
      toolClass: 'readonly',
      allowedOnce: true,
      expiresAt: '2026-12-22T00:00:00.000Z',
      sourceRequestId: 'req-b03-1',
    })
    expect(created).not.toBeNull()
    expect(statSync(ledgerFile).mode & 0o777).toBe(0o600)
    expect(statSync(join(dir, 'approvals', '.device-key')).mode & 0o777).toBe(0o600)

    // Ciphertext on disk never leaks plain ref text
    const rawOnDisk = readFileSync(ledgerFile, 'utf8')
    expect(rawOnDisk).not.toContain('req-b03-1')
    expect(store.list()).toHaveLength(1)

    // Single-use consumption persists and passes readback verification
    const consumed = store.covers({
      matterRef: 'matter:9',
      workspaceRoot: '/tmp/ws',
      toolName: 'mcp__shopify__list_orders',
    })
    expect(consumed?.grantId).toBe(created?.grantId)
    expect(consumed?.consumedAt).toBe('2026-12-21T02:00:00.000Z')
    expect(store.list()).toEqual([])

    // Corrupting the sealed bytes fails closed (null, never empty array)
    writeFileSync(ledgerFile, '{"v":1,"iv":"bad","tag":"bad","data":"bad"}', { mode: 0o600 })
    expect(store.list()).toBeNull()
    expect(store.covers({ matterRef: 'matter:9', workspaceRoot: '/tmp/ws', toolName: 'mcp__shopify__list_orders' })).toBeNull()
    expect(
      store.register({
        scope: 'matter',
        ref: 'matter:9',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'req-b03-2',
      }),
    ).toBeNull()

    // Planted symlink at ledger path fails closed
    rmSync(ledgerFile, { force: true })
    const targetOutside = join(dir, 'outside.json')
    writeFileSync(targetOutside, '{}')
    symlinkSync(targetOutside, ledgerFile)
    expect(store.list()).toBeNull()
    expect(
      store.register({
        scope: 'matter',
        ref: 'matter:9',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'req-b03-3',
      }),
    ).toBeNull()
  })

  it('records honest webhook push & callback receipts (ok / httpStatus / error) over local 127.0.0.1 HTTP without faking success', async () => {
    let mode: 'ok-feishu' | 'http-200-rejected' | 'http-502' | 'bad-json' = 'ok-feishu'
    const srv: Server = createServer((_req, res) => {
      if (mode === 'ok-feishu') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ code: 0, msg: 'success' }))
        return
      }
      if (mode === 'http-200-rejected') {
        // Real Feishu/WeCom failure pattern: HTTP 200 with non-zero errcode/code
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ errcode: 93000, errmsg: 'invalid webhook key' }))
        return
      }
      if (mode === 'http-502') {
        res.writeHead(502, { 'content-type': 'text/plain' })
        res.end('Bad Gateway')
        return
      }
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html>gateway error</html>')
    })
    await new Promise<void>((resolveListen) => srv.listen(0, '127.0.0.1', () => resolveListen()))
    teardowns.push(() => new Promise<void>((resolveClose) => srv.close(() => resolveClose())))
    const port = (srv.address() as { port: number }).port
    const localUrl = `http://127.0.0.1:${String(port)}/hook`

    const okReceipt = await dispatchPlatformWebhookPush({
      platform: 'feishu',
      webhookUrl: localUrl,
      text: '库存巡检完成',
      signSecret: 'feishu-sign-sec',
      now: () => 1_766_000_000_000,
    })
    expect(okReceipt).toEqual({ ok: true, httpStatus: 200, error: null, replyId: 'feishu-webhook-sent' })

    mode = 'http-200-rejected'
    const fake200Receipt = await dispatchPlatformWebhookPush({
      platform: 'wecom',
      webhookUrl: localUrl,
      text: '企微推送',
    })
    expect(fake200Receipt).toEqual({ ok: false, httpStatus: 200, error: 'wecom-errcode-93000', replyId: null })

    mode = 'http-502'
    const err502Receipt = await dispatchPlatformWebhookPush({
      platform: 'wecom',
      webhookUrl: localUrl,
      text: '企微推送',
    })
    expect(err502Receipt).toEqual({ ok: false, httpStatus: 502, error: 'http-502', replyId: null })

    mode = 'bad-json'
    const badJsonReceipt = await dispatchPlatformWebhookPush({
      platform: 'feishu',
      webhookUrl: localUrl,
      text: '非 JSON 响应',
    })
    expect(badJsonReceipt).toEqual({ ok: false, httpStatus: 200, error: 'invalid-json-receipt', replyId: null })

    // sendMultiChannelReply surfaces httpStatus & error honestly on failure
    const failedWecomReply = await sendMultiChannelReply(
      {
        resolveCredential: async () => ({
          state: 'resolved',
          value: JSON.stringify({ webhookKey: 'botkey12345678' }),
        }),
        fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
      },
      {
        channel: {
          channelId: 'INB-WECOM001',
          type: 'wecom',
          source: 'platform',
          name: '企微群',
          chatId: null,
          credentialsRef: 'WECOM_CRED',
          wakePolicy: { mode: 'webhook', intervalSec: 300 },
          deliveryMode: 'silent',
          status: 'active',
          lastPollAt: null,
          lastError: null,
          createdAt: '2026-12-21T00:00:00.000Z',
          updatedAt: '2026-12-21T00:00:00.000Z',
        },
        externalId: 'ext-1',
        text: '测试回复',
        sendFeishu: async () => ({ ok: false, code: 'unused', message: 'unused' }),
      },
    )
    expect(failedWecomReply).toMatchObject({
      ok: false,
      code: 'wecom-reply-http-error',
      httpStatus: 503,
      error: 'http-503',
    })

    // requestFeishuWsEndpoint surfaces httpStatus & error honestly on failure
    const wsFail = await requestFeishuWsEndpoint({
      appId: 'cli_1',
      appSecret: 'sec_1',
      fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ code: 9999 }) }),
    })
    expect(wsFail).toEqual({
      ok: false,
      code: 'feishu-ws-endpoint-http-failed',
      httpStatus: 401,
      error: 'http-401',
    })

    // Inbound WeCom webhook receiver does not fake 200 when onMessage throws, and unmarks dedup key for retry
    let shouldThrow = true
    const verifyKey = 'wecom-token-f5'
    const receiver = createWecomWebhookReceiver({
      port: 0,
      now: () => 1_766_000_000_000,
      resolveChannel: (id) => (id === 'INB-WC1' ? { channelId: id, verifyKey } : null),
      onMessage: () => {
        if (shouldThrow) throw new Error('disk full')
      },
    })
    const rxPort = await receiver.start()
    teardowns.push(() => receiver.stop())

    const ts = '1766000000'
    const nonce = 'n1'
    const sig = createHash('sha1').update([verifyKey, ts, nonce].sort().join(''), 'utf8').digest('hex')
    const xml = '<xml><MsgId>m-retry-1</MsgId><FromUserName>u1</FromUserName><Content>hello</Content><CreateTime>1766000000</CreateTime></xml>'

    const firstAttempt = await fetch(
      `http://127.0.0.1:${String(rxPort)}/wecom/INB-WC1?signature=${sig}&timestamp=${ts}&nonce=${nonce}`,
      { method: 'POST', body: xml },
    )
    expect(firstAttempt.status).toBe(500)

    shouldThrow = false
    const retryAttempt = await fetch(
      `http://127.0.0.1:${String(rxPort)}/wecom/INB-WC1?signature=${sig}&timestamp=${ts}&nonce=${nonce}`,
      { method: 'POST', body: xml },
    )
    expect(retryAttempt.status).toBe(200)
    expect(receiver.receipts()).toEqual([
      { channelId: 'INB-WC1', kind: 'wecom', ok: false, httpStatus: 500, error: 'delivery-handler-failed', externalId: 'm-retry-1' },
      { channelId: 'INB-WC1', kind: 'wecom', ok: true, httpStatus: 200, error: null, externalId: 'm-retry-1' },
    ])
  })

  it('enforces 75 quiet-hours DND window (22:00 – 08:00) on non-gated system notifications while letting approval-gated alerts bypass', () => {
    expect(DEFAULT_QUIET_HOURS_START).toBe('22:00')
    expect(DEFAULT_QUIET_HOURS_END).toBe('08:00')

    // Malformed dndStart/dndEnd falls back safely to 22:00–08:00 instead of failing open on NaN
    expect(isInQuietHoursWindow({ dndEnabled: true, dndStart: 'invalid', dndEnd: '' }, new Date('2026-12-21T23:15:00'))).toBe(true)
    expect(isInQuietHoursWindow({ dndEnabled: true, dndStart: 'invalid', dndEnd: '' }, new Date('2026-12-21T07:59:00'))).toBe(true)
    expect(isInQuietHoursWindow({ dndEnabled: true, dndStart: 'invalid', dndEnd: '' }, new Date('2026-12-21T08:00:00'))).toBe(false)
    expect(isInQuietHoursWindow({ dndEnabled: true, dndStart: '22:00', dndEnd: '08:00' }, new Date('2026-12-21T22:00:00'))).toBe(true)

    let currentNow = new Date('2026-12-21T23:45:00')
    const ledgerWrites: NotificationWriteRequest[] = []
    const pushes: Array<{ title: string; body: string }> = []
    const emails: Array<{ title: string; body: string }> = []

    const makeSettings = (over: Partial<NotificationSettingsValues>): SettingsSnapshot => ({
      families: {
        general: readGeneralSettingsValues(null),
        shortcuts: readShortcutSettingsValues(null),
        usage: readUsageThresholdValues(null),
        onboarding: readOnboardingSettingsValues(null),
        notifications: readNotificationSettingsValues({ ...NOTIFICATION_DEFAULTS, ...over }),
        accessibility: readAccessibilitySettingsValues(null),
        uiSession: readUiSessionSettingsValues(null),
      },
      savedAt: '2026-12-21T00:00:00.000Z',
      readState: 'read',
      code: null,
    })

    const delivery = createNotificationDelivery({
      record: (req): NotificationWriteOutcome => {
        ledgerWrites.push(req)
        return { state: 'saved', record: null, changed: 1 }
      },
      settings: () =>
        makeSettings({
          dndEnabled: true,
          dndStart: '22:00',
          dndEnd: '08:00',
          taskDonePush: true,
          taskDoneEmail: true,
          needsActionPush: true,
          billingPush: true,
        }),
      push: (title, body) => { pushes.push({ title, body }) },
      email: (title, body) => { emails.push({ title, body }) },
      now: () => currentNow,
    })

    // 23:45 inside quiet hours: non-gated system notifications (even under needsAction category without bypassDnd) are silenced for push/email, recorded in-app
    delivery.deliver({ category: 'taskDone', kind: 'system', title: '后台索引完成', body: '已同步 12 篇文档' })
    delivery.deliver({ category: 'needsAction', kind: 'system', title: '常规系统提示', body: '非审批门控提醒' })
    expect(pushes).toHaveLength(0)
    expect(emails).toHaveLength(0)
    expect(ledgerWrites).toHaveLength(2)

    // 02:30 inside quiet hours: approval-gated needsAction task alert bypasses DND
    currentNow = new Date('2026-12-22T02:30:00')
    delivery.deliver({
      category: 'needsAction',
      kind: 'task',
      title: '需要你批准',
      body: 'mcp__shopify__update_price',
      deepLink: { matterRef: 'matter:1', requestId: 'req-1' },
    })
    expect(pushes).toEqual([{ title: '需要你批准', body: 'mcp__shopify__update_price' }])

    // 08:00 boundary: quiet hours end, non-gated system notification pushes normally
    currentNow = new Date('2026-12-22T08:00:00')
    delivery.deliver({ category: 'taskDone', kind: 'system', title: '早间同步完成', body: 'OK' })
    expect(pushes).toHaveLength(2)
    expect(pushes[1]?.title).toBe('早间同步完成')
    expect(emails).toHaveLength(1)
  })
})
