/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AutomationForm } from '../src/product/app/desktop/automation/automation-form.js'
import { DeliveryAcceptanceCard } from '../src/product/app/desktop/session/delivery-acceptance-card.js'
import { InboxWakeFunnelCard, deriveInboxMessageTriage } from '../src/product/app/desktop/inbox/inbox-triage-and-funnel.js'
import { NewExpertWizardPage, generateExpertDraftFromSentence } from '../src/product/app/desktop/experts/new-expert-wizard-page.js'

const cleanups: Array<() => void> = []
const fetchMock = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave 5 UI closure: F04 + A23 + F08', () => {
  it('F04: generates 7-step expert draft from one sentence, auto-saves draft, and saves accepted delivery inline as Playbook (Frame 22)', async () => {
    const generated = generateExpertDraftFromSentence('帮我建一位熟悉德国包装法与欧站申诉的合规专家')
    expect(generated.name).toBe('知规')
    expect(generated.role).toContain('合规')

    const wizDom = mount(createElement(NewExpertWizardPage, {}))
    const input = wizDom.querySelector<HTMLInputElement>('input[aria-label="一句话描述想创建的专家"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '专攻北美广告 ACOS 精算优化的数据专家')
    act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    const genBtn = wizDom.querySelector<HTMLButtonElement>('button[aria-label="生成专家草稿"]')!
    act(() => { genBtn.click() })
    expect(wizDom.textContent).toContain('明算')

    // Frame 22: Accepted delivery inline 存为可复用流程 (Playbook)
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/.sage/playbook') {
        return new Response(JSON.stringify({ state: 'saved', playbook: { playbookRef: 'pb-from-delivery-1' } }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'unavailable' }), { status: 200 })
    })
    const delivDom = mount(createElement(DeliveryAcceptanceCard, {
      matterRef: 'mat-accepted-1',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'art-1', name: '德国站选品报告.md', kind: 'markdown', bytes: 512, state: 'ready' }],
        preview: { state: 'closed' },
      },
      acceptance: {
        state: 'read',
        decisions: [{ decisionId: 'd1', matterRef: 'mat-accepted-1', outcome: 'accepted', reason: '', artifactVersion: 'art-1', decidedAt: '2026-11-22T00:00:00.000Z' }],
        locks: [{ matterRef: 'mat-accepted-1', artifactVersion: 'art-1', lockedAt: '2026-11-22T00:00:00.000Z' }],
      },
    }))
    const openPbBtn = delivDom.querySelector<HTMLButtonElement>('button[aria-label="存为协作流程"]')!
    expect(openPbBtn).not.toBeNull()
    act(() => { openPbBtn.click() })
    const savePbBtn = delivDom.querySelector<HTMLButtonElement>('button[aria-label="确认保存流程模板"]')!
    await act(async () => { savePbBtn.click(); await Promise.resolve() })
    expect(delivDom.textContent).toContain('已保存流程')
  })

  it('A23 + F08: classifies inbox triage priority, computes 7-day 4-stage wake funnel, and preserves state + guards unsaved exit on dual-mode AutomationForm', () => {
    const urgentTriage = deriveInboxMessageTriage({
      senderName: '运营主管',
      channelType: 'feishu',
      text: '紧急！德国站主力链接因包装法编号异常被临时下架，请马上处理申诉材料',
    })
    expect(urgentTriage.priority).toBe('high')
    expect(urgentTriage.category).toBe('紧急异常')

    const nowIso = new Date().toISOString()
    const funnelDom = mount(createElement(InboxWakeFunnelCard, {
      channels: [{ channelId: 'ch-1', type: 'feishu', source: 'platform', name: '运营群', status: 'active', chatId: 'oc_1', credentialsRef: 'FEISHU_APP_CREDENTIAL', wakePolicy: { mode: 'poll', intervalSec: 60 }, deliveryMode: 'realtime', lastPollAt: nowIso, lastError: null, createdAt: nowIso, updatedAt: nowIso }],
      messages: [
        { messageId: 'm-1', channelId: 'ch-1', channelType: 'feishu', senderName: '张三', text: '紧急！仓库库存断货预警', receivedAt: nowIso, readAt: null, matterRef: null, assignee: null, delegatedFrom: null, handoverNote: null },
        { messageId: 'm-2', channelId: 'ch-1', channelType: 'feishu', senderName: '李四', text: '收到本周排班通知', receivedAt: nowIso, readAt: nowIso, matterRef: null, assignee: null, delegatedFrom: null, handoverNote: null },
      ],
    }))
    expect(funnelDom.textContent).toContain('近 7 日捕获 2 条入站消息')
    expect(funnelDom.textContent).toContain('识别出 1 条中高优先级需跟进事项')

    // Frame 58-59: Dual-mode AutomationForm preserves instructionText across mode switches & shows 296x200 unsaved exit modal
    const onClose = vi.fn()
    const autoDom = mount(createElement(AutomationForm, {
      onClose,
      playbooks: [{ playbookRef: 'pb-1', name: '每日巡检模板' }],
    }))
    const nameInput = autoDom.querySelector<HTMLInputElement>('input[aria-label="自动化名称"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(nameInput, '夜间价格巡检')
    act(() => { nameInput.dispatchEvent(new Event('input', { bubbles: true })) })

    const instrTab = [...autoDom.querySelectorAll('button')].find((b) => b.textContent === '按固定指令运行')!
    act(() => { instrTab.click() })
    const instrArea = autoDom.querySelector<HTMLTextAreaElement>('textarea[aria-label="运行指令内容"]')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(instrArea, '检查核心 SKU 购物车价格波动')
    act(() => { instrArea.dispatchEvent(new Event('input', { bubbles: true })) })

    // Switch to Playbook mode and back -> instructionText MUST still be intact!
    const pbTab = [...autoDom.querySelectorAll('button')].find((b) => b.textContent === '按协作流程运行')!
    act(() => { pbTab.click() })
    act(() => { instrTab.click() })
    expect(autoDom.querySelector<HTMLTextAreaElement>('textarea[aria-label="运行指令内容"]')?.value).toBe('检查核心 SKU 购物车价格波动')

    // Clicking 关闭 on dirty form opens 296x200 alertdialog instead of calling onClose immediately!
    const closeBtn = autoDom.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!
    act(() => { closeBtn.click() })
    expect(onClose).not.toHaveBeenCalled()
    const dialog = autoDom.querySelector('[role="alertdialog"][aria-label="放弃未保存的自动化修改"]')
    expect(dialog?.getAttribute('data-modal-size')).toBe('296x200')
    const confirmDiscard = autoDom.querySelector<HTMLButtonElement>('button[aria-label="确认放弃自动化修改"]')!
    act(() => { confirmDiscard.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
