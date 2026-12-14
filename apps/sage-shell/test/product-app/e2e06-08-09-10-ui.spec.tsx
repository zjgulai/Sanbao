/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExpertTeamsPage } from '../../src/product/app/desktop/experts/expert-teams-page.js'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'
import { buildTeamPlaybookDraft } from '../../src/product/app/desktop/experts/playbook-actions.js'
import { ExtensionsPage } from '../../src/product/app/desktop/page.js'
import { DESKTOP_COPY } from '../../src/product/app/desktop/ui/copy-catalog.js'
import { readSessionWindowBag } from '../../src/product/app/desktop/settings/settings-view.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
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

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click()
  })
}

const CUSTOM_EXPERT = {
  expertId: 'USR-12345678',
  name: '欧规通',
  role: '欧盟合规专家',
  duty: '核查欧盟 GPSR 合规条款与标签规范',
  style: '严谨直接',
  skills: ['p2s-agent-error-budget'],
  tools: ['web_search', 'read_file'],
  knowledge: 'EU GPSR 2026 目录规范',
  group: '合规与风控',
  createdAt: '2026-12-02T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
}

const CUSTOM_TEAM = {
  teamId: 'TEAM-12345678',
  name: '新品攻坚组',
  memberRefs: ['AGT-001', 'USR-12345678'],
  createdAt: '2026-12-02T09:05:00.000Z',
  updatedAt: '2026-12-02T09:05:00.000Z',
}

describe('E2E-09 UI: ExpertTeamsPage and OrchestrationPage USR-*/TEAM-* closure', () => {
  it('routes team chat launch, member profile open, and playbook conversion into OrchestrationPage with USR-* options', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/experts') return Response.json({ state: 'read', experts: [CUSTOM_EXPERT] })
      if (url === '/.sage/teams') return Response.json({ state: 'read', teams: [CUSTOM_TEAM] })
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const onStartTeamChat = vi.fn()
    const onOpenExpert = vi.fn()
    let convertedDraft: ReturnType<typeof buildTeamPlaybookDraft> | null = null
    const teamsRoot = await mount(createElement(ExpertTeamsPage, {
      onStartTeamChat,
      onOpenExpert,
      onConvertTeamToPlaybook: (team, members) => {
        convertedDraft = buildTeamPlaybookDraft(team, members)
      },
    }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    // Expand team to inspect member profile trigger for USR-12345678
    await click(teamsRoot.querySelector('button[aria-label="展开 新品攻坚组"]') as HTMLElement)
    const openCustomProfile = teamsRoot.querySelector('button[aria-label="查看 欧规通 资料"]') as HTMLButtonElement
    expect(openCustomProfile).not.toBeNull()
    await click(openCustomProfile)
    expect(onOpenExpert).toHaveBeenCalledWith(expect.objectContaining({ id: 'USR-12345678', alias: '欧规通' }))

    // Start team chat
    await click(teamsRoot.querySelector('button[aria-label="与团队 新品攻坚组 对话"]') as HTMLElement)
    expect(onStartTeamChat).toHaveBeenCalledWith(expect.objectContaining({ teamId: 'TEAM-12345678', name: '新品攻坚组' }))

    // Convert team into OrchestrationPage draft
    await click(teamsRoot.querySelector('button[aria-label="将团队 新品攻坚组 转为协作流程"]') as HTMLElement)
    expect(convertedDraft).not.toBeNull()
    expect(convertedDraft!.name).toBe('新品攻坚组 协同流程')
    expect(convertedDraft!.steps).toHaveLength(2)

    const onConsumedDraft = vi.fn()
    const onSaved = vi.fn(async () => null)
    const orchRoot = await mount(createElement(OrchestrationPage, {
      initialDraft: convertedDraft,
      onConsumedDraft,
      onSaved,
    }))
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onConsumedDraft).toHaveBeenCalledTimes(1)
    const step2Select = orchRoot.querySelector<HTMLSelectElement>('select[aria-label="步骤 2 负责专家"]')!
    expect(step2Select).not.toBeNull()
    expect([...step2Select.options].some((opt) => opt.value === 'USR-12345678')).toBe(true)
    expect(step2Select.value).toBe('USR-12345678')

    await click(orchRoot.querySelector(`button[aria-label="${DESKTOP_COPY.experts.workflowSaveTitle}"]`) as HTMLElement)
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
      name: '新品攻坚组 协同流程',
      steps: [
        expect.objectContaining({ expertRef: 'AGT-001' }),
        expect.objectContaining({ expertRef: 'USR-12345678' }),
      ],
    }))
  })
})

describe('E2E-10 UI: plugin market redirect & live connector market MCP install', () => {
  it('redirects plugin add menu to unified market with zero window.name write and saves GitHub connector via /.sage/extensions/mcp', async () => {
    const mcpPosts: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/extensions/mcp' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        mcpPosts.push(body)
        return Response.json({
          state: 'saved',
          server: {
            serverName: 'github',
            transport: 'streamable-http',
            url: 'https://api.githubcopilot.com/mcp/',
          },
        })
      }
      if (url === '/.sage/extensions/mcp') {
        return Response.json({ state: 'read', servers: [] })
      }
      return Response.json({ state: 'unavailable', code: 'not-found' }, { status: 404 })
    }))

    const root = await mount(createElement(ExtensionsPage, { onUseSkill: () => undefined }))
    await click(root.querySelector('button[aria-label="添加扩展包"]') as HTMLElement)
    await click(root.querySelector('[role="menuitem"][aria-label="扩展包添加 从扩展市场安装"]') as HTMLElement)

    expect(root.querySelector('section[aria-label="登记本机插件"]')).toBeNull()
    const market = root.querySelector('section[aria-label="扩展市场"]') as HTMLElement
    expect(market).not.toBeNull()
    expect(market.querySelector('[role="tab"][aria-label="扩展包"]')?.getAttribute('aria-selected')).toBe('true')
    const bag = readSessionWindowBag() as { sageLocalExtensions?: { 扩展包?: unknown[] } }
    expect(bag.sageLocalExtensions?.扩展包 ?? []).toHaveLength(0)

    await click(market.querySelector('[role="tab"][aria-label="连接器"]') as HTMLElement)
    expect(market.textContent).not.toContain('扩展市场即将开放')
    expect(market.textContent).not.toContain('企业网盘同步')
    const categories = [...market.querySelectorAll('[aria-label="市场类别"] button')].map((b) => b.textContent)
    expect(categories).toEqual(['全部', '精选', '电商平台', '广告与营销', '数据与搜索', '社媒与即时通讯', '文档与协同', 'ERP 与物流'])

    await click(market.querySelector('button[aria-label="查看 GitHub 详情"]') as HTMLElement)
    await click(market.querySelector('button[aria-label="获取 GitHub"]') as HTMLElement)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mcpPosts).toEqual([
      {
        action: 'save',
        serverName: 'github',
        transport: 'streamable-http',
        url: 'https://api.githubcopilot.com/mcp/',
      },
    ])
  })
})
