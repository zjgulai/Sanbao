/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'

/** B6/B7 (ADR-0438 D9): the orchestration page's honest skeleton and the two pinned breakpoints.
 *
 *  Orchestration has no domain facts (no Playbook type, no route, no parallel-run record), so the page
 *  must state the gap rather than draw lanes or offer "save as Playbook". The breakpoints are read
 *  from the shipped stylesheet text — jsdom cannot compute media queries. */

const cleanups: Array<() => void> = []
const navigate = () => undefined

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()) })

function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(OrchestrationPage, { navigate })) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('orchestration page (frames 21-22)', () => {
  it('names the missing facts instead of drawing placeholder lanes', () => {
    const container = mount()
    const page = container.querySelector('[aria-label="协作流程"]')!
    expect(page).not.toBeNull()
    expect(page.textContent).toContain('配置好专家顺序和分工后')
    // A lane canvas is still absent, and that has to stay visible rather than implied.
    expect(page.textContent).not.toContain('帧 22')
    expect(page.textContent).not.toContain('WakerFlow 七要素草稿')
  })

  it('offers save-as-Playbook only as a real write, and still no fabricated lane canvas', () => {
    const container = mount()
    const save = container.querySelector<HTMLButtonElement>('button[aria-label="存为协作流程"]')
    expect(save).not.toBeNull()
    expect(save!.disabled).toBe(true)
    expect(container.textContent).toContain('暂不能保存流程')
    expect(container.querySelector('[aria-label="泳道"]')).toBeNull()
  })

  it('shows an ack as delivery, never as completion, on a failed step (ADR-0493 D12)', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(OrchestrationPage, {
        navigate,
        playbookRuns: [{
          runRef: 'RUN-ACK',
          playbookRef: 'PB-ACK',
          playbookName: '投递但未完成',
          stepCount: 1,
          startedAt: '2026-11-17T03:00:00Z',
          steps: [{
            ordinal: 1, instruction: '等待回合结束', expertRef: null, status: 'failed',
            outputRef: null, ackRef: 'request:ack-1', reason: 'turn-timeout',
            startedAt: '2026-11-17T03:00:00Z', endedAt: '2026-11-17T03:10:00Z',
          }],
        }],
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    const list = container.querySelector('[aria-label="流程运行记录列表"]')?.textContent ?? ''
    expect(list).toContain('失败 · turn-timeout · 已投递 request:ack-1')
    expect(list).not.toContain('已完成')
  })

  it('separates what works today from what is still missing', () => {
    const container = mount()
    expect(container.textContent).toContain('如何使用协作流程')
    expect(container.textContent).toContain('定时运行')
  })

  it('binds experts per step and renders saved Playbooks with step-expert labels (S6 & ADR-0493 P2)', async () => {
    const savedPayloads: unknown[] = []
    const runRefs: string[] = []
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(createElement(OrchestrationPage, {
        navigate,
        playbooks: [{
          playbookRef: 'PB-001',
          name: '新品上架巡检',
          steps: [{ ordinal: 1, instruction: '核对库存与价格', expertRef: 'AGT-001' }],
          savedAt: '2026-11-17T00:00:00Z',
          savedFrom: 'orchestration',
        }],
        playbookRuns: [{
          runRef: 'RUN-001',
          playbookRef: 'PB-001',
          playbookName: '新品上架巡检',
          stepCount: 1,
          startedAt: '2026-11-17T01:00:00Z',
          steps: [{
            ordinal: 1,
            instruction: '核对库存与价格',
            expertRef: 'AGT-001',
            status: 'succeeded',
            outputRef: 'req-101',
            reason: null,
            startedAt: '2026-11-17T01:00:00Z',
            endedAt: '2026-11-17T01:00:01Z',
          }],
        }],
        onSaved: async (req) => { savedPayloads.push(req); return null },
        onRunPlaybook: async (ref) => { runRefs.push(ref); return null },
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    expect(container.querySelector('[aria-label="已保存协作流程列表"]')?.textContent).toContain('新品上架巡检')
    expect(container.querySelector('[aria-label="已保存协作流程列表"]')?.textContent).toContain('核对库存与价格')
    expect(container.querySelector('[aria-label="流程运行记录列表"]')?.textContent).toContain('核对库存与价格（已完成 · 产出 req-101）')

    const swimlaneCanvas = container.querySelector('[aria-label="协作流程图"]')
    expect(swimlaneCanvas).not.toBeNull()
    const swimlaneSvg = swimlaneCanvas!.querySelector('svg[role="img"]')
    expect(swimlaneSvg).not.toBeNull()
    expect(swimlaneSvg!.getAttribute('aria-label')).toContain('1 位专家，1 个步骤')
    expect(swimlaneCanvas!.querySelector('[data-step-ordinal="1"]')?.getAttribute('data-step-status')).toBe('succeeded')

    const runBtn = container.querySelector<HTMLButtonElement>('button[aria-label="运行流程 新品上架巡检"]')!
    expect(runBtn).not.toBeNull()
    await act(async () => { runBtn.click() })
    expect(runRefs).toEqual(['PB-001'])

    const nameInput = container.querySelector<HTMLInputElement>('input[aria-label="流程名称"]')!
    const stepsInput = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="流程步骤"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, '跨境周报编排')
    act(() => { nameInput.dispatchEvent(new Event('input', { bubbles: true })) })
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(stepsInput, '第一步收集销量\n第二步核算毛利')
    act(() => { stepsInput.dispatchEvent(new Event('input', { bubbles: true })) })

    const step1Select = container.querySelector<HTMLSelectElement>('select[aria-label="步骤 1 负责专家"]')!
    expect(step1Select).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(step1Select, 'AGT-001')
    act(() => { step1Select.dispatchEvent(new Event('change', { bubbles: true })) })

    const step2DepSelect = container.querySelector<HTMLSelectElement>('select[aria-label="步骤 2 执行顺序"]')!
    expect(step2DepSelect).not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(step2DepSelect, 'parallel')
    act(() => { step2DepSelect.dispatchEvent(new Event('change', { bubbles: true })) })

    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="存为协作流程"]')!
    await act(async () => { saveBtn.click() })
    expect(savedPayloads).toEqual([{
      name: '跨境周报编排',
      steps: [
        { instruction: '第一步收集销量', expertRef: 'AGT-001' },
        { instruction: '第二步核算毛利', expertRef: null, dependsOn: [] },
      ],
    }])
  })
})

describe('pinned breakpoints (frames 99-104)', () => {
  // jsdom gives no file-scheme import.meta.url, so resolve from the package cwd instead.
  const css = readFileSync(resolve(process.cwd(), 'src/product/app/desktop/styles-lifecycle.ts'), 'utf8')

  it('ships the 1100 breakpoint that collapses the right rail', () => {
    expect(css).toContain('@media (max-width: 1100px)')
    const start = css.indexOf('@media (max-width: 1100px)')
    const block = css.slice(start, css.indexOf('}', start))
    expect(block).toContain('preview-open')
  })

  it('ships the 860 breakpoint that collapses the sidebar to an icon rail', () => {
    expect(css).toContain('@media (max-width: 860px)')
    const start = css.indexOf('@media (max-width: 860px)')
    const block = css.slice(start, css.indexOf('`', start))
    expect(block).toContain('.sage-desktop .product-sidebar { width: 52px; }')
    expect(block).toContain('.sidebar-row { justify-content: center; font-size: 0;')
  })
})
