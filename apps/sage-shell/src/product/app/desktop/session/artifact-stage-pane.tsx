import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { ContentReviewReportDTO, DiagnosticAction } from '../../../../domain/evo-contracts.js'
import type { DesktopArtifacts, DesktopReviews } from '../client/client.js'
import type { DesktopSubRuns } from '../lifecycle-actions.js'
import { StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import { SegmentedControl, type SegmentedOption } from '../ui/segmented-control.js'
import type { DesktopObserveOutcome } from './run-log.js'
import type { DesktopToolResults } from './session.js'
import { ArtifactPreviewControls } from './session-artifact-rail.js'
import { SessionCompanionBrowserPanel } from './session-companion-browser.js'
import { artifactKindLabel } from './session-copy.js'
import { SessionParallelSubRunsCard } from './session-parallel-subruns.js'
import {
  isWorkbenchStageKind,
  renderStageAdapterContent,
  resolveStageAdapterHeader,
  type WorkbenchStageKind,
  type WorkbenchStagePayload,
} from './stage/artifact-stage-adapters.js'
import {
  detectOfficePreviewKind,
  OfficePreviewAdapter,
  OfficeStageFileActions,
  triggerD97NativeFileAction,
  type D97OfficeSheetData,
} from './stage/office-preview-adapter.js'
import {
  defaultStageRequestForKind,
  isUnstagedFixtureHarness,
  readExplicitStageMode,
  readStageModeFromSearch,
  STAGE_CHANGE_EVENT,
  STAGE_OPEN_EVENT,
  syncShellStageAttrs,
  useStageArtifactTabs,
  type StageArtifactTabItem,
} from './stage/right-pane-coordinator.js'

export type { WorkbenchStagePayload }
export { readStageModeFromSearch }

export type ArtifactStageKind =
  | 'companion-browser'
  | 'parallel-subruns'
  | 'artifact'
  | 'workbench-a08f'
  | 'workbench-a08e'
  | 'workbench-a08c'
  | 'workbench-a08d'
  | 'workbench-s23'
  | 'workbench-deliverable'
  | 'multimodal-stage'

export interface ArtifactStageRequest {
  readonly kind: ArtifactStageKind
  readonly title: string
  readonly subtitle?: string | undefined
  readonly summary?: string | undefined
  readonly artifactId?: string | undefined
  readonly filePath?: string | undefined
  readonly pdfSrc?: string | undefined
  readonly sheets?: readonly D97OfficeSheetData[] | undefined
  readonly view?: string | undefined
  readonly triggerEl?: HTMLElement | null | undefined
  readonly payload?: WorkbenchStagePayload | undefined
  readonly customBody?: ReactNode | undefined
  readonly customActions?: ReactNode | undefined
  readonly customViewOptions?: ReadonlyArray<SegmentedOption<string>> | undefined
}

export interface ArtifactStageController {
  readonly open: boolean
  readonly request: ArtifactStageRequest | null
  readonly activeView: string
  readonly openStage: (req: ArtifactStageRequest) => void
  readonly closeStage: () => void
  readonly setActiveView: (view: string) => void
}

let activeStageRequest: ArtifactStageRequest | null = null
const activeStageListeners = new Set<(req: ArtifactStageRequest | null) => void>()

export function getActiveStageRequest(): ArtifactStageRequest | null {
  return activeStageRequest
}

export function subscribeActiveStageRequest(listener: (req: ArtifactStageRequest | null) => void): () => void {
  activeStageListeners.add(listener)
  return () => { activeStageListeners.delete(listener) }
}

function setActiveStageRequest(req: ArtifactStageRequest | null): void {
  if (activeStageRequest === req) return
  activeStageRequest = req
  for (const listener of activeStageListeners) listener(req)
}

export function dispatchOpenArtifactStage(req: ArtifactStageRequest): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<ArtifactStageRequest>(STAGE_OPEN_EVENT, { detail: req }))
}

