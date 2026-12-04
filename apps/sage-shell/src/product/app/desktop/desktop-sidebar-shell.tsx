import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { DesktopBootstrapRead, DesktopMatterListItem, DesktopWorkspaceEntry } from './client/client.js'
import type { MatterAdminActionResult } from './matter/matter-admin-actions.js'
import { formatRelativeTime } from './ui/relative-time.js'
import type { WorkspaceMutationRequest } from '../../../appservice/contracts.js'
import type { DesktopWorkspaceMutationOutcome } from './workspace/workspace-mutations.js'
import type { Page } from './desktop-home-content.js'
import { DEVICE_PREFERENCE_OPTIONS, DEVICE_PREFERENCE_OPTION_LABELS, type DevicePreferencePatch, type DevicePreferencesController } from './settings/device-preferences.js'
import { Icon, SageBrandLogo, SageBrandMark } from './ui/icons.js'
import type { DesktopReadState } from './session/session-controller.js'
import { DESKTOP_COPY } from './ui/copy-catalog.js'
import { explainRefusal } from './ui/reason-copy.js'
import { SidebarNavGroups, type SidebarNavItemSpec } from './ui/sidebar-nav-groups.js'
import { attentionBadgeForMatter, SidebarAttention, type DesktopAttentionItem, type DesktopAttentionSummary } from './ui/sidebar-attention.js'
import { UsageEntry, type DesktopMonitorSummary } from './ui/sidebar-usage-entry.js'
import { workspaceGlyph, workspaceTone } from './workspace/workspace-appearance.js'

export { UsageEntry, type DesktopMonitorSummary } from './ui/sidebar-usage-entry.js'

// ADR-0589 D1 / SUI-05 (restoring ADR-0491 D4 two-group IA, superseding ADR-0542 BR-05 flat order):
// 搜索 stays ungrouped under 新任务; 「工作」 is the matter lifecycle (进行中 / 收件 / 成果);
// 「资源」 holds tools & assets (专家 / 知识中心 / 扩展 / 自动化). 新任务 lives above this list.
// The figma-surface-alignment gate verifies both order and group membership from this array.
const navigation = [
  { label: '搜索', icon: 'search', group: null },
  { label: '进行中', icon: 'progress', group: 'work' },
  { label: '收件', icon: 'bell', group: 'work' },
  { label: '成果', icon: 'check', group: 'work' },
  { label: '专家', icon: 'expert', group: 'resources' },
  { label: '知识中心', icon: 'book', group: 'resources' },
  { label: '扩展', icon: 'puzzle', group: 'resources' },
  { label: '自动化', icon: 'clock', group: 'resources' },
] as const

