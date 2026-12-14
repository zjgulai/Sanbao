import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { readRootOwner, writeRootOwner } from '../src/main/authority/root-owner.js'
import { createBusinessActionExecutor } from '../src/main/main-session-satellites.js'
import { createHmacRootSealPort, type SemVerMigrationStep } from '../src/main/migration/seal-aware-migrator.js'
import {
  deriveStartupSealSecretKey,
  runStartupSchemaMigration,
} from '../src/main/migration/startup-schema-migration.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import {
  createExpertFanOutRuntime,
  parseExpertFanOutLanes,
} from '../src/main/session/expert-fanout-runtime.js'
import { extractLedgerPinnedAnchor } from '../src/main/session/ledger-pinned-compactor.js'
import { createWave2StorageRuntime } from '../src/main/runtime/wave2-storage-runtime.js'
import { createLocalPatrolWorkflowExecutor, LOCAL_PATROL_WORKFLOW_SLUG } from '../src/main/domain/local-patrol-workflow.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { DATA_FILES, DATA_FILE_WRITERS } from '../src/persistence/data-files.js'
import { LEDGER_DB_FILENAME, LEDGER_RELATIVE_DIR, openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmpdir() },
  shell: { openExternal: async () => undefined },
}))

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
})

function makeTempRoot(prefix: string): string {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function makePaths(root: string) {
  const home = `${root}-home`
  mkdirSync(home, { recursive: true })
  ensureSageDirectoriesSync(resolveSagePaths({ home, platform: 'darwin', root }))
  cleanups.push(() => rmSync(home, { recursive: true, force: true }))
  return resolveSagePaths({ home, platform: 'darwin', root })
}

describe('T5 W2 production wiring', () => {
  it('registers ledger/recall DBs in DATA_FILES writers and runs sealed startup migration only on sealed ledgers', () => {
    expect(DATA_FILES.ledgerSqliteDatabase).toBe('data/ledger/ledger-v1.sqlite3')
    expect(DATA_FILES.recallIndexSqliteDatabase).toBe('data/recall/recall-index-v1.sqlite3')
    expect(DATA_FILE_WRITERS.ledgerSqliteDatabase).toBe('persistence/ledger-sqlite-store.ts')
    expect(DATA_FILE_WRITERS.recallIndexSqliteDatabase).toBe('persistence/recall-index-sqlite.ts')

    const freshRoot = makeTempRoot('t5-mig-fresh-')
    expect(runStartupSchemaMigration(makePaths(freshRoot))).toEqual({ state: 'skipped', reason: 'ledger-absent' })

    const root = makeTempRoot('t5-mig-')
    const paths = makePaths(root)
    const owner = writeRootOwner({
      canonicalRoot: root,
      mode: 'formal',
      identity: 'user:t5',
      existing: readRootOwner(root, (path) => readFileSync(path, 'utf8')),
      ports: { sealIdentity: (plain) => `sealed:${plain}` },
    })
    expect(owner.state).toBe('written')
    const ledger = openLedgerSqliteStore({ sageRoot: root })
    ledger.upsertVerifiedBusinessFact({
      factId: 'fact-mig', matterId: 'matter:mig', skuCode: 'SKU-1', market: 'DE',
      metricKey: 'TCPL', metricValueNum: 41.83, unit: 'EUR', approvedBy: 'owner', sourceSha256: 'a'.repeat(64),
    })
    ledger.close()
    const ledgerRel = join(LEDGER_RELATIVE_DIR, LEDGER_DB_FILENAME)
    const secretKey = deriveStartupSealSecretKey(root)
    expect(secretKey).not.toBeNull()
    const sealPort = createHmacRootSealPort({
      secretKey: secretKey!,
      trackedRelativePaths: [ledgerRel, DATA_FILES.rootOwner],
    })
    sealPort.reSeal(root, '1.0.0')

    const okStep: SemVerMigrationStep = {
      id: 'step-1.1.0',
      targetVersion: '1.1.0',
      apply: ({ db }) => { db.exec('CREATE TABLE IF NOT EXISTS t5_mig_marker (id TEXT PRIMARY KEY) STRICT;') },
    }
    const migrated = runStartupSchemaMigration(paths, { targetSemVer: '1.1.0', steps: [okStep] })
    expect(migrated.state).toBe('migrated')
    if (migrated.state === 'migrated') expect(migrated.appliedStepIds).toEqual(['step-1.1.0'])
    expect(sealPort.verifySeal(root)).toMatchObject({ ok: true, version: '1.1.0' })

    // A failing migration step rolls back in <50ms and preserves the sealed ledger bytes.
    const beforeBytes = readFileSync(join(root, ledgerRel))
    const failingStep: SemVerMigrationStep = {
      id: 'step-1.2.0-boom',
      targetVersion: '1.2.0',
      apply: ({ db }) => {
        db.exec('DELETE FROM verified_business_facts;')
        throw new Error('simulated startup migration failure')
      },
    }
    const rolledBack = runStartupSchemaMigration(paths, { targetSemVer: '1.2.0', steps: [failingStep] })
    expect(rolledBack.state).toBe('rolled-back')
    if (rolledBack.state === 'rolled-back') expect(rolledBack.elapsedMs).toBeLessThan(50)
    expect(readFileSync(join(root, ledgerRel)).equals(beforeBytes)).toBe(true)

    // Tampered seal refuses migration and writes nothing.
    writeFileSync(join(root, DATA_FILES.schemaSealManifest), '{"schemaVersion":"sage.schema-seal.v1","files":{}}', 'utf8')
    expect(runStartupSchemaMigration(paths, { targetSemVer: '2.0.0', steps: [okStep] })).toMatchObject({
      state: 'refused-invalid-seal',
      failedStep: 'VERIFY_SEAL',
    })
  })

  it('opens ledger/recall at runtime, keeps 0% drift across 3 /compact passes with ledger receipts, and projects session forks', async () => {
    const root = makeTempRoot('t5-runtime-')
    const workspaceRoot = makeTempRoot('t5-ws-')
    const fixedNow = Date.parse('2026-12-14T12:00:00.000Z')
    const runtime = createWave2StorageRuntime({
      sageRoot: root,
      nowMs: () => fixedNow,
      now: () => '2026-12-14T12:00:00.000Z',
      allowedWorkspaceRoots: [workspaceRoot],
    })
    cleanups.push(() => runtime.close())
    expect(existsSync(join(root, DATA_FILES.ledgerSqliteDatabase))).toBe(true)
    expect(existsSync(join(root, DATA_FILES.recallIndexSqliteDatabase))).toBe(true)

    const metrics: ReadonlyArray<readonly [string, number, string]> = [
      ['TCPL', 41.83, 'EUR'], ['VAT', 19, 'PCT'], ['DOS', 14.5, 'DAYS'], ['AOV', 129.9, 'EUR'],
      ['COGS', 28.45, 'EUR'], ['G2_DIFF_RATE', 0.0342, 'RATIO'], ['FULFILLMENT_FEE', 7.65, 'EUR'],
      ['RETURN_RATE', 4.25, 'PCT'], ['PLATFORM_FEE_PCT', 15, 'PCT'], ['TARGET_ROAS', 3.18, 'RATIO'],
      ['CONVERSION_RATE', 6.74, 'PCT'], ['GWP_BAG_COST', 1.92, 'EUR'],
    ]
    for (const [metricKey, metricValueNum, unit] of metrics) {
      runtime.ledger.upsertVerifiedBusinessFact({
        factId: `fact-${metricKey}`,
        matterId: 'matter:t5',
        skuCode: 'SKU-BP-DE01',
        market: 'DE',
        metricKey,
        metricValueNum,
        unit,
        validUntil: '2027-01-31T00:00:00.000Z',
        approvedBy: 'cfo',
        sourceSha256: 'c'.repeat(64),
      })
    }
    runtime.ledger.upsertPendingRollbackAction({
      adId: 'ad-rollback-1',
      matterId: 'matter:t5',
      actionSummary: '24h ROAS 跌破 2.6 自动回退预算',
      baselineMetrics: { roas: 3.18 },
      status: 'PENDING',
    })

    let history: Array<{ role: 'user' | 'assistant' | 'system'; text: string }> = [{ role: 'user', text: '锁定德国站 12 项核心财务基线' }]
    let latest = ''
    for (let pass = 1; pass <= 3; pass += 1) {
      const compacted = await runtime.compactSession({
        matterRef: 'matter:t5',
        sessionId: 'session-main',
        requestId: `req-compact-${String(pass)}`,
        transcript: history,
      })
      expect(compacted.ok).toBe(true)
      if (!compacted.ok) return
      expect(compacted.anchor.activeFactsByKey).toMatchObject({
        TCPL: 41.83, VAT: 19, DOS: 14.5, AOV: 129.9, COGS: 28.45, G2_DIFF_RATE: 0.0342,
        FULFILLMENT_FEE: 7.65, RETURN_RATE: 4.25, PLATFORM_FEE_PCT: 15, TARGET_ROAS: 3.18,
        CONVERSION_RATE: 6.74, GWP_BAG_COST: 1.92,
      })
      expect(compacted.anchor.pendingRollbackAdIds).toEqual(['ad-rollback-1'])
      latest = compacted.compactedContext
      history = [{ role: 'system', text: latest }, { role: 'user', text: `pass ${String(pass + 1)}` }]
    }
    const anchor = extractLedgerPinnedAnchor(latest)
    expect(anchor?.activeFactsByKey.TCPL).toBe(41.83)
    const receiptEvents = runtime.ledger.listAuditEvents('matter:t5').filter((event) => event.toolOrAction === 'session/compact')
    expect(receiptEvents).toHaveLength(3)
    expect(receiptEvents.every((event) => event.payloadJson.includes('ledger-pinned-anchor'))).toBe(true)

    const firstFork = runtime.recordSessionFork({
      matterRef: 'matter:t5', parentSessionId: 'session-main', childSessionId: 'session-side-1',
    })
    expect(firstFork.lineageMessageIds).toEqual(['session:session-main', 'session:session-side-1'])
    const secondFork = runtime.recordSessionFork({
      matterRef: 'matter:t5', parentSessionId: 'session-main', childSessionId: 'session-side-2',
    })
    expect(secondFork.lineageMessageIds).toEqual(['session:session-main', 'session:session-side-2'])
    expect(runtime.getSessionForkLineage('session-side-1').map((node) => node.messageId)).toEqual([
      'session:session-main', 'session:session-side-1',
    ])

    const artifactPath = join(workspaceRoot, 'battle-report.html')
    writeFileSync(artifactPath, '<html><body><h1>Battle Report</h1><script>fetch("https://evil.example/x")</script></body></html>', 'utf8')
    const observed = await runtime.observeArtifacts({
      matterRef: 'matter:t5',
      workspaceRoot,
      records: [{ artifactId: 'art-t5-1', path: artifactPath, name: 'battle-report.html', state: 'ready', bytes: 120 }],
    })
    expect(observed.registeredCardIds).toEqual(['art-t5-1'])
    expect(observed.thumbnailPaths).toHaveLength(1)
    const card = runtime.lineage.getCard('art-t5-1')
    expect(card?.fileSha256).toMatch(/^[a-f0-9]{64}$/u)
    const recallDoc = runtime.recall.getDocument('art:art-t5-1')
    expect(recallDoc?.thumbnailRelPath).toBe(observed.thumbnailPaths[0])
    expect(runtime.recall.searchRecallIndex({ query: 'Battle Report' }).some((hit) => hit.docId === 'art:art-t5-1')).toBe(true)
    const thumbnailAbs = join(root, observed.thumbnailPaths[0]!)
    expect(statSync(thumbnailAbs).mode & 0o777).toBe(0o600)
    expect(readFileSync(thumbnailAbs, 'utf8')).not.toContain('evil.example')
    expect(runtime.reconcileCounts().trueDocumentCount).toBe(1)
  })

  it('routes the real /compact slash command in session-channel through the ledger-pinned compactor', async () => {
    const root = makeTempRoot('t5-compact-session-')
    const runtime = createWave2StorageRuntime({ sageRoot: root })
    cleanups.push(() => runtime.close())
    runtime.ledger.upsertVerifiedBusinessFact({
      factId: 'fact-tcpl', matterId: 'matter:cmd', skuCode: 'SKU-1', market: 'DE',
      metricKey: 'TCPL', metricValueNum: 41.83, unit: 'EUR', approvedBy: 'owner', sourceSha256: 'd'.repeat(64),
    })
    const calls: string[] = []
    const channel = createSessionChannel(
      async (endpoint) => {
        calls.push(endpoint)
        if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'session-1' } }
        if (endpoint === 'session/prompt') return { ok: true, result: { accepted: true } }
        if (endpoint === 'session/follow') return { ok: true, result: { frames: 0 } }
        return { ok: false, code: 'bridge-endpoint-unsupported' }
      },
      {
        bindingsFile: join(root, 'sessions', 'bindings.json'),
        now: () => '2026-12-14T12:00:00.000Z',
        nextId: () => 'id-1',
        streamCall: async () => ({ ok: true, result: { frames: 0 } }),
        compact: (input) => runtime.compactSession(input),
      },
    )
    const outcome = await channel.send({ matterRef: 'matter:cmd', workspaceRoot: root, text: '/compact', requestId: 'req-session-compact' })
    expect(outcome.state).toBe('accepted')
    expect(calls).not.toContain('commands/execute')
    expect(channel.commandOf('req-session-compact')).toBe('compact-req-session-compact')
    expect(runtime.ledger.listAuditEvents('matter:cmd').some((event) => event.toolOrAction === 'session/compact')).toBe(true)
  })

  it('wires the 3-lane expert DAG into the real dispatch_expert business action path with conflict detection', async () => {
    expect(parseExpertFanOutLanes({ fanOutSeats: 'AGT-032,AGT-016' })).toEqual([
      { seatId: 'AGT-032', objective: '执行专家任务', domain: 'channel_ops' },
      { seatId: 'AGT-016', objective: '执行专家任务', domain: 'channel_ops' },
    ])
    const runtime = createExpertFanOutRuntime({
      dispatchLane: async ({ seatId }) => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        if (seatId === 'AGT-032') {
          return { ok: true, summary: 'scale ads', recommendation: 'scale_up', proposedBudgetDeltaPct: 35, intermediateToolChatter: ['raw chatter'] }
        }
        if (seatId === 'AGT-016') {
          return { ok: true, summary: 'inventory low', recommendation: 'throttle_down', inventoryCoveragePct: 74, dosDays: 9.5, minSafeDosDays: 14 }
        }
        return { ok: true, summary: 'compliance ok', recommendation: 'hold', p0ComplianceVeto: false }
      },
      nextReceiptId: () => 'expert-dag-test',
    })
    const result = await runtime.run({
      matterRef: 'matter:dag',
      workspaceRoot: '/workspace/dag',
      lanes: parseExpertFanOutLanes({ fanOutLanes: JSON.stringify([
        { seatId: 'AGT-032', objective: '扩量评估', domain: 'ad_growth' },
        { seatId: 'AGT-016', objective: '库存核查', domain: 'supply_inventory' },
        { seatId: 'AGT-044', objective: '合规复核', domain: 'creative_compliance' },
      ]) })!,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.overallDecision).toBe('BLOCKED_BY_CONFLICT')
    expect(result.report.mergeResult.conflicts.map((conflict) => conflict.code)).toContain('CONFLICT_SCALE_VS_LOW_INVENTORY')
    expect(result.report.strippedToolChatterCount).toBe(1)

    let capturedLanes = 0
    const executor = createBusinessActionExecutor({
      sendWithSelections: async () => ({ state: 'refused', code: 'unused' }),
      trustedDefaultWorkspaceRoot: () => '/workspace/dag',
      readLiveMcpTools: async () => ({ state: 'unavailable' } as never),
      createDraft: () => undefined,
      signedIn: () => true,
      runExpertFanOut: async ({ lanes }) => {
        capturedLanes = lanes.length
        return { ok: true, receiptId: 'ba-exec:fanout-1' }
      },
    })
    const actionOutcome = await executor({
      actionId: 'a-1',
      label: '并发派发',
      intent: 'dispatch_expert',
      availability: 'ready',
      payload: { fanOutSeats: 'AGT-032,AGT-016,AGT-044' },
    }, 'matter:dag')
    expect(actionOutcome).toEqual({ ok: true, receiptId: 'ba-exec:fanout-1' })
    expect(capturedLanes).toBe(3)
  })

  it('wires the startup-opened ledger into the local patrol workflow without closing the shared store', async () => {
    const root = makeTempRoot('t5-patrol-')
    const runtime = createWave2StorageRuntime({ sageRoot: root })
    cleanups.push(() => runtime.close())
    const primary = vi.fn(async () => ({ state: 'not-wired' as const }))
    const executor = createLocalPatrolWorkflowExecutor({
      sageRoot: root,
      primary,
      sharedLedger: runtime.ledger,
      notify: () => undefined,
    })
    cleanups.push(() => executor.stop())
    const outcome = await executor.execute({
      workflowSlug: LOCAL_PATROL_WORKFLOW_SLUG,
      inputs: {
        localPatrolEnabled: true,
        matterRef: 'matter:patrol',
        skuCode: 'SKU-1',
        market: 'US',
        minInventoryCoveragePct: 90,
        minMarginPct: 15,
      },
    }, { definitionId: 'def-1', definitionName: 'patrol', startedAt: '2026-12-14T12:00:00.000Z' })
    expect(outcome.state).toBe('executed')
    expect(primary).not.toHaveBeenCalled()
    executor.stop()
    // Shared ledger is owned by the runtime and must remain open after patrol stop.
    expect(runtime.ledger.readPragmas().foreignKeys).toBe(1)
  })
})
