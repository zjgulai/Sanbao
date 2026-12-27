/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkflowsPane, type WorkflowCatalogItem } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { WorkflowDetailDrawer } from '../../src/product/app/desktop/extensions/workflow-detail-drawer.js'
import { SessionPlanCard } from '../../src/product/app/desktop/session/session-plan-card.js'
import { DesktopSessionView, type DesktopSessionViewProps } from '../../src/product/app/desktop/session/session-view.js'
import type { DesktopPlans } from '../../src/product/app/desktop/session/session.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(el: Element): Promise<void> {
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

const SAMPLE_CATALOG: readonly WorkflowCatalogItem[] = [
  {
    slug: 'user-sentiment-analysis',
    title: '用户情绪分析',
    scenario: '新品机会与老品改良',
    status: 'live',
    badgeLabel: '可试跑',
    summary: '抓取近 90 天商品评论并聚类痛点。',
    description: '读取 Amazon 有效评论样本并交付分析简报。',
    priceLabel: '按实际有效评论计价',
    priceBadge: '内测白名单免扣费',
    policyNote: '交付合格才结算，交付后 3 天内可申诉。',
    ruleVersion: 'v1.0',
    supportedInputs: 'Amazon ASIN',
    deliverables: '分析简报 + 话术表',
    used: true,
    scheduled: false,
  },
  {
    slug: 'listing-localization-beta',
    title: '欧洲多语种上架核查',
    scenario: '新市场进入与上架',
    status: 'coming-soon',
    badgeLabel: '筹备中',
    summary: '核查德语和法语站点的文案与包装规范。',
    description: '按目标站点法规核查包装标识与合规措辞。',
    priceLabel: '预计按次计费',
    priceBadge: '即将开放',
    policyNote: '开放后按确认报价执行。',
    ruleVersion: 'v0.1-preview',
    supportedInputs: '产品卖点表 + 站点清单',
    deliverables: '合规整改报告',
    used: false,
    scheduled: true,
  },
]

