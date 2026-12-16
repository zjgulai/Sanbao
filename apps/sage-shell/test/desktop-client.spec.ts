import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { classifyBootstrapState, classifyDesktopState, parseAcceptance, parseAutomation, parseKnowledgeBaseDetail, parseNotifications, readDesktopBootstrapState, readDesktopState } from '../src/product/app/desktop/client/client.js'
import { createAcceptanceStore } from '../src/main/matter/acceptance-store.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createAutomationScheduler, planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { createNotificationStore } from '../src/main/notification/notification-store.js'
import { createArtifactVersions } from '../src/main/matter/artifact-versions.js'
import { createDiagnosticBundle } from '../src/main/settings/diagnostics-bundle.js'
import type { AutomationDefinition, AutomationRun } from '../src/appservice/contracts.js'
import { createDraftStore } from '../src/main/matter/draft-store.js'
import { createMatterCustody } from '../src/main/matter/matter-custody.js'
import { projectBusinessMatter } from '../src/domain/business-matter.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest, parseApprovalAnswerRequest, parseApprovalGrantScopes } from '../src/appservice/route-skeleton.js'
import { createMatterList } from '../src/main/matter/matter-list.js'
import { createWorkspaceMetaStore, createWorkspaceMutations, withWorkspaceMeta } from '../src/main/workspace/workspace-mutations.js'
import { mutateDesktopWorkspace } from '../src/product/app/desktop/workspace/workspace-mutations.js'
import { desktopSessionPayload } from './support/desktop-session-fixture.js'

