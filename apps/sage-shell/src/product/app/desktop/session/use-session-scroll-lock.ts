import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { distanceFromTranscriptEnd, followDecision, followTargetScrollTop, isExplicitSend, nextAnchorState } from './session-scroll.js'
import { readGeneralToggle } from '../settings/settings-view.js'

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
  const scrollMemoryRef = useRef<Map<string, { readonly scrollTop: number; readonly anchored: boolean }>>(new Map())
  const activeScrollMatterRef = useRef<string | undefined>(matterRef)
  activeScrollMatterRef.current = matterRef
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const previousRoles = useRef<string[]>(messages.map((message) => message.role))

  const measure = (node: HTMLDivElement, end: HTMLElement): { readonly distancePx: number } => {
    const nodeRect = node.getBoundingClientRect()
    const endRect = end.getBoundingClientRect()
    return { distancePx: distanceFromTranscriptEnd({ scrollerBottom: nodeRect.bottom, transcriptEndBottom: endRect.bottom }) }
  }

  const followIfAnchored = (node: HTMLDivElement, end: HTMLElement): void => {
    const { distancePx } = measure(node, end)
    const decision = followDecision({ anchored: anchored.current, distancePx, scrollTop: node.scrollTop })
    if (decision.follow) node.scrollTop = decision.targetScrollTop
  }

  useLayoutEffect(() => {
    const node = scroller.current
    if (node === null || matterRef === undefined) return
    const saved = scrollMemoryRef.current.get(matterRef)
    if (saved !== undefined) {
      anchored.current = saved.anchored
      lockedScrollTopRef.current = saved.anchored ? null : saved.scrollTop
      node.scrollTop = saved.scrollTop
      setShowScrollBottom(!saved.anchored)
    } else {
      anchored.current = true
      lockedScrollTopRef.current = null
      setShowScrollBottom(false)
    }
  }, [matterRef])

  useLayoutEffect(() => {
    const node = scroller.current
    if (node === null || anchored.current) return
    const saved = activeScrollMatterRef.current !== undefined
      ? scrollMemoryRef.current.get(activeScrollMatterRef.current)
      : undefined
    const target = lockedScrollTopRef.current ?? saved?.scrollTop
    if (typeof target === 'number' && Math.abs(node.scrollTop - target) > 1) {
      node.scrollTop = target
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...layoutDeps])

  useEffect(() => {
    const node = scroller.current
    if (node === null) return
    let rafId: number | null = null
    let pendingTrailing = false
    const flushScroll = (): void => {
      const end = transcriptEnd.current
      if (end === null) return
      const dist = measure(node, end).distancePx
      const isAnchored = nextAnchorState(anchored.current, dist)
      anchored.current = isAnchored
      lockedScrollTopRef.current = isAnchored ? null : node.scrollTop
      const nextShow = !isAnchored && dist > 80
      setShowScrollBottom((prev) => (prev === nextShow ? prev : nextShow))
      const key = activeScrollMatterRef.current
      if (key !== undefined) {
        scrollMemoryRef.current.set(key, { scrollTop: node.scrollTop, anchored: isAnchored })
      }
    }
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
        if (pendingTrailing) {
          pendingTrailing = false
          flushScroll()
        }
      })
    }
    node.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      node.removeEventListener('scroll', onScroll)
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId)
    }
  }, [])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null) return
    if (streaming === null && readGeneralToggle('新消息保持在阅读起点', false)) return
    followIfAnchored(node, end)
  }, [streaming, messages.length, turnsLength])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    const roles = messages.map((message) => message.role)
    const sent = isExplicitSend(previousRoles.current.map((role) => ({ role })), roles.map((role) => ({ role })))
    previousRoles.current = roles
    if (node === null || end === null || !sent) return
    anchored.current = true
    node.scrollTop = followTargetScrollTop({ scrollTop: node.scrollTop, distancePx: measure(node, end).distancePx })
    lockedScrollTopRef.current = null
  }, [messages])

  useEffect(() => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (anchored.current) {
        followIfAnchored(node, end)
        return
      }
      if (lockedScrollTopRef.current !== null && Math.abs(node.scrollTop - lockedScrollTopRef.current) > 1) {
        node.scrollTop = lockedScrollTopRef.current
      }
    })
    observer.observe(node)
    const transcript = node.querySelector('.message-scroll')
    if (transcript instanceof HTMLElement) observer.observe(transcript)
    if (end.parentElement !== null) observer.observe(end.parentElement)
    return () => observer.disconnect()
  }, [])

  const preserveScrollBeforeLayout = (): void => {
    const node = scroller.current
    const end = transcriptEnd.current
    if (node === null || end === null) return
    const dist = measure(node, end).distancePx
    if (dist > 24 || !anchored.current) {
      anchored.current = false
      lockedScrollTopRef.current = node.scrollTop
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
  }

  return {
    scrollerRef: scroller,
    transcriptEndRef: transcriptEnd,
    showScrollBottom,
    measureDistance: (node, end) => measure(node, end).distancePx,
    markAnchoredBottom: () => { anchored.current = true; lockedScrollTopRef.current = null; setShowScrollBottom(false) },
    scrollRailPreservingFocus,
    preserveScrollBeforeLayout,
  }
}