export function useArtifactStageController(options?: {
  readonly matterRef?: string | undefined
  readonly defaultArtifactTitle?: string | undefined
}): ArtifactStageController {
  const [request, setRequest] = useState<ArtifactStageRequest | null>(null)
  const [activeView, setActiveView] = useState<string>('primary')
  const triggerElRef = useRef<HTMLElement | null>(null)
  const pendingRestoreRef = useRef<{ readonly pending: boolean; readonly trigger: HTMLElement | null }>({ pending: false, trigger: null })
  const appliedUrlModeRef = useRef(false)
  const prevMatterRef = useRef<string | undefined>(options?.matterRef)
  const wasOpenRef = useRef(false)

  const openStage = useCallback((req: ArtifactStageRequest) => {
    if (req.triggerEl !== undefined) triggerElRef.current = req.triggerEl
    else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      triggerElRef.current = document.activeElement
    }
    setRequest(req)
    setActiveView(req.view ?? req.kind)
  }, [])

  const closeStage = useCallback(() => {
    const trigger = triggerElRef.current
    triggerElRef.current = null
    pendingRestoreRef.current = { pending: true, trigger }
    setRequest(null)
    if (trigger !== null && trigger.isConnected) trigger.focus()
  }, [])

  useEffect(() => {
    if (prevMatterRef.current !== options?.matterRef) {
      prevMatterRef.current = options?.matterRef
      setRequest(null)
      appliedUrlModeRef.current = false
    }
  }, [options?.matterRef])

  useEffect(() => {
    if (appliedUrlModeRef.current) return
    const explicit = readExplicitStageMode()
    if (explicit === null) return
    appliedUrlModeRef.current = true
    openStage(defaultStageRequestForKind(explicit, options?.defaultArtifactTitle))
  }, [openStage, options?.defaultArtifactTitle])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<ArtifactStageRequest | undefined>).detail
      if (detail !== undefined && detail !== null) openStage(detail)
    }
    window.addEventListener(STAGE_OPEN_EVENT, onOpenEvent)
    return () => window.removeEventListener(STAGE_OPEN_EVENT, onOpenEvent)
  }, [openStage])

  const open = request !== null

  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return
      event.preventDefault()
      closeStage()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, closeStage])

  useEffect(() => {
    setActiveStageRequest(request)
    syncShellStageAttrs(open)
    if (typeof window !== 'undefined' && (open || wasOpenRef.current)) {
      window.dispatchEvent(new CustomEvent(STAGE_CHANGE_EVENT, { detail: { open, kind: request?.kind ?? null } }))
    }
    wasOpenRef.current = open
  }, [open, request])

  useEffect(() => {
    if (open || !pendingRestoreRef.current.pending || typeof document === 'undefined') return
    const { trigger } = pendingRestoreRef.current
    pendingRestoreRef.current = { pending: false, trigger: null }
    const restore = (): void => {
      if (trigger !== null && trigger.isConnected && trigger !== document.body) { trigger.focus(); return }
      document.querySelector<HTMLElement>('.artifact-trigger-cta:not(:disabled)')?.focus()
    }
    restore()
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (document.activeElement === null || document.activeElement === document.body) restore()
      })
    }
  }, [open])

  useEffect(() => () => {
    if (!wasOpenRef.current) return
    setActiveStageRequest(null)
    syncShellStageAttrs(false)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(STAGE_CHANGE_EVENT, { detail: { open: false, kind: null } }))
    }
  }, [])

  return { open, request, activeView, openStage, closeStage, setActiveView }
}

interface StageAutoOpenMemory {
  readonly baseline: Set<string>
  readonly autoOpened: Set<string>
  readonly dismissed: Set<string>
  initialized: boolean
}

