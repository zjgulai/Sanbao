import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../ui/icons.js'
import { readLocalJsonMap, writeLocalJsonMap } from '../session/session-window-bag.js'
import type { SettingsController } from './settings-controller.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { SHORTCUT_GROUPS, shortcutCommandFor } from './settings-observed.js'
import { Kbd } from './display.js'
import { Modal } from '../ui/dialog.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import type { ShortcutBinding } from '../../../../appservice/contracts.js'

function formatKeyCombo(event: React.KeyboardEvent): string | null {
  if (event.nativeEvent.isComposing || event.key === 'Process' || event.key === 'Unidentified') return null
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(event.key)) return null
  const parts: string[] = []
  if (event.metaKey) parts.push('⌘')
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Option')
  if (event.shiftKey) parts.push('Shift')
  if (parts.length === 0) return null
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key
  parts.push(key)
  return parts.join(' + ')
}

/** R17-C: the observed shortcut-edit modal shell (QB18-04 / QB19-02). When `writable` is false
 *  (display-only consumers), recording and saving stay disabled with the honest note; when
 *  `writable` is true, key combinations can be recorded and saved. */
function ShortcutEditModal({ title, onClose, writable = false, initialShortcut = '', onSave }: {
  readonly title: string
  readonly onClose: () => void
  readonly writable?: boolean
  readonly initialShortcut?: string
  readonly onSave?: (shortcut: string) => void
}): ReactNode {
  const [recording, setRecording] = useState(false)
  const [draft, setDraft] = useState(initialShortcut)
  return <Modal
    onClose={onClose}
    closeOnBackdrop={false}
    label={title}
    className="settings-modal"
    backdropClassName="settings-modal-backdrop"
    initialFocus={writable ? 'button[aria-label="按下新快捷键"]' : 'button[aria-label="取消修改"]'}>
    <div className="settings-modal-content" onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') return
      if (!writable) return
      const combo = formatKeyCombo(event)
      if (combo !== null) {
        event.preventDefault()
        event.stopPropagation()
        setDraft(combo)
        setRecording(false)
      }
    }}>
      <h3>{title}</h3>
      <p>按下包含 ⌘/Ctrl、⌃ 或 Option/Alt 的新组合键。Escape 可取消修改。</p>
      <button type="button" className="text-button" disabled={!writable} aria-label="按下新快捷键"
        onClick={() => setRecording(true)}>
        {!writable ? '按下新快捷键' : recording ? '请直接按下组合键…' : (draft !== '' ? `当前录制：${draft}` : '按下新快捷键')}
      </button>
      <p className="settings-observed-note">
        {writable
          ? (draft !== '' ? `新快捷键：${draft}` : '点上方按钮后，按下包含修饰键的组合键即可。')
          : '当前为只读模式，不能录制或修改快捷键。'}
      </p>
      <div className="settings-modal-actions">
        <button type="button" className="text-button" aria-label="取消修改" onClick={onClose}>取消</button>
        <button type="button" className="text-button" disabled={!writable || draft.trim() === ''} aria-label="保存快捷键"
          onClick={() => { if (writable && draft.trim() !== '') { onSave?.(draft.trim()); onClose() } }}>保存快捷键</button>
      </div>
    </div>
  </Modal>
}

const SEND_SHORTCUT_OPTIONS = ['Enter', '⌘ Enter'] as const

