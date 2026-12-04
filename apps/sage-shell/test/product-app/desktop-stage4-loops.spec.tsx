/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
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
const control = (container: HTMLElement, label: string) => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }

const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.endsWith('/.sage/draft/update') && typeof init?.body === 'string') {
    const parsed = JSON.parse(init.body) as { draftId: string }
    return Response.json({
      state: 'unlocked',
      drafts: [{
        draftId: parsed.draftId,
        status: 'editing',
        complete: true,
        updatedAt: '2026-10-31T00:00:00Z',
        matterRef: null,
        attempt: null,
        fields: { goal: '续编目标', deliverable: '交付件', responsibility: '负责人' },
      }],
    })
  }
  if (url.endsWith('/.sage/draft/prepare-confirm')) {
    return Response.json({
      state: 'prepared',
      card: {
        confirmationId: 'conf:draft-1',
        preparedAt: '2026-10-31T00:00:01Z',
        effect: 'not-yet-happened',
        target: { matterRef: 'matter:new', revisionRef: 'revision:1' },
        action: { type: 'create-matter', scope: 'matter' },
        resources: [],
        prerequisites: [{ name: 'fields-complete', state: 'met', note: 'complete' }],
        costEstimate: { state: 'unavailable', note: 'estimate-unavailable' },
      },
    })
  }
  if (url.endsWith('/.sage/draft/convert')) {
    return Response.json({ state: 'converted', matterRef: 'matter:resumed-1' })
  }
  if (url.endsWith('/.sage/workspace/mutate')) {
    return Response.json({
      state: 'settled',
      snapshot: {
        source: 'workspace-follow',
        state: 'read',
        reason: null,
        entries: [],
        order: ['workspace:two', 'workspace:one'],
        archivedSessions: 0,
        frames: 1,
        unapplied: 0,
      },
    })
  }
  if (url.endsWith('/.sage/run-log')) {
    return Response.json({
      state: 'read',
      path: 'logs/run.log',
      version: 'v-log-1',
      fromLine: 1,
      nextLine: 3,
      lines: [
        { no: 1, text: 'booting worker' },
        { no: 2, text: 'ready on port 3000' },
      ],
      eof: false,
      truncatedLines: 0,
      rotation: null,
    })
  }
  if (url.endsWith('/.sage/workspace/files/candidates')) {
    return Response.json({
      state: 'read',
      entries: [{ name: 'README.md', path: 'README.md', bytes: 120 }],
      truncated: false,
    })
  }
  if (url.endsWith('/.sage/workspace/files/reference')) {
    return Response.json({
      state: 'created',
      reference: {
        referenceId: 'ref:readme-1',
        matterRef: 'matter:one',
        workspaceRoot: '/controlled/workspace',
        path: 'README.md',
        version: 'v1',
        bytes: 120,
        createdAt: '2026-10-31T00:00:00Z',
        lastUse: 'unused',
      },
    })
  }
  if (url.endsWith('/.sage/edit-drafts/create')) {
    return Response.json({
      state: 'created',
      draft: {
        draftId: 'edraft:1',
        matterRef: 'matter:one',
        path: 'README.md',
        name: 'README.md',
        proposedText: '# Title',
        basedVersion: 'v1',
        generatedBy: 'file-observation',
        sourceCharacters: 7,
        proposedCharacters: 7,
        sourceState: 'unchanged',
        writeback: { state: 'none' },
        createdAt: '2026-10-31T00:00:00Z',
        updatedAt: '2026-10-31T00:00:00Z',
      },
    })
  }
  return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
})

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('Stage 4 creation and observation loops (workspace reorder, edit-draft create)', () => {
  it('reorders workspaces', async () => {
    const base = desktopSessionPayload()
    const read = classifyDesktopState({
      ...base,
      workspaces: {
        ...base.workspaces,
        entries: [
          { workspaceId: 'workspace:one', path: '/controlled/workspace', title: '工作区A', sessionCount: 1, createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z' },
          { workspaceId: 'workspace:two', path: '/controlled/workspace-b', title: '工作区B', sessionCount: 0, createdAt: '2026-10-05T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z' },
        ],
        order: ['workspace:one', 'workspace:two'],
      },
    })
    const container = await mount(async () => read)
    await click(control(container, '工作区'))

    await click(control(container, '更多操作 工作区B'))
    const moveUp = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[aria-label="工作区操作 工作区B"] [role="menuitem"]'),
    ).find((button) => button.textContent?.trim() === '上移')
    expect(moveUp, 'menu item 上移 for 工作区B').toBeDefined()
    await click(moveUp!)
    const reorderCall = fetcher.mock.calls.find(([url]) => String(url).endsWith('/.sage/workspace/mutate'))
    expect(JSON.parse(String(reorderCall?.[1]?.body))).toEqual({
      kind: 'reorder',
      workspaceId: 'workspace:two',
      beforeWorkspaceId: 'workspace:one',
    })

  })

  it('creates an edit-draft from a file reference in ContextMenu; the MonitorPage run-log surface is retired', async () => {
    const read = classifyDesktopState(desktopSessionPayload())
    const container = await mount(async () => read)

    // 1. Create edit-draft from file reference via the 资料 entry's 工作区文件 submenu
    await click(control(container, '资料'))
    await click(control(container, '工作区文件'))
    await click(control(container, '选择文件 README.md'))
    await click(control(container, '生成修改稿 README.md'))
    expect(container.textContent).toContain('已生成修改稿 edraft:1')

    // 2. The run-log panel lived on the 运行模式 page, retired by ADR-0448 Q1-A (0 Figma hits). The
    //    /.sage/run-log route keeps its own coverage; there is no renderer surface for it until batch 4
    //    assigns one against frame 05/13.
    expect(container.querySelector('nav[aria-label="主导航"] button[aria-label="运行模式"]')).toBeNull()
  })
})