export function useDeliverableStageAutoOpen(input: {
  readonly stage: ArtifactStageController
  readonly matterRef?: string | undefined
  readonly execution: 'idle' | 'executing'
  readonly candidate: { readonly signature: string; readonly request: ArtifactStageRequest } | null
  readonly previewState?: string | undefined
  readonly onArtifactClose?: (() => void) | undefined
}): { readonly suppressLegacyAutopen: boolean } {
  const { stage, matterRef, execution, candidate, previewState, onArtifactClose } = input
  const key = typeof matterRef === 'string' ? matterRef : ''
  const memoryMapRef = useRef<Map<string, StageAutoOpenMemory>>(new Map())
  const activeAutoSigRef = useRef<string | null>(null)
  const prevStateRef = useRef<{ readonly key: string; readonly open: boolean }>({ key, open: stage.open })
  const closedPreviewRef = useRef(false)

  const getMemory = (k: string): StageAutoOpenMemory => {
    const existing = memoryMapRef.current.get(k)
    if (existing !== undefined) return existing
    const created: StageAutoOpenMemory = { baseline: new Set(), autoOpened: new Set(), dismissed: new Set(), initialized: false }
    memoryMapRef.current.set(k, created)
    return created
  }

  const mem = getMemory(key)
  const isBaselineEligible = !mem.initialized && candidate !== null && (execution !== 'executing' || isUnstagedFixtureHarness())
  const shouldAutoOpen = candidate !== null
    && !isBaselineEligible
    && !mem.baseline.has(candidate.signature)
    && !mem.dismissed.has(candidate.signature)
    && !mem.autoOpened.has(candidate.signature)
  const suppressLegacyAutopen = stage.open || shouldAutoOpen || (candidate !== null && mem.dismissed.has(candidate.signature))

  useEffect(() => {
    const current = getMemory(key)
    const prev = prevStateRef.current
    if (prev.key !== key) activeAutoSigRef.current = null
    else if (prev.open && !stage.open && activeAutoSigRef.current !== null) {
      current.dismissed.add(activeAutoSigRef.current)
      activeAutoSigRef.current = null
    }
    prevStateRef.current = { key, open: stage.open }

    if (!current.initialized) {
      current.initialized = true
      if (candidate !== null && (execution !== 'executing' || isUnstagedFixtureHarness())) {
        current.baseline.add(candidate.signature)
        return
      }
    }
    if (candidate === null) return
    if (current.baseline.has(candidate.signature) || current.dismissed.has(candidate.signature) || current.autoOpened.has(candidate.signature)) return
    current.autoOpened.add(candidate.signature)
    activeAutoSigRef.current = candidate.signature
    stage.openStage(candidate.request)
  }, [key, execution, candidate, stage.open, stage.openStage])

  const legacyPreviewOpen = previewState === 'opening' || previewState === 'ready'
  useEffect(() => {
    if (!stage.open || !legacyPreviewOpen) { closedPreviewRef.current = false; return }
    if (!closedPreviewRef.current) { closedPreviewRef.current = true; onArtifactClose?.() }
  }, [stage.open, legacyPreviewOpen, onArtifactClose])

  return { suppressLegacyAutopen }
}

export interface ArtifactTriggerCardProps {
  readonly kind: ArtifactStageKind
  readonly title: string
  readonly subtitle?: string | undefined
  readonly summary: string
  readonly artifactId?: string | undefined
  readonly filePath?: string | undefined
  readonly view?: string | undefined
  readonly tone?: StatusDotTone | undefined
  readonly ctaLabel?: string | undefined
  readonly disabled?: boolean | undefined
  readonly payload?: WorkbenchStagePayload | undefined
}

