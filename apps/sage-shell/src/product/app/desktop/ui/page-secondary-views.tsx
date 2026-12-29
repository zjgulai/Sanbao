import type { ReactNode } from 'react'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopBootstrapRead, DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopReadState } from '../session/session-controller.js'
import type { Page } from '../desktop-home-content.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { applyKnowledgeBasePick, syncExpertSessionSelections } from '../experts/expert-kb-bridge.js'
import { ExpertsPage, buildExpertAssignmentPrompt } from '../experts/experts.js'
import { ExpertNetworkPage, ExpertTeamsPage } from '../experts/expert-teams-page.js'
import { NewExpertWizardPage } from '../experts/new-expert-wizard-page.js'
import { OrchestrationPage } from '../experts/orchestration-page.js'
import {
  buildTeamPlaybookDraft,
  deleteDesktopPlaybook,
  runDesktopPlaybook,
  saveDesktopPlaybook,
  updateDesktopPlaybook,
  type PlaybookDraft,
} from '../experts/playbook-actions.js'
import type { ExtensionsController } from '../extensions/extensions-controller.js'
import type { AccessPlanDeepLinkTrigger } from '../extensions/use-access-plan-deeplink.js'
import { NotificationCenterPage } from '../inbox/notification-center-page.js'
import { ExtensionsPage } from '../knowledge/monitor-and-search-pages.js'
import type { ExtensionTab } from '../knowledge/monitor-and-search-pages.js'
import { WorkflowsPane } from '../extensions/workflows-pane.js'
import { deriveStoreAutomationWorkflowOptions } from '../extensions/store-workflow-catalog.js'
import { AutomationPage, KnowledgePage } from '../knowledge/observed-pages.js'
import { MatterPartitionPage } from '../matter/matter-partition-page.js'
import { AllTasksEntry } from '../session/all-tasks-entry.js'
import { openDesktopArtifact } from '../session/artifacts.js'
import { createDesktopPlan } from '../session/plans.js'
import type { DesktopSession } from '../session/session.js'
import { answerDesktopApproval, describeControlRefusal, type SessionControlResult } from '../session/session-controls.js'
import type { DevicePreferencesController } from '../settings/device-preferences.js'
import type { InstanceCredentialController } from '../settings/instance-credential.js'
import type { ModelRoutesController } from '../settings/model-routes.js'
import type { SettingsController } from '../settings/settings-controller.js'
import { DesktopSettingsView, type SettingsPane } from '../settings/settings-view.js'
import { WorkspacePage } from '../workspace/workspace-and-matter-pages.js'
import { useDesktopCopy } from './i18n.js'
import { explainRefusal } from './reason-copy.js'

const STORE_AUTOMATION_WORKFLOW_OPTIONS = deriveStoreAutomationWorkflowOptions()

function SecondaryFallbackPage({ page, onBack }: { readonly page: Page; readonly onBack: () => void }): ReactNode {
  const copy = useDesktopCopy()
  return <section className="welcome-content outstanding-feature">
    <h1>{page}</h1>
    <p>{copy.common.featureUnavailable}</p>
    <button className="text-button" onClick={onBack}>{copy.common.backHome}</button>
  </section>
}

export type DesktopAutomationSeed = { readonly workflowSlug?: string; readonly name?: string; readonly instruction?: string }

