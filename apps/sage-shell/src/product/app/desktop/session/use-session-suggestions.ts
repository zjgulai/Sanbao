import { useEffect, useRef, useState } from 'react'

import { fetchSessionSuggestions } from './session-transport.js'

/**
 * CUX-14 (ADR-0585 §6 #12 / B4): fetches at most one follow-up suggestion set per
 * completed turn via POST /.sage/session/suggestions when enabled, no pending dock
 * blocks the composer, and no caller-supplied suggestions override it.
 */
export interface UseSessionSuggestionsOptions {
  readonly enabled: boolean
  readonly matterRef?: string | undefined
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly runSeq: number | null
  readonly turn: number | null
  readonly streamBroken: boolean
  readonly hasPendingDock: boolean
  readonly hasExternalSuggestions: boolean
}

export function useSessionSuggestions(options: UseSessionSuggestionsOptions): readonly string[] | undefined {
  const [items, setItems] = useState<readonly string[] | undefined>(undefined)
  const fetchedKeysRef = useRef<Set<string>>(new Set())

  const turnKey = options.matterRef !== undefined && options.runSeq !== null && options.turn !== null
    ? `${options.matterRef}:${String(options.runSeq)}:${String(options.turn)}`
    : null

  useEffect(() => {
    if (!options.enabled) {
      setItems(undefined)
      return
    }
    if (options.hasExternalSuggestions || options.streamBroken || options.hasPendingDock) return
    if (options.execution !== 'idle' || options.lastTurnEnd !== 'completed') return
    if (turnKey === null || options.runSeq === null) return
    if (fetchedKeysRef.current.has(turnKey)) return
    fetchedKeysRef.current.add(turnKey)

    let settled = false
    const abort = new AbortController()
    void fetchSessionSuggestions({ runSeq: options.runSeq }, abort.signal).then((next) => {
      if (abort.signal.aborted) return
      settled = true
      setItems(next !== null && next.length > 0 ? next : undefined)
    })
    return () => {
      abort.abort()
      if (!settled) fetchedKeysRef.current.delete(turnKey)
    }
  }, [
    options.enabled,
    options.hasExternalSuggestions,
    options.streamBroken,
    options.hasPendingDock,
    options.execution,
    options.lastTurnEnd,
    options.runSeq,
    turnKey,
  ])

  useEffect(() => {
    setItems(undefined)
  }, [options.matterRef])

  useEffect(() => {
    if (options.execution === 'executing') setItems(undefined)
  }, [options.execution])

  return options.enabled ? items : undefined
}
