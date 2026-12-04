/** @vitest-environment jsdom */
/**
 * T12 read chain: `GET /.sage/state` → `classifyDesktopState` → the knowledge page's DOM.
 *
 * The ten READ rows of `QDR.OBS02.*` render facts that ride the generic state route. Every link
 * of that chain already had its own test — the provider, the client parser, the page — but no
 * test drove all three together. That is the seam this spec closes: a route that answers, a
 * parser that keeps the slot, and a page that paints it, proven in one run.
 *
 * The point is not coverage. It is that "the read exists" and "the user sees it" are two facts,
 * and only a chain-level test can tell them apart.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../src/product/app/desktop/settings/device-preferences.js'
import { DesktopPage } from '../src/product/app/desktop/page.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageFixtureViewState } from '../src/product/view-state.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

const caller = { correlation: 'knowledge-read:one' } as const

const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })

const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable' as const, code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable' as const, code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable' as const, code: null } }),
}

const BASE = {
  baseId: 'kb-chain-1',
  name: '链式验收库',
  scope: 'workspace' as const,
  workspaceRefs: ['w1'],
  documentCount: 3,
  updatedAt: '2026-10-24T00:00:00.000Z',
  path: '/sage/knowledge/bases/kb-chain-1',
}

/** Assemble the real service; `runProjectionRead` is the only test-only seam. The runtime slot
 *  is the first argument, and `matter` stays null — `classifyDesktopState` rejects a fixture
 *  projection on purpose, so the fixture path could never reach a `read`. */
function assemble(): ReturnType<typeof createUnavailableFirstService> {
  return withProjectionReadTestAdmission(createUnavailableFirstService(
    { status: 'ready', message: 'ready', retryable: false },
    {
      readout: () => ({
        visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
        plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
        knowledge: {
          state: 'read',
          bases: [BASE],
          repoWiki: { projects: [{ workspaceId: 'w1', title: '链式项目', status: 'ungenerated' as const, pageCount: 0, cardCount: 0 }] },
        },
        diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
      }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{ workspaceId: 'w1', path: '/w1', title: '链式项目', sessionCount: 0, createdAt: '2026-10-24T00:00:00.000Z', updatedAt: '2026-10-24T00:00:00.000Z' }],
        order: ['w1'], archivedSessions: 0, frames: 0, unapplied: 0,
      }),
    },
  ))
}

/** The whole chain, in one call: a real route request, classified, with the body kept for asserts. */
async function readThroughRoute(): Promise<{ body: unknown, read: DesktopRead }> {
  const response = await handleSageServiceRequest(
    new Request('dsh-app://app/.sage/state', { method: 'GET' }),
    { callerBinding: caller, providers: assemble() },
  )
  expect(response.status).toBe(200)
  const body: unknown = await response.json()
  return { body, read: classifyDesktopState(body) }
}

async function mount(read: DesktopRead): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(DesktopPage, {
      readState: async () => read,
      readBootstrap: unavailableBootstrap,
      preferencesController: inertPreferencesController,
    }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const control = (container: HTMLElement, label: string): HTMLButtonElement => {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button, `control ${label}`).not.toBeNull()
  return button!
}
/** The filter/view buttons carry no `aria-label`; their own text is the only label they have. */
const textButton = (root: HTMLElement, label: string): HTMLButtonElement => {
  const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === label)
  expect(button, `text button ${label}`).not.toBeUndefined()
  return button!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }
const section = (container: HTMLElement, label: string): HTMLElement => {
  const found = container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)
  expect(found, `section ${label}`).not.toBeNull()
  return found!
}

describe('GET /.sage/state reaches the knowledge page DOM (T12 read chain)', () => {
  it('carries a knowledge base from the route response into the rendered list', async () => {
    const { read } = await readThroughRoute()
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    // Link 2: the parser kept the slot rather than dropping it.
    expect(read.readoutKnowledge?.state).toBe('read')

    const container = await mount(read)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    // Link 3: the page paints the row it was handed.
    const rows = page.querySelectorAll('[data-knowledge-base-id]')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.getAttribute('data-knowledge-base-id')).toBe('kb-chain-1')
    expect(page.textContent).toContain('链式验收库')
    expect(page.textContent).not.toContain('还没有知识库')
    expect(page.textContent).not.toContain('知识库服务未接通')
  })

  // B4-03 (ADR-0442 Q3-09): the Repo Wiki tab is gone with its pane. The two cases that drove
  // it tested a feature the product no longer offers, so they are removed rather than blanked.
  // The read-chain they proved (state read -> knowledge DOM) is still proven by the 知识库 cases.
  it('carries the workspace titles into the filter menu from the same response', async () => {
    const { read } = await readThroughRoute()
    const container = await mount(read)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '全部工作区'))
    // The menu's options are the state read's own workspace entries, not a fixture name.
    const menu = page.querySelector('[role="menu"][aria-label="工作区筛选"]')
    expect(menu).not.toBeNull()
    expect(menu!.textContent).toContain('全部工作区')
    expect(menu!.textContent).toContain('链式项目')
  })

  it('offers the state read workspace in the create dialog', async () => {
    const { read } = await readThroughRoute()
    const container = await mount(read)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    await click(control(page, '创建知识库'))
    const dialog = page.querySelector('[role="dialog"][aria-label="创建知识库"]') as HTMLElement
    expect(dialog).not.toBeNull()
    await click(dialog.querySelector('input[aria-label="工作区"]') as HTMLElement)
    await click(dialog.querySelector('button[aria-label="选择工作区"]') as HTMLElement)
    const menu = dialog.querySelector('[role="menu"][aria-label="工作区列表"]')
    expect(menu).not.toBeNull()
    expect(menu!.textContent).toContain('链式项目')
  })

  it('keeps the empty phrase only for a genuinely empty read (negative control)', async () => {
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: false },
      {
        readout: () => ({
          visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
          plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
          knowledge: { state: 'read', bases: [], repoWiki: { projects: [] } },
          diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
        }),
      },
    ))
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/state', { method: 'GET' }),
      { callerBinding: caller, providers },
    )
    const read = classifyDesktopState(await response.json())
    expect(read.kind).toBe('read')
    const container = await mount(read)
    await click(control(container, '知识中心'))
    const page = section(container, '知识中心')
    expect(page.querySelectorAll('[data-knowledge-base-id]')).toHaveLength(0)
    expect(page.textContent).toContain('还没有知识库')
    // The other half of the control: an empty read is not a failed read.
    expect(page.textContent).not.toContain('知识库服务未接通')
  })
})
