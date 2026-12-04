/** @vitest-environment jsdom */
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NewMatterPanel } from '../../src/product/app/desktop/matter/new-matter.js'

const CARD = {
  confirmationId: 'confirmation-1',
  preparedAt: '2026-10-18T00:00:00.000Z',
  target: { matterRef: 'matter-9', revisionRef: 'revision-1' },
  action: { type: 'matter.create', scope: 'matter' },
  resources: [],
  prerequisites: [{ name: 'execution-environment', state: 'met', note: 'environment-chosen' }],
  costEstimate: { state: 'unavailable', note: 'estimate-unavailable' },
  effect: 'not-yet-happened',
} as const

const cleanups: Array<() => void> = []
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals(); vi.useRealTimers() })

function renderPanel(onCreated = vi.fn()) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(NewMatterPanel, { onCreated, onCancel: vi.fn() })) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return { container, onCreated }
}

const field = (container: HTMLElement, label: string): HTMLTextAreaElement | HTMLInputElement => {
  const found = Array.from(container.querySelectorAll('label')).find(node => node.textContent?.includes(label))
  const input = found?.querySelector('textarea, input')
  expect(input, label).not.toBeNull()
  return input as HTMLTextAreaElement | HTMLInputElement
}
const write = (container: HTMLElement, label: string, text: string): void => {
  const input = field(container, label)
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, text)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}
const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(found, label).not.toBeNull()
  return found!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }

