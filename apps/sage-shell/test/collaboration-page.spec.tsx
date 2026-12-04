/** @vitest-environment jsdom */
/** QDR.P07: the collaboration page. Three non-negotiable rules, each with its own negative:
 *  1. a real empty state and the named unavailable must never say the same thing;
 *  2. the undefined slot is a third, distinct state;
 *  3. a refusal keeps the draft and the receipt never becomes the list. */
import { recentRefusals } from '../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  DesktopCollaborationDiscussion,
  DesktopCollaborationIssue,
  DesktopCollaborationProject,
  DesktopCollaborationWorkItem,
  DesktopReadoutCollaboration,
} from '../src/product/app/desktop/client/client.js'
import { CollaborationPage } from '../src/product/app/desktop/knowledge/collaboration-page.js'

const cleanups: Array<() => void> = []

const project = (over: Partial<DesktopCollaborationProject> = {}): DesktopCollaborationProject => ({
  projectId: 'p1',
  title: '发布前页面核对',
  summary: '汇总入口',
  status: 'backlog',
  createdAt: '2026-10-25T08:00:00.000Z',
  updatedAt: '2026-10-25T08:00:00.000Z',
  ...over,
})

const issue = (over: Partial<DesktopCollaborationIssue> = {}): DesktopCollaborationIssue => ({
  issueId: 'i1',
  projectId: 'p1',
  title: '核对入口',
  summary: '',
  status: 'active',
  createdAt: '2026-10-25T08:00:00.000Z',
  updatedAt: '2026-10-25T08:00:00.000Z',
  ...over,
})

const discussion = (over: Partial<DesktopCollaborationDiscussion> = {}): DesktopCollaborationDiscussion => ({
  discussionId: 'd1',
  title: '发布流程需要确认',
  summary: '预览入口',
  status: 'open',
  participantCount: 3,
  messageCount: 2,
  createdAt: '2026-10-25T08:00:00.000Z',
  updatedAt: '2026-10-25T08:00:00.000Z',
  ...over,
})

const workItem = (over: Partial<DesktopCollaborationWorkItem> = {}): DesktopCollaborationWorkItem => ({
  workItemId: 'w1',
  title: '审阅：多窗格侧聊工作面',
  summary: '检查创建、关闭确认与恢复动作的状态连续性。',
  kind: 'needs',
  meta: '今天 · 设计评审',
  createdAt: '2026-10-25T08:00:00.000Z',
  updatedAt: '2026-10-25T08:00:00.000Z',
  ...over,
})

const read = (
  projects: readonly DesktopCollaborationProject[],
  issues: readonly DesktopCollaborationIssue[],
  discussions: readonly DesktopCollaborationDiscussion[] = [],
  workItems: readonly DesktopCollaborationWorkItem[] = [],
): DesktopReadoutCollaboration => ({ state: 'read', projects, issues, discussions, workItems })

