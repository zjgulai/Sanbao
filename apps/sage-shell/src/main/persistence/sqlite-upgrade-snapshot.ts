/**
 * Wave D9.7 (ADR-0734 / Loop 19): Pre-upgrade SQLite snapshot + integrity check + atomic
 * rollback, plus 3-bucket storage breakdown and safe temporary-cache pruning.
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { assertSafePath } from '../security/path-jail.js'

const BACKUPS_DIR_NAME = 'backups'
const SNAPSHOT_FILE_RE = /^pre-v[0-9A-Za-z._-]+\.sqlite$/u
const DEFAULT_MAX_SNAPSHOTS = 3

const CONVERSATION_DIRS: readonly (readonly string[])[] = [
  ['data'],
  ['sessions'],
  ['knowledge'],
  ['matters'],
  ['memory'],
  ['workspace-rules'],
  ['playbooks'],
]

const SNAPSHOT_DIRS: readonly (readonly string[])[] = [
  ['backups'],
  ['snapshots'],
  ['edit-draft-backups'],
  ['writeback-snapshots'],
]

const TEMP_CACHE_DIRS: readonly (readonly string[])[] = [
  ['cache'],
  ['tmp'],
  ['temp'],
  ['thumbnails'],
  ['updates', 'staging'],
  ['electron', 'Cache'],
  ['electron', 'Code Cache'],
]

export interface D97SqliteMigrationSnapshotInput {
  readonly sageRoot: string
  readonly dbRelativePath: string
  readonly targetVersion: string
  readonly runMigration: (dbPath: string) => void | Promise<void>
  readonly maxSnapshots?: number
  readonly verifyIntegrity?: (dbPath: string) => boolean
}

export type D97SqliteMigrationSnapshotResult =
  | {
    readonly ok: true
    readonly snapshotPath: string
    readonly prunedPaths: readonly string[]
    readonly integrity: 'ok'
  }
  | {
    readonly ok: false
    readonly snapshotPath: string
    readonly rolledBack: true
    readonly reason: string
    readonly integrityAfterRollback: 'ok' | 'unknown'
  }

export interface D97StorageCategory {
  readonly id: 'conversations-and-index' | 'writeback-snapshots' | 'temp-cache'
  readonly label: string
  readonly bytes: number
  readonly fileCount: number
  readonly clearable: boolean
}

export interface D97StorageBreakdown {
  readonly totalBytes: number
  readonly categories: readonly D97StorageCategory[]
  readonly measuredAt: string
}

export interface D97StorageClearResult {
  readonly ok: true
  readonly removedFiles: number
  readonly reclaimedBytes: number
  readonly breakdown: D97StorageBreakdown
}

function normalizeVersionTag(rawVersion: string): string {
  const cleaned = rawVersion.trim().replace(/^v/iu, '').replace(/[^0-9A-Za-z._-]/gu, '_')
  return cleaned === '' ? '0.0.0' : cleaned
}

function checkSqliteIntegrity(dbPath: string): boolean {
  if (!existsSync(dbPath)) return false
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const rows = db.prepare('PRAGMA integrity_check').all() as Array<Record<string, unknown>>
    if (rows.length === 0) return false
    return rows.every((row) => String(row.integrity_check ?? '').toLowerCase() === 'ok')
  } catch {
    return false
  } finally {
    try { db?.close() } catch { /* ignore close errors */ }
  }
}

function pruneOldSnapshots(sageRoot: string, backupsDir: string, maxKeep: number): readonly string[] {
  const entries: { readonly path: string; readonly name: string; readonly mtimeMs: number }[] = []
  try {
    for (const name of readdirSync(backupsDir)) {
      if (!SNAPSHOT_FILE_RE.test(name)) continue
      const candidate = assertSafePath(join(backupsDir, name), { allowedRoots: [sageRoot] })
      const st = lstatSync(candidate)
      if (st.isSymbolicLink() || !st.isFile()) continue
      entries.push({ path: candidate, name, mtimeMs: st.mtimeMs })
    }
  } catch {
    return []
  }
  entries.sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.name.localeCompare(a.name))
  const removed: string[] = []
  for (const stale of entries.slice(Math.max(1, maxKeep))) {
    try {
      rmSync(stale.path, { force: true })
      rmSync(`${stale.path}.wal`, { force: true })
      rmSync(`${stale.path}.shm`, { force: true })
      removed.push(stale.path)
    } catch {
      // Leave unreadable stale files visible rather than swallowing silently via fake success.
    }
  }
  return removed
}

