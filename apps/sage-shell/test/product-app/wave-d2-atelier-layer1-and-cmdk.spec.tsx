// @vitest-environment jsdom
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { LoginPage } from '../../src/product/app/desktop/login-page.js'
import { ComposerAdvancedPopover } from '../../src/product/app/desktop/composer/composer-advanced-popover.js'
import { ComposerSlashMenu } from '../../src/product/app/desktop/composer/composer-slash-and-preview.js'
import { TaskTemplatesModal } from '../../src/product/app/desktop/composer/task-templates-modal.js'
import { CommandPaletteModal } from '../../src/product/app/desktop/ui/command-palette-modal.js'
import { FloatingToast } from '../../src/product/app/desktop/ui/floating-toast.js'
import { SegmentedControl } from '../../src/product/app/desktop/ui/segmented-control.js'
import { StartupSecurityGateModal } from '../../src/product/app/desktop/ui/startup-security-gate-modal.js'
import type { DesktopMatterList } from '../../src/product/app/desktop/client/client.js'

const STYLES_5 = ['fashion-editorial', 'sage', 'sharp-electric', 'comfortable-legible', 'minimal-focus'] as const

const roots: Root[] = []
const containers: HTMLDivElement[] = []
const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  while (roots.length > 0) {
    const r = roots.pop()!
    act(() => { r.unmount() })
  }
  while (containers.length > 0) containers.pop()!.remove()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

function render(node: React.ReactNode): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  roots.push(root)
  containers.push(host)
  return host
}

function setInputValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

