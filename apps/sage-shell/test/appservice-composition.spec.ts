import { describe, expect, it } from 'vitest'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { createSageFixtureViewState, SAGE_FIXTURE_STAGES } from '../src/product/view-state.js'

const runtime = { status: 'ready' as const, message: 'dsh 2.0.10', retryable: true }

describe('unavailable-first composition', () => {
  it('state 返回 service.unavailable + identity-unavailable + 内嵌 runtime + no-store', async () => {
    const r = await createUnavailableFirstService(runtime).readState()
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    const body = await r.json() as Record<string, unknown>
    const service = body.service as Record<string, unknown>
    expect(service.status).toBe('unavailable')
    expect(service.reason).toBe('identity-unavailable')
    expect(typeof service.correlation).toBe('string')
    expect(body.runtime).toEqual(runtime)
  })
  it('runtime 缺席时内嵌 null（不伪造 P0-2 字段）', async () => {
    const body = await (await createUnavailableFirstService(null).readState()).json() as Record<string, unknown>
    expect(body.runtime).toBeNull()
  })
  it('R10/R11: 未接线时 state 槽具名 unavailable，注入后原样投影', async () => {
    const empty = await (await createUnavailableFirstService(null).readState()).json() as Record<string, unknown>
    expect(empty.notifications).toEqual({ state: 'unavailable', reason: 'notification-store-unavailable' })
    expect(empty.automation).toEqual({ state: 'unavailable', reason: 'automation-store-unavailable' })
    const service = createUnavailableFirstService(null, {
      notifications: () => ({ state: 'read', items: [], unread: 0 }),
      automation: () => ({ state: 'read', definitions: [], runs: [], schedulerState: 'stopped' }),
    })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.notifications).toEqual({ state: 'read', items: [], unread: 0 })
    expect(body.automation).toEqual({ state: 'read', definitions: [], runs: [], schedulerState: 'stopped' })
  })
  it('R12/R13: 未接线时三条只读端口给出具名 unavailable', async () => {
    const providers = createUnavailableFirstService(null)
    expect(await (await providers.diagnosticsExport()).json())
      .toMatchObject({ code: 'diagnostics-unavailable', stage: 'local-system', retryable: true })
    expect(await (await providers.diagnosticsOpenCrashDumps()).json())
      .toMatchObject({ code: 'diagnostics-unavailable', stage: 'local-system', retryable: true })
    expect(await (await providers.pickWorkspace()).json())
      .toMatchObject({ code: 'workspace-pick-unavailable', stage: 'local-system', retryable: true })
    expect(await (await providers.artifactVersions({ artifactId: 'a' })).json())
      .toMatchObject({ code: 'artifact-versions-unavailable', stage: 'local-system' })
    expect(await (await providers.artifactDiff({ artifactId: 'a', fromVersion: 'v1', toVersion: 'v1' })).json())
      .toMatchObject({ code: 'artifact-versions-unavailable', stage: 'local-system' })
  })
  it('dispatch 200 + typed denial（identity-unavailable，无 stack/message 键）', async () => {
    const r = await createUnavailableFirstService(runtime).dispatch({ type: 'retry' })
    expect(r.status).toBe(200)
    const body = await r.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'identity-unavailable', stage: 'identity-policy', retryable: true })
    expect(typeof body.correlation).toBe('string')
    expect('stack' in body).toBe(false)
    expect('message' in body).toBe(false)
  })
  it('两次 readState 的 correlation 不同（新鲜求值，无原地抬升）', async () => {
    const s = createUnavailableFirstService(runtime)
    const a = await (await s.readState()).json() as { service: { correlation: string } }
    const b = await (await s.readState()).json() as { service: { correlation: string } }
    expect(a.service.correlation).not.toBe(b.service.correlation)
  })
})

