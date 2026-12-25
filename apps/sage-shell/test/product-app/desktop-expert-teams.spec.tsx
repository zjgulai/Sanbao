/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** B3 (ADR-0438): the expert team and network views.
 *
 *  The registry is `design_only`. These specs pin that the views read the registry's real grouping
 *  and never dress an organisational fact up as a runtime collaboration or a created expert. */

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

async function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const read = async (): Promise<DesktopRead> => classifyDesktopState({ ...desktopSessionPayload(), matter: null })
  await act(async () => {
    root.render(createElement(DesktopPage, { readState: read, readBootstrap: unavailableBootstrap, preferencesController: inertPreferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const button = (container: HTMLElement, label: string) => {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(found, `button ${label}`).not.toBeNull()
  return found!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const section = (container: HTMLElement, label: string) => container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)
const typeInto = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

const NOW = '2026-11-11T00:00:00.000Z'
const USR_EXPERT = {
  expertId: 'USR-12345678', name: '小满', role: '私域运营', duty: '负责社群与复购',
  style: '直接', skills: [], tools: [], knowledge: '', group: null,
  createdAt: NOW, updatedAt: NOW,
}
const USER_TEAM = {
  teamId: 'TEAM-ABCDEFGH', name: '新品攻坚组', memberRefs: ['AGT-001', 'USR-12345678'],
  createdAt: NOW, updatedAt: NOW,
}

/** Stateful directory stub: GET slices read live arrays; POST mutates them like the store would. */
function stubDirectory(teams: unknown[] = [USER_TEAM], experts: unknown[] = [USR_EXPERT]) {
  const teamRows = [...teams]
  const expertRows = [...experts]
  vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url === '/.sage/teams' && method === 'GET') {
      return Response.json({ state: 'read', capturedAt: NOW, teams: teamRows })
    }
    if (url === '/.sage/experts' && method === 'GET') {
      return Response.json({ state: 'read', capturedAt: NOW, experts: expertRows })
    }
    if (url === '/.sage/experts' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { action?: string }
      if (body.action === 'create') {
        expertRows.push({ ...USR_EXPERT, expertId: 'USR-NEW00001', name: '新专家' })
        return Response.json({ state: 'saved', entity: 'expert', id: 'USR-NEW00001', savedAt: NOW })
      }
      return Response.json({ state: 'rejected', code: 'expert-field-invalid', message: '字段无效' })
    }
    if (url === '/.sage/teams' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as { action?: string, name?: string, memberRefs?: string[], teamId?: string }
      if (body.action === 'create') {
        const team = { teamId: 'TEAM-NEW00001', name: body.name, memberRefs: body.memberRefs, createdAt: NOW, updatedAt: NOW }
        teamRows.push(team)
        return Response.json({ state: 'saved', entity: 'team', id: team.teamId, savedAt: NOW })
      }
      if (body.action === 'remove') {
        const index = teamRows.findIndex((team) => (team as { teamId: string }).teamId === body.teamId)
        if (index >= 0) teamRows.splice(index, 1)
        return Response.json({ state: 'saved', entity: 'team', id: body.teamId, savedAt: NOW })
      }
      return Response.json({ state: 'rejected', code: 'team-not-found', message: '团队不存在' })
    }
    return ack()
  })
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn(async () => ack())) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('expert teams (frame 30)', () => {
  it('groups members exactly as the registry declares them', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    const page = section(container, '专家团队')!
    expect(page.textContent).toContain(`${String(EXPERT_REGISTRY.counts.total)} 位`)
    for (const group of ['经营与组织', '产品与创新', '供应与履约', '渠道经营', '品牌与增长', '服务与体验', '财务与合规', '数据与AI运行']) {
      expect(page.textContent, group).toContain(group)
    }
  })

  it('names itself a design catalogue, not a staffing or permission fact', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    const text = section(container, '专家团队')?.textContent ?? ''
    expect(text).toContain('设计目录')
    expect(text).toContain('不代表权限')
  })

  it('expands a group to its real member count', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    await click(button(container, '展开 经营与组织'))
    const members = section(container, '专家团队')?.querySelector('[aria-label="经营与组织 成员"]')
    const expected = EXPERT_REGISTRY.experts.filter(expert => expert.group === '经营与组织').length
    expect(members?.querySelectorAll('li')).toHaveLength(expected)
  })
})

