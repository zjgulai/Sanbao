import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({ views: [] as Array<{ webContents: EventEmitter & { close: ReturnType<typeof vi.fn>, isDestroyed: () => boolean }, setBounds: ReturnType<typeof vi.fn> }> }))
vi.mock('electron', () => ({
  session: { fromPartition: () => ({ protocol: { handle: vi.fn() }, webRequest: { onBeforeRequest: vi.fn() } }) },
  BrowserWindow: class {},
  Menu: { setApplicationMenu: () => undefined, buildFromTemplate: () => ({}) },
  nativeTheme: {},
  WebContentsView: class {
    webContents = Object.assign(new EventEmitter(), {
      close: vi.fn(), isDestroyed: () => false, setWindowOpenHandler: vi.fn(), loadURL: vi.fn(async () => undefined),
    })
    setBounds = vi.fn()
    constructor() { native.views.push(this) }
  },
}))
import { createPreviewContainer } from '../src/main/shell/preview-window.js'
import type { BrowserWindow } from 'electron'

afterEach(() => { vi.useRealTimers(); native.views.length = 0 })

describe('PREVIEW-01-F container lifetime', () => {
  it('clears its timer and listeners on parent closed, rejects late loads and ignores late placement', async () => {
    vi.useFakeTimers()
    let release: (slot: unknown) => void = () => undefined
    const contents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, getZoomFactor: () => 1,
      executeJavaScript: vi.fn(() => new Promise(resolve => { release = resolve })),
    })
    let closed = false
    const parent = Object.assign(new EventEmitter(), {
      isDestroyed: () => closed, webContents: contents,
      getContentBounds: () => ({ width: 1440, height: 900 }),
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    })
    const container = createPreviewContainer({ window: () => parent as unknown as BrowserWindow })
    expect('failed' in container).toBe(false)
    if ('failed' in container) throw Error(container.failed)
    expect(vi.getTimerCount()).toBe(1)
    const view = native.views[0]!
    closed = true
    parent.emit('closed')
    expect(vi.getTimerCount()).toBe(0)
    expect(parent.listenerCount('resize')).toBe(0)
    expect(contents.listenerCount('zoom-changed')).toBe(0)
    expect(contents.listenerCount('did-navigate')).toBe(0)
    release({ x: 928, y: 165, width: 512, height: 500 })
    await Promise.resolve()
    await Promise.resolve()
    expect(view.setBounds).toHaveBeenCalledTimes(1)
    expect(view.webContents.close).toHaveBeenCalledTimes(1)
    container.destroy()
    expect(view.webContents.close).toHaveBeenCalledTimes(1)
    await expect(container.load({ kind: 'artifact-html', body: '<p>late</p>' })).rejects.toMatchObject({ code: 'artifact-preview-closed' })
  })

  it('samples menu zoom without zoom-changed and hides the view when the page slot disappears', async () => {
    vi.useFakeTimers()
    let zoom = 1
    let slot: { x: number, y: number, width: number, height: number } | null = { x: 928, y: 165, width: 512, height: 500 }
    const contents = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, getZoomFactor: () => zoom,
      executeJavaScript: vi.fn(async () => slot),
    })
    const parent = Object.assign(new EventEmitter(), {
      isDestroyed: () => false, webContents: contents,
      getContentBounds: () => ({ width: 1440, height: 900 }),
      contentView: { addChildView: vi.fn(), removeChildView: vi.fn() },
    })
    const container = createPreviewContainer({ window: () => parent as unknown as BrowserWindow })
    if ('failed' in container) throw Error(container.failed)
    await vi.advanceTimersByTimeAsync(150)
    const view = native.views[0]!
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 928, y: 165, width: 512, height: 500 })
    zoom = 2
    slot = { x: 26, y: 160, width: 694, height: 290 }
    await vi.advanceTimersByTimeAsync(150)
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 52, y: 320, width: 1388, height: 580 })
    slot = null
    await vi.advanceTimersByTimeAsync(150)
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 0, height: 0 })
    container.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })
})
