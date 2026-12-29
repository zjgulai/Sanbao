/**
 * UX-W3-1 (ADR-0638): Main-owned window geometry persistence (`<SAGE_ROOT>/preferences/window-state.v1`).
 *
 * Persists normal window bounds and maximized state atomically (`0600`) with a 400ms debounce
 * plus synchronous flush on close, and clamps restored coordinates against the live display
 * workAreas so a disconnected external monitor can never place Sage off-screen.
 */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import {
  clampBoundsToWorkArea,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  resolveClampedDisplayBounds,
  type WindowDisplayLike,
  type WindowGeometryRect,
  type WindowSizeLike,
} from './macos-native-chrome.js'

export {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  type WindowDisplayLike,
  type WindowGeometryRect,
  type WindowSizeLike,
}

export const WINDOW_STATE_SCHEMA_VERSION = 'sage.window-state.v1'
export const DEFAULT_WINDOW_WIDTH = 1440
export const DEFAULT_WINDOW_HEIGHT = 900
const MAX_WINDOW_STATE_BYTES = 4_096
const SAVE_DEBOUNCE_MS = 400

export interface PersistedWindowState {
  readonly schemaVersion: typeof WINDOW_STATE_SCHEMA_VERSION
  readonly bounds: WindowGeometryRect
  readonly maximized: boolean
  readonly savedAt: string
}

export interface WindowScreenLike {
  readonly getAllDisplays: () => readonly WindowDisplayLike[]
  readonly getDisplayMatching: (rect: WindowGeometryRect) => WindowDisplayLike
  readonly getPrimaryDisplay: () => WindowDisplayLike
}

export interface WindowBoundsTargetLike {
  readonly isDestroyed: () => boolean
  readonly isMaximized: () => boolean
  readonly isMinimized?: () => boolean
  readonly isFullScreen?: () => boolean
  readonly getBounds: () => WindowGeometryRect
  readonly getNormalBounds?: () => WindowGeometryRect
  readonly setBounds: (bounds: WindowGeometryRect) => void
  readonly maximize: () => void
  readonly on: (event: any, listener: (...args: any[]) => void) => unknown
  readonly once: (event: any, listener: (...args: any[]) => void) => unknown
  readonly removeListener: (event: any, listener: (...args: any[]) => void) => unknown
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseRect(value: unknown): WindowGeometryRect | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (!isFiniteInt(r.x) || !isFiniteInt(r.y) || !isFiniteInt(r.width) || !isFiniteInt(r.height)) return null
  if (r.width <= 0 || r.height <= 0) return null
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  }
}

function primaryWorkArea(display: WindowDisplayLike): WindowGeometryRect {
  const size = display.workAreaSize
  return size === undefined
    ? display.workArea
    : { x: display.workArea.x, y: display.workArea.y, width: size.width, height: size.height }
}

/**
 * Clamp a saved window rectangle onto a reachable display workArea.
 * Delegates to `resolveClampedDisplayBounds` in `macos-native-chrome.ts`.
 */
export function clampWindowBounds(
  saved: WindowGeometryRect,
  displays: readonly WindowDisplayLike[],
  matched?: WindowDisplayLike | null,
  primary?: WindowDisplayLike | (() => WindowDisplayLike) | null,
): WindowGeometryRect {
  return resolveClampedDisplayBounds(saved, displays, matched, primary)
}

export function readWindowState(file: string): PersistedWindowState | null {
  if (!existsSync(file)) return null
  try {
    if (statSync(file).size > MAX_WINDOW_STATE_BYTES) return null
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const rec = parsed as Record<string, unknown>
    if (rec.schemaVersion !== WINDOW_STATE_SCHEMA_VERSION) return null
    if (typeof rec.maximized !== 'boolean' || typeof rec.savedAt !== 'string') return null
    const bounds = parseRect(rec.bounds)
    if (bounds === null) return null
    return {
      schemaVersion: WINDOW_STATE_SCHEMA_VERSION,
      bounds,
      maximized: rec.maximized,
      savedAt: rec.savedAt,
    }
  } catch {
    return null
  }
}

