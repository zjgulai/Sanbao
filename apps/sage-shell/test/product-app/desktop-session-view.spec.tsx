/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopSessionView, TerminalSection, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'
import { ToolResultsSection } from '../../src/product/app/desktop/session/session-control-sections.js'
import type { DesktopTerminal } from '../../src/product/app/desktop/session/session.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { renderSageThemeTokenCss } from '../../src/product/theme-tokens.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function renderSession(overrides: Partial<DesktopSessionViewProps> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  const props = {
    title: '校核事项',
    execution: 'executing' as const,
    lastTurnEnd: null,
    paused: false,
    streamBroken: false,
    messages: [
      { role: 'user' as const, text: '保留实际问题' },
      { role: 'assistant' as const, text: '<script>不执行这段内容</script>\n实际回复第一行' },
    ],
    ...overrides,
  }
  act(() => { root.render(createElement(DesktopSessionView, props)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

/** B2 (ADR-0491 D8): the rail starts closed; tests that inspect it open it through the
 *  same toggle the user presses. */
async function openRail(node: ParentNode): Promise<void> {
  const toggle = node.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')
  expect(toggle).not.toBeNull()
  await act(async () => { toggle!.click() })
  expect(node.querySelector('.artifact-rail')).not.toBeNull()
}

describe('desktop session reads source projections instead of prototype observations', () => {
  it('renders the actual title and messages as inert content', () => {
    const title = '<img src=x onerror="alert(1)">校核事项'
    const node = renderSession({ title })
    expect(node.querySelector('.session-header strong')?.textContent).toBe(title)
    expect(node.querySelector('.user-message')?.textContent).toBe('保留实际问题')
    expect(node.querySelector('.reply-body')?.textContent).toBe('<script>不执行这段内容</script>\n实际回复第一行')
    expect(node.querySelector('script, img, iframe')).toBeNull()
    expect(node.querySelector('.assistant-heading')?.textContent).toContain('Sage')
    expect(node.textContent).not.toMatch(/Qoder|纸飞机|UI 原型规划|1 次模型迭代|已完成思考|12s/)
  })

  it('distinguishes paused, interrupted and ended runs without inventing completion', () => {
    const paused = renderSession({ paused: true, execution: 'idle' })
    expect(paused.textContent).toContain('已暂停')
    const broken = renderSession({ streamBroken: true })
    expect(broken.textContent).toContain('连接中断')
    const ended = renderSession({ execution: 'idle', lastTurnEnd: 'completed' })
    expect(ended.textContent).toContain('本轮已结束')
    expect(ended.textContent).not.toContain('事项已完成')
  })

  it.each([
    { paused: true, streamBroken: true, execution: 'executing', lastTurnEnd: 'completed', label: '已暂停' },
    { paused: false, streamBroken: true, execution: 'executing', lastTurnEnd: 'completed', label: '连接中断' },
    { paused: false, streamBroken: false, execution: 'executing', lastTurnEnd: 'completed', label: '正在执行' },
    { paused: false, streamBroken: false, execution: 'idle', lastTurnEnd: 'completed', label: '本轮已结束' },
    { paused: false, streamBroken: false, execution: 'idle', lastTurnEnd: null, label: '待命' },
  ] as const)('prioritizes the current state as $label', ({ label, ...props }) => {
    const node = renderSession(props)
    expect(node.querySelector('[role="status"]')?.textContent).toBe(label)
  })

  it('shows a failed model turn in the session header even when process details are absent', () => {
    const node = renderSession({ execution: 'idle', lastTurnEnd: 'error', turnProcess: undefined })
    const status = node.querySelector('.session-state')
    expect(status?.getAttribute('data-session-state')).toBe('error')
    expect(status?.textContent).toBe('回合失败')
    expect(node.textContent).not.toContain('事项已完成')
  })

  it.each(['failed', 'cancelled', ''])('does not label turn end %j as success', lastTurnEnd => {
    const node = renderSession({ execution: 'idle', lastTurnEnd })
    expect(node.querySelector('[role="status"]')?.textContent).toBe('本轮已结束')
    expect(node.textContent).not.toMatch(/成功|已完成/)
  })

  it('keeps user text literal and renders assistant markdown (ADR-0299)', () => {
    const texts = ['  第一行\n\n\t缩进 **原文**  ', '## 标题\n\n**重点** 回复正文', '后续问题']
    const node = renderSession({ messages: [
      { role: 'user', text: texts[0]! },
      { role: 'assistant', text: texts[1]! },
      { role: 'user', text: texts[2]! },
    ] })
    const style = document.createElement('style')
    style.textContent = SAGE_DESKTOP_CSS
    document.head.append(style)
    mounted.push(() => style.remove())
    // The user side stays literal text; the assistant reply is rendered markdown.
    const userBodies = [...node.querySelectorAll('.user-message > span')]
    expect(userBodies.map(body => body.textContent)).toEqual([texts[0], texts[2]])
    for (const body of userBodies) {
      expect(body.childElementCount).toBe(0)
      expect(getComputedStyle(body).whiteSpace).toBe('pre-wrap')
      expect(getComputedStyle(body).overflowWrap).toBe('anywhere')
    }
    const reply = node.querySelector('.reply-body')!
    expect(reply.querySelector('h2')?.textContent).toBe('标题')
    expect(reply.querySelector('strong')?.textContent).toBe('重点')
    expect(reply.textContent).toContain('回复正文')
  })

  it('never renders raw HTML from assistant text', () => {
    const node = renderSession({ messages: [{ role: 'assistant', text: '<script>alert(1)</script>\n\n正文一段' }] })
    expect(node.querySelector('script')).toBeNull()
    expect(node.textContent).toContain('正文一段')
  })

  it('toggles the artifact rail from the side-panel entry (P14.sidepanel.entry)', async () => {
    const node = renderSession()
    // B2 (ADR-0491 D8): the rail is a detail surface — closed by default at every width,
    // with an attention dot only while closed and real 成果/资料 facts exist.
    expect(node.querySelector('.artifact-rail')).toBeNull()
    const toggle = node.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')!
    expect(toggle).not.toBeNull()
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(toggle.getAttribute('data-attention')).toBeNull()
    await act(async () => { toggle.click() })
    const rail = node.querySelector('.artifact-rail')
    expect(rail).not.toBeNull()
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    // Figma frames 05/13 name the fixed context tabs 进度/成果/资料; 参与者 joins only with a
    // real participant projection and an opened preview joins as its own tab (cap 6). The
    // Sage-owned panels (编排/档案/侧聊/终端) are session tools, not context tabs — they render
    // as collapsible sections inside 进度.
    expect([...node.querySelectorAll('[role="tablist"][aria-label="会话侧栏视图"] [role="tab"]')].map((tab) => tab.textContent)).toEqual(['进度', '成果', '资料'])
    expect([...node.querySelectorAll('.rail-thread [data-tech-detail="true"] .rail-thread-tool > summary')].map((el) => el.textContent)).toEqual(['档案', '协作流程'])
    expect(node.querySelector('section[aria-label="环境信息"], section[aria-label="来源"]')).toBeNull()
    // No `artifacts` prop means the state slot was never read. The rail used to fabricate an
    // empty `read` here and say 尚无观察到产出物, which claims "there are none" from "we did not
    // look". Absence of a read and an empty read are different facts and must read differently.
    expect(rail?.textContent).toContain('产物尚未读取')
    expect(rail?.textContent).not.toContain('尚无观察到产出物')
    await act(async () => { toggle.click() })
    expect(node.querySelector('.artifact-rail')).toBeNull()
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { toggle.click() })
    expect(node.querySelector('.artifact-rail')).not.toBeNull()
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
  })

  it('hints the closed rail only on facts a read returned (B2 attention dot)', async () => {
    const withCards = renderSession({ execution: 'idle', artifacts: { state: 'read', cards: [{ artifactId: 'a-1', name: '清单.html', kind: 'html', bytes: 10, state: 'ready', source: 'changes-observed', observedAt: '2026-11-16T00:00:00Z', version: 'v1' }], preview: { state: 'closed' } } })
    const dotToggle = withCards.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')!
    expect(dotToggle.getAttribute('data-attention')).toBe('true')
    expect(dotToggle.querySelector('.rail-attention-dot')).not.toBeNull()
    // Once open the hint is gone — the rail itself shows the facts.
    await openRail(withCards)
    expect(withCards.querySelector('button[aria-label="侧面板"]')?.getAttribute('data-attention')).toBeNull()
    // An unread slot and a confirmed-empty read earn no dot.
    const unread = renderSession({ execution: 'idle' })
    expect(unread.querySelector('button[aria-label="侧面板"]')?.getAttribute('data-attention')).toBeNull()
    const empty = renderSession({ execution: 'idle', artifacts: { state: 'read', cards: [], preview: { state: 'closed' } } })
    expect(empty.querySelector('button[aria-label="侧面板"]')?.getAttribute('data-attention')).toBeNull()
  })

  it('opens the rail by itself when an artifact preview starts (B2)', () => {
    const node = renderSession({
      execution: 'idle',
      artifacts: { state: 'read', cards: [], preview: { state: 'ready', artifactId: 'a-1', name: '清单.html', kind: 'html', version: 'v1', expanded: false, window: false } },
    })
    // The preview tab lives inside the rail — a closed rail would hide what was just asked for.
    expect(node.querySelector('.artifact-rail')).not.toBeNull()
    expect(node.querySelector('[data-artifact-preview="ready"]')).not.toBeNull()
  })

  it('says 尚无观察到产出物 only when the slot was read and held no cards', async () => {
    const node = renderSession({ artifacts: { state: 'read', cards: [], preview: { state: 'closed' } } })
    await openRail(node)
    const rail = node.querySelector('.artifact-rail')
    expect(rail?.textContent).toContain('尚无观察到产出物')
    expect(rail?.textContent).not.toContain('产物尚未读取')
  })

  it('keeps an unavailable artifact slot distinguishable from an empty one', async () => {
    const node = renderSession({ artifacts: { state: 'unavailable', cards: [], preview: { state: 'closed' } } })
    await openRail(node)
    const rail = node.querySelector('.artifact-rail')
    expect(rail?.textContent).toContain('产出物读取不可用')
    expect(rail?.textContent).not.toContain('尚无观察到产出物')
  })

  it('renders clarification waits for a display-only consumer without dead controls (WP-3c)', () => {
    const node = renderSession({
      clarifications: {
        state: 'read',
        code: null,
        pending: [{
          requestId: 'clar:1',
          questions: [{
            questionId: 'q1',
            question: '这次优先验证哪一部分？',
            header: null,
            detail: null,
            options: [{ label: '小型示例', description: null }],
            multiSelect: false,
            intentKind: null,
            approveLabel: null,
          }],
          run: null,
          raisedAt: '2026-10-16T00:00:00Z',
        }],
        deferred: [],
        receipts: [],
      },
    })
    const section = node.querySelector('.sage-action-dock[data-dock-kind="clarification"]')
    expect(section).not.toBeNull()
    expect(section?.textContent).toContain('这次优先验证哪一部分？')
    expect(section?.querySelector('button, textarea')).toBeNull()
  })

  it('labels a blocked turn end as 被阻断结束 (ADR-0313 S06)', () => {
    const node = renderSession({
      execution: 'idle', lastTurnEnd: 'blocked',
      turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
    })
    expect(node.querySelector('.session-turn-status')?.textContent).toContain('被阻断结束')
  })

  it('renders approval waits for a display-only consumer without dead controls (ADR-0313 review)', () => {
    const node = renderSession({
      approvals: { state: 'read', code: null, pending: [{ requestId: 'approval:1', toolName: 'run_shell', reason: null, withdrawable: true }] },
    })
    const section = node.querySelector('.sage-action-dock.sage-approval-card')
    expect(section).not.toBeNull()
    expect(section?.getAttribute('data-approval-tool')).toBe('run_shell')
    expect(section?.textContent).toContain('执行步骤')
    expect(section?.querySelector('button')).toBeNull()
  })

  it('names an unreadable approvals slot instead of implying nothing is waiting (ADR-0437 D2)', () => {
    // Before this, every non-read state returned null: a FAILED read rendered exactly like an
    // empty one, so the surface silently promised there was nothing to decide.
    const node = renderSession({
      approvals: { state: 'unavailable', code: 'approvals-read-failed', pending: [] },
    })
    const section = node.querySelector('.approvals-section')
    expect(section).not.toBeNull()
    expect(section?.getAttribute('data-approvals-state')).toBe('unavailable')
    expect(section?.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('approvals-read-failed') // B3: the code rides data-reason
    expect(section?.textContent).toContain('不据此断言没有待批准的操作')
  })

  it('names an unreadable clarifications slot instead of implying nothing is pending (ADR-0437 D2)', () => {
    const node = renderSession({
      clarifications: { state: 'unavailable', code: 'clarifications-read-failed', pending: [], deferred: [], receipts: [] },
    })
    const section = node.querySelector('.clarifications-section')
    expect(section).not.toBeNull()
    expect(section?.getAttribute('data-clarifications-state')).toBe('unavailable')
    expect(section?.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('clarifications-read-failed') // B3: the code rides data-reason
  })

  it('names an unreadable model-queue slot instead of implying no retry is running (ADR-0437 D2)', () => {
    const node = renderSession({
      modelQueue: { state: 'unavailable', verdict: 'idle', retries: [], verifyOnly: false, reason: 'session-bindings-unreadable' },
    })
    const section = node.querySelector('.model-queue-card')
    expect(section).not.toBeNull()
    expect(section?.getAttribute('data-queue-verdict')).toBe('unavailable')
    expect(section?.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('session-bindings-unreadable') // B3: the code rides data-reason
  })

  it('preserves the 3px solid --sage-warning left border on .sage-action-dock.sage-approval-card across light and dark themes (Contract §8.1)', () => {
    const style = document.createElement('style')
    style.textContent = `${renderSageThemeTokenCss()}\n${SAGE_DESKTOP_CSS}`
    document.head.append(style)
    mounted.push(() => {
      style.remove()
      document.documentElement.removeAttribute('data-sage-theme-effective')
    })
    const node = renderSession({
      approvals: { state: 'read', code: null, pending: [{ requestId: 'approval:1', toolName: 'run_shell', reason: '读取配置', withdrawable: true }] },
    })
    const section = node.querySelector('.sage-action-dock.sage-approval-card') as HTMLElement | null
    expect(section).not.toBeNull()
    for (const theme of ['light', 'dark'] as const) {
      document.documentElement.setAttribute('data-sage-theme-effective', theme)
      const cs = getComputedStyle(section!)
      expect(cs.borderLeftWidth).toBe('3px')
      expect(cs.borderLeftStyle).toBe('solid')
      const probe = document.createElement('div')
      probe.style.borderLeftColor = 'var(--sage-warning)'
      node.append(probe)
      const expectedColor = getComputedStyle(probe).borderLeftColor
      probe.remove()
      expect(cs.borderLeftColor).toBe(expectedColor)
      expect(getComputedStyle(document.documentElement).getPropertyValue('--sage-warning').trim()).toBe(theme === 'dark' ? '#e0a458' : '#8d520e')
    }
  })

  it('shows terminal rows inside folded tech detail without inventing controls for a display-only consumer (ADR-0314)', async () => {
    const node = renderSession({
      execution: 'idle',
      terminal: { state: 'read', reason: null, terminals: [{ terminalId: 't-1', name: null, type: 'shell', status: { kind: 'running' } }] },
    })
    await openRail(node)
    const techSummary = node.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!
    await act(async () => { techSummary.click() })
    const terminal = node.querySelector('[aria-label="集成终端"]')
    expect(terminal?.textContent).toContain('t-1 · shell')
    expect(terminal?.textContent).toContain('运行中')
    // No onTerminalRead handler: the row renders, but there is no dead open control.
    expect(terminal?.querySelector('button')).toBeNull()
  })

  it('renders unified TurnStatus per turn in the stream and flat turn trajectory in the 进度 rail (CUX-08 / CUX-09)', async () => {
    const node = renderSession({
      execution: 'idle',
      turns: [
        {
          runSeq: 1, turn: 1, startedAt: 100, endedAt: 1100, endKind: 'completed', endError: null, partsTruncated: false,
          parts: [
            { kind: 'user', requestId: 'req-1', text: '先查一下', files: [], seq: 0 },
            { kind: 'tool', callId: 'c-1', name: 'bash', file: null, turn: 1, step: 1, state: 'done', startedAt: 200, endedAt: 300, added: null, removed: null, hunks: [], resultType: null, resultText: null, seq: 1 },
            { kind: 'text', turn: 1, step: 1, text: '第一步完成', interrupted: false, seq: 2 },
          ],
        },
        {
          runSeq: 2, turn: 2, startedAt: 2000, endedAt: 4000, endKind: 'completed', endError: null, partsTruncated: false,
          parts: [
            { kind: 'user', requestId: 'req-2', text: '再搜一下', files: [], seq: 3 },
            { kind: 'tool', callId: 'c-2', name: 'web_search', file: null, turn: 2, step: 1, state: 'done', startedAt: 2100, endedAt: 2500, added: null, removed: null, hunks: [], resultType: null, resultText: null, seq: 4 },
            { kind: 'text', turn: 2, step: 1, text: '第二步完成', interrupted: false, seq: 5 },
          ],
        },
      ],
    })
    const statuses = node.querySelectorAll('.message-scroll .session-turn-status')
    expect(statuses).toHaveLength(2)
    expect(statuses[0]?.querySelector('details.session-turn-steps')?.hasAttribute('open')).toBe(false)
    await openRail(node)
    expect(node.querySelector('[data-rail-turn-summary="true"]')?.textContent).toContain('已完成')
    const trajectory = node.querySelector('.rail-thread .sage-turn-trajectory')
    expect(trajectory).not.toBeNull()
    expect(trajectory?.querySelectorAll('li.matter-row')).toHaveLength(2)
    expect(trajectory?.textContent).toContain('第 1 轮')
    expect(trajectory?.textContent).toContain('第 2 轮')
  })

  it('keeps flat turnProcess unified in .session-turn-status and switches between complete and running (CUX-08)', () => {
    const settled = renderSession({
      execution: 'idle',
      lastTurnEnd: 'completed',
      turnProcess: { turn: 2, durationMs: 61_000, endedAt: null, iterations: 3, retries: 0, fileWrites: [{ name: 'web_search', file: null, state: 'done', durationMs: 500, added: null, removed: null, hunks: [] }] },
    })
    const statusNode = settled.querySelector('.message-scroll .session-turn-status[data-status="complete"]')
    expect(statusNode).not.toBeNull()
    expect(statusNode?.textContent).toContain('1 分 1 秒')
    expect(statusNode?.textContent).toContain('3 步')

    const live = renderSession({
      execution: 'executing',
      lastTurnEnd: null,
      turnProcess: { turn: 2, durationMs: null, endedAt: null, iterations: 3, retries: 0, fileWrites: [{ name: 'edit', file: 'demo.html', state: 'running', durationMs: null, added: null, removed: null, hunks: [] }] },
    })
    const liveStatus = live.querySelector('.message-scroll .session-turn-status[data-status="running"]')
    expect(liveStatus).not.toBeNull()
    expect(liveStatus?.getAttribute('data-executing')).toBe('true')
    expect(live.querySelector('.assistant-message.sage-chat-answer')?.textContent).toContain('Sage')
  })

  it('keeps side chats drawer, the integrated terminal and the archive in the right rail, not the conversation column (ADR-0458 / F-024 / CUX-09)', async () => {
    const node = renderSession({
      execution: 'idle',
      sideChats: { state: 'read', code: null, items: [{
        sideChatId: 'side:1', sessionId: 'session:one', atSeq: 3, createdAt: '2026-10-11T00:00:00Z',
        execution: 'idle', lastTurnEnd: null,
      }] },
      terminal: { state: 'read', reason: null, terminals: [{ terminalId: 't-1', name: null, type: 'shell', status: { kind: 'running' } }] },
    })
    await openRail(node)
    const conversation = node.querySelector('.conversation')
    const rail = node.querySelector('.artifact-rail')
    expect(conversation).not.toBeNull()
    expect(rail).not.toBeNull()
    const techSummary = rail!.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!
    await act(async () => { techSummary.click() })
    await act(async () => { rail!.querySelector<HTMLButtonElement>('button[aria-label="打开侧聊抽屉"]')?.click() })
    for (const label of ['侧聊', '集成终端', '会话档案']) {
      expect(conversation?.querySelector(`[aria-label="${label}"]`)).toBeNull()
      expect(rail?.querySelector(`[aria-label="${label}"]`)).not.toBeNull()
    }
    const tabs = [...(rail?.querySelectorAll('[role="tab"]') ?? [])].map((tab) => tab.textContent)
    expect(tabs).toEqual(['进度', '成果', '资料'])
    expect([...rail!.querySelectorAll('.rail-thread [data-tech-detail="true"] .rail-thread-tool > summary')].map((el) => el.textContent)).toEqual(['终端', '档案', '协作流程'])
    const tail = conversation?.querySelector('.conversation-tail')
    expect(tail?.lastElementChild?.hasAttribute('data-transcript-end')).toBe(true)
    const bare = renderSession({ execution: 'idle' })
    await openRail(bare)
    const bareTabs = [...(bare.querySelectorAll('.artifact-rail [role="tab"]') ?? [])].map((tab) => tab.textContent)
    expect(bareTabs).toEqual(['进度', '成果', '资料'])
    expect([...bare.querySelectorAll('.rail-thread [data-tech-detail="true"] .rail-thread-tool > summary')].map((el) => el.textContent)).toEqual(['档案', '协作流程'])
  })

  it('renders the 资料 tab with honest attachment states and the 编排 entry (ADR-0459)', async () => {
    const opened: string[] = []
    const node = renderSession({
      execution: 'idle',
      attachments: { state: 'read', items: [
        { itemId: 'a-1', name: '规格书.pdf', bytes: 2048, stage: 'sent', sentBytes: null, code: null },
        { itemId: 'a-2', name: '截图.png', bytes: 512, stage: 'failed', sentBytes: null, code: 'too-large' },
      ] },
      onOpenOrchestration: () => { opened.push('orchestration') },
    })
    await openRail(node)
    const rail = node.querySelector('.artifact-rail')!
    // Figma 05/13: counted tabs read 「资料 2」— match the label prefix, not the bare name.
    const tab = (label: string) => [...rail.querySelectorAll<HTMLElement>('[role="tab"]')]
      .find((t) => t.textContent === label || (t.textContent ?? '').startsWith(`${label} `))!
    await act(async () => { tab('资料').click() })
    const materials = rail.querySelector('section[aria-label="资料"]')
    expect(materials?.textContent).toContain('规格书.pdf')
    expect(materials?.textContent).toContain('2 KB')
    expect(materials?.textContent).toContain('已发送')
    expect(materials?.textContent).toContain('截图.png')
    expect(materials?.textContent).toContain('失败：填写内容不符合格式要求，请检查后再试')
    // Unread / unavailable / confirmed-empty stay three different facts — and the count
    // appears only for a real read (「资料 0」 is a fact; bare 「资料」 means never read).
    const findTab = (root: ParentNode, label: string) => [...root.querySelectorAll<HTMLElement>('.artifact-rail [role="tab"]')]
      .find((t) => t.textContent === label || (t.textContent ?? '').startsWith(`${label} `))!
    const unread = renderSession({ execution: 'idle' })
    await openRail(unread)
    const unreadTab = findTab(unread, '资料')
    await act(async () => { unreadTab.click() })
    expect(unread.querySelector('section[aria-label="资料"]')?.textContent).toContain('附件列表尚未读取')
    const refused = renderSession({ execution: 'idle', attachments: { state: 'unavailable', items: [] } })
    await openRail(refused)
    const refusedTab = findTab(refused, '资料')
    await act(async () => { refusedTab.click() })
    expect(refused.querySelector('section[aria-label="资料"]')?.textContent).toContain('附件列表不可用')
    const empty = renderSession({ execution: 'idle', attachments: { state: 'read', items: [] } })
    await openRail(empty)
    const emptyTab = findTab(empty, '资料')
    expect(emptyTab.textContent).toBe('资料 0')
    await act(async () => { emptyTab.click() })
    expect(empty.querySelector('section[aria-label="资料"]')?.textContent).toContain('本会话暂无附件')
    // 编排 is a collapsible section inside 进度 — an entry card to the full-page view, never
    // an in-rail orchestration claim.
    await act(async () => { tab('进度').click() })
    const openTool = async (root: ParentNode, label: string) => {
      const techSummary = root.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')
      const techDetails = techSummary?.parentElement as HTMLDetailsElement | null
      if (techSummary && techDetails && !techDetails.open) await act(async () => { techSummary.click() })
      const summary = [...root.querySelectorAll<HTMLElement>('.rail-thread [data-tech-detail="true"] .rail-thread-tool > summary')].find((el) => el.textContent === label)!
      await act(async () => { summary.click() })
      return root.querySelector('section[aria-label="协作流程"]')
    }
    const orchestration = await openTool(rail, '协作流程')
    expect(orchestration?.textContent).toContain('在独立页面查看和编辑多专家协作步骤')
    const open = [...(orchestration?.querySelectorAll('button') ?? [])].find((b) => b.textContent === '打开协作流程')!
    await act(async () => { open.click() })
    expect(opened).toEqual(['orchestration'])
    // Without the callback the card still names the destination but offers no dead control.
    const headless = renderSession({ execution: 'idle' })
    await openRail(headless)
    await act(async () => { findTab(headless, '进度').click() })
    const headlessSection = await openTool(headless, '协作流程')
    expect(headlessSection?.querySelector('button')).toBeNull()
  })

  it('collapses raw tool text output behind a disclosure and keeps short text inline (F-019)', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    container.className = 'sage-desktop'
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(ToolResultsSection, {
        toolResults: { state: 'read', results: [
          { resultId: 'r-long', tool: 'bash', title: 'bash', at: '', turn: null, state: 'read',
            fields: [{ kind: 'text', text: 'total 0\ndrwxr-xr-x@ 2 pray  staff  64 Nov  9 23:59 .\ndrwxr-xr-x@ 3 pray  staff  96 Nov  9 23:59 ..\n---\n' }] },
          { resultId: 'r-short', tool: 'bash', title: 'bash', at: '', turn: null, state: 'read',
            fields: [{ kind: 'text', text: 'OK' }] },
        ] },
      }))
    })
    mounted.push(() => { act(() => root.unmount()); container.remove() })
    const raws = container.querySelectorAll('details.tool-result-raw')
    expect(raws).toHaveLength(1)
    expect(raws[0]?.querySelector('summary')?.textContent).toBe('原始输出 · 5 行')
    expect(raws[0]?.querySelector('pre.tool-result-text')?.textContent).toContain('drwxr-xr-x')
    const pres = container.querySelectorAll('pre.tool-result-text')
    expect(pres).toHaveLength(2)
    expect(pres[1]?.textContent).toBe('OK')
    expect(pres[1]?.closest('details.tool-result-raw')).toBeNull()
  })

  it('keeps the service-scheduled retry delay exact (500ms is 0.5s, never rounded) (ADR-0313 review)', () => {
    const node = renderSession({
      modelQueue: { state: 'read', verdict: 'retrying', verifyOnly: false, reason: null,
        retries: [{ retryId: 'retry:1', provider: 'provider:local', failureCode: 'rate-limited', attempt: 2, maxAttempts: 3, delayMs: 500, started: false }] },
    })
    expect(node.querySelector('.model-queue-card')?.textContent).toContain('服务计划 0.5s 后重试')
    const half = renderSession({
      modelQueue: { state: 'read', verdict: 'retrying', verifyOnly: false, reason: null,
        retries: [{ retryId: 'retry:2', provider: 'provider:local', failureCode: 'rate-limited', attempt: 2, maxAttempts: null, delayMs: 1500, started: false }] },
    })
    expect(half.querySelector('.model-queue-card')?.textContent).toContain('服务计划 1.5s 后重试')
  })

  it('does not synthesize an answer or an outgoing prompt for an empty transcript', async () => {
    const node = renderSession({ messages: [], execution: 'idle' })
    await openRail(node)
    expect(node.querySelector('.assistant-message')).toBeNull()
    expect(node.querySelector('.user-message')).toBeNull()
    expect(node.textContent).toContain('你好，告诉我这次要处理什么任务')
    expect(node.querySelector('textarea, input')).toBeNull()
    const techSummary = node.querySelector<HTMLElement>('.rail-thread details.sage-tech-detail > summary')!
    await act(async () => { techSummary.click() })
    const otherButtons = [...node.querySelectorAll('button')]
      .filter((button) => button.getAttribute('aria-label') !== '侧面板')
      .map((button) => button.getAttribute('aria-label'))
    expect(otherButtons).toEqual(['读取历史运行'])
    expect(node.textContent).toContain('尚未读取')
  })
})

describe('P1-T22 TerminalSection keeps a stable hook order across terminal-state changes', () => {
  const noSession: DesktopTerminal = { state: 'no-session', reason: null, terminals: [] }
  const read: DesktopTerminal = { state: 'read', reason: null, terminals: [] }

  function renderTerminal(first: DesktopTerminal, second: DesktopTerminal): void {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    mounted.push(() => { act(() => root.unmount()); container.remove() })
    act(() => { root.render(createElement(TerminalSection, { terminal: first })) })
    act(() => { root.render(createElement(TerminalSection, { terminal: second })) })
    expect(container.querySelector('[aria-label="集成终端"]')).not.toBeNull()
  }

  it('renders no-session → read on the same instance without throwing', () => {
    renderTerminal(noSession, read)
  })

  it('renders read → no-session on the same instance without throwing', () => {
    renderTerminal(read, noSession)
  })
})

describe('A2-5 标为重要 message flags', () => {
  const flagFetch = () => {
    const calls: Array<{ url: string, body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      calls.push({ url, body: init?.body === undefined ? null : JSON.parse(init.body) })
      return Response.json({ state: 'flagged', flags: ['u:req-1', 'a:2'] })
    }))
    return calls
  }

  it('renders the user-row toggle only when the flag projection read and a messageRef exist', async () => {
    const calls = flagFetch()
    const node = renderSession({
      execution: 'idle', lastTurnEnd: 'completed',
      messageEditableRefs: ['req-1', null],
      messageFlags: [],
    })
    const toggle = node.querySelector('button[data-message-flag="off"]')
    expect(toggle?.textContent).toBe('标为重要')
    expect(node.querySelector('.message-flag-badge')).toBeNull()
    await act(async () => { (toggle as HTMLButtonElement).click() })
    expect(calls).toEqual([{ url: '/.sage/session/message-flags', body: { action: 'flag', kind: 'user-message', ref: 'req-1' } }])
  })

  it('shows the important badge from the projection and hides controls when the store is unread', () => {
    const flagged = renderSession({
      execution: 'idle', lastTurnEnd: 'completed',
      messageEditableRefs: ['req-1', null],
      messageFlags: ['u:req-1'],
    })
    expect(flagged.querySelector('.message-flag-badge')?.textContent).toBe('重要')
    expect(flagged.querySelector('button[data-message-flag="on"]')?.textContent).toBe('取消重要')

    const unread = renderSession({ execution: 'idle', lastTurnEnd: 'completed', messageEditableRefs: ['req-1', null] })
    expect(unread.querySelector('button[data-message-flag]')).toBeNull()
    expect(unread.querySelector('.message-flag-badge')).toBeNull()
  })

  it('offers 标为重要 in the reply overflow menu keyed by the producing turn', async () => {
    const calls = flagFetch()
    const node = renderSession({
      execution: 'idle', lastTurnEnd: 'completed',
      turnProcess: { turn: 2, durationMs: 1000, endedAt: null, iterations: 3, retries: null, fileWrites: [] },
      messageFlags: [],
    })
    const more = node.querySelector('button[aria-label="更多回复操作"]') as HTMLButtonElement
    await act(async () => { more.click() })
    const item = Array.from(node.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === '标为重要') as HTMLButtonElement
    expect(item).toBeDefined()
    await act(async () => { item.click() })
    expect(calls).toEqual([{ url: '/.sage/session/message-flags', body: { action: 'flag', kind: 'assistant-reply', ref: '2' } }])
  })

  it('badges a flagged assistant reply and toggles to 取消标为重要', async () => {
    flagFetch()
    const node = renderSession({
      execution: 'idle', lastTurnEnd: 'completed',
      turnProcess: { turn: 2, durationMs: 1000, endedAt: null, iterations: 3, retries: null, fileWrites: [] },
      messageFlags: ['a:2'],
    })
    expect(node.querySelector('.assistant-heading .message-flag-badge')?.textContent).toBe('重要')
    const more = node.querySelector('button[aria-label="更多回复操作"]') as HTMLButtonElement
    await act(async () => { more.click() })
    const item = Array.from(node.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === '取消标为重要') as HTMLButtonElement
    expect(item).toBeDefined()
  })
})

