/** @vitest-environment jsdom */
/** A12: the tool-audit rows inside the session archive detail — a rejected call shows its
 *  approval outcome and the denial sentence; a malformed wire slot is a named refusal. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { SessionArchiveSection } from '../../src/product/app/desktop/session/session-rail-sections.js'
import { classifyRunDetail, type DesktopRunDetail } from '../../src/product/app/desktop/session/session-family.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

function mount(node: React.ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return { container }
}

const detail: DesktopRunDetail = {
  kind: 'read',
  runSeq: 10,
  provider: 'deepseek-official',
  model: 'deepseek-chat',
  endSeq: 21,
  endReason: 'completed',
  errorCode: null,
  errorMessage: null,
  retries: null,
  outputPreview: null,
  outputTruncated: false,
  userTexts: ['清理临时目录'],
  clarifications: [],
  toolAuditDropped: 0,
  toolAudit: [
    {
      callId: 'call-1', name: 'bash', seq: 11, at: 1000, state: 'failed', resultAt: 1300,
      failureText: 'Error: the user rejected tool "bash"',
      approvalAskedReason: 'sandbox escalation', approvalOutcome: 'rejected', approvalAmbiguous: false,
    },
    {
      callId: 'call-2', name: 'read', seq: 15, at: 1400, state: 'ok', resultAt: 1500,
      failureText: null, approvalAskedReason: null, approvalOutcome: null, approvalAmbiguous: false,
    },
    {
      callId: 'call-3', name: 'write', seq: 20, at: 1800, state: 'pending', resultAt: null,
      failureText: null, approvalAskedReason: null, approvalOutcome: null, approvalAmbiguous: true,
    },
  ],
}

describe('A12: the tool audit in the archive detail', () => {
  it('renders state, approval outcome, ask reason and the denial sentence for each call', async () => {
    const { container } = mount(createElement(SessionArchiveSection, {
      runs: { kind: 'read', runs: [{ runSeq: 10, turn: 2, provider: 'deepseek-official', model: 'deepseek-chat', endSeq: 21, endReason: 'completed', messages: 4 }], hasMore: false, nextBeforeSeq: null },
      selected: [],
      onReadDetail: async () => detail,
    }))
    const open = Array.from(container.querySelectorAll('button')).find((item) => item.getAttribute('aria-label') === '展开详情 运行 @10')
    expect(open).toBeDefined()
    await act(async () => { open!.click() })
    const audit = container.querySelector('[aria-label="工具调用审计"]')
    expect(audit).not.toBeNull()
    const text = audit!.textContent ?? ''
    expect(text).toContain('工具调用审计')
    expect(text).toContain('bash')
    expect(text).toContain('审批：已拒绝')
    expect(text).toContain('询问原因：sandbox escalation')
    expect(text).toContain('Error: the user rejected tool "bash"')
    expect(text).toContain('成功')
    expect(text).toContain('未返回')
    expect(text).toContain('审批归因不唯一')
  })

  it('says a run has no tool calls rather than omitting the section', async () => {
    const { container } = mount(createElement(SessionArchiveSection, {
      runs: { kind: 'read', runs: [{ runSeq: 10, turn: 2, provider: null, model: null, endSeq: 21, endReason: 'completed', messages: 0 }], hasMore: false, nextBeforeSeq: null },
      selected: [],
      onReadDetail: async () => ({ ...detail, toolAudit: [], toolAuditDropped: 3 }),
    }))
    const open = Array.from(container.querySelectorAll('button')).find((item) => item.getAttribute('aria-label') === '展开详情 运行 @10')
    await act(async () => { open!.click() })
    const audit = container.querySelector('[aria-label="工具调用审计"]')!
    expect(audit.textContent).toContain('本轮没有记录工具调用。')
    expect(audit.textContent).toContain('较早 3 条未列出')
  })
})

describe('A12: the detail wire parser', () => {
  it('refuses a detail that carries no toolAudit slot instead of showing an empty audit', () => {
    const wire = {
      state: 'read', runSeq: 10, provider: null, model: null, endSeq: 21, endReason: 'completed',
      outputPreview: null, outputTruncated: false, userTexts: [], clarifications: [],
    }
    expect(classifyRunDetail(wire).kind).toBe('refused')
  })

  it('refuses an audit row with an unknown approval outcome', () => {
    const wire = {
      state: 'read', runSeq: 10, provider: null, model: null, endSeq: 21, endReason: 'completed',
      outputPreview: null, outputTruncated: false, userTexts: [], clarifications: [],
      toolAuditDropped: 0,
      toolAudit: [{ callId: 'c1', name: 'bash', seq: 1, at: null, state: 'ok', resultAt: null, failureText: null, approvalAskedReason: null, approvalOutcome: 'approved', approvalAmbiguous: false }],
    }
    expect(classifyRunDetail(wire).kind).toBe('refused')
  })
})