describe('user teams (device-local store)', () => {
  it('renders persisted teams and resolves member labels across builtin and custom experts', async () => {
    stubDirectory()
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    const page = section(container, '专家团队')!
    expect(page.textContent).toContain('新品攻坚组')
    expect(page.textContent).toContain('2 位成员')
    await click(button(container, '展开 新品攻坚组'))
    const members = page.querySelector('[aria-label="新品攻坚组 成员"]')
    expect(members?.textContent).toContain('衡远')
    expect(members?.textContent).toContain('小满')
    expect(members?.textContent).toContain('私域运营')
  })

  it('creates a team through POST /.sage/teams and lists it after reload', async () => {
    stubDirectory([], [USR_EXPERT])
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    const page = section(container, '专家团队')!
    await click(page.querySelector<HTMLButtonElement>('.team-create-head .text-button')!)
    typeInto(page.querySelector<HTMLInputElement>('.team-create-field input')!, '新品攻坚组')
    const customOption = Array.from(page.querySelectorAll<HTMLLabelElement>('.team-member-option'))
      .find((label) => label.textContent?.includes('小满'))
    expect(customOption).toBeDefined()
    await act(async () => { customOption!.querySelector('input')!.click() })
    const builtinOption = Array.from(page.querySelectorAll<HTMLLabelElement>('.team-member-option'))
      .find((label) => label.textContent?.includes('衡远'))
    await act(async () => { builtinOption!.querySelector('input')!.click() })
    const create = Array.from(page.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === '创建团队')!
    await click(create)

    const post = vi.mocked(globalThis.fetch).mock.calls.find(([input, init]) =>
      String(input) === '/.sage/teams' && (init as RequestInit | undefined)?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({
      action: 'create', name: '新品攻坚组', memberRefs: expect.arrayContaining(['AGT-001', 'USR-12345678']),
    })
    expect(page.textContent).toContain('团队已创建')
    expect(page.textContent).toContain('新品攻坚组')
  })

  it('deletes a persisted team through POST /.sage/teams', async () => {
    stubDirectory()
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    await click(button(container, '删除团队 新品攻坚组'))
    const post = vi.mocked(globalThis.fetch).mock.calls.find(([input, init]) =>
      String(input) === '/.sage/teams' && (init as RequestInit | undefined)?.method === 'POST')
    expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({ action: 'remove', teamId: 'TEAM-ABCDEFGH' })
    expect(section(container, '专家团队')?.textContent).not.toContain('新品攻坚组')
    expect(section(container, '专家团队')?.textContent).toContain('团队已删除')
  })
})

describe('expert network (frame 29)', () => {
  it('lists the real manager seats and every business group', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家协作网络'))
    const page = section(container, '专家协作网络')!
    const managers = EXPERT_REGISTRY.experts.filter(expert => expert.roleKind === 'MGT')
    expect(page.querySelectorAll('[aria-label="管理身份列表"] li')).toHaveLength(managers.length)
    expect(page.querySelectorAll('[aria-label="经营域列表"] li')).toHaveLength(8)
  })

  it('says the edges are registry grouping, not runtime collaboration', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家协作网络'))
    const text = section(container, '专家协作网络')?.textContent ?? ''
    expect(text).toContain('按店铺经营领域列出专家分工')
  })

  it('renders executed-handoff and executed-collaborates edges from /.sage/knowledge/graph (N3 / ADR-0493)', async () => {
    const e1 = EXPERT_REGISTRY.experts[0]!
    const e2 = EXPERT_REGISTRY.experts[1]!
    vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
      if (String(input) === '/.sage/knowledge/graph') {
        return Response.json({
          state: 'read',
          capturedAt: NOW,
          entities: [],
          edges: [],
          expertNodes: [
            { nodeId: `expert:${e1.id}`, family: 'expert', expertId: e1.id, alias: e1.alias, title: e1.title, origin: 'builtin' },
            { nodeId: `expert:${e2.id}`, family: 'expert', expertId: e2.id, alias: e2.alias, title: e2.title, origin: 'builtin' },
          ],
          collaborationEdges: [
            {
              fromId: `expert:${e1.id}`,
              toId: `expert:${e2.id}`,
              kind: 'executed-handoff',
              count: 2,
              lastSeenAt: NOW,
              sources: ['playbook-run'],
            },
          ],
        })
      }
      return ack()
    })
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家协作网络'))
    const collabList = section(container, '专家协作网络')?.querySelector('[aria-label="协作边记录列表"]')
    expect(collabList).not.toBeNull()
    expect(collabList?.textContent).toContain(`${e1.alias}（${e1.title}） → ${e2.alias}（${e2.title}）`)
    expect(collabList?.textContent).toContain('运行交接 · 累计 2 次 · 来源 playbook-run')
  })
})