const denial = { code: 'projection-read-unavailable', stage: 'read-policy', retryable: true, correlation: 'request-1' }

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('desktop service response classification', () => {
  it('treats a successful HTTP denial as blocked, not an empty or ready projection', () => {
    expect(classifyDesktopState(denial)).toEqual({ kind: 'blocked', code: 'projection-read-unavailable' })
  })

  it('does not forward unknown codes, exception messages or paths to the page', () => {
    for (const input of [null, [], {}, { code: '/private/config' }, { code: 'projection-read-unavailable' }]) {
      expect(classifyDesktopState(input)).toEqual({ kind: 'unavailable' })
    }
  })

  it('does not promote a fixture or loose runtime object to live service facts', () => {
    expect(classifyDesktopState({ runtime: { status: 'ready', message: 'secret', retryable: false } })).toEqual({ kind: 'unavailable' })
    expect(classifyDesktopState({ service: { status: 'unavailable' }, matter: { source: 'fixture' }, runtime: { status: 'ready', message: 'secret', retryable: false } })).toEqual({ kind: 'unavailable' })
  })

  it('reads sanitized runtime facts from the actual service envelope, without claiming task availability', async () => {
    const providers = createUnavailableFirstService({ status: 'ready', message: 'private-runtime-canary', retryable: true })
    const payload = await providers.readState().then(response => response.json())
    const result = classifyDesktopState(payload)
    expect(result).toEqual({
      kind: 'read',
      runtime: { status: 'ready', message: '运行时已连接；不代表任务执行已获授权。', retryable: true },
      runtimeCapabilities: { state: 'unavailable' },
      activeContext: { state: 'unavailable', contextGeneration: null },
      workspaces: { state: 'unavailable', reason: 'not-read', entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0 },
      matterLinks: { state: 'unavailable', links: [] },
      artifacts: { state: 'unavailable', cards: [], preview: { state: 'closed' } },
      attachments: { state: 'unavailable', items: [] },
      settingsLeaves: [],
      // A11: the tool catalog slot names its own denial when the producer has no port.
      toolsCatalog: { state: 'unavailable', code: 'tools-catalog-unavailable' },
      matterList: { state: 'unavailable', code: 'matter-list-unavailable', items: [], counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 } },
      usage: { state: 'unavailable', reason: 'usage-provider-unavailable' },
      // R5: the acceptance slot rides the state read and names its store when unwired.
      acceptance: { state: 'unavailable', reason: 'acceptance-store-unavailable' },
      // R10/R11: the notification and automation slots ride the same state read.
      notifications: { state: 'unavailable', reason: 'notification-store-unavailable' },
      automation: { state: 'unavailable', reason: 'automation-store-unavailable' },
      // T9: the domain slot — tickets and the armed Source roster — names its store too.
      domain: { state: 'unavailable', reason: 'domain-store-unavailable' },
      usageTokens: { state: 'unavailable', reason: 'session-channel-unavailable' },
      playbooks: { state: 'unavailable', reason: 'playbook-store-unavailable' },
      playbookRuns: [],
      matterAdmin: { state: 'unavailable', entries: [], trail: [], rename: null, batch: null },
      // The edit-draft shelf rides the state read too. Main scopes it to the active matter,
      // so `unavailable` here means "no matter selected or no port", never "no drafts".
      editDrafts: { state: 'unavailable', drafts: [] },
      inputSelections: { state: 'unavailable', skills: [], skillsNote: null, plugins: [], pluginsNote: null, selected: [], code: 'input-selections-unavailable', at: null },
      sessionPlanMode: { state: 'unavailable', reason: 'plan-mode-provider-unavailable', active: null, pending: false },
      // T4 (dsh-schedule): the catalog slot rides the state read and names its provider.
      scheduleCatalog: { state: 'unavailable', reason: 'schedule-provider-unavailable' },
      // A09 D21: the capability slot's preset roster; no runtimeEffective port means unobserved.
      expertRoster: { observed: false, presets: [] },
      readoutKnowledge: { state: 'unavailable', reason: 'knowledge-store-unavailable' },
      readoutCollaboration: { state: 'unavailable', reason: 'collaboration-store-unavailable' },
      reviews: { state: 'unavailable', code: 'review-store-unavailable' },
      monitor: {
        state: 'unavailable',
        steps: { state: 'unavailable', lastTurnEnd: null, observedRecords: 0, reason: 'monitor-not-read' },
        axes: [
          { name: '预算／用量', state: 'unknown', reason: 'usage-provider-unavailable' },
          { name: '设备', state: 'unknown', reason: 'device-binding-unavailable' },
          { name: '后台', state: 'unknown', reason: 'background-host-unavailable' },
          { name: '上下文', state: 'unknown', reason: 'context-usage-unavailable' },
        ],
      },
    })
    expect(JSON.stringify(result)).not.toContain('private-runtime-canary')
  })

  it('projects local knowledge bases and ungenerated Repo Wiki rows from the state read', async () => {
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: false },
      {
        readout: () => ({
          visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
          plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
          knowledge: {
            state: 'read',
            bases: [{ baseId: 'kb-1', name: '工程手册', scope: 'workspace', workspaceRefs: ['w1'], documentCount: 2, updatedAt: '2026-10-21T00:00:00.000Z', path: '/sage/knowledge/bases/kb-1' }],
            repoWiki: { projects: [] },
          },
          diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
        }),
        workspaceList: async () => ({
          source: 'workspace-follow', state: 'read', reason: null,
          entries: [{ workspaceId: 'w1', path: '/w1', title: '示例项目', sessionCount: 0, createdAt: '2026-10-21T00:00:00.000Z', updatedAt: '2026-10-21T00:00:00.000Z' }],
          order: ['w1'], archivedSessions: 0, frames: 0, unapplied: 0,
        }),
      },
    )
    const payload = await providers.readState().then((response) => response.json())
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.readoutKnowledge).toEqual({
      state: 'read',
      bases: [{ baseId: 'kb-1', name: '工程手册', scope: 'workspace', workspaceRefs: ['w1'], documentCount: 2, updatedAt: '2026-10-21T00:00:00.000Z', path: '/sage/knowledge/bases/kb-1' }],
      repoWiki: { projects: [{ workspaceId: 'w1', title: '示例项目', status: 'ungenerated', pageCount: 0, cardCount: 0 }] },
    })
  })

  it('omits a malformed knowledge readout instead of inventing rows', async () => {
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: false },
      {
        readout: () => ({
          visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
          plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
          knowledge: {
            state: 'read',
            bases: [{ baseId: 'kb-1', name: '工程手册', scope: 'workspace', workspaceRefs: ['w1'], documentCount: -1, updatedAt: '2026-10-21T00:00:00.000Z' }],
            repoWiki: { projects: [] },
          },
          diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
        }),
      },
    )
    const payload = await providers.readState().then((response) => response.json())
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.readoutKnowledge).toBeUndefined()
  })

  it('consumes the production route denial without reading protected projection providers', async () => {
    const workspaceList = vi.fn()
    const providers = createUnavailableFirstService(null, { workspaceList })
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => handleSageServiceRequest(
      new Request(`dsh-app://app${url}`, init),
      { callerBinding: { correlation: 'desktop-read' }, providers },
    ))
    expect(await readDesktopState()).toEqual({ kind: 'blocked', code: 'projection-read-unavailable' })
    expect(workspaceList).not.toHaveBeenCalled()
  })

  it('drives the state read for an executing session and rejects idle as executing', async () => {
    const base = desktopSessionPayload()
    const executing = {
      ...base,
      sessionChannel: { ...base.sessionChannel, execution: 'executing', lastTurnEnd: null },
    }
    const fetcher = vi.fn(async () => Response.json(executing))
    vi.stubGlobal('fetch', fetcher)
    const read = await readDesktopState()
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/state')).toBe(true)
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.session?.execution).toBe('executing')

    // Negative control: an idle read must not be reported as executing.
    const idle = { ...base, sessionChannel: { ...base.sessionChannel, execution: 'idle' } }
    vi.stubGlobal('fetch', async () => Response.json(idle))
    const idleRead = await readDesktopState()
    expect(idleRead.kind).toBe('read')
    if (idleRead.kind !== 'read') return
    expect(idleRead.session?.execution).not.toBe('executing')
  })

  it('drives the state read for a pending clarification and rejects an empty read as pending', async () => {
    const base = desktopSessionPayload()
    const pending = {
      ...base,
      sessionClarifications: {
        state: 'read', code: null,
        pending: [{
          requestId: 'clar:1',
          questions: [{
            questionId: 'q1', question: '这次优先验证哪一部分？', header: '范围确认', detail: '仅影响当前回合',
            options: [{ label: '小型示例', description: '最小闭环' }],
            multiSelect: false, intentKind: null, approveLabel: '确认选择',
          }],
          run: { runSeq: 1, turn: 1 },
          raisedAt: '2026-10-16T00:00:00Z',
        }],
        deferred: [], receipts: [],
      },
    }
    const fetcher = vi.fn(async () => Response.json(pending))
    vi.stubGlobal('fetch', fetcher)
    const read = await readDesktopState()
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/state')).toBe(true)
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.session?.clarifications?.pending).toHaveLength(1)
    expect(read.session?.clarifications?.pending[0]?.requestId).toBe('clar:1')

    // Negative control: an empty pending read must not be reported as waiting.
    const empty = { ...base, sessionClarifications: { state: 'read', code: null, pending: [], deferred: [], receipts: [] } }
    vi.stubGlobal('fetch', async () => Response.json(empty))
    const emptyRead = await readDesktopState()
    expect(emptyRead.kind).toBe('read')
    if (emptyRead.kind !== 'read') return
    expect(emptyRead.session?.clarifications?.pending ?? []).toHaveLength(0)
  })

  it('drives the state read for a completed turn and rejects an aborted turn as completed', async () => {
    const base = desktopSessionPayload()
    const completed = {
      ...base,
      sessionChannel: {
        ...base.sessionChannel,
        execution: 'idle', lastTurnEnd: 'completed',
        turnProcess: { durationMs: 12000, endedAt: null, iterations: 3, fileWrites: [] },
      },
    }
    const fetcher = vi.fn(async () => Response.json(completed))
    vi.stubGlobal('fetch', fetcher)
    const read = await readDesktopState()
    expect(fetcher.mock.calls.some(([url]) => url === '/.sage/state')).toBe(true)
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.session?.lastTurnEnd).toBe('completed')
    expect(read.session?.turnProcess?.durationMs).toBe(12000)
    expect(read.session?.turnProcess?.iterations).toBe(3)

    // Negative control: an aborted turn must not be reported as completed.
    const aborted = {
      ...base,
      sessionChannel: { ...base.sessionChannel, execution: 'idle', lastTurnEnd: 'aborted' },
    }
    vi.stubGlobal('fetch', async () => Response.json(aborted))
    const abortedRead = await readDesktopState()
    expect(abortedRead.kind).toBe('read')
    if (abortedRead.kind !== 'read') return
    expect(abortedRead.session?.lastTurnEnd).not.toBe('completed')
  })

  it('rejects malformed runtime data even when the service envelope exists', async () => {
    const providers = createUnavailableFirstService({ status: 'ready', message: 'ready', retryable: true })
    const payload = await providers.readState().then(response => response.json())
    expect(classifyDesktopState({ ...payload, runtime: { status: 'ready', message: 42, retryable: true } })).toEqual({ kind: 'unavailable' })
    expect(classifyDesktopState({ ...payload, runtime: { status: 'invented', message: 'ready', retryable: true } })).toEqual({ kind: 'unavailable' })
    expect(classifyDesktopState({ ...payload, matter: { projectionSource: 'fixture' } })).toEqual({ kind: 'unavailable' })
  })

  it('performs only the same-origin state read and returns its real denial', async () => {
    const requests: Array<{ url: string; method: string; cache: RequestCache | undefined }> = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      requests.push({ url, method: init.method ?? 'GET', cache: init.cache })
      return Response.json(denial)
    })
    expect(await readDesktopState()).toEqual({ kind: 'blocked', code: 'projection-read-unavailable' })
    expect(requests).toEqual([{ url: '/.sage/state', method: 'GET', cache: 'no-store' }])
  })

  it('does not parse a denied transport body or display its content', async () => {
    vi.stubGlobal('fetch', async () => new Response('private data', { status: 403 }))
    expect(await readDesktopState()).toEqual({ kind: 'unavailable' })
  })

  it('receives successful runtime facts through the actual fetch consumer', async () => {
    const providers = createUnavailableFirstService({ status: 'recovering', message: 'private-canary', retryable: true })
    vi.stubGlobal('fetch', () => providers.readState())
    expect(await readDesktopState()).toEqual({
      kind: 'read',
      runtime: { status: 'recovering', message: '运行时正在恢复。', retryable: true },
      runtimeCapabilities: { state: 'unavailable' },
      activeContext: { state: 'unavailable', contextGeneration: null },
      workspaces: { state: 'unavailable', reason: 'not-read', entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0 },
      matterLinks: { state: 'unavailable', links: [] },
      artifacts: { state: 'unavailable', cards: [], preview: { state: 'closed' } },
      attachments: { state: 'unavailable', items: [] },
      settingsLeaves: [],
      // A11: the tool catalog slot names its own denial when the producer has no port.
      toolsCatalog: { state: 'unavailable', code: 'tools-catalog-unavailable' },
      matterList: { state: 'unavailable', code: 'matter-list-unavailable', items: [], counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 } },
      usage: { state: 'unavailable', reason: 'usage-provider-unavailable' },
      // R5: the acceptance slot rides the state read and names its store when unwired.
      acceptance: { state: 'unavailable', reason: 'acceptance-store-unavailable' },
      // R10/R11: the notification and automation slots ride the same state read.
      notifications: { state: 'unavailable', reason: 'notification-store-unavailable' },
      automation: { state: 'unavailable', reason: 'automation-store-unavailable' },
      // T9: the domain slot — tickets and the armed Source roster — names its store too.
      domain: { state: 'unavailable', reason: 'domain-store-unavailable' },
      usageTokens: { state: 'unavailable', reason: 'session-channel-unavailable' },
      playbooks: { state: 'unavailable', reason: 'playbook-store-unavailable' },
      playbookRuns: [],
      matterAdmin: { state: 'unavailable', entries: [], trail: [], rename: null, batch: null },
      // The edit-draft shelf rides the state read too. Main scopes it to the active matter,
      // so `unavailable` here means "no matter selected or no port", never "no drafts".
      editDrafts: { state: 'unavailable', drafts: [] },
      inputSelections: { state: 'unavailable', skills: [], skillsNote: null, plugins: [], pluginsNote: null, selected: [], code: 'input-selections-unavailable', at: null },
      sessionPlanMode: { state: 'unavailable', reason: 'plan-mode-provider-unavailable', active: null, pending: false },
      // T4 (dsh-schedule): the catalog slot rides the state read and names its provider.
      scheduleCatalog: { state: 'unavailable', reason: 'schedule-provider-unavailable' },
      // A09 D21: the capability slot's preset roster; no runtimeEffective port means unobserved.
      expertRoster: { observed: false, presets: [] },
      readoutKnowledge: { state: 'unavailable', reason: 'knowledge-store-unavailable' },
      readoutCollaboration: { state: 'unavailable', reason: 'collaboration-store-unavailable' },
      reviews: { state: 'unavailable', code: 'review-store-unavailable' },
      monitor: {
        state: 'unavailable',
        steps: { state: 'unavailable', lastTurnEnd: null, observedRecords: 0, reason: 'monitor-not-read' },
        axes: [
          { name: '预算／用量', state: 'unknown', reason: 'usage-provider-unavailable' },
          { name: '设备', state: 'unknown', reason: 'device-binding-unavailable' },
          { name: '后台', state: 'unknown', reason: 'background-host-unavailable' },
          { name: '上下文', state: 'unknown', reason: 'context-usage-unavailable' },
        ],
      },
    })
  })

  it.each(['headers', 'body'] as const)('settles a stalled %s read at the request deadline without retrying', async phase => {
    const controller = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
    let attempts = 0
    let bodyStarted = false
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      attempts += 1
      const signal = init.signal!
      if (phase === 'headers') {
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
      }
      return new Response(new ReadableStream({
        start(stream) {
          bodyStarted = true
          signal.addEventListener('abort', () => stream.error(signal.reason), { once: true })
        },
      }), { headers: { 'content-type': 'application/json' } })
    })
    const pending = readDesktopState()
    await Promise.resolve()
    expect(timeout).toHaveBeenCalledWith(5000)
    if (phase === 'body') expect(bodyStarted).toBe(true)
    controller.abort(new DOMException('private timeout context', 'TimeoutError'))
    expect(await pending).toEqual({ kind: 'unavailable' })
    expect(attempts).toBe(1)
  })

  it('keeps invalid JSON and connection failures unavailable without retries', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>error</html>', { status: 200 }))
    expect(await readDesktopState()).toEqual({ kind: 'unavailable' })
    let calls = 0
    vi.stubGlobal('fetch', async () => { calls += 1; throw new Error('private connection detail') })
    expect(await readDesktopState()).toEqual({ kind: 'unavailable' })
    expect(calls).toBe(1)
  })
})

