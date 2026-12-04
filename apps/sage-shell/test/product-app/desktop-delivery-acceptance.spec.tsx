/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DeliveryAcceptanceCard } from '../../src/product/app/desktop/session/delivery-acceptance-card.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'
import type { DesktopArtifacts } from '../../src/product/app/desktop/client/client.js'

/** R5 (ADR-0438 frame 08): the delivery-acceptance card is the only place an acceptance is written.
 *
 *  Two rules it must keep: a verdict never comes from a turn ending (mounting / streaming does not
 *  call the route), and a saved decision is the route's answer — `unavailable` and `refused`
 *  render their own names instead of a success. */

const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })

function renderElement(node: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function mount(props: { readonly artifacts?: DesktopArtifacts, readonly matterRef?: string }) {
  return renderElement(createElement(DeliveryAcceptanceCard, props))
}

const button = (container: HTMLElement, label: string) => {
  const node = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(node, `control ${label}`).not.toBeNull()
  return node!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const type = async (input: HTMLTextAreaElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

const cards = (count: number): DesktopArtifacts => ({
  state: 'read',
  cards: Array.from({ length: count }, (_, index) => ({
    artifactId: `artifact:${String(index)}`,
    name: `产物-${String(index)}.md`,
    kind: 'file',
    bytes: 1024,
    state: 'ready' as const,
  })),
  preview: { state: 'closed' },
})

const decision = (outcome: 'accepted' | 'returned', reason: string) => ({
  decisionId: `acceptance-${outcome}`,
  matterRef: 'matter:one',
  outcome,
  reason,
  artifactVersion: 'artifact:0',
  decidedAt: '2026-11-08T00:00:00Z',
})
const lock = { matterRef: 'matter:one', artifactVersion: 'artifact:0', lockedAt: '2026-11-08T00:00:00Z' }

const requestBody = (fetcher: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetcher.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('/.sage/acceptance/decide')
  return JSON.parse(String(init.body)) as Record<string, unknown>
}

describe('delivery acceptance card (frame 08)', () => {
  it('renders nothing when there is no observed candidate or the read is unavailable', () => {
    const empty = mount({ artifacts: cards(0), matterRef: 'matter:one' })
    expect(empty.querySelector('[aria-label="交付验收"]')).toBeNull()
    const unreadable = mount({ artifacts: { state: 'unavailable', cards: [], preview: { state: 'closed' } }, matterRef: 'matter:one' })
    expect(unreadable.querySelector('[aria-label="交付验收"]')).toBeNull()
  })

  it('offers 验收通过 and 退回修改 per candidate without writing anything on mount', () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(2), matterRef: 'matter:one' })
    const section = container.querySelector('[aria-label="交付验收"]')!
    expect(section.textContent).toContain('2 份成果')
    expect(section.querySelectorAll('[aria-label="待验收成果"] li')).toHaveLength(2)
    expect(section.querySelectorAll('button')).toHaveLength(4)
    // A rendered transcript is not an acceptance: only an explicit click may call the route.
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('requires a written reason before a return can be submitted', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'saved', decision: decision('returned', '缺少证据'), lock: null }))
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(1), matterRef: 'matter:one' })
    await click(button(container, '退回修改 产物-0.md'))
    const reason = container.querySelector('textarea')!
    expect(reason.getAttribute('aria-label')).toBe('退回原因 产物-0.md')
    expect(container.textContent).toContain('退回必须填写原因')
    const confirm = button(container, '确认退回 产物-0.md')
    expect(confirm.disabled).toBe(true)
    await type(reason, '缺少证据')
    expect(confirm.disabled).toBe(false)
    await click(confirm)
    expect(requestBody(fetcher)).toEqual({
      matterRef: 'matter:one', outcome: 'returned', reason: '缺少证据', artifactVersion: 'artifact:0',
    })
    expect(container.textContent).toContain('已退回修改，原因已记录')
  })

  it('locks the named version after 验收通过 and disables further verdicts', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'saved', decision: decision('accepted', ''), lock }))
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(2), matterRef: 'matter:one' })
    await click(button(container, '验收通过 产物-0.md'))
    expect(requestBody(fetcher)).toEqual({
      matterRef: 'matter:one', outcome: 'accepted', reason: '', artifactVersion: 'artifact:0', lock: true,
    })
    expect(container.textContent).toContain('已验收，版本已锁定')
    expect(button(container, '验收通过 产物-1.md').disabled).toBe(true)
    expect(button(container, '退回修改 产物-1.md').disabled).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('shows the named refusal instead of a success when the ledger refuses', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'refused', code: 'acceptance-locked' }))
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(1), matterRef: 'matter:one' })
    await click(button(container, '验收通过 产物-0.md'))
    expect(container.textContent).toContain('该事项的版本已锁定，不能再做验收决定。')
    expect(container.textContent).not.toContain('已验收')
  })

  it('shows the named unavailable instead of a success when the route is not ready', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'unavailable', reason: 'acceptance-store-unavailable' }))
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(1), matterRef: 'matter:one' })
    await click(button(container, '验收通过 产物-0.md'))
    expect(container.textContent).toContain('验收服务暂时不可用，未写入任何决定。')
    expect(container.textContent).not.toContain('已验收')
  })

  it('mounts after the last assistant message instead of the 待处理 strip', () => {
    const container = renderElement(createElement(DesktopSessionView, {
      title: '交付回合',
      execution: 'idle' as const,
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      messages: [
        { role: 'user' as const, text: '做一份清单' },
        { role: 'assistant' as const, text: '已完成。' },
      ],
      artifacts: cards(1),
      matterRef: 'matter:one',
    }))
    expect(container.querySelector('.session-pending [aria-label="交付验收"]')).toBeNull()
    const assistant = [...container.querySelectorAll('.assistant-message')].at(-1)!
    const card = container.querySelector('.message-scroll [aria-label="交付验收"]')!
    expect(card).not.toBeNull()
    expect(assistant.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0)
  })

  it('disables both actions and writes nothing when the session is not bound to a matter', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const container = mount({ artifacts: cards(1) })
    expect(container.textContent).toContain('先选定或创建一个任务，才能做验收决定')
    expect(button(container, '验收通过 产物-0.md').disabled).toBe(true)
    expect(button(container, '退回修改 产物-0.md').disabled).toBe(true)
    await click(button(container, '验收通过 产物-0.md'))
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('reflects the persisted acceptance lock from state.acceptance across remounts and notifies onDecided (S3)', async () => {
    const decided = vi.fn()
    const lockedCard = renderElement(createElement(DeliveryAcceptanceCard, {
      artifacts: cards(1),
      matterRef: 'matter:one',
      acceptance: {
        state: 'read',
        decisions: [decision('accepted', '')],
        locks: [lock],
      },
      onDecided: decided,
    }))
    expect(lockedCard.textContent).toContain('已验收，版本已锁定（版本 artifact:0）。')
    expect(button(lockedCard, '验收通过 产物-0.md').disabled).toBe(true)
    expect(button(lockedCard, '退回修改 产物-0.md').disabled).toBe(true)

    const fetcher = vi.fn(async () => Response.json({ state: 'saved', decision: decision('accepted', ''), lock }))
    vi.stubGlobal('fetch', fetcher)
    const freshCard = renderElement(createElement(DeliveryAcceptanceCard, {
      artifacts: cards(1),
      matterRef: 'matter:one',
      onDecided: decided,
    }))
    await click(button(freshCard, '验收通过 产物-0.md'))
    expect(decided).toHaveBeenCalledTimes(1)
  })
})
