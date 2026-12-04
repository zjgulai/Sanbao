/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { WorkspaceAdoptDialog } from '../../src/product/app/desktop/workspace/workspace-adopt-dialog.js'

const cleanups: Array<() => void> = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function setInput(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function setTextArea(area: HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value)
  area.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('WSX-05 WorkspaceAdoptDialog pick-preview-confirm flow', () => {
  it('picks read-only without calling adopt, keeps appearance choices local, and cancels with zero writes', async () => {
    const pick = vi.fn(async () => ({
      state: 'picked' as const,
      candidateToken: 'tok-preview-1',
      suggestedTitle: 'uk-shop',
      displayPath: '/controlled/uk-shop',
      alreadyAdopted: false,
    }))
    const adopt = vi.fn()
    const mutate = vi.fn()
    const onCancel = vi.fn()
    const onAdopted = vi.fn()

    const root = await mount(createElement(WorkspaceAdoptDialog, {
      open: true,
      onCancel,
      onAdopted,
      pick,
      adopt: adopt as never,
      mutate: mutate as never,
    }))

    const confirmBtn = root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.confirmAdoptButton}"]`)!
    expect(confirmBtn.disabled).toBe(true)

    await act(async () => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.pickFolderButton}"]`)?.click()
    })
    expect(pick).toHaveBeenCalledTimes(1)
    expect(adopt).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
    expect(root.textContent).toContain(DESKTOP_COPY.workspace.adoptPickVerified)
    expect(root.querySelector('.ws-card-path')?.getAttribute('title')).toBe('/controlled/uk-shop')
    expect(root.querySelector<HTMLInputElement>('input[aria-label="工作区名称"]')?.value).toBe('uk-shop')
    expect(confirmBtn.disabled).toBe(false)

    await act(async () => {
      Array.from(root.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('闪电'))?.click()
      Array.from(root.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('蓝'))?.click()
    })
    expect(adopt).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()

    await act(async () => {
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === DESKTOP_COPY.common.cancel)?.click()
    })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(adopt).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onCancel).toHaveBeenCalledTimes(2)
    expect(adopt).not.toHaveBeenCalled()
  })

  it('keeps zero adopt writes on cancelled or refused directory pick without leaking raw codes', async () => {
    const cancelPick = vi.fn(async () => ({ state: 'cancelled' as const }))
    const adopt = vi.fn()

    const cancelRoot = await mount(createElement(WorkspaceAdoptDialog, {
      open: true,
      onCancel: vi.fn(),
      onAdopted: vi.fn(),
      pick: cancelPick,
      adopt: adopt as never,
    }))
    await act(async () => {
      cancelRoot.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.pickFolderButton}"]`)?.click()
    })
    expect(cancelRoot.querySelector('.workspace-adopt-note')?.textContent).toContain('已取消目录选择')
    expect(cancelRoot.querySelector('.workspace-adopt-note')?.textContent).toContain('没有创建或绑定任何工作区')
    expect(adopt).not.toHaveBeenCalled()

    const refusedPick = vi.fn(async () => ({ state: 'refused' as const, code: 'workspace-overlaps-sage-root' }))
    const refusedRoot = await mount(createElement(WorkspaceAdoptDialog, {
      open: true,
      onCancel: vi.fn(),
      onAdopted: vi.fn(),
      pick: refusedPick,
      adopt: adopt as never,
    }))
    await act(async () => {
      refusedRoot.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.pickFolderButton}"]`)?.click()
    })
    const alert = refusedRoot.querySelector('[role="alert"]')!
    expect(alert.getAttribute('data-reason')).toBe('workspace-overlaps-sage-root')
    expect(alert.textContent).not.toContain('workspace-overlaps-sage-root')
    expect(alert.textContent).toContain('本次未接入')
    expect(recentRefusals().some((entry) => entry.code === 'workspace-overlaps-sage-root')).toBe(true)
    expect(adopt).not.toHaveBeenCalled()
  })

  it('commits candidateToken, optional rename, and appearance meta only when confirmed', async () => {
    const pick = vi.fn(async () => ({
      state: 'picked' as const,
      candidateToken: 'tok-confirm-1',
      suggestedTitle: 'uk-shop',
      displayPath: '/controlled/uk-shop',
      alreadyAdopted: false,
    }))
    const adopt = vi.fn(async () => ({
      state: 'adopted' as const,
      workspaceId: 'ws-uk',
      path: '/controlled/uk-shop',
      title: 'uk-shop',
    }))
    const mutate = vi.fn(async (req: { kind: string }) => (
      req.kind === 'rename'
        ? { state: 'settled' as const, mutation: { kind: 'rename' as const, workspaceId: 'ws-uk', title: '英国站点旗舰店' } }
        : { state: 'settled' as const, mutation: { kind: 'meta' as const, workspaceId: 'ws-uk', meta: { icon: '星标', color: '橙', description: '伦敦仓业务' } } }
    ))
    const onAdopted = vi.fn()

    const root = await mount(createElement(WorkspaceAdoptDialog, {
      open: true,
      onCancel: vi.fn(),
      onAdopted,
      pick,
      adopt,
      mutate: mutate as never,
    }))

    await act(async () => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.pickFolderButton}"]`)?.click()
    })
    await act(async () => {
      setInput(root.querySelector<HTMLInputElement>('input[aria-label="工作区名称"]')!, '英国站点旗舰店')
      setTextArea(root.querySelector<HTMLTextAreaElement>('textarea[aria-label="工作区描述"]')!, '伦敦仓业务')
      Array.from(root.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('星标'))?.click()
      Array.from(root.querySelectorAll<HTMLButtonElement>('.ws-appearance-option'))
        .find((b) => b.textContent?.includes('橙'))?.click()
    })

    await act(async () => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.confirmAdoptButton}"]`)?.click()
    })

    expect(adopt).toHaveBeenCalledWith({ candidateToken: 'tok-confirm-1' })
    expect(mutate).toHaveBeenCalledTimes(2)
    expect(mutate.mock.calls[0]?.[0]).toEqual({ kind: 'rename', workspaceId: 'ws-uk', title: '英国站点旗舰店' })
    expect(mutate.mock.calls[1]?.[0]).toEqual({
      kind: 'meta',
      workspaceId: 'ws-uk',
      meta: { icon: '星标', color: '橙', description: '伦敦仓业务' },
    })
    expect(onAdopted).toHaveBeenCalledWith({
      workspaceId: 'ws-uk',
      title: '英国站点旗舰店',
      path: '/controlled/uk-shop',
    })
  })

  it('echoes existing workspace metadata for already-adopted folders and handles expired candidate tokens cleanly', async () => {
    const pick = vi.fn(async () => ({
      state: 'picked' as const,
      candidateToken: 'tok-dup-1',
      suggestedTitle: 'de-shop',
      displayPath: '/controlled/de-shop',
      alreadyAdopted: true,
      existingWorkspace: {
        workspaceId: 'ws-de',
        title: '德国老站',
        icon: '闪电',
        color: '绿',
        description: '既有站群规则',
      },
    }))
    const adopt = vi.fn(async () => ({ state: 'refused' as const, code: 'workspace-pick-expired' }))
    const root = await mount(createElement(WorkspaceAdoptDialog, {
      open: true,
      onCancel: vi.fn(),
      onAdopted: vi.fn(),
      pick,
      adopt,
    }))

    await act(async () => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.pickFolderButton}"]`)?.click()
    })
    expect(root.textContent).toContain(DESKTOP_COPY.workspace.adoptDuplicateHint)
    expect(root.querySelector<HTMLInputElement>('input[aria-label="工作区名称"]')?.value).toBe('德国老站')
    expect(root.querySelector<HTMLTextAreaElement>('textarea[aria-label="工作区描述"]')?.value).toBe('既有站群规则')

    await act(async () => {
      root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.confirmAdoptButton}"]`)?.click()
    })
    const alert = root.querySelector('[role="alert"]')!
    expect(alert.getAttribute('data-reason')).toBe('workspace-pick-expired')
    expect(alert.textContent).not.toContain('workspace-pick-expired')
    expect(alert.textContent).toContain('请重新选择文件夹')
    expect(root.querySelector<HTMLButtonElement>(`button[aria-label="${DESKTOP_COPY.workspace.confirmAdoptButton}"]`)?.disabled).toBe(true)
  })
})