describe('auth in state', () => {
  it('readState carries the auth sub-object from the injected snapshot', async () => {
    const service = createUnavailableFirstService(null, { authSnapshot: () => ({ status: 'signed-in', displayName: 'Alice' }) })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.service).toMatchObject({ auth: { status: 'signed-in', displayName: 'Alice' } })
  })

  it('default auth snapshot is signed-out (no provider injected)', async () => {
    const service = createUnavailableFirstService(null)
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.service).toMatchObject({ auth: { status: 'signed-out', displayName: null } })
  })

  it('signed-in upgrades the service reason to authenticated (spec §6)', async () => {
    const service = createUnavailableFirstService(null, { authSnapshot: () => ({ status: 'signed-in', displayName: 'Alice' }) })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.service).toMatchObject({ reason: 'authenticated', auth: { status: 'signed-in', displayName: 'Alice' } })
  })

  it('pending auth passes through with the authenticated reason (login in flight)', async () => {
    const service = createUnavailableFirstService(null, { authSnapshot: () => ({ status: 'pending', displayName: null }) })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.service).toMatchObject({ reason: 'authenticated', auth: { status: 'pending', displayName: null } })
  })

  it('login provider returns typed denial for a failing login', async () => {
    const service = createUnavailableFirstService(null, { login: async () => Response.json({ code: 'idp-unreachable', stage: 'login', retryable: true, correlation: 'x' }, { status: 200, headers: { 'cache-control': 'no-store' } }) })
    const response = await service.login()
    expect(await response.json()).toMatchObject({ code: 'idp-unreachable' })
  })
})

