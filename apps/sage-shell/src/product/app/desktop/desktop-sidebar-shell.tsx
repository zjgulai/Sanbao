import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { DesktopMatterListItem, DesktopWorkspaceEntry } from './client/client.js'
import type { MatterAdminActionResult } from './matter/matter-admin-actions.js'
import { formatRelativeTime } from './ui/relative-time.js'
import type { WorkspaceMutationRequest } from '../../../appservice/contracts.js'
import type { DesktopWorkspaceMutationOutcome } from './workspace/workspace-mutations.js'
import type { Page } from './desktop-home-content.js'
import type { DevicePreferencesController } from './settings/device-preferences.js'
import type { SettingsNavPaneId } from './settings/settings-nav-schema.js'
import { Icon } from './ui/icons.js'
import { MenuSurface } from './ui/menu-surface.js'
import type { DesktopAppUpdaterStatus } from './client/client-readout-parsers.js'
import type { DesktopReadState } from './session/session-controller.js'
import { consumeUiChromeRecoveryField, schedulePersistUiSessionPatch, writeUiChromeRecoveryBag } from './session/session-window-bag.js'
import { useDesktopCopy } from './ui/i18n.js'
import { explainRefusal } from './ui/reason-copy.js'
import { SidebarNavGroups, type SidebarNavItemSpec } from './ui/sidebar-nav-groups.js'
import { attentionBadgeForMatter, SidebarAttention, type DesktopAttentionItem, type DesktopAttentionSummary } from './ui/sidebar-attention.js'
import { AccountEntry, type DesktopAccountState } from './ui/sidebar-account-entry.js'
import type { DesktopMonitorSummary } from './ui/sidebar-usage-entry.js'
import { NO_SIDEBAR_OVERLAY, SidebarOverlayDialogs, type SidebarOverlay } from './ui/sidebar-overlay-dialogs.js'
import { resolveMatterSubAgents, SidebarSubAgentTree, type SidebarSubAgentEntry } from './ui/sidebar-subagent-tree.js'
import type { DesktopSubRun } from './lifecycle-actions.js'
import { workspaceGlyph, workspaceTone } from './workspace/workspace-appearance.js'

export { AccountEntry, type DesktopAccountState } from './ui/sidebar-account-entry.js'
export { UsageEntry, type DesktopMonitorSummary } from './ui/sidebar-usage-entry.js'

// ADR-0589 D1 / SUI-05 (restoring ADR-0491 D4 two-group IA, superseding ADR-0542 BR-05 flat order):
// 搜索 stays ungrouped under 新任务; 「工作」 is the matter lifecycle (工作流 / 进行中 / 收件 / 成果);
// 「资源」 holds tools & assets (专家 / 知识中心 / 扩展 / 自动化). 新任务 lives above this list.
// ADR-0653 D2 (2026-12-12): 工作流 leads the 工作 group, per the Stitch SageOS 2.7 contract.
// The stitch-surface-alignment gate verifies both order and group membership from this array.
const navigation = [
  { label: '搜索', icon: 'search', group: null },
  { label: '工作流', icon: 'fork', group: 'work' },
  { label: '进行中', icon: 'progress', group: 'work' },
  { label: '收件', icon: 'bell', group: 'work' },
  { label: '成果', icon: 'check', group: 'work' },
  { label: '专家', icon: 'expert', group: 'resources' },
  { label: '知识中心', icon: 'book', group: 'resources' },
  { label: '扩展', icon: 'puzzle', group: 'resources' },
  { label: '自动化', icon: 'clock', group: 'resources' },
] as const

export function ReadStatus({ state, retry, busy }: { readonly state: DesktopReadState; readonly retry: () => void; readonly busy: boolean }): ReactNode {
  const copy = useDesktopCopy()
  if (state.kind === 'read' && state.runtime.status === 'ready') return null
  let content: ReactNode
  switch (state.kind) {
    case 'loading': content = <><strong>{copy.shell.statusLoadingTitle}</strong><span>{copy.shell.statusLoadingHint}</span></>; break
    case 'blocked': content = state.code === 'projection-read-stale'
      ? <><strong>{copy.shell.statusStaleTitle}</strong><span>{copy.shell.statusStaleHint}</span></>
      : state.code.startsWith('identity')
        ? <><strong>{copy.shell.statusSignedOutTitle}</strong><span data-reason={state.code}>{copy.shell.statusSignedOutHint}</span></>
        : <><strong>{copy.shell.statusBlockedTitle}</strong><span data-reason={state.code}>{copy.shell.statusBlockedHint}</span></>; break
    case 'unavailable': content = <><strong>{copy.shell.statusUnavailableTitle}</strong><span>{copy.shell.statusUnavailableHint}</span></>; break
    case 'read': content = <><strong>服务状态：{({ ready: '已连接', recovering: '恢复中', unavailable: '未连接' } as const)[state.runtime.status]}</strong><span>{state.runtime.message}</span></>; break
  }
  return <section className="desktop-read" data-desktop-read={state.kind} aria-label="服务状态">
    <div id="desktop-read-status" role="status" aria-live="polite">{content}</div>
    <button id="desktop-read-retry" className="text-button" aria-label="重试连接" disabled={busy || state.kind === 'loading'} onClick={retry}>{copy.common.retry}</button>
  </section>
}

