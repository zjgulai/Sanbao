/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES } from '../../src/product/experts/expert-skill-bundles.js'
import { assembleConversation } from '../../src/product/app/desktop/session/session-assembly.js'
import { SessionComposerSlot } from '../../src/product/app/desktop/session/session-composer-slot.js'
import { SessionTurnStatus } from '../../src/product/app/desktop/session/session-turn-status.js'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'
import type { DesktopTurnStream } from '../../src/product/app/desktop/session/session-turns.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { renderSageThemeTokenCss } from '../../src/product/theme-tokens.js'

const mounted: Array<() => void> = []
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { mounted.splice(0).forEach((dispose) => dispose()); vi.unstubAllGlobals(); vi.useRealTimers() })

function mountNode(node: ReturnType<typeof createElement>, withCss = false): HTMLElement {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  let styleEl: HTMLStyleElement | null = null
  if (withCss) {
    styleEl = document.createElement('style')
    styleEl.textContent = `${renderSageThemeTokenCss()}\n${SAGE_DESKTOP_CSS}`
    document.head.append(styleEl)
  }
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => {
    act(() => root.unmount())
    container.remove()
    styleEl?.remove()
  })
  return container
}

function makeTurn(index: number, overrides: Partial<DesktopTurnStream> = {}): DesktopTurnStream {
  return {
    runSeq: 100 + index,
    turn: index,
    startedAt: 1000 + index * 100,
    endedAt: 1500 + index * 100,
    endKind: 'completed',
    endError: null,
    partsTruncated: false,
    parts: [
      { kind: 'user', requestId: `req-${String(index)}`, text: `第 ${String(index)} 轮任务指令`, files: [], seq: index * 10 + 1 },
      { kind: 'tool', callId: `call-${String(index)}`, name: 'edit', file: 'report.md', turn: index, step: 1,
        state: 'done', startedAt: 1100, endedAt: 1200, added: 3, removed: 1,
        hunks: [{ old: 'old-row', new: 'new-row' }], resultType: null, resultText: null, seq: index * 10 + 2 },
      { kind: 'text', turn: index, step: 2, text: `第 ${String(index)} 轮输出正文`, interrupted: false, seq: index * 10 + 3 },
    ],
    ...overrides,
  }
}

const BASE_VIEW: DesktopSessionViewProps = {
  title: '德国站核价',
  execution: 'idle',
  lastTurnEnd: 'completed',
  paused: false,
  streamBroken: false,
  messages: [],
  turns: [makeTurn(1)],
}