describe('T03 workspace projection slot parsing', () => {
  const entry = { workspaceId: 'w1', path: '/controlled/w1', title: '一号工作区', sessionCount: 2, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }
  const validWorkspaces = {
    source: 'workspace-follow', state: 'read', reason: null, entries: [entry], order: ['w1'],
    archivedSessions: 1, frames: 3, unapplied: 0,
  }
  const validMatterLinks = {
    state: 'read',
    links: [{ matterRef: 'm1', workspaceRef: 'w1', workspacePath: '/controlled/w1', linkedAt: '2026-01-01T00:00:00Z', isDefault: true }],
    trail: [{ linkId: 'l1', at: '2026-01-01T00:00:00Z', action: 'linked', matterRef: 'm1', workspaceRef: 'w1', actorRef: 'actor:one' }],
  }
  const validActiveContext = { state: 'active', contextGeneration: 1, matterId: 'm1', revisionId: 'r1', workspaceRef: 'w1', frameGeneration: 2 }
  const readPayload = (slots: Record<string, unknown> = {}): unknown => ({
    service: { status: 'unavailable', reason: 'authenticated', correlation: 'c1', auth: { status: 'signed-in', displayName: null }, command: null },
    matter: null,
    runtime: { status: 'ready', message: 'ready', retryable: false },
    ...slots,
  })

  it('carries the three optional slots only after strict per-slot validation', () => {
    expect(classifyDesktopState(readPayload({
      workspaces: validWorkspaces, matterLinks: validMatterLinks, activeContext: validActiveContext,
    }))).toEqual({
      kind: 'read',
      runtime: { status: 'ready', message: '运行时已连接；不代表任务执行已获授权。', retryable: false },
      workspaces: { state: 'read', reason: null, entries: [entry], order: ['w1'], archivedSessions: 1, frames: 3, unapplied: 0 },
      matterLinks: { state: 'read', links: [validMatterLinks.links[0]] },
      activeContext: validActiveContext,
    })
  })

  it.each([
    ['workspaces wrong source', 'workspaces', { ...validWorkspaces, source: 'other' }],
    ['workspaces wrong state enum', 'workspaces', { ...validWorkspaces, state: 'invented' }],
    ['workspaces unknown reason', 'workspaces', { ...validWorkspaces, reason: 'made-up' }],
    ['workspaces entry field type', 'workspaces', { ...validWorkspaces, entries: [{ ...entry, sessionCount: '2' }] }],
    ['workspaces order type', 'workspaces', { ...validWorkspaces, order: 'w1' }],
    ['workspaces counter type', 'workspaces', { ...validWorkspaces, frames: 1.5 }],
    ['matterLinks wrong state enum', 'matterLinks', { ...validMatterLinks, state: 'pending' }],
    ['matterLinks links type', 'matterLinks', { ...validMatterLinks, links: {} }],
    ['matterLinks link field type', 'matterLinks', { ...validMatterLinks, links: [{ ...validMatterLinks.links[0], isDefault: 'yes' }] }],
    ['matterLinks trail action', 'matterLinks', { ...validMatterLinks, trail: [{ ...validMatterLinks.trail[0], action: 'invented' }] }],
    ['activeContext missing active field', 'activeContext', { ...validActiveContext, matterId: '' }],
    ['activeContext active with null generation', 'activeContext', { ...validActiveContext, contextGeneration: null }],
    ['activeContext unavailable with number', 'activeContext', { state: 'unavailable', contextGeneration: 4 }],
    ['activeContext inactive with null', 'activeContext', { state: 'inactive', contextGeneration: null }],
  ])('omits a malformed %s slot without failing the whole read', (_label, key, slot) => {
    const result = classifyDesktopState(readPayload({
      workspaces: validWorkspaces, matterLinks: validMatterLinks, activeContext: validActiveContext, [key]: slot,
    }))
    expect(result.kind).toBe('read')
    expect(result.kind === 'read' && key in result).toBe(false)
  })

  it('keeps the blocked classification ahead of any slot content', () => {
    expect(classifyDesktopState({ ...denial, workspaces: validWorkspaces, matterLinks: validMatterLinks, activeContext: validActiveContext }))
      .toEqual({ kind: 'blocked', code: 'projection-read-unavailable' })
  })
})

describe('T02 local-system bootstrap classification', () => {
  it('classifies the assembled bootstrap DTO into the closed desktop shape', async () => {
    const providers = createUnavailableFirstService(null, {
      bootstrapRead: async () => Response.json({ runtime: { status: 'ready' }, auth: { status: 'signed-out' }, display: { theme: 'system', density: 'comfortable' }, identityFailure: null, trialActive: false }),
    })
    const payload = await providers.bootstrapRead().then(response => response.json())
    expect(classifyBootstrapState(payload)).toEqual({
      kind: 'read',
      state: { runtime: 'ready', auth: 'signed-out', theme: 'system', density: 'comfortable', identityFailure: null, trialActive: false },
    })
  })

  it('fails to unavailable for the stable denial, unknown keys and malformed enums', () => {
    expect(classifyBootstrapState({ code: 'bootstrap-unavailable', stage: 'local-system', retryable: true, correlation: 'x' }))
      .toEqual({ kind: 'unavailable', code: 'bootstrap-unavailable' })
    const valid = { runtime: { status: 'ready' }, auth: { status: 'signed-in' }, display: { theme: 'light', density: 'compact' }, identityFailure: null, trialActive: false }
    expect(classifyBootstrapState(valid)).toMatchObject({ kind: 'read' })
    expect(classifyBootstrapState({ ...valid, extra: 1 })).toEqual({ kind: 'unavailable', code: null })
    expect(classifyBootstrapState({ ...valid, auth: { status: 'signed-in', displayName: 'canary-name' } })).toEqual({ kind: 'unavailable', code: null })
    expect(classifyBootstrapState({ ...valid, display: { theme: 'neon', density: 'compact' } })).toEqual({ kind: 'unavailable', code: null })
    expect(classifyBootstrapState({ ...valid, identityFailure: 'nope' })).toEqual({ kind: 'unavailable', code: null })
    expect(classifyBootstrapState({ ...valid, trialActive: 'yes' })).toEqual({ kind: 'unavailable', code: null })
    expect(classifyBootstrapState(null)).toEqual({ kind: 'unavailable', code: null })
  })

  it('reads the bootstrap path with GET and stays unavailable on transport failure', async () => {
    const fetcher = vi.fn(async () => Response.json({ runtime: { status: 'recovering' }, auth: { status: 'pending' }, display: { theme: 'dark', density: 'comfortable' }, identityFailure: null, trialActive: true }))
    vi.stubGlobal('fetch', fetcher)
    expect(await readDesktopBootstrapState()).toEqual({
      kind: 'read',
      state: { runtime: 'recovering', auth: 'pending', theme: 'dark', density: 'comfortable', identityFailure: null, trialActive: true },
    })
    expect(fetcher.mock.calls[0]?.[0]).toBe('/.sage/bootstrap')
    expect((fetcher.mock.calls[0]?.[1] as RequestInit).method).toBe('GET')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('private bootstrap path') }))
    const failed = await readDesktopBootstrapState()
    expect(failed).toEqual({ kind: 'unavailable', code: null })
    expect(JSON.stringify(failed)).not.toContain('private bootstrap path')
  })
})

