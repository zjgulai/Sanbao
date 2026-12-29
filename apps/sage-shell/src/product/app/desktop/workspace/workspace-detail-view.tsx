import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import type { ExcelDiffSnapshotDiffOutcome } from '../../../../appservice/contracts.js'
import type { DesktopMatterLinks, DesktopMatterList, DesktopReadoutKnowledge, DesktopWorkspaceEntry } from '../client/client.js'
import type { DesktopEditDraftSlot } from '../composer/edit-drafts.js'
import {
  listDesktopExcelWritebackSnapshots,
  readDesktopExcelSnapshotDiff,
  rollbackDesktopExcelSnapshot,
  type ExcelRollbackActionResult,
} from '../composer/excel-diff.js'
import type { listDesktopFileCandidates } from '../composer/files.js'
import { Button, IconButton } from '../ui/button.js'
import { FeatureGateNotice } from '../ui/feature-gate-banner.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { SegmentedControl } from '../ui/segmented-control.js'
import type { ExcelWritebackSnapshotView } from './undo-writeback-stack.js'
import { workspaceGlyph, workspaceTone } from './workspace-appearance.js'
import { WorkspaceFilesTab } from './workspace-files-tab.js'
import { WorkspaceKpiStrip } from './workspace-kpi-strip.js'
import { WorkspaceRulesSection } from './workspace-rules-section.js'
import { WorkspaceTasksTab } from './workspace-tasks-tab.js'

export type WorkspaceDetailTab = 'tasks' | 'rules' | 'files'

export interface WorkspaceDetailViewProps {
  readonly entry: DesktopWorkspaceEntry
  readonly activeTab: WorkspaceDetailTab
  readonly onSelectTab: (tab: WorkspaceDetailTab) => void
  readonly onBackToOverview: () => void
  readonly onNewTaskInWorkspace: (workspaceId: string, title: string) => void
  readonly onEditWorkspace: (entry: DesktopWorkspaceEntry) => void
  readonly onRemoveWorkspace: (entry: DesktopWorkspaceEntry) => void
  readonly matterList: DesktopMatterList | undefined
  readonly matterLinks?: DesktopMatterLinks
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly activeMatterRef?: string | null
  readonly onOpenMatter: (matterRef: string) => void
  readonly onBindMatter?: (matterRef: string, workspaceId: string) => void
  readonly onMatterCreated?: (matterRef: string) => void
  readonly onRetryMatters?: () => void
  readonly hasActiveContext?: boolean
  readonly onEnterActiveSession?: () => void
  readonly tasksNotice?: string
  readonly listFiles?: typeof listDesktopFileCandidates
  readonly editDrafts?: DesktopEditDraftSlot
  readonly excelSnapshots?: readonly ExcelWritebackSnapshotView[]
  readonly onReadExcelSnapshotDiff?: (snapshotId: string) => Promise<ExcelDiffSnapshotDiffOutcome>
  readonly onRollbackExcelSnapshot?: (
    reviewId: string,
    options?: { readonly forceOverwriteConflict?: boolean },
  ) => Promise<ExcelRollbackActionResult>
  readonly matterSelected?: boolean
  readonly onDraftsChanged?: () => void
}

const DETAIL_TABS: ReadonlyArray<{ readonly id: WorkspaceDetailTab; readonly label: string }> = [
  { id: 'tasks', label: '任务' },
  { id: 'rules', label: '规则' },
  { id: 'files', label: '文件与草稿' },
]

