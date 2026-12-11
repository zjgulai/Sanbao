/**
 * T-W0-03 (ADR-0652 D7): offline atomic migration of the `$SAGE_ROOT` data directory.
 *
 * Mount point: after `root-owner.json` round-trip unseal verification succeeds and before the
 * Host starts. The migration never runs against a root whose ownership is unproven.
 *
 * The sequence is fixed:
 *   check version → snapshot to `$SAGE_ROOT/backups/v<old>-<ts>/` (0700) → migrate inside one
 *   SQLite `BEGIN IMMEDIATE` transaction → verify → commit; on any throw, restore the snapshot
 *   byte-for-byte before rethrowing.
 *
 * Honest scope: the engine migrates a SQLite database and verifies its bytes. A JSON-only
 * migration step is a plain file rewrite and reuses the same snapshot and rollback path. The
 * `Migrator` port is injected, so a caller supplies the actual schema steps — this module owns
 * the snapshot, the transaction boundary, the verification and the rollback, not the DDL.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { sha256Hex } from '../../profile/digest.js'
import { assertSafePath } from '../security/path-jail.js'

/** Directory and file modes the migration must never loosen. */
export const MIGRATION_DIR_MODE = 0o700
export const MIGRATION_FILE_MODE = 0o600

export type MigrationCode =
  | 'migration-already-current'
  | 'migration-snapshot-failed'
  | 'migration-failed-rolled-back'
  | 'migration-verification-failed-rolled-back'
  | 'migration-rollback-failed'

export interface MigrationStep {
  readonly fromVersion: number
  readonly toVersion: number
  /**
   * Runs inside the open transaction. Throw to abort; the engine rolls back and restores the
   * snapshot. Receives the database handle so a real step can issue DDL or DML.
   */
  readonly apply: (context: MigrationStepContext) => void
}

export interface MigrationStepContext {
  readonly database: MigrationDatabase
  readonly sageRoot: string
}

export interface MigrationDatabase {
  exec(sql: string): void
  prepare(sql: string): { get(key?: string): unknown; all(): unknown[] }
  close(): void
}

export interface MigrationInput {
  /** Canonical `$SAGE_ROOT`. Every write and delete must resolve inside it. */
  readonly sageRoot: string
  /** Database file relative to `sageRoot`. */
  readonly databaseRelativePath: string
  readonly currentVersion: number
  readonly targetVersion: number
  readonly steps: readonly MigrationStep[]
  /** Opens the database for writing. Injectable so a test can drive the real transaction. */
  readonly openDatabase: (absolutePath: string) => MigrationDatabase
  readonly readVersion?: (database: MigrationDatabase) => number
  readonly now?: () => number
  /** Injectable for tests; defaults to `fs.copyFileSync`. */
  readonly copyFile?: (from: string, to: string) => void
}

export type MigrationResult =
  | { readonly state: 'current'; readonly version: number }
  | { readonly state: 'migrated'; readonly fromVersion: number; readonly toVersion: number; readonly backupDir: string }
  | { readonly state: 'failed'; readonly code: MigrationCode; readonly detail: string; readonly backupDir: string | null }

function digestOf(path: string): string {
  return sha256Hex(readFileSync(path))
}

/**
 * Copy every regular file of `sourceDir` into `backupDir`, preserving the tree.
 * Directories are created `0700`; files are written `0600`.
 */
function snapshotTree(
  sourceDir: string,
  backupDir: string,
  sageRoot: string,
  copyFile: (from: string, to: string) => void,
): void {
  mkdirSync(backupDir, { recursive: true, mode: MIGRATION_DIR_MODE })
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const from = join(dir, entry.name)
      const to = join(backupDir, relative(sourceDir, from))
      if (entry.isDirectory()) {
        mkdirSync(to, { recursive: true, mode: MIGRATION_DIR_MODE })
        walk(from)
        continue
      }
      if (!entry.isFile()) continue
      assertSafePath(to, { allowedRoots: [sageRoot] })
      copyFile(from, to)
      writeFileSync(to, readFileSync(to), { mode: MIGRATION_FILE_MODE })
    }
  }
  walk(sourceDir)
}

