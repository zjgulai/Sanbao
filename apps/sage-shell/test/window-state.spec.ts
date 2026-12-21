import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attachWindowStatePersistence,
  clampWindowBounds,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  readWindowState,
  writeWindowState,
  type WindowBoundsTargetLike,
  type WindowDisplayLike,
  type WindowGeometryRect,
  type WindowScreenLike,
} from '../src/main/shell/window-state.js'

const tempDirs: string[] = []
afterEach(() => {
  vi.useRealTimers()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-window-state-'))
  tempDirs.push(dir)
  return join(dir, 'preferences', 'window-state.v1')
}

function makeFakeWindow(initial: WindowGeometryRect, options: { maximized?: boolean } = {}) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>()
  let bounds = { ...initial }
  let normalBounds = { ...initial }
  let maximized = options.maximized ?? false
  let destroyed = false
  const setBounds = vi.fn((next: WindowGeometryRect) => {
    bounds = { ...next }
    normalBounds = { ...next }
  })
  const maximize = vi.fn(() => { maximized = true })
  const win: WindowBoundsTargetLike = {
    isDestroyed: () => destroyed,
    isMaximized: () => maximized,
    isMinimized: () => false,
    isFullScreen: () => false,
    getBounds: () => ({ ...bounds }),
    getNormalBounds: () => ({ ...normalBounds }),
    setBounds,
    maximize,
    on: (event, fn) => {
      const set = listeners.get(String(event)) ?? new Set()
      set.add(fn)
      listeners.set(String(event), set)
    },
    once: (event, fn) => {
      const wrapped = (...args: any[]) => {
        win.removeListener(event, wrapped)
        fn(...args)
      }
      win.on(event, wrapped)
    },
    removeListener: (event, fn) => {
      listeners.get(String(event))?.delete(fn)
    },
  }
  const emit = (event: string) => {
    for (const fn of [...(listeners.get(event) ?? [])]) fn()
  }
  return {
    win,
    setBounds,
    maximize,
    emit,
    setCurrentBounds: (next: WindowGeometryRect) => { bounds = { ...next } },
    setNormalBounds: (next: WindowGeometryRect) => { normalBounds = { ...next } },
    setMaximized: (next: boolean) => { maximized = next },
    destroy: () => { destroyed = true; emit('closed') },
  }
}

