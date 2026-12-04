/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sessionStages, SessionStageRail, type SessionStageRailInput } from '../../src/product/app/desktop/session/session-stage-rail.js'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function input(overrides: Partial<SessionStageRailInput> = {}): SessionStageRailInput {
  return {
    execution: 'idle',
    lastTurnEnd: null,
    paused: false,
    streamBroken: false,
    approvals: null,
    clarifications: null,
    toolResults: null,
    ...overrides,
  }
}

function stageOf(stages: readonly { id: string, state: string }[], id: string): string {
  return stages.find((stage) => stage.id === id)?.state ?? 'missing'
}

describe('sessionStages derives every stage from delivered facts only', () => {
  it('marks a fresh session as created-only with no invented progress', () => {
    const stages = sessionStages(input())
    expect(stageOf(stages, 'created')).toBe('done')
    expect(stages.filter((stage) => stage.state !== 'todo' && stage.id !== 'created')).toHaveLength(0)
  })

  it('marks run active while executing and evidence active until records arrive', () => {
    const stages = sessionStages(input({ execution: 'executing' }))
    expect(stageOf(stages, 'run')).toBe('active')
    expect(stageOf(stages, 'evidence')).toBe('active')
    expect(stageOf(stages, 'artifact')).toBe('todo')
  })

  it('marks evidence done only when the tool-results read returned records', () => {
    const read = sessionStages(input({ toolResults: { state: 'read', results: [
      { resultId: 'r1', tool: 'fs', title: '读取', at: '2026-11-20T00:00:00Z', turn: 1, state: 'read', fields: [] },
    ] } }))
    expect(stageOf(read, 'evidence')).toBe('done')
    const unavailable = sessionStages(input({ toolResults: { state: 'unavailable', reason: 'store-down' } }))
    expect(stageOf(unavailable, 'evidence')).toBe('todo')
  })

  it('marks clarify waiting while real pending approvals or clarifications exist', () => {
    const approvals = sessionStages(input({ approvals: { state: 'read', pending: [
      { requestId: 'a1', toolName: 'bash', reason: null, withdrawable: true },
    ], code: null } }))
    const clarify = approvals.find((stage) => stage.id === 'clarify')
    expect(clarify?.state).toBe('waiting')
    expect(clarify?.hint).toContain('批准 1')
    const clarifications = sessionStages(input({ clarifications: { state: 'read', pending: [
      { requestId: 'c1', questions: [], run: null, raisedAt: '2026-11-20T00:00:00Z' },
    ], deferred: [], receipts: [], code: null } }))
    expect(stageOf(clarifications, 'clarify')).toBe('waiting')
    expect(clarifications.find((stage) => stage.id === 'clarify')?.hint).toContain('回答 1')
  })

  it('marks clarify done from receipts and never from lapsed approvals', () => {
    const answered = sessionStages(input({ clarifications: { state: 'read', pending: [], deferred: [], receipts: [
      { requestId: 'c1', state: 'accepted', submittedAt: '2026-11-20T00:00:00Z', code: null, verifyOnly: false },
    ], code: null } }))
    expect(stageOf(answered, 'clarify')).toBe('done')
    const lapsed = sessionStages(input({ approvals: { state: 'read', pending: [], code: null,
      lapsed: [{ requestId: 'a1', toolName: 'bash', reason: null, withdrawable: false, lapse: 'stopped' }] } }))
    expect(stageOf(lapsed, 'clarify')).toBe('todo')
  })

  it('marks run error on failure or broken stream, done on a settled turn', () => {
    expect(stageOf(sessionStages(input({ lastTurnEnd: 'error' })), 'run')).toBe('error')
    expect(stageOf(sessionStages(input({ streamBroken: true, execution: 'executing' })), 'run')).toBe('error')
    expect(stageOf(sessionStages(input({ lastTurnEnd: 'completed' })), 'run')).toBe('done')
  })

  it('marks artifact and receipt only from their own projections', () => {
    const stages = sessionStages(input({
      artifacts: { state: 'read', cards: [{ artifactId: 'x' } as never], preview: { state: 'closed' } as never },
      acceptance: { state: 'read', decisions: [{ decisionId: 'd1' } as never], locks: [] },
    }))
    expect(stageOf(stages, 'artifact')).toBe('done')
    expect(stageOf(stages, 'receipt')).toBe('done')
    const unavailable = sessionStages(input({
      artifacts: { state: 'unavailable', cards: [], preview: { state: 'closed' } as never },
      acceptance: { state: 'unavailable', reason: 'store-down' },
    }))
    expect(stageOf(unavailable, 'artifact')).toBe('todo')
    expect(stageOf(unavailable, 'receipt')).toBe('todo')
  })
})

