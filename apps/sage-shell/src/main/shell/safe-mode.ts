/**
 * S04: Non-destructive Safe Mode & consecutive boot-failure tracker.
 *
 * When a user-installed plugin (`plugin-installs.json`) or a hand-edited / incompatible
 * `cordis.local.patch.yml` causes the Host child or profile reconciliation to fail twice in a row,
 * Sage offers a one-click Safe Mode fallback that:
 * 1. Backs up `cordis.local.patch.yml` and `plugin-installs.json` into timestamped `.safe-mode-*.bak`
 *    siblings (leaving `cordis.local.patch.yml` ABSENT — per ADR-0518 D4, absence rather than `[]`
 *    is what matches the shipped compatibility matrix digest!).
 * 2. When the active generation is a `remint-*` or plugin-installed generation and its
 *    `remint-context.json` names a valid `baseGeneration` still present under `generationsDir`,
 *    rewrites `profile-current.json` back to that `baseGeneration`.
 * 3. Never deletes or touches user business stores (`matters`, `memory`, `knowledge`, `sessions`,
 *    `preferences`, `credentials`).
 *
 * Boot health is tracked in `<logsDir>/boot-health.json` (0600) so it lives inside the already
 * owned `electron/logs` directory and never adds a foreign entry to `paths.root`.
 */

import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

import { writeActivePointer } from '../../profile/materialize.js'
import {
  LOCAL_PATCH_FILE,
  PLUGIN_INSTALLS_FILE,
  PROFILE_MANIFEST_FILE,
  generationProfileDir,
  isProfileGenerationName,
  type SagePaths,
} from '../../profile/paths.js'
import { readRemintContext } from '../../profile/remint-context.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

export const SAFE_MODE_FAILURE_THRESHOLD = 2
export const BOOT_HEALTH_SCHEMA = 'sage.boot-health.v1'

export interface BootHealthRecord {
  readonly schemaVersion: typeof BOOT_HEALTH_SCHEMA
  readonly consecutiveFailures: number
  readonly lastAttemptAt: string | null
  readonly lastHealthyAt: string | null
  readonly lastSafeModeAt: string | null
}

const DEFAULT_BOOT_HEALTH: BootHealthRecord = {
  schemaVersion: BOOT_HEALTH_SCHEMA,
  consecutiveFailures: 0,
  lastAttemptAt: null,
  lastHealthyAt: null,
  lastSafeModeAt: null,
}

export function bootHealthPath(paths: Pick<SagePaths, 'logsDir'>): string {
  return join(paths.logsDir, 'boot-health.json')
}

export function readBootHealth(paths: Pick<SagePaths, 'logsDir'>): BootHealthRecord {
  const file = bootHealthPath(paths)
  if (!existsSync(file)) return DEFAULT_BOOT_HEALTH
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_BOOT_HEALTH
    const record = parsed as Record<string, unknown>
    if (record.schemaVersion !== BOOT_HEALTH_SCHEMA) return DEFAULT_BOOT_HEALTH
    const count = typeof record.consecutiveFailures === 'number' && Number.isSafeInteger(record.consecutiveFailures) && record.consecutiveFailures >= 0
      ? record.consecutiveFailures
      : 0
    return {
      schemaVersion: BOOT_HEALTH_SCHEMA,
      consecutiveFailures: count,
      lastAttemptAt: typeof record.lastAttemptAt === 'string' ? record.lastAttemptAt : null,
      lastHealthyAt: typeof record.lastHealthyAt === 'string' ? record.lastHealthyAt : null,
      lastSafeModeAt: typeof record.lastSafeModeAt === 'string' ? record.lastSafeModeAt : null,
    }
  } catch {
    return DEFAULT_BOOT_HEALTH
  }
}

function writeBootHealth(paths: Pick<SagePaths, 'logsDir'>, next: BootHealthRecord): void {
  writeAtomicJson0600(bootHealthPath(paths), next)
}

/** Increment consecutive boot failures when a startup attempt starts; cleared by `recordBootHealthy`. */
export function recordBootAttempt(paths: Pick<SagePaths, 'logsDir'>, now = new Date().toISOString()): BootHealthRecord {
  const prev = readBootHealth(paths)
  const next: BootHealthRecord = {
    ...prev,
    consecutiveFailures: prev.consecutiveFailures + 1,
    lastAttemptAt: now,
  }
  writeBootHealth(paths, next)
  return next
}

