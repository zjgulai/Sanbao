import { receiptCode } from './composer/desktop-composer.js'
import { tokenLimitHintOf } from './composer/composer-hints.js'
import { SessionComposerSlot } from './session/session-composer-slot.js'
import { commitSessionTitle } from './session/session-title-edit.js'
import { homeMatterSections } from './matter/home-matter-sections.js'
export { MatterSection, WorkspacePage } from './workspace/workspace-and-matter-pages.js'
import { WorkspacePage } from './workspace/workspace-and-matter-pages.js'
export { ExtensionsPage, SearchPage } from './knowledge/monitor-and-search-pages.js'
import { ExtensionsPage, SearchOverlay } from './knowledge/monitor-and-search-pages.js'
import { ReadStatus, Sidebar, sidebarMatterGroups, workspaceSummaryOf, type DesktopAccountState } from './desktop-sidebar-shell.js'
import { useDesktopAttention } from './ui/sidebar-attention.js'
import { useAttentionDeepLink } from './session/use-attention-deeplink.js'
export type { DesktopAccountState }
import { HomeContent } from './desktop-home-content.js'
import { useQuickStart } from './composer/use-quick-start.js'
import { useComposerWorkspacePick } from './composer/composer-workspace-pick.js'
import { createSidebarMatterAction, createSidebarMatterBatch } from './matter/sidebar-matter-actions.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SAGE_LOGIN_PATH, SAGE_LOGOUT_PATH, SAGE_REQUEST_TIMEOUT_MS, type SageRuntimeStatus } from '../../contracts.js'
import { readDesktopBootstrapState, readDesktopState, type DesktopBootstrapRead, type DesktopRead } from './client/client.js'
import { selectDesktopMatter } from './matter/matter-selection.js'
import { restoreDesktopMatter } from './matter/matter-admin-actions.js'
import { mutateDesktopWorkspace } from './workspace/workspace-mutations.js'
import { Icon } from './ui/icons.js'
import { createDevicePreferencesController, type DevicePreferencesController } from './settings/device-preferences.js'
import { createInstanceCredentialController } from './settings/instance-credential.js'
import { createModelRoutesController } from './settings/model-routes.js'
import { createSettingsController } from './settings/settings-controller.js'
import { createExtensionsController } from './extensions/extensions-controller.js'
import { useHomeGuideFacts } from './settings/home-guide.js'
import { DesktopSettingsView, type SettingsPane } from './settings/settings-view.js'
import { useDesktopSession } from './session/session-controller.js'
import { describeControlRefusal, answerDesktopApproval, answerDesktopClarification, editPendingInput, editQueueItem, removePendingInput, removeQueueItem, revokeDesktopApprovalGrant, withdrawDesktopApproval, type SessionControlResult } from './session/session-controls.js'
import type { DesktopClarificationAnswer } from './session/session.js'
import { EXPERT_PRESET_BUNDLES } from '../../experts/expert-skill-bundles.js'
import { ExpertsPage, buildExpertAssignmentPrompt } from './experts/experts.js'
import { applyKnowledgeBasePick, syncExpertSessionSelections } from './experts/expert-kb-bridge.js'
import type { ExpertRecord } from '../../expert-registry.generated.js'
import { AutomationPage, KnowledgePage } from './knowledge/observed-pages.js'
import { explainRefusal } from './ui/reason-copy.js'
import { DESKTOP_COPY } from './ui/copy-catalog.js'
import { AllTasksEntry } from './session/all-tasks-entry.js'
import { MatterPartitionPage } from './matter/matter-partition-page.js'
import { ExpertNetworkPage, ExpertTeamsPage } from './experts/expert-teams-page.js'
import { NewExpertWizardPage } from './experts/new-expert-wizard-page.js'
import { OrchestrationPage } from './experts/orchestration-page.js'
import { buildTeamPlaybookDraft, deleteDesktopPlaybook, runDesktopPlaybook, saveDesktopPlaybook, updateDesktopPlaybook, type PlaybookDraft } from './experts/playbook-actions.js'
import { NotificationCenterPage } from './inbox/notification-center-page.js'
import { LoginPage } from './login-page.js'
import { OnboardingPage } from './settings/onboarding-page.js'
import { UsageBillingPage } from './settings/usage-billing-page.js'
import { DesktopSessionView } from './session/session-view.js'
import { stripInjectedUserContext } from './session/session-message-items.js'
import { handleShortcutKey } from './settings/settings-observed.js'
import { closeDesktopArtifact, openDesktopArtifact, retryDesktopArtifact, setDesktopArtifactFullscreen, setDesktopArtifactWindow } from './session/artifacts.js'
import { readDesktopJobOutput } from './session/jobs.js'
import { readDesktopTerminal } from './session/terminal.js'
import { observeDesktopArtifacts, type DesktopObserveOutcome } from './session/run-log.js'
import { openDesktopExternalLink } from './session/governance.js'
import { createDesktopPlan } from './session/plans.js'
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

// P7-O1: how long the desktop keeps re-reading the account after a login click, and how often.
// Bound mirrors the OIDC consent window (main-side OIDC_LOGIN_TIMEOUT_MS = 5 min); the poll only
// reads bootstrap, never fires login (ADR-0266 D4).
const ACCOUNT_CONVERGENCE_INTERVAL_MS = 2_000
const ACCOUNT_CONVERGENCE_MAX_ATTEMPTS = 150
// W2c (2026-11-20): the topline status chip's short labels. `runtime.message` stays the long
// form for state panels; a 11px chip needs the three-word answer, same terms.
const SHELL_RUNTIME_LABEL: Record<SageRuntimeStatus, string> = {
  ready: '已连接', recovering: '恢复中', unavailable: '未连接',
}

