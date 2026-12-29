/**
 * Startup seal-aware schema migration gate (`SAGE-W2-01`, `ADR-0667`).
 *
 * Runs before the Electron root-startup gate: only an existing, sealed ledger database is
 * considered. Fresh roots are skipped without writes; a missing/tampered root seal refuses
 * migration and never rewrites data. Real user data is never migrated automatically without
 * a verified seal.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { safeJsonParse } from '../../base/safe-json.js'
import { compareSemVer } from '../../base/semver.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { LEDGER_DB_FILENAME, LEDGER_RELATIVE_DIR } from '../../persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../../profile/digest.js'
import type { SagePaths } from '../../profile/paths.js'
import { readRootOwner } from '../authority/root-owner.js'
import { createPreUpgradeSqliteSnapshot, runSqliteMigrationWithPreUpgradeSnapshot, type D97SqliteMigrationSnapshotResult } from '../persistence/sqlite-upgrade-snapshot.js'
import {
  createHmacRootSealPort,
  runSealAwareAtomicMigration,
  SCHEMA_SEAL_VERSION,
  type RootSchemaSealPort,
  type SealAwareMigrationResult,
  type SemVerMigrationStep,
} from './seal-aware-migrator.js'

export const STARTUP_SCHEMA_SEMVER = '1.0.0'
export const DEFAULT_PROTECTED_LEDGER_TABLES = Object.freeze([
  'ledger_matters',
  'ledger_audit_events',
  'verified_business_facts',
  'pending_rollback_actions',
] as const)

export type StartupSchemaMigrationOutcome =
  | { readonly state: 'skipped'; readonly reason: 'ledger-absent' }
  | SealAwareMigrationResult

export interface StartupSchemaMigrationOptions {
  readonly targetSemVer?: string
  readonly steps?: readonly SemVerMigrationStep[]
  readonly sealPort?: RootSchemaSealPort
  readonly sealSecretKey?: Buffer | string
  readonly protectedTables?: readonly string[]
  readonly nowMs?: () => number
  readonly copyFileWithFlags?: (src: string, dst: string, flags: number) => void
  readonly unsealIdentity?: (sealed: string) => string
}

/** Derive a stable root-bound HMAC key from the verified local root-owner record. */
export function deriveStartupSealSecretKey(sageRoot: string): string | null {
  const owner = readRootOwner(sageRoot, (path) => readFileSync(path, 'utf8'))
  if (owner.state !== 'valid') return null
  const canonical = (() => {
    try { return realpathSync.native(sageRoot) } catch { return sageRoot }
  })()
  return sha256Hex(`sage.schema-seal.v1:${canonical}:${owner.owner.sealedIdentity}`)
}

function manifestTrackedPaths(sageRoot: string): readonly string[] | null {
  const sealPath = join(sageRoot, DATA_FILES.schemaSealManifest)
  if (!existsSync(sealPath)) return null
  const parsed = safeJsonParse<unknown>(readFileSync(sealPath, 'utf8'))
  if (!parsed.ok || !isRecord(parsed.value)) return null
  if (parsed.value.schemaVersion !== SCHEMA_SEAL_VERSION || !isRecord(parsed.value.files)) return null
  const keys = Object.keys(parsed.value.files)
  return keys.length > 0 ? keys : null
}

export function runStartupSchemaMigration(
  paths: SagePaths,
  options: StartupSchemaMigrationOptions = {},
): StartupSchemaMigrationOutcome {
  const ledgerRelativePath = join(LEDGER_RELATIVE_DIR, LEDGER_DB_FILENAME)
  const ledgerAbsPath = join(paths.root, ledgerRelativePath)
  if (!existsSync(ledgerAbsPath)) return { state: 'skipped', reason: 'ledger-absent' }

  const sealPort = options.sealPort ?? (() => {
    const tracked = manifestTrackedPaths(paths.root)
    if (tracked === null) return null
    const key = options.sealSecretKey ?? deriveStartupSealSecretKey(paths.root)
    if (key === null) return null
    return createHmacRootSealPort({ secretKey: key, trackedRelativePaths: tracked })
  })()
  if (sealPort === null) {
    return {
      state: 'refused-invalid-seal',
      failedStep: 'VERIFY_SEAL',
      reason: 'seal-manifest-or-root-owner-unavailable',
      diagnosisZh: '启动迁移前未能校验数据根封印与本地归属，已拒绝改动任何本地数据。',
      remediationZh: '请确认数据根归属与 schema-seal.v1.json 完好后再启动。',
    }
  }
  const verify = sealPort.verifySeal(paths.root)
  if (!verify.ok) {
    return {
      state: 'refused-invalid-seal',
      failedStep: 'VERIFY_SEAL',
      reason: verify.reason,
      diagnosisZh: `启动迁移前根封印校验未通过（${verify.reason}），已拒绝改动任何本地数据。`,
      remediationZh: '请从受信任快照恢复数据根后再启动。',
    }
  }
  const targetSemVer = options.targetSemVer ?? STARTUP_SCHEMA_SEMVER
  if (compareSemVer(verify.version, targetSemVer) >= 0) {
    return { state: 'already-current', version: verify.version }
  }
  try {
    createPreUpgradeSqliteSnapshot({
      sageRoot: paths.root,
      dbRelativePath: ledgerRelativePath,
      targetVersion: targetSemVer,
    })
  } catch {
    // Snapshot refusal surfaces cleanly inside seal-aware migration checks below.
  }
  return runSealAwareAtomicMigration({
    sageRoot: paths.root,
    databaseRelativePath: ledgerRelativePath,
    currentSemVer: verify.version,
    targetSemVer,
    steps: options.steps ?? [],
    sealPort,
    protectedTables: options.protectedTables ?? DEFAULT_PROTECTED_LEDGER_TABLES,
    ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
    ...(options.copyFileWithFlags === undefined ? {} : { copyFileWithFlags: options.copyFileWithFlags }),
    ...(options.unsealIdentity === undefined ? {} : { unsealIdentity: options.unsealIdentity }),
  })
}

export async function runStartupSchemaMigrationWithSnapshot(
  paths: SagePaths,
  options: StartupSchemaMigrationOptions = {},
): Promise<D97SqliteMigrationSnapshotResult | StartupSchemaMigrationOutcome> {
  const ledgerRelativePath = join(LEDGER_RELATIVE_DIR, LEDGER_DB_FILENAME)
  if (!existsSync(join(paths.root, ledgerRelativePath))) {
    return { state: 'skipped', reason: 'ledger-absent' }
  }
  const targetVersion = options.targetSemVer ?? STARTUP_SCHEMA_SEMVER
  return runSqliteMigrationWithPreUpgradeSnapshot({
    sageRoot: paths.root,
    dbRelativePath: ledgerRelativePath,
    targetVersion,
    runMigration: () => {
      const outcome = runStartupSchemaMigration(paths, options)
      if (outcome.state === 'refused-invalid-seal' || outcome.state === 'rolled-back') {
        throw new Error(outcome.state)
      }
    },
  })
}
