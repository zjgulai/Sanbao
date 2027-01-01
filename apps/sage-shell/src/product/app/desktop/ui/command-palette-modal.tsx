import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'

import type { DeterministicCalculatorKind } from '../../../../domain/deterministic-calculators.js'
import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopMatterList, DesktopMatterListItem } from '../client/client.js'
import { readCommandRecents, recordCommandPick } from '../composer/command-recents.js'
import { COMMAND_CANDIDATES, rankCommands, type CommandCandidate } from '../composer/command-score.js'
import type { Page } from '../desktop-home-content.js'
import { readStoreWorkflows } from '../extensions/store-run-client.js'
import {
  STORE_CANONICAL_WORKFLOWS,
  getDynamicWorkflowCatalogItems,
  mergeDynamicWorkflowCatalog,
} from '../extensions/store-workflow-catalog.js'
import { searchDesktop, SEARCH_MATCHED_FIELD_LABELS, type DesktopSearchMatterHit } from '../knowledge/search.js'
import { SETTINGS_V2_VISIBLE_NAV, type SettingsV2NavItemId } from '../settings/settings-nav-schema.js'
import type { SettingsPane } from '../settings/settings-view.js'
import { useAtelierFocusTrap } from './atelier-a11y-hooks.js'
import { SegmentedControl, type SegmentedOption } from './choice-controls.js'
import { ExpertPortrait } from './expert-avatar.js'
import { Icon, type DesktopIconName } from './icons.js'
import { isImeComposing } from './keyboard-guards.js'

export type CmdkCategory = 'all' | 'experts' | 'workflows' | 'tasks' | 'settings'
export const CMDK_PALETTE_ATTR = 'data-cmdk-palette' as const
export const CMDK_PALETTE_SELECTOR = '[data-cmdk-palette="true"]' as const

const CATS: readonly SegmentedOption<CmdkCategory>[] = [
  { value: 'all', label: '全部' },
  { value: 'experts', label: '专家' },
  { value: 'workflows', label: '核算与工作流' },
  { value: 'tasks', label: '任务' },
  { value: 'settings', label: '设置' },
]

// [kind, title, sub, expertId, extraKeywords]
const CALCS: readonly (readonly [DeterministicCalculatorKind, string, string, string, string])[] = [
  ['gross_margin_breakeven_roas', '毛利与保本 ROAS 核算器', '毛利率与保本 ROAS', 'AGT-041', 'margin 利润'],
  ['first_leg_dimensional_freight', '头程材积重与阶梯运费核算器', '实重材积重与头程运费', 'AGT-019', 'freight 物流'],
  ['listing_compliance_threshold', '上架尺寸与标题合规阈值核算器', '尺寸周长重量与标题阈值', 'AGT-022', 'listing compliance'],
  ['tiered_1688_procurement_quote', '1688 阶梯采购报价核算器', 'MOQ 与阶梯落地成本', 'AGT-015', 'quote 起订量'],
]

const EXPERTS = new Map<string, ExpertRecord>(EXPERT_REGISTRY.experts.map((e) => [e.id, e]))
const SET_INIT = 'grzl,ylyzd,wgyyy,tz,jy,kjj,mx,gjml,aq,qygl,bzyzd,gysg'.split(',')
const SET_CANDIDATES: readonly CommandCandidate[] = SETTINGS_V2_VISIBLE_NAV.map((s, i) => ({
  id: s.id, label: s.label, ...(SET_INIT[i] ? { initials: SET_INIT[i] } : {}), keywords: [s.id, s.group, ...s.keywords.split(/\s+/u)],
}))
const SET_BY_ID = new Map(SETTINGS_V2_VISIBLE_NAV.map((s) => [s.id, s]))
const PART: Readonly<Record<DesktopMatterListItem['partition'], string>> = { action: '收件', 'in-progress': '进行中', acceptance: '成果' }

type Kind = 'expert' | 'calculator' | 'workflow' | 'task' | 'setting' | 'page'
type Row = readonly [string, Kind, string, string, string, () => void, (string | undefined)?, DesktopIconName?]