/** Mark the current boot healthy once Host reaches `ready` and the main window finishes loading. */
export function recordBootHealthy(paths: Pick<SagePaths, 'logsDir'>, now = new Date().toISOString()): BootHealthRecord {
  const prev = readBootHealth(paths)
  const next: BootHealthRecord = {
    ...prev,
    consecutiveFailures: 0,
    lastHealthyAt: now,
  }
  writeBootHealth(paths, next)
  return next
}

/** True when Safe Mode can isolate user patch/plugin state or roll back a reminted generation. */
export function canOfferSafeMode(paths: SagePaths): boolean {
  const health = readBootHealth(paths)
  if (health.consecutiveFailures < SAFE_MODE_FAILURE_THRESHOLD) return false
  if (existsSync(join(paths.root, LOCAL_PATCH_FILE))) return true
  if (existsSync(join(paths.root, PLUGIN_INSTALLS_FILE))) return true
  return resolveRollbackBaseGeneration(paths) !== null
}

function readPointerSync(paths: SagePaths): { readonly generation: string; readonly manifestSha256: string; readonly activatedAt: string } | null {
  try {
    const st = lstatSync(paths.activeProfileFile)
    if (st.isSymbolicLink() || !st.isFile()) return null
    const parsed: unknown = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const rec = parsed as Record<string, unknown>
    if (rec.schemaVersion !== 1 || typeof rec.generation !== 'string' || !isProfileGenerationName(rec.generation)) return null
    if (typeof rec.manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(rec.manifestSha256)) return null
    if (typeof rec.activatedAt !== 'string' || Number.isNaN(Date.parse(rec.activatedAt))) return null
    return { generation: rec.generation, manifestSha256: rec.manifestSha256, activatedAt: rec.activatedAt }
  } catch {
    return null
  }
}

function resolveRollbackBaseGeneration(paths: SagePaths): { readonly generation: string; readonly manifestSha256: string } | null {
  try {
    const pointer = readPointerSync(paths)
    if (pointer === null) return null
    const activeDir = generationProfileDir(paths, pointer.generation)
    const ctx = readRemintContext({
      paths,
      profile: {
        generation: pointer.generation,
        profileDir: activeDir,
        manifestSha256: pointer.manifestSha256,
        activatedAt: pointer.activatedAt,
      },
    })
    if (ctx.state !== 'read' || ctx.context.baseGeneration === pointer.generation) return null
    const baseDir = generationProfileDir(paths, ctx.context.baseGeneration)
    const manifestFile = join(baseDir, PROFILE_MANIFEST_FILE)
    if (!existsSync(manifestFile)) return null
    const manifestBytes = readFileSync(manifestFile)
    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex')
    return { generation: ctx.context.baseGeneration, manifestSha256 }
  } catch {
    return null
  }
}

export interface SafeModeFallbackResult {
  readonly backedUpFiles: readonly string[]
  readonly restoredGeneration: string | null
}

/**
 * Non-destructively quarantine local patch / plugin-install files into `.safe-mode-<stamp>.bak`
 * and re-point `profile-current.json` to the clean base generation when available.
 */
export async function activateSafeModeFallback(
  paths: SagePaths,
  now = new Date(),
): Promise<SafeModeFallbackResult> {
  const stamp = now.toISOString().replace(/[:.]/gu, '-')
  const backedUpFiles: string[] = []
  for (const name of [LOCAL_PATCH_FILE, PLUGIN_INSTALLS_FILE]) {
    const target = join(paths.root, name)
    if (!existsSync(target)) continue
    const backup = join(paths.root, `${name}.safe-mode-${stamp}.bak`)
    try {
      renameSync(target, backup)
      backedUpFiles.push(`${name}.safe-mode-${stamp}.bak`)
    } catch {
      // Best-effort per file; continue to generation rollback.
    }
  }

  let restoredGeneration: string | null = null
  const base = resolveRollbackBaseGeneration(paths)
  if (base !== null) {
    try {
      await writeActivePointer(paths, {
        generation: base.generation,
        manifestSha256: base.manifestSha256,
        activatedAt: now.toISOString(),
      })
      restoredGeneration = base.generation
    } catch {
      restoredGeneration = null
    }
  }

  const prev = readBootHealth(paths)
  writeBootHealth(paths, {
    ...prev,
    consecutiveFailures: 0,
    lastSafeModeAt: now.toISOString(),
  })

  return { backedUpFiles, restoredGeneration }
}
