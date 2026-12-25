import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import { fetchCustomExperts, fetchExpertTeams, type CustomExpertEntry, type ExpertTeamEntry } from '../experts/expert-directory.js'
import { EXPERT_RUNTIME_LABEL, expertRuntimeState, type DesktopExpertRoster, type ExpertRuntimeState } from '../experts/expert-runtime-state.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'

function customToRecord(entry: CustomExpertEntry): ExpertRecord {
  return {
    id: entry.expertId,
    roleKind: 'AGT',
    group: entry.group,
    alias: entry.name,
    title: entry.role,
    mission: entry.duty,
    personality: entry.style,
    avatar: '',
    designStatus: 'design_only',
  }
}

/** Shared roster: built-in registry plus self-built experts, loaded lazily on first open with explicit error + retry. */
function useExpertRoster(active: boolean): {
  readonly experts: readonly ExpertRecord[]
  readonly teams: readonly ExpertTeamEntry[]
  readonly loading: boolean
  readonly error: boolean
  readonly retry: () => void
} {
  const [custom, setCustom] = useState<readonly CustomExpertEntry[] | null>(null)
  const [teams, setTeams] = useState<readonly ExpertTeamEntry[]>([])
  const [error, setError] = useState(false)
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!active || (custom !== null && !error)) return
    let cancelled = false
    setError(false)
    void Promise.all([fetchCustomExperts(), fetchExpertTeams()])
      .then(([rows, teamRows]) => { if (!cancelled) { setCustom(rows); setTeams(teamRows); setError(false) } })
      .catch(() => { if (!cancelled) { setCustom([]); setTeams([]); setError(true) } })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, nonce])
  return useMemo(() => ({
    experts: [...EXPERT_REGISTRY.experts, ...(custom ?? []).map(customToRecord)],
    teams,
    loading: active && custom === null && !error,
    error,
    retry: () => { setCustom(null); setError(false); setNonce((n) => n + 1) },
  }), [active, custom, teams, error])
}

function ExpertMenu({ current, experts, teams = [], loading, error, onRetry, query, setQuery, onPick, onPickTeam, onClose, menuRef, presetRoster }: {
  readonly current: ExpertRecord | null | undefined
  readonly experts: readonly ExpertRecord[]
  readonly teams?: readonly ExpertTeamEntry[] | undefined
  readonly loading: boolean
  readonly error?: boolean | undefined
  readonly onRetry?: (() => void) | undefined
  readonly query: string
  readonly setQuery: (q: string) => void
  readonly onPick: (expert: ExpertRecord | null) => void
  readonly onPickTeam?: ((team: ExpertTeamEntry) => void) | undefined
  readonly onClose: () => void
  readonly menuRef: React.RefObject<HTMLDivElement | null>
  readonly presetRoster?: DesktopExpertRoster | undefined
}): ReactNode {
  const q = query.trim().toLocaleLowerCase()
  const rows = q === '' ? experts : experts.filter((expert) =>
    [expert.alias, expert.title, expert.id, expert.group ?? ''].some((value) => value.toLocaleLowerCase().includes(q)))
  const matchedTeams = q === '' ? teams : teams.filter((t) => t.name.toLocaleLowerCase().includes(q) || t.teamId.toLocaleLowerCase().includes(q))
  const pick = (expert: ExpertRecord | null) => { onPick(expert); onClose() }
  return <div className="small-menu context-menu composer-expert-menu" role="menu" aria-label="选择主责专家" ref={menuRef}>
    <input className="context-files-search" aria-label="搜索专家" placeholder="搜索专家" value={query}
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus() }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
      }} />
    <button type="button" role="menuitem" aria-label="主责：Sage 助手（自动）" aria-checked={current === null || current === undefined}
      onClick={() => pick(null)}>
      <span className="composer-context-item"><Icon name="expert" size={16} />Sage 助手（自动）</span>
      {current === null || current === undefined ? <Icon name="check" size={16} /> : null}
    </button>
    {loading ? <p className="context-files-note" role="status">正在读取自建专家……</p> : null}
    {error === true
      ? <p className="context-files-note" role="status">
          自建专家目录暂时读不出来（内置专家仍可选用）。
          {onRetry === undefined ? null : <> <button type="button" className="text-button" aria-label="重试读取自建专家" onClick={onRetry}>重试</button></>}
        </p>
      : null}
    {matchedTeams.length > 0 && onPickTeam !== undefined
      ? <div role="group" aria-label="专家团队列表">
          <small className="context-files-note">专家团队（@团队）</small>
          {matchedTeams.map((team) => <button type="button" role="menuitem" key={team.teamId}
            aria-label={`选择团队 ${team.name}`}
            onClick={() => { onPickTeam(team); onClose() }}>
            <span className="composer-context-item"><Icon name="expert" size={16} />{`@团队 · ${team.name}`}
              <small className="composer-expert-title">{`${String(team.memberRefs.length)} 位专家`}</small></span>
          </button>)}
        </div>
      : null}
    {rows.length === 0 && !loading
      ? <p className="context-files-note" role="status">没有匹配的专家</p>
      : <div role="group" aria-label="专家列表">
        {rows.map((expert) => {
          const runtimeState: ExpertRuntimeState = expertRuntimeState(expert.id, presetRoster)
          return <button type="button" role="menuitem" key={expert.id}
            aria-label={`选择专家 ${expert.alias}`}
            aria-checked={current?.id === expert.id}
            onClick={() => pick(expert)}>
            <span className="composer-context-item"><ExpertPortrait expertId={expert.id} alias={expert.alias} fallbackUrl={expert.avatar} size={18} />{expert.alias}
              <small className="composer-expert-title">{`${expert.title} · ${EXPERT_RUNTIME_LABEL[runtimeState]}`}</small></span>
            {current?.id === expert.id ? <Icon name="check" size={16} /> : null}
          </button>
        })}
      </div>}
    <p className="context-files-note">首次发送开始任务时确定该专家预设；任务开始后不可更换。</p>
  </div>
}

