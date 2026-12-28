/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDiagnosticBundle } from '../../src/main/settings/diagnostics-bundle.js'
import { ExtensionsPage } from '../../src/product/app/desktop/extensions/extensions-page.js'
import { PluginMarketBoard } from '../../src/product/app/desktop/extensions/plugin-market.js'
import { PLUGIN_MARKET_REGISTRY } from '../../src/product/plugin-market-registry.generated.js'
import { ApprovalsSection, ClarificationsSection } from '../../src/product/app/desktop/session/session-control-sections.js'
import { SAGE_STYLE_NAMES, SAGE_THEME_TOKEN_NAMES, resolveSageStyleTokens } from '../../src/product/theme-tokens.js'

const cleanups: Array<() => void> = []

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

describe('Wave S5A: Stitch 2.7 Soft Tokens, 10-Surface Palette & C9 Residual Copy Cleanup', () => {
  it('resolves success-soft / warning-soft / danger-soft and calibrated unread/primary across all 10 style×mode combinations', () => {
    expect(SAGE_THEME_TOKEN_NAMES).toContain('success-soft')
    expect(SAGE_THEME_TOKEN_NAMES).toContain('warning-soft')
    expect(SAGE_THEME_TOKEN_NAMES).toContain('danger-soft')

    for (const style of SAGE_STYLE_NAMES) {
      for (const mode of ['light', 'dark'] as const) {
        const resolved = resolveSageStyleTokens(style, mode)
        expect(resolved['success-soft'], `${style}.${mode}.success-soft`).toMatch(/^#[0-9a-f]{6}$/iu)
        expect(resolved['warning-soft'], `${style}.${mode}.warning-soft`).toMatch(/^#[0-9a-f]{6}$/iu)
        expect(resolved['danger-soft'], `${style}.${mode}.danger-soft`).toMatch(/^#[0-9a-f]{6}$/iu)
      }
    }

    expect(resolveSageStyleTokens('sage', 'light').unread).toBe('#396397')
    expect(resolveSageStyleTokens('sage', 'dark').primary).toBe('#f1f5f9')
    expect(resolveSageStyleTokens('sage', 'dark').brand).toBe('#7aa5dc')
    expect(resolveSageStyleTokens('sharp-electric', 'light').unread).toBe('#c8102e')
    expect(resolveSageStyleTokens('minimal-focus', 'light').unread).toBe('#b53508')
    expect(resolveSageStyleTokens('minimal-focus', 'dark').unread).toBe('#ff8a5c')
  })

  it('emits seller-facing diagnostic check labels without Harness or Host banned terms', () => {
    const bundle = createDiagnosticBundle({
      generatedAt: '2026-12-13T00:00:00.000Z',
      appVersion: '0.2.6',
      platform: 'darwin',
      snapshot: { kind: 'active', harnessVersion: '2.0.10', hostProtocolVersion: '1.0.0' },
      dataRoot: '/tmp/nonexistent-sage-root',
    })
    const labels = bundle.checks.map((c) => c.label)
    expect(labels).toContain('运行内核版本')
    expect(labels).toContain('本地服务协议版本')
    expect(labels.join(' ')).not.toMatch(/\b(Harness|Host)\b/u)
  })

  it('never leaks raw requestId strings into visible approval/clarification textContent', () => {
    const root = mount(createElement('div', null,
      createElement(ApprovalsSection, {
        approvals: {
          state: 'read',
          pending: [],
          lapsed: [{ requestId: 'req-secret-901', toolName: '导出报表', lapse: 'stopped' }],
          receipts: [{ requestId: 'req-secret-902', state: 'effective', outcome: 'allowed-once', code: null, via: 'grant' }],
        },
      }),
      createElement(ClarificationsSection, {
        clarifications: {
          state: 'read',
          pending: [],
          deferred: [{ requestId: 'req-secret-903', reason: 'stopped', questions: [] }],
          receipts: [{ requestId: 'req-secret-904', state: 'accepted' }],
        },
      }),
    ))

    const text = root.textContent ?? ''
    expect(text).not.toContain('req-secret-')
    expect(text).not.toContain('requestId')
    expect(text).toContain('导出报表')
    expect(text).toContain('审批回执')
    expect(text).toContain('澄清回执')
  })

  it('cleans Plugin / Skill / 世代 / attestation terms from extensions menus and market cards', async () => {
    const firstEntry = PLUGIN_MARKET_REGISTRY.find((entry) => entry.id !== 'seller-protocol')!
    const root = mount(createElement('div', null,
      createElement(ExtensionsPage),
      createElement(PluginMarketBoard, {
        query: '',
        category: '全部',
        installReader: async () => ({
          kind: 'read',
          job: {
            id: 'job-s5a-1',
            name: firstEntry.name,
            spec: firstEntry.installSpec,
            mountId: firstEntry.id,
            phase: 'installed',
            startedAt: '2026-12-13T10:00:00.000Z',
            finishedAt: '2026-12-13T10:00:02.000Z',
            generation: 'gen12345678',
            code: null,
            detail: null,
            artifactSetDigest: null,
            pairDrift: false,
          },
          installs: [],
        }),
      }),
    ))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    const addPluginBtn = root.querySelector<HTMLButtonElement>('button[aria-label="添加扩展包"]')!
    act(() => { addPluginBtn.click() })
    const pluginMenuText = root.querySelector('[role="menu"][aria-label="扩展包添加菜单"]')?.textContent ?? ''
    expect(pluginMenuText).not.toMatch(/Plugin|世代/u)

    const addSkillTab = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.includes('技能'))!
    act(() => { addSkillTab.click() })
    const addSkillBtn = root.querySelector<HTMLButtonElement>('button[aria-label="添加技能"]')!
    act(() => { addSkillBtn.click() })
    const skillMenuText = root.querySelector('[role="menu"][aria-label="技能添加菜单"]')?.textContent ?? ''
    expect(skillMenuText).not.toMatch(/Skill/u)

    const toggleInstallHelp = root.querySelector<HTMLButtonElement>(`button[aria-label="${firstEntry.displayName} 安装说明"]`)!
    act(() => { toggleInstallHelp.click() })

    const installStateText = root.querySelector('[data-install-state-line]')?.textContent ?? ''
    const installNoteText = root.querySelector('.market-card-install')?.textContent ?? ''
    expect(installStateText).toContain('版本记录 #gen12345')
    expect(`${installStateText}\n${installNoteText}`).not.toMatch(/世代|attestation/u)
  })
})
