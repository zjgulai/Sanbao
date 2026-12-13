import { useEffect, useState, type ReactNode } from 'react'

import { postDesktopMatterLink, type DesktopWorkspaceEntry } from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import { selectDesktopMatter } from '../matter/matter-selection.js'
import { PRODUCT_CLAIMS } from '../product-claims.js'
import type { DesktopReadState } from '../session/session-controller.js'
import { describeControlRefusal } from '../session/session-controls.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { WorkspaceAdoptDialog } from './workspace-adopt-dialog.js'
import { WorkspaceDetailView, type WorkspaceDetailTab } from './workspace-detail-view.js'
import { WorkspaceEditDialog, WorkspaceRemoveDialog } from './workspace-edit-dialog.js'
import { mutateDesktopWorkspace } from './workspace-mutations.js'
import { WorkspaceOverview } from './workspace-overview.js'

export { MatterSection } from '../matter/matter-section.js'

export interface WorkspacePageProps {
  readonly state: DesktopReadState
  readonly retry: () => void
  readonly refreshNow?: () => void
  readonly navigate: (page: Page, pane?: 'appearance' | 'models') => void
  readonly selectedWorkspaceId?: string | null
  readonly initialPrefillWorkspaceId?: string
  readonly onSelectWorkspace?: (workspaceId: string | null) => void
  readonly onOpenMatter?: (matterRef: string) => void
  readonly onEnterActiveSession?: () => void
  readonly onNewTaskInWorkspace?: (workspaceId: string, title: string) => void
}

type WorkspaceViewState =
  | { readonly kind: 'overview' }
  | { readonly kind: 'detail'; readonly workspaceId: string; readonly tab: WorkspaceDetailTab }

type WorkspaceModalState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'adopt' }
  | { readonly kind: 'edit'; readonly entry: DesktopWorkspaceEntry }
  | { readonly kind: 'remove'; readonly entry: DesktopWorkspaceEntry }

