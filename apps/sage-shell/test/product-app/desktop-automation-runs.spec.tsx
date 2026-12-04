/** @vitest-environment jsdom */
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AutomationPage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import type { DesktopAutomation } from '../../src/product/app/desktop/lifecycle-actions.js'

/** R11 UI half: the ledger is main's real state, and no word here may upgrade a skip into a
 *  success or an unbound definition into "scheduled". */

const cleanups: Array<() => void> = []

const READ: DesktopAutomation = {
  state: 'read',
  schedulerState: 'running',
  definitions: [
    { definitionId: 'automation-1', name: '每日巡检', schedule: { kind: 'minutes', everyMinutes: 30 }, playbookRef: 'playbook-1', enabled: true, nextRunAt: '2026-11-08T10:30:00Z' },
    { definitionId: 'automation-2', name: '未绑定巡检', schedule: { kind: 'minutes', everyMinutes: 60 }, playbookRef: null, enabled: true, nextRunAt: null },
    { definitionId: 'automation-3', name: '暂停巡检', schedule: { kind: 'manual' }, playbookRef: 'playbook-2', enabled: false, nextRunAt: null },
  ],
  // The store appends; the panel shows the newest row first.
  runs: [
    { runId: 'run-4', definitionId: 'automation-1', startedAt: '2026-11-08T08:00:00Z', endedAt: '2026-11-08T08:00:00Z', outcome: 'succeeded', reason: null },
    { runId: 'run-3', definitionId: 'automation-3', startedAt: '2026-11-08T09:00:00Z', endedAt: null, outcome: 'running', reason: null },
    { runId: 'run-2', definitionId: 'automation-1', startedAt: '2026-11-08T09:30:00Z', endedAt: '2026-11-08T09:30:00Z', outcome: 'failed', reason: 'no-playbook' },
    { runId: 'run-1', definitionId: 'automation-1', startedAt: '2026-11-08T10:00:00Z', endedAt: '2026-11-08T10:00:00Z', outcome: 'skipped', reason: 'executor-not-wired' },
  ],
}