describe('T7: live reasoning block and user-message version switching', () => {
  it('renders streamed reasoning as a collapsed 思考过程 block, apart from the answer text', async () => {
    const node = renderSession({
      streaming: '正文回答',
      streamingReasoning: [{ index: 0, text: '先分析目标\n再逐步推理' }],
    })
    const live = node.querySelector('.streaming-message')
    const toggle = live?.querySelector<HTMLButtonElement>('.reasoning-toggle')
    expect(toggle).not.toBeNull()
    expect(toggle!.getAttribute('aria-expanded')).toBe('false')
    expect(toggle!.textContent).toContain('思考过程')
    expect(toggle!.textContent).toContain('先分析目标')
    expect(live!.querySelector('.reasoning-body')).toBeNull()
    await act(async () => { toggle!.click() })
    expect(live!.querySelector('.reasoning-body')?.textContent).toBe('先分析目标\n再逐步推理')
    expect(toggle!.getAttribute('aria-expanded')).toBe('true')
    expect(live!.querySelector('.reply-body')?.textContent).toContain('正文回答')
  })

  it('renders reasoning alone while no answer text has arrived, one disclosure per model block', () => {
    const node = renderSession({
      streaming: '',
      streamingReasoning: [{ index: 0, text: '第一段思考' }, { index: 1, text: '第二段思考' }],
    })
    const live = node.querySelector('.streaming-message')
    expect(live).not.toBeNull()
    expect(live!.querySelectorAll('.reasoning-block')).toHaveLength(2)
    expect(live!.querySelector('.reply-body')).toBeNull()
  })

  it('switches between the durable text and stored edit versions, bounded at both ends', async () => {
    const node = renderSession({
      execution: 'idle', lastTurnEnd: 'completed',
      messageEditableRefs: ['req-1', null],
      sessionEdits: [{
        editId: 'edit-1', messageRef: 'req-1', originalText: '保留实际问题', activeVersion: 2,
        versions: [
          { version: 1, text: '第一版编辑', savedAt: '2026-11-14T00:00:00Z', requestId: 'req-v1', submission: 'unsent', submittedAt: null, code: null },
          { version: 2, text: '第二版编辑', savedAt: '2026-11-14T00:01:00Z', requestId: 'req-v2', submission: 'accepted', submittedAt: '2026-11-14T00:01:00Z', code: null },
        ],
      }],
    })
    expect(node.querySelector('.user-message')?.textContent).toContain('保留实际问题')
    expect(node.querySelector('.user-message-version-nav')?.textContent).toContain('原文 1/3')
    const prev = node.querySelector<HTMLButtonElement>('button[aria-label^="上一个版本"]')!
    const next = node.querySelector<HTMLButtonElement>('button[aria-label^="下一个版本"]')!
    expect(prev.disabled).toBe(true)
    expect(next.disabled).toBe(false)

    await act(async () => { next.click() })
    expect(node.querySelector('.user-message')?.textContent).toContain('第一版编辑')
    expect(node.querySelector('.user-message-version-nav')?.textContent).toContain('v1 2/3')
    await act(async () => { next.click() })
    expect(node.querySelector('.user-message')?.textContent).toContain('第二版编辑')
    expect(node.querySelector('.user-message-version-nav')?.textContent).toContain('v2 3/3')
    expect(next.disabled).toBe(true)
    await act(async () => { prev.click() })
    expect(node.querySelector('.user-message')?.textContent).toContain('第一版编辑')
    // The resend still addresses the ledger's active version — view position never switches it.
    expect(node.querySelector('button[data-edit-id="edit-1"]')?.getAttribute('aria-label')).toBe('重发编辑版本 v2')
  })

  it('strips injected [@preset:...] and EffectiveContext headers from user bubbles and offers one-click retry on turn failure (S2)', async () => {
    const retried: string[] = []
    const node = renderSession({
      execution: 'idle',
      lastTurnEnd: 'error',
      replyError: { code: 'TRANSPORT', message: 'socket hang up' },
      messages: [
        { role: 'user', text: '[@preset:agt-001] 【EffectiveContext sha256:0123456789ab · sources:expert:agt-001】\n【岗位专家 Preset：首席执行官】\n帮我制定首月推广三步计划' },
      ],
      onRetryTurn: (promptText) => { retried.push(promptText) },
    })
    const userBubble = node.querySelector('.user-message > span')
    expect(userBubble?.textContent).toBe('帮我制定首月推广三步计划')
    const retryBtn = node.querySelector<HTMLButtonElement>('button[aria-label="重新发送失败回合"]')
    expect(retryBtn).not.toBeNull()
    await act(async () => { retryBtn!.click() })
    expect(retried).toHaveLength(1)
  })
})
