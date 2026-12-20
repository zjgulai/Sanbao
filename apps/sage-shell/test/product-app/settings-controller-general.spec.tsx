/** @vitest-environment jsdom */
/**
 * QDR.P06.settings.*: the surviving settings panes' reads have a real owner.
 *
 * ADR-0474 (Figma 最终版对齐) deleted the 常规 / 任务监控 / 语音 / 工作区索引 / 连接 / 已归档 /
 * 审计与账本 panes together with the voice/general write paths — those families are now
 * read-only context. What remains here: the appearance entry's device-preferences route, the
 * shortcuts pane's read/search/modal states, and the observed supplemental panes
 * (扩展管理 / 安全) that still read `/.sage/settings`.
 *
 * This spec drives the REAL controller against a stubbed fetch. It is deliberately about the
 * controller's own behaviour, not about a hand-written fake: a fake would re-create exactly the
 * gap the audit found.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { createSettingsController } from '../../src/product/app/desktop/settings/settings-controller.js'

const cleanups: Array<() => void> = []
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

const GENERAL = {
  qaAutoSkip: null, promptSuggestions: null, keepReadingAnchor: null,
  showToolCallCount: null, expandToolCalls: null, foldReplyProcess: null,
  notifyPermissionRequest: null, notifyWaitingAnswer: null, showMenuBarIcon: null,
}

/** A fetch that answers exactly one GET with the given body. */
function stubFetch(body: unknown, status = 200): typeof fetch {
  return (async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })) as typeof fetch
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

/**
 * QDR.P06.settings.appearance.entry: the same audit, one row over.
 *
 * Its blocker says the entry "issues no request of its own" and that the cited specs never click a
 * settings entry — so the route ref was borrowed from the pane. The re-earn it names is an
 * entry-level test that drives a real route. This one clicks the entry with a REAL
 * device-preferences controller and asserts the pane's status line follows the route answer.
 */
