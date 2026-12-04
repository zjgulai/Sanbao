/** @vitest-environment jsdom */
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage, MatterSection } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DesktopReadState } from '../../src/product/app/desktop/session/session-controller.js'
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
const ack = () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })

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

async function mountMatterSection(readState: () => Promise<DesktopRead>) {
  function Harness() {
    const [state, setState] = useState<DesktopReadState>({ kind: 'loading' })
    const load = useCallback(() => { void readState().then(setState) }, [])
    useEffect(() => { load() }, [load])
    const currentMatterRef = state.kind === 'read'
      ? (state.session?.context.matterRef ?? (state.activeContext?.state === 'active' ? state.activeContext.matterId : undefined))
      : undefined
    return createElement(MatterSection, { state, currentMatterRef, refresh: load })
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(Harness)) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const control = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => ack())) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

const MATTER_PAYLOAD = {
  matterList: {
    state: 'read', code: null,
    items: [
      { itemId: 'matter:one', matterRef: 'matter:one', title: '走查事项', partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 'p1', count: 2 }], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-10-11T00:00:00Z' },
      { itemId: 'matter:two', matterRef: 'matter:two', title: '已归档事项', partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'archived', updatedAt: '2026-10-11T00:00:00Z' },
    ],
    counts: { action: 1, inProgress: 1, acceptance: 0 },
  },
  matterAdmin: {
    state: 'read',
    entries: [{ matterRef: 'matter:two', archivedAt: '2026-10-11T00:00:00Z', ground: 'completed' }],
    trail: [{ at: '2026-10-11T00:00:00Z', action: 'archive', matterRef: 'matter:two', ground: 'completed' }],
    rename: { matterRef: 'matter:one', requested: '旧名', effective: '走查事项', at: '2026-10-11T00:00:00Z' },
    batch: { operation: 'archive', rows: [{ matterRef: 'matter:two', outcome: 'ok', code: null }], okCount: 1, refusedCount: 0 },
  },
}

