import { mkdirSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import {
  NOTIFICATION_DEFAULTS,
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUsageThresholdValues,
  type ApprovalStatus,
  type AttentionSummaryView,
  type ClarificationStatus,
  type MatterRenameResult,
} from '../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { createMcpKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { readLiveMcpToolsSnapshot, resolveSessionKnowledgeInjection } from '../src/main/knowledge/session-kb-context.js'
import { createAttentionReadRunner } from '../src/main/local-system-runners.js'
import { createNotificationDelivery, type NotificationDeepLink } from '../src/main/notification/notification-delivery.js'
import { createSessionContextBindingsStore } from '../src/main/session/context-bindings-store.js'
import { createSessionAttention } from '../src/main/session/session-attention.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { createSessionPromptDispatchPort } from '../src/main/session/session-prompt-dispatch.js'
import { createSessionUxWiring, dispatchAttentionDeepLink } from '../src/main/session/session-ux-wiring.js'
import { createBusinessMatter, enterEvidence, startAttempt } from '../src/domain/business-matter.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { MATTER_ID, OBSERVED, REVISION_ID } from './support/session-prompt-dispatch-fixtures.js'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) {
    const dispose = cleanups.pop()
    if (dispose !== undefined) await dispose()
  }
})

async function makeTempEnv() {
  const base = await mkdtemp(join(tmpdir(), 'sage-cux-b5-b7-'))
  cleanups.push(() => rm(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  const root = join(base, 'root')
  mkdirSync(home, { recursive: true })
  const paths = resolveSagePaths({ home, root, platform: process.platform })
  ensureSageDirectoriesSync(paths)
  const bindingsFile = join(paths.root, 'sessions', 'bindings.json')
  await mkdir(join(paths.root, 'sessions'), { recursive: true })
  return { base, home, root, paths, bindingsFile, scratchDir: join(paths.root, 'scratch') }
}

function emptyApprovals(): ApprovalStatus {
  return { state: 'read', pending: [], lapsed: [], receipts: [], code: null, at: null }
}

function emptyClarifications(): ClarificationStatus {
  return { state: 'read', pending: [], deferred: [], receipts: [], code: null, at: null }
}

describe('CUX-15 (B5): cross-matter attention aggregator, route admission, and OS deep-link', () => {
  it('aggregates approvals, clarifications, and failed turns in priority order and clears resolved items', async () => {
    const { bindingsFile } = await makeTempEnv()
    await writeFile(bindingsFile, JSON.stringify({
      'matter:appr': 'sess-appr',
      'matter:clar-old': 'sess-clar-old',
      'matter:clar-new': 'sess-clar-new',
      'matter:fail': 'sess-fail',
    }), { mode: 0o600 })

    let apprPending: ApprovalStatus['pending'] = [{
      requestId: 'appr-1',
      toolName: 'write_file',
      callId: 'c-1',
      reason: '需要确认修改清单',
      withdrawable: false,
      raisedAt: '2026-12-02T01:00:00.000Z',
      summary: { action: '修改工作区文件', target: 'orders.csv', scope: '受控工作区' },
    }]
    let clarOldPending: ClarificationStatus['pending'] = [{
      requestId: 'clar-old',
      questions: [{
        questionId: 'q1',
        question: '确认投放国家范围？',
        header: null,
        detail: null,
        options: [],
        multiSelect: false,
        intentKind: null,
        approveLabel: null,
      }],
      run: null,
      raisedAt: '2026-12-02T02:00:00.000Z',
    }]
    let clarNewPending: ClarificationStatus['pending'] = [{
      requestId: 'clar-new',
      questions: [{
        questionId: 'q2',
        question: '选择目标毛利率阈值？',
        header: null,
        detail: null,
        options: [],
        multiSelect: false,
        intentKind: null,
        approveLabel: null,
      }],
      run: null,
      raisedAt: '2026-12-02T03:00:00.000Z',
    }]

    const readApprovals = vi.fn(async ({ matterRef }: { readonly matterRef: string }): Promise<ApprovalStatus> =>
      matterRef === 'matter:appr'
        ? { state: 'read', pending: apprPending, lapsed: [], receipts: [], code: null, at: null }
        : emptyApprovals())

    const readClarifications = vi.fn(async ({ matterRef }: { readonly matterRef: string }): Promise<ClarificationStatus> => {
      if (matterRef === 'matter:clar-old') {
        return { state: 'read', pending: clarOldPending, deferred: [], receipts: [], code: null, at: null }
      }
      if (matterRef === 'matter:clar-new') {
        return { state: 'read', pending: clarNewPending, deferred: [], receipts: [], code: null, at: null }
      }
      return emptyClarifications()
    })

    let tick = 10
    const attention = createSessionAttention({
      bindingsFile,
      listActiveMatters: () => [
        { matterRef: 'matter:unbounded', title: '未绑定草稿', updatedAt: '2026-12-02T05:00:00.000Z' },
        { matterRef: 'matter:fail', title: '德国站广告降价', updatedAt: '2026-12-02T04:00:00.000Z' },
        { matterRef: 'matter:clar-old', title: '旧澄清任务', updatedAt: '2026-12-02T02:00:00.000Z' },
        { matterRef: 'matter:clar-new', title: '新澄清任务', updatedAt: '2026-12-02T03:00:00.000Z' },
        { matterRef: 'matter:appr', title: '库存表写回审批', updatedAt: '2026-12-02T01:00:00.000Z', active: true },
      ],
      readApprovals,
      readClarifications,
      now: () => `2026-12-02T04:00:${String(tick++).padStart(2, '0')}.000Z`,
    })

    attention.recordTurnEnd('matter:fail', 'interrupted')
    attention.recordTurnEnd('matter:appr', 'completed') // completed never registers a failure

    const first = await attention.read()
    expect(first.total).toBe(4)
    expect(first.counts).toEqual({ approval: 1, clarification: 2, failed: 1 })
    expect(first.items.map((item) => [item.kind, item.matterRef, item.requestId])).toEqual([
      ['approval', 'matter:appr', 'appr-1'],
      ['clarification', 'matter:clar-new', 'clar-new'],
      ['clarification', 'matter:clar-old', 'clar-old'],
      ['failed', 'matter:fail', null],
    ])
    expect(first.items[0]?.label).toBe('修改工作区文件 · orders.csv')
    expect(first.items[3]?.label).toBe('回合被中断')
    // Unbound draft matter never triggers relay store scans.
    expect(readApprovals.mock.calls.map(([arg]) => arg.matterRef)).not.toContain('matter:unbounded')

    // Clearing each source drains attention count back to 0.
    apprPending = []
    clarOldPending = []
    clarNewPending = []
    attention.recordTurnEnd('matter:fail', 'completed')
    const afterClear = await attention.read()
    expect(afterClear.total).toBe(0)
    expect(afterClear.counts).toEqual({ approval: 0, clarification: 0, failed: 0 })
    expect(afterClear.items).toEqual([])

    attention.recordTurnEnd('matter:fail', 'error')
    expect((await attention.read()).total).toBe(1)
    attention.clearFailure('matter:fail')
    expect((await attention.read()).total).toBe(0)
  })

  it('enforces local-system admission, method checks, and fail-closed unavailable semantics on GET /.sage/attention', async () => {
    const sample: AttentionSummaryView = {
      state: 'read',
      total: 1,
      counts: { approval: 1, clarification: 0, failed: 0 },
      items: [{
        kind: 'approval',
        matterRef: 'matter:1',
        matterTitle: '测试任务',
        requestId: 'appr-1',
        label: 'write_file',
        updatedAt: '2026-12-02T00:00:00.000Z',
      }],
      updatedAt: '2026-12-02T00:00:01.000Z',
    }
    const runner = createAttentionReadRunner({
      callerBinding: { correlation: 'caller:attention-ok' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }),
      attentionRead: async () => sample,
    } as never)

    const getRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/attention', { method: 'GET' }), {
      callerBinding: { correlation: 'caller:attention-ok' },
      providers: createUnavailableFirstService(null, { attentionRead: runner }),
    })
    expect(getRes.status).toBe(200)
    expect(await getRes.json()).toEqual(sample)

    const postRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/attention', { method: 'POST' }), {
      callerBinding: { correlation: 'caller:attention-ok' },
      providers: createUnavailableFirstService(null, { attentionRead: runner }),
    })
    expect(postRes.status).toBe(405)
    expect(postRes.headers.get('allow')).toBe('GET')

    const unreadyRunner = createAttentionReadRunner({
      callerBinding: { correlation: 'caller:attention-bad' },
      framePolicySnapshot: () => ({ ready: false, contaminated: false, generation: 1 }),
      attentionRead: async () => sample,
    } as never)
    const unavailableRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/attention', { method: 'GET' }), {
      callerBinding: { correlation: 'caller:attention-bad' },
      providers: createUnavailableFirstService(null, { attentionRead: unreadyRunner }),
    })
    expect(unavailableRes.status).toBe(200)
    expect(await unavailableRes.json()).toMatchObject({
      code: 'attention-unavailable',
      stage: 'local-system',
    })
  })

  it('forwards deepLink on OS notification push and restores/focuses target window on click', () => {
    const pushed: Array<{ readonly title: string; readonly body: string; readonly deepLink?: NotificationDeepLink }> = []
    const delivery = createNotificationDelivery({
      record: () => ({ state: 'saved', record: null, changed: 1 }),
      settings: () => ({
        families: {
          general: readGeneralSettingsValues(null),
          shortcuts: readShortcutSettingsValues(null),
          usage: readUsageThresholdValues(null),
          onboarding: readOnboardingSettingsValues(null),
          notifications: readNotificationSettingsValues({ ...NOTIFICATION_DEFAULTS, needsActionPush: true }),
        },
        savedAt: '2026-12-02T00:00:00.000Z',
        readState: 'read',
        code: null,
      }),
      push: (title, body, deepLink) => { pushed.push({ title, body, ...(deepLink === undefined ? {} : { deepLink }) }) },
      setBadge: () => undefined,
      now: () => new Date('2026-12-02T12:00:00Z'),
    })

    delivery.deliver({
      category: 'needsAction',
      kind: 'task',
      title: '需要你确认',
      body: '修改 orders.csv',
      deepLink: { matterRef: 'matter:appr', requestId: 'appr-1' },
    })
    expect(pushed).toEqual([{
      title: '需要你确认',
      body: '修改 orders.csv',
      deepLink: { matterRef: 'matter:appr', requestId: 'appr-1' },
    }])

    const sequence: string[] = []
    const injected: string[] = []
    const dispatched = dispatchAttentionDeepLink(() => ({
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: () => { sequence.push('restore') },
      show: () => { sequence.push('show') },
      focus: () => { sequence.push('focus') },
      webContents: {
        executeJavaScript: async (code: string) => { injected.push(code) },
      },
    }), { matterRef: 'matter:appr', requestId: 'appr-1' })

    expect(dispatched).toBe(true)
    expect(sequence).toEqual(['restore', 'show', 'focus'])
    expect(injected).toHaveLength(1)
    expect(injected[0]).toContain('sage:attention-deeplink')
    expect(injected[0]).toContain('"matterRef":"matter:appr"')
    expect(injected[0]).toContain('"requestId":"appr-1"')

    expect(dispatchAttentionDeepLink(() => null, { matterRef: 'matter:appr' })).toBe(false)
    expect(dispatchAttentionDeepLink(() => ({
      isDestroyed: () => true,
      isMinimized: () => false,
      restore: () => undefined,
      show: () => undefined,
      focus: () => undefined,
      webContents: { executeJavaScript: async () => undefined },
    }), { matterRef: 'matter:appr' })).toBe(false)
  })

  it('A12 piggyback: never leaks MCP tool names into prompt context when connector is disconnected', async () => {
    const { paths, root } = await makeTempEnv()
    const created = createMcpKnowledgeBase(root, {
      name: 'Amazon Live MCP',
      mcpServerName: 'amazon-ads-live',
      unavailableFallbackText: 'Amazon Live MCP 当前未连接，请先前往连接器设置接入。',
    })
    expect(created.state).toBe('saved')

    const unavailableSnapshot = await readLiveMcpToolsSnapshot(async () => ({ ok: false, code: 'bridge-host-not-ready' }))
    expect(unavailableSnapshot).toEqual({ state: 'unavailable', toolsByServer: {}, code: 'bridge-host-not-ready' })

    const emptyToolsSnapshot = await readLiveMcpToolsSnapshot(async () => ({
      ok: true,
      result: { servers: [{ serverName: 'amazon-ads-live', tools: [] }] },
    }))
    expect(emptyToolsSnapshot).toEqual({ state: 'read', toolsByServer: { amazon_ads_live: [] } })

    for (const liveMcpTools of [unavailableSnapshot, emptyToolsSnapshot]) {
      const kb = resolveSessionKnowledgeInjection({
        root,
        combined: '请基于 【关联知识库：Amazon Live MCP】 检查昨日广告花费',
        effectiveExpertId: null,
        persistedBinding: null,
        liveMcpTools,
        sanitize: (text) => text,
        redact: (text) => text,
      })
      expect(kb.kbSources.some((src) => src.includes('(unavailable)'))).toBe(true)
      const joinedKb = kb.kbLines.join('\n')
      expect(joinedKb).toContain('state="unavailable"')
      expect(joinedKb).toContain('未挂载或暂不可用')
      expect(joinedKb).toContain('Amazon Live MCP 当前未连接')
      expect(joinedKb).not.toContain('可用工具')
      expect(joinedKb).not.toContain('kb_search')

      const ctx = resolveEffectiveContext(paths, '请基于 【关联知识库：Amazon Live MCP】 检查昨日广告花费', { liveMcpTools })
      expect(ctx.enrichedText).toContain('state="unavailable"')
      expect(ctx.enrichedText).not.toContain('可用工具 (')
    }
  })
})

