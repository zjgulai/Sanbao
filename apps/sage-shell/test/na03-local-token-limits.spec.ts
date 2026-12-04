import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => tmpdir(),
  },
}))

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import {
  DEFAULT_DISPLAY_PREFERENCE_VALUES,
  parseTokenLimitPatch,
  type PlaybookOutcome,
  type SessionChannelStatus,
} from '../src/appservice/contracts.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createPlaybookWiring } from '../src/main/main-playbook-wiring.js'
import { createSessionSatellitesWiring } from '../src/main/main-session-satellites.js'
import { createRunTelemetry } from '../src/main/observability/run-telemetry.js'
import {
  createTokenLimitStore,
  TOKEN_LIMIT_EXCEEDED_CODE,
  tokenLimitSessionScopeKey,
} from '../src/main/observability/token-limit-store.js'
import { createSettings } from '../src/main/settings/settings.js'
import { DATA_FILE_WRITERS, DATA_FILES } from '../src/persistence/data-files.js'
import type { SagePaths } from '../src/profile/paths.js'
import { classifyDesktopState } from '../src/product/app/desktop/client/client.js'
import { desktopSessionPayload } from './support/desktop-session-fixture.js'

const roots: string[] = []
const caller = { correlation: 'na03:caller' } as const

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

function tempRoot(prefix = 'sage-na03-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  chmodSync(root, 0o700)
  roots.push(root)
  return root
}

function makeStatus(overrides: Partial<SessionChannelStatus> = {}): SessionChannelStatus {
  return {
    state: 'read',
    sessionId: 'sess-1',
    execution: 'idle',
    lastTurnEnd: null,
    lastTurnEndEdge: null,
    modelSelection: { provider: 'deepseek', model: 'deepseek-chat' },
    tokenUsage: null,
    contextBreakdown: null,
    reply: { text: null, endKind: null, failed: false, actions: [] },
    turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
    contextUsage: null,
    transcript: [],
    reconciled: false,
    streamBroken: false,
    code: null,
    records: 0,
    unapplied: 0,
    paused: false,
    pending: [],
    queue: { state: 'no-session', occurrences: [], reason: null },
    ...overrides,
  } as unknown as SessionChannelStatus
}

