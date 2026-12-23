/**
 * BR-76 + BR-78: pre-Host startup root gate.
 *
 * Enforces `enforcePackagedSeal: true` on packaged builds while holding `root-lock.json`, before
 * profile install/remint, Host startup, or business dispatchers run:
 * - Pristine new roots bind an OS-sealed local device owner (`root-owner.json`, 0600) automatically.
 * - Existing valid roots verify round-trip OS unseal (`O04` / `O15`).
 * - Pre-existing non-empty unbound roots NEVER auto-claim (`O07`); they enter an explicit operator
 *   maintenance confirmation flow offering:
 *   (0) verify & bind current legacy root with a 0600 metadata backup receipt (`O08`),
 *   (1) choose an isolated empty directory and relaunch (`O19`), or
 *   (2) cancel and exit leaving zero bytes modified (`O08`).
 * - Invalid, mixed, unsealable, or mapping-deletion-locked roots fail closed (`exit(2)`).
 */
import { randomUUID } from 'node:crypto'

import type { SagePaths } from '../../profile/paths.js'
import {
  evaluateStartupRootActivation,
  prepareCleanRootRestart,
  type OwnerCipherPort,
} from './root-boot-controller.js'
import {
  executeLegacyRootMigration,
  inspectLegacyRootForMigration,
  recordLegacyRootBackupReceipt,
  type LegacyRootInspectionSummary,
} from './root-migration.js'
import type { OwnerBootDecision } from './root-owner-bootstrap.js'
import { createStopCoordinator } from './root-stop-coordinator.js'

export const SAGE_ROOT_ARG_PREFIX = '--sage-root='

export function resolveRequestedSageRoot(
  argv: readonly string[],
  envRoot: string | undefined,
): string | undefined {
  let cliRoot: string | undefined
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith(SAGE_ROOT_ARG_PREFIX)) {
      const candidate = arg.slice(SAGE_ROOT_ARG_PREFIX.length).trim()
      if (candidate !== '') cliRoot = candidate
    }
  }
  if (cliRoot !== undefined) return cliRoot
  return typeof envRoot === 'string' && envRoot.trim() !== '' ? envRoot : undefined
}

export function buildCleanRootRelaunchArgs(
  argv: readonly string[],
  targetRoot: string,
): string[] {
  const filtered = argv.filter((arg) => !(typeof arg === 'string' && arg.startsWith(SAGE_ROOT_ARG_PREFIX)))
  return [...filtered, `${SAGE_ROOT_ARG_PREFIX}${targetRoot}`]
}

export interface StartupGateMessageBoxOptions {
  readonly type?: 'info' | 'warning' | 'error' | 'question'
  readonly title: string
  readonly message: string
  readonly detail?: string
  readonly buttons: string[]
  readonly defaultId: number
  readonly cancelId: number
  readonly noLink?: boolean
}

export interface StartupGateOpenDialogOptions {
  readonly title: string
  readonly message?: string
  readonly buttonLabel?: string
  readonly properties: Array<'openDirectory' | 'createDirectory' | 'dontAddToRecent'>
}

export interface StartupRootGateInput {
  readonly paths: SagePaths
  readonly trialMode: boolean
  readonly isPackaged: boolean
  readonly activeLockPid?: number
  readonly cipher: OwnerCipherPort
  readonly whenReady: () => Promise<unknown>
  readonly showMessageBox: (options: StartupGateMessageBoxOptions) => Promise<{ readonly response: number }>
  readonly showOpenDialog: (options: StartupGateOpenDialogOptions) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>
  readonly revealDataRoot: () => void
  readonly releaseLock: () => void
  readonly relaunch: (targetRoot: string) => void | Promise<void>
  readonly exit: (code: number) => void
  readonly writeLog: (line: string) => void
  readonly newOwnerIdentity?: () => string
}

export type StartupRootGateOutcome =
  | {
    readonly state: 'proceed'
    readonly canonicalRoot: string
    readonly ownerDecision: OwnerBootDecision
    readonly migrated: boolean
  }
  | {
    readonly state: 'exited'
    readonly exitCode: number
    readonly reason: string
  }

