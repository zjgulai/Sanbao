import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { readRootOwner, writeRootOwner } from '../src/main/authority/root-owner.js'
import { ConstitutionalMemoryError, createTieredMemoryVault } from '../src/main/memory/tiered-memory-vault.js'
import { createHmacRootSealPort, runSealAwareAtomicMigration } from '../src/main/migration/seal-aware-migrator.js'
import {
  MAX_NARRATIVE_SUMMARY_CHARS,
  compactWithLedgerAnchor,
  extractLedgerPinnedAnchor,
  type CompactionTurnMessage,
} from '../src/main/session/ledger-pinned-compactor.js'
import { createScenarioForkTree } from '../src/main/session/scenario-fork-projector.js'
import {
  LEDGER_DB_FILENAME,
  LEDGER_RELATIVE_DIR,
  LedgerSqliteError,
  openLedgerSqliteStore,
} from '../src/persistence/ledger-sqlite-store.js'
import { openRecallIndexSqlite, rebuildRecallIndexFromDisk } from '../src/persistence/recall-index-sqlite.js'
import { sha256Hex } from '../src/profile/digest.js'

const tempDirs: string[] = []
function makeTempRoot(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave 2 (ADR-0667): SAGE-W2-01 Dual SQLite & APFS Migrator + SAGE-W2-02 Memory, Fork & Compactor', () => {
  it('SAGE-W2-01a: enforces ledger-v1.sqlite3 0700/0600, PRAGMA foreign_keys=1, orphan FK rejection, 4-checkpoint & 16KB/secret guards', () => {
    const sageRoot = makeTempRoot('w2-ledger-')
    const ledger = openLedgerSqliteStore({ sageRoot, knownSecrets: ['mn_live_custom_9988'] })
    try {
      expect(ledger.readPragmas()).toEqual({
        foreignKeys: 1, journalMode: 'wal', synchronous: 2, busyTimeout: 5000, trustedSchema: 0,
      })
      expect(statSync(join(sageRoot, LEDGER_RELATIVE_DIR)).mode & 0o777).toBe(0o700)
      expect(statSync(ledger.dbPath).mode & 0o777).toBe(0o600)

      expect(() =>
        ledger.upsertVerifiedBusinessFact(
          {
            factId: 'f-orphan', matterId: 'mtr-missing', skuCode: 'SKU-DE-01', market: 'DE',
            metricKey: 'TCPL', metricValueNum: 41.83, unit: 'EUR', approvedBy: 'cfo', sourceSha256: 'a'.repeat(64),
          },
          { autoRegisterMatter: false },
        ),
      ).toThrow(/FOREIGN KEY constraint failed/iu)

      expect(() =>
        ledger.recordAuditCheckpoint({
          eventId: 'ev-bad-cp', matterId: 'mtr-1', checkpoint: 'STREAM_TOKEN' as never,
          actor: 'AGT-032', toolOrAction: 'ad_growth__run',
        }),
      ).toThrowError(LedgerSqliteError)

      expect(() =>
        ledger.recordAuditCheckpoint({
          eventId: 'ev-huge', matterId: 'mtr-1', checkpoint: 'INITIATED', actor: 'AGT-032',
          toolOrAction: 'ad_growth__run', rawPayloadJson: JSON.stringify({ dump: 'x'.repeat(17 * 1024) }),
        }),
      ).toThrow(/ERR_LEDGER_PAYLOAD_TOO_LARGE/u)

      const saved = ledger.recordAuditCheckpoint({
        eventId: 'ev-ok-1', matterId: 'mtr-1', checkpoint: 'APPROVED', actor: 'AGT-032',
        toolOrAction: 'ad_growth__scale_budget', costMicroUsd: 125_000,
        eventData: { auth: 'Bearer secret_jwt_token_123', key: 'mn_live_custom_9988', sk: 'sk-proj12345678' },
      })
      for (const secret of ['secret_jwt_token_123', 'mn_live_custom_9988', 'sk-proj12345678']) {
        expect(saved.payloadJson).not.toContain(secret)
      }
      expect(ledger.listAuditEvents('mtr-1')).toHaveLength(1)
    } finally {
      ledger.close()
    }
  })

  it('SAGE-W2-01b: completely deletes recall-index-v1.sqlite3 and 100% reconstructs FTS5 multi-facet recall from disk', () => {
    const sageRoot = makeTempRoot('w2-recall-')
    const kbDir = join(sageRoot, 'knowledge', 'de-sop')
    const matterArtDir = join(sageRoot, 'matters', 'mtr-de-q4', 'artifacts')
    const matterInboxDir = join(sageRoot, 'matters', 'mtr-de-q4', 'inbox')
    for (const d of [kbDir, matterArtDir, matterInboxDir]) mkdirSync(d, { recursive: true })

    const f1 = join(kbDir, 'vat-policy.md')
    writeFileSync(f1, '德国站 19% VAT 含税售价扣除规范与清关退货SOP', 'utf8')
    const f2 = join(matterArtDir, 'pump-battle-report.md')
    writeFileSync(f2, 'SKU-BP-DE01 吸奶器切储奶袋赠品方案 TCPL 41.83 保毛利复盘', 'utf8')
    writeFileSync(`${f2}.meta.json`, JSON.stringify({ skuCode: 'SKU-BP-DE01', market: 'DE', expertId: 'AGT-032', title: '德国站吸奶器大促战报' }), 'utf8')
    const f3 = join(matterInboxDir, 'supplier-quote.txt')
    writeFileSync(f3, 'OEM 头程空派最新报价单 DOS 14.5 天预警', 'utf8')
    symlinkSync(f1, join(kbDir, 'planted-symlink.md'))

    const initial = openRecallIndexSqlite({ sageRoot })
    const dbPath = initial.dbPath
    initial.rebuildFromDisk()
    expect(initial.countDocuments()).toBe(3)
    initial.close()

    for (const suffix of ['', '-wal', '-shm']) rmSync(`${dbPath}${suffix}`, { force: true })
    expect(existsSync(dbPath)).toBe(false)

    const rebuilt = rebuildRecallIndexFromDisk({ sageRoot })
    expect(rebuilt.rebuiltCount).toBe(3)
    expect(existsSync(dbPath)).toBe(true)

    const reopened = openRecallIndexSqlite({ sageRoot })
    try {
      const hitsCjk = reopened.searchRecallIndex({
        query: '储奶袋赠品', matterId: 'mtr-de-q4', skuCode: 'SKU-BP-DE01', market: 'DE', expertId: 'AGT-032',
      })
      expect(hitsCjk).toHaveLength(1)
      expect(hitsCjk[0]!.fileSha256).toBe(sha256Hex(readFileSync(f2)))
      expect(reopened.searchRecallIndex({ query: '清关退货' })).toHaveLength(1)
      expect(reopened.searchRecallIndex({ query: '空派最新报价' })).toHaveLength(1)
    } finally {
      reopened.close()
    }
  })

  it('SAGE-W2-01c: sorts SemVer migrations, refuses tampered seals, and rolls back Step-3/4 disasters in <50ms via APFS clone with 0-byte corruption', () => {
    const sageRoot = makeTempRoot('w2-mig-')
    const ownerWrite = writeRootOwner({
      canonicalRoot: sageRoot, mode: 'formal', identity: 'user:seller-01',
      existing: readRootOwner(sageRoot, (p) => readFileSync(p, 'utf8')),
      ports: { sealIdentity: (plain) => `sealed:${plain}` },
    })
    expect(ownerWrite.state).toBe('written')

    const ledgerRel = join(LEDGER_RELATIVE_DIR, LEDGER_DB_FILENAME)
    const ledger = openLedgerSqliteStore({ sageRoot })
    ledger.upsertVerifiedBusinessFact({
      factId: 'fact-seed-1', matterId: 'mtr-seed', skuCode: 'SKU-01', market: 'DE',
      metricKey: 'TCPL', metricValueNum: 41.83, unit: 'EUR', approvedBy: 'owner', sourceSha256: 'b'.repeat(64),
    })
    ledger.checkpointWal()
    const dbPath = ledger.dbPath
    ledger.close()

    const sealPort = createHmacRootSealPort({
      secretKey: randomBytes(32),
      trackedRelativePaths: [ledgerRel, 'root-owner.json'],
    })
    const initialSeal = sealPort.reSeal(sageRoot, '1.2.0')

    const executionOrder: string[] = []
    const okResult = runSealAwareAtomicMigration({
      sageRoot, databaseRelativePath: ledgerRel, currentSemVer: '1.2.0', targetSemVer: '1.10.0',
      sealPort, protectedTables: ['verified_business_facts'],
      unsealIdentity: (s) => s.replace(/^sealed:/u, ''),
      steps: [
        {
          id: 'step-1.10.0', targetVersion: '1.10.0',
          apply: ({ db }) => { executionOrder.push('1.10.0'); db.exec('CREATE TABLE IF NOT EXISTS mig_v1_10 (k TEXT PRIMARY KEY) STRICT;') },
        },
        {
          id: 'step-1.9.0', targetVersion: '1.9.0',
          apply: ({ db }) => { executionOrder.push('1.9.0'); db.exec('CREATE TABLE IF NOT EXISTS mig_v1_9 (k TEXT PRIMARY KEY) STRICT;') },
        },
      ],
    })
    expect(okResult.state).toBe('migrated')
    expect(executionOrder).toEqual(['1.9.0', '1.10.0'])
    expect(initialSeal.rootSealDigest).not.toBe(okResult.state === 'migrated' ? okResult.sealDigest : '')

    const preDisasterDbSha = sha256Hex(readFileSync(dbPath))
    const preDisasterVerify = sealPort.verifySeal(sageRoot)
    expect(preDisasterVerify.ok).toBe(true)

    const rolledBack = runSealAwareAtomicMigration({
      sageRoot, databaseRelativePath: ledgerRel, currentSemVer: '1.10.0', targetSemVer: '2.0.0',
      sealPort, protectedTables: ['verified_business_facts'],
      steps: [{
        id: 'step-2.0.0-boom', targetVersion: '2.0.0',
        apply: ({ db }) => {
          db.exec('DELETE FROM verified_business_facts;')
          throw new Error('simulated disk/DDL explosion mid-migration')
        },
      }],
    })
    expect(rolledBack.state).toBe('rolled-back')
    if (rolledBack.state === 'rolled-back') {
      expect(rolledBack.elapsedMs).toBeLessThan(50)
      expect(rolledBack.integrityRestored).toBe(true)
      expect(rolledBack.diagnosisZh).toContain('无损回滚')
    }
    expect(sha256Hex(readFileSync(dbPath))).toBe(preDisasterDbSha)
    expect(sealPort.verifySeal(sageRoot)).toEqual(preDisasterVerify)

    // Step-4 RESEAL throw + COPYFILE_FICLONE ENOTSUP fallback also roll back cleanly in <50ms
    const resealFail = runSealAwareAtomicMigration({
      sageRoot, databaseRelativePath: ledgerRel, currentSemVer: '1.10.0', targetSemVer: '2.1.0',
      copyFileWithFlags: (s, d, flags) => {
        if (flags !== 0) {
          const e = new Error('ficlone unsupported') as NodeJS.ErrnoException
          e.code = 'ENOTSUP'
          throw e
        }
        writeFileSync(d, readFileSync(s))
      },
      sealPort: {
        verifySeal: (r) => sealPort.verifySeal(r),
        reSeal: () => { throw new Error('keychain locked during re-seal') },
      },
      steps: [{ id: 'step-2.1.0-ok', targetVersion: '2.1.0', apply: ({ db }) => db.exec('CREATE TABLE t21 (id TEXT PRIMARY KEY) STRICT;') }],
    })
    expect(resealFail.state).toBe('rolled-back')
    if (resealFail.state === 'rolled-back') {
      expect(resealFail.failedStep).toBe('RESEAL')
      expect(resealFail.cloneStrategy).toBe('copy-fallback')
      expect(resealFail.elapsedMs).toBeLessThan(50)
    }
    expect(sha256Hex(readFileSync(dbPath))).toBe(preDisasterDbSha)

    writeFileSync(join(sageRoot, 'data', 'schema-seal.v1.json'), '{"corrupt":true}', 'utf8')
    const refused = runSealAwareAtomicMigration({
      sageRoot, databaseRelativePath: ledgerRel, currentSemVer: '1.10.0', targetSemVer: '2.0.0', sealPort, steps: [],
    })
    expect(refused.state).toBe('refused-invalid-seal')
    expect(sha256Hex(readFileSync(dbPath))).toBe(preDisasterDbSha)
  })

  it('SAGE-W2-02: enforces L0 readonly, L1 expiry, L2 approval gate, DAG scenario fork comparison & 0% drift across 3 /compact passes on 12 metrics', async () => {
    const sageRoot = makeTempRoot('w2-mem-')
    const ledger = openLedgerSqliteStore({ sageRoot })
    const recall = openRecallIndexSqlite({ sageRoot })
    try {
      const vault = createTieredMemoryVault({ sageRoot, ledgerStore: ledger })
      expect(vault.listL0ConstitutionalRules().length).toBeGreaterThanOrEqual(5)
      expect(() => vault.writeL0ConstitutionalRule({})).toThrowError(ConstitutionalMemoryError)
      try {
        vault.updateL0ConstitutionalRule('L0-VAT-EU-DE', {})
      } catch (err) {
        expect((err as ConstitutionalMemoryError).code).toBe('ERR_CONSTITUTIONAL_MEMORY_READONLY')
      }

      const matterId = 'mtr-pump-de-bfcm'
      const activeMetrics: ReadonlyArray<readonly [string, number, string]> = [
        ['TCPL', 41.83, 'EUR'], ['VAT', 19, 'PCT'], ['DOS', 14.5, 'DAYS'], ['AOV', 129.9, 'EUR'],
        ['COGS', 28.45, 'EUR'], ['G2_DIFF_RATE', 0.0342, 'RATIO'], ['FULFILLMENT_FEE', 7.65, 'EUR'],
        ['RETURN_RATE', 4.25, 'PCT'], ['PLATFORM_FEE_PCT', 15, 'PCT'], ['TARGET_ROAS', 3.18, 'RATIO'],
        ['CONVERSION_RATE', 6.74, 'PCT'], ['GWP_BAG_COST', 1.92, 'EUR'],
      ]
      const fixedNow = Date.parse('2026-12-14T12:00:00.000Z')
      for (const [metricKey, metricValueNum, unit] of activeMetrics) {
        vault.recordL1VerifiedFact({
          factId: `fact-${metricKey}`, matterId, skuCode: 'SKU-BP-DE01', market: 'DE', metricKey, metricValueNum, unit,
          validUntil: '2027-01-31T00:00:00.000Z', approvedBy: 'cfo-user', sourceSha256: 'c'.repeat(64),
        })
      }
      vault.recordL1VerifiedFact({
        factId: 'fact-FREIGHT-OLD', matterId, skuCode: 'SKU-BP-DE01', market: 'DE',
        metricKey: 'AIR_FREIGHT_KG', metricValueNum: 6.8, unit: 'USD',
        validUntil: '2026-11-01T00:00:00.000Z', approvedBy: 'logistics-lead', sourceSha256: 'd'.repeat(64),
      })

      const l1Views = vault.listL1VerifiedFacts({ matterId, nowMs: fixedNow })
      expect(l1Views.find((f) => f.metricKey === 'AIR_FREIGHT_KG')?.freshness).toBe('EXPIRED_REQUOTE_NEEDED')
      expect(l1Views.find((f) => f.metricKey === 'TCPL')?.freshness).toBe('ACTIVE')

      ledger.upsertPendingRollbackAction({
        adId: 'ad_meta_de_8801', matterId, actionSummary: '24h ROAS 跌破 2.6 自动回退预算 30%',
        baselineMetrics: { roas: 3.18, dailyBudgetEur: 1200 }, status: 'PENDING',
      })
      ledger.upsertPendingRollbackAction({
        adId: 'ad_meta_de_8802', matterId, actionSummary: 'CPA 突破 41.83 EUR 自动暂停冷启动组',
        baselineMetrics: { tcpl: 41.83 }, status: 'PENDING',
      })

      const draft = vault.proposeL2KnowledgeDraft({
        matterId, skuCode: 'SKU-BP-DE01', market: 'DE', expertId: 'AGT-032',
        title: '德国站储奶袋 GWP 转化率提升复盘',
        proposedContent: '切储奶袋赠品后转化率稳定在 6.74%，未伤及主品毛利锚点。',
        diffSummary: '+ 新增德国站储奶袋 GWP 实证卡片',
        evidenceHandle: 'ev:mtr-pump-de-bfcm#turn-8', sourceSha256: 'e'.repeat(64),
      })
      expect(recall.countDocuments()).toBe(0)
      expect(() =>
        vault.approveL2DraftToRecallIndex({ draftId: draft.draftId, approvedBy: 'distiller', recallStore: recall }),
      ).toThrow(/ERR_L2_DRAFT_USER_APPROVAL_REQUIRED/u)
      vault.approveL2DraftToRecallIndex({ draftId: draft.draftId, approvedBy: 'seller.owner', recallStore: recall })
      expect(recall.searchRecallIndex({ query: '储奶袋' })).toHaveLength(1)

      const forkTree = createScenarioForkTree()
      const rootTurn = forkTree.appendMessage({ parentMessageId: null, role: 'user', content: '对比两套方案' })
      const branchA = forkTree.forkScenarioBranch({
        branchId: 'branch-scale', branchLabel: '大促冲量预设', fromMessageId: rootTurn.messageId,
        params: {
          aovUsd: 109.9, cogsUsd: 28.45, fulfillmentFeeUsd: 7.65, vatRatePct: 19,
          platformFeePct: 15, returnRatePct: 4.25, targetDailyUnits: 160, adSpendDailyUsd: 4900, availableInventoryUnits: 1450,
        },
      })
      forkTree.forkScenarioBranch({
        branchId: 'branch-gwp', branchLabel: '切储奶袋 GWP 守毛利预设', fromMessageId: rootTurn.messageId,
        params: {
          aovUsd: 129.9, cogsUsd: 28.45, fulfillmentFeeUsd: 7.65, gwpCostUsd: 1.92, vatRatePct: 19,
          platformFeePct: 15, returnRatePct: 4.25, targetDailyUnits: 95, adSpendDailyUsd: 2100, availableInventoryUnits: 1450,
        },
      })
      forkTree.appendMessage({ parentMessageId: branchA.headMessageId, role: 'assistant', content: '仅分支 A 可见推演' })
      expect(forkTree.getBranchMessages('branch-gwp').some((m) => m.content.includes('仅分支 A'))).toBe(false)
      const cmp = forkTree.compareScenarioForks('branch-scale', 'branch-gwp')
      expect(cmp.forkPointMessageId).toBe(rootTurn.messageId)
      expect(cmp.recommendedBranchId).toBe('branch-gwp')

      let history: CompactionTurnMessage[] = [{ role: 'user', content: '锁定德国站 12 项核心财务基线并盯防两条回滚单' }]
      let latestCompacted = ''
      for (let pass = 1; pass <= 3; pass += 1) {
        const res = await compactWithLedgerAnchor({
          matterId, messages: history, ledgerStore: ledger, nowMs: fixedNow,
          summarizeNarrative: () =>
            `第 ${String(pass)} 轮模糊摘要：大概 TCPL 约 42 左右、VAT 也许 20%、DOS 差不多两周。${'冗余过程描述'.repeat(120)}`,
        })
        expect(res.narrativeSummary.length).toBeLessThanOrEqual(MAX_NARRATIVE_SUMMARY_CHARS)
        latestCompacted = res.compactedContext
        history = [{ role: 'system', content: latestCompacted }, { role: 'user', content: `第 ${String(pass + 1)} 阶段复核` }]
      }

      const anchor = extractLedgerPinnedAnchor(latestCompacted)
      expect(anchor).not.toBeNull()
      for (const [key, expectedVal] of activeMetrics) expect(anchor!.activeFactsByKey[key]).toBe(expectedVal)
      expect(anchor!.activeFactsByKey['AIR_FREIGHT_KG']).toBeUndefined()
      expect(anchor!.pendingRollbackAdIds).toEqual(['ad_meta_de_8801', 'ad_meta_de_8802'])
    } finally {
      recall.close()
      ledger.close()
    }
  })
})
