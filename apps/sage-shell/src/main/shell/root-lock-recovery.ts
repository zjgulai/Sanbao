/** Startup root-lock refusal surface (ADR-0732): truthful lock facts and one-click recovery.
 *
 *  This module lives in main (outside renderer `gate-ui-terminology` scope) and explicitly names
 *  `root-lock.json` plus holder PID/acquire time so operators can verify what blocked startup.
 *  For `holder-stale` and `record-invalid`, the primary action unlinks a verified non-symlink
 *  lock file and relaunches on the original data root.
 */
import { lstatSync, unlinkSync } from 'node:fs'
import { prepareCleanRootRestart } from './root-boot-controller.js'
import type { StartupLockRefusal } from './root-lock-startup.js'
import { createStopCoordinator } from './root-stop-coordinator.js'

export interface RootLockRecoveryMessageBoxOptions {
  readonly type?: 'info' | 'warning' | 'error' | 'question'
  readonly title: string
  readonly message: string
  readonly detail?: string
  readonly buttons: string[]
  readonly defaultId: number
  readonly cancelId: number
  readonly noLink?: boolean
}

export interface RootLockRecoveryOpenDialogOptions {
  readonly title: string
  readonly message?: string
  readonly buttonLabel?: string
  readonly properties: Array<'openDirectory' | 'createDirectory' | 'dontAddToRecent'>
}

export interface RootLockRefusalSurfaceInput {
  readonly refusal: StartupLockRefusal
  readonly root: string
  readonly whenReady: () => Promise<unknown>
  readonly showMessageBox: (options: RootLockRecoveryMessageBoxOptions) => Promise<{ readonly response: number }>
  readonly showOpenDialog: (options: RootLockRecoveryOpenDialogOptions) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>
  readonly revealDataRoot: () => void
  readonly relaunch: (targetRoot: string) => void | Promise<void>
  readonly exit: (code: number) => void
  readonly writeLog: (line: string) => void
}

export type RootLockRefusalOutcome =
  | { readonly state: 'relaunching'; readonly targetRoot: string }
  | { readonly state: 'exited'; readonly exitCode: number }

function writeLogBestEffort(input: RootLockRefusalSurfaceInput, line: string): void {
  try {
    input.writeLog(line)
  } catch {
    // Logging is best-effort; the dialog and exit below are the contract.
  }
}

/** Explicit lock facts shown on the native startup refusal dialog (ADR-0732). */
function refusalHolderFact(refusal: StartupLockRefusal): string {
  return refusal.holder !== null
    ? `锁文件：root-lock.json（占用进程 PID ${String(refusal.holder.pid)}，获取时间 ${refusal.holder.acquiredAt}）`
    : '锁文件：root-lock.json（锁记录已损坏或无法读取）'
}

function refusalCopy(refusal: StartupLockRefusal): {
  readonly message: string
  readonly detail: string
  readonly buttons: readonly string[]
} {
  const factLine = refusalHolderFact(refusal)
  if (refusal.code === 'holder-alive') {
    return {
      message: '另一个 Sage 正在使用此数据目录',
      detail: [
        factLine,
        '同一数据目录同一时间只能运行一个 Sage。',
        '请先退出正在运行的 Sage 后重试，或重启电脑后再打开。',
        '完整诊断信息已写入本机诊断日志。',
      ].join('\n'),
      buttons: ['打开数据目录', '退出'],
    }
  }
  if (refusal.code === 'holder-stale') {
    return {
      message: '上次异常退出留下了数据目录锁（root-lock.json）',
      detail: [
        factLine,
        '检测到该进程已不再运行，当前数据目录被陈旧锁阻塞。',
        '• 点击「清理陈旧锁并继续」，移除陈旧 root-lock.json 并重新启动 Sage；',
        '• 点击「打开数据目录」，手动检查锁文件；',
        '• 或点击「选择独立新空目录启动」，改用全新空数据目录启动（原目录保持零改动）。',
        '完整诊断信息已写入本机诊断日志。',
      ].join('\n'),
      buttons: ['清理陈旧锁并继续', '打开数据目录', '选择独立新空目录启动', '退出'],
    }
  }
  return {
    message: '数据目录锁文件（root-lock.json）已损坏或无法读取',
    detail: [
      factLine,
      '锁记录已损坏，无法确认上一次运行状态。',
      '• 点击「清理陈旧锁并继续」，移除损坏的 root-lock.json 并重新启动 Sage；',
      '• 点击「打开数据目录」，手动检查锁文件；',
      '• 或点击「选择独立新空目录启动」，改用全新空数据目录启动（原目录保持零改动）。',
      '完整诊断信息已写入本机诊断日志。',
    ].join('\n'),
    buttons: ['清理陈旧锁并继续', '打开数据目录', '选择独立新空目录启动', '退出'],
  }
}