function formatLegacyMigrationDetail(): string {
  const lines = [
    '检测到 Sage 之前留下的数据目录，但尚未登记本机归属。',
    '',
    '安全承诺：确认后只在本机登记此目录的归属，原有数据零改动。',
    '',
    '• 选择「确认归属并绑定此目录」：先备份一份目录清单，再登记本机归属，不改动原业务文件。',
    '• 选择「选择独立新空目录启动」：释放当前目录占用并改用全新空目录启动，原目录保持零改动。',
    '• 选择「取消并退出」：不做任何写入并安全退出。',
    '完整诊断信息已写入本机诊断日志。',
  ]
  return lines.join('\n')
}

/** Machine facts for the diagnostic log only — never rendered on the seller surface. */
function formatLegacyMigrationLog(summary: LegacyRootInspectionSummary): string {
  return `sage shell: legacy root migration confirmation required; root=${summary.canonicalRoot}; generation=${summary.activeProfileGeneration ?? 'unknown'}; entries=${String(summary.topLevelEntries.length)}; files=${String(summary.regularFileCount)}; dirs=${String(summary.directoryCount)}\n`
}

function describeRefusalMessage(code: string): { message: string; detail: string } {
  switch (code) {
    case 'root-owner-invalid':
      return {
        // The machine code stays in `data-reason` and the log; the headline states the fact the
        // user must act on. Stitch 01b: 无法验证此数据目录归属.
        message: '无法验证此数据目录归属',
        detail: '系统无法确认此数据目录的所属关系。为保护您的历史会话与数据安全，Sage 已中止自动加载。完整诊断信息已写入本机诊断日志，未改动任何既有文件。',
      }
    case 'root-mixed-state':
      return {
        message: '数据目录状态不一致',
        detail: '当前数据目录的状态无法被识别。为保护您的数据安全，Sage 拒绝在此目录启动。完整诊断信息已写入本机诊断日志，未改动任何既有文件。',
      }
    case 'owner-seal-unavailable':
      return {
        message: '本机安全保护暂不可用',
        detail: '请确认当前系统安全功能可用后重试，或选择新的空数据目录启动。完整诊断信息已写入本机诊断日志，未改动任何既有文件。',
      }
    default:
      return {
        message: '数据目录启动条件受限',
        detail: 'Sage 未自动改写或认领此目录。完整诊断信息已写入本机诊断日志，未改动任何既有文件。',
      }
  }
}

