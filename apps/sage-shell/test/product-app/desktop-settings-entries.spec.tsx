/** @vitest-environment jsdom */
/**
 * The remaining settings entries (QDR.P06.settings.*.entry).
 *
 * Every entry is reached through the real navigation — the same button a user clicks — and each
 * pane must render its observed heading plus an honest state: either a real structure pane, or the
 * supplemental observed-shell with its own scope sentence. This spec pins per-entry behaviour so
 * the row's evidence is about what the pane does, not about the file existing.
 *
 * ADR-0474 (Figma 最终版对齐) deleted the seven Figma-absent panes — 常规 / 任务监控 / 语音 /
 * 工作区索引 / 连接 / 已归档 / 审计与账本 — together with their wired controls; this table is
 * the surviving set. 模型 is left out on purpose: it legitimately renders an API Key field, so
 * the no-credential assertion below would be a false negative there. Its own evidence lives in
 * desktop-settings-model-routes.spec.tsx and desktop-settings-r17b.spec.tsx.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type { DesktopReadoutDiagnostics } from '../../src/product/app/desktop/client/client-readout-parsers.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function mount(diagnostics?: DesktopReadoutDiagnostics) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(DesktopSettingsView, {
      controller: inertController,
      ...(diagnostics === undefined ? {} : { diagnostics }),
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function navEntry(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button'))
    .find((item) => item.getAttribute('aria-label') === `设置项 ${label}`)
  if (found === undefined) throw new Error(`missing settings entry: ${label}`)
  return found as HTMLButtonElement
}

function openPane(container: HTMLElement, label: string): HTMLElement {
  act(() => { navEntry(container, label).click() })
  const current = container.querySelector('[aria-current="page"]')
  if (current === null) throw new Error(`no current entry after opening ${label}`)
  return container.querySelector('.settings-pane') as HTMLElement
}

/**
 * label -> the heading the pane must render, and the honest statement it must carry.
 *
 * Panes that do not use the generic "不保存任何设置" sentence state their own scope: 扩展管理 is
 * managed on the sidebar page, 个人资料 shows no credential, 审计与账本 refuses to claim an empty
 * ledger, and the four 企业管理 panes name the missing organization domain. Asserting the generic
 * sentence there would have forced the implementation to change its honest copy to match a test.
 */
const PANES: ReadonlyArray<{ label: string, heading: string, honest: string | null }> = [
  { label: '个人资料', heading: '个人资料', honest: '不会显示密码或密钥' },
  { label: '用量与账单', heading: '用量与账单', honest: null },
  { label: '外观与语言', heading: '外观与显示', honest: null },
  { label: '通知', heading: '通知', honest: null },
  { label: '记忆', heading: '记忆', honest: null },
  { label: '快捷键', heading: '快捷键', honest: null },
  { label: '工具目录', heading: '工具目录', honest: '还没加载到工具目录' },
  { label: '安全', heading: '安全', honest: null },
  { label: '企业管理', heading: '企业管理', honest: '企业级多部门成员编排' },
  { label: '帮助与诊断', heading: '帮助与诊断', honest: null },
  { label: '关于 Sage', heading: '关于 Sage', honest: '保存在这台电脑上' },
]