export function ArtifactTriggerCard({
  kind, title, subtitle, summary, artifactId, filePath, view, tone = 'success',
  ctaLabel = '在右侧舞台打开', disabled = false, payload,
}: ArtifactTriggerCardProps): ReactNode {
  return (
    <div
      className="artifact-trigger-card"
      data-stage-kind={kind}
      draggable={Boolean(filePath)}
      onDragStart={(event) => {
        if (!filePath) return
        event.dataTransfer?.setData('text/plain', filePath)
        void triggerD97NativeFileAction('start-drag', filePath)
      }}
    >
      <StatusDot tone={tone} />
      <div className="artifact-trigger-main">
        <strong className="artifact-trigger-title">{title}</strong>
        <span className="artifact-trigger-summary">{summary}</span>
      </div>
      <button
        type="button"
        className="artifact-trigger-cta"
        disabled={disabled}
        onClick={(event) => {
          dispatchOpenArtifactStage({
            kind, title,
            ...(subtitle === undefined ? {} : { subtitle }),
            summary,
            ...(artifactId === undefined ? {} : { artifactId }),
            ...(filePath === undefined ? {} : { filePath }),
            ...(view === undefined ? {} : { view }),
            ...(payload === undefined ? {} : { payload }),
            triggerEl: event.currentTarget,
          })
        }}
      >
        <span>{ctaLabel}</span>
        <Icon name="right" size={12} />
      </button>
    </div>
  )
}

export interface ArtifactStagePaneProps {
  readonly request: ArtifactStageRequest
  readonly viewOptions?: ReadonlyArray<SegmentedOption<string>> | undefined
  readonly activeView?: string | undefined
  readonly onViewChange?: ((view: string) => void) | undefined
  readonly artifactTabs?: readonly StageArtifactTabItem[] | undefined
  readonly activeTabId?: string | null | undefined
  readonly onSelectArtifactTab?: ((req: ArtifactStageRequest) => void) | undefined
  readonly actions?: ReactNode
  readonly onClose: () => void
  readonly children: ReactNode
}

