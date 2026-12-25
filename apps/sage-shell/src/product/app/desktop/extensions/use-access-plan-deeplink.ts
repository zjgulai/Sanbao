/**
 * AP-T03 (ADR-0687 D1/D2): Event-driven + zero-idle-fetch `sage://store/access-plan`
 * listener for `DesktopPage`.
 *
 * Mount & Idle-render contracts (`desktop-page.spec.tsx` + `sage-idle-render.mjs`):
 * - Issues ZERO `fetch()` calls during ordinary `DesktopPage` mount when no `sage://` deep link
 *   was dispatched (preserving exact mount request counts across all desktop specs).
 * - Zero `setInterval`, zero recursive `setTimeout`, zero `requestAnimationFrame` loops.
 * - Reads `window.__SAGE_PENDING_STORE_ACCESS_PLAN__` (set by `main` if `executeJavaScript` ran
 *   before React `useEffect` mounted) and listens to `CustomEvent('sage:store-access-plan-deeplink')`;
 *   only when a valid `planCode` is present does it drain `store-access-plan-pending` from `main`.
 * - Drains pending triggers sequentially (FIFO) and uses the actually consumed `pending.planCode`
 *   returned by `readPendingStoreAccessPlan()`, preventing double-consume races.
 */
import { useCallback, useEffect, useRef } from 'react'

import { isRecord } from '../../../../base/record.js'
import { ACCESS_PLAN_CODE_RE } from '../../../../domain/access-plan-contracts.js'
import { readPendingStoreAccessPlan } from './access-plan-client.js'

export interface AccessPlanDeepLinkTrigger {
  readonly planCode: string
  readonly seq: number
}

interface WindowWithPendingAccessPlan {
  __SAGE_PENDING_STORE_ACCESS_PLAN__?: unknown
}

function normalizePlanCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const normalized = raw.trim().toUpperCase()
  return ACCESS_PLAN_CODE_RE.test(normalized) ? normalized : null
}

function consumeWindowLatchedPlanCode(): string | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as WindowWithPendingAccessPlan
  const raw = win.__SAGE_PENDING_STORE_ACCESS_PLAN__
  if (raw === undefined) return null
  delete win.__SAGE_PENDING_STORE_ACCESS_PLAN__
  if (!isRecord(raw)) return null
  return normalizePlanCode(raw.planCode)
}

export function useStoreAccessPlanDeepLink({
  shellReady,
  authLoading = false,
  onFocusMarketWithPlan,
  onSignedOutPendingPlan,
}: {
  readonly shellReady: boolean
  readonly authLoading?: boolean
  readonly onFocusMarketWithPlan: (trigger: AccessPlanDeepLinkTrigger) => void
  readonly onSignedOutPendingPlan?: (planCode: string) => void
}): void {
  const seqRef = useRef(0)
  const shellReadyRef = useRef(shellReady)
  const authLoadingRef = useRef(authLoading)
  const notifiedSignedOutCodeRef = useRef<string | null>(null)
  const focusRef = useRef(onFocusMarketWithPlan)
  const signedOutNoticeRef = useRef(onSignedOutPendingPlan)
  const aliveRef = useRef(true)
  const pendingSignalsRef = useRef<string[]>([])
  const deferredSignalsRef = useRef<string[]>([])
  const drainingRef = useRef(false)

  shellReadyRef.current = shellReady
  authLoadingRef.current = authLoading
  focusRef.current = onFocusMarketWithPlan
  signedOutNoticeRef.current = onSignedOutPendingPlan

  const drainPendingSignals = useCallback(() => {
    if (drainingRef.current) return
    drainingRef.current = true
    const pump = async (): Promise<void> => {
      try {
        while (aliveRef.current) {
          const signalCode = pendingSignalsRef.current.shift()
          if (signalCode === undefined) return
          const pendingRead = await readPendingStoreAccessPlan()
          if (!aliveRef.current) return
          const consumedCode = normalizePlanCode(pendingRead?.pending?.planCode)
          seqRef.current += 1
          focusRef.current({
            planCode: consumedCode ?? signalCode,
            seq: seqRef.current,
          })
        }
      } finally {
        drainingRef.current = false
        if (aliveRef.current && shellReadyRef.current && pendingSignalsRef.current.length > 0) {
          drainPendingSignals()
        }
      }
    }
    void pump()
  }, [])

  const enqueueSignal = useCallback((rawPlanCode: string) => {
    const planCode = normalizePlanCode(rawPlanCode)
    if (planCode === null) return
    if (!shellReadyRef.current) {
      deferredSignalsRef.current.push(planCode)
      if (!authLoadingRef.current) {
        notifiedSignedOutCodeRef.current = planCode
        signedOutNoticeRef.current?.(planCode)
      }
      return
    }
    pendingSignalsRef.current.push(planCode)
    drainPendingSignals()
  }, [drainPendingSignals])

  useEffect(() => {
    aliveRef.current = true
    const latched = consumeWindowLatchedPlanCode()
    if (latched !== null) {
      enqueueSignal(latched)
    }
    const onDeepLinkEvent = (event: Event): void => {
      const latchedFromEvent = consumeWindowLatchedPlanCode()
      const detail: unknown = event instanceof CustomEvent ? event.detail : undefined
      const detailCode = isRecord(detail) ? normalizePlanCode(detail.planCode) : null
      const candidate = detailCode ?? latchedFromEvent
      if (candidate === null) return
      enqueueSignal(candidate)
    }
    window.addEventListener('sage:store-access-plan-deeplink', onDeepLinkEvent)
    return () => {
      aliveRef.current = false
      window.removeEventListener('sage:store-access-plan-deeplink', onDeepLinkEvent)
    }
  }, [enqueueSignal])

  useEffect(() => {
    if (authLoading || shellReady) return
    const latestDeferred = deferredSignalsRef.current.at(-1) ?? null
    if (latestDeferred === null || notifiedSignedOutCodeRef.current === latestDeferred) return
    notifiedSignedOutCodeRef.current = latestDeferred
    signedOutNoticeRef.current?.(latestDeferred)
  }, [authLoading, shellReady])

  useEffect(() => {
    if (!shellReady) return
    if (deferredSignalsRef.current.length === 0) return
    notifiedSignedOutCodeRef.current = null
    const deferred = deferredSignalsRef.current.splice(0, deferredSignalsRef.current.length)
    pendingSignalsRef.current.push(...deferred)
    drainPendingSignals()
  }, [shellReady, drainPendingSignals])
}