export interface SecondaryDesktopPageContext {
  readonly page: Page
  readonly state: DesktopReadState
  readonly session: DesktopSession | undefined
  readonly draft: string
  readonly changeDraft: (next: string) => void
  readonly setNotice: (text: string) => void
  readonly navigate: (next: Page, settingsPane?: SettingsPane) => void
  readonly setPage: (page: Page) => void
  readonly setComposeNew: (next: boolean) => void
  readonly extensionsInitialTab: ExtensionTab
  readonly setExtensionsInitialTab: (tab: ExtensionTab) => void
  readonly accessPlanTrigger?: AccessPlanDeepLinkTrigger | null
  readonly automationSeed: DesktopAutomationSeed | null
  readonly setAutomationSeed: (seed: DesktopAutomationSeed | null) => void
  readonly initialExpertId: string | null
  readonly setInitialExpertId: (id: string | null) => void
  readonly setActiveExpert: (expert: ExpertRecord | null) => void
  readonly setPendingKbIds: (next: readonly string[] | ((prev: readonly string[]) => readonly string[])) => void
  readonly pendingPlaybookDraft: PlaybookDraft | null
  readonly setPendingPlaybookDraft: (draft: PlaybookDraft | null) => void
  readonly selectedWorkspaceId: string | null
  readonly setSelectedWorkspaceId: (id: string | null) => void
  readonly availableWorkspaces: readonly { readonly workspaceId: string; readonly title: string }[]
  readonly expertRoster: DesktopExpertRoster | undefined
  readonly readoutKnowledge: DesktopReadoutKnowledge | undefined
  readonly refreshNow: () => void
  readonly retry: () => void
  readonly openMatterFromRoster: (matterRef: string) => void
  readonly restoreMatterFromRoster: (matterRef: string) => void
  readonly runArtifactAction: (action: () => Promise<boolean>) => Promise<boolean>
  readonly preferencesController: DevicePreferencesController
  readonly credentialController: InstanceCredentialController
  readonly modelRoutesController: ModelRoutesController
  readonly settingsController: SettingsController
  readonly extensionsController: ExtensionsController
  readonly settingsInitialPane: SettingsPane
  readonly accountRead: DesktopBootstrapRead | { readonly kind: 'loading' }
  readonly accountBusy: boolean
  readonly actOnAccount: (action: 'login' | 'logout') => Promise<void>
  readonly refreshAccount: () => Promise<void>
  readonly onRevokeApprovalGrant?: (grantId: string) => Promise<SessionControlResult>
  readonly onLockWorkspace?: () => void
  readonly onNewTaskInWorkspace?: (workspaceId: string, label: string) => void
}

function readSessionRedactedCount(session: DesktopSession | undefined): number | null {
  if (session === undefined || session.toolResults === null || session.toolResults.state !== 'read') return null
  let total = 0
  for (const result of session.toolResults.results) {
    if (result.state === 'read' && result.businessCard?.kind === 'knowledge-coverage') {
      total += result.businessCard.coverage.redactedCount ?? 0
    }
  }
  return total
}

function buildUsageContextSnapshot(state: DesktopReadState, session: DesktopSession | undefined) {
  const monitorCtx = state.kind === 'read' ? state.monitor?.contextUsage : undefined
  const sessCtx = session?.contextUsage ?? null
  if (sessCtx === null && (monitorCtx === undefined || monitorCtx === null)) return null
  return {
    pressureTokens: sessCtx?.pressureTokens ?? null,
    contextWindow: sessCtx?.contextWindow ?? null,
    ...(monitorCtx === undefined || monitorCtx === null
      ? {}
      : {
          systemTokens: monitorCtx.systemTokens,
          toolsTokens: monitorCtx.toolsTokens,
          messageTokens: monitorCtx.messageTokens,
        }),
  }
}

