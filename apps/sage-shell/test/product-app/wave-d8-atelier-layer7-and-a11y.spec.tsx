// @vitest-environment jsdom
import { createElement, act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  resolveSageStyleTokens,
  type SageResolvedTheme,
  type SageStyle,
} from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { useAtelierFocusTrap } from '../../src/product/app/desktop/ui/atelier-a11y-hooks.js'
import { ChoiceChips, SegmentedControl } from '../../src/product/app/desktop/ui/choice-controls.js'
import { SettingsNavDrawer } from '../../src/product/app/desktop/settings/settings-nav-drawer.js'
import { Sidebar } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

const STYLES: readonly Exclude<SageStyle, 'dark'>[] = [
  'fashion-editorial',
  'sage',
  'sharp-electric',
  'comfortable-legible',
  'minimal-focus',
]
const MODES: readonly SageResolvedTheme[] = ['light', 'dark']
const EXPECTED_RADIUS: Readonly<Record<Exclude<SageStyle, 'dark'>, string>> = {
  'fashion-editorial': '12px',
  sage: '14px',
  'sharp-electric': '16px',
  'comfortable-legible': '12px',
  'minimal-focus': '7px',
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

const roots: Root[] = []
const hosts: HTMLDivElement[] = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLDivElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  hosts.push(host)
  await act(async () => {
    root.render(createElement(DesktopLocaleProvider, { locale: 'zh', children: node }))
  })
  return host
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => {
      root.unmount()
    })
  }
  for (const host of hosts.splice(0)) host.remove()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

const INERT_PREFS: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

function fireKey(target: EventTarget, key: string, shiftKey = false): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(ev)
  })
  return ev
}

