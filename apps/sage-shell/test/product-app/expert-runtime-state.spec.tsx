/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState } from '../../src/product/app/desktop/client/client.js'
import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import { EXPERT_RUNTIME_LABEL, expertRuntimeState, type DesktopExpertRoster } from '../../src/product/app/desktop/experts/expert-runtime-state.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { ComposerExpertEntry } from '../../src/product/app/desktop/composer/composer-expert-picker.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const roster: DesktopExpertRoster = {
  observed: true,
  presets: [
    { id: 'agt-001', enabled: true },
    { id: 'mgt-001', enabled: true },
    { id: 'agt-002', enabled: false },
  ],
}

describe('A09 D21 expertRuntimeState classifier', () => {
  it('marks bundle-backed experts runnable only when the observed roster enables the preset', () => {
    expect(expertRuntimeState('AGT-001', roster)).toBe('runnable')
    expect(expertRuntimeState('MGT-001', roster)).toBe('runnable')
    expect(EXPERT_RUNTIME_LABEL.runnable).toBe('可运行')
  })

  it('marks preset rows that are disabled or absent as preset-unavailable', () => {
    expect(expertRuntimeState('AGT-002', roster)).toBe('preset-unavailable')
    expect(expertRuntimeState('AGT-003', roster)).toBe('preset-unavailable')
    expect(EXPERT_RUNTIME_LABEL['preset-unavailable']).toBe('预设未启用')
  })

  it('marks experts without a preset row as catalog-only regardless of roster', () => {
    expect(expertRuntimeState('USR-1234ABCD', roster)).toBe('catalog-only')
    expect(expertRuntimeState('USR-1234ABCD', undefined)).toBe('catalog-only')
    expect(EXPERT_RUNTIME_LABEL['catalog-only']).toBe('仅目录')
  })

  it('never claims runnable on an unobserved or absent roster', () => {
    expect(expertRuntimeState('AGT-001', undefined)).toBe('unverified')
    expect(expertRuntimeState('AGT-001', { observed: false, presets: [] })).toBe('unverified')
    expect(EXPERT_RUNTIME_LABEL.unverified).toBe('未核验')
  })
})

describe('A09 D21 expertRoster state slot', () => {
  it('projects the capability preset roster through classifyDesktopState', async () => {
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: false },
      {
        runtimeEffective: () => ({
          kind: 'observed' as const,
          defaultPresetId: 'standard',
          presets: [
            { id: 'standard', isDefault: true },
            { id: 'agt-001', isDefault: false },
            { id: 'agt-002', isDefault: false, broken: 'failed to import entry.js' },
          ],
        }),
      },
    )
    const payload = await providers.readState().then((response) => response.json())
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.expertRoster).toEqual({
      observed: true,
      presets: [
        { id: 'standard', enabled: true },
        { id: 'agt-001', enabled: true },
        { id: 'agt-002', enabled: false },
      ],
    })
  })

  it('drops a malformed roster slot instead of guessing', async () => {
    const providers = createUnavailableFirstService(
      { status: 'ready', message: 'ready', retryable: false },
      { runtimeEffective: () => undefined },
    )
    const payload = await providers.readState().then((response) => response.json())
    const result = classifyDesktopState(payload)
    expect(result.kind).toBe('read')
    if (result.kind !== 'read') return
    expect(result.expertRoster).toEqual({ observed: false, presets: [] })
  })
})

async function mountFlushed(element: ReturnType<typeof createElement>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

function stubExpertDirectoryFetch() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'read', experts: [], teams: [] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })))
}

describe('A09 D21 expert surfaces carry the runtime marker', () => {
  it('ExpertsPage badges each card from the live roster and marks custom experts catalog-only', async () => {
    stubExpertDirectoryFetch()
    const container = await mountFlushed(createElement(ExpertsPage, { expertRoster: roster }))
    const runnable = container.querySelector('.expert-card[data-expert-id="AGT-001"] [data-runtime-state]')
    expect(runnable?.getAttribute('data-runtime-state')).toBe('runnable')
    expect(runnable?.textContent).toBe('可运行')
    const disabled = container.querySelector('.expert-card[data-expert-id="AGT-002"] [data-runtime-state]')
    expect(disabled?.getAttribute('data-runtime-state')).toBe('preset-unavailable')
    expect(disabled?.textContent).toBe('预设未启用')
  })

  it('ExpertsPage marks a self-built expert catalog-only even with an observed roster', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const body = url === '/.sage/experts'
        ? { state: 'read', experts: [{ expertId: 'USR-1234ABCD', name: '自建甲', role: '分析', duty: '职责', style: '', skills: [], tools: [], knowledge: '', group: null, createdAt: '2026-11-23T00:00:00.000Z', updatedAt: '2026-11-23T00:00:00.000Z' }] }
        : { state: 'read', teams: [] }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const container = await mountFlushed(createElement(ExpertsPage, { expertRoster: roster }))
    const custom = container.querySelector('.expert-card[data-expert-id="USR-1234ABCD"] [data-runtime-state]')
    expect(custom?.getAttribute('data-runtime-state')).toBe('catalog-only')
    expect(custom?.textContent).toBe('仅目录')
  })

  it('composer expert menu annotates each row with the runtime state', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      const body = url === '/.sage/experts'
        ? { state: 'read', experts: [{ expertId: 'USR-1234ABCD', name: '自建甲', role: '分析', duty: '职责', style: '', skills: [], tools: [], knowledge: '', group: null, createdAt: '2026-11-23T00:00:00.000Z', updatedAt: '2026-11-23T00:00:00.000Z' }] }
        : { state: 'read', teams: [] }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const container = await mountFlushed(createElement(ComposerExpertEntry, {
      current: null,
      onPick: () => {},
      open: true,
      onOpenChange: () => {},
      presetRoster: roster,
    }))
    const rowText = (alias: string) => Array.from(container.querySelectorAll('[role="menuitem"]'))
      .find((item) => item.getAttribute('aria-label') === `选择专家 ${alias}`)?.textContent ?? ''
    expect(rowText('衡远')).toContain('可运行')
    expect(rowText('天時')).toContain('可运行')
    expect(rowText('枢衡')).toContain('预设未启用')
    expect(rowText('自建甲')).toContain('仅目录')
  })
})
