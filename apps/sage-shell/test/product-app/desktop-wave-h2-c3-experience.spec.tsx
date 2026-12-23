/** @vitest-environment jsdom */
/**
 * Wave H2-Desktop slice C3 (ADR-0709): RT-028 + SANBAO-46 UI coverage.
 * - RT-028: inbox triage hydration/persistence via the existing /.sage/settings uiSession family.
 * - SANBAO-46: /.sage/attention approval aggregation, profile-pinned experts, single-player
 *   collapsed org/company knowledge layers, and tools/models jump buttons to 扩展.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopMatterList, DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(element: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => { root.unmount() }); host.remove() })
  return host
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((item) =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

const inboxList: DesktopMatterList = {
  state: 'read',
  code: null,
  counts: { action: 3, inProgress: 0, acceptance: 0 },
  items: [
    {
      itemId: 'i-1', matterRef: 'matter:1', title: '第一项收件', partition: 'action',
      triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-23T01:00:00Z',
    },
    {
      itemId: 'i-2', matterRef: 'matter:2', title: '第二项收件', partition: 'action',
      triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-23T02:00:00Z',
    },
    {
      itemId: 'i-3', matterRef: 'matter:3', title: '第三项收件', partition: 'action',
      triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-23T03:00:00Z',
    },
  ],
}

describe('RT-028 inbox triage persistence at the UI boundary', () => {
  it('hydrates triage from /.sage/settings and persists ignore/handle/restore through POST uiSession', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body: unknown = init?.body === undefined || init?.body === null ? null : JSON.parse(String(init.body))
      calls.push({ url, method, body })
      if (url === '/.sage/settings' && method === 'GET') {
        return Response.json({
          state: 'read',
          savedAt: '2026-12-23T00:00:00.000Z',
          families: { uiSession: { inboxTriage: { ignoredIds: ['i-1'], handledIds: ['i-2'] } } },
        })
      }
      if (url === '/.sage/settings' && method === 'POST') {
        return Response.json({ state: 'saved', family: 'uiSession', savedAt: '2026-12-23T00:00:01.000Z' })
      }
      return Response.json({ state: 'unavailable' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const host = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件说明', list: inboxList, navigate: vi.fn(),
    }))
    await flush()

    // i-1 ignored, i-2 handled -> only i-3 remains; the ignored note carries the real count.
    expect(host.querySelectorAll('.partition-list > li')).toHaveLength(1)
    expect(host.textContent).toContain('第三项收件')
    expect(host.textContent).toContain('已忽略 1 项收件事项')
    expect(calls.some((call) => call.url === '/.sage/settings' && call.method === 'GET')).toBe(true)

    // Ignore the remaining row via '#': the POST carries the full triage snapshot for this owner.
    const row = host.querySelector<HTMLLIElement>('.partition-list > li')!
    await act(async () => {
      row.dispatchEvent(new KeyboardEvent('keydown', { key: '#', bubbles: true }))
    })
    await flush()
    expect(host.textContent).toContain('今日待拍板已清零')
    const posts = () => calls.filter((call) => call.url === '/.sage/settings' && call.method === 'POST')
    expect(posts().at(-1)?.body).toEqual({
      family: 'uiSession',
      patch: { inboxTriage: { ignoredIds: ['i-1', 'i-3'], handledIds: ['i-2'] } },
    })

    // Restore ignored items: persisted patch clears ignoredIds while preserving handledIds.
    act(() => { button(host, '恢复已忽略项').click() })
    await flush()
    expect(posts().at(-1)?.body).toEqual({
      family: 'uiSession',
      patch: { inboxTriage: { ignoredIds: [], handledIds: ['i-2'] } },
    })
    expect(host.querySelectorAll('.partition-list > li')).toHaveLength(2)
  })

  it('falls back to in-memory triage when settings hydration fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const host = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件说明', list: inboxList, navigate: vi.fn(),
    }))
    await flush()
    expect(host.querySelectorAll('.partition-list > li')).toHaveLength(3)
    const row = host.querySelector<HTMLLIElement>('.partition-list > li')!
    await act(async () => {
      row.dispatchEvent(new KeyboardEvent('keydown', { key: '#', bubbles: true }))
    })
    await flush()
    expect(host.querySelectorAll('.partition-list > li')).toHaveLength(2)
    expect(host.textContent).toContain('已忽略 1 项收件事项')
  })
})

describe('SANBAO-46 inbox attention aggregation', () => {
  it('renders cross-matter pending approvals from /.sage/attention with count and matter open', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/attention') {
        return Response.json({
          state: 'read',
          total: 2,
          counts: { approval: 2, clarification: 1, failed: 0 },
          updatedAt: '2026-12-23T00:00:00.000Z',
          items: [
            { kind: 'approval', matterRef: 'm-approve-1', matterTitle: '德国站调价确认', requestId: 'req-1', label: '调整售价', updatedAt: '2026-12-23T00:00:00Z' },
            { kind: 'approval', matterRef: 'm-approve-2', matterTitle: '美国站补货审批', requestId: 'req-2', label: '补货下单', updatedAt: '2026-12-23T00:00:00Z' },
            { kind: 'clarification', matterRef: 'm-wait', matterTitle: '等待回答的事项', requestId: 'req-3', label: '需确认口径', updatedAt: '2026-12-23T00:00:00Z' },
          ],
        })
      }
      if (url === '/.sage/settings') return Response.json({ state: 'read', savedAt: null, families: {} })
      return Response.json({ state: 'unavailable' })
    }))
    const onOpenMatter = vi.fn()
    const host = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件说明', list: inboxList, navigate: vi.fn(), onOpenMatter,
    }))
    await flush()
    const section = host.querySelector<HTMLElement>('section[aria-label="跨事项待审批"]')!
    expect(section).not.toBeNull()
    expect(section.querySelector('[data-attention-approval-count]')?.textContent).toBe('2')
    expect(section.textContent).toContain('德国站调价确认')
    expect(section.textContent).toContain('美国站补货审批')
    expect(section.textContent).not.toContain('等待回答的事项')
    act(() => { button(section, '查看待审批 德国站调价确认').click() })
    expect(onOpenMatter).toHaveBeenCalledWith('m-approve-1')
  })

  it('hides the aggregated approval section when no approval is pending', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/.sage/attention') {
        return Response.json({ state: 'read', total: 0, counts: { approval: 0, clarification: 0, failed: 0 }, items: [], updatedAt: '' })
      }
      return Response.json({ state: 'read', savedAt: null, families: {} })
    }))
    const host = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件说明', list: inboxList, navigate: vi.fn(),
    }))
    await flush()
    expect(host.querySelector('[aria-label="跨事项待审批"]')).toBeNull()
  })
})

describe('SANBAO-46 experts profile recommendations', () => {
  const registryIds = new Set(EXPERT_REGISTRY.experts.map((expert) => expert.id))

  it('pins real recommended experts from an explicit business profile and keeps all 53 directory cards', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable' })))
    const base = await mount(createElement(ExpertsPage, {}))
    await flush()
    expect(base.querySelector('.experts-recommended')).toBeNull()
    expect(base.querySelectorAll('.expert-card')).toHaveLength(53)

    const profiled = await mount(createElement(ExpertsPage, {
      businessProfile: { markets: ['美国'], channels: ['Amazon'], categories: ['家用小家电'] },
    }))
    await flush()
    const section = profiled.querySelector<HTMLElement>('.experts-recommended')!
    expect(section).not.toBeNull()
    expect(profiled.querySelector('.experts-group')?.getAttribute('aria-label')).toBe('推荐专家')
    const recIds = [...section.querySelectorAll<HTMLElement>('.expert-card')].map((card) => card.dataset.expertId)
    expect(recIds.length).toBeGreaterThan(0)
    expect(recIds.length).toBeLessThanOrEqual(6)
    expect(new Set(recIds).size).toBe(recIds.length)
    expect(recIds).toContain('AGT-022')
    expect(recIds.every((id) => id !== undefined && registryIds.has(id))).toBe(true)
    // The complete directory stays intact outside the pinned section.
    const directoryCards = [...profiled.querySelectorAll('.expert-card')]
      .filter((card) => card.closest('.experts-recommended') === null)
    expect(directoryCards).toHaveLength(53)
  })

  it('reads onboarding profile from /.sage/settings and falls back safely when empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/settings') {
        return Response.json({
          state: 'read',
          savedAt: '2026-12-23T00:00:00.000Z',
          families: {
            onboarding: { completed: true, step: 3, markets: ['德国'], channels: ['独立站'], categories: ['户外运动'] },
          },
        })
      }
      if (url === '/.sage/experts') return Response.json({ state: 'read', capturedAt: '2026-12-23T00:00:00.000Z', experts: [] })
      return Response.json({ state: 'unavailable' })
    }))
    const host = await mount(createElement(ExpertsPage, {}))
    await flush()
    const section = host.querySelector<HTMLElement>('.experts-recommended')!
    expect(section).not.toBeNull()
    const recIds = [...section.querySelectorAll<HTMLElement>('.expert-card')].map((card) => card.dataset.expertId)
    expect(recIds).toContain('AGT-023')
    expect(recIds).toContain('AGT-024')
  })

  it('does not fabricate recommendations for an empty profile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable' })))
    const host = await mount(createElement(ExpertsPage, {
      businessProfile: { markets: [], channels: [], categories: [] },
    }))
    await flush()
    expect(host.querySelector('.experts-recommended')).toBeNull()
    expect(host.querySelectorAll('.expert-card')).toHaveLength(53)
  })
})

describe('SANBAO-46 knowledge single-player collapse', () => {
  const readout: DesktopReadoutKnowledge = {
    state: 'read',
    bases: [
      { baseId: 'kb-personal', name: '我的资料', kind: 'local', scope: 'user', ownershipScope: 'personal', workspaceRefs: [], documentCount: 1, updatedAt: '2026-12-23T00:00:00Z', path: '/kb/personal' },
      { baseId: 'kb-org', name: '团队 SOP', kind: 'local', scope: 'workspace', ownershipScope: 'org', workspaceRefs: ['ws-1'], documentCount: 1, updatedAt: '2026-12-23T00:00:00Z', path: '/kb/org' },
      { baseId: 'kb-company', name: '公司基线', kind: 'local', scope: 'workspace', ownershipScope: 'company', workspaceRefs: ['ws-1'], documentCount: 1, updatedAt: '2026-12-23T00:00:00Z', path: '/kb/company' },
    ],
    repoWiki: { projects: [] },
  }

  it('keeps personal visible, collapses org/company by default, and lets each be expanded', async () => {
    const host = await mount(createElement(KnowledgePage, { readoutKnowledge: readout }))
    const layers = [...host.querySelectorAll<HTMLElement>('[data-ownership-layer]')]
    expect(layers).toHaveLength(6)
    const layer = (name: string) => host.querySelector<HTMLElement>(`[data-ownership-layer="${name}"]`)!
    expect(layer('personal').getAttribute('data-collapsed')).toBe('false')
    expect(layer('personal').querySelector('[data-knowledge-base-id="kb-personal"]')).not.toBeNull()
    expect(layer('personal').querySelector('[hidden]')).toBeNull()
    expect(layer('org').getAttribute('data-collapsed')).toBe('true')
    expect(layer('company').getAttribute('data-collapsed')).toBe('true')
    // Collapsed layers keep their real cards in the DOM, hidden until expanded.
    expect(layer('org').querySelector<HTMLElement>('[data-layer-body="org"]')?.hidden).toBe(true)
    expect(layer('org').querySelector('[data-knowledge-base-id="kb-org"]')).not.toBeNull()
    expect(layer('company').querySelector<HTMLElement>('[data-layer-body="company"]')?.hidden).toBe(true)

    act(() => { layer('org').querySelector<HTMLButtonElement>('button[aria-label="展开组织知识库"]')!.click() })
    expect(layer('org').getAttribute('data-collapsed')).toBe('false')
    expect(layer('org').querySelector<HTMLElement>('[data-layer-body="org"]')?.hidden).toBe(false)
    act(() => { layer('org').querySelector<HTMLButtonElement>('button[aria-label="折叠组织知识库"]')!.click() })
    expect(layer('org').querySelector<HTMLElement>('[data-layer-body="org"]')?.hidden).toBe(true)

    act(() => { layer('company').querySelector<HTMLButtonElement>('button[aria-label="展开公司知识库"]')!.click() })
    expect(layer('company').getAttribute('data-collapsed')).toBe('false')
    expect(layer('company').querySelector<HTMLElement>('[data-layer-body="company"]')?.hidden).toBe(false)

    // Explicitly filtering to the org layer expands it for review.
    act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="筛选归属层级 组织"]')!.click() })
    expect(host.querySelectorAll('[data-ownership-layer]')).toHaveLength(1)
    expect(layer('org').getAttribute('data-collapsed')).toBe('false')
    expect(layer('org').querySelector('[data-knowledge-base-id="kb-org"]')).not.toBeNull()
  })

  it('keeps every layer expanded when the caller is not in single-player mode', async () => {
    const host = await mount(createElement(KnowledgePage, { readoutKnowledge: readout, singlePlayer: false }))
    const org = host.querySelector<HTMLElement>('[data-ownership-layer="org"]')!
    const company = host.querySelector<HTMLElement>('[data-ownership-layer="company"]')!
    expect(org.getAttribute('data-collapsed')).toBe('false')
    expect(company.getAttribute('data-collapsed')).toBe('false')
    expect(org.querySelector('[data-knowledge-base-id="kb-org"]')?.closest('[hidden]')).toBeNull()
    expect(company.querySelector('[data-knowledge-base-id="kb-company"]')?.closest('[hidden]')).toBeNull()
    expect(org.querySelector('button[aria-label="展开组织知识库"]')).toBeNull()
  })
})

describe('SANBAO-46 settings tools/models jump to 扩展', () => {
  it('forwards onNavigatePage from DesktopSettingsView into both panes without a new route', async () => {
    const onNavigatePage = vi.fn()
    const host = await mount(createElement(DesktopSettingsView, {
      onNavigatePage,
      toolsCatalog: { state: 'read', grantsState: 'read', entries: [] },
    }))
    act(() => { button(host, '设置项 工具目录').click() })
    const toolsPane = host.querySelector<HTMLElement>('[aria-label="工具目录"]')!
    expect(toolsPane).not.toBeNull()
    act(() => { button(toolsPane, '前往扩展').click() })
    expect(onNavigatePage).toHaveBeenLastCalledWith('扩展')

    act(() => { button(host, '设置项 模型').click() })
    await flush()
    const modelsPane = host.querySelector<HTMLElement>('[aria-label="模型"]')!
    expect(modelsPane).not.toBeNull()
    act(() => { button(modelsPane, '前往扩展').click() })
    expect(onNavigatePage).toHaveBeenLastCalledWith('扩展')
    expect(onNavigatePage).toHaveBeenCalledTimes(2)
  })

  it('lets the tools pane render the jump in unavailable/empty states only when a callback exists', async () => {
    const without = await mount(createElement(ToolsCatalogPane, { toolsCatalog: { state: 'read', grantsState: 'read', entries: [] } }))
    expect(without.querySelector('button[aria-label="前往扩展"]')).toBeNull()
    const onNavigatePage = vi.fn()
    const unavailable = await mount(createElement(ToolsCatalogPane, {
      toolsCatalog: { state: 'unavailable', code: 'bridge-provider-unavailable' },
      onNavigatePage,
    }))
    expect(unavailable.querySelector('[role="status"]')).not.toBeNull()
    act(() => { button(unavailable, '前往扩展').click() })
    expect(onNavigatePage).toHaveBeenCalledWith('扩展')
  })
})
