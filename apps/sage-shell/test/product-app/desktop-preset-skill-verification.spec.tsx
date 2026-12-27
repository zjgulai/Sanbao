/** @vitest-environment jsdom */
/** T-W4-06 / WP15.10: only L3 renders 「已验证」. L0–L2 must render no level word at all. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'
import { PresetSkillDetail, PresetSkillGroups } from '../../src/product/app/desktop/extensions/preset-skills-view.js'
import type { SkillVerificationLevel } from '../../src/product/app/desktop/extensions/preset-skill-verification.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const levels: Readonly<Record<string, SkillVerificationLevel>> = {
  'ecommerce-quarterly-strategy': 'L3',
  'ab-test-setup': 'L2',
  'ecommerce-monthly-review': 'L1',
  'conflict-of-interest-check': 'L0',
}

function cardOf(container: HTMLElement, id: string): HTMLElement {
  const card = container.querySelector<HTMLElement>(`article[data-extension-id="${id}"]`)
  expect(card).not.toBeNull()
  return card!
}

describe('T-W4-06 skill verification badge', () => {
  it('shows 已验证 only on an L3 card', async () => {
    const container = await mount(createElement(PresetSkillGroups, { query: '', onOpen: () => {}, verificationLevels: levels }))
    const verified = cardOf(container, 'ecommerce-quarterly-strategy').querySelector('[data-skill-verified="L3"]')
    expect(verified?.textContent).toBe('已验证')
    expect(container.textContent).not.toMatch(/\bL[0-2]\b/)
  })

  it('renders no badge and no level word for L0, L1 and L2', async () => {
    const container = await mount(createElement(PresetSkillGroups, { query: '', onOpen: () => {}, verificationLevels: levels }))
    for (const id of ['ab-test-setup', 'ecommerce-monthly-review', 'conflict-of-interest-check']) {
      const card = cardOf(container, id)
      expect(card.querySelector('[data-skill-verified]')).toBeNull()
      expect(card.querySelector('[data-badge="verified"]')).toBeNull()
      expect(card.textContent).not.toContain('已验证')
      expect(card.textContent).not.toMatch(/\bL[0-2]\b/)
    }
  })

  it('defaults an unknown skill to L0, so no badge appears without a reviewed ledger', async () => {
    const container = await mount(createElement(PresetSkillGroups, { query: '', onOpen: () => {} }))
    expect(cardOf(container, 'ecommerce-quarterly-strategy').querySelector('[data-skill-verified]')).toBeNull()
    expect(cardOf(container, 'ecommerce-quarterly-strategy').querySelector('[data-badge="verified"]')).toBeNull()
    expect(container.textContent).not.toContain('已验证')
  })

  it('the 45 detail mirrors the card rule: L3 yes, L2 no', async () => {
    const catalog = presetSkillCatalog()
    const l3 = await mount(createElement(PresetSkillDetail, {
      skill: catalog.byId.get('ecommerce-quarterly-strategy')!, onBack: () => {}, verificationLevels: levels,
    }))
    expect(l3.querySelector('[data-skill-verified="L3"]')?.textContent).toBe('已验证')

    const l2 = await mount(createElement(PresetSkillDetail, {
      skill: catalog.byId.get('ab-test-setup')!, onBack: () => {}, verificationLevels: levels,
    }))
    expect(l2.querySelector('[data-skill-verified]')).toBeNull()
    expect(l2.textContent).not.toContain('已验证')
    expect(l2.textContent).not.toMatch(/\bL[0-2]\b/)
  })
})