function SendShortcutSelect({ value = 'Enter', onChange }: {
  readonly value?: string
  readonly onChange?: (next: string) => void
} = {}): ReactNode {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = SEND_SHORTCUT_OPTIONS.includes(value as typeof SEND_SHORTCUT_OPTIONS[number]) ? value : 'Enter'
  const close = (restore = true): void => {
    setOpen(false)
    if (restore) trigger.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent): void => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const keys = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
    if (event.key === 'Tab') { close(false); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const options = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
    if (options.length === 0) return
    const index = options.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
    options[next]?.focus()
  }
  return <div ref={root} className="settings-shortcuts-send">
    <button ref={trigger} id="settings-shortcuts-send-trigger" type="button" role="combobox"
      aria-label="发送任务" aria-expanded={open} aria-haspopup="listbox"
      aria-controls={open ? 'settings-shortcuts-send-options' : undefined}
      className="settings-basic-select"
      onClick={() => { if (open) close(true); else setOpen(true) }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setOpen(true) }
      }}>
      <span>{current}</span><Icon name="down" size={16} />
    </button>
    {open ? <div ref={list} id="settings-shortcuts-send-options" role="listbox" aria-label="发送任务快捷键"
      data-focus-return="settings-shortcuts-send-trigger" className="settings-shortcuts-send-menu" onKeyDown={keys}>
      {SEND_SHORTCUT_OPTIONS.map((option) => <button type="button" role="option"
        aria-selected={option === current} tabIndex={option === current ? 0 : -1} key={option}
        onClick={() => { onChange?.(option); close(true) }}>
        <span>{option}</span>{option === current ? <Icon name="check" size={16} /> : null}
      </button>)}
    </div> : null}
  </div>
}

/** R17-C: the 快捷键 page — the 5 observed groups / 16 commands plus the REAL local search
 *  (QB18-01/02: filter over command or description; the no-match copy and clear are the
 *  observed interaction). When `settings` is supplied, custom shortcuts and the send shortcut
 *  persist locally on this device. */
