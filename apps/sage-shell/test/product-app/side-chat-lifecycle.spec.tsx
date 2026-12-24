/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'

const cleanups: Array<() => void> = []
const chats = { state: 'read' as const, code: null, items: [{ sideChatId: 'side:1', sessionId: 'child:1', atSeq: 1, createdAt: '2026-12-05', execution: 'idle' as const, lastTurnEnd: null }] }
const base: DesktopSessionViewProps = { title: '事项', execution: 'idle', lastTurnEnd: 'completed', paused: false, streamBroken: false, messages: [{ role: 'assistant', text: '父会话结论' }], matterRef: 'matter:a', sideChats: chats }
const fetcher = vi.fn()
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher); fetcher.mockReset() })
afterEach(() => { cleanups.splice(0).reverse().forEach(fn => fn()); vi.unstubAllGlobals() })
function mount() {
  const container = document.createElement('div'); document.body.append(container)
  const root = createRoot(container)
  const render = (overrides: Partial<DesktopSessionViewProps> = {}) => act(() => root.render(createElement(DesktopSessionView, { ...base, ...overrides })))
  render(); cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return { container, render }
}
const button = (container: HTMLElement, name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
const click = async (container: HTMLElement, name: string) => act(async () => { button(container, name).click() })
async function open(container: HTMLElement) {
  if (!container.querySelector('.artifact-rail')) await click(container, '侧面板')
  await click(container, '打开侧聊抽屉')
}
async function input(container: HTMLElement, text: string) {
  await act(async () => {
    const el = container.querySelector<HTMLInputElement>('input[aria-label="侧聊输入 side:1"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const draft = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[aria-label="侧聊输入 side:1"]')!.value
function pendingResponse() { let resolve!: (response: Response) => void; const promise = new Promise<Response>(r => { resolve = r }); return { promise, resolve } }

describe('GUI-06-A side-chat owner lifecycle', () => {
  it('retains drafts across drawer and rail hiding, isolates matters, and does not request on toggles', async () => {
    const { container, render } = mount(); await open(container); await input(container, 'A草稿')
    await click(container, '关闭侧聊抽屉'); await open(container); expect(draft(container)).toBe('A草稿')
    await click(container, '侧面板'); await open(container); expect(draft(container)).toBe('A草稿')
    render({ matterRef: 'matter:b' }); await open(container); expect(draft(container)).toBe('')
    await input(container, 'B草稿'); render(); await open(container); expect(draft(container)).toBe('A草稿')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['send', 'return'] as const)('keeps %s busy while hidden and clears only the submitted edit version', async action => {
    const reply = pendingResponse(); fetcher.mockReturnValue(reply.promise)
    const { container } = mount(); await open(container); await input(container, '原文')
    await click(container, action === 'send' ? '发送到侧聊 side:1' : '带回主对话 side:1')
    await click(container, '关闭侧聊抽屉'); await open(container)
    expect(button(container, '发送到侧聊 side:1').disabled).toBe(true)
    await input(container, '新编辑'); await input(container, '原文')
    await act(async () => { reply.resolve(Response.json(action === 'send' ? { state: 'accepted', requestId: 'r:a' } : { state: 'accepted', mainRequestId: 'r:a' })); await reply.promise })
    expect(draft(container)).toBe('原文')
    expect(button(container, '发送到侧聊 side:1').disabled).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('writes late receipts only to the originating matter without refreshing or clearing the new one', async () => {
    const reply = pendingResponse(); fetcher.mockReturnValue(reply.promise); const changed = vi.fn()
    const { container, render } = mount(); render({ onSideChatChanged: changed }); await open(container); await input(container, 'A原文')
    await click(container, '发送到侧聊 side:1'); render({ matterRef: 'matter:b', onSideChatChanged: changed }); await open(container); await input(container, 'B草稿')
    await act(async () => { reply.resolve(Response.json({ state: 'accepted', requestId: 'r:a' })); await reply.promise })
    expect(draft(container)).toBe('B草稿'); expect(container.textContent).not.toContain('r:a'); expect(container.querySelector('[data-reason="r:a"]')).toBeNull(); expect(changed).not.toHaveBeenCalled()
    render({ onSideChatChanged: changed }); await open(container); expect(draft(container)).toBe(''); expect(container.textContent).not.toContain('r:a'); expect(container.querySelector('[data-reason="r:a"]')?.textContent).toContain('已发到侧聊 side:1。')
  })

  it.each(['refused', 'unknown'] as const)('retains drafts on %s and keeps viewed results through hiding', async outcome => {
    const { container } = mount(); await open(container)
    fetcher.mockResolvedValueOnce(Response.json({ state: 'read', item: chats.items[0], channel: { execution: 'idle', transcript: [{ role: 'assistant', text: '已读取结论' }] } }))
    await click(container, '单独回看 side:1'); await input(container, '待发送')
    if (outcome === 'unknown') fetcher.mockRejectedValueOnce(new Error('transport unavailable'))
    else fetcher.mockResolvedValueOnce(Response.json({ state: 'refused', code: 'caller-denied' }))
    await click(container, '发送到侧聊 side:1'); await click(container, '侧面板'); await open(container)
    expect(draft(container)).toBe('待发送'); expect(container.textContent).toContain('已读取结论')
    expect(container.textContent).toContain(outcome === 'unknown' ? '别重复发' : '没成功')
  })

  it('does not let a send refresh replace a newer explicit read', async () => {
    const { container, render } = mount()
    const twoChats = { ...chats, items: [...chats.items, { ...chats.items[0]!, sideChatId: 'side:2' }] }
    render({ sideChats: twoChats }); await open(container)
    const read = (id: string, text: string) => Response.json({ state: 'read', item: { ...chats.items[0], sideChatId: id }, channel: { execution: 'idle', transcript: [{ role: 'assistant', text }] } })
    fetcher.mockResolvedValueOnce(read('side:1', '旧结论')); await click(container, '单独回看 side:1')
    const late = pendingResponse(); fetcher.mockResolvedValueOnce(Response.json({ state: 'accepted', requestId: 'r:sent' })).mockReturnValueOnce(late.promise)
    await input(container, '新问题'); await click(container, '发送到侧聊 side:1')
    fetcher.mockResolvedValueOnce(read('side:2', '最新结论')); await click(container, '单独回看 side:2')
    await act(async () => { late.resolve(read('side:1', '迟到结论')); await late.promise })
    expect(container.querySelector('.side-chat-transcript')?.textContent).toContain('最新结论')
    expect(container.querySelector('.side-chat-transcript')?.textContent).not.toContain('迟到结论')
  })

  it('isolates the reply create entry and blocks synchronous duplicate actions', async () => {
    const reply = pendingResponse(); fetcher.mockReturnValue(reply.promise); const changed = vi.fn()
    const { container, render } = mount(); render({ onSideChatChanged: changed })
    await act(async () => { const create = button(container, '从回复新建侧聊'); create.click(); create.click() })
    expect(fetcher).toHaveBeenCalledTimes(1)
    render({ matterRef: 'matter:b', onSideChatChanged: changed })
    await act(async () => { reply.resolve(Response.json({ state: 'created', item: chats.items[0] })); await reply.promise })
    expect(container.querySelector('.sage-side-chat-drawer')).toBeNull(); expect(changed).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('已从当前回复新建侧聊')
    render({ onSideChatChanged: changed }); await open(container)
    expect(container.textContent).toContain('已开侧聊 side:1')
  })

  it('does not refresh or steal focus after the owning view unmounts', async () => {
    const reply = pendingResponse(); fetcher.mockReturnValue(reply.promise); const changed = vi.fn()
    const { container, render } = mount(); render({ onSideChatChanged: changed }); await open(container); await input(container, '发送')
    await click(container, '发送到侧聊 side:1'); cleanups.pop()!()
    const outside = document.createElement('button'); document.body.append(outside); outside.focus()
    await act(async () => { reply.resolve(Response.json({ state: 'accepted', requestId: 'r:late' })); await reply.promise })
    expect(changed).not.toHaveBeenCalled(); expect(document.activeElement).toBe(outside); outside.remove()
  })

  it('does not close on IME Escape and refocuses when the second entry reopens an already open drawer', async () => {
    const { container } = mount(); await open(container)
    const composingEscape = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true })
    await act(async () => { document.activeElement!.dispatchEvent(composingEscape) })
    expect(container.querySelector('.sage-side-chat-drawer')).not.toBeNull()
    expect(composingEscape.defaultPrevented).toBe(false)
    await click(container, '更多回复操作'); button(container, '打开侧聊').focus(); await click(container, '打开侧聊')
    expect(document.activeElement?.closest('.sage-side-chat-drawer')).not.toBeNull()
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(document.activeElement).toBe(button(container, '更多回复操作'))
  })

  it('Esc restores stable menu or rail entry focus without closing the rail, and Tab is not trapped', async () => {
    const { container } = mount()
    await click(container, '更多回复操作'); const stable = button(container, '更多回复操作'); stable.focus()
    await click(container, '打开侧聊'); expect(container.querySelector('.sage-side-chat-drawer')).not.toBeNull()
    expect(document.activeElement?.closest('.sage-side-chat-drawer')).not.toBeNull()
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(container.querySelector('.sage-side-chat-drawer')).toBeNull(); expect(container.querySelector('.artifact-rail')).not.toBeNull(); expect(document.activeElement).toBe(stable)
    const railEntry = button(container, '打开侧聊抽屉'); railEntry.focus(); await click(container, '打开侧聊抽屉')
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.activeElement!.dispatchEvent(tab); expect(tab.defaultPrevented).toBe(false)
    await click(container, '关闭侧聊抽屉'); expect(document.activeElement).toBe(railEntry)
  })
})
