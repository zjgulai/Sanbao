import { buildScenarioWireState } from './harness-sse-scenarios.js'
import { resolveSageDisplayVersion } from '../product/shipped-version.js'
import { M4_DIAGNOSTICS_FIXTURE, M4_ENTERPRISE_ACCOUNTS, M4_TOOLS_CATALOG_FIXTURE } from './harness-scenario-presets-m4.js'
import { M61_HOME_INACTIVE_SCENARIOS, M61_NOTIFICATIONS_FIXTURE } from './harness-scenario-presets-m61.js'
import type { HarnessUrlState } from './url-state.js'

export const FIXED_HARNESS_ISO = '2026-12-19T00:00:00.000Z'

export function buildDesktopStateEnvelope(options: {
  readonly urlState: HarnessUrlState
  readonly streamingSettled: boolean
  readonly customMessages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
  readonly resolvedApprovals?: ReadonlySet<string>
  readonly resolvedAcceptances?: ReadonlySet<string>
}): Record<string, unknown> {
  const { urlState, streamingSettled, customMessages, resolvedApprovals, resolvedAcceptances } = options
  const scenario = buildScenarioWireState(urlState.scenario, streamingSettled, customMessages)
  const matterId = `matter:${urlState.scenario}`
  const workspaceId = 'workspace:demo'
  const workspacePath = '/workspace/sage-demo'

  return {
    service: {
      status: 'unavailable',
      reason: 'authenticated',
      auth: { status: 'signed-in', displayName: '李琳' },
      correlation: `corr-${urlState.scenario}`,
      command: null,
    },
    runtime: {
      status: 'ready',
      message: '运行时已连接；不代表任务执行已获授权。',
      retryable: true,
    },
    capability: { observed: true, agentPresets: [{ id: 'amazon-ops', state: 'enabled' }] },
    onboarding: { state: 'read', completed: urlState.scenario !== 'm61-02-onboarding' },
    activeContext: urlState.scenario === '03b-credential-guide'
      || urlState.scenario === '03c-home-sage'
      || urlState.scenario === '03d-local-byok-activation'
      || urlState.scenario === 'ds1-a3-first-account-modal'
      || M61_HOME_INACTIVE_SCENARIOS.has(urlState.scenario)
      ? { state: 'inactive', contextGeneration: 3 }
      : {
          state: 'active',
          contextGeneration: 3,
          matterId,
          revisionId: 'revision:01',
          workspaceRef: workspaceId,
          frameGeneration: 5,
        },
    matter: {
      schemaVersion: 'sage.matter-view.v1',
      projectionSource: 'live',
      matter: {
        matterId,
        goal: urlState.scenario,
        responsiblePartyRoleRef: 'role:owner',
        stage: 'running',
        outcome: 'none',
        currentRevisionId: 'revision:01',
        revisionCount: 1,
        evidenceCount: 2,
        unknownCount: 0,
        dependencyCount: 0,
      },
      compatibilityOutcome: 'equivalent',
      authorizationState: 'authorized',
      availabilityState: 'available',
      actionability: 'allowed',
      actions: [],
      decisions: [],
      attempts: [],
      artifacts: [],
      receipts: [],
    },
    workspaces: {
      source: 'workspace-follow',
      state: 'read',
      reason: null,
      entries: [{
        workspaceId,
        path: workspacePath,
        title: '德国站新品项目工作区',
        pathVerification: 'verified',
        sessionCount: 3,
        createdAt: FIXED_HARNESS_ISO,
        updatedAt: FIXED_HARNESS_ISO,
      }],
      order: [workspaceId],
      archivedSessions: 0,
      frames: 1,
      unapplied: 0,
    },
    matterLinks: {
      state: 'read',
      links: [{
        matterRef: matterId,
        workspaceRef: workspaceId,
        workspacePath,
        linkedAt: FIXED_HARNESS_ISO,
        isDefault: true,
      }],
      trail: [],
    },
    matterList: (() => {
      const baseItems = [{
        itemId: matterId,
        matterRef: matterId,
        title: '德国站新品毛利与合规复核',
        workspaceRef: workspaceId,
        workspaceTitle: '德国站新品项目工作区',
        partition: 'in-progress',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: FIXED_HARNESS_ISO,
        terminal: null,
        expertIds: ['amazon-ops'],
        pinned: true,
        unread: false,
      }]
      const rawItems = [...(scenario.extraMatterListItems ?? []), ...baseItems]
      const allItems = rawItems.filter((item) => {
        const ref = typeof item.matterRef === 'string' ? item.matterRef : ''
        if (resolvedAcceptances?.has(ref) === true) return false
        if (urlState.scenario === 'm5-48-inbox-inline' && item.partition === 'action' && resolvedApprovals?.has('req-m5-48-1') === true) {
          return false
        }
        return true
      })
      const actionCount = allItems.filter((item) => item.partition === 'action').length
      const inProgressCount = allItems.filter((item) => item.partition === 'in-progress').length
      const acceptanceCount = allItems.filter((item) => item.partition === 'acceptance').length
      return {
        state: 'read',
        code: null,
        items: allItems,
        counts: { all: allItems.length, action: actionCount, inProgress: inProgressCount, acceptance: acceptanceCount, completed: 0, cancelled: 0 },
      }
    })(),
    sessionChannel: {
      state: 'read',
      sessionId: `session:${urlState.scenario}`,
      execution: scenario.execution,
      lastTurnEnd: scenario.lastTurnEnd,
      reply: scenario.reply ?? { text: scenario.transcript.at(-1)?.text ?? '', endKind: 'completed', failed: false, actions: ['copy', 'quote'] },
      transcript: scenario.transcript,
      turns: scenario.turns,
      reconciled: true,
      streamBroken: scenario.streamBroken,
      code: null,
      records: scenario.transcript.length,
      unapplied: 0,
      turnProcess: { durationMs: 820, endedAt: 1766102464000, iterations: 1, fileWrites: [] },
      contextUsage: urlState.scenario === 'a13-context-warning-75'
        ? { pressureTokens: 78000, contextWindow: 100000 }
        : urlState.scenario === '65-topup-credits-modal'
          ? { pressureTokens: 82000, contextWindow: 100000 }
          : { pressureTokens: 14200, contextWindow: 128000 },
      paused: false,
      pending: [],
      queue: { state: 'read', occurrences: [], reason: null },
      ...(scenario.agentPreset === undefined ? {} : { agentPreset: scenario.agentPreset }),
    },
    ...(scenario.sideChats === undefined ? {} : { sideChats: scenario.sideChats }),
    ...(scenario.editDrafts === undefined ? {} : { editDrafts: scenario.editDrafts }),
    ...(scenario.playbooks === undefined ? {} : { playbooks: scenario.playbooks, playbookRuns: scenario.playbookRuns ?? [] }),
    runtimeCapabilities: {
      state: 'read',
      sandboxMode: 'workspace-write',
      agentTeamEnabled: true,
      worktreeIsolationEnabled: false,
      sessionSearchEnabled: true,
      commerceOperatorsMcpEnabled: true,
      knowledgeRecallMcpEnabled: true,
      companionBrowserEnabled: scenario.companionBrowserEnabled === true,
      pairingCode: null,
      pairingExpiresAt: null,
    },
    sessionApprovals: (() => {
      const pending = Array.isArray(scenario.sessionApprovals.pending)
        ? scenario.sessionApprovals.pending.filter((entry) => {
            const id = typeof entry === 'object' && entry !== null && 'requestId' in entry ? String((entry as { requestId: unknown }).requestId) : ''
            return !(resolvedApprovals?.has(id) === true)
          })
        : []
      return { ...scenario.sessionApprovals, pending }
    })(),
    sessionClarifications: { state: 'read', pending: [], deferred: [], receipts: [], code: null },
    toolResults: scenario.toolResults,
    ...(urlState.scenario === '25b-usage-context-popover' || urlState.scenario === 'a13-context-warning-75' || urlState.scenario === 'a13b-usage-ledger-refunds' || urlState.scenario === '25-updater-ready-account'
      ? {
          runMonitor: {
            state: 'read',
            steps: { state: 'idle', lastTurnEnd: 'completed', observedRecords: 4, reason: null },
            budget: {
              state: 'read',
              reason: 'local-estimate',
              consumed: {
                state: 'read',
                at: FIXED_HARNESS_ISO,
                tokens: { uncachedInputTokens: 4280, outputTokens: 1120, cacheReadTokens: 18600, cacheWriteTokens: 640 },
              },
            },
            device: { state: 'read', reason: 'local-device' },
            background: { state: 'idle', reason: 'local-host' },
            context: {
              state: 'read',
              reason: 'local-context',
              at: FIXED_HARNESS_ISO,
              breakdown: { systemTokens: 14000, toolsTokens: 12000, messageTokens: 52000 },
            },
          },
        }
      : {}),
    usage: scenario.usage ?? { state: 'read', plan: { remaining: 820, total: 1000 }, resources: { remaining: 140, total: 200 }, readAt: FIXED_HARNESS_ISO },
    usageTokens: scenario.usageTokens ?? { state: 'read', pressureTokens: 14200, contextWindow: 128000, readAt: FIXED_HARNESS_ISO },
    ...(scenario.billingAccounts !== undefined
      ? { billingAccounts: scenario.billingAccounts }
      : urlState.scenario === 'm61-14-quota-exhausted' || urlState.scenario === 'a05-quote-low-balance'
        ? {}
        : { billingAccounts: M4_ENTERPRISE_ACCOUNTS }),
    ...(urlState.scenario.startsWith('m4-') ? { toolsCatalog: M4_TOOLS_CATALOG_FIXTURE } : {}),
    ...(scenario.storeResilience === undefined ? {} : { storeResilience: scenario.storeResilience }),
    localTokenLimits: {
      state: 'read',
      status: 'ok',
      dailyTokenLimit: 200000,
      sessionTokenLimit: 64000,
      dailyTokens: 18400,
      sessionTokens: 14200,
      sessionScopeKey: matterId,
      exceededKinds: [],
      updatedAt: FIXED_HARNESS_ISO,
      alerts: [],
    },
    notifications: urlState.scenario === 'm61-61-notifications'
      ? M61_NOTIFICATIONS_FIXTURE
      : { state: 'read', unread: 1, items: [] },
    automation: {
      state: 'read',
      schedulerState: 'running',
      definitions: [{
        definitionId: 'auto-def-voc-de',
        name: '德站月度评论与退货巡检',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        workflow: {
          workflowSlug: 'user-sentiment-analysis',
          inputs: { mode: 'quarterly', sourceRef: 'DE-Storefront', deliverableKind: 'report' },
          threshold: { metric: 'negative_ratio_pct', atLeast: 18 },
        },
        enabled: true,
        nextRunAt: '2027-01-01T09:00:00.000Z',
        executor: { workspaceRoot: workspacePath, expertRef: 'amazon-ops', matterRef: null },
      }],
      runs: [
        { runId: 'run-h1-01', definitionId: 'auto-def-voc-de', startedAt: '2026-12-01T09:00:00.000Z', endedAt: '2026-12-01T09:02:10.000Z', outcome: 'succeeded', reason: 'delivered-no-threshold' },
        { runId: 'run-h1-02', definitionId: 'auto-def-voc-de', startedAt: '2026-11-01T09:00:00.000Z', endedAt: '2026-11-01T09:01:40.000Z', outcome: 'succeeded', reason: 'threshold-met' },
        { runId: 'run-h1-03', definitionId: 'auto-def-voc-de', startedAt: '2026-10-01T09:00:00.000Z', endedAt: '2026-10-01T09:00:25.000Z', outcome: 'skipped', reason: 'sample-insufficient' },
      ],
    },
    reviews: { state: 'read', capturedAt: FIXED_HARNESS_ISO, reports: [], findings: [] },
    artifacts: scenario.artifacts ?? { state: 'read', cards: [], preview: { state: 'closed' } },
    ...(scenario.plans === undefined ? {} : { plans: scenario.plans }),
    ...(scenario.acceptance === undefined ? {} : { acceptance: scenario.acceptance }),
    readout: {
      knowledge: {
        state: 'read',
        ...(scenario.expertKnowledgeBindings === undefined ? {} : { expertKnowledgeBindings: scenario.expertKnowledgeBindings }),
        bases: [
          { baseId: 'kb-personal-1', name: '我的德站选品草稿库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 8, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/personal-1', ownershipScope: 'personal' },
          { baseId: 'kb-org-1', name: '运营部审核话术库', kind: 'local', scope: 'workspace', workspaceRefs: [workspaceId], documentCount: 22, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/org-1', ownershipScope: 'org' },
          { baseId: 'kb-eu-rules', name: '欧盟站合规准则库', kind: 'local', scope: 'workspace', workspaceRefs: [workspaceId], documentCount: 14, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/eu-rules', ownershipScope: 'business_domain' },
          { baseId: 'kb-scn-1', name: '旺季推广定价场景库', kind: 'local', scope: 'workspace', workspaceRefs: [workspaceId], documentCount: 11, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/scn-1', ownershipScope: 'business_scenario' },
          { baseId: 'kb-comp-1', name: '全公司财务结算底线', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 5, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/comp-1', ownershipScope: 'company' },
          { baseId: 'kb-sage-pack', name: 'Sage 跨境运营官方法规包', kind: 'local', scope: 'workspace', workspaceRefs: [], documentCount: 46, updatedAt: FIXED_HARNESS_ISO, path: '/knowledge/sage-pack', ownershipScope: 'sage_pack' },
          {
            baseId: 'kb-ext-de',
            name: '德国站外部 ERP 同步库',
            kind: 'mcp',
            scope: 'workspace',
            workspaceRefs: [workspaceId],
            documentCount: 0,
            updatedAt: FIXED_HARNESS_ISO,
            path: '/knowledge/ext-de',
            ownershipScope: 'org',
            mcpBinding: {
              mcpServerName: 'amz-de-store',
              usageProtocol: 'on_demand_query',
              unavailableFallbackText: '连接未就绪，按需外部检索不可用。',
              ownershipScope: 'org',
              sourceRange: {
                connectionId: '11111111-1111-4111-8111-111111111111',
                rangeMode: 'scoped_containers',
                containerRefs: [{ externalId: 'de-voc-bucket', label: 'DE 站点售后文档桶', isDynamicContainer: true }],
                validationState: 'verified',
              },
            },
          },
        ],
        repoWiki: { projects: [] },
      },
      diagnostics: urlState.scenario.startsWith('m4-')
        ? M4_DIAGNOSTICS_FIXTURE
        : {
            appVersion: resolveSageDisplayVersion(),
            build: { distribution: 'internal', trialBuild: false, signingMode: 'adhoc', notarized: false },
            harnessVersion: '1.0.0',
            protocolVersion: '2026-12',
            profileGeneration: 'gen-demo',
            manifestSha256Short: 'fa0da963',
            manifestVerified: true,
            dataRoot: '/sandbox/sage-web-harness',
            ...(urlState.scenario === '25-updater-ready-account'
              ? {
                  updater: {
                    state: 'downloaded',
                    currentVersion: resolveSageDisplayVersion(),
                    availableVersion: '0.2.12',
                    downloadPercent: 100,
                    message: '新版本 v0.2.12 已下载就绪，重启后完成安装。',
                  },
                }
              : {}),
          },
    },
  }
}