function copySidecars(srcBase: string, dstBase: string, mode: number): void {
  for (const ext of ['-wal', '-shm'] as const) {
    const src = `${srcBase}${ext}`
    const dst = `${dstBase}${ext}`
    if (!existsSync(src)) continue
    copyFileSync(src, dst)
    chmodSync(dst, mode)
  }
}

function restoreFromSnapshot(sageRoot: string, snapshotPath: string, dbPath: string): void {
  const stagingPath = assertSafePath(join(dirname(dbPath), '.sage-restore.sqlite'), { allowedRoots: [sageRoot] })
  copyFileSync(snapshotPath, stagingPath)
  chmodSync(stagingPath, 0o600)
  renameSync(stagingPath, dbPath)
  chmodSync(dbPath, 0o600)
  for (const ext of ['-wal', '-shm'] as const) {
    const targetSidecar = assertSafePath(`${dbPath}${ext}`, { allowedRoots: [sageRoot] })
    const savedSidecar = `${snapshotPath}${ext}`
    if (existsSync(savedSidecar)) {
      copyFileSync(savedSidecar, targetSidecar)
      chmodSync(targetSidecar, 0o600)
    } else if (existsSync(targetSidecar)) {
      rmSync(targetSidecar, { force: true })
    }
  }
}

/** Synchronous pre-upgrade backup helper for sync startup callers. */
export function createPreUpgradeSqliteSnapshot(input: {
  readonly sageRoot: string
  readonly dbRelativePath: string
  readonly targetVersion: string
  readonly maxSnapshots?: number
}): { readonly snapshotPath: string; readonly prunedPaths: readonly string[] } {
  const dbPath = assertSafePath(join(input.sageRoot, input.dbRelativePath), { allowedRoots: [input.sageRoot] })
  const backupsDir = assertSafePath(join(input.sageRoot, BACKUPS_DIR_NAME), { allowedRoots: [input.sageRoot] })
  mkdirSync(backupsDir, { recursive: true, mode: 0o700 })
  chmodSync(backupsDir, 0o700)

  const versionTag = normalizeVersionTag(input.targetVersion)
  const snapshotPath = assertSafePath(
    join(backupsDir, `pre-v${versionTag}.sqlite`),
    { allowedRoots: [input.sageRoot] },
  )
  copyFileSync(dbPath, snapshotPath)
  chmodSync(snapshotPath, 0o600)
  copySidecars(dbPath, snapshotPath, 0o600)
  const prunedPaths = pruneOldSnapshots(input.sageRoot, backupsDir, input.maxSnapshots ?? DEFAULT_MAX_SNAPSHOTS)
  return { snapshotPath, prunedPaths }
}

/**
 * Snapshot `$SAGE_ROOT/<dbRelativePath>` to `$SAGE_ROOT/backups/pre-vX.Y.Z.sqlite` (dir 0700,
 * file 0600, keep 3), run migration, check `PRAGMA integrity_check`, and atomically roll back
 * on throw or non-`'ok'` integrity check.
 */
export async function runSqliteMigrationWithPreUpgradeSnapshot(
  input: D97SqliteMigrationSnapshotInput,
): Promise<D97SqliteMigrationSnapshotResult> {
  const dbPath = assertSafePath(join(input.sageRoot, input.dbRelativePath), { allowedRoots: [input.sageRoot] })
  const { snapshotPath, prunedPaths } = createPreUpgradeSqliteSnapshot({
    sageRoot: input.sageRoot,
    dbRelativePath: input.dbRelativePath,
    targetVersion: input.targetVersion,
    ...(input.maxSnapshots === undefined ? {} : { maxSnapshots: input.maxSnapshots }),
  })
  const verify = input.verifyIntegrity ?? checkSqliteIntegrity
  try {
    await input.runMigration(dbPath)
    if (!verify(dbPath)) {
      restoreFromSnapshot(input.sageRoot, snapshotPath, dbPath)
      return {
        ok: false,
        snapshotPath,
        rolledBack: true,
        reason: 'integrity-check-failed',
        integrityAfterRollback: verify(dbPath) ? 'ok' : 'unknown',
      }
    }
    return { ok: true, snapshotPath, prunedPaths, integrity: 'ok' }
  } catch (error) {
    restoreFromSnapshot(input.sageRoot, snapshotPath, dbPath)
    return {
      ok: false,
      snapshotPath,
      rolledBack: true,
      reason: error instanceof Error ? error.message : 'migration-failed',
      integrityAfterRollback: verify(dbPath) ? 'ok' : 'unknown',
    }
  }
}