/** WSX-03 (ADR-0587): single-workspace workbench hosting 任务 / 规则 / 文件与草稿 without member sharing tab. */
export function WorkspaceDetailView({
  entry,
  activeTab,
  onSelectTab,
  onBackToOverview,
  onNewTaskInWorkspace,
  onEditWorkspace,
  onRemoveWorkspace,
  matterList,
  matterLinks,
  readoutKnowledge,
  activeMatterRef,
  onOpenMatter,
  onBindMatter,
  onMatterCreated,
  onRetryMatters,
  hasActiveContext,
  onEnterActiveSession,
  tasksNotice,
  listFiles,
  editDrafts,
  excelSnapshots,
  onReadExcelSnapshotDiff,
  onRollbackExcelSnapshot,
  matterSelected,
  onDraftsChanged,
}: WorkspaceDetailViewProps): ReactNode {
  const copy = useDesktopCopy()
  const [copied, setCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [ruleCount, setRuleCount] = useState<number | null>(null)
  const [loadedExcelSnapshots, setLoadedExcelSnapshots] = useState<readonly ExcelWritebackSnapshotView[]>([])
  const [excelSnapshotsLoaded, setExcelSnapshotsLoaded] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const tone = workspaceTone(entry.color)

  const resolvedWorkspaceMatterRef = (() => {
    if (activeMatterRef !== undefined && activeMatterRef !== null) {
      if (matterLinks?.state !== 'read') return activeMatterRef
      if (matterLinks.links.some((link) => link.matterRef === activeMatterRef && link.workspaceRef === entry.workspaceId)) {
        return activeMatterRef
      }
    }
    if (matterLinks?.state === 'read') {
      return matterLinks.links.find((link) => link.workspaceRef === entry.workspaceId && link.isDefault)?.matterRef
        ?? matterLinks.links.find((link) => link.workspaceRef === entry.workspaceId)?.matterRef
    }
    return activeMatterRef ?? undefined
  })()

  const refreshExcelSnapshots = useCallback(async (): Promise<void> => {
    if (excelSnapshots !== undefined) return
    const outcome = await listDesktopExcelWritebackSnapshots({
      workspaceId: entry.workspaceId,
      ...(resolvedWorkspaceMatterRef === undefined ? {} : { matterRef: resolvedWorkspaceMatterRef }),
    })
    if (outcome.state === 'snapshots-listed') {
      setLoadedExcelSnapshots(outcome.snapshots)
      setExcelSnapshotsLoaded(true)
    }
  }, [excelSnapshots, entry.workspaceId, resolvedWorkspaceMatterRef])

  useEffect(() => {
    setRuleCount(null)
    setLoadedExcelSnapshots([])
    setExcelSnapshotsLoaded(false)
  }, [entry.workspaceId])

  useEffect(() => {
    if (activeTab !== 'files') return
    void refreshExcelSnapshots()
  }, [activeTab, refreshExcelSnapshots])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onChanged = (): void => { void refreshExcelSnapshots() }
    window.addEventListener('sage:excel-snapshots-changed', onChanged)
    window.addEventListener('focus', onChanged)
    let channel: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel === 'function') {
        channel = new BroadcastChannel('sage:excel-writeback-sync')
        channel.addEventListener('message', (event: MessageEvent) => {
          const data = event.data as { readonly kind?: unknown } | null
          if (data?.kind === 'excel-snapshots-changed') onChanged()
        })
      }
    } catch {
      channel = null
    }
    return () => {
      window.removeEventListener('sage:excel-snapshots-changed', onChanged)
      window.removeEventListener('focus', onChanged)
      channel?.close()
    }
  }, [refreshExcelSnapshots])

  const handleReadExcelSnapshotDiff = useCallback(
    (snapshotId: string): Promise<ExcelDiffSnapshotDiffOutcome> => {
      if (onReadExcelSnapshotDiff !== undefined) return onReadExcelSnapshotDiff(snapshotId)
      return readDesktopExcelSnapshotDiff({
        snapshotId,
        workspaceId: entry.workspaceId,
        ...(resolvedWorkspaceMatterRef === undefined ? {} : { matterRef: resolvedWorkspaceMatterRef }),
      })
    },
    [onReadExcelSnapshotDiff, entry.workspaceId, resolvedWorkspaceMatterRef],
  )

  const handleRollbackExcelSnapshot = useCallback(
    async (
      snapshotId: string,
      options?: { readonly forceOverwriteConflict?: boolean },
    ): Promise<ExcelRollbackActionResult> => {
      if (onRollbackExcelSnapshot !== undefined) {
        return options?.forceOverwriteConflict === true
          ? onRollbackExcelSnapshot(snapshotId, options)
          : onRollbackExcelSnapshot(snapshotId)
      }
      const outcome = await rollbackDesktopExcelSnapshot({
        snapshotId,
        ...(options?.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: options.forceOverwriteConflict }),
        workspaceId: entry.workspaceId,
        ...(resolvedWorkspaceMatterRef === undefined ? {} : { matterRef: resolvedWorkspaceMatterRef }),
      })
      if (outcome.state === 'undone') {
        void refreshExcelSnapshots()
        return {
          ok: true,
          receiptRef: outcome.receiptRef,
          restoredSha256: outcome.restoredSha256,
          ...(outcome.conflictBackupFileName === undefined ? {} : { conflictBackupFileName: outcome.conflictBackupFileName }),
        }
      }
      if (outcome.state === 'conflict') {
        return {
          ok: false,
          conflict: true,
          code: outcome.code,
          expectedAfterSha256: outcome.expectedAfterSha256,
          currentDiskSha256: outcome.currentDiskSha256,
        }
      }
      return { ok: false, code: outcome.code }
    },
    [onRollbackExcelSnapshot, entry.workspaceId, resolvedWorkspaceMatterRef, refreshExcelSnapshots],
  )

  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (event: PointerEvent): void => {
      if (menuRef.current !== null && !menuRef.current.contains(event.target as Node | null)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const handleCopyPath = async (): Promise<void> => {
    try {
      await navigator.clipboard?.writeText(entry.path)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section
      className="ws-detail"
      data-view="detail"
      data-workspace-id={entry.workspaceId}
      aria-label={`工作区详情 ${entry.title}`}
    >
      <header className="ws-detail-head">
        <div className="ws-detail-meta">
          <Button
            variant="ghost"
            icon="back"
            aria-label={copy.workspace.backToOverview}
            onClick={onBackToOverview}
          >
            {copy.workspace.backToOverview}
          </Button>
          <span
            className="ws-card-badge"
            aria-hidden="true"
            {...(tone === undefined ? {} : { 'data-tone': tone })}
          >
            <Icon name={workspaceGlyph(entry.icon)} size={18} />
          </span>
          <div className="ws-card-identity">
            <h1>{entry.title}</h1>
            <div className="ws-card-meta">
              <span className="ws-card-path" title={entry.path}>{entry.path}</span>
              {/* T-W1-03-DATA B3 (Stitch 16b): main resolved the directory at read time.
                  Absent means no check ran — that renders nothing, never a guessed 「已校验」. */}
              {entry.pathVerification === undefined ? null : (
                <span className="ws-path-verification" data-verification={entry.pathVerification}>
                  {entry.pathVerification === 'verified' ? '已校验' : '路径不存在'}
                </span>
              )}
              <button
                type="button"
                className="text-button"
                aria-label={copy.workspace.copyPath}
                onClick={() => { void handleCopyPath() }}
              >
                {copied ? copy.workspace.copyPathDone : copy.workspace.copyPath}
              </button>
            </div>
          </div>
        </div>

        <div ref={menuRef} className="ws-detail-actions">
          <Button
            variant="primary"
            icon="plus"
            aria-label={copy.workspace.newTaskInWorkspaceButton}
            onClick={() => onNewTaskInWorkspace(entry.workspaceId, entry.title)}
          >
            {copy.workspace.newTaskInWorkspaceButton}
          </Button>
          <IconButton
            icon="more"
            label={`更多操作 ${entry.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((current) => !current)}
          />
          {!menuOpen ? null : (
            <div className="ws-card-menu" role="menu" aria-label={`详情操作 ${entry.title}`}>
              <button
                type="button"
                role="menuitem"
                onClick={() => { setMenuOpen(false); onEditWorkspace(entry) }}
              >
                编辑名称与外观
              </button>
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => { setMenuOpen(false); onRemoveWorkspace(entry) }}
              >
                移出工作区
              </button>
            </div>
          )}
        </div>
      </header>

      <WorkspaceKpiStrip
        entry={entry}
        matterList={matterList}
        matterLinks={matterLinks}
        readoutKnowledge={readoutKnowledge}
        ruleCount={ruleCount}
        onJumpTab={onSelectTab}
      />

      <SegmentedControl
        roleMode="tablist"
        label="工作区视图切换"
        className="ws-tabs"
        value={activeTab}
        onChange={onSelectTab}
        options={DETAIL_TABS.map((tab) => ({
          value: tab.id,
          label: tab.label,
          id: `ws-detail-tab-${tab.id}`,
          ariaControls: 'ws-detail-panel',
        }))}
      />

      <div role="tabpanel" id="ws-detail-panel" aria-labelledby={`ws-detail-tab-${activeTab}`}>
        {activeTab === 'tasks' ? (
          <WorkspaceTasksTab
            workspaceId={entry.workspaceId}
            workspaceTitle={entry.title}
            matterList={matterList}
            {...(matterLinks === undefined ? {} : { matterLinks })}
            {...(activeMatterRef === undefined ? {} : { activeMatterRef })}
            onOpenMatter={onOpenMatter}
            {...(onBindMatter === undefined ? {} : { onBindMatter })}
            {...(onMatterCreated === undefined ? {} : { onMatterCreated })}
            {...(onRetryMatters === undefined ? {} : { onRetry: onRetryMatters })}
            {...(hasActiveContext === undefined ? {} : { hasActiveContext })}
            {...(onEnterActiveSession === undefined ? {} : { onEnterActiveSession })}
            {...(tasksNotice === undefined ? {} : { tasksNotice })}
          />
        ) : activeTab === 'rules' ? (
          <WorkspaceRulesSection workspaceRef={entry.workspaceId} workspaceTitle={entry.title} onRuleCountChange={setRuleCount} />
        ) : (
          <WorkspaceFilesTab
            workspaceRoot={entry.path}
            workspaceId={entry.workspaceId}
            excelSnapshots={excelSnapshots ?? loadedExcelSnapshots}
            excelSnapshotsLoaded={excelSnapshots !== undefined || excelSnapshotsLoaded}
            onReadExcelSnapshotDiff={handleReadExcelSnapshotDiff}
            onRollbackExcelSnapshot={handleRollbackExcelSnapshot}
            onRefreshExcelSnapshots={() => { void refreshExcelSnapshots() }}
            {...(listFiles === undefined ? {} : { listFiles })}
            {...(editDrafts === undefined ? {} : { editDrafts })}
            {...(matterSelected === undefined ? {} : { matterSelected })}
            {...(resolvedWorkspaceMatterRef === undefined ? {} : { matterRef: resolvedWorkspaceMatterRef })}
            {...(onDraftsChanged === undefined ? {} : { onDraftsChanged })}
          />
        )}
      </div>
      <FeatureGateNotice gateId="workspace.member-sharing" variant="inline" compact />
    </section>
  )
}
