/**
 * Wave D9.7 (ADR-0734): Unified main-process hooks and caller-verified `?d97=<action>`
 * dispatcher mounted on existing `/.sage/diagnostics/export` and
 * `/.sage/diagnostics/open-crash-dumps` routes (keeping static route inventory at 106/106).
 *
 * Mounts:
 * - `powerSaveKeeper` (Loop 04 long-task suspension guard)
 * - `HostWatchdog` status readout (Loop 16 backoff supervisor hook)
 * - `macosNotificationsTray` & Dock badge sync (Loop 15)
 * - `assertSafePath`-guarded file/xlsx/storage/sandbox endpoints (Loops 04/11/14/15/16/19)
 */
import { realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, normalize } from 'node:path'

import type { CallerBinding } from '../../appservice/contracts.js'
import type { SagePaths } from '../../profile/paths.js'
import { getActiveSealedCredentialStore } from '../authority/sealed-credential-store.js'
import { readXlsxWorkbookSheetsFromFile } from '../files/ooxml.js'
import {
  isBlockedExecutablePath,
  runD97NativeFileAction,
  type D97OfficeDragWebContents,
} from '../files/native-file-actions.js'
import {
  clearSageTemporaryCache,
  inspectSageStorageBreakdown,
} from '../persistence/sqlite-upgrade-snapshot.js'
import type { D97WatchdogStatus } from '../runtime/host-watchdog.js'
import { runThreeWayConnectivityProbe } from '../runtime/proxy-and-diagnostics.js'
import {
  setD97PermissionPreset,
  type D97PermApprovalPreset,
} from '../runtime/runtime-capabilities-store.js'
import { assertSafePath, PathJailError } from '../security/path-jail.js'
import { seedDeX1DemoSandbox } from '../workspace/demo-sandbox-seeder.js'
import {
  readD97UpdateLockStatus,
  requestInstallWhenIdle,
} from './auto-updater.js'
import {
  dispatchHighValueMacosNotification,
  isMacosTrayEnabled,
  setMacosTrayEnabled,
  syncMacosDockBadge,
  type D97TrayNotificationEvent,
  type D97TrayWindowLike,
} from './macos-notifications-tray.js'
import {
  createPowerSaveKeeper,
  type D97PermPowerSaveKeeper,
} from './power-save-keeper.js'

const DIAGNOSTICS_EXPORT_PATH = '/.sage/diagnostics/export'
const DIAGNOSTICS_OPEN_CRASH_DUMPS_PATH = '/.sage/diagnostics/open-crash-dumps'
const MAX_D97_BODY_BYTES = 16 * 1024

const VALID_PERMISSION_PRESETS = new Set<D97PermApprovalPreset>([
  'read-only',
  'workspace-write-approval',
  'auto-approve',
])

export interface D97MainHooksWindowLike extends D97TrayWindowLike {
  readonly webContents: {
    executeJavaScript(code: string): Promise<unknown>
    readonly startDrag?: (item: { readonly file: string; readonly icon: never }) => void
  }
}

export interface D97MainHooksOptions {
  readonly paths: SagePaths
  readonly getMainWindow?: (() => D97MainHooksWindowLike | null) | undefined
  readonly getDeepseekApiKey?: (() => string | null | undefined) | undefined
  readonly isHostActive?: (() => boolean) | undefined
  readonly getHostWatchdogStatus?: (() => D97WatchdogStatus | undefined) | undefined
  readonly getActiveRunningTasks?: (() => number) | undefined
  readonly getPendingApprovalCount?: (() => number) | undefined
  readonly onNewTask?: (() => void) | undefined
  readonly onPauseAllAutomations?: (() => void) | undefined
  readonly onResolveMissedSchedule?: ((input: {
    readonly ruleId: string
    readonly decision: 'run-once' | 'skip'
    readonly scheduledAt?: string | undefined
  }) => Promise<boolean> | boolean) | undefined
  readonly powerSaveKeeper?: D97PermPowerSaveKeeper | undefined
}

export interface D97MainMissedResolution {
  readonly ruleId: string
  readonly decision: 'run-once' | 'skip'
  readonly scheduledAt?: string | undefined
  readonly resolvedAt: string
}

