/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FEATURE_GATES,
  FEATURE_GATE_IDS,
  getFeatureGate,
  isFeatureWired,
  listFeatureGatesByState,
  type FeatureGateId,
} from '../../src/product/feature-gate.js'
import { FeatureGateNotice } from '../../src/product/app/desktop/ui/feature-gate-banner.js'

const EXPECTED_IDS: readonly FeatureGateId[] = [
  'auth.oidc-cloud',
  'billing.cloud-quota',
  'billing.invoices-topup',
  'billing.cloud-task-ledger',
  'app.auto-updater',
  'notifications.email',
  'enterprise.admin-panes',
  'workspace.member-sharing',
  'automation.computer-use',
  'i18n.english-pack',
]

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('FeatureGate registry and UI notice (E2E-01, ADR-0590)', () => {
  it('declares all 10 Bucket B/D gates with honest summaries, fallbacks, and reconciled ADR refs', () => {
    expect(FEATURE_GATE_IDS).toEqual(EXPECTED_IDS)
    expect(Object.keys(FEATURE_GATES)).toHaveLength(10)

    for (const id of EXPECTED_IDS) {
      const gate = getFeatureGate(id)
      expect(gate.id).toBe(id)
      expect(gate.title.trim().length).toBeGreaterThan(0)
      expect(gate.honestSummary.trim().length).toBeGreaterThan(0)
      expect(gate.fallbackGuidance.trim().length).toBeGreaterThan(0)
      // Must never point to stale ADR-0581..0584 governance ADRs after ADR-0585..0590 renumbering
      expect(gate.ownerAdr).not.toMatch(/ADR-058[1-4]\b/)
      const expectedWired = id === 'app.auto-updater' || id === 'i18n.english-pack'
      expect(isFeatureWired(id)).toBe(expectedWired)
    }

    expect(getFeatureGate('billing.cloud-task-ledger').ownerAdr).toContain('ADR-0586')
    expect(getFeatureGate('workspace.member-sharing').ownerAdr).toContain('ADR-0587')
    expect(listFeatureGatesByState('cloud-pending')).toHaveLength(5)
    expect(listFeatureGatesByState('deferred')).toHaveLength(3)
    expect(listFeatureGatesByState('wired').map((g) => g.id)).toEqual(['app.auto-updater', 'i18n.english-pack'])
  })

  it('renders banner and inline variants with accessible role, badge, honest summary, and fallback', async () => {
    const bannerContainer = await mount(createElement(FeatureGateNotice, { gateId: 'billing.cloud-quota' }))
    const banner = bannerContainer.querySelector('aside[data-feature-gate-id="billing.cloud-quota"]')!
    expect(banner).not.toBeNull()
    expect(banner.getAttribute('role')).toBe('status')
    expect(banner.getAttribute('data-feature-gate-state')).toBe('cloud-pending')
    expect(banner.textContent).toContain('云端能力待接入')
    expect(banner.textContent).toContain('本机运行汇总')

    const compactInline = await mount(createElement(FeatureGateNotice, {
      gateId: 'notifications.email',
      variant: 'inline',
      compact: true,
      className: 'custom-slot',
    }))
    const notice = compactInline.querySelector('div[data-feature-gate-id="notifications.email"]')!
    expect(notice.className).toBe('sg-feature-gate sg-feature-gate-inline is-compact custom-slot')
    expect(notice.textContent).toContain('云端能力待接入')
    expect(notice.textContent).toContain(getFeatureGate('notifications.email').honestSummary)
    expect(notice.textContent).not.toContain(getFeatureGate('notifications.email').fallbackGuidance)
  })
})
