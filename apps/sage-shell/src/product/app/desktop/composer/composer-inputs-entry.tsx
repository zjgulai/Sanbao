import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { DesktopInputPlugin, DesktopInputSelections, DesktopInputSkill } from '../client/client.js'
import type { Page } from '../desktop-home-content.js'
import { Icon } from '../ui/icons.js'
import { readSessionWindowBag } from '../settings/settings-view.js'
import { resolveSkillDisplayTitle, slashMatchRank } from './composer-slash-and-preview.js'

/**
 * Figma composer entry 「技能」: one chip owning the inputSelections projection —
 * user-invocable skills become local chips, plugins carry a 携带引用 action.
 * Goal/plan modes deliberately have no entry here: /goal and /plan slash commands
 * drive the same pickMode() with stronger semantics (convergence markdown + plan).
 */
export function ComposerInputsEntry({ open, onOpenChange, inputSelections, navigate, onPickSkill, onPickPlugin, onRefresh }: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly inputSelections?: DesktopInputSelections
  readonly navigate: (page: Page) => void
  readonly onPickSkill: (skill: DesktopInputSkill) => void
  readonly onPickPlugin?: (plugin: DesktopInputPlugin) => void
  readonly onRefresh?: (() => void) | undefined
}): ReactNode {
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [skillsQuery, setSkillsQuery] = useState('')
  const [pluginsOpen, setPluginsOpen] = useState(false)
  const [pluginsQuery, setPluginsQuery] = useState('')
  const skillsItem = useRef<HTMLButtonElement>(null)
  const skillsInput = useRef<HTMLInputElement>(null)
  const pluginsItem = useRef<HTMLButtonElement>(null)
  const pluginsInput = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const resetSubmenu = () => {
    setSkillsOpen(false); setSkillsQuery('')
    setPluginsOpen(false); setPluginsQuery('')
  }
  const close = () => { onOpenChange(false); resetSubmenu(); opener.current?.focus() }
  const backToRoot = () => {
    const rootItem = skillsOpen ? skillsItem.current : pluginsItem.current
    resetSubmenu()
    rootItem?.focus()
  }
  useEffect(() => {
    if (skillsOpen) skillsInput.current?.focus()
    if (pluginsOpen) pluginsInput.current?.focus()
  }, [skillsOpen, pluginsOpen])
  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { onOpenChange(false); resetSubmenu() }
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (skillsOpen || pluginsOpen) {
      if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); backToRoot() }
      return
    }
    if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
    if (!items.length) return
    event.preventDefault()
    const index = items.findIndex(item => item === document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  return <div className="relative" ref={root} onKeyDown={open ? keys : undefined}>
    <button type="button" className="composer-entry" aria-label="技能" aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? 'composer-inputs-menu' : undefined} ref={opener}
      onClick={() => { if (open) close(); else { resetSubmenu(); onOpenChange(true) } }}>
      / 技能
    </button>
    {open && <div className={`small-menu context-menu composer-entry-menu${skillsOpen || pluginsOpen ? ' submenu-open' : ''}`} id="composer-inputs-menu" ref={menu} role="menu" aria-label="技能与插件">
      <div className="context-files">
        <button type="button" role="menuitem" ref={skillsItem} aria-label="技能" aria-haspopup="menu"
          aria-expanded={skillsOpen} className={skillsOpen ? 'active' : ''}
          onClick={() => { if (skillsOpen) backToRoot(); else { setSkillsOpen(true); setPluginsOpen(false); setSkillsQuery('') } }}>
          <span className="composer-context-item"><Icon name="bolt" size={16} />技能</span>
        </button>
        {skillsOpen && <div className="small-menu context-submenu" role="menu" aria-label="技能选择">
          <input ref={skillsInput} className="context-files-search" aria-label="搜索技能" placeholder="搜索技能"
            value={skillsQuery}
            onChange={(event) => setSkillsQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') { event.stopPropagation(); if (skillsQuery === '') { event.preventDefault(); backToRoot() } }
            }} />
          {inputSelections === undefined
            ? <p className="context-files-note" role="status" data-reason="skills-unavailable">正在读取技能清单…（若长时间未响应，技能清单暂时读不出来）</p>
            : inputSelections.state === 'unavailable'
              ? <p className="context-files-note" role="status" data-reason={inputSelections.code ?? 'skills-unavailable'}>
                  技能清单暂时读不出来。
                  {onRefresh === undefined ? null : <> <button type="button" className="text-button" aria-label="重试读取技能清单" onClick={onRefresh}>重试</button></>}
                </p>
              : null}
          {inputSelections !== undefined && inputSelections.state === 'read' ? (() => {
            const bag = readSessionWindowBag() as { sageLocalExtensions?: { 技能?: readonly { readonly id: string; readonly displayName: string }[] } }
            const extraSkills: readonly DesktopInputSkill[] = (bag.sageLocalExtensions?.技能 ?? [])
              .filter((s) => !inputSelections.skills.some((b) => b.name === s.id))
              .map((s): DesktopInputSkill => ({ name: s.id, displayName: s.displayName, description: s.displayName, source: 'user', provider: 'local', userInvocable: true, modelInvocable: true }))
            const allSkills = [...extraSkills, ...inputSelections.skills]
            const query = skillsQuery.trim().toLowerCase()
            const rows = (query === ''
              ? allSkills
              : allSkills
                .map((entry) => ({ entry, rank: slashMatchRank(query, entry.name, `${entry.displayName ?? ''} ${resolveSkillDisplayTitle(entry)}`, entry.description ?? '') }))
                .filter((x) => x.rank >= 0)
                .sort((a, b) => a.rank - b.rank)
                .map((x) => x.entry)
            ).slice(0, 60)
            return rows.length === 0
              ? <p className="context-files-note" role="status">{allSkills.length === 0 ? '当前尚未安装可调用技能（没有匹配的技能）' : '没有匹配的技能'}</p>
              : rows.map((entry) => {
                const label = resolveSkillDisplayTitle(entry)
                return <button type="button" role="menuitem" key={entry.name} aria-label={`选择技能 ${entry.name}`}
                  title={label === entry.name ? entry.name : `${label} (/${entry.name})`}
                  disabled={!entry.userInvocable}
                  onClick={() => { close(); onPickSkill(entry) }}>
                  <span className="composer-context-item"><Icon name="bolt" size={16} />{label}</span>
                  {entry.userInvocable ? null : <small>仅模型可调用</small>}
                </button>
              })
          })() : null}
          {inputSelections?.state === 'read' && inputSelections.skillsNote !== null
            ? <p className="context-files-note" role="status">{inputSelections.skillsNote}</p>
            : null}
          <button type="button" role="menuitem" aria-label="管理技能" onClick={() => { close(); navigate('扩展') }}>管理技能</button>
          <button type="button" role="menuitem" aria-label="探索更多技能" onClick={() => { close(); navigate('扩展') }}>探索更多技能</button>
        </div>}
      </div>
      <div className="context-files">
        <button type="button" role="menuitem" ref={pluginsItem} aria-label="插件" aria-haspopup="menu"
          aria-expanded={pluginsOpen} className={pluginsOpen ? 'active' : ''}
          onClick={() => { if (pluginsOpen) backToRoot(); else { setPluginsOpen(true); setSkillsOpen(false); setPluginsQuery('') } }}>
          <span className="composer-context-item"><Icon name="grid" size={16} />插件</span>
        </button>
        {pluginsOpen && <div className="small-menu context-submenu" role="menu" aria-label="插件选择">
          <input ref={pluginsInput} className="context-files-search" aria-label="搜索插件" placeholder="搜索插件"
            value={pluginsQuery}
            onChange={(event) => setPluginsQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') { event.stopPropagation(); if (pluginsQuery === '') { event.preventDefault(); backToRoot() } }
            }} />
          {inputSelections?.state !== 'read'
            ? <>
              {inputSelections?.pluginsNote != null ? <p className="context-files-note" role="status">{inputSelections.pluginsNote}</p> : null}
              <p className="context-files-note" role="status" data-reason={inputSelections?.code ?? 'plugins-unavailable'}>插件清单暂时读不出来。</p>
            </>
            : null}
          {inputSelections !== undefined && inputSelections.state === 'read' ? (() => {
            const bag = readSessionWindowBag() as { sageLocalExtensions?: { 插件?: readonly { readonly id: string; readonly version: string }[]; 连接器?: readonly { readonly id: string; readonly version: string }[] } }
            const localPlugs = [...(bag.sageLocalExtensions?.插件 ?? []), ...(bag.sageLocalExtensions?.连接器 ?? [])]
              .filter((p) => !inputSelections.plugins.some((b) => b.identity === p.id))
              .map((p): DesktopInputPlugin => ({ identity: p.id, version: p.version || null, digestShort: null }))
            const allPlugins = [...localPlugs, ...inputSelections.plugins]
            const query = pluginsQuery.trim().toLowerCase()
            const rows = query === '' ? allPlugins : allPlugins.filter((entry) => entry.identity.toLowerCase().includes(query))
            return rows.length === 0
              ? <button type="button" role="menuitem" disabled>未找到匹配的插件</button>
              : rows.map((entry) => <div key={entry.identity} className="context-plugin-row">
                <button type="button" role="menuitem" aria-label={`插件 ${entry.identity}`} disabled>
                  <span className="composer-context-item"><Icon name="grid" size={16} />{entry.identity}</span>
                  {entry.version !== null ? <small>{entry.version}</small> : null}
                </button>
                {onPickPlugin !== undefined
                  ? <button type="button" className="text-button" aria-label={`携带插件引用 ${entry.identity}`}
                    onClick={() => { close(); onPickPlugin(entry) }}>携带引用</button>
                  : null}
              </div>)
          })() : null}
          {inputSelections?.state === 'read' && inputSelections.pluginsNote !== null
            ? <p className="context-files-note" role="status">{inputSelections.pluginsNote}</p>
            : null}
          <button type="button" role="menuitem" aria-label="管理插件" onClick={() => { close(); navigate('扩展') }}>管理插件</button>
          <button type="button" role="menuitem" aria-label="探索更多插件" onClick={() => { close(); navigate('扩展') }}>探索更多插件</button>
        </div>}
      </div>
    </div>}
  </div>
}