describe('Wave R2 Stitch 2.7 alignment (A01-A03, A06, A12)', () => {
  it('renders WorkflowsPane tabs, filters, empty state, and 400px live/coming-soon drawers', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const onOpenMarket = vi.fn()
    const onOpenExternal = vi.fn()

    const container = mountElement(createElement(WorkflowsPane, {
      catalog: SAMPLE_CATALOG,
      onRefresh: vi.fn(),
      onOpenMarket,
      onOpenExternal,
    }))

    const marketTab = container.querySelector<HTMLButtonElement>('button[aria-label="前往市场"]')!
    await click(marketTab)
    expect(onOpenMarket).toHaveBeenCalledTimes(1)

    const scheduledBtn = [...container.querySelectorAll('.wf-sliding-pill .sg-segmented-item')].find((el) => el.textContent === '定期运行')!
    await click(scheduledBtn)
    expect(container.querySelectorAll('.wf-card').length).toBe(1)
    expect(container.querySelector('.wf-card')?.getAttribute('data-workflow-slug')).toBe('listing-localization-beta')
    const comingBtn = container.querySelector<HTMLButtonElement>('.wf-card .wf-disabled-cta')!
    expect(comingBtn.disabled).toBe(true)

    await click(container.querySelector('button[aria-label="查看「欧洲多语种上架核查」工作流详情"]')!)
    const comingDrawer = container.querySelector('.wf-detail-drawer')!
    expect(comingDrawer.getAttribute('data-workflow-status')).toBe('coming-soon')
    expect(comingDrawer.textContent).toContain('筹备中 · 暂未开放调用')
    expect(comingDrawer.querySelector<HTMLButtonElement>('.wf-disabled-cta')?.disabled).toBe(true)

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('.wf-detail-drawer')).toBeNull()

    const allViewBtn = [...container.querySelectorAll('.wf-sliding-pill .sg-segmented-item')].find((el) => el.textContent === '全部')!
    await click(allViewBtn)
    await click(container.querySelector('button[aria-label="查看「用户情绪分析」工作流详情"]')!)
    const liveDrawer = container.querySelector('.wf-detail-drawer')!
    expect(liveDrawer.getAttribute('data-workflow-status')).toBe('live')

    const copyBtn = [...liveDrawer.querySelectorAll('button')].find((el) => el.textContent === '接入其他 AI 工具')!
    expect(liveDrawer.textContent).toContain('暂未提供外部直连地址')
    expect(liveDrawer.textContent).not.toContain('sage://workflows/')
    await click(copyBtn)
    await flush()
    expect(writeText).not.toHaveBeenCalled()
    expect(liveDrawer.textContent).not.toContain('sage://workflows/')

    const toggleBtn = liveDrawer.querySelector<HTMLButtonElement>('.wf-drawer-spec-toggle')!
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    await click(toggleBtn)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(liveDrawer.querySelector('.wf-drawer-spec-body')).toBeNull()

    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索工作流"]')!
    setInputValue(search, '不存在的工作流关键词')
    expect(container.querySelector('.wf-empty-search')).not.toBeNull()
    await click(container.querySelector('.wf-empty-search button')!)
    expect(container.querySelectorAll('.wf-card').length).toBe(2)
  })

  it('copies only an explicitly provided connectUri and keeps missing-address guidance visible', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const explicitUri = 'https://sagegogo.com/connect/user-sentiment-analysis'
    const container = mountElement(createElement(WorkflowDetailDrawer, {
      item: { ...SAMPLE_CATALOG[0]!, connectUri: explicitUri },
      onClose: vi.fn(),
      onUse: vi.fn(),
    }))
    const copyBtn = [...container.querySelectorAll('button')].find((el) => el.textContent === '接入其他 AI 工具')!
    await click(copyBtn)
    await flush()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(String((writeText.mock.calls as unknown[][])[0]![0])).toContain(explicitUri)
    expect(container.textContent).toContain('标准工具连接：' + explicitUri)
    expect(container.textContent).toContain('✓ 已复制')
    expect(container.textContent).not.toContain('sage://workflows/')
  })

  it('supports A06 SessionPlanCard step add, reorder, delete, persist, and replan', async () => {
    const fetchMock = vi.fn(async () => Response.json({ state: 'ok', planId: 'plan:revised-1' }))
    vi.stubGlobal('fetch', fetchMock)

    const onPlansChanged = vi.fn()
    const onReplan = vi.fn()
    const plans: DesktopPlans = {
      state: 'read',
      lastStepRun: null,
      plans: [{
        planId: 'plan-a06',
        title: '德国站竞品监测方案',
        state: 'draft',
        steps: [
          { stepNo: 1, title: '抓取前20价格带', readiness: 'ready', readinessNote: '' },
          { stepNo: 2, title: '汇总退货差评原因', readiness: 'ready', readinessNote: '' },
        ],
      }],
    }

    const container = mountElement(createElement(SessionPlanCard, {
      plans,
      matterRef: 'matter:r2',
      onPlansChanged,
      onReplan,
    }))

    await click(container.querySelector('button[aria-label="添加步骤 德国站竞品监测方案"]')!)
    setInputValue(container.querySelector<HTMLInputElement>('input[aria-label="新增步骤输入 德国站竞品监测方案"]')!, '生成德语整改清单')
    const addConfirm = [...container.querySelectorAll('.sage-plan-add-row button')].find((b) => b.textContent === '添加')!
    await click(addConfirm)

    let titles = [...container.querySelectorAll('.sage-plan-step-title')].map((el) => el.textContent)
    expect(titles).toEqual(['抓取前20价格带', '汇总退货差评原因', '生成德语整改清单'])

    await click(container.querySelector('button[aria-label="上移步骤 德国站竞品监测方案 第 3 步"]')!)
    titles = [...container.querySelectorAll('.sage-plan-step-title')].map((el) => el.textContent)
    expect(titles).toEqual(['抓取前20价格带', '生成德语整改清单', '汇总退货差评原因'])

    await click(container.querySelector('button[aria-label="删除步骤 德国站竞品监测方案 第 1 步"]')!)
    titles = [...container.querySelectorAll('.sage-plan-step-title')].map((el) => el.textContent)
    expect(titles).toEqual(['生成德语整改清单', '汇总退货差评原因'])

    await click(container.querySelector('button[aria-label="重新拆解 德国站竞品监测方案"]')!)
    expect(onReplan).toHaveBeenCalledTimes(1)
    expect(onReplan.mock.calls[0]![0]).toContain('1. 生成德语整改清单')
    expect(onReplan.mock.calls[0]![0]).toContain('2. 汇总退货差评原因')

    await click(container.querySelector('button[aria-label="保存修订方案 德国站竞品监测方案"]')!)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe('/.sage/plans')
    expect(JSON.parse(String(init.body))).toEqual({
      action: 'update',
      planId: 'plan-a06',
      title: '德国站竞品监测方案',
      steps: ['生成德语整改清单', '汇总退货差评原因'],
    })
    expect(onPlansChanged).toHaveBeenCalledTimes(1)
  })

  it('wires A12 offline read-only banner, reconnect CTA, and preserved unsent draft', async () => {
    const onReconnect = vi.fn()
    const baseProps: DesktopSessionViewProps = {
      title: '德语站点上架同步',
      execution: 'idle',
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      readOnlyOffline: true,
      onReconnect,
      currentDraft: '重连后请顺便更新第 12–18 号 SKU 的德语副标题。',
      messages: [],
      turns: [],
    }

    const container = mountElement(createElement(DesktopSessionView, baseProps))
    const banner = container.querySelector('[data-offline-mode="read-only"]')!
    expect(banner).not.toBeNull()
    expect(banner.textContent).toContain('连接中断 · 本地只读')
    const reconnectBtn = banner.querySelector<HTMLButtonElement>('.session-offline-reconnect')!
    expect(reconnectBtn.textContent).toBe('立即重连同步')
    await click(reconnectBtn)
    expect(onReconnect).toHaveBeenCalledTimes(1)

    const draftBox = container.querySelector('[data-offline-draft="preserved"]')!
    expect(draftBox).not.toBeNull()
    expect(draftBox.textContent).toContain('只读保护中')
    expect(draftBox.textContent).toContain('重连后请顺便更新第 12–18 号 SKU 的德语副标题。')
  })
})
