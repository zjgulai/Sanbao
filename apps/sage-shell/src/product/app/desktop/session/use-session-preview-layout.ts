import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { SAGE_PREVIEW_PANEL_WIDTH } from '../../../contracts.js'
import type { DesktopArtifacts } from '../client/client.js'
import { claimGlobalRightPane } from './stage/right-pane-coordinator.js'

export interface UseSessionPreviewLayoutInput {
  readonly artifacts?: DesktopArtifacts | undefined
  readonly matterRef?: string | undefined
  readonly railClosed: boolean
  readonly setRailClosed: (value: boolean | ((prev: boolean) => boolean)) => void
  readonly openRailOrchestrationTick: number
  readonly stageOpen?: boolean | undefined
}

export interface SessionPreviewLayoutState {
  readonly previewActive: boolean
  readonly previewSingle: boolean
  readonly previewLayoutRef: RefObject<HTMLDivElement | null>
  readonly previewToolbarRef: RefObject<HTMLDivElement | null>
}

export function useSessionPreviewLayout({
  artifacts,
  matterRef,
  railClosed,
  setRailClosed,
  openRailOrchestrationTick,
  stageOpen = false,
}: UseSessionPreviewLayoutInput): SessionPreviewLayoutState {
  const previewActive = !stageOpen && artifacts !== undefined && (artifacts.preview.state === 'opening' || artifacts.preview.state === 'ready')
  const previewExpanded = artifacts?.preview.state === 'ready' && artifacts.preview.expanded === true
  const previewLayout = useRef<HTMLDivElement>(null)
  const previewToolbar = useRef<HTMLDivElement>(null)
  const previewFocus = useRef<{ node: HTMLElement | null; matterRef: string | undefined } | null>(null)
  const previewWasSingle = useRef(false)
  const [previewFits, setPreviewFits] = useState(false)
  const previewSingle = previewActive && (previewExpanded || !previewFits)

  useLayoutEffect(() => {
    const page = previewLayout.current?.closest('.session-page')
    if (previewActive && previewFocus.current === null) {
      previewFocus.current = { node: document.activeElement instanceof HTMLElement ? document.activeElement : null, matterRef }
    }
    if (previewSingle) {
      const active = document.activeElement
      if (active instanceof HTMLElement && page?.contains(active) && !previewToolbar.current?.contains(active) && !active.closest('.session-header')) {
        previewFocus.current = { node: active, matterRef }
        previewToolbar.current?.querySelector<HTMLButtonElement>('button')?.focus()
      }
    } else if (!previewActive || previewWasSingle.current) {
      const previous = previewFocus.current
      const active = document.activeElement
      if (previous !== null && previous.matterRef === matterRef && (active === document.body || (active instanceof Node && previewToolbar.current?.contains(active)))) {
        const node = previous.node
        if (node?.isConnected && node.getClientRects().length > 0 && !node.closest('[inert]')) node.focus()
        else page?.querySelector<HTMLButtonElement>('.side-panel-toggle')?.focus()
      }
      if (!previewActive) previewFocus.current = null
    }
    previewWasSingle.current = previewSingle
  }, [previewActive, previewSingle, matterRef])

  useEffect(() => {
    if (!previewActive || previewLayout.current === null || typeof ResizeObserver === 'undefined') return
    const layout = previewLayout.current
    const measurePreviewSpace = () => {
      const railWidth = railClosed ? 0 : 300
      setPreviewFits(layout.getBoundingClientRect().width >= SAGE_PREVIEW_PANEL_WIDTH + railWidth + 360)
    }
    measurePreviewSpace()
    const observer = new ResizeObserver(measurePreviewSpace)
    observer.observe(layout)
    return () => observer.disconnect()
  }, [previewActive, railClosed])

  useEffect(() => {
    if (previewActive) {
      setRailClosed(false)
      claimGlobalRightPane('legacy-preview', 'preview-layout')
    }
  }, [previewActive, setRailClosed])
  useEffect(() => { if (openRailOrchestrationTick > 0) setRailClosed(false) }, [openRailOrchestrationTick, setRailClosed])

  return {
    previewActive,
    previewSingle,
    previewLayoutRef: previewLayout,
    previewToolbarRef: previewToolbar,
  }
}
