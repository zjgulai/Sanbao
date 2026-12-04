import type { ReactNode } from 'react'
import { CollaborationPage } from '../knowledge/collaboration-page.js'
import type { DesktopReadState } from './session-controller.js'
import type { Page } from '../desktop-home-content.js'
import { AllTasksPage } from './all-tasks-page.js'

/** W3 + SUI-08 (ADR-0508 / ADR-0589): the 全部任务 workbench's wiring, extracted from page.tsx for
 *  the <800 census. Hosts both `事项` and the absorbed `协作` (`项目与工单`) tab under one shell
 *  so navigating to either `'全部任务'` or `'协作'` opens the unified view cleanly. */
export function AllTasksEntry({ state, initialTab, navigate, onRetry, onChanged, openMatter, onRestoreMatter, onCarryToSession }: {
  readonly state: DesktopReadState
  readonly initialTab?: 'tasks' | 'collaboration'
  readonly navigate: (page: Page) => void
  readonly onRetry: () => void
  readonly onChanged: () => void
  readonly openMatter: (matterRef: string) => void
  readonly onRestoreMatter: (matterRef: string) => void
  readonly onCarryToSession?: (promptText: string) => void
}): ReactNode {
  const read = state.kind === 'read' ? state : null
  const canOpen = read !== null && read.matterList?.state === 'read'
    && read.activeContext?.contextGeneration != null
  return <AllTasksPage
    list={read?.matterList}
    admin={read?.matterAdmin}
    {...(initialTab === undefined ? {} : { initialTab })}
    navigate={navigate} onRetry={onRetry} onChanged={onChanged}
    onRestoreMatter={onRestoreMatter}
    collaborationSlot={<CollaborationPage
      onChanged={onChanged}
      {...(onCarryToSession === undefined ? {} : { onCarryToSession })}
      {...(read?.readoutCollaboration === undefined ? {} : { readoutCollaboration: read.readoutCollaboration })} />}
    {...(canOpen ? { onOpenMatter: openMatter } : {})} />
}
