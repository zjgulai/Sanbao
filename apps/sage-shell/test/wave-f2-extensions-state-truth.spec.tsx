/** @vitest-environment jsdom */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPluginInstallStore } from '../src/main/extensions/plugin-install.js'
import type { ExtensionsController, ExtensionsRead } from '../src/product/app/desktop/extensions/extensions-controller.js'
import { LIFECYCLE_LABEL } from '../src/product/app/desktop/extensions/installed-plugins-section.js'
import { ExtensionsPage } from '../src/product/app/desktop/page.js'
import { buildPluginInventoryProjection } from '../src/product/plugin-inventory-projection.js'
import { ensureSageDirectoriesSync, resolveSagePaths, type SagePaths } from '../src/profile/paths.js'
import { writePluginInstallLedger } from '../src/profile/plugin-generation-inputs.js'

const tempDirs: string[] = []
const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  window.name = ''
  vi.unstubAllGlobals()
})

function makeIsolatedPaths(prefix: string): SagePaths {
  const base = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(base)
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'sage-root') })
  ensureSageDirectoriesSync(paths)
  return paths
}

function stubExtensionsController(read: ExtensionsRead): ExtensionsController {
  return {
    snapshot: () => ({ read }),
    subscribe: () => () => {},
    refresh: async () => read,
  }
}