describe('new expert wizard (frames 32-38)', () => {
  it('walks seven steps and refuses to claim it created anything', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '新建专家'))
    const page = section(container, '新建专家向导')!
    expect(page.textContent).toContain('第 1 / 7 步')

    const identity = section(container, '新建专家向导')!
    expect(identity.querySelector('input[aria-label="专家名称"]')?.getAttribute('aria-required')).toBe('true')
    expect(identity.querySelector('input[aria-label="岗位名称"]')?.getAttribute('aria-required')).toBe('true')
    await click(button(container, '下一步'))
    expect(section(container, '新建专家向导')?.querySelector('textarea[aria-label="职责描述"]')?.getAttribute('aria-required')).toBe('true')
    for (let step = 2; step < 7; step += 1) await click(button(container, '下一步'))
    expect(section(container, '新建专家向导')?.textContent).toContain('第 7 / 7 步')

    const submit = button(container, '创建专家')
    expect(submit.hasAttribute('disabled')).toBe(true)
    expect(submit.getAttribute('aria-describedby')).toBe('new-expert-required-note')
    const requiredNote = section(container, '新建专家向导')?.querySelector('#new-expert-required-note')
    expect(requiredNote?.textContent).toContain('专家名称、岗位名称、职责描述')
    expect(requiredNote?.textContent).toContain('「身份」与「职责」')
    // 文案收口后：页头 role=status 是唯一说明，同时写清「能做什么」与「为什么不能保存」。
    const note = section(container, '新建专家向导')?.querySelector('[role="status"]')?.textContent ?? ''
    expect(note).toContain('走完七步')
    expect(note).toContain('写入本地专家目录')
    expect(note).toContain('/.sage/experts')
    // 同一事实不再重复：底部那条旧说明已删除。
    expect(section(container, '新建专家向导')?.textContent).not.toContain('落盘路径不存在')
  })

  it('keeps the registry untouched — the counts the catalogue shows never move', async () => {
    const before = EXPERT_REGISTRY.counts.total
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '新建专家'))
    for (let step = 1; step < 7; step += 1) await click(button(container, '下一步'))
    await click(button(container, '返回专家目录'))
    expect(button(container, '专家')).not.toBeNull()
    expect(EXPERT_REGISTRY.counts.total).toBe(before)
  })

  it('submits the draft to /.sage/experts and shows the persisted id', async () => {
    stubDirectory()
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '新建专家'))
    const page = section(container, '新建专家向导')!
    typeInto(page.querySelector<HTMLInputElement>('input[aria-label="专家名称"]')!, '小满')
    typeInto(page.querySelector<HTMLInputElement>('input[aria-label="岗位名称"]')!, '私域运营')
    await click(button(container, '下一步'))
    typeInto(page.querySelector<HTMLTextAreaElement>('textarea[aria-label="职责描述"]')!, '负责社群与复购')
    for (let step = 2; step < 7; step += 1) await click(button(container, '下一步'))
    const submit = button(container, '创建专家')
    expect(submit.hasAttribute('disabled')).toBe(false)
    await click(submit)
    const post = vi.mocked(globalThis.fetch).mock.calls.find(([input, init]) =>
      String(input) === '/.sage/experts' && (init as RequestInit | undefined)?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse(String((post![1] as RequestInit).body))).toMatchObject({
      action: 'create', name: '小满', role: '私域运营', duty: '负责社群与复购',
    })
    expect(section(container, '新建专家向导')?.textContent).toContain('专家已保存到本地目录：USR-NEW00001')
    expect(section(container, '新建专家向导')?.textContent).toContain('不授予运行时权限')
  })

  it('pre-fills draft fields when copying from an existing built-in expert and returns from 专家团队 via 返回专家目录 (S5)', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    expect(section(container, '专家团队')).not.toBeNull()
    await click(button(container, '返回专家目录'))
    expect(section(container, '专家')).not.toBeNull()

    await click(button(container, '新建专家'))
    const page = section(container, '新建专家向导')!
    const copyRadio = Array.from(page.querySelectorAll('label')).find((el) => el.textContent?.includes('从现有专家复制'))?.querySelector('input')!
    await click(copyRadio)
    const firstBuiltin = EXPERT_REGISTRY.experts[0]!
    typeInto(page.querySelector<HTMLInputElement>('input[aria-label="复制来源专家"]')!, firstBuiltin.alias)
    expect(page.querySelector('[aria-label="专家草稿预览"]')?.textContent).toContain(`${firstBuiltin.alias}（副本）`)
    expect(page.querySelector('[aria-label="专家草稿预览"]')?.textContent).toContain(firstBuiltin.title)
  })

  it('GUI-04-A: team, network and new-expert pages use the shared PageHeader', async () => {
    const container = await mount()
    await click(button(container, '专家'))
    await click(button(container, '专家团队'))
    expect(section(container, '专家团队')?.querySelector('.sg-page-header')).not.toBeNull()
    await click(button(container, '专家'))
    await click(button(container, '专家协作网络'))
    expect(section(container, '专家协作网络')?.querySelector('.sg-page-header')).not.toBeNull()
    await click(button(container, '专家'))
    await click(button(container, '新建专家'))
    expect(section(container, '新建专家向导')?.querySelector('.sg-page-header')).not.toBeNull()
  })
})