describe('matter projection slot (WT-02D.1)', () => {
  it('fills the slot with the injected fixture projection, fixture markers visible', async () => {
    const service = createUnavailableFirstService(null, { fixtureProjection: createSageFixtureViewState })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.matter).toEqual(createSageFixtureViewState())
    const matter = body.matter as {
      projectionSource: string
      actionability: string
      denialReason: string
      actions: Array<{ actionability: string }>
    }
    expect(matter.projectionSource).toBe('fixture')
    expect(matter.actionability).toBe('blocked')
    expect(matter.denialReason).toBe('fixture-only')
    expect(matter.actions.length).toBeGreaterThan(0)
    for (const action of matter.actions) expect(action.actionability).toBe('blocked')
  })

  it('leaves the slot null without an explicit fixture mode (never a placeholder)', async () => {
    const service = createUnavailableFirstService(null)
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.matter).toBeNull()
    expect(body.service).toMatchObject({ status: 'unavailable', reason: 'identity-unavailable' })
  })

  it.each(SAGE_FIXTURE_STAGES)('preserves the injected %s fixture through the public matter slot', async (stage) => {
    const service = createUnavailableFirstService(null, {
      fixtureProjection: () => createSageFixtureViewState(stage),
    })
    const body = await (await service.readState()).json() as {
      matter: ReturnType<typeof createSageFixtureViewState>
    }
    expect(body.matter).toEqual(createSageFixtureViewState(stage))
    expect(body.matter.matter.stage).toBe(stage)
    expect(body.matter.projectionSource).toBe('fixture')
    expect(body.matter.actionability).toBe('blocked')
  })

  it('keeps 0.2 service semantics unchanged while the fixture slot is on', async () => {
    const service = createUnavailableFirstService(null, {
      fixtureProjection: createSageFixtureViewState,
      authSnapshot: () => ({ status: 'signed-in', displayName: 'Alice' }),
    })
    const body = await (await service.readState()).json() as Record<string, unknown>
    expect(body.service).toMatchObject({ reason: 'authenticated', auth: { status: 'signed-in', displayName: 'Alice' } })
    const denial = await (await service.dispatch({ type: 'retry' })).json() as Record<string, unknown>
    expect(denial).toMatchObject({ code: 'identity-unavailable', stage: 'identity-policy' })
  })

  it('exposes only the named service ports (no store/adapter surface)', () => {
    const service = createUnavailableFirstService(null, { fixtureProjection: createSageFixtureViewState })
    // The set is closed and explicit: ticket 010 added adoption as its own named port, ticket 012
    // added workspace mutation, ticket 013 the three file-reference verbs, ticket 002 the three
    // draft verbs, ticket 011 the link verb, ticket 003 reconcile + cancel, ticket 005 the send
    // verb, ticket 006 the stop/resume/pending trio, ticket 020 the preferences save, ticket 014
    // the attachment pick/upload/cancel trio, ticket 015 the artifact observe/open/close/retry
    // quartet, ticket 021 the search read, ticket 024 the side-chat quartet, ticket 025 the two
    // confirmation-prepare verbs, ticket 027 the five edit-draft verbs, ticket 028 the five
    // action-item verbs + the project trio, ticket 029 the four matter-admin verbs, ticket 031 the
    // monitor read, ticket 032 the plan create/accept + step prepare/execute quartet, ticket 033
    // the external-link open + preview fullscreen, ticket 008 the queue-item edit/remove, ticket 009 the cold-history
    // list/detail pair, T02 the local-system bootstrap read, and the independent device-preferences
    // read; T3 added the jobRead retained-output read, T4 the scheduleWrite create/delete verb
    // (the catalog rides the state slot), the plugin-catalog read, T6 the mcp read/write pair,
    // T9 the domain Ticket decide write, and T17 the generational plugin-install read/write
    // pair; any further port must be a deliberate edit here rather than something that
    // rides in silently.
    expect(Object.keys(service).sort()).toEqual([
      'acceptPlan',
      // R5: the acceptance decision write (the read half rides the state slot).
      'acceptanceDecide',
      // Composer drop/paste: renderer bytes adopt into run-local candidates (open/chunk/abort).
      'adoptAttachment',
      'adoptWorkspace',
      // B03: the approval-grant revoke act over the device-local grant ledger.
      'approvalGrantRevoke',
      'archiveMatter',
      // R13: the artifact version list and the two-version diff (both device-local reads).
      'artifactDiff',
      'artifactVersions',
      'artifactWindowClose',
      'artifactWindowOpen',
      // T7: the attachment thumbnail read (sealed image bytes behind local-system admission).
      'attachmentThumbnail',
      // CUX-15: cross-matter attention aggregation behind local-system read admission.
      'attentionRead',
      // R11: the automation write (definitions, run ledger and scheduler ride the state slot).
      'automationWrite',
      'batchMatters',
      // Figma billing domain (S064–S066): the local-estimate read + generate/price-book writes.
      'billingRead',
      'billingWrite',
      'bootstrapRead',
      'cancelAttachment',
      'closeArtifact',
      // BC-19: personal cloud read and main-configured website opening.
      'cloudCommerceAction',
      'cloudCommerceRead',
      'collaborationWrite',
      // ADR-0669 (W4): device-local commerce store vault read/write surface.
      'commerceStores',
      // T-W3-04: the protected workbook confirm act.
      'confirmExcelDiff',
      'convertDraft',
      'createDraft',
      'createFileReference',
      'createPlan',
      'createSideChat',
    'credentials',
      // E2E-12: Playbook delete verb behind session-core precheck.
      'deletePlaybook',
      'devicePreferencesRead',
      // R12: the exportable diagnostics bundle (versions, platform, check tri-states only).
      'diagnosticsExport',
      'diagnosticsOpenCrashDumps',
      'diffEditDraft',
      'dispatch',
      // T9: the domain Ticket decide write (the read half rides the `domain` state slot).
      'domainWrite',
      // T-W3-04: the device-local workbook review acts (open/read/discard).
      'excelDiffReview',
      'executePlanStep',
      'expertsRead',
      'expertsWrite',
      'extensionsCatalogRead',
      'extensionsRead',
      'feedbackSubmit',
      'feedbackVerify',
      'fullscreenArtifact',
      // BR-65: the two main-owned source picks (document-import + skill bundle).
      'importSourcePick',
      // Figma inbox domain (S048–S053): channel configuration and the inbound message ledger.
      'inboxChannelsRead',
      'inboxChannelsWrite',
      'inboxMessagesRead',
      'inboxMessagesWrite',
      'inputSelectionsClear',
      'inputSelectionsSelect',
      // T3 (dsh-jobs visibility): the retained-output read over the read-only jobs bridge.
      'jobRead',
      // Figma 帧 04: the kickoff-plan draft route (one bounded model turn over a utility session).
      'kickoffPlanDraft',
      // Figma knowledge-graph domain (S042): the merged graph read + business-family writes.
      'knowledgeGraphRead',
      'knowledgeGraphWrite',
      // R8: the knowledge detail read (the write half is knowledgeWrite below).
      'knowledgeRead',
      'knowledgeWrite',
      'linkWorkspace',
      'listFileCandidates',
      'login',
      'logout',
      // ADR-0669 (W4): zero-LLM matter intake scan + write (clip archive / downloads import).
      'matterIntakeScan',
      'matterIntakeWrite',
      // T6 (dsh-mcp-client): the local-patch server catalog read + save/delete write pair.
      'mcpRead',
      'mcpWrite',
      'memoryRead',
      'memoryWrite',
    'modelRoutes',
      'mutateWorkspace',
      // R10: the notification write (records and the derived unread count ride the state slot).
      'notificationWrite',
      'observeArtifacts',
      'openArtifact',
      'openExternalLink',
      'pickAttachments',
      // WSX-06 (ADR-0587 D2): read-only directory preview issuing single-use candidateToken.
      'pickWorkspace',
      // T17 (ADR-0486): the generational plugin install — status read + install write.
      'pluginInstallRead',
      'pluginInstallWrite',
      'prepareActionConfirmation',
      'prepareDraftConfirmation',
      'prepareEditDraftCreate',
      'prepareEditDraftWriteback',
      'preparePlanStep',
      'readBlockedState',
      'readRunLog',
      'readSideChat',
      'readState',
      'reconcileDraft',
      'renameMatter',
      // C14 (ADR-0546 B3): the session-title rename (a metadata write over the base's
      // durable session/title fact).
      'renameSession',
      // E2E-12: On-demand bounded Repo Wiki generator behind local-system admission.
      'repoWikiGenerate',
      'restoreMatter',
      'resumeSession',
      'retryArtifact',
      'returnSideChat',
      'reviewRead',
      'reviewWrite',
      'runPlaybook',
      'savePlaybook',
      'savePreferences',
      // T4 (dsh-schedule): the create/delete write verb over the admitted-matter schedule bridge.
      'scheduleWrite',
      'search',
      'selectActiveMatter',
      'sendSessionPrompt',
      'sendSideChat',
      'sessionAnchorLocate',
      'sessionAnchorsRead',
      'sessionApprovalAnswer',
      'sessionApprovalWithdraw',
      'sessionAttemptStatus',
      'sessionClarificationAnswer',
      'sessionEditsResend',
      'sessionEditsSave',
      'sessionEditsVerify',
      'sessionHistoryDetail',
      'sessionHistoryList',
      'sessionMessageFlagSet',
      'sessionPlanModeSwitch',
      'sessionStream',
      'sessionSubRuns',
      'sessionSuggestions',
      'settingsRead',
      'settingsWrite',
      // BR-65: the skill-bundle pick rides the same source-token contract.
      'skillSourcePick',
      'stopSession',
      'storefrontDraftWrite',
      'teamsRead',
      'teamsWrite',
      'terminalRead',
      'updateDraft',
      'updateEditDraft',
      'updatePendingInput',
      'updatePlan',
      // E2E-12: Playbook in-place update verb behind session-core precheck.
      'updatePlaybook',
      'updateQueueItem',
      'uploadAttachment',
      'useFileReference',
      // Figma 帧 17: the workspace-rules read + write pair (device-local convention ledger).
      'workspaceRulesRead',
      'workspaceRulesWrite',
      'writebackEditDraft',
    ])
  })
})

describe('dispatch via command pipeline', () => {
  it('always denies identity-unavailable with stage and fresh correlation', async () => {
    const service = createUnavailableFirstService(null)
    const response = await service.dispatch({ type: 'retry' })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ code: 'identity-unavailable', stage: 'identity-policy', retryable: true })
    expect(typeof body.correlation).toBe('string')
    const secondBody = await (await createUnavailableFirstService(null).dispatch({ type: 'retry' })).json() as Record<string, unknown>
    expect(secondBody.correlation).not.toBe(body.correlation)
  })
})