export interface CommandPaletteModalProps {
  readonly searchTrigger?: RefObject<HTMLButtonElement | null>
  readonly matterList?: DesktopMatterList
  readonly navigate: (page: Page) => void
  readonly onClose: () => void
  readonly onOpenExpert: (expertId: string) => void
  readonly onOpenMatter: (matterRef: string) => void
  readonly onOpenSettingsPane: (pane: SettingsPane) => void
  readonly onInvokeCalculator: (prompt: string, expertId: string) => void
  readonly onOpenFullSearch?: () => void
  readonly onSelectWorkflow?: (slug: string) => void
}

const hit = (q: string, parts: readonly (string | null | undefined)[]): boolean => {
  if (!q) return true
  const hay = parts.filter(Boolean).join(' ').toLowerCase()
  return q.split(/\s+/u).every((t) => !t || hay.includes(t))
}

export function CommandPaletteModal({
  searchTrigger, matterList, navigate, onClose, onOpenExpert, onOpenMatter, onOpenSettingsPane, onInvokeCalculator, onOpenFullSearch, onSelectWorkflow,
}: CommandPaletteModalProps): ReactNode {
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<CmdkCategory>('all')
  const [idx, setIdx] = useState(0)
  const [remote, setRemote] = useState<readonly DesktopSearchMatterHit[]>([])
  const [dynWfs, setDynWfs] = useState(getDynamicWorkflowCatalogItems)
  const [recents] = useState(readCommandRecents)

  const dlgRef = useRef<HTMLDivElement | null>(null)
  const inpRef = useRef<HTMLInputElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const st = useRef({ ime: false, done: false, picked: false, seq: 0 })
  const catRef = useRef(cat)
  catRef.current = cat

  const close = (): void => {
    if (st.current.done) return
    st.current.done = true
    onClose()
  }
  const closeRef = useRef(close)
  closeRef.current = close

  useAtelierFocusTrap({
    open: true,
    containerRef: dlgRef,
    initialFocusRef: inpRef,
    returnFocusRef: searchTrigger,
    allowEscape: true,
    onClose: () => closeRef.current(),
    shouldRestoreFocus: () => !st.current.picked,
    interceptTab: (ev) => {
      if (ev.target !== inpRef.current || st.current.ime || isImeComposing(ev)) return false
      ev.preventDefault()
      const curIdx = CATS.findIndex((c) => c.value === catRef.current)
      setCat(CATS[(curIdx + (ev.shiftKey ? -1 : 1) + CATS.length) % CATS.length]!.value)
      setIdx(0)
      return true
    },
  })

  const trimmed = query.trim()
  const q = trimmed.toLowerCase()

  useEffect(() => {
    if (cat !== 'workflows' || dynWfs !== null || typeof fetch !== 'function') return undefined
    let cancelled = false
    void readStoreWorkflows().then((res) => {
      if (!cancelled && res.state === 'read') setDynWfs(res.data.items)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [cat, dynWfs])

  useEffect(() => {
    if (trimmed.length < 2 || (cat !== 'all' && cat !== 'tasks') || st.current.ime || typeof fetch !== 'function') {
      setRemote([]); return undefined
    }
    const s = ++st.current.seq
    const t = setTimeout(() => {
      void searchDesktop(trimmed).then((o) => { if (s === st.current.seq) setRemote(o.kind === 'read' ? o.matters : []) }).catch(() => { if (s === st.current.seq) setRemote([]) })
    }, 240)
    return () => clearTimeout(t)
  }, [trimmed, cat])

  const groups: (readonly [string, string, readonly Row[]])[] = []
  const blank = !q
  const pick = (fn: () => void) => () => { st.current.picked = true; st.current.done = true; fn() }
  const add = (id: string, label: string, items: readonly Row[]) => { if (items.length > 0) groups.push([id, label, items]) }

  if (cat === 'all' || cat === 'experts') {
    const list = blank ? EXPERT_REGISTRY.experts : EXPERT_REGISTRY.experts.filter((e) => hit(q, [e.alias, e.title, e.group, e.mission, e.id]))
    add('e', `专家（${String(list.length)}）`, (cat === 'all' ? list.slice(0, blank ? 4 : 6) : list).map((e): Row => [`e:${e.id}`, 'expert', `${e.alias} · ${e.title}`, e.mission, e.group ?? '决策层', pick(() => onOpenExpert(e.id)), e.id]))
  }

  if (cat === 'all' || cat === 'workflows') {
    const calcs = blank ? CALCS : CALCS.filter((c) => hit(q, [...c, EXPERTS.get(c[3])?.alias]))
    const catalog = mergeDynamicWorkflowCatalog(STORE_CANONICAL_WORKFLOWS, dynWfs, new Map())
    const wfs = blank ? (cat === 'all' ? catalog.slice(0, 2) : catalog)
      : catalog.filter((w) => hit(q, [w.title, w.summary, w.scenario, w.slug, w.backendSlug, w.badgeLabel]))
    add('w', '核算与工作流', [
      ...calcs.map((c): Row => [`c:${c[0]}`, 'calculator', c[1], c[2], '核算器', pick(() => onInvokeCalculator(`请调用${c[1]}，核算${c[2]}。`, c[3])), c[3]]),
      ...(cat === 'all' ? wfs.slice(0, 4) : wfs).map((w): Row => [`w:${w.slug}`, 'workflow', w.title, w.summary, w.badgeLabel, pick(() => (onSelectWorkflow ? onSelectWorkflow(w.backendSlug ?? w.slug) : navigate('工作流'))), w.leadExpertId, 'bolt']),
    ])
  }

  if (cat === 'all' || cat === 'tasks') {
    const sorted = matterList?.state === 'read' ? [...matterList.items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : []
    const local = blank ? sorted : sorted.filter((m) => hit(q, [m.title, m.workspaceTitle, m.matterRef, PART[m.partition]]))
    const seen = new Set(local.map((m) => m.matterRef).filter((r): r is string => r !== null))
    const items: Row[] = [
      ...local.slice(0, cat === 'all' ? (blank ? 3 : 5) : 15).map((m): Row => {
        const eid = m.expertIds?.[0]
        return [`m:${m.itemId}`, 'task', m.title, m.workspaceTitle ?? '本机任务', PART[m.partition], pick(() => (m.matterRef ? onOpenMatter(m.matterRef) : navigate('全部任务'))), eid && EXPERTS.has(eid) ? eid : undefined, 'file']
      }),
      ...(blank ? [] : remote.filter((r) => !seen.has(r.matterRef)).slice(0, 5)).map((r): Row =>
        [`rm:${r.matterRef}`, 'task', r.title, SEARCH_MATCHED_FIELD_LABELS[r.matchedField], '历史', pick(() => onOpenMatter(r.matterRef)), undefined, 'file']),
    ]
    if (items.length === 0 && blank) items.push(['t:all', 'task', '查看全部任务', '任务总览', '⌘⇧T', pick(() => navigate('全部任务')), undefined, 'file'])
    add('t', '最近任务', items)
  }

  if (cat === 'all' || cat === 'settings') {
    const sets = blank
      ? (cat === 'all' ? SETTINGS_V2_VISIBLE_NAV.filter((s) => s.id === 'appearance' || s.id === 'models' || s.id === 'usage') : SETTINGS_V2_VISIBLE_NAV)
      : rankCommands(trimmed, SET_CANDIDATES).map((h) => SET_BY_ID.get(h.candidate.id as SettingsV2NavItemId)).filter((s): s is (typeof SETTINGS_V2_VISIBLE_NAV)[number] => !!s)
    add('s', `设置（${String(sets.length)}）`, sets.map((s): Row => [`s:${s.id}`, 'setting', s.label, s.group, '设置', pick(() => onOpenSettingsPane(s.id)), undefined, 'settings']))
    if (!blank) {
      const pages = rankCommands(trimmed, COMMAND_CANDIDATES, { recent: recents }).filter((h) => h.candidate.page && h.candidate.page !== '搜索').slice(0, 6)
      add('p', '页面', pages.map((h): Row => [h.candidate.id, 'page', h.candidate.label, h.candidate.initials ?? '页面', h.candidate.hint ?? '直达', pick(() => { recordCommandPick(h.candidate.id); navigate(h.candidate.page as Page) }), undefined, 'right']))
    }
  }

  const flat = groups.flatMap((g) => g[2])
  const active = flat.length === 0 ? -1 : Math.min(idx, flat.length - 1)

  useEffect(() => {
    if (active >= 0) bodyRef.current?.querySelector<HTMLElement>(`[data-option-index="${String(active)}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const onInputKey = (ev: KeyboardEvent<HTMLInputElement>): void => {
    if (st.current.ime || isImeComposing(ev)) return
    const k = ev.key
    if (k === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return }
    if (k === 'Tab') {
      ev.preventDefault()
      setCat(CATS[(CATS.findIndex((c) => c.value === cat) + (ev.shiftKey ? -1 : 1) + CATS.length) % CATS.length]!.value)
      setIdx(0)
      return
    }
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Home' || k === 'End') {
      if (flat.length === 0) return
      ev.preventDefault()
      setIdx(k === 'Home' ? 0 : k === 'End' ? flat.length - 1 : ((active < 0 ? 0 : active) + (k === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length)
      return
    }
    if (k === 'Enter') {
      const target = active >= 0 ? flat[active] : flat[0]
      if (target) { ev.preventDefault(); target[5]() }
    }
  }

  let cursor = 0
  return (
    <div className="sg-dialog-backdrop cmdk-backdrop" onClick={(ev) => { if (ev.target === ev.currentTarget) close() }}>
      <div ref={dlgRef} role="dialog" aria-modal="true" aria-label="全局命令面板" data-cmdk-palette="true" tabIndex={-1} className="sg-dialog search-dialog cmdk-palette">
        <div className="cmdk-top">
          <Icon name="search" size={16} />
          <input ref={inpRef} type="text" className="cmdk-input" aria-label="搜索查询" aria-activedescendant={active >= 0 ? `cmdk-option-${String(active)}` : undefined}
            placeholder="搜索 53 位专家、核算器、工作流、任务或设置…" value={query}
            onChange={(ev) => { setQuery(ev.target.value); setIdx(0) }}
            onCompositionStart={() => { st.current.ime = true }} onCompositionEnd={() => { st.current.ime = false }} onKeyDown={onInputKey} />
          <button type="button" className="cmdk-esc-cap" aria-label="关闭命令面板" title="关闭命令面板 (Esc)" onClick={close}><kbd className="sg-kbd">Esc</kbd></button>
        </div>
        <div className="cmdk-filter-bar">
          <SegmentedControl label="命令分类" options={CATS} value={cat} onChange={(next) => { setCat(next); setIdx(0) }} />
        </div>
        <div ref={bodyRef} className="cmdk-body" role="listbox" aria-label="命令面板结果">
          {flat.length === 0 ? (
            <div className="cmdk-empty" role="status">未找到「{trimmed}」相关项</div>
          ) : groups.map(([gid, glabel, rows]) => (
            <div key={gid} className="cmdk-group">
              <div className="cmdk-group-label">{glabel}</div>
              {rows.map(([id, kind, title, sub, meta, go, eid, icon]) => {
                const i = cursor++
                const ex = eid ? EXPERTS.get(eid) : undefined
                return (
                  <button key={id} id={`cmdk-option-${String(i)}`} type="button" role="option" aria-selected={i === active}
                    data-option-index={i} data-cmdk-kind={kind} className="cmdk-item"
                    onMouseEnter={() => setIdx(i)} onClick={go}>
                    {eid ? <ExpertPortrait expertId={eid} alias={ex?.alias ?? '专'} {...(ex ? { fallbackUrl: ex.avatar } : {})} size={24} /> : <Icon name={icon ?? 'search'} size={16} />}
                    <span className="cmdk-item-main">
                      <span className="cmdk-item-title">{title}</span>
                      {sub ? <span className="cmdk-item-sub">{sub}</span> : null}
                    </span>
                    {meta ? <span className="cmdk-item-meta">{meta}</span> : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className="cmdk-foot">
          <span aria-hidden="true"><kbd className="sg-kbd">↑↓</kbd> 选择 · <kbd className="sg-kbd">↵</kbd> 打开 · <kbd className="sg-kbd">Tab</kbd> 切换分类 · <kbd className="sg-kbd">Esc</kbd> 关闭</span>
          {onOpenFullSearch ? <button type="button" className="text-button" aria-label="打开完整搜索页" onClick={() => { st.current.picked = true; st.current.done = true; onOpenFullSearch() }}>打开完整搜索页</button> : null}
        </div>
      </div>
    </div>
  )
}
