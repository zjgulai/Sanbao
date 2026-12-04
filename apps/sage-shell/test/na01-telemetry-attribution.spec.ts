import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { PlaybookOutcome, SessionChannelStatus } from '../src/appservice/contracts.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createPlaybookWiring } from '../src/main/main-playbook-wiring.js'
import { aggregateAgentPresetMetrics, aggregateRouteMetrics } from '../src/main/observability/route-metrics.js'
import { createRunTelemetry, readAgentPresetMetrics, readRouteMetrics, type RunTelemetryRecord } from '../src/main/observability/run-telemetry.js'
import { createSessionChannel, foldSessionFrames } from '../src/main/session/session-channel.js'
import type { SagePaths } from '../src/profile/paths.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function tempRoot(prefix = 'sage-na01-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  chmodSync(dir, 0o700)
  roots.push(dir)
  return dir
}

function makeStatus(overrides: Partial<SessionChannelStatus> = {}): SessionChannelStatus {
  return {
    state: 'read',
    sessionId: 'sess-1',
    execution: 'idle',
    lastTurnEnd: 'completed',
    lastTurnEndEdge: '10:completed',
    modelSelection: { provider: 'deepseek', model: 'deepseek-chat' },
    tokenUsage: { uncachedInputTokens: 500, outputTokens: 120, cacheReadTokens: 1000, cacheWriteTokens: 50 },
    contextBreakdown: { systemTokens: 200, toolsTokens: 100, messageTokens: 200 },
    reply: { text: 'SECRET_REPLY_BODY_DO_NOT_LOG', endKind: 'completed', failed: false, actions: [] },
    turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
    contextUsage: null,
    transcript: [],
    reconciled: false,
    streamBroken: false,
    code: null,
    records: 1,
    unapplied: 0,
    paused: false,
    pending: [],
    queue: { state: 'no-session', occurrences: [], reason: null },
    ...overrides,
  } as unknown as SessionChannelStatus
}