describe('CUX-08 removes SessionStageRail from session header while preserving stage derivation', () => {
  function renderSession(overrides: Partial<DesktopSessionViewProps> = {}) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    container.className = 'sage-desktop'
    document.body.append(container)
    const root = createRoot(container)
    const props: DesktopSessionViewProps = {
      title: '补货复盘',
      execution: 'executing',
      lastTurnEnd: null,
      paused: false,
      streamBroken: false,
      messages: [{ role: 'user' as const, text: '看下缺口' }],
      approvals: { state: 'read', pending: [
        { requestId: 'a1', toolName: 'erp.query', reason: null, withdrawable: true },
      ], code: null },
      ...overrides,
    }
    act(() => { root.render(createElement(DesktopSessionView, props)) })
    mounted.push(() => { act(() => root.unmount()); container.remove() })
    return container
  }

  it('omits .session-stages from DesktopSessionView header while SessionStageRail stays accurate on direct mount', () => {
    const view = renderSession()
    expect(view.querySelector('.session-header .session-stages')).toBeNull()

    const directContainer = document.createElement('div')
    document.body.append(directContainer)
    const root = createRoot(directContainer)
    act(() => {
      root.render(createElement(SessionStageRail, input({
        execution: 'executing',
        approvals: { state: 'read', pending: [{ requestId: 'a1', toolName: 'erp.query', callId: null, reason: null, withdrawable: true }], code: null },
      })))
    })
    mounted.push(() => { act(() => root.unmount()); directContainer.remove() })

    const rail = directContainer.querySelector('.session-stages')
    expect(rail).not.toBeNull()
    expect(rail?.getAttribute('aria-label')).toBe('任务进度')
    const items = [...(rail?.querySelectorAll('li') ?? [])]
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('创建'),
      expect.stringContaining('证据'),
      expect.stringContaining('澄清'),
      expect.stringContaining('运行'),
      expect.stringContaining('产物'),
      expect.stringContaining('回执'),
    ])
    const clarify = items[2]!
    expect(clarify.getAttribute('data-stage-state')).toBe('waiting')
    expect(clarify.getAttribute('aria-current')).toBe('step')
    expect(clarify.textContent).toContain('批准 1')
    expect(items[3]!.getAttribute('data-stage-state')).toBe('active')
  })

  it('keeps aria-current off on SessionStageRail when every stage is settled', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const directContainer = document.createElement('div')
    document.body.append(directContainer)
    const root = createRoot(directContainer)
    act(() => {
      root.render(createElement(SessionStageRail, input({
        execution: 'idle',
        lastTurnEnd: 'completed',
        approvals: { state: 'read', pending: [], receipts: [
          { requestId: 'a1', state: 'accepted', submittedAt: '2026-11-20T00:00:00Z', code: null, verifyOnly: false, via: 'user' },
        ], code: null },
        toolResults: { state: 'read', results: [
          { resultId: 'r1', tool: 'fs', title: '读取', at: '2026-11-20T00:00:00Z', turn: 1, state: 'read', fields: [] },
        ] },
        artifacts: { state: 'read', cards: [{ artifactId: 'x' } as never], preview: { state: 'closed' } as never },
        acceptance: { state: 'read', decisions: [{ decisionId: 'd1' } as never], locks: [] },
      })))
    })
    mounted.push(() => { act(() => root.unmount()); directContainer.remove() })

    const items = [...(directContainer.querySelectorAll('.session-stages li') ?? [])]
    expect(items.every((item) => item.getAttribute('aria-current') === null)).toBe(true)
    expect(items.map((item) => item.getAttribute('data-stage-state'))).toEqual(['done', 'done', 'done', 'done', 'done', 'done'])
  })
})
