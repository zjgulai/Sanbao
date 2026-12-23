/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  delete document.documentElement.dataset.sageStyle
  vi.restoreAllMocks()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

function mount(props: Parameters<typeof ExpertsPage>[0] = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(ExpertsPage, props)) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

async function mountFlushed(props: Parameters<typeof ExpertsPage>[0] = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(createElement(ExpertsPage, props)) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

function click(element: HTMLElement): void {
  act(() => { element.click() })
}

function typeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

describe('EP-1 compact expert catalogue', () => {
  it('renders all 53 experts with 32px same-origin avatars and Stitch 2.7 baseline directory chrome', () => {
    const container = mount()
    expect(container.querySelector('[aria-label="专家"]')).not.toBeNull()
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
    expect(container.querySelectorAll('.expert-card[data-role-kind="MGT"]')).toHaveLength(3)
    expect(container.querySelectorAll('.expert-card[data-role-kind="AGT"]')).toHaveLength(50)
    expect(container.textContent).toContain('内置专家 53')
    expect(container.textContent).toContain('统一承接 53 位跨境主题专家与自建/团队专家，按职责找到合适的同事交办')
    expect(container.textContent).toContain('天時')
    expect(container.textContent).toContain('管理身份 · 首席执行官 CEO')
    expect(container.textContent).toContain('衡远')
    expect(container.textContent).toContain('岗位专家 · 经营目标与资源统筹')
    for (const img of container.querySelectorAll<HTMLImageElement>('.expert-avatar')) {
      expect(img.getAttribute('src')).toMatch(/^\/assets\/experts\/themed\/collage\/(mgt|agt)-\d{3}\.webp$/)
      expect(img.getAttribute('alt')).toBe('')
      expect(img.getAttribute('width')).toBe('32')
      expect(img.getAttribute('height')).toBe('32')
    }
    expect(container.querySelectorAll('.expert-card .expert-runtime-tag')).toHaveLength(53)
    expect(container.querySelector('.expert-card .expert-personality')).toBeNull()
    expect(container.querySelector('.expert-card .sg-tag:not(.expert-runtime-tag)')).toBeNull()
    expect(container.querySelector('.experts-grid.sg-employee-grid')).toBeNull()
    const firstCard = container.querySelector('.expert-card[data-expert-id="MGT-001"]')
    expect([...firstCard!.querySelectorAll('.sg-trait')].map(node => node.textContent)).toEqual(['目标拆解', '资源取舍', '决策方案'])
    const assistant = container.querySelector('section.sg-assistant-card[aria-label="Sage 助手"]')
    expect(assistant).not.toBeNull()
    expect(assistant?.textContent).toContain('兜底主责')
  })

  it('resolves a legacy expert deep link by stable entity id and consumes it once (A19)', async () => {
    const consumed = vi.fn()
    const container = await mountFlushed({ initialExpertId: 'AGT-022', onConsumedInitialExpert: consumed })
    expect(container.querySelector('.sg-profile-hero')).not.toBeNull()
    expect(container.textContent).toContain('觅位')
    expect(container.textContent).toContain('Amazon商品与搜索运营')
    expect(consumed).toHaveBeenCalledTimes(1)
  })

  it('switches all 53 expert avatars reactively when document data-sage-style changes across the 5 theme styles', async () => {
    const container = await mountFlushed()
    const pairs = [
      ['sage', 'photo'],
      ['sharp-electric', 'iso'],
      ['fashion-editorial', 'collage'],
      ['comfortable-legible', 'flat'],
      ['minimal-focus', 'line'],
    ] as const
    for (const [styleName, pack] of pairs) {
      await act(async () => {
        document.documentElement.dataset.sageStyle = styleName
        await Promise.resolve()
      })
      const srcs = [...container.querySelectorAll<HTMLImageElement>('.expert-avatar')].map((img) => img.getAttribute('src'))
      expect(srcs).toHaveLength(53)
      expect(srcs.every((src) => src?.startsWith(`/assets/experts/themed/${pack}/`))).toBe(true)
    }
  })

  it('filters management and job designs without creating a runtime or a team', () => {
    const container = mount()
    click(button(container, '管理身份 3'))
    expect(container.querySelectorAll('.expert-card')).toHaveLength(3)
    expect(container.querySelectorAll('.expert-card[data-role-kind="AGT"]')).toHaveLength(0)
    expect(button(container, '管理身份 3').getAttribute('aria-pressed')).toBe('true')
    click(button(container, '岗位专家 50'))
    expect(container.querySelectorAll('.expert-card')).toHaveLength(50)
    expect(container.querySelectorAll('.expert-card[data-role-kind="MGT"]')).toHaveLength(0)
    click(button(container, '全部 53'))
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
  })

  it('combines case-insensitive search with the active filter and supports empty-state recovery', () => {
    const container = mount()
    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索专家"]')!
    expect(search.getAttribute('placeholder')).toBe('搜索名称、职责或技能')
    typeInto(search, '衡远')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(1)
    expect(container.querySelector('.expert-card')?.textContent).toContain('衡远')
    typeInto(search, ' agt-001 ')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(1)
    click(button(container, '管理身份 3'))
    expect(container.querySelectorAll('.expert-card')).toHaveLength(0)
    expect(container.textContent).toContain('没有匹配的专家')
    click(button(container, '清空搜索'))
    expect(search.value).toBe('')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
  })

  it('opens the anchored 新建专家 popover and opens the employee profile view on avatar click', () => {
    const container = mount()
    const create = button(container, '新建专家')
    expect(create.getAttribute('aria-expanded')).toBe('false')
    click(create)
    expect(create.getAttribute('aria-expanded')).toBe('true')
    const notice = container.querySelector('#expert-create-notice')
    expect(notice?.textContent).toContain('暂未开放')
    expect(notice?.textContent).toContain('可先与内置专家对话。')
    click(create)
    expect(container.querySelector('#expert-create-notice')).toBeNull()

    // Click avatar to open profile view
    click(button(container, '查看天時资料'))
    expect(container.querySelector('.sg-profile-hero')).not.toBeNull()
    expect(container.textContent).toContain('专家资料')
    expect(container.textContent).toContain('1. 岗位 SOP 职责')
    expect(container.textContent).toContain('2. 岗位默认知识库')
    expect(container.textContent).toContain('3. 声明取用的扩展能力')
    expect(container.textContent).toContain('协作网络')
    expect(container.textContent).toContain('交办示例')
    expect(container.textContent).toContain('Preset mgt-001')
    click(button(container, '返回专家目录'))
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
  })

  it('opens the profile from the card body, while 对话 stays a separate action (桌面审计 2026-11-11)', () => {
    const onStartChat = vi.fn()
    const container = mount({ onStartChat })
    const card = container.querySelector<HTMLElement>('.expert-card[data-expert-id]')
    expect(card).not.toBeNull()
    // 卡片正文（使命文本）点击进入资料页——用户预期整张卡可点。
    click(card!.querySelector('.expert-mission') as HTMLElement)
    expect(container.querySelector('.sg-profile-hero')).not.toBeNull()
    expect(container.textContent).toContain('专家资料')
    click(button(container, '返回专家目录'))
    // 「对话」按钮不被卡片点击吞掉：走 onStartChat 且停留在目录。
    const chatBtn = container.querySelector<HTMLElement>('.expert-card .expert-actions button') as HTMLElement
    click(chatBtn)
    expect(onStartChat).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.sg-profile-hero')).toBeNull()
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
  })

  it('keeps conversation controls disabled when onStartChat is omitted, and invokes onStartChat when wired (Option B)', () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const container = mount()
    expect(container.querySelector('.expert-create-card')).toBeNull()
    const conversations = Array.from(container.querySelectorAll<HTMLButtonElement>('.expert-card .expert-actions button'))
    expect(conversations).toHaveLength(53)
    expect(conversations.every(item => item.disabled)).toBe(true)
    const reason = container.querySelector('#expert-catalogue-note')
    expect(reason?.textContent).toContain('按职责找到合适的同事交办')
    for (const control of conversations) {
      expect(control.getAttribute('aria-describedby')).toBe('expert-catalogue-note')
      click(control)
    }
    // 目录挂载会读 /.sage/experts、/.sage/teams 与经营画像设置（自建专家、团队计数与推荐置顶）；交互控件本身不得发起任何请求。
    expect(fetch.mock.calls.every(call =>
      call[0] === '/.sage/experts' || call[0] === '/.sage/teams' || call[0] === '/.sage/settings')).toBe(true)
    expect(storage).not.toHaveBeenCalled()

    // Option B: wired onStartChat callback
    const onStartChat = vi.fn()
    const wiredContainer = mount({ onStartChat })
    const wiredChatBtn = button(wiredContainer, '与 天時 对话')
    expect(wiredChatBtn.disabled).toBe(false)
    click(wiredChatBtn)
    expect(onStartChat).toHaveBeenCalledTimes(1)
    expect(onStartChat.mock.calls[0]?.[0]?.alias).toBe('天時')
    expect(onStartChat.mock.calls[0]?.[1]).toContain('首席执行官 CEO（天時）')
    expect(onStartChat.mock.calls[0]?.[2]).toBe('mgt-001')

    const agtChatBtn = button(wiredContainer, '与 衡远 对话')
    click(agtChatBtn)
    expect(onStartChat).toHaveBeenCalledTimes(2)
    expect(onStartChat.mock.calls[1]?.[0]?.id).toBe('AGT-001')
    expect(onStartChat.mock.calls[1]?.[1]).toContain('[agt-001]')
    expect(onStartChat.mock.calls[1]?.[2]).toBe('agt-001')
  })

  it('merges persisted custom experts into the catalogue with a 自建 marker and initials avatar', async () => {
    const customExpert = {
      expertId: 'USR-12345678', name: '小满', role: '私域运营', duty: '负责社群与复购',
      style: '直接', skills: ['需求分析'], tools: ['工作区文件', '外部连接'], knowledge: '产品文档、经营周报', group: null,
      createdAt: '2026-11-11T00:00:00.000Z', updatedAt: '2026-11-11T00:00:00.000Z',
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/.sage/experts') {
        return Response.json({ state: 'read', capturedAt: '2026-11-11T00:00:00.000Z', experts: [customExpert] })
      }
      return Response.json({ state: 'accepted' })
    })
    const container = await mountFlushed()
    expect(container.querySelectorAll('.expert-card')).toHaveLength(54)
    expect(container.textContent).toContain('内置专家 53 · 自建 1')
    expect(container.querySelector('button[aria-label="岗位专家 51"]')).not.toBeNull()

    const card = container.querySelector<HTMLElement>('.expert-card[data-expert-id="USR-12345678"]')
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain('自建专家')
    expect(card?.textContent).toContain('小满')
    expect(card?.textContent).toContain('私域运营')
    // 自建专家没有形象资产：首字兜底，不借用内置头像。
    expect(card?.querySelector('.expert-avatar-initial')?.textContent).toBe('小')
    expect(card?.querySelector('img.expert-avatar')).toBeNull()

    // 搜索与筛选把自建专家当作普通目录条目。
    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索专家"]')!
    typeInto(search, '小满')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(1)
    typeInto(search, '')
    click(button(container, '岗位专家 51'))
    expect(container.querySelectorAll('.expert-card[data-role-kind="AGT"]')).toHaveLength(51)

    // 资料页同样识别自建身份。
    click(button(container, '查看小满资料'))
    expect(container.querySelector('.sg-profile-hero .expert-avatar-initial')).not.toBeNull()
    expect(container.textContent).toContain('自建专家')
    // 向导收集的 skills/tools/knowledge 已接通运行时上下文注入，按三元组装边界呈现。
    expect(container.textContent).toContain('1. 岗位 SOP 职责')
    expect(container.textContent).toContain('2. 岗位默认知识库')
    expect(container.textContent).toContain('3. 声明取用的扩展能力')
    expect(container.querySelector('[aria-label="自建技能"]')?.textContent).toContain('需求分析')
    expect(container.querySelector('[aria-label="工具与连接"]')?.textContent).toContain('外部连接')
    expect(container.textContent).toContain('产品文档、经营周报')
    expect(container.textContent).toContain('运行时已接入上下文')
    expect(container.textContent).not.toContain('不代表已授予的运行时能力')
  })

  it('groups the catalogue into 管理身份 + 经营域 sections with real counts (E1)', () => {
    const container = mount()
    const sections = Array.from(container.querySelectorAll<HTMLElement>('.experts-group'))
    const labels = sections.map((section) => section.getAttribute('aria-label'))
    // 注册表顺序：MGT 三席在前 → 8 个经营域 → （无自建时不出现自建专家节）。
    expect(labels[0]).toBe('管理身份')
    expect(labels.slice(1)).toEqual(['经营与组织', '产品与创新', '供应与履约', '渠道经营', '品牌与增长', '服务与体验', '财务与合规', '数据与AI运行'])
    expect(labels).not.toContain('自建专家')
    expect(sections[0]?.querySelectorAll('.expert-card')).toHaveLength(3)
    expect(sections[1]?.querySelectorAll('.expert-card')).toHaveLength(5)
    expect(sections[4]?.querySelectorAll('.expert-card')).toHaveLength(8)
    // 节头人数来自真实过滤后集合，不是写死的文案。
    expect(sections[0]?.querySelector('.experts-group-title')?.textContent).toContain('管理身份')
    expect(sections.reduce((sum, section) => sum + section.querySelectorAll('.expert-card').length, 0)).toBe(53)
  })

  it('filters by 经营域 through the domain select and composes with kind and search (E2)', () => {
    const container = mount()
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="按经营域筛选"]')!
    expect(select).not.toBeNull()
    const options = Array.from(select.options).map((option) => option.textContent)
    expect(options[0]).toBe('全部经营域')
    expect(options).toContain('渠道经营（8）')
    expect(options).toContain('经营与组织（5）')
    expect(options).toHaveLength(9)

    // 选中渠道经营：只剩该域 8 位 AGT，管理身份与其他域整节消失。
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '渠道经营')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelectorAll('.expert-card')).toHaveLength(8)
    expect(container.querySelectorAll('.experts-group')).toHaveLength(1)
    expect(container.querySelector('.experts-group')?.getAttribute('aria-label')).toBe('渠道经营')
    for (const card of container.querySelectorAll<HTMLElement>('.expert-card')) {
      expect(card.closest('.experts-group')?.getAttribute('aria-label')).toBe('渠道经营')
      expect(card.querySelector('.expert-runtime-tag')).not.toBeNull()
      expect(card.textContent).not.toContain('经营域 · 渠道经营')
    }
    expect(container.querySelector('.experts-result-count')?.textContent).toContain('显示 8 位专家')

    // 域筛选与搜索叠加：在 渠道经营 内搜「北辰」仍命中 1 位。
    const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索专家"]')!
    typeInto(search, '北辰')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(1)
    expect(container.querySelector('.expert-card')?.textContent).toContain('北辰')
    typeInto(search, '')

    // 切到管理身份：域选项消失且域状态复位，回来仍是全部经营域。
    click(button(container, '管理身份 3'))
    expect(container.querySelector('select[aria-label="按经营域筛选"]')).toBeNull()
    expect(container.querySelectorAll('.expert-card')).toHaveLength(3)
    click(button(container, '全部 53'))
    const restored = container.querySelector<HTMLSelectElement>('select[aria-label="按经营域筛选"]')!
    expect(restored.value).toBe('all')
    expect(container.querySelectorAll('.expert-card')).toHaveLength(53)
  })

  it('keeps custom experts in their own 自建专家 section outside every 经营域 (E3)', async () => {
    const customExpert = {
      expertId: 'USR-abcdef12', name: '小满', role: '私域运营', duty: '负责社群与复购',
      style: '直接', skills: [], tools: [], knowledge: '', group: '渠道经营',
      createdAt: '2026-11-11T00:00:00.000Z', updatedAt: '2026-11-11T00:00:00.000Z',
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/.sage/experts') {
        return Response.json({ state: 'read', capturedAt: '2026-11-11T00:00:00.000Z', experts: [customExpert] })
      }
      return Response.json({ state: 'accepted' })
    })
    const container = await mountFlushed()
    const labels = Array.from(container.querySelectorAll<HTMLElement>('.experts-group')).map((s) => s.getAttribute('aria-label'))
    // 自建专家声明 group=渠道经营，但来源不同——归入自建专家节，不混入注册表域。
    expect(labels[labels.length - 1]).toBe('自建专家')
    const customSection = container.querySelector<HTMLElement>('.experts-group[aria-label="自建专家"]')!
    expect(customSection.querySelectorAll('.expert-card')).toHaveLength(1)
    // 域选项只统计注册表 AGT：渠道经营仍是 8，不是 9。
    const select = container.querySelector<HTMLSelectElement>('select[aria-label="按经营域筛选"]')!
    expect(Array.from(select.options).map((o) => o.textContent)).toContain('渠道经营（8）')
    // 选中渠道经营后自建专家被如实隐藏（它不属于注册表域）。
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '渠道经营')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelectorAll('.expert-card')).toHaveLength(8)
    expect(container.querySelector('.experts-group[aria-label="自建专家"]')).toBeNull()
  })

  it('SUI-09: mounts PageHeader, removes assistant usage card, offers onAskAssistant, and launches wizard directly when wired', () => {
    const onCreateExpert = vi.fn()
    const onAskAssistant = vi.fn()
    const container = mount({ onCreateExpert, onAskAssistant })
    expect(container.querySelector('.sg-page-header')).not.toBeNull()
    expect(container.querySelector('section.usage-card[aria-label="Sage 助手"]')).toBeNull()
    expect(container.querySelector('section.sg-assistant-card[aria-label="Sage 助手"]')).not.toBeNull()
    expect(container.querySelector('.experts-result-count')?.classList.contains('sg-sr-only')).toBe(true)

    click(button(container, '去问 Sage 助手'))
    expect(onAskAssistant).toHaveBeenCalledTimes(1)

    click(button(container, '新建专家'))
    expect(onCreateExpert).toHaveBeenCalledTimes(1)
    expect(container.querySelector('#expert-create-notice')).toBeNull()
  })
})