describe('R2/R3/R4 data-plane contract', () => {
  const envelope = (slots: Record<string, unknown> = {}): unknown => ({
    service: { status: 'unavailable', reason: 'authenticated', correlation: 'c1', auth: { status: 'signed-in', displayName: null }, command: null },
    matter: null,
    runtime: { status: 'ready', message: 'ready', retryable: false },
    ...slots,
  })

  it('carries the saved workspace meta and the matter workspace fields', () => {
    const result = classifyDesktopState(envelope({
      workspaces: {
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{
          workspaceId: 'w1', path: '/Users/someone/w1', title: '经营分析', sessionCount: 2,
          createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
          icon: '闪电', color: '蓝', description: '季度经营复盘',
        }],
        order: ['w1'], archivedSessions: 0, frames: 1, unapplied: 0,
      },
      matterList: {
        state: 'read', code: null,
        items: [{
          itemId: 'm1', matterRef: 'm1', title: '经营复盘', workspaceRef: 'w1', workspaceTitle: '经营分析',
          partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active',
          updatedAt: '2026-01-01T00:00:00Z',
        }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    }))
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.workspaces?.entries[0]).toEqual({
      workspaceId: 'w1', path: '/Users/someone/w1', title: '经营分析', sessionCount: 2,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
      icon: '闪电', color: '蓝', description: '季度经营复盘',
    })
    expect(result.matterList?.items[0]).toMatchObject({ workspaceRef: 'w1', workspaceTitle: '经营分析' })
  })

  it('keeps the workspace fields null on a payload that predates them', () => {
    const result = classifyDesktopState(envelope({
      matterList: {
        state: 'read', code: null,
        items: [{
          itemId: 'm1', matterRef: 'm1', title: '经营复盘',
          partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active',
          updatedAt: '2026-01-01T00:00:00Z',
        }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    }))
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.matterList?.items[0]).toMatchObject({ workspaceRef: null, workspaceTitle: null })
  })

  it('routes a settings general write to the settings provider', async () => {
    const settingsWrite = vi.fn(async () => Response.json({ state: 'saved', family: 'general', savedAt: '2026-01-01T00:00:00.000Z' }))
    const providers = createUnavailableFirstService(null, { settingsWrite })
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'general', patch: { promptSuggestions: true } }),
      }),
      { callerBinding: { correlation: 'r2' }, providers },
    )
    expect(response.status).toBe(200)
    expect(settingsWrite).toHaveBeenCalledWith({ family: 'general', patch: { promptSuggestions: true } })
    expect(await response.json()).toMatchObject({ state: 'saved', family: 'general' })
  })

  it('routes a workspace meta action and rejects a title member it does not own', async () => {
    const mutateWorkspace = vi.fn(async (request: { readonly kind: string, readonly workspaceId: string }) =>
      ({ state: 'settled' as const, kind: 'meta' as const, workspaceId: request.workspaceId, meta: { icon: '闪电' } }))
    const providers = createUnavailableFirstService(null, { mutateWorkspace: mutateWorkspace as never })
    const request = (body: unknown): Request => new Request('dsh-app://app/.sage/workspace/mutate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const accepted = await handleSageServiceRequest(
      request({ kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电' } }),
      { callerBinding: { correlation: 'r3' }, providers },
    )
    expect(accepted.status).toBe(200)
    expect(mutateWorkspace).toHaveBeenCalledWith({ kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电' } })
    // The title rides rename; a meta body that names it is not this grammar.
    const refused = await handleSageServiceRequest(
      request({ kind: 'meta', workspaceId: 'w1', meta: { title: '改名' } }),
      { callerBinding: { correlation: 'r3' }, providers },
    )
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'invalid-workspace-mutation' })
  })
})

