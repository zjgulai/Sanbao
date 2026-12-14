/** @vitest-environment jsdom */
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopWorkspaceEntry } from '../../src/product/app/desktop/client/client.js'
import { StorefrontDraftSection } from '../../src/product/app/desktop/workspace/storefront-draft-section.js'
import { WorkspaceDetailView } from '../../src/product/app/desktop/workspace/workspace-detail-view.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const gateBlocked = {
  status: 'BLOCKED_VETO' as const,
  publishLocked: true,
  continuityPassed: true,
  compliancePassed: false,
  violations: [{
    gateId: 'P0_MATERNAL_MEDICAL_THERAPEUTIC',
    gateGroup: 'p0_compliance' as const,
    categoryZh: '母婴与医疗疾病疗效违禁宣称',
    field: 'claimsText',
    offendingSegment: 'cures mastitis',
    guidanceZh: '消费级母婴产品严禁宣称治疗乳腺炎、预防感染或未经核实的 FDA Approved 医疗资质。',
  }],
}
const gatePass = { status: 'PASS' as const, publishLocked: false, continuityPassed: true, compliancePassed: true, violations: [] }

const previewOutcome = (workspaceId: string, gate: typeof gateBlocked | typeof gatePass) => ({
  state: 'preview' as const,
  workspaceId,
  skuLabel: 'PUMP-EU-02',
  marketLabel: 'EU',
  priceSummary: 'EUR 129.00',
  buildSha256: 'b'.repeat(64),
  srcDoc: '<!doctype html><html><head></head><body>Draft landing</body></html>',
  gate,
  publishable: gate.status === 'PASS',
})

describe('T6-5 workspace storefront pane wired into the real workspace page', () => {
  it('renders BLOCKED_VETO preview with a locked publish button and offending medical segment', async () => {
    const fetchMock = vi.fn(async () => Response.json(previewOutcome('ws-eu', gateBlocked)))
    vi.stubGlobal('fetch', fetchMock)
    const dom = mountElement(createElement(StorefrontDraftSection, { workspaceId: 'ws-eu' }))
    await act(async () => { await Promise.resolve() })
    const pane = dom.querySelector<HTMLElement>('.sage-business-canvas-storefront-pane')
    expect(pane).not.toBeNull()
    expect(pane?.getAttribute('data-gate-status')).toBe('BLOCKED_VETO')
    expect(pane?.getAttribute('data-publish-locked')).toBe('true')
    expect(pane?.textContent).toContain('cures mastitis')
    const publish = pane?.querySelector<HTMLButtonElement>('button[data-action="publish-storefront-draft"]')
    expect(publish?.disabled).toBe(true)
    const iframe = dom.querySelector<HTMLIFrameElement>('iframe.sage-business-canvas-iframe')
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(fetchMock).toHaveBeenCalledWith('/.sage/workspace/storefront', expect.objectContaining({ method: 'POST' }))
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>
    expect(sent).toEqual({ action: 'preview', workspaceId: 'ws-eu' })
  })

  it('publishes a PASS draft through the real route and shows the returned preview URL', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (body.action === 'publish') {
        return Response.json({
          state: 'published',
          workspaceId: 'ws-ok',
          channel: 'static-preview-webhook',
          previewUrl: 'https://preview.example.test/p/1',
          buildSha256: 'c'.repeat(64),
          auditEventId: 'evt-1',
          gate: gatePass,
        })
      }
      return Response.json(previewOutcome('ws-ok', gatePass))
    })
    vi.stubGlobal('fetch', fetchMock)
    const dom = mountElement(createElement(StorefrontDraftSection, { workspaceId: 'ws-ok' }))
    await act(async () => { await Promise.resolve() })
    const publish = dom.querySelector<HTMLButtonElement>('button[data-action="publish-storefront-draft"]')
    expect(publish?.disabled).toBe(false)
    await act(async () => {
      publish!.click()
      await Promise.resolve()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const sent = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>
    expect(sent).toEqual({ action: 'publish', workspaceId: 'ws-ok', humanApproved: true })
    expect(dom.textContent).toContain('已生成草稿预览地址')
    expect(dom.textContent).toContain('账本回执')
  })

  it('mounts the storefront pane inside WorkspaceDetailView files tab when workspaceId is wired', async () => {
    const entry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-eu',
      path: '/Users/demo/eu',
      title: 'EU Store',
      sessionCount: 1,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/workspace/storefront') return Response.json(previewOutcome('ws-eu', gatePass))
      return Response.json({ state: 'unavailable', reason: 'not-stubbed' })
    }))
    const dom = mountElement(createElement(WorkspaceDetailView, {
      entry,
      activeTab: 'files',
      onSelectTab: vi.fn(),
      onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(),
      onEditWorkspace: vi.fn(),
      onRemoveWorkspace: vi.fn(),
      matterList: { state: 'read', code: null, counts: { action: 0, inProgress: 0, acceptance: 0 }, items: [] },
      onOpenMatter: vi.fn(),
      listFiles: async () => ({ state: 'read', entries: [], truncated: false }),
    }))
    await act(async () => { await Promise.resolve() })
    expect(dom.querySelector('.ws-files-panel .sage-business-canvas-storefront-pane')).not.toBeNull()
    expect(dom.querySelector('[data-storefront-draft-workspace="ws-eu"]')).not.toBeNull()
  })
})