describe('TKT-F2-01 (ADR-0699): extension disable/uninstall state projection truth', () => {
  it('distinguishes 已启用, 待重启生效 (disable/uninstall pending restart), and 已卸载 without sessionStorage ghost resurrection', async () => {
    // 1. Plugin projection truth across active -> disabled-pending-restart -> uninstalled-pending-restart -> uninstalled
    const activeProj = buildPluginInventoryProjection({
      runtime: {
        state: 'read',
        entries: [{ entryId: 'e-nx', moduleName: '@nexscope/dsh-nexscope', enabled: true, fiberPhase: 'active', patchId: 'nexscope', readOnlyReason: null }],
      },
      declaredPlugins: [{ id: 'nexscope', displayName: '@nexscope/dsh-nexscope', version: '0.5.0', origin: 'user' }],
      installStatus: {
        kind: 'read',
        job: null,
        installs: [{ name: '@nexscope/dsh-nexscope', spec: '0.5.0', mountId: 'nexscope', requestedAt: '2026-12-20T00:00:00.000Z', state: 'installed', mountDeclared: true }],
      },
    })
    expect(activeProj.community[0]?.lifecycleState).toBe('active')
    expect(LIFECYCLE_LABEL[activeProj.community[0]!.lifecycleState]).toBe('已启用')
    expect(activeProj.pendingRestartCount).toBe(0)

    // User toggles plugin OFF while old runtime still has liveRow.enabled = true -> disabled-pending-restart (`待重启生效`)
    const disabledPendingProj = buildPluginInventoryProjection({
      runtime: {
        state: 'read',
        entries: [{ entryId: 'e-nx', moduleName: '@nexscope/dsh-nexscope', enabled: true, fiberPhase: 'active', patchId: 'nexscope', readOnlyReason: null }],
      },
      declaredPlugins: [],
      installStatus: {
        kind: 'read',
        job: null,
        installs: [{ name: '@nexscope/dsh-nexscope', spec: '0.5.0', mountId: 'nexscope', requestedAt: '2026-12-20T00:00:00.000Z', state: 'installed', mountDeclared: false }],
      },
    })
    expect(disabledPendingProj.community[0]?.lifecycleState).toBe('disabled-pending-restart')
    expect(LIFECYCLE_LABEL[disabledPendingProj.community[0]!.lifecycleState]).toBe('待重启生效')
    expect(disabledPendingProj.pendingRestartCount).toBe(1)

    // Real createPluginInstallStore.uninstall stamps detail='uninstalled' so projection never misreports uninstalled job as active/installed
    const paths = makeIsolatedPaths('sage-f2-uninstall-')
    await writePluginInstallLedger(paths.root, [
      { name: '@nexscope/dsh-nexscope', spec: '0.5.0', mountId: 'nexscope', requestedAt: '2026-12-20T00:00:00.000Z' },
    ])
    writeFileSync(join(paths.root, 'cordis.local.patch.yml'), JSON.stringify([{ insert: [{ id: 'nexscope', name: '@nexscope/dsh-nexscope' }] }], null, 2))
    const store = createPluginInstallStore({
      paths,
      packaged: false,
      seedDir: join(paths.root, 'seed'),
      shellRoot: paths.root,
      now: () => '2026-12-20T01:00:00.000Z',
      activeDependencySpecs: async () => ({}),
      materialize: async () => ({
        generation: 'gen-after-uninstall',
        profileDir: join(paths.generationsDir, 'gen-after-uninstall'),
        hostEntry: join(paths.generationsDir, 'gen-after-uninstall', 'sage-host', 'host', 'index.js'),
        overlay: join(paths.generationsDir, 'gen-after-uninstall', 'sage-host', 'shell.cordis.patch.yml'),
        manifestSha256: '0'.repeat(64),
        artifactSetDigest: `sha256:${'1'.repeat(64)}`,
        artifactAttestationDigest: `sha256:${'2'.repeat(64)}`,
        installed: true,
      }),
    })
    const uninstallAccepted = await store.uninstall({ name: '@nexscope/dsh-nexscope' })
    expect(uninstallAccepted.state).toBe('accepted')
    await new Promise((r) => setTimeout(r, 20))
    const statusAfterUninstall = await store.status()
    expect(statusAfterUninstall.state).toBe('read')
    if (statusAfterUninstall.state !== 'read') return
    expect(statusAfterUninstall.job?.detail).toBe('uninstalled')

    // Before restart (liveRow still present) -> uninstalled-pending-restart (`待重启生效`)
    const uninstallPendingProj = buildPluginInventoryProjection({
      runtime: {
        state: 'read',
        entries: [{ entryId: 'e-nx', moduleName: '@nexscope/dsh-nexscope', enabled: true, fiberPhase: 'active', patchId: 'nexscope', readOnlyReason: null }],
      },
      declaredPlugins: [],
      installStatus: { kind: 'read', job: statusAfterUninstall.job, installs: statusAfterUninstall.installs },
    })
    expect(uninstallPendingProj.community[0]?.lifecycleState).toBe('uninstalled-pending-restart')
    expect(LIFECYCLE_LABEL[uninstallPendingProj.community[0]!.lifecycleState]).toBe('待重启生效')
    expect(uninstallPendingProj.pendingRestartCount).toBe(1)

    // After restart / not in live runtime -> uninstalled (`已卸载`), removed from community installed list!
    const uninstalledCleanProj = buildPluginInventoryProjection({
      runtime: { state: 'read', entries: [] },
      declaredPlugins: [],
      installStatus: { kind: 'read', job: statusAfterUninstall.job, installs: statusAfterUninstall.installs },
    })
    expect(uninstalledCleanProj.community).toHaveLength(0)
    expect(uninstalledCleanProj.uninstalled?.[0]?.lifecycleState).toBe('uninstalled')
    expect(LIFECYCLE_LABEL[uninstalledCleanProj.uninstalled![0]!.lifecycleState]).toBe('已卸载')

    // 2. extensions-page-sections.tsx sessionStorage fix:
    // - Stale ghost skill in window.name session bag MUST NOT resurrect when activeCategory.state === 'read' has []
    // - Persisted disk skill in activeCategory.items MUST be removable even when window.name is empty
    window.name = `sage-settings-session:${JSON.stringify({
      sageLocalExtensions: { 技能: [{ id: 'ghost-uninstalled-skill', displayName: '幽灵残留技能', version: '0.1.0', origin: 'user' }] },
    })}`
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', servers: [] })))
    const verifiedStoreRead: ExtensionsRead = {
      kind: 'read',
      capturedAt: '2026-12-20T02:00:00.000Z',
      runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
      categories: {
        plugins: { state: 'read', count: 0, code: null, items: [] },
        skills: { state: 'read', count: 1, code: null, items: [{ id: 'persisted-disk-skill', displayName: '磁盘已装技能', version: '1.0.0', origin: 'user' }] },
        connectors: { state: 'read', count: 0, code: null, items: [] },
        agents: { state: 'read', count: 0, code: null, items: [] },
      },
    }
    const pageContainer = document.createElement('div')
    document.body.append(pageContainer)
    const pageRoot = createRoot(pageContainer)
    await act(async () => {
      pageRoot.render(createElement(ExtensionsPage, { controller: stubExtensionsController(verifiedStoreRead), initialTab: '技能' }))
    })
    cleanups.push(() => { act(() => pageRoot.unmount()); pageContainer.remove() })

    expect(pageContainer.querySelector('article[data-extension-id="ghost-uninstalled-skill"]')).toBeNull()
    const persistedCard = pageContainer.querySelector('article[data-extension-id="persisted-disk-skill"]')
    expect(persistedCard).not.toBeNull()
    expect(persistedCard?.textContent).toContain('已启用')
    expect(persistedCard?.querySelector('button[aria-label="移除扩展 磁盘已装技能"]')).not.toBeNull()
  })
})
