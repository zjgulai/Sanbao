// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import {
  EXPERT_SEAL_DOMAINS,
  listAll53ExpertSealIds,
  resolveExpertSealDomain,
  resolveExpertSealMeta,
} from '../../src/product/experts/expert-seal-palette.js'
import { resolveSageStyleTokens } from '../../src/product/theme-tokens.js'
import { SAGE_DESKTOP_CSS } from '../../src/product/app/desktop/styles.js'
import { SETTINGS_V2_VISIBLE_NAV } from '../../src/product/app/desktop/settings/settings-nav-schema.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import {
  AtelierSkeleton,
  InfoPopover,
  StatusDot,
  ThinkingDot,
} from '../../src/product/app/desktop/ui/atelier-primitives.js'
import { Button } from '../../src/product/app/desktop/ui/button.js'
import { SegmentedControl } from '../../src/product/app/desktop/ui/choice-controls.js'
import { ExpertPortrait } from '../../src/product/app/desktop/ui/expert-avatar.js'
import {
  SAGE_MOTION_TOKEN_NAMES,
  SAGE_MOTION_TOKENS,
  renderSageMotionTokenCss,
} from '../../src/product/motion-tokens.js'
import { PageHeader, PageHeaderZone0Context } from '../../src/product/app/desktop/ui/page-header.js'

const SHELL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const STYLES_5 = ['fashion-editorial', 'sage', 'sharp-electric', 'comfortable-legible', 'minimal-focus'] as const

const roots: Root[] = []
const containers: HTMLDivElement[] = []

function render(node: React.ReactNode): HTMLDivElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  roots.push(root)
  containers.push(host)
  return host
}