export function writeWindowState(file: string, state: Omit<PersistedWindowState, 'schemaVersion'>): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const result = writeAtomicJson0600(file, {
      schemaVersion: WINDOW_STATE_SCHEMA_VERSION,
      bounds: {
        x: Math.round(state.bounds.x),
        y: Math.round(state.bounds.y),
        width: Math.max(MIN_WINDOW_WIDTH, Math.round(state.bounds.width)),
        height: Math.max(MIN_WINDOW_HEIGHT, Math.round(state.bounds.height)),
      },
      maximized: state.maximized,
      savedAt: state.savedAt,
    })
    return result.ok
  } catch {
    return false
  }
}

export function attachWindowStatePersistence(deps: {
  readonly window: WindowBoundsTargetLike
  readonly file: string
  readonly screen: WindowScreenLike
  readonly nowIso?: () => string
  readonly debounceMs?: number
}): { readonly flush: () => void; readonly dispose: () => void } {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString())
  const debounceMs = deps.debounceMs ?? SAVE_DEBOUNCE_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const saved = readWindowState(deps.file)
  if (!deps.window.isDestroyed()) {
    try {
      const displays = deps.screen.getAllDisplays()
      if (saved !== null) {
        const matched = displays.length > 0 ? deps.screen.getDisplayMatching(saved.bounds) : null
        const clamped = clampWindowBounds(
          saved.bounds,
          displays,
          matched,
          () => deps.screen.getPrimaryDisplay(),
        )
        deps.window.setBounds(clamped)
        if (saved.maximized) {
          deps.window.once('ready-to-show', () => {
            if (!deps.window.isDestroyed()) deps.window.maximize()
          })
        }
      } else if (displays.length > 0) {
        // First launch has no saved bounds: clamp the 1440x900 default onto the live primary
        // workAreaSize before showing, preserving the primary workArea origin.
        const current = deps.window.getBounds()
        const primary = deps.screen.getPrimaryDisplay()
        const clamped = clampBoundsToWorkArea(current, primaryWorkArea(primary))
        if (clamped.x !== current.x || clamped.y !== current.y
          || clamped.width !== current.width || clamped.height !== current.height) {
          deps.window.setBounds(clamped)
        }
      }
    } catch {
      // Best-effort restore: fall back to default window creation bounds.
    }
  }

  let lastNormalBounds: WindowGeometryRect | null = saved?.bounds ?? null

  const captureCurrent = (): { readonly bounds: WindowGeometryRect; readonly maximized: boolean } | null => {
    if (deps.window.isDestroyed()) return null
    if (deps.window.isMinimized?.() === true) return null
    const maximized = deps.window.isMaximized()
    const fullScreen = deps.window.isFullScreen?.() === true
    let bounds: WindowGeometryRect
    if (maximized || fullScreen) {
      const normal = deps.window.getNormalBounds?.()
      bounds = normal !== undefined ? normal : (lastNormalBounds ?? deps.window.getBounds())
    } else {
      bounds = deps.window.getBounds()
      lastNormalBounds = bounds
    }
    if (bounds.width < MIN_WINDOW_WIDTH || bounds.height < MIN_WINDOW_HEIGHT) {
      return lastNormalBounds === null ? null : { bounds: lastNormalBounds, maximized }
    }
    return { bounds, maximized }
  }

  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    const snapshot = captureCurrent()
    if (snapshot === null) return
    writeWindowState(deps.file, {
      bounds: snapshot.bounds,
      maximized: snapshot.maximized,
      savedAt: nowIso(),
    })
  }

  const schedule = (): void => {
    if (disposed) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      flush()
    }, debounceMs)
    if (typeof timer.unref === 'function') timer.unref()
  }

  const onClose = (): void => {
    flush()
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    deps.window.removeListener('move', schedule)
    deps.window.removeListener('resize', schedule)
    deps.window.removeListener('maximize', schedule)
    deps.window.removeListener('unmaximize', schedule)
    deps.window.removeListener('close', onClose)
    deps.window.removeListener('closed', dispose)
  }

  deps.window.on('move', schedule)
  deps.window.on('resize', schedule)
  deps.window.on('maximize', schedule)
  deps.window.on('unmaximize', schedule)
  deps.window.on('close', onClose)
  deps.window.on('closed', dispose)

  return { flush, dispose }
}