async function mount(readout: DesktopReadoutCollaboration | undefined, onChanged?: () => void): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(CollaborationPage, {
      ...(readout === undefined ? {} : { readoutCollaboration: readout }),
      ...(onChanged === undefined ? {} : { onChanged }),
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

/** Re-render through the SAME root so component state survives — the readout is the only changing
 *  input, which is exactly the case "the selected row disappeared from the readout". */
async function rerender(root: ReturnType<typeof createRoot>, readout: DesktopReadoutCollaboration): Promise<void> {
  await act(async () => {
    root.render(createElement(CollaborationPage, { readoutCollaboration: readout }))
  })
}

const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}

const click = async (node: HTMLElement): Promise<void> => { await act(async () => { node.click() }) }
const typeInto = async (input: HTMLInputElement, value: string): Promise<void> => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const byLabel = (container: HTMLElement, label: string): HTMLElement | null =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`)
const text = (container: HTMLElement): string => container.textContent ?? ''

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('CollaborationPage', () => {
  it('renders a real empty state for read with zero rows, never the unavailable wording', async () => {
    const container = await mount(read([], []))
    expect(text(container)).toContain('当前筛选下没有本地项目或工单。')
    expect(text(container)).not.toContain('协作存储不可用')
    // Here a reset IS meaningful: the store is readable and the filter is the reason for no rows.
    expect(container.querySelector('button[aria-label="重置筛选"]')).not.toBeNull()
  })

  it('renders the named unavailable and does NOT claim an empty list', async () => {
    const container = await mount({ state: 'unavailable', reason: 'collaboration-store-unavailable' })
    expect(text(container)).toContain('协作存储不可用：')
    expect(recentRefusals().some((item) => item.code === 'collaboration-store-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    // The negative control: "no store" must never be worded as "no projects".
    expect(text(container)).not.toContain('当前筛选下没有本地项目或工单。')
    // ...and it must not wear the empty-state skin: an alert, not a hollow card.
    const alert = container.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert!.textContent).toContain('协作存储不可用：')
    expect(alert!.textContent).not.toContain('collaboration-store-unavailable')
    // A reset control here would imply the empty result came from a filter — it did not.
    expect(container.querySelector('button[aria-label="重置筛选"]')).toBeNull()
  })

  it('renders the undefined slot as not-yet-read, distinct from both above', async () => {
    const container = await mount(undefined)
    expect(text(container)).toContain('协作数据尚未读取。')
    expect(text(container)).not.toContain('协作存储不可用')
    expect(text(container)).not.toContain('当前筛选下没有本地项目或工单。')
    expect(container.querySelector('.collaboration-pending')).not.toBeNull()
    expect(container.querySelector('button[aria-label="重置筛选"]')).toBeNull()
  })

  it('lists real projects and issues with per-project issue counts', async () => {
    const container = await mount(read([project()], [issue(), issue({ issueId: 'i2' })]))
    expect(text(container)).toContain('发布前页面核对')
    expect(text(container)).toContain('核对入口')
    expect(text(container)).toContain('2 个本地工单')
    expect(text(container)).toContain('本地项目 1 条 · 本地工单 2 条')
  })

  it('filters by status and by query, and says so honestly when nothing matches', async () => {
    const container = await mount(read([project({ status: 'done' })], [issue({ status: 'active' })]))
    await click(control(container, '进行中'))
    expect(text(container)).not.toContain('发布前页面核对')
    expect(text(container)).toContain('核对入口')

    const search = byLabel(container, '搜索项目或工单') as HTMLInputElement
    await typeInto(search, '不存在的词')
    expect(text(container)).toContain('当前筛选下没有本地项目或工单。')
  })

  it('opens a project detail with its own issues and a back path', async () => {
    const container = await mount(read([project()], [issue()]))
    await click(byLabel(container, '项目列表')!.querySelector('button')!)
    const detail = byLabel(container, '项目详情')
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('汇总入口')
    expect(detail!.textContent).toContain('本地工单 1 条')
    await click(control(container, '返回列表'))
    expect(byLabel(container, '项目列表')).not.toBeNull()
  })

  it('says the selected row is gone instead of rendering an empty detail', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(CollaborationPage, { readoutCollaboration: read([project()], []) })) })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })

    await click(byLabel(container, '项目列表')!.querySelector('button')!)
    expect(byLabel(container, '项目详情')).not.toBeNull()

    await rerender(root, read([], []))
    expect(text(container)).toContain('选中的条目已不在当前协作数据中。')
  })

  it('does not submit an empty title, and re-reads only after a committed write', async () => {
    const onChanged = vi.fn()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ state: 'saved', entity: 'project', id: 'project-x', status: 'backlog', savedAt: '2026-10-25T09:00:00.000Z' }),
    } as Response)

    const container = await mount(read([], []), onChanged)
    await click(control(container, '新建项目'))
    expect(control(container, '提交').disabled).toBe(true)
    // Q3-28: the disabled primary action names its blocker in `title` and inline.
    expect(control(container, '提交').title).toBe('填写标题后可提交。')
    expect(byLabel(container, '新建表单')?.querySelector('[role="note"]')?.textContent).toContain('填写标题')
    expect(fetchSpy).not.toHaveBeenCalled()

    await typeInto(byLabel(container, '标题') as HTMLInputElement, '新项目')
    expect(control(container, '提交').title).toBe('')
    expect(byLabel(container, '新建表单')?.querySelector('[role="note"]')).toBeNull()
    await click(control(container, '提交'))
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('keeps the draft and names the refusal code when the write is rejected', async () => {
    const onChanged = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      json: async () => ({ code: 'invalid-transition', stage: 'intent', retryable: false }),
    } as Response)

    const container = await mount(read([], []), onChanged)
    await click(control(container, '新建项目'))
    await typeInto(byLabel(container, '标题') as HTMLInputElement, '新项目')
    await click(control(container, '提交'))

    expect(text(container)).toContain('提交被拒绝：')
    expect(recentRefusals().some((item) => item.code === 'invalid-transition')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    // A refusal must not erase what the user typed.
    expect((byLabel(container, '标题') as HTMLInputElement).value).toBe('新项目')
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('CollaborationPage — discussion section (QDR.P08)', () => {
  it('switches to the discussion section and shows the same three-state honesty', async () => {
    const container = await mount(read([], [], []))
    await click(byLabel(container, '讨论')!)
    expect(text(container)).toContain('当前筛选下没有本地讨论。')
    expect(text(container)).not.toContain('协作存储不可用')
  })

  it('renders the named unavailable in the discussion section too', async () => {
    const container = await mount({ state: 'unavailable', reason: 'collaboration-store-unavailable' })
    await click(byLabel(container, '讨论')!)
    expect(text(container)).toContain('协作存储不可用：')
    expect(recentRefusals().some((item) => item.code === 'collaboration-store-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(text(container)).not.toContain('当前筛选下没有本地讨论。')
  })

  it('lists discussions with participants and message counts', async () => {
    const container = await mount(read([], [], [discussion()]))
    await click(byLabel(container, '讨论')!)
    expect(text(container)).toContain('发布流程需要确认')
    expect(text(container)).toContain('3 位本地参与者 · 2 条消息')
    expect(text(container)).toContain('本地讨论 1 条')
  })

  it('filters discussions by the three-state vocabulary, not the work states', async () => {
    const container = await mount(read([], [], [discussion({ discussionId: 'd1', status: 'open' }), discussion({ discussionId: 'd2', title: '范围边界补充', status: 'waiting' })]))
    await click(byLabel(container, '讨论')!)
    await click(byLabel(container, '讨论 等待')!)
    expect(text(container)).not.toContain('发布流程需要确认')
    expect(text(container)).toContain('范围边界补充')
  })

  it('opens a discussion detail with its participant line', async () => {
    const container = await mount(read([], [], [discussion()]))
    await click(byLabel(container, '讨论')!)
    await click(byLabel(container, '讨论列表')!.querySelector('button')!)
    const detail = byLabel(container, '讨论详情')
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('3 位本地参与者 · 2 条消息')
    expect(detail!.textContent).toContain('状态：开放')
  })

  it('renders the my-work section with its own emptiness sentence, not the project one', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    // Three families, three sentences: a work-item empty must not borrow the project wording.
    expect(text(container)).toContain('当前筛选下没有本地工作项。')
    expect(text(container)).not.toContain('当前筛选下没有本地项目或工单。')
    expect(text(container)).not.toContain('当前筛选下没有本地讨论。')
  })

  it('offers the three my-work kind filters and no status vocabulary', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    for (const label of ['我的工作 全部', '我的工作 待处理', '我的工作 澄清', '我的工作 动态']) {
      expect(byLabel(container, label), label).not.toBeNull()
    }
    // The load-bearing negative: work states belong to project/issue and must not appear here.
    for (const label of ['进行中', '待排期', '待审阅', '已完成']) {
      expect(byLabel(container, label), label).toBeNull()
    }
  })

  it('lists a real work item with its kind label and context line', async () => {
    const container = await mount(read([], [], [], [workItem()]))
    await click(byLabel(container, '我的工作')!)
    const list = byLabel(container, '工作项列表')
    expect(list).not.toBeNull()
    expect(list!.textContent).toContain('审阅：多窗格侧聊工作面')
    expect(list!.textContent).toContain('待处理')
    expect(list!.textContent).toContain('今天 · 设计评审')
  })

  it('filters work items by kind, and each kind gives a different result set', async () => {
    const rows = [
      workItem({ workItemId: 'w1', title: '审阅：侧聊', kind: 'needs' }),
      workItem({ workItemId: 'w2', title: '澄清：视觉参考', kind: 'clarification' }),
      workItem({ workItemId: 'w3', title: '动态：目录回归', kind: 'updates' }),
    ]
    const container = await mount(read([], [], [], rows))
    await click(byLabel(container, '我的工作')!)
    const listText = (): string => byLabel(container, '工作项列表')?.textContent ?? ''

    expect(listText()).toContain('审阅：侧聊')
    await click(byLabel(container, '我的工作 澄清')!)
    expect(listText()).toContain('澄清：视觉参考')
    expect(listText()).not.toContain('审阅：侧聊')
    // 'updates' is not a synonym for 'needs': switching must change the set, not just the chip.
    await click(byLabel(container, '我的工作 动态')!)
    expect(listText()).toContain('动态：目录回归')
    expect(listText()).not.toContain('澄清：视觉参考')
  })

  it('searches the work-item context line, which is where the source keeps its meta', async () => {
    const container = await mount(read([], [], [], [
      workItem({ workItemId: 'w1', title: '审阅：侧聊', meta: '今天 · 设计评审' }),
      workItem({ workItemId: 'w2', title: '澄清：视觉参考', meta: '本周 · 取证边界' }),
    ]))
    await click(byLabel(container, '我的工作')!)
    await typeInto(byLabel(container, '搜索我的工作') as HTMLInputElement, '取证边界')
    const listText = byLabel(container, '工作项列表')?.textContent ?? ''
    expect(listText).toContain('澄清：视觉参考')
    expect(listText).not.toContain('审阅：侧聊')
  })

  it('opens a work-item detail that says plainly there is no disposition entry', async () => {
    const container = await mount(read([], [], [], [workItem()]))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '工作项列表')!.querySelector('button')!)
    const detail = byLabel(container, '工作项详情')
    expect(detail).not.toBeNull()
    expect(detail!.textContent).toContain('种类：待处理')
    // The honest statement, not a button that presses and does nothing.
    expect(detail!.textContent).toContain('没有处置入口')
  })

  it('creates a work item through the real write path and re-reads instead of trusting the receipt', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ state: 'saved', entity: 'work-item', id: 'work-item-x', workItemKind: 'clarification', savedAt: '2026-10-25T08:00:00.000Z' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    const container = await mount(read([], []), onChanged)
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '新建工作项')!)
    await typeInto(byLabel(container, '标题') as HTMLInputElement, '澄清：本地范围')

    // The kind is a real choice, not a fixed default baked into the request.
    const select = byLabel(container, '种类') as HTMLSelectElement
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'clarification')
    await act(async () => { select.dispatchEvent(new Event('change', { bubbles: true })) })

    await click(byLabel(container, '提交')!)

    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const sent = JSON.parse(String(call[1].body)) as Record<string, unknown>
    expect(sent.kind).toBe('work-item-create')
    expect(sent.workItemKind).toBe('clarification')
    expect(sent.title).toBe('澄清：本地范围')
    // No status: a work item has none, and sending one would invent a transition.
    expect('status' in sent).toBe(false)
    // The list is re-read; the receipt is not painted as a row.
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('keeps the draft and shows the refusal code when the write is rejected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ state: 'rejected', code: 'duplicate-id', message: 'exists' }),
      { status: 409, headers: { 'content-type': 'application/json' } },
    )))
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '新建工作项')!)
    await typeInto(byLabel(container, '标题') as HTMLInputElement, '澄清：本地范围')
    await click(byLabel(container, '提交')!)
    // Still in the draft, with the user's text intact and the reason named.
    expect(byLabel(container, '新建表单')).not.toBeNull()
    expect(text(container)).toContain('提交被拒绝：')
    expect(recentRefusals().some((item) => item.code === 'duplicate-id')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect((byLabel(container, '标题') as HTMLInputElement).value).toBe('澄清：本地范围')
  })

  it('sends the context line when one is typed, so the row is not a permanent dash', async () => {
    // Live run caught this: without a meta input every work item rendered '—' in the context
    // slot, and the search dimension that reads meta could never match anything.
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ state: 'saved', entity: 'work-item', id: 'work-item-y', workItemKind: 'needs', savedAt: '2026-10-25T08:00:00.000Z' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '新建工作项')!)
    await typeInto(byLabel(container, '标题') as HTMLInputElement, '审阅：侧聊')
    await typeInto(byLabel(container, '上下文') as HTMLInputElement, '今天 · 设计评审')
    await click(byLabel(container, '提交')!)

    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const sent = JSON.parse(String(call[1].body)) as Record<string, unknown>
    expect(sent.meta).toBe('今天 · 设计评审')
  })

  it('omits meta entirely when the context line is left empty', async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ state: 'saved', entity: 'work-item', id: 'work-item-z', workItemKind: 'needs', savedAt: '2026-10-25T08:00:00.000Z' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '新建工作项')!)
    await typeInto(byLabel(container, '标题') as HTMLInputElement, '审阅：侧聊')
    await click(byLabel(container, '提交')!)

    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const sent = JSON.parse(String(call[1].body)) as Record<string, unknown>
    // Absent, not an empty string: the parser rejects a meta key carrying nothing meaningful.
    expect('meta' in sent).toBe(false)
  })

  it('labels the context field, so a filled value is not an anonymous box', async () => {
    // Live screenshot caught this: with only a placeholder, a filled 上下文 became a nameless box.
    const container = await mount(read([], []))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '新建工作项')!)
    const field = byLabel(container, '上下文') as HTMLInputElement
    expect(field).not.toBeNull()
    const label = field.closest('label')
    expect(label, 'context field must sit inside a visible label').not.toBeNull()
    expect(label!.textContent).toContain('上下文')
  })

  it('words the my-work count as a total, so an empty filtered view is not a contradiction', async () => {
    // Live screenshot: empty card said 「没有本地工作项」 while the line below said 「1 条」.
    const container = await mount(read([], [], [], [workItem({ kind: 'needs' })]))
    await click(byLabel(container, '我的工作')!)
    await click(byLabel(container, '我的工作 动态')!)
    expect(text(container)).toContain('当前筛选下没有本地工作项。')
    // The number that is still on screen must announce itself as a total, not a filtered count.
    expect(text(container)).toContain('本地工作项共 1 条')
  })

  it('renders the execution-records tab unread at first, never claiming there are none', async () => {
    // QDR.O12: an unasked question must not look answered.
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    expect(text(container)).toContain('尚未读取执行记录')
    // The negative: it must not claim emptiness before any read happened.
    expect(text(container)).not.toContain('这个会话还没有执行过的运行')
  })

  it('reads a real run list on demand and names each run by what it did', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      state: 'read',
      runs: [{ runSeq: 4, turn: 1, provider: 'deepseek-official', model: 'deepseek-flash', endSeq: 18, endReason: 'completed', messages: 4 }],
      hasMore: false,
      nextBeforeSeq: null,
    }), { status: 200, headers: { 'content-type': 'application/json' } })))
    await click(byLabel(container, '读取执行记录')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    const list = byLabel(container, '执行记录列表')
    expect(list).not.toBeNull()
    expect(list!.textContent).toContain('第 4 次运行')
    expect(list!.textContent).toContain('deepseek-official/deepseek-flash')
    expect(list!.textContent).toContain('已完成')
  })

  it('says "no session" for a matter that never sent, not "empty history"', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'no-session' }),
      { status: 200, headers: { 'content-type': 'application/json' } })))
    await click(byLabel(container, '读取执行记录')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(text(container)).toContain('还没有建立会话')
    // The load-bearing negative: "no session" is not "no runs".
    expect(text(container)).not.toContain('这个会话还没有执行过的运行')
  })

  it('does not turn a transport failure into an empty history', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    await click(byLabel(container, '读取执行记录')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(text(container)).toContain('读取未完成')
    expect(text(container)).not.toContain('这个会话还没有执行过的运行')
  })

  it('has no search box in the records section, because runs are keyed by sequence', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    expect(byLabel(container, '搜索我的工作')).toBeNull()
    expect(byLabel(container, '搜索讨论')).toBeNull()
  })

  it('hides the filter row in the records section, because runs have no filter', async () => {
    // Live screenshot caught this: 全部/待处理/澄清/动态 stayed visible on the records tab,
    // where none of them changes anything.
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    expect(byLabel(container, '我的工作 全部')).toBeNull()
    expect(byLabel(container, '全部')).toBeNull()
    // ...while the object sections keep their own filters.
    await click(byLabel(container, '我的工作')!)
    expect(byLabel(container, '我的工作 全部')).not.toBeNull()
  })

  it('offers no reset control in the records section, because nothing can be reset', async () => {
    const container = await mount(read([], []))
    await click(byLabel(container, '执行记录')!)
    // A reset button here would imply a filter the section does not have.
    expect(byLabel(container, '重置筛选')).toBeNull()
    await click(byLabel(container, '项目与工单')!)
    expect(byLabel(container, '重置筛选')).not.toBeNull()
  })
})