// Sanbao b861d04: ProductPages.tsx:31–36,73–75 and Controls.tsx:199–234.
// Keep the research desktop's structure, not its routes, fixtures or optimistic send/clear behavior.
import type { Page } from './desktop-home-content.js'
export function DesktopPage({
  readState = readDesktopState,
  readBootstrap = readDesktopBootstrapState,
  preferencesController: suppliedPreferencesController,
}: {
  readonly readState?: () => Promise<DesktopRead>
  readonly readBootstrap?: () => Promise<DesktopBootstrapRead>
  readonly preferencesController?: DevicePreferencesController
}): ReactNode {
  const [page, setPage] = useState<Page>('新任务'); const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null); const [searchOpen, setSearchOpen] = useState(false); const [focusTaskInput, setFocusTaskInput] = useState(0); const [openRailOrchestrationTick, setOpenRailOrchestrationTick] = useState(0)
  useEffect(() => { setSearchOpen(false) }, [page])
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
  const { state, session, draft, changeDraft, notice, setNotice, busy, uncertain, streamingText, streamingReasoning, streamPhase, refreshNow, retry, withdraw, actOnSession } = useDesktopSession(readState)
  const sessionRailShortcutRef = useRef(false)
  // ADR-0300: one action path for the artifact rail — the route answers, then the projection
  // is re-read; a refusal leaves the surface as-is (the card state still tells the truth).
  const runArtifactAction = (action: () => Promise<boolean>): Promise<boolean> => action().then((ok) => { refreshNow(); return ok })
  // ADR-0313: one session-control path — the route answers, the panel shows the outcome verbatim,
  // and every answer (recorded or refused) pulls the fresh projection so the lists reflect the
  // authoritative fold (a consumed item vanishes even when its own edit was refused).
  const runSessionControl = (action: () => Promise<SessionControlResult>): Promise<SessionControlResult> =>
    action().then((result) => { refreshNow(); return result })
  // Cold-archive reads. These are user-initiated only: no effect fetches history on mount,
  // because an unasked question must not look answered. The page holds the last answer so the
  // section survives a rail toggle; the section owns its own busy keys.
  const [runs, setRuns] = useState<DesktopRunOutcome | null>(null)
  const [anchors, setAnchors] = useState<DesktopAnchorOutcome | null>(null)
  const [selectedInputs] = useState<readonly DesktopSelectedRef[]>([])
  // Observing file changes is a fire-and-refresh: the route answers counts, and the cards
  // themselves arrive on the next state read. So the note reports the counts, then the
  // projection is re-read — the rail never invents a card the service did not confirm.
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
      // Append the older page only when both sides are real reads; any other answer replaces
      // the list so the surface never mixes a refusal with previously loaded rows.
      setRuns((previous) => outcome.kind === 'read' && previous !== null && previous.kind === 'read'
        ? { ...outcome, runs: [...previous.runs, ...outcome.runs] }
        : outcome)
      return outcome
    },
    onReadRunDetail: (runSeq: number) => readDesktopRunDetail(runSeq),
    onReadAnchors: async () => {
      const outcome = await readDesktopAnchors()
      setAnchors(outcome)
      return outcome
    },
    onLocateAnchor: (runSeq: number) => locateDesktopAnchor(runSeq),
    onSelectInput: (kind: 'skill' | 'plugin', ref: string) => selectDesktopInput({ kind, ref }),
    onClearInput: (kind: 'skill' | 'plugin', ref?: string) => clearDesktopInput(kind, ref),
  }
  // W2b: one home-row opener for 需要你处理 / 进行中 / 继续已有事项 — same select-then-refresh
  // contract they already shared by copy-paste; a non-read state simply has no generation.
  const openMatterFromHome = (matterRef: string): void => {
    if (state.kind !== 'read') return
    const gen = state.activeContext?.contextGeneration ?? null
    if (gen === null) return
    void selectDesktopMatter(matterRef, gen).then((outcome) => {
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
  const [accountRead, setAccountRead] = useState<DesktopBootstrapRead | { readonly kind: 'loading' }>({ kind: 'loading' })
  // ADR-0449: quick start only when the account is signed in and there is genuinely no active matter;
  // blocked / malformed / signed-out reads keep the session controller's own named refusals.
  // F-002 (2026-11-10 desktop audit): the sidebar「新任务」must always open the task composer, even when a
  // matter is active. `composeNew` holds that intent until a (new) session is selected.
  const [composeNew, setComposeNew] = useState(false)
  const [pendingKbIds, setPendingKbIds] = useState<readonly string[]>([])
  const [extensionsInitialTab, setExtensionsInitialTab] = useState<'插件' | '技能' | '连接器'>('插件')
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
    ...(selectedPresetId === undefined ? {} : { agentPreset: selectedPresetId }),
  })
  const sessionKey = session?.context.matterRef ?? null
  useEffect(() => { setComposeNew(false) }, [sessionKey])
  const [accountBusy, setAccountBusy] = useState(false)
  const [loginConverging, setLoginConverging] = useState(false)
  // S001: signed-out opens the designed login surface; 「以本机试用身份进入」 dismisses it for
  // this session only — the next cold start asks again, matching the Figma entry rule.
  const [trialEntry, setTrialEntry] = useState(false)
  // S002: the first-run guide gate rides the state poll — no extra request. 'loading' renders
  // the shell (the app must not blank on a state read); only a confirmed `completed:false`
  // swaps in the wizard; absent/unavailable slots keep the shell because a guide that cannot
  // persist must not block the product. `onboardingFinished` latches this session so a stale
  // pre-save poll cannot re-open the wizard after the user completed it.
  const [onboardingGate, setOnboardingGate] = useState<'loading' | 'show' | 'hide'>('loading')
  const [onboardingFinished, setOnboardingFinished] = useState(false)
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
  const [settingsInitialPane, setSettingsInitialPane] = useState<SettingsPane>('appearance')
  const refreshAccount = async () => {
    setAccountRead({ kind: 'loading' })
    const next = await readBootstrap().catch((): DesktopBootstrapRead => ({ kind: 'unavailable', code: null }))
    setAccountRead(next)
  }
  useEffect(() => { void refreshAccount() }, [readBootstrap])
  useEffect(() => {
    // D10 (frames 20/21/99): global shortcuts. G-then-I is modeless, so it must not fire while
    // the user is typing; 500 ms is the window the settings page documents for the sequence.
    const isEditable = (target: EventTarget | null): boolean => target instanceof HTMLElement
      && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
    let gPressedAt = 0
    const onGlobalKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.isComposing) return
      const snap = settingsController.snapshot()
      const customBindings = snap.read.kind === 'read' ? snap.read.value.shortcuts.bindings : []
      if (customBindings.length > 0 && handleShortcutKey(ev, customBindings, {
        openSettings: () => { setSettingsInitialPane('appearance'); setPage('账号与设置') },
        openShortcuts: () => { setSettingsInitialPane('shortcuts'); setPage('账号与设置') },
        newTask: () => { setComposeNew(true); setPage('新任务') },
        search: () => setSearchOpen(true),
        toggleLeftRail: () => document.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"], [aria-label="收起侧栏"]')?.click(),
        toggleOrchestration: () => { if (sessionRailShortcutRef.current) setOpenRailOrchestrationTick((n) => n + 1); else setPage('编排视图') },
      })) return
      const meta = ev.metaKey || ev.ctrlKey
      if (!meta && !ev.altKey) {
        if (isEditable(ev.target)) { gPressedAt = 0; return }
        const key = ev.key.toLowerCase()
        if (key === 'i' && gPressedAt !== 0 && Date.now() - gPressedAt <= 500) {
          ev.preventDefault()
          gPressedAt = 0
          setPage('收件')
          return
        }
        gPressedAt = key === 'g' ? Date.now() : 0
        return
      }
      if (!meta) return
      if (ev.shiftKey && ev.key.toLowerCase() === 't') {
        ev.preventDefault()
        setPage('全部任务')
      } else if (ev.shiftKey && ev.key.toLowerCase() === 'g') {
        ev.preventDefault()
        if (sessionRailShortcutRef.current) setOpenRailOrchestrationTick((n) => n + 1); else setPage('编排视图')
      } else if (ev.shiftKey && (ev.key === '?' || ev.key === '/')) {
        // 帮助菜单「Sage 帮助与诊断」通过 ⌘⇧/ 进入（ADR-0451）；必须排在 ⌘/ 之前。
        ev.preventDefault()
        setSettingsInitialPane('diagnostics')
        setPage('账号与设置')
      } else if (ev.key === '/') {
        ev.preventDefault()
        setSettingsInitialPane('shortcuts')
        setPage('账号与设置')
      } else if (ev.key.toLowerCase() === 'k') {
        ev.preventDefault()
        setSearchOpen(true)
      } else if (ev.key === ',') {
        ev.preventDefault()
        setSettingsInitialPane('appearance')
        setPage('账号与设置')
      } else if (ev.key.toLowerCase() === 'n') {
        ev.preventDefault()
        setComposeNew(true); setPage('新任务')
      } else if (ev.key === '\\') {
        ev.preventDefault()
        // ADR-0438 D9 / frame 102: at >=860 this toggles the sidebar's own collapsed state. Below
        // 860 the Sidebar component owns ⌘\ and widens the icon rail back to 256px instead.
        if (window.innerWidth >= 860) {
          document.querySelector<HTMLButtonElement>('[aria-label="展开侧栏"], [aria-label="收起侧栏"]')?.click()
        }
      }
    }
    window.addEventListener('keydown', onGlobalKey)
    return () => window.removeEventListener('keydown', onGlobalKey)
  }, [])
  // P7-O1: main's login route blocks on the whole browser consent flow, so the renderer's login
  // fetch is still in flight while the user is in the system browser — the account projection never
  // reaches `pending` in that window. The convergence poll therefore keys on INTENT (a login was
  // fired and has not resolved), not on an observed pending state: it re-reads the bootstrap
  // (read-only — never triggers login, ADR-0266 D4) until it flips to signed-in, then pulls the
  // authoritative state once. Bounded by a max attempt count; unmount or resolution stops it.
  useEffect(() => {
    if (!loginConverging) return undefined
    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1
      if (attempts > ACCOUNT_CONVERGENCE_MAX_ATTEMPTS) { clearInterval(timer); setLoginConverging(false); return }
      void readBootstrap()
        .then((next) => {
          if (next.kind === 'read') {
            setAccountRead(next)
            if (next.state.auth === 'signed-in') { clearInterval(timer); setLoginConverging(false); refreshNow() }
          }
        })
        .catch(() => undefined)
    }, ACCOUNT_CONVERGENCE_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [loginConverging, readBootstrap, refreshNow])
  // Display facts apply to the whole desktop, not only the Settings route. Reading at mount keeps
  // root theme/density tokens authoritative even when Settings has not been opened yet.
  useEffect(() => {
    const unsub = preferencesController.subscribe(setPreferencesSnapshot)
    void preferencesController.refresh()
    return unsub
  }, [preferencesController])
  // The two auth acts fire only from an explicit menu click. Login never changes what the
  // desktop already shows until the bootstrap re-read says so; logout withdraws immediately.
  const actOnAccount = async (action: 'login' | 'logout') => {
    if (accountBusy) return
    setAccountBusy(true)
    if (action === 'login') setLoginConverging(true)
    try {
      // P7-O1: the login route blocks on the full OIDC consent flow (OIDC_LOGIN_TIMEOUT_MS =
      // 5 min), so a 5 s client abort would cut every real login and mislabel it as "not
      // delivered". The login request therefore carries no client deadline — main's own login
      // timeout is the one deadline. Logout stays bounded by the request timeout.
      const response = await fetch(action === 'login' ? SAGE_LOGIN_PATH : SAGE_LOGOUT_PATH, {
        method: action === 'login' ? 'GET' : 'POST',
        cache: 'no-store',
        ...(action === 'login' ? {} : { signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) }),
      })
      const receipt: unknown = await response.json().catch(() => undefined)
      if (action === 'login') {
        // Main answers a failed login with HTTP 200 + a named code, so `response.ok` alone would
        // read a refusal as success. Classify by the receipt: a named code is the honest refusal;
        // only the signed-in receipt (or a truly opaque ok) is "accepted".
        const code = receiptCode(receipt)
        if (code !== null) {
          setLoginConverging(false)
          setNotice(explainRefusal('登录未受理', code, '本地状态未改变。'))
        } else if (receipt !== null && typeof receipt === 'object'
          && (receipt as { readonly auth?: unknown }).auth === 'signed-in') {
          // DEF-AUTH-01: a signed-in receipt is not proof the bootstrap read already says so — the
          // one refresh in `finally` can still land before the projection settles (or return a
          // stale signed-out). Keep converging; the poll clears itself on the first signed-in read.
          setNotice('登录成功；正在同步状态。')
          withdraw()
        } else {
          setLoginConverging(false)
          setNotice('登录请求已发出；完成情况以系统浏览器为准，状态将自动收敛。')
        }
      } else if (response.ok && receipt !== null && typeof receipt === 'object'
        && (receipt as { readonly auth?: unknown }).auth === 'signed-out') {
        setNotice('已退出登录；本地状态已撤回。')
        withdraw()
      } else {
        setNotice('退出未确认；状态以重新读取为准。')
      }
    } catch {
      // A reject means the request never reached main — say so and name the way forward;
      // the convergence refresh in `finally` still settles the account read.
      setNotice('登录请求没有送达：本机服务可能还没就绪。请稍后重试，或先以试用身份进入。')
    } finally {
      setAccountBusy(false)
      void refreshAccount()
    }
  }
  const navigate = (next: Page, settingsPane: SettingsPane = 'appearance') => {
    if (next === '新任务' && draft.length > 0) setNotice('草稿已保留；返回输入不会创建任务，也不会清空已有内容。')
    if (next === '新任务') setComposeNew(true)
    setSettingsInitialPane(settingsPane)
    setSelectedWorkspaceId(null)
    if (next === '搜索') { setSearchOpen(true); return }
    setSearchOpen(false); setPage(next)
    if (typeof document !== 'undefined') {
      const surface = document.querySelector<HTMLElement>('.product-surface')
      if (surface !== null) surface.scrollTop = 0
    }
    // A page that renders device-local data must not paint the PREVIOUS read forever: background
    // polling deliberately keeps the last projection so the session view is not unmounted every
    // couple of seconds (session-controller comment), which also means a switch into such a page
    // shows stale rows — measured 2026-10-26: after the collaboration store became unreadable,
    // switching to 协作 still showed the old count.
    //
    // Scoped to those pages on purpose. A blanket refresh-on-navigate would add a read to every
    // navigation, and several existing specs pin the exact read count around a navigate-then-act
    // sequence; widening the seam to satisfy them would be changing the instrument to fit the
    // measurement. Only the pages whose whole content is a device-local read pay for it.
    if (next === '协作' || next === '知识中心') refreshNow()
    if (next === '新任务' && accountRead.kind === 'read' && accountRead.state.auth === 'signed-in') refreshCatalog()
  }
  // The three lifecycle pages (收件 / 进行中 / 成果) share the search page's select-then-navigate
  // path: a roster row has to become the active matter before the session view can open it. The
  // generation is the CAS guard — a stale value is refused by the service rather than retried here.
  // F-018 (2026-11-10 desktop audit): selecting alone left the roster page unchanged, so「打开事项」
  // looked dead. A successful select now opens the task surface, which renders the session.
  const openMatterFromRoster = (matterRef: string): void => {
    const cas = state.kind === 'read' ? state.activeContext?.contextGeneration ?? null : null
    if (cas === null) { setNotice('事项上下文尚未就绪，暂不能打开该事项。'); return }
    void selectDesktopMatter(matterRef, cas).then((res) => {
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
  const availableWorkspaces = state.kind === 'read' && state.workspaces?.state === 'read'
    ? state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title }))
    : []
  const taskSurface = page === '新任务'
  const composerSurface = taskSurface
  const prefVals = preferencesSnapshot.read.kind === 'read' ? preferencesSnapshot.read.value.requested : undefined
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
  // S001: the signed-out front door replaces the whole shell — the Figma frame has no sidebar.
  // 'loading' and 'unavailable' bootstrap reads keep the shell: a failed account read must not
  // masquerade as signed-out and trap the user on a login page.
  if (accountRead.kind === 'read' && accountRead.state.auth === 'signed-out' && !trialEntry) {
    return <LoginPage busy={accountBusy || loginConverging} notice={notice}
      onLogin={() => { void actOnAccount('login') }}
      onTrial={() => setTrialEntry(true)} />
  }
  // S002: first-run guide after entry (login or trial); 'loading' keeps the shell, only a
  // confirmed incomplete read swaps in the wizard.
  if (onboardingGate === 'show') {
    return <OnboardingPage controller={settingsController} preferences={preferencesController} credential={credentialController}
      onFinished={() => { setOnboardingFinished(true); setOnboardingGate('hide') }} onConfigureModels={() => navigate('账号与设置', 'models')} />
  }
  return <div className="sage-desktop product-window" data-desktop-read={state.kind} data-content-width={prefVals?.contentWidth ?? 'standard'} data-font-style={prefVals?.fontStyle ?? 'sans'} data-terminal-theme={prefVals?.terminalTheme ?? 'follow'} data-icon-appearance={prefVals?.iconAppearance ?? 'system'} data-file-icons={prefVals?.fileIcons ?? 'product'} data-sage-language={prefVals?.language ?? 'zh'}>
    <Sidebar page={page} navigate={navigate} account={{ read: accountRead, busy: accountBusy, onAction: actOnAccount, onRefresh: refreshAccount }} preferences={preferencesController} searchTrigger={searchTrigger} {...(boundWorkspace.bound ? { workspaceId: boundWorkspace.workspaceId } : {})} {...(boundWorkspaceTitle === undefined ? {} : { workspaceTitle: boundWorkspaceTitle })} {...(state.kind === 'read' && state.monitor !== undefined ? { monitor: state.monitor } : {})} {...(state.kind === 'read' && state.readoutDiagnostics !== undefined ? { diagnostics: state.readoutDiagnostics } : {})} onOpenUsage={() => navigate('用量与账单')} {...(state.kind === 'read' && state.matterList?.state === 'read' ? { inboxCount: state.matterList.counts.action, inProgressCount: state.matterList.counts.inProgress } : {})} attention={attention} onSelectAttention={onSelectAttention} {...(sidebarGroups === undefined ? {} : { matterGroups: sidebarGroups })} {...(sidebarOpenMatter === undefined ? {} : { onOpenMatter: sidebarOpenMatter })} onOpenWorkspace={(workspaceId) => { setSelectedWorkspaceId(workspaceId); setSearchOpen(false); setPage('工作区') }}
      onWorkspaceMutate={async (request) => { const outcome = await mutateDesktopWorkspace(request); if (outcome.state === 'settled') refreshNow(); return outcome }}
      onNewInWorkspace={(_wsKey, label) => { setComposeNew(true); setNotice(`已定位工作区「${label}」，输入目标后即可开始。`); setPage('新任务') }}
      onMatterAction={createSidebarMatterAction(refreshNow)} onMatterBatch={createSidebarMatterBatch(refreshNow)} />
    <main className="product-surface" aria-label="Sage 桌面">
      <div className="home-page">
        {/* Frame 61 puts the bell at the page's top-right, outside the sidebar — the notification
            centre is not a navigation destination. It stays visible on every page so a pending
            item is never hidden behind whichever page happens to be open. */}
        <div className="shell-topline">
          {state.kind === 'read'
            ? <button type="button" className="shell-status" data-runtime={state.runtime.status}
                aria-label={`运行状态：${SHELL_RUNTIME_LABEL[state.runtime.status]}`}
                title={state.runtime.message}
                onClick={() => { setSettingsInitialPane('diagnostics'); setPage('账号与设置') }}>
                <span className="shell-status-dot" aria-hidden="true" />
                {SHELL_RUNTIME_LABEL[state.runtime.status]}
              </button>
            : null}
          <button type="button" className="icon-button" aria-label="通知中心"
            aria-current={page === '通知中心' ? 'page' : undefined}
            onClick={() => navigate('通知中心')}><Icon name="bell" size={16} />
            {/* R10: the badge is a projection of the same items the page lists — zero unread
                renders nothing, so the red dot can never promise a notification that is not there. */}
            {state.kind === 'read' && state.notifications?.state === 'read' && state.notifications.unread > 0
              ? <span className="sidebar-badge" aria-label={`未读通知 ${String(state.notifications.unread)}`}>{state.notifications.unread}</span>
              : null}
          </button>
        </div>
        {composerSurface ? <ReadStatus state={state} retry={retry} busy={busy} /> : null}
        {taskSurface
          ? (session === undefined || composing ? <HomeContent suggest={suggest}
              {...(credentialGuide === undefined ? {} : { credentialGuide })}
              {...(quickStartView === undefined ? {} : { quickStart: quickStartView })}
              {...(onboardingProfile === undefined ? {} : { onboardingProfile })}
              {...homeMatterSections(state, () => setPage('收件'), () => setPage('进行中'), openMatterFromHome)} />
            : <DesktopSessionView title={session.title} execution={session.execution} lastTurnEnd={session.lastTurnEnd}
              paused={session.paused} streamBroken={session.streamBroken} messages={session.messages}
              turns={session.turns}
              {...(session.messageEditableRefs === undefined ? {} : { messageEditableRefs: session.messageEditableRefs })}
              {...(session.sessionEdits === undefined ? {} : { sessionEdits: session.sessionEdits })}
              {...(session.messageFlags === undefined ? {} : { messageFlags: session.messageFlags })}
              {...(state.kind === 'read' && state.runtimeCapabilities?.state === 'read' && state.runtimeCapabilities.companionBrowserEnabled ? { companionBrowserEnabled: true } : {})}
              onMessageFlagsChanged={() => refreshNow()}
              {...(session.replyError === undefined ? {} : { replyError: session.replyError })}
              {...(session.lastCommand === null ? {} : { lastCommand: session.lastCommand })}
              streaming={streamingText} streamPhase={streamPhase} streamingReasoning={streamingReasoning} dockInComposer={true} openRailOrchestrationTick={openRailOrchestrationTick} currentDraft={draft} localTokenWarning={state.kind === 'read' ? tokenLimitHintOf(state.localTokenLimits) : null} {...((r) => r.kind === 'read' ? { promptSuggestionsEnabled: r.value.general.promptSuggestions !== false } : {})(settingsController.snapshot().read)}
              turnProcess={session.turnProcess}
              approvals={session.approvals}
              clarifications={session.clarifications}
              modelQueue={session.modelQueue}
              pending={session.pending}
              queue={session.queue}
              terminal={session.terminal}
              jobs={session.jobs}
              toolResults={session.toolResults}
              sideChats={session.sideChats}
              matterRef={session.context.matterRef}
              sessionId={session.context.sessionId} agentPreset={session.agentPreset ?? (state.kind === 'read' ? state.inputSelections?.activePresetId ?? null : null) ?? activeExpert?.id ?? null}
              onTitleCommit={async (nextTitle) => { const outcome = await commitSessionTitle(session.context.matterRef, nextTitle); if (outcome.ok) refreshNow(); return outcome }}
              onSideChatChanged={() => refreshNow()}
              {...(state.kind === 'read' && state.reviews !== undefined ? { reviews: state.reviews, onReviewsChanged: () => refreshNow() } : {})}
              {...(boundWorkspace.bound ? { workspace: { title: boundWorkspace.title, path: boundWorkspace.path } } : {})}
              onApprovalAnswer={(requestId, outcome, grantScopes) => runSessionControl(() => answerDesktopApproval(session.context.matterRef, requestId, outcome, grantScopes))}
              onApprovalWithdraw={(requestId) => runSessionControl(() => withdrawDesktopApproval(session.context.matterRef, requestId))}
              onGrantRevoke={(grantId) => runSessionControl(() => revokeDesktopApprovalGrant(session.context.matterRef, grantId))}
              workspaceRoot={session.context.workspaceRoot}
              onClarificationAnswer={(requestId, answers: readonly DesktopClarificationAnswer[]) => runSessionControl(() => answerDesktopClarification(session.context.matterRef, requestId, answers))}
              onPendingChange={(action) => runSessionControl(() => action.kind === 'edit' ? editPendingInput(action.itemId, action.text) : removePendingInput(action.itemId))}
              onQueueChange={(action) => runSessionControl(() => action.kind === 'edit' ? editQueueItem(action.itemId, action.text) : removeQueueItem(action.itemId))}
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
              onRetryTurn={(promptText) => {
                changeDraft(stripInjectedUserContext(promptText).displayUserText)
                void actOnSession('send')
              }}
              onConfigureModels={() => navigate('账号与设置', 'models')}
              onOpenOrchestration={() => navigate('编排视图')}
              {...archive} />)
          : page === '专家'
            ? <ExpertsPage {...(expertRoster === undefined ? {} : { expertRoster })} {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} onKnowledgeChanged={refreshNow} onOpenConnectorSetup={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }} onOpenTeams={() => navigate('专家团队')} onOpenNetwork={() => navigate('专家协作网络')} onCreateExpert={() => navigate('新建专家')} onAskAssistant={() => { setComposeNew(true); setPage('新任务') }} initialExpertId={initialExpertId} onConsumedInitialExpert={() => setInitialExpertId(null)} onStartChat={(expert, promptText, _presetId, boundBaseIds) => {
              setActiveExpert(expert)
              changeDraft(draft.trim() === '' ? promptText : `${draft}\n${promptText}`)
              syncExpertSessionSelections({ hasSession: session !== undefined, expert, promptText, ...(boundBaseIds === undefined ? {} : { boundBaseIds }), setPendingKbIds, refreshNow })
              setNotice(`已选择专家「${expert.alias}（${expert.title}）」，交办目标已填入草稿，确认后可发送。`)
              // F-013 (2026-11-11 desktop audit, user decision A): 与 X 对话 opens a NEW matter —
              // composeNew keeps the task surface on HomeContent so send walks the quick-start
              // chain instead of landing inside the current active session.
              { setComposeNew(true); setPage('新任务') }
            }}
            onStartDeliverableWorkflow={(expert, wf) => {
              setActiveExpert(expert)
              const fullBlock = `${buildExpertAssignmentPrompt(expert)}\n\n【标准三步计划：${wf.planTitle}】\n${wf.planSteps.join('\n')}\n\n【交付物模板：${wf.deliverableName}】\n${wf.deliverableTemplate}`
              changeDraft(draft.trim() === '' ? fullBlock : `${draft}\n\n${fullBlock}`)
              const bundle = EXPERT_PRESET_BUNDLES[expert.id]
              if (session !== undefined && bundle !== undefined && bundle.coreSkills.length > 0) {
                void selectDesktopInput({ kind: 'skill', ref: bundle.coreSkills[0]! })
              }
              if (session !== undefined) {
                void createDesktopPlan({ matterRef: session.context.matterRef, title: wf.planTitle, steps: [...wf.planSteps] }).then(() => refreshNow())
              }
              setNotice(`已加载专家「${expert.alias}」的三步交付计划与标准产物模板「${wf.deliverableName}」。`)
              { setComposeNew(false); setPage('新任务') }
            }} />
          : page === '扩展'
            ? <ExtensionsPage controller={extensionsController} initialTab={extensionsInitialTab} onKnowledgeChanged={refreshNow} onCreateViaChat={(extKind) => {
              const prompt = extKind === '技能' ? '请协助我创建一个新的本机技能包（包含标准 frontmatter 与触发条件说明的 SKILL.md），目标场景是：' : '请协助我梳理本机插件扩展需求与接口方案，目标场景是：'
              changeDraft(draft.trim() === '' ? prompt : `${draft}\n${prompt}`); setNotice(`已填入${extKind}创建引导草稿，补充目标场景后即可发送。`); setComposeNew(true); setPage('新任务')
            }} onUseSkill={(skill) => {
              const snippet = `[/skill:${skill.id}] 请使用「${skill.title}」技能（${skill.summary ?? ''}）处理以下任务：`
              changeDraft(draft.trim() === '' ? snippet : `${draft}\n${snippet}`)
              if (session !== undefined) void selectDesktopInput({ kind: 'skill', ref: skill.id }).then(() => refreshNow())
              setNotice(`已加载技能「${skill.title}」，补充具体任务后即可发送。`); setComposeNew(false); setPage('新任务')
            }} />
          : page === '知识中心'
            ? <KnowledgePage
              onKnowledgeChanged={refreshNow}
              onOpenConnectors={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
              onUseKnowledgeBase={(base) => {
                applyKnowledgeBasePick({ base, hasSession: session !== undefined && !composing, draft, changeDraft, setNotice, setPendingKbIds, refreshNow })
                { setComposeNew(false); setPage('新任务') }
              }}
              {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
              {...(state.kind === 'read' && state.workspaces !== undefined && state.workspaces.state === 'read'
                ? { workspaces: state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title })) }
                : {})}
              />
          : page === '收件'
            ? <MatterPartitionPage page="action" title="收件"
              note="外部渠道里需要处理的消息，会自动整理成待办。"
              list={state.kind === 'read' ? state.matterList : undefined}
              navigate={navigate} onRetry={retry}
              {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
                ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
                : {})} />
          : page === '进行中'
            ? <MatterPartitionPage page="in-progress" title="进行中"
              note="你交办的事进展如何；需要你决定的事项在收件中。"
              list={state.kind === 'read' ? state.matterList : undefined}
              navigate={navigate} onRetry={retry}
              {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
                ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
                : {})} />
          : page === '成果'
            ? <MatterPartitionPage page="acceptance" title="成果"
              note="已有候选成果、等待验收的事项。"
              list={state.kind === 'read' ? state.matterList : undefined}
              artifacts={state.kind === 'read' ? state.artifacts : undefined} activeMatterTitle={session?.title ?? null} onOpenArtifact={(id) => { void runArtifactAction(() => openDesktopArtifact(id)); setPage('新任务') }} onArtifactRestored={() => refreshNow()}
              navigate={navigate} onRetry={retry}
              {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
                ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
                : {})} />
          : page === '专家团队'
            ? <ExpertTeamsPage
              onBack={() => navigate('专家')}
              onOpenExpert={(expert) => { setInitialExpertId(expert.id); setPage('专家') }}
              onStartTeamChat={(team) => {
                const tag = `[@team:${team.teamId}] @团队:${team.name} `
                changeDraft(draft.trim() === '' ? tag : `${tag}${draft}`)
                setNotice(`已载入协同团队「${team.name}」（${String(team.memberRefs.length)} 位成员），输入目标后即可交办。`)
                setComposeNew(true); setPage('新任务')
              }}
              onConvertTeamToPlaybook={(team, members) => {
                setPendingPlaybookDraft(buildTeamPlaybookDraft(team, members))
                setPage('编排视图')
              }} />
          : page === '专家协作网络'
            ? <ExpertNetworkPage onBack={() => navigate('专家')} onOpenExpert={(expert) => { setInitialExpertId(expert.id); setPage('专家') }} />
          : page === '新建专家'
            ? <NewExpertWizardPage onBack={() => navigate('专家')} />
          : page === '编排视图'
            ? <OrchestrationPage
              navigate={navigate}
              initialDraft={pendingPlaybookDraft}
              onConsumedDraft={() => setPendingPlaybookDraft(null)}
              {...(state.kind === 'read' && state.playbooks?.state === 'read' ? { playbooks: state.playbooks.playbooks } : {})}
              {...(state.kind === 'read' && state.playbookRuns !== undefined ? { playbookRuns: state.playbookRuns } : {})}
              {...(availableWorkspaces.length === 0 ? {} : { onRunPlaybook: (playbookRef: string) => runDesktopPlaybook(playbookRef, refreshNow) })}
              onSaved={(request) => saveDesktopPlaybook(request, refreshNow)}
              onUpdated={(request) => updateDesktopPlaybook(request, refreshNow)}
              onDeleted={(playbookRef) => deleteDesktopPlaybook(playbookRef, refreshNow)}
            />
          : page === '全部任务' || page === '协作'
            ? <AllTasksEntry state={state} initialTab={page === '协作' ? 'collaboration' : 'tasks'}
              navigate={navigate} onRetry={retry} onChanged={refreshNow}
              openMatter={openMatterFromRoster} onRestoreMatter={restoreMatterFromRoster}
              onCarryToSession={(collabText) => {
                changeDraft(draft.trim() === '' ? collabText : `${draft}\n${collabText}`)
                setNotice('已将协作项填入会话草稿，确认后可发送。')
                setComposeNew(false)
                setPage('新任务')
              }} />
          : page === '通知中心'
            ? <NotificationCenterPage list={state.kind === 'read' ? state.matterList : undefined} notifications={state.kind === 'read' ? state.notifications : undefined} navigate={navigate} onRefresh={refreshNow}
              {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
                ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
                : {})} />
          : page === '用量与账单'
            ? <UsageBillingPage usage={state.kind === 'read' ? state.usage : undefined} {...(state.kind === 'read' && state.usageTokens !== undefined ? { tokens: state.usageTokens } : {})} {...(state.kind === 'read' && state.localTokenLimits !== undefined ? { localTokenLimits: state.localTokenLimits } : {})} onRefreshState={() => { void refreshNow() }} navigate={navigate} settings={settingsController} />
          : page === '自动化'
            ? <AutomationPage onBack={() => navigate('新任务')} onOpenOrchestration={() => navigate('编排视图')}
              {...(state.kind === 'read' && state.workspaces !== undefined && state.workspaces.state === 'read'
                ? { workspaces: state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title })) }
                : {})}
              {...(state.kind === 'read' && state.playbooks?.state === 'read' ? { playbooks: state.playbooks.playbooks } : {})}
              {...(state.kind === 'read' && state.playbookRuns !== undefined ? { playbookRuns: state.playbookRuns } : {})}
              {...(state.kind === 'read' && state.automation !== undefined ? { automation: state.automation } : {})}
              {...(state.kind === 'read' && state.domain !== undefined ? { domain: state.domain } : {})}
              {...(state.kind === 'read' && state.scheduleCatalog !== undefined ? { schedule: state.scheduleCatalog } : {})}
              {...(state.kind === 'read' ? { scheduleMatterRef: state.activeContext?.state === 'active' ? state.activeContext.matterId : null } : {})}
              onAutomationChanged={() => { void refreshNow() }}
              {...(availableWorkspaces.length === 0 ? {} : { onRunPlaybook: (playbookRef: string) => runDesktopPlaybook(playbookRef, refreshNow) })} />
          : page === '工作区'
            ? <WorkspacePage state={state} retry={retry} refreshNow={refreshNow} navigate={navigate} selectedWorkspaceId={selectedWorkspaceId} onSelectWorkspace={setSelectedWorkspaceId} onOpenMatter={openMatterFromRoster} onEnterActiveSession={() => { setComposeNew(false); setPage('新任务') }} onNewTaskInWorkspace={(_wsKey, label) => { setComposeNew(true); setNotice(`已定位工作区「${label}」，输入目标后即可开始。`); setPage('新任务') }} />
            : page === '账号与设置'
                ? <DesktopSettingsView controller={preferencesController} credential={credentialController} modelRoutes={modelRoutesController} settings={settingsController} routeMetrics={state.kind === 'read' ? state.modelConfig?.routeMetrics ?? null : null} {...(state.kind === 'read' && state.modelConfig?.routing !== undefined ? { routing: state.modelConfig.routing } : {})}
                  initialPane={settingsInitialPane}
            {...(state.kind === 'read' && state.toolsCatalog !== undefined ? { toolsCatalog: state.toolsCatalog } : {})}
            {...(state.kind === 'read' && state.runtimeCapabilities !== undefined ? { runtimeCapabilities: state.runtimeCapabilities } : {})}
            {...(state.kind === 'read' && state.readoutDiagnostics !== undefined ? { diagnostics: state.readoutDiagnostics } : {})}
            onBack={() => navigate('新任务')} onNavigatePage={(target) => navigate(target)}
            {...(accountRead.kind === 'read' ? { account: { auth: accountRead.state.auth, busy: accountBusy, onAction: actOnAccount, onRefresh: refreshAccount } } : {})} />
                : <section className="welcome-content outstanding-feature"><h1>{page}</h1><p>{DESKTOP_COPY.common.featureUnavailable}</p>
                  <button className="text-button" onClick={() => navigate('新任务')}>{DESKTOP_COPY.common.backHome}</button></section>}
        {composerSurface ? <SessionComposerSlot draft={draft} changeDraft={changeDraft} notice={notice} setNotice={setNotice} navigate={navigate}
          busy={busy} uncertain={uncertain} hasSession={session !== undefined && !composing}
          {...(session === undefined ? {} : { canSubmit: session.canSubmit, submitBlocked: session.submitBlocked ?? null })}
          executing={session?.execution === 'executing'} paused={session?.paused === true} contextUsage={session?.contextUsage ?? null} {...(state.kind === 'read' && state.localTokenLimits !== undefined ? { localTokenLimits: state.localTokenLimits } : {})} workspaceRoot={session?.context.workspaceRoot}
          approvals={session?.approvals ?? null} clarifications={session?.clarifications ?? null} {...(state.kind === 'read' && state.usage !== undefined ? { usage: state.usage } : {})} onOpenBilling={() => navigate('用量与账单')} onDockSettled={() => refreshNow()}
          {...(session === undefined ? {} : { onAnswerApproval: (requestId, outcome, grantScopes) => runSessionControl(() => answerDesktopApproval(session.context.matterRef, requestId, outcome, grantScopes)), onWithdrawApproval: (requestId) => runSessionControl(() => withdrawDesktopApproval(session.context.matterRef, requestId)), onAnswerClarification: (requestId, answers: readonly DesktopClarificationAnswer[]) => runSessionControl(() => answerDesktopClarification(session.context.matterRef, requestId, answers)) })}
          onAction={(kind, actionOpts) => kind === 'send' && taskSurface && (session === undefined || composing) && canQuickStart ? beginQuickStart(draft) : actOnSession(kind, { ...(actionOpts ?? {}), ...(!expertLocked && selectedPresetId !== undefined ? { agentPreset: selectedPresetId } : {}) })}
          expertLocked={expertLocked} modelRoutesController={modelRoutesController} onConfigureModels={() => navigate('账号与设置', 'models')}
          {...(catalogDefault !== undefined ? { catalogDefault } : {})}
          {...(state.kind === 'read' && state.inputSelections !== undefined ? { inputSelections: state.inputSelections } : {})}
          {...(state.kind === 'read' && state.sessionPlanMode !== undefined ? { sessionPlanMode: state.sessionPlanMode } : {})}
          {...(state.kind === 'read' && state.attachments !== undefined ? { attachments: state.attachments } : {})}
          {...(state.kind === 'read' && state.artifacts !== undefined ? { observedArtifactCount: state.artifacts.cards.length } : {})}
          {...(session?.plans?.state === 'read' ? { acceptedPlanStepCount: session.plans.plans.filter((p) => p.state === 'accepted').reduce((acc, p) => acc + p.steps.length, 0) } : {})}
          {...(session === undefined ? {} : { matterRef: session.context.matterRef, queue: session.queue, sessionCommands: session.commands, sessionGoal: session.goal })} sessionColumn={taskSurface && session !== undefined && !composing}
          onAddWorkspace={workspacePick.addWorkspaceFolder} pendingWorkspace={workspacePick.pendingWorkspace} onClearWorkspacePick={workspacePick.clearWorkspacePick}
          activeExpert={activeExpert} {...(expertRoster === undefined ? {} : { expertRoster })} {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })} pendingKnowledgeBaseIds={pendingKbIds} onClearPendingKnowledgeBaseIds={() => setPendingKbIds([])}
          onClearExpert={() => setActiveExpert(null)} onPickExpert={(expert) => setActiveExpert(expert)} onRefreshState={() => refreshNow()} /> : null}
      </div>
      {searchOpen ? <SearchOverlay navigate={(next) => { setSearchOpen(false); navigate(next) }} onClose={() => { setSearchOpen(false); searchTrigger.current?.focus() }} onReturnToTask={() => { setSearchOpen(false); setPage('新任务'); setComposeNew(true); setFocusTaskInput(n => n + 1) }} restoreFocus={() => searchTrigger.current?.focus()} onOpenMatter={(targetMatterRef) => { setSearchOpen(false); openMatterFromRoster(targetMatterRef) }} federated={{ ...(state.kind === 'read' && state.readoutKnowledge !== undefined ? { readoutKnowledge: state.readoutKnowledge } : {}), ...(state.kind === 'read' && state.artifacts !== undefined ? { artifacts: state.artifacts } : {}), ...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {}), onRetrySource: () => refreshNow() }} /> : null}
    </main>
  </div>
}
