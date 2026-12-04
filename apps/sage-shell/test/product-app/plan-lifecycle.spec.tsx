/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MatterSection } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []

async function mountMatterSection(read: DesktopRead) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const currentMatterRef = read.kind === 'read' ? read.session?.context.matterRef : undefined
  await act(async () => {
    root.render(createElement(MatterSection, { state: read, currentMatterRef, refresh: () => {} }))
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

const PLANS_PAYLOAD = {
  plans: {
    state: 'read',
    lastStepRun: null,
    plans: [
      {
        planId: 'plan:draft-1',
        matterRef: 'matter:one',
        title: '待接受方案',
        state: 'draft',
        acceptedAt: null,
        createdAt: '2026-10-31T00:00:00Z',
        steps: [{ stepNo: 1, title: '第一步', readiness: 'ready', readinessNote: '工作区已绑定' }],
      },
      {
        planId: 'plan:accepted-1',
        matterRef: 'matter:one',
        title: '已接受方案',
        state: 'accepted',
        acceptedAt: '2026-10-31T00:01:00Z',
        createdAt: '2026-10-31T00:00:00Z',
        steps: [
          { stepNo: 1, title: '生成架构图', readiness: 'ready', readinessNote: '工作区就绪' },
          { stepNo: 2, title: '部署生产', readiness: 'not-ready', readinessNote: '缺少审批' },
        ],
      },
    ],
  },
}

const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  if (url.endsWith('/.sage/plans') && typeof init?.body === 'string') {
    const parsed = JSON.parse(init.body) as Record<string, unknown>
    if (parsed.action === 'accept') {
      return Response.json({
        state: 'ok',
        planId: String(parsed.planId),
        plans: PLANS_PAYLOAD.plans,
      })
    }
    if (parsed.action === 'prepare-step') {
      return Response.json({
        state: 'prepared',
        planId: String(parsed.planId),
        stepNo: Number(parsed.stepNo),
        card: {
          confirmationId: 'conf:step-1',
          preparedAt: '2026-10-31T00:02:00Z',
          effect: 'not-yet-happened',
          target: { matterRef: 'matter:one', revisionRef: 'revision:one' },
          action: { type: 'plan-step', scope: 'revision' },
          resources: [{ kind: 'execution-environment', state: 'selected', ref: 'workspace:one' }],
          prerequisites: [{ name: 'execution-environment', state: 'met', note: 'environment-chosen' }],
          costEstimate: { state: 'unavailable', note: 'estimate-unavailable' },
        },
      })
    }
  }
  if (url.endsWith('/.sage/matter-admin')) {
    return Response.json({ state: 'settled', status: { state: 'read', entries: [], trail: [], rename: null, batch: null } })
  }
  return Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })
})

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('DesktopPage plan accept, step confirmation card preparation, and batch matter administration', () => {
  // ADR-0448 Q1-A: the plan accept / step confirmation card UI lived on the 运行模式 page (0 Figma hits), retired with it. The plans routes keep their main-process coverage; the renderer surface is re-assigned in batch 4 against frame 04 开工确认卡.

  it('batches matter archive/restore and restores archived rows from the matter administration drawer', async () => {
    const read = classifyDesktopState({
      ...desktopSessionPayload(),
      matterList: {
        state: 'read',
        code: null,
        items: [{
          itemId: 'item:one',
          matterRef: 'matter:one',
          title: '走查事项',
          partition: 'action',
          triggers: [],
          acceptanceCandidateCount: 0,
          lifecycle: 'active',
          updatedAt: '2026-10-31T00:00:00Z',
        }],
        counts: { action: 1, inProgress: 0, acceptance: 0 },
      },
      matterAdmin: {
        state: 'read',
        entries: [{ matterRef: 'matter:two', archivedAt: '2026-10-30T00:00:00Z', ground: 'completed' }],
        trail: [],
        rename: null,
        batch: null,
      },
    })
    // ADR-0587 (WSX-07): global batch archive/restore moved to 全部任务 (desktop-all-tasks.spec.tsx);
    // MatterSection preserves the direct archive/restore/batch admin drawer covered here.
    const container = await mountMatterSection(read)

    await click(control(container, '恢复已归档任务 matter:two'))
    expect(container.textContent).toContain('已提交恢复 matter:two。')

    await click(control(container, '勾选批量事项 matter:one'))
    await click(control(container, '批量归档所选事项'))
    const batchCall = fetcher.mock.calls.filter(([url]) => String(url).endsWith('/.sage/matter-admin')).at(-1)
    expect(JSON.parse(String(batchCall?.[1]?.body))).toEqual({
      action: 'batch',
      operation: 'archive',
      targets: ['matter:one'],
      ground: 'completed',
    })
    expect(container.textContent).toContain('已提交批量归档（完成）。')
  })
})
