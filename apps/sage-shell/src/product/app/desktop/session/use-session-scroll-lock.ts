import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { distanceFromTranscriptEnd, followDecision, followTargetScrollTop, isExplicitSend } from './session-scroll.js'
import { readGeneralToggle } from '../settings/settings-view.js'
import { DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX } from './stream-frame-coalescer.js'

export interface UseSessionScrollLockInput {
  readonly matterRef?: string | undefined
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string }[]
  readonly streaming: string | null
  readonly turnsLength: number
  readonly layoutDeps?: readonly unknown[]
}

export interface SessionScrollLockController {
  readonly scrollerRef: RefObject<HTMLDivElement | null>
  readonly transcriptEndRef: RefObject<HTMLDivElement | null>
  readonly showScrollBottom: boolean
  readonly measureDistance: (node: HTMLDivElement, end: HTMLElement) => number
  readonly markAnchoredBottom: () => void
  readonly scrollRailPreservingFocus: () => void
  readonly preserveScrollBeforeLayout: () => void
}

const STREAM_FOLLOW_DEBOUNCE_MS = 32
const SMOOTH_RETURN_GRACE_MS = 350

export function useSessionScrollLock({
  matterRef,
  messages,
  streaming,
  turnsLength,
  layoutDeps = [],
}: UseSessionScrollLockInput): SessionScrollLockController {
  const scroller = useRef<HTMLDivElement | null>(null)
  const transcriptEnd = useRef<HTMLDivElement | null>(null)
  const anchored = useRef(true)
  const lockedScrollTopRef = useRef<number | null>(null)
  const lastScrollTopRef = useRef(0)
  const returningBottomUntilRef = useRef(0)
  const followTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollMemoryRef = useRef<Map<string, { readonly scrollTop: number; readonly anchored: boolean }>>(new Map())
  const activeScrollMatterRef = useRef<string | undefined>(matterRef)
  activeScrollMatterRef.current = matterRef
  const flushPendingScrollRef = useRef<() => void>(() => undefined)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const previousRoles = useRef<string[]>(messages.map((message) => message.role))

  const cancelPendingFollow = (): void => {
    if (followTimerRef.current !== null) {
      clearTimeout(followTimerRef.current)
      followTimerRef.current = null
    }
  }

  const measure = (node: HTMLDivElement, end: HTMLElement): { readonly distancePx: number } => {
    const nodeRect = node.getBoundingClientRect()
    const endRect = end.getBoundingClientRect()
    return { distancePx: distanceFromTranscriptEnd({ scrollerBottom: nodeRect.bottom, transcriptEndBottom: endRect.bottom }) }
  }

  const followIfAnchored = (node: HTMLDivElement, end: HTMLElement): void => {
    if (!anchored.current) return
    const { distancePx } = measure(node, end)
    const decision = followDecision({ anchored: anchored.current, distancePx, scrollTop: node.scrollTop })
    if (decision.follow) {
      node.scrollTop = decision.targetScrollTop
      lastScrollTopRef.current = decision.targetScrollTop
    }
  }

  useLayoutEffect(() => {
    const node = scroller.current
    if (node === null || matterRef === undefined) return
    cancelPendingFollow()
    const saved = scrollMemoryRef.current.get(matterRef)
    if (saved !== undefined) {
      anchored.current = saved.anchored
      lockedScrollTopRef.current = saved.anchored ? null : saved.scrollTop
      node.scrollTop = saved.scrollTop
      lastScrollTopRef.current = saved.scrollTop
      setShowScrollBottom(!saved.anchored)
    } else {
      anchored.current = true
      lockedScrollTopRef.current = null
      lastScrollTopRef.current = node.scrollTop
      setShowScrollBottom(false)
    }
  }, [matterRef])

  useLayoutEffect(() => {
    flushPendingScrollRef.current()
    const node = scroller.current
    if (node === null || anchored.current) return
    const saved = activeScrollMatterRef.current !== undefined
      ? scrollMemoryRef.current.get(activeScrollMatterRef.current)
      : undefined
    const target = lockedScrollTopRef.current ?? saved?.scrollTop
    if (typeof target === 'number' && Math.abs(node.scrollTop - target) > 1) {
      node.scrollTop = target
      lastScrollTopRef.current = target
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...layoutDeps])

  useEffect(() => {
    const node = scroller.current
    if (node === null) return
    lastScrollTopRef.current = node.scrollTop
    let rafId: number | null = null
    let pendingTrailing = false

    const yieldLockUpward = (): void => {
      cancelPendingFollow()
      returningBottomUntilRef.current = 0
      anchored.current = false
      lockedScrollTopRef.current = node.scrollTop
      lastScrollTopRef.current = node.scrollTop
      setShowScrollBottom((prev) => (prev ? prev : true))
      const key = activeScrollMatterRef.current
      if (key !== undefined) {
        scrollMemoryRef.current.set(key, { scrollTop: node.scrollTop, anchored: false })
      }
    }

    const flushScroll = (): void => {
      const end = transcriptEnd.current
      if (end === null) return
      const currentTop = node.scrollTop
      const scrolledUp = currentTop < lastScrollTopRef.current - 2
      lastScrollTopRef.current = currentTop
      const dist = measure(node, end).distancePx
      if (scrolledUp && dist > DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX) {
        yieldLockUpward()
        return
      }
      if (Date.now() < returningBottomUntilRef.current && !scrolledUp) return
      const isAnchored = dist <= DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX
      anchored.current = isAnchored
      lockedScrollTopRef.current = isAnchored ? null : currentTop
      const nextShow = !isAnchored && dist > DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX
      setShowScrollBottom((prev) => (prev === nextShow ? prev : nextShow))
      const key = activeScrollMatterRef.current
      if (key !== undefined) {
        scrollMemoryRef.current.set(key, { scrollTop: currentTop, anchored: isAnchored })
      }
    }

    const flushPending = (): void => {
      if (!pendingTrailing) return
      pendingTrailing = false
      flushScroll()
    }
    flushPendingScrollRef.current = flushPending

    const onScroll = (): void => {
      if (typeof requestAnimationFrame !== 'function') {
        flushScroll()
        return
      }
      if (rafId !== null) {
        pendingTrailing = true
        return
      }
      flushScroll()
      rafId = requestAnimationFrame(() => {
        rafId = null
        flushPending()
      })
    }

    const onWheel = (event: WheelEvent): void => {
      if (event.deltaY < 0) yieldLockUpward()
    }

    node.addEventListener('scroll', onScroll, { passive: true })
    node.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      node.removeEventListener('scroll', onScroll)
      node.removeEventListener('wheel', onWheel)
      flushPendingScrollRef.current = () => undefined
      cancelPendingFollow()
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
    }
  }, [])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null) return
    if (streaming === null) {
      cancelPendingFollow()
      if (readGeneralToggle('新消息保持在阅读起点', false)) return
      followIfAnchored(node, end)
      return
    }
    if (!anchored.current) return
    if (followTimerRef.current !== null) return
    followTimerRef.current = setTimeout(() => {
      followTimerRef.current = null
      const liveNode = scroller.current
      const liveEnd = transcriptEnd.current
      if (liveNode !== null && liveEnd !== null) followIfAnchored(liveNode, liveEnd)
    }, STREAM_FOLLOW_DEBOUNCE_MS)
  }, [streaming, messages.length, turnsLength])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    const roles = messages.map((message) => message.role)
    const sent = isExplicitSend(previousRoles.current.map((role) => ({ role })), roles.map((role) => ({ role })))
    previousRoles.current = roles
    if (node === null || end === null || !sent) return
    cancelPendingFollow()
    anchored.current = true
    const target = followTargetScrollTop({ scrollTop: node.scrollTop, distancePx: measure(node, end).distancePx })
    node.scrollTop = target
    lastScrollTopRef.current = target
    lockedScrollTopRef.current = null
    setShowScrollBottom(false)
  }, [messages])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      flushPendingScrollRef.current()
      if (anchored.current) {
        followIfAnchored(node, end)
        return
      }
      if (lockedScrollTopRef.current !== null && Math.abs(node.scrollTop - lockedScrollTopRef.current) > 1) {
        node.scrollTop = lockedScrollTopRef.current
        lastScrollTopRef.current = lockedScrollTopRef.current
      }
    })
    observer.observe(node)
    const transcript = node.querySelector('.message-scroll')
    if (transcript instanceof HTMLElement) observer.observe(transcript)
    if (end.parentElement !== null) observer.observe(end.parentElement)
    return () => observer.disconnect()
  }, [])

  const preserveScrollBeforeLayout = (): void => {
    flushPendingScrollRef.current()
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null) return
    const dist = measure(node, end).distancePx
    if (dist > DEFAULT_SCROLL_UNLOCK_THRESHOLD_PX || !anchored.current) {
      anchored.current = false
      lockedScrollTopRef.current = node.scrollTop
      lastScrollTopRef.current = node.scrollTop
      if (activeScrollMatterRef.current !== undefined) {
        scrollMemoryRef.current.set(activeScrollMatterRef.current, { scrollTop: node.scrollTop, anchored: false })
      }
    }
  }

  const scrollRailPreservingFocus = (): void => {
    const node = scroller.current
    if (node === null || anchored.current) return
    const saved = activeScrollMatterRef.current !== undefined
      ? scrollMemoryRef.current.get(activeScrollMatterRef.current)
      : undefined
    const targetTop = lockedScrollTopRef.current ?? saved?.scrollTop ?? node.scrollTop
    node.scrollTop = targetTop
    lastScrollTopRef.current = targetTop
  }

  return {
    scrollerRef: scroller,
    transcriptEndRef: transcriptEnd,
    showScrollBottom,
    measureDistance: (node, end) => measure(node, end).distancePx,
    markAnchoredBottom: () => {
      cancelPendingFollow()
      anchored.current = true
      lockedScrollTopRef.current = null
      returningBottomUntilRef.current = Date.now() + SMOOTH_RETURN_GRACE_MS
      setShowScrollBottom(false)
    },
    scrollRailPreservingFocus,
    preserveScrollBeforeLayout,
  }
}
