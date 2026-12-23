/** @vitest-environment jsdom */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isReservedSystemPatchId, readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { updateRuntimeCapabilities } from '../src/main/runtime/runtime-capabilities-store.js'
import { buildPluginInventoryProjection } from '../src/product/plugin-inventory-projection.js'
import { ExtensionsPage } from '../src/product/app/desktop/page.js'
import type { ExtensionsController, ExtensionsRead } from '../src/product/app/desktop/extensions/extensions-controller.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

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

function stubController(read: ExtensionsRead): ExtensionsController {
  return {
    snapshot: () => ({ read }),
    subscribe: () => () => {},
    refresh: async () => read,
  }
}

describe('Wave M1 (PM01–PM03, ADR-0531): patch namespace isolation + three-layer plugin projection + rebuilt UI', () => {
  it('PM01: filters mcp-client-* and runtime capability rows out of readExtensionsUserLayer().entries.plugins while preserving coexistence', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-m1-pm01-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    // Seed an MCP row + runtime capability rows + a real community plugin row
    writeFileSync(join(paths.root, LOCAL_PATCH_FILE), JSON.stringify([
      { insert: [{ id: 'mcp-client-github', name: '@deepseek-ai/dsh-mcp-client' }] },
      { insert: [{ id: 'sandbox-policy', name: '@deepseek-ai/dsh-sandbox-policy' }] },
      { insert: [{ id: 'worktree', name: '@deepseek-ai/dsh-experimental-worktree' }] },
      { insert: [{ id: 'tool-worktree', name: '@deepseek-ai/dsh-experimental-tool-worktree' }] },
      { insert: [{ id: 'nexscope', name: '@nexscope/dsh-nexscope', version: '0.5.0' }] },
    ], null, 2))

    expect(isReservedSystemPatchId('mcp-client-github')).toBe(true)
    expect(isReservedSystemPatchId('sandbox-policy')).toBe(true)
    expect(isReservedSystemPatchId('nexscope')).toBe(false)

    // Read returns ONLY the community plugin row — zero system/MCP leakage
    const read = readExtensionsUserLayer(paths)
    expect(read.entries.plugins).toEqual({
      state: 'read',
      items: [{ id: 'nexscope', displayName: '@nexscope/dsh-nexscope', version: '0.5.0', origin: 'user' }],
    })

    // Writing a reserved system id through plugins category is refused
    expect(writeExtensionsCategoryLayer(paths, 'plugins', [{ id: 'sandbox-policy', name: 'spoof' }])).toBe(false)
    expect(writeExtensionsCategoryLayer(paths, 'plugins', [{ id: 'mcp-client-evil', name: 'spoof' }])).toBe(false)

    // Writing a real plugin preserves existing MCP & capability rows verbatim
    expect(writeExtensionsCategoryLayer(paths, 'plugins', [{ id: 'browser-skill', name: '@wxg-prc-cpg/browser-skill-dsh-plugin' }])).toBe(true)
    const rawAfterPlugin = readFileSync(join(paths.root, LOCAL_PATCH_FILE), 'utf8')
    expect(rawAfterPlugin).toContain('mcp-client-github')
    expect(rawAfterPlugin).toContain('sandbox-policy')
    expect(rawAfterPlugin).toContain('browser-skill')

    // Updating runtime capabilities preserves both community plugins and MCP rows
    const applied = await updateRuntimeCapabilities(paths, { worktreeIsolationEnabled: true }, async ({ writePatch }) =>
      (writePatch() ? { kind: 'applied' as const, generation: 'gen-pm01' } : { kind: 'refused' as const, code: 'remint-patch-write-failed' }))
    expect(applied.ok).toBe(true)
    const rawAfterCap = readFileSync(join(paths.root, LOCAL_PATCH_FILE), 'utf8')
    expect(rawAfterCap).toContain('mcp-client-github')
    expect(rawAfterCap).toContain('nexscope')
    expect(rawAfterCap).toContain('browser-skill')
  })

  it('PM02: folds 4 Tier-0 preinstalled plugins plus community installing/pending-restart/active/disabled/error states truthfully', () => {
    const projection = buildPluginInventoryProjection({
      runtime: {
        state: 'read',
        entries: [
          { entryId: 'e1', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'active', patchId: 'seller-protocol', readOnlyReason: null },
          { entryId: 'e2', moduleName: '@deepseek-ai/dsh-experimental-translator', enabled: false, fiberPhase: 'disposed', patchId: 'translator', readOnlyReason: null },
        ],
      },
      installStatus: {
        kind: 'read',
        job: {
          id: 'job-1',
          name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
          spec: '0.2.0',
          mountId: 'browser-skill',
          phase: 'installed',
          startedAt: '2026-11-23T00:00:00.000Z',
          finishedAt: '2026-11-23T00:00:05.000Z',
          generation: 'gen-browser-skill',
          code: null,
          detail: null,
          artifactSetDigest: null,
          pairDrift: false,
        },
        installs: [
          { name: '@wxg-prc-cpg/browser-skill-dsh-plugin', spec: '0.2.0', mountId: 'browser-skill', requestedAt: '2026-11-23T00:00:00.000Z', state: 'installed', mountDeclared: true },
        ],
      },
    })

    expect(projection.preinstalled).toHaveLength(4)
    expect(projection.preinstalled.find((p) => p.id === 'seller-protocol')?.lifecycleState).toBe('active')
    expect(projection.preinstalled.find((p) => p.id === 'translator')?.lifecycleState).toBe('disabled')
    expect(projection.preinstalled.find((p) => p.id === 'office-kit')?.lifecycleState).toBe('builtin-ready')
    expect(projection.preinstalled.find((p) => p.id === 'sage-commerce-operators')?.lifecycleState).toBe('builtin-ready')

    expect(projection.community).toHaveLength(1)
    expect(projection.community[0]).toMatchObject({
      id: 'browser-skill',
      displayName: 'BrowserSkill',
      lifecycleState: 'installed-pending-restart',
      generation: 'gen-browser-skill',
    })
    expect(projection.totalCount).toBe(5)
    expect(projection.pendingRestartCount).toBe(1)
  })

  it('PM03: renders 4 preinstalled + newly installed community plugin in 扩展 › 插件 with real count and opens detail view', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/.sage/extensions/install')) {
        return Response.json({
          state: 'read',
          job: null,
          installs: [{
            name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
            spec: '0.2.0',
            mountId: 'browser-skill',
            requestedAt: '2026-11-23T00:00:00.000Z',
            state: 'installed',
            mountDeclared: true,
          }],
        })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const read: ExtensionsRead = {
      kind: 'read',
      capturedAt: '2026-11-23T03:00:00.000Z',
      runtime: {
        state: 'read',
        entries: [
          { entryId: 'e1', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'active', patchId: 'seller-protocol', readOnlyReason: null },
        ],
      },
      categories: {
        plugins: { state: 'read', count: 1, code: null, items: [{ id: 'browser-skill', displayName: '@wxg-prc-cpg/browser-skill-dsh-plugin', version: '0.2.0', origin: 'user' }] },
        skills: { state: 'read', count: 0, code: null, items: [] },
        connectors: { state: 'read', count: 0, code: null, items: [] },
        agents: { state: 'read', count: 0, code: null, items: [] },
      },
    }

    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(ExtensionsPage, { controller: stubController(read) })) })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })

    const pluginsTab = container.querySelector<HTMLButtonElement>('[role="tab"][aria-label="扩展包"]')!
    expect(pluginsTab.textContent).toContain('5')
    expect(container.textContent).toContain('预装与官方插件 · 4 项')
    expect(container.textContent).toContain('Seller Protocol')
    expect(container.textContent).toContain('Office 套件')
    expect(container.textContent).toContain('跨境确定性核算算子')
    expect(container.textContent).toContain('社区已安装插件 · 1 项')
    expect(container.textContent).toContain('BrowserSkill')
    expect(container.textContent).toContain('已安装 · 重启后生效')
    expect(container.textContent).not.toContain('插件安装链（落盘、校验、装载）尚未建立')

    // Open plugin detail view
    const detailBtn = container.querySelector<HTMLButtonElement>('button[aria-label="查看 Seller Protocol 详情"]')!
    await act(async () => { detailBtn.click() })
    expect(container.textContent).toContain('19 项亚马逊运营技能')
    expect(container.textContent).toContain('dsh-plugin-seller-protocol')
  })
})
