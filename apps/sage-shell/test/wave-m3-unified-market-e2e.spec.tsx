/** @vitest-environment jsdom */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot as createDomRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createMarketController } from '../src/main/market/market-controller.js'
import { ExtensionsPage } from '../src/product/app/desktop/page.js'
import type { ExtensionsController, ExtensionsRead } from '../src/product/app/desktop/extensions/extensions-controller.js'

const tempDirs: string[] = []
const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

describe('Wave M3 UI (PM07–PM09, ADR-0533): 4-view unified market (Plugins + Skills) -> 扩展 › 插件 immediate display', () => {
  it('installs a plugin via 4-view market preview->confirm dialog and immediately shows it in 扩展 › 插件', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-m3-ui-'))
    tempDirs.push(root)

    let installs: Array<{ name: string; spec: string; mountId: string; requestedAt: string; state: 'installed' | 'staged'; mountDeclared: boolean }> = []
    let latestJob: Record<string, unknown> | null = null

    const marketController = createMarketController({
      root,
      getActiveProfileDir: () => null,
      getActiveGeneration: () => 'gen-m3',
      installPlugin: async (req) => {
        installs = [...installs, {
          name: req.name,
          spec: req.spec,
          mountId: req.mountId,
          requestedAt: '2026-11-23T04:00:00.000Z',
          state: 'installed',
          mountDeclared: true,
        }]
        latestJob = {
          id: 'job-m3-1', name: req.name, spec: req.spec, mountId: req.mountId,
          phase: 'installed', startedAt: '2026-11-23T04:00:00.000Z', finishedAt: '2026-11-23T04:00:02.000Z',
          generation: 'gen-m3-next', code: null, detail: null, artifactSetDigest: null, pairDrift: false,
        }
        return { state: 'accepted', job: latestJob as never }
      },
      installSkill: async (req) => ({ ok: true, id: req.id }),
      fetchImpl: async (url) => {
        if (url === 'https://registry.npmjs.org/@wxg-prc-cpg/browser-skill-dsh-plugin/latest') {
          return Response.json({
            name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
            version: '0.2.0',
            engines: { dsh: '^0.1.5-rc.3 || ^0.2.0-rc.1' },
            dsh: { bundle: { patch: './cordis.patch.yml' } },
          })
        }
        return Response.json({ items: [] })
      },
    })

    // Wire fetch directly to marketController + install status read
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      const rawUrl = typeof input === 'string' ? input : input.toString()
      const parsed = new URL(rawUrl, 'https://sage.local')
      if (parsed.pathname === '/.sage/extensions/install' && (init?.method ?? 'GET') === 'GET') {
        return Response.json({ state: 'read', job: latestJob, installs })
      }
      if (parsed.pathname === '/.sage/extensions/catalog' && parsed.searchParams.get('v') === '2') {
        if (parsed.searchParams.get('mode') === 'sources') {
          return Response.json(marketController.readSources())
        }
        const page = await marketController.readPage({
          kind: parsed.searchParams.get('kind') === 'skill' ? 'skill' : 'plugin',
          view: parsed.searchParams.get('view') === 'installable' ? 'installable' : 'discover',
          query: parsed.searchParams.get('q') ?? '',
          category: parsed.searchParams.get('category') ?? undefined,
          sourceId: parsed.searchParams.get('sourceId') ?? undefined,
        })
        return Response.json(page)
      }
      if (parsed.pathname === '/.sage/extensions/install' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>
        if (body.action === 'preview') {
          return Response.json(await marketController.previewInstall({ sourceId: String(body.sourceId), itemId: String(body.itemId) }))
        }
        if (body.action === 'confirm') {
          return Response.json(await marketController.confirmInstall(String(body.previewId)))
        }
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    })

    const baseRead: ExtensionsRead = {
      kind: 'read',
      capturedAt: '2026-11-23T04:00:00.000Z',
      runtime: {
        state: 'read',
        entries: [
          { entryId: 'e1', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'active', patchId: 'seller-protocol', readOnlyReason: null },
        ],
      },
      categories: {
        plugins: { state: 'read', count: 0, code: null, items: [] },
        skills: { state: 'read', count: 0, code: null, items: [] },
        connectors: { state: 'read', count: 0, code: null, items: [] },
        agents: { state: 'read', count: 0, code: null, items: [] },
      },
    }
    const controller: ExtensionsController = {
      snapshot: () => ({ read: baseRead }),
      subscribe: () => () => {},
      refresh: async () => baseRead,
    }

    const container = document.createElement('div')
    document.body.append(container)
    const rootNode = createDomRoot(container)
    await act(async () => { rootNode.render(createElement(ExtensionsPage, { controller })) })
    cleanups.push(() => { act(() => rootNode.unmount()); container.remove() })

    expect(container.querySelector('[role="tab"][aria-label="扩展包"]')?.textContent).toContain('4')

    // 1. Open Market -> unified 4-view shell renders (发现 / 可安装 / 已安装 / 来源)
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="市场"]')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    expect(container.querySelector('[role="tablist"][aria-label="市场四视图"]')?.textContent).toContain('发现')
    expect(container.querySelector('[role="tablist"][aria-label="市场四视图"]')?.textContent).toContain('来源')
    expect(container.textContent).toContain('BrowserSkill')

    // 2. Click 安装 BrowserSkill -> preview dialog -> 确认安装
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="安装 BrowserSkill"]')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    expect(container.querySelector('[role="dialog"][aria-label="确认安装扩展"]')?.textContent).toContain('@wxg-prc-cpg/browser-skill-dsh-plugin@0.2.0')

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="确认安装"]')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    expect(container.textContent).toContain('已同步至「扩展 › 扩展包」')

    // 3. Switch to 技能 tab -> same 4-view shell renders curated skills
    await act(async () => { container.querySelector<HTMLButtonElement>('[role="tablist"][aria-label="市场分类"] [role="tab"][aria-label="技能"]')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    expect(container.querySelector('section[aria-label="统一技能市场"]')).not.toBeNull()
    expect(container.textContent).toContain('深入研究')

    // 4. Return to 扩展 › 插件 -> BrowserSkill IMMEDIATELY appears with count 5 & 重启后生效!
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="已安装"]')!.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 40)) })
    await act(async () => { container.querySelector<HTMLButtonElement>('[role="tab"][aria-label="扩展包"]')!.click() })
    expect(container.querySelector('[role="tab"][aria-label="扩展包"]')?.textContent).toContain('5')
    expect(container.textContent).toContain('社区已安装插件 · 1 项')
    expect(container.textContent).toContain('BrowserSkill')
    expect(container.textContent).toContain('已安装 · 重启后生效')
  })
})