describe('Wave D8 (ADR-0728): Layer 7 semantic tokens, focus traps, roving tabindex, compact nav & sidebar a11y', () => {
  it('locks 10-surface semantic colors, theme radii, dark scrims, inverted-border ban, and bans legacy hexes', () => {
    expect(SAGE_DESKTOP_CSS).not.toMatch(/#(?:2e7d5b|b4691e|c43e32)\b/iu)

    for (const style of STYLES) {
      for (const mode of MODES) {
        const tokens = resolveSageStyleTokens(style, mode)
        const label = `${style}:${mode}`
        expect(tokens.radius, `${label} radius`).toBe(EXPECTED_RADIUS[style])
        if (mode === 'light') {
          expect(tokens.success, `${label} success`).toBe('#1f7a54')
          expect(tokens.warning, `${label} warning`).toBe('#b46914')
          expect(tokens.danger, `${label} danger`).toBe('#b53d24')
        } else {
          expect(tokens.success, `${label} success`).toBe('#3fb884')
          expect(tokens.warning, `${label} warning`).toBe('#e29a3b')
          expect(tokens.danger, `${label} danger`).toBe('#e86f54')
          expect(tokens.scrim, `${label} dark scrim`).toBe('rgba(11, 10, 9, 0.48)')
          expect(tokens['scrim-drawer'], `${label} dark scrim-drawer`).toBe('rgba(11, 10, 9, 0.36)')
          const hairL = hexLuminance(tokens['divider-hairline'])
          const borderL = hexLuminance(tokens.border)
          const s4BorderL = hexLuminance(tokens['s4-border'])
          expect(hairL, `${label} L(divider-hairline) < L(border)`).toBeLessThan(borderL)
          expect(borderL, `${label} L(border) < L(s4-border)`).toBeLessThan(s4BorderL)
        }
        const serialized = JSON.stringify(tokens)
        expect(serialized, `${label} banned legacy hex`).not.toMatch(/#(?:2e7d5b|b4691e|c43e32)\b/iu)
      }
    }
  })

  it('traps Tab/Shift+Tab inside useAtelierFocusTrap, restores focus on Escape, and locks Escape when allowEscape=false', async () => {
    const onClose = vi.fn()
    function Harness({ allowEscape }: { readonly allowEscape: boolean }) {
      const [open, setOpen] = useState(false)
      const openerRef = useRef<HTMLButtonElement>(null)
      const boxRef = useRef<HTMLDivElement>(null)
      useAtelierFocusTrap({
        open,
        containerRef: boxRef,
        returnFocusRef: openerRef,
        allowEscape,
        onClose: () => {
          onClose()
          setOpen(false)
        },
      })
      return createElement('div', null,
        createElement('button', { ref: openerRef, type: 'button', 'data-opener': 'true', onClick: () => setOpen(true) }, '打开浮层'),
        createElement('button', { type: 'button', 'data-outside': 'true' }, '侧栏外部'),
        open
          ? createElement('div', { ref: boxRef, role: 'dialog', 'aria-modal': 'true', 'data-trap': 'true' },
            createElement('button', { type: 'button', 'data-first': 'true' }, '首项'),
            createElement('button', { type: 'button', 'data-last': 'true' }, '末项'))
          : null,
      )
    }

    const host = await mount(createElement(Harness, { allowEscape: true }))
    const opener = host.querySelector<HTMLButtonElement>('[data-opener="true"]')!
    const outside = host.querySelector<HTMLButtonElement>('[data-outside="true"]')!
    opener.focus()
    await act(async () => { opener.click() })

    const first = host.querySelector<HTMLButtonElement>('[data-first="true"]')!
    const last = host.querySelector<HTMLButtonElement>('[data-last="true"]')!
    expect(document.activeElement).toBe(first)

    last.focus()
    fireKey(last, 'Tab', false)
    expect(document.activeElement).toBe(first)

    fireKey(first, 'Tab', true)
    expect(document.activeElement).toBe(last)

    // Drifted focus outside container must be pulled back in on Tab.
    outside.focus()
    fireKey(outside, 'Tab', false)
    expect(document.activeElement).toBe(first)

    fireKey(first, 'Escape', false)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-trap="true"]')).toBeNull()
    expect(document.activeElement).toBe(opener)

    // allowEscape=false (69b lockscreen mode) traps Tab while blocking Escape.
    onClose.mockClear()
    const lockHost = await mount(createElement(Harness, { allowEscape: false }))
    const lockOpener = lockHost.querySelector<HTMLButtonElement>('[data-opener="true"]')!
    lockOpener.focus()
    await act(async () => { lockOpener.click() })
    const lockFirst = lockHost.querySelector<HTMLButtonElement>('[data-first="true"]')!
    const lockLast = lockHost.querySelector<HTMLButtonElement>('[data-last="true"]')!
    fireKey(lockFirst, 'Tab', true)
    expect(document.activeElement).toBe(lockLast)
    fireKey(lockLast, 'Escape', false)
    expect(onClose).not.toHaveBeenCalled()
    expect(lockHost.querySelector('[data-trap="true"]')).not.toBeNull()
  })

  it('supports ArrowLeft/ArrowRight/Home/End roving tabindex on SegmentedControl and ChoiceChips', async () => {
    function RovingHarness() {
      const [seg, setSeg] = useState<'a' | 'b' | 'c'>('a')
      const [chip, setChip] = useState<'x' | 'y' | 'z'>('x')
      return createElement('div', null,
        createElement(SegmentedControl<'a' | 'b' | 'c'>, {
          label: '视图切换',
          roleMode: 'tablist',
          value: seg,
          onChange: setSeg,
          options: [
            { value: 'a', label: '第一项' },
            { value: 'b', label: '第二项' },
            { value: 'c', label: '第三项' },
          ],
        }),
        createElement(ChoiceChips<'x' | 'y' | 'z'>, {
          label: '筛选标签',
          value: chip,
          onChange: setChip,
          options: [
            { value: 'x', label: '甲' },
            { value: 'y', label: '乙', disabled: true },
            { value: 'z', label: '丙' },
          ],
        }),
      )
    }

    const host = await mount(createElement(RovingHarness))
    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs.map((el) => el.tabIndex)).toEqual([0, -1, -1])

    tabs[0]!.focus()
    fireKey(tabs[0]!, 'ArrowRight')
    expect(document.activeElement).toBe(tabs[1])
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
    fireKey(tabs[1]!, 'End')
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2]!.getAttribute('aria-selected')).toBe('true')
    fireKey(tabs[2]!, 'Home')
    expect(document.activeElement).toBe(tabs[0])
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
    fireKey(tabs[0]!, 'ArrowLeft')
    expect(document.activeElement).toBe(tabs[2])

    const chips = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    expect(chips.map((el) => el.tabIndex)).toEqual([0, -1, -1])
    chips[0]!.focus()
    fireKey(chips[0]!, 'ArrowRight')
    // Disabled chip index 1 is skipped cleanly.
    expect(document.activeElement).toBe(chips[2])
    expect(chips[2]!.getAttribute('aria-checked')).toBe('true')
    fireKey(chips[2]!, 'Home')
    expect(document.activeElement).toBe(chips[0])
    fireKey(chips[0]!, 'End')
    expect(document.activeElement).toBe(chips[2])
  })

  it('renders compact SettingsNavDrawer trigger, traps focus, restores on Escape, and auto-closes on nav click', async () => {
    const host = await mount(
      createElement(SettingsNavDrawer, {
        currentLabel: '企业管理',
        children: createElement('nav', { className: 'settings-nav', 'aria-label': '设置项' },
          createElement('ul', null,
            createElement('li', null, createElement('button', { type: 'button' }, '个人资料')),
            createElement('li', null, createElement('button', { type: 'button' }, '企业管理')),
          ),
        ),
      }),
    )

    const trigger = host.querySelector<HTMLButtonElement>('.settings-nav-trigger')!
    expect(trigger.textContent).toContain('企业管理 ▾')
    expect(trigger.getAttribute('aria-label')).toBe('设置目录：当前 企业管理')
    expect(trigger.getAttribute('title')).toContain('企业管理')

    trigger.focus()
    await act(async () => { trigger.click() })
    const dialog = host.querySelector<HTMLElement>('#settings-nav-panel[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const navButtons = [...dialog.querySelectorAll<HTMLButtonElement>('.settings-nav button')]
    expect(navButtons).toHaveLength(2)
    fireKey(dialog, 'Escape')
    expect(host.querySelector('#settings-nav-panel[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await act(async () => { trigger.click() })
    const navBtn = host.querySelector<HTMLButtonElement>('.settings-nav button')!
    await act(async () => { navBtn.click() })
    expect(host.querySelector('#settings-nav-panel[role="dialog"]')).toBeNull()
  })

  it('exposes non-empty Chinese aria-label and title on all Sidebar icon controls', async () => {
    const host = await mount(
      createElement(Sidebar, {
        page: '新任务',
        navigate: () => undefined,
        account: {
          read: { kind: 'unavailable', code: null },
          busy: false,
          onAction: async () => undefined,
          onRefresh: async () => undefined,
        },
        preferences: INERT_PREFS,
        workspaceTitle: '德国站主推',
        workspaceId: 'ws-de',
      }),
    )

    const requiredLabels = [
      '新任务',
      '搜索',
      '工作流',
      '进行中',
      '收件',
      '成果',
      '专家',
      '知识中心',
      '扩展',
      '自动化',
      '工作区',
      '全部任务',
    ]
    const chineseRe = /[\u4e00-\u9fff]/u
    for (const label of requiredLabels) {
      const btn = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
      expect(btn, `sidebar button ${label}`).not.toBeNull()
      expect(btn!.getAttribute('aria-label') ?? '', `${label} aria-label`).toMatch(chineseRe)
      expect(btn!.getAttribute('title') ?? '', `${label} title`).toMatch(chineseRe)
    }

    const collapseBtn = host.querySelector<HTMLButtonElement>('button[aria-label="收起侧栏"], button[aria-label="展开侧栏"]')
    expect(collapseBtn, 'collapse toggle button').not.toBeNull()
    expect(collapseBtn!.getAttribute('title') ?? '').toMatch(chineseRe)

    const sidebarButtons = [...host.querySelectorAll<HTMLButtonElement>('.product-sidebar button')]
    expect(sidebarButtons.length).toBeGreaterThanOrEqual(13)
    for (const btn of sidebarButtons) {
      const al = (btn.getAttribute('aria-label') ?? '').trim()
      const tt = (btn.getAttribute('title') ?? '').trim()
      expect(al, `button aria-label missing: ${btn.outerHTML.slice(0, 80)}`).toMatch(chineseRe)
      expect(tt, `button title missing: ${al}`).toMatch(chineseRe)
    }
  })
})
