/** @vitest-environment jsdom */
/** W5 O02 (QDR.O02.skills.menu.open / plugins.menu.open / goal.mode.active / plan.mode.active):
 *  the composer context menu's real states. Positive and negative controls drive <DesktopPage />
 *  over a stubbed GET /.sage/state so the inputSelections and sessionPlanMode projections are
 *  consumed through the real classifyDesktopState chain. ADR-0474 retired the 站点 item. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable' as const, code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable' as const, code: null }),
  save: async () => ({ outcome: 'refused' as const, read: { kind: 'unavailable' as const, code: null } }),
}

const SKILLS = [
  { name: '界面研究', description: null, source: 'local', provider: null, userInvocable: true, modelInvocable: false },
  { name: '任务拆解', description: null, source: 'local', provider: null, userInvocable: false, modelInvocable: true },
]
const PLUGINS = [
  { identity: 'qoder-canvas', version: '1.0.0', digestShort: null },
  { identity: 'qoder-qmind', version: null, digestShort: null },
]
const READ_SELECTIONS = {
  state: 'read', skills: SKILLS, skillsNote: null,
  plugins: PLUGINS, pluginsNote: null, selected: [], code: null, at: '2026-10-25T00:00:00.000Z',
}
const statePayload = (extras: {
  readonly inputSelections?: unknown
  readonly sessionPlanMode?: unknown
} = {}) => ({ ...desktopSessionPayload(), ...extras })

async function mountOverFetch(payload: unknown): Promise<HTMLElement> {
  const body = JSON.stringify(payload)
  const fetcher = vi.fn(async (url: string) => url === '/.sage/state'
    ? new Response(body, { status: 200 })
    : Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' }))
  vi.stubGlobal('fetch', fetcher)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const menu = (container: HTMLElement, label: string): HTMLElement => {
  const node = container.querySelector<HTMLElement>(`[role="menu"][aria-label="${label}"]`)
  expect(node, `menu ${label}`).not.toBeNull()
  return node!
}
/** Queries are scoped to the open menu so nav chrome never satisfies a control lookup. */
const menuControl = (scope: HTMLElement, label: string): HTMLButtonElement => {
  const button = scope.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const inputsMenu = (container: HTMLElement): HTMLElement => menu(container, '技能与插件')
const openInputsMenu = async (container: HTMLElement) => {
  await click(control(container, '技能'))
  return inputsMenu(container)
}
const type = async (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const press = async (node: HTMLElement, key: string) => {
  await act(async () => { node.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

describe('classifyDesktopState parses the three W5 O02 slots', () => {
  it('carries inputSelections and sessionPlanMode when they validate', () => {
    const read: DesktopRead = classifyDesktopState(statePayload({
      inputSelections: READ_SELECTIONS,
      sessionPlanMode: { state: 'read', reason: null, active: false, pending: false },
    }))
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.inputSelections).toEqual(READ_SELECTIONS)
    expect(read.sessionPlanMode).toEqual({ state: 'read', reason: null, active: false, pending: false })
  })

  it('omits the slots for the legacy fixture and for malformed slot payloads', () => {
    const legacy = classifyDesktopState(desktopSessionPayload())
    expect(legacy.kind).toBe('read')
    if (legacy.kind !== 'read') return
    expect(legacy.inputSelections).toBeUndefined()
    expect(legacy.sessionPlanMode).toBeUndefined()

    const malformed = classifyDesktopState(statePayload({
      inputSelections: { ...READ_SELECTIONS, skills: [{ name: 7 }] },
      sessionPlanMode: { state: 'read', reason: 'x', active: true, pending: false },
    }))
    expect(malformed.kind).toBe('read')
    if (malformed.kind !== 'read') return
    expect(malformed.inputSelections).toBeUndefined()
    expect(malformed.sessionPlanMode).toBeUndefined()
  })
})

describe('QDR.O02.skills.menu.open', () => {
  it('opens the submenu with a focused search and the real skill projection over GET /.sage/state', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    const skills = menu(container, '技能选择')
    const search = skills.querySelector<HTMLInputElement>('input[aria-label="搜索技能"]')
    expect(search).not.toBeNull()
    expect(document.activeElement).toBe(search)
    expect(menuControl(skills, '选择技能 界面研究').disabled).toBe(false)
    const modelOnly = menuControl(skills, '选择技能 任务拆解')
    expect(modelOnly.disabled).toBe(true)
    expect(skills.textContent).toContain('仅模型可调用')
    expect(menuControl(skills, '管理技能')).not.toBeNull()
    expect(menuControl(skills, '探索更多技能')).not.toBeNull()
  })

  it('filters skills locally and reports the honest empty match', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    const skills = menu(container, '技能选择')
    await type(skills.querySelector<HTMLInputElement>('input[aria-label="搜索技能"]')!, '界面')
    expect(menuControl(skills, '选择技能 界面研究')).not.toBeNull()
    expect(skills.querySelector('button[aria-label="选择技能 任务拆解"]')).toBeNull()
    await type(skills.querySelector<HTMLInputElement>('input[aria-label="搜索技能"]')!, '没有这种技能')
    expect(skills.textContent).toContain('没有匹配的技能')
  })

  it('names the unavailable projection instead of showing an empty catalog', async () => {
    const container = await mountOverFetch(statePayload({
      inputSelections: { ...READ_SELECTIONS, state: 'unavailable', skills: [], plugins: [], code: 'input-selections-unavailable' },
    }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    expect(menu(container, '技能选择').textContent).toContain('技能清单暂时读不出来。')
    expect(container.querySelector('button[aria-label^="选择技能"]')).toBeNull()
  })

  it('picks a user-invocable skill into a local chip and never posts a selection', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    await click(menuControl(menu(container, '技能选择'), '选择技能 界面研究'))
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('任务输入')
    const chip = control(container, '移除技能 界面研究')
    expect(chip).not.toBeNull()
    expect(container.textContent).toContain('界面研究')
    await click(chip)
    expect(container.querySelector('button[aria-label="移除技能 界面研究"]')).toBeNull()
  })

  it('navigates 管理技能 to the extensions page', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    await click(menuControl(menu(container, '技能选择'), '管理技能'))
    expect(container.querySelector('[role="tablist"][aria-label="扩展类型"]')).not.toBeNull()
  })

  it('closes on Escape back to the opener and returns to the root on ArrowLeft', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const opener = control(container, '技能')
    const root = await openInputsMenu(container)
    await click(menuControl(root, '技能'))
    expect(menu(container, '技能选择')).not.toBeNull()
    await press(document.activeElement as HTMLElement, 'Escape')
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
    await click(opener)
    await click(menuControl(inputsMenu(container), '技能'))
    await press(document.activeElement as HTMLElement, 'ArrowLeft')
    expect(container.querySelector('[role="menu"][aria-label="技能选择"]')).toBeNull()
    expect(document.activeElement).toBe(menuControl(inputsMenu(container), '技能'))
  })
})

describe('QDR.O02.plugins.menu.open', () => {
  it('opens the submenu with a focused search and the mounted plugin rows', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '插件'))
    const plugins = menu(container, '插件选择')
    const search = plugins.querySelector<HTMLInputElement>('input[aria-label="搜索插件"]')
    expect(search).not.toBeNull()
    expect(document.activeElement).toBe(search)
    expect(menuControl(plugins, '插件 qoder-canvas').disabled).toBe(true)
    expect(plugins.textContent).toContain('1.0.0')
    expect(menuControl(plugins, '插件 qoder-qmind')).not.toBeNull()
    expect(menuControl(plugins, '管理插件')).not.toBeNull()
    expect(menuControl(plugins, '探索更多插件')).not.toBeNull()
  })

  it('filters plugins by query and shows the disabled empty match', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '插件'))
    const plugins = menu(container, '插件选择')
    const search = plugins.querySelector<HTMLInputElement>('input[aria-label="搜索插件"]')!
    await type(search, 'canvas')
    expect(menuControl(plugins, '插件 qoder-canvas')).not.toBeNull()
    expect(plugins.querySelector('button[aria-label="插件 qoder-qmind"]')).toBeNull()
    await type(search, 'qoder-fixture-missing')
    const empty = plugins.querySelector<HTMLButtonElement>('button[role="menuitem"]:disabled')
    expect(empty?.textContent).toContain('未找到匹配的插件')
    expect(empty?.disabled).toBe(true)
  })

  it('keeps the honest plugins note when the projection is unavailable', async () => {
    const container = await mountOverFetch(statePayload({
      inputSelections: { ...READ_SELECTIONS, state: 'unavailable', skills: [], plugins: [], pluginsNote: '未核验：挂载清单不可读。', code: 'input-selections-unavailable' },
    }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '插件'))
    const plugins = menu(container, '插件选择')
    expect(plugins.textContent).toContain('未核验：挂载清单不可读。')
    expect(plugins.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('input-selections-unavailable') // B3: the code rides data-reason
  })

  it('returns to the root on ArrowLeft and closes on Escape to the opener', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const opener = control(container, '技能')
    const root = await openInputsMenu(container)
    await click(menuControl(root, '插件'))
    await press(document.activeElement as HTMLElement, 'ArrowLeft')
    expect(container.querySelector('[role="menu"][aria-label="插件选择"]')).toBeNull()
    expect(document.activeElement).toBe(menuControl(inputsMenu(container), '插件'))
    await press(document.activeElement as HTMLElement, 'Escape')
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('carries a plugin reference into a composer chip and clears it on removal', async () => {
    const container = await mountOverFetch(statePayload({ inputSelections: READ_SELECTIONS }))
    const root = await openInputsMenu(container)
    await click(menuControl(root, '插件'))
    const plugins = menu(container, '插件选择')
    await click(menuControl(plugins, '携带插件引用 qoder-canvas'))
    expect(container.querySelector('[role="menu"]')).toBeNull()
    const chip = control(container, '移除插件 qoder-canvas')
    expect(chip).not.toBeNull()
    expect(container.textContent).toContain('qoder-canvas')
    await click(chip)
    expect(container.querySelector('button[aria-label="移除插件 qoder-canvas"]')).toBeNull()
  })
})