export interface D97MainHooksController {
  readonly powerSaveKeeper: D97PermPowerSaveKeeper
  readonly dispatch: (
    request: Request,
    url: URL,
    callerBinding: CallerBinding | null,
  ) => Promise<Response | null>
  readonly notifyHighValue: (event: D97TrayNotificationEvent) => ReturnType<typeof dispatchHighValueMacosNotification>
  readonly syncDockBadge: (pendingInboxCount: number) => ReturnType<typeof syncMacosDockBadge>
  readonly syncRunningTasks: (activeCount: number) => void
  readonly readMissedResolutions: () => readonly D97MainMissedResolution[]
  readonly dispose: () => void
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

async function readBoundedJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text()
    if (raw.trim() === '') return {}
    if (Buffer.byteLength(raw, 'utf8') > MAX_D97_BODY_BYTES) return null
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function defaultAllowedRoots(paths: SagePaths): readonly string[] {
  const roots = new Set<string>([paths.root])
  try {
    const home = homedir()
    if (home !== '') roots.add(home)
  } catch { /* ignore */ }
  try {
    const tmp = tmpdir()
    if (tmp !== '') roots.add(tmp)
  } catch { /* ignore */ }
  return [...roots]
}

function validateSafeXlsxPath(
  rawPath: string | null,
  allowedRoots: readonly string[],
): { readonly ok: true; readonly canonical: string } | { readonly ok: false; readonly code: string } {
  if (rawPath === null || rawPath.trim() === '') return { ok: false, code: 'path-empty' }
  if (rawPath.includes('\0')) return { ok: false, code: 'path-null-byte' }
  const trimmed = rawPath.trim()
  if (trimmed.split(/[/\\]+/u).includes('..')) return { ok: false, code: 'path-traversal' }
  if (!isAbsolute(trimmed)) return { ok: false, code: 'path-not-absolute' }
  const normalized = normalize(trimmed)
  try {
    const canonical = assertSafePath(normalized, { allowedRoots, realpath: realpathSync })
    if (!canonical.toLowerCase().endsWith('.xlsx')) return { ok: false, code: 'unsupported-extension' }
    return { ok: true, canonical }
  } catch (error) {
    return { ok: false, code: error instanceof PathJailError ? error.code : 'path-jail-failed' }
  }
}

export function createWaveD97MainHooks(options: D97MainHooksOptions): D97MainHooksController {
  const powerSaveKeeper = options.powerSaveKeeper ?? createPowerSaveKeeper()
  const missedResolutions = new Map<string, D97MainMissedResolution>()
  const allowedRoots = defaultAllowedRoots(options.paths)

  const focusMainWindow = (): void => {
    const win = options.getMainWindow?.() ?? null
    if (win === null || win.isDestroyed()) return
    if (win.isMinimized?.() === true) win.restore?.()
    win.show?.()
    win.focus()
  }

  const trayActions = {
    onNewTask: () => {
      focusMainWindow()
      options.onNewTask?.()
    },
    onOpenSage: () => { focusMainWindow() },
    onPauseAllAutomations: () => { options.onPauseAllAutomations?.() },
  }

  const readTrayState = () => ({
    runningTaskCount: options.getActiveRunningTasks?.() ?? powerSaveKeeper.activeCount(),
    pendingApprovalCount: options.getPendingApprovalCount?.() ?? 0,
  })

  const dispatch = async (
    request: Request,
    url: URL,
    callerBinding: CallerBinding | null,
  ): Promise<Response | null> => {
    const action = url.searchParams.get('d97')
    if (action === null || action.trim() === '') return null
    if (url.pathname !== DIAGNOSTICS_EXPORT_PATH && url.pathname !== DIAGNOSTICS_OPEN_CRASH_DUMPS_PATH) {
      return null
    }
    if (callerBinding === null) {
      return jsonResponse({ ok: false, code: 'caller-unverified' }, 403)
    }
    const method = request.method.toUpperCase()
    const op = action.trim()

    if (url.pathname === DIAGNOSTICS_EXPORT_PATH && method === 'GET') {
      if (op === 'probe-3way') {
        const rawKey = options.getDeepseekApiKey?.() ?? getActiveSealedCredentialStore()?.getSecret('DEEPSEEK_API_KEY')
        const deepseekApiKey = typeof rawKey === 'string' && rawKey.trim() !== '' ? rawKey.trim() : undefined
        const report = await runThreeWayConnectivityProbe({
          localHostActive: options.isHostActive?.() === true,
          env: process.env,
          ...(deepseekApiKey === undefined ? {} : { deepseekApiKey }),
        })
        return jsonResponse({
          ok: true,
          ...report,
          watchdog: options.getHostWatchdogStatus?.() ?? null,
        })
      }
      if (op === 'storage-lifecycle') {
        return jsonResponse(inspectSageStorageBreakdown(options.paths.root))
      }
      if (op === 'xlsx-sheets') {
        const checked = validateSafeXlsxPath(url.searchParams.get('path'), allowedRoots)
        if (!checked.ok) return jsonResponse({ ok: false, code: checked.code }, 400)
        const parsed = readXlsxWorkbookSheetsFromFile(checked.canonical)
        if (parsed.state !== 'read') return jsonResponse({ ok: false, code: parsed.code }, 422)
        return jsonResponse({ ok: true, sheets: parsed.sheets, cellCount: parsed.cellCount })
      }
      if (op === 'update-lock-status') {
        return jsonResponse({
          ok: true,
          ...readD97UpdateLockStatus(),
          trayEnabled: isMacosTrayEnabled(),
        })
      }
      return jsonResponse({ ok: false, code: 'unknown-d97-action' }, 404)
    }

    if (url.pathname === DIAGNOSTICS_OPEN_CRASH_DUMPS_PATH && method === 'POST') {
      const body = await readBoundedJson(request)
      if (body === null) return jsonResponse({ ok: false, code: 'invalid-json-body' }, 400)

      if (op === 'permission-preset') {
        const preset = typeof body.preset === 'string' ? body.preset.trim() : ''
        if (!VALID_PERMISSION_PRESETS.has(preset as D97PermApprovalPreset)) {
          return jsonResponse({ ok: false, code: 'invalid-permission-preset' }, 400)
        }
        const saved = await setD97PermissionPreset(options.paths, preset as D97PermApprovalPreset)
        return jsonResponse(saved, saved.ok ? 200 : 400)
      }
      if (op === 'seed-demo-sandbox') {
        const seeded = seedDeX1DemoSandbox()
        return jsonResponse(seeded)
      }
      if (op === 'native-file-action') {
        const candidatePath = typeof body.path === 'string' ? body.path : (typeof body.filePath === 'string' ? body.filePath : '')
        if (isBlockedExecutablePath(candidatePath)) {
          return jsonResponse({ ok: false, code: 'blocked-executable-extension', error: '拒绝操作可执行或安装类文件' }, 400)
        }
        const wc = options.getMainWindow?.()?.webContents
        const dragTarget: D97OfficeDragWebContents | null = wc !== undefined && typeof wc.startDrag === 'function'
          ? (wc as unknown as D97OfficeDragWebContents)
          : null
        const result = await runD97NativeFileAction(
          {
            op: typeof body.op === 'string' ? body.op : undefined,
            action: typeof body.action === 'string' ? body.action : undefined,
            path: typeof body.path === 'string' ? body.path : undefined,
            filePath: typeof body.filePath === 'string' ? body.filePath : undefined,
            allowedRoots,
          },
          dragTarget,
          { allowedRoots },
        )
        return jsonResponse(result, result.ok ? 200 : 400)
      }
      if (op === 'tray-and-missed-schedule') {
        const subOp = typeof body.op === 'string' ? body.op.trim() : ''
        if (subOp === 'set-tray') {
          const enabled = body.enabled === true
          const trayState = setMacosTrayEnabled(enabled, readTrayState(), trayActions)
          return jsonResponse({ ok: true, enabled: trayState.enabled, mounted: trayState.mounted })
        }
        if (subOp === 'resolve-missed') {
          const ruleId = typeof body.ruleId === 'string' ? body.ruleId.trim() : ''
          const decision = body.decision === 'run-once' || body.decision === 'skip' ? body.decision : null
          if (ruleId === '' || decision === null) {
            return jsonResponse({ ok: false, code: 'invalid-missed-resolution' }, 400)
          }
          const scheduledAt = typeof body.scheduledAt === 'string' ? body.scheduledAt : undefined
          if (options.onResolveMissedSchedule !== undefined) {
            await options.onResolveMissedSchedule({ ruleId, decision, scheduledAt })
          }
          const record: D97MainMissedResolution = {
            ruleId,
            decision,
            ...(scheduledAt === undefined ? {} : { scheduledAt }),
            resolvedAt: new Date().toISOString(),
          }
          missedResolutions.set(ruleId, record)
          return jsonResponse({ ok: true, resolved: record })
        }
        return jsonResponse({ ok: false, code: 'unsupported-tray-or-missed-op' }, 400)
      }
      if (op === 'clear-temp-cache') {
        return jsonResponse(clearSageTemporaryCache(options.paths.root))
      }
      if (op === 'update-lock-status') {
        const activeCount = options.getActiveRunningTasks?.() ?? powerSaveKeeper.activeCount()
        const status = body.requestInstall === true
          ? requestInstallWhenIdle(activeCount)
          : readD97UpdateLockStatus()
        return jsonResponse({ ok: true, ...status })
      }
      return jsonResponse({ ok: false, code: 'unknown-d97-action' }, 404)
    }

    return jsonResponse({ ok: false, code: 'method-not-allowed' }, 405)
  }

  return {
    powerSaveKeeper,
    dispatch,
    notifyHighValue: (event) => dispatchHighValueMacosNotification(event, { getMainWindow: options.getMainWindow }),
    syncDockBadge: (count) => syncMacosDockBadge(count),
    syncRunningTasks: (activeCount) => { powerSaveKeeper.syncRunningCount(activeCount) },
    readMissedResolutions: () => [...missedResolutions.values()],
    dispose: () => {
      powerSaveKeeper.dispose()
      if (isMacosTrayEnabled()) {
        setMacosTrayEnabled(false, readTrayState(), trayActions)
      }
    },
  }
}
