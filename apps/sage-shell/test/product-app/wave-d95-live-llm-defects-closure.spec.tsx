/** @vitest-environment jsdom */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_DISPLAY_PREFERENCE_VALUES } from '../../src/appservice/contracts.js'
import { resolveBridgeStreamCall } from '../../src/host/bridge-endpoints.js'
import { composeShellPatches, inspectEntries } from '../../src/host/composition.js'
import { installMcpToolApproval } from '../../src/host/mcp-tool-approval.js'
import {
  AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA,
  LOCAL_BYOK_ISSUER,
  authoritySessionVaultPath,
  createPersistentTokenVault,
} from '../../src/main/authority/token-vault-persistence.js'
import { handleCommerceMcpMessage } from '../../src/main/commerce-mcp-server.js'
import { normalizeExcelFloatDisplay } from '../../src/main/files/ooxml.js'
import { rootLockPath } from '../../src/main/shell/root-lock.js'
import { surfaceRootLockRefusal } from '../../src/main/shell/root-lock-recovery.js'
import { acquireStartupLock } from '../../src/main/shell/root-lock-startup.js'
import { createWorkspaceAdoption, type WorkspaceAdoptionPorts } from '../../src/main/workspace/workspace-adoption.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SESSION_OPERATION_TIMEOUT_MS } from '../../src/product/contracts.js'
import { classifyDesktopState, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { isTextOnlyModel } from '../../src/product/app/desktop/composer/composer-runtime-bar.js'
import { useComposerWorkspacePick } from '../../src/product/app/desktop/composer/composer-workspace-pick.js'
import { adoptDesktopWorkspace, pickDesktopWorkspace } from '../../src/product/app/desktop/matter/adopt.js'
import { selectMatterWithCasRetry } from '../../src/product/app/desktop/matter/matter-open-cas.js'
import { DeterministicCalculatorCard } from '../../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import {
  useDeliverableStageAutoOpen,
  type ArtifactStageController,
} from '../../src/product/app/desktop/session/artifact-stage-pane.js'
import { renderStageAdapterContent } from '../../src/product/app/desktop/session/stage/artifact-stage-adapters.js'
import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import { submitDesktopSession } from '../../src/product/app/desktop/session/session-transport.js'
import {
  resolveSideChatQuotedExcerpt,
  resolveStageAutoOpenCandidate,
} from '../../src/product/app/desktop/session/session-view-helpers.js'
import { SAGE_ATELIER_STAGE_CSS } from '../../src/product/app/desktop/session/styles-atelier-stage.js'
import { useArtifactAutopen } from '../../src/product/app/desktop/session/use-artifact-autopen.js'
import { useSessionPreviewLayout } from '../../src/product/app/desktop/session/use-session-preview-layout.js'
import {
  MODEL_DEFAULT_CHANGED_EVENT,
  createModelRoutesController,
  type ModelRoutesController,
} from '../../src/product/app/desktop/settings/model-routes.js'
import {
  BUILTIN_DEEPSEEK_FALLBACK_MODELS,
  loadDeepseekCatalogModels,
  reconcileDeepseekModelIds,
  submitDeepseekProviderModels,
  type DeepseekModelsRead,
} from '../../src/product/app/desktop/settings/settings-models-route-mutations.js'
import { SAGE_DESKTOP_LIFECYCLE_CSS } from '../../src/product/app/desktop/styles-lifecycle.js'
import { SAGE_DESKTOP_WORKSPACE_CSS } from '../../src/product/app/desktop/workspace/styles-workspace.js'
import { renderSecondaryDesktopPage, type SecondaryDesktopPageContext } from '../../src/product/app/desktop/ui/page-secondary-views.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import { WorkspaceFilesTab } from '../../src/product/app/desktop/workspace/workspace-files-tab.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function mountNode(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function readSnapshot() {
  return classifyDesktopState(desktopSessionPayload())
}

function inertSecondaryContext(overrides: Partial<SecondaryDesktopPageContext>): SecondaryDesktopPageContext {
  return {
    page: '工作区',
    state: readSnapshot(),
    session: undefined,
    draft: '',
    changeDraft: () => undefined,
    setNotice: () => undefined,
    navigate: () => undefined,
    setPage: () => undefined,
    setComposeNew: () => undefined,
    extensionsInitialTab: '扩展包',
    setExtensionsInitialTab: () => undefined,
    automationSeed: null,
    setAutomationSeed: () => undefined,
    initialExpertId: null,
    setInitialExpertId: () => undefined,
    setActiveExpert: () => undefined,
    setPendingKbIds: () => undefined,
    pendingPlaybookDraft: null,
    setPendingPlaybookDraft: () => undefined,
    selectedWorkspaceId: null,
    setSelectedWorkspaceId: () => undefined,
    availableWorkspaces: [],
    expertRoster: undefined,
    readoutKnowledge: undefined,
    refreshNow: () => undefined,
    retry: () => undefined,
    openMatterFromRoster: () => undefined,
    restoreMatterFromRoster: () => undefined,
    runArtifactAction: async () => true,
    preferencesController: {} as SecondaryDesktopPageContext['preferencesController'],
    credentialController: {} as SecondaryDesktopPageContext['credentialController'],
    modelRoutesController: {} as SecondaryDesktopPageContext['modelRoutesController'],
    settingsController: {} as SecondaryDesktopPageContext['settingsController'],
    extensionsController: {} as SecondaryDesktopPageContext['extensionsController'],
    settingsInitialPane: 'appearance',
    accountRead: { kind: 'loading' },
    accountBusy: false,
    actOnAccount: async () => undefined,
    refreshAccount: async () => undefined,
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Wave D9.5 live DeepSeek 12-item defects closure', () => {
  it('P0-1: exempts assistant-stream deltas from bridge frame cap and decouples stop from streamBroken/canSubmit', async () => {
    const follow = () => (async function* () {
      yield { type: 'snapshot', header: {}, cursor: 1, records: [], hasMore: false, projections: {} }
      for (let i = 0; i < 600; i += 1) {
        yield { type: 'assistant-stream', index: i, chunk: { type: 'text-delta', text: 'x' } }
      }
    })()
    const ctx = { get: (name: string) => (name === 'sessionController' ? { follow } : undefined) }
    const streamOutcome = await resolveBridgeStreamCall(ctx, 'session/follow', [{ sessionId: 'session-1' }], () => true, 10)
    expect(streamOutcome).toEqual({ ok: true, result: { frames: 601 } })

    const s = readSnapshot()
    if (s.kind !== 'read' || s.session === undefined) throw new Error('expected session')
    const fetchSpy = vi.fn(async () => Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], code: null }))
    vi.stubGlobal('fetch', fetchSpy)
    const stopOutcome = await submitDesktopSession(
      { ...s.session, execution: 'executing', streamBroken: true, canSubmit: false },
      { kind: 'stop' },
    )
    expect(stopOutcome).toEqual({ kind: 'settled', action: 'stop', interrupted: false })
    expect(fetchSpy).toHaveBeenCalledWith('/.sage/session/stop', expect.objectContaining({ method: 'POST' }))
  })

  it('P0-2: enforces tiered 5s/30s timeouts and unlocks uncertainty when attempt-status reports turn-running or durable state advances', async () => {
    expect(SAGE_REQUEST_TIMEOUT_MS).toBe(5_000)
    expect(SAGE_SESSION_OPERATION_TIMEOUT_MS).toBe(30_000)

    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal('fetch', async () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' }))
    const s = readSnapshot()
    if (s.kind !== 'read' || s.session === undefined) throw new Error('expected session')
    await submitDesktopSession(s.session, { kind: 'send', text: '验证分层超时' })
    expect(timeoutSpy).toHaveBeenCalledWith(30_000)

    const payload = desktopSessionPayload()
    let current: DesktopRead = readSnapshot()
    let evidence: 'awaiting-evidence' | 'turn-running' = 'awaiting-evidence'
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/.sage/session/attempt-status') {
        return Response.json({
          state: 'read',
          matterRef: 'matter:one',
          last: null,
          active: { attemptId: 'att:1', requestId: 'req:1', dispatchUnknown: true, evidence },
        })
      }
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'refused', code: 'protected-effect-outcome-unknown' })
    })
    const readCurrent = async () => current
    let ctrl!: ReturnType<typeof useDesktopSession>
    function Probe() {
      ctrl = useDesktopSession(readCurrent)
      return null
    }
    await act(async () => { mountNode(createElement(Probe)) })
    await act(async () => { ctrl.changeDraft('不确定态验证') })
    await act(async () => { await ctrl.actOnSession('send') })
    expect(ctrl.uncertain).toBe(true)

    evidence = 'turn-running'
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(false)

    evidence = 'awaiting-evidence'
    await act(async () => { await ctrl.actOnSession('send') })
    expect(ctrl.uncertain).toBe(true)
    current = classifyDesktopState({
      ...payload,
      sessionChannel: { ...payload.sessionChannel, execution: 'executing', lastTurnEnd: null },
    })
    await act(async () => { ctrl.refreshNow(); await Promise.resolve() })
    expect(ctrl.uncertain).toBe(false)
  })

  it('P1-1: populates builtin DeepSeek fallback models on cold-root catalog unavailable when allowFallback is true', async () => {
    const modelRoutes = {
      catalog: vi.fn(async () => ({ kind: 'unavailable' as const })),
    } as unknown as ModelRoutesController
    let latestRead: DeepseekModelsRead = null
    let checked: readonly string[] | null = null
    loadDeepseekCatalogModels(
      modelRoutes,
      (next) => { latestRead = next },
      (updater) => { checked = updater(checked) },
      { allowFallback: true },
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(latestRead).toEqual({
      kind: 'read',
      models: BUILTIN_DEEPSEEK_FALLBACK_MODELS.map((m) => ({ id: m.id, name: m.name })),
    })
    expect(checked).toEqual(['DeepSeek-V4.1-Flash', 'DeepSeek-V4-Pro'])
  })

  it('P1-2: binds workspaceId on new task (including secondary WorkspacePage) and adopts authoritative create record when readWorkspaces lags', async () => {
    let pick!: ReturnType<typeof useComposerWorkspacePick>
    function PickProbe() {
      pick = useComposerWorkspacePick({ sessionActive: false, setNotice: () => undefined })
      return null
    }
    mountNode(createElement(PickProbe))
    act(() => { pick.selectWorkspace({ workspaceId: 'ws-alpha', title: 'Alpha 店铺', path: '/tmp/alpha' }) })
    expect(pick.pendingWorkspace).toEqual({ workspaceId: 'ws-alpha', title: 'Alpha 店铺', path: '/tmp/alpha' })

    const onNewTaskInWorkspace = vi.fn()
    const baseState = readSnapshot()
    if (baseState.kind !== 'read') throw new Error('expected read')
    const secondaryState: DesktopRead = {
      ...baseState,
      workspaces: {
        state: 'read',
        code: null,
        entries: [{
          workspaceId: 'ws-alpha',
          title: 'Alpha 店铺',
          path: '/tmp/alpha',
          sessionCount: 0,
          createdAt: '2026-12-29T00:00:00Z',
          updatedAt: '2026-12-29T00:00:00Z',
        }],
      },
    }
    const pageContainer = mountNode(createElement(
      DesktopLocaleProvider,
      { locale: 'zh' },
      renderSecondaryDesktopPage(inertSecondaryContext({
        page: '工作区',
        state: secondaryState,
        selectedWorkspaceId: 'ws-alpha',
        onNewTaskInWorkspace,
      })),
    ))
    const newTaskBtn = Array.from(pageContainer.querySelectorAll('button')).find((b) => b.textContent?.includes('新建任务'))
    expect(newTaskBtn).toBeDefined()
    act(() => { newTaskBtn!.click() })
    expect(onNewTaskInWorkspace).toHaveBeenCalledWith('ws-alpha', 'Alpha 店铺')

    vi.useFakeTimers()
    const canonical = '/Users/someone/lag-project'
    const ports: WorkspaceAdoptionPorts = {
      sageRoot: '/sage/root',
      pickDirectory: async () => ({ state: 'picked', path: canonical }),
      realpath: async (p) => p,
      stat: async () => ({ isDirectory: () => true }),
      access: async () => undefined,
      readWorkspaces: async () => ({
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [],
        order: [],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      }),
      authorize: async () => ({ state: 'allowed', binding: 'session:1|policy:1|frame:1' }),
    }
    const adopt = createWorkspaceAdoption(
      async (endpoint) => (endpoint === 'workspace/create'
        ? { ok: true, result: { workspace: { workspaceId: 'ws-lag', path: canonical, title: 'Lag Shop' } } }
        : { ok: false, code: 'unexpected' }),
      ports,
    )
    const pending = adopt()
    await vi.advanceTimersByTimeAsync(120)
    await expect(pending).resolves.toEqual({
      state: 'adopted',
      workspaceId: 'ws-lag',
      path: canonical,
      title: 'Lag Shop',
    })
  })

  it('P1-3: resolves stage auto-open candidate and enforces strict mutual exclusion with legacy 512px preview', () => {
    const calcCard = { kind: 'deterministic-calculator' as const, card: { title: 'FBA 毛利核算' } } as unknown as Extract<NonNullable<Parameters<typeof resolveStageAutoOpenCandidate>[0]['toolResults']>, { state: 'read' }>['results'][number]
    const candidate = resolveStageAutoOpenCandidate({
      toolResults: {
        state: 'read',
        results: [{
          resultId: 'res-calc-1',
          tool: 'calc',
          state: 'read',
          businessCard: calcCard,
        } as unknown as Extract<NonNullable<Parameters<typeof resolveStageAutoOpenCandidate>[0]['toolResults']>, { state: 'read' }>['results'][number]],
      } as unknown as Parameters<typeof resolveStageAutoOpenCandidate>[0]['toolResults'],
      nodes: [],
    })
    expect(candidate?.signature).toBe('calc:res-calc-1')
    expect(candidate?.request.kind).toBe('workbench-a08f')

    const readyArtifacts = {
      state: 'read' as const,
      code: null,
      cards: [{ artifactId: 'art-1', name: 'report.md', kind: 'markdown', state: 'ready' as const }],
      preview: { state: 'ready' as const, artifactId: 'art-1', expanded: false },
    } as unknown as Parameters<typeof useSessionPreviewLayout>[0]['artifacts']

    let layout!: ReturnType<typeof useSessionPreviewLayout>
    const onAutoOpen = vi.fn()
    function Probe() {
      layout = useSessionPreviewLayout({
        artifacts: readyArtifacts,
        matterRef: 'matter:p13',
        railClosed: false,
        setRailClosed: () => undefined,
        openRailOrchestrationTick: 0,
        stageOpen: true,
      })
      useArtifactAutopen({
        matterRef: 'matter:p13',
        artifacts: readyArtifacts,
        onAutoOpen,
        suppressed: true,
      })
      return null
    }
    mountNode(createElement(Probe))
    expect(layout.previewActive).toBe(false)
    expect(layout.previewSingle).toBe(false)
    expect(onAutoOpen).not.toHaveBeenCalled()

    const openStage = vi.fn()
    const stage: ArtifactStageController = {
      open: false,
      request: null,
      activeView: 'primary',
      openStage,
      closeStage: () => undefined,
      setActiveView: () => undefined,
    }
    const autoContainer = document.createElement('div')
    document.body.append(autoContainer)
    const autoRoot = createRoot(autoContainer)
    cleanups.push(() => {
      act(() => autoRoot.unmount())
      autoContainer.remove()
    })
    function AutoOpenProbe(props: { readonly candidate: Parameters<typeof useDeliverableStageAutoOpen>[0]['candidate'] }) {
      useDeliverableStageAutoOpen({
        stage,
        matterRef: 'matter:p13-baseline',
        execution: 'idle',
        candidate: props.candidate,
      })
      return null
    }
    act(() => {
      autoRoot.render(createElement(AutoOpenProbe, {
        candidate: {
          signature: 'calc:res-calc-hist',
          request: { kind: 'workbench-a08f', title: '历史核算工作台' },
        },
      }))
    })
    expect(openStage).not.toHaveBeenCalled()
    act(() => {
      autoRoot.render(createElement(AutoOpenProbe, {
        candidate: {
          signature: 'calc:res-calc-2',
          request: { kind: 'workbench-a08f', title: '新核算工作台' },
        },
      }))
    })
    expect(openStage).toHaveBeenCalledTimes(1)
    expect(openStage).toHaveBeenCalledWith({ kind: 'workbench-a08f', title: '新核算工作台' })
  })

  it('P1-4a: classifies DeepSeek text-only models accurately and dispatches MODEL_DEFAULT_CHANGED_EVENT', async () => {
    expect(isTextOnlyModel('DeepSeek-V4.1-Flash')).toBe(true)
    expect(isTextOnlyModel('deepseek-chat')).toBe(true)
    expect(isTextOnlyModel('deepseek-reasoner')).toBe(true)
    expect(isTextOnlyModel('deepseek-vl')).toBe(false)
    expect(MODEL_DEFAULT_CHANGED_EVENT).toBe('sage:model-default-changed')

    const events: string[] = []
    const onEvent = () => { events.push(MODEL_DEFAULT_CHANGED_EVENT) }
    window.addEventListener(MODEL_DEFAULT_CHANGED_EVENT, onEvent)
    try {
      const controller = createModelRoutesController(async () => Response.json({
        state: 'default-set',
        selection: { provider: 'deepseek-official', model: 'deepseek-chat' },
      }))
      const outcome = await controller.setDefault({ provider: 'deepseek-official', model: 'deepseek-chat' })
      expect(outcome).toEqual({ kind: 'set', selection: { provider: 'deepseek-official', model: 'deepseek-chat' } })
      expect(events).toEqual([MODEL_DEFAULT_CHANGED_EVENT])
    } finally {
      window.removeEventListener(MODEL_DEFAULT_CHANGED_EVENT, onEvent)
    }
  })

  it('P1-4b: keeps polling executing session when document.hidden is true and wakes immediately on visibility return', async () => {
    vi.useFakeTimers()
    let hidden = true
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream<Uint8Array>({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })))
    try {
      const base = readSnapshot()
      if (base.kind !== 'read' || base.session === undefined) throw new Error('expected session')
      const executingRead: DesktopRead = {
        ...base,
        session: { ...base.session, execution: 'executing' },
      }
      const readState = vi.fn(async () => executingRead)
      function Probe() {
        useDesktopSession(readState)
        return null
      }
      mountNode(createElement(Probe))
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(readState).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
      expect(readState).toHaveBeenCalledTimes(2)
      hidden = false
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(readState).toHaveBeenCalledTimes(3)
    } finally {
      if (originalHidden !== undefined) Object.defineProperty(document, 'hidden', originalHidden)
      else delete (document as { hidden?: boolean }).hidden
    }
  })

  it('P1-5: asks on workspace-write file/shell mutations (including /usr/bin/python3) while allowing read-only commands, and refreshes Excel snapshots on event', async () => {
    type Listener = (exec: { readonly name?: unknown; readonly arguments?: unknown }, next: () => Promise<{ readonly kind: string }>) => Promise<{ readonly kind: string }>
    let listener: Listener | null = null
    installMcpToolApproval(
      { on: (_name, fn) => { listener = fn as Listener } },
      { readSandboxMode: () => 'workspace-write' },
    )
    expect(listener).not.toBeNull()
    const allowNext = async () => ({ kind: 'allow' })
    expect((await listener!({ name: 'write_file', arguments: { path: 'a.txt' } }, allowNext)).kind).toBe('ask')
    expect((await listener!({ name: 'bash', arguments: { command: 'python3 gen.py' } }, allowNext)).kind).toBe('ask')
    expect((await listener!({ name: 'bash', arguments: { command: '/usr/bin/python3 gen.py' } }, allowNext)).kind).toBe('ask')
    expect((await listener!({ name: 'bash', arguments: { command: 'ls -la' } }, allowNext)).kind).toBe('allow')
    expect((await listener!({ name: 'bash', arguments: { command: 'rg foo src/' } }, allowNext)).kind).toBe('allow')

    let snapshotListCalls = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (typeof init?.body === 'string' && init.body.includes('"list-snapshots"')) {
        snapshotListCalls += 1
        return Response.json({ state: 'snapshots-listed', snapshots: [] })
      }
      return Response.json({ state: 'listed', entries: [] })
    }))
    mountNode(createElement(
      DesktopLocaleProvider,
      { locale: 'zh' },
      createElement(WorkspaceFilesTab, {
        workspaceRoot: '/tmp/ws-p15',
        workspaceId: 'ws-p15',
        listFiles: async () => ({ state: 'read', entries: [], truncated: false }),
      }),
    ))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const before = snapshotListCalls
    expect(before).toBeGreaterThanOrEqual(1)
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:excel-snapshots-changed'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(snapshotListCalls).toBeGreaterThan(before)
  })

  it('P1-6: excludes turnStatusSummary from side-chat quoted excerpts and resolves post-promote CAS cleanly', async () => {
    expect(resolveSideChatQuotedExcerpt({
      selection: '  选中片段  ',
      messages: [{ role: 'assistant', text: '正文内容' }],
    })).toBe('选中片段')
    expect(resolveSideChatQuotedExcerpt({
      selection: '',
      messages: [{ role: 'user', text: '问题' }, { role: 'assistant', text: '助手真实正文回复' }],
    })).toBe('助手真实正文回复')
    expect(resolveSideChatQuotedExcerpt({
      selection: '',
      messages: [{ role: 'user', text: '只有用户消息' }],
      turns: [{
        turn: 1,
        parts: [],
        turnStatusSummary: '已完成 · 用时 11 秒',
      } as unknown as NonNullable<Parameters<typeof resolveSideChatQuotedExcerpt>[0]['turns']>[number]],
    })).toBeNull()

    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const outcome = await selectMatterWithCasRetry({
      matterRef: 'matter:promoted',
      expectedGeneration: 1,
      preferReadFirst: true,
      readState: async () => ({
        ...readSnapshot(),
        activeContext: { state: 'active', matterId: 'matter:promoted', contextGeneration: 2 },
      } as unknown as DesktopRead),
    })
    expect(outcome).toEqual({ state: 'selected', alreadyActive: true })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('P1-7: persists zero-secret local-byok session across restart, auto-heals dead-PID stale locks, and offers one-click root-lock.json recovery', async () => {
    const vaultRoot = makeTempDir('sage-d95-byok-')
    const makeVault = () => createPersistentTokenVault({
      sageRoot: vaultRoot,
      cipher: null,
      resolveIdentity: ({ issuer, subject }) => ({ identityHandle: `${issuer}:${subject}` }),
      mintSessionRef: () => 'sess-byok-1',
      mintFlowRef: () => 'flow-byok-1',
      nowMs: () => Date.parse('2026-12-29T01:00:00.000Z'),
    })
    const first = makeVault()
    const flow = first.vault.beginPending()!
    expect(first.vault.signIn(flow, {
      accessToken: '',
      idToken: '',
      displayName: 'Local Operator',
      identityHandle: 'identity:local-byok-operator',
      issuer: LOCAL_BYOK_ISSUER,
      authenticatedAt: '2026-12-29T00:00:00.000Z',
      expiresAt: '2027-12-29T00:00:00.000Z',
      verifiedClaims: {
        issuer: LOCAL_BYOK_ISSUER,
        subject: 'local-byok-operator',
        audience: ['sage-desktop'],
      },
    })).toBe(true)
    const rawVault = readFileSync(authoritySessionVaultPath(vaultRoot), 'utf8')
    const parsedVault = JSON.parse(rawVault) as { schemaVersion?: string }
    expect(parsedVault.schemaVersion).toBe(AUTHORITY_LOCAL_BYOK_SESSION_SCHEMA)
    expect(rawVault).not.toContain('accessToken')
    expect(rawVault).not.toContain('idToken')
    expect(rawVault).not.toContain('refreshToken')
    expect(rawVault).not.toContain('identityHandle')
    const second = makeVault()
    expect(second.hydration.state).toBe('hydrated')
    expect(second.vault.identitySession()?.issuer).toBe(LOCAL_BYOK_ISSUER)

    const lockRoot = makeTempDir('sage-d95-lock-')
    const lockFile = rootLockPath(lockRoot)
    writeFileSync(lockFile, `${JSON.stringify({ pid: 999999, token: 'dead-tok', acquiredAt: '2026-12-29T00:00:00Z' })}\n`)
    const healed = acquireStartupLock(lockRoot, { probeHolderAlive: () => false })
    expect(healed.state).toBe('held')
    if (healed.state === 'held') healed.release()

    writeFileSync(lockFile, `${JSON.stringify({ pid: 888888, token: 'stale-tok', acquiredAt: '2026-12-29T00:01:00Z' })}\n`)
    let shownMessage = ''
    let shownDetail = ''
    let shownButtons: string[] = []
    const relaunch = vi.fn()
    const exit = vi.fn()
    const recoveryOutcome = await surfaceRootLockRefusal({
      refusal: {
        state: 'refused',
        code: 'holder-stale',
        problem: 'stale',
        lockPath: lockFile,
        holder: { pid: 888888, token: 'stale-tok', acquiredAt: '2026-12-29T00:01:00Z' },
        holderAlive: false,
      },
      root: lockRoot,
      whenReady: async () => undefined,
      showMessageBox: async (options) => {
        shownMessage = options.message
        shownDetail = options.detail ?? ''
        shownButtons = options.buttons
        return { response: 0 }
      },
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      revealDataRoot: () => undefined,
      relaunch,
      exit,
      writeLog: () => undefined,
    })
    expect(`${shownMessage}\n${shownDetail}`).toContain('root-lock.json')
    expect(shownDetail).toContain('888888')
    expect(shownButtons[0]).toBe('清理陈旧锁并继续')
    expect(recoveryOutcome).toEqual({ state: 'relaunching', targetRoot: lockRoot })
    expect(relaunch).toHaveBeenCalledWith(lockRoot)
    expect(exit).toHaveBeenCalledWith(0)
  })

  it('P2-1: defaults display theme to light and style to sage', () => {
    expect(DEFAULT_DISPLAY_PREFERENCE_VALUES.theme).toBe('light')
    expect(DEFAULT_DISPLAY_PREFERENCE_VALUES.style).toBe('sage')
  })

  it('P2-2 & P2-3: applies var(--sage-success) to all copied button classes and normalizes IEEE-754 Excel float tail noise', () => {
    const copiedSelector = 'html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"]'
    for (const css of [SAGE_DESKTOP_LIFECYCLE_CSS, SAGE_ATELIER_STAGE_CSS]) {
      expect(css).toContain(copiedSelector)
      expect(css).toContain('color:var(--sage-success)')
      expect(css).not.toContain('!important')
    }
    expect(normalizeExcelFloatDisplay('79.90000000000001')).toBe('79.9')
    expect(normalizeExcelFloatDisplay('00123')).toBe('00123')
    expect(normalizeExcelFloatDisplay('1.23456789012345')).toBe('1.23456789012345')
  })

  it('Round 2 (D95-01..06): closes save order/aliases, pick timeout, wide table wrap, calc abstention/auto-open, and 16c nowrap', async () => {
    // D95-01: alias mapping + credential saved first
    const callOrder: string[] = []
    let savedIds: readonly string[] = []
    const modelRoutes = {
      catalog: vi.fn(async () => ({
        kind: 'read' as const,
        catalog: {
          default: null,
          failures: [],
          groups: [{
            id: 'deepseek-official',
            name: 'DeepSeek',
            models: [
              { id: 'DeepSeek-V4.1-Flash', name: 'DeepSeek-V4.1-Flash' },
              { id: 'DeepSeek-V4-Pro', name: 'DeepSeek-V4-Pro' },
            ],
          }],
        },
      })),
      saveCredential: vi.fn(async () => { callOrder.push('cred'); return { kind: 'saved' as const } }),
      saveProviderModels: vi.fn(async (req: { readonly modelIds: readonly string[] }) => {
        callOrder.push('models')
        savedIds = req.modelIds
        return { kind: 'saved' as const }
      }),
    } as unknown as ModelRoutesController
    await submitDeepseekProviderModels({
      modelRoutes,
      checkedModels: ['deepseek-chat', 'deepseek-reasoner'],
      keyDraft: 'sk-round2-test-0123456789',
      setBusy: () => undefined,
      setNotice: () => undefined,
      leaveForm: () => undefined,
    })
    expect(callOrder).toEqual(['cred', 'models'])
    expect(savedIds).toEqual(['DeepSeek-V4.1-Flash', 'DeepSeek-V4-Pro'])

    // D95-02: NSOpenPanel pick uses 125s timeout; adopt uses 30s timeout
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'cancelled' })))
    await pickDesktopWorkspace()
    expect(timeoutSpy).toHaveBeenCalledWith(125_000)
    await adoptDesktopWorkspace({ candidateToken: 'tok-round2' })
    expect(timeoutSpy).toHaveBeenCalledWith(SAGE_SESSION_OPERATION_TIMEOUT_MS)

    // D95-03 & D95-06: wide table min widths in atelier stage CSS & nowrap action row in workspace CSS
    expect(SAGE_ATELIER_STAGE_CSS).toContain('.sage-desktop .md-table-wrap th{white-space:nowrap}')
    expect(SAGE_ATELIER_STAGE_CSS).toContain('.sage-desktop .md-table-wrap td{min-width:96px;line-height:1.55}')
    expect(SAGE_ATELIER_STAGE_CSS).toContain('.sage-desktop .md-table-wrap td:first-child{min-width:108px;font-weight:500}')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('.ws-files-row > :is(button,.page-note){white-space:nowrap;flex-shrink:0}')

    // D95-04: MCP abstention instruction & malformed example JSON shape
    const abstainResp = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 'd95-04a',
      method: 'tools/call',
      params: {
        name: 'first_leg_dimensional_freight',
        arguments: { currency: 'USD', unit_declarations: { weight_unit: 'kg' }, inputs: { actual_weight_per_carton: '5', carton_count: 2 } },
      },
    })
    const abstainPayload = JSON.parse(((abstainResp?.result as { content: readonly { text: string }[] }).content[0]!.text)) as { agent_instruction?: string }
    expect(abstainPayload.agent_instruction).toContain('ABSTAIN_FINAL_DO_NOT_RETRY')

    const badResp = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 'd95-04b',
      method: 'tools/call',
      params: { name: 'first_leg_dimensional_freight', arguments: { inputs: {} } },
    })
    const badPayload = JSON.parse(((badResp?.result as { content: readonly { text: string }[] }).content[0]!.text)) as { message?: string }
    expect(badPayload.message).toContain('unit_declarations')
    expect(badPayload.message).toContain('length_unit')

    // D95-04: stage adapter forwards deps.onSuggest and card auto-opens FreightSupplementForm
    const cardDto = {
      skuRef: 'SKU-R2',
      invocations: [{
        schema_version: '1.0.0',
        invocation_id: 'inv-freight-r2',
        calculator_kind: 'first_leg_dimensional_freight' as const,
        formula_version: 'calc-dim-freight-v1.0.0',
        currency: 'USD' as const,
        unit_declarations: { length_unit: 'cm' as const, weight_unit: 'kg' as const },
        llm_freehand_arithmetic_allowed: false as const,
        input_snapshot_sha256: 'a'.repeat(64),
        inputs: { carton_count: 10 },
        verdict: 'INDETERMINATE_MISSING_INPUT' as const,
        reason_code: 'MISSING_REQUIRED_INPUT',
        missing_fields: ['carton_length', 'carton_width', 'carton_height', 'rate_tiers'],
        outputs: null,
      }],
    }
    const stageSuggest = vi.fn()
    const stageEl = renderStageAdapterContent(
      'workbench-a08f',
      { kind: 'workbench-a08f', title: '确定性核算工作台', payload: { kind: 'workbench-a08f', card: cardDto } },
      { onSuggest: stageSuggest },
    )
    const stageDom = mountNode(createElement('div', null, stageEl))
    const supplementBtn = Array.from(stageDom.querySelectorAll('button')).find((b) => b.textContent?.includes('补充头程必填依据'))
    expect(supplementBtn).toBeDefined()
    act(() => { supplementBtn!.click() })
    expect(stageDom.querySelector('[aria-label="原位补齐头程参数"]')).not.toBeNull()
    expect(stageSuggest).toHaveBeenCalledTimes(1)
    expect(DeterministicCalculatorCard).toBeDefined()
  })

  it('Round 3 (D95-R2-01/02/03/05): isolates hooks to input.home, reconciles DeepSeek aliases, strengthens copied CSS, and wraps 16c rows', () => {
    // D95-R2-01: hooks-claude-code & hooks-codex are isolated to input.home and disabled when absent there
    const root = makeTempDir('sage-d95-r3-root-')
    const emptyHome = join(makeTempDir('sage-d95-r3-empty-home-'), 'harness')
    mkdirSync(emptyHome, { recursive: true })
    const fixtureProfile = join(import.meta.dirname, '..', 'fixtures', 'profile')
    const overlayPatchPath = join(import.meta.dirname, '..', '..', 'config', 'shell.cordis.patch.yml')
    const isolated = composeShellPatches({
      profileDir: fixtureProfile,
      overlayPatchPath,
      settingsPatchPath: join(root, 'cordis.settings.patch.yml'),
      home: emptyHome,
    })
    const entries = inspectEntries(isolated.patches)
    const claudeEntry = entries.find((row) => row.id === 'hooks-claude-code')
    const codexEntry = entries.find((row) => row.id === 'hooks-codex')
    expect(claudeEntry?.disabled).toBe(true)
    expect(claudeEntry?.config).toEqual({ configPath: join(emptyHome, '.claude', 'settings.json') })
    expect(codexEntry?.disabled).toBe(true)
    expect(codexEntry?.config).toEqual({ configPath: join(emptyHome, '.codex', 'hooks.json') })

    // D95-R2-02: alias reconciliation maps legacy IDs to catalog IDs in catalog order
    expect(reconcileDeepseekModelIds(
      ['deepseek-chat', 'deepseek-reasoner'],
      [
        { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    )).toEqual(['deepseek-flash', 'deepseek-v4-pro'])

    // D95-R2-03 & D95-R2-05: specificity-boosted copied selector (no !important) and wrapped ws-files-row
    for (const css of [SAGE_DESKTOP_LIFECYCLE_CSS, SAGE_ATELIER_STAGE_CSS]) {
      expect(css).toContain('html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"]')
      expect(css).not.toContain('!important')
    }
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('.ws-files-row{flex-wrap:wrap;justify-content:space-between;row-gap:4px;column-gap:8px;padding:8px 12px;font-size:var(--sage-fs-body-sm)}')
    expect(SAGE_DESKTOP_WORKSPACE_CSS).toContain('.ws-files-row > button:first-child{min-width:min(168px,100%);flex:1 1 168px;flex-shrink:1;overflow:hidden;justify-content:flex-start}')
  })
})
