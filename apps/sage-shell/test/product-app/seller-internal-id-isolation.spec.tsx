/** @vitest-environment jsdom */
/**
 * W51-T10 / WP-D04-05: 卖家命名隔离的渲染级反例（不变量 12）。
 *
 * 静态门禁 `scripts/gates/gate-ui-terminology.mjs` 只扫源码字面量；本文件渲染三处经营场景界面，
 * 逐个切换筛选状态，收集渲染后的可见文本节点与 `VISIBLE_ATTRIBUTES` 属性值，断言不出现内部编号。
 * 跳过的子树与门禁白名单一致：`[data-tech-detail="true"]` 与 `.sage-tech-detail-flat`（默认折叠诊断区）。
 */
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { VISIBLE_ATTRIBUTES } from '../../../../scripts/gates/gate-ui-terminology.mjs'
import { BUSINESS_FOCUS_AREAS } from '../../src/domain/business-scenarios-catalog.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client.js'
import { ScenarioQuickEntry } from '../../src/product/app/desktop/composer/scenario-quick-entry.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { KnowledgeOwnershipGroups } from '../../src/product/app/desktop/knowledge/knowledge-ownership-view.js'
import { DesktopLocaleProvider, type DesktopLocale } from '../../src/product/app/desktop/ui/i18n.js'

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

const CATALOG_SUB_ID_PATTERN = new RegExp(
  `(?<![A-Za-z0-9.$¥€])(?:${BUSINESS_FOCUS_AREAS.map((area) => escapeRegExp(area.subId)).join('|')})(?![A-Za-z0-9.%])`,
  'u',
)
// 编号边界匹配（不依赖整串 ^...$ 锚定）：既覆盖嵌入中文/空格的 "场景 1.1"、"场景1.1"、"专家 SH1"、
// "字段subId"，也不误伤合法规则版本（如 "v1.0"、"v0.9"）、多段语义版本（"0.2.11"）或百分比（"15.5%"）。
const INTERNAL_ID_MORPHOLOGY = /(?<![A-Za-z0-9])SCN-\d+|(?<![A-Za-z0-9.$¥€])(?:[1-9]\d?\.[1-9]\d?)(?![A-Za-z0-9.%])|(?<![A-Za-z0-9])(?:SH|AM|TT|MP)\d+(?![A-Za-z0-9])|(?<![A-Za-z])subId(?![A-Za-z0-9])/u
const hasInternalId = (text: string): boolean =>
  INTERNAL_ID_MORPHOLOGY.test(text) || CATALOG_SUB_ID_PATTERN.test(text)
const TECH_DETAIL_SELECTOR = '[data-tech-detail="true"], .sage-tech-detail-flat'
const LOCALES: readonly DesktopLocale[] = ['zh', 'en']

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

async function mount(element: ReactElement, locale: DesktopLocale): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(DesktopLocaleProvider, { locale }, element)) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

/** 收集卖家可见文本节点与可见属性值，返回命中内部编号的条目。 */
function findInternalIdLeaks(root: Element, state: string): string[] {
  const leaks: string[] = []
  const check = (where: string, value: string) => {
    const text = value.trim()
    if (text !== '' && hasInternalId(text)) leaks.push(`[${state}] ${where}: ${JSON.stringify(text)}`)
  }
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.parentElement?.closest(TECH_DETAIL_SELECTOR)) continue
    check('text', node.nodeValue ?? '')
  }
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (element.closest(TECH_DETAIL_SELECTOR)) continue
    for (const attribute of VISIBLE_ATTRIBUTES) {
      const value = element.getAttribute(attribute)
      if (value !== null) check(`@${attribute} <${element.tagName.toLowerCase()}>`, value)
    }
  }
  return leaks
}

