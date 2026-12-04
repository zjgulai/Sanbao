/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SettingsPane } from '../../src/product/app/desktop/settings/settings-view.js'
import {
  SETTINGS_FOLDED_GROUPS,
  SETTINGS_NAV_GROUPS,
  SETTINGS_PANES,
  SETTINGS_PANE_KEYWORDS,
  filterSettingsPanes,
  type SettingsNavPaneId,
} from '../../src/product/app/desktop/settings/settings-nav-schema.js'
import { UsageCompactStatus } from '../../src/product/app/desktop/settings/usage-compact-status.js'

const cleanups: Array<() => void> = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

// Compile-time bidirectional identity proof with settings-view.tsx SettingsPane
function asSettingsPane(id: SettingsNavPaneId): SettingsPane { return id }
function asNavPaneId(id: SettingsPane): SettingsNavPaneId { return id }

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('SUI-04 settings 3+1 nav schema & UsageCompactStatus', () => {
  it('defines the 3+1 seller groups covering all 15 SettingsPane items cleanly', () => {
    expect(SETTINGS_NAV_GROUPS).toEqual(['个人与外观', '能力与安全', '系统与支持', '企业管理'])
    expect(SETTINGS_FOLDED_GROUPS.size).toBe(1)
    expect(SETTINGS_FOLDED_GROUPS.has('企业管理')).toBe(true)

    expect(SETTINGS_PANES).toHaveLength(15)
    const ids = SETTINGS_PANES.map((entry) => entry.pane)
    expect(new Set(ids).size).toBe(15)
    for (const id of ids) {
      expect(asNavPaneId(asSettingsPane(id))).toBe(id)
      expect(SETTINGS_PANE_KEYWORDS[id].trim().length).toBeGreaterThan(0)
    }

    const byGroup = Object.fromEntries(
      SETTINGS_NAV_GROUPS.map((group) => [
        group,
        SETTINGS_PANES.filter((entry) => entry.group === group).map((entry) => entry.pane),
      ]),
    )
    expect(byGroup).toEqual({
      个人与外观: ['profile', 'appearance', 'shortcuts', 'notifications'],
      能力与安全: ['models', 'memory', 'extensions', 'tools', 'security'],
      系统与支持: ['diagnostics', 'about'],
      企业管理: ['enterprise-members', 'enterprise-quota', 'enterprise-policy', 'enterprise-offboarding'],
    })
  })

  it('filters panes by Chinese label and bilingual keywords', () => {
    expect(filterSettingsPanes('')).toHaveLength(15)
    expect(filterSettingsPanes('  deepseek ').map((e) => e.pane)).toContain('models')
    expect(filterSettingsPanes('崩溃').map((e) => e.pane)).toEqual(['diagnostics'])
    expect(filterSettingsPanes('外观').map((e) => e.pane)).toEqual(['appearance'])
    expect(filterSettingsPanes('企业')).toHaveLength(4)
  })

  it('renders UsageCompactStatus across read, unavailable, and undefined states without any 4-col table', async () => {
    const readRoot = await mount(createElement(UsageCompactStatus, {
      usage: {
        state: 'read',
        plan: { remaining: 120, total: 500 },
        resources: { remaining: 40, total: 100 },
        readAt: '2026-12-01T08:00:00Z',
      },
    }))
    expect(readRoot.querySelector('table')).toBeNull()
    expect(readRoot.textContent).toContain('120 / 500')
    expect(readRoot.textContent).toContain('40 / 100')

    const unavailRoot = await mount(createElement(UsageCompactStatus, {
      usage: { state: 'unavailable', reason: 'billing-provider-offline' },
    }))
    expect(unavailRoot.querySelector('table')).toBeNull()
    const statusBox = unavailRoot.querySelector('.usage-compact-status')!
    expect(statusBox.getAttribute('data-reason')).toBe('billing-provider-offline')
    expect(unavailRoot.textContent).not.toContain('billing-provider-offline')

    const pendingRoot = await mount(createElement(UsageCompactStatus, { usage: undefined }))
    expect(pendingRoot.querySelector('table')).toBeNull()
    expect(pendingRoot.textContent).toContain('云端能力待接入')
    expect(pendingRoot.textContent).toContain('尚未连接云端商业账户服务')
  })
})
