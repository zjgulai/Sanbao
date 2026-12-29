/**
 * Wave D9.7 (ADR-0734, Loop 12): Focus-triggered billing balance hydrator.
 * Detects net positive credit arrival (`delta > 0`) vs pre-blur baseline, emits emerald
 * toast event, and unlocks insufficient quote cards when live balance covers the estimate.
 */
import { useEffect, useRef, useState } from 'react'

export const CREDITS_HYDRATED_EVENT = 'sage:credits-hydrated'
export const CREDITS_TOAST_EVENT = 'sage:credits-toast'

export interface D97BillingHydrationSnapshot {
  readonly availableCredits: number | null
  readonly delta: number
  readonly lastToastMessage: string | null
  readonly updatedAt: number | null
}

export interface D97BillingEventTarget {
  addEventListener(type: string, listener: EventListener): void
  removeEventListener(type: string, listener: EventListener): void
  dispatchEvent(event: Event): boolean
}

export interface D97BillingHydratorOptions {
  readonly initialAvailable?: number | null
  readonly readAvailableCredits?: () => Promise<number | null> | number | null
  readonly onDelta?: (delta: number, nextAvailable: number, message: string) => void
  readonly targetWindow?: D97BillingEventTarget | null
}

export interface D97BillingFocusHydrator {
  start(): void
  stop(): void
  markBlurred(): void
  hydrate(nextAvailable?: number | null): Promise<D97BillingHydrationSnapshot>
  getSnapshot(): D97BillingHydrationSnapshot
  subscribe(listener: (snap: D97BillingHydrationSnapshot) => void): () => void
}

function toValidCredits(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function extractCreditsDetail(detail: unknown): { readonly next: number | null; readonly prev: number | null } {
  if (typeof detail === 'number') return { next: toValidCredits(detail), prev: null }
  if (detail === null || typeof detail !== 'object') return { next: null, prev: null }
  const rec = detail as Record<string, unknown>
  const next = toValidCredits(rec.availableCredits ?? rec.nextAvailable ?? rec.credits ?? rec.remaining)
  const prev = toValidCredits(rec.previousAvailable ?? rec.prevAvailable ?? rec.baselineCredits)
  return { next, prev }
}

export function formatCreditsArrivalMessage(delta: number, nextAvailable: number): string {
  return `+${String(delta)} credits 已到账 · 当前可用 ${String(nextAvailable)} credits`
}

export function createBillingFocusHydrator(options?: D97BillingHydratorOptions): D97BillingFocusHydrator {
  const listeners = new Set<(snap: D97BillingHydrationSnapshot) => void>()
  const win: D97BillingEventTarget | null = options?.targetWindow !== undefined
    ? options.targetWindow
    : (typeof window !== 'undefined' ? window : null)

  let preBlurBaseline: number | null = null
  let snapshot: D97BillingHydrationSnapshot = {
    availableCredits: toValidCredits(options?.initialAvailable ?? null),
    delta: 0,
    lastToastMessage: null,
    updatedAt: null,
  }
  let started = false

  const emit = (): void => {
    for (const listener of listeners) listener(snapshot)
  }

  const applyBalance = (nextRaw: number | null, explicitPrev: number | null = null): D97BillingHydrationSnapshot => {
    const nextAvailable = toValidCredits(nextRaw)
    if (nextAvailable === null) return snapshot
    const compareBase = preBlurBaseline ?? snapshot.availableCredits ?? explicitPrev
    preBlurBaseline = null
    if (compareBase !== null && nextAvailable > compareBase) {
      const delta = nextAvailable - compareBase
      const message = formatCreditsArrivalMessage(delta, nextAvailable)
      snapshot = { availableCredits: nextAvailable, delta, lastToastMessage: message, updatedAt: Date.now() }
      options?.onDelta?.(delta, nextAvailable, message)
      win?.dispatchEvent(new CustomEvent(CREDITS_TOAST_EVENT, {
        detail: { tone: 'success', delta, nextAvailable, message },
      }))
      emit()
      return snapshot
    }
    if (snapshot.availableCredits === nextAvailable && snapshot.delta === 0) return snapshot
    snapshot = { ...snapshot, availableCredits: nextAvailable, delta: 0, updatedAt: Date.now() }
    emit()
    return snapshot
  }

  const markBlurred = (): void => {
    if (snapshot.availableCredits !== null) preBlurBaseline = snapshot.availableCredits
  }

  const hydrate = async (nextAvailable?: number | null): Promise<D97BillingHydrationSnapshot> => {
    if (nextAvailable !== undefined) return applyBalance(nextAvailable)
    if (options?.readAvailableCredits === undefined) return snapshot
    try {
      const fetched = await options.readAvailableCredits()
      return applyBalance(fetched)
    } catch {
      return snapshot
    }
  }

  const onBlur: EventListener = () => { markBlurred() }
  const onFocus: EventListener = () => { void hydrate() }
  const onHydrated: EventListener = (event) => {
    const detail = 'detail' in event ? (event as CustomEvent<unknown>).detail : undefined
    const parsed = extractCreditsDetail(detail)
    if (parsed.next !== null) applyBalance(parsed.next, parsed.prev)
  }

  return {
    start() {
      if (started || win === null) return
      started = true
      win.addEventListener('blur', onBlur)
      win.addEventListener('focus', onFocus)
      win.addEventListener(CREDITS_HYDRATED_EVENT, onHydrated)
    },
    stop() {
      if (!started || win === null) return
      started = false
      win.removeEventListener('blur', onBlur)
      win.removeEventListener('focus', onFocus)
      win.removeEventListener(CREDITS_HYDRATED_EVENT, onHydrated)
    },
    markBlurred,
    hydrate,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export function useBillingFocusHydration(
  initialAvailable?: number | null,
  options?: Omit<D97BillingHydratorOptions, 'initialAvailable'>,
): D97BillingHydrationSnapshot {
  const optionsRef = useRef(options)
  optionsRef.current = options
  const hydratorRef = useRef<D97BillingFocusHydrator | null>(null)
  if (hydratorRef.current === null) {
    hydratorRef.current = createBillingFocusHydrator({
      initialAvailable: initialAvailable ?? null,
      ...(options?.readAvailableCredits === undefined ? {} : { readAvailableCredits: () => optionsRef.current?.readAvailableCredits?.() ?? null }),
      ...(options?.onDelta === undefined ? {} : { onDelta: (d, n, m) => optionsRef.current?.onDelta?.(d, n, m) }),
      ...(options?.targetWindow === undefined ? {} : { targetWindow: options.targetWindow }),
    })
  }
  const [snap, setSnap] = useState<D97BillingHydrationSnapshot>(() => hydratorRef.current!.getSnapshot())

  useEffect(() => {
    const hydrator = hydratorRef.current!
    const unsubscribe = hydrator.subscribe(setSnap)
    hydrator.start()
    return () => {
      unsubscribe()
      hydrator.stop()
    }
  }, [])

  useEffect(() => {
    if (initialAvailable !== undefined && initialAvailable !== null && hydratorRef.current !== null) {
      const current = hydratorRef.current.getSnapshot().availableCredits
      if (current === null) void hydratorRef.current.hydrate(initialAvailable)
    }
  }, [initialAvailable])

  return snap
}