export function ReadStatus({ state, retry, busy }: { readonly state: DesktopReadState; readonly retry: () => void; readonly busy: boolean }): ReactNode {
  if (state.kind === 'read' && state.runtime.status === 'ready') return null
  let content: ReactNode
  switch (state.kind) {
    case 'loading': content = <><strong>{DESKTOP_COPY.shell.statusLoadingTitle}</strong><span>{DESKTOP_COPY.shell.statusLoadingHint}</span></>; break
    case 'blocked': content = state.code === 'projection-read-stale'
      ? <><strong>{DESKTOP_COPY.shell.statusStaleTitle}</strong><span>{DESKTOP_COPY.shell.statusStaleHint}</span></>
      : state.code.startsWith('identity')
        ? <><strong>{DESKTOP_COPY.shell.statusSignedOutTitle}</strong><span data-reason={state.code}>{DESKTOP_COPY.shell.statusSignedOutHint}</span></>
        : <><strong>{DESKTOP_COPY.shell.statusBlockedTitle}</strong><span data-reason={state.code}>{DESKTOP_COPY.shell.statusBlockedHint}</span></>; break
    case 'unavailable': content = <><strong>{DESKTOP_COPY.shell.statusUnavailableTitle}</strong><span>{DESKTOP_COPY.shell.statusUnavailableHint}</span></>; break
    case 'read': content = <><strong>服务状态：{({ ready: '已连接', recovering: '恢复中', unavailable: '未连接' } as const)[state.runtime.status]}</strong><span>{state.runtime.message}</span></>; break
  }
  return <section className="desktop-read" data-desktop-read={state.kind} aria-label="服务状态">
    <div id="desktop-read-status" role="status" aria-live="polite">{content}</div>
    <button id="desktop-read-retry" className="text-button" aria-label="重试连接" disabled={busy || state.kind === 'loading'} onClick={retry}>{DESKTOP_COPY.common.retry}</button>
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

export interface DesktopAccountState {
  readonly read: DesktopBootstrapRead | { readonly kind: 'loading' }
  readonly busy: boolean
  readonly onAction: (action: 'login' | 'logout') => Promise<void>
  readonly onRefresh: () => Promise<void>
}

// Sanbao Controls.tsx:199–234 account menu: structure only — the status and the two auth acts
// come from the local-system bootstrap read; login fires only from the explicit menu click.
// ADR-0305: the quick appearance submenu (OBS04) — the same controller the settings page uses.
// The four observed entries map to theme (明暗模式), language, fontStyle and contentWidth; the
// theme palettes / text size / ui scale stay N/A by ADR-0283 and are deliberately absent.
const QUICK_APPEARANCE_FIELDS = [
  { key: 'theme', label: '明暗模式' },
  { key: 'language', label: '语言' },
  { key: 'fontStyle', label: '字体风格' },
  { key: 'contentWidth', label: '内容宽度' },
] as const

export function AccountEntry({ account, navigate, preferences, diagnostics }: { readonly account: DesktopAccountState, readonly navigate: (page: Page) => void, readonly preferences: DevicePreferencesController, readonly diagnostics?: { readonly appVersion?: string | null; readonly build?: { readonly distribution: string; readonly trialBuild: boolean } | null; readonly dataRoot?: string | null; readonly harnessVersion: string | null; readonly profileGeneration: string | null; readonly manifestSha256Short: string | null } }): ReactNode {
  const [open, setOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [updateNote, setUpdateNote] = useState<string | null>(null)
  const [preferenceState, setPreferenceState] = useState(() => preferences.snapshot())
  useEffect(() => preferences.subscribe(setPreferenceState), [preferences])
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const aboutCloseRef = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); setAppearanceOpen(false); setUpdateNote(null); opener.current?.focus() }
  const openAbout = () => {
    setOpen(false)
    setAppearanceOpen(false)
    setAboutOpen(true)
  }
  const closeAbout = () => {
    setAboutOpen(false)
    opener.current?.focus()
  }
  useEffect(() => {
    if (!aboutOpen) return
    aboutCloseRef.current?.focus()
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeAbout()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [aboutOpen])
  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    // Both pointerdown and click so a stale appearance submenu never survives an outside press.
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { setOpen(false); setAppearanceOpen(false) }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
    }
  }, [open])
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ?? [])
    if (!items.length) return
    event.preventDefault()
    const index = items.findIndex(item => item === document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  const identity = account.read.kind === 'read'
    ? ({ 'signed-in': '已登录', 'signed-out': '未登录', pending: '登录中' } as const)[account.read.state.auth]
    : '身份状态未知'
  const runtime = account.read.kind === 'read'
    ? ({ ready: '已连接', recovering: '恢复中', unavailable: '未连接' } as const)[account.read.state.runtime]
    : null
  return <div className="account-root" ref={root} onKeyDown={open ? keys : undefined}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <button className="account-row" ref={opener} aria-label="账号与设置" title="账号与设置" aria-haspopup="menu"
      aria-expanded={open} aria-controls={open ? 'sage-account-menu' : undefined}
      onClick={() => { if (open) close(); else setOpen(true) }}>
      <span className="avatar" aria-hidden="true">S</span><span><strong>账号与设置</strong><small>{identity}</small></span><Icon name="down" size={16} />
    </button>
    {open && <div className="small-menu account-menu sg-account-menu" id="sage-account-menu" ref={menu} role="menu" aria-label="账号菜单">
      <div className="sg-account-profile">
        <span className="avatar sg-account-avatar" aria-hidden="true">S</span>
        <div>
          <strong>Sage 桌面账号</strong>
          <small className="account-menu-status">账号：{identity}{runtime === null ? '' : ` · 服务：${runtime}`}</small>
        </div>
      </div>
      <small className="account-menu-status">套餐状态：{DESKTOP_COPY.shell.accountPlanHint}</small>
      {account.read.kind === 'read' && (account.read.state.identityFailure === 'identity-refresh-unavailable'
        || account.read.state.identityFailure === 'identity-refresh-rejected')
        ? <p className="account-menu-status" role="status">会话自动续期失败，请重新登录。</p>
        : null}
      {account.read.kind === 'read' && account.read.state.auth === 'signed-out' && <button type="button" className="sg-menu-item" role="menuitem" aria-label="登录"
        disabled={account.busy} onClick={() => { void account.onAction('login') }}><Icon name="user" size={18} />登录</button>}
      {account.read.kind === 'read' && account.read.state.auth === 'signed-in' && <button type="button" className="sg-menu-item" data-danger="true" role="menuitem" aria-label="退出登录"
        disabled={account.busy} onClick={() => { void account.onAction('logout') }}><Icon name="logout" size={18} />退出登录</button>}
      {account.read.kind !== 'read' && <button type="button" className="sg-menu-item" role="menuitem" aria-label="重新读取账号状态"
        disabled={account.busy} onClick={() => { void account.onRefresh() }}><Icon name="refresh" size={18} />重新读取账号状态</button>}
      {account.read.kind === 'read' && account.read.state.auth === 'pending' && <button type="button" className="sg-menu-item" role="menuitem" aria-label="重新读取身份状态"
        disabled={account.busy} onClick={() => { void account.onRefresh() }}><Icon name="refresh" size={18} />重新读取身份状态</button>}
      <button type="button" className="sg-menu-item" role="menuitem" aria-label="外观" aria-haspopup="menu" aria-expanded={appearanceOpen}
        onClick={() => setAppearanceOpen(value => !value)}><Icon name="theme" size={18} />外观<Icon name="right" size={16} /></button>
      {appearanceOpen && <div className="small-menu appearance-menu" role="menu" aria-label="快捷外观">
        {preferenceState.read.kind !== 'read'
          ? <p className="appearance-note" data-reason={preferenceState.read.code ?? 'device-preferences-unavailable'}>偏好暂时读不出来。</p>
          : QUICK_APPEARANCE_FIELDS.map((field) => <label key={field.key} className="appearance-field">
            {field.label}
            <select
              aria-label={field.label}
              value={preferenceState.read.kind === 'read' ? preferenceState.read.value.requested[field.key] : ''}
              disabled={preferenceState.saving}
              onChange={(event) => { void preferences.save({ [field.key]: event.target.value } as DevicePreferencePatch) }}
            >
              {(DEVICE_PREFERENCE_OPTIONS[field.key] as readonly string[]).map((option) => <option key={option} value={option}>{DEVICE_PREFERENCE_OPTION_LABELS[option] ?? option}</option>)}
            </select>
          </label>)}
      </div>}
      <button type="button" className="sg-menu-item" role="menuitem" aria-label="检查更新"
        onClick={() => setUpdateNote(DESKTOP_COPY.shell.updateUnavailable)}><Icon name="refresh" size={18} />检查更新</button>
      {updateNote !== null && <p className="account-menu-status" role="status">{updateNote}</p>}
      <button type="button" className="sg-menu-item" role="menuitem" aria-label="关于 Sage"
        onClick={openAbout}><Icon name="info" size={18} />关于 Sage</button>
      <button type="button" className="sg-menu-item" role="menuitem" aria-label="账号与设置页" onClick={() => { close(); navigate('账号与设置') }}><Icon name="settings" size={18} />账号与设置</button>
    </div>}
    {aboutOpen && <div className="sg-dialog-backdrop" onClick={closeAbout}>
      <div className="sg-dialog sg-about" role="dialog" aria-modal="true" aria-labelledby="sage-about-title" onClick={event => event.stopPropagation()}>
        <button ref={aboutCloseRef} type="button" className="icon-button sg-dialog-close" aria-label="关闭关于 Sage" onClick={closeAbout}>
          <Icon name="close" size={18} />
        </button>
        <div className="sg-about-content">
          <SageBrandMark width={72} height={93} className="sg-about-mark" />
          <h2 id="sage-about-title">Sage</h2>
          <dl>
            <dt>版本</dt><dd>{diagnostics?.appVersion ?? '—'}（{diagnostics?.harnessVersion ?? '—'}）</dd>
            <dt>构建</dt><dd>{diagnostics?.profileGeneration ?? '—'}</dd>
            <dt>发布日期</dt><dd>{diagnostics?.manifestSha256Short !== undefined && diagnostics.manifestSha256Short !== null ? `manifest:${diagnostics.manifestSha256Short}` : '—'}</dd>
          </dl>
          <div className="sg-divider" />
          <p>Copyright © 2026 Sage</p>
        </div>
      </div>
    </div>}
  </div>
}