import type { DevicePreferencesController as DevicePreferencesControllerType } from '../../src/product/app/desktop/settings/device-preferences.js'
import { createDevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

// The closed DTO: eight requested values, all of them required. A short set is a refusal.
const PREFS_READ = {
  requested: {
    theme: 'system', language: 'zh', density: 'comfortable', fontStyle: 'sans',
    contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
  },
  savedAt: null,
  effectiveTheme: 'light',
}
const PREFS_UNAVAILABLE = {
  code: 'device-preferences-unavailable', stage: 'local-system', retryable: true, correlation: 'c-prefs',
}

async function mountAppearance(fetcher: typeof fetch): Promise<HTMLElement> {
  const prefs = createDevicePreferencesController({ fetcher, root: null })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopSettingsView, {
      controller: prefs as DevicePreferencesControllerType,
      settings: createSettingsController({ fetcher }),
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  const entry = [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(node => node.getAttribute('aria-label') === '设置项 外观与语言')
  expect(entry, 'appearance pane entry').toBeDefined()
  await act(async () => { entry!.click() })
  return container
}

describe('the appearance entry depends on its own route answer', () => {
  it('reports the saved state when the route reads', async () => {
    // The wire DTO is exactly three keys; an extra one is a closed-shape failure, not a read.
    const container = await mountAppearance(stubFetch({
      savedAt: null, effectiveTheme: 'light',
      requested: { ...PREFS_READ.requested },
    }))
    const pane = container.querySelector('section[aria-labelledby="device-preferences-title"]')
    expect(pane).not.toBeNull()
    expect(pane!.textContent).toContain('还没有保存过自定义外观')
    expect(pane!.textContent).not.toContain('暂时没加载到本机显示设置')
  })

  it('names the unverified branch instead of inventing defaults', async () => {
    // The negative control the blocker asks for: without it the read/unavailable distinction
    // would have no test, and a pane that always claims a saved state would pass.
    const container = await mountAppearance(stubFetch(PREFS_UNAVAILABLE))
    const pane = container.querySelector('section[aria-labelledby="device-preferences-title"]')
    expect(pane).not.toBeNull()
    expect(pane!.textContent).toContain('暂时没加载到本机显示设置')
    expect(pane!.textContent).not.toContain('还没有保存过自定义外观')
  })
})

describe('the shortcuts and supplemental observed panes read through the real settings controller (QDR.P06.settings.shortcuts.* / voice.save)', () => {
  async function mountSettingsPane(fetcher: typeof fetch, entryLabel: string): Promise<HTMLElement> {
    const controller = createSettingsController({ fetcher })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(DesktopSettingsView, {
        controller: inertPreferencesController,
        settings: controller,
      }))
    })
    cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
    const entry = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(node => node.getAttribute('aria-label') === entryLabel)
    expect(entry, `entry ${entryLabel}`).toBeDefined()
    await act(async () => { entry!.click() })
    return container
  }

  it('drives GET /.sage/settings on the shortcuts pane (search, send-menu, edit modal) with read vs unavailable negative controls', async () => {
    const readBody = {
      state: 'read',
      savedAt: '2026-10-25T00:00:00.000Z',
      families: { general: GENERAL, shortcuts: { bindings: [] } },
    }
    const unavailableBody = {
      code: 'settings-unavailable',
      stage: 'local-system',
      retryable: true,
      correlation: 'c-batch',
    }

    const readContainer = await mountSettingsPane(stubFetch(readBody), '设置项 快捷键')
    const readHeader = readContainer.querySelector('section[aria-label="快捷键"] header p')?.textContent ?? ''
    expect(readHeader).toContain('查看并修改常用快捷键')
    expect(readHeader).not.toContain('设置没加载出来')

    const unavailContainer = await mountSettingsPane(stubFetch(unavailableBody), '设置项 快捷键')
    const unavailHeader = unavailContainer.querySelector('section[aria-label="快捷键"] header p')?.textContent ?? ''
    expect(unavailHeader).toContain('设置没加载出来')
    expect(unavailHeader).not.toContain('只读')

    // Shortcuts sub-states (search, send-menu.open, edit.settings) on a read-driven pane
    const shortcutsPane = readContainer.querySelector('section[aria-label="快捷键"]')!
    const sendTrigger = shortcutsPane.querySelector<HTMLButtonElement>('#settings-shortcuts-send-trigger')!
    await act(async () => { sendTrigger.click() })
    expect(shortcutsPane.querySelector('#settings-shortcuts-send-options')).not.toBeNull()
    await act(async () => { sendTrigger.click() })

    const searchInput = shortcutsPane.querySelector<HTMLInputElement>('input[aria-label="搜索快捷键"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(searchInput, '关闭浮层')
    await act(async () => { searchInput.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(shortcutsPane.querySelectorAll('.settings-observed-row')).toHaveLength(1)

    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(searchInput, 'sanbao-fixture-no-match-20260921')
    await act(async () => { searchInput.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(shortcutsPane.textContent).toContain('没有找到包含“sanbao-fixture-no-match-20260921”的命令、说明或组合键。')
    const clearBtn = [...shortcutsPane.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === '清空搜索')!
    await act(async () => { clearBtn.click() })

    const editBtn = [...shortcutsPane.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === '修改 打开设置 快捷键')!
    await act(async () => { editBtn.click() })
    expect(readContainer.querySelector('[role="dialog"][aria-label="修改“打开设置”快捷键"]')).not.toBeNull()
  })

  it('drives GET /.sage/settings across the surviving supplemental settings entries with read vs unavailable negative controls', async () => {
    const readBody = {
      state: 'read',
      savedAt: '2026-10-25T00:00:00.000Z',
      families: { general: GENERAL, shortcuts: { bindings: [] } },
    }
    const unavailableBody = {
      code: 'settings-unavailable',
      stage: 'local-system',
      retryable: true,
      correlation: 'c-supp',
    }
    // Q3-23 (ADR-0442) deleted the twelve placeholder panes; ADR-0474 deleted the seven
    // Figma-absent panes (常规/任务监控/语音/工作区索引/连接/已归档/审计与账本). What is left are
    // the panes that own a real leaf read or a real navigation action.
    const supplementalLabels = [
      '安全',
    ] as const

    for (const label of supplementalLabels) {
      const readContainer = await mountSettingsPane(stubFetch(readBody), `设置项 ${label}`)
      const readHeader = readContainer.querySelector(`section[aria-label="${label}"] header p`)?.textContent ?? ''
      expect(readHeader, `${label} read`).not.toContain('暂时没加载出来')
      expect(readHeader, `${label} read`).not.toContain('正在加载')

      const unavailContainer = await mountSettingsPane(stubFetch(unavailableBody), `设置项 ${label}`)
      const unavailHeader = unavailContainer.querySelector(`section[aria-label="${label}"] header p`)?.textContent ?? ''
      expect(unavailHeader, `${label} unavailable`).toContain('暂时没加载出来')
    }

    // B4-02 (ADR-0442 Q3-04): mobile.partial retired with the 移动端 pane. The entry must be
    // absent, so there is no pane to drive — asserting absence is stronger than deleting the case.
    // Wave M2 (ADR-0693): 扩展管理 folded out of the 12-item V2 settings nav into 工具目录.
    expect(document.querySelector('[aria-label="设置项 扩展管理"]')).toBeNull()
    expect(document.querySelector('[aria-label="设置项 移动端"]')).toBeNull()
  })
})
