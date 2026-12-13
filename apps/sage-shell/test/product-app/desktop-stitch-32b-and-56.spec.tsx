/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NewExpertWizardPage } from '../../src/product/app/desktop/experts/new-expert-wizard-page.js'
import { AutomationPage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { DeliverablesAssetLibrarySection } from '../../src/product/app/desktop/session/deliverables-asset-library.js'
import type { DesktopArtifacts } from '../../src/product/app/desktop/session/session.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(element: ReturnType<typeof createElement>) {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

function setFieldValue(node: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  act(() => {
    setter.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('Stitch 2.7 Wave 2 · app_32b_6 专家组装沙盒与 app_56 成果沉淀自动化', () => {
  it('app_32b_6: hides design_only, exposes 3-part assembly boundaries, validates sandbox deterministically, and submits', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ state: 'saved', id: 'USR-NEW00032' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(createElement(NewExpertWizardPage, { onBack: () => {} }))
    const pageText = host.textContent ?? ''
    expect(pageText).not.toContain('design_only')
    expect(pageText).toContain('1. 岗位 SOP 职责')
    expect(pageText).toContain('支持按角色沉淀')
    expect(pageText).toContain('已声明 ≠ 已加载')

    // Walk straight to step 7 with empty required fields -> sandbox fails deterministically
    for (let step = 1; step < 7; step += 1) {
      act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="下一步"]')!.click() })
    }
    act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="执行配置试检"]')!.click() })
    const failedSandbox = host.querySelector('[aria-label="发布前沙盒试检"]')
    expect(failedSandbox?.textContent).toContain('沙盒试检未通过')
    expect(failedSandbox?.textContent).toContain('待补全')

    // Walk back to step 2 (身份与职责), fill required fields, confirm sandbox passes and submit works
    for (let step = 7; step > 2; step -= 1) {
      act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="上一步"]')!.click() })
    }
    setFieldValue(host.querySelector<HTMLInputElement>('input[aria-label="专家名称"]')!, '立夏')
    setFieldValue(host.querySelector<HTMLInputElement>('input[aria-label="岗位名称"]')!, '欧洲站定价专席')
    setFieldValue(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="职责描述"]')!, '核算欧站 FBA 毛利与 VAT 价格带')

    // Changing draft clears stale sandbox result until re-checked
    expect(host.querySelector('[aria-label="发布前沙盒试检"]')).toBeNull()

    for (let step = 2; step < 7; step += 1) {
      act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="下一步"]')!.click() })
    }
    act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="执行配置试检"]')!.click() })
    const passedSandbox = host.querySelector('[aria-label="发布前沙盒试检"]')
    expect(passedSandbox?.textContent).toContain('沙盒试检通过（仅本地配置校验）')
    expect(passedSandbox?.textContent).not.toContain('待补全')

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="创建专家"]')!.click()
    })
    expect(fetchMock).toHaveBeenCalledWith('/.sage/experts', expect.objectContaining({ method: 'POST' }))
    expect(host.textContent).toContain('专家已保存到本地目录：USR-NEW00032')
    expect(host.textContent).not.toContain('design_only')
  })

  it('app_56: promotes a deliverable card to AutomationPage with prefilled instruction, monthly default, optional threshold, and zero cost cap', () => {
    const promotedSeeds: Array<{ readonly name: string; readonly instruction: string }> = []
    const artifacts: DesktopArtifacts = {
      state: 'read',
      code: null,
      cards: [{
        artifactId: 'art-de-comp',
        name: '德国站竞品格局报告.md',
        sizeBytes: 2048,
        summary: '覆盖 TOP20 竞品价格带',
        tags: ['竞品'],
        createdAt: '2026-12-12T10:00:00Z',
        opened: false,
      }],
    }
    const libHost = mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts,
      matterTitle: '德国站Q4复盘',
      onPromoteToAutomation: (seed) => { promotedSeeds.push(seed) },
    }))
    const promoteBtn = libHost.querySelector<HTMLButtonElement>('button[aria-label="将成果沉淀为自动化 德国站竞品格局报告.md"]')!
    expect(promoteBtn).not.toBeNull()
    expect(promoteBtn.textContent).toBe('沉淀为自动化')

    act(() => { promoteBtn.click() })
    expect(promotedSeeds).toEqual([{
      name: '德国站竞品格局报告.md 定期复跑',
      instruction: expect.stringContaining('德国站竞品格局报告.md'),
    }])

    const onConsumedDraft = vi.fn()
    const autoHost = mount(createElement(AutomationPage, {
      onBack: () => {},
      workflowOptions: [{ workflowSlug: 'user-sentiment-analysis', name: '用户情绪分析' }],
      initialDraft: promotedSeeds[0]!,
      onConsumedDraft,
    }))
    const nameInput = autoHost.querySelector<HTMLInputElement>('input[aria-label="自动化名称"]')!
    const instrArea = autoHost.querySelector<HTMLTextAreaElement>('textarea[aria-label="运行指令内容"]')!
    expect(nameInput.value).toBe('德国站竞品格局报告.md 定期复跑')
    expect(instrArea.value).toContain('德国站Q4复盘')

    // Default cadence is monthly (每月)
    const monthlyBtn = Array.from(autoHost.querySelectorAll('button')).find((el) => el.textContent === '每月')!
    expect(monthlyBtn.getAttribute('aria-pressed')).toBe('true')

    // Optional threshold available in workflow mode; zero per-run cost cap anywhere
    const workflowModeBtn = Array.from(autoHost.querySelectorAll('button')).find((el) => el.textContent === '运行工作流')!
    act(() => { workflowModeBtn.click() })
    const thresholdInput = autoHost.querySelector<HTMLInputElement>('input[aria-label="触发阈值"]')!
    expect(thresholdInput).not.toBeNull()
    expect(thresholdInput.hasAttribute('required')).toBe(false)
    expect(autoHost.textContent).not.toMatch(/单次费用上限|单次额度上限|perRunCostCap|quoteCap/u)

    act(() => { autoHost.querySelector<HTMLButtonElement>('button[aria-label="取消"]')!.click() })
    expect(onConsumedDraft).toHaveBeenCalledTimes(1)
  })
})