describe('Wave D2 Atelier 3.0 Layer 1, Physical Sliding Pill, ⌘K Command Palette & Toast (ADR-0722)', () => {
  it('provides warm frosted scrim tokens across all 10 surfaces and physical Sliding Pill SegmentedControl', () => {
    for (const style of STYLES_5) {
      const light = resolveSageStyleTokens(style, 'light')
      const dark = resolveSageStyleTokens(style, 'dark')
      expect(light.scrim, `${style}/light scrim`).toBe('rgba(15, 23, 42, 0.48)')
      expect(light['scrim-drawer'], `${style}/light scrim-drawer`).toBe('rgba(15, 23, 42, 0.24)')
      expect(dark.scrim, `${style}/dark scrim`).toBe('rgba(11, 10, 9, 0.48)')
      expect(dark['scrim-drawer'], `${style}/dark scrim-drawer`).toBe('rgba(11, 10, 9, 0.36)')
    }

    const onChange = vi.fn()
    const host = render(
      <div>
        <SegmentedControl
          label="模式切换"
          value="a"
          onChange={onChange}
          options={[{ value: 'a', label: '深度推理' }, { value: 'b', label: '极速响应' }]}
        />
        <SegmentedControl
          label="分类标签"
          roleMode="tablist"
          value="t1"
          disabled
          onChange={onChange}
          options={[{ value: 't1', label: '全部' }, { value: 't2', label: '选品' }]}
        />
      </div>,
    )

    const seg = host.querySelector('.sg-segmented[role="radiogroup"]')!
    expect(seg.querySelector('.sg-segmented-thumb[aria-hidden="true"]')).not.toBeNull()
    const radios = [...seg.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    act(() => {
      radios[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith('b')

    const tablist = host.querySelector('.sg-segmented[role="tablist"]')!
    const tab = tablist.querySelector<HTMLButtonElement>('[role="tab"]')!
    expect(tab.className).toContain('ds1-solid-disabled')
    expect(tab.getAttribute('aria-disabled')).toBe('true')
    expect(SAGE_DESKTOP_CSS).toContain('.sg-segmented-thumb')
    expect(SAGE_DESKTOP_CSS).toContain('var(--spring-pill)')
  })

  it('upgrades 01 Login, 01b StartupSecurityGateModal, 03 Home 4 quick capsules, 04 Templates, and A04b Slash/Advanced', () => {
    const onSelectTemplate = vi.fn()
    const onPickSlash = vi.fn()
    const onChangeDepth = vi.fn()
    const host = render(
      <div>
        <LoginPage busy={false} notice={null} onLogin={() => {}} onLocalByok={() => {}} />
        <LoginPage busy notice={null} onLogin={() => {}} onLocalByok={() => {}} />
        <StartupSecurityGateModal
          code="non-empty-unbound-dir"
          rootPath="/var/sage-sample-root"
          onConfirmBind={() => {}}
          onExit={() => {}}
        />
        <HomeContent suggest={() => {}} />
        <TaskTemplatesModal open onClose={() => {}} onSelect={onSelectTemplate} />
        <ComposerSlashMenu
          items={[{ command: '/audit', syntax: '/audit', summary: '合规审查', kind: 'skill', skillName: 'compliance-check' }]}
          activeIndex={0}
          onPick={onPickSlash}
        />
        <ComposerAdvancedPopover
          contextUsage={{ state: 'idle' }}
          catalogDefault={null}
          onConfigureModels={() => {}}
          reasoningDepth="deep"
          onChangeReasoningDepth={onChangeDepth}
          companionBrowserOpen={false}
          onToggleCompanionBrowser={() => {}}
          onClose={() => {}}
        />
      </div>,
    )

    // 01 Login
    const loginPrimary = host.querySelector<HTMLButtonElement>('button[aria-label="使用账号登录"]')!
    expect(loginPrimary.textContent).toContain('使用 Sage 账号登录')
    expect(host.querySelector('.login-local-byok')).not.toBeNull()
    const busyPrimary = host.querySelector<HTMLButtonElement>('button.login-primary[disabled]')!
    expect(busyPrimary.className).toContain('ds1-solid-disabled')

    // 01b Gate
    const gate = host.querySelector('[data-startup-gate="01b"]')!
    expect(gate.querySelector('.sg-status-dot[data-tone="warning"]')).not.toBeNull()
    expect(gate.querySelector('.startup-gate-path-well code')?.textContent).toBe('/var/sage-sample-root')

    // 03 Home: 4 quick capsules + collapsed toggle-more-scenarios
    expect(host.querySelectorAll('.welcome-suggestions .suggestion-card')).toHaveLength(4)
    const toggleBtn = host.querySelector<HTMLButtonElement>('[data-action="toggle-more-scenarios"]')!
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('[data-scenario-quick-entry="true"]')).toBeNull()
    act(() => { toggleBtn.click() })
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('[data-scenario-quick-entry="true"]')).not.toBeNull()

    // 04 Templates modal: Sliding Pill category bar + 24px mineral seals
    const tplModal = host.querySelector('.task-templates-modal')!
    expect(tplModal.querySelector('.sg-segmented.task-templates-cats')).not.toBeNull()
    expect(tplModal.querySelector('.task-template-foot .expert-mineral-seal[data-seal-domain]')).not.toBeNull()

    // A04b Slash menu & Advanced popover
    const slashOption = host.querySelector('.composer-slash-option')!
    expect(slashOption.querySelector('.expert-mineral-seal[data-seal-domain]')).not.toBeNull()
    act(() => { host.querySelector<HTMLButtonElement>('.composer-advanced-toggle')!.click() })
    expect(host.querySelector('.composer-advanced-seg .sg-segmented-thumb')).not.toBeNull()
  })

  it('operates ⌘K CommandPaletteModal across 5 categories, 53 experts/4 calculators/tasks/12 settings, keyboard nav, and Esc focus return', () => {
    const openerRef = createRef<HTMLButtonElement>()
    const onClose = vi.fn()
    const onOpenExpert = vi.fn()
    const onOpenMatter = vi.fn()
    const onOpenSettingsPane = vi.fn()
    const onInvokeCalculator = vi.fn()
    const matterList: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 },
      items: [{
        itemId: 'item-1',
        matterRef: 'matter:de-vat',
        title: '德国站 VAT 申报核对',
        workspaceRef: null,
        workspaceTitle: '欧洲合规',
        partition: 'in-progress',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-27T01:00:00.000Z',
        pinned: false,
        unread: false,
      }],
    }

    // Mount opener trigger and focus it BEFORE mounting CommandPaletteModal
    const triggerHost = render(<button ref={openerRef} type="button" aria-label="打开命令面板">搜索</button>)
    const openerBtn = triggerHost.querySelector<HTMLButtonElement>('button')!
    openerBtn.focus()
    expect(document.activeElement).toBe(openerBtn)

    const paletteHost = render(
      <CommandPaletteModal
        searchTrigger={openerRef}
        matterList={matterList}
        navigate={() => {}}
        onClose={onClose}
        onOpenExpert={onOpenExpert}
        onOpenMatter={onOpenMatter}
        onOpenSettingsPane={onOpenSettingsPane}
        onInvokeCalculator={onInvokeCalculator}
      />,
    )

    const palette = paletteHost.querySelector<HTMLElement>('[data-cmdk-palette="true"]')!
    expect(palette).not.toBeNull()
    expect(palette.getAttribute('role')).toBe('dialog')
    expect(palette.getAttribute('aria-modal')).toBe('true')
    const input = palette.querySelector<HTMLInputElement>('input.cmdk-input[aria-label="搜索查询"]')!
    expect(document.activeElement).toBe(input)

    // 5 category pills in Sliding Pill SegmentedControl
    const catLabels = [...palette.querySelectorAll('.cmdk-filter-bar [role="radio"]')].map((el) => el.textContent?.trim())
    expect(catLabels).toEqual(['全部', '专家', '核算与工作流', '任务', '设置'])

    // Real-time 0ms filter: expert (律衡 AGT-043) with 24px mineral seal
    setInputValue(input, '律衡')
    const expertItem = palette.querySelector<HTMLButtonElement>('.cmdk-item')!
    expect(expertItem.textContent).toContain('律衡')
    expect(expertItem.querySelector('.expert-mineral-seal[data-seal-domain="5"]')).not.toBeNull()
    act(() => { expertItem.click() })
    expect(onOpenExpert).toHaveBeenCalledWith('AGT-043')

    // Unmount first palette and re-focus opener before mounting second palette for Esc focus-restore check
    const firstRoot = roots.pop()!
    act(() => { firstRoot.unmount() })
    containers.pop()!.remove()
    openerBtn.focus()
    expect(document.activeElement).toBe(openerBtn)

    // Re-mount fresh instance to test calculators, tasks, settings, ArrowDown/Enter, and Esc focus restore
    const host2 = render(
      <CommandPaletteModal
        searchTrigger={openerRef}
        matterList={matterList}
        navigate={() => {}}
        onClose={onClose}
        onOpenExpert={onOpenExpert}
        onOpenMatter={onOpenMatter}
        onOpenSettingsPane={onOpenSettingsPane}
        onInvokeCalculator={onInvokeCalculator}
      />,
    )
    const input2 = host2.querySelector<HTMLInputElement>('input.cmdk-input')!

    // Filter 4 calculators (毛利 -> gross_margin_breakeven_roas)
    setInputValue(input2, '毛利')
    expect(host2.querySelector('.cmdk-item')?.textContent).toContain('毛利与保本 ROAS 核算器')
    expect(host2.querySelector('.cmdk-item .expert-mineral-seal')).not.toBeNull()

    // Filter recent tasks
    setInputValue(input2, 'VAT')
    expect(host2.querySelector('.cmdk-item')?.textContent).toContain('德国站 VAT 申报核对')

    // Filter 12 settings
    setInputValue(input2, '外观')
    expect(host2.querySelector('.cmdk-item')?.textContent).toContain('外观与语言')

    // Blank query -> ArrowDown advances [aria-selected="true"], Tab switches category, Esc restores focus to opener
    setInputValue(input2, '')
    expect(host2.querySelector('.cmdk-item[aria-selected="true"]')?.getAttribute('data-option-index')).toBe('0')
    act(() => {
      input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(host2.querySelector('.cmdk-item[aria-selected="true"]')?.getAttribute('data-option-index')).toBe('1')

    // Esc closes and returns focus to opener button
    onClose.mockClear()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(openerBtn)
  })

  it('renders centered S4 FloatingToast with countdown timer bar and solid disabled action state', () => {
    const host = render(
      <div>
        <FloatingToast
          tone="undo"
          message="已归档 1 项任务"
          actionLabel="撤销"
          autoDismissMs={5000}
          actionBusy
          onAction={() => {}}
          onDismiss={() => {}}
        />
        <FloatingToast
          tone="danger"
          message="删除失败"
          autoDismissMs={5000}
          onDismiss={() => {}}
        />
      </div>,
    )

    const toasts = [...host.querySelectorAll('.sg-toast')]
    expect(toasts).toHaveLength(2)
    const undoTimer = toasts[0]!.querySelector<HTMLElement>('.sg-toast-timer-bar')
    expect(undoTimer).not.toBeNull()
    expect(undoTimer?.style.animationDuration).toBe('5000ms')
    expect(toasts[0]!.querySelector('.sg-toast-action')?.className).toContain('ds1-solid-disabled')
    // Danger toast omits countdown timer bar
    expect(toasts[1]!.querySelector('.sg-toast-timer-bar')).toBeNull()
    expect(SAGE_DESKTOP_CSS).toContain('.sg-toast-timer-bar')
    expect(SAGE_DESKTOP_CSS).toContain('@keyframes sageToastCountdown')
  })
})
