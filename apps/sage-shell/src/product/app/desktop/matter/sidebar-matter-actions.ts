import { archiveDesktopMatter, batchDesktopMatters, renameDesktopMatter, type MatterAdminActionResult } from './matter-admin-actions.js'
import { postDesktopMatterLink } from '../client/client.js'
import type { SidebarMatterAction } from '../desktop-sidebar-shell.js'

/** S2-6/S2-7 (Figma 备注帧 25): the sidebar task-row write path. Admin verbs ride
 *  `/.sage/matter-admin`; 「移动到工作区」rides `/.sage/matter/link` with the same
 *  link+set-default pair quick-start uses — the default link is what the sidebar groups
 *  by, and secondary associations are preserved rather than destroyed. A settled write
 *  triggers one projection re-read; refused/unknown results pass their code through and
 *  the unchanged projection stays the honest surface. */
export function createSidebarMatterAction(refresh: () => void): (action: SidebarMatterAction) => Promise<MatterAdminActionResult> {
  return async (action) => {
    let result: MatterAdminActionResult
    if (action.op === 'rename') {
      result = await renameDesktopMatter(action.matterRef, action.title)
    } else if (action.op === 'archive') {
      result = await archiveDesktopMatter(action.matterRef, action.ground)
    } else if (action.op === 'move') {
      result = action.workspaceRef === null
        ? await (async () => {
            if (action.fromWorkspaceRef !== null) {
              const unlinked = await postDesktopMatterLink('unlink', action.matterRef, action.fromWorkspaceRef)
              if (!unlinked.ok) return unlinked
            }
            return postDesktopMatterLink('set-default', action.matterRef, null)
          })()
        : await (async () => {
            const linked = await postDesktopMatterLink('link', action.matterRef, action.workspaceRef)
            if (!linked.ok) return linked
            return postDesktopMatterLink('set-default', action.matterRef, action.workspaceRef)
          })()
    } else {
      result = await batchDesktopMatters(action.op, [action.matterRef])
    }
    if (result.ok) refresh()
    return result
  }
}

/** S2-2 workspace-menu batch verbs (取消置顶 / 全部标为已读): same admitted route, multi-target.
 *  Targets are computed by the caller from the current projection — the store re-adjudicates
 *  every ref row by row, so a stale target degrades to its own refused row, never a false ok. */
export function createSidebarMatterBatch(refresh: () => void): (operation: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', targets: readonly string[]) => Promise<MatterAdminActionResult> {
  return async (operation, targets) => {
    const result = await batchDesktopMatters(operation, targets)
    if (result.ok) refresh()
    return result
  }
}