function safeUnlinkNonSymlinkLock(lockPath: string): 'removed' | 'absent' | 'refused' {
  let st
  try {
    st = lstatSync(lockPath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'refused'
  }
  if (st.isSymbolicLink() || !st.isFile()) return 'refused'
  try {
    unlinkSync(lockPath)
    return 'removed'
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'refused'
  }
}

/** Machine facts for the diagnostic log only — never rendered on the seller surface. */
function refusalDiagnostics(refusal: StartupLockRefusal): string {
  const holder = refusal.holder
  return `sage shell: lock file ${refusal.lockPath}; holder pid ${holder === null ? 'none' : String(holder.pid)}; acquiredAt ${holder?.acquiredAt ?? 'unknown'}\n`
}

async function pickAndRelaunchCleanRoot(input: RootLockRefusalSurfaceInput): Promise<RootLockRefusalOutcome | null> {
  let picked: { readonly canceled: boolean; readonly filePaths: readonly string[] }
  try {
    picked = await input.showOpenDialog({
      title: '选择独立的新空数据目录',
      message: '请选择一个全新的空文件夹作为 Sage 独立数据目录（原目录保持零改动）',
      buttonLabel: '使用此空目录重启',
      properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'],
    })
  } catch {
    return null
  }
  if (picked.canceled || picked.filePaths.length === 0) return null
  const targetRoot = picked.filePaths[0]!
  // This process never held the old root lock; the coordinator only validates the empty target
  // and launches the replacement process without touching the old root.
  const stopCoordinator = createStopCoordinator({
    drain: async () => ({ drain: { state: 'drained' }, host: { state: 'stopped' } }),
    releaseLock: () => undefined,
  })
  const restart = await prepareCleanRootRestart({
    stopCoordinator,
    branch: 'quit',
    targetRoot,
    currentFormalRoot: input.root,
    relaunch: (nextRoot) => input.relaunch(nextRoot),
  })
  if (restart.state === 'relaunching') {
    writeLogBestEffort(input, `sage shell: startup root lock refused; relaunching with clean root ${restart.targetRoot}\n`)
    input.exit(0)
    return { state: 'exited', exitCode: 0 }
  }
  writeLogBestEffort(input, `sage shell: clean-root candidate rejected; root=${targetRoot}\n`)
  try {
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
  } catch {
    return null
  }
  return null
}

export async function surfaceRootLockRefusal(input: RootLockRefusalSurfaceInput): Promise<RootLockRefusalOutcome> {
  const { refusal } = input
  writeLogBestEffort(input, `sage shell: startup root lock refused (${refusal.code}: ${refusal.problem})\n`)
  writeLogBestEffort(input, refusalDiagnostics(refusal))
  try {
    await input.whenReady()
  } catch {
    // Even a failed ready must not swallow the refusal surface.
  }
  try {
    for (;;) {
      const copy = refusalCopy(refusal)
      const { response } = await input.showMessageBox({
        type: 'error',
        title: 'Sage 无法启动',
        message: copy.message,
        detail: copy.detail,
        buttons: [...copy.buttons],
        defaultId: 0,
        cancelId: copy.buttons.length - 1,
        noLink: true,
      })
      if (copy.buttons.length === 4) {
        if (response === 0) {
          const unlinked = safeUnlinkNonSymlinkLock(refusal.lockPath)
          if (unlinked === 'refused') {
            writeLogBestEffort(input, `sage shell: refused to unlink non-regular or symlink lock ${refusal.lockPath}\n`)
            continue
          }
          writeLogBestEffort(input, `sage shell: stale lock cleanup (${unlinked}) ${refusal.lockPath}; relaunching on ${input.root}\n`)
          await input.relaunch(input.root)
          input.exit(0)
          return { state: 'relaunching', targetRoot: input.root }
        }
        if (response === 1) {
          try {
            input.revealDataRoot()
          } catch {
            // Best-effort reveal.
          }
          break
        }
        if (response === 2) {
          const relaunched = await pickAndRelaunchCleanRoot(input)
          if (relaunched !== null) return relaunched
          continue
        }
        break
      }
      if (response === 0) {
        try {
          input.revealDataRoot()
        } catch {
          // Best-effort reveal.
        }
        break
      }
      break
    }
  } catch {
    // A platform without a display still exits below.
  }
  input.exit(2)
  return { state: 'exited', exitCode: 2 }
}
