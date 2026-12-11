/** @vitest-environment jsdom */
/** T-W2-04 / WP8.2: the first-connect guide appears only for an unconfigured RECOMMENDED binding,
 *  opens the connector page through a callback (never in-chat OAuth), and leaves a return marker. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FirstConnectGuide } from '../../src/product/app/desktop/composer/first-connect-guide.js'
import { readSessionWindowBag } from '../../src/product/app/desktop/session/session-window-bag.js'
import type { ExpertRecord } from '../../src/product/expert-registry.generated.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); window.name = '' })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren(); window.name = '' })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const expert = { id: 'AGT-022', alias: '觅位', title: 'Amazon商品与搜索运营' } as ExpertRecord
const readout = (bindings: readonly unknown[]) => ({ state: 'read' as const, bases: [], expertKnowledgeBindings: bindings } as never)

describe('T-W2-04 first-connect guide', () => {
  it('names the required connection, jumps out to 连接器, and writes the return marker', async () => {
    const onOpenConnectors = vi.fn()
    const container = await mount(createElement(FirstConnectGuide, {
      expert,
      readoutKnowledge: readout([{
        expertId: 'AGT-022', baseId: null, serverName: 'amazon-seller', displayName: 'Amazon Seller Central',
        role: 'primary', enabled: true, origin: 'recommended', configured: false,
      }]),
      onOpenConnectors,
    }))
    expect(container.querySelector('[data-first-connect="required"]')).not.toBeNull()
    expect(container.textContent).toContain('Amazon Seller Central')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="去连接器授权"]')?.click()
    })
    expect(onOpenConnectors).toHaveBeenCalledTimes(1)
    expect(readSessionWindowBag().sageReturnToSession).toBe(true)
  })

  it('stays out of the way when every recommended binding is configured, and can be deferred', async () => {
    const configured = await mount(createElement(FirstConnectGuide, {
      expert,
      readoutKnowledge: readout([{
        expertId: 'AGT-022', baseId: null, serverName: 'amazon-seller', displayName: 'Amazon Seller Central',
        role: 'primary', enabled: true, origin: 'recommended', configured: true,
      }]),
      onOpenConnectors: () => {},
    }))
    expect(configured.querySelector('[data-first-connect]')).toBeNull()

    const deferred = await mount(createElement(FirstConnectGuide, {
      expert,
      readoutKnowledge: readout([{
        expertId: 'AGT-022', baseId: null, serverName: 'amazon-seller', displayName: 'Amazon Seller Central',
        role: 'primary', enabled: true, origin: 'recommended', configured: false,
      }]),
      onOpenConnectors: () => {},
    }))
    await act(async () => { deferred.querySelector<HTMLButtonElement>('button[aria-label="稍后连接"]')?.click() })
    expect(deferred.querySelector('[data-first-connect]')).toBeNull()
  })
})