describe('CUX-16 + B1: turn-1 agentPreset persistence, mid-session hot-switch, and dual-end title sync', () => {
  it('persists turn-1 agentPreset, supports mid-session hot-switch with legacy prefix stripping, and avoids duplicate session/create', async () => {
    const { root, bindingsFile } = await makeTempEnv()
    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-02T00:00:00.000Z' })
    const createPayloads: unknown[] = []
    const promptPayloads: unknown[] = []
    let seq = 1

    const channel = createSessionChannel(async (endpoint, payload = []) => {
      if (endpoint === 'session/create') {
        createPayloads.push(payload[0])
        return { ok: true, result: { sessionId: 'session:preset-locked' } }
      }
      if (endpoint === 'session/prompt') {
        promptPayloads.push(payload[0])
        return { ok: true, result: { accepted: true } }
      }
      return { ok: true, result: {} }
    }, {
      bindingsFile,
      contextBindings,
      now: () => '2026-12-02T00:00:00.000Z',
      nextId: () => String(seq++),
      streamCall: async () => ({ ok: true, result: { frames: 0 } }),
    })

    const turn1 = await channel.send({
      matterRef: 'matter:preset-1',
      workspaceRoot: '/ws/one',
      text: '排查高花费词',
      agentPreset: 'ops-ads',
    })
    expect(turn1).toMatchObject({
      state: 'accepted',
      sessionId: 'session:preset-locked',
      mode: 'queue',
      agentPreset: 'ops-ads',
    })
    expect(createPayloads).toEqual([{ cwd: '/ws/one', agentPreset: 'ops-ads' }])
    expect(contextBindings.get('matter:preset-1')?.activePresetId).toBe('ops-ads')

    const turn2 = await channel.send({
      matterRef: 'matter:preset-1',
      workspaceRoot: '/ws/one',
      text: '[@preset:ops-listing] 改用另一专家重跑',
      agentPreset: 'ops-listing',
    })
    expect(turn2).toMatchObject({
      state: 'accepted',
      sessionId: 'session:preset-locked',
      mode: 'queue',
      agentPreset: 'ops-listing',
    })
    expect(createPayloads).toHaveLength(1)
    expect(contextBindings.get('matter:preset-1')?.activePresetId).toBe('ops-listing')
    expect(promptPayloads[1]).toMatchObject({
      sessionId: 'session:preset-locked',
      text: '改用另一专家重跑',
    })
  })

  it('validates optional agentPreset, allows > 4 KB prompts, and enforces <= 256 KB body limit on POST /.sage/session/send', async () => {
    const sendSessionPrompt = vi.fn(async (req: { readonly agentPreset?: string }) =>
      Response.json({
        state: 'accepted',
        sessionId: 'session:route-1',
        requestId: 'req-route-1',
        mode: 'queue',
        agentPreset: req.agentPreset ?? null,
      }))

    const providers = {
      ...createUnavailableFirstService(null),
      sendSessionPrompt: sendSessionPrompt as never,
    }
    const validRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matterRef: 'matter:r1',
        workspaceRoot: '/ws',
        text: '创建任务',
        mode: 'queue',
        agentPreset: 'ops-ads',
      }),
    }), {
      callerBinding: { correlation: 'caller:send-preset' },
      providers,
    })
    expect(validRes.status).toBe(200)
    expect(await validRes.json()).toMatchObject({ state: 'accepted', agentPreset: 'ops-ads' })
    expect(sendSessionPrompt).toHaveBeenCalledWith({
      matterRef: 'matter:r1',
      workspaceRoot: '/ws',
      text: '创建任务',
      mode: 'queue',
      agentPreset: 'ops-ads',
    })

    for (const badPreset of ['', 'bad preset', 'a'.repeat(129), 42]) {
      const badRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          matterRef: 'matter:r1',
          workspaceRoot: '/ws',
          text: '创建任务',
          agentPreset: badPreset,
        }),
      }), {
        callerBinding: { correlation: 'caller:send-preset' },
        providers,
      })
      expect(badRes.status).toBe(400)
      expect(await badRes.json()).toMatchObject({ code: 'invalid-session-request', stage: 'intent' })
    }

    const longPrompt = '字'.repeat(10_000) // ~30 KB UTF-8 (> old 4 KB limit)
    const longRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matterRef: 'matter:r1',
        workspaceRoot: '/ws',
        text: longPrompt,
        agentPreset: 'ops-ads',
      }),
    }), {
      callerBinding: { correlation: 'caller:send-preset' },
      providers,
    })
    expect(longRes.status).toBe(200)

    const oversizedRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matterRef: 'matter:r1',
        workspaceRoot: '/ws',
        text: '字'.repeat(90_000), // UTF-8 > 256 KB
        agentPreset: 'ops-ads',
      }),
    }), {
      callerBinding: { correlation: 'caller:send-preset' },
      providers,
    })
    expect(oversizedRes.status).toBe(413)
  })

  it('mirrors sessionTitle <-> matterAdminRename in createSessionUxWiring and fails closed on refusals', async () => {
    const renameSession = vi.fn(async (req: { readonly matterRef: string; readonly title: string }) =>
      req.title === '拒绝' ? { state: 'refused' as const, code: 'rename-denied' } : { state: 'renamed' as const, code: null })
    const renameMatter = vi.fn((req: { readonly matterRef: string; readonly title: string }): MatterRenameResult =>
      req.title === '侧栏拒绝'
        ? { state: 'refused', code: 'matter-rename-denied' }
        : {
            state: 'renamed',
            status: {
              rename: { effective: `${req.title}·归一化`, requested: req.title, updatedAt: '2026-12-02T00:00:00.000Z' },
            } as unknown as Extract<MatterRenameResult, { state: 'renamed' }>['status'],
          })

    const wiring = createSessionUxWiring({
      scopedMatterRef: () => 'matter:title-1',
      sessionChannel: { followLive: async () => undefined, read: async () => { throw new Error('unused') } },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => '1',
      titleSync: { renameSession, renameMatter },
    })

    const headerOk = await wiring.sessionTitle({ matterRef: 'matter:title-1', title: '  黑五复盘  ' })
    expect(headerOk).toEqual({ state: 'renamed', code: null })
    expect(renameMatter).toHaveBeenCalledWith({ matterRef: 'matter:title-1', title: '黑五复盘' })

    renameMatter.mockClear()
    const headerRefused = await wiring.sessionTitle({ matterRef: 'matter:title-1', title: '拒绝' })
    expect(headerRefused).toEqual({ state: 'refused', code: 'rename-denied' })
    expect(renameMatter).not.toHaveBeenCalled()

    renameSession.mockClear()
    const sidebarOk = wiring.matterAdminRename({ matterRef: 'matter:title-1', title: '新侧栏标题' })
    expect(sidebarOk.state).toBe('renamed')
    await Promise.resolve()
    expect(renameSession).toHaveBeenCalledWith({ matterRef: 'matter:title-1', title: '新侧栏标题·归一化' })

    renameSession.mockClear()
    const sidebarRefused = wiring.matterAdminRename({ matterRef: 'matter:title-1', title: '侧栏拒绝' })
    expect(sidebarRefused).toEqual({ state: 'refused', code: 'matter-rename-denied' })
    expect(renameSession).not.toHaveBeenCalled()

    const unwired = createSessionUxWiring({
      scopedMatterRef: () => 'matter:title-1',
      sessionChannel: { followLive: async () => undefined, read: async () => { throw new Error('unused') } },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => '2',
    })
    expect(await unwired.sessionTitle({ matterRef: 'matter:title-1', title: 'A' })).toEqual({
      state: 'refused',
      code: 'session-rename-unavailable',
    })
    expect(unwired.matterAdminRename({ matterRef: 'matter:title-1', title: 'A' })).toEqual({
      state: 'refused',
      code: 'matter-rename-unavailable',
    })
  })
})