describe('every settings entry opens its own pane (QDR.P06.settings.*.entry)', () => {
  for (const pane of PANES) {
    it(`opens ${pane.label} and renders ${pane.heading} honestly`, () => {
      const container = mount()
      const region = openPane(container, pane.label)
      expect(navEntry(container, pane.label).getAttribute('aria-current')).toBe('page')
      // The pane shows its own heading — not a neighbouring pane's.
      const heading = region.querySelector('h1, h2')
      expect(heading?.textContent).toBe(pane.heading)
      if (pane.honest !== null) {
        // The honest negative for observed-only shells: each states its own scope rather than
        // presenting live controls that would write nothing.
        expect(region.textContent).toContain(pane.honest)
      }
      // No pane fabricates a stored value or a credential.
      expect(region.innerHTML).not.toMatch(/api[_-]?key/iu)
      expect(region.textContent).not.toMatch(/Bearer\s/iu)
    })
  }

  // ADR-0491 D5: the diagnostics pane leads with the one action (导出诊断包); the runtime
  // identifiers stay in the DOM but sit inside a folded 技术详情 block.
  it('folds the runtime readings on 帮助与诊断 and keeps the export action outside the fold', () => {
    const region = openPane(mount(), '帮助与诊断')
    const readings = region.querySelector('ul[aria-label="诊断读数"]')
    const fold = readings?.closest('details') as HTMLDetailsElement | null
    expect(fold).not.toBeNull()
    expect(fold!.open).toBe(false)
    expect(fold!.querySelector('summary')?.textContent).toBe('技术详情：运行环境')
    expect(readings?.textContent).toContain('内核版本')
    const exportButton = region.querySelector('button[aria-label="导出诊断包"]')
    expect(exportButton).not.toBeNull()
    expect(exportButton!.closest('details')).toBeNull()
    // The export action comes before the folded detail in reading order.
    expect(exportButton!.compareDocumentPosition(fold!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // B5: the About pane states the build stamp honestly — an internal self-signed image says so,
  // a notarized release image claims the notarized disclosure and drops the Gatekeeper note,
  // and an unpackaged run says 开发构建 rather than guessing a posture.
  it('states the packaged build stamp and the unnotarized signing posture on 关于 Sage', () => {
    const diagnostics: DesktopReadoutDiagnostics = {
      appVersion: '0.1.7',
      build: { distribution: 'internal', trialBuild: true, signingMode: 'local-self-signed', notarized: false },
      dataRoot: '/Users/someone/Library/Application Support/Sage',
      harnessVersion: null, protocolVersion: null, profileGeneration: null,
      manifestSha256Short: null, manifestVerified: false,
    }
    const region = openPane(mount(diagnostics), '关于 Sage')
    expect(region.textContent).toContain('0.1.7')
    expect(region.textContent).toContain('内测试用版')
    expect(region.textContent).toContain('本机自签名，未公证')
    expect(region.textContent).toContain('~/Library/Application Support/Sage')
    expect(region.textContent).toContain('无法验证开发者')
  })

  // ADR-0539: the first notarized release batch reads 正式版 + the notarized disclosure,
  // and the Gatekeeper bypass note must not appear — there is nothing to bypass.
  it('states the release channel and notarized posture on 关于 Sage', () => {
    const diagnostics: DesktopReadoutDiagnostics = {
      appVersion: '0.2.1',
      build: { distribution: 'release', trialBuild: false, signingMode: 'developer-id', notarized: true },
      dataRoot: '/Users/someone/Library/Application Support/Sage',
      harnessVersion: null, protocolVersion: null, profileGeneration: null,
      manifestSha256Short: null, manifestVerified: false,
    }
    const region = openPane(mount(diagnostics), '关于 Sage')
    expect(region.textContent).toContain('0.2.1')
    expect(region.textContent).toContain('正式版')
    expect(region.textContent).toContain('Developer ID 签名，已通过 Apple 公证')
    expect(region.textContent).not.toContain('未公证')
    expect(region.textContent).not.toContain('无法验证开发者')
    expect(region.textContent).not.toContain('内测构建')
  })

  it('says 开发构建 when no packaged stamp exists', () => {
    const region = openPane(mount({
      appVersion: '0.1.7', build: null, dataRoot: '/sage-data',
      harnessVersion: null, protocolVersion: null, profileGeneration: null,
      manifestSha256Short: null, manifestVerified: false,
    }), '关于 Sage')
    expect(region.textContent).toContain('开发构建')
    expect(region.textContent).not.toContain('本机自签名')
  })

  it('switches across all four enterprise tabs inside 企业管理', () => {
    const container = mount()
    const region = openPane(container, '企业管理')
    for (const [tabLabel, sectionLabel] of [
      ['策略与审计', '策略与审计'],
      ['成员与角色', '成员与部门'],
      ['额度分配', '额度'],
      ['离职交接', '办理离职'],
    ] as const) {
      const tab = Array.from(region.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="企业管理分类"] [role="tab"]'))
        .find((el) => el.textContent?.trim() === tabLabel)!
      expect(tab, tabLabel).toBeDefined()
      act(() => { tab.click() })
      expect(region.querySelector(`section[aria-label="${sectionLabel}"]`)?.textContent).toContain('企业级多部门成员编排')
    }
  })

  // Wave M2 (ADR-0693 / Stitch 68): strictly 12 V2 settings nav entries.
  it('lists exactly the twelve V2 entries the navigation declares', () => {
    const container = mount()
    const nav = container.querySelector('[aria-label="设置导航"]') as HTMLElement
    expect(nav.querySelectorAll('li button')).toHaveLength(12)
    expect(nav.querySelectorAll('button')).toHaveLength(12)
    for (const folded of ['扩展管理', '成员与部门', '企业额度', '策略与审计', '办理离职']) {
      expect(container.querySelector(`[aria-label="设置项 ${folded}"]`), folded).toBeNull()
    }
  })

  // The deletions are pinned by name: a pane that quietly came back would have no route behind it.
  it('no longer lists the deleted placeholder panes', () => {
    const container = mount()
    for (const label of [
      'QQQ 游乐场', '模式配置', '桌面宠物', '数据导入', '钩子', '电脑操控',
      'Git', 'Worktrees', '实验功能', '网络',
      // ADR-0474: the seven Figma-absent panes.
      '常规', '任务监控', '语音', '工作区索引', '连接', '已归档', '审计与账本',
    ]) {
      expect(container.querySelector(`[aria-label="设置项 ${label}"]`), label).toBeNull()
    }
  })

  it('marks exactly one entry as current at a time', () => {
    const container = mount()
    const countCurrent = () => container.querySelectorAll('[aria-current="page"]').length
    expect(countCurrent()).toBe(1)
    for (const pane of PANES.slice(0, 6)) {
      openPane(container, pane.label)
      expect(countCurrent(), pane.label).toBe(1)
    }
  })
})
