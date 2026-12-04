/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopMatterListItem } from '../../src/product/app/desktop/client/client.js'
import { HomeAttentionCard } from '../../src/product/app/desktop/matter/home-attention-card.js'
import { InboxChannelsDrawer } from '../../src/product/app/desktop/inbox/inbox-channels-drawer.js'

const cleanups: Array<() => void> = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function makeItem(overrides: Partial<DesktopMatterListItem>): DesktopMatterListItem {
  return {
    itemId: 'item-1',
    matterRef: 'matter-1',
    title: '默认事项',
    workspaceRef: 'ws-1',
    workspaceTitle: 'Amazon US',
    partition: 'in-progress',
    triggers: [],
    acceptanceCandidateCount: 0,
    lifecycle: 'active',
    updatedAt: '2026-12-01T10:00:00.000Z',
    pinned: false,
    unread: false,
    ...overrides,
  }
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('SUI-03 HomeAttentionCard & InboxChannelsDrawer', () => {
  it('hides HomeAttentionCard completely when both lists are empty', async () => {
    const root = await mount(createElement(HomeAttentionCard, {
      needsAction: [],
      inProgress: [],
      onOpenMatter: vi.fn(),
    }))
    expect(root.innerHTML).toBe('')
  })

  it('orders needsAction ahead of inProgress, caps at 4 rows, shows triggers, and navigates via text links', async () => {
    const onOpenMatter = vi.fn()
    const onViewNeedsAction = vi.fn()
    const onViewInProgress = vi.fn()

    const needsAction: DesktopMatterListItem[] = [
      makeItem({
        itemId: 'a-old',
        matterRef: 'm-a-old',
        title: '旧待处理',
        partition: 'action',
        updatedAt: '2026-12-01T08:00:00.000Z',
        triggers: [{ kind: 'pending-inputs', ref: 't1', count: 2 }],
      }),
      makeItem({
        itemId: 'a-new',
        matterRef: 'm-a-new',
        title: '新待处理',
        partition: 'action',
        updatedAt: '2026-12-01T11:00:00.000Z',
        triggers: [{ kind: 'attempt-failed', ref: 't2', count: null }],
      }),
    ]
    const inProgress: DesktopMatterListItem[] = [
      makeItem({ itemId: 'p-1', matterRef: 'm-p-1', title: '进行中甲', updatedAt: '2026-12-01T12:00:00.000Z' }),
      makeItem({ itemId: 'p-2', matterRef: 'm-p-2', title: '进行中乙', updatedAt: '2026-12-01T09:00:00.000Z' }),
      makeItem({ itemId: 'p-3', matterRef: 'm-p-3', title: '超出第五项', updatedAt: '2026-12-01T07:00:00.000Z' }),
    ]

    const root = await mount(createElement(HomeAttentionCard, {
      needsAction,
      inProgress,
      onOpenMatter,
      onViewNeedsAction,
      onViewInProgress,
    }))

    expect(root.querySelector('.home-attention-head')?.textContent).toContain('待关注事项')
    expect(root.querySelector('.home-attention-links .sg-button:not(.text-button)')).toBeNull()

    const titles = Array.from(root.querySelectorAll('.sg-task-row-title')).map((el) => el.textContent)
    expect(titles).toEqual(['新待处理', '旧待处理', '进行中甲', '进行中乙'])
    expect(root.textContent).not.toContain('超出第五项')
    expect(root.textContent).toContain('尝试失败')
    expect(root.textContent).toContain('待继续输入×2')

    const rows = root.querySelectorAll<HTMLButtonElement>('button.sg-task-row-main')
    await act(async () => {
      rows[0]?.click()
      root.querySelector<HTMLButtonElement>('button[aria-label="查看待处理"]')?.click()
      root.querySelector<HTMLButtonElement>('button[aria-label="查看进行中"]')?.click()
    })
    expect(onOpenMatter).toHaveBeenCalledWith('m-a-new')
    expect(onViewNeedsAction).toHaveBeenCalledTimes(1)
    expect(onViewInProgress).toHaveBeenCalledTimes(1)
  })

  it('opens InboxChannelsDrawer with real messages/channels sections, closes on Escape, and restores trigger focus', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/.sage/inbox/messages')) {
        return Response.json({ state: 'read', messages: [], capturedAt: '2026-12-01T00:00:00.000Z' })
      }
      if (url.includes('/.sage/inbox/channels')) {
        return Response.json({ state: 'read', channels: [], capturedAt: '2026-12-01T00:00:00.000Z' })
      }
      return Response.json({ state: 'read', configured: false })
    }))

    function Harness() {
      const [open, setOpen] = useState(false)
      return createElement(
        'div',
        null,
        createElement('button', { type: 'button', 'data-testid': 'open-drawer', onClick: () => setOpen(true) }, '渠道接入'),
        createElement(InboxChannelsDrawer, { open, onClose: () => setOpen(false), matters: [{ matterRef: 'm1', title: '事项一' }] }),
      )
    }

    const root = await mount(createElement(Harness))
    const trigger = root.querySelector<HTMLButtonElement>('[data-testid="open-drawer"]')!
    trigger.focus()

    await act(async () => { trigger.click() })
    await act(async () => { await Promise.resolve() })

    const dialog = root.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('渠道接入与外部消息')
    expect(dialog?.textContent).toContain('收件消息')
    expect(dialog?.textContent).toContain('消息渠道')

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(root.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
