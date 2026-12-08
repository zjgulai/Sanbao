/** @vitest-environment jsdom */
/** D5.5/D5.6: the 进行中 runs panel and the 账号与设置 Sage Credits card over a stubbed
 *  `/.sage/store`. Runs show per-state badges and leave the list once accepted or past the
 *  appeal window; credits show balance, this period and the top-up link to the website
 *  billing page; a failed read is an inline alert with 重试, never an empty or invented one. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resetStoreActivityForTests } from '../../src/product/app/desktop/extensions/store-activity-client.js'
import { resetStoreCatalogForTests } from '../../src/product/app/desktop/extensions/store-catalog-client.js'
import { StoreRunsPanel } from '../../src/product/app/desktop/extensions/store-runs-panel.js'
import { StoreCreditsSection } from '../../src/product/app/desktop/settings/store-credits-section.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { DESKTOP_COPY_EN } from '../../src/product/app/desktop/ui/copy-catalog-en.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'

const ACC = '0b6c1a52-3a4e-4d7e-9a35-6f2f3c1d9e01'
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

const catalogAnswer = (account: string | null = ACC) => ({
  state: 'read',
  value: { accounts: account === null ? [] : [{ id: ACC, name: '个人', kind: 'personal', role: 'owner' }], account, workflows: [], productUpdates: true },
})
const runRow = (runId: string, over: Record<string, unknown> = {}) => ({
  run_id: runId, workflow: 'content-review', workflow_name_zh: '工业级内容审核', workflow_name_en: 'Industrial-grade content review',
  state: 'running', waiting: false, cancel_requested: false, progress: { done: 0, total: 5 }, charged: '0',
  appeal_deadline: null, accepted_at: null, appeal: null, failure_code: '', ...over,
})
const runsAnswer = (items: readonly object[]) => ({ state: 'read', view: 'runs', value: { items, offset: 0, next_offset: null, counts: {}, role: 'owner', scope: 'account' } })
const fundingAnswer = () => ({
  state: 'read', view: 'funding',
  value: { workflow: 'content-review', runnable: true, beta: false, funding: { scope: 'account', available: '120', seat: null, shared: null, cap: null }, role: 'owner' },
})
const usageAnswer = (items: readonly object[] = [
  { id: 'content-review', name_zh: '工业级内容审核', name_en: 'Industrial-grade content review', runs: 3, units: 12, charged: '100', refunded: '0', month_charged: '30', reserved: '15', list_charge: '100' },
  { id: 'storyboard', name_zh: '商品分镜', name_en: 'Product storyboard', runs: 1, units: 2, charged: '40', refunded: '0', month_charged: '20', reserved: '0', list_charge: '40' },
]) => ({ state: 'read', view: 'usage', value: { group: 'workflow', items, scope: 'account' } })

let answers: Record<string, () => unknown>
let hanging: ReadonlySet<string>
let fetcher: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  resetStoreCatalogForTests()
  resetStoreActivityForTests()
  hanging = new Set()
  answers = {
    catalog: () => catalogAnswer(),
    runs: () => runsAnswer([]),
    funding: fundingAnswer,
    usage: () => usageAnswer(),
  }
  fetcher = vi.fn(async (url: string) => {
    if (url.startsWith('/.sage/store?')) {
      const view = new URLSearchParams(url.slice('/.sage/store?'.length)).get('view') ?? ''
      if (hanging.has(view)) return new Promise<Response>(() => {})
      const answer = answers[view]
      return Response.json(answer === undefined ? { state: 'refused', code: 'not-stubbed' } : answer())
    }
    return Response.json({ state: 'unavailable', code: 'not-stubbed' })
  })
  vi.stubGlobal('fetch', fetcher)
})
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

const settle = async () => { await act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }) }
async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  await settle()
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const mountRuns = () => mount(createElement(StoreRunsPanel))
const mountCredits = (onOpenExternal?: (url: string) => void, locale: 'zh' | 'en' = 'zh') =>
  mount(createElement(DesktopLocaleProvider, { locale }, createElement(StoreCreditsSection, { ...(onOpenExternal === undefined ? {} : { onOpenExternal }) })))
const click = async (node: Element) => { await act(async () => { (node as HTMLElement).click() }); await settle() }
const byText = (scope: ParentNode, text: string): HTMLButtonElement => {
  const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((node) => node.textContent?.trim() === text)
  expect(found, `button ${text}`).toBeDefined()
  return found!
}

describe('进行中 › 工作流运行 (D5.5)', () => {
  it('lists each in-flight state with its badge and detail line, and drops runs past the window', async () => {
    answers.runs = () => runsAnswer([
      runRow('R0000000QA', { state: 'queued', waiting: true }),
      runRow('R0000000RB', { state: 'running', progress: { done: 2, total: 5 } }),
      runRow('R0000000RC', { state: 'running', cancel_requested: true, progress: { done: 1, total: 5 } }),
      runRow('R0000000DD', { state: 'delivered', progress: { done: 5, total: 5 }, charged: '10', appeal_deadline: inDays(2), can_accept: true, can_appeal: true }),
      runRow('R0000000AE', { state: 'delivered', progress: { done: 5, total: 5 }, charged: '10', appeal_deadline: inDays(2), appeal: { number: 7, state: 'open' } }),
      runRow('R0000000CF', { state: 'cancelled', progress: { done: 1, total: 2 }, appeal_deadline: inDays(1) }),
      runRow('R0000000XG', { state: 'delivered', accepted_at: inDays(-1), appeal_deadline: inDays(2) }),
      runRow('R0000000XH', { state: 'delivered', appeal_deadline: inDays(-1) }),
    ])
    const container = await mountRuns()
    const rows = Array.from(container.querySelectorAll<HTMLElement>('.store-runs-row'))
    expect(rows.map((row) => row.getAttribute('data-run'))).toEqual(['R0000000QA', 'R0000000RB', 'R0000000RC', 'R0000000DD', 'R0000000AE', 'R0000000CF'])
    const badges = rows.map((row) => row.querySelector('.store-tag')?.textContent)
    expect(badges).toEqual(['排队中', '运行中', '正在取消', '已交付 · 可申诉', '申诉中', '已取消'])
    expect(rows[1]!.textContent).toContain('已完成 2/5')
    expect(rows[3]!.textContent).toContain('已扣 10 credits')
    expect(rows[3]!.textContent).toContain('前可验收或申诉')
    expect(rows[4]!.textContent).toContain('申诉 7 处理中')
    expect(rows[5]!.textContent).toContain('已取消 · 交付 1/2')
    expect(rows[0]!.querySelector('.store-tag')?.getAttribute('data-tone')).toBe('neutral')
    expect(rows[1]!.querySelector('.store-tag')?.getAttribute('data-tone')).toBe('success')
    expect(rows[3]!.querySelector('.store-tag')?.getAttribute('data-tone')).toBe('warning')
  })

  it('shows the empty note when nothing is in flight', async () => {
    const container = await mountRuns()
    expect(container.querySelector('.store-runs-list')).toBeNull()
    expect(container.textContent).toContain('当前没有进行中的工作流运行。')
  })

  it('shows the loading note while the read is in flight', async () => {
    hanging = new Set(['runs'])
    const container = await mountRuns()
    expect(container.textContent).toContain('正在读取工作流运行…')
    expect(container.querySelector('.store-runs-list')).toBeNull()
  })

  it('a failed read is an inline alert with 重试, never an empty list, and recovers', async () => {
    answers.runs = () => ({ state: 'refused', code: 'store-unreachable' })
    const container = await mountRuns()
    const alert = container.querySelector<HTMLElement>('[role="alert"]')
    expect(alert?.getAttribute('data-reason')).toBe('store-unreachable')
    expect(alert?.textContent).toBe('工作流运行暂时读不出来，请重试。')
    expect(alert?.textContent).not.toContain('store-unreachable')
    expect(container.querySelector('.store-runs-list')).toBeNull()
    answers.runs = () => runsAnswer([runRow('R0000000RB', { progress: { done: 2, total: 5 } })])
    await click(byText(container, '重试'))
    expect(container.querySelector('.store-runs-row')?.textContent).toContain('已完成 2/5')
  })

  it('asks a signed-out user to sign in', async () => {
    answers.catalog = () => ({ state: 'refused', code: 'store-sign-in-required' })
    const container = await mountRuns()
    expect(container.textContent).toContain('登录后显示你的工作流运行。')
    expect(container.querySelector('.store-runs-list')).toBeNull()
  })

  it('刷新 re-reads the runs of the same account', async () => {
    const container = await mountRuns()
    const before = fetcher.mock.calls.filter(([url]) => String(url).includes('view=runs')).length
    await click(container.querySelector('button[aria-label="刷新工作流运行列表"]')!)
    const after = fetcher.mock.calls.filter(([url]) => String(url).includes('view=runs')).length
    expect(after).toBe(before + 1)
  })
})

describe('账号与设置 › Sage Credits (D5.6)', () => {
  it('shows balance, this period, reserved and the per-workflow detail', async () => {
    const container = await mountCredits()
    const kv = container.querySelector('.store-credits-kv')
    expect(kv?.textContent).toContain('余额')
    expect(kv?.textContent).toContain('120 credits')
    expect(kv?.textContent).toContain('本期已用')
    expect(kv?.textContent).toContain('50 credits')
    expect(kv?.textContent).toContain('预留中')
    expect(kv?.textContent).toContain('15 credits')
    const detail = container.querySelector('details.store-credits-detail')
    expect(detail?.querySelector('summary')?.textContent).toBe('用量详情')
    await click(detail!.querySelector('summary')!)
    const items = Array.from(container.querySelectorAll('.store-credits-items li')).map((row) => row.textContent)
    expect(items[0]).toContain('工业级内容审核')
    expect(items[0]).toContain('本期 30 credits')
    expect(items[0]).toContain('累计 100 credits')
    expect(items[1]).toContain('商品分镜')
    expect(container.textContent).toContain('我的账单 › Sage Credits')
  })

  it('去充值 opens the website billing page, credits section', async () => {
    const opened: string[] = []
    const container = await mountCredits((url) => { opened.push(url) })
    await click(byText(container, '去充值'))
    expect(opened).toEqual(['https://sagegogo.com/pages/billing.html#credits'])
  })

  it('English locale opens the English billing page with English copy', async () => {
    const opened: string[] = []
    const container = await mountCredits((url) => { opened.push(url) }, 'en')
    expect(container.querySelector('.store-credits-kv')?.textContent).toContain('Balance')
    expect(container.querySelector('.store-credits-kv')?.textContent).toContain('Used this period')
    await click(byText(container, 'Top up'))
    expect(opened).toEqual(['https://sagegogo.com/pages/billing-en.html#credits'])
  })

  it('a failed read is an inline alert with 重试 and recovers', async () => {
    answers.funding = () => ({ state: 'refused', code: 'store-unreachable' })
    const container = await mountCredits()
    const alert = container.querySelector<HTMLElement>('[role="alert"]')
    expect(alert?.getAttribute('data-reason')).toBe('store-unreachable')
    expect(alert?.textContent).toBe('credits 暂时读不出来，请重试。')
    expect(container.querySelector('.store-credits-kv')).toBeNull()
    answers.funding = fundingAnswer
    await click(byText(container, '重试'))
    expect(container.querySelector('.store-credits-kv')?.textContent).toContain('120 credits')
  })

  it('asks a signed-out user to sign in', async () => {
    answers.catalog = () => ({ state: 'refused', code: 'store-sign-in-required' })
    const container = await mountCredits()
    expect(container.textContent).toContain('登录后显示 credits 余额与用量。')
    expect(container.querySelector('.store-credits-kv')).toBeNull()
  })

  it('says so when the sign-in has no billing account', async () => {
    answers.catalog = () => catalogAnswer(null)
    const container = await mountCredits()
    expect(container.textContent).toContain('当前账号还没有可用的计费账户。')
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('view=funding'))).toBe(false)
  })

  it('shows the loading note while the read is in flight', async () => {
    hanging = new Set(['funding'])
    const container = await mountCredits()
    expect(container.textContent).toContain('正在读取 credits…')
    expect(container.querySelector('.store-credits-kv')).toBeNull()
  })

  it('keeps zh and en copy keys aligned for the new sections', () => {
    expect(Object.keys(DESKTOP_COPY.storeRuns).sort()).toEqual(Object.keys(DESKTOP_COPY_EN.storeRuns).sort())
    expect(Object.keys(DESKTOP_COPY.storeCredits).sort()).toEqual(Object.keys(DESKTOP_COPY_EN.storeCredits).sort())
  })
})
