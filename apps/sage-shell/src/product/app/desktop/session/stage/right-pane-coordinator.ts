import { useCallback, useEffect, useRef, useState } from 'react'

import type { DesktopArtifacts } from '../../client/client.js'
import type { DesktopSubRuns } from '../../lifecycle-actions.js'
import type { ArtifactStageKind, ArtifactStageRequest } from '../artifact-stage-pane.js'
import type { DesktopToolResults } from '../session.js'
import { artifactKindLabel } from '../session-copy.js'
import { resolveStageAdapterHeader } from './artifact-stage-adapters.js'

export type RightPaneSlot =
  | 'none'
  | 'artifact-stage'
  | 'side-chat'
  | 'detail-drawer'
  | 'legacy-preview'
  | 'artifact-rail'

export const RIGHT_PANE_CLAIM_EVENT = 'sage:right-pane-claim'
export const NATIVE_CONTEXT_ACTION_EVENT = 'sage:native-context-action'
export const STAGE_OPEN_EVENT = 'sage:open-artifact-stage'
export const STAGE_CHANGE_EVENT = 'sage:stage-open-change'

const STAGE_KINDS: ReadonlySet<string> = new Set<ArtifactStageKind>([
  'companion-browser',
  'parallel-subruns',
  'artifact',
  'workbench-a08f',
  'workbench-a08e',
  'workbench-a08c',
  'workbench-a08d',
  'workbench-s23',
  'workbench-deliverable',
  'multimodal-stage',
])

export function isKnownStageKind(raw: string | null | undefined): raw is ArtifactStageKind {
  return typeof raw === 'string' && STAGE_KINDS.has(raw)
}

export function readStageModeFromSearch(search: string): ArtifactStageKind | null {
  const raw = new URLSearchParams(search).get('stageMode')
  return isKnownStageKind(raw) ? raw : null
}

export function readExplicitStageMode(): ArtifactStageKind | null {
  const g = globalThis as { readonly __SAGE_STAGE_MODE__?: string }
  if (isKnownStageKind(g.__SAGE_STAGE_MODE__)) return g.__SAGE_STAGE_MODE__
  if (typeof window === 'undefined') return null
  return readStageModeFromSearch(window.location.search)
}

export function isUnstagedFixtureHarness(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('mode') === 'fixture' && readExplicitStageMode() === null
}

export function defaultStageRequestForKind(kind: ArtifactStageKind, fallbackArtifactTitle?: string): ArtifactStageRequest {
  const header = resolveStageAdapterHeader(kind, fallbackArtifactTitle)
  return {
    kind,
    title: header.title,
    subtitle: header.subtitle,
    summary: kind === 'companion-browser'
      ? '在右侧舞台实时观察或接管页面'
      : kind === 'parallel-subruns'
        ? '实时追踪各子分支执行进度与收敛状态'
        : '在右侧舞台查看完整宽幅内容',
  }
}

export function syncShellStageAttrs(open: boolean): void {
  if (typeof document === 'undefined') return
  const targets = new Set<Element>()
  const primary = document.querySelector('.sage-desktop')
  const compat = document.querySelector('.desktop-shell')
  if (primary !== null) targets.add(primary)
  if (compat !== null) targets.add(compat)
  for (const el of targets) {
    el.classList.toggle('is-stage-open', open)
    el.setAttribute('data-stage-open', open ? 'true' : 'false')
  }
}

export interface RightPaneClaimDetail {
  readonly slot: RightPaneSlot
  readonly sourceId: string
}

export function claimGlobalRightPane(slot: RightPaneSlot, sourceId = 'global'): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<RightPaneClaimDetail>(RIGHT_PANE_CLAIM_EVENT, {
    detail: { slot, sourceId },
  }))
}

export interface RightPaneCoordinator {
  getActive(): RightPaneSlot
  open(slot: RightPaneSlot): RightPaneSlot
  close(slot?: RightPaneSlot): RightPaneSlot
  subscribe(listener: (slot: RightPaneSlot) => void): () => void
  dispose(): void
}

let coordinatorSeq = 0

