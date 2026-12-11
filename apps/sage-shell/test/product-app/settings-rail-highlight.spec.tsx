/** @vitest-environment jsdom */
/**
 * T-W1-04 A1 (Stitch 25/25b + 68–81): the settings rail highlight.
 *
 * Every settings subpage lives under `账号与设置`, so the 256px rail must light exactly one row
 * while any of them is open: the bottom-left account entry. It must never light a 工作 item
 * (收件 / 进行中) that the subpage does not belong to.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AccountEntry } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { Page } from '../../src/product/app/desktop/desktop-home-content.js'

const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

const unavailable = { kind: 'unavailable' as const, code: null }
const preferences: DevicePreferencesController = {
  snapshot: () => ({ read: unavailable, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailable,
  save: async () => ({ outcome: 'refused', read: unavailable }),
}

function mount(currentPage: Page): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(AccountEntry, {
      account: { read: { kind: 'unavailable', code: null }, busy: false, onAction: async () => undefined, onRefresh: async () => undefined },
      navigate: () => undefined,
      preferences,
      currentPage,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

describe('AccountEntry：设置页侧栏高亮隔离（T-W1-04 A1）', () => {
  it('设置页打开时，底部账号行是唯一高亮：aria-current=page + active', () => {
    const row = mount('账号与设置').querySelector('.account-row')
    expect(row?.getAttribute('aria-current')).toBe('page')
    expect(row?.className).toContain('active')
  })

  it('非设置页时账号行不高亮（收件）', () => {
    const row = mount('收件').querySelector('.account-row')
    expect(row?.getAttribute('aria-current')).toBeNull()
    expect(row?.className).not.toContain('active')
  })

  it('非设置页时账号行不高亮（进行中）', () => {
    const row = mount('进行中').querySelector('.account-row')
    expect(row?.getAttribute('aria-current')).toBeNull()
    expect(row?.className).not.toContain('active')
  })
})
