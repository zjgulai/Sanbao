import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createMarketController } from '../src/main/market/market-controller.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('Wave M3 routes (PM07, ADR-0533): GET /.sage/extensions/catalog?v=2 & POST /.sage/extensions/install {action}', () => {
  it('routes v2 catalog pages, source mutations, and two-phase preview->confirm through local-system admission', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-m3-routes-'))
    tempDirs.push(root)

    const marketController = createMarketController({
      root,
      getActiveProfileDir: () => null,
      getActiveGeneration: () => 'gen-m3',
      installPlugin: async (req) => ({
        state: 'accepted',
        job: {
          id: 'job-r1', name: req.name, spec: req.spec, mountId: req.mountId,
          phase: 'installed', startedAt: '2026-11-23T04:00:00.000Z', finishedAt: '2026-11-23T04:00:01.000Z',
          generation: 'gen-m3-next', code: null, detail: null, artifactSetDigest: null, pairDrift: false,
        },
      }),
      installSkill: async (req) => ({ ok: true, id: req.id }),
      // PM11 (ADR-0534): lifecycle ports — the runner must reach them through the
      // same admitted write kernel; absent ports would answer unavailable instead.
      togglePlugin: async (req) => ({ state: 'saved', name: req.name, enabled: false }),
      checkPluginUpdate: async (req) => ({ state: 'read', name: req.name, updatable: true, latestVersion: '1.4.0' }),
      updatePlugin: async (req) => ({
        state: 'accepted',
        job: {
          id: 'job-u1', name: req.name, spec: '1.4.0', mountId: req.name,
          phase: 'running', startedAt: '2026-11-23T04:00:00.000Z', finishedAt: null,
          generation: null, code: null, detail: null, artifactSetDigest: null, pairDrift: null,
        },
      }),
      uninstallPlugin: async (req) => ({
        state: 'refused',
        code: 'plugin-readonly',
      }),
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

    const caller = { correlation: 'corr-m3-routes', origin: 'dsh-app://sage', webContentsId: 1 } as never
    const providers = createSageAppServiceProviders({
      vault: { status: () => 'unlocked' } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 9 }) as never,
      marketController,
    })

    const call = (path: string, init?: RequestInit) =>
      handleSageServiceRequest(new Request(`dsh-app://sage${path}`, init), { providers, callerBinding: caller })

    // 1. Read v2 sources & discover page
    const sourcesRes = await call('/.sage/extensions/catalog?v=2&mode=sources')
    expect(sourcesRes.status).toBe(200)
    const sourcesJson = await sourcesRes.json() as { state: string; config: { sources: unknown[] } }
    expect(sourcesJson.state).toBe('read')
    expect(sourcesJson.config.sources.length).toBeGreaterThanOrEqual(7)

    const pageRes = await call('/.sage/extensions/catalog?v=2&mode=page&kind=plugin&view=discover')
    const pageJson = await pageRes.json() as { state: string; items: Array<{ id: string }> }
    expect(pageJson.state).toBe('read')
    expect(pageJson.items.some((i) => i.id === 'browser-skill')).toBe(true)

    // 2. Preview -> Confirm via POST /.sage/extensions/install
    const prevRes = await call('/.sage/extensions/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'preview', sourceId: 'sage-curated-plugins', itemId: 'browser-skill' }),
    })
    const prevJson = await prevRes.json() as { ok: boolean; preview: { previewId: string; resolvedVersion: string } }
    expect(prevJson.ok).toBe(true)
    expect(prevJson.preview.resolvedVersion).toBe('0.2.0')

    const confRes = await call('/.sage/extensions/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'confirm', previewId: prevJson.preview.previewId }),
    })
    const confJson = await confRes.json() as { state: string; kind: string }
    expect(confJson).toMatchObject({ state: 'accepted', kind: 'plugin' })

    // 3. PM11 lifecycle actions ride the same endpoint + admitted write kernel.
    const lifecycle = async (payload: Record<string, unknown>) => {
      const res = await call('/.sage/extensions/install', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return { status: res.status, body: await res.json() as Record<string, unknown> }
    }
    expect(await lifecycle({ action: 'toggle', name: 'dsh-read-url' }))
      .toMatchObject({ status: 200, body: { state: 'saved', enabled: false } })
    expect(await lifecycle({ action: 'check-update', name: 'dsh-read-url' }))
      .toMatchObject({ status: 200, body: { state: 'read', updatable: true } })
    expect(await lifecycle({ action: 'update', name: 'dsh-read-url' }))
      .toMatchObject({ status: 200, body: { state: 'accepted' } })
    expect(await lifecycle({ action: 'uninstall', name: 'dsh-plugin-seller-protocol' }))
      .toMatchObject({ status: 200, body: { state: 'refused', code: 'plugin-readonly' } })
    // Extra keys still fail closed — the grammar is closed, not fuzzy.
    expect(await lifecycle({ action: 'toggle', name: 'x', extra: 1 }))
      .toMatchObject({ status: 400 })

    // 4. Invalid v2 action rejected with 400 invalid-plugin-install
    const badRes = await call('/.sage/extensions/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'unknown-op', foo: 'bar' }),
    })
    expect(badRes.status).toBe(400)
  })
})
