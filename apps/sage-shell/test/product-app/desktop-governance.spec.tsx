/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

async function mount(readState: () => Promise<DesktopRead>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }

const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
})

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('DesktopPage collaboration statuses', () => {
  it('transitions collaboration project, issue, and discussion statuses via /.sage/collaboration', async () => {
    fetcher.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.endsWith('/.sage/collaboration')) return Response.json({ state: 'saved' })
      return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
    })
    const read = classifyDesktopState({
      ...desktopSessionPayload(),
      readout: {
        collaboration: {
          state: 'read',
          projects: [{ projectId: 'cproj-1', title: '协作主项目', summary: '摘要', status: 'backlog', createdAt: '2026-10-31T00:00:00Z', updatedAt: '2026-10-31T00:00:00Z' }],
          issues: [{ issueId: 'ciss-1', projectId: 'cproj-1', title: '协作议题', summary: '议题摘要', status: 'active', createdAt: '2026-10-31T00:00:00Z', updatedAt: '2026-10-31T00:00:00Z' }],
          discussions: [{ discussionId: 'cdisc-1', title: '架构讨论', summary: '讨论摘要', status: 'open', participantCount: 2, messageCount: 3, createdAt: '2026-10-31T00:00:00Z', updatedAt: '2026-10-31T00:00:00Z' }],
          workItems: [],
        },
      },
    })
    const container = await mount(async () => read)
    // ADR-0442 Q3-15: the header link opens 全部任务 now; the collaboration page is one hop
    // further, behind that page's own link.
    await click(control(container, '全部任务'))
    await click(control(container, '查看项目与工单'))

    const projRow = [...container.querySelectorAll<HTMLButtonElement>('.collaboration-row-main')].find((b) => b.textContent?.includes('协作主项目'))!
    await click(projRow)
    await click(control(container, '项目状态设为 进行中'))
    expect(container.textContent).toContain('已更新项目状态为「进行中」。')
    await click(control(container, '返回列表'))

    const issueRow = [...container.querySelectorAll<HTMLButtonElement>('.collaboration-row-main')].find((b) => b.textContent?.includes('协作议题'))!
    await click(issueRow)
    await click(control(container, '工单状态设为 已完成'))
    expect(container.textContent).toContain('已更新工单状态为「已完成」。')

    await click(control(container, '讨论'))
    const discRow = [...container.querySelectorAll<HTMLButtonElement>('.collaboration-row-main')].find((b) => b.textContent?.includes('架构讨论'))!
    await click(discRow)
    await click(control(container, '讨论状态设为 已解决'))
    expect(container.textContent).toContain('已更新讨论状态为「已解决」。')
  })
})
