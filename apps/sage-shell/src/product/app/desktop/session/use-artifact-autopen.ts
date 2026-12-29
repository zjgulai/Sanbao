import { useCallback, useEffect, useRef, useState } from 'react'

import type { DesktopArtifacts } from '../client/client.js'

/**
 * CUX-07 (ADR-0585 §5 S6): per-session in-memory auto-preview guard.
 * Automatically triggers `onAutoOpen(artifactId)` on the first `ready` deliverable card per
 * `matterRef`. Once the user manually closes the right rail for that session, further state
 * updates never pop it back open. Memory-only, never persisted across app restarts.
 */

export interface ArtifactAutopenOptions {
  readonly matterRef?: string | null
  readonly artifacts?: DesktopArtifacts
  readonly onAutoOpen?: (artifactId: string) => void
  readonly suppressed?: boolean
}

export interface ArtifactAutopenResult {
  readonly autoOpenedArtifactId: string | null
  readonly manuallyClosed: boolean
  readonly markManuallyClosed: () => void
}

interface AutopenSessionState {
  autoOpenedArtifactId: string | null
  manuallyClosed: boolean
}

const sessionAutopenState = new Map<string, AutopenSessionState>()

function firstReadyArtifactId(artifacts?: DesktopArtifacts): string | null {
  if (artifacts?.state !== 'read') return null
  const ready = artifacts.cards.find((card) => card.state === 'ready')
  return ready === undefined ? null : ready.artifactId
}

export function useArtifactAutopen({
  matterRef,
  artifacts,
  onAutoOpen,
  suppressed = false,
}: ArtifactAutopenOptions): ArtifactAutopenResult {
  const normalizedRef = typeof matterRef === 'string' ? matterRef.trim() : ''
  const anonymousEntryRef = useRef<AutopenSessionState>({
    autoOpenedArtifactId: null,
    manuallyClosed: false,
  })
  const onAutoOpenRef = useRef(onAutoOpen)
  onAutoOpenRef.current = onAutoOpen
  const [, bumpVersion] = useState(0)

  const readEntry = (): AutopenSessionState => {
    if (normalizedRef === '') return anonymousEntryRef.current
    const existing = sessionAutopenState.get(normalizedRef)
    if (existing !== undefined) return existing
    const created: AutopenSessionState = { autoOpenedArtifactId: null, manuallyClosed: false }
    sessionAutopenState.set(normalizedRef, created)
    return created
  }

  const readyId = firstReadyArtifactId(artifacts)
  const entry = readEntry()

  useEffect(() => {
    if (suppressed) return
    const current = readEntry()
    if (readyId !== null && !current.manuallyClosed && current.autoOpenedArtifactId === null) {
      current.autoOpenedArtifactId = readyId
      bumpVersion((tick) => tick + 1)
      onAutoOpenRef.current?.(readyId)
    }
  }, [normalizedRef, readyId, suppressed])

  const markManuallyClosed = useCallback(() => {
    const current = readEntry()
    if (!current.manuallyClosed) {
      current.manuallyClosed = true
      bumpVersion((tick) => tick + 1)
    }
  }, [normalizedRef])

  return {
    autoOpenedArtifactId: entry.autoOpenedArtifactId,
    manuallyClosed: entry.manuallyClosed,
    markManuallyClosed,
  }
}