describe('the workspace matter section (ADR-0316 R16/O04; L1-A.2 ADR-0320)', () => {
  it('links a formal roster matter to a listed workspace, sets its default, then selects with CAS and rereads state', async () => {
    const payload = desktopSessionPayload()
    const initial = classifyDesktopState({
      ...payload, ...MATTER_PAYLOAD, matter: null, matterLinks: { state: 'read', links: [], trail: [] },
      activeContext: { state: 'inactive', contextGeneration: 4 },
      sessionChannel: { ...payload.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    })
    const selected = classifyDesktopState({ ...payload, ...MATTER_PAYLOAD, matter: null })
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(initial).mockResolvedValue(selected)
    const link = { matterRef: 'matter:one', workspaceRef: 'workspace:one', workspacePath: '/controlled/workspace', linkedAt: '2026-10-14T00:00:00Z' }
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const action = JSON.parse(String(init?.body)) as { action?: string }
      if (url === '/.sage/matter/link') return Response.json({
        state: 'read', links: [{ ...link, isDefault: action.action === 'set-default' }], trail: [],
      })
      return Response.json({ state: 'selected', context: {
        state: 'active', contextGeneration: 5, matterId: 'matter:one', revisionId: 'revision:one', workspaceRef: 'workspace:one', frameGeneration: 5,
      } })
    })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    const matter = container.querySelector<HTMLSelectElement>('select[aria-label="关联事项"]')
    const workspace = container.querySelector<HTMLSelectElement>('select[aria-label="关联工作区"]')
    expect(Array.from(matter?.options ?? []).map(option => option.value)).toEqual(['', 'matter:one'])
    expect(Array.from(workspace?.options ?? []).map(option => option.value)).toEqual(['', 'workspace:one'])
    // P1 follow-up: one candidate matter and one workspace prefill both selects, so the
    // one-click bind is armed without the user picking from two dropdowns.
    expect(matter?.value).toBe('matter:one')
    expect(workspace?.value).toBe('workspace:one')
    expect(control(container, '关联并选择事项').disabled).toBe(false)
    // ADR-0491 D5 follow-up: the row carries the intent directly — unlinked matter + one
    // workspace = 关联并开始, enabled; the three-step form stays available in 关联管理.
    expect(control(container, '关联并开始 走查事项').disabled).toBe(false)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(matter, 'matter:one')
      matter!.dispatchEvent(new Event('change', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(workspace, 'workspace:one')
      workspace!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(fetcher).not.toHaveBeenCalled()
    await click(control(container, '关联并选择事项'))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/.sage/matter/link', '/.sage/matter/link', '/.sage/context/select',
    ])
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { action: 'link', matterRef: 'matter:one', workspaceRef: 'workspace:one' },
      { action: 'set-default', matterRef: 'matter:one', workspaceRef: 'workspace:one' },
      { matterId: 'matter:one', expectedContextGeneration: 4 },
    ])
    expect(read).toHaveBeenCalledTimes(2)
    expect(control(container, '当前事项 走查事项').disabled).toBe(true)
  })

  it('runs the same link→set-default→select sequence from the matter row fast path', async () => {
    const payload = desktopSessionPayload()
    const initial = classifyDesktopState({
      ...payload, ...MATTER_PAYLOAD, matter: null, matterLinks: { state: 'read', links: [], trail: [] },
      activeContext: { state: 'inactive', contextGeneration: 4 },
      sessionChannel: { ...payload.sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    })
    const selected = classifyDesktopState({ ...payload, ...MATTER_PAYLOAD, matter: null })
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(initial).mockResolvedValue(selected)
    const link = { matterRef: 'matter:one', workspaceRef: 'workspace:one', workspacePath: '/controlled/workspace', linkedAt: '2026-10-14T00:00:00Z' }
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const action = JSON.parse(String(init?.body)) as { action?: string }
      if (url === '/.sage/matter/link') return Response.json({
        state: 'read', links: [{ ...link, isDefault: action.action === 'set-default' }], trail: [],
      })
      return Response.json({ state: 'selected', context: {
        state: 'active', contextGeneration: 5, matterId: 'matter:one', revisionId: 'revision:one', workspaceRef: 'workspace:one', frameGeneration: 5,
      } })
    })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    await click(control(container, '关联并开始 走查事项'))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      '/.sage/matter/link', '/.sage/matter/link', '/.sage/context/select',
    ])
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { action: 'link', matterRef: 'matter:one', workspaceRef: 'workspace:one' },
      { action: 'set-default', matterRef: 'matter:one', workspaceRef: 'workspace:one' },
      { matterId: 'matter:one', expectedContextGeneration: 4 },
    ])
    expect(read).toHaveBeenCalledTimes(2)
    expect(control(container, '当前事项 走查事项').disabled).toBe(true)
  })

  it('does not set a default or select when the link response lacks the requested association', async () => {
    const payload = desktopSessionPayload()
    const initial = classifyDesktopState({
      ...payload, ...MATTER_PAYLOAD, matter: null, matterLinks: { state: 'read', links: [], trail: [] },
      activeContext: { state: 'inactive', contextGeneration: 4 },
    })
    const read = vi.fn(async () => initial)
    const fetcher = vi.fn(async () => Response.json({ state: 'read', links: [], trail: [] }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    const matter = container.querySelector<HTMLSelectElement>('select[aria-label="关联事项"]')!
    const workspace = container.querySelector<HTMLSelectElement>('select[aria-label="关联工作区"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(matter, 'matter:one')
      matter.dispatchEvent(new Event('change', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(workspace, 'workspace:one')
      workspace.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(control(container, '关联并选择事项'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('事项关联未完成：')
    expect(recentRefusals().some((item) => item.code === 'matter-link-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(read).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
  })

  it('stops before selection on a named default refusal while keeping the new link visible only after reread', async () => {
    const payload = desktopSessionPayload()
    const initial = classifyDesktopState({
      ...payload, ...MATTER_PAYLOAD, matter: null, matterLinks: { state: 'read', links: [], trail: [] },
      activeContext: { state: 'inactive', contextGeneration: 4 },
    })
    const read = vi.fn(async () => initial)
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      const action = JSON.parse(String(init?.body)) as { action: string }
      if (action.action === 'link') return Response.json({ state: 'read', links: [{
        matterRef: 'matter:one', workspaceRef: 'workspace:one', workspacePath: '/controlled/workspace', linkedAt: '2026-10-14T00:00:00Z', isDefault: false,
      }], trail: [] })
      return Response.json({ state: 'unavailable', links: [], trail: [], code: 'matter-link-access-denied' })
    })
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    const matter = container.querySelector<HTMLSelectElement>('select[aria-label="关联事项"]')!
    const workspace = container.querySelector<HTMLSelectElement>('select[aria-label="关联工作区"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(matter, 'matter:one')
      matter.dispatchEvent(new Event('change', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(workspace, 'workspace:one')
      workspace.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(control(container, '关联并选择事项'))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/.sage/matter/link', '/.sage/matter/link'])
    expect(container.textContent).toContain('默认工作区未设置：')
    expect(recentRefusals().some((item) => item.code === 'matter-link-access-denied')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(read).toHaveBeenCalledTimes(1)
    // The refused default-set leaves the matter unlinked, so the row keeps offering the
    // combined 关联并开始 as the retry affordance.
    expect(control(container, '关联并开始 走查事项').disabled).toBe(false)
  })

  it('selects an active roster matter using only its id and the observed context generation', async () => {
    const initial = classifyDesktopState({
      ...desktopSessionPayload(), ...MATTER_PAYLOAD, matter: null,
      activeContext: { state: 'inactive', contextGeneration: 4 },
      sessionChannel: { ...desktopSessionPayload().sessionChannel, state: 'no-session', sessionId: null, transcript: [], lastTurnEnd: null },
    })
    const selected = classifyDesktopState({ ...desktopSessionPayload(), ...MATTER_PAYLOAD, matter: null })
    const read = vi.fn<() => Promise<DesktopRead>>().mockResolvedValueOnce(initial).mockResolvedValue(selected)
    const fetcher = vi.fn(async () => Response.json({ state: 'selected', context: {
      state: 'active', contextGeneration: 5, matterId: 'matter:one', revisionId: 'revision:new', workspaceRef: 'workspace:one', frameGeneration: 5,
    } }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    expect(control(container, '设为当前 走查事项').disabled).toBe(false)
    expect(container.querySelector('button[aria-label="设为当前 已归档事项"]')).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
    await click(control(container, '设为当前 走查事项'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[0]).toBe('/.sage/context/select')
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ matterId: 'matter:one', expectedContextGeneration: 4 })
    expect(read).toHaveBeenCalledTimes(2)
    expect(control(container, '当前事项 走查事项').disabled).toBe(true)
  })

  it('keeps an exact selection refusal without minting local context', async () => {
    const initial = classifyDesktopState({
      ...desktopSessionPayload(), ...MATTER_PAYLOAD, matter: null,
      activeContext: { state: 'inactive', contextGeneration: 4 },
    })
    const fetcher = vi.fn(async () => Response.json({ state: 'refused', code: 'active-context-stale', retryable: true }))
    vi.stubGlobal('fetch', fetcher)
    const read = vi.fn(async () => initial)
    const container = await mountMatterSection(read)
    await click(control(container, '设为当前 走查事项'))
    expect(container.textContent).not.toContain('active-context-stale')
    expect(recentRefusals().some((item) => item.code === 'active-context-stale')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(read).toHaveBeenCalledTimes(1)
    expect(container.querySelector('button[aria-label="当前事项 走查事项"]')).toBeNull()
    expect(control(container, '设为当前 走查事项').disabled).toBe(false)
  })

  it('renders the roster, the administration read-backs and the real action entries for the current matter', async () => {
    const read = classifyDesktopState({ ...desktopSessionPayload(), ...MATTER_PAYLOAD })
    const container = await mountMatterSection(async () => read)
    const section = container.querySelector('[aria-label="事项"]')
    expect(section).not.toBeNull()
    // ADR-0438 D8 / B1: the three partitions became their own pages, so this section links to them
    // instead of repeating their counts. The counts live on those pages, sourced from the same
    // `matterList.counts` — one home, so the surfaces cannot disagree (P-07).
    expect(section?.textContent).toContain('按状态查看事项')
    expect(section?.textContent).not.toContain('待我处理 1 · 进行中 1 · 验收 0')
    expect(section?.textContent).toContain('走查事项')
    expect(section?.textContent).toContain('触发：待继续输入×2')
    expect(section?.textContent).toContain('已归档')
    expect(section?.textContent).toContain('已完成')
    expect(section?.textContent).toContain('最近改名：旧名 → 走查事项')
    expect(section?.textContent).toContain('最近批量（归档）：共 1 项 · 成功 1 / 未成功 0')
    expect(section?.textContent).toContain('归档后的事项可以在这里恢复')
    expect(section?.textContent).not.toContain('均已接通')
    expect(section?.querySelector('button[aria-label="重命名当前任务"]')).not.toBeNull()
    expect(section?.querySelector('button[aria-label="归档当前任务"]')).not.toBeNull()
    expect(section?.querySelector('select[aria-label="归档原因"]')).not.toBeNull()
    expect(section?.querySelector('button[aria-label="恢复当前任务"]')).toBeNull()
  })

  it('posts the admitted actions with the current matter ref and re-reads the read-backs', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/matter-admin') return Response.json({ state: 'renamed', status: MATTER_PAYLOAD.matterAdmin })
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const read = classifyDesktopState({ ...desktopSessionPayload(), ...MATTER_PAYLOAD })
    const readState = vi.fn(async () => read)
    const container = await mountMatterSection(readState)

    const input = container.querySelector<HTMLInputElement>('input[aria-label="事项新名称"]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '  新名称  ')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    const clicksBefore = readState.mock.calls.length
    await click(control(container, '重命名当前任务'))
    const rename = fetcher.mock.calls.find(([url]) => url === '/.sage/matter-admin')
    expect(JSON.parse(String(rename?.[1]?.body))).toEqual({ action: 'rename', matterRef: 'matter:one', title: '新名称' })
    expect(container.textContent).toContain('已提交改名。')
    expect(readState.mock.calls.length).toBeGreaterThan(clicksBefore)

    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>('select[aria-label="归档原因"]')!
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(select, 'stopped')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(control(container, '归档当前任务'))
    const archive = fetcher.mock.calls.filter(([url]) => url === '/.sage/matter-admin').at(-1)
    expect(JSON.parse(String(archive?.[1]?.body))).toEqual({ action: 'archive', matterRef: 'matter:one', ground: 'stopped' })
  })

  it('names a refusal with the shared protection vocabulary and offers restore for an archived current matter', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/.sage/matter-admin') return Response.json({ state: 'refused', code: 'protected-effect-denied' })
      return ack()
    })
    vi.stubGlobal('fetch', fetcher)
    const payload = {
      ...MATTER_PAYLOAD,
      matterAdmin: {
        ...MATTER_PAYLOAD.matterAdmin,
        entries: [
          { matterRef: 'matter:two', archivedAt: '2026-10-11T00:00:00Z', ground: 'completed' },
          { matterRef: 'matter:one', archivedAt: '2026-10-11T00:00:00Z', ground: 'completed' },
        ],
      },
    }
    const read = classifyDesktopState({ ...desktopSessionPayload(), ...payload })
    const container = await mountMatterSection(async () => read)

    // The current matter is archived: the restore entry replaces the archive pair.
    expect(container.querySelector('button[aria-label="恢复当前任务"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="归档当前任务"]')).toBeNull()
    await click(control(container, '恢复当前任务'))
    const restore = fetcher.mock.calls.find(([url]) => url === '/.sage/matter-admin')
    expect(JSON.parse(String(restore?.[1]?.body))).toEqual({ action: 'restore', matterRef: 'matter:one' })
    expect(container.textContent).toContain('当前没有执行该操作的授权；未记录任何改动。')
  })

  it('names each unavailable slot and omits malformed ones instead of claiming emptiness', async () => {
    const unavailable = classifyDesktopState({
      ...desktopSessionPayload(),
      matterList: { state: 'unavailable', code: 'matter-list-unavailable', items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } },
    })
    const container = await mountMatterSection(async () => unavailable)
    const section = container.querySelector('[aria-label="事项"]')
    // B4: a failed roster read is the unavailable state panel — never an empty list — with a retry.
    expect(section?.textContent).toContain('任务列表暂时读不出来')
    expect(section?.textContent).not.toContain('matter-list-unavailable')
    expect(section?.querySelector('.state-panel[data-tone="unavailable"]')?.getAttribute('data-reason')).toBe('matter-list-unavailable')
    expect(section?.querySelector('button[aria-label="重新读取事项列表"]')).not.toBeNull()

    const malformed = classifyDesktopState({ ...desktopSessionPayload(), matterList: { state: 'read' } })
    expect('matterList' in malformed).toBe(false)
    const second = await mountMatterSection(async () => malformed)
    expect(second.querySelector('[aria-label="事项"]')).toBeNull()
  })
})

// OFF-1/OFF-5 (P0-1/P0-2 negative cases). A sendable candidate exists only when the projection
// proves every binding. session.ts:479-482 forms a `matter: null` candidate only from a
// closed-world roster row (matterRef match, `active` lifecycle, non-empty title). session.ts:443-444
// requires a signed-in account. session.ts:458-463 requires a default link that names the active
// workspace and carries that workspace entry's own path. matter-list.ts caps one partition at 50
// rows (MAX_PER_PARTITION) and rescues the active row for `active` lifecycles only. A capped
// projection that drops the active row fails closed here: no candidate, never a bare matterRef
// title. matter-selection.ts accepts `selected` only when the generation strictly advances.
describe('the matter send-candidate boundary (P0-1/P0-2 negative cases)', () => {
  const NO_CONTEXT_REFUSAL = '当前对话还没有准备好，本次没发出去，草稿已保留。'
  const rosterRow = (matterRef: string, title: string, updatedAt: string) => ({
    itemId: matterRef, matterRef, title, partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt,
  })
  const roster = (items: ReadonlyArray<Record<string, unknown>>) => ({
    state: 'read', code: null, items,
    counts: {
      action: items.filter(item => item.partition === 'action').length,
      inProgress: items.filter(item => item.partition === 'in-progress').length,
      acceptance: items.filter(item => item.partition === 'acceptance').length,
    },
  })
  const sendDraft = async (container: HTMLElement, text: string): Promise<HTMLTextAreaElement> => {
    const field = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')
    expect(field, 'composer task input').not.toBeNull()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
    await act(async () => { field!.dispatchEvent(new Event('input', { bubbles: true })) })
    const sendBtn = control(container, '发送任务') as HTMLButtonElement
    if (sendBtn.disabled) {
      expect(sendBtn.getAttribute('data-send-readiness')).toBe('先接入工作区并创建事项')
      await act(async () => {
        field!.focus()
        field!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      })
    } else {
      await click(sendBtn)
    }
    return field!
  }

  it('forms the candidate from the roster row title and posts the exact send once', async () => {
    const listed = classifyDesktopState({
      ...desktopSessionPayload(), matter: null,
      matterList: roster([rosterRow('matter:one', '走查事项', '2026-10-13T00:00:00Z')]),
    })
    expect(listed).toMatchObject({ kind: 'read', session: { title: '走查事项', canSubmit: true } })
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => ack())
    vi.stubGlobal('fetch', fetcher)
    const container = await mount(async () => listed)
    const view = container.querySelector('[aria-label="当前会话"]')
    expect(view?.textContent).toContain('走查事项')
    expect(view?.textContent).not.toContain('matter:one')

    const field = await sendDraft(container, '一条问题')
    const sends = fetcher.mock.calls.filter(([url]) => url === '/.sage/session/send')
    expect(sends).toHaveLength(1)
    expect(JSON.parse(String(sends[0]?.[1]?.body))).toEqual({
      matterRef: 'matter:one', workspaceRoot: '/controlled/workspace', text: '一条问题', mode: 'queue',
    })
    expect(container.textContent).toContain('已进入收件箱，执行进度以会话记录为准。')
    expect(field.value).toBe('')
  })

  it('keeps the local draft and posts nothing when a malformed roster removes the only candidate row', async () => {
    const malformed = classifyDesktopState({
      ...desktopSessionPayload(), matter: null,
      // One row-level defect (an unknown partition value) closes the whole slot (client.ts
      // parseMatterList) — the page must not half-read it into a candidate.
      matterList: {
        state: 'read', code: null,
        items: [{ itemId: 'matter:one', matterRef: 'matter:one', title: '走查事项', partition: 'done', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-10-13T00:00:00Z' }],
        counts: { action: 0, inProgress: 1, acceptance: 0 },
      },
    })
    expect(malformed).toMatchObject({ kind: 'read' })
    expect('matterList' in malformed).toBe(false)
    expect('session' in malformed).toBe(false)

    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => ack())
    vi.stubGlobal('fetch', fetcher)
    const container = await mount(async () => malformed)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
    await click(control(container, '工作区'))
    await click(control(container, '进入工作区 工作区'))
    expect(container.querySelector('[aria-label="事项"]')).toBeNull()
    expect(container.querySelector('[aria-label="本工作区任务列表"]')).toBeNull()

    await click(control(container, '新任务'))
    const field = await sendDraft(container, '这一草稿必须保留')
    expect(fetcher).not.toHaveBeenCalled()
    expect(container.textContent).toContain(NO_CONTEXT_REFUSAL)
    expect(field.value).toBe('这一草稿必须保留')
  })

  it('posts nothing under a signed-out account even when the roster and context read', async () => {
    const payload = desktopSessionPayload()
    const signedOut = classifyDesktopState({
      ...payload, matter: null,
      matterList: roster([rosterRow('matter:one', '走查事项', '2026-10-13T00:00:00Z')]),
      service: { ...payload.service, auth: { status: 'signed-out', displayName: null } },
    })
    expect(signedOut).toMatchObject({ kind: 'read' })
    expect('session' in signedOut).toBe(false)

    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => ack())
    vi.stubGlobal('fetch', fetcher)
    const container = await mount(async () => signedOut)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
    await click(control(container, '工作区'))
    await click(control(container, '进入工作区 工作区'))
    expect(container.querySelector('[aria-label="本工作区任务列表"]')?.textContent).toContain('走查事项')

    await click(control(container, '新任务'))
    const field = await sendDraft(container, '退出态草稿')
    expect(fetcher).not.toHaveBeenCalled()
    expect(container.textContent).toContain(NO_CONTEXT_REFUSAL)
    expect(field.value).toBe('退出态草稿')
  })

  it('posts nothing when the default link fails to prove the active workspace', async () => {
    const payload = desktopSessionPayload()
    const listed = roster([rosterRow('matter:one', '走查事项', '2026-10-13T00:00:00Z')])
    // The link is well formed and names a real second workspace — it just is not the active one.
    const wrongWorkspace = classifyDesktopState({
      ...payload, matter: null, matterList: listed,
      workspaces: {
        ...payload.workspaces,
        entries: [...payload.workspaces.entries, {
          workspaceId: 'workspace:two', path: '/controlled/workspace-two', title: '工作区二',
          sessionCount: 0, createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z',
        }],
        order: ['workspace:one', 'workspace:two'],
      },
      matterLinks: { state: 'read', trail: [], links: [{
        matterRef: 'matter:one', workspaceRef: 'workspace:two', workspacePath: '/controlled/workspace-two',
        linkedAt: '2026-10-05T00:00:00Z', isDefault: true,
      }] },
    })
    expect(wrongWorkspace).toMatchObject({ kind: 'read' })
    expect('matterLinks' in wrongWorkspace).toBe(true)
    expect('session' in wrongWorkspace).toBe(false)

    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => ack())
    vi.stubGlobal('fetch', fetcher)
    const container = await mount(async () => wrongWorkspace)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
    await click(control(container, '工作区'))
    await click(control(container, '进入工作区 工作区二'))
    expect(container.querySelector('[aria-label="本工作区任务列表"]')?.textContent).toContain('走查事项')

    await click(control(container, '新任务'))
    const field = await sendDraft(container, '错绑定草稿')
    expect(fetcher).not.toHaveBeenCalled()
    expect(container.textContent).toContain(NO_CONTEXT_REFUSAL)
    expect(field.value).toBe('错绑定草稿')

    // The same closed-world boundary for the other two link faults: a path that disagrees with the
    // workspace entry, and no default link for the active matter at all.
    const baseLink = {
      matterRef: 'matter:one', workspaceRef: 'workspace:one', workspacePath: '/controlled/workspace',
      linkedAt: '2026-10-05T00:00:00Z', isDefault: true,
    }
    for (const links of [
      [{ ...baseLink, workspacePath: '/wrong/path' }],
      [{ ...baseLink, isDefault: false }],
    ]) {
      const read = classifyDesktopState({ ...payload, matter: null, matterList: listed, matterLinks: { state: 'read', trail: [], links } })
      expect(read).toMatchObject({ kind: 'read' })
      expect('session' in read).toBe(false)
    }
  })

  it('never forges a candidate or a title when the capped roster drops the active 51st row', async () => {
    // matter-list.ts caps one partition at 50 rows and rescues the active row only for `active`
    // lifecycles. This projection is the cap without the rescue: the active old matter is absent.
    const cappedRows = Array.from({ length: 50 }, (_, index) => rosterRow(
      `matter:f${String(index)}`, `事项 ${String(index)}`, `2026-10-13T00:00:${String(index).padStart(2, '0')}Z`,
    ))
    const capped = classifyDesktopState({ ...desktopSessionPayload(), matter: null, matterList: roster(cappedRows) })
    expect(capped).toMatchObject({ kind: 'read' })
    expect('session' in capped).toBe(false)

    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => ack())
    vi.stubGlobal('fetch', fetcher)
    const container = await mount(async () => capped)
    expect(container.querySelector('[aria-label="当前会话"]')).toBeNull()
    await click(control(container, '工作区'))
    await click(control(container, '进入工作区 工作区'))
    expect(container.querySelectorAll('[aria-label="未归属工作区的事项"] .ws-files-row')).toHaveLength(50)
    expect(container.querySelector('[aria-label="本工作区任务列表"]')).toBeNull()
    // The absent matter's bare ref must never surface as a title.
    expect(container.textContent).not.toContain('matter:one')

    await click(control(container, '新任务'))
    const field = await sendDraft(container, '旧事项草稿')
    expect(fetcher).not.toHaveBeenCalled()
    expect(container.textContent).toContain(NO_CONTEXT_REFUSAL)
    expect(field.value).toBe('旧事项草稿')
  })

  it('distinguishes inactive, blocked, and malformed projection refusal sentences on Enter (B2-3)', async () => {
    const inactive = classifyDesktopState({
      ...desktopSessionPayload(), matter: null,
      activeContext: { state: 'inactive', contextGeneration: 1 },
    })
    const cInactive = await mount(async () => inactive)
    await sendDraft(cInactive, '无活动事项草稿')
    expect(cInactive.textContent).toContain('请先选一个工作区并创建任务后再发送，草稿已保留。')

    const cBlocked = await mount(async () => ({ kind: 'blocked', code: 'projection-read-unavailable' }))
    await sendDraft(cBlocked, '阻断态草稿')
    // 桌面审计 F-014：拒绝文案不直出原始码，给出查看路径。
    expect(cBlocked.textContent).toContain('连接异常，本次没发出去，草稿已保留。可在「帮助与诊断」导出排查包。')
    expect(cBlocked.textContent).not.toContain('状态读取被拒绝（projection-read-unavailable）')
    const cSignedOut = await mount(async () => ({ kind: 'blocked', code: 'identity-refresh-unavailable' }))
    await sendDraft(cSignedOut, '签出态草稿')
    expect(cSignedOut.textContent).toContain('请先登录后再发送：在左下角「账号与设置」登录')
  })

  it('refuses a selected receipt that does not advance the generation without switching locally', async () => {
    const initial = classifyDesktopState({
      ...desktopSessionPayload(), ...MATTER_PAYLOAD, matter: null,
      activeContext: { state: 'inactive', contextGeneration: 4 },
    })
    const read = vi.fn(async () => initial)
    // The service answers `selected`, but 4 does not strictly advance 4 (matter-selection.ts:21-25):
    // the page must keep the local projection and name the refusal.
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ state: 'selected', context: {
      state: 'active', contextGeneration: 4, matterId: 'matter:one', revisionId: 'revision:one', workspaceRef: 'workspace:one', frameGeneration: 4,
    } }))
    vi.stubGlobal('fetch', fetcher)
    const container = await mountMatterSection(read)
    await click(control(container, '设为当前 走查事项'))
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[0]).toBe('/.sage/context/select')
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ matterId: 'matter:one', expectedContextGeneration: 4 })
    expect(container.textContent).toContain('事项选择未完成：')
    expect(recentRefusals().some((item) => item.code === 'active-context-unavailable')).toBe(true) // B3: the code lives in diagnostics, not in page copy
    expect(read).toHaveBeenCalledTimes(1)
    expect(control(container, '设为当前 走查事项').disabled).toBe(false)
    expect(container.querySelector('button[aria-label="当前事项 走查事项"]')).toBeNull()
    expect(container.querySelector('[aria-label="事项关联与选择"]')).not.toBeNull()
  })
})
