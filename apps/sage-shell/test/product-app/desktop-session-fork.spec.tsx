/** @vitest-environment jsdom */
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionForkMenuItem } from '../../src/product/app/desktop/session/session-fork-menu-item.js'

/** R7 (ADR-0442): 「从这条消息新建任务」 carries the fork source on the draft creation itself.
 *
 *  Two rules: the source is the real session id plus the turn index (a matter ref must never stand
 *  in for it — the custody layer writes that value into the new matter's scope text), and a
 *  refusal names its cause instead of reporting a success. */

const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })

function render(props: {
  readonly sessionId?: string | null
  readonly turn?: number
  readonly notes?: string[]
  readonly closed?: { count: number }
}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const notes = props.notes ?? []
  const closed = props.closed ?? { count: 0 }
  act(() => {
    root.render(createElement(SessionForkMenuItem, {
      // `in` keeps an explicit `undefined` distinguishable from an omitted prop.
      sessionId: 'sessionId' in props ? props.sessionId : 'session:one',
      turn: props.turn ?? 3,
      text: '要分叉的回复正文',
      onNote: (note: string) => { notes.push(note) },
      onClose: () => { closed.count += 1 },
    }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return { container, notes, closed }
}

const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const item = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('button[aria-label="从这条消息新建任务"]')!

describe('R7: the fork entry posts the real session id and turn', () => {
  it('renders one menu item and closes the menu before posting', async () => {
    const { container, closed } = render({ sessionId: 'session:one' })
    expect(item(container)).not.toBeNull()
    await click(item(container))
    expect(closed.count).toBe(1)
  })

  it('carries forkSource{sessionId,turn} on /.sage/draft/create and names the origin', async () => {
    const fetchMock = vi.fn(async () => Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-42' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const { container, notes } = render({ sessionId: 'session:abc', turn: 7 })
    await click(item(container))

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/.sage/draft/create')
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(body.forkSource).toEqual({ sessionId: 'session:abc', turn: 7 })
    expect(body.rawInput).toBe('要分叉的回复正文')
    expect(notes.at(-1)).toContain('draft-42')
    expect(notes.at(-1)).toContain('session:abc')
    expect(notes.at(-1)).toContain('第 7 轮')
  })

  it('refuses without a session id rather than substituting the matter ref', async () => {
    const fetchMock = vi.fn(async () => Response.json({ state: 'unlocked', drafts: [] }))
    vi.stubGlobal('fetch', fetchMock)
    for (const sessionId of [null, undefined, '']) {
      const { container, notes } = render({ sessionId })
      await click(item(container))
      expect(fetchMock).toHaveBeenCalledTimes(0)
      expect(notes.at(-1)).toContain('会话标识')
    }
  })

  it('names the refusal code instead of reporting success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'draft-custody-unavailable' }, { status: 503 })))
    const { container, notes } = render({ sessionId: 'session:one' })
    await click(item(container))
    expect(notes.at(-1)).not.toContain('draft-custody-unavailable')
    expect(recentRefusals().some((item) => item.code === 'draft-custody-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(notes.at(-1)).not.toContain('已新建')
  })
})