async function pickAndRelaunchCleanRoot(
  input: StartupRootGateInput,
  currentFormalRoot: string,
): Promise<StartupRootGateOutcome | null> {
  const picked = await input.showOpenDialog({
    title: '选择独立的新空数据目录',
    message: '请选择一个全新的空文件夹作为 Sage 独立数据目录（原目录将保持零改动）',
    buttonLabel: '使用此空目录重启',
    properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
  })
  if (picked.canceled || picked.filePaths.length === 0) {
    return null
  }
  const targetRoot = picked.filePaths[0]!
  const bootStopCoordinator = createStopCoordinator({
    drain: async () => ({ drain: { state: 'drained' }, host: { state: 'stopped' } }),
    releaseLock: input.releaseLock,
  })
  const restart = await prepareCleanRootRestart({
    stopCoordinator: bootStopCoordinator,
    branch: 'quit',
    targetRoot,
    currentFormalRoot,
    relaunch: input.relaunch,
  })
  if (restart.state === 'relaunching') {
    input.exit(0)
    return { state: 'exited', exitCode: 0, reason: 'clean-root-relaunch' }
  }
  try {
    input.writeLog(`sage shell: clean-root candidate rejected; root=${targetRoot}\n`)
  } catch { /* best-effort */ }
  await input.showMessageBox({
    type: 'warning',
    title: '所选目录不可用作全新数据目录',
    message: '请选择一个为空且不与当前数据目录重叠的文件夹。',
    detail: '说明：请另选一个空文件夹后重试。',
    buttons: ['重新选择'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  })
  return null
}

async function refuseAndExit(
  input: StartupRootGateInput,
  code: string,
  reason: string,
): Promise<StartupRootGateOutcome> {
  try {
    input.writeLog(`sage shell: startup root refused (${code}: ${reason}); root=${input.paths.root}\n`)
  } catch { /* best-effort */ }
  try {
    await input.whenReady()
    const copy = describeRefusalMessage(code)
    for (;;) {
      const { response } = await input.showMessageBox({
        type: 'error',
        title: 'Sage 无法启动',
        message: copy.message,
        detail: copy.detail,
        buttons: ['打开数据目录', '退出', '切换数据目录'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
      if (response === 2) {
        const relaunched = await pickAndRelaunchCleanRoot(input, input.paths.root)
        if (relaunched !== null) return relaunched
        continue
      }
      if (response === 0) input.revealDataRoot()
      break
    }
  } catch { /* headless fallback still exits below */ }
  input.releaseLock()
  input.exit(2)
  return { state: 'exited', exitCode: 2, reason: code }
}

export async function runStartupRootGate(input: StartupRootGateInput): Promise<StartupRootGateOutcome> {
  if (input.isPackaged) {
    await input.whenReady()
  }
  const activeLockPid = input.activeLockPid ?? process.pid
  const evaluate = () => evaluateStartupRootActivation({
    paths: input.paths,
    trialMode: input.trialMode,
    isPackaged: input.isPackaged,
    enforcePackagedSeal: true,
    activeLockPid,
    isCipherAvailable: input.cipher.isAvailable,
    sealIdentity: input.cipher.sealIdentity,
    unsealIdentity: input.cipher.unsealIdentity,
  })

  const initial = evaluate()
  if (initial.state === 'ready') {
    return {
      state: 'proceed',
      canonicalRoot: initial.canonicalRoot,
      ownerDecision: initial.ownerDecision,
      migrated: false,
    }
  }

  if (
    !input.trialMode
    && initial.code === 'root-migration-required'
    && initial.reason === 'legacy-unbound-root'
  ) {
    if (!input.cipher.isAvailable()) {
      return refuseAndExit(input, 'owner-seal-unavailable', 'owner-seal-unavailable')
    }
    const inspected = inspectLegacyRootForMigration(input.paths.root)
    if (inspected.state !== 'inspected') {
      return refuseAndExit(input, 'root-migration-required', inspected.reason)
    }

    await input.whenReady()
    try {
      input.writeLog(formatLegacyMigrationLog(inspected.summary))
    } catch { /* best-effort */ }
    for (;;) {
      const { response } = await input.showMessageBox({
        type: 'warning',
        title: 'Sage 数据目录归属维护确认',
        message: '检测到未绑定归属记录的既有 Sage 数据目录',
        detail: formatLegacyMigrationDetail(),
        buttons: ['确认归属并绑定此目录', '选择独立新空目录启动', '取消并退出'],
        defaultId: 2,
        cancelId: 2,
        noLink: true,
      })

      if (response === 0) {
        const identity = (input.newOwnerIdentity ?? (() => `device:${randomUUID()}`))()
        const backup = recordLegacyRootBackupReceipt({
          summary: inspected.summary,
          mode: 'formal',
        })
        if (backup.state !== 'recorded') {
          return refuseAndExit(input, 'root-migration-required', backup.code)
        }
        const migrated = executeLegacyRootMigration({
          canonicalRoot: inspected.summary.canonicalRoot,
          lockHeld: true,
          operatorApproved: true,
          checks: {
            pathVerified: inspected.summary.canonicalRoot !== '',
            modeConfirmed: true,
            backupRecorded: true,
            ownerIdentityVerified: input.cipher.isAvailable(),
          },
          mode: 'formal',
          identity,
          sealIdentity: input.cipher.sealIdentity,
        })
        if (migrated.state !== 'migrated') {
          return refuseAndExit(input, migrated.code, migrated.code)
        }
        const verified = evaluate()
        if (verified.state !== 'ready') {
          return refuseAndExit(input, verified.code, verified.reason)
        }
        return {
          state: 'proceed',
          canonicalRoot: verified.canonicalRoot,
          ownerDecision: verified.ownerDecision,
          migrated: true,
        }
      }

      if (response === 1) {
        const relaunched = await pickAndRelaunchCleanRoot(input, inspected.summary.canonicalRoot)
        if (relaunched !== null) return relaunched
        continue
      }

      try {
        input.writeLog('sage shell: legacy root migration cancelled by operator\n')
      } catch { /* best-effort */ }
      input.releaseLock()
      input.exit(2)
      return { state: 'exited', exitCode: 2, reason: 'migration-cancelled' }
    }
  }

  return refuseAndExit(input, initial.code, initial.reason)
}
