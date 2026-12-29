import { tokenLimitHintOf } from './composer/composer-hints.js'
import { SessionComposerSlot } from './session/session-composer-slot.js'
import { commitSessionTitle } from './session/session-title-edit.js'
import { homeMatterSections } from './matter/home-matter-sections.js'
export { MatterSection, WorkspacePage } from './workspace/workspace-and-matter-pages.js'
export { ExtensionsPage, SearchPage } from './knowledge/monitor-and-search-pages.js'
import { SearchPage, type ExtensionTab } from './knowledge/monitor-and-search-pages.js'
import { ReadStatus, Sidebar, sidebarMatterGroups, workspaceSummaryOf, type DesktopAccountState } from './desktop-sidebar-shell.js'
import { useDesktopAttention } from './ui/sidebar-attention.js'
import { PageHeaderZone0Context } from './ui/page-header.js'
import { hasActiveUpdaterState, ToplineUpdaterPill } from './ui/topline-updater-pill.js'
import { DesktopShellOverlays, Zone0ToplineControls } from './ui/desktop-shell-overlays.js'
import { useDesktopAccountAndLock } from './ui/use-desktop-account-and-lock.js'
import { useAttentionDeepLink } from './session/use-attention-deeplink.js'
import { useStoreAccessPlanDeepLink, type AccessPlanDeepLinkTrigger } from './extensions/use-access-plan-deeplink.js'
export type { DesktopAccountState }
import { HomeContent } from './desktop-home-content.js'
import { DesktopLocaleProvider, getDesktopCopy } from './ui/i18n.js'
import { isFeatureWired } from '../../feature-gate.js'
import { useQuickStart } from './composer/use-quick-start.js'
import { useComposerWorkspacePick } from './composer/composer-workspace-pick.js'
import { createSidebarMatterAction, createSidebarMatterBatch } from './matter/sidebar-matter-actions.js'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { SageRuntimeStatus } from '../../contracts.js'
import { openDesktopCloudWebsite, readDesktopBootstrapState, readDesktopState, selectDesktopBillingAccount, type DesktopBootstrapRead, type DesktopCloudWebsiteSection, type DesktopRead } from './client/client.js'
import { selectDesktopMatter } from './matter/matter-selection.js'
import { selectMatterWithCasRetry } from './matter/matter-open-cas.js'
import { restoreDesktopMatter } from './matter/matter-admin-actions.js'
import { mutateDesktopWorkspace } from './workspace/workspace-mutations.js'
import { createDevicePreferencesController, type DevicePreferencesController } from './settings/device-preferences.js'
import { createInstanceCredentialController } from './settings/instance-credential.js'
import { createModelRoutesController } from './settings/model-routes.js'
import { createSettingsController } from './settings/settings-controller.js'
import { readSessionWindowBag, writeSessionWindowBag } from './session/session-window-bag.js'
import { SAGE_TEXT_SCALES, type SageTextScale } from '../../../appservice/contracts.js'
import { createExtensionsController } from './extensions/extensions-controller.js'
import { useHomeGuideFacts } from './settings/home-guide.js'
import { type SettingsPane } from './settings/settings-view.js'
import { useDesktopSession } from './session/session-controller.js'
import { describeControlRefusal, answerDesktopApproval, answerDesktopClarification, editPendingInput, editQueueItem, expandConnectorKnowledgeScope, removePendingInput, removeQueueItem, revokeDesktopApprovalGrant, withdrawDesktopApproval, type SessionControlResult } from './session/session-controls.js'
import { prepareDesktopBusinessAction } from './session/session-business-actions.js'
import type { DesktopClarificationAnswer } from './session/session.js'
import { EXPERT_PRESET_BUNDLES } from '../../experts/expert-skill-bundles.js'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../expert-registry.generated.js'
import { explainRefusal } from './ui/reason-copy.js'
import { renderSecondaryDesktopPage, type DesktopAutomationSeed } from './ui/page-secondary-views.js'
import type { PlaybookDraft } from './experts/playbook-actions.js'
import { LoginPage } from './login-page.js'
import { OnboardingPage } from './settings/onboarding-page.js'
import { DesktopSessionView } from './session/session-view.js'
import { stripInjectedUserContext } from './session/session-message-items.js'
import { closeDesktopArtifact, openDesktopArtifact, retryDesktopArtifact, setDesktopArtifactFullscreen, setDesktopArtifactWindow } from './session/artifacts.js'
import { readDesktopJobOutput } from './session/jobs.js'
import { readDesktopTerminal } from './session/terminal.js'
import { observeDesktopArtifacts, type DesktopObserveOutcome } from './session/run-log.js'
import { openDesktopExternalLink } from './session/governance.js'
import {
  clearDesktopInput,
  locateDesktopAnchor,
  readDesktopAnchors,
  readDesktopRunDetail,
  readDesktopRuns,
  selectDesktopInput,
  type DesktopAnchorOutcome,
  type DesktopRunOutcome,
  type DesktopSelectedRef,
} from './session/session-family.js'

// W2c (2026-11-20): the topline status chip's short labels.
export const SHELL_RUNTIME_LABEL: Record<SageRuntimeStatus, string> = {
  ready: '已就绪', recovering: '恢复中', unavailable: '未连接',
}

export type DesktopShellGate = 'login' | 'onboarding' | 'shell'

function isDraftHintNotice(text: string): boolean {
  return text.includes('建议已填入草稿，尚未发送。')
    || text.includes('已将所选内容追加至当前草稿，尚未发送。')
    || text.includes('草稿已保留')
}

export function deriveDesktopShellGate(input: {
  readonly accountRead: DesktopBootstrapRead | { readonly kind: 'loading' }
  readonly trialEntry: boolean
  readonly onboardingGate: 'loading' | 'show' | 'hide'
}): DesktopShellGate {
  if (input.accountRead.kind === 'read' && input.accountRead.state.auth === 'signed-out' && !input.trialEntry) return 'login'
  if (input.onboardingGate === 'show') return 'onboarding'
  return 'shell'
}

