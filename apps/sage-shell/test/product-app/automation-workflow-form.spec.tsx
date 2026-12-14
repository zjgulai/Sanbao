/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AutomationForm } from '../../src/product/app/desktop/automation/automation-form.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => { dispose() })
  vi.unstubAllGlobals()
})

function render(props: Partial<Parameters<typeof AutomationForm>[0]> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(AutomationForm, {
      onClose: vi.fn(),
      workflowOptions: [{ workflowSlug: 'user-sentiment-analysis', name: '用户情绪分析' }],
      lastSampleSize: 12,
      ...props,
    }))
  })
  mounted.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function button(container: HTMLElement, label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((item) => item.textContent === label) as HTMLButtonElement | undefined
}

describe('T-W4-04 automation form E11–E15', () => {
  it('默认选中每月，阈值默认留空，且没有任何单次费用上限控件', () => {
    const container = render({ initialWorkflowSlug: 'user-sentiment-analysis' })
    const monthly = button(container, '每月')
    expect(monthly?.getAttribute('aria-pressed')).toBe('true')
    const threshold = container.querySelector('input[aria-label="触发阈值"]') as HTMLInputElement
    expect(threshold.value).toBe('')
    expect(threshold.placeholder).toBe('留空表示不监控')
    expect(container.textContent).not.toContain('费用上限')
    expect(container.textContent).not.toContain('报价上限')
    expect(container.querySelector('input[aria-label*="上限"]')).toBeNull()
  })

  it('只在改成更快频率且上次样本 <30 时显示样本不足提示', () => {
    const container = render({ initialWorkflowSlug: 'user-sentiment-analysis' })
    expect(container.textContent).not.toContain('样本不足')
    const weekly = button(container, '每周')
    act(() => { weekly?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(container.textContent).toContain('样本不足')
    expect(container.textContent).toContain('上次只有 12 条')
  })

  it('从不把每月提示成样本不足', () => {
    const container = render({ lastSampleSize: 5 })
    expect(container.textContent).not.toContain('样本不足')
  })

  it('从工作流入口打开时预选该工作流与商品输入', () => {
    const container = render({ initialWorkflowSlug: 'user-sentiment-analysis' })
    expect(button(container, '运行工作流')?.getAttribute('aria-pressed')).toBe('true')
    const select = container.querySelector('select[aria-label="选择工作流"]') as HTMLSelectElement
    expect(select.value).toBe('user-sentiment-analysis')
    expect(container.querySelector('input[aria-label="定期运行的商品链接或 ASIN"]')).not.toBeNull()
  })
})
