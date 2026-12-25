/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarketPluginDrawer } from '../src/product/app/desktop/extensions/market-plugin-drawer.js'
import { WorkflowDetailDrawer } from '../src/product/app/desktop/extensions/workflow-detail-drawer.js'
import { SessionSideChatDrawer } from '../src/product/app/desktop/session/session-side-chat-drawer.js'
import { DesktopSettingsView } from '../src/product/app/desktop/settings/settings-view.js'
import { SAGE_DESKTOP_CSS } from '../src/product/app/desktop/styles.js'
import { AccountEntry } from '../src/product/app/desktop/ui/sidebar-account-entry.js'
import type { DevicePreferencesController } from '../src/product/app/desktop/settings/device-preferences.js'

const disposers: Array<() => void> = []
const inertPrefs: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  disposers.push(() => { act(() => { root.unmount() }); host.remove() })
  return host
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { disposers.splice(0).reverse().forEach((fn) => fn()); vi.unstubAllGlobals() })

describe('Wave U2 (ADR-0714) shell craft invariants', () => {
  it('removes .shell-topline CSS and forbids color-mix(in srgb) in shipped desktop stylesheet', () => {
    expect(SAGE_DESKTOP_CSS).not.toContain('.shell-topline')
    expect(SAGE_DESKTOP_CSS).not.toContain('color-mix(in srgb')
    expect(SAGE_DESKTOP_CSS).toContain('select:disabled, .sg-select:disabled')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-excel-diff-backdrop')
    expect(SAGE_DESKTOP_CSS).toContain('.sage-drawer-scrim')
  })

  it('derives AccountEntry avatar 李/本 and exposes menu with 实时用量与上下文', () => {
    const signedInHost = mount(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { auth: 'signed-in', runtime: 'ready', displayName: '李琳', trialActive: false, identityFailure: null } },
        busy: false,
        onAction: async () => {},
        onRefresh: async () => {},
      },
      preferences: inertPrefs,
      navigate: () => {},
    }))
    const trigger = signedInHost.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger.querySelector('.avatar')?.textContent).toBe('李')
    act(() => { trigger.click() })
    expect(signedInHost.querySelector('#sage-account-menu')?.getAttribute('role')).toBe('menu')
    expect(signedInHost.querySelector('button[aria-label="实时用量与上下文"]')).not.toBeNull()

    const signedOutHost = mount(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { auth: 'signed-out', runtime: 'ready', trialActive: false, identityFailure: null } },
        busy: false,
        onAction: async () => {},
        onRefresh: async () => {},
      },
      preferences: inertPrefs,
      navigate: () => {},
    }))
    expect(signedOutHost.querySelector('.avatar')?.textContent).toBe('本')
  })

  it('renders strictly 12 flat settings nav entries without 返回应用 or 搜索设置', () => {
    const host = mount(createElement(DesktopSettingsView, { controller: inertPrefs, onBack: () => {} }))
    const nav = host.querySelector('[aria-label="设置导航"]')!
    expect(nav.querySelectorAll('li button')).toHaveLength(12)
    expect(host.querySelector('button[aria-label="返回应用"]')).toBeNull()
    expect(nav.querySelector('input')).toBeNull()
  })

  it('uses .sage-drawer-scrim on detail drawers and omits it on A10a side-chat drawer', () => {
    const wfHost = mount(createElement(WorkflowDetailDrawer, {
      item: {
        slug: 'product-storyboard', title: '商品分镜', scenario: '8.1', status: 'coming-soon',
        badgeLabel: '筹备中', summary: '摘要', description: '描述', priceLabel: '300 credits',
        priceBadge: '占位价', policyNote: '说明', ruleVersion: 'v1', supportedInputs: '输入', deliverables: '输出',
      },
      onClose: () => {},
      onUse: () => {},
    }))
    expect(wfHost.querySelector('.sage-drawer-scrim')).not.toBeNull()
    expect(wfHost.querySelector('section.wf-detail-drawer[role="dialog"][aria-modal="true"]')).not.toBeNull()

    const mpHost = mount(createElement(MarketPluginDrawer, {
      entry: {
        id: 'browser-skill', displayName: 'BrowserSkill', packageName: '@wxg/browser-skill',
        category: '自动化', trust: 'official', version: '1.0.0', summary: '说明', origin: 'official',
        permissions: '只读', credentials: [], extensionPoints: [], declaredSkills: [], declaredConnectors: [],
        declaredTools: [], installable: true, peerStatus: 'ok',
      } as never,
      installState: { kind: 'idle' },
      submitError: null,
      onClose: () => {},
      onInstall: () => {},
    }))
    expect(mpHost.querySelector('.sage-drawer-scrim')).not.toBeNull()
    expect(mpHost.querySelector('section.plugin-drawer[role="dialog"][aria-modal="true"]')).not.toBeNull()

    const scHost = mount(createElement(SessionSideChatDrawer, {
      open: true,
      sideChats: { state: 'read', items: [] },
      onClose: () => {},
    }))
    expect(scHost.querySelector('.sage-drawer-scrim')).toBeNull()
    expect(scHost.querySelector('section.sage-side-chat-drawer[role="dialog"][aria-modal="true"]')).not.toBeNull()
  })
})
