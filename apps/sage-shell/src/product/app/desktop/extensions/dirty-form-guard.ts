/**
 * Dirty-Form Hash & Close Guard Interceptor (`SAGE-W3-03`, `ADR-0668`).
 *
 * Intercepts `Escape` key and backdrop click when `isDirty === true`, prompting inline
 * `"当前更改尚未保存：保存修改 / 放弃更改 / 继续编辑"` confirmation instead of losing unsaved inputs.
 */
import { canonicalJson } from '../../../../base/canonical-json.js'
import { isImeComposing } from '../ui/keyboard-guards.js'

export const DIRTY_CLOSE_PROMPT_COPY = Object.freeze({
  headline: '当前更改尚未保存',
  fullBanner: '当前更改尚未保存：保存修改 / 放弃更改 / 继续编辑',
  saveLabel: '保存修改',
  discardLabel: '放弃更改',
  continueLabel: '继续编辑',
})

export type DirtyCloseDecision = 'save' | 'discard' | 'continue'
export type DirtyInterceptOutcome = 'ignored' | 'closed' | 'intercepted'

function normalizeForHash(value: unknown): unknown {
  if (value === undefined) return null
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  if (Array.isArray(value)) return value.map(normalizeForHash)
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v !== 'function' && typeof v !== 'symbol') {
        out[k] = normalizeForHash(v)
      }
    }
    return out
  }
  return value
}

/** Deterministic browser-safe 64-bit FNV-1a hex digest over canonicalized form state. */
export function computeDirtyFormHash(formSnapshot: unknown): string {
  const serialized = canonicalJson(normalizeForHash(formSnapshot))
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5
  for (let i = 0; i < serialized.length; i += 1) {
    const code = serialized.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= code ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000193)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export function hasDirtyFormChanged(baselineSnapshot: unknown, currentSnapshot: unknown): boolean {
  return computeDirtyFormHash(baselineSnapshot) !== computeDirtyFormHash(currentSnapshot)
}

export interface DirtyCloseKeyEventLike {
  readonly key?: string
  readonly isComposing?: boolean
  readonly keyCode?: number
  readonly defaultPrevented?: boolean
  readonly nativeEvent?: { readonly isComposing?: boolean; readonly keyCode?: number }
  preventDefault?: () => void
  stopPropagation?: () => void
}

export interface DirtyCloseBackdropEventLike {
  readonly target?: unknown
  readonly currentTarget?: unknown
  preventDefault?: () => void
}

export interface DirtyCloseInterceptor {
  handleEscapeKey(event: DirtyCloseKeyEventLike): DirtyInterceptOutcome
  handleBackdropClick(event?: DirtyCloseBackdropEventLike): DirtyInterceptOutcome
  requestClose(): 'closed' | 'intercepted'
}

export function createDirtyCloseInterceptor(options: {
  readonly isDirty: () => boolean
  readonly onCloseImmediate: () => void
  readonly onPromptDirtyClose: () => void
}): DirtyCloseInterceptor {
  const attemptClose = (): 'closed' | 'intercepted' => {
    if (options.isDirty()) {
      options.onPromptDirtyClose()
      return 'intercepted'
    }
    options.onCloseImmediate()
    return 'closed'
  }

  return {
    handleEscapeKey(event: DirtyCloseKeyEventLike): DirtyInterceptOutcome {
      if (event.defaultPrevented === true || isImeComposing(event) || event.key !== 'Escape') {
        return 'ignored'
      }
      event.preventDefault?.()
      event.stopPropagation?.()
      return attemptClose()
    },

    handleBackdropClick(event?: DirtyCloseBackdropEventLike): DirtyInterceptOutcome {
      if (
        event !== undefined
        && event.target !== undefined
        && event.currentTarget !== undefined
        && event.target !== event.currentTarget
      ) {
        return 'ignored'
      }
      event?.preventDefault?.()
      return attemptClose()
    },

    requestClose: attemptClose,
  }
}