type WorkspaceSummaryCard = { readonly bound: true; readonly workspaceId: string; readonly title: string; readonly path: string } | { readonly bound: false }

/** Frame 03 workspace tree: icon'd rows are workspaces, plain rows are their matters; matters
 *  without a workspace link collect under the 未关联工作区 bucket. `undefined` input means the
 *  matter list was not read — callers keep the single bound-workspace row fallback. */
export interface SidebarMatterGroup {
  readonly key: string
  readonly label: string
  readonly items: readonly DesktopMatterListItem[]
  /** ADR-0491 D5 follow-up: the workspace's saved display facts, looked up from the
   *  workspace-follow projection; absent when the workspace read is unavailable or the
   *  group is the 未关联工作区 bucket — the row then keeps the plain folder glyph. */
  readonly icon?: string
  readonly color?: string
}
/** Figma 备注帧 25 任务行交互的真实写路径：rename/archive 走 matter-admin 单条动作，
 *  pin/unpin/mark-read/mark-unread 走同一路由的 batch 动词（单目标），move 走 matter/link
 *  的 link+set-default 组合（与 quick-start 同一语义——默认工作区即分组依据，旧关联保留）。
 *  未提供 onMatterAction 时右键菜单、双击重命名与悬停归档钮都不渲染。 */
