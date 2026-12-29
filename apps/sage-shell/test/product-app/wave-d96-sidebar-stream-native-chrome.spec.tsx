/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  buildMacosApplicationMenuTemplate,
  buildMacosContextMenuTemplate,
  resolveClampedDisplayBounds,
} from '../../src/main/shell/macos-native-chrome.js'
import { MarkdownText } from '../../src/product/app/markdown.js'
import {
  useComposerFoldedPastes,
} from '../../src/product/app/desktop/composer/composer-paste-and-drop.js'
import { Sidebar, type SidebarMatterGroup } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import {
  ArtifactStagePane,
  ArtifactTriggerCard,
  type ArtifactStageRequest,
} from '../../src/product/app/desktop/session/artifact-stage-pane.js'
import {
  clearLocalFoldedPastes,
  readLocalDraftText,
  readLocalFoldedPastes,
  resetLocalDraftStoreForTest,
  writeLocalDraftText,
} from '../../src/product/app/desktop/session/local-draft-store.js'
import {
  sanitizeQueuedPreviewText,
  stripInjectedUserContext,
} from '../../src/product/app/desktop/session/session-message-items.js'
import { SessionQueuedFollowUpSlots } from '../../src/product/app/desktop/session/session-queued-followup-slot.js'
import { SessionReplyActions } from '../../src/product/app/desktop/session/session-reply-actions.js'
import {
  MAX_UI_SESSION_DRAFT_ENTRY_BYTES,
  MAX_UI_SESSION_REQUEST_BYTES,
  persistUiSessionPatchNow,
  schedulePersistDraftsToUiSession,
  writeDraftRecoveryBag,
  consumeDraftRecoveryBag,
} from '../../src/product/app/desktop/session/session-window-bag.js'
import {
  createRightPaneCoordinator,
  upsertStageArtifactTab,
  type RightPaneSlot,
} from '../../src/product/app/desktop/session/stage/right-pane-coordinator.js'
import {
  createStreamFrameCoalescer,
  stabilizeInFlightMarkdownStream,
} from '../../src/product/app/desktop/session/stream-frame-coalescer.js'
import { SAGE_ATELIER_STAGE_CSS } from '../../src/product/app/desktop/session/styles-atelier-stage.js'
import { UnifiedTurnTrace } from '../../src/product/app/desktop/session/unified-turn-trace.js'
import {
  BUILTIN_DEEPSEEK_FALLBACK_MODELS,
  loadDeepseekCatalogModels,
  type DeepseekModelsRead,
} from '../../src/product/app/desktop/settings/settings-models-route-mutations.js'
import { AddModelCredentialModal } from '../../src/product/app/desktop/settings/add-model-credential-modal.js'
import { createDevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { SAGE_DESKTOP_SIDEBAR_CSS } from '../../src/product/app/desktop/styles-sidebar.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import type { DesktopSubRun } from '../../src/product/app/desktop/lifecycle-actions.js'
import type { ModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import type { DesktopMatterListItem } from '../../src/product/app/desktop/client/client.js'

const cleanups: Array<() => void> = []

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopLocaleProvider, { locale: 'zh-CN', children: node })) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function makeMatter(matterRef: string, title: string): DesktopMatterListItem {
  return {
    matterRef,
    title,
    lifecycle: 'active',
    workspaceRef: 'ws-de',
    workspaceTitle: '德国站增长组',
    status: 'active',
    attention: 'none',
    updatedAt: '2026-12-29T09:00:00.000Z',
    unreadCount: 0,
    pinned: false,
    outcomeSummary: null,
  } as unknown as DesktopMatterListItem
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  resetLocalDraftStoreForTest()
  window.name = ''
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Wave D9.6 (ADR-0733): D9.5 tails, Loop 01/02/03 & Loop 18 native chrome', () => {
  describe('D9.5 3 tails closure', () => {
    it('Tail D95-R3-01: strips closed and truncated <sage_context_bar> / <sage_*> blocks from queued card & preview', () => {
      const closed = '<sage_context_bar role="sys">meta</sage_context_bar>\n补充法国站对比'
      expect(stripInjectedUserContext(closed).displayUserText.trim()).toBe('补充法国站对比')
      expect(sanitizeQueuedPreviewText(closed)).toBe('补充法国站对比')

      const truncated = '核对德国站 VAT 差额\n<sage_context_bar mode="auto" data="trunc'
      expect(stripInjectedUserContext(truncated).displayUserText).toBe('核对德国站 VAT 差额')
      expect(sanitizeQueuedPreviewText(truncated)).toBe('核对德国站 VAT 差额')

      const onlyTag = '<sage_runtime_hint id="x">truncated tail without closing'
      expect(sanitizeQueuedPreviewText(onlyTag)).toBe('（排队补充指令）')

      const onSteer = vi.fn()
      const container = mount(createElement(SessionQueuedFollowUpSlots, {
        matterRef: 'm-q1',
        execution: 'executing',
        isA07Matter: false,
        queue: {
          state: 'read',
          occurrences: [
            { queueItemId: 'q1', position: 'queued', preview: `${closed}\n<sage_tool_note>cut off`, truncated: true },
          ],
          truncated: false,
        } as never,
        onSteerQueued: onSteer,
      }))
      const previewEl = container.querySelector('.dsh-queued-preview')
      expect(previewEl?.textContent).toBe('补充法国站对比')
      expect(container.textContent).not.toMatch(/<sage_|EffectiveContext/u)
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-action="steer-followup"]')?.click()
      })
      expect(onSteer).toHaveBeenCalledWith({ queueItemId: 'q1', preview: '补充法国站对比' })
    })

    it('Tail D95-R3-02: retains 2,500-char & 5,000-char drafts and paste chips across page switches with zero oversized POST /.sage/settings', async () => {
      vi.useFakeTimers()
      const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      const draft2500 = '甲'.repeat(2500)
      const draft5000 = '乙'.repeat(5000)
      const drafts = new Map<string, string>([
        ['__home__', draft2500],
        ['m-big', draft5000],
      ])
      writeDraftRecoveryBag(drafts)
      schedulePersistDraftsToUiSession(drafts)
      await act(async () => { vi.advanceTimersByTime(1500) })

      expect(fetchMock).not.toHaveBeenCalled()
      expect(readLocalDraftText('__home__')).toBe(draft2500)
      expect(readLocalDraftText('m-big')).toBe(draft5000)

      const recovered = consumeDraftRecoveryBag()
      expect(recovered.__home__?.length).toBe(2500)
      expect(recovered['m-big']?.length).toBe(5000)

      // Oversized direct patch strips draftsByMatter entries > MAX_UI_SESSION_DRAFT_ENTRY_BYTES.
      await persistUiSessionPatchNow({ draftsByMatter: { ok: '短草稿', huge: '丙'.repeat(MAX_UI_SESSION_DRAFT_ENTRY_BYTES) } })
      const bodyStr = String(fetchMock.mock.calls[0]?.[1]?.body ?? '')
      expect(new TextEncoder().encode(bodyStr).byteLength).toBeLessThanOrEqual(MAX_UI_SESSION_REQUEST_BYTES)
      expect(bodyStr).not.toContain('丙')
      expect(bodyStr).toContain('短草稿')

      // Paste chip persistence across unmount -> remount (page switch).
      let api!: ReturnType<typeof useComposerFoldedPastes>
      function Probe({ matterRef }: { readonly matterRef?: string }) {
        api = useComposerFoldedPastes(matterRef)
        return createElement('div', null, String(api.items.length))
      }
      const root1 = document.createElement('div')
      document.body.append(root1)
      const r1 = createRoot(root1)
      act(() => { r1.render(createElement(Probe, { matterRef: 'm-paste' })) })
      act(() => {
        api.handlePaste({
          preventDefault: vi.fn(),
          clipboardData: { files: [], getData: () => draft5000 },
        } as never, () => {})
      })
      expect(readLocalFoldedPastes('m-paste')[0]?.text.length).toBe(5000)
      act(() => { r1.unmount() })
      root1.remove()

      const root2 = document.createElement('div')
      document.body.append(root2)
      const r2 = createRoot(root2)
      act(() => { r2.render(createElement(Probe, { matterRef: 'm-paste' })) })
      expect(api.items).toHaveLength(1)
      expect(api.items[0]?.text.length).toBe(5000)
      act(() => { r2.unmount() })
      root2.remove()
      clearLocalFoldedPastes('m-paste')
      writeLocalDraftText('m-paste', '')
    })

    it('Tail D95-R2-02 (70b): applyFallback() auto-selects fallback DeepSeek models with aria-checked="true" & 1-click save', async () => {
      let checked: readonly string[] | null = []
      let lastRead: DeepseekModelsRead = null
      const modelRoutes = {
        catalog: vi.fn(async () => ({ kind: 'unavailable' as const, code: 'bridge-provider-unavailable' })),
        saveProviderModels: vi.fn(async () => ({ kind: 'saved' as const, revision: 1 })),
        saveCredential: vi.fn(async () => ({ kind: 'saved' as const })),
        testDraftConnection: vi.fn(async () => ({ kind: 'unavailable' as const, code: 'offline' })),
      } as unknown as ModelRoutesController

      loadDeepseekCatalogModels(
        modelRoutes,
        (value) => { lastRead = value },
        (updater) => { checked = updater(checked) },
        { allowFallback: true },
      )
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(lastRead).not.toBeNull()
      expect(checked).toEqual(BUILTIN_DEEPSEEK_FALLBACK_MODELS.map((m) => m.id))

      const onSubmitDeepseek = vi.fn()
      const container = mount(createElement(AddModelCredentialModal, {
        editRoute: null,
        closeForm: () => {},
        provider: 'deepseek',
        providerName: 'DeepSeek',
        setProvider: () => {},
        panel: 'models',
        setPanel: () => {},
        catalogRoute: null,
        setCatalogRoute: () => {},
        catalogMode: false,
        compatible: false,
        wired: false,
        deepseekWired: true,
        credentialConfigured: false,
        modelRoutes,
        providersRead: null,
        setProvidersRead: () => {},
        apiType: 'chat',
        setApiType: () => {},
        endpoint: '',
        setEndpoint: () => {},
        deepseekRead: lastRead,
        checkedModels: checked,
        setCheckedModels: (updater) => { checked = updater(checked) },
        onLoadDeepseekModels: () => {},
        onPrefetchDeepseekModels: () => {},
        keyDraft: 'sk-d96-unit-0123456789',
        setKeyDraft: () => {},
        notice: null,
        saveBlockedReason: null,
        busy: false,
        derived: undefined,
        modelIdsCount: 0,
        canSubmit: false,
        deepseekCanSubmit: (checked?.length ?? 0) > 0,
        onSubmitEdit: () => {},
        onSubmitAdd: () => {},
        onSubmitDeepseek,
        quickPresetSlot: null,
        compatibleModelIdSlot: null,
      }))
      await act(async () => {})
      const trigger = container.querySelector<HTMLButtonElement>('[aria-label="选择模型"]')
      expect(trigger?.textContent).toContain('已选择 2 个模型')
      act(() => { trigger?.click() })
      const options = Array.from(document.querySelectorAll('[role="menuitemcheckbox"]'))
      expect(options).toHaveLength(3) // 全选 + 2 built-in models
      expect(options.every((el) => el.getAttribute('aria-checked') === 'true')).toBe(true)

      const saveBtn = container.querySelector<HTMLButtonElement>('[aria-label="校验并添加模型"]')
      expect(saveBtn?.disabled).toBe(false)
      act(() => { saveBtn?.click() })
      expect(onSubmitDeepseek).toHaveBeenCalledTimes(1)
    })
  })

  describe('Loop 01 — Sidebar Grid Constitution', () => {
    it('enforces 42px drag top with 76px clearance, single 32x32 collapse button, <=3 slot rows, 1-level 16px sub-agents, and fixed 56px footer', () => {
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('height:42px')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('-webkit-app-region:drag')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('width:76px;flex:0 0 76px')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('width:32px;height:32px')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('height:56px;min-height:56px;flex:0 0 56px')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('font-variant-numeric:tabular-nums')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('padding:0 8px 0 36px')
      expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('padding:0 8px 0 20px')

      const onOpenSubRun = vi.fn()
      const onOpenMatter = vi.fn()
      const groups: SidebarMatterGroup[] = [{
        key: 'ws-de',
        label: '德国站增长组',
        items: [makeMatter('m-parent', '核查德国站 VAT')],
      }]
      const subRunsByMatter: Readonly<Record<string, readonly DesktopSubRun[]>> = {
        'm-parent': [{
          sessionId: 'sub-vat-01',
          stageLabel: '抓取 19% VAT 明细',
          state: 'running',
        } as unknown as DesktopSubRun],
      }
      const container = mount(createElement(Sidebar, {
        page: '新任务',
        navigate: () => {},
        account: {
          read: { kind: 'loading' },
          busy: false,
          onAction: async () => {},
          onRefresh: async () => {},
        },
        preferences: createDevicePreferencesController({ root: document.documentElement }),
        matterGroups: groups,
        onOpenMatter,
        onNewInWorkspace: () => {},
        onMatterAction: async () => ({ ok: true } as never),
        subRunsByMatter,
        onOpenSubRun,
      }))

      const top = container.querySelector('.sidebar-top')!
      expect(top.querySelector('.window-dots.sg-brand-row')).not.toBeNull()
      const collapseBtns = top.querySelectorAll('.sidebar-collapse-btn')
      expect(collapseBtns).toHaveLength(1)
      expect(collapseBtns[0]?.getAttribute('title')).toContain('⌘\\')

      const subRow = container.querySelector<HTMLButtonElement>('.sidebar-subagent-row')
      expect(subRow).not.toBeNull()
      expect(subRow?.querySelector('.sidebar-tree-dot')).not.toBeNull()
      expect(subRow?.textContent).toContain('抓取 19% VAT 明细')
      act(() => { subRow?.click() })
      expect(onOpenSubRun).toHaveBeenCalledWith('m-parent', 'sub-vat-01')

      const credits = container.querySelector('small.sidebar-credits-num')
      expect(credits).not.toBeNull()
      expect(container.querySelector('.sidebar-bottom')).not.toBeNull()
    })
  })

  describe('Loop 02 — 4-Segment Stream Publication Grammar', () => {
    it('renders 4-in-1 UnifiedTurnTrace (live + settled), 220px scroll box with auto-collapse on first answer char, 10-col table frame, coalescer, 56px trigger card & 28px 4-action tail bar', () => {
      expect(SAGE_ATELIER_STAGE_CSS).toContain('max-height:220px;overflow-y:auto;overscroll-behavior:contain')
      expect(SAGE_ATELIER_STAGE_CSS).toContain('.stream-table-frame')
      expect(SAGE_ATELIER_STAGE_CSS).toContain('overflow-x:auto;max-width:100%')
      expect(SAGE_ATELIER_STAGE_CSS).toContain('min-height:56px;padding:8px 16px;border:1px solid var(--sage-border);border-radius:12px')
      expect(SAGE_ATELIER_STAGE_CSS).toContain('min-height:28px;display:flex;align-items:center;gap:4px')

      const traceProps = {
        status: { type: 'running' as const },
        headline: '正在思考',
        steps: [{ callId: 't1', label: '读取报表', state: 'running' as const }] as never,
        reasoningBlocks: [{ index: 0, text: '先检查 19% VAT 口径' }] as never,
        elapsedSeconds: 12,
        knowledgeRefCount: 3,
      }
      const host = document.createElement('div')
      host.className = 'sage-desktop'
      document.body.append(host)
      const root = createRoot(host)
      act(() => { root.render(createElement(UnifiedTurnTrace, { ...traceProps, hasAnswerText: false })) })
      const details = host.querySelector('details.unified-turn-trace') as HTMLDetailsElement
      expect(details.open).toBe(true)
      expect(details.querySelector('.unified-thinking-scroll')).not.toBeNull()
      expect(details.querySelector('summary')?.textContent).toContain('正在思考')
      // Auto-collapse on first answer char transition false -> true.
      act(() => { root.render(createElement(UnifiedTurnTrace, { ...traceProps, hasAnswerText: true })) })
      expect(details.open).toBe(false)
      // Settled summary shows 4-in-1 capsule and stays collapsed initially.
      act(() => {
        root.render(createElement(UnifiedTurnTrace, {
          ...traceProps,
          status: { type: 'complete' as const } as never,
          headline: '完成 · 用时 12 秒',
          durationMs: 12_400,
          hasAnswerText: true,
        }))
      })
      expect(details.querySelector('summary')?.textContent).toContain('引用 3 份资料')
      expect(details.querySelector('summary')?.textContent).toContain('调用 1 项工具')
      act(() => root.unmount())
      host.remove()

      // 10-col table wrapped in .stream-table-frame + unclosed fence/table stabilization + coalescer.
      const cols = Array.from({ length: 10 }, (_, i) => `列${i + 1}`)
      const mdTable = `| ${cols.join(' | ')} |\n| ${cols.map(() => '---').join(' | ')} |\n| ${cols.map((_, i) => `值${i + 1}`).join(' | ')} |`
      const tableDom = mount(createElement(MarkdownText, { text: mdTable }))
      expect(tableDom.querySelector('.stream-table-frame table')).not.toBeNull()
      expect(tableDom.querySelectorAll('.stream-table-frame thead th')).toHaveLength(10)

      const unclosed = '正文\n```ts\nconst a = 1\n| 站点 | 退货率 |\n| --- |'
      const stabilized = stabilizeInFlightMarkdownStream(unclosed)
      expect(stabilized.split('```').length - 1).toBe(2)

      const flushed: string[] = []
      let scheduled: FrameRequestCallback | null = null
      const coalescer = createStreamFrameCoalescer({
        onFlush: (batch) => { flushed.push(batch.stabilizedText) },
        requestFrame: (cb) => { scheduled = cb; return 1 },
        cancelFrame: () => { scheduled = null },
      })
      coalescer.pushChunk('```sql\nselect 1')
      expect(scheduled).not.toBeNull()
      coalescer.flushNow()
      expect(flushed).toHaveLength(1)
      expect(flushed[0]).toContain('```')

      // Segment 3: 56px ArtifactTriggerCard.
      const card = mount(createElement(ArtifactTriggerCard, {
        kind: 'workbench-a08f',
        title: '德国站 19% VAT 核算表',
        summary: '已核对 1,842 台销量',
      }))
      expect(card.querySelector('.artifact-trigger-card')).not.toBeNull()

      // Segment 4: 28px 4-action tail bar with right-aligned elapsed duration.
      const actionsDom = mount(createElement(SessionReplyActions, {
        text: '结论正文',
        forkTurn: 1,
        durationText: '28.1s',
        flagControls: false,
        assistantTurn: 1,
        assistantFlagged: false,
        onToggleAssistantFlag: () => {},
        onRegenerate: () => {},
        onOpenSideChat: () => {},
        menuOpen: false,
        onMenuOpenChange: () => {},
        note: '',
        onNote: () => {},
        feedbackRequestId: null,
        onFeedbackRequestId: () => {},
      }))
      expect(actionsDom.querySelector('[aria-label="复制回复"]')).not.toBeNull()
      expect(actionsDom.querySelector('[aria-label="重新生成回复"]')).not.toBeNull()
      expect(actionsDom.querySelector('[aria-label="侧边追问"]')).not.toBeNull()
      expect(actionsDom.querySelector('[aria-label="存为成果"]')).not.toBeNull()
      expect(actionsDom.querySelector('.reply-tail-elapsed')?.textContent).toBe('28.1s')
    })
  })

  describe('Loop 03 — RightPaneCoordinator mutex & StageArtifactTabs', () => {
    it('enforces single-slot mutex across right panes and switches 3 deliverables without overwriting earlier ones', () => {
      const observedA: RightPaneSlot[] = []
      const observedB: RightPaneSlot[] = []
      const paneA = createRightPaneCoordinator('none', 'd96-pane-a')
      const paneB = createRightPaneCoordinator('none', 'd96-pane-b')
      paneA.subscribe((slot) => { observedA.push(slot) })
      paneB.subscribe((slot) => { observedB.push(slot) })
      paneA.open('artifact-stage')
      expect(paneA.getActive()).toBe('artifact-stage')
      paneB.open('side-chat')
      expect(paneB.getActive()).toBe('side-chat')
      expect(paneA.getActive()).toBe('none')
      paneA.open('detail-drawer')
      expect(paneA.getActive()).toBe('detail-drawer')
      expect(paneB.getActive()).toBe('none')
      paneB.open('legacy-preview')
      expect(paneB.getActive()).toBe('legacy-preview')
      expect(paneA.getActive()).toBe('none')
      expect(observedA).toContain('none')
      expect(observedB).toContain('none')
      paneA.dispose()
      paneB.dispose()

      const r1: ArtifactStageRequest = { kind: 'workbench-a08f', title: 'VAT 核算台', artifactId: 'a1' }
      const r2: ArtifactStageRequest = { kind: 'workbench-a08e', title: '退货率诊断', artifactId: 'a2' }
      const r3: ArtifactStageRequest = { kind: 'companion-browser', title: '后台实时页', artifactId: 'a3' }
      const tabs1 = upsertStageArtifactTab([], r1)
      const tabs2 = upsertStageArtifactTab(tabs1, r2)
      const tabs3 = upsertStageArtifactTab(tabs2, r3)
      expect(tabs3).toHaveLength(3)
      expect(tabs3.map((t) => t.request.title)).toEqual(['VAT 核算台', '退货率诊断', '后台实时页'])
      expect(new Set(tabs3.map((t) => t.label)).size).toBe(3)

      const onSelect = vi.fn()
      const stageDom = mount(createElement(ArtifactStagePane, {
        request: r3,
        artifactTabs: tabs3,
        activeTabId: tabs3[2]!.id,
        onSelectArtifactTab: onSelect,
        onClose: () => {},
        children: createElement('div', null, 'body'),
      }))
      const tabBtns = Array.from(stageDom.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
      expect(tabBtns).toHaveLength(3)
      expect(tabBtns[2]?.getAttribute('aria-selected')).toBe('true')
      act(() => { tabBtns[0]?.click() })
      expect(onSelect).toHaveBeenCalledWith(r1)
    })
  })

  describe('Loop 18 — macOS Native Chrome', () => {
    it('clamps & centers off-screen bounds onto primary display, exposes 7 Chinese menus, and omits Inspect when packaged', () => {
      const primary = { bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 0, width: 1440, height: 900 } }
      const resolved = resolveClampedDisplayBounds(
        { x: 3800, y: 200, width: 1440, height: 900 },
        [primary],
        primary,
        primary,
      )
      expect(resolved.x).toBe(0)
      expect(resolved.y).toBe(0)
      expect(resolved.width).toBe(1440)
      expect(resolved.height).toBe(900)

      const menu = buildMacosApplicationMenuTemplate({ openSettings: () => {}, newTask: () => {}, openHelp: () => {} })
      expect(menu.map((m) => m.label)).toEqual(['Sage', '文件', '编辑', '视图', '会话', '窗口', '帮助'])
      const viewMenu = menu[3]!.submenu as ReadonlyArray<{ label?: string; accelerator?: string }>
      expect(viewMenu.some((i) => i.label === '切换侧边栏' && i.accelerator === 'CmdOrCtrl+\\')).toBe(true)
      expect(viewMenu.some((i) => i.label === '全局搜索' && i.accelerator === 'CmdOrCtrl+K')).toBe(true)
      const sessionMenu = menu[4]!.submenu as ReadonlyArray<{ label?: string; accelerator?: string }>
      expect(sessionMenu.some((i) => i.label === '停止生成' && i.accelerator === 'CmdOrCtrl+.')).toBe(true)

      const ctx = buildMacosContextMenuTemplate(
        {
          isEditable: false,
          selectionText: '欧盟 19% VAT 口径说明',
          editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: true, canPaste: false, canDelete: false, canSelectAll: true, canEditRichly: false },
        },
        { allowDevTools: false },
      )
      expect(ctx.map((i) => i.label)).toEqual(['复制', '在侧边抽屉追问此段', '存为长期记忆'])
      expect(ctx.some((i) => /inspect|检查元素/iu.test(i.label ?? ''))).toBe(false)
    })
  })
})
