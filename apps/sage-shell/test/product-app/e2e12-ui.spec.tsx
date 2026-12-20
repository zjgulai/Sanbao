/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AutomationForm } from '../../src/product/app/desktop/automation/automation-form.js'
import { AutomationRunsPanel } from '../../src/product/app/desktop/automation/automation-runs-panel.js'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'
import { KnowledgeBaseActions } from '../../src/product/app/desktop/knowledge/knowledge-base-actions.js'
import { KnowledgeDocumentDetail } from '../../src/product/app/desktop/knowledge/knowledge-document-detail.js'
import { RepoWikiSection } from '../../src/product/app/desktop/knowledge/repo-wiki-section.js'
import { DomainSourcesPanel } from '../../src/product/app/desktop/matter/domain-sources-panel.js'
import { SchedulePanel } from '../../src/product/app/desktop/session/schedule-panel.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function click(el: Element | null) {
  expect(el).not.toBeNull()
  await act(async () => { (el as HTMLElement).click() })
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('E2E-12 UI flows across RepoWiki, Knowledge CRUD, Automation/Playbook edit-delete, 6-cadence Schedule & Domain Sources', () => {
  it('RepoWikiSection triggers generate on demand and opens tabbed documentation + module cards', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'generated',
      project: {
        workspaceId: 'ws-eu',
        title: '欧洲仓',
        status: 'generated',
        pageCount: 2,
        cardCount: 1,
        scannedFiles: 12,
        skippedSymlinks: 0,
        truncated: false,
        updatedAt: '2026-12-02T10:00:00.000Z',
        pages: [
          { id: 'overview', kind: 'overview', title: '项目概览', summary: '仓库总览', body: '# README overview' },
          { id: 'module-tree', kind: 'module-tree', title: '目录模块树', summary: '核心目录', body: 'src/ modules' },
        ],
        cards: [
          { modulePath: 'src', fileCount: 6, sampleFiles: ['src/index.ts'], summary: '主业务模块' },
        ],
      },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const onGenerated = vi.fn()
    const root = await mount(createElement(RepoWikiSection, {
      projects: [{ workspaceId: 'ws-eu', title: '欧洲仓', status: 'ungenerated', pageCount: 0, cardCount: 0 }],
      onGenerated,
    }))

    await click(root.querySelector('button[aria-label="更新资料结构索引 欧洲仓"]'))
    await act(async () => { await Promise.resolve() })

    expect(fetchMock).toHaveBeenCalledWith('/.sage/knowledge/wiki/generate', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ workspaceId: 'ws-eu' }),
    }))
    expect(onGenerated).toHaveBeenCalledTimes(1)
    expect(root.querySelector('[aria-label="资料结构索引阅读 欧洲仓"] h1')?.textContent).toBe('README overview')
    await click(root.querySelector('button[role="tab"]:nth-child(2)'))
    expect(root.querySelector('[aria-label="资料结构索引阅读 欧洲仓"]')?.textContent).toContain('src/ modules')
    expect(root.querySelector('[aria-label="模块摘要卡"]')?.textContent).toContain('src/index.ts')
  })

  it('KnowledgeBaseActions and KnowledgeDocumentDetail execute rename, two-step base delete, entry edit & remove', async () => {
    const payloads: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      payloads.push(body)
      return Response.json({ state: 'saved', baseId: String(body.baseId ?? 'kb-1') })
    }))

    const onRenamed = vi.fn()
    const onDeleted = vi.fn()
    const actionsRoot = await mount(createElement(KnowledgeBaseActions, {
      baseId: 'kb-1', baseName: '欧洲手册', onRenamed, onDeleted,
    }))
    await click(actionsRoot.querySelector('button[aria-label="重命名 欧洲手册"]'))
    await act(async () => {
      setValue(actionsRoot.querySelector('input[aria-label="新知识库名称 欧洲手册"]') as HTMLInputElement, 'EU 新手册')
    })
    await click(actionsRoot.querySelector('button[aria-label="保存知识库名称 欧洲手册"]'))
    await click(actionsRoot.querySelector('button[aria-label="删除知识库 欧洲手册"]'))
    await click(actionsRoot.querySelector('button[aria-label="确认删除知识库 欧洲手册"]'))

    expect(onRenamed).toHaveBeenCalledTimes(1)
    expect(onDeleted).toHaveBeenCalledTimes(1)

    const onBack = vi.fn()
    const onChanged = vi.fn()
    const docRoot = await mount(createElement(KnowledgeDocumentDetail, {
      baseName: '欧洲手册',
      baseCitationEnabled: true,
      entry: { entryId: 'e-1', baseId: 'kb-1', title: '退货规则', content: '旧说明', createdAt: '2026-12-01' },
      onBack,
      onChanged,
    }))
    await click(docRoot.querySelector('button[aria-label="编辑资料 退货规则"]'))
    await act(async () => {
      setValue(docRoot.querySelector('input[aria-label="资料标题"]') as HTMLInputElement, '退货规则 V2')
      setValue(docRoot.querySelector('textarea[aria-label="资料正文输入"]') as HTMLTextAreaElement, '新说明正文')
    })
    await click(docRoot.querySelector('button[aria-label="保存资料修改"]'))
    await click(docRoot.querySelector('button[aria-label="删除资料 退货规则"]'))
    await click(docRoot.querySelector('button[aria-label="确认删除资料 退货规则"]'))

    expect(onBack).toHaveBeenCalledTimes(1)
    expect(onChanged).toHaveBeenCalledTimes(2)
    expect(payloads).toEqual([
      { kind: 'base-rename', baseId: 'kb-1', name: 'EU 新手册' },
      { kind: 'base-delete', baseId: 'kb-1' },
      { kind: 'entry-update', baseId: 'kb-1', entryId: 'e-1', title: '退货规则 V2', content: '新说明正文' },
      { kind: 'entry-remove', baseId: 'kb-1', entryId: 'e-1' },
    ])
  })

  it('AutomationRunsPanel + AutomationForm support edit, two-step delete & orphaned run badge', async () => {
    const requests: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      requests.push(body)
      if (body.operation === 'delete') return Response.json({ state: 'deleted', definitionId: body.definitionId })
      return Response.json({ state: 'saved', definition: { definitionId: 'auto-1', ...(body.definition as object), createdAt: 't', updatedAt: 't' } })
    }))

    const def = {
      definitionId: 'auto-1',
      name: '每日调价巡检',
      schedule: { kind: 'minutes' as const, everyMinutes: 45 },
      playbookRef: 'pb-1',
      enabled: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const onEdit = vi.fn()
    const onRefresh = vi.fn()
    const panelRoot = await mount(createElement(AutomationRunsPanel, {
      automation: {
        state: 'read',
        definitions: [def],
        runs: [{
          runId: 'run-orphan',
          definitionId: 'auto-deleted',
          startedAt: '2026-12-02T09:00:00.000Z',
          endedAt: '2026-12-02T09:01:00.000Z',
          outcome: 'succeeded',
          reason: null,
          definitionDeleted: true,
        }],
      },
      playbooks: [{ playbookRef: 'pb-1', name: '上架检查' }],
      onEdit,
      onRefresh,
    }))
    expect(panelRoot.textContent).toContain('（定义已删除）')

    await click(panelRoot.querySelector('button[aria-label="编辑自动化 每日调价巡检"]'))
    expect(onEdit).toHaveBeenCalledWith(def)

    await click(panelRoot.querySelector('button[aria-label="删除自动化 每日调价巡检"]'))
    await click(panelRoot.querySelector('button[aria-label="确认删除自动化 每日调价巡检"]'))
    expect(onRefresh).toHaveBeenCalledTimes(1)

    const onClose = vi.fn()
    const formRoot = await mount(createElement(AutomationForm, {
      onClose,
      playbooks: [{ playbookRef: 'pb-1', name: '上架检查' }],
      editingDefinition: def,
      onSaved: onRefresh,
    }))
    await act(async () => {
      setValue(formRoot.querySelector('input[aria-label="自动化名称"]') as HTMLInputElement, '每日调价巡检 V2')
    })
    await click(formRoot.querySelector('button[aria-label="保存自动化"]'))
    expect(requests).toEqual([
      { operation: 'delete', definitionId: 'auto-1' },
      {
        operation: 'save',
        definition: {
          definitionId: 'auto-1',
          name: '每日调价巡检 V2',
          schedule: { kind: 'minutes', everyMinutes: 45 },
          playbookRef: 'pb-1',
          enabled: true,
        },
      },
    ])
  })

  it('F04: the interval error is announced and linked to the input', async () => {
    const formRoot = await mount(createElement(AutomationForm, {
      onClose: vi.fn(),
      playbooks: [{ playbookRef: 'pb-1', name: '上架检查' }],
      editingDefinition: {
        definitionId: 'auto-1',
        name: '每日调价巡检',
        schedule: { kind: 'minutes' as const, everyMinutes: 45 },
        playbookRef: 'pb-1',
        enabled: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    }))
    const interval = formRoot.querySelector('input[aria-label="间隔分钟数"]') as HTMLInputElement
    expect(interval.hasAttribute('aria-invalid')).toBe(false)
    expect(interval.hasAttribute('aria-describedby')).toBe(false)
    await act(async () => { setValue(interval, '0') })
    expect(interval.getAttribute('aria-invalid')).toBe('true')
    expect(interval.getAttribute('aria-describedby')).toBe('automation-interval-error')
    const error = formRoot.querySelector('#automation-interval-error')!
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toBe('间隔分钟数需填写 1 到 10080 的整数。')
    expect((formRoot.textContent?.match(/间隔分钟数需填写/g) ?? []).length).toBe(1)
    await act(async () => { setValue(interval, '60') })
    expect(interval.hasAttribute('aria-invalid')).toBe(false)
    expect(formRoot.querySelector('#automation-interval-error')).toBeNull()
  })

  it('OrchestrationPage supports inline edit with prefilled deps and two-step delete', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', experts: [] })))
    const onUpdated = vi.fn(async () => null)
    const onDeleted = vi.fn(async () => null)
    const root = await mount(createElement(OrchestrationPage, {
      playbooks: [{
        playbookRef: 'pb-1',
        name: '上架检查',
        savedFrom: 'orchestration',
        createdAt: '2026-12-01T00:00:00.000Z',
        steps: [
          { ordinal: 1, instruction: '检查价格', expertRef: 'AGT-001' },
          { ordinal: 2, instruction: '输出文案', expertRef: 'AGT-002', dependsOn: [] },
        ],
      }],
      onSaved: async () => null,
      onUpdated,
      onDeleted,
    }))
    await act(async () => { await Promise.resolve() })

    await click(root.querySelector('button[aria-label="编辑流程 上架检查"]'))
    expect((root.querySelector('input[aria-label="流程名称"]') as HTMLInputElement).value).toBe('上架检查')
    expect((root.querySelector('select[aria-label="步骤 2 执行顺序"]') as HTMLSelectElement).value).toBe('parallel')

    await act(async () => {
      setValue(root.querySelector('input[aria-label="流程名称"]') as HTMLInputElement, '上架检查 V2')
    })
    await click(root.querySelector('button[aria-label="保存修改"]'))
    expect(onUpdated).toHaveBeenCalledWith({
      playbookRef: 'pb-1',
      name: '上架检查 V2',
      steps: [
        { instruction: '检查价格', expertRef: 'AGT-001' },
        { instruction: '输出文案', expertRef: 'AGT-002', dependsOn: [] },
      ],
    })

    await click(root.querySelector('button[aria-label="删除流程 上架检查"]'))
    await click(root.querySelector('button[aria-label="确认删除流程 上架检查"]'))
    expect(onDeleted).toHaveBeenCalledWith('pb-1')
  })

  it('SchedulePanel exposes and submits all 6 cadences without breaking default after_seconds', async () => {
    const sent: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push(body)
      return Response.json({ state: 'created', record: { id: 'sch-1', scheduledAt: '2026-12-03T09:00:00.000Z' } })
    }))

    const root = await mount(createElement(SchedulePanel, {
      catalog: { state: 'read', entries: [] },
      matterRef: 'matter-1',
    }))
    const select = root.querySelector('select[aria-label="提醒周期"]') as HTMLSelectElement
    expect(select.value).toBe('after_seconds')

    const fillTitleAndPrompt = async (suffix: string) => {
      await act(async () => {
        setValue(root.querySelector('input[aria-label="提醒标题"]') as HTMLInputElement, `循环测试-${suffix}`)
        setValue(root.querySelector('input[aria-label="提醒提示词"]') as HTMLInputElement, '检查状态')
      })
    }

    await fillTitleAndPrompt('1')
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    await act(async () => { setValue(select, 'at') })
    await fillTitleAndPrompt('2')
    await act(async () => {
      setValue(root.querySelector('input[aria-label="提醒日期"]') as HTMLInputElement, '2026-12-03')
      setValue(root.querySelector('input[aria-label="提醒时间"]') as HTMLInputElement, '09:30')
      setValue(root.querySelector('input[aria-label="时区"]') as HTMLInputElement, 'Asia/Shanghai')
    })
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    await act(async () => { setValue(select, 'every_seconds') })
    await fillTitleAndPrompt('3')
    await act(async () => {
      setValue(root.querySelector('input[aria-label="循环间隔分钟数"]') as HTMLInputElement, '15')
    })
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    await act(async () => { setValue(select, 'daily') })
    await fillTitleAndPrompt('4')
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    await act(async () => { setValue(select, 'weekly') })
    await fillTitleAndPrompt('5')
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    await act(async () => { setValue(select, 'cron') })
    await fillTitleAndPrompt('6')
    await act(async () => {
      setValue(root.querySelector('input[aria-label="Cron 表达式"]') as HTMLInputElement, '15 8 * * 1,4')
    })
    expect(root.textContent).toContain('Cron 预览：5 段表达式')
    await click(root.querySelector('button[aria-label="创建本机提醒"]'))
    await act(async () => { await Promise.resolve() })

    expect(sent).toHaveLength(6)
    expect(sent[0]).toMatchObject({ after_seconds: 600 })
    expect(sent[1]).toMatchObject({ at: { date: '2026-12-03', time: '09:30', time_zone: 'Asia/Shanghai' } })
    expect(sent[2]).toMatchObject({ every_seconds: 900 })
    expect(sent[3]).toMatchObject({ daily: { time: '09:30', time_zone: 'Asia/Shanghai' } })
    expect(sent[4]).toMatchObject({ weekly: { time: '09:30', time_zone: 'Asia/Shanghai', weekdays: [1, 2, 3, 4, 5] } })
    expect(sent[5]).toMatchObject({ cron: { expression: '15 8 * * 1,4', time_zone: 'Asia/Shanghai' } })
  })

  it('DomainSourcesPanel toggles, two-step removes, and saves sources using workspaceId only', async () => {
    const requests: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      requests.push(body)
      return Response.json({ state: 'sources-saved', sources: [] })
    }))

    const onChanged = vi.fn()
    const root = await mount(createElement(DomainSourcesPanel, {
      sources: [{ kind: 'fs-watch', watchId: 'watch-inbox', directory: '/data/inbox', armed: true, reason: null }],
      workspaces: [{ workspaceId: 'ws-eu', title: '欧洲仓' }],
      onChanged,
    }))

    await click(root.querySelector('button[aria-label="停用监听源 watch-inbox"]'))
    await click(root.querySelector('button[aria-label="移除监听源 watch-inbox"]'))
    await click(root.querySelector('button[aria-label="确认移除监听源 watch-inbox"]'))

    await click(root.querySelector('button[aria-label="添加监听源"]'))
    await act(async () => {
      setValue(root.querySelector('select[aria-label="监听源类型"]') as HTMLSelectElement, 'webhook')
      setValue(root.querySelector('input[aria-label="监听源 ID"]') as HTMLInputElement, 'gh-main')
      setValue(root.querySelector('input[aria-label="Webhook 密钥"]') as HTMLInputElement, 'sec-123')
      setValue(root.querySelector('select[aria-label="绑定工作区"]') as HTMLSelectElement, 'ws-eu')
    })
    await click(root.querySelector('button[aria-label="保存监听源"]'))

    expect(onChanged).toHaveBeenCalledTimes(3)
    expect(requests[0]).toEqual({ operation: 'source-toggle', sourceType: 'fs-watch', id: 'watch-inbox', enabled: false })
    expect(requests[1]).toEqual({ operation: 'source-remove', sourceType: 'fs-watch', id: 'watch-inbox' })
    expect(requests[2]).toEqual({
      operation: 'source-save',
      sourceType: 'webhook',
      id: 'gh-main',
      kind: 'github',
      secret: 'sec-123',
      workspaceId: 'ws-eu',
    })
    expect('workspaceRoot' in requests[2]!).toBe(false)
  })
})
