/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopPage } from '../../src/product/app/desktop/page.js'
import type { DesktopBootstrapRead, DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'

const cleanups: Array<() => void> = []
const workspaceRead: DesktopRead = {
  kind: 'read',
  runtime: { status: 'ready', message: '运行时已连接', retryable: false },
  matterList: { state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } },
  workspaces: {
    state: 'read', reason: null,
    entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0,
  },
}
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

async function mount(read: DesktopRead = workspaceRead): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readState: async () => read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
  })
  await act(async () => { control(container, '工作区').click() })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function control(container: HTMLElement, label: string): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(found, `control ${label}`).not.toBeNull()
  return found!
}

function nodeName(container: HTMLElement, selector: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(selector)
  expect(found, selector).not.toBeNull()
  return found!
}

async function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

const pickedResponse = () => Response.json({
  state: 'picked',
  candidateToken: 'tok-form-1',
  suggestedTitle: '新工作区',
  displayPath: '/chosen/dir',
  alreadyAdopted: false,
})
const adoptedResponse = () => Response.json({ state: 'adopted', workspaceId: 'workspace:new', path: '/chosen/dir', title: '新工作区' })
const cancelledResponse = () => Response.json({ state: 'cancelled' })
const refusedResponse = () => Response.json({ state: 'refused', code: 'adopt-refused' })

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('WSX-07/08 workspace overview, unified adopt dialog & card actions', () => {
  it('purifies the overview surface (no inline form, composer, or global archive drawer) and opens the adopt dialog', async () => {
    const container = await mount()
    expect(container.querySelector('.workspace-page[data-view="overview"]')).not.toBeNull()
    expect(container.querySelector('section[aria-label="新建工作区"]')).toBeNull()
    expect(container.querySelector('.home-composer')).toBeNull()
    expect(container.querySelector('.matter-admin-drawer')).toBeNull()
    expect(container.querySelector('.ws-overview .state-panel[data-tone="empty"]')).not.toBeNull()

    await act(async () => { control(container, '接入工作区').click() })
    const dialog = nodeName(container, '[role="dialog"][aria-label="接入工作区"]')
    expect(dialog.querySelector('button[aria-label="选择本机文件夹"]')).not.toBeNull()
    expect(dialog.querySelector<HTMLButtonElement>('button[aria-label="确认接入"]')?.disabled).toBe(true)
    for (const label of ['方格', '闪电', '星标', '绿', '蓝', '橙']) {
      expect(Array.from(dialog.querySelectorAll('.ws-appearance-option')).some((el) => el.textContent?.includes(label))).toBe(true)
    }
  })

  it('picks via /.sage/workspace/pick only, keeps appearance edits local, and commits on 确认接入 into detail tasks tab', async () => {
    const calls: Array<{ readonly url: string; readonly body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined })
      if (url === '/.sage/workspace/pick') return pickedResponse()
      if (url === '/.sage/workspace/adopt') return adoptedResponse()
      if (url === '/.sage/workspace/mutate') {
        return Response.json({ state: 'settled', kind: 'meta', workspaceId: 'workspace:new', meta: { icon: '闪电', color: '蓝', description: '团队资料' } })
      }
      return Response.json({ code: 'unexpected' }, { status: 404 })
    }))

    const container = await mount()
    await act(async () => { control(container, '接入工作区').click() })
    const dialog = nodeName(container, '[role="dialog"][aria-label="接入工作区"]')

    await act(async () => {
      Array.from(dialog.querySelectorAll<HTMLButtonElement>('.ws-appearance-option')).find((b) => b.textContent?.includes('闪电'))?.click()
      Array.from(dialog.querySelectorAll<HTMLButtonElement>('.ws-appearance-option')).find((b) => b.textContent?.includes('蓝'))?.click()
    })
    expect(calls).toHaveLength(0)

    await act(async () => { control(dialog, '选择本机文件夹').click() })
    expect(calls.map((c) => c.url)).toEqual(['/.sage/workspace/pick'])
    expect(dialog.textContent).toContain('新工作区')
    expect(dialog.querySelector('.ws-card-path')?.getAttribute('title')).toBe('/chosen/dir')

    await typeInto(nodeName(dialog, 'textarea[aria-label="工作区描述"]') as HTMLTextAreaElement, '团队资料')
    expect(calls.map((c) => c.url)).toEqual(['/.sage/workspace/pick'])

    await act(async () => { control(dialog, '确认接入').click() })
    expect(calls.map((c) => c.url)).toEqual(['/.sage/workspace/pick', '/.sage/workspace/adopt', '/.sage/workspace/mutate'])
    expect(calls[1]?.body).toEqual({ candidateToken: 'tok-form-1' })
    expect(calls[2]?.body).toEqual({
      kind: 'meta',
      workspaceId: 'workspace:new',
      meta: { icon: '闪电', color: '蓝', description: '团队资料' },
    })
    expect(container.querySelector('.ws-detail[data-workspace-id="workspace:new"]')).not.toBeNull()
    expect(container.querySelector('.matter-roster')).not.toBeNull()
    expect(container.querySelector('.workspace-adopt-note')?.textContent).toContain('已接入工作区 新工作区')
  })

  it('keeps zero adopt calls on cancelled or refused pick and routes refusal codes to diagnostics only', async () => {
    const cancelFetch = vi.fn(async () => cancelledResponse())
    vi.stubGlobal('fetch', cancelFetch)
    const cancelContainer = await mount()
    await act(async () => { control(cancelContainer, '接入工作区').click() })
    await act(async () => { control(cancelContainer, '选择本机文件夹').click() })
    expect(cancelFetch.mock.calls.map(([url]) => url)).toEqual(['/.sage/workspace/pick'])
    expect(nodeName(cancelContainer, '.workspace-adopt-note').textContent).toContain('已取消目录选择')
    expect(nodeName(cancelContainer, '.workspace-adopt-note').textContent).toContain('没有创建或绑定任何工作区')

    const refuseFetch = vi.fn(async () => refusedResponse())
    vi.stubGlobal('fetch', refuseFetch)
    const refuseContainer = await mount()
    await act(async () => { control(refuseContainer, '接入工作区').click() })
    await act(async () => { control(refuseContainer, '选择本机文件夹').click() })
    expect(refuseFetch.mock.calls.map(([url]) => url)).toEqual(['/.sage/workspace/pick'])
    const alert = nodeName(refuseContainer, '[role="dialog"] [role="alert"]')
    expect(alert.getAttribute('data-reason')).toBe('adopt-refused')
    expect(alert.textContent).toContain('本次未接入')
    expect(alert.textContent).not.toContain('adopt-refused')
    expect(recentRefusals().some((item) => item.code === 'adopt-refused')).toBe(true)
  })

  it('edits saved workspace title & appearance via card menu modal and surfaces refusals honestly', async () => {
    const read: DesktopRead = {
      ...workspaceRead,
      workspaces: {
        state: 'read', reason: null,
        entries: [{
          workspaceId: 'workspace:one', path: '/controlled/one', title: '工作区A', sessionCount: 2,
          createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z',
          icon: '星标', color: '橙', description: '资料库',
        }],
        order: ['workspace:one'], archivedSessions: 0, frames: 0, unapplied: 0,
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', kind: 'meta', code: 'workspace-meta-store-unavailable' })))
    const container = await mount(read)

    await act(async () => { control(container, '更多操作 工作区A').click() })
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((el) => el.textContent === '编辑名称与外观')?.click()
    })

    const dialog = nodeName(container, '[role="dialog"][aria-label="编辑工作区 工作区A"]')
    expect(Array.from(dialog.querySelectorAll('.ws-appearance-option')).find((b) => b.textContent?.includes('星标'))?.getAttribute('aria-pressed')).toBe('true')
    expect(Array.from(dialog.querySelectorAll('.ws-appearance-option')).find((b) => b.textContent?.includes('橙'))?.getAttribute('aria-pressed')).toBe('true')
    expect((nodeName(dialog, 'textarea[aria-label="工作区描述"]') as HTMLTextAreaElement).value).toBe('资料库')

    await typeInto(nodeName(dialog, 'textarea[aria-label="工作区描述"]') as HTMLTextAreaElement, '更新后描述')
    await act(async () => { control(dialog, '保存工作区信息').click() })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

    const alert = nodeName(dialog, '[role="alert"]')
    expect(alert.getAttribute('data-reason')).toBe('workspace-meta-store-unavailable')
    expect(alert.textContent).not.toContain('workspace-meta-store-unavailable')
    expect(recentRefusals().some((item) => item.code === 'workspace-meta-store-unavailable')).toBe(true)
  })

  it('renders workspace title, path tooltip, neutral unassigned badge, and disk-preserving remove confirmation', async () => {
    const read: DesktopRead = {
      ...workspaceRead,
      workspaces: {
        state: 'read', reason: null,
        entries: [{
          workspaceId: 'workspace:one', path: '/controlled/one', title: '工作区A', sessionCount: 1,
          createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z',
        }],
        order: ['workspace:one'], archivedSessions: 0, frames: 0, unapplied: 0,
      },
    }
    const fetchMock = vi.fn(async () => Response.json({ state: 'settled', kind: 'delete', workspaceId: 'workspace:one' }))
    vi.stubGlobal('fetch', fetchMock)
    const container = await mount(read)

    const card = nodeName(container, 'article.ws-card')
    expect(card.querySelector('.ws-card-identity strong')?.textContent).toBe('工作区A')
    expect(card.querySelector('.ws-card-path')?.getAttribute('title')).toBe('/controlled/one')
    expect(card.querySelector('.ws-card-badge')?.hasAttribute('data-tone')).toBe(false)

    await act(async () => { control(container, '更多操作 工作区A').click() })
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((el) => el.textContent === '移出工作区')?.click()
    })

    const removeDialog = nodeName(container, '[role="alertdialog"]')
    expect(removeDialog.textContent).toContain('完整保留')
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => { removeDialog.querySelector<HTMLButtonElement>('[data-role="cancel"]')?.click() })
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => { control(container, '更多操作 工作区A').click() })
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
        .find((el) => el.textContent === '移出工作区')?.click()
    })
    await act(async () => { nodeName(container, '[role="alertdialog"] [data-role="confirm"]').click() })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(container.textContent).toContain('已移出工作区「工作区A」（本地文件夹和文件仍保留）')
  })
})