export function createRightPaneCoordinator(
  initial: RightPaneSlot = 'none',
  sourceId = `right-pane-${String(++coordinatorSeq)}`,
): RightPaneCoordinator {
  let active: RightPaneSlot = initial
  let disposed = false
  const listeners = new Set<(slot: RightPaneSlot) => void>()

  const notify = (): void => {
    for (const listener of listeners) listener(active)
  }

  const onExternalClaim = (event: Event): void => {
    if (disposed) return
    const detail = (event as CustomEvent<RightPaneClaimDetail | undefined>).detail
    if (detail === undefined || detail.sourceId === sourceId || detail.slot === 'none') return
    if (active !== 'none') {
      active = 'none'
      notify()
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener(RIGHT_PANE_CLAIM_EVENT, onExternalClaim)
  }

  return {
    getActive: () => active,
    open(slot: RightPaneSlot): RightPaneSlot {
      if (disposed) return active
      if (slot === 'none') return this.close()
      active = slot
      claimGlobalRightPane(slot, sourceId)
      notify()
      return active
    },
    close(slot?: RightPaneSlot): RightPaneSlot {
      if (disposed) return active
      if (slot !== undefined && active !== slot) return active
      if (active === 'none') return active
      active = 'none'
      notify()
      return active
    },
    subscribe(listener: (slot: RightPaneSlot) => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dispose(): void {
      disposed = true
      listeners.clear()
      if (typeof window !== 'undefined') {
        window.removeEventListener(RIGHT_PANE_CLAIM_EVENT, onExternalClaim)
      }
    },
  }
}

export function useRightPaneCoordinator(options?: {
  readonly initial?: RightPaneSlot | undefined
  readonly onExternalClose?: ((slot: RightPaneSlot) => void) | undefined
}): {
  readonly activeSlot: RightPaneSlot
  readonly claim: (slot: RightPaneSlot) => void
  readonly release: (slot?: RightPaneSlot) => void
} {
  const sourceIdRef = useRef<string>(`right-pane-hook-${String(++coordinatorSeq)}`)
  const [activeSlot, setActiveSlot] = useState<RightPaneSlot>(options?.initial ?? 'none')
  const onExternalCloseRef = useRef(options?.onExternalClose)
  onExternalCloseRef.current = options?.onExternalClose

  const claim = useCallback((slot: RightPaneSlot) => {
    setActiveSlot(slot)
    if (slot !== 'none') claimGlobalRightPane(slot, sourceIdRef.current)
  }, [])

  const release = useCallback((slot?: RightPaneSlot) => {
    setActiveSlot((prev) => (slot !== undefined && prev !== slot ? prev : 'none'))
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onClaim = (event: Event) => {
      const detail = (event as CustomEvent<RightPaneClaimDetail | undefined>).detail
      if (detail === undefined || detail.sourceId === sourceIdRef.current || detail.slot === 'none') return
      setActiveSlot('none')
      onExternalCloseRef.current?.(detail.slot)
    }
    window.addEventListener(RIGHT_PANE_CLAIM_EVENT, onClaim)
    return () => window.removeEventListener(RIGHT_PANE_CLAIM_EVENT, onClaim)
  }, [])

  return { activeSlot, claim, release }
}

export interface NativeContextActionDetail {
  readonly action?: string | undefined
  readonly text?: string | undefined
}

export function useNativeContextActionListener(handlers: {
  readonly onSideChatSelection: (text: string) => void
  readonly onSaveLongTermMemory: (text: string) => void
}): void {
  const ref = useRef(handlers)
  ref.current = handlers

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onAction = (event: Event) => {
      const detail = (event as CustomEvent<NativeContextActionDetail | undefined>).detail
      const text = typeof detail?.text === 'string' ? detail.text.trim() : ''
      if (text === '') return
      if (detail?.action === 'side-chat-selection') ref.current.onSideChatSelection(text)
      else if (detail?.action === 'save-long-term-memory') ref.current.onSaveLongTermMemory(text)
    }
    window.addEventListener(NATIVE_CONTEXT_ACTION_EVENT, onAction)
    return () => window.removeEventListener(NATIVE_CONTEXT_ACTION_EVENT, onAction)
  }, [])
}

export interface StageArtifactTabItem {
  readonly id: string
  readonly label: string
  readonly request: ArtifactStageRequest
}

export function deriveStageTabId(req: ArtifactStageRequest): string {
  if (req.kind === 'artifact') return `artifact:${req.artifactId ?? req.title}`
  return `${req.kind}:${req.title}`
}

export function upsertStageArtifactTab(
  tabs: readonly StageArtifactTabItem[],
  req: ArtifactStageRequest,
): readonly StageArtifactTabItem[] {
  const id = deriveStageTabId(req)
  const label = req.kind === 'artifact'
    ? (req.title.trim() !== '' ? req.title.trim() : resolveStageAdapterHeader(req.kind, req.title).tabLabel)
    : resolveStageAdapterHeader(req.kind, req.title).tabLabel
  const idx = tabs.findIndex((t) => t.id === id)
  if (idx >= 0) {
    const existing = tabs[idx]!
    if (existing.request === req && existing.label === label) return tabs
    const next = [...tabs]
    next[idx] = { id, label, request: req }
    return next
  }
  return [...tabs, { id, label, request: req }]
}

export interface DiscoverStageTabsInput {
  readonly activeRequest: ArtifactStageRequest | null
  readonly artifacts?: DesktopArtifacts | undefined
  readonly subRuns: DesktopSubRuns | null
  readonly companionBrowserEnabled: boolean
  readonly companionInitialUrl?: string | undefined
  readonly toolResults?: DesktopToolResults | null | undefined
}