/** WSX-07 (ADR-0587): dual-view workspace coordinator (overview matrix ↔ single-workspace workbench). */
export function WorkspacePage({
  state, retry, refreshNow, navigate, selectedWorkspaceId, initialPrefillWorkspaceId,
  onSelectWorkspace, onOpenMatter, onEnterActiveSession, onNewTaskInWorkspace,
}: WorkspacePageProps): ReactNode {
  const initialId = selectedWorkspaceId ?? initialPrefillWorkspaceId ?? null
  const [view, setView] = useState<WorkspaceViewState>(() => (
    initialId === null ? { kind: 'overview' } : { kind: 'detail', workspaceId: initialId, tab: 'tasks' }
  ))
  const [modal, setModal] = useState<WorkspaceModalState>({ kind: 'closed' })
  const [adoptedStub, setAdoptedStub] = useState<DesktopWorkspaceEntry | null>(null)
  const [mutatingId, setMutatingId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [tasksNotice, setTasksNotice] = useState('')

  const read = state.kind === 'read' ? state : undefined
  const workspaces = read?.workspaces
  const refresh = refreshNow ?? retry

  useEffect(() => {
    if (selectedWorkspaceId === undefined) return
    if (selectedWorkspaceId === null) {
      setView({ kind: 'overview' })
      setTasksNotice('')
      return
    }
    setView((cur) => (
      cur.kind === 'detail' && cur.workspaceId === selectedWorkspaceId
        ? cur
        : { kind: 'detail', workspaceId: selectedWorkspaceId, tab: 'tasks' }
    ))
    setTasksNotice('')
  }, [selectedWorkspaceId])

  useEffect(() => {
    if (workspaces?.state !== 'read') return
    const known = new Set(workspaces.entries.map((entry) => entry.workspaceId))
    if (adoptedStub !== null && known.has(adoptedStub.workspaceId)) setAdoptedStub(null)
    if (view.kind === 'detail' && !known.has(view.workspaceId) && adoptedStub?.workspaceId !== view.workspaceId) {
      setView({ kind: 'overview' })
      onSelectWorkspace?.(null)
      setNotice('该工作区已移出。')
    }
    if ((modal.kind === 'edit' || modal.kind === 'remove') && !known.has(modal.entry.workspaceId)) {
      setModal({ kind: 'closed' })
    }
  }, [workspaces, view, modal, adoptedStub, onSelectWorkspace])

  const openDetail = (workspaceId: string, tab: WorkspaceDetailTab = 'tasks'): void => {
    setView({ kind: 'detail', workspaceId, tab })
    setTasksNotice('')
    onSelectWorkspace?.(workspaceId)
  }

  const backToOverview = (): void => {
    setView({ kind: 'overview' })
    setTasksNotice('')
    onSelectWorkspace?.(null)
  }

  const linkAndSelect = async (matterRef: string, workspaceId: string): Promise<void> => {
    const ctx = read?.activeContext
    if (ctx?.state !== 'inactive') return
    const linked = await postDesktopMatterLink('link', matterRef, workspaceId)
    if (!linked.ok) {
      setTasksNotice(describeControlRefusal(linked.code) ?? explainRefusal('事项关联未完成', linked.code, '；可重试。'))
      return
    }
    const defaulted = await postDesktopMatterLink('set-default', matterRef, workspaceId)
    if (!defaulted.ok) {
      setTasksNotice(describeControlRefusal(defaulted.code) ?? explainRefusal('默认工作区未设置', defaulted.code, '；可重试。'))
      return
    }
    const selected = await selectDesktopMatter(matterRef, ctx.contextGeneration)
    if (selected.state !== 'selected') {
      setTasksNotice(describeControlRefusal(selected.code) ?? explainRefusal('事项选择未完成', selected.code, '；可重试。'))
      return
    }
    setTasksNotice('执行环境已就绪：默认工作区已绑定，事项已选为当前上下文。')
    refresh()
  }

  const removeWorkspace = async (entry: DesktopWorkspaceEntry): Promise<void> => {
    if (mutatingId !== null) return
    setMutatingId(entry.workspaceId)
    setNotice('')
    try {
      const outcome = await mutateDesktopWorkspace({ kind: 'delete', workspaceId: entry.workspaceId })
      setModal({ kind: 'closed' })
      if (outcome.state === 'settled') {
        setNotice(`已移出工作区「${entry.title}」（本地文件夹和文件仍保留）。`)
        if (adoptedStub?.workspaceId === entry.workspaceId) setAdoptedStub(null)
        if (view.kind === 'detail' && view.workspaceId === entry.workspaceId) backToOverview()
        retry()
      } else if (outcome.state === 'unknown') {
        setNotice('移出工作区超时了，列表保持原样，正在刷新。')
        refresh()
      } else {
        setNotice(describeControlRefusal(outcome.code) ?? explainRefusal('移出工作区没成功', outcome.code, '列表未改动。'))
      }
    } finally {
      setMutatingId(null)
    }
  }

  const moveWorkspace = async (workspaceId: string, beforeWorkspaceId: string | null): Promise<void> => {
    if (mutatingId !== null) return
    setMutatingId(workspaceId)
    setNotice('')
    try {
      const outcome = await mutateDesktopWorkspace({ kind: 'reorder', workspaceId, beforeWorkspaceId })
      if (outcome.state === 'settled') {
        setNotice('已调整工作区顺序。')
        retry()
      } else if (outcome.state === 'unknown') {
        setNotice('排序超时了，列表保持原样，正在刷新。')
        refresh()
      } else {
        setNotice(describeControlRefusal(outcome.code) ?? explainRefusal('调整顺序没成功', outcome.code, '列表未改动。'))
      }
    } finally {
      setMutatingId(null)
    }
  }

  const entries = workspaces?.state === 'read' ? workspaces.entries : []
  const detailEntry = view.kind !== 'detail' ? undefined
    : entries.find((entry) => entry.workspaceId === view.workspaceId)
      ?? (adoptedStub?.workspaceId === view.workspaceId ? adoptedStub : undefined)

  let taskCountsByWorkspace: Record<string, number> | undefined
  if (read?.matterList?.state === 'read') {
    taskCountsByWorkspace = {}
    const links = read.matterLinks?.state === 'read' ? read.matterLinks.links : []
    for (const entry of entries) {
      const linkedRefs = new Set(links.filter((l) => l.workspaceRef === entry.workspaceId).map((l) => l.matterRef))
      taskCountsByWorkspace[entry.workspaceId] = read.matterList.items.filter((item) => (
        item.lifecycle === 'active'
        && (item.workspaceRef === entry.workspaceId || (item.matterRef !== null && linkedRefs.has(item.matterRef)))
      )).length
    }
  }

  const effectiveViewKind = detailEntry !== undefined ? 'detail' : 'overview'
  const readKind = state.kind === 'loading' ? 'loading' : state.kind === 'blocked' ? 'blocked' : state.kind === 'unavailable' ? 'unavailable' : 'read'

  return (
    <section className="workspace-page" data-view={effectiveViewKind} aria-label="工作区">
      {detailEntry !== undefined && view.kind === 'detail' ? (
        <>
          {notice === '' ? null : <p className="workspace-note workspace-adopt-note" role="status">{notice}</p>}
          <WorkspaceDetailView
            entry={detailEntry}
            activeTab={view.tab}
            onSelectTab={(tab) => setView({ kind: 'detail', workspaceId: detailEntry.workspaceId, tab })}
            onBackToOverview={backToOverview}
            onNewTaskInWorkspace={(workspaceId, title) => {
              if (onNewTaskInWorkspace !== undefined) onNewTaskInWorkspace(workspaceId, title)
              else navigate('新任务')
            }}
            onEditWorkspace={(entry) => setModal({ kind: 'edit', entry })}
            onRemoveWorkspace={(entry) => setModal({ kind: 'remove', entry })}
            matterList={read?.matterList}
            {...(read?.matterLinks === undefined ? {} : { matterLinks: read.matterLinks })}
            {...(read?.readoutKnowledge === undefined ? {} : { readoutKnowledge: read.readoutKnowledge })}
            activeMatterRef={read?.session?.context.matterRef ?? (read?.activeContext?.state === 'active' ? read.activeContext.matterId : null)}
            hasActiveContext={read?.activeContext?.state === 'active'}
            tasksNotice={tasksNotice}
            {...(onEnterActiveSession === undefined ? {} : { onEnterActiveSession })}
            onOpenMatter={(matterRef) => {
              if (onOpenMatter !== undefined) { onOpenMatter(matterRef); return }
              const gen = read?.activeContext?.contextGeneration
              if (gen == null) return
              void selectDesktopMatter(matterRef, gen).then((res) => {
                refresh()
                if (res.state === 'selected') navigate('新任务')
                else setTasksNotice(describeControlRefusal(res.code) ?? explainRefusal('事项选择未完成', res.code))
              })
            }}
            onBindMatter={(matterRef, workspaceId) => { void linkAndSelect(matterRef, workspaceId) }}
            onMatterCreated={(matterRef) => {
              if (read?.activeContext?.state === 'inactive') void linkAndSelect(matterRef, detailEntry.workspaceId)
              else refresh()
            }}
            onRetryMatters={retry}
            {...(read?.editDrafts === undefined ? {} : { editDrafts: read.editDrafts })}
            matterSelected={read?.activeContext?.state === 'active'}
            onDraftsChanged={refresh}
          />
        </>
      ) : (
        <WorkspaceOverview
          workspaces={workspaces}
          readKind={readKind}
          {...(taskCountsByWorkspace === undefined ? {} : { taskCountsByWorkspace })}
          mutatingWorkspaceId={mutatingId}
          adoptBusy={modal.kind === 'adopt'}
          notice={notice}
          unavailableDetail={`这不代表没有工作区，只是这次没读到。重试一次；如果一直这样，可以在「${PRODUCT_CLAIMS.diagnosticsEntry}」${PRODUCT_CLAIMS.diagnosticsAction}。`}
          onStartAdopt={() => { setNotice(''); setModal({ kind: 'adopt' }) }}
          onRetry={retry}
          onEnterWorkspace={(workspaceId) => openDetail(workspaceId, 'tasks')}
          onManageRules={(workspaceId) => openDetail(workspaceId, 'rules')}
          onEditWorkspace={(entry) => setModal({ kind: 'edit', entry })}
          onRemoveWorkspace={(entry) => setModal({ kind: 'remove', entry })}
          onMoveWorkspace={(workspaceId, beforeId) => { void moveWorkspace(workspaceId, beforeId) }}
        />
      )}

      <WorkspaceAdoptDialog
        open={modal.kind === 'adopt'}
        onCancel={() => setModal({ kind: 'closed' })}
        onAdopted={(outcome) => {
          const nowIso = new Date().toISOString()
          setModal({ kind: 'closed' })
          setNotice(`已接入工作区 ${outcome.title}。`)
          setAdoptedStub({
            workspaceId: outcome.workspaceId,
            title: outcome.title,
            path: outcome.path,
            sessionCount: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          refresh()
          openDetail(outcome.workspaceId, 'tasks')
        }}
      />

      <WorkspaceEditDialog
        entry={modal.kind === 'edit' ? modal.entry : null}
        open={modal.kind === 'edit'}
        onCancel={() => setModal({ kind: 'closed' })}
        onSaved={() => {
          const editedTitle = modal.kind === 'edit' ? modal.entry.title : ''
          setModal({ kind: 'closed' })
          setNotice(editedTitle === '' ? '工作区信息已保存。' : `已更新工作区「${editedTitle}」。`)
          refresh()
        }}
      />

      <WorkspaceRemoveDialog
        entry={modal.kind === 'remove' ? modal.entry : null}
        busy={modal.kind === 'remove' && mutatingId === modal.entry.workspaceId}
        onCancel={() => setModal({ kind: 'closed' })}
        onConfirm={(entry) => { void removeWorkspace(entry) }}
      />
    </section>
  )
}