describe('NA-01: telemetry v1 agentPreset attribution & full-entry recording', () => {
  it('folds persisted snapshot header.agentPreset with priority over in-memory send hint', async () => {
    const foldWithPreset = foldSessionFrames([
      { type: 'snapshot', header: { agentPreset: 'agt-008' }, cursor: 1, records: [], hasMore: false, projections: {} },
    ])
    expect(foldWithPreset.agentPreset).toBe('agt-008')

    const foldWithoutPreset = foldSessionFrames([
      { type: 'snapshot', header: {}, cursor: 0, records: [], hasMore: false, projections: {} },
    ])
    expect(foldWithoutPreset.agentPreset).toBeNull()

    const root = tempRoot()
    const channel = createSessionChannel(
      async (endpoint) => {
        if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'sess-persisted' } }
        if (endpoint === 'session/prompt') return { ok: true, result: { accepted: true } }
        return { ok: true, result: {} }
      },
      {
        bindingsFile: join(root, 'sessions', 'bindings.json'),
        now: () => '2026-12-01T09:00:00.000Z',
        nextId: () => 'id-1',
        streamCall: async (_endpoint, _payload, onFrame) => {
          onFrame({ type: 'snapshot', header: { agentPreset: 'agt-045' }, cursor: 2, records: [], hasMore: false, projections: {} })
          return { ok: true, result: { frames: 1 } }
        },
      },
    )
    await channel.send({ matterRef: 'm-1', workspaceRoot: root, text: '[@preset:agt-001] SECRET_PROMPT_BODY' })
    const read = await channel.read({ matterRef: 'm-1' })
    expect(read.state).toBe('read')
    // Persisted session header wins over in-memory tag!
    expect(read.agentPreset).toBe('agt-045')

    const telemetry = createRunTelemetry(root, { now: () => '2026-12-01T09:01:00.000Z' })
    telemetry.recordTurnEnd('m-1', makeStatus({ agentPreset: 'agt-045' }), { agentPreset: 'agt-001' })
    const rows = readFileSync(telemetry.filePath, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ schema: 'sage.run-telemetry.v1', agentPreset: 'agt-045', route: 'deepseek/deepseek-chat' })
    expect(JSON.stringify(rows[0])).not.toContain('SECRET_REPLY_BODY_DO_NOT_LOG')
    expect(JSON.stringify(rows[0])).not.toContain('SECRET_PROMPT_BODY')
  })

  it('keeps legacy v1 rows without agentPreset readable as null and deduplicates UI + Playbook on same turnEndEdge', async () => {
    const root = tempRoot()
    mkdirSync(join(root, 'telemetry'), { recursive: true })
    writeFileSync(
      join(root, 'telemetry', 'runs.jsonl'),
      `${JSON.stringify({
        schema: 'sage.run-telemetry.v1',
        at: '2026-11-20T00:00:00.000Z',
        matterRef: 'm-old',
        sessionId: 's-old',
        route: 'deepseek/deepseek-chat',
        turnEndEdge: '1:completed',
        endKind: 'completed',
        errorCode: null,
        tokens: { uncachedInputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
        context: null,
      })}\n`,
      'utf8',
    )

    const telemetry = createRunTelemetry(root, { now: () => '2026-12-01T09:02:00.000Z' })
    const pbStatus = makeStatus({ lastTurnEndEdge: '12:completed', agentPreset: 'agt-008' })
    let poll = 0
    const pbWiring = createPlaybookWiring({ root } as SagePaths, {
      resolveWorkspaceRoot: () => root,
      turnTimeoutMs: 120,
      pollIntervalMs: 5,
      send: async () => ({ state: 'accepted', sessionId: 'sess-pb', requestId: 'req-pb', mode: 'queue' }) as never,
      readStatus: async () => {
        poll += 1
        return poll === 1 ? makeStatus({ lastTurnEndEdge: null, lastTurnEnd: null }) : pbStatus
      },
      onTurnEnd: (matterRef, status, meta) => { telemetry.recordTurnEnd(matterRef, status, meta) },
    })
    const saved = pbWiring.playbookSave({ name: 'NA01-PB', steps: [{ instruction: '执行复盘', expertRef: 'AGT-008' }] })
    if (saved.state !== 'saved') throw new Error('pb save failed')
    const outcome = (await pbWiring.playbookRun({ playbookRef: saved.playbook.playbookRef })) as PlaybookOutcome
    expect(outcome.state).toBe('started')
    const pbMatterRef = `playbook:${saved.playbook.playbookRef}:${outcome.state === 'started' ? outcome.run.runRef : ''}:step-1`

    // Simulated UI runMonitor polling the same turnEndEdge MUST NOT append a duplicate row!
    telemetry.factsFor(pbMatterRef, pbStatus)
    telemetry.factsFor(pbMatterRef, pbStatus)

    const lines = readFileSync(telemetry.filePath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2) // 1 legacy row + 1 playbook row (never 3!)
    const rows = lines.map((line) => JSON.parse(line) as Partial<RunTelemetryRecord>)
    expect(rows[0]?.agentPreset).toBeUndefined()
    expect(rows[1]?.agentPreset).toBe('agt-008')
    expect(rows[1]?.matterRef).toBe(pbMatterRef)

    // Existing route metrics preserves exact contract while per-preset groups cleanly!
    const routeMetrics = readRouteMetrics(root)
    expect(routeMetrics.state).toBe('read')
    if (routeMetrics.state === 'read') {
      expect(routeMetrics.report.routes[0]?.turns).toBe(2)
      expect('presets' in routeMetrics.report).toBe(false)
    }
    const presetMetrics = readAgentPresetMetrics(root)
    expect(presetMetrics.state).toBe('read')
    if (presetMetrics.state === 'read') {
      expect(presetMetrics.report.unattributedTurns).toBe(1)
      expect(presetMetrics.report.presets).toHaveLength(1)
      expect(presetMetrics.report.presets[0]).toMatchObject({
        agentPreset: 'agt-008',
        turns: 1,
        inputTokens: 500,
        outputTokens: 120,
      })
    }
  })

  it('records background domainEngine.dispatch turn ends via readStatus/onTurnEnd and stops timers cleanly', { timeout: 20_000 }, async () => {
    const root = tempRoot()
    const watched = join(root, 'watched')
    mkdirSync(watched, { recursive: true })
    mkdirSync(join(root, 'domain'), { recursive: true })
    writeFileSync(join(root, 'domain', 'watch-sources.json'), JSON.stringify({
      version: 'sage.domain.watch.v1',
      rules: [{
        watchId: 'telemetry-drop',
        name: '遥测落盘',
        directory: watched,
        instruction: '复核新到文件',
        workspaceRoot: root,
        expertRef: 'agt-008',
        matterRef: null,
      }],
    }), { mode: 0o600 })

    const telemetry = createRunTelemetry(root, { now: () => '2026-12-01T09:05:00.000Z' })
    let domainReadCount = 0
    const wiring = createDomainAutomationWiring({
      paths: { root } as never,
      notify: () => {},
      send: async () => ({ state: 'accepted', sessionId: 'sess-dom', requestId: 'req-dom', mode: 'queue' }),
      callBridge: async () => ({ ok: true, result: { entries: [] } }),
      readStatus: async () => {
        domainReadCount += 1
        return domainReadCount === 1
          ? makeStatus({ lastTurnEndEdge: null, lastTurnEnd: null })
          : makeStatus({
              sessionId: 'sess-dom',
              lastTurnEndEdge: '15:error',
              lastTurnEnd: 'error',
              agentPreset: null,
              reply: { text: null, endKind: 'error', failed: true, actions: [], error: { code: 'overloaded', message: 'busy' } },
            })
      },
      onTurnEnd: (matterRef, status, meta) => { telemetry.recordTurnEnd(matterRef, status, meta) },
      pollIntervalMs: 5,
      turnTimeoutMs: 500,
    })

    try {
      const deadline = Date.now() + 12_000
      let ticketId = ''
      let version = 0
      while (Date.now() < deadline && ticketId === '') {
        version += 1
        writeFileSync(join(watched, 'in.csv'), `a,b\n${String(version)},1\n`)
        const endTick = Math.min(Date.now() + 500, deadline)
        while (Date.now() < endTick) {
          const dom = wiring.providers.domain()
          if (dom.state === 'read' && dom.tickets.length > 0) {
            ticketId = dom.tickets[0]!.ticketId
            break
          }
          await new Promise((r) => setTimeout(r, 40))
        }
      }
      expect(ticketId).not.toBe('')

      const decided = await wiring.providers.domainDecide({ operation: 'decide', ticketId, action: 'confirm' })
      expect(decided.state).toBe('saved')

      // Wait briefly for background watcher to record runs.jsonl row
      const pollWait = Date.now() + 500
      let written = ''
      while (Date.now() < pollWait) {
        try {
          written = readFileSync(telemetry.filePath, 'utf8')
          if (written.includes('15:error')) break
        } catch { /* wait */ }
        await new Promise((r) => setTimeout(r, 10))
      }
      const rows = written.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as RunTelemetryRecord)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        matterRef: 'domain:fs-watch:telemetry-drop',
        turnEndEdge: '15:error',
        endKind: 'error',
        errorCode: 'overloaded',
        agentPreset: 'agt-008',
      })
    } finally {
      wiring.stop()
    }
    expect(aggregateAgentPresetMetrics([]).presets).toEqual([])
    expect(aggregateRouteMetrics([]).routes).toEqual([])
  })
})
