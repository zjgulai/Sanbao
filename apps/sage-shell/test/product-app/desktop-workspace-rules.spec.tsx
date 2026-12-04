/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkspaceRulesSection } from '../../src/product/app/desktop/workspace/workspace-rules-section.js'

/** Figma 帧 17: the per-workspace rules section renders only real ledger reads — an
 *  unavailable store names itself, and every mutation round-trips through the route. */

const cleanups: Array<() => void> = []

async function mountSection(): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(WorkspaceRulesSection, { workspaceRef: 'ws-alpha', workspaceTitle: '工作区甲' }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const rule = (over: Record<string, unknown> = {}) => ({
  ruleId: 'WR-ABCDEFGH',
  workspaceRef: 'ws-alpha',
  title: '回复使用德语',
  body: '本工作区的回复一律使用德语。',
  status: 'active',
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-11-14T00:00:00.000Z',
  versions: [{ version: 1, body: '本工作区的回复一律使用德语。', savedAt: '2026-11-14T00:00:00.000Z' }],
  ...over,
})

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('WorkspaceRulesSection', () => {
  it('renders an honest empty state on a fresh ledger', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', rules: [], capturedAt: '2026-11-14T00:00:00.000Z' })))
    const root = await mountSection()
    expect(root.textContent).toContain('暂无规则')
  })

  it('names the unavailable store instead of rendering an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable' })))
    const root = await mountSection()
    expect(root.textContent).toContain('规则存储暂不可用')
    expect(root.textContent).not.toContain('暂无规则')
  })

  it('lists only rules belonging to its own workspaceRef', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      capturedAt: '2026-11-14T00:00:00.000Z',
      rules: [rule(), rule({ ruleId: 'WR-IJKLMNOP', workspaceRef: 'ws-beta', title: '别的工作区' })],
    })))
    const root = await mountSection()
    expect(root.textContent).toContain('回复使用德语')
    expect(root.textContent).not.toContain('别的工作区')
  })

  it('creates a rule through POST and re-reads the ledger', async () => {
    let created = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const sent = JSON.parse(String(init.body)) as Record<string, unknown>
        expect(sent).toMatchObject({ action: 'rule-create', workspaceRef: 'ws-alpha', title: '新规则', body: '新正文' })
        created = true
        return Response.json({ state: 'saved', entity: 'rule', id: 'WR-NEWNEW12', savedAt: '2026-11-14T01:00:00.000Z' })
      }
      return Response.json({
        state: 'read', capturedAt: '2026-11-14T01:00:01.000Z',
        rules: created ? [rule({ ruleId: 'WR-NEWNEW12', title: '新规则', body: '新正文' })] : [],
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const root = await mountSection()

    const createButton = root.querySelector<HTMLButtonElement>('button[aria-label="新建规则 工作区甲"]')!
    await act(async () => { createButton.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    const titleInput = root.querySelector<HTMLInputElement>('input[aria-label="规则标题"]')!
    const bodyInput = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="规则正文"]')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const setArea = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setValue.call(titleInput, '新规则')
      titleInput.dispatchEvent(new Event('input', { bubbles: true }))
      setArea.call(bodyInput, '新正文')
      bodyInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const saveButton = root.querySelector<HTMLButtonElement>('button[aria-label="保存新规则"]')!
    expect(saveButton.disabled).toBe(false)
    await act(async () => { saveButton.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(root.textContent).toContain('新规则')
    expect(root.textContent).toContain('已保存')
  })

  it('shows version history and posts a rollback act', async () => {
    const versioned = rule({
      body: 'v2 正文',
      versions: [
        { version: 1, body: 'v1 正文', savedAt: '2026-11-14T00:00:00.000Z' },
        { version: 2, body: 'v2 正文', savedAt: '2026-11-14T01:00:00.000Z' },
      ],
    })
    const posts: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        const sent = JSON.parse(String(init.body)) as Record<string, unknown>
        posts.push(sent)
        return Response.json({ state: 'saved', entity: 'rule', id: 'WR-ABCDEFGH', savedAt: '2026-11-14T02:00:00.000Z' })
      }
      return Response.json({ state: 'read', capturedAt: '2026-11-14T02:00:01.000Z', rules: [versioned] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const root = await mountSection()

    const historyButton = root.querySelector<HTMLButtonElement>('button[aria-label="查看规则历史 回复使用德语"]')!
    await act(async () => { historyButton.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(root.textContent).toContain('v1 ·')
    expect(root.textContent).toContain('50')
    const rollback = root.querySelector<HTMLButtonElement>('button[aria-label="回滚到 v1"]')!
    await act(async () => { rollback.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(posts).toContainEqual({ action: 'rule-rollback', ruleId: 'WR-ABCDEFGH', version: 1 })
  })

  it('renders full >= 600 char rule bodies without truncation, live 16384 counter, and auto-inject notice', async () => {
    const longBody = '长正文规范条目：'.repeat(80) // 640+ chars
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      capturedAt: '2026-12-01T00:00:00.000Z',
      rules: [rule({ body: longBody, versions: [{ version: 1, body: longBody, savedAt: '2026-12-01T00:00:00.000Z' }] })],
    })))

    const root = await mountSection()
    expect(root.textContent).toContain('自动附带')
    expect(root.textContent).toContain(longBody)

    const editBtn = root.querySelector<HTMLButtonElement>('button[aria-label="编辑规则 回复使用德语"]')!
    await act(async () => { editBtn.click() })
    expect(root.textContent).toContain(`${String(longBody.length)} / 16384`)
  })

  it('requires confirmation before deleting a rule and fires zero writes on cancel', async () => {
    const posts: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const sent = JSON.parse(String(init.body)) as Record<string, unknown>
        posts.push(sent)
        return Response.json({ state: 'saved', entity: 'rule', id: 'WR-ABCDEFGH', savedAt: '2026-12-01T02:00:00.000Z' })
      }
      return Response.json({ state: 'read', capturedAt: '2026-12-01T00:00:00.000Z', rules: [rule()] })
    }))

    const root = await mountSection()
    const delBtn = root.querySelector<HTMLButtonElement>('button[aria-label="删除规则 回复使用德语"]')!
    await act(async () => { delBtn.click() })

    const cancelBtn = root.querySelector<HTMLButtonElement>('.sg-confirm-dialog [data-role="cancel"]')!
    expect(cancelBtn).not.toBeNull()
    await act(async () => { cancelBtn.click() })
    expect(posts).toHaveLength(0)

    await act(async () => { delBtn.click() })
    const confirmBtn = root.querySelector<HTMLButtonElement>('.sg-confirm-dialog [data-role="confirm"]')!
    await act(async () => { confirmBtn.click() })
    expect(posts).toContainEqual({ action: 'rule-remove', ruleId: 'WR-ABCDEFGH' })
  })
})