describe('NA-03: local device token limits, Playbook aggregation, and enforcement', () => {
  it('registers DATA_FILES/DATA_FILE_WRITERS, keeps zero numeric defaults, writes mode 0600, and never blocks when unavailable', () => {
    expect(DATA_FILES.observabilityTokenLimits).toBe('observability/token-limits.json')
    expect(DATA_FILES.observabilityTokenLimitAlerts).toBe('observability/token-limit-alerts.json')
    expect(DATA_FILE_WRITERS.observabilityTokenLimits).toBe('main/observability/token-limit-store.ts')
    expect(DATA_FILE_WRITERS.observabilityTokenLimitAlerts).toBe('main/observability/token-limit-store.ts')
    expect(tokenLimitSessionScopeKey('playbook:pb-1:run-9:step-2')).toBe('playbook:pb-1:run-9:')
    expect(tokenLimitSessionScopeKey('matter-42')).toBe('matter-42')

    const root = tempRoot()
    const store = createTokenLimitStore({ root, now: () => '2026-12-01T10:00:00.000Z' })
    expect(store.evaluate({ matterRef: 'matter-1' })).toMatchObject({
      state: 'read',
      status: 'unset',
      dailyTokenLimit: null,
      sessionTokenLimit: null,
      dailyTokens: 0,
      sessionTokens: 0,
    })

    const saved = store.saveConfig({ dailyTokenLimit: 2000, sessionTokenLimit: 800 })
    expect(saved).toMatchObject({ state: 'saved', dailyTokenLimit: 2000, sessionTokenLimit: 800 })
    expect(statSync(store.configFile).mode & 0o777).toBe(0o600)

    const recorded = store.recordAlert({ matterRef: 'matter-1', source: 'user-send', exceededKinds: ['daily'] })
    expect(recorded).toBeDefined()
    expect(statSync(store.alertsFile).mode & 0o777).toBe(0o600)

    // Unreadable telemetry MUST report `unavailable` and NEVER return `exceeded`:
    mkdirSync(join(root, 'telemetry'), { recursive: true })
    mkdirSync(join(root, 'telemetry', 'runs.jsonl'))
    expect(store.evaluate({ matterRef: 'matter-1', liveAdditionalTokens: 999_999 })).toMatchObject({
      state: 'unavailable',
      status: 'unavailable',
      reason: 'run-telemetry-unavailable',
      dailyTokenLimit: 2000,
      sessionTokenLimit: 800,
      exceededKinds: [],
    })

    // Corrupt token-limits.json also fails open (`unavailable`, never blocks):
    writeFileSync(store.configFile, '{corrupt-json')
    expect(store.evaluate({ matterRef: 'matter-1' })).toMatchObject({
      state: 'unavailable',
      status: 'unavailable',
      reason: 'token-limit-store-unavailable',
    })
  })

  it('aggregates Playbook steps under playbook:<pb>:<run>:, triggers mid-turn stop on delta cross, and blocks pre-send on next step', async () => {
    const root = tempRoot()
    const clock = () => '2026-12-01T10:00:00.000Z'
    const telemetry = createRunTelemetry(root, { now: clock })
    const tokenLimits = createTokenLimitStore({ root, now: clock })
    tokenLimits.saveConfig({ sessionTokenLimit: 1000 })

    const stoppedRefs: string[] = []
    const sends: string[] = []
    let pollStep1 = 0
    let pollStep2 = 0
    const wiring = createPlaybookWiring({ root } as SagePaths, {
      resolveWorkspaceRoot: () => root,
      turnTimeoutMs: 250,
      pollIntervalMs: 5,
      tokenLimits,
      onTurnEnd: (m, s, meta) => { telemetry.recordTurnEnd(m, s, meta) },
      stop: (async ({ matterRef }: { readonly matterRef: string }) => {
        stoppedRefs.push(matterRef)
        return { state: 'stopped' as const, paused: true, drained: [], consumed: [], dispatched: [], code: null }
      }) as never,
      send: (async ({ matterRef }: { readonly matterRef: string }) => {
        sends.push(matterRef)
        return { state: 'accepted', sessionId: `sess-${matterRef}`, requestId: `req-${matterRef}`, mode: 'queue' }
      }) as never,
      readStatus: async ({ matterRef }) => {
        if (matterRef.endsWith(':step-1')) {
          pollStep1 += 1
          if (pollStep1 === 1) {
            return makeStatus({ sessionId: 'sess-step-1', lastTurnEnd: null, lastTurnEndEdge: null })
          }
          return makeStatus({
            sessionId: 'sess-step-1',
            lastTurnEnd: 'completed',
            lastTurnEndEdge: '1:completed',
            tokenUsage: { uncachedInputTokens: 500, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
            reply: { text: 'step 1 done', endKind: 'completed', failed: false, actions: [] },
          })
        }
        // Step 2 stays running (`lastTurnEndEdge: null`) while accumulating 400 tokens -> 700 + 400 = 1100 >= 1000!
        pollStep2 += 1
        return makeStatus({
          sessionId: 'sess-step-2',
          execution: 'executing',
          lastTurnEnd: null,
          lastTurnEndEdge: null,
          tokenUsage: pollStep2 <= 2
            ? null
            : { uncachedInputTokens: 300, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
        })
      },
    })

    const saved = wiring.playbookSave({
      name: 'NA03-Run-Aggregate',
      steps: [
        { instruction: '步一', expertRef: 'AGT-001' },
        { instruction: '步二', expertRef: 'AGT-001', dependsOn: [1] },
        { instruction: '步三', expertRef: 'AGT-001', dependsOn: [2] },
      ],
    }) as PlaybookOutcome
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return

    const runOutcome = await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef }) as PlaybookOutcome
    expect(runOutcome.state).toBe('started')
    if (runOutcome.state !== 'started') return
    const steps = runOutcome.run.steps ?? []
    expect(steps[0]).toMatchObject({ ordinal: 1, status: 'succeeded' })
    expect(steps[1]).toMatchObject({ ordinal: 2, status: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE })
    expect(steps[2]).toMatchObject({ ordinal: 3, status: 'skipped' })
    expect(stoppedRefs).toEqual([`playbook:${saved.playbook.playbookRef}:${runOutcome.run.runRef}:step-2`])

    // Pre-send block: when run-level / daily cumulative is already >= 700 before step 1 even runs:
    tokenLimits.saveConfig({ sessionTokenLimit: 700, dailyTokenLimit: 700 })
    const sendsBeforeSecondRun = sends.length
    const secondRun = await wiring.playbookRun({ playbookRef: saved.playbook.playbookRef }) as PlaybookOutcome
    expect(secondRun.state).toBe('started')
    if (secondRun.state === 'started') {
      expect(secondRun.run.steps?.[0]).toMatchObject({ status: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE })
      expect(secondRun.run.steps?.[1]).toMatchObject({ status: 'skipped' })
    }
    expect(sends.length).toBe(sendsBeforeSecondRun)
  })

  it('refuses Automation tick & runNow with token-limit-exceeded when exceeded, and allows them when unavailable', () => {
    const dueDef = {
      definitionId: 'auto-due',
      name: 'due',
      schedule: { kind: 'minutes' as const, everyMinutes: 10 },
      playbookRef: 'pb-1',
      enabled: true,
      nextRunAt: '2026-12-01T09:50:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const futureDef = {
      ...dueDef,
      definitionId: 'auto-future',
      nextRunAt: '2026-12-01T10:30:00.000Z',
    }

    const plan = planAutomationTick('2026-12-01T10:00:00.000Z', [dueDef, futureDef], () => 'r1', {
      execute: true,
      dailyTokenLimitExceeded: true,
    })
    expect(plan.due).toEqual([])
    expect(plan.runs).toEqual([
      expect.objectContaining({ definitionId: 'auto-due', outcome: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE }),
    ])

    const root = tempRoot()
    let exceeded = true
    let executed = 0
    const store = createAutomationStore({
      definitionsFile: join(root, 'automation', 'definitions.v1'),
      runsFile: join(root, 'automation', 'runs.v1'),
      now: () => '2026-12-01T10:00:00.000Z',
      nextId: () => 'run-1',
      randomKey: () => Buffer.alloc(32, 9),
      checkTokenLimit: () => exceeded,
      execute: async () => {
        executed += 1
        return { ok: true, runRef: 'pb-run' }
      },
    })
    store.commit({ definitions: [dueDef], runs: [] })
    const blocked = store.writeRequest({ operation: 'run-now', definitionId: 'auto-due' })
    expect(blocked).toMatchObject({
      state: 'ran',
      run: { outcome: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE },
    })
    expect(executed).toBe(0)

    exceeded = false
    const allowed = store.writeRequest({ operation: 'run-now', definitionId: 'auto-due' })
    expect(allowed).toMatchObject({ state: 'ran', run: { outcome: 'running' } })
    expect(executed).toBe(1)
  })

  it('refuses domainEngine.dispatch when exceeded AND calls stop during mid-turn live delta exceedance', async () => {
    const root = tempRoot()
    const clock = () => '2026-12-01T10:00:00.000Z'
    const tokenLimits = createTokenLimitStore({ root, now: clock })
    const telemetry = createRunTelemetry(root, { now: clock })

    let reads = 0
    const stopped: string[] = []
    const sends: unknown[] = []
    const wiring = createDomainAutomationWiring({
      paths: { root } as SagePaths,
      notify: () => undefined,
      send: (async (req: unknown) => {
        sends.push(req)
        return { state: 'accepted', sessionId: 'sess-dom', requestId: 'req-dom', mode: 'queue' }
      }) as never,
      stop: (async ({ matterRef }: { readonly matterRef: string }) => {
        stopped.push(matterRef)
        return { state: 'stopped' as const, paused: true, drained: [], consumed: [], dispatched: [], code: null }
      }) as never,
      callBridge: async () => ({ ok: true, result: { jobs: [] } }) as never,
      tokenLimits,
      pollIntervalMs: 5,
      readStatus: async () => {
        reads += 1
        return makeStatus({
          lastTurnEndEdge: null,
          tokenUsage: reads >= 2
            ? { uncachedInputTokens: 600, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }
            : null,
        })
      },
    })
    try {
      const defRes = wiring.providers.automationWrite({
        operation: 'save',
        definition: {
          name: 'dom-limit-test',
          schedule: { kind: 'manual' },
          playbookRef: 'pb-dom',
          enabled: true,
          executor: { workspaceRoot: root, expertRef: 'agt-001', matterRef: 'm-dom-1' },
        },
      })
      expect(defRes.state).toBe('saved')
      if (defRes.state !== 'saved') return
      wiring.providers.automationWrite({ operation: 'run-now', definitionId: defRes.definition.definitionId })
      const dom1 = wiring.providers.domain()
      expect(dom1.state).toBe('read')
      if (dom1.state !== 'read') return
      const ticket1 = dom1.tickets[0]!

      // 1) Pre-dispatch refusal when daily limit already exceeded:
      tokenLimits.saveConfig({ dailyTokenLimit: 500, sessionTokenLimit: 500 })
      telemetry.recordTurnEnd('other-matter', makeStatus({
        lastTurnEndEdge: '1:completed',
        lastTurnEnd: 'completed',
        tokenUsage: { uncachedInputTokens: 500, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
      }))
      const refused = await wiring.providers.domainDecide({ ticketId: ticket1.ticketId, action: 'confirm' })
      expect(refused.state).toBe('saved')
      if (refused.state === 'saved') {
        expect(refused.ticket.endReason).toBe('failed')
        expect(refused.ticket.lastDispatch?.code).toBe(TOKEN_LIMIT_EXCEEDED_CODE)
      }
      expect(sends).toHaveLength(0)

      // 2) Raise daily limit above prior turn (2000), keep m-dom-1 sessionTokenLimit=500 -> accepts send, then mid-turn stops on 700 >= 500!
      tokenLimits.saveConfig({ dailyTokenLimit: 2000, sessionTokenLimit: 500 })
      const defRes2 = wiring.providers.automationWrite({
        operation: 'save',
        definition: {
          name: 'dom-limit-midturn',
          schedule: { kind: 'manual' },
          playbookRef: 'pb-dom-2',
          enabled: true,
          executor: { workspaceRoot: root, expertRef: 'agt-001', matterRef: 'm-dom-1' },
        },
      })
      if (defRes2.state !== 'saved') return
      wiring.providers.automationWrite({ operation: 'run-now', definitionId: defRes2.definition.definitionId })
      const dom2 = wiring.providers.domain()
      if (dom2.state !== 'read') return
      const pendingTicket = dom2.tickets.find((t) => t.state === 'pending')!
      const accepted = await wiring.providers.domainDecide({ ticketId: pendingTicket.ticketId, action: 'confirm' })
      expect(accepted.state).toBe('saved')
      expect(sends).toHaveLength(1)
      await vi.waitFor(() => {
        expect(stopped).toEqual(['m-dom-1'])
      }, { timeout: 500 })
    } finally {
      wiring.stop()
    }
  })

  it('never blocks user-initiated sendWithSelections and persists a mode-0600 alert entry', async () => {
    const root = tempRoot()
    const clock = () => '2026-12-01T10:00:00.000Z'
    const tokenLimits = createTokenLimitStore({ root, now: clock })
    const telemetry = createRunTelemetry(root, { now: clock })
    tokenLimits.saveConfig({ dailyTokenLimit: 500, sessionTokenLimit: 500 })
    telemetry.recordTurnEnd('m-user-1', makeStatus({
      lastTurnEndEdge: '1:completed',
      lastTurnEnd: 'completed',
      tokenUsage: { uncachedInputTokens: 600, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
    }))

    const forwarded: unknown[] = []
    const satellites = createSessionSatellitesWiring({
      paths: { root } as SagePaths,
      host: {
        bridgeCall: async () => ({ ok: true, result: { tools: [] } }),
        readSnapshot: () => ({ kind: 'unavailable' }),
      } as never,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
      pendingInputs: {} as never,
      sessionChannel: {
        send: async (req: unknown) => {
          forwarded.push(req)
          return { state: 'accepted', sessionId: 's-user', requestId: 'r-user', mode: 'queue' }
        },
      } as never,
      trustedDefaultWorkspaceRoot: () => root,
      drafts: {} as never,
      signedIn: () => true,
      scopedMatterRef: () => 'm-user-1',
      commerceToolResultsByMatter: { set: () => undefined, get: () => undefined } as never,
      tokenLimits,
    })

    const sendOutcome = await satellites.sendWithSelections({
      matterRef: 'm-user-1',
      workspaceRoot: root,
      text: '继续帮我总结一下',
    })
    expect(sendOutcome).toEqual({ state: 'accepted', sessionId: 's-user', requestId: 'r-user', mode: 'queue' })
    expect(forwarded).toHaveLength(1)

    const alertsRead = tokenLimits.readAlerts()
    expect(alertsRead.state).toBe('read')
    if (alertsRead.state === 'read') {
      expect(alertsRead.alerts).toHaveLength(1)
      expect(alertsRead.alerts[0]).toMatchObject({
        matterRef: 'm-user-1',
        source: 'user-send',
        exceededKinds: ['daily', 'session'],
      })
    }
    expect(existsSync(tokenLimits.alertsFile)).toBe(true)
    expect(statSync(tokenLimits.alertsFile).mode & 0o777).toBe(0o600)
  })

  it('round-trips POST /.sage/settings { family: "tokenLimits", patch } and projects localTokenLimits into state & client', async () => {
    expect(parseTokenLimitPatch({ dailyTokenLimit: 0 })).toBeUndefined()
    expect(parseTokenLimitPatch({ dailyTokenLimit: -1 })).toBeUndefined()
    expect(parseTokenLimitPatch({ dailyTokenLimit: 1.5 })).toBeUndefined()
    expect(parseTokenLimitPatch({ unknown: 100 })).toBeUndefined()
    expect(parseTokenLimitPatch({})).toBeUndefined()
    expect(parseTokenLimitPatch({ dailyTokenLimit: 5000, sessionTokenLimit: null })).toEqual({ dailyTokenLimit: 5000, sessionTokenLimit: null })

    const root = tempRoot()
    const tokenLimits = createTokenLimitStore({ root, now: () => '2026-12-01T11:00:00.000Z' })
    const settings = createSettings({
      file: join(root, 'preferences', 'settings.v1'),
      now: () => '2026-12-01T11:00:00.000Z',
      randomKey: () => randomBytes(32),
    })
    const providers = createSageAppServiceProviders({
      settings: () => settings.snapshot(),
      settingsSave: (request) => {
        if (request.family !== 'tokenLimits') return settings.save(request)
        const saved = tokenLimits.saveConfig(request.patch)
        return saved.state === 'saved' ? { ...settings.snapshot(), savedAt: saved.updatedAt } : undefined
      },
      localTokenLimits: () => tokenLimits.evaluate({ matterRef: 'm-route' }),
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 9 }) as never,
      preferences: () => ({
        requested: { ...DEFAULT_DISPLAY_PREFERENCE_VALUES },
        savedAt: null,
        effectiveTheme: null,
        systemDark: false,
        applies: 'live' as const,
      }),
    })

    const bad = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'tokenLimits', patch: { dailyTokenLimit: -10 } }),
      }),
      { callerBinding: caller, providers },
    )
    expect(bad.status).toBe(400)

    const saveRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'tokenLimits', patch: { dailyTokenLimit: 3000, sessionTokenLimit: 1200 } }),
      }),
      { callerBinding: caller, providers },
    )
    expect(saveRes.status).toBe(200)
    expect(await saveRes.json()).toEqual({ state: 'saved', family: 'tokenLimits', savedAt: '2026-12-01T11:00:00.000Z' })

    const stateRes = await providers.readState()
    expect(stateRes.status).toBe(200)
    const stateBody = await stateRes.json() as Record<string, unknown>
    expect(stateBody.localTokenLimits).toMatchObject({
      state: 'read',
      status: 'ok',
      dailyTokenLimit: 3000,
      sessionTokenLimit: 1200,
    })

    const classified = classifyDesktopState({
      ...desktopSessionPayload(),
      localTokenLimits: stateBody.localTokenLimits,
    })
    expect(classified.kind).toBe('read')
    if (classified.kind === 'read') {
      expect(classified.localTokenLimits).toMatchObject({
        dailyTokenLimit: 3000,
        sessionTokenLimit: 1200,
      })
    }
  })
})
