/**
 * CUX-15 (B5): OS notification & sidebar attention click deep-link handler.
 *
 * Listens for `sage:attention-deeplink`, switches active matter if needed, opens the task surface,
 * and scrolls + focuses `.sage-action-dock` once mounted.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { isRecord } from '../../../../base/record.js'

export interface AttentionDeepLinkDetail {
  readonly matterRef: string
  readonly requestId?: string | null
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
  return value.replace(/[^a-zA-Z0-9_-]/gu, '\\$&')
}

export function focusActionDock(requestId?: string | null): boolean {
  if (typeof document === 'undefined') return false
  let target: HTMLElement | null = null
  if (typeof requestId === 'string' && requestId !== '') {
    target = document.querySelector<HTMLElement>(`.sage-action-dock[data-request-id="${escapeAttrValue(requestId)}"]`)
  }
  target ??= document.querySelector<HTMLElement>('.sage-action-dock')
  if (target === null) return false
  if (typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const focusable = target.querySelector<HTMLElement>('button:not(:disabled), [tabindex]:not([tabindex="-1"]), input:not(:disabled), textarea:not(:disabled)')
  if (focusable !== null) {
    focusable.focus()
  } else {
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
    target.focus()
  }
  return true
}

export function useAttentionDeepLink({
  openMatter,
  activeMatterRef,
  onShowTaskSurface,
}: {
  readonly openMatter: (matterRef: string) => void
  readonly activeMatterRef: string | null
  readonly onShowTaskSurface?: () => void
}): (detail: AttentionDeepLinkDetail) => void {
  const [pending, setPending] = useState<AttentionDeepLinkDetail | null>(null)
  const openMatterRef = useRef(openMatter)
  const showSurfaceRef = useRef(onShowTaskSurface)
  const activeRef = useRef(activeMatterRef)
  openMatterRef.current = openMatter
  showSurfaceRef.current = onShowTaskSurface
  activeRef.current = activeMatterRef

  const trigger = useCallback((detail: AttentionDeepLinkDetail) => {
    if (typeof detail.matterRef !== 'string' || detail.matterRef === '') return
    const requestId = typeof detail.requestId === 'string' && detail.requestId !== '' ? detail.requestId : null
    setPending({ matterRef: detail.matterRef, requestId })
    if (detail.matterRef === activeRef.current) {
      showSurfaceRef.current?.()
    } else {
      openMatterRef.current(detail.matterRef)
    }
  }, [])

  useEffect(() => {
    const onDeepLink = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : undefined
      if (!isRecord(detail) || typeof detail.matterRef !== 'string' || detail.matterRef === '') return
      trigger({
        matterRef: detail.matterRef,
        requestId: typeof detail.requestId === 'string' && detail.requestId !== '' ? detail.requestId : null,
      })
    }
    window.addEventListener('sage:attention-deeplink', onDeepLink)
    return () => window.removeEventListener('sage:attention-deeplink', onDeepLink)
  }, [trigger])

  useEffect(() => {
    if (pending === null) return
    if (activeMatterRef !== pending.matterRef) return
    if (focusActionDock(pending.requestId)) {
      setPending(null)
      return
    }
    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1
      if (focusActionDock(pending.requestId) || attempts >= 6) {
        clearInterval(timer)
        setPending(null)
      }
    }, 80)
    return () => clearInterval(timer)
  }, [pending, activeMatterRef])

  return trigger
}