describe('CUX-17 (B7): running steer mode dispatch and idle refusal', () => {
  it('routes mode=steer while executing through midTurnFollowup without building an attempt', async () => {
    const midTurnFollowup = vi.fn(async () => ({
      state: 'accepted' as const,
      sessionId: 'session:steer-1',
      requestId: 'req-steer-1',
      mode: 'steer' as const,
    }))
    const prepareSessionPrompt = vi.fn(async () => ({ state: 'not-needed' as const }))

    const providers = createUnavailableFirstService(null, {
      readMidTurnSendState: async () => ({ state: 'executing', queueAccepting: true }),
      midTurnFollowup: midTurnFollowup as never,
      prepareSessionPrompt: prepareSessionPrompt as never,
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: 'caller:session-core' } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: 'caller:session-core',
            sessionRef: 'session:steer-1',
            matterRef: MATTER_ID,
            revisionRef: REVISION_ID,
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:steer' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
      },
    })

    const res = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matterRef: MATTER_ID,
        workspaceRoot: '/w',
        text: '先停一下，只看德国站',
        mode: 'steer',
      }),
    }), { callerBinding: { correlation: 'caller:session-core' }, providers })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      state: 'accepted',
      sessionId: 'session:steer-1',
      requestId: 'req-steer-1',
      mode: 'steer',
    })
    expect(midTurnFollowup).toHaveBeenCalledWith({
      matterRef: MATTER_ID,
      text: '先停一下，只看德国站',
      mode: 'steer',
    })
    expect(prepareSessionPrompt).not.toHaveBeenCalled()
  })

  it('refuses mode=steer on idle dispatch before hitting sessionSend', async () => {
    const created = enterEvidence(createBusinessMatter({
      matterId: MATTER_ID,
      eventId: `${MATTER_ID}:created`,
      occurredAt: '2026-10-10T00:00:00Z',
      goal: 'Idle steer refusal.',
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    }), {
      eventId: `${MATTER_ID}:revision`,
      occurredAt: '2026-10-10T00:01:00Z',
      revisionId: REVISION_ID,
      changeReason: 'x',
      scope: 'x',
      permissionBoundary: 'x',
      dataDestination: 'x',
      evidence: [{ evidenceId: 'e1', source: 'user-selection', observedAt: '2026-10-10T00:00:30Z', status: 'supported' }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
    })
    const attemptMatter = startAttempt(created, {
      eventId: `${MATTER_ID}:attempt`,
      occurredAt: '2026-10-10T00:02:00Z',
      attemptId: 'attempt:sage.steer-idle',
      revisionId: REVISION_ID,
      actionScopes: ['session.prompt'],
      decisionIds: [],
      executionSnapshot: {
        provider: { identity: 'provider:local', version: '1', digest: 'sha256:x' },
        model: { identity: 'model:local', version: '1', digest: 'sha256:x' },
        agent: { identity: 'agent:local', version: '1', digest: 'sha256:x' },
        preset: { identity: 'preset:local', version: '1', digest: 'sha256:x' },
        capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'x' },
      observedTurnEndEdge: null,
    })

    const sessionSend = vi.fn()
    const port = createSessionPromptDispatchPort({
      sessionSend: sessionSend as never,
      recordDispatchUnknown: vi.fn(async () => undefined) as never,
      now: () => '2026-12-02T00:00:00.000Z',
      resolveTarget: vi.fn(async () => ({ state: 'allowed' as const, value: { targetRef: 'target:admitted' } })) as never,
      resolveRegistry: vi.fn(async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:admitted' } })) as never,
      preflight: vi.fn(async () => ({ state: 'allowed' as const, value: { preflightRef: 'urn:sage:preflight:v1:admitted' } })) as never,
      readWorkspaceRoot: () => '/trusted/workspace',
      readSendState: (() => ({ state: 'read', execution: 'idle', paused: false, pending: [], queue: { state: 'read', occurrences: [] } })) as never,
      readContext: (() => ({
        sessionRef: 'session:active',
        matterRef: MATTER_ID,
        revisionRef: REVISION_ID,
        contextGeneration: 7,
        frameGeneration: 7,
      })) as never,
      readIdentitySession: (() => ({ sessionRef: 'session:active' })) as never,
      readFrame: (() => ({ generation: 7, ready: true, contaminated: false })) as never,
      runtimeEffective: (() => OBSERVED) as never,
      attempts: {
        strictRehydrate: () => ({ matter: {} as never, current: true, version: 3 }),
        revisionDigest: () => `sha256:${'d'.repeat(64)}`,
        readMatter: () => ({ matter: attemptMatter, version: 3 }),
        appendRevision: () => ({ kind: 'appended' as const }),
      } as never,
    })

    const refused = await port({
      intent: {
        family: 'session-core',
        operation: 'session.send',
        payload: { text: '插话内容', mode: 'steer' },
      },
      context: {
        scope: 'request',
        callerBindingRef: 'caller:session-core',
        sessionRef: 'session:active',
        matterRef: MATTER_ID,
        revisionRef: REVISION_ID,
        generation: '7',
      },
      compatibility: {
        evaluationRef: 'urn:sage:compatibility-evaluation:v1:fixture',
        outcome: 'equivalent',
        evidence: {
          attemptId: 'attempt:sage.steer-idle',
          revisionDigest: `sha256:${'d'.repeat(64)}`,
        },
      },
      registry: { mappingRef: 'mapping:admitted' },
      preflight: { preflightRef: 'urn:sage:preflight:v1:admitted' },
      operationRef: 'operation:sage.steer-idle',
      dispatchRef: 'dispatch:sage.steer-idle',
      correlation: 'caller:session-core',
      target: { targetRef: 'target:admitted' },
    } as never)

    expect(refused).toEqual({ state: 'refused', code: 'session-send-not-idle' })
    expect(sessionSend).not.toHaveBeenCalled()
  })
})