function chain(overrides: Partial<Record<string, unknown>> = {}) {
  const calls: Array<{ readonly url: string, readonly body: unknown }> = []
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
    const override = overrides[url]
    if (override !== undefined) return typeof override === 'function' ? (override as () => Response)() : Response.json(override)
    if (url === '/.sage/draft/create') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-1' }] })
    if (url === '/.sage/draft/update') return Response.json({ state: 'unlocked', drafts: [{ draftId: 'draft-1' }] })
    if (url === '/.sage/draft/prepare-confirm') return Response.json({ state: 'prepared', draftId: 'draft-1', card: CARD })
    if (url === '/.sage/draft/convert') return Response.json({ state: 'converted', draftId: 'draft-1', matterRef: 'matter-9' })
    return Response.json({ code: 'unexpected-request' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetcher)
  return { calls }
}

const NEXT = '下一步事项步骤'
const clickNext = async (container: HTMLElement): Promise<void> => { await click(control(container, NEXT)) }
/** W3: the form is a four-step wizard — 目标 → 证据 → 判据 → 责任角色. Evidence is optional,
 *  so the walk clicks 下一步 straight through it. */
const fillRequired = async (container: HTMLElement): Promise<void> => {
  write(container, '目标', '把季度复盘整理成结论')
  await clickNext(container)
  await clickNext(container)
  write(container, '交付物', '一页结论卡')
  await clickNext(container)
  write(container, '责任', '张三')
}

describe('the first-matter creation panel (P1-T2)', () => {
  it('walks the wizard one required answer at a time and keeps 每步主按钮 naming its blocker', async () => {
    const { container } = renderPanel()
    const steps = container.querySelector('[aria-label="创建步骤"]')
    expect(steps?.textContent).toContain('目标')
    expect(steps?.textContent).toContain('证据')
    expect(steps?.textContent).toContain('判据')
    expect(steps?.textContent).toContain('责任角色')

    // Step 0 目标: 下一步 stays disabled until the goal is non-empty.
    const next = control(container, NEXT)
    expect(next.disabled).toBe(true)
    expect(next.title).toBe('填写目标后可继续。')
    expect(container.querySelector('[role="note"]')?.textContent).toContain('填写目标')
    write(container, '目标', '把季度复盘整理成结论')
    expect(next.disabled).toBe(false)
    await click(next)

    // Step 1 证据: optional — 下一步 is never blocked and no 证据 field is required.
    expect(container.querySelector('label')?.textContent).toContain('已有材料与背景')
    await clickNext(container)

    // Step 2 判据: gated on 交付物.
    const nextAgain = control(container, NEXT)
    expect(nextAgain.disabled).toBe(true)
    expect(nextAgain.title).toBe('填写交付物后可继续。')
    write(container, '交付物', '一页结论卡')
    await clickNext(container)

    // Step 3 责任角色: the submit appears and names what is still missing.
    const submit = control(container, '生成确认卡')
    expect(submit.disabled).toBe(true)
    expect(submit.title).toBe('填写责任角色后可生成确认卡。')
    write(container, '责任', '   ')
    expect(submit.disabled).toBe(true)
    write(container, '责任', '张三')
    expect(submit.disabled).toBe(false)
    expect(submit.title).toBe('')
    expect(container.querySelector('[role="note"]')).toBeNull()
  })

  it('sends the 证据 step as the draft clarification and keeps it out of the wire when empty', async () => {
    const { calls } = chain()
    const { container } = renderPanel()
    write(container, '目标', '把季度复盘整理成结论')
    await clickNext(container)
    write(container, '已有材料', '上季度复盘底稿与渠道数据')
    await clickNext(container)
    write(container, '交付物', '一页结论卡')
    await clickNext(container)
    write(container, '责任', '张三')
    await click(control(container, '生成确认卡'))
    const update = calls.find(call => call.url === '/.sage/draft/update')
    expect(update?.body).toEqual({
      draftId: 'draft-1',
      fields: { goal: '把季度复盘整理成结论', deliverable: '一页结论卡', responsibility: '张三' },
      clarification: '上季度复盘底稿与渠道数据',
    })
  })

  it('keeps typed answers when stepping backwards', async () => {
    const { container } = renderPanel()
    write(container, '目标', '目标甲')
    await clickNext(container)
    await clickNext(container)
    write(container, '交付物', '交付物乙')
    await click(control(container, '上一步事项步骤'))
    expect(field(container, '已有材料与背景').value).toBe('')
    await click(control(container, '上一步事项步骤'))
    expect(field(container, '目标').value).toBe('目标甲')
  })

  it('walks create → update → prepare-confirm in order and converts only after the card is confirmed', async () => {
    const { calls } = chain()
    const { container, onCreated } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    expect(calls.map(call => call.url)).toEqual([
      '/.sage/draft/create', '/.sage/draft/update', '/.sage/draft/prepare-confirm',
    ])
    expect(calls[0]?.body).toEqual({ rawInput: '把季度复盘整理成结论' })
    expect(calls[1]?.body).toEqual({
      draftId: 'draft-1',
      fields: { goal: '把季度复盘整理成结论', deliverable: '一页结论卡', responsibility: '张三' },
    })
    // The confirmation card is shown before any convert request exists.
    expect(container.querySelector('[aria-label="创建确认卡"]')?.textContent).toContain('matter-9')
    expect(calls.some(call => call.url === '/.sage/draft/convert')).toBe(false)
    await click(control(container, '确认创建事项'))
    expect(calls.map(call => call.url)).toEqual([
      '/.sage/draft/create', '/.sage/draft/update', '/.sage/draft/prepare-confirm', '/.sage/draft/convert',
    ])
    expect(calls[3]?.body).toEqual({ draftId: 'draft-1', confirmationId: 'confirmation-1' })
    expect(onCreated).toHaveBeenCalledWith('matter-9')
    expect(container.textContent).toContain('事项已创建：matter-9')
  })

  it('names the failed step and preserves every typed field', async () => {
    chain({ '/.sage/draft/update': { state: 'unavailable', drafts: [], code: 'protected-effect-unavailable' } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    // B4: the note carries the next step; the code and stage are recorded for diagnostics.
    expect(container.textContent).not.toContain('protected-effect-unavailable')
    expect(recentRefusals().some((item) => item.what === '新建事项未完成' && item.code.startsWith('protected-effect-unavailable'))).toBe(true)
    expect(container.textContent).toContain('可稍后重试')
    // W3: the wizard shows one answer per step; step back to read each preserved value.
    expect(field(container, '责任').value).toBe('张三')
    await click(control(container, '上一步事项步骤'))
    expect(field(container, '交付物').value).toBe('一页结论卡')
    await click(control(container, '上一步事项步骤'))
    expect(field(container, '已有材料与背景').value).toBe('')
    await click(control(container, '上一步事项步骤'))
    expect(field(container, '目标').value).toBe('把季度复盘整理成结论')
  })

  it('reports a locked device instead of inventing a draft id', async () => {
    chain({ '/.sage/draft/create': { state: 'locked', drafts: [] } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    expect(container.textContent).not.toContain('locked')
    expect(recentRefusals().some((item) => item.what === '新建事项未完成' && item.code === 'locked')).toBe(true)
    expect(container.textContent).toContain('请先在账号菜单登录')
    expect(container.querySelector('[aria-label="创建确认卡"]')).toBeNull()
  })

  it.each([
    ['matter-store-non-canonical-root', '修复数据根路径'],
    ['matter-store-unsafe-mode', '修复数据根权限'],
    ['matter-store-wrong-owner', '修复数据根属主'],
  ])('shows a repair instruction without retry for %s', async (code, guidance) => {
    chain({ '/.sage/draft/convert': { state: 'denied', draftId: 'draft-1', code, stage: 'create', retryable: false } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    await click(control(container, '确认创建事项'))

    const note = container.querySelector('[role="status"]')?.textContent ?? ''
    expect(note).toContain(guidance)
    expect(note).not.toContain('稍后重试')
    expect(note).not.toContain('可重试')
  })

  it('does not suggest retry for an unrecognised nonretryable refusal', async () => {
    chain({ '/.sage/draft/convert': { state: 'denied', draftId: 'draft-1', code: 'future-store-code', stage: 'create', retryable: false } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    await click(control(container, '确认创建事项'))

    expect(container.querySelector('[role="status"]')?.textContent).not.toContain('稍后重试')
  })

  it.each([
    ['matter-store-capability-unavailable', '检查或更新应用运行环境', false],
    ['matter-store-invalid-config', '修复配置', false],
    ['matter-store-io-unavailable', '读写暂不可用', false],
    ['matter-store-schema-mismatch', '检查数据或更新应用', false],
    ['matter-store-storage-busy', '稍后重试', true],
  ] as const)('gives the next action for %s on the real creation panel', async (code, guidance, retryText) => {
    chain({ '/.sage/draft/convert': { state: 'denied', draftId: 'draft-1', code, stage: 'create', retryable: retryText } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    await click(control(container, '确认创建事项'))

    const note = container.querySelector('[role="status"]')?.textContent ?? ''
    expect(note).toContain(guidance)
    if (!retryText) expect(note).not.toContain('稍后重试')
  })

  it('treats an unknown convert as verify-only — no retry, only reconciliation', async () => {
    chain({ '/.sage/draft/convert': { state: 'unknown', draftId: 'draft-1', correlation: 'corr-1' } })
    const { container } = renderPanel()
    await fillRequired(container)
    await click(control(container, '生成确认卡'))
    await click(control(container, '确认创建事项'))
    expect(container.textContent).toContain('结果未知')
    expect(control(container, '核对创建结果')).toBeDefined()
    expect(container.querySelector('[aria-label="确认创建事项"]')).toBeNull()
  })
})
