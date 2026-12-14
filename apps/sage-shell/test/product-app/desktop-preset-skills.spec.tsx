/** @vitest-environment jsdom */
/** T-W2-04: the 45 skill drawer separates source, body availability and declared dependencies.
 *  A declaration-only skill never shows a usable action; a blocked connector offers 去连接器. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'
import { PresetSkillDetail, PresetSkillGroups } from '../../src/product/app/desktop/extensions/preset-skills-view.js'
import type { PresetSkillDependencyModel } from '../../src/product/app/desktop/extensions/preset-skill-dependencies.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const blocked: PresetSkillDependencyModel = {
  declared: true,
  blocked: true,
  items: [{
    id: 'connector:amazon_seller', kind: 'connector', label: 'Amazon Seller Central',
    state: 'missing', detail: '推荐连接尚未接入', connectorRef: 'amazon-seller',
  }],
}

describe('T-W2-04 preset skill cards and the 45 drawer', () => {
  it('keeps a declaration-only skill unavailable while a body-backed skill stays selectable', async () => {
    const onUseSkill = vi.fn()
    const container = await mount(createElement(PresetSkillGroups, { query: '', onOpen: () => {}, onUseSkill }))

    const declarationCard = container.querySelector<HTMLElement>('article[data-extension-id="p2s-agentrouter-kg-guided"]')
    expect(declarationCard).not.toBeNull()
    expect(declarationCard!.textContent).toContain('仅声明')
    const declarationButton = declarationCard!.querySelector<HTMLButtonElement>('button[data-skill-body="declaration-only"]')
    expect(declarationButton?.disabled).toBe(true)
    expect(declarationButton?.textContent).toBe('仅声明，无正文')

    const bodyCard = container.querySelector<HTMLElement>('article[data-extension-id="ecommerce-quarterly-strategy"]')
    expect(bodyCard).not.toBeNull()
    const useButton = bodyCard!.querySelector<HTMLButtonElement>('button[aria-label="在对话中使用 电商季度战略"]')
      ?? bodyCard!.querySelector<HTMLButtonElement>('button.text-button')
    expect(useButton?.disabled).toBe(false)
    await act(async () => { useButton?.click() })
    expect(onUseSkill).toHaveBeenCalledTimes(1)
    expect(onUseSkill.mock.calls[0]?.[0]).toMatchObject({ id: 'ecommerce-quarterly-strategy' })
  })

  it('renders the declared dependency section with a blocked connector and a 去连接器 entry', async () => {
    const onOpenConnectorSetup = vi.fn()
    const skill = presetSkillCatalog().byId.get('ecommerce-quarterly-strategy')!
    const container = await mount(createElement(PresetSkillDetail, {
      skill, onBack: () => {}, onUseSkill: () => {}, dependencies: blocked, onOpenConnectorSetup,
    }))
    expect(container.textContent).toContain('运行声明需要的能力（依赖）')
    expect(container.textContent).toContain('依赖是专家岗位的声明，不自动授予权限')
    expect(container.textContent).toContain('缺失阻塞')
    expect(container.textContent).toContain('已选择 ≠ 已加载')
    const go = container.querySelector<HTMLButtonElement>('button[aria-label="去连接器处理 Amazon Seller Central"]')
    expect(go).not.toBeNull()
    await act(async () => { go?.click() })
    expect(onOpenConnectorSetup).toHaveBeenCalledTimes(1)
  })

  it('disables the detail use action when the body is absent', async () => {
    const skill = presetSkillCatalog().byId.get('p2s-agentrouter-kg-guided')!
    const container = await mount(createElement(PresetSkillDetail, { skill, onBack: () => {}, onUseSkill: () => {} }))
    const disabled = container.querySelector<HTMLButtonElement>('button[data-skill-body="declaration-only"]')
    expect(disabled?.disabled).toBe(true)
    expect(container.textContent).toContain('没有可加载的正文')
  })
})