/** 依次点击 `selector` 命中的每个按钮（每次重新查询，容忍重渲染），每个状态都收集一次。 */
function clickEach(
  container: HTMLElement,
  selector: string,
  label: string,
  onState: (state: string) => void,
): number {
  const count = container.querySelectorAll(selector).length
  for (let index = 0; index < count; index += 1) {
    const button = container.querySelectorAll<HTMLElement>(selector)[index]
    if (button === undefined) continue
    act(() => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    onState(`${label}#${String(index)} ${button.textContent?.trim() ?? ''}`)
  }
  return count
}

describe('WP-D04-05 seller-visible internal ID isolation (render level)', () => {
  it('INV-12/positive-control: detects standalone and embedded SCN-001, 1.1, SH1/AM2/TT4/MP3 and subId while sparing legitimate v1.0 / percentages', () => {
    expect(BUSINESS_FOCUS_AREAS.length).toBeGreaterThanOrEqual(52)
    const fixture = document.createElement('section')
    fixture.innerHTML = [
      '<p>SCN-001 新品上架</p>',
      '<span>1.1</span>',
      '<span>场景 1.1 进入判断</span>',
      '<span>场景10.2复盘</span>',
      '<button aria-label="SH1"></button>',
      '<button aria-label="专家 SH1 诊断" title="平台 AM2 与 TT4 / MP3"></button>',
      '<p>字段 subId 泄漏</p>',
      '<p>v1.0 · Amazon 有效评论规则 · 转化率 15.5% · 版本 0.2.11</p>',
      '<div data-tech-detail="true">SCN-999 诊断区 1.1 SH1</div>',
    ].join('')
    const leaks = findInternalIdLeaks(fixture, 'fixture')
    expect(leaks).toHaveLength(8)
    const joined = leaks.join('\n')
    expect(joined).toContain('SCN-001')
    expect(joined).toContain('场景 1.1 进入判断')
    expect(joined).toContain('场景10.2复盘')
    expect(joined).toContain('专家 SH1 诊断')
    expect(joined).toContain('平台 AM2 与 TT4 / MP3')
    expect(joined).toContain('字段 subId 泄漏')
    expect(joined).not.toContain('v1.0')
    expect(joined).not.toContain('SCN-999')
  })

  it('INV-12/workflows-pane: no internal ID across tab, scenario, focus and platform filter states', async () => {
    for (const locale of LOCALES) {
      const leaks: string[] = []
      const container = await mount(createElement(WorkflowsPane, { onOpenExpert: vi.fn() }), locale)
      const collect = (state: string) => { leaks.push(...findInternalIdLeaks(container, `${locale} ${state}`)) }
      collect('initial')
      const scenarios = clickEach(container, '[aria-label="经营场景筛选"] button', 'scenario', (state) => {
        collect(state)
        clickEach(container, '[aria-label="经营细分筛选"] button', `${state} > focus`, collect)
      })
      const platforms = clickEach(container, '[aria-label="平台筛选"] button', 'platform', collect)
      clickEach(container, '[aria-label="工作流分类"] [role="tab"], [aria-label="工作流分类"] button', 'tab', collect)
      expect(scenarios).toBeGreaterThan(1)
      expect(platforms).toBeGreaterThan(1)
      expect(leaks).toEqual([])
    }
  })

  it('INV-12/scenario-quick-entry: no internal ID across every home scenario chip', async () => {
    for (const locale of LOCALES) {
      const leaks: string[] = []
      const container = await mount(createElement(ScenarioQuickEntry, { onSelectPrompt: vi.fn() }), locale)
      const collect = (state: string) => { leaks.push(...findInternalIdLeaks(container, `${locale} ${state}`)) }
      collect('initial')
      const chips = clickEach(container, '[data-scenario-quick-entry="true"] .sg-facet-row button', 'scenario', collect)
      expect(chips).toBeGreaterThan(1)
      expect(leaks).toEqual([])
    }
  })

  it('INV-12/knowledge-scenario-filter: no internal ID across every business-scenario knowledge filter', async () => {
    const bases: DesktopKnowledgeBase[] = [{
      baseId: 'kb-synthetic', name: '合成知识库', kind: 'local', scope: 'workspace',
      workspaceRefs: [], documentCount: 1, updatedAt: '2026-12-17', path: '/tmp/kb-synthetic',
      ownershipScope: 'business_scenario',
    }]
    for (const locale of LOCALES) {
      const leaks: string[] = []
      const container = await mount(createElement(KnowledgeOwnershipGroups, {
        bases,
        renderBase: (base) => createElement('li', { key: base.baseId }, base.name),
      }), locale)
      const collect = (state: string) => { leaks.push(...findInternalIdLeaks(container, `${locale} ${state}`)) }
      collect('initial')
      // 归属层级按钮的 aria-label 随 locale 变化；按「经营场景 / business scenario」文案选中。
      const layerButton = [...container.querySelectorAll<HTMLButtonElement>('button')]
        .find((button) => /经营场景|business scenario/iu.test(button.getAttribute('aria-label') ?? button.textContent ?? ''))
      expect(layerButton).toBeDefined()
      act(() => { layerButton!.click() })
      const filterSelector = '[role="group"].sg-facet-row button'
      const filters = clickEach(container, filterSelector, 'scenario-filter', collect)
      expect(filters).toBeGreaterThan(1)
      expect(leaks).toEqual([])
    }
  })
})