/** Restore `backupDir` over `targetDir`, then verify the database digest matches the snapshot. */
function restoreTree(backupDir: string, targetDir: string, sageRoot: string, copyFile: (from: string, to: string) => void): void {
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const from = join(dir, entry.name)
      const to = join(targetDir, relative(backupDir, from))
      if (entry.isDirectory()) {
        mkdirSync(to, { recursive: true, mode: MIGRATION_DIR_MODE })
        walk(from)
        continue
      }
      if (!entry.isFile()) continue
      assertSafePath(to, { allowedRoots: [sageRoot] })
      copyFile(from, to)
    }
  }
  walk(backupDir)
}

function fileExists(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Run the migration. Never throws: a failure is returned as `failed` after the rollback, except
 * when the rollback itself could not complete — that case rethrows, because the data root is
 * then in a state the caller must not mistake for a clean failure.
 */
export function runAtomicMigration(input: MigrationInput): MigrationResult {
  const now = input.now ?? (() => Date.now())
  const copyFile = input.copyFile ?? copyFileSync
  const databasePath = assertSafePath(join(input.sageRoot, input.databaseRelativePath), {
    allowedRoots: [input.sageRoot],
  })

  if (input.currentVersion >= input.targetVersion) {
    return { state: 'current', version: input.currentVersion }
  }
  if (!fileExists(databasePath)) {
    return { state: 'current', version: input.currentVersion }
  }

  const databaseDir = join(databasePath, '..')
  const backupDir = assertSafePath(
    join(input.sageRoot, 'backups', `v${String(input.currentVersion)}-${String(now())}`),
    { allowedRoots: [input.sageRoot] },
  )

  try {
    snapshotTree(databaseDir, backupDir, input.sageRoot, copyFile)
  } catch (error) {
    return {
      state: 'failed',
      code: 'migration-snapshot-failed',
      detail: error instanceof Error ? error.message : String(error),
      backupDir: null,
    }
  }

  const beforeDigest = digestOf(databasePath)
  const database = input.openDatabase(databasePath)
  let failureCode: MigrationCode = 'migration-failed-rolled-back'
  let failureDetail = ''

  try {
    database.exec('BEGIN IMMEDIATE')
    try {
      for (const step of input.steps) {
        if (step.fromVersion < input.currentVersion || step.toVersion > input.targetVersion) continue
        step.apply({ database, sageRoot: input.sageRoot })
      }
      database.exec('COMMIT')
    } catch (error) {
      try {
        database.exec('ROLLBACK')
      } catch { /* the snapshot restore below is the real rollback */ }
      failureDetail = error instanceof Error ? error.message : String(error)
      throw error
    }

    const readVersion = input.readVersion
    if (readVersion !== undefined && readVersion(database) !== input.targetVersion) {
      failureCode = 'migration-verification-failed-rolled-back'
      failureDetail = `version after migration is not ${String(input.targetVersion)}`
      throw new Error(failureDetail)
    }
  } catch (error) {
    if (failureDetail === '') failureDetail = error instanceof Error ? error.message : String(error)
    try {
      database.close()
    } catch { /* best-effort; the restore below owns the bytes */ }
    try {
      restoreTree(backupDir, databaseDir, input.sageRoot, copyFile)
      if (digestOf(databasePath) !== beforeDigest) {
        throw new Error('restored database digest differs from the pre-migration digest')
      }
    } catch (rollbackError) {
      // A root whose bytes cannot be restored must not be reported as a clean failure.
      throw new Error(
        `migration-rollback-failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
      )
    }
    return { state: 'failed', code: failureCode, detail: failureDetail, backupDir }
  }

  try {
    database.close()
  } catch { /* the commit already landed */ }
  return { state: 'migrated', fromVersion: input.currentVersion, toVersion: input.targetVersion, backupDir }
}

/** Remove a backup directory. Only used by a caller that has verified the migration landed. */
export function discardBackup(backupDir: string, sageRoot: string): void {
  const canonical = assertSafePath(backupDir, { allowedRoots: [sageRoot] })
  for (const entry of readdirSync(canonical)) {
    unlinkSync(join(canonical, entry))
  }
}
