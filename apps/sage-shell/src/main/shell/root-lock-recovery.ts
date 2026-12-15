/** Startup root-lock refusal surface: fail-closed with truthful status and explicit recovery.
 *
 *  Stale or malformed lock records are NEVER auto-deleted (BR-59 / O21). The dialog names the
 *  lock file and lets the operator either reveal the data root or restart on a separate empty
 *  data root via `--sage-root`, leaving the original root untouched.
 */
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

function refusalCopy(refusal: StartupLockRefusal): {
  readonly message: string
  readonly detail: string
  readonly buttons: readonly string[]
} {
  const pid = refusal.holder?.pid
  const acquiredAt = refusal.holder?.acquiredAt ?? '未知'
  if (refusal.code === 'holder-alive' && pid !== undefined) {
    return {
      message: `检测到另一个 Sage 进程正在使用此数据目录（pid ${String(pid)}）`,
      detail: [
        `锁文件：${refusal.lockPath}`,
        `持有进程：pid ${String(pid)}`,
        `获取时间：${acquiredAt}`,
        '',
        '同一数据目录同一时间只能运行一个 Sage 实例。',
        '请先退出正在运行的 Sage 后重试，或重启 Mac 后再打开。',
      ].join('\n'),
      buttons: ['打开数据目录', '退出'],
    }
  }
  if (refusal.code === 'holder-stale' && pid !== undefined) {
    return {
      message: `检测到上次异常退出残留的数据目录锁（pid ${String(pid)}）`,
      detail: [
        `锁文件：${refusal.lockPath}`,
        `持有进程：pid ${String(pid)}（进程已不存在）`,
        `获取时间：${acquiredAt}`,
        '',
        '为防止两个 Sage 同时写入本地数据，Sage 不会自动删除残留锁。',
        '请确认没有其他 Sage 进程正在运行：',
        '• 点击「打开数据目录」，将 root-lock.json 移走后重新打开 Sage；',
        '• 或点击「选择独立新空目录启动」，改用全新空数据目录启动（原目录保持零改动）。',
      ].join('\n'),
      buttons: ['打开数据目录', '选择独立新空目录启动', '退出'],
    }
  }
  return {
    message: '检测到不可读的数据目录锁残留记录',
    detail: [
      `锁文件：${refusal.lockPath}`,
      '',
      'Sage 不会自动删除残留锁记录。',
      '• 点击「打开数据目录」检查并移走 root-lock.json 后重新打开 Sage；',
      '• 或点击「选择独立新空目录启动」，改用全新空数据目录启动（原目录保持零改动）。',
    ].join('\n'),
    buttons: ['打开数据目录', '选择独立新空目录启动', '退出'],
  }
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
  try {
    await input.showMessageBox({
      type: 'warning',
      title: '所选目录不可用作全新数据目录',
      message: '请选择一个为空且不与当前数据目录重叠的文件夹。',
      detail: `所选路径：${targetRoot}\n说明：请另选空目录后重试。`,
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
      if (response === 0) {
        try {
          input.revealDataRoot()
        } catch {
          // Best-effort reveal.
        }
        break
      }
      if (copy.buttons.length === 3 && response === 1) {
        const relaunched = await pickAndRelaunchCleanRoot(input)
        if (relaunched !== null) return relaunched
        continue
      }
      break
    }
  } catch {
    // A platform without a display still exits below.
  }
  input.exit(2)
  return { state: 'exited', exitCode: 2 }
}