describe('UX-W3-1 window-state persistence & multi-display clamping (ADR-0638)', () => {
  const primary: WindowDisplayLike = { workArea: { x: 0, y: 25, width: 1440, height: 875 } }
  const secondary: WindowDisplayLike = { workArea: { x: 1440, y: 0, width: 1920, height: 1080 } }

  it('keeps reachable bounds inside the matched display workArea and enforces min size', () => {
    expect(MIN_WINDOW_WIDTH).toBe(800)
    expect(DEFAULT_WINDOW_WIDTH).toBe(1440)
    expect(DEFAULT_WINDOW_HEIGHT).toBe(900)
    const clamped = clampWindowBounds(
      { x: 1500, y: 40, width: 640, height: 420 },
      [primary, secondary],
      secondary,
    )
    expect(clamped).toEqual({
      x: 1500,
      y: 40,
      width: 800,
      height: MIN_WINDOW_HEIGHT,
    })
  })

  it('re-centers onto the primary display when a previously connected external monitor disappears', () => {
    const offscreen: WindowGeometryRect = { x: 2600, y: 120, width: 1280, height: 820 }
    const clamped = clampWindowBounds(offscreen, [primary], primary)
    expect(clamped.width).toBe(1280)
    expect(clamped.height).toBe(820)
    expect(clamped.x).toBe(80)
    expect(clamped.y).toBe(53)
  })

  it('clamps the 1440x900 default window onto smaller first-launch workAreas', () => {
    const file = makeTempFile()
    const laptop: WindowDisplayLike = { workArea: { x: 0, y: 25, width: 1440, height: 875 } }
    const fake = makeFakeWindow({ x: 0, y: 38, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file,
      screen: { getAllDisplays: () => [laptop], getDisplayMatching: () => laptop, getPrimaryDisplay: () => laptop },
    })
    expect(fake.setBounds).toHaveBeenCalledWith({ x: 0, y: 25, width: 1440, height: 875 })
    handle.dispose()

    const desktop: WindowDisplayLike = { workArea: { x: 0, y: 25, width: 1920, height: 1055 } }
    const desktopWindow = makeFakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const desktopHandle = attachWindowStatePersistence({
      window: desktopWindow.win,
      file: makeTempFile(),
      screen: { getAllDisplays: () => [desktop], getDisplayMatching: () => desktop, getPrimaryDisplay: () => desktop },
    })
    expect(desktopWindow.setBounds).not.toHaveBeenCalled()
    desktopHandle.dispose()
  })

  it('uses primary workAreaSize for an unclamped 1440x900 first launch on 1920x1080', () => {
    const display: WindowDisplayLike = {
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
      workAreaSize: { width: 1920, height: 1080 },
    }
    const fake = makeFakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file: makeTempFile(),
      screen: {
        getAllDisplays: () => [display],
        getDisplayMatching: () => display,
        getPrimaryDisplay: () => display,
      },
    })

    expect(fake.setBounds).not.toHaveBeenCalled()
    expect(fake.win.getBounds()).toEqual({ x: 240, y: 102, width: 1440, height: 900 })
    handle.dispose()
  })

  it('clamps a 1440x900 first launch to the primary 1280x760 workAreaSize', () => {
    const display: WindowDisplayLike = {
      workArea: { x: 0, y: 25, width: 1280, height: 760 },
      workAreaSize: { width: 1280, height: 760 },
    }
    const external: WindowDisplayLike = {
      workArea: { x: 1280, y: 0, width: 1920, height: 1080 },
      workAreaSize: { width: 1920, height: 1080 },
    }
    const fake = makeFakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file: makeTempFile(),
      screen: {
        getAllDisplays: () => [display, external],
        getDisplayMatching: () => external,
        getPrimaryDisplay: () => display,
      },
    })

    expect(fake.setBounds).toHaveBeenCalledWith({ x: 0, y: 25, width: 1280, height: 760 })
    handle.dispose()
  })

  it('keeps the 800x600 minimum and anchors safely in an extreme small primary workArea', () => {
    const display: WindowDisplayLike = {
      workArea: { x: 12, y: 25, width: 640, height: 480 },
      workAreaSize: { width: 640, height: 480 },
    }
    const fake = makeFakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file: makeTempFile(),
      screen: {
        getAllDisplays: () => [display],
        getDisplayMatching: () => display,
        getPrimaryDisplay: () => display,
      },
    })

    expect(fake.setBounds).toHaveBeenCalledWith({ x: 12, y: 25, width: 800, height: 600 })
    expect(Object.values(fake.win.getBounds()).every(Number.isFinite)).toBe(true)
    handle.dispose()
  })

  it('falls back to primary workArea when workAreaSize is unavailable', () => {
    const display: WindowDisplayLike = { workArea: { x: 0, y: 25, width: 1280, height: 760 } }
    const fake = makeFakeWindow({ x: 240, y: 102, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file: makeTempFile(),
      screen: {
        getAllDisplays: () => [display],
        getDisplayMatching: () => display,
        getPrimaryDisplay: () => display,
      },
    })

    expect(fake.setBounds).toHaveBeenCalledWith({ x: 0, y: 25, width: 1280, height: 760 })
    handle.dispose()
  })

  it('restores saved bounds on their matched display without using primary first-launch geometry', () => {
    const file = makeTempFile()
    writeWindowState(file, {
      bounds: { x: 1500, y: 40, width: 1280, height: 820 },
      maximized: false,
      savedAt: '2026-12-08T00:00:00Z',
    })
    const laptop: WindowDisplayLike = {
      workArea: { x: 0, y: 25, width: 1280, height: 760 },
      workAreaSize: { width: 1280, height: 760 },
    }
    const external: WindowDisplayLike = {
      workArea: { x: 1440, y: 0, width: 1920, height: 1080 },
      workAreaSize: { width: 1920, height: 1080 },
    }
    const getPrimaryDisplay = vi.fn(() => laptop)
    const fake = makeFakeWindow({ x: 0, y: 25, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT })
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file,
      screen: {
        getAllDisplays: () => [laptop, external],
        getDisplayMatching: () => external,
        getPrimaryDisplay,
      },
    })

    expect(fake.setBounds).toHaveBeenCalledWith({ x: 1500, y: 40, width: 1280, height: 820 })
    expect(getPrimaryDisplay).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('writes atomically with 0600 permissions and fails safe on corrupt or oversize files', () => {
    const file = makeTempFile()
    expect(readWindowState(file)).toBeNull()
    expect(writeWindowState(file, {
      bounds: { x: 100, y: 80, width: 1320, height: 860 },
      maximized: false,
      savedAt: '2026-12-08T00:00:00Z',
    })).toBe(true)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readWindowState(file)).toEqual({
      schemaVersion: 'sage.window-state.v1',
      bounds: { x: 100, y: 80, width: 1320, height: 860 },
      maximized: false,
      savedAt: '2026-12-08T00:00:00Z',
    })

    writeFileSync(file, '{broken-json')
    expect(readWindowState(file)).toBeNull()

    writeFileSync(file, 'x'.repeat(5000))
    expect(readWindowState(file)).toBeNull()
  })

  it('restores clamped bounds + maximized on ready-to-show, debounces resize/move, and preserves normal bounds on close', () => {
    vi.useFakeTimers()
    const file = makeTempFile()
    writeWindowState(file, {
      bounds: { x: 2800, y: 50, width: 1200, height: 780 },
      maximized: true,
      savedAt: '2026-12-08T00:00:00Z',
    })
    const fake = makeFakeWindow({ x: 0, y: 0, width: 1280, height: 840 })
    const screen: WindowScreenLike = {
      getAllDisplays: () => [primary],
      getDisplayMatching: () => primary,
      getPrimaryDisplay: () => primary,
    }
    const handle = attachWindowStatePersistence({
      window: fake.win,
      file,
      screen,
      nowIso: () => '2026-12-08T01:00:00Z',
      debounceMs: 300,
    })

    expect(fake.setBounds).toHaveBeenCalledWith({ x: 120, y: 73, width: 1200, height: 780 })
    expect(fake.maximize).not.toHaveBeenCalled()
    fake.emit('ready-to-show')
    expect(fake.maximize).toHaveBeenCalledTimes(1)

    fake.setMaximized(false)
    fake.setCurrentBounds({ x: 60, y: 50, width: 1100, height: 740 })
    fake.emit('resize')
    vi.advanceTimersByTime(299)
    expect(readWindowState(file)?.bounds.width).toBe(1200)
    vi.advanceTimersByTime(1)
    expect(readWindowState(file)).toMatchObject({
      bounds: { x: 60, y: 50, width: 1100, height: 740 },
      maximized: false,
    })

    // Maximizing keeps the normal bounds when flushing on close.
    fake.setNormalBounds({ x: 60, y: 50, width: 1100, height: 740 })
    fake.setCurrentBounds({ x: 0, y: 25, width: 1440, height: 875 })
    fake.setMaximized(true)
    fake.emit('close')
    expect(readWindowState(file)).toMatchObject({
      bounds: { x: 60, y: 50, width: 1100, height: 740 },
      maximized: true,
    })
    handle.dispose()
  })
})
