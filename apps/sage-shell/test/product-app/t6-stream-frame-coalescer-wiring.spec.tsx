/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'
import {
  createSessionStreamBuffer,
  type SessionStreamBufferSnapshot,
} from '../../src/product/app/desktop/session/session-stream-buffer.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function makeRead(execution: 'idle' | 'executing' = 'executing'): DesktopRead {
  const payload = desktopSessionPayload()
  return classifyDesktopState({
    ...payload,
    sessionChannel: {
      ...payload.sessionChannel,
      execution,
      lastTurnEnd: null,
      streamBroken: false,
      paused: false,
    },
  })
}

describe('T6-3 stream-frame-coalescer wired into real session stream buffer + view', () => {
  it('stabilizes an in-flight GFM table through the shared coalescer on each buffer frame', () => {
    const updates: SessionStreamBufferSnapshot[] = []
    const queued: Array<() => void> = []
    const buffer = createSessionStreamBuffer({
      onChange: (snap) => { updates.push(snap) },
      requestFrame: (cb) => {
        queued.push(cb)
        return queued.length
      },
      cancelFrame: () => undefined,
    })
    buffer.start('matter:one')
    buffer.pushText('| SKU | 售价 | 毛利率 |\n')
    buffer.pushText('| --- | --- | --- |\n')
    buffer.pushText('| PUMP-01 ')
    buffer.pushText('| €129.00')
    expect(queued).toHaveLength(1)
    queued.shift()!()
    expect(updates.at(-1)).toMatchObject({
      phase: 'streaming',
      text: '| SKU | 售价 | 毛利率 |\n| --- | --- | --- |\n| PUMP-01 | €129.00 |  |',
    })

    buffer.pushText(' | 21% |\n')
    expect(queued).toHaveLength(1)
    queued.shift()!()
    expect(updates.at(-1)?.text).toBe('| SKU | 售价 | 毛利率 |\n| --- | --- | --- |\n| PUMP-01 | €129.00 | 21% |\n')
    buffer.dispose()
  })

  it('renders stabilized live streaming text through desktop-session-view', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(DesktopSessionView, {
        title: '流式表格',
        execution: 'executing',
        lastTurnEnd: null,
        paused: false,
        streamBroken: false,
        messages: [{ role: 'user', text: '输出表格' }],
        streaming: '| SKU | 售价 | 毛利率 |\n| --- | --- | --- |\n| PUMP-01 | €129.00 ',
        streamPhase: 'streaming',
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    const body = container.querySelector('.reply-body')
    expect(body?.textContent).toContain('PUMP-01')
    expect(body?.textContent).toContain('€129.00')
    const cells = body?.querySelectorAll('td') ?? []
    expect(cells.length).toBeGreaterThanOrEqual(3)
  })

  it('feeds real SSE chunks through useDesktopSession and exposes the stabilized streaming text', async () => {
    vi.useFakeTimers()
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'ok' })
    }))
    const read = makeRead('executing')
    const readState = async () => read
    let latest!: ReturnType<typeof useDesktopSession>
    function Probe() {
      latest = useDesktopSession(readState)
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(Probe)) })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(latest.streamPhase).toBe('thinking')
    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"text":"| SKU | 售价 |\\n"}\n\n'))
      streamBody.enqueue(encoder.encode('data: {"text":"| --- | --- |\\n"}\n\n'))
      streamBody.enqueue(encoder.encode('data: {"text":"| PUMP-01 "}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(latest.streamPhase).toBe('streaming')
    expect(latest.streamingText).toBe('| SKU | 售价 |\n| --- | --- |\n| PUMP-01 |  |')
    await act(async () => { streamBody.close() })
  })
})