export type SidebarMatterAction =
  | { readonly op: 'rename', readonly matterRef: string, readonly title: string }
  | { readonly op: 'archive', readonly matterRef: string, readonly ground: 'completed' | 'stopped' }
  | { readonly op: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', readonly matterRef: string }
  | { readonly op: 'move', readonly matterRef: string, readonly workspaceRef: string | null, readonly fromWorkspaceRef: string | null }
const TREE_GROUP_VISIBLE = 3
export function sidebarMatterGroups(
  items: readonly DesktopMatterListItem[],
  workspaces?: readonly Pick<DesktopWorkspaceEntry, 'workspaceId' | 'icon' | 'color'>[],
): readonly SidebarMatterGroup[] {
  const groups = new Map<string, { label: string; items: DesktopMatterListItem[] }>()
  for (const item of items) {
    if (item.lifecycle !== 'active') continue
    const key = item.workspaceRef ?? '__unassigned__'
    const label = item.workspaceRef === null ? '未关联工作区' : (item.workspaceTitle ?? item.workspaceRef)
    const group = groups.get(key) ?? { label, items: [] }
    group.items.push(item)
    groups.set(key, group)
  }
  const meta = new Map((workspaces ?? []).map(entry => [entry.workspaceId, entry]))
  return [...groups.entries()].map(([key, group]) => {
    const entry = key === '__unassigned__' ? undefined : meta.get(key)
    return {
      key, label: group.label, items: group.items,
      ...(entry?.icon === undefined ? {} : { icon: entry.icon }),
      ...(entry?.color === undefined ? {} : { color: entry.color }),
    }
  })
}

// T03: the home card shows the real bound workspace only when the read itself proves every step:
// an active context, a read link state carrying a default link for that matter, and that workspace
// present in the list. Any other shape keeps the honest "not yet read" wording — no inference.
export function workspaceSummaryOf(state: DesktopReadState): WorkspaceSummaryCard {
  if (state.kind !== 'read') return { bound: false }
  const { activeContext, matterLinks, workspaces } = state
  if (activeContext?.state !== 'active' || matterLinks?.state !== 'read' || workspaces?.state !== 'read') return { bound: false }
  const link = matterLinks.links.find(item => item.matterRef === activeContext.matterId && item.isDefault)
  if (link === undefined || link.workspaceRef !== activeContext.workspaceRef) return { bound: false }
  const entry = workspaces.entries.find(item => item.workspaceId === activeContext.workspaceRef)
  return entry === undefined ? { bound: false } : { bound: true, workspaceId: entry.workspaceId, title: entry.title, path: entry.path }
}

export function Sidebar({ page, hasActiveMatter, navigate, account, preferences, workspaceId, workspaceTitle, searchTrigger, monitor, diagnostics, inboxCount, inProgressCount, attention, onSelectAttention, onOpenUsage, onOpenSettingsPane, matterGroups, onOpenMatter, onOpenWorkspace, onWorkspaceMutate, onMatterAction, onMatterBatch, onNewInWorkspace, subRunsByMatter, onOpenSubRun }: { readonly page: Page; /** Wave U2: when a workspace matter session is active, suppress nav active highlight for single-active mutual exclusion. */ readonly hasActiveMatter?: boolean; readonly navigate: (page: Page) => void; readonly account: DesktopAccountState; readonly preferences: DevicePreferencesController; readonly workspaceId?: string; /** P7-O3: the bound workspace's real title; undefined = not yet read (never the literal fallback). */ readonly workspaceTitle?: string; readonly searchTrigger?: RefObject<HTMLButtonElement | null>; readonly monitor?: DesktopMonitorSummary; readonly diagnostics?: { readonly appVersion?: string | null; readonly build?: { readonly distribution: string; readonly trialBuild: boolean } | null; readonly dataRoot?: string | null; readonly harnessVersion: string | null; readonly profileGeneration: string | null; readonly manifestSha256Short: string | null; readonly updater?: DesktopAppUpdaterStatus | undefined }; /** ADR-0438 D8: the 收件 badge is the待处理 total and the 进行中 badge is the in-progress count. Both are the SAME `matterList.counts` the workspace page shows — one source, so the two surfaces can never disagree. `null` = not read yet, which renders no badge rather than a fabricated 0. */ readonly inboxCount?: number | null; readonly inProgressCount?: number | null; readonly attention?: DesktopAttentionSummary | null; readonly onSelectAttention?: (item: DesktopAttentionItem) => void; readonly onOpenUsage?: () => void; readonly onOpenSettingsPane?: (pane: SettingsNavPaneId) => void; /** Frame 03 workspace tree; undefined = matter list unread (bound-workspace row fallback stays). */ readonly matterGroups?: readonly SidebarMatterGroup[]; readonly onOpenMatter?: (matterRef: string) => void; readonly onOpenWorkspace?: (workspaceId: string) => void
  /** Figma 24 「…」菜单的真实写路径：rename/delete 走 workspace/mutate；未提供时菜单不渲染。 */
  readonly onWorkspaceMutate?: (request: WorkspaceMutationRequest) => Promise<DesktopWorkspaceMutationOutcome>
  /** Figma 25 任务行交互：右键菜单/双击重命名/悬停归档/置顶分区的写路径；未提供时全部不渲染。 */
  readonly onMatterAction?: (action: SidebarMatterAction) => Promise<MatterAdminActionResult>
  /** Figma 24 工作区「…」菜单的批量动词（取消置顶/全部标为已读）：matter-admin batch 多目标；
   *  未提供时这两项不渲染，编辑/移除不受影响。 */
  readonly onMatterBatch?: (operation: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', targets: readonly string[]) => Promise<MatterAdminActionResult>
  /** F01 / Figma 24: 笔形按钮「在此工作区新建任务」（⌘⇧N）。 */
  readonly onNewInWorkspace?: (workspaceKey: string, label: string) => void
  /** Loop 01: optional 1-level sub-agent child sessions keyed by parent matterRef. */
  readonly subRunsByMatter?: Readonly<Record<string, readonly DesktopSubRun[]>>
  readonly onOpenSubRun?: (matterRef: string, subSessionId: string) => void
}): ReactNode {
  const [collapsed, setCollapsed] = useState(() => consumeUiChromeRecoveryField('sidebarCollapsed') ?? false)
  const [mobileExpanded, setMobileExpanded] = useState(false)
  const [stageOpen, setStageOpen] = useState(false)
  const [stageSidebarExpanded, setStageSidebarExpanded] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onStageChange = (event: Event) => {
      const open = (event as CustomEvent<{ readonly open?: boolean }>).detail?.open === true
      setStageOpen(open)
      if (!open) setStageSidebarExpanded(false)
    }
    window.addEventListener('sage:stage-open-change', onStageChange)
    return () => window.removeEventListener('sage:stage-open-change', onStageChange)
  }, [])
  useEffect(() => {
    if (typeof document === 'undefined') return
    const expanded = stageOpen && stageSidebarExpanded
    const shell = document.querySelector('.sage-desktop') ?? document.querySelector('.desktop-shell')
    shell?.classList.toggle('is-stage-sidebar-expanded', expanded)
  }, [stageOpen, stageSidebarExpanded])
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(() => new Set(consumeUiChromeRecoveryField('expandedSidebarGroups') ?? []))
  const chromeRef = useRef({ collapsed, expandedGroups })
  chromeRef.current = { collapsed, expandedGroups }
  const chromeMountedRef = useRef(false)
  useEffect(() => {
    if (!chromeMountedRef.current) { chromeMountedRef.current = true; return }
    schedulePersistUiSessionPatch({
      sidebarCollapsed: collapsed,
      expandedSidebarGroups: [...expandedGroups].slice(0, 24),
    })
  }, [collapsed, expandedGroups])
  useEffect(() => {
    if (typeof window === 'undefined') return
    const flushChrome = () => writeUiChromeRecoveryBag({
      sidebarCollapsed: chromeRef.current.collapsed,
      expandedSidebarGroups: [...chromeRef.current.expandedGroups],
    })
    window.addEventListener('pagehide', flushChrome)
    window.addEventListener('beforeunload', flushChrome)
    return () => {
      window.removeEventListener('pagehide', flushChrome)
      window.removeEventListener('beforeunload', flushChrome)
    }
  }, [])
  const [hoveredWs, setHoveredWs] = useState<string | null>(null)
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoverLeaveRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current)
    if (hoverLeaveRef.current !== null) clearTimeout(hoverLeaveRef.current)
  }, [])
  // UX-W3-4: mutually-exclusive sidebar overlay FSM — at most one menu or modal dialog can open.
  const [overlay, setOverlayState] = useState<SidebarOverlay>(NO_SIDEBAR_OVERLAY)
  const setOverlay = (next: SidebarOverlay | ((current: SidebarOverlay) => SidebarOverlay)) => {
    setHoveredWs(null)
    setOverlayState(next)
  }
  const wsMenu = overlay.kind === 'ws-menu' ? overlay.key : null
  const wsDialog = overlay.kind === 'ws-dialog' ? overlay : null
  const matterMenu = overlay.kind === 'matter-menu' ? overlay : null
  const matterDialog = overlay.kind === 'matter-dialog' ? overlay : null
  const [wsRenameTitle, setWsRenameTitle] = useState('')
  const [wsDialogBusy, setWsDialogBusy] = useState(false)
  const [wsDialogNote, setWsDialogNote] = useState('')
  const closeWsDialog = () => {
    const label = wsDialog?.label ?? null
    setOverlay(NO_SIDEBAR_OVERLAY); setWsDialogNote(''); setWsDialogBusy(false)
    if (label !== null) {
      const trigger = [...document.querySelectorAll<HTMLButtonElement>('button')]
        .find(node => node.getAttribute('aria-label') === `工作区 ${label} 操作`)
      trigger?.focus()
    }
  }
  const focusSidebarControl = (label: string) => {
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.focus()
  }
  const focusWorkspaceTrigger = (label: string) => {
    const trigger = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(node => node.getAttribute('aria-label') === `工作区 ${label} 操作`)
    trigger?.focus()
  }
  useEffect(() => {
    if (overlay.kind !== 'ws-menu' && overlay.kind !== 'matter-menu') return
    const outside = (event: Event) => {
      if (!(event.target instanceof Element)) return
      if (overlay.kind === 'ws-menu') {
        if (event.target.closest('.sidebar-tree-ws-menu') !== null) return
        const trigger = event.target.closest('[data-workspace-menu-key]')
        if (trigger !== null && trigger.getAttribute('data-workspace-menu-key') === overlay.key) return
        setOverlayState(NO_SIDEBAR_OVERLAY)
        return
      }
      if (!event.target.closest('.sidebar-tree-matter-menu')) setOverlayState(NO_SIDEBAR_OVERLAY)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [overlay])
  const submitWorkspaceMutation = async () => {
    if (onWorkspaceMutate === undefined || wsDialog === null) return
    setWsDialogBusy(true)
    setWsDialogNote('')
    const outcome = await onWorkspaceMutate(wsDialog.mode === 'rename'
      ? { kind: 'rename', workspaceId: wsDialog.key, title: wsRenameTitle.trim() }
      : { kind: 'delete', workspaceId: wsDialog.key })
    setWsDialogBusy(false)
    if (outcome.state === 'settled') {
      setOverlay(NO_SIDEBAR_OVERLAY); setWsDialogNote(''); setWsDialogBusy(false)
      if (outcome.mutation.kind === 'rename') focusWorkspaceTrigger(outcome.mutation.title)
      else focusSidebarControl('工作区')
      return
    }
    setWsDialogNote(outcome.state === 'refused'
      ? explainRefusal('无法修改工作区', outcome.code, '工作区没有改动。')
      : '还没收到确认结果，请刷新侧栏后再试，不要重复操作。')
  }
  const [matterRenameTitle, setMatterRenameTitle] = useState('')
  const [matterArchiveGround, setMatterArchiveGround] = useState<'completed' | 'stopped'>('completed')
  const [matterDialogBusy, setMatterDialogBusy] = useState(false)
  const [matterDialogNote, setMatterDialogNote] = useState('')
  const focusMatterRow = (title: string) => {
    const row = [...document.querySelectorAll<HTMLButtonElement>('button.sidebar-tree-matter')]
      .find(node => {
        const label = node.getAttribute('aria-label')
        return label === title || label?.startsWith(`${title}，`) === true
      })
    row?.focus()
  }
  const closeMatterDialog = () => {
    const title = matterDialog?.title ?? null
    setOverlay(NO_SIDEBAR_OVERLAY); setMatterDialogNote(''); setMatterDialogBusy(false)
    if (title !== null) focusMatterRow(title)
  }
  const openMatterMenu = (item: DesktopMatterListItem, event: { readonly clientX: number; readonly clientY: number; preventDefault: () => void }) => {
    if (item.matterRef === null || onMatterAction === undefined) return
    event.preventDefault()
    setOverlay({
      kind: 'matter-menu', matterRef: item.matterRef, title: item.title,
      pinned: item.pinned, unread: item.unread, workspaceRef: item.workspaceRef,
      x: Math.min(event.clientX, window.innerWidth - 220), y: Math.min(event.clientY, window.innerHeight - 340),
      moveOpen: false,
    })
  }
  const runWorkspaceBatch = (operation: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', items: readonly DesktopMatterListItem[], label: string) => {
    setOverlay(NO_SIDEBAR_OVERLAY)
    focusWorkspaceTrigger(label)
    const targets = items.filter((item) => item.matterRef !== null).map((item) => item.matterRef as string)
    if (onMatterBatch !== undefined && targets.length > 0) void onMatterBatch(operation, targets)
  }
  const runMatterBatch = (op: 'pin' | 'unpin' | 'mark-read' | 'mark-unread') => {
    const menu = matterMenu
    setOverlay(NO_SIDEBAR_OVERLAY)
    if (menu !== null) focusMatterRow(menu.title)
    if (menu !== null && onMatterAction !== undefined) void onMatterAction({ op, matterRef: menu.matterRef })
  }
  const openMatterDialog = (mode: 'rename' | 'archive') => {
    const menu = matterMenu
    if (menu === null) return
    setMatterRenameTitle(menu.title)
    setMatterArchiveGround('completed')
    setMatterDialogNote('')
    setOverlay({ kind: 'matter-dialog', mode, matterRef: menu.matterRef, title: menu.title })
  }
  const pickMatterMove = (workspaceRef: string | null) => {
    const menu = matterMenu
    setOverlay(NO_SIDEBAR_OVERLAY)
    if (menu !== null) focusMatterRow(menu.title)
    if (menu !== null && onMatterAction !== undefined) {
      void onMatterAction({ op: 'move', matterRef: menu.matterRef, workspaceRef, fromWorkspaceRef: menu.workspaceRef })
    }
  }
  const submitMatterDialog = async () => {
    if (onMatterAction === undefined || matterDialog === null) return
    setMatterDialogBusy(true)
    setMatterDialogNote('')
    const result = await onMatterAction(matterDialog.mode === 'rename'
      ? { op: 'rename', matterRef: matterDialog.matterRef, title: matterRenameTitle.trim() }
      : { op: 'archive', matterRef: matterDialog.matterRef, ground: matterArchiveGround })
    setMatterDialogBusy(false)
    if (result.ok) {
      const nextTitle = matterDialog.mode === 'rename' ? matterRenameTitle.trim() : null
      setOverlay(NO_SIDEBAR_OVERLAY)
      if (nextTitle !== null) focusMatterRow(nextTitle)
      else focusSidebarControl('全部任务')
      return
    }
    setMatterDialogNote(explainRefusal('操作没成功', result.code ?? 'unknown', '任务没有改动，请刷新侧栏核对。'))
  }
  // Frame 102: below 860 the sidebar is an icon rail; ⌘\ must widen it back to 256px. The page's
  // own ⌘\ handler leaves the narrow case to this component (it only clicks when >=860).
  useEffect(() => {
    const onNarrowToggle = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && hoveredWs !== null) { setHoveredWs(null); return }
      if (!(event.metaKey || event.ctrlKey) || event.key !== '\\') return
      if (window.innerWidth >= 860) return
      event.preventDefault()
      setMobileExpanded(value => !value)
    }
    window.addEventListener('keydown', onNarrowToggle)
    return () => window.removeEventListener('keydown', onNarrowToggle)
  }, [hoveredWs])
  const positive = (count: number | null | undefined): number | null => count !== undefined && count !== null && count > 0 ? count : null
  // 工作流 is a deterministic delivery entry: it never carries an unread badge (C1 / ADR-0652 D2).
  const navBadge = (label: string): number | null => label === '收件' ? positive(inboxCount) : label === '进行中' ? positive(inProgressCount) : null
  // Figma 25: 单击打开并标为已读（仅当投影 unread）；双击标题开重命名；右键开菜单；
  // 悬停把状态点让位给真实 updatedAt 与归档钮。draft 行（matterRef=null）不可交互。
  const renderMatterRow = (item: DesktopMatterListItem, showWorkspace = false) => {
    const openable = onOpenMatter !== undefined && item.matterRef !== null && item.lifecycle === 'active'
    const actionable = onMatterAction !== undefined && item.matterRef !== null
    const stamp = formatRelativeTime(item.updatedAt)
    const attnBadge = attentionBadgeForMatter(attention, item.matterRef)
    const isMenuOpen = matterMenu !== null && matterMenu.matterRef === item.matterRef
    const inlineSubAgents = (item as DesktopMatterListItem & { readonly subAgents?: readonly SidebarSubAgentEntry[] }).subAgents
    const subAgents = resolveMatterSubAgents(item.matterRef, subRunsByMatter, inlineSubAgents)
    return <div className="sidebar-tree-matter-group" key={item.itemId}>
      <div className="sidebar-tree-matter-wrap" data-menu-open={isMenuOpen ? 'true' : undefined}>
        <button type="button" className="sidebar-tree-matter" title={item.title}
          aria-label={attnBadge === null ? item.title : `${item.title}，${attnBadge.label}`} data-unread={item.unread ? 'true' : undefined}
          disabled={!openable}
          onClick={openable ? () => {
            if (item.unread && item.matterRef !== null && onMatterAction !== undefined) {
              void onMatterAction({ op: 'mark-read', matterRef: item.matterRef })
            }
            onOpenMatter(item.matterRef as string)
          } : undefined}
          onContextMenu={actionable ? (event) => openMatterMenu(item, event) : undefined}
          onKeyDown={actionable ? (event) => {
            if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            openMatterMenu(item, { clientX: rect.left + 16, clientY: rect.top + 16, preventDefault: () => undefined })
          } : undefined}
          onDoubleClick={actionable ? (event) => {
            if (!(event.target instanceof Element) || event.target.closest('.sidebar-tree-matter-title') === null) return
            setMatterRenameTitle(item.title)
            setMatterDialogNote('')
            setOverlay({ kind: 'matter-dialog', mode: 'rename', matterRef: item.matterRef as string, title: item.title })
          } : undefined}>
          <span className={`sidebar-tree-dot ${item.partition === 'in-progress' ? 'live' : ''}`} aria-hidden="true" />
          <span className="sidebar-tree-matter-title">{item.title}</span>
          <span className="sidebar-row-slot sidebar-matter-rest">
            {attnBadge !== null
              ? <span className="sidebar-attention-badge" data-attention-kind={attnBadge.kind}>{attnBadge.label}</span>
              : showWorkspace && item.workspaceTitle !== null
                ? <span className="sidebar-tree-ws-tag">{item.workspaceTitle}</span>
                : stamp !== null
                  ? <span className="sidebar-tree-time" aria-hidden="true" title={item.updatedAt}>{stamp}</span>
                  : null}
          </span>
        </button>
        {actionable && item.lifecycle === 'active'
          ? <button type="button" className="icon-button sidebar-tree-archive" aria-label={`任务 ${item.title} 操作`} title={`任务 ${item.title} 操作`}
              aria-haspopup="menu" aria-expanded={isMenuOpen}
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect()
                openMatterMenu(item, { clientX: rect.left, clientY: rect.bottom + 4, preventDefault: () => event.preventDefault() })
              }}><Icon name="more" size={16} /></button>
          : null}
      </div>
      <SidebarSubAgentTree
        parentRef={item.matterRef}
        parentTitle={item.title}
        entries={subAgents}
        {...(onOpenSubRun === undefined ? {} : { onOpenSubRun })}
        {...(onOpenMatter === undefined ? {} : { onOpenMatter })}
      />
    </div>
  }
  const activeNavPage: Page | null = hasActiveMatter === true ? null : page
  const sidebarClassName = [
    'product-sidebar',
    collapsed && !stageOpen ? 'collapsed' : '',
    mobileExpanded ? 'mobile-expanded' : '',
    stageOpen ? 'is-stage-rail' : '',
    stageOpen && stageSidebarExpanded ? 'is-stage-sidebar-expanded' : '',
  ].filter(Boolean).join(' ')
  return <aside className={sidebarClassName} aria-label="桌面侧栏">
    <div className="sidebar-top">
      {/* Reserve macOS traffic-light clearance (76px); keep sg-brand-row class referenced. */}
      <span className="window-dots sg-brand-row" aria-hidden="true" />
      {stageOpen
        ? <button type="button" className="icon-button sidebar-collapse-btn stage-rail-expand-btn" aria-label={stageSidebarExpanded ? '收起侧栏回到图标条' : '展开侧栏'} title={stageSidebarExpanded ? '收起侧栏回到图标条 (⌘\\)' : '展开侧栏 (⌘\\)'} aria-expanded={stageSidebarExpanded}
          aria-controls="desktop-sidebar-content" onClick={() => setStageSidebarExpanded(value => !value)}><Icon name="panel" /></button>
        : <button type="button" className="icon-button sidebar-collapse-btn" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} title={collapsed ? '展开侧栏 (⌘\\)' : '收起侧栏 (⌘\\)'} aria-expanded={!collapsed}
          aria-controls="desktop-sidebar-content" onClick={() => setCollapsed(value => !value)}><Icon name="panel" /></button>}
    </div>
    <nav id="desktop-sidebar-content" className="sidebar-content" aria-label="主导航" hidden={collapsed && !stageOpen}>
      <div className="sidebar-primary">
        <button type="button" className={`sidebar-row new-task ${activeNavPage === '新任务' ? 'active' : ''}`} aria-label="新任务" title="新任务" aria-current={activeNavPage === '新任务' ? 'page' : undefined} onClick={() => navigate('新任务')}><Icon name="compose" size={16} /><span>+ 新任务</span><kbd className="sidebar-kbd">⌘N</kbd></button>
        <SidebarNavGroups
          items={navigation.map((item): SidebarNavItemSpec => {
            const badge = navBadge(item.label)
            return {
              label: item.label,
              icon: item.icon,
              group: item.group,
              ...(badge === null ? {} : { badge }),
              ...(item.label === '搜索'
                ? { shortcut: '⌘K', title: '搜索 · ⌘K', ...(searchTrigger === undefined ? {} : { buttonRef: searchTrigger }) }
                : {}),
            }
          })}
          activeLabel={activeNavPage ?? ''}
          onSelect={(label) => navigate(label as Page)}
        />
        <SidebarAttention summary={attention} onSelectItem={(item) => { if (onSelectAttention !== undefined) onSelectAttention(item); else onOpenMatter?.(item.matterRef) }} />
        <div className="sidebar-divider" aria-hidden="true" />
        <div className="sidebar-workspace-zone">
          <div className="sidebar-label sidebar-workspace-header"><button type="button" className="sidebar-label-link" aria-label="工作区" title="工作区" aria-current={activeNavPage === '工作区' ? 'page' : undefined} onClick={() => navigate('工作区')}>工作区</button><span className="sidebar-label-actions">
            <button type="button" className={activeNavPage === '全部任务' ? 'sidebar-label-link is-active' : 'sidebar-label-link'} aria-label="全部任务" title="全部任务" aria-current={activeNavPage === '全部任务' ? 'page' : undefined} onClick={() => navigate('全部任务')}>全部任务</button>
          </span></div>
          <div className="sidebar-workspace-scroll">
          {/* ADR-0448 D5: an unread binding renders no row text — frame 03's workspace tree has no
              placeholder entry, and the old fixed copy stayed on screen for every fresh install.
              Frame 03: once the matter list is read, the workspace tree (icon'd workspace rows +
              matter rows + 展开显示 expander) replaces the single bound-workspace row. */}
          {matterGroups !== undefined && matterGroups.length > 0
            ? <>
              {/* Figma 备注帧 24 置顶/全部分区：pinned 任务进置顶区（跨工作区平铺，带工作区
                  标记），全部区的工作区组只渲染未置顶项——分区语义，不重复出现。 */}
              {(() => {
                const pinnedRows = matterGroups.flatMap((group) => group.items).filter((item) => item.pinned)
                return pinnedRows.length === 0 ? null : <>
                  <div className="sidebar-label sidebar-tree-section"><span>置顶</span></div>
                  {pinnedRows.map((item) => renderMatterRow(item, true))}
                </>
              })()}
              <div className="sidebar-label sidebar-tree-section"><span>全部</span></div>
              {matterGroups.map((group) => {
                const groupItems = group.items.filter((item) => !item.pinned)
                const expanded = expandedGroups.has(group.key)
                const visible = expanded ? groupItems : groupItems.slice(0, TREE_GROUP_VISIBLE)
                const hidden = groupItems.length - visible.length
                const workspaceMutable = group.key !== '__unassigned__' && onWorkspaceMutate !== undefined
                const canNewInWorkspace = group.key !== '__unassigned__' && onNewInWorkspace !== undefined
                const unreadInGroup = group.items.filter((item) => item.unread).length
                return <div className="sidebar-tree-group" key={group.key}>
                  <div className="sidebar-tree-workspace-row"
                    data-menu-open={wsMenu === group.key ? 'true' : undefined}
                    onPointerEnter={() => {
                      if (hoverLeaveRef.current !== null) { clearTimeout(hoverLeaveRef.current); hoverLeaveRef.current = null }
                      if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current)
                      hoverTimerRef.current = setTimeout(() => setHoveredWs(group.key), 350)
                    }}
                    onPointerLeave={() => {
                      if (hoverTimerRef.current !== null) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null }
                      hoverLeaveRef.current = setTimeout(() => setHoveredWs((cur) => cur === group.key ? null : cur), 180)
                    }}>
                    <button type="button" className="icon-button sidebar-tree-chevron"
                      aria-label={expanded ? `收起工作区列表 ${group.label}` : `展开工作区列表 ${group.label}`}
                      title={expanded ? '仅收起任务列表' : '仅展开任务列表'}
                      aria-expanded={expanded}
                      onClick={() => setExpandedGroups((current) => {
                        const next = new Set(current)
                        if (next.has(group.key)) next.delete(group.key); else next.add(group.key)
                        return next
                      })}><Icon name={expanded ? 'down' : 'right'} size={12} /></button>
                    {/* Figma 24: 单击工作区名 = 打开工作区页 + 展开/收起任务列表（再单击只切换展开）。
                        展开态复用 expandedGroups——它同时是「展开显示 · 另 n 个」的显隐开关。 */}
                    <button type="button" className="sidebar-tree-workspace" aria-label={`工作区 ${group.label}`} title={group.label}
                      aria-expanded={expanded}
                      onClick={() => {
                        if (group.key !== '__unassigned__' && onOpenWorkspace !== undefined) onOpenWorkspace(group.key)
                        else navigate('工作区')
                        setExpandedGroups((current) => {
                          const next = new Set(current)
                          if (next.has(group.key)) next.delete(group.key); else next.add(group.key)
                          return next
                        })
                      }}><span className="sidebar-tree-ws-glyph" aria-hidden="true"
                        {...(group.icon === undefined ? {} : { 'data-icon': group.icon })}
                        {...(workspaceTone(group.color) === undefined ? {} : { 'data-tone': workspaceTone(group.color) })}><Icon name={workspaceGlyph(group.icon)} size={16} /></span><span>{group.label}</span></button>
                    <span className="sidebar-row-slot">
                      <span className="sidebar-row-count" aria-hidden="true">{String(group.items.length)}</span>
                      {canNewInWorkspace
                        ? <button type="button" className="icon-button sidebar-tree-workspace-menu-btn" aria-label={`在 ${group.label} 新建任务`} title="在此工作区新建任务"
                          onClick={() => onNewInWorkspace(group.key, group.label)}><Icon name="compose" size={16} /></button>
                        : null}
                      {workspaceMutable
                        ? <button type="button" className="icon-button sidebar-tree-workspace-menu-btn" aria-label={`工作区 ${group.label} 操作`} title={`工作区 ${group.label} 操作`}
                          aria-haspopup="menu" aria-expanded={wsMenu === group.key} data-workspace-menu-key={group.key}
                          onClick={() => {
                            setWsDialogNote('')
                            setOverlay((current) => current.kind === 'ws-menu' && current.key === group.key ? NO_SIDEBAR_OVERLAY : { kind: 'ws-menu', key: group.key })
                          }}><Icon name="more" size={16} /></button>
                        : null}
                    </span>
                  </div>
                  {hoveredWs === group.key && overlay.kind === 'none'
                    ? <div className="sidebar-ws-hovercard" role="tooltip" aria-label={`工作区概览 ${group.label}`}
                        onPointerEnter={() => { if (hoverLeaveRef.current !== null) { clearTimeout(hoverLeaveRef.current); hoverLeaveRef.current = null } }}
                        onPointerLeave={() => { hoverLeaveRef.current = setTimeout(() => setHoveredWs((cur) => cur === group.key ? null : cur), 180) }}>
                      <strong>{group.label}</strong>
                      <small>{`${String(group.items.length)} 个任务${unreadInGroup > 0 ? ` · ${String(unreadInGroup)} 个未读` : ''}`}</small>
                    </div>
                    : null}
                  {wsMenu === group.key && workspaceMutable
                    ? <MenuSurface className="small-menu sidebar-tree-ws-menu" label={`工作区 ${group.label} 操作`}
                        onClose={() => { setOverlay(NO_SIDEBAR_OVERLAY); focusWorkspaceTrigger(group.label) }}>
                      {onMatterBatch !== undefined && group.items.some((item) => item.pinned)
                        ? <button type="button" className="sg-menu-item" role="menuitem"
                            onClick={() => runWorkspaceBatch('unpin', group.items.filter((item) => item.pinned), group.label)}>取消置顶</button>
                        : null}
                      <button type="button" className="sg-menu-item" role="menuitem" onClick={() => { setWsRenameTitle(group.label); setOverlay({ kind: 'ws-dialog', mode: 'rename', key: group.key, label: group.label }) }}>编辑工作区</button>
                      {onMatterBatch !== undefined && group.items.some((item) => item.unread)
                        ? <button type="button" className="sg-menu-item" role="menuitem"
                            onClick={() => runWorkspaceBatch('mark-read', group.items.filter((item) => item.unread), group.label)}>全部标为已读</button>
                        : null}
                      <div className="sg-menu-divider" role="separator" />
                      <button type="button" className="sg-menu-item" role="menuitem" data-danger="true" onClick={() => setOverlay({ kind: 'ws-dialog', mode: 'delete', key: group.key, label: group.label })}>移除工作区</button>
                    </MenuSurface>
                    : null}
                  {visible.map((item) => renderMatterRow(item))}
                  {groupItems.length > TREE_GROUP_VISIBLE
                    ? <button type="button" className="sidebar-tree-more" aria-expanded={expanded}
                      title={expanded ? '收起' : `展开显示 · 另 ${String(hidden)} 个`}
                      onClick={() => setExpandedGroups((current) => {
                        const next = new Set(current)
                        if (next.has(group.key)) next.delete(group.key); else next.add(group.key)
                        return next
                      })}>{expanded ? '收起' : `展开显示 · 另 ${String(hidden)} 个`}</button>
                    : null}
                </div>
              })}
            </>
            : workspaceTitle === undefined
              ? null
              : <button type="button" className="sidebar-row workspace-row" aria-label={`工作区 ${workspaceTitle}`} title={workspaceTitle} onClick={() => { if (workspaceId !== undefined && onOpenWorkspace !== undefined) onOpenWorkspace(workspaceId); else navigate('工作区') }}><span className="workspace-mark"><Icon name="folder" size={16} /></span><span>{workspaceTitle}</span><Icon name="down" size={16} /></button>}
          </div>
        </div>
      </div>
      <div className="sidebar-bottom">
        <AccountEntry account={account} navigate={navigate} preferences={preferences} {...(activeNavPage === null ? {} : { currentPage: activeNavPage })} {...(monitor === undefined ? {} : { monitor })} {...(diagnostics === undefined ? {} : { diagnostics })} {...(onOpenUsage === undefined ? {} : { onOpenUsage })} {...(onOpenSettingsPane === undefined ? {} : { onOpenSettingsPane })} />
      </div>
    </nav>
    <SidebarOverlayDialogs
      overlay={overlay}
      wsRenameTitle={wsRenameTitle}
      onWsRenameTitleChange={setWsRenameTitle}
      wsDialogBusy={wsDialogBusy}
      wsDialogNote={wsDialogNote}
      onCloseWsDialog={closeWsDialog}
      onSubmitWorkspaceMutation={() => { void submitWorkspaceMutation() }}
      {...(matterGroups === undefined ? {} : { matterGroups })}
      onCloseMatterMenu={(title) => { setOverlay(NO_SIDEBAR_OVERLAY); focusMatterRow(title) }}
      onOpenMatterDialog={openMatterDialog}
      onRunMatterBatch={runMatterBatch}
      onToggleMatterMove={() => setOverlay((cur) => cur.kind === 'matter-menu' ? { ...cur, moveOpen: !cur.moveOpen } : cur)}
      onPickMatterMove={pickMatterMove}
      matterRenameTitle={matterRenameTitle}
      onMatterRenameTitleChange={setMatterRenameTitle}
      matterArchiveGround={matterArchiveGround}
      onMatterArchiveGroundChange={setMatterArchiveGround}
      matterDialogBusy={matterDialogBusy}
      matterDialogNote={matterDialogNote}
      onCloseMatterDialog={closeMatterDialog}
      onSubmitMatterDialog={() => { void submitMatterDialog() }}
    />
  </aside>
}