function usePickerDismiss(open: boolean, close: () => void, rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]') !== null) return
      event.preventDefault()
      close()
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', outside)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
}

import { isImeComposing } from '../ui/keyboard-guards.js'

function menuKeys(event: KeyboardEvent, menuRef: React.RefObject<HTMLDivElement | null>, close: () => void) {
  if (isImeComposing(event)) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
  const target = event.target as HTMLElement
  if (target.tagName === 'INPUT') return
  if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); close(); return }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])
  if (!items.length) return
  event.preventDefault()
  const index = items.findIndex(item => item === document.activeElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  items[next]?.focus()
}

/** Toolbar chip 「专家」: opens the same roster the bindings row uses (locked once session starts). */
export function ComposerExpertEntry({ current, onPick, onPickTeam, open, onOpenChange, presetRoster, locked = false, lockedReason = '专家在任务开始时确定' }: {
  readonly current: ExpertRecord | null | undefined
  readonly onPick: (expert: ExpertRecord | null) => void
  readonly onPickTeam?: ((team: ExpertTeamEntry) => void) | undefined
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly presetRoster?: DesktopExpertRoster | undefined
  readonly locked?: boolean
  readonly lockedReason?: string
}): ReactNode {
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const activeOpen = !locked && open
  const { experts, teams, loading, error, retry } = useExpertRoster(activeOpen)
  const close = () => { onOpenChange(false); setQuery(''); opener.current?.focus() }
  usePickerDismiss(activeOpen, () => { onOpenChange(false); setQuery('') }, root)
  useEffect(() => { if (activeOpen) menu.current?.querySelector<HTMLElement>('input')?.focus() }, [activeOpen])
  return <div className="relative" ref={root} onKeyDown={activeOpen ? (event) => menuKeys(event, menu, close) : undefined}>
    <button type="button" className="composer-entry" aria-label="专家"
      disabled={locked}
      title={locked ? lockedReason : '选择主责专家'}
      data-expert-locked={locked ? 'true' : undefined}
      aria-haspopup={locked ? undefined : 'menu'}
      aria-expanded={locked ? undefined : activeOpen}
      aria-controls={activeOpen ? 'composer-expert-menu' : undefined} ref={opener}
      onClick={() => { if (locked) return; if (activeOpen) close(); else { setQuery(''); onOpenChange(true) } }}>
      <Icon name="expert" size={16} />专家
    </button>
    {activeOpen && <div id="composer-expert-menu"><ExpertMenu current={current} experts={experts} teams={teams} loading={loading} error={error} onRetry={retry}
      query={query} setQuery={setQuery} onPick={onPick} onPickTeam={onPickTeam} onClose={close} menuRef={menu} presetRoster={presetRoster} /></div>}
  </div>
}

/** Bindings-row 「主责：X▾」: same roster, read-only once session has started (C11). */
export function ComposerExpertBinding({ current, onPick, presetRoster, locked = false, lockedReason = '专家在任务开始时确定' }: {
  readonly current: ExpertRecord | null | undefined
  readonly onPick: (expert: ExpertRecord | null) => void
  readonly presetRoster?: DesktopExpertRoster | undefined
  readonly locked?: boolean
  readonly lockedReason?: string
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const activeOpen = !locked && open
  const { experts, loading, error, retry } = useExpertRoster(activeOpen)
  const close = () => { setOpen(false); setQuery(''); opener.current?.focus() }
  usePickerDismiss(activeOpen, close, root)
  useEffect(() => { if (activeOpen) menu.current?.querySelector<HTMLElement>('input')?.focus() }, [activeOpen])
  const label = current === null || current === undefined ? 'Sage 助手（自动）' : current.alias
  return <div className="relative composer-binding-host" ref={root} onKeyDown={activeOpen ? (event) => menuKeys(event, menu, close) : undefined}>
    <button type="button" className="composer-binding" aria-label={`主责：${label}`}
      disabled={locked}
      title={locked ? lockedReason : undefined}
      data-expert-locked={locked ? 'true' : undefined}
      aria-haspopup={locked ? undefined : 'menu'}
      aria-expanded={locked ? undefined : activeOpen}
      aria-controls={activeOpen ? 'composer-expert-binding-menu' : undefined} ref={opener}
      onClick={() => { if (locked) return; if (activeOpen) close(); else { setQuery(''); setOpen(true) } }}>
      {current === null || current === undefined ? null : <ExpertPortrait expertId={current.id} alias={current.alias} fallbackUrl={current.avatar} size={16} />}主责：{label}{locked ? null : <Icon name="down" size={16} />}
    </button>
    {activeOpen && <div id="composer-expert-binding-menu"><ExpertMenu current={current} experts={experts} loading={loading} error={error} onRetry={retry}
      query={query} setQuery={setQuery} onPick={onPick} onClose={close} menuRef={menu} presetRoster={presetRoster} /></div>}
  </div>
}