export function ArtifactStagePane({
  request, viewOptions, activeView, onViewChange, artifactTabs, activeTabId, onSelectArtifactTab,
  actions, onClose, children,
}: ArtifactStagePaneProps): ReactNode {
  const [maximized, setMaximized] = useState(false)
  return (
    <aside
      className={maximized ? 'artifact-stage-pane is-maximized' : 'artifact-stage-pane'}
      role="region"
      aria-label="Live Artifact Stage"
      data-stage-kind={request.kind}
      data-stage-maximized={maximized ? 'true' : undefined}
    >
      <header className="artifact-stage-topbar">
        <button type="button" className="artifact-stage-back-btn" aria-label="返回对话" title="返回对话" onClick={onClose}>
          <Icon name="back" size={14} />
          <span>返回对话</span>
        </button>
        <div className="artifact-stage-title">
          <strong>{request.title}</strong>
          {request.subtitle !== undefined && request.subtitle !== '' ? <small>{request.subtitle}</small> : null}
        </div>
        {(artifactTabs?.length ?? 0) <= 1 && viewOptions !== undefined && viewOptions.length > 1 && activeView !== undefined && onViewChange !== undefined
          ? <SegmentedControl options={viewOptions} value={activeView} onChange={onViewChange} label="右侧舞台视图" roleMode="tablist" />
          : null}
        <div className="artifact-stage-actions">
          {actions}
          <button
            type="button"
            className="artifact-stage-close-btn"
            data-action="maximize-stage"
            aria-label={maximized ? '还原舞台' : '最大化舞台'}
            title={maximized ? '还原舞台' : '最大化舞台'}
            aria-pressed={maximized}
            onClick={() => setMaximized((prev) => !prev)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              {maximized
                ? <path d="M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6" />
                : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
            </svg>
          </button>
          <button type="button" className="artifact-stage-close-btn" aria-label="关闭交付舞台" title="关闭交付舞台" onClick={onClose}>
            <Icon name="close" size={14} />
          </button>
        </div>
      </header>
      {artifactTabs !== undefined && artifactTabs.length > 0 && onSelectArtifactTab !== undefined
        ? <div className="artifact-stage-tabs" role="tablist" aria-label="舞台多产物切换">
          {artifactTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === activeTabId}
              className="artifact-stage-tab"
              onClick={() => onSelectArtifactTab(tab.request)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        : null}
      <div className="artifact-stage-body">
        {children}
      </div>
    </aside>
  )
}

export function SessionStageInlineTrigger({
  stageOpen, companionBrowserEnabled, companionInitialUrl, artifacts, hasArtifactNodeInThread,
}: {
  readonly stageOpen: boolean
  readonly companionBrowserEnabled: boolean
  readonly companionInitialUrl?: string | undefined
  readonly artifacts?: DesktopArtifacts | undefined
  readonly hasArtifactNodeInThread: boolean
}): ReactNode {
  const ctaLabel = stageOpen ? '右侧舞台已展开' : '在右侧舞台打开'
  if (companionBrowserEnabled) {
    return (
      <ArtifactTriggerCard
        kind="companion-browser"
        title="受控伴随浏览器"
        subtitle="独立隔离沙盒 · 零 iframe"
        summary={companionInitialUrl ?? 'https://sellercentral.amazon.com/'}
        tone="success"
        ctaLabel={ctaLabel}
      />
    )
  }
  const firstArtifact = !hasArtifactNodeInThread && artifacts?.state === 'read' ? artifacts.cards[0] : undefined
  if (firstArtifact !== undefined) {
    const kindText = artifactKindLabel(firstArtifact.kind) ?? '文件'
    return (
      <ArtifactTriggerCard
        kind="artifact"
        title={firstArtifact.name}
        subtitle={kindText}
        summary={firstArtifact.preflight?.summary ?? (firstArtifact.state === 'ready' ? '可实时预览交付内容' : '文件状态更新中')}
        artifactId={firstArtifact.artifactId}
        tone={firstArtifact.state === 'ready' ? 'success' : firstArtifact.state === 'absent' ? 'warning' : 'neutral'}
        ctaLabel={ctaLabel}
      />
    )
  }
  return null
}

export function SessionArtifactStageHost({
  stage, artifacts, subRuns, sessionId, matterRef, execution, companionBrowserEnabled, companionInitialUrl,
  toolResults, reviews, onSuggest, onBusinessAction, onApplyContentReview, onArtifactOpen, onArtifactClose,
  onArtifactFullscreen, onArtifactWindow, onObserve, observeBusy,
}: {
  readonly stage: ArtifactStageController
  readonly artifacts?: DesktopArtifacts | undefined
  readonly subRuns: DesktopSubRuns | null
  readonly sessionId: string | null
  readonly matterRef?: string | undefined
  readonly execution: 'idle' | 'executing'
  readonly companionBrowserEnabled: boolean
  readonly companionInitialUrl?: string | undefined
  readonly toolResults?: DesktopToolResults | null | undefined
  readonly reviews?: DesktopReviews | undefined
  readonly onSuggest?: ((text: string, forceAppend?: boolean) => void) | undefined
  readonly onBusinessAction?: ((action: DiagnosticAction) => void) | undefined
  readonly onApplyContentReview?: ((report: ContentReviewReportDTO) => Promise<ContentReviewReportDTO | null>) | undefined
  readonly onArtifactOpen?: ((artifactId: string) => void | Promise<unknown>) | undefined
  readonly onArtifactClose?: (() => void) | undefined
  readonly onArtifactFullscreen?: ((on: boolean) => void) | undefined
  readonly onArtifactWindow?: ((action: 'open' | 'close') => void) | undefined
  readonly onObserve?: (() => Promise<DesktopObserveOutcome>) | undefined
  readonly observeBusy?: boolean | undefined
}): ReactNode {
  const req = stage.request
  const hasArtifacts = artifacts?.state === 'read' && artifacts.cards.length > 0
  const hasSubRuns = subRuns?.state === 'read' && subRuns.subRuns.length > 0
  const { tabs: artifactTabs, activeTabId } = useStageArtifactTabs({
    matterRef, activeRequest: req, artifacts, subRuns, companionBrowserEnabled, companionInitialUrl, toolResults,
  })

  const viewOptions = useMemo<ReadonlyArray<SegmentedOption<string>>>(() => {
    if (req === null) return []
    if (req.customViewOptions !== undefined && req.customViewOptions.length > 0) return req.customViewOptions
    const opts: SegmentedOption<string>[] = []
    if (isWorkbenchStageKind(req.kind)) opts.push({ value: req.kind, label: resolveStageAdapterHeader(req.kind, req.title).tabLabel })
    if (req.kind === 'companion-browser' || companionBrowserEnabled) opts.push({ value: 'companion-browser', label: '浏览器' })
    if (req.kind === 'parallel-subruns' || hasSubRuns) opts.push({ value: 'parallel-subruns', label: '并行任务' })
    if (req.kind === 'artifact' || hasArtifacts) opts.push({ value: 'artifact', label: '交付物' })
    return opts
  }, [req, companionBrowserEnabled, hasSubRuns, hasArtifacts])

  if (req === null) return null

  const activeKind: ArtifactStageKind = viewOptions.some((o) => o.value === stage.activeView)
    ? (stage.activeView as ArtifactStageKind)
    : req.kind
  const selectedArtifact = artifacts?.state === 'read'
    ? (artifacts.cards.find((c) => c.artifactId === req.artifactId) ?? artifacts.cards[0])
    : undefined

  const stageFilePath = req.filePath ?? (selectedArtifact as { readonly filePath?: string } | undefined)?.filePath
  const officeName = selectedArtifact?.name ?? req.title
  const showOfficePreview = activeKind === 'artifact'
    && detectOfficePreviewKind(officeName) !== null
    && (req.sheets !== undefined || req.pdfSrc !== undefined || stageFilePath !== undefined)
  const stageActions = req.customActions !== undefined
    ? req.customActions
    : (
      <>
        {stageFilePath !== undefined && stageFilePath !== '' ? <OfficeStageFileActions filePath={stageFilePath} /> : null}
        {activeKind === 'artifact' && onObserve !== undefined ? (
          <button type="button" className="text-button" aria-label="观察本次运行的文件变化" disabled={observeBusy === true} onClick={() => { void onObserve() }}>
            {observeBusy === true ? '观察中…' : '观察变化'}
          </button>
        ) : null}
      </>
    )

  return (
    <ArtifactStagePane
      request={req}
      viewOptions={viewOptions}
      activeView={activeKind}
      onViewChange={stage.setActiveView}
      artifactTabs={artifactTabs}
      activeTabId={activeTabId}
      onSelectArtifactTab={(tabReq) => stage.openStage(tabReq)}
      actions={stageActions}
      onClose={stage.closeStage}
    >
      {isWorkbenchStageKind(activeKind) ? (
        renderStageAdapterContent(activeKind, req, { toolResults, reviews, onSuggest, onBusinessAction, onApplyContentReview })
      ) : activeKind === 'companion-browser' ? (
        <SessionCompanionBrowserPanel
          inStage={true}
          {...(companionInitialUrl === undefined ? {} : { initialUrl: companionInitialUrl })}
          {...(onSuggest === undefined ? {} : { onInsertExcerpt: (txt: string) => onSuggest(txt, true) })}
        />
      ) : activeKind === 'parallel-subruns' ? (
        hasSubRuns ? (
          <SessionParallelSubRunsCard
            sessionId={sessionId}
            {...(matterRef === undefined ? {} : { matterRef })}
            executing={execution === 'executing'}
            initialSubRuns={subRuns}
          />
        ) : (
          <p className="control-note" role="status">当前会话暂无进行中的并行子任务分支。</p>
        )
      ) : (
        <>
          {artifacts?.preview.state === 'ready' || artifacts?.preview.state === 'opening' ? (
            <ArtifactPreviewControls
              artifacts={artifacts}
              onArtifactClose={onArtifactClose}
              onArtifactFullscreen={onArtifactFullscreen}
              onArtifactWindow={onArtifactWindow}
            />
          ) : null}
          {showOfficePreview ? (
            <OfficePreviewAdapter fileName={officeName} filePath={stageFilePath} sheets={req.sheets} pdfSrc={req.pdfSrc} />
          ) : null}
          {selectedArtifact !== undefined ? (
            <div
              className="artifact-card"
              draggable={Boolean(stageFilePath)}
              onDragStart={(event) => {
                if (!stageFilePath) return
                event.dataTransfer?.setData('text/plain', stageFilePath)
                void triggerD97NativeFileAction('start-drag', stageFilePath)
              }}
            >
              <div className="artifact-card-title">
                <span className="artifact-name">{selectedArtifact.name}</span>
                <span className="artifact-kind">{artifactKindLabel(selectedArtifact.kind) ?? '文件'}</span>
              </div>
              <div className="artifact-card-meta">
                {selectedArtifact.state === 'ready' ? '可预览交付物' : selectedArtifact.state === 'absent' ? '已不在工作区' : '正在确认'}
                {selectedArtifact.preflight === undefined ? '' : ` · ${selectedArtifact.preflight.summary}`}
              </div>
              {onArtifactOpen !== undefined && selectedArtifact.state !== 'absent' ? (
                <div className="artifact-card-actions">
                  <button type="button" className="primary-button" onClick={() => { void onArtifactOpen(selectedArtifact.artifactId) }}>
                    加载预览
                  </button>
                  {onArtifactWindow !== undefined ? (
                    <button type="button" className="text-button" onClick={() => onArtifactWindow('open')}>
                      独立窗口
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="control-note" role="status">{req.summary ?? '当前暂无可预览的交付物。'}</p>
          )}
        </>
      )}
    </ArtifactStagePane>
  )
}

function useActiveStageKind(): ArtifactStageKind | null {
  const [kind, setKind] = useState<ArtifactStageKind | null>(() => getActiveStageRequest()?.kind ?? null)
  useEffect(() => {
    const sync = (): void => setKind(getActiveStageRequest()?.kind ?? null)
    const unsubscribe = subscribeActiveStageRequest((req) => setKind(req?.kind ?? null))
    const onStageChange = (event: Event): void => {
      const detail = (event as CustomEvent<{ readonly open?: boolean; readonly kind?: ArtifactStageKind | null } | undefined>).detail
      if (detail?.open === false) setKind(null)
      else if (detail?.open === true && detail.kind !== undefined) setKind(detail.kind)
      else sync()
    }
    window.addEventListener(STAGE_CHANGE_EVENT, onStageChange)
    return () => {
      unsubscribe()
      window.removeEventListener(STAGE_CHANGE_EVENT, onStageChange)
    }
  }, [])
  return kind
}

export interface WorkbenchThreadEntryProps {
  readonly kind: WorkbenchStageKind
  readonly title: string
  readonly subtitle?: string | undefined
  readonly summary: string
  readonly tone?: StatusDotTone | undefined
  readonly payload?: WorkbenchStagePayload | undefined
  readonly children: ReactNode
}

export function WorkbenchThreadEntry({
  kind, title, subtitle, summary, tone = 'success', payload, children,
}: WorkbenchThreadEntryProps): ReactNode {
  const activeStageKind = useActiveStageKind()
  const openedInStage = activeStageKind === kind
  return (
    <div className="workbench-thread-entry" data-workbench-kind={kind} data-in-stage={openedInStage ? 'true' : undefined}>
      <ArtifactTriggerCard
        kind={kind} title={title} subtitle={subtitle} summary={summary} tone={tone}
        ctaLabel={openedInStage ? '右侧舞台已展开' : '在右侧舞台打开'} payload={payload}
      />
      {openedInStage ? null : children}
    </div>
  )
}