export function Sidebar({ page, navigate, account, preferences, workspaceId, workspaceTitle, searchTrigger, monitor, diagnostics, inboxCount, inProgressCount, attention, onSelectAttention, onOpenUsage, matterGroups, onOpenMatter, onOpenWorkspace, onWorkspaceMutate, onMatterAction, onMatterBatch, onNewInWorkspace }: { readonly page: Page; readonly navigate: (page: Page) => void; readonly account: DesktopAccountState; readonly preferences: DevicePreferencesController; readonly workspaceId?: string; /** P7-O3: the bound workspace's real title; undefined = not yet read (never the literal fallback). */ readonly workspaceTitle?: string; readonly searchTrigger?: RefObject<HTMLButtonElement | null>; readonly monitor?: DesktopMonitorSummary; readonly diagnostics?: { readonly appVersion?: string | null; readonly build?: { readonly distribution: string; readonly trialBuild: boolean } | null; readonly dataRoot?: string | null; readonly harnessVersion: string | null; readonly profileGeneration: string | null; readonly manifestSha256Short: string | null }; /** ADR-0438 D8: the 收件 badge is the待处理 total and the 进行中 badge is the in-progress count. Both are the SAME `matterList.counts` the workspace page shows — one source, so the two surfaces can never disagree. `null` = not read yet, which renders no badge rather than a fabricated 0. */ readonly inboxCount?: number | null; readonly inProgressCount?: number | null; readonly attention?: DesktopAttentionSummary | null; readonly onSelectAttention?: (item: DesktopAttentionItem) => void; readonly onOpenUsage?: () => void; /** Frame 03 workspace tree; undefined = matter list unread (bound-workspace row fallback stays). */ readonly matterGroups?: readonly SidebarMatterGroup[]; readonly onOpenMatter?: (matterRef: string) => void; readonly onOpenWorkspace?: (workspaceId: string) => void
  /** Figma 24 「…」菜单的真实写路径：rename/delete 走 workspace/mutate；未提供时菜单不渲染。 */
  readonly onWorkspaceMutate?: (request: WorkspaceMutationRequest) => Promise<DesktopWorkspaceMutationOutcome>
  /** Figma 25 任务行交互：右键菜单/双击重命名/悬停归档/置顶分区的写路径；未提供时全部不渲染。 */
  readonly onMatterAction?: (action: SidebarMatterAction) => Promise<MatterAdminActionResult>
  /** Figma 24 工作区「…」菜单的批量动词（取消置顶/全部标为已读）：matter-admin batch 多目标；
   *  未提供时这两项不渲染，编辑/移除不受影响。 */
  readonly onMatterBatch?: (operation: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', targets: readonly string[]) => Promise<MatterAdminActionResult>
  /** F01 / Figma 24: 笔形按钮「在此工作区新建任务」（⌘⇧N）。 */
  readonly onNewInWorkspace?: (workspaceKey: string, label: string) => void
}): ReactNode {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileExpanded, setMobileExpanded] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set())
  const [hoveredWs, setHoveredWs] = useState<string | null>(null)
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Figma 24/25: the workspace 「…」menu and its rename/remove dialog. Only actions backed by
  // workspace/mutate render — 置顶/已读/归档 have no projection or write path and stay absent.
  const [wsMenu, setWsMenu] = useState<string | null>(null)
  const [wsDialog, setWsDialog] = useState<{ readonly kind: 'rename' | 'delete'; readonly key: string; readonly label: string } | null>(null)
  const [wsRenameTitle, setWsRenameTitle] = useState('')
  const [wsDialogBusy, setWsDialogBusy] = useState(false)
  const [wsDialogNote, setWsDialogNote] = useState('')
  const closeWsDialog = () => { setWsDialog(null); setWsDialogNote(''); setWsDialogBusy(false) }
  useEffect(() => {
    if (wsDialog === null) return
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape' && !wsDialogBusy) closeWsDialog() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [wsDialog, wsDialogBusy])
  useEffect(() => {
    if (wsMenu === null) return
    const outside = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('.sidebar-tree-workspace-row')) setWsMenu(null)
    }
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') setWsMenu(null) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
      document.removeEventListener('keydown', onKey)
    }
  }, [wsMenu])
  const submitWorkspaceMutation = async () => {
    if (onWorkspaceMutate === undefined || wsDialog === null) return
    setWsDialogBusy(true)
    setWsDialogNote('')
    const outcome = await onWorkspaceMutate(wsDialog.kind === 'rename'
      ? { kind: 'rename', workspaceId: wsDialog.key, title: wsRenameTitle.trim() }
      : { kind: 'delete', workspaceId: wsDialog.key })
    setWsDialogBusy(false)
    if (outcome.state === 'settled') { closeWsDialog(); return }
    setWsDialogNote(outcome.state === 'refused'
      ? explainRefusal('无法修改工作区', outcome.code, '工作区没有改动。')
      : '还没收到确认结果，请刷新侧栏后再试，不要重复操作。')
  }
  // Figma 25: the task-row context menu, its move-to-workspace expansion, and the
  // rename/archive dialog. Every item maps to a real write — nothing renders without
  // onMatterAction, and refused/unknown outcomes surface as a note, never as success.
  const [matterMenu, setMatterMenu] = useState<{
    readonly matterRef: string; readonly title: string
    readonly pinned: boolean; readonly unread: boolean; readonly workspaceRef: string | null
    readonly x: number; readonly y: number
  } | null>(null)
  const [matterMoveOpen, setMatterMoveOpen] = useState(false)
  const [matterDialog, setMatterDialog] = useState<{ readonly kind: 'rename' | 'archive'; readonly matterRef: string; readonly title: string } | null>(null)
  const [matterRenameTitle, setMatterRenameTitle] = useState('')
  const [matterArchiveGround, setMatterArchiveGround] = useState<'completed' | 'stopped'>('completed')
  const [matterDialogBusy, setMatterDialogBusy] = useState(false)
  const [matterDialogNote, setMatterDialogNote] = useState('')
  const closeMatterDialog = () => { setMatterDialog(null); setMatterDialogNote(''); setMatterDialogBusy(false) }
  useEffect(() => {
    if (matterDialog === null) return
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape' && !matterDialogBusy) closeMatterDialog() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [matterDialog, matterDialogBusy])
  useEffect(() => {
    if (matterMenu === null) return
    const outside = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest('.sidebar-tree-matter-menu')) setMatterMenu(null)
    }
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') setMatterMenu(null) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('click', outside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('click', outside)
      document.removeEventListener('keydown', onKey)
    }
  }, [matterMenu])
  const openMatterMenu = (item: DesktopMatterListItem, event: { readonly clientX: number; readonly clientY: number; preventDefault: () => void }) => {
    if (item.matterRef === null || onMatterAction === undefined) return
    event.preventDefault()
    setMatterMenu({
      matterRef: item.matterRef, title: item.title,
      pinned: item.pinned, unread: item.unread, workspaceRef: item.workspaceRef,
      x: Math.min(event.clientX, window.innerWidth - 220), y: Math.min(event.clientY, window.innerHeight - 340),
    })
    setMatterMoveOpen(false)
  }
  const runWorkspaceBatch = (operation: 'pin' | 'unpin' | 'mark-read' | 'mark-unread', items: readonly DesktopMatterListItem[]) => {
    setWsMenu(null)
    const targets = items.filter((item) => item.matterRef !== null).map((item) => item.matterRef as string)
    if (onMatterBatch !== undefined && targets.length > 0) void onMatterBatch(operation, targets)
  }
  const runMatterBatch = (op: 'pin' | 'unpin' | 'mark-read' | 'mark-unread') => {
    const menu = matterMenu
    setMatterMenu(null)
    if (menu !== null && onMatterAction !== undefined) void onMatterAction({ op, matterRef: menu.matterRef })
  }
  const openMatterDialog = (kind: 'rename' | 'archive') => {
    const menu = matterMenu
    setMatterMenu(null)
    if (menu === null) return
    setMatterRenameTitle(menu.title)
    setMatterArchiveGround('completed')
    setMatterDialog({ kind, matterRef: menu.matterRef, title: menu.title })
    setMatterDialogNote('')
  }
  const pickMatterMove = (workspaceRef: string | null) => {
    const menu = matterMenu
    setMatterMenu(null)
    if (menu !== null && onMatterAction !== undefined) {
      void onMatterAction({ op: 'move', matterRef: menu.matterRef, workspaceRef, fromWorkspaceRef: menu.workspaceRef })
    }
  }
  const submitMatterDialog = async () => {
    if (onMatterAction === undefined || matterDialog === null) return
    setMatterDialogBusy(true)
    setMatterDialogNote('')
    const result = await onMatterAction(matterDialog.kind === 'rename'
      ? { op: 'rename', matterRef: matterDialog.matterRef, title: matterRenameTitle.trim() }
      : { op: 'archive', matterRef: matterDialog.matterRef, ground: matterArchiveGround })
    setMatterDialogBusy(false)
    if (result.ok) { setMatterDialog(null); return }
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
  const navBadge = (label: string): number | null => label === '收件' ? positive(inboxCount) : label === '进行中' ? positive(inProgressCount) : null
  // Figma 25: 单击打开并标为已读（仅当投影 unread）；双击标题开重命名；右键开菜单；
  // 悬停把状态点让位给真实 updatedAt 与归档钮。draft 行（matterRef=null）不可交互。
  const renderMatterRow = (item: DesktopMatterListItem, showWorkspace = false) => {
    const openable = onOpenMatter !== undefined && item.matterRef !== null && item.lifecycle === 'active'
    const actionable = onMatterAction !== undefined && item.matterRef !== null
    const stamp = formatRelativeTime(item.updatedAt)
    const attnBadge = attentionBadgeForMatter(attention, item.matterRef)
    return <button type="button" key={item.itemId} className="sidebar-tree-matter" title={item.title}
      aria-label={item.title} data-unread={item.unread ? 'true' : undefined}
      disabled={!openable}
      onClick={openable ? () => {
        if (item.unread && item.matterRef !== null && onMatterAction !== undefined) {
          void onMatterAction({ op: 'mark-read', matterRef: item.matterRef })
        }
        onOpenMatter(item.matterRef as string)
      } : undefined}
      onContextMenu={actionable ? (event) => openMatterMenu(item, event) : undefined}
      onDoubleClick={actionable ? (event) => {
        if (!(event.target instanceof Element) || event.target.closest('.sidebar-tree-matter-title') === null) return
        setMatterRenameTitle(item.title)
        setMatterDialog({ kind: 'rename', matterRef: item.matterRef as string, title: item.title })
        setMatterDialogNote('')
      } : undefined}>
      <span className={`sidebar-tree-dot ${item.partition === 'in-progress' ? 'live' : ''}`} aria-hidden="true" />
      <span className="sidebar-tree-matter-title">{item.title}</span>
      {attnBadge !== null
        ? <span className="sidebar-attention-badge" data-attention-kind={attnBadge.kind}>{attnBadge.label}</span>
        : null}
      {showWorkspace && item.workspaceTitle !== null
        ? <span className="sidebar-tree-ws-tag">{item.workspaceTitle}</span> : null}
      {stamp === null ? null : <span className="sidebar-tree-time" aria-hidden="true" title={item.updatedAt}>{stamp}</span>}
      {actionable && item.lifecycle === 'active'
        ? <span className="sidebar-tree-archive" role="button" tabIndex={-1} aria-label={`归档任务 ${item.title}`}
            onClick={(event) => {
              event.stopPropagation()
              event.preventDefault()
              setMatterArchiveGround('completed')
              setMatterDialog({ kind: 'archive', matterRef: item.matterRef as string, title: item.title })
              setMatterDialogNote('')
            }}><Icon name="archive" size={16} /></span>
        : null}
    </button>
  }
  // 移动到工作区的候选：真实工作区组（排除未关联桶与当前默认工作区——移回原处是无效操作），
  // 已有关联的任务额外给「未关联工作区」。
  const matterMoveTargets = matterMenu === null ? []
    : (matterGroups ?? []).filter((group) => group.key !== '__unassigned__' && group.key !== matterMenu.workspaceRef)
  const matterMoveHasTargets = matterMoveTargets.length > 0 || (matterMenu?.workspaceRef ?? null) !== null
  return <aside className={`product-sidebar ${collapsed ? 'collapsed' : ''} ${mobileExpanded ? 'mobile-expanded' : ''}`} aria-label="桌面侧栏">
    <div className="sidebar-top">
      {/* Reserve source titlebar geometry; native window controls remain main-owned. */}
      <span className="window-dots" aria-hidden="true" />
      <button className="icon-button" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} title={collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed}
        aria-controls="desktop-sidebar-content" onClick={() => setCollapsed(value => !value)}><Icon name="panel" /></button>
    </div>
    <nav id="desktop-sidebar-content" className="sidebar-content" aria-label="主导航" hidden={collapsed}>
      <div className="sg-brand-row">
        <SageBrandLogo width={92} height={40} />
      </div>
      <div className="sidebar-primary">
        <button className={`sidebar-row new-task ${page === '新任务' ? 'active' : ''}`} aria-label="新任务" title="新任务" aria-current={page === '新任务' ? 'page' : undefined} onClick={() => navigate('新任务')}><Icon name="compose" />新任务<kbd className="sidebar-kbd">⌘N</kbd></button>
        <SidebarAttention summary={attention} onSelectItem={(item) => { if (onSelectAttention !== undefined) onSelectAttention(item); else onOpenMatter?.(item.matterRef) }} />
        <SidebarNavGroups
          items={navigation.map((item): SidebarNavItemSpec => {
            const badge = navBadge(item.label)
            return {
              label: item.label,
              icon: item.icon,
              group: item.group,
              ...(badge === null ? {} : { badge }),
              ...(item.label === '搜索'
                ? { shortcut: '⌘K', ...(searchTrigger === undefined ? {} : { buttonRef: searchTrigger }) }
                : {}),
            }
          })}
          activeLabel={page}
          onSelect={(label) => navigate(label as Page)}
        />
        <div className="sidebar-divider" />
        <div className="sidebar-label"><button type="button" className="sidebar-label-link" aria-label="工作区" title="工作区" aria-current={page === '工作区' ? 'page' : undefined} onClick={() => navigate('工作区')}>工作区</button><span className="sidebar-label-actions">
          <button type="button" className="sidebar-label-link" aria-label="全部任务" onClick={() => navigate('全部任务')}>全部任务</button>
        </span></div>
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
              const unreadInGroup = group.items.filter((item) => item.unread).length
              return <div className="sidebar-tree-group" key={group.key}>
                <div className="sidebar-tree-workspace-row"
                  onPointerEnter={() => {
                    if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current)
                    hoverTimerRef.current = setTimeout(() => setHoveredWs(group.key), 400)
                  }}
                  onPointerLeave={() => {
                    if (hoverTimerRef.current !== null) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null }
                    setHoveredWs((cur) => cur === group.key ? null : cur)
                  }}>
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
                  {group.key !== '__unassigned__' && onNewInWorkspace !== undefined
                    ? <button type="button" className="icon-button sidebar-tree-workspace-menu-btn" aria-label={`在 ${group.label} 新建任务`} title="在此工作区新建任务（⌘⇧N）"
                      onClick={() => onNewInWorkspace(group.key, group.label)}><Icon name="compose" size={16} /></button>
                    : null}
                  {workspaceMutable
                    ? <button type="button" className="icon-button sidebar-tree-workspace-menu-btn" aria-label={`工作区 ${group.label} 操作`}
                      aria-haspopup="menu" aria-expanded={wsMenu === group.key}
                      onClick={() => { setWsMenu((current) => current === group.key ? null : group.key); setWsDialogNote('') }}><Icon name="more" size={16} /></button>
                    : null}
                </div>
                {hoveredWs === group.key && wsMenu !== group.key
                  ? <div className="sidebar-ws-hovercard" role="status" aria-label={`工作区概览 ${group.label}`}>
                    <strong>{group.label}</strong>
                    <small>{`${String(group.items.length)} 个任务${unreadInGroup > 0 ? ` · ${String(unreadInGroup)} 个未读` : ''}`}</small>
                  </div>
                  : null}
                {wsMenu === group.key && workspaceMutable
                  ? <div className="small-menu sidebar-tree-ws-menu" role="menu" aria-label={`工作区 ${group.label} 操作`}>
                    {/* Figma 24 菜单序：取消置顶/编辑/全部已读/归档已完成/移除。置顶与已读项
                        只在投影里确有对应事实时出现；归档已完成需要逐任务的完成态判定，
                        matter 投影没有该字段——诚实省略，不用 lifecycle 冒充。 */}
                    {onMatterBatch !== undefined && group.items.some((item) => item.pinned)
                      ? <button type="button" className="sg-menu-item" role="menuitem"
                          onClick={() => runWorkspaceBatch('unpin', group.items.filter((item) => item.pinned))}>取消置顶</button>
                      : null}
                    <button type="button" className="sg-menu-item" role="menuitem" onClick={() => { setWsMenu(null); setWsRenameTitle(group.label); setWsDialog({ kind: 'rename', key: group.key, label: group.label }) }}>编辑工作区</button>
                    {onMatterBatch !== undefined && group.items.some((item) => item.unread)
                      ? <button type="button" className="sg-menu-item" role="menuitem"
                          onClick={() => runWorkspaceBatch('mark-read', group.items.filter((item) => item.unread))}>全部标为已读</button>
                      : null}
                    <button type="button" className="sg-menu-item" role="menuitem" data-danger="true" onClick={() => { setWsMenu(null); setWsDialog({ kind: 'delete', key: group.key, label: group.label }) }}>移除工作区</button>
                  </div>
                  : null}
                {visible.map((item) => renderMatterRow(item))}
                {groupItems.length > TREE_GROUP_VISIBLE
                  ? <button type="button" className="sidebar-tree-more" aria-expanded={expanded}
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
            : <button className="sidebar-row workspace-row" aria-label={`工作区 ${workspaceTitle}`} title={workspaceTitle} onClick={() => { if (workspaceId !== undefined && onOpenWorkspace !== undefined) onOpenWorkspace(workspaceId); else navigate('工作区') }}><span className="workspace-mark"><Icon name="folder" size={16} /></span><span>{workspaceTitle}</span><Icon name="down" size={16} /></button>}
      </div>
      <div className="sidebar-bottom">
        <UsageEntry page={page} {...(monitor === undefined ? {} : { monitor })} {...(onOpenUsage === undefined ? {} : { onOpenUsage })} />
        <div className="sidebar-divider" />
        <AccountEntry account={account} navigate={navigate} preferences={preferences} {...(diagnostics === undefined ? {} : { diagnostics })} />
      </div>
    </nav>
    {wsDialog !== null
      ? <div className="sg-dialog-backdrop" onClick={closeWsDialog}>
        <div className="sg-dialog sidebar-ws-dialog" role="dialog" aria-modal="true" aria-label={wsDialog.kind === 'rename' ? '编辑工作区' : '移除工作区'} onClick={(event) => event.stopPropagation()}>
          {wsDialog.kind === 'rename'
            ? <>
              <h2>编辑工作区</h2>
              <label className="sidebar-ws-field">名称
                <input value={wsRenameTitle} maxLength={200} disabled={wsDialogBusy} autoFocus
                  onChange={(event) => setWsRenameTitle(event.target.value)} />
              </label>
              <div className="sidebar-ws-actions">
                <button type="button" className="text-button" disabled={wsDialogBusy} onClick={closeWsDialog}>取消</button>
                <button type="button" className="primary-button" disabled={wsDialogBusy || wsRenameTitle.trim() === '' || wsRenameTitle.trim() === wsDialog.label}
                  onClick={() => { void submitWorkspaceMutation() }}>保存</button>
              </div>
            </>
            : <>
              <h2>移除工作区</h2>
              <p className="sidebar-ws-note">移除「{wsDialog.label}」的注册，不删除本机文件；其任务将归入「未关联工作区」。</p>
              <div className="sidebar-ws-actions">
                <button type="button" className="text-button" disabled={wsDialogBusy} onClick={closeWsDialog}>取消</button>
                <button type="button" className="primary-button" data-danger="true" disabled={wsDialogBusy}
                  onClick={() => { void submitWorkspaceMutation() }}>移除工作区</button>
              </div>
            </>}
          {wsDialogNote !== '' ? <p className="sidebar-ws-note" role="status">{wsDialogNote}</p> : null}
        </div>
      </div>
      : null}
    {matterMenu !== null
      ? <div className="small-menu sidebar-tree-matter-menu" role="menu" aria-label={`任务 ${matterMenu.title} 操作`}
          style={{ left: matterMenu.x, top: matterMenu.y }} onContextMenu={(event) => event.preventDefault()}>
          <button type="button" className="sg-menu-item" role="menuitem"
            onClick={() => openMatterDialog('rename')}>重命名</button>
          <button type="button" className="sg-menu-item" role="menuitem"
            onClick={() => runMatterBatch(matterMenu.pinned ? 'unpin' : 'pin')}>{matterMenu.pinned ? '取消置顶' : '置顶任务'}</button>
          <button type="button" className="sg-menu-item" role="menuitem"
            onClick={() => runMatterBatch(matterMenu.unread ? 'mark-read' : 'mark-unread')}>{matterMenu.unread ? '标为已读' : '标为未读'}</button>
          {matterMoveHasTargets
            ? <div className="sidebar-tree-move">
              <button type="button" className="sg-menu-item" role="menuitem" aria-expanded={matterMoveOpen}
                onClick={() => setMatterMoveOpen((value) => !value)}>移动到工作区</button>
              {matterMoveOpen
                ? <div className="sidebar-tree-move-list" role="group" aria-label="选择目标工作区">
                  {matterMoveTargets.map((group) => <button type="button" key={group.key} role="menuitem"
                    onClick={() => pickMatterMove(group.key)}>{group.label}</button>)}
                  {matterMenu.workspaceRef !== null
                    ? <button type="button" role="menuitem" onClick={() => pickMatterMove(null)}>未关联工作区</button>
                    : null}
                </div>
                : null}
            </div>
            : null}
          <button type="button" className="sg-menu-item" role="menuitem" data-danger="true"
            onClick={() => openMatterDialog('archive')}>归档任务</button>
        </div>
      : null}
    {matterDialog !== null
      ? <div className="sg-dialog-backdrop" onClick={closeMatterDialog}>
        <div className="sg-dialog sidebar-ws-dialog" role="dialog" aria-modal="true"
          aria-label={matterDialog.kind === 'rename' ? '重命名任务' : '归档任务'} onClick={(event) => event.stopPropagation()}>
          {matterDialog.kind === 'rename'
            ? <>
              <h2>重命名任务</h2>
              <label className="sidebar-ws-field">名称
                <input value={matterRenameTitle} maxLength={200} disabled={matterDialogBusy} autoFocus
                  onChange={(event) => setMatterRenameTitle(event.target.value)} />
              </label>
              <div className="sidebar-ws-actions">
                <button type="button" className="text-button" disabled={matterDialogBusy} onClick={closeMatterDialog}>取消</button>
                <button type="button" className="primary-button" disabled={matterDialogBusy || matterRenameTitle.trim() === '' || matterRenameTitle.trim() === matterDialog.title}
                  onClick={() => { void submitMatterDialog() }}>保存</button>
              </div>
            </>
            : <>
              <h2>归档任务</h2>
              <p className="sidebar-ws-note">归档「{matterDialog.title}」：任务移出侧栏与进行中列表，可在归档管理中恢复；本机文件与会话记录保留。</p>
              <div className="sidebar-ws-ground" role="radiogroup" aria-label="归档依据">
                <label><input type="radio" name="matter-archive-ground" checked={matterArchiveGround === 'completed'} disabled={matterDialogBusy}
                  onChange={() => setMatterArchiveGround('completed')} />已完成</label>
                <label><input type="radio" name="matter-archive-ground" checked={matterArchiveGround === 'stopped'} disabled={matterDialogBusy}
                  onChange={() => setMatterArchiveGround('stopped')} />已停止</label>
              </div>
              <div className="sidebar-ws-actions">
                <button type="button" className="text-button" disabled={matterDialogBusy} onClick={closeMatterDialog}>取消</button>
                <button type="button" className="primary-button" data-danger="true" disabled={matterDialogBusy}
                  onClick={() => { void submitMatterDialog() }}>归档任务</button>
              </div>
            </>}
          {matterDialogNote !== '' ? <p className="sidebar-ws-note" role="status">{matterDialogNote}</p> : null}
        </div>
      </div>
      : null}
  </aside>
}