const WORKBENCH_CARD_MAP: Readonly<Record<string, ArtifactStageKind>> = {
  'deterministic-calculator': 'workbench-a08f',
  'store-sentiment': 'workbench-a08e',
  'commerce-diagnostics': 'workbench-a08c',
  'market-insights': 'workbench-a08d',
  'content-review': 'workbench-s23',
  'deliverable-view': 'workbench-deliverable',
}

export function discoverStageArtifactTabs(
  existing: readonly StageArtifactTabItem[],
  input: DiscoverStageTabsInput,
): readonly StageArtifactTabItem[] {
  let next = existing
  if (input.toolResults?.state === 'read') {
    for (const result of input.toolResults.results) {
      if (result.state !== 'read' || result.businessCard === undefined) continue
      const stageKind = WORKBENCH_CARD_MAP[result.businessCard.kind]
      if (stageKind === undefined) continue
      const header = resolveStageAdapterHeader(stageKind)
      next = upsertStageArtifactTab(next, { kind: stageKind, title: header.title, subtitle: header.subtitle })
    }
  }
  if (input.companionBrowserEnabled) {
    const header = resolveStageAdapterHeader('companion-browser')
    next = upsertStageArtifactTab(next, {
      kind: 'companion-browser',
      title: header.title,
      subtitle: header.subtitle,
      summary: input.companionInitialUrl ?? 'https://sellercentral.amazon.com/',
    })
  }
  if (input.subRuns?.state === 'read' && input.subRuns.subRuns.length > 0) {
    const header = resolveStageAdapterHeader('parallel-subruns')
    next = upsertStageArtifactTab(next, { kind: 'parallel-subruns', title: header.title, subtitle: header.subtitle })
  }
  if (input.artifacts?.state === 'read') {
    for (const card of input.artifacts.cards) {
      next = upsertStageArtifactTab(next, {
        kind: 'artifact',
        title: card.name,
        subtitle: artifactKindLabel(card.kind) ?? '文件',
        summary: card.preflight?.summary ?? (card.state === 'ready' ? '可实时预览交付内容' : '文件状态更新中'),
        artifactId: card.artifactId,
      })
    }
  }
  if (input.activeRequest !== null) {
    next = upsertStageArtifactTab(next, input.activeRequest)
  }
  return next
}

export function useStageArtifactTabs(
  input: DiscoverStageTabsInput & { readonly matterRef?: string | undefined },
): {
  readonly tabs: readonly StageArtifactTabItem[]
  readonly activeTabId: string | null
} {
  const key = input.matterRef ?? ''
  const [state, setState] = useState<{ readonly key: string; readonly tabs: readonly StageArtifactTabItem[] }>(() => ({
    key,
    tabs: discoverStageArtifactTabs([], input),
  }))

  useEffect(() => {
    setState((prev) => {
      const base = prev.key === key ? prev.tabs : []
      const next = discoverStageArtifactTabs(base, input)
      if (prev.key === key && next === prev.tabs) return prev
      return { key, tabs: next }
    })
  }, [
    key,
    input.activeRequest,
    input.artifacts,
    input.subRuns,
    input.companionBrowserEnabled,
    input.companionInitialUrl,
    input.toolResults,
  ])

  const effectiveTabs = state.key === key ? state.tabs : discoverStageArtifactTabs([], input)
  const activeTabId = input.activeRequest === null ? null : deriveStageTabId(input.activeRequest)
  return { tabs: effectiveTabs, activeTabId }
}

/** Handles window sage:native-context-action for SessionView while keeping session-view.tsx compact. */
export function dispatchSessionNativeContextAction(
  kind: 'side-chat-selection' | 'save-long-term-memory',
  text: string,
  deps: {
    readonly hasMatterSideChats: boolean
    readonly onOpenSideChatWithText: (text: string) => void
    readonly onSuggest?: ((text: string, forceAppend?: boolean) => void) | undefined
    readonly saveMemory: (content: string) => Promise<{ readonly state: string; readonly code?: string | null }>
    readonly onNote: (note: string) => void
    readonly explainError: (prefix: string, code: string) => string
  },
): void {
  if (kind === 'side-chat-selection') {
    if (deps.hasMatterSideChats) deps.onOpenSideChatWithText(text)
    else deps.onSuggest?.(`> 引用选区：${text.slice(0, 160)}\n\n`, true)
    return
  }
  const content = text.replace(/\s+/gu, ' ').trim().slice(0, 480)
  if (content === '') return
  void deps.saveMemory(content).then((out) => {
    deps.onNote(out.state === 'saved' ? '已存为长期记忆。' : deps.explainError('写入长期记忆未完成', out.code ?? 'memory-store-unavailable'))
  }).catch(() => {
    deps.onNote('写入长期记忆请求失败，请稍后重试。')
  })
}