describe('R3 workspace meta store and R4 matter workspace projection', () => {
  const makeStore = async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-workspace-meta-'))
    const file = join(root, 'preferences', 'workspace-meta.v1')
    const deps = { file, now: () => '2026-01-01T00:00:00.000Z', randomKey: () => randomBytes(32) }
    return { root, file, deps }
  }

  it('saves icon / color / description and reads them back after a restart', async () => {
    const { root, deps } = await makeStore()
    try {
      const first = createWorkspaceMetaStore(deps)
      expect(first.save('w1', { icon: '闪电', color: '蓝' })).toMatchObject([{ workspaceId: 'w1', icon: '闪电', color: '蓝' }])
      // A fresh store over the same file is the restart: the sealed document must read back.
      const second = createWorkspaceMetaStore(deps)
      expect(second.records()).toEqual([{ workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z', icon: '闪电', color: '蓝' }])
      expect(second.save('w2', { description: '季度复盘' })).toHaveLength(2)
      expect(createWorkspaceMetaStore(deps).records().map((record) => record.workspaceId).sort()).toEqual(['w1', 'w2'])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('decorates only the rows the store names and settles the meta action', async () => {
    const { root, deps } = await makeStore()
    try {
      const store = createWorkspaceMetaStore(deps)
      store.save('w1', { icon: '闪电' })
      const status = {
        source: 'workspace-follow' as const, state: 'read' as const, reason: null,
        entries: [
          { workspaceId: 'w1', path: '/w1', title: '示例项目', sessionCount: 0, createdAt: 't', updatedAt: 't' },
          { workspaceId: 'w2', path: '/w2', title: '另一个', sessionCount: 0, createdAt: 't', updatedAt: 't' },
        ],
        order: ['w1', 'w2'], archivedSessions: 0, frames: 0, unapplied: 0,
      }
      const merged = withWorkspaceMeta(status, store.records())
      expect(merged.entries[0]).toMatchObject({ workspaceId: 'w1', icon: '闪电' })
      expect(merged.entries[1]).not.toHaveProperty('icon')

      const mutate = createWorkspaceMutations(async () => ({ ok: true, result: {} }), store)
      expect(await mutate({ kind: 'meta', workspaceId: 'w1', meta: { color: '蓝' } }))
        .toEqual({ state: 'settled', kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电', color: '蓝' } })
      // Without the store the action is a named refusal, never a silent keep.
      expect(await createWorkspaceMutations(async () => ({ ok: true, result: {} }))({ kind: 'meta', workspaceId: 'w1', meta: { icon: '星标' } }))
        .toEqual({ state: 'refused', kind: 'meta', code: 'workspace-meta-store-unavailable' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('projects the linked workspace title onto the matter row and leaves it null without a link', () => {
    const list = createMatterList({
      listDraftFacts: () => ({
        state: 'ready' as const,
        facts: [
          { draftId: 'd1', matterRef: 'm1', title: '经营复盘', attempt: null, updatedAt: '2026-01-01T00:00:00Z' },
          { draftId: 'd2', matterRef: 'm2', title: '另一个事项', attempt: null, updatedAt: '2026-01-02T00:00:00Z' },
        ],
      }),
      pendingCount: () => 0,
      acceptanceCandidateCount: () => 0,
      workspaceOf: (matterRef) => matterRef === 'm1' ? { workspaceRef: 'w1', title: '经营分析' } : null,
    })
    const state = list.derive()
    const byId = new Map(state.items.map((item) => [item.itemId, item]))
    expect(byId.get('m1')).toMatchObject({ workspaceRef: 'w1', workspaceTitle: '经营分析' })
    expect(byId.get('m2')).toMatchObject({ workspaceRef: null, workspaceTitle: null })
  })

  it('R3 client: posts exactly the meta members and takes the settled echo as the save receipt', async () => {
    const requests = vi.fn(async () => Response.json({
      state: 'settled', kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电', color: '蓝', description: '季度复盘' },
    }))
    vi.stubGlobal('fetch', requests)
    expect(await mutateDesktopWorkspace({ kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电', color: '蓝', description: '季度复盘' } }))
      .toEqual({ state: 'settled', mutation: { kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电', color: '蓝', description: '季度复盘' } } })
    const [url, init] = requests.mock.calls[0]!
    expect(url).toBe('/.sage/workspace/mutate')
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ kind: 'meta', workspaceId: 'w1', meta: { icon: '闪电', color: '蓝', description: '季度复盘' } })
  })

  it('R3 client: refuses an empty meta member locally instead of posting it', async () => {
    const requests = vi.fn()
    vi.stubGlobal('fetch', requests)
    expect(await mutateDesktopWorkspace({ kind: 'meta', workspaceId: 'w1', meta: { description: '' } }))
      .toEqual({ state: 'refused', code: 'invalid-workspace-mutation' })
    expect(requests).not.toHaveBeenCalled()
  })
})

describe('R5/R7/R8 data-plane contract', () => {
  const makeAcceptance = async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-acceptance-'))
    let id = 0
    const store = createAcceptanceStore({
      file: join(root, 'acceptance', 'decisions.v1'),
      now: () => '2026-11-08T00:00:00.000Z',
      nextId: () => `id-${String(++id)}`,
      randomKey: () => randomBytes(32),
    })
    const post = async (body: unknown): Promise<Response> => {
      const providers = createUnavailableFirstService(null, {
        acceptanceDecide: async (request) => Response.json(store.decide(request)),
      })
      return handleSageServiceRequest(
        new Request('dsh-app://app/.sage/acceptance/decide', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        }),
        { callerBinding: { correlation: 'r5' }, providers },
      )
    }
    return { root, store, post }
  }

  it('R5: rejects a returned decision with no reason at the route, before any store write', async () => {
    const { post, store } = await makeAcceptance()
    const response = await post({ matterRef: 'm1', outcome: 'returned', artifactVersion: 'v1', reason: '   ' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'invalid-acceptance-decision' })
    expect(store.snapshot()).toEqual({ state: 'read', decisions: [], locks: [] })
  })

  it('R5: an accepted decision with lock pins the version, and the locked matter refuses a second decision', async () => {
    const { post, store } = await makeAcceptance()
    const accepted = await post({ matterRef: 'm1', outcome: 'accepted', artifactVersion: 'v1', reason: '', lock: true })
    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({
      state: 'saved',
      decision: { matterRef: 'm1', outcome: 'accepted', artifactVersion: 'v1' },
      lock: { matterRef: 'm1', artifactVersion: 'v1' },
    })
    const returned = await post({ matterRef: 'm1', outcome: 'returned', artifactVersion: 'v1', reason: '还差一节' })
    expect(returned.status).toBe(200)
    expect(await returned.json()).toMatchObject({ state: 'refused', code: 'acceptance-locked' })
    expect(store.snapshot()).toMatchObject({ state: 'read', locks: [{ matterRef: 'm1', artifactVersion: 'v1' }] })
  })

  it('R5: an accepted decision without lock keeps the matter open', async () => {
    const { post } = await makeAcceptance()
    const first = await post({ matterRef: 'm1', outcome: 'accepted', artifactVersion: 'v1', reason: '' })
    expect(await first.json()).toMatchObject({ state: 'saved', lock: null })
    const second = await post({ matterRef: 'm1', outcome: 'returned', artifactVersion: 'v1', reason: '重新看了一遍' })
    expect(await second.json()).toMatchObject({ state: 'saved', decision: { outcome: 'returned', reason: '重新看了一遍' } })
  })

  it('R5: the state slot parses the decision list and the lock list as real facts', () => {
    const payload = {
      service: { status: 'unavailable', reason: 'authenticated', correlation: 'c1', auth: { status: 'signed-in', displayName: null }, command: null },
      matter: null,
      runtime: { status: 'ready', message: 'ready', retryable: false },
      acceptance: {
        state: 'read',
        decisions: [{ decisionId: 'acceptance-1', matterRef: 'm1', outcome: 'accepted', reason: '', artifactVersion: 'v1', decidedAt: '2026-11-08T00:00:00.000Z' }],
        locks: [{ matterRef: 'm1', artifactVersion: 'v1', lockedAt: '2026-11-08T00:00:00.000Z' }],
      },
    }
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.acceptance).toMatchObject({
      state: 'read',
      decisions: [{ outcome: 'accepted', artifactVersion: 'v1' }],
      locks: [{ matterRef: 'm1', artifactVersion: 'v1' }],
    })
    expect(parseAcceptance({ state: 'unavailable', reason: 'acceptance-store-unavailable' }))
      .toEqual({ state: 'unavailable', reason: 'acceptance-store-unavailable' })
    expect(parseAcceptance({ state: 'read', decisions: [], locks: [], extra: true })).toEqual({ state: 'read', decisions: [], locks: [] })
  })

  it('R8: serves one named base detail and rejects a missing baseId before the provider', async () => {
    const knowledgeRead = vi.fn(async () => Response.json({
      state: 'read',
      base: { baseId: 'kb-1', name: '资料库', scope: 'user', workspaceRefs: [], documentCount: 1, updatedAt: '2026-11-08T00:00:00.000Z', path: '/root/knowledge/bases/kb-1' },
      entries: [{ entryId: 'ke-1', baseId: 'kb-1', title: '第一条', content: '正文', createdAt: '2026-11-08T00:00:00.000Z', sourceRef: null }],
    }))
    const providers = createUnavailableFirstService(null, { knowledgeRead })
    const ok = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/detail?baseId=kb-1', { method: 'GET' }),
      { callerBinding: { correlation: 'r8' }, providers },
    )
    expect(ok.status).toBe(200)
    expect(knowledgeRead).toHaveBeenCalledWith({ baseId: 'kb-1' })
    const detail = parseKnowledgeBaseDetail(await ok.json())
    expect(detail).toMatchObject({ state: 'read', entries: [{ entryId: 'ke-1', sourceRef: null }] })
    const refused = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/knowledge/detail', { method: 'GET' }),
      { callerBinding: { correlation: 'r8' }, providers },
    )
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({ code: 'invalid-knowledge-read' })
  })

  it('R7: the create grammar accepts one exact fork source and the store carries it into conversion', async () => {
    const providers = createUnavailableFirstService(null)
    const post = async (body: unknown): Promise<Response> => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/draft/create', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 'r7' }, providers },
    )
    // The route grammar is the assertion here: the protected-effect admission sits behind it, so
    // a parsed body still answers the honest unavailable in this assembly. A 400 would mean the
    // fork source never became a request.
    expect((await post({ rawInput: '从这里分叉', forkSource: { sessionId: 's1', turn: 3 } })).status).toBe(200)
    expect((await post({ rawInput: '坏来源', forkSource: { sessionId: 's1', turn: -1 } })).status).toBe(400)
    expect((await post({ rawInput: '多余成员', forkSource: { sessionId: 's1', turn: 3, extra: true } })).status).toBe(400)
    expect((await post({ rawInput: '普通草稿' })).status).toBe(200)

    const root = await mkdtemp(join(tmpdir(), 'sage-draft-fork-'))
    let id = 0
    const store = createDraftStore({
      draftsDir: join(root, 'drafts'),
      now: () => '2026-11-08T00:00:00.000Z',
      nextId: () => `id-${String(++id)}`,
      randomKey: () => randomBytes(32),
    })
    const created = store.create('从这里分叉', true, { sessionId: 's1', turn: 3 })
    expect(created?.state).toBe('ready')
    if (created === undefined || created.state === 'locked') throw new Error('draft not created')
    const draftId = created.drafts[0]!.draftId
    expect(created.drafts[0]!.forkSource).toEqual({ sessionId: 's1', turn: 3 })
    store.update(draftId, { fields: { goal: '目标', deliverable: '交付', responsibility: '负责人' } }, true)
    const prepared = store.prepareConversion(draftId, true)
    expect(prepared.state).toBe('ready')
    if (prepared.state !== 'ready') return
    expect(JSON.parse(prepared.request.payload.forkSource ?? 'null')).toEqual({ sessionId: 's1', turn: 3 })

  })

  it('R6: accepts a shortcuts family save and rejects a repeated key combination', async () => {
    const settingsWrite = vi.fn(async () => Response.json({ state: 'saved', family: 'shortcuts', savedAt: '2026-11-08T00:00:00.000Z' }))
    const providers = createUnavailableFirstService(null, { settingsWrite })
    const post = async (patch: unknown): Promise<Response> => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: 'shortcuts', patch }),
      }),
      { callerBinding: { correlation: 'r6' }, providers },
    )
    const saved = await post({ bindings: [{ command: '发送消息', keys: '⌘ Enter' }] })
    expect(saved.status).toBe(200)
    expect(settingsWrite).toHaveBeenCalledWith({ family: 'shortcuts', patch: { bindings: [{ command: '发送消息', keys: '⌘ Enter' }] } })
    const conflict = await post({ bindings: [{ command: '发送消息', keys: '⌘ Enter' }, { command: '新对话', keys: '⌘ Enter' }] })
    expect(conflict.status).toBe(400)
    expect(await conflict.json()).toMatchObject({ code: 'invalid-settings-write' })
  })
})

describe('R7 fork source reaches the created matter', () => {
  it('folds the message the draft was forked from into the creation scope', async () => {
    const physical = await realpath(tmpdir())
    const container = await mkdtemp(join(physical, 'sage-fork-source-'))
    const home = join(container, 'home')
    const root = join(container, 'Sage')
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(root, { mode: 0o700 })
    const paths = resolveSagePaths({ home, platform: 'darwin', root })
    const custody = createMatterCustody({ sagePaths: paths, clock: () => '2026-11-08T00:00:00Z' })
    const store = openBusinessMatterEventStore({
      sagePaths: paths, maxStreamEvents: 4096, maxPayloadBytes: 1024 * 1024,
      busyTimeoutMs: 2000, clock: () => '2026-11-08T00:00:00Z',
    })
    try {
      const intent = {
        matterId: 'draft:draft-1',
        revisionId: 'draft-revision:1',
        actionType: 'create-matter' as const,
        actionScope: 'revision' as const,
        payload: {
          goal: '把首屏做出来',
          deliverable: '可运行的首屏',
          responsibleParty: '负责人甲',
          forkSource: JSON.stringify({ sessionId: 's1', turn: 3 }),
        },
        origin: 'renderer-action' as const,
      }
      expect(custody.createMatter({ intent, correlation: 'corr-fork' })).toEqual({ receiptRef: 'matter:corr-fork' })
      const loaded = store.load('matter:corr-fork')
      expect(loaded.kind).toBe('loaded')
      if (loaded.kind !== 'loaded') return
      expect(projectBusinessMatter(loaded.matter).revisions[0]!.scope)
        .toBe('交付物：可运行的首屏\n来源：会话 s1 第 3 轮分叉')
      // A malformed source refuses the creation instead of silently dropping the origin.
      expect(custody.createMatter({
        intent: { ...intent, matterId: 'draft:draft-2', payload: { ...intent.payload, forkSource: '{' } },
        correlation: 'corr-fork-bad',
      })).toEqual({ denied: 'custody-unavailable' })
    } finally {
      store.close()
      custody.close()
      await rm(container, { recursive: true, force: true })
    }
  })
})

describe('R10/R11 notification and automation data plane', () => {
  const NOW = '2026-11-08T00:00:00.000Z'

  const makeNotifications = async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-notifications-'))
    let id = 0
    const deps = {
      file: join(root, 'notifications', 'records.v1'),
      now: () => NOW,
      nextId: () => `id-${++id}`,
      randomKey: () => randomBytes(32),
    }
    return { deps, store: createNotificationStore(deps) }
  }

  const makeAutomation = async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-automation-'))
    let id = 0
    const deps = {
      definitionsFile: join(root, 'automation', 'definitions.v1'),
      runsFile: join(root, 'automation', 'runs.v1'),
      now: () => NOW,
      nextId: () => `id-${++id}`,
      randomKey: () => randomBytes(32),
    }
    return { deps, store: createAutomationStore(deps) }
  }

  it('R10: unread is computed from the records, and mark-read survives a store restart', async () => {
    const { deps, store } = await makeNotifications()
    store.write({ operation: 'record', kind: 'task', title: '待办', body: '一条' })
    store.write({ operation: 'record', kind: 'system', title: '系统', body: '' })
    expect(store.snapshot()).toMatchObject({ state: 'read', unread: 2 })
    const first = store.snapshot()
    if (first.state !== 'read') return
    const mark = store.write({ operation: 'mark-read', notificationId: first.items[0]!.notificationId })
    expect(mark).toMatchObject({ state: 'saved', changed: 1, record: { readAt: NOW } })
    expect(store.snapshot()).toMatchObject({ state: 'read', unread: 1 })
    const reopened = createNotificationStore({ ...deps, nextId: () => 'other', randomKey: () => randomBytes(32) })
    expect(reopened.snapshot()).toMatchObject({ state: 'read', unread: 1 })
    expect(reopened.write({ operation: 'mark-all-read' })).toMatchObject({ state: 'saved', record: null, changed: 1 })
    expect(reopened.snapshot()).toMatchObject({ state: 'read', unread: 0 })
  })

  it('R10: marking an unknown id is a named refusal, not a fake receipt', async () => {
    const { store } = await makeNotifications()
    expect(store.write({ operation: 'mark-read', notificationId: 'missing' })).toEqual({ state: 'refused', code: 'notification-not-found' })
    expect(store.snapshot()).toEqual({ state: 'read', items: [], unread: 0 })
  })

  it('R10: the 500-record cap evicts the oldest createdAt rows', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sage-notifications-cap-'))
    let tick = 0
    const store = createNotificationStore({
      file: join(root, 'notifications', 'records.v1'),
      now: () => new Date(Date.UTC(2026, 10, 8, 0, 0, 0) + (tick++) * 1000).toISOString(),
      nextId: () => `id-${tick}`,
      randomKey: () => randomBytes(32),
    })
    for (let index = 0; index < 501; index += 1) {
      store.write({ operation: 'record', kind: 'system', title: `t${index}`, body: '' })
    }
    const snapshot = store.snapshot()
    expect(snapshot.state).toBe('read')
    if (snapshot.state !== 'read') return
    expect(snapshot.items).toHaveLength(500)
    expect(snapshot.items[0]!.title).toBe('t1')
    expect(snapshot.items.at(-1)!.title).toBe('t500')
    expect(snapshot.unread).toBe(500)
  })

  it('R10: the route accepts the three operations and rejects a blank title before the store', async () => {
    const { store } = await makeNotifications()
    const post = async (body: unknown): Promise<Response> => {
      const providers = createUnavailableFirstService(null, {
        notificationWrite: async (request) => Response.json(store.write(request)),
      })
      return handleSageServiceRequest(
        new Request('dsh-app://app/.sage/notifications', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        }),
        { callerBinding: { correlation: 'r10' }, providers },
      )
    }
    expect(await (await post({ operation: 'record', kind: 'task', title: '新通知', body: '正文' })).json())
      .toMatchObject({ state: 'saved', record: { kind: 'task', readAt: null }, changed: 1 })
    const markedAll = await post({ operation: 'mark-all-read' })
    expect(await markedAll.json()).toMatchObject({ state: 'saved', changed: 1 })
    const markMissing = await post({ operation: 'mark-read', notificationId: 'missing' })
    expect(await markMissing.json()).toMatchObject({ state: 'refused', code: 'notification-not-found' })
    const invalid = await post({ operation: 'record', kind: 'task', title: '   ', body: '' })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: 'invalid-notification-write' })
    const wrongMethod = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/notifications', { method: 'GET' }),
      { callerBinding: { correlation: 'r10' }, providers: createUnavailableFirstService(null) },
    )
    expect(wrongMethod.status).toBe(405)
  })

  it('R11: an enabled definition with no Playbook is refused and never scheduled', async () => {
    const { store } = await makeAutomation()
    expect(store.writeRequest({ operation: 'save', definition: { name: '无本自动化', schedule: { kind: 'manual' }, playbookRef: null, enabled: true } }))
      .toEqual({ state: 'refused', code: 'automation-no-playbook' })
    expect(store.snapshot('running')).toEqual({ state: 'read', definitions: [], runs: [], schedulerState: 'running' })
    expect(store.writeRequest({ operation: 'enable', definitionId: 'missing' })).toEqual({ state: 'refused', code: 'automation-not-found' })
    expect(store.writeRequest({ operation: 'disable', definitionId: 'missing' })).toEqual({ state: 'refused', code: 'automation-not-found' })
    expect(store.writeRequest({ operation: 'run-now', definitionId: 'missing' })).toEqual({ state: 'refused', code: 'automation-not-found' })
  })

  it('R11: save/enable/disable own nextRunAt, and run-now records the honest skipped boundary', async () => {
    const { deps, store } = await makeAutomation()
    const saved = store.writeRequest({
      operation: 'save',
      definition: { name: '五分钟巡检', schedule: { kind: 'minutes', everyMinutes: 5 }, playbookRef: 'playbook-1', enabled: true },
    })
    expect(saved).toMatchObject({
      state: 'saved',
      definition: { definitionId: 'automation-id-1', enabled: true, nextRunAt: '2026-11-08T00:05:00.000Z' },
    })
    const disabled = store.writeRequest({ operation: 'disable', definitionId: 'automation-id-1' })
    expect(disabled).toMatchObject({ state: 'saved', definition: { enabled: false, nextRunAt: null } })
    expect(store.writeRequest({ operation: 'enable', definitionId: 'automation-id-1' }))
      .toMatchObject({ state: 'saved', definition: { enabled: true, nextRunAt: '2026-11-08T00:05:00.000Z' } })
    const ran = store.writeRequest({ operation: 'run-now', definitionId: 'automation-id-1' })
    expect(ran).toMatchObject({ state: 'ran', run: { outcome: 'skipped', reason: 'executor-not-wired', endedAt: NOW } })
    // Restart: a fresh store over the same sealed files answers the same facts, not an empty list.
    const reopened = createAutomationStore({ ...deps, nextId: () => 'other', randomKey: () => randomBytes(32) })
    expect(reopened.snapshot('stopped')).toMatchObject({
      state: 'read',
      definitions: [{ definitionId: 'automation-id-1', enabled: true }],
      runs: [{ outcome: 'skipped', reason: 'executor-not-wired' }],
    })
  })

  it('R11: one tick fires once, advances from now, and never backfills missed ticks', async () => {
    const definition = {
      definitionId: 'automation-1',
      name: '巡检',
      schedule: { kind: 'minutes' as const, everyMinutes: 5 },
      playbookRef: 'playbook-1',
      enabled: true,
      nextRunAt: '2026-11-08T00:05:00.000Z',
    }
    const due = planAutomationTick('2026-11-08T00:05:00.000Z', [definition], () => 'r1')
    expect(due.runs).toEqual([{
      runId: 'automation-run-r1', definitionId: 'automation-1',
      startedAt: '2026-11-08T00:05:00.000Z', endedAt: '2026-11-08T00:05:00.000Z',
      outcome: 'skipped', reason: 'executor-not-wired',
    }])
    expect(due.definitions[0]!.nextRunAt).toBe('2026-11-08T00:10:00.000Z')
    // 25 minutes late: still exactly one run, and the next tick moves from `now`, not from the
    // missed slot — four missed ticks are skipped, never replayed.
    const late = planAutomationTick('2026-11-08T00:30:00.000Z', [definition], () => 'r2')
    expect(late.runs).toHaveLength(1)
    expect(late.definitions[0]!.nextRunAt).toBe('2026-11-08T00:35:00.000Z')
    const early = planAutomationTick('2026-11-08T00:04:00.000Z', [definition], () => 'r3')
    expect(early.runs).toEqual([])
    const pausedDefinition = { ...definition, enabled: false }
    expect(planAutomationTick('2026-11-08T00:30:00.000Z', [pausedDefinition], () => 'r4').runs).toEqual([])
  })

  it('R11: a persisted enabled definition with no Playbook fails once and is disarmed', async () => {
    const plan = planAutomationTick(NOW, [{
      definitionId: 'automation-1',
      name: '坏定义',
      schedule: { kind: 'minutes', everyMinutes: 5 },
      playbookRef: null,
      enabled: true,
      nextRunAt: NOW,
    }], () => 'r1')
    expect(plan.runs).toEqual([{
      runId: 'automation-run-r1', definitionId: 'automation-1',
      startedAt: NOW, endedAt: NOW, outcome: 'failed', reason: 'no-playbook',
    }])
    expect(plan.definitions[0]).toMatchObject({ enabled: false, nextRunAt: null })
  })

  it('R11: pause really stops firing; resume rebases instead of running the missed slot', async () => {
    let ledger: { definitions: readonly AutomationDefinition[], runs: readonly AutomationRun[] } = {
      definitions: [{
        definitionId: 'automation-1',
        name: '巡检',
        schedule: { kind: 'minutes', everyMinutes: 5 },
        playbookRef: 'playbook-1',
        enabled: true,
        nextRunAt: '2026-11-08T00:00:00.000Z',
      }],
      runs: [],
    }
    const scheduler = createAutomationScheduler({
      ledger: { read: () => ledger, commit: (next) => { ledger = next; return true } },
      now: () => '2026-11-08T00:07:00.000Z',
      runId: () => 'r1',
      intervalMs: 60_000,
    })
    scheduler.start()
    scheduler.pause()
    scheduler.tick()
    expect(ledger.runs).toHaveLength(0)
    scheduler.resume()
    expect(ledger.definitions[0]!.nextRunAt).toBe('2026-11-08T00:12:00.000Z')
    scheduler.tick()
    expect(ledger.runs).toHaveLength(0)
    scheduler.stop()
    expect(scheduler.state()).toBe('stopped')
  })

  it('R11: the route accepts the four operations and rejects an out-of-range schedule', async () => {
    const { store } = await makeAutomation()
    const post = async (body: unknown): Promise<Response> => {
      const providers = createUnavailableFirstService(null, {
        automationWrite: async (request) => Response.json(store.writeRequest(request)),
      })
      return handleSageServiceRequest(
        new Request('dsh-app://app/.sage/automation', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        }),
        { callerBinding: { correlation: 'r11' }, providers },
      )
    }
    const saved = await post({
      operation: 'save',
      definition: { name: '巡检', schedule: { kind: 'minutes', everyMinutes: 5 }, playbookRef: 'playbook-1', enabled: true },
    })
    expect(await saved.json()).toMatchObject({ state: 'saved', definition: { nextRunAt: '2026-11-08T00:05:00.000Z' } })
    const ran = await post({ operation: 'run-now', definitionId: 'automation-id-1' })
    expect(await ran.json()).toMatchObject({ state: 'ran', run: { outcome: 'skipped', reason: 'executor-not-wired' } })
    const invalid = await post({
      operation: 'save',
      definition: { name: '巡检', schedule: { kind: 'minutes', everyMinutes: 0 }, playbookRef: 'playbook-1', enabled: true },
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: 'invalid-automation-write' })
  })

  it('R10/R11: the state parsers recompute unread and keep the scheduler fact', () => {
    const payload = {
      service: { status: 'unavailable', reason: 'authenticated', correlation: 'c1', auth: { status: 'signed-in', displayName: null }, command: null },
      matter: null,
      runtime: { status: 'ready', message: 'ready', retryable: false },
      notifications: {
        state: 'read',
        items: [{ notificationId: 'n1', kind: 'task', title: '通知', body: '', readAt: null, createdAt: '2026-11-08T00:00:00.000Z' }],
        unread: 99,
      },
      automation: {
        state: 'read',
        definitions: [{
          definitionId: 'a1', name: '巡检', schedule: { kind: 'minutes', everyMinutes: 5 },
          playbookRef: 'playbook-1', enabled: true, nextRunAt: '2026-11-08T00:05:00.000Z',
        }],
        runs: [{ runId: 'r1', definitionId: 'a1', startedAt: '2026-11-08T00:05:00.000Z', endedAt: '2026-11-08T00:05:00.000Z', outcome: 'skipped', reason: 'executor-not-wired' }],
        schedulerState: 'running',
      },
    }
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    // The wire count is stale on purpose: one unread item must still read as one.
    expect(result.notifications).toMatchObject({ state: 'read', unread: 1 })
    expect(result.automation).toMatchObject({ state: 'read', schedulerState: 'running', definitions: [{ nextRunAt: '2026-11-08T00:05:00.000Z' }] })
    expect(parseNotifications({ state: 'unavailable', reason: 'notification-store-unavailable' }))
      .toEqual({ state: 'unavailable', reason: 'notification-store-unavailable' })
    expect(parseAutomation({ state: 'unavailable', reason: 'automation-store-unavailable' }))
      .toEqual({ state: 'unavailable', reason: 'automation-store-unavailable' })
    expect(parseAutomation({ state: 'read', definitions: [], runs: [], schedulerState: 'paused' })).toBeNull()
  })
})