describe('QDR.O02.goal.mode.active and QDR.O02.plan.mode.active', () => {
  // 2026-11-12 Figma composer 重构：目标/计划不再有菜单入口，/goal 与 /plan 斜杠命令驱动同一
  // pickMode()（且额外产出收敛 markdown 与计划）。以下用例改经斜杠路径验证同一批 chip 语义。
  const slash = async (container: HTMLElement, command: string) => {
    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, command)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await press(input, 'Enter')
    return input
  }

  it('activates goal mode via /goal: the input focuses and the close control appears', async () => {
    const container = await mountOverFetch(statePayload())
    const input = await slash(container, '/goal')
    expect(control(container, '关闭目标模式')).not.toBeNull()
    expect(container.querySelector('button[aria-label="关闭计划模式"]')).toBeNull()
    expect(document.activeElement).toBe(input)
    // The observed exit is a local restore: no task was sent.
    const fetcher = vi.mocked(globalThis.fetch)
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/.sage/session/send'))).toBe(false)
    await click(control(container, '关闭目标模式'))
    expect(container.querySelector('button[aria-label="关闭目标模式"]')).toBeNull()
  })

  it('activates plan mode via /plan and the two modes are mutually exclusive', async () => {
    const container = await mountOverFetch(statePayload())
    await slash(container, '/goal')
    expect(control(container, '关闭目标模式')).not.toBeNull()
    await slash(container, '/plan')
    expect(control(container, '关闭计划模式')).not.toBeNull()
    expect(container.querySelector('button[aria-label="关闭目标模式"]')).toBeNull()
    await click(control(container, '关闭计划模式'))
    expect(container.querySelector('button[aria-label="关闭计划模式"]')).toBeNull()
  })

  it('exits plan mode without sending; the slash command itself is consumed', async () => {
    const container = await mountOverFetch(statePayload())
    const input = await slash(container, '/plan')
    await click(control(container, '关闭计划模式'))
    expect(container.querySelector('button[aria-label="关闭计划模式"]')).toBeNull()
    expect(input.value).toBe('')
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('/.sage/session/send'))).toBe(false)
  })

  it('consumes the sessionPlanMode projection on goal and plan chips with read vs unavailable negative control', async () => {
    const readContainer = await mountOverFetch(statePayload({
      sessionPlanMode: { state: 'read', reason: null, active: true, pending: false },
    }))
    await slash(readContainer, '/goal')
    const goalChip = readContainer.querySelector('span[aria-label="目标模式已开启"]')
    expect(goalChip?.getAttribute('data-plan-mode-state')).toBe('read')
    expect(goalChip?.textContent).toContain('已同步')

    await slash(readContainer, '/plan')
    const planChip = readContainer.querySelector('span[aria-label="计划模式已开启"]')
    expect(planChip?.getAttribute('data-plan-mode-state')).toBe('read')
    expect(planChip?.textContent).toContain('已同步')

    // Negative control: unavailable sessionPlanMode renders the named reason instead of 已同步
    const unavailableContainer = await mountOverFetch(statePayload({
      sessionPlanMode: { state: 'unavailable', reason: 'plan-mode-provider-unavailable', active: null, pending: false },
    }))
    await slash(unavailableContainer, '/goal')
    const unavailChip = unavailableContainer.querySelector('span[aria-label="目标模式已开启"]')
    expect(unavailChip?.getAttribute('data-plan-mode-state')).toBe('unavailable')
    expect(unavailChip?.textContent).toContain('plan-mode-provider-unavailable')
    expect(unavailChip?.textContent).not.toContain('已同步')
  })
})