export function renderSecondaryDesktopPage(ctx: SecondaryDesktopPageContext): ReactNode {
  const {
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
    onRevokeApprovalGrant,
    onLockWorkspace,
    onNewTaskInWorkspace,
  } = ctx

  const agentPresetMetrics = state.kind === 'read' ? state.modelConfig?.agentPresetMetrics ?? null : null
  const activeSession = session === undefined
    ? null
    : {
        sessionId: session.context.sessionId ?? session.context.matterRef,
        preset: session.agentPreset ?? null,
        completed: session.execution !== 'executing' && !session.streamBroken,
        messages: session.messages,
      }

  const renderExperts = (): ReactNode => <ExpertsPage
    {...(expertRoster === undefined ? {} : { expertRoster })}
    agentPresetMetrics={agentPresetMetrics}
    {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
    {...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {})}
    {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
      ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
      : {})}
    onKnowledgeChanged={refreshNow}
    onOpenConnectorSetup={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
    onOpenTeams={() => navigate('专家团队')}
    onOpenNetwork={() => navigate('专家协作网络')}
    onCreateExpert={() => navigate('新建专家')}
    onAskAssistant={() => { setComposeNew(true); setPage('新任务') }}
    initialExpertId={initialExpertId}
    onConsumedInitialExpert={() => setInitialExpertId(null)}
    onStartChat={(expert, promptText, _presetId, boundBaseIds) => {
      setActiveExpert(expert)
      changeDraft(draft.trim() === '' ? promptText : `${draft}\n${promptText}`)
      syncExpertSessionSelections({ hasSession: session !== undefined, expert, promptText, ...(boundBaseIds === undefined ? {} : { boundBaseIds }), setPendingKbIds, refreshNow, setNotice })
      setNotice(`已选择专家「${expert.alias}（${expert.title}）」，交办目标已填入草稿，确认后可发送。`)
      setComposeNew(true)
      setPage('新任务')
    }}
    onStartDeliverableWorkflow={(expert, wf) => {
      setActiveExpert(expert)
      const fullBlock = `${buildExpertAssignmentPrompt(expert)}\n\n【标准三步计划：${wf.planTitle}】\n${wf.planSteps.join('\n')}\n\n【交付物模板：${wf.deliverableName}】\n${wf.deliverableTemplate}`
      changeDraft(draft.trim() === '' ? fullBlock : `${draft}\n\n${fullBlock}`)
      const bundle = EXPERT_PRESET_BUNDLES[expert.id]
      if (session !== undefined && bundle !== undefined && bundle.coreSkills.length > 0) {
        void import('../session/session-family.js').then(({ selectDesktopInput }) => selectDesktopInput({ kind: 'skill', ref: bundle.coreSkills[0]! }))
      }
      if (session !== undefined) {
        void createDesktopPlan({ matterRef: session.context.matterRef, title: wf.planTitle, steps: [...wf.planSteps] }).then(() => refreshNow())
      }
      setNotice(`已选择专家「${expert.alias}」的三步交付计划与标准产物模板「${wf.deliverableName}」；发送后按需执行。`)
      setComposeNew(false)
      setPage('新任务')
    }}
  />

  switch (page) {
    case '专家':
      return renderExperts()
    case '工作流':
      // T-W4-02-WIRE: the Store catalogue now reaches the main-owned personal-cloud transport;
      // a missing connection is rendered by the section's own honest StatePanel, not by a
      // fabricated page-level reason. 进行中 tracks running instances.
      return <WorkflowsPane
        onRefresh={refreshNow}
        {...(state.kind === 'read' && state.billingAccounts !== undefined ? { billingAccounts: state.billingAccounts } : {})}
        {...(state.kind === 'read' && state.storeResilience !== undefined ? { storeResilience: state.storeResilience } : {})}
        onOpenAccountSettings={() => navigate('用量与账单')}
        onCreateFreeTask={() => { setComposeNew(true); setPage('新任务') }}
        onOpenMarket={() => { setExtensionsInitialTab('市场'); setPage('扩展') }}
        onOpenInProgress={() => navigate('进行中')}
        onOpenDeliverables={() => navigate('成果')}
        onOpenExpert={(expertId) => { setInitialExpertId(expertId); setPage('专家') }}
        {...(state.kind === 'read' && state.automation !== undefined ? { automation: state.automation } : {})}
        initialWorkflowSlug={automationSeed?.workflowSlug ?? null}
        onConsumedWorkflowSlug={() => setAutomationSeed(null)}
        onOpenAutomationForWorkflow={(workflowSlug) => { setAutomationSeed({ workflowSlug }); setPage('自动化') }}
        onOpenAutomation={() => { setAutomationSeed(null); setPage('自动化') }}
      />
    case '扩展':
      return <ExtensionsPage
        controller={extensionsController}
        initialTab={extensionsInitialTab}
        {...(accessPlanTrigger === undefined ? {} : { accessPlanTrigger })}
        {...(state.kind === 'read' && state.storeResilience !== undefined ? { storeResilience: state.storeResilience } : {})}
        onRetryStore={refreshNow}
        onRequestDesktopLogin={() => { void actOnAccount('login') }}
        onKnowledgeChanged={refreshNow}
        onCreateViaChat={(extKind) => {
          const prompt = extKind === '技能'
            ? '请协助我创建一个新的本机技能包（包含标准格式与触发条件说明的技能说明文件），目标场景是：'
            : '请协助我梳理本机插件扩展需求与接口方案，目标场景是：'
          changeDraft(draft.trim() === '' ? prompt : `${draft}\n${prompt}`)
          setNotice(`已填入${extKind}创建引导草稿，补充目标场景后即可发送。`)
          setComposeNew(true)
          setPage('新任务')
        }}
        onOpenConnectorSetup={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
        {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
        onReturnToSession={() => { setComposeNew(false); setPage('新任务') }}
        onUseSkill={(skill) => {
          const snippet = `[/skill:${skill.id}] 请使用「${skill.title}」技能（${skill.summary ?? ''}）处理以下任务：`
          changeDraft(draft.trim() === '' ? snippet : `${draft}\n${snippet}`)
          if (session !== undefined) {
            // T-W2-04 / EVO-R051: a selection is not a load. Only the kernel's real receipt may
            // change the sentence; a refusal keeps the draft and names the cause, never 已加载.
            void import('../session/session-family.js').then(({ selectDesktopInput }) => selectDesktopInput({ kind: 'skill', ref: skill.id })).then((outcome) => {
              if (outcome.kind === 'selected') setNotice(`已选择技能「${skill.title}」；尚未加载，发送后按需加载。`)
              else if (outcome.kind === 'refused') setNotice(explainRefusal('技能未加入本次请求', outcome.code, '草稿已保留。'))
              else setNotice('没确认技能是否已选择；草稿已保留，可稍后重试。')
              refreshNow()
            })
          } else {
            setNotice(`已选择技能「${skill.title}」；尚未加载，发送后按需加载。`)
          }
          setComposeNew(false)
          setPage('新任务')
        }}
      />
    case '知识中心':
      return <KnowledgePage
        onKnowledgeChanged={refreshNow}
        onOpenConnectors={() => { setExtensionsInitialTab('连接器'); setPage('扩展') }}
        onUseKnowledgeBase={(base) => {
          applyKnowledgeBasePick({ base, hasSession: session !== undefined, draft, changeDraft, setNotice, setPendingKbIds, refreshNow })
          setComposeNew(false)
          setPage('新任务')
        }}
        sessionRedactedCount={readSessionRedactedCount(session)}
        {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
        {...(state.kind === 'read' && state.workspaces !== undefined && state.workspaces.state === 'read'
          ? { workspaces: state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title })) }
          : {})}
      />
    case '收件':
      return <MatterPartitionPage
        page="action"
        title="收件"
        note="外部渠道里需要处理的消息，会自动整理成待办。"
        list={state.kind === 'read' ? state.matterList : undefined}
        navigate={navigate}
        onRetry={retry}
        {...(session !== undefined && session.approvals?.state === 'read'
          ? {
            ...(session.approvals.receipts === undefined ? {} : { approvalReceipts: session.approvals.receipts }),
            ...(session.approvals.pending.length > 0 ? {
              pendingApprovalsByMatter: { [session.context.matterRef]: session.approvals.pending },
              onAnswerApproval: async (matterRef: string, requestId: string, outcome: 'allowed-once' | 'rejected') => {
                const res = await answerDesktopApproval(matterRef, requestId, outcome)
                if (res.ok) refreshNow()
                else setNotice(describeControlRefusal(res.code) ?? '审批提交未生效，请进入会话处理。')
                return res
              },
            } : {}),
          }
          : {})}
        {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
          ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
          : {})}
      />
    case '进行中':
      return <MatterPartitionPage
        page="in-progress"
        title="进行中"
        note="你交办的事进展如何；需要你决定的事项在收件中。"
        list={state.kind === 'read' ? state.matterList : undefined}
        navigate={navigate}
        onRetry={retry}
        {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
          ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
          : {})}
      />
    case '成果':
      return <MatterPartitionPage
        page="acceptance"
        title="成果"
        note="已有候选成果、等待验收的事项。"
        list={state.kind === 'read' ? state.matterList : undefined}
        artifacts={state.kind === 'read' ? state.artifacts : undefined}
        activeMatterTitle={session?.title ?? null}
        onOpenArtifact={(id) => { void runArtifactAction(() => openDesktopArtifact(id)); setPage('新任务') }}
        onArtifactRestored={() => refreshNow()}
        onPromoteArtifactToAutomation={(seed) => { setAutomationSeed(seed); setPage('自动化') }}
        automationModalContext={{
          workflowOptions: STORE_AUTOMATION_WORKFLOW_OPTIONS,
          onSaved: () => { void refreshNow() },
          onOpenWorkflow: (workflowSlug) => { setAutomationSeed({ workflowSlug }); setPage('工作流') },
          onOpenAutomationPage: () => setPage('自动化'),
        }}
        navigate={navigate}
        onRetry={retry}
        {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
          ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
          : {})}
      />
    case '专家团队':
      return <ExpertTeamsPage
        onBack={() => navigate('专家')}
        onOpenExpert={(expert) => { setInitialExpertId(expert.id); setPage('专家') }}
        onStartTeamChat={(team) => {
          const tag = `[@team:${team.teamId}] @团队:${team.name} `
          changeDraft(draft.trim() === '' ? tag : `${tag}${draft}`)
          setNotice(`已载入协同团队「${team.name}」（${String(team.memberRefs.length)} 位成员），输入目标后即可交办。`)
          setComposeNew(true)
          setPage('新任务')
        }}
        onConvertTeamToPlaybook={(team, members) => {
          setPendingPlaybookDraft(buildTeamPlaybookDraft(team, members))
          setPage('编排视图')
        }}
      />
    case '专家协作网络':
      return <ExpertNetworkPage onBack={() => navigate('专家')} onOpenExpert={(expert) => { setInitialExpertId(expert.id); setPage('专家') }} />
    case '新建专家':
      return <>{renderExperts()}<NewExpertWizardPage
        onBack={() => navigate('专家')}
        {...(readoutKnowledge === undefined ? {} : { readoutKnowledge })}
      /></>
    case '编排视图':
      return <OrchestrationPage
        navigate={navigate}
        {...(session !== undefined ? { onReturnToSession: () => { setComposeNew(false); setPage('新任务') } } : {})}
        initialDraft={pendingPlaybookDraft}
        onConsumedDraft={() => setPendingPlaybookDraft(null)}
        {...(state.kind === 'read' && state.playbooks?.state === 'read' ? { playbooks: state.playbooks.playbooks } : {})}
        {...(state.kind === 'read' && state.playbookRuns !== undefined ? { playbookRuns: state.playbookRuns } : {})}
        {...(availableWorkspaces.length === 0 ? {} : { onRunPlaybook: (playbookRef: string) => runDesktopPlaybook(playbookRef, refreshNow) })}
        onSaved={(request) => saveDesktopPlaybook(request, refreshNow)}
        onUpdated={(request) => updateDesktopPlaybook(request, refreshNow)}
        onDeleted={(playbookRef) => deleteDesktopPlaybook(playbookRef, refreshNow)}
      />
    case '全部任务':
    case '协作':
      return <AllTasksEntry
        state={state}
        initialTab={page === '协作' ? 'collaboration' : 'tasks'}
        navigate={navigate}
        onRetry={retry}
        onChanged={refreshNow}
        openMatter={openMatterFromRoster}
        onRestoreMatter={restoreMatterFromRoster}
        onCarryToSession={(collabText) => {
          changeDraft(draft.trim() === '' ? collabText : `${draft}\n${collabText}`)
          setNotice('已将协作项填入会话草稿，确认后可发送。')
          setComposeNew(false)
          setPage('新任务')
        }}
      />
    case '通知中心':
      return <NotificationCenterPage
        list={state.kind === 'read' ? state.matterList : undefined}
        notifications={state.kind === 'read' ? state.notifications : undefined}
        navigate={navigate}
        onRefresh={refreshNow}
        {...(state.kind === 'read' && state.matterList?.state === 'read' && state.activeContext?.contextGeneration !== undefined
          ? { onOpenMatter: (matterRef: string) => openMatterFromRoster(matterRef) }
          : {})}
      />
    case '用量与账单':
      return <DesktopSettingsView
        controller={preferencesController}
        credential={credentialController}
        modelRoutes={modelRoutesController}
        settings={settingsController}
        routeMetrics={state.kind === 'read' ? state.modelConfig?.routeMetrics ?? null : null}
        {...(state.kind === 'read' && state.modelConfig?.routing !== undefined ? { routing: state.modelConfig.routing } : {})}
        initialPane="usage"
        usageBilling={{
          usage: state.kind === 'read' ? state.usage : undefined,
          ...(state.kind === 'read' && state.usageTokens !== undefined ? { tokens: state.usageTokens } : {}),
          ...(state.kind === 'read' && state.localTokenLimits !== undefined ? { localTokenLimits: state.localTokenLimits } : {}),
          agentPresetMetrics,
          domainStores: state.kind === 'read' ? state.readoutDomainStores ?? null : null,
          contextUsage: buildUsageContextSnapshot(state, session),
          onRefreshState: () => { void refreshNow() },
          navigate,
          ...(state.kind === 'read' && state.billingAccounts !== undefined ? { billingAccounts: state.billingAccounts } : {}),
          ...(state.kind === 'read' && state.cloudBilling !== undefined ? { cloudBilling: state.cloudBilling } : {}),
          cloudSyncEnabled: state.kind === 'read' && accountRead.kind === 'read' && accountRead.state.auth === 'signed-in' && !accountBusy,
          onRelogin: () => { void actOnAccount('login') },
        }}
        {...(state.kind === 'read' && state.toolsCatalog !== undefined ? { toolsCatalog: state.toolsCatalog } : {})}
        {...(state.kind === 'read' && state.automation !== undefined ? { automation: state.automation } : {})}
        {...(state.kind === 'read' && state.readoutKnowledge !== undefined ? { readoutKnowledge: state.readoutKnowledge } : {})}
        {...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {})}
        {...(state.kind === 'read' && state.settingsLeaves !== undefined ? { leaves: state.settingsLeaves } : {})}
        {...(state.kind === 'read' && state.runtimeCapabilities !== undefined ? { runtimeCapabilities: state.runtimeCapabilities } : {})}
        {...(session?.approvals?.state === 'read' ? { activeApprovalGrants: session.approvals.activeGrants ?? [] } : {})}
        {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
        {...(onLockWorkspace === undefined ? {} : { onLockWorkspace })}
        {...(state.kind === 'read' && state.readoutDiagnostics !== undefined ? { diagnostics: state.readoutDiagnostics } : {})}
        activeSession={activeSession}
        onBack={() => navigate('新任务')}
        onNavigatePage={(target) => navigate(target)}
        onOpenUsage={() => navigate('用量与账单')}
        {...(accountRead.kind === 'read' ? { account: { auth: accountRead.state.auth, busy: accountBusy, onAction: actOnAccount, onRefresh: refreshAccount } } : {})}
      />
    case '自动化':
      return <AutomationPage
        onBack={() => navigate('新任务')}
        onOpenOrchestration={() => navigate('编排视图')}
        {...(state.kind === 'read' && state.workspaces !== undefined && state.workspaces.state === 'read'
          ? { workspaces: state.workspaces.entries.map((entry) => ({ workspaceId: entry.workspaceId, title: entry.title })) }
          : {})}
        {...(state.kind === 'read' && state.playbooks?.state === 'read' ? { playbooks: state.playbooks.playbooks } : {})}
        {...(state.kind === 'read' && state.playbookRuns !== undefined ? { playbookRuns: state.playbookRuns } : {})}
        {...(state.kind === 'read' && state.automation !== undefined ? { automation: state.automation } : {})}
        {...(state.kind === 'read' && state.domain !== undefined ? { domain: state.domain } : {})}
        {...(state.kind === 'read' && state.scheduleCatalog !== undefined ? { schedule: state.scheduleCatalog } : {})}
        {...(state.kind === 'read' ? { scheduleMatterRef: state.activeContext?.state === 'active' ? state.activeContext.matterId : null } : {})}
        workflowOptions={STORE_AUTOMATION_WORKFLOW_OPTIONS}
        {...(automationSeed?.workflowSlug === undefined ? {} : { initialWorkflowSlug: automationSeed.workflowSlug })}
        {...(automationSeed?.name === undefined || automationSeed?.instruction === undefined ? {} : { initialDraft: { name: automationSeed.name, instruction: automationSeed.instruction } })}
        onConsumedDraft={() => setAutomationSeed(null)}
        onOpenWorkflow={(workflowSlug) => { setAutomationSeed({ workflowSlug }); setPage('工作流') }}
        onAutomationChanged={() => { void refreshNow() }}
        {...(availableWorkspaces.length === 0 ? {} : { onRunPlaybook: (playbookRef: string) => runDesktopPlaybook(playbookRef, refreshNow) })}
      />
    case '工作区':
      return <WorkspacePage
        state={state}
        retry={retry}
        refreshNow={refreshNow}
        navigate={navigate}
        selectedWorkspaceId={selectedWorkspaceId}
        onSelectWorkspace={setSelectedWorkspaceId}
        onOpenMatter={openMatterFromRoster}
        onEnterActiveSession={() => { setComposeNew(false); setPage('新任务') }}
        onNewTaskInWorkspace={(wsKey, label) => {
          if (onNewTaskInWorkspace !== undefined) {
            onNewTaskInWorkspace(wsKey, label)
            return
          }
          setComposeNew(true)
          setNotice(`已定位工作区「${label}」，输入目标后即可开始。`)
          setPage('新任务')
        }}
      />
    case '账号与设置':
      return <DesktopSettingsView
        controller={preferencesController}
        credential={credentialController}
        modelRoutes={modelRoutesController}
        settings={settingsController}
        routeMetrics={state.kind === 'read' ? state.modelConfig?.routeMetrics ?? null : null}
        {...(state.kind === 'read' && state.modelConfig?.routing !== undefined ? { routing: state.modelConfig.routing } : {})}
        initialPane={settingsInitialPane}
        {...(state.kind === 'read' && state.toolsCatalog !== undefined ? { toolsCatalog: state.toolsCatalog } : {})}
        {...(state.kind === 'read' && state.automation !== undefined ? { automation: state.automation } : {})}
        {...(state.kind === 'read' && state.readoutKnowledge !== undefined ? { readoutKnowledge: state.readoutKnowledge } : {})}
        {...(state.kind === 'read' && state.matterList !== undefined ? { matterList: state.matterList } : {})}
        {...(state.kind === 'read' && state.settingsLeaves !== undefined ? { leaves: state.settingsLeaves } : {})}
        {...(state.kind === 'read' && state.runtimeCapabilities !== undefined ? { runtimeCapabilities: state.runtimeCapabilities } : {})}
        {...(session?.approvals?.state === 'read' ? { activeApprovalGrants: session.approvals.activeGrants ?? [] } : {})}
        {...(onRevokeApprovalGrant === undefined ? {} : { onRevokeApprovalGrant })}
        {...(onLockWorkspace === undefined ? {} : { onLockWorkspace })}
        {...(state.kind === 'read' && state.readoutDiagnostics !== undefined ? { diagnostics: state.readoutDiagnostics } : {})}
        activeSession={activeSession}
        onBack={() => navigate('新任务')}
        onNavigatePage={(target) => navigate(target)}
        onOpenUsage={() => navigate('用量与账单')}
        usageBilling={{
          usage: state.kind === 'read' ? state.usage : undefined,
          ...(state.kind === 'read' && state.usageTokens !== undefined ? { tokens: state.usageTokens } : {}),
          ...(state.kind === 'read' && state.localTokenLimits !== undefined ? { localTokenLimits: state.localTokenLimits } : {}),
          agentPresetMetrics,
          domainStores: state.kind === 'read' ? state.readoutDomainStores ?? null : null,
          contextUsage: buildUsageContextSnapshot(state, session),
          onRefreshState: () => { void refreshNow() },
          navigate,
          ...(state.kind === 'read' && state.billingAccounts !== undefined ? { billingAccounts: state.billingAccounts } : {}),
          ...(state.kind === 'read' && state.cloudBilling !== undefined ? { cloudBilling: state.cloudBilling } : {}),
          cloudSyncEnabled: state.kind === 'read' && accountRead.kind === 'read' && accountRead.state.auth === 'signed-in' && !accountBusy,
          onRelogin: () => { void actOnAccount('login') },
        }}
        {...(accountRead.kind === 'read' ? { account: { auth: accountRead.state.auth, busy: accountBusy, onAction: actOnAccount, onRefresh: refreshAccount } } : {})}
      />
    default:
      return <SecondaryFallbackPage page={page} onBack={() => navigate('新任务')} />
  }
}
