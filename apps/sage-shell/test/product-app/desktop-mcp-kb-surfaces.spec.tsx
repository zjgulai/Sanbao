/** @vitest-environment jsdom */
/**
 * MKB-09 (ADR-0588): 4-Surface UI Integration & Action Dock Tiered Approval Tests:
 * 1. Extensions (`ExtensionsPage` / `McpServerGrid` / `McpServerDetail` / `McpForm`): alias display, edit, quick-bind KB.
 * 2. Knowledge Center (`KnowledgePage` / `CreateMcpKnowledgeDialog`): dual-kind cards, disconnected badge, modal POST.
 * 3. Experts (`ExpertsPage` + `ExpertKnowledgePanel`): toggle/add/remove bindings & `onStartChat` boundBaseIds handoff.
 * 4. Composer (`Composer` + `资料 › 知识库` + `ComposerKnowledgeChips`): toggles & Pill Chips without polluting textarea draft.
 * 5. Action Dock & Session Controls (`ApprovalPendingCard` + `SessionActionDock`): tiered readonly/feedback/write MCP cards.
 */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExtensionsPage } from '../../src/product/app/desktop/knowledge/monitor-and-search-pages.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { ApprovalPendingCard } from '../../src/product/app/desktop/session/session-control-sections.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { createExtensionsController } from '../../src/product/app/desktop/extensions/extensions-controller.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import type { DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const flush = async () => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

const READOUT_KNOWLEDGE: DesktopReadoutKnowledge = {
  state: 'read',
  bases: [
    {
      baseId: 'kb-mcp-ad',
      name: '广告投放知识库',
      kind: 'mcp',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 0,
      updatedAt: '2026-12-01T10:00:00.000Z',
      path: 'mcp://kb-agent-qa',
      citationEnabled: true,
      mcpBinding: {
        mcpServerName: 'kb-agent-qa',
        usageProtocol: '优先调用 kb_search 与 kb_stats',
        unavailableFallbackText: '广告投放知识库暂不可用',
        recommendedPresetRef: 'kb-agent-qa',
      },
    },
    {
      baseId: 'kb-mcp-nativo',
      name: 'NativeAgent知识库',
      kind: 'mcp',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 0,
      updatedAt: '2026-12-01T10:00:00.000Z',
      path: 'mcp://kb-nativo',
      citationEnabled: true,
      mcpBinding: {
        mcpServerName: 'kb-nativo',
        usageProtocol: '检索后末尾调用 kb_feedback',
        unavailableFallbackText: '项目知识库暂不可用',
        recommendedPresetRef: 'kb-nativo',
        connectorRemoved: true,
      },
    },
    {
      baseId: 'kb-local-sop',
      name: '团队投放 SOP',
      kind: 'local',
      scope: 'workspace',
      workspaceRefs: ['ws-1'],
      documentCount: 3,
      updatedAt: '2026-12-01T09:00:00.000Z',
      path: '/sage/knowledge/bases/kb-local-sop',
      citationEnabled: true,
    },
  ],
  repoWiki: { projects: [] },
  expertKnowledgeBindings: [
    {
      expertId: 'AGT-032',
      baseId: 'kb-mcp-ad',
      serverName: 'kb-agent-qa',
      displayName: '广告投放知识库',
      role: 'primary',
      enabled: true,
      origin: 'recommended',
      configured: true,
    },
  ],
}

