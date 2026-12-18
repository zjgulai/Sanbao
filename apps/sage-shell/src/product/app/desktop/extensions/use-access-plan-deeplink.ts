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

function consumeWindowLatchedPlanCode(): string | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as WindowWithPendingAccessPlan
  const raw = win.__SAGE_PENDING_STORE_ACCESS_PLAN__
  if (raw === undefined) return null
  delete win.__SAGE_PENDING_STORE_ACCESS_PLAN__
  if (!isRecord(raw) || typeof raw.planCode !== 'string') return null
  const normalized = raw.planCode.trim().toUpperCase()
  return ACCESS_PLAN_CODE_RE.test(normalized) ? normalized : null
}

export function useStoreAccessPlanDeepLink({
  shellReady,
  onFocusMarketWithPlan,
  onSignedOutPendingPlan,
}: {
  readonly shellReady: boolean
  readonly onFocusMarketWithPlan: (trigger: AccessPlanDeepLinkTrigger) => void
  readonly onSignedOutPendingPlan?: (planCode: string) => void
}): void {
  const seqRef = useRef(0)
  const shellReadyRef = useRef(shellReady)
  const focusRef = useRef(onFocusMarketWithPlan)
  const signedOutNoticeRef = useRef(onSignedOutPendingPlan)
  const deferredCodeRef = useRef<string | null>(null)

  shellReadyRef.current = shellReady
  focusRef.current = onFocusMarketWithPlan
  signedOutNoticeRef.current = onSignedOutPendingPlan

  const emitPlanTrigger = useCallback((planCode: string) => {
    if (!ACCESS_PLAN_CODE_RE.test(planCode)) return
    if (!shellReadyRef.current) {
      deferredCodeRef.current = planCode
      signedOutNoticeRef.current?.(planCode)
      return
    }
    void readPendingStoreAccessPlan()
    seqRef.current += 1
    focusRef.current({ planCode, seq: seqRef.current })
  }, [])

  useEffect(() => {
    const latched = consumeWindowLatchedPlanCode()
    if (latched !== null) {
      emitPlanTrigger(latched)
    }
    const onDeepLinkEvent = (event: Event): void => {
      consumeWindowLatchedPlanCode()
      const detail: unknown = event instanceof CustomEvent ? event.detail : undefined
      if (!isRecord(detail) || typeof detail.planCode !== 'string') return
      const normalized = detail.planCode.trim().toUpperCase()
      if (!ACCESS_PLAN_CODE_RE.test(normalized)) return
      emitPlanTrigger(normalized)
    }
    window.addEventListener('sage:store-access-plan-deeplink', onDeepLinkEvent)
    return () => window.removeEventListener('sage:store-access-plan-deeplink', onDeepLinkEvent)
  }, [emitPlanTrigger])

  useEffect(() => {
    if (!shellReady || deferredCodeRef.current === null) return
    const code = deferredCodeRef.current
    deferredCodeRef.current = null
    void readPendingStoreAccessPlan()
    seqRef.current += 1
    focusRef.current({ planCode: code, seq: seqRef.current })
  }, [shellReady])
}
