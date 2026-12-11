/** @vitest-environment jsdom */
/** T-W2-05: a queued user task shows the knowledge scope frozen at submission, and the user queue
 *  stays visually separate from the model-provider queue card. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ControlItemList, ModelQueueCard } from '../../src/product/app/desktop/session/session-control-sections.js'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('T-W2-05 queue scope freeze', () => {
  it('renders the submitted knowledge scope and the user-queue label', async () => {
    const container = await mount(createElement(ControlItemList, {
      label: '用户任务排队（范围已冻结）',
      items: [{
        id: 'q-1', text: '分析德国站 ACOS', badge: '排队', editable: true, removable: true,
        scopeNote: '已选知识库 1 个：A 库',
      }],
    }))
    expect(container.textContent).toContain('用户任务排队（范围已冻结）')
    expect(container.textContent).toContain('已选知识库 1 个：A 库')
  })

  it('keeps the model queue card separate with its own label', async () => {
    const container = await mount(createElement(ModelQueueCard, {
      queue: { state: 'read', verdict: 'ready', retries: [], reason: null, verifyOnly: false } as never,
    }))
    expect(container.querySelector('[aria-label="模型排队"]')).not.toBeNull()
    expect(container.textContent).toContain('模型已就绪')
    expect(container.textContent).not.toContain('用户任务排队')
  })
})