export function ShortcutsPane({ settings }: { readonly settings?: SettingsController } = {}): ReactNode {
  const copy = useDesktopCopy()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  // R6: the controller's shortcuts family is the source of truth once it exists. The window-name
  // map stays only as the seam for display-only fakes (settings === undefined).
  const [customShortcuts, setCustomShortcuts] = useState<Record<string, string>>(() => {
    if (settings === undefined) return {}
    const snapshot = settings.snapshot()
    if (snapshot.read.kind === 'read') {
      const saved: Record<string, string> = {}
      for (const binding of snapshot.read.value.shortcuts.bindings) {
        // 发送消息 was the pre-BR-41 label; keep older device settings working.
        saved[binding.command === '发送消息' ? '发送任务' : binding.command] = binding.keys
      }
      return saved
    }
    return readLocalJsonMap<string>('shortcuts')
  })
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [globalQuickLaunch, setGlobalQuickLaunch] = useState<string>(() => {
    if (settings === undefined) return 'Option + Space'
    const snapshot = settings.snapshot()
    return snapshot.read.kind === 'read' && snapshot.read.value.uiSession?.globalQuickLaunchShortcut !== undefined
      ? snapshot.read.value.uiSession.globalQuickLaunchShortcut
      : 'Option + Space'
  })
  const [readKind, setReadKind] = useState<'pending' | 'read' | 'unavailable'>(settings === undefined ? 'unavailable' : 'pending')
  useEffect(() => {
    if (settings === undefined) return
    const unsubscribe = settings.subscribe((snapshot) => {
      setReadKind(snapshot.read.kind === 'read' ? 'read' : 'unavailable')
      if (snapshot.read.kind === 'read') {
        const saved: Record<string, string> = {}
        for (const binding of snapshot.read.value.shortcuts.bindings) {
          // 发送消息 was the pre-BR-41 label; keep older device settings working.
          saved[binding.command === '发送消息' ? '发送任务' : binding.command] = binding.keys
        }
        setCustomShortcuts(saved)
        writeLocalJsonMap('shortcuts', saved)
        const nextQuickLaunch = snapshot.read.value.uiSession?.globalQuickLaunchShortcut
        if (nextQuickLaunch !== undefined) setGlobalQuickLaunch(nextQuickLaunch)
      }
    })
    void settings.refresh()
    return unsubscribe
  }, [settings])
  const saveCustomShortcut = (label: string, shortcut: string): void => {
    const next = { ...customShortcuts, [label]: shortcut }
    if (settings === undefined) return
    if (settings.saveShortcuts === undefined) {
      // No persistence seam: do not stage a local value that looks saved.
      setSaveNotice('当前为只读模式，修改不会保存。')
      return
    }
    const bindings: ShortcutBinding[] = Object.entries(next)
      .filter(([, keys]) => keys.trim() !== '')
      .map(([command, keys]) => ({ command, keys }))
    void settings.saveShortcuts(bindings).then((result) => {
      if (result.outcome === 'saved') {
        setCustomShortcuts(next)
        writeLocalJsonMap('shortcuts', next)
        setSaveNotice('已保存')
      } else {
        // The wire parser refused a duplicate combination; keep the previous device value.
        setSaveNotice('没保存成功：这个按键已经绑给别的命令了')
      }
    })
  }
  const saveQuickLaunchShortcut = (shortcut: string): void => {
    if (settings?.saveUiSession === undefined) {
      setSaveNotice('当前仅展示，全局唤起快捷键需连接本机设置服务后保存。')
      return
    }
    void settings.saveUiSession({ globalQuickLaunchShortcut: shortcut }).then((result) => {
      if (result.outcome === 'saved') {
        setGlobalQuickLaunch(shortcut)
        setSaveNotice('已保存')
      } else {
        setSaveNotice('全局唤起快捷键保存未成功，请重试。')
      }
    })
  }
  const resetShortcuts = (): void => {
    if (settings === undefined) return
    if (settings.saveShortcuts === undefined) {
      setSaveNotice('当前为只读模式，修改不会保存。')
      return
    }
    void settings.saveShortcuts([]).then((result) => {
      if (result.outcome === 'saved') {
        setCustomShortcuts({})
        writeLocalJsonMap('shortcuts', {})
        setSaveNotice('已恢复默认快捷键')
      } else {
        setSaveNotice('恢复默认没成功，请重试')
      }
    })
  }
  const headerNote = settings === undefined
    ? `${copy.settings.shortcutsSubtitle}（当前只读）`
    : readKind === 'pending'
      ? `${copy.settings.shortcutsSubtitle}（正在加载…）`
      : readKind === 'read'
        ? copy.settings.shortcutsSubtitle
        : `${copy.settings.shortcutsSubtitle}（设置没加载出来）`
  const q = query.trim().toLowerCase()
  const total = SHORTCUT_GROUPS.reduce((count, group) => count + group.rows.length, 0)
  const customCount = Object.keys(customShortcuts).filter((k) => customShortcuts[k]).length
  const normalizeCombo = (keys: readonly string[]): string => keys.join(' + ').trim().toLowerCase()
  const multiKeyCounts = new Map<string, number>()
  const groupKeyCounts = new Map<string, number>()
  const quickLaunchNorm = normalizeCombo(globalQuickLaunch.split(' + '))
  multiKeyCounts.set(quickLaunchNorm, (multiKeyCounts.get(quickLaunchNorm) ?? 0) + 1)
  for (const group of SHORTCUT_GROUPS) {
    for (const row of group.rows) {
      const shown = customShortcuts[row.label] !== undefined ? customShortcuts[row.label]!.split(' + ') : (row.keys ?? [])
      if (shown.length === 0) continue
      const norm = normalizeCombo(shown)
      const isCustom = customShortcuts[row.label] !== undefined
      if (shown.length > 1 || isCustom) {
        multiKeyCounts.set(norm, (multiKeyCounts.get(norm) ?? 0) + 1)
      }
      const gKey = `${group.group}::${norm}`
      groupKeyCounts.set(gKey, (groupKeyCounts.get(gKey) ?? 0) + 1)
    }
  }
  const hasConflict = (groupName: string, shownKeys: readonly string[], isCustom: boolean): boolean => {
    if (shownKeys.length === 0) return false
    const norm = normalizeCombo(shownKeys)
    if ((groupKeyCounts.get(`${groupName}::${norm}`) ?? 0) > 1) return true
    if ((shownKeys.length > 1 || isCustom) && (multiKeyCounts.get(norm) ?? 0) > 1) return true
    return false
  }
  const quickLaunchConflict = (multiKeyCounts.get(quickLaunchNorm) ?? 0) > 1
  const groups = SHORTCUT_GROUPS
    .map((group) => ({ group: group.group, icon: group.icon, rows: group.rows.filter((row) => row.label.toLowerCase().includes(q) || row.note.toLowerCase().includes(q) || (row.keys ?? []).join(' ').toLowerCase().includes(q)) }))
    .filter((group) => group.rows.length > 0)
  const defaultCombo = (label: string): string =>
    SHORTCUT_GROUPS.flatMap((group) => group.rows).find((row) => row.label === label)?.keys?.join(' + ') ?? ''
  return <section className="settings-observed" aria-label={copy.settings.shortcutsTitle}>
    <header>
      <div className="settings-pane-head">
        <h2>{copy.settings.shortcutsTitle}</h2>
        {saveNotice === '已保存' ? <span className="settings-saved-pill" role="status">✓ 已保存</span> : null}
      </div>
      <p>{headerNote} 冲突时会提示不会覆盖；中文输入法打字时不会误触发。</p>
      {saveNotice !== null && saveNotice !== '已保存' ? <p className="settings-observed-note" role="status">{saveNotice}</p> : null}
    </header>
    <section className="settings-group-block" aria-label="应用快捷键">
      <h3 className="settings-group-eyebrow">应用快捷键</h3>
      <div className="settings-grouped-card">
        <div className="settings-grouped-row settings-shortcuts-toolbar">
          <label className="settings-search">
            <span>搜索快捷键</span>
            <input type="search" value={query} aria-label="搜索快捷键" placeholder="搜索命令、说明或组合键"
              onChange={event => setQuery(event.currentTarget.value)} />
          </label>
          <p className="settings-observed-note">
            {settings === undefined
              ? `共 ${total} 条常用操作（只读）。`
              : `共 ${total} 条常用操作，已自定义 ${customCount} 条。`}
          </p>
        </div>
        {groups.length === 0
          ? <div className="settings-grouped-row">
            <p className="settings-nav-empty">没有找到包含“{q}”的命令、说明或组合键。
              <button type="button" className="text-button" aria-label="清空搜索" onClick={() => setQuery('')}>清空搜索</button></p>
          </div>
          : null}
      </div>
    </section>
    <section className="settings-group-block settings-shortcut-card" aria-label="桌面全局快速唤起">
      <h3 className="settings-group-eyebrow">桌面全局快速唤起</h3>
      <div className="settings-grouped-card">
        <div className="settings-grouped-row settings-profile-row">
          <span className="settings-row-text">
            <strong>在任意窗口上方快速呼出新建任务</strong>
            <small>默认组合键 Option + Space；系统级后台全局热键注册需随打包客户端桌面授权生效。</small>
          </span>
          <span className="settings-shortcut-keycell">
            {quickLaunchConflict ? <StatusDot tone="warning" label="冲突" className="settings-shortcut-conflict" /> : null}
            <button
              type="button"
              className="text-button settings-shortcuts-edit"
              aria-label="修改全局唤起快捷键"
              disabled={settings?.saveUiSession === undefined}
              onClick={() => setEditing('__global_quick_launch__')}
            >
              <Kbd keys={globalQuickLaunch.split(' + ')} />
            </button>
          </span>
        </div>
      </div>
    </section>
    <section className="settings-group-block settings-shortcut-card" aria-label="发送方式与工作台快捷切换">
      <h3 className="settings-group-eyebrow">发送方式与工作台快捷切换</h3>
      <div className="settings-grouped-card">
        <div className="settings-grouped-row settings-profile-row">
          <span className="settings-row-text">
            <strong>发送消息方式</strong>
            <small>选择直接回车发送，或使用组合键避免长文输入误触。</small>
          </span>
          <div className="sg-segmented" role="radiogroup" aria-label="发送消息方式">
            {SEND_SHORTCUT_OPTIONS.map((opt) => {
              const currentSend = customShortcuts['发送任务'] ?? 'Enter'
              const checked = currentSend === opt
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  className={`sg-segmented-item${checked ? ' is-selected active' : ''}`}
                  disabled={settings?.saveShortcuts === undefined}
                  onClick={() => { if (settings !== undefined) saveCustomShortcut('发送任务', opt) }}
                >
                  {`${opt} 发送`}
                </button>
              )
            })}
          </div>
        </div>
        <div className="settings-shortcut-quickref" aria-label="工作台内置快捷操作">
          <span><Kbd keys={['⌘', '2']} /> 打开「收件」待我决定</span>
          <span><Kbd keys={['⇧', 'Tab']} /> 切换深度规划模式</span>
          <span><Kbd keys={['Esc']} /> 暂停或中止当前执行</span>
        </div>
      </div>
    </section>
    <div className="shortcuts-columns">
    {groups.map((group) => <section className="settings-group-block" key={group.group} aria-label={group.group}>
      <h3 className="settings-group-eyebrow">{group.group}</h3>
      <div className="settings-grouped-card">
        <ul>
          {group.rows.map((row) => {
            const custom = customShortcuts[row.label]
            const command = shortcutCommandFor(row.label)
            const editable = command !== undefined && command !== 'send-message'
            const shownKeys = custom !== undefined ? custom.split(' + ') : (row.keys ?? [])
            const conflicted = hasConflict(group.group, shownKeys, custom !== undefined)
            return <li className="settings-observed-row" key={row.label}>
              <span className="settings-row-tile" aria-hidden="true"><Icon name={group.icon} size={16} /></span>
              <span className="settings-row-text">
                <strong>{row.label}</strong>
                <small>{row.note}</small>
              </span>
              <span className="settings-shortcut-keycell">
                {conflicted ? <StatusDot tone="warning" label="冲突" className="settings-shortcut-conflict" /> : null}
                {command === 'send-message'
                  ? <SendShortcutSelect
                    value={customShortcuts['发送任务'] ?? 'Enter'}
                    onChange={(opt) => { if (settings !== undefined) saveCustomShortcut('发送任务', opt) }} />
                  : editable
                    ? <button type="button" className="text-button settings-shortcuts-edit" aria-label={`修改 ${row.label} 快捷键`}
                      onClick={() => setEditing(row.label)}><Kbd keys={shownKeys} /></button>
                    : <span className="settings-shortcuts-keys"><Kbd keys={shownKeys} /></span>}
              </span>
              <span className="settings-observed-state">
                {command === undefined ? '默认' : settings === undefined ? '只读' : '可改'}
              </span>
            </li>
          })}
        </ul>
      </div>
    </section>)}
    </div>
    <div className="settings-shortcuts-reset">
      <button type="button" className="text-button" aria-label="恢复默认" disabled={settings === undefined || customCount === 0}
        onClick={resetShortcuts}>恢复默认</button>
    </div>
    {editing !== null
      ? <ShortcutEditModal
        title={editing === '__global_quick_launch__' ? '修改“全局快速唤起”快捷键' : `修改“${editing}”快捷键`}
        writable={editing === '__global_quick_launch__' ? settings?.saveUiSession !== undefined : settings !== undefined}
        initialShortcut={editing === '__global_quick_launch__' ? globalQuickLaunch : (customShortcuts[editing] ?? defaultCombo(editing))}
        onSave={(shortcut) => {
          if (editing === '__global_quick_launch__') saveQuickLaunchShortcut(shortcut)
          else saveCustomShortcut(editing, shortcut)
        }}
        onClose={() => setEditing(null)} />
      : null}
  </section>
}

