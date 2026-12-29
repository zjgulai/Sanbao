/**
 * Loop 18 (ADR-0733): <32ms optimistic DesktopRead projection cache, bounded
 * page-navigation history (`⌘[` back / `⌘]` forward), and native menu command bridge.
 */
import { useEffect, useRef } from 'react'

import type { DesktopRead } from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import type { DesktopReadState } from '../session/session-controller.js'

export const MAX_PAGE_HISTORY = 32

export type NativeMenuCommand = 'navigate-back' | 'navigate-forward' | 'stop-generation'

let lastKnownReadProjection: DesktopRead | null = null
const projectionByReader = new WeakMap<() => Promise<DesktopRead>, DesktopRead>()

export function readOptimisticProjection(reader?: () => Promise<DesktopRead>): DesktopRead | null {
  return reader === undefined ? lastKnownReadProjection : (projectionByReader.get(reader) ?? null)
}

export function rememberOptimisticProjection(
  state: DesktopReadState,
  reader?: () => Promise<DesktopRead>,
): DesktopReadState {
  if (state.kind === 'read') {
    lastKnownReadProjection = state
    if (reader !== undefined) projectionByReader.set(reader, state)
    return state
  }
  const cached = reader === undefined ? lastKnownReadProjection : (projectionByReader.get(reader) ?? null)
  if (state.kind === 'loading' && cached !== null) {
    return cached
  }
  return state
}

export function resetOptimisticProjectionForTest(): void {
  lastKnownReadProjection = null
}

export function isDraftHintNotice(text: string): boolean {
  return text.includes('建议已填入草稿，尚未发送。')
    || text.includes('已将所选内容追加至当前草稿，尚未发送。')
    || text.includes('草稿已保留')
}

export interface PageHistoryController {
  readonly push: (page: Page) => void
  readonly back: () => Page | null
  readonly forward: () => Page | null
  readonly canBack: () => boolean
  readonly canForward: () => boolean
  readonly current: () => Page
  readonly entries: () => readonly Page[]
}

/** Bounded back/forward navigation stack for instant `⌘[` / `⌘]` traversal. */
export function createPageHistory(initialPage: Page, maxEntries = MAX_PAGE_HISTORY): PageHistoryController {
  const limit = Math.max(2, maxEntries)
  let stack: Page[] = [initialPage]
  let index = 0

  return {
    push(page) {
      if (stack[index] === page) return
      const next = stack.slice(0, index + 1)
      next.push(page)
      if (next.length > limit) {
        stack = next.slice(next.length - limit)
        index = stack.length - 1
      } else {
        stack = next
        index = next.length - 1
      }
    },
    back() {
      if (index <= 0) return null
      index -= 1
      return stack[index] ?? null
    },
    forward() {
      if (index >= stack.length - 1) return null
      index += 1
      return stack[index] ?? null
    },
    canBack: () => index > 0,
    canForward: () => index < stack.length - 1,
    current: () => stack[index] ?? initialPage,
    entries: () => [...stack],
  }
}

export function useOptimisticPageAndMenuBridge(options: {
  readonly page: Page
  readonly rawState: DesktopReadState
  readonly readState?: () => Promise<DesktopRead>
  readonly setPage: (page: Page) => void
  readonly onOpenUsageLedger: () => void
  readonly onStopGeneration: () => void
}): {
  readonly state: DesktopReadState
  readonly navigateBack: () => void
  readonly navigateForward: () => void
} {
  const historyRef = useRef<PageHistoryController | null>(null)
  if (historyRef.current === null) historyRef.current = createPageHistory(options.page)
  const traversingRef = useRef(false)
  const settledOnceRef = useRef(false)
  if (options.rawState.kind !== 'loading') settledOnceRef.current = true

  useEffect(() => {
    if (traversingRef.current) {
      traversingRef.current = false
      return
    }
    historyRef.current?.push(options.page)
  }, [options.page])

  const navigateBack = (): void => {
    const target = historyRef.current?.back() ?? null
    if (target === null) return
    traversingRef.current = true
    options.setPage(target)
  }

  const navigateForward = (): void => {
    const target = historyRef.current?.forward() ?? null
    if (target === null) return
    traversingRef.current = true
    options.setPage(target)
  }

  const handlersRef = useRef({
    navigateBack,
    navigateForward,
    onOpenUsageLedger: options.onOpenUsageLedger,
    onStopGeneration: options.onStopGeneration,
  })
  handlersRef.current = {
    navigateBack,
    navigateForward,
    onOpenUsageLedger: options.onOpenUsageLedger,
    onStopGeneration: options.onStopGeneration,
  }

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onOpenLedger = (): void => { handlersRef.current.onOpenUsageLedger() }
    const onNativeCommand = (event: Event): void => {
      const command = (event as CustomEvent<{ readonly command?: unknown }>).detail?.command
      if (command === 'navigate-back') handlersRef.current.navigateBack()
      else if (command === 'navigate-forward') handlersRef.current.navigateForward()
      else if (command === 'stop-generation') handlersRef.current.onStopGeneration()
    }
    window.addEventListener('sage:open-usage-ledger', onOpenLedger)
    window.addEventListener('sage:native-menu-command', onNativeCommand)
    return () => {
      window.removeEventListener('sage:open-usage-ledger', onOpenLedger)
      window.removeEventListener('sage:native-menu-command', onNativeCommand)
    }
  }, [])

  const cachedOrLive = rememberOptimisticProjection(options.rawState, options.readState)
  return {
    state: settledOnceRef.current ? options.rawState : cachedOrLive,
    navigateBack,
    navigateForward,
  }
}
