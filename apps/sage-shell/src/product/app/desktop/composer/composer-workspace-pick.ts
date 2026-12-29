import { useState } from 'react'

import { adoptDesktopWorkspace } from '../matter/adopt.js'
import { explainRefusal } from '../ui/reason-copy.js'

export type ComposerWorkspacePick = {
  readonly workspaceId: string
  readonly title: string
  readonly path: string
}

/** C1: the 资料→添加文件夹 flow. Any local directory can be adopted as the NEXT task's
 *  workspace — a bound session's cwd is fixed at creation, so the pick only counts
 *  pre-session (`sessionActive` mirrors the composer's hasSession). The adopted directory
 *  becomes a real registered workspace; kickoff links it as the matter's default, which is
 *  what fixes the session cwd. The chip stays until kickoff consumes it or the user removes it. */
export function useComposerWorkspacePick({ sessionActive, setNotice }: {
  readonly sessionActive: boolean
  readonly setNotice: (message: string) => void
}): {
  readonly pendingWorkspace: ComposerWorkspacePick | null
  readonly addWorkspaceFolder: () => void
  readonly selectWorkspace: (entry: ComposerWorkspacePick) => void
  readonly clearWorkspacePick: () => void
} {
  const [pendingWorkspace, setPendingWorkspace] = useState<ComposerWorkspacePick | null>(null)
  const selectWorkspace = (entry: ComposerWorkspacePick): void => {
    setPendingWorkspace({ workspaceId: entry.workspaceId, title: entry.title, path: entry.path })
  }
  const addWorkspaceFolder = (): void => {
    if (sessionActive) {
      setNotice('当前会话的工作目录在创建时确定；如需使用其他目录，请新建任务。')
      return
    }
    void adoptDesktopWorkspace().then((outcome) => {
      if (outcome.state === 'adopted') {
        setPendingWorkspace({ workspaceId: outcome.workspaceId, title: outcome.title, path: outcome.path })
        setNotice(`已选工作区目录「${outcome.title}」；开始新任务时将使用该目录。`)
      } else if (outcome.state === 'cancelled') {
        setNotice('已取消目录选择；没有接入任何工作区。')
      } else {
        setNotice(explainRefusal('接入工作区被拒绝', outcome.code, '；没有接入任何工作区。'))
      }
    })
  }
  return { pendingWorkspace, addWorkspaceFolder, selectWorkspace, clearWorkspacePick: () => setPendingWorkspace(null) }
}