async function mount(props: Parameters<typeof AutomationPage>[0]) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(AutomationPage, props)) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const control = (container: ParentNode, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const row = (container: ParentNode, definitionId: string) => {
  const found = container.querySelector<HTMLElement>(`[data-definition-id="${definitionId}"]`)
  expect(found, definitionId).not.toBeNull()
  return found!
}
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) }) }
const click = async (node: HTMLElement) => { await act(async () => { node.click() }); await flush() }

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('automation run ledger (R11)', () => {
  it('shows the live scheduler state, definitions, and the four run outcomes without upgrading a skip', async () => {
    const container = await mount({ onBack: () => undefined, automation: READ })

    expect(container.textContent).toContain('定时已开启')
    expect(container.textContent).toContain('定时已开启，到点会自动运行规则')

    const bound = row(container, 'automation-1')
    expect(bound.textContent).toContain('每日巡检')
    expect(bound.textContent).toContain('每 30 分钟')
    expect(bound.textContent).toContain('已开启')
    expect(bound.textContent).toContain('已调度 · 下次')
    expect(bound.textContent).toContain('运行内容：playbook-1')

    // 硬约束: enabled true + no playbook never renders "scheduled", and both writes that would
    // create work are disabled with the reason on screen.
    const unbound = row(container, 'automation-2')
    expect(unbound.textContent).toContain('还没有绑定流程模板，不会触发')
    expect(unbound.textContent).not.toContain('已调度')
    expect(unbound.textContent).toContain('恢复调度与立即运行不可用')
    expect(control(container, '恢复调度 未绑定巡检').disabled).toBe(true)
    expect(control(container, '立即运行 未绑定巡检').disabled).toBe(true)

    const paused = row(container, 'automation-3')
    expect(paused.textContent).toContain('已暂停')
    expect(control(container, '暂停调度 暂停巡检').disabled).toBe(true)
    expect(control(container, '恢复调度 暂停巡检').disabled).toBe(false)
    expect(control(container, '立即运行 暂停巡检').disabled).toBe(false)

    const outcomes = [...container.querySelectorAll<HTMLElement>('.automation-run-outcome')].map((node) => node.textContent)
    expect(outcomes).toEqual(['跳过', '失败', '运行中', '成功'])
    // B3 + E2E-06: run rows speak the user's language; legacy skipped rows carry an honest historical label.
    expect(container.textContent).toContain('历史跳过记录（触发时未接通执行器）')
    expect(container.textContent).not.toContain('到点已触发，但自动执行尚未开放')
    expect(container.textContent).not.toContain('executor-not-wired')
    expect(container.querySelector('.automation-run-reason[data-reason="executor-not-wired"]')).not.toBeNull()
    expect(container.textContent).toContain('还没有绑定流程模板，没有可运行的内容')

    const skipped = container.querySelector<HTMLElement>('.automation-run-row[data-outcome="skipped"]')!
    expect(skipped.textContent).toContain('跳过')
    expect(skipped.textContent).not.toContain('成功')
  })

  it('wires 暂停调度 / 恢复调度 / 立即运行 to the three operations and reports the receipt honestly', async () => {
    const calls: Array<Record<string, unknown>> = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (!url.endsWith('/.sage/automation') || typeof init?.body !== 'string') return Response.json({})
      const body = JSON.parse(init.body) as { operation: string, definitionId: string }
      calls.push(body)
      if (body.operation === 'run-now') {
        return Response.json({
          state: 'ran',
          run: { runId: 'automation-run-9', definitionId: body.definitionId, startedAt: '2026-11-08T11:00:00Z', endedAt: '2026-11-08T11:00:00Z', outcome: 'skipped', reason: 'executor-not-wired' },
        })
      }
      const definition = READ.state === 'read' ? READ.definitions.find((entry) => entry.definitionId === body.definitionId)! : null
      return Response.json({ state: 'saved', definition: { ...definition, enabled: body.operation === 'enable' } })
    })
    vi.stubGlobal('fetch', fetcher)
    const onAutomationChanged = vi.fn(async () => undefined)
    const container = await mount({ onBack: () => undefined, automation: READ, onAutomationChanged })

    await click(control(container, '暂停调度 每日巡检'))
    expect(calls[0]).toEqual({ operation: 'disable', definitionId: 'automation-1' })
    expect(container.querySelector('.automation-runs-panel p[role="status"]')?.textContent).toBe('已暂停定时：每日巡检')

    await click(control(container, '恢复调度 暂停巡检'))
    expect(calls[1]).toEqual({ operation: 'enable', definitionId: 'automation-3' })
    expect(container.querySelector('.automation-runs-panel p[role="status"]')?.textContent).toBe('已开启定时：暂停巡检')

    await click(control(container, '立即运行 每日巡检'))
    expect(calls[2]).toEqual({ operation: 'run-now', definitionId: 'automation-1' })
    const ranNotice = container.querySelector('.automation-runs-panel p[role="status"]')?.textContent ?? ''
    // B3: the run reason is named in the user's words; the raw code stays in the run ledger rows.
    expect(ranNotice).toBe('已记录一次运行：跳过，当前版本未接入该能力')
    expect(ranNotice).not.toContain('成功')
    expect(onAutomationChanged).toHaveBeenCalledTimes(3)
  })

  it('keeps the honest unwired card and issues no request when the caller forwards no slot', async () => {
    const fetcher = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetcher)
    const container = await mount({ onBack: () => undefined })
    expect(container.querySelector('.automation-page .outstanding-feature')?.textContent)
      .toBe('没加载出来，请重试。')
    expect(container.querySelector('.automation-runs-panel')).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('names the stopped timer from the state value instead of assuming it runs', async () => {
    const container = await mount({ onBack: () => undefined, automation: { ...READ, schedulerState: 'stopped' } })
    expect(container.textContent).toContain('定时已暂停')
    expect(container.textContent).toContain('暂停期间不会自动运行')
  })

  it('keeps the named store failure visible instead of rendering an empty ledger', async () => {
    const container = await mount({
      onBack: () => undefined,
      automation: { state: 'unavailable', reason: 'automation-store-unavailable' },
    })
    expect(container.textContent).toContain('自动化列表没加载出来：')
    expect(recentRefusals().some((item) => item.code === 'automation-store-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(container.querySelector('.automation-definition-row')).toBeNull()
    expect(container.querySelector('.automation-run-row')).toBeNull()
  })
})

describe('automation run ledger depth (AUTO-IA)', () => {
  // Two extra rows on the previous UTC day make the grouping assertion timezone-proof:
  // a 26-hour span always crosses at least one local midnight.
  const SPANNING: DesktopAutomation = {
    state: 'read',
    schedulerState: 'running',
    definitions: READ.state === 'read' ? READ.definitions : [],
    runs: [
      { runId: 'run-old-2', definitionId: 'automation-2', startedAt: '2026-11-07T08:00:00Z', endedAt: '2026-11-07T08:00:00Z', outcome: 'failed', reason: null },
      { runId: 'run-old-1', definitionId: 'automation-1', startedAt: '2026-11-07T09:00:00Z', endedAt: '2026-11-07T09:00:45Z', outcome: 'succeeded', reason: null },
      ...(READ.state === 'read' ? READ.runs : []),
    ],
  }

  it('groups runs by day, shows real durations and counts, and filters by outcome and definition', async () => {
    const container = await mount({ onBack: () => undefined, automation: SPANNING })
    await click(control(container, '自动化页签 运行记录'))

    expect(container.textContent).toContain('共 6 次运行 · 成功 2 · 失败 2 · 跳过 1 · 运行中 1')
    const days = [...container.querySelectorAll<HTMLElement>('.automation-run-day')]
    expect(days.length).toBeGreaterThanOrEqual(2)
    for (const day of days) expect(day.querySelector('h3')!.textContent).toMatch(/\d+月\d+日/)
    const durations = [...container.querySelectorAll<HTMLElement>('.automation-run-duration')].map((node) => node.textContent)
    expect(durations).toContain('进行中')
    expect(durations).toContain('0 秒')
    expect(durations).toContain('45 秒')

    const chips = [...container.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="按结果筛选运行记录"] button')]
    expect(chips.map((item) => item.textContent)).toEqual(['全部', '成功', '失败', '跳过', '运行中'])
    await click(chips[2]!)
    let rows = [...container.querySelectorAll<HTMLElement>('.automation-run-row')]
    expect(rows.map((item) => item.getAttribute('data-outcome'))).toEqual(['failed', 'failed'])

    // Two definitions own runs, so the definition filter appears; narrowing to a definition
    // with no failed run empties the list honestly instead of borrowing rows.
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="按自动化筛选运行记录"]')!
    expect(select).not.toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'automation-3')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(container.querySelectorAll('.automation-run-row')).toHaveLength(0)
    expect(container.textContent).toContain('没有符合当前筛选的运行记录')
    await click(control(container, '清空筛选'))
    rows = [...container.querySelectorAll<HTMLElement>('.automation-run-row')]
    expect(rows).toHaveLength(6)
  })

  it('saves a real definition through the write route and asks the caller to refresh', async () => {
    const calls: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (!url.endsWith('/.sage/automation') || typeof init?.body !== 'string') return Response.json({})
      const body = JSON.parse(init.body) as Record<string, unknown>
      calls.push(body)
      const definition = body.definition as Record<string, unknown>
      return Response.json({
        state: 'saved',
        definition: {
          definitionId: 'automation-9', name: definition.name, schedule: definition.schedule,
          playbookRef: definition.playbookRef, enabled: definition.enabled, nextRunAt: null,
        },
      })
    }))
    const onAutomationChanged = vi.fn(async () => undefined)
    const container = await mount({
      onBack: () => undefined, automation: READ,
      playbooks: [{ playbookRef: 'pb-1', name: '每日巡检', steps: [] }],
      onAutomationChanged,
    })

    await click(control(container, '新建自动化'))
    const form = container.querySelector<HTMLElement>('[role="dialog"][aria-label="新建自动化"]')!
    const save = form.querySelector<HTMLButtonElement>('button[aria-label="保存自动化"]')!
    expect(save.disabled).toBe(true)
    const nameInput = form.querySelector<HTMLInputElement>('input[aria-label="自动化名称"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, '新品监控')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(save.disabled).toBe(true)
    const select = form.querySelector<HTMLSelectElement>('select[aria-label="选择协作流程"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'pb-1')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await flush()
    expect(save.disabled).toBe(false)
    const scheduleButtons = [...form.querySelectorAll<HTMLButtonElement>('[aria-label="调度方式"] button')]
    await click(scheduleButtons[1]!)
    await click(control(form, '保存自动化'))
    await flush()

    expect(calls).toEqual([{
      operation: 'save',
      definition: {
        name: '新品监控',
        schedule: { kind: 'minutes', everyMinutes: 60 },
        playbookRef: 'pb-1',
        enabled: true,
      },
    }])
    expect(container.querySelector('[role="dialog"][aria-label="新建自动化"]')).toBeNull()
    expect(onAutomationChanged).toHaveBeenCalledTimes(1)
  })

  it('converges automation row execution onto a single 立即运行 primary button and renders Playbook step run summary (E2E-06 / ADR-0493)', async () => {
    const requests: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/.sage/automation') && typeof init?.body === 'string') {
        const body = JSON.parse(init.body) as { operation: string, definitionId: string }
        requests.push(body)
        return Response.json({
          state: 'ran',
          run: { runId: 'automation-run-live-1', definitionId: body.definitionId, startedAt: '2026-12-02T08:00:00Z', endedAt: null, outcome: 'running', reason: null },
        })
      }
      return Response.json({})
    }))
    let openedOrchestration = 0
    const container = await mount({
      onBack: () => undefined,
      onOpenOrchestration: () => { openedOrchestration += 1 },
      automation: READ,
      playbooks: [{ playbookRef: 'playbook-1', name: '跨境上架巡检模板', steps: [{ ordinal: 1, instruction: '核对库存', expertRef: 'AGT-001' }] }],
      playbookRuns: [{
        runRef: 'pbrun-1',
        playbookRef: 'playbook-1',
        playbookName: '跨境上架巡检模板',
        stepCount: 2,
        startedAt: '2026-11-17T08:00:00Z',
        steps: [
          { ordinal: 1, instruction: '核对库存', expertRef: 'AGT-001', status: 'succeeded', outputRef: 'req-1', reason: null, startedAt: '2026-11-17T08:00:00Z', endedAt: '2026-11-17T08:00:01Z' },
          { ordinal: 2, instruction: '生成文案', expertRef: 'AGT-002', status: 'succeeded', outputRef: 'req-2', reason: null, startedAt: '2026-11-17T08:00:01Z', endedAt: '2026-11-17T08:00:02Z' },
        ],
      }],
      onRunPlaybook: async () => null,
    })

    const bound = row(container, 'automation-1')
    expect(bound.textContent).toContain('运行内容：跨境上架巡检模板（playbook-1）')
    expect(bound.querySelector('button[aria-label="执行流程模板 每日巡检"]')).toBeNull()
    await click(control(container, '立即运行 每日巡检'))
    expect(requests).toEqual([{ operation: 'run-now', definitionId: 'automation-1' }])
    expect(container.querySelector('.automation-runs-panel p[role="status"]')?.textContent).toBe('已记录一次运行：运行中')

    const pbRunList = container.querySelector('[aria-label="协作流程运行记录"]')
    expect(pbRunList).not.toBeNull()
    expect(pbRunList?.textContent).toContain('共 2 步 · 完成 2 · 失败 0 · 跳过 0')
    await click(control(container, '查看 跨境上架巡检模板 分工图'))
    expect(openedOrchestration).toBe(1)
  })
})