// Sanbao b861d04: ProductPages.tsx:31–36,73–75 and Controls.tsx:199–234.
// Keep the research desktop's structure, not its routes, fixtures or optimistic send/clear behavior.
import { StartupSecurityGateModal, type StartupSecurityGateState } from './ui/startup-security-gate-modal.js'
import { useDesktopGlobalShortcuts } from './ui/use-desktop-global-shortcuts.js'
import type { Page } from './desktop-home-content.js'
export function DesktopPage({
  readState = readDesktopState,
  readBootstrap = readDesktopBootstrapState,
  preferencesController: suppliedPreferencesController,
  initialPage = '新任务',
  initialSettingsPane: suppliedInitialSettingsPane,
  startupSecurityGate: suppliedStartupGate,
  onPageChange,
}: {
  readonly readState?: () => Promise<DesktopRead>
  readonly readBootstrap?: () => Promise<DesktopBootstrapRead>
  readonly preferencesController?: DevicePreferencesController
  readonly initialPage?: Page
  readonly initialSettingsPane?: SettingsPane
  readonly startupSecurityGate?: StartupSecurityGateState | null
  readonly onPageChange?: (page: Page) => void
}): ReactNode {
  const [page, setPage] = useState<Page>(initialPage); const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null); const [searchOpen, setSearchOpen] = useState(false); const [focusTaskInput, setFocusTaskInput] = useState(0); const [openRailOrchestrationTick, setOpenRailOrchestrationTick] = useState(0)
  useEffect(() => { setSearchOpen(false) }, [page])
  useEffect(() => { onPageChange?.(page) }, [page, onPageChange])
  useEffect(() => { if (focusTaskInput > 0) document.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')?.focus({ preventScroll: true }) }, [focusTaskInput])
  const [activeExpert, setActiveExpert] = useState<ExpertRecord | null>(null)
  const [preferencesController] = useState(() => suppliedPreferencesController ?? createDevicePreferencesController())
  const [preferencesSnapshot, setPreferencesSnapshot] = useState(() => preferencesController.snapshot())
  // ADR-0334: the settings models pane consumes the credential card's narrow port.
  const [credentialController] = useState(() => createInstanceCredentialController())
  // ADR-0339: and the saved-model-routes controller for the compatible-provider flow.
  const [modelRoutesController] = useState(() => createModelRoutesController())
  // The local settings controller behind the settings panes' saves.
  const [settingsController] = useState(() => createSettingsController())
  // P04: the extensions store controller behind the installed-plugins tab.
  const [extensionsController] = useState(() => createExtensionsController())
  const { state, session, draft, changeDraft, notice, setNotice, busy, uncertain, online, staleOffline, pendingSend, settlingStale, streamingText, streamingReasoning, streamPhase, refreshNow, retry, withdraw, actOnSession, queueKnowledgeScopes, forgetQueueScope } = useDesktopSession(readState)
  const sessionRailShortcutRef = useRef(false)
  // ADR-0300: one action path for the artifact rail — the route answers, then the projection
  // is re-read; a refusal leaves the surface as-is (the card state still tells the truth).
  const runArtifactAction = (action: () => Promise<boolean>): Promise<boolean> => action().then((ok) => { refreshNow(); return ok })
  const runSessionControl = (action: () => Promise<SessionControlResult>): Promise<SessionControlResult> =>
    action().then((result) => { refreshNow(); return result })
  const [runs, setRuns] = useState<DesktopRunOutcome | null>(null)
  const [anchors, setAnchors] = useState<DesktopAnchorOutcome | null>(null)
  const [selectedInputs] = useState<readonly DesktopSelectedRef[]>([])
  const [observeBusy, setObserveBusy] = useState(false)
  const [observeNote, setObserveNote] = useState<string | null>(null)
  const activeMatterId = session?.context.matterRef ?? (state.kind === 'read' && state.activeContext?.state === 'active' ? state.activeContext.matterId : null)
  const prevMatterId = useRef<string | null>(activeMatterId)
  useEffect(() => {
    if (prevMatterId.current !== null && activeMatterId !== prevMatterId.current) {
      setActiveExpert(null)
      setRuns(null)
      setAnchors(null)
      setObserveNote(null)
    }
    prevMatterId.current = activeMatterId
  }, [activeMatterId])
  const runObserve = async (matterRef: string, workspaceRoot: string): Promise<DesktopObserveOutcome> => {
    if (observeBusy) return { kind: 'refused', code: 'observe-already-running' }
    setObserveBusy(true)
    setObserveNote(null)
    try {
      const outcome = await observeDesktopArtifacts(matterRef, workspaceRoot)
      if (outcome.kind === 'observed') {
        setObserveNote(`发现 ${String(outcome.observed)} 处文件变化，已同步 ${String(outcome.cards)} 个产物。`)
        refreshNow()
      } else if (outcome.kind === 'unknown') {
        setObserveNote('检查文件变化超时，请稍后重试。')
      } else {
        setObserveNote(explainRefusal('检查文件变化没成功', outcome.code, '当前产物列表未更新。'))
      }
      return outcome
    } finally {
      setObserveBusy(false)
    }
  }
  const archive = {
    runs,
    anchors,
    selectedInputs: state.kind === 'read' && state.inputSelections?.state === 'read' ? state.inputSelections.selected : selectedInputs,
    onReadRuns: async () => {
      const outcome = await readDesktopRuns()
      setRuns(outcome)
      return outcome
    },
    onMoreRuns: async (beforeSeq: number) => {
      const outcome = await readDesktopRuns(beforeSeq)
      setRuns((prev) => outcome.kind === 'read' && prev !== null && prev.kind === 'read' ? { ...outcome, runs: [...prev.runs, ...outcome.runs] } : outcome)
      return outcome
    },
    onReadRunDetail: (runSeq: number) => readDesktopRunDetail(runSeq),
    onReadAnchors: async () => { const outcome = await readDesktopAnchors(); setAnchors(outcome); return outcome },
    onLocateAnchor: (runSeq: number) => locateDesktopAnchor(runSeq),
    onSelectInput: (kind: 'skill' | 'plugin', ref: string) => selectDesktopInput({ kind, ref }),
    onClearInput: (kind: 'skill' | 'plugin', ref?: string) => clearDesktopInput(kind, ref),
  }
  const matterOpenSeqRef = useRef(0)
  const pageScrollMemoryRef = useRef<Map<Page, number>>(new Map())
  const openMatterFromHome = (matterRef: string): void => {
    if (state.kind !== 'read') return
    const gen = state.activeContext?.contextGeneration ?? null
    if (gen === null) return
    const seq = ++matterOpenSeqRef.current
    void selectDesktopMatter(matterRef, gen).then((outcome) => {
      if (seq !== matterOpenSeqRef.current) return
      if (outcome.state === 'selected') { setComposeNew(false); setNotice('已打开任务对话。'); refreshNow() }
      else if (outcome.state === 'refused') setNotice(explainRefusal('打不开这个任务', outcome.code))
    })
  }
  /**
   * Open one external link through main's controlled path. The renderer never decides whether a
   * scheme is safe: it submits the string and reports whatever main answers. A refusal keeps its
   * own code, so a blocked scheme reads differently from a network failure.
   */
  const runOpenExternal = (url: string) => {
    void openDesktopExternalLink(url).then((outcome) => {
      if (outcome.kind === 'opened') setNotice(`已在浏览器打开 ${outcome.target.host}`)
      else if (outcome.kind === 'unknown') setNotice('没确认链接是否打开，请再试一次。')
      else setNotice(explainRefusal('打不开这个链接', outcome.code))
    })
  }
  const {
    accountRead,
    accountBusy,
    loginConverging,
    refreshAccount,
    actOnAccount,
    workspaceLocked,
    workspaceLockReason,
    lockWorkspace,
    unlockWorkspace,
  } = useDesktopAccountAndLock({ readBootstrap, withdraw, refreshNow, setNotice, projectedWorkspaceLock: state.kind === 'read' && state.runtimeCapabilities?.state === 'read' ? state.runtimeCapabilities.workspaceLock : undefined })
  const [composeNew, setComposeNew] = useState(false)
  const [pendingKbIds, setPendingKbIds] = useState<readonly string[]>([])
  const [pendingKbExcludedIds, setPendingKbExcludedIds] = useState<readonly string[]>([])
  const clearPendingKb = () => { setPendingKbIds([]); setPendingKbExcludedIds([]) }
  const togglePendingKb = (baseId: string, nextSelected: boolean) => {
    if (nextSelected) {
      setPendingKbExcludedIds((prev) => prev.filter((id) => id !== baseId))
      setPendingKbIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
    } else {
      setPendingKbIds((prev) => prev.filter((id) => id !== baseId))
      setPendingKbExcludedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
    }
  }
  const [extensionsInitialTab, setExtensionsInitialTab] = useState<ExtensionTab>('扩展包')
  const [accessPlanTrigger, setAccessPlanTrigger] = useState<AccessPlanDeepLinkTrigger | null>(null)
  const [automationSeed, setAutomationSeed] = useState<DesktopAutomationSeed | null>(null)
  const [initialExpertId, setInitialExpertId] = useState<string | null>(null)
  const [pendingPlaybookDraft, setPendingPlaybookDraft] = useState<PlaybookDraft | null>(null)
  const composing = composeNew && page === '新任务'
  sessionRailShortcutRef.current = page === '新任务' && session !== undefined && !composing
  const canQuickStart = state.kind === 'read' && (state.activeContext?.state === 'inactive' || composing)
    && accountRead.kind === 'read' && accountRead.state.auth === 'signed-in'
  // C1: a directory picked via 资料→添加文件夹 becomes the next matter's default workspace
  // at kickoff — the session's cwd is fixed at creation, so the choice only counts pre-session.
  const selectedPresetId = activeExpert === null ? undefined : (EXPERT_PRESET_BUNDLES[activeExpert.id]?.presetId ?? activeExpert.id)
  const expertLocked = session !== undefined && !composing && session.context.sessionId !== null
  const workspacePick = useComposerWorkspacePick({ sessionActive: session !== undefined && !composing, setNotice })
  const { begin: beginQuickStart, view: quickStartView } = useQuickStart({
    state, session, actOnSession, refreshNow, setNotice,
    pendingWorkspace: workspacePick.pendingWorkspace, clearWorkspacePick: workspacePick.clearWorkspacePick,
    pendingKbIds, pendingKbExcludedIds, clearPendingKb,
    ...(selectedPresetId === undefined ? {} : { agentPreset: selectedPresetId }),
  })
  const sessionKey = session?.context.matterRef ?? null
  const noticeRef = useRef(notice)
  noticeRef.current = notice
  useEffect(() => {
    setComposeNew(false)
    if (sessionKey !== null && isDraftHintNotice(noticeRef.current)) setNotice('')
  }, [sessionKey])
  // S001: signed-out opens the designed login surface; trial enters for this session only.
  const [trialEntry, setTrialEntry] = useState(false)
  // S002: the first-run guide gate rides the state poll — no extra request. 'loading' renders
  // the shell (the app must not blank on a state read); only a confirmed `completed:false`
  // swaps in the wizard; absent/unavailable slots keep the shell because a guide that cannot
  // persist must not block the product. `onboardingFinished` latches this session so a stale
  // pre-save poll cannot re-open the wizard after the user completed it.
  const [onboardingGate, setOnboardingGate] = useState<'loading' | 'show' | 'hide'>('loading')
  const [onboardingFinished, setOnboardingFinished] = useState(false)
  const [firstAccountConfirmed, setFirstAccountConfirmed] = useState(false)
  const shellGate = deriveDesktopShellGate({ accountRead, trialEntry, onboardingGate })
  const shellGateRef = useRef<DesktopShellGate>(shellGate)
  shellGateRef.current = shellGate
  useEffect(() => { if (shellGate !== 'shell') setSearchOpen(false) }, [shellGate])
  useEffect(() => {
    if (onboardingFinished || state.kind !== 'read') return
    const slot = state.onboarding
    if (slot === undefined || slot.state === 'unavailable') {
      setOnboardingGate((gate) => gate === 'show' ? gate : 'hide')
      return
    }
    setOnboardingGate(slot.completed ? 'hide' : 'show')
  }, [state, onboardingFinished])
  // P7-O4 + TODO-A03: the catalog default label and the credential guide card share one catalog
  // read inside useHomeGuideFacts (mounted below with the other page facts); it fires only once
  // the desktop holds a real read AND the account is signed-in.
  // Settings deep link: 前往模型设置 opens Settings directly on the 模型 pane; ordinary
  // navigation resets the landing pane to 外观与显示.
  const [settingsInitialPane, setSettingsInitialPane] = useState<SettingsPane>(suppliedInitialSettingsPane ?? 'appearance')
  useEffect(() => { if (suppliedInitialSettingsPane !== undefined) setSettingsInitialPane(suppliedInitialSettingsPane) }, [suppliedInitialSettingsPane])
  const injectedStartupGate = suppliedStartupGate !== undefined
    ? suppliedStartupGate
    : (globalThis as { readonly __SAGE_STARTUP_SECURITY_GATE__?: StartupSecurityGateState | null }).__SAGE_STARTUP_SECURITY_GATE__ ?? null
  useDesktopGlobalShortcuts({
    settingsController,
    shellGateRef,
    sessionRailShortcutRef,
    setPage,
    setComposeNew,
    setSearchOpen,
    setSettingsInitialPane,
    setOpenRailOrchestrationTick,
  })
  // Display facts apply to the whole desktop, not only the Settings route. Reading at mount keeps
  // root theme/density tokens authoritative even when Settings has not been opened yet.
  useEffect(() => {
    const unsub = preferencesController.subscribe(setPreferencesSnapshot)
    void preferencesController.refresh()
    return unsub
  }, [preferencesController])
  // Wave 2 (ADR-0636): mirror Dynamic Type scale onto <html data-sage-text-scale> from session
  // cache and authoritative settings reads without issuing an extra mount request.
  useEffect(() => {
    const isScale = (v: unknown): v is SageTextScale => typeof v === 'string' && (SAGE_TEXT_SCALES as readonly string[]).includes(v)
    const cached = readSessionWindowBag().textScale
    if (typeof document !== 'undefined' && isScale(cached)) {
      document.documentElement.setAttribute('data-sage-text-scale', cached)
    }
    return settingsController.subscribe((snap) => {
      if (snap.read.kind !== 'read' || typeof document === 'undefined') return
      const scale = (snap.read.value.accessibility as { readonly textScale?: unknown } | undefined)?.textScale
      if (!isScale(scale)) return
      document.documentElement.setAttribute('data-sage-text-scale', scale)
      writeSessionWindowBag({ textScale: scale })
    })
  }, [settingsController])
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const surface = document.querySelector<HTMLElement>('.product-surface')
    const saved = pageScrollMemoryRef.current.get(page)
    if (saved !== undefined && surface !== null) surface.scrollTop = saved
    else if (surface !== null) surface.scrollTop = 0
  }, [page])
  const navigate = (next: Page, settingsPane: SettingsPane = 'appearance') => {
    if (next === '新任务' && draft.length > 0) setNotice('草稿已保留；返回输入不会创建任务，也不会清空已有内容。')
    else if (next === '新任务') setNotice('')
    if (next === '新任务') {
      setComposeNew(true)
      pageScrollMemoryRef.current.set('新任务', 0)
    }
    setSettingsInitialPane(settingsPane)
    setSelectedWorkspaceId(null)
    if (next === '搜索') { setSearchOpen(true); return }
    if (typeof document !== 'undefined') {
      const surface = document.querySelector<HTMLElement>('.product-surface')
      if (surface !== null) pageScrollMemoryRef.current.set(page, surface.scrollTop)
    }
    setSearchOpen(false); setPage(next)
    if (next === '协作' || next === '知识中心') refreshNow()
    if (next === '新任务' && accountRead.kind === 'read' && accountRead.state.auth === 'signed-in') refreshCatalog()
  }
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onOpenLedger = (): void => { navigateRef.current('用量与账单') }
    window.addEventListener('sage:open-usage-ledger', onOpenLedger)
    return () => { window.removeEventListener('sage:open-usage-ledger', onOpenLedger) }
  }, [])
  const openMatterFromRoster = (matterRef: string): void => {
    const cas = state.kind === 'read' ? state.activeContext?.contextGeneration ?? null : null
    if (cas === null) { setNotice('事项上下文尚未就绪，暂不能打开该事项。'); return }
    const seq = ++matterOpenSeqRef.current
    void selectMatterWithCasRetry({ matterRef, expectedGeneration: cas, readState }).then((res) => {
      if (seq !== matterOpenSeqRef.current) return
      refreshNow()
      if (res.state === 'selected') { setComposeNew(false); setPage('新任务') }
      else setNotice(describeControlRefusal(res.code) ?? '事项选择未完成，可重试。')
    })
  }
  const restoreMatterFromRoster = (matterRef: string): void => {
    void restoreDesktopMatter(matterRef).then((res) => {
      if (res.ok) { setNotice('已恢复归档任务。'); refreshNow() }
      else setNotice(describeControlRefusal(res.code) ?? explainRefusal('恢复任务未受理', res.code ?? 'unknown'))
    })
  }
  const suggest = (text: string, forceAppend = false) => {
    if (draft.length > 0) {
      if (!forceAppend) { setNotice('草稿已保留；建议不会覆盖已有内容。'); return }
      changeDraft(text.startsWith('/') ? text : `${draft}\n\n${text}`)
      setNotice('已将所选内容追加至当前草稿，尚未发送。')
      return
    }
    changeDraft(text)
    setNotice('建议已填入草稿，尚未发送。')
  }
  // P7-O3: one home for the bound workspace. The projection is read exactly once here; the
  // sidebar row, the composer chip and the home card all render from this same value.
  // `undefined` title means "not yet read" and each consumer renders its own named fallback —
  // never a literal baked into the read path.
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const boundWorkspace = workspaceSummaryOf(state)
  const boundWorkspaceTitle = boundWorkspace.bound ? boundWorkspace.title : undefined
  const attention = useDesktopAttention(state, accountRead.kind === 'read' && accountRead.state.auth === 'signed-in' && onboardingGate !== 'show')
  const onSelectAttention = useAttentionDeepLink({ openMatter: openMatterFromRoster, activeMatterRef: activeMatterId, onShowTaskSurface: () => { setComposeNew(false); setPage('新任务') } })
  useStoreAccessPlanDeepLink({
    shellReady: shellGate === 'shell' && (trialEntry || (accountRead.kind === 'read' && accountRead.state.auth === 'signed-in')),
    authLoading: accountRead.kind === 'loading' && !trialEntry,
    onFocusMarketWithPlan: (trigger) => { setSearchOpen(false); setExtensionsInitialTab('市场'); setAccessPlanTrigger(trigger); setPage('扩展') },
    onSignedOutPendingPlan: (planCode) => { setNotice(`已接收 Store 接入计划引用码 ${planCode}，请先登录 Sage 账号后继续核验与装配。`) },
  })
  const availableWorkspaces = state.kind === 'read' && state.workspaces?.state === 'read'
    ? state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title }))
    : []
  const taskSurface = page === '新任务'
  const composerSurface = taskSurface
  const prefVals = preferencesSnapshot.read.kind === 'read' ? preferencesSnapshot.read.value.requested : undefined
  const locale = prefVals?.language === 'en' && isFeatureWired('i18n.english-pack') ? 'en' : 'zh'
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
  }, [locale])
  // Frame 03 workspace tree: same matterList projection the roster pages read — one source.
  const sidebarGroups = state.kind === 'read' && state.matterList?.state === 'read'
    ? sidebarMatterGroups(state.matterList.items,
        state.workspaces?.state === 'read' ? state.workspaces.entries : undefined) : undefined
  const sidebarOpenMatter = state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration != null
    ? (matterRef: string) => openMatterFromRoster(matterRef) : undefined
  const expertRoster = state.kind === 'read' ? state.expertRoster : undefined
  const readoutKnowledge = state.kind === 'read' ? state.readoutKnowledge : undefined
  const homeGuideVisible = taskSurface && (session === undefined || composing)
  const { catalogDefault, credentialGuide, onboardingProfile, refreshCatalog } = useHomeGuideFacts({
    ready: state.kind === 'read',
    signedIn: accountRead.kind === 'read' && accountRead.state.auth === 'signed-in',
    guideVisible: homeGuideVisible,
    modelRoutes: modelRoutesController,
    credential: credentialController,
    settings: settingsController,
    onConfigureModels: () => navigate('账号与设置', 'models'),
  })
  if (injectedStartupGate !== null) {
    return <DesktopLocaleProvider locale={locale}><div className="sage-desktop product-window" data-desktop-read="blocked">
      <StartupSecurityGateModal
        code={injectedStartupGate.code}
        {...(injectedStartupGate.rootPath === undefined ? {} : { rootPath: injectedStartupGate.rootPath })}
        {...(injectedStartupGate.onConfirmBind === undefined ? {} : { onConfirmBind: injectedStartupGate.onConfirmBind })}
        {...(injectedStartupGate.onPickEmptyDir === undefined ? {} : { onPickEmptyDir: injectedStartupGate.onPickEmptyDir })}
        {...(injectedStartupGate.onSwitchDataDir === undefined ? {} : { onSwitchDataDir: injectedStartupGate.onSwitchDataDir })}
        {...(injectedStartupGate.onRevealDataRoot === undefined ? {} : { onRevealDataRoot: injectedStartupGate.onRevealDataRoot })}
        onExit={injectedStartupGate.onExit ?? (() => { if (typeof window !== 'undefined') window.close() })}
      />
    </div></DesktopLocaleProvider>
  }
  if (shellGate === 'login') {
    const usesLiveBootstrap = readBootstrap === readDesktopBootstrapState
    return <DesktopLocaleProvider locale={locale}><LoginPage busy={accountBusy || loginConverging} notice={notice}
      onLogin={() => { void actOnAccount('login') }}
      onLocalByok={() => { void actOnAccount('local-byok') }}
      trialAvailable={accountRead.kind === 'read' && accountRead.state.trialActive}
      onTrial={() => { setTrialEntry(true); if (usesLiveBootstrap) void actOnAccount('trial') }} /></DesktopLocaleProvider>
  }
  if (shellGate === 'onboarding') {
    return <DesktopLocaleProvider locale={locale}><OnboardingPage controller={settingsController} preferences={preferencesController} credential={credentialController}
      onFinished={() => { setOnboardingFinished(true); setOnboardingGate('hide') }} onConfigureModels={() => navigate('账号与设置', 'models')} /></DesktopLocaleProvider>
  }
  const readOnlyOffline = !online || staleOffline
  const sessionActiveView = taskSurface && session !== undefined && !composing
  const isMacElectron = typeof navigator !== 'undefined'
    && /Electron/i.test(navigator.userAgent)
    && /Mac/i.test(navigator.platform || navigator.userAgent)
  const isZone0PrimaryPage = !sessionActiveView && (
    page === '工作流' || page === '进行中' || page === '全部任务'
    || page === '收件' || page === '成果' || page === '专家'
    || page === '知识中心' || page === '扩展' || page === '自动化'
  )
  const activeUpdater = state.kind === 'read' ? state.readoutDiagnostics?.updater : undefined
  const showHomeUpdaterFloat = taskSurface && !sessionActiveView && hasActiveUpdaterState(activeUpdater)
  const settingsReadSnap = settingsController.snapshot().read
  const contextWarningPercent: 75 | 90 = settingsReadSnap.kind === 'read'
    ? (settingsReadSnap.value.usage.contextWarningPercent ?? 75)
    : 75
  const liveCtx = session?.contextUsage ?? (state.kind === 'read' && state.usageTokens?.state === 'read' ? state.usageTokens : null)
  const contextUsageRatio = liveCtx !== null && liveCtx.pressureTokens !== null && liveCtx.contextWindow !== null && liveCtx.contextWindow > 0
    ? Math.max(0, Math.min(100, Math.round((liveCtx.pressureTokens / liveCtx.contextWindow) * 100)))
    : null
  const zone0Controls = (
    <Zone0ToplineControls
      state={state}
      page={page}
      readOnlyOffline={readOnlyOffline}
      online={online}
      busy={busy}
      runtimeLabels={SHELL_RUNTIME_LABEL}
      retry={retry}
      onOpenAbout={() => { setSettingsInitialPane('about'); setPage('账号与设置') }}
      onOpenDiagnostics={() => { setSettingsInitialPane('diagnostics'); setPage('账号与设置') }}
      onOpenNotifications={() => navigate('通知中心')}
    />
  )
  const signedInOnline = accountRead.kind === 'read' && accountRead.state.auth === 'signed-in' && !accountBusy
  const sidebarMonitor = state.kind === 'read' && state.monitor !== undefined
    ? {
        ...state.monitor,
        cloudOnline: signedInOnline,
        ...(state.billingAccounts === undefined ? {} : { billingAccounts: state.billingAccounts }),
        ...(state.cloudBilling === undefined ? {} : { cloudBilling: state.cloudBilling }),
        onRefreshState: refreshNow,
      }
    : {
        state: 'unverified' as const,
        cloudOnline: signedInOnline,
        ...(state.kind === 'read' && state.billingAccounts !== undefined ? { billingAccounts: state.billingAccounts } : {}),
        ...(state.kind === 'read' && state.cloudBilling !== undefined ? { cloudBilling: state.cloudBilling } : {}),
        onRefreshState: refreshNow,
      }
  const newTaskInWorkspace = (wsId: string, label: string): void => {
    const wsEntry = state.kind === 'read' && state.workspaces?.state === 'read' ? state.workspaces.entries.find((e) => e.workspaceId === wsId) : undefined
    if (wsEntry !== undefined) workspacePick.selectWorkspace({ workspaceId: wsEntry.workspaceId, title: wsEntry.title, path: wsEntry.path })
    setComposeNew(true); setNotice(`已定位工作区「${wsEntry?.title ?? label}」，输入目标后即可开始。`); setPage('新任务')
  }
  return <DesktopLocaleProvider locale={locale}><div className="sage-desktop product-window" data-desktop-read={state.kind} data-network-online={online ? 'true' : 'false'} data-stale-offline={staleOffline ? 'true' : undefined} data-macos-traffic-lights={isMacElectron ? 'true' : undefined} data-content-width={prefVals?.contentWidth ?? 'standard'} data-font-style={prefVals?.fontStyle ?? 'sans'} data-terminal-theme={prefVals?.terminalTheme ?? 'follow'} data-icon-appearance={prefVals?.iconAppearance ?? 'system'} data-file-icons={prefVals?.fileIcons ?? 'product'} data-sage-language={prefVals?.language ?? 'zh'}>
    <Sidebar page={page} hasActiveMatter={sessionActiveView} navigate={navigate} account={{ read: accountRead, busy: accountBusy, onAction: actOnAccount, onRefresh: refreshAccount }} preferences={preferencesController} searchTrigger={searchTrigger} {...(boundWorkspace.bound ? { workspaceId: boundWorkspace.workspaceId } : {})} {...(boundWorkspaceTitle === undefined ? {} : { workspaceTitle: boundWorkspaceTitle })} monitor={sidebarMonitor} {...(state.kind === 'read' && state.readoutDiagnostics !== undefined ? { diagnostics: state.readoutDiagnostics } : {})} onOpenUsage={() => navigate('用量与账单')} onOpenSettingsPane={(pane) => { setSettingsInitialPane(pane); setPage('账号与设置') }} {...(state.kind === 'read' && state.matterList?.state === 'read' ? { inboxCount: state.matterList.counts.action, inProgressCount: state.matterList.counts.inProgress } : {})} attention={attention} onSelectAttention={onSelectAttention} {...(sidebarGroups === undefined ? {} : { matterGroups: sidebarGroups })} {...(sidebarOpenMatter === undefined ? {} : { onOpenMatter: sidebarOpenMatter })} onOpenWorkspace={(workspaceId) => { setSelectedWorkspaceId(workspaceId); setSearchOpen(false); setPage('工作区') }}
      onWorkspaceMutate={async (request) => { const outcome = await mutateDesktopWorkspace(request); if (outcome.state === 'settled') refreshNow(); return outcome }}
      onNewInWorkspace={newTaskInWorkspace}
      onMatterAction={createSidebarMatterAction(refreshNow)} onMatterBatch={createSidebarMatterBatch(refreshNow)} />
    <main className="product-surface" aria-label="Sage 桌面">
      <div className="home-page">
        {showHomeUpdaterFloat
          ? <div className="home-updater-float"><ToplineUpdaterPill updater={activeUpdater} onOpenAbout={() => { setSettingsInitialPane('about'); setPage('账号与设置') }} /></div>
          : null}
        {composerSurface ? <ReadStatus state={state} retry={retry} busy={busy} /> : null}
        {!composerSurface && notice !== ''
          ? <div className="sg-global-notice" role="status" aria-live="polite">
              <span>{notice}</span>
              <button type="button" className="text-button" aria-label="关闭提示" onClick={() => setNotice('')}>关闭</button>
            </div>
          : null}
        {taskSurface
          ? (session === undefined || composing ? <HomeContent suggest={suggest}
              {...(credentialGuide === undefined ? {} : { credentialGuide })}
              {...(quickStartView === undefined ? {} : { quickStart: quickStartView })}
              {...(onboardingProfile === undefined ? {} : { onboardingProfile })}
              {...homeMatterSections(state, () => setPage('收件'), () => setPage('进行中'), openMatterFromHome)} />
            : <DesktopSessionView title={session.title} execution={session.execution} lastTurnEnd={session.lastTurnEnd}
              paused={session.paused} streamBroken={session.streamBroken} readOnlyOffline={readOnlyOffline} onReconnect={retry} messages={session.messages}
              turns={session.turns}
              {...(session.messageEditableRefs === undefined ? {} : { messageEditableRefs: session.messageEditableRefs })}
              {...(session.sessionEdits === undefined ? {} : { sessionEdits: session.sessionEdits })}
              {...(session.messageFlags === undefined ? {} : { messageFlags: session.messageFlags })}
              {...(state.kind === 'read' && state.runtimeCapabilities?.state === 'read' && state.runtimeCapabilities.companionBrowserEnabled ? { companionBrowserEnabled: true } : {})}
              onMessageFlagsChanged={() => refreshNow()}
              {...(session.replyError === undefined ? {} : { replyError: session.replyError })}
              {...(session.lastCommand === null ? {} : { lastCommand: session.lastCommand })}
              streaming={streamingText} streamPhase={streamPhase} streamingReasoning={streamingReasoning} pendingSend={pendingSend} settlingStale={settlingStale} dockInComposer={true} openRailOrchestrationTick={openRailOrchestrationTick} currentDraft={draft} localTokenWarning={state.kind === 'read' ? tokenLimitHintOf(state.localTokenLimits, getDesktopCopy(locale)) : null} {...((r) => r.kind === 'read' ? { promptSuggestionsEnabled: r.value.general.promptSuggestions !== false, foldReplyProcess: r.value.general.foldReplyProcess !== false } : {})(settingsController.snapshot().read)}
              {...((() => {
                const mem = (globalThis as { readonly __SAGE_SESSION_MEMORY_HINTS__?: readonly string[] }).__SAGE_SESSION_MEMORY_HINTS__
                const rcpt = (globalThis as { readonly __SAGE_SESSION_NEW_MEMORY_RECEIPT__?: import('./session/session-memory-receipt-bar.js').NewMemoryReceipt | null }).__SAGE_SESSION_NEW_MEMORY_RECEIPT__
                return { ...(mem === undefined ? {} : { memoryHints: mem }), ...(rcpt === undefined ? {} : { newMemoryReceipt: rcpt }) }
              })())}
              turnProcess={session.turnProcess}
              approvals={session.approvals}
              clarifications={session.clarifications}
              modelQueue={session.modelQueue}
              pending={session.pending}
              queue={session.queue}
              queueKnowledgeScopes={queueKnowledgeScopes}
              terminal={session.terminal}
              jobs={session.jobs}
              toolResults={session.toolResults}
              {...(session.plans === undefined ? {} : { plans: session.plans, onPlansChanged: () => refreshNow() })}
              sideChats={session.sideChats}
              matterRef={session.context.matterRef}
              sessionId={session.context.sessionId} agentPreset={session.agentPreset ?? (state.kind === 'read' ? state.inputSelections?.activePresetId ?? null : null) ?? activeExpert?.id ?? null}
              onTitleCommit={async (nextTitle) => { const outcome = await commitSessionTitle(session.context.matterRef, nextTitle); if (outcome.ok) refreshNow(); return outcome }}
              onSideChatChanged={() => refreshNow()}
              {...(state.kind === 'read' && state.reviews !== undefined ? { reviews: state.reviews, onReviewsChanged: () => refreshNow() } : {})}
              {...(boundWorkspace.bound ? { workspace: { title: boundWorkspace.title, path: boundWorkspace.path } } : {})}
              onApprovalAnswer={(requestId, outcome, grantScopes, capabilityLease) => runSessionControl(() => answerDesktopApproval(session.context.matterRef, requestId, outcome, grantScopes, capabilityLease))}
              onApprovalWithdraw={(requestId) => runSessionControl(() => withdrawDesktopApproval(session.context.matterRef, requestId))}
              onGrantRevoke={(grantId) => runSessionControl(() => revokeDesktopApprovalGrant(session.context.matterRef, grantId))}
              workspaceRoot={session.context.workspaceRoot}
              onClarificationAnswer={(requestId, answers: readonly DesktopClarificationAnswer[]) => runSessionControl(() => answerDesktopClarification(session.context.matterRef, requestId, answers))}
              onPendingChange={(action) => runSessionControl(() => action.kind === 'edit' ? editPendingInput(action.itemId, action.text) : removePendingInput(action.itemId))}
              onQueueChange={(action) => runSessionControl(() => action.kind === 'edit' ? editQueueItem(action.itemId, action.text) : removeQueueItem(action.itemId)).then((result) => { if (result.ok && action.kind === 'remove') forgetQueueScope(action.itemId); return result })}
              onTerminalRead={(terminalId) => readDesktopTerminal(terminalId)}
              onJobRead={(jobId, range) => readDesktopJobOutput(jobId, range)}
              onVerifyQueue={() => refreshNow()}
              {...(state.kind === 'read' && state.artifacts !== undefined ? { artifacts: state.artifacts } : {})}
              {...(state.kind === 'read' && state.acceptance !== undefined ? { acceptance: state.acceptance, onAcceptanceChanged: () => refreshNow() } : {})}
              {...(state.kind === 'read' && state.attachments !== undefined ? { attachments: state.attachments } : {})}
              onArtifactOpen={(artifactId) => runArtifactAction(() => openDesktopArtifact(artifactId))}
              onArtifactRetry={() => runArtifactAction(retryDesktopArtifact)}
              onArtifactClose={() => runArtifactAction(closeDesktopArtifact)}
              onArtifactFullscreen={(on) => runArtifactAction(() => setDesktopArtifactFullscreen(on))}
              onArtifactWindow={(action) => runArtifactAction(() => setDesktopArtifactWindow(action))}
              observeBusy={observeBusy}
              observeNote={observeNote}
              {...(boundWorkspace.bound
                ? { onObserve: () => runObserve(session.context.matterRef, boundWorkspace.path) }
                : {})}
              onOpenExternal={(url) => runOpenExternal(url)}
              onSuggest={suggest}
              onBusinessAction={(action) => {
                void prepareDesktopBusinessAction(session.context.matterRef, action).then((result) => {
                  if (result.ok) {
                    setNotice('已进入待审批：状态待核定')
                    refreshNow()
                  } else {
                    setNotice(describeControlRefusal(result.code) ?? '该行动未进入审批：已拦截')
                  }
                })
              }}
              onRetryTurn={(promptText) => {
                changeDraft(stripInjectedUserContext(promptText).displayUserText)
                if (isDraftHintNotice(notice)) setNotice('')
                void actOnSession('send')
              }}
              onConfigureModels={() => navigate('账号与设置', 'models')} onStopExecution={() => { void actOnSession('stop') }}
              onOpenOrchestration={() => navigate('编排视图')}
              {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
              onOpenConnectors={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
              {...(state.kind === 'read' && state.usage !== undefined ? { usage: state.usage } : {})} onOpenBilling={() => navigate('用量与账单')}
              headerZone0={zone0Controls}
              contextWarningPercent={contextWarningPercent}
              contextUsageRatio={contextUsageRatio}
              contextUsage={session.contextUsage}
              expectedContextGeneration={state.kind === 'read' && state.activeContext !== undefined ? (state.activeContext.contextGeneration ?? 0) : 0}
              {...(boundWorkspace.bound ? { workspaceId: boundWorkspace.workspaceId } : {})}
              onPromoteMatterCreated={(newMatterRef, carriedSummary) => {
                const seq = ++matterOpenSeqRef.current; const expectedGeneration = state.kind === 'read' ? state.activeContext?.contextGeneration ?? null : null
                setComposeNew(false); setPage('新任务'); changeDraft(carriedSummary); setNotice('已将侧边追问转为独立任务并切换至新会话。'); refreshNow()
                void selectMatterWithCasRetry({ matterRef: newMatterRef, expectedGeneration, readState, preferReadFirst: true }).then((res) => {
                  if (seq !== matterOpenSeqRef.current) return
                  if (res.state === 'selected') refreshNow()
                  else setNotice(describeControlRefusal(res.code) ?? '事项选择未完成，可重试。')
                })
              }}
              billingQuoteBlock={state.kind === 'read' ? (state.billingAccounts?.activeQuoteBlock ?? null) : null}
              onSwitchPersonalAccount={() => {
                const personal = state.kind === 'read'
                  ? state.billingAccounts?.accounts.find((a) => a.kind === 'personal' && a.status === 'active')
                  : undefined
                if (personal === undefined) { navigate('用量与账单'); return }
                void selectDesktopBillingAccount({ accountId: personal.accountId, confirmInitial: true }).then((outcome) => {
                  if (outcome.ok) { refreshNow(); setNotice('已切换为个人计费账户。') }
                  else setNotice(explainRefusal('切换个人计费账户未完成', outcome.code))
                })
              }}
              onOpenWebsiteCredits={() => {
                const section: DesktopCloudWebsiteSection = state.kind === 'read' && state.billingAccounts?.activeQuoteBlock?.reason === 'enterprise_no_shared_seat'
                  ? 'enterprise-console'
                  : 'billing-credits'
                const label = section === 'enterprise-console' ? '官网企业控制台未能打开' : '官网加购页未能打开'
                void openDesktopCloudWebsite(section).then((outcome) => {
                  if (outcome.ok) setNotice('已请求在默认浏览器打开官网页面。')
                  else setNotice(explainRefusal(label, outcome.code))
                })
              }}
              {...archive} />)
          : page === '搜索'
            ? <SearchPage navigate={navigate} onClose={() => { setPage('新任务'); searchTrigger.current?.focus() }} onReturnToTask={() => { setPage('新任务'); setComposeNew(true); setFocusTaskInput((n) => n + 1) }} restoreFocus={() => searchTrigger.current?.focus()} onOpenMatter={openMatterFromRoster} federated={{ ...(state.kind === 'read' && state.readoutKnowledge !== undefined ? { readoutKnowledge: state.readoutKnowledge } : {}), ...(state.kind === 'read' && state.artifacts !== undefined ? { artifacts: state.artifacts } : {}), ...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {}), ...(state.kind === 'read' && state.workspaces?.state === 'read' ? { workspaces: state.workspaces.entries } : {}), onOpenWorkspace: (workspaceId) => { setSelectedWorkspaceId(workspaceId); setPage('工作区') }, onOpenExpert: (expertId) => { setInitialExpertId(expertId); setPage('专家') }, onOpenKnowledgeBase: () => setPage('知识中心'), onOpenArtifact: (artifactId) => { void runArtifactAction(() => openDesktopArtifact(artifactId)); setPage('新任务') }, onRetrySource: refreshNow }} />
            : <PageHeaderZone0Context.Provider value={isZone0PrimaryPage ? zone0Controls : null}>{renderSecondaryDesktopPage({
            page,
            state,
            session,
            draft,
            changeDraft,
            setNotice,
            navigate,
            setPage,
            setComposeNew,
            extensionsInitialTab,
            setExtensionsInitialTab,
            accessPlanTrigger,
            automationSeed,
            setAutomationSeed,
            initialExpertId,
            setInitialExpertId,
            setActiveExpert,
            setPendingKbIds,
            pendingPlaybookDraft,
            setPendingPlaybookDraft,
            selectedWorkspaceId,
            setSelectedWorkspaceId,
            availableWorkspaces,
            expertRoster,
            readoutKnowledge,
            refreshNow,
            retry,
            openMatterFromRoster,
            restoreMatterFromRoster,
            runArtifactAction,
            preferencesController,
            credentialController,
            modelRoutesController,
            settingsController,
            extensionsController,
            settingsInitialPane,
            accountRead,
            accountBusy,
            actOnAccount,
            refreshAccount,
            onLockWorkspace: () => lockWorkspace('manual'),
            onNewTaskInWorkspace: newTaskInWorkspace,
            ...(session === undefined ? {} : {
              onRevokeApprovalGrant: (grantId: string) => runSessionControl(() => revokeDesktopApprovalGrant(session.context.matterRef, grantId)),
            }),
          })}</PageHeaderZone0Context.Provider>}
        {composerSurface ? <SessionComposerSlot draft={draft} changeDraft={changeDraft} notice={notice} setNotice={setNotice} navigate={navigate}
          busy={busy} uncertain={uncertain} hasSession={session !== undefined && !composing}
          {...(session === undefined ? {} : { canSubmit: session.canSubmit && !readOnlyOffline, submitBlocked: readOnlyOffline ? 'stream-broken' : (session.submitBlocked ?? null) })}
          executing={session?.execution === 'executing'} paused={session?.paused === true} contextUsage={session?.contextUsage ?? null} {...(state.kind === 'read' && state.localTokenLimits !== undefined ? { localTokenLimits: state.localTokenLimits } : {})} workspaceRoot={session?.context.workspaceRoot}
          approvals={session?.approvals ?? null} clarifications={session?.clarifications ?? null} {...(state.kind === 'read' && state.usage !== undefined ? { usage: state.usage } : {})} onOpenBilling={() => navigate('用量与账单')} onDockSettled={() => refreshNow()}
          {...(session === undefined ? {} : { onAnswerApproval: (requestId, outcome, grantScopes, capabilityLease) => runSessionControl(() => answerDesktopApproval(session.context.matterRef, requestId, outcome, grantScopes, capabilityLease)), onWithdrawApproval: (requestId) => runSessionControl(() => withdrawDesktopApproval(session.context.matterRef, requestId)), onAnswerClarification: (requestId, answers: readonly DesktopClarificationAnswer[]) => runSessionControl(() => answerDesktopClarification(session.context.matterRef, requestId, answers)), onExpandKnowledgeScope: (connectorId) => expandConnectorKnowledgeScope(connectorId, readoutKnowledge) })}
          onAction={(kind, actionOpts) => {
            if (kind === 'send' && isDraftHintNotice(notice)) setNotice('')
            return kind === 'send' && taskSurface && (session === undefined || composing) && canQuickStart
              ? beginQuickStart(draft)
              : actOnSession(kind, { ...(actionOpts ?? {}), ...(!expertLocked && selectedPresetId !== undefined ? { agentPreset: selectedPresetId } : {}) })
          }}
          expertLocked={expertLocked} modelRoutesController={modelRoutesController} onConfigureModels={() => navigate('账号与设置', 'models')}
          {...(catalogDefault !== undefined ? { catalogDefault } : {})}
          {...(state.kind === 'read' && state.inputSelections !== undefined ? { inputSelections: state.inputSelections } : {})}
          {...(state.kind === 'read' && state.sessionPlanMode !== undefined ? { sessionPlanMode: state.sessionPlanMode } : {})}
          {...(state.kind === 'read' && state.attachments !== undefined ? { attachments: state.attachments } : {})}
          {...(state.kind === 'read' && state.artifacts !== undefined ? { observedArtifactCount: state.artifacts.cards.length } : {})}
          {...(session?.plans?.state === 'read' ? { acceptedPlanStepCount: session.plans.plans.filter((p) => p.state === 'accepted').reduce((acc, p) => acc + p.steps.length, 0) } : {})}
          {...(session === undefined ? {} : { matterRef: session.context.matterRef, queue: session.queue, sessionCommands: session.commands, sessionGoal: session.goal })} sessionColumn={taskSurface && session !== undefined && !composing}
          onAddWorkspace={workspacePick.addWorkspaceFolder} pendingWorkspace={workspacePick.pendingWorkspace} onClearWorkspacePick={workspacePick.clearWorkspacePick}
          activeExpert={activeExpert} {...(expertRoster === undefined ? {} : { expertRoster })} {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} pendingKnowledgeBaseIds={pendingKbIds} pendingKnowledgeExcludedBaseIds={pendingKbExcludedIds} onTogglePendingKnowledgeBase={togglePendingKb} onClearPendingKnowledgeBaseIds={clearPendingKb}
          onClearExpert={() => setActiveExpert(null)} onPickExpert={(expert) => setActiveExpert(expert)} onRefreshState={() => refreshNow()}
          {...(state.kind === 'read' && state.runtimeCapabilities?.state === 'read' ? { sandboxMode: state.runtimeCapabilities.sandboxMode } : {})}
          onOpenConnectors={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
          {...(session !== undefined && !composing ? { onForkWithSummary: () => { const summary = `【承接任务：${session.title}】\n${draft.trim()}`; setActiveExpert(null); setComposeNew(true); setPage('新任务'); changeDraft(summary); setNotice('已带摘要新建任务，可重新选择专家与工作区。'); setFocusTaskInput((n) => n + 1) } } : {})} /> : null}
      </div>
      <DesktopShellOverlays
        state={state}
        currentPage={page}
        searchOpen={searchOpen}
        setSearchOpen={setSearchOpen}
        searchTrigger={searchTrigger}
        navigate={navigate}
        setPage={setPage}
        setComposeNew={setComposeNew}
        setSelectedWorkspaceId={setSelectedWorkspaceId}
        setInitialExpertId={setInitialExpertId}
        setFocusTaskInput={setFocusTaskInput}
        setNotice={setNotice}
        openMatterFromRoster={openMatterFromRoster}
        openArtifactById={(artifactId) => { void runArtifactAction(() => openDesktopArtifact(artifactId)) }}
        refreshNow={refreshNow}
        {...(state.kind === 'read' && state.billingAccounts !== undefined ? { billingAccounts: state.billingAccounts } : {})}
        firstAccountConfirmed={firstAccountConfirmed}
        onConfirmFirstAccount={() => setFirstAccountConfirmed(true)}
        workspaceLocked={workspaceLocked}
        workspaceLockReason={workspaceLockReason}
        onUnlockWorkspace={unlockWorkspace}
        onOpenSettingsPane={(pane) => { setSettingsInitialPane(pane); setPage('账号与设置') }}
        onOpenFullSearch={() => { setSearchOpen(false); setPage('搜索') }}
        onInvokeCalculator={(prompt, expertId) => {
          setActiveExpert(EXPERT_REGISTRY.experts.find((e) => e.id === expertId) ?? null)
          setComposeNew(true); setPage('新任务'); changeDraft(prompt); setFocusTaskInput((n) => n + 1)
        }}
      />
    </main>
  </div></DesktopLocaleProvider>
}
