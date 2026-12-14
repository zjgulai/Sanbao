/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { STREAM_SETTLING_TIMEOUT_MS } from '../../src/product/app/desktop/session/session-stream-buffer.js'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const BASE: DesktopSessionViewProps = {
  title: '断网保底',
  execution: 'idle',
  lastTurnEnd: 'completed',
  paused: false,
  streamBroken: false,
  messages: [],
  turns: [],
}

function mount(props: Partial<DesktopSessionViewProps> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopSessionView, { ...BASE, ...props })) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('A12 (T-W3-03) — offline read-only banner and unpersisted-stream fallback', () => {
  it('keeps the four-second settling budget as the local fallback trigger', () => {
    expect(STREAM_SETTLING_TIMEOUT_MS).toBe(4_000)
  })

  it('shows the offline read-only banner while the stream is broken', () => {
    const node = mount({ streamBroken: true })
    const banner = node.querySelector('[data-offline-mode="read-only"]')
    expect(banner).not.toBeNull()
    expect(banner!.textContent).toContain('连接中断 · 本地只读')
    expect(banner!.textContent).toContain('未发送草稿与已生成内容均已安全保留')
    expect(mount().querySelector('[data-offline-mode="read-only"]')).toBeNull()
  })

  it('keeps an unpersisted reply visible with an explicit local-only fallback state', () => {
    const node = mount({
      turns: [],
      messages: [],
      settlingStale: { matterRef: 'matter:x', text: '尚未写入会话记录的回复', reasoning: [] },
    })
    const bar = node.querySelector('[data-persist-state="local-only"]')
    expect(bar).not.toBeNull()
    expect(bar!.textContent).toContain('尚未写入会话记录')
    expect(node.textContent).toContain('已保底保留')
    expect(node.textContent).toContain('尚未写入会话记录的回复')
  })
})