describe('CUX Phase B Main Column, Action Dock & Right Rail Switchover', () => {
  it('S1/S3/S4: renders Level-0 prose in .sage-node-slot, collapsed TurnStatus with folded .diff-hunk, Settling Bridge, and zero idle timers', () => {
    vi.useFakeTimers()
    const intervalSpy = vi.spyOn(globalThis, 'setInterval')

    // Idle settled state must allocate zero intervals
    const view = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      turns: [makeTurn(1, {
        parts: [
          { kind: 'user', requestId: 'req-1', text: '核对数据', files: [], seq: 1 },
          { kind: 'text', turn: 1, step: 2, text: '核对结果完成', interrupted: false, seq: 2 },
        ],
      })],
      execution: 'executing',
      lastTurnEnd: null,
      streaming: '正在收敛结尾…',
      streamPhase: 'settling',
      streamingReasoning: [],
      turnProcess: {
        turn: 1, durationMs: 4000, endedAt: null, iterations: 1, retries: 0,
        fileWrites: [{ name: 'edit', file: 'report.md', state: 'done', durationMs: 500, added: 1, removed: 1, hunks: [{ old: 'before-x', new: 'after-y' }] }],
      },
    }), true)

    // No legacy StageRail / TurnProcessFooter / TurnStream / ProcessLive
    expect(view.querySelector('.session-stages')).toBeNull()
    expect(view.querySelector('.turn-process')).toBeNull()
    expect(view.querySelector('.process-live')).toBeNull()
    expect(view.querySelector('.turn-stream')).toBeNull()

    // S1 Level-0 answer inside .sage-node-slot drops card chrome
    const answerEl = view.querySelector<HTMLElement>('.sage-node-slot .assistant-message.sage-chat-answer')!
    expect(answerEl).not.toBeNull()
    const cs = getComputedStyle(answerEl)
    expect(cs.backgroundColor === 'transparent' || cs.backgroundColor === 'rgba(0, 0, 0, 0)').toBe(true)
    expect(cs.boxShadow).toBe('none')

    // S4 Settling Bridge preserves live stream while phase === 'settling', omits streaming cursor
    const liveStream = view.querySelector('.streaming-message[data-stream-phase="settling"]')
    expect(liveStream).not.toBeNull()
    expect(liveStream?.getAttribute('data-executing')).toBe('false')
    expect(liveStream?.querySelector('.sage-streaming-cursor')).toBeNull()
    expect(liveStream?.textContent).toContain('正在收敛结尾')

    // Complete TurnStatus has zero running interval timers
    intervalSpy.mockClear()
    const statusHost = mountNode(createElement(SessionTurnStatus, {
      node: {
        kind: 'turn-status',
        key: 'ts:1',
        turn: 1,
        status: { type: 'complete' },
        headline: '已完成 · 用时 4 秒',
        stats: { durationMs: 4000, sourcesRead: null, artifactsMade: null, stepCount: 1 },
        steps: [{ callId: 'c1', verb: '修改文件', target: 'report.md', state: 'done', detailRef: 'c1', techDetail: 'edit · report.md', hunks: [{ old: 'before-x', new: 'after-y' }] }],
      },
    }))
    expect(intervalSpy).not.toHaveBeenCalled()
    const steps = statusHost.querySelector<HTMLDetailsElement>('details.session-turn-steps')!
    expect(steps.open).toBe(false)
    act(() => { steps.querySelector('summary')!.click() })
    const diffTech = statusHost.querySelector('[data-tech-detail="true"]')!
    expect(diffTech.querySelector('.diff-old')?.textContent).toContain('- before-x')
    expect(diffTech.querySelector('.diff-new')?.textContent).toContain('+ after-y')
  })

  it('S5: swaps Composer <-> ActionDock, preserves draft + caret selection, blocks Escape, and distinguishes cold vs newly lapsed items', () => {
    const routesCtrl = createModelRoutesController()
    let draft = 'hello world'
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push(() => { act(() => root.unmount()); host.remove() })

    const renderSlot = (approvals: DesktopSessionViewProps['approvals']) => {
      act(() => {
        root.render(createElement(SessionComposerSlot, {
          draft,
          changeDraft: (next) => { draft = next },
          notice: '',
          setNotice: () => {},
          navigate: () => {},
          busy: false,
          uncertain: false,
          hasSession: true,
          executing: false,
          paused: false,
          contextUsage: null,
          workspaceRoot: '/work/sage',
          matterRef: 'matter:s5',
          onAction: async () => {},
          modelRoutesController: routesCtrl,
          approvals,
          clarifications: null,
          onAnswerApproval: async () => ({ ok: true, code: null, receiptState: 'accepted' }),
        }))
      })
    }

    // 1. Cold-loaded historical lapsed items must NOT hijack composer
    renderSlot({
      state: 'read',
      code: null,
      pending: [],
      lapsed: [{ requestId: 'old-lapsed', toolName: 'bash', callId: null, reason: null, withdrawable: false, lapse: 'stopped' }],
      receipts: [],
    })
    expect(host.querySelector('[data-composer-dock="active"]')).toBeNull()
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    expect(textarea).not.toBeNull()
    act(() => {
      textarea.focus()
      textarea.setSelectionRange(5, 5)
      textarea.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }))
    })

    // 2. Active pending approval swaps in ActionDock and hides Composer; Escape does not dismiss dock
    renderSlot({
      state: 'read',
      code: null,
      pending: [{ requestId: 'ap-live', toolName: 'write', callId: 'c1', reason: '保存报告', withdrawable: true }],
      lapsed: [],
      receipts: [],
    })
    expect(host.querySelector('textarea[aria-label="任务输入"]')).toBeNull()
    const dock = host.querySelector<HTMLElement>('.sage-action-dock')!
    expect(dock).not.toBeNull()
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => { dock.dispatchEvent(esc) })
    expect(esc.defaultPrevented).toBe(true)
    expect(host.querySelector('.sage-action-dock')).not.toBeNull()

    // 3. Previously seen pending transitioning to lapsed renders lapsed notice until dismissed
    renderSlot({
      state: 'read',
      code: null,
      pending: [],
      lapsed: [{ requestId: 'ap-live', toolName: 'write', callId: 'c1', reason: null, withdrawable: false, lapse: 'stopped' }],
      receipts: [],
    })
    expect(host.querySelector('.sage-action-dock[data-dock-kind="lapsed"]')).not.toBeNull()
    act(() => { host.querySelector<HTMLButtonElement>('.sage-action-dock button.primary-button')!.click() })

    // 4. Settled restores Composer with draft AND caret selection intact
    const restored = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    expect(restored).not.toBeNull()
    expect(restored.value).toBe('hello world')
    expect(restored.selectionStart).toBe(5)
    expect(restored.selectionEnd).toBe(5)
  })

  it('BR-08: maps error/stopped/skipped/cancelled/blocked accurately and scopes pending wait to last turn only', () => {
    const errorNodes = assembleConversation({
      executing: false,
      turns: [makeTurn(1, { endKind: 'error', endedAt: 2000 })],
      pendingApprovals: [{ requestId: 'ap-1', callId: 'call-1' }],
    })
    const errStatus = errorNodes.find((n) => n.kind === 'turn-status')
    expect(errStatus?.kind === 'turn-status' && errStatus.status).toEqual({ type: 'incomplete', reason: 'error' })

    for (const endKind of ['stopped', 'cancelled', 'skipped', 'blocked'] as const) {
      const nodes = assembleConversation({
        executing: false,
        turns: [makeTurn(1), makeTurn(2, { endKind })],
        pendingApprovals: [{ requestId: 'ap-1', callId: 'call-1' }],
      })
      const statuses = nodes.filter((n) => n.kind === 'turn-status')
      expect(statuses[0]?.kind === 'turn-status' && statuses[0].status.type).toBe('complete')
      expect(statuses[1]?.kind === 'turn-status' && statuses[1].status).toEqual({ type: 'incomplete', reason: 'stopped' })
    }
  })

  it('CUX-09: enforces auto-preview manual-close lock, SideChatDrawer from reply menu & rail, no header orchestration button, and ⌘⇧G tick expansion', async () => {
    const openedArtifacts: string[] = []
    const view = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      matterRef: 'matter:cux09',
      sessionId: 'sess:cux09',
      sideChats: { state: 'read', code: null, items: [{ sideChatId: 'side-1', sessionId: 'sess:cux09', atSeq: 1, createdAt: '2026-12-01T00:00:00Z', execution: 'idle', lastTurnEnd: null }] },
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'art-ready', name: '结论.html', kind: 'html', bytes: 512, state: 'ready', source: 'changes-observed', observedAt: '2026-12-01T00:00:00Z', version: 'v1' }],
        preview: { state: 'closed' },
      },
      onArtifactOpen: async (id) => { openedArtifacts.push(id) },
    }))

    // Auto-preview triggers once when onArtifactOpen is supplied, opening the rail
    expect(openedArtifacts).toEqual(['art-ready'])
    expect(view.querySelector('.artifact-rail')).not.toBeNull()
    expect(view.querySelector('.session-header button[aria-label="打开协作流程"]')).toBeNull()

    // User manually closes rail -> later state updates stay closed
    await act(async () => { view.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')!.click() })
    expect(view.querySelector('.artifact-rail')).toBeNull()

    // Reply menu "侧聊" opens right rail + SideChatDrawer
    await act(async () => { view.querySelector<HTMLButtonElement>('button[aria-label="更多回复操作"]')!.click() })
    const sideItem = [...view.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((el) => el.textContent === '侧聊')!
    expect(sideItem).toBeDefined()
    await act(async () => { sideItem.click() })
    expect(view.querySelector('.artifact-rail')).not.toBeNull()
    expect(view.querySelector('.sage-side-chat-drawer')).not.toBeNull()

    // openRailOrchestrationTick > 0 opens both rail and tech-detail section
    const ticked = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      matterRef: 'matter:tick',
      openRailOrchestrationTick: 1,
    }))
    expect(ticked.querySelector('.artifact-rail')).not.toBeNull()
    expect(ticked.querySelector<HTMLDetailsElement>('.rail-thread details.sage-tech-detail')?.open).toBe(true)
  })

  it('CUX-10: collapses >12 turns with inline expansion, auto-loads earlier history with stale cursor retry, and renders real expert templates only when matched', async () => {
    // 1. 15 turns -> 3 collapsed + 12 active, inline expand works
    const fifteenTurns = Array.from({ length: 15 }, (_, idx) => makeTurn(idx + 1))
    const longView = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      matterRef: 'matter:long',
      turns: fifteenTurns,
    }))
    const collapsed = longView.querySelectorAll('.sage-collapsed-turn')
    expect(collapsed).toHaveLength(3)
    expect(longView.querySelectorAll('.message-scroll [data-node-kind="user"]')).toHaveLength(12)
    expect(longView.querySelectorAll('.message-scroll .sage-node-slot')).toHaveLength(36)
    await act(async () => { collapsed[0]!.querySelector<HTMLButtonElement>('button.sage-collapsed-turn-btn')!.click() })
    expect(longView.querySelector('.sage-expanded-older-turn')?.textContent).toContain('第 1 轮输出正文')

    // 2. Scroll top auto-pagination + one-shot stale-cursor retry
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) as { action?: string; beforeSeq?: number; runSeq?: number } : {}
      if (body.action === 'list') {
        if (body.beforeSeq !== undefined) return Response.json({ state: 'refused', code: 'stale-cursor' })
        return Response.json({
          state: 'read',
          runs: [{ runSeq: 99, turn: 1, provider: 'ds', model: 'm', endSeq: 5, endReason: 'completed', messages: 2 }],
          hasMore: false,
          nextBeforeSeq: null,
        })
      }
      if (body.action === 'detail') {
        return Response.json({
          state: 'read', runSeq: 99, provider: 'ds', model: 'm', endReason: 'completed',
          userTexts: ['更早的问题'], outputPreview: '更早的答复',
        })
      }
      return Response.json({ state: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetcher)
    const conv = longView.querySelector<HTMLDivElement>('.conversation')!
    Object.defineProperty(conv, 'scrollTop', { value: 12, configurable: true, writable: true })
    await act(async () => { conv.dispatchEvent(new Event('scroll')) })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(fetcher.mock.calls.some(([u]) => u === '/.sage/session/history')).toBe(true)

    // 3. Empty state with real expert vs unknown/absent expert
    const realExpert = EXPERT_REGISTRY.experts.find((e) => (EXPERT_PRESET_BUNDLES[e.id]?.coreSkills.length ?? 0) > 0)!
    const matchedEmpty = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      turns: [],
      messages: [],
      agentPreset: realExpert.id,
      onSuggest: () => {},
    }))
    expect(matchedEmpty.querySelector('.session-empty .welcome-suggestions')).not.toBeNull()
    expect(matchedEmpty.querySelector('.session-empty')?.textContent).toContain(realExpert.alias)

    const unmatchedEmpty = mountNode(createElement(DesktopSessionView, {
      ...BASE_VIEW,
      turns: [],
      messages: [],
      agentPreset: 'nonexistent-expert-id',
    }))
    expect(unmatchedEmpty.querySelector('.session-empty .welcome-suggestions')).toBeNull()
  })

  it('CUX-11: renders Frame 761:2 quota-exhausted Action Dock in SessionComposerSlot and keeps S8 button glyphs zero across session/composer', () => {
    const modelRoutesController = createModelRoutesController({
      refresh: () => {},
      navigateToSettings: () => {},
    })
    const baseSlotProps = {
      draft: '保留草稿',
      changeDraft: () => {},
      notice: null,
      setNotice: () => {},
      navigate: () => {},
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: true,
      executing: false,
      paused: false,
      contextUsage: null,
      matterRef: 'matter:quota',
      onAction: () => {},
      modelRoutesController,
      onConfigureModels: () => {},
      onOpenBilling: () => {},
    }

    // 1. remaining: 0 with total: 100 -> renders Frame 761:2 quota-exhausted Action Dock
    const exhausted = mountNode(createElement(SessionComposerSlot, {
      ...baseSlotProps,
      usage: { state: 'read', plan: { remaining: 0, total: 100 }, resources: { remaining: 50, total: 100 }, readAt: '2026-12-02T00:00:00Z' },
    }))
    expect(exhausted.querySelector('[data-frame="761:2"]')).not.toBeNull()
    expect(exhausted.querySelector('textarea')).toBeNull()

    // 2. total: 0 is unknown rather than exhausted (ADR-0447 usage-alert invariant) -> keeps Composer
    const unknownQuota = mountNode(createElement(SessionComposerSlot, {
      ...baseSlotProps,
      usage: { state: 'read', plan: { remaining: 0, total: 0 }, resources: { remaining: 0, total: 0 }, readAt: '2026-12-02T00:00:00Z' },
    }))
    expect(unknownQuota.querySelector('[data-frame="761:2"]')).toBeNull()
    expect(unknownQuota.querySelector('textarea')).not.toBeNull()

    // 3. remaining: 10 with total: 100 -> keeps Composer
    const healthyQuota = mountNode(createElement(SessionComposerSlot, {
      ...baseSlotProps,
      usage: { state: 'read', plan: { remaining: 10, total: 100 }, resources: { remaining: 10, total: 100 }, readAt: '2026-12-02T00:00:00Z' },
    }))
    expect(healthyQuota.querySelector('[data-frame="761:2"]')).toBeNull()
    expect(healthyQuota.querySelector('textarea')).not.toBeNull()

    // 4. S8 static scan: zero literal character glyph buttons in session/ and composer/
    const glyphRe = />[⑂⋯▾▸‹›↓↑×]<\/button>/u
    const hits: string[] = []
    for (const relDir of ['../../src/product/app/desktop/session', '../../src/product/app/desktop/composer']) {
      const dirPath = fileURLToPath(new URL(relDir, import.meta.url))
      for (const fileName of readdirSync(dirPath)) {
        if (!fileName.endsWith('.tsx')) continue
        const text = readFileSync(`${dirPath}/${fileName}`, 'utf8')
        if (glyphRe.test(text)) hits.push(fileName)
      }
    }
    expect(hits).toEqual([])
  })
})