describe('MKB-09 4-surface UI & Action Dock tiered MCP approvals', () => {
  it('Surface 1: ExtensionsPage displays MCP displayName, opens V2 edit form with redacted secret, and quick-binds KB', async () => {
    const posts: { url: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        posts.push({ url, body })
        return Response.json({ state: 'saved', baseId: 'kb-bound-1', savedAt: '2026-12-01T10:00:00.000Z' })
      }
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read',
          mountNote: '已挂载',
          servers: [
            {
              id: 'mcp-client-kb-nativo',
              serverName: 'kb-nativo',
              displayName: 'NativeAgent知识库',
              transport: 'streamable-http',
              state: 'mounted',
              tools: ['kb_search', 'kb_feedback'],
              credentialRefs: ['MCP_KB_NATIVO_AUTH'],
              boundKnowledgeBaseId: null,
              editableConfig: {
                transport: 'streamable-http',
                url: 'https://agent.sagegogo.com/kb/mcp/',
                headerEntries: [{ name: 'Authorization', credentialRef: 'MCP_KB_NATIVO_AUTH', configured: true }],
              },
            },
          ],
        })
      }
      if (url === '/.sage/extensions') {
        return Response.json({
          state: 'read',
          capturedAt: '2026-12-01T10:00:00.000Z',
          runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
          entries: {
            plugins: { state: 'unavailable', code: 'extensions-home-absent' },
            skills: { state: 'unavailable', code: 'extensions-home-absent' },
            connectors: { state: 'unavailable', code: 'extensions-home-absent' },
            agents: { state: 'unavailable', code: 'extensions-home-absent' },
          },
        })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const onKnowledgeChanged = vi.fn()
    const root = await mount(createElement(ExtensionsPage, {
      controller: createExtensionsController(),
      initialTab: '连接器',
      onKnowledgeChanged,
    }))
    await flush()

    expect(root.textContent).toContain('NativeAgent知识库')
    expect(root.textContent).toContain('kb-nativo')

    // Click quick-bind KB -> posts mcp-base-create and triggers onKnowledgeChanged
    const bindBtn = root.querySelector<HTMLButtonElement>('button[aria-label="一键绑定 kb-nativo 知识库"]')!
    expect(bindBtn).not.toBeNull()
    await act(async () => { bindBtn.click() })
    await flush()
    expect(posts.some((p) => p.url === '/.sage/knowledge/bases' && (p.body as { kind?: string }).kind === 'mcp-base-create')).toBe(true)
    expect(onKnowledgeChanged).toHaveBeenCalled()

    // Click edit config -> opens McpFormV2 prefilled with server and redacted credential badge
    const editBtn = root.querySelector<HTMLButtonElement>('button[aria-label="编辑 kb-nativo 配置"]')!
    await act(async () => { editBtn.click() })
    const dialog = root.querySelector('[role="dialog"][aria-label="编辑自定义连接"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('已安全保存到本机')
  })

  it('Surface 2: KnowledgePage renders dual local/mcp bases, hides 沉淀卡片 on mcp, and creates MCP KB via modal', async () => {
    const posts: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read',
          mountNote: 'ok',
          servers: [{
            id: 'mcp-client-kb-agent-qa',
            serverName: 'kb-agent-qa',
            displayName: '广告投放知识库',
            transport: 'stdio',
            state: 'mounted',
            tools: ['kb_search'],
          }],
        })
      }
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', baseId: 'kb-new-mcp', savedAt: '2026-12-01T10:00:00.000Z' })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const onCreated = vi.fn()
    const root = await mount(createElement(KnowledgePage, {
      readoutKnowledge: READOUT_KNOWLEDGE,
      workspaces: [{ workspaceId: 'ws-1', title: '欧美主店铺' }],
      onKnowledgeChanged: onCreated,
    }))
    await flush()

    const mcpCard = root.querySelector('[data-knowledge-base-id="kb-mcp-ad"]')!
    expect(mcpCard.getAttribute('data-kb-kind')).toBe('mcp')
    expect(mcpCard.textContent).toContain('外部连接')
    expect(mcpCard.querySelector('button[aria-label^="沉淀知识卡片"]')).toBeNull()

    const disconnectedCard = root.querySelector('[data-knowledge-base-id="kb-mcp-nativo"]')!
    expect(disconnectedCard.textContent).toContain('连接器已移除')

    const localCard = root.querySelector('[data-knowledge-base-id="kb-local-sop"]')!
    expect(localCard.getAttribute('data-kb-kind')).toBe('local')
    expect(localCard.querySelector('button[aria-label^="沉淀知识卡片"]')).not.toBeNull()

    // Open Create MCP KB modal and submit
    const openModalBtn = root.querySelector<HTMLButtonElement>('button[aria-label="创建外部连接知识库"]')!
    openModalBtn.focus()
    await act(async () => { openModalBtn.click() })
    await flush()
    expect(root.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
    const submitBtn = root.querySelector<HTMLButtonElement>('button[aria-label="确认创建外部知识库"]')!
    expect(submitBtn.disabled).toBe(false)
    await act(async () => { submitBtn.click() })
    await flush()
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      kind: 'mcp-base-create',
      name: '广告投放知识库',
      mcpServerName: 'kb-agent-qa',
      recommendedPresetRef: 'kb-agent-qa',
    })
    expect(onCreated).toHaveBeenCalled()
  })

  it('Surface 3: ExpertsPage mounts ExpertKnowledgePanel, toggles/adds/removes bindings, and passes boundBaseIds on 对话', async () => {
    const posts: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/experts') {
        return Response.json({ state: 'read', capturedAt: '2026-12-01T00:00:00.000Z', experts: [] })
      }
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read',
          mountNote: 'ok',
          servers: [{
            id: 'mcp-client-kb-agent-qa',
            serverName: 'kb-agent-qa',
            displayName: '广告投放知识库',
            transport: 'stdio',
            state: 'mounted',
            tools: ['kb_search', 'kb_stats'],
          }],
        })
      }
      if (url === '/.sage/knowledge/bases' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ state: 'saved', baseId: 'kb-local-sop', savedAt: '2026-12-01T10:00:00.000Z' })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const onStartChat = vi.fn()
    const onKnowledgeChanged = vi.fn()
    const root = await mount(createElement(ExpertsPage, {
      readoutKnowledge: READOUT_KNOWLEDGE,
      onKnowledgeChanged,
      onStartChat,
    }))
    await flush()

    // Open AGT-032 (点火) profile
    const agt032Card = root.querySelector<HTMLElement>('.expert-card[data-expert-id="AGT-032"]')!
    expect(agt032Card).not.toBeNull()
    await act(async () => { (agt032Card.querySelector('.expert-mission') as HTMLElement).click() })
    await flush()

    const panel = root.querySelector('section[aria-label="个人岗位知识库 AGT-032"]')!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain('广告投放知识库')
    expect(panel.textContent).toContain('已挂载 · 2 工具可用')

    // Add manual local KB binding
    const selectBase = panel.querySelector<HTMLSelectElement>('select[aria-label="选择知识库"]')!
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(selectBase, 'kb-local-sop')
    await act(async () => { selectBase.dispatchEvent(new Event('change', { bubbles: true })) })
    const addBtn = Array.from(panel.querySelectorAll('button')).find((b) => b.textContent === '添加绑定')!
    await act(async () => { addBtn.click() })
    await flush()
    expect(posts.some((p) => (p as { kind?: string; baseId?: string }).kind === 'expert-binding-set' && (p as { baseId?: string }).baseId === 'kb-local-sop')).toBe(true)

    // Start chat from profile passes boundBaseIds as 4th argument
    const chatBtn = root.querySelector<HTMLButtonElement>('button[aria-label="与 点火 对话"]')!
    await act(async () => { chatBtn.click() })
    expect(onStartChat).toHaveBeenCalledTimes(1)
    expect(onStartChat.mock.calls[0]?.[3]).toEqual(['kb-mcp-ad'])
  })

  it('Surface 4: Composer 资料 › 知识库 toggles persistent KB Pill Chips & POSTs kind:knowledge without touching draft', async () => {
    const selectionCalls: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read',
          mountNote: 'ok',
          servers: [{
            id: 'mcp-client-kb-agent-qa',
            serverName: 'kb-agent-qa',
            transport: 'stdio',
            state: 'mounted',
            tools: ['kb_search'],
          }],
        })
      }
      if (url === '/.sage/session/selections' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        selectionCalls.push(body)
        return Response.json({ state: body.action === 'clear' ? 'cleared' : 'selected', selected: [] })
      }
      return Response.json({ state: 'read', routes: [], presets: [] })
    }))

    const routesCtrl = createModelRoutesController()
    function Harness() {
      const [draft, setDraft] = useState('分析德国站 ACOS 趋势')
      const [notice, setNotice] = useState('')
      return createElement(Composer, {
        draft,
        changeDraft: setDraft,
        notice,
        setNotice,
        navigate: vi.fn(),
        busy: false,
        uncertain: false,
        hasSession: true,
        executing: false,
        paused: false,
        contextUsage: null,
        workspaceRoot: '/work/demo',
        matterRef: 'matter-1',
        onAction: async () => {},
        modelRoutesController: routesCtrl,
        readoutKnowledge: READOUT_KNOWLEDGE,
        inputSelections: {
          state: 'read',
          skills: [],
          skillsNote: null,
          plugins: [],
          pluginsNote: null,
          selected: [],
          selectedKnowledgeBaseIds: ['kb-mcp-ad'],
          activePresetId: 'agt-032',
          code: null,
          at: '2026-12-01T10:00:00.000Z',
        },
        onRefreshState: vi.fn(),
      })
    }

    const root = await mount(createElement(Harness))
    await flush()

    // Initial KB Pill Chip rendered cleanly; draft textarea untouched
    const chip = root.querySelector('[data-kb-chip="kb-mcp-ad"]')
    expect(chip).not.toBeNull()
    expect(chip?.textContent).toContain('广告投放知识库')
    expect(root.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')?.value).toBe('分析德国站 ACOS 趋势')

    // Open 资料 › 知识库 submenu and toggle kb-local-sop ON
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="资料"]')?.click() })
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="知识库"]')?.click() })
    const localCheckbox = root.querySelector<HTMLInputElement>('input[type="checkbox"][data-base-id="kb-local-sop"]')!
    expect(localCheckbox.checked).toBe(false)
    await act(async () => { localCheckbox.click() })
    await flush()

    expect(selectionCalls).toContainEqual({ action: 'select', kind: 'knowledge', ref: 'kb-local-sop' })
    expect(root.querySelector('[data-kb-chip="kb-local-sop"]')).not.toBeNull()
    expect(root.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')?.value).toBe('分析德国站 ACOS 趋势')

    // Remove KB Pill Chip via × button -> clears selection
    await act(async () => { root.querySelector<HTMLButtonElement>('button[aria-label="移除知识库 团队投放 SOP"]')?.click() })
    await flush()
    expect(selectionCalls).toContainEqual({ action: 'clear', kind: 'knowledge', ref: 'kb-local-sop' })
    expect(root.querySelector('[data-kb-chip="kb-local-sop"]')).toBeNull()
  })

  it('Surface 5: renders tiered MCP approval options for readonly/feedback/write in ApprovalPendingCard & SessionActionDock', async () => {
    const onAnswer = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const readonlyDom = await mount(createElement(ApprovalPendingCard, {
      card: { requestId: 'req-ro', toolName: 'mcp__kb_agent_qa__kb_search', callId: 'c1', reason: 'q=roas', withdrawable: false },
      matterRef: 'm1',
      workspaceRoot: '/work/de',
      onAnswer,
    }))
    expect(readonlyDom.textContent).toContain('记住本连接器全部只读检索工具')
    const roRadio = Array.from(readonlyDom.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find((el) =>
      el.parentElement?.textContent?.includes('记住本连接器全部只读检索工具'))!
    await act(async () => { roRadio.click() })
    await act(async () => { readonlyDom.querySelector<HTMLButtonElement>('button.primary-button')?.click() })
    expect(onAnswer).toHaveBeenCalledWith('req-ro', 'allowed-once', [
      expect.objectContaining({ scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, toolClass: 'readonly' }),
    ])

    const onWriteAnswer = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const writeDom = await mount(createElement(ApprovalPendingCard, {
      card: { requestId: 'req-wr', toolName: 'mcp__kb_agent_qa__kb_ingest_propose', callId: 'c2', reason: 'new entry', withdrawable: false },
      matterRef: 'm1',
      workspaceRoot: '/work/de',
      onAnswer: onWriteAnswer,
    }))
    expect(writeDom.querySelector('[data-approval-grant-picker]')).toBeNull()
    expect(writeDom.textContent).toContain('仅支持单次确认')
    await act(async () => { writeDom.querySelector<HTMLButtonElement>('button.primary-button')?.click() })
    expect(onWriteAnswer).toHaveBeenCalledWith('req-wr', 'allowed-once', undefined)

    // SessionActionDock: feedback offers connector feedback grant; write hides standing connector option
    const onDockFeedback = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const dockFeedback = await mount(createElement(SessionActionDock, {
      approvals: {
        state: 'read',
        pending: [{ requestId: 'req-fb', toolName: 'mcp__kb_nativo__kb_feedback', callId: 'c3', reason: 'helpful', withdrawable: false }],
        code: null,
      },
      onAnswerApproval: onDockFeedback,
    }))
    expect(dockFeedback.textContent).toContain('记住本连接器反馈回执工具')
    const fbCheck = dockFeedback.querySelector<HTMLInputElement>('[data-scope-disclosure="true"] input[type="checkbox"]')!
    await act(async () => { fbCheck.click() })
    await act(async () => { dockFeedback.querySelector<HTMLButtonElement>('button.primary-button')?.click() })
    expect(onDockFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-fb' }),
      'allowed-once',
      [{ scope: 'connector', ref: 'kb_nativo', allowedOnce: false, expiresAt: null, toolClass: 'feedback' }],
    )

    const onDockWrite = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const dockWrite = await mount(createElement(SessionActionDock, {
      approvals: {
        state: 'read',
        pending: [{ requestId: 'req-dock-wr', toolName: 'mcp__kb_agent_qa__kb_ingest_propose', callId: 'c4', reason: 'write', withdrawable: false }],
        code: null,
      },
      grantScopes: [{ scope: 'connector', ref: 'kb_agent_qa', allowedOnce: false, expiresAt: null }],
      onAnswerApproval: onDockWrite,
    }))
    expect(dockWrite.querySelector('[data-mcp-tool-class="write"]')).not.toBeNull()
    expect(dockWrite.querySelector('[data-scope-disclosure="true"] input[type="checkbox"]')).toBeNull()
    const writeAllowBtn = dockWrite.querySelector<HTMLButtonElement>('button.primary-button')!
    // ADR-0723: high-risk MCP write approval stays disabled until confirmation checkbox unlocks 批准并执行.
    expect(writeAllowBtn.textContent).toBe('批准并执行')
    expect(writeAllowBtn.disabled).toBe(true)
    await act(async () => { writeAllowBtn.click() })
    expect(onDockWrite).not.toHaveBeenCalled()
    const riskCheck = dockWrite.querySelector<HTMLInputElement>('.action-dock-risk-confirm input[type="checkbox"]')!
    await act(async () => { riskCheck.click() })
    expect(writeAllowBtn.disabled).toBe(false)
    await act(async () => { writeAllowBtn.click() })
    expect(onDockWrite).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-dock-wr' }),
      'allowed-once',
      undefined,
    )
  })
})
