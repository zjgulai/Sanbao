import { buildScenarioWireState } from './harness-sse-scenarios.js'
import type { HarnessUrlState } from './url-state.js'

export const FIXED_HARNESS_ISO = '2026-12-19T00:00:00.000Z'

export function buildDesktopStateEnvelope(options: {
  readonly urlState: HarnessUrlState
  readonly streamingSettled: boolean
  readonly customMessages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
}): Record<string, unknown> {
  const { urlState, streamingSettled, customMessages } = options
  const scenario = buildScenarioWireState(urlState.scenario, streamingSettled, customMessages)
  const matterId = `matter:${urlState.scenario}`
  const workspaceId = 'workspace:demo'
  const workspacePath = '/workspace/sage-demo'

  return {
    service: {
      status: 'unavailable',
      reason: 'authenticated',
      auth: { status: 'signed-in', displayName: null },
      correlation: `corr-${urlState.scenario}`,
      command: null,
    },
    runtime: {
      status: 'ready',
      message: '运行时已连接；不代表任务执行已获授权。',
      retryable: true,
    },
    capability: { observed: true, agentPresets: [{ id: 'amazon-ops', state: 'enabled' }] },
    onboarding: { state: 'read', completed: true },
    activeContext: {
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
        goal: `演示剧本 · ${urlState.scenario}`,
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
    matterList: {
      state: 'read',
      code: null,
      items: [{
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
      }],
      counts: { all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 },
    },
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
      contextUsage: { pressureTokens: 14200, contextWindow: 128000 },
      paused: false,
      pending: [],
      queue: { state: 'read', occurrences: [], reason: null },
    },
    sessionApprovals: scenario.sessionApprovals,
    sessionClarifications: { state: 'read', pending: [], deferred: [], receipts: [], code: null },
    toolResults: scenario.toolResults,
    usage: scenario.usage ?? { state: 'read', plan: { remaining: 820, total: 1000 }, resources: { remaining: 140, total: 200 }, readAt: FIXED_HARNESS_ISO },
    usageTokens: scenario.usageTokens ?? { state: 'read', pressureTokens: 14200, contextWindow: 128000, readAt: FIXED_HARNESS_ISO },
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
    notifications: { state: 'read', unread: 1, items: [] },
    automation: { state: 'read', rules: [], runs: [] },
    reviews: { state: 'read', capturedAt: FIXED_HARNESS_ISO, reports: [], findings: [] },
    artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
    readout: {
      knowledge: {
        state: 'read',
        bases: [{
          baseId: 'kb-eu-rules',
          name: '欧盟站合规准则库',
          kind: 'local',
          scope: 'workspace',
          workspaceRefs: [workspaceId],
          documentCount: 14,
          updatedAt: FIXED_HARNESS_ISO,
          path: '/knowledge/eu-rules',
          ownershipScope: 'business_domain',
        }],
        repoWiki: { projects: [] },
      },
      diagnostics: {
        appVersion: '0.2.11',
        build: { distribution: 'internal', trialBuild: false, signingMode: 'adhoc', notarized: false },
        harnessVersion: '1.0.0',
        protocolVersion: '2026-12',
        profileGeneration: 'gen-demo',
        manifestSha256Short: 'fa0da963',
        manifestVerified: true,
        dataRoot: '/sandbox/sage-web-harness',
      },
    },
  }
}