function luminance(hex: string): number {
  const ch = hex.slice(1).match(/../g)!.map((p) => Number.parseInt(p, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!
}

function contrast(fg: string, bg: string): number {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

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

describe('Wave D1 Atelier 3.0 Foundation (ADR-0721)', () => {
  it('delivers S0..S4 tonal surfaces, calibrated radii, and WCAG 2.2 AA >= 4.5:1 across all 10 surfaces', () => {
    const expectedRadii: Record<(typeof STYLES_5)[number], string> = {
      'fashion-editorial': '12px',
      sage: '14px',
      'sharp-electric': '16px',
      'comfortable-legible': '12px',
      'minimal-focus': '7px',
    }

    for (const style of STYLES_5) {
      for (const mode of ['light', 'dark'] as const) {
        const t = resolveSageStyleTokens(style, mode)
        expect(t.radius, `${style}/${mode} radius`).toBe(expectedRadii[style])
        expect(t.success, `${style}/${mode} success`).toBe(mode === 'light' ? '#1f7a54' : '#3fb884')
        expect(t.warning, `${style}/${mode} warning`).toBe(mode === 'light' ? '#b46914' : '#e29a3b')
        expect(t.danger, `${style}/${mode} danger`).toBe(mode === 'light' ? '#b53d24' : '#e86f54')
        for (const key of ['sidebar', 'canvas', 'surface', 'raised', 's4', 's4-border', 'brand-soft', 'skeleton-peak', 'seal-ink'] as const) {
          expect(t[key], `${style}/${mode}.${key}`).toMatch(/^#[0-9a-f]{6}$/iu)
        }
        // Core text pairs on S0..S4
        for (const bg of [t.sidebar, t.canvas, t.surface, t.raised, t.s4]) {
          expect(contrast(t.ink, bg), `${style}/${mode} ink on ${bg}`).toBeGreaterThanOrEqual(4.5)
        }
        for (const bg of [t.sidebar, t.canvas, t.surface, t.raised]) {
          expect(contrast(t.muted, bg), `${style}/${mode} muted on ${bg}`).toBeGreaterThanOrEqual(4.5)
        }
        for (const bg of [t.canvas, t.surface, t.raised]) {
          expect(contrast(t.faint, bg), `${style}/${mode} faint on ${bg}`).toBeGreaterThanOrEqual(4.5)
        }
        expect(contrast(t['primary-text'], t.primary), `${style}/${mode} primary`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['disabled-text'], t.disabled), `${style}/${mode} disabled`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(t['tag-text'], t['brand-soft']), `${style}/${mode} tag-soft`).toBeGreaterThanOrEqual(4.5)
        for (const d of ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'] as const) {
          expect(contrast(t['seal-ink'], t[d]), `${style}/${mode} seal-ink on ${d}`).toBeGreaterThanOrEqual(4.5)
          const softKey = `${d}-soft` as const
          expect(contrast(t[d], t[softKey]), `${style}/${mode} ${d} border on ${softKey} (WCAG 1.4.11)`).toBeGreaterThanOrEqual(3.0)
        }
      }
    }
    expect(SAGE_DESKTOP_CSS).not.toMatch(/(?:linear|radial|conic)-gradient\(/iu)
  })

  it('emits M3 calibrated motion tokens with prefers-reduced-motion fallback and wires both document shells', () => {
    expect(SAGE_MOTION_TOKEN_NAMES).toEqual(['spring-stage', 'spring-pill', 'tactile-press'])
    expect(SAGE_MOTION_TOKENS['spring-stage']).toBe('300ms cubic-bezier(0.22, 1, 0.36, 1)')
    expect(SAGE_MOTION_TOKENS['spring-pill']).toBe('200ms cubic-bezier(0.25, 1.04, 0.32, 1)')
    expect(SAGE_MOTION_TOKENS['tactile-press']).toBe('90ms ease-out')

    const css = renderSageMotionTokenCss()
    expect(css).toContain('--spring-stage: 300ms cubic-bezier(0.22, 1, 0.36, 1);')
    expect(css).toContain('--spring-pill: 200ms cubic-bezier(0.25, 1.04, 0.32, 1);')
    expect(css).toContain('--tactile-press: 90ms ease-out;')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toContain('--spring-stage: 0.01ms linear;')

    const desktopDoc = readFileSync(join(SHELL_ROOT, 'src/main/shell/desktop-document.ts'), 'utf8')
    const harnessBuild = readFileSync(join(SHELL_ROOT, 'scripts/build-web-harness.mjs'), 'utf8')
    expect(desktopDoc).toContain('renderSageMotionTokenCss()')
    expect(harnessBuild).toContain('renderSageMotionTokenCss()')
  })

  it('supports 4-tier Button variants, 3 size tiers, solid disabled, and SegmentedControl keyboard/disabled semantics', () => {
    const onSelect = vi.fn()
    const host = render(
      <div>
        <Button variant="primary" size="lg">主要操作</Button>
        <Button variant="secondary" size="md">次要操作</Button>
        <Button variant="outlined" size="sm">线框操作</Button>
        <Button variant="ghost">幽灵操作</Button>
        <Button variant="outlined" disabled>不可点击</Button>
        <SegmentedControl
          label="视图切换"
          value="a"
          onChange={onSelect}
          options={[{ value: 'a', label: '列表' }, { value: 'b', label: '卡片' }]}
        />
        <SegmentedControl
          label="禁用分段"
          value="a"
          disabled
          onChange={onSelect}
          options={[{ value: 'a', label: '仅读' }, { value: 'b', label: '编辑' }]}
        />
      </div>,
    )

    const buttons = [...host.querySelectorAll('button')]
    expect(buttons[0]!.className).toContain('sg-button')
    expect(buttons[0]!.className).toContain('sg-btn-lg')
    expect(buttons[1]!.className).toContain('sg-button-secondary')
    expect(buttons[2]!.className).toContain('sg-button-outlined')
    expect(buttons[2]!.className).toContain('sg-btn-sm')
    expect(buttons[3]!.className).toContain('text-button')
    expect(buttons[4]!.className).toContain('ds1-solid-disabled')
    expect(buttons[4]!.getAttribute('aria-disabled')).toBe('true')

    const radios = [...host.querySelectorAll<HTMLButtonElement>('[role="radiogroup"][aria-label="视图切换"] [role="radio"]')]
    expect(radios).toHaveLength(2)
    act(() => {
      radios[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(onSelect).toHaveBeenCalledWith('b')

    const disabledRadios = [...host.querySelectorAll<HTMLButtonElement>('[role="radiogroup"][aria-label="禁用分段"] [role="radio"]')]
    expect(disabledRadios[0]!.className).toContain('ds1-solid-disabled')
    expect(disabledRadios[0]!.getAttribute('aria-disabled')).toBe('true')
  })

  it('renders StatusDot, AtelierSkeleton, ThinkingDot, and InfoPopover with hover/click/Esc focus restore', () => {
    const host = render(
      <div>
        <StatusDot tone="success" label="运行中" />
        <StatusDot tone="warning" label="待确认" />
        <StatusDot tone="danger" label="已拦截" />
        <AtelierSkeleton />
        <ThinkingDot />
        <InfoPopover content="规则说明正文" label="查看规则说明" />
      </div>,
    )

    expect(host.querySelector('.sg-status-dot[data-tone="success"] .sg-status-dot-label')?.textContent).toBe('运行中')
    expect(host.querySelector('.sg-status-dot[data-tone="warning"] .sg-status-dot-mark')).not.toBeNull()
    expect(host.querySelector('.sg-status-dot[data-tone="danger"]')).not.toBeNull()
    expect(host.querySelector('.sg-atelier-skeleton')).not.toBeNull()
    expect(host.querySelector('.sg-thinking-dot')).not.toBeNull()

    const trigger = host.querySelector<HTMLButtonElement>('.sg-info-popover-trigger')!
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('.sg-info-popover')).toBeNull()

    // Click toggle opens S4 popover
    act(() => { trigger.click() })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('.sg-info-popover[role="tooltip"]')?.textContent).toBe('规则说明正文')

    // Escape closes popover and restores focus to trigger
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('.sg-info-popover')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('renders PageHeader infoTooltip beside H1 while preserving Zone 0 status pod', () => {
    const host = render(
      <PageHeaderZone0Context.Provider value={<span>运行正常</span>}>
        <PageHeader
          title="工作流"
          count={12}
          subtitle="可复用的经营流程"
          infoTooltip="工作流按步骤推进，每一步保留审计痕迹。"
        />
      </PageHeaderZone0Context.Provider>,
    )

    const titleRow = host.querySelector('.sg-page-header-title-row')!
    expect(titleRow.querySelector('h1')?.textContent).toBe('工作流')
    expect(titleRow.querySelector('.sg-info-popover-trigger')?.getAttribute('aria-label')).toBe('工作流规则说明')
    expect(host.querySelector('.sg-page-header-zone0[data-zone0-status="true"]')?.textContent).toBe('运行正常')

    act(() => { titleRow.querySelector<HTMLButtonElement>('.sg-info-popover-trigger')!.click() })
    expect(host.querySelector('.sg-info-popover')?.textContent).toContain('工作流按步骤推进')
  })

  it('maps all 53 real experts to 6 mineral seal domains (8/8/7/15/9/6) and renders seal attributes on ExpertPortrait', () => {
    const ids = listAll53ExpertSealIds()
    expect(ids).toHaveLength(53)
    expect(ids).toEqual(EXPERT_REGISTRY.experts.map((e) => e.id))

    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
    for (const id of ids) {
      const domain = resolveExpertSealDomain(id)
      expect(domain).toBeGreaterThanOrEqual(1)
      expect(domain).toBeLessThanOrEqual(6)
      counts[domain] = (counts[domain] ?? 0) + 1
    }
    expect(counts).toEqual({ 1: 8, 2: 8, 3: 7, 4: 15, 5: 9, 6: 6 })
    expect(resolveExpertSealMeta('AGT-043').id).toBe(5)
    expect(EXPERT_SEAL_DOMAINS[1].mineral).toBe('陶泥朱砂')
    expect(EXPERT_SEAL_DOMAINS[5].mineral).toBe('烟霞绛紫')
    // Custom experts resolve deterministically in 1..6
    const customDomain = resolveExpertSealDomain('CUSTOM-EXPERT-01')
    expect(customDomain).toBeGreaterThanOrEqual(1)
    expect(customDomain).toBeLessThanOrEqual(6)
    expect(resolveExpertSealDomain('CUSTOM-EXPERT-01')).toBe(customDomain)

    const host = render(<ExpertPortrait expertId="AGT-043" alias="律衡" />)
    const sealEl = host.querySelector('.expert-mineral-seal[data-seal-domain="5"]')
    expect(sealEl).not.toBeNull()
    expect(sealEl?.getAttribute('data-expert-id')).toBe('AGT-043')
  })

  it('preserves the locked 12-item settings rail order and active terracotta vertical indicator rule', () => {
    expect(SETTINGS_V2_VISIBLE_NAV.map((item) => item.label)).toEqual([
      '个人资料', '用量与账单', '外观与语言', '通知',
      '记忆', '快捷键', '模型', '工具目录', '安全',
      '企业管理', '帮助与诊断', '关于 Sage',
    ])

    const host = render(<DesktopSettingsView initialPane="appearance" />)
    const navButtons = [...host.querySelectorAll<HTMLButtonElement>('.settings-nav ul button')]
    expect(navButtons).toHaveLength(12)
    const active = host.querySelector<HTMLButtonElement>('.settings-nav ul button[aria-current="page"]')
    expect(active?.textContent?.trim()).toBe('外观与语言')
    expect(SAGE_DESKTOP_CSS).toContain('.settings-nav button[aria-current="page"]::before')
    expect(SAGE_DESKTOP_CSS).toContain('background: var(--sage-brand)')
  })
})
