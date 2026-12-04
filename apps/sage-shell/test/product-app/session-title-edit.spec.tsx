/** @vitest-environment jsdom */
/** X-C14 (ADR-0546 B3): the header title editor — click opens, Enter saves, Esc cancels,
 *  grammar lives client-side too (1–60), ok only flows from `renamed`, and without a port
 *  the title renders as a plain (non-editable) header, never a dead control. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SessionTitleEdit, commitSessionTitle } from '../../src/product/app/desktop/session/session-title-edit.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const NATIVE_INPUT_SETTER = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

function render(props: Parameters<typeof SessionTitleEdit>[0]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(SessionTitleEdit, props)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('SessionTitleEdit', () => {
  it('renders a plain title without a port — no dead control', () => {
    const node = render({ title: '旧标题' })
    expect(node.querySelector('button')).toBeNull()
    expect(node.textContent).toContain('旧标题')
  })

  it('click opens the editor; Enter commits and ok flows only from renamed', async () => {
    const onCommit = vi.fn(async (title: string) => {
      await Promise.resolve()
      return { ok: true, code: null }
    })
    const onNote = vi.fn()
    const node = render({ title: '旧标题', matterRef: 'matter:1', onCommit, onNote })
    const open = node.querySelector<HTMLButtonElement>('button[aria-label="编辑会话标题：旧标题"]')
    expect(open).not.toBeNull()
    await act(async () => { open!.click() })
    const input = node.querySelector<HTMLInputElement>('input[aria-label="会话标题"]')
    expect(input).not.toBeNull()
    await act(async () => {
      NATIVE_INPUT_SETTER.call(input!, '新标题')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onCommit).toHaveBeenCalledWith('新标题')
    expect(onNote).toHaveBeenCalledWith(expect.stringContaining('已保存'))
  })

  it('Escape cancels without committing', async () => {
    const onCommit = vi.fn(async () => ({ ok: true, code: null }))
    const node = render({ title: '旧标题', matterRef: 'matter:1', onCommit })
    await act(async () => { node.querySelector<HTMLButtonElement>('button[aria-label="编辑会话标题：旧标题"]')!.click() })
    const input = node.querySelector<HTMLInputElement>('input[aria-label="会话标题"]')
    await act(async () => {
      NATIVE_INPUT_SETTER.call(input!, '别的')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onCommit).not.toHaveBeenCalled()
    expect(node.textContent).toContain('旧标题')
  })

  it('grammar: empty and over-60 refuse client-side without posting', async () => {
    const onCommit = vi.fn(async () => ({ ok: true, code: null }))
    const onNote = vi.fn()
    const node = render({ title: '旧标题', matterRef: 'matter:1', onCommit, onNote })
    for (const bad of ['   ', 'a'.repeat(61)]) {
      await act(async () => { node.querySelector<HTMLButtonElement>('button[aria-label="编辑会话标题：旧标题"]')!.click() })
      const input = node.querySelector<HTMLInputElement>('input[aria-label="会话标题"]')
      await act(async () => {
        NATIVE_INPUT_SETTER.call(input!, bad)
        input!.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => {
        input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      expect(onCommit).not.toHaveBeenCalled()
      expect(onNote).toHaveBeenCalled()
      // Leave editing state for the next round.
      await act(async () => {
        const cancel = node.querySelector<HTMLButtonElement>('button[aria-label="取消编辑标题"]')
        cancel?.click()
      })
    }
  })

  it('a refused commit keeps the note and does not claim success', async () => {
    const onCommit = vi.fn(async () => ({ ok: false, code: 'session/title-invalid' }))
    const onNote = vi.fn()
    const node = render({ title: '旧标题', matterRef: 'matter:1', onCommit, onNote })
    await act(async () => { node.querySelector<HTMLButtonElement>('button[aria-label="编辑会话标题：旧标题"]')!.click() })
    const input = node.querySelector<HTMLInputElement>('input[aria-label="会话标题"]')
    await act(async () => {
      NATIVE_INPUT_SETTER.call(input!, '新标题')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onNote).toHaveBeenCalledWith(expect.stringContaining('没有受理'))
    expect(onNote).not.toHaveBeenCalledWith(expect.stringContaining('已保存'))
  })
})

describe('commitSessionTitle wrapper', () => {
  it('ok only on state renamed; refusal codes pass through named', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'renamed', code: null }))
    vi.stubGlobal('fetch', fetcher)
    expect(await commitSessionTitle('matter:1', '标题')).toEqual({ ok: true, code: null })
    const refused = vi.fn(async () => Response.json({ state: 'refused', code: 'session/title-invalid' }))
    vi.stubGlobal('fetch', refused)
    expect(await commitSessionTitle('matter:1', '标题')).toEqual({ ok: false, code: 'session/title-invalid' })
    const badShape = vi.fn(async () => Response.json({ nope: true }))
    vi.stubGlobal('fetch', badShape)
    // A malformed body is still a refusal; the service said nothing, so the code stays null —
    // the wrapper never invents a code (P-07's twin at the read boundary).
    expect(await commitSessionTitle('matter:1', '标题')).toEqual({ ok: false, code: null })
  })
})