function measureDirSafe(sageRoot: string, segments: readonly string[]): { readonly bytes: number; readonly fileCount: number } {
  let target: string
  try {
    target = assertSafePath(join(sageRoot, ...segments), { allowedRoots: [sageRoot] })
  } catch {
    return { bytes: 0, fileCount: 0 }
  }
  if (!existsSync(target)) return { bytes: 0, fileCount: 0 }
  let bytes = 0
  let fileCount = 0
  const stack = [target]
  while (stack.length > 0) {
    const dir = stack.pop()!
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      continue
    }
    for (const entry of entries) {
      const child = join(dir, entry)
      try {
        const st = lstatSync(child)
        if (st.isSymbolicLink()) continue
        if (st.isDirectory()) stack.push(child)
        else if (st.isFile()) {
          bytes += st.size
          fileCount += 1
        }
      } catch {
        continue
      }
    }
  }
  return { bytes, fileCount }
}

function sumBucket(sageRoot: string, dirList: readonly (readonly string[])[]): { readonly bytes: number; readonly fileCount: number } {
  let bytes = 0
  let fileCount = 0
  for (const segments of dirList) {
    const res = measureDirSafe(sageRoot, segments)
    bytes += res.bytes
    fileCount += res.fileCount
  }
  return { bytes, fileCount }
}

export function inspectSageStorageBreakdown(sageRoot: string): D97StorageBreakdown {
  const conv = sumBucket(sageRoot, CONVERSATION_DIRS)
  const snap = sumBucket(sageRoot, SNAPSHOT_DIRS)
  const cache = sumBucket(sageRoot, TEMP_CACHE_DIRS)
  return {
    totalBytes: conv.bytes + snap.bytes + cache.bytes,
    categories: [
      { id: 'conversations-and-index', label: '对话与索引', bytes: conv.bytes, fileCount: conv.fileCount, clearable: false },
      { id: 'writeback-snapshots', label: '写回快照', bytes: snap.bytes, fileCount: snap.fileCount, clearable: false },
      { id: 'temp-cache', label: '临时缓存', bytes: cache.bytes, fileCount: cache.fileCount, clearable: true },
    ],
    measuredAt: new Date().toISOString(),
  }
}

/** Delete ONLY disposable temporary cache entries under `$SAGE_ROOT`, refusing symlinks. */
export function clearSageTemporaryCache(sageRoot: string): D97StorageClearResult {
  let removedFiles = 0
  let reclaimedBytes = 0

  for (const segments of TEMP_CACHE_DIRS) {
    let dir: string
    try {
      dir = assertSafePath(join(sageRoot, ...segments), { allowedRoots: [sageRoot] })
    } catch {
      continue
    }
    if (!existsSync(dir)) continue
    let st
    try {
      st = lstatSync(dir)
    } catch {
      continue
    }
    if (st.isSymbolicLink() || !st.isDirectory()) continue
    for (const entry of readdirSync(dir)) {
      const target = join(dir, entry)
      try {
        const canonical = assertSafePath(target, { allowedRoots: [sageRoot] })
        const entryStat = lstatSync(canonical)
        if (entryStat.isSymbolicLink()) continue
        const before = entryStat.isDirectory()
          ? measureDirSafe(sageRoot, [...segments, entry])
          : { bytes: statSync(canonical).size, fileCount: 1 }
        rmSync(canonical, { recursive: true, force: true })
        removedFiles += before.fileCount
        reclaimedBytes += before.bytes
      } catch {
        continue
      }
    }
  }

  return {
    ok: true,
    removedFiles,
    reclaimedBytes,
    breakdown: inspectSageStorageBreakdown(sageRoot),
  }
}