describe('R12/R13/R14 diagnostics export, artifact versions and grant scopes', () => {
  const NOW = '2026-11-08T00:00:00.000Z'

  it('R12: the bundle carries no account path and no field outside the closed shape', () => {
    const bundle = createDiagnosticBundle({
      generatedAt: NOW,
      appVersion: '0.1.0',
      platform: 'darwin',
      snapshot: {
        kind: 'active',
        harnessVersion: '2.0.10',
        hostProtocolVersion: '1.0.0',
        manifestSha256: 'a'.repeat(64),
      },
      dataRoot: '/Users/alice/Library/Application Support/Sage',
    })
    const serialized = JSON.stringify(bundle)
    expect(serialized).not.toContain('/Users/')
    expect(serialized).not.toContain('alice')
    expect(serialized).not.toContain('a'.repeat(64))
    expect(bundle.checks.find((check) => check.checkId === 'data-root-readable')?.detail).toBe('~/Library/Application Support/Sage')
    expect(bundle.checks.find((check) => check.checkId === 'harness-version'))
      .toEqual({ checkId: 'harness-version', label: '运行内核版本', state: 'pass', detail: '2.0.10' })
    expect(bundle.checks.every((check) => ['pass', 'fail', 'unknown'].includes(check.state))).toBe(true)
  })

  it('R12: an unavailable snapshot answers unknown, never a pass', () => {
    const bundle = createDiagnosticBundle({
      generatedAt: NOW, appVersion: '0.1.0', platform: 'darwin',
      snapshot: { kind: 'unavailable' }, dataRoot: '/Users/alice/.sage',
    })
    expect(bundle.checks.find((check) => check.checkId === 'harness-version'))
      .toMatchObject({ state: 'unknown', detail: null })
    expect(bundle.checks.find((check) => check.checkId === 'manifest-verified'))
      .toMatchObject({ state: 'unknown' })
  })

  it('R12: the route is GET-only and the unwired provider keeps the named denial', async () => {
    const bundle = createDiagnosticBundle({
      generatedAt: NOW, appVersion: '0.1.0', platform: 'darwin',
      snapshot: { kind: 'active', harnessVersion: '2.0.10', hostProtocolVersion: '1.0.0', manifestSha256: 'a'.repeat(64) },
      dataRoot: '/Users/alice/.sage',
    })
    const wired = createUnavailableFirstService(null, { diagnosticsExport: async () => Response.json(bundle) })
    const read = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/export'),
      { callerBinding: { correlation: 'r12' }, providers: wired },
    )
    expect(read.status).toBe(200)
    expect(JSON.stringify(await read.json())).not.toContain('/Users/')
    const unwired = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/export'),
      { callerBinding: { correlation: 'r12' }, providers: createUnavailableFirstService(null) },
    )
    expect(await unwired.json()).toMatchObject({ code: 'diagnostics-unavailable', stage: 'local-system' })
    const wrongMethod = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/diagnostics/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      { callerBinding: { correlation: 'r12' }, providers: wired },
    )
    expect(wrongMethod.status).toBe(405)
  })

  const record = {
    artifactId: 'art-1', matterRef: 'm-1', workspaceRoot: '/Users/alice/ws', path: '/Users/alice/ws/out.md',
    name: 'out.md', kind: 'markdown' as const, version: 'v1', bytes: null, state: 'ready' as const, observedAt: NOW,
  }

  it('R13: the version list holds the one confirmed version, and an unknown artifact is named', () => {
    const ports = createArtifactVersions((artifactId) => (artifactId === record.artifactId ? record : undefined))
    expect(ports.artifactVersions({ artifactId: 'art-1' })).toEqual({
      state: 'read',
      versions: [{ artifactId: 'art-1', version: 'v1', savedAt: NOW, size: null }],
    })
    expect(ports.artifactVersions({ artifactId: 'missing' })).toEqual({ state: 'unavailable', reason: 'artifact-unknown' })
  })

  it('R13: a same-version diff is read with empty hunks and a stated note; any other version is named', () => {
    const ports = createArtifactVersions((artifactId) => (artifactId === record.artifactId ? record : undefined))
    const same = ports.artifactDiff({ artifactId: 'art-1', fromVersion: 'v1', toVersion: 'v1' })
    expect(same).toMatchObject({ state: 'read', fromVersion: 'v1', toVersion: 'v1', hunks: [] })
    if (same.state !== 'read') return
    expect(same.note).not.toBeNull()
    expect(ports.artifactDiff({ artifactId: 'art-1', fromVersion: 'v0', toVersion: 'v1' }))
      .toEqual({ state: 'unavailable', reason: 'artifact-version-unknown' })
    expect(ports.artifactDiff({ artifactId: 'missing', fromVersion: 'v1', toVersion: 'v1' }))
      .toEqual({ state: 'unavailable', reason: 'artifact-unknown' })
  })

  it('R13: the routes validate artifactId and both versions before the port', async () => {
    const ports = createArtifactVersions((artifactId) => (artifactId === record.artifactId ? record : undefined))
    const providers = createUnavailableFirstService(null, {
      artifactVersions: async (request) => Response.json(ports.artifactVersions(request)),
      artifactDiff: async (request) => Response.json(ports.artifactDiff(request)),
    })
    const get = (path: string) => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`),
      { callerBinding: { correlation: 'r13' }, providers },
    )
    expect(await (await get('/.sage/artifacts/versions?artifactId=art-1')).json())
      .toMatchObject({ state: 'read', versions: [{ version: 'v1' }] })
    expect(await (await get('/.sage/artifacts/diff?artifactId=art-1&from=v1&to=v1')).json())
      .toMatchObject({ state: 'read', hunks: [] })
    expect((await get('/.sage/artifacts/versions')).status).toBe(400)
    expect((await get('/.sage/artifacts/diff?artifactId=art-1&from=v1')).status).toBe(400)
    const wrongMethod = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/artifacts/versions?artifactId=art-1', { method: 'POST' }),
      { callerBinding: { correlation: 'r13' }, providers },
    )
    expect(wrongMethod.status).toBe(405)
  })

  it('R14: a valid grant list parses whole', () => {
    const scopes = [
      { scope: 'workspace', ref: 'ws-1', allowedOnce: true, expiresAt: NOW },
      { scope: 'file', ref: 'file-1', allowedOnce: false, expiresAt: null },
    ]
    const parsed = parseApprovalAnswerRequest(JSON.stringify({
      matterRef: 'm-1', requestId: 'req-1', outcome: 'allowed-once', grantScopes: scopes,
    }))
    expect(parsed?.grantScopes).toEqual(scopes)
    expect(parsed?.matterRef).toBe('m-1')
    expect(parseApprovalGrantScopes([])).toEqual([])
    expect(parseApprovalAnswerRequest(JSON.stringify({ matterRef: 'm-1', requestId: 'req-1', outcome: 'rejected' })))
      .toEqual({ matterRef: 'm-1', requestId: 'req-1', outcome: 'rejected' })
  })

  it('R14: an invalid scope value or an over-limit list drops the whole list, never half of it', () => {
    const answer = (grantScopes: unknown): Record<string, unknown> | undefined => parseApprovalAnswerRequest(JSON.stringify({
      matterRef: 'm-1', requestId: 'req-1', outcome: 'allowed-once', grantScopes,
    }))
    const validThenInvalid = answer([
      { scope: 'workspace', ref: 'ws-1', allowedOnce: true, expiresAt: null },
      { scope: 'planet', ref: 'ws-2', allowedOnce: true, expiresAt: null },
    ])
    expect(validThenInvalid).not.toHaveProperty('grantScopes')
    const overLimit = answer(Array.from({ length: 17 }, (_, index) => ({
      scope: 'file', ref: `f-${index}`, allowedOnce: true, expiresAt: null,
    })))
    expect(overLimit).not.toHaveProperty('grantScopes')
    const extraKey = answer([{ scope: 'file', ref: 'f-1', allowedOnce: true, expiresAt: null, extra: 1 }])
    expect(extraKey).not.toHaveProperty('grantScopes')
    // A malformed top-level body is still refused whole, so a dropped list cannot become a pass.
    expect(parseApprovalAnswerRequest(JSON.stringify({
      matterRef: 'm-1', requestId: 'req-1', outcome: 'allowed-once', grantedScopes: [],
    }))).toBeUndefined()
  })
})
