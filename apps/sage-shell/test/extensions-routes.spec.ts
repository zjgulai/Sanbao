/** P04 wave (2026-10-21): the `/.sage/extensions` local extensions store — GET only.
 *
 * The store reads exactly one home: the instance-local patch layer `cordis.local.patch.yml`
 * under the Sage root (ADR-0162 D3). This spec drives the REAL reader through the REAL route
 * so the empty/unavailable discipline is proven at both ends: missing-or-empty reads as a true
 * zero, readable declarations read as items, and every unrecognized shape fails closed under
 * its own named code — never as a guessed empty.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { createPluginCatalogReader } from '../src/main/extensions/plugin-catalog.js'
import { createPluginInstallStore } from '../src/main/extensions/plugin-install.js'

const caller = { correlation: 'extensions:one' } as const

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

/** A Sage root whose user layer can be written per case; the reader only needs `root`. */
async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-extensions-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

function assembleExtensionsProviders(root: string): ReturnType<typeof createUnavailableFirstService> {
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
    extensions: () => readExtensionsUserLayer({ root } as never),
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  init: RequestInit = {},
  callerBinding: typeof caller | null = caller,
) {
  return handleSageServiceRequest(
    new Request('dsh-app://app/.sage/extensions', init),
    { callerBinding, providers },
  )
}

type Categories = Record<string, { state: string, code?: string, count?: number, items?: unknown[] }>

async function readCategories(root: string): Promise<Categories> {
  const response = await call(assembleExtensionsProviders(root))
  expect(response.status).toBe(200)
  const body = await response.json() as { state?: string, capturedAt?: string, entries?: Categories }
  expect(body.state).toBe('read')
  expect(typeof body.capturedAt).toBe('string')
  return body.entries ?? {}
}

describe('GET /.sage/extensions — admission and method discipline', () => {
  it('denies an unverified caller', async () => {
    const response = await call(assembleExtensionsProviders(await freshRoot()), {}, null)
    expect(response.status).toBe(403)
  })

  it('rejects methods outside GET', async () => {
    const response = await call(assembleExtensionsProviders(await freshRoot()), { method: 'POST' })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toContain('GET')
  })

  it('answers the route-specific stable denial while the provider is absent', async () => {
    const response = await call(createUnavailableFirstService(null))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json() as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['code', 'correlation', 'retryable', 'stage'])
    expect(body).toMatchObject({
      code: 'extensions-store-unavailable',
      stage: 'local-system',
      retryable: true,
    })
  })
})

describe('the runtime inventory fold rides the read DTO as its own fact', () => {
  it('projects the host pluginManager rows when the port is wired', async () => {
    const root = await freshRoot()
    const service = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      extensions: () => readExtensionsUserLayer({ root } as never),
      pluginInventory: async () => ({
        state: 'read' as const,
        entries: [
          { entryId: 'loader:dsh-plugin-seller-protocol', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'ready', patchId: null, readOnlyReason: null },
        ],
      }),
    })
    const response = await call(service)
    expect(response.status).toBe(200)
    const body = await response.json() as { state?: string, runtime?: unknown }
    expect(body.state).toBe('read')
    expect(body.runtime).toEqual({
      state: 'read',
      entries: [
        { entryId: 'loader:dsh-plugin-seller-protocol', moduleName: 'dsh-plugin-seller-protocol', enabled: true, fiberPhase: 'ready', patchId: null, readOnlyReason: null },
      ],
    })
  })

  it('answers a named unavailable fold, never a false read, when the port is absent or refuses', async () => {
    const body1 = await (await call(assembleExtensionsProviders(await freshRoot()))).json() as { state?: string, runtime?: { state: string, code: string } }
    expect(body1.state).toBe('read')
    expect(body1.runtime).toEqual({ state: 'unavailable', code: 'plugin-inventory-unavailable' })

    const root = await freshRoot()
    const refusing = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      extensions: () => readExtensionsUserLayer({ root } as never),
      pluginInventory: async () => ({ state: 'unavailable' as const, code: 'bridge-provider-unavailable' }),
    })
    const body2 = await (await call(refusing)).json() as { state?: string, runtime?: { state: string, code: string } }
    expect(body2.state).toBe('read')
    expect(body2.runtime).toEqual({ state: 'unavailable', code: 'bridge-provider-unavailable' })
  })
})

describe('the plugins home and every optional category layer read a missing file as a true zero', () => {
  it('reads a missing user layer as a true zero across plugins, skills, connectors, and agents', async () => {
    const categories = await readCategories(await freshRoot())
    expect(categories.plugins).toEqual({ state: 'read', items: [] })
    expect(categories.skills).toEqual({ state: 'read', items: [] })
    expect(categories.connectors).toEqual({ state: 'read', items: [] })
    expect(categories.agents).toEqual({ state: 'read', items: [] })
  })

  it('reads a comments-only or empty-array user layer as the same true zero', async () => {
    for (const content of ['# 用户层：P1 留空。\n[]\n', '\n', '[]']) {
      const root = await freshRoot()
      await writeFile(join(root, 'cordis.local.patch.yml'), content)
      const categories = await readCategories(root)
      expect(categories.plugins).toEqual({ state: 'read', items: [] })
    }
  })

  it('reads declared insert-wrapped entries as items, never as an error', async () => {
    const root = await freshRoot()
    await writeFile(join(root, 'cordis.local.patch.yml'), JSON.stringify([
      { insert: [{ id: 'sanbao-fixture-plugin', name: 'Fixture Plugin', version: '1.0.0' }] },
      { insert: [{ id: 'second-plugin' }] },
    ]))
    const categories = await readCategories(root)
    expect(categories.plugins).toEqual({
      state: 'read',
      items: [
        { id: 'sanbao-fixture-plugin', displayName: 'Fixture Plugin', version: '1.0.0', origin: 'user' },
        { id: 'second-plugin', displayName: 'second-plugin', version: '', origin: 'user' },
      ],
    })
  })

  it('fails closed with its own name when the content is not parseable (negative control)', async () => {
    const root = await freshRoot()
    await writeFile(join(root, 'cordis.local.patch.yml'), 'plugins:\n  - id: yaml-form\n')
    const categories = await readCategories(root)
    expect(categories.plugins).toEqual({ state: 'unavailable', code: 'extensions-plugins-unparseable' })
  })

  it('fails closed with its own name when the structure is not a declaration list (negative control)', async () => {
    for (const content of ['{"plugins": []}', '[3]', '[{"config": {}}]']) {
      const root = await freshRoot()
      await writeFile(join(root, 'cordis.local.patch.yml'), content)
      const categories = await readCategories(root)
      expect(categories.plugins).toEqual({ state: 'unavailable', code: 'extensions-plugins-unsupported-shape' })
    }
  })

  it('rejects invalid UTF-8 bytes as extensions-plugins-unreadable instead of decoding with replacement characters (ADR-0426 D5)', async () => {
    const root = await freshRoot()
    const raw = Buffer.concat([Buffer.from('[{"id":"plugin-1","name":"'), Buffer.from([0xff]), Buffer.from('"}]')])
    await writeFile(join(root, 'cordis.local.patch.yml'), raw)
    const categories = await readCategories(root)
    expect(categories.plugins).toEqual({ state: 'unavailable', code: 'extensions-plugins-unreadable' })

    const commentRoot = await freshRoot()
    const commentRaw = Buffer.concat([Buffer.from('# '), Buffer.from([0xff]), Buffer.from('\n[]\n')])
    await writeFile(join(commentRoot, 'cordis.local.patch.yml'), commentRaw)
    const commentCategories = await readCategories(commentRoot)
    expect(commentCategories.plugins).toEqual({ state: 'unavailable', code: 'extensions-plugins-unreadable' })
  })

  it('writes and reads back connectors (MCP), skills, and agents declarations atomically (Stage 2)', async () => {
    const root = await freshRoot()
    expect(writeExtensionsCategoryLayer({ root } as never, 'connectors', [{ id: 'mcp:shopify_admin', name: 'Shopify Admin MCP', version: '1.2.0' }])).toBe(true)
    expect(writeExtensionsCategoryLayer({ root } as never, 'skills', [{ id: '1688-sourcing', name: '1688 采购比价', version: '1.0.0' }])).toBe(true)
    expect(writeExtensionsCategoryLayer({ root } as never, 'agents', [{ id: 'agt-015', name: '采购比价专家', version: '2.0.0' }])).toBe(true)

    const categories = await readCategories(root)
    expect(categories.connectors).toEqual({
      state: 'read',
      items: [{ id: 'mcp:shopify_admin', displayName: 'Shopify Admin MCP', version: '1.2.0', origin: 'user' }],
    })
    expect(categories.skills).toEqual({
      state: 'read',
      items: [{ id: '1688-sourcing', displayName: '1688 采购比价', version: '1.0.0', origin: 'user' }],
    })
    expect(categories.agents).toEqual({
      state: 'read',
      items: [{ id: 'agt-015', displayName: '采购比价专家', version: '2.0.0', origin: 'user' }],
    })
  })
})

/** T16 (ADR-0477): `/.sage/extensions/catalog` — the proxied community catalog read.
 *  The route validates the query, the main-owned reader trims the remote index and grades
 *  each row's engines.dsh against the pinned peer; upstream failure stays a named
 *  unavailable, never an empty directory. */
describe('GET /.sage/extensions/catalog — proxied community catalog', () => {
  const catalogPayload = {
    format: 1,
    plugins: [
      {
        name: 'alpha-plugin',
        title: 'Alpha Plugin',
        description: { zh: '甲插件', en: 'alpha' },
        category: '自动化',
        keywords: ['alpha', 'ops'],
        versions: [
          { version: '0.9.0', publishTimestamp: 1000, engines: { dsh: '^0.1.5' } },
          { version: '1.0.0', publishTimestamp: 2000, engines: { dsh: '>=0.2.0-rc.2' } },
        ],
        homepage: 'https://example.com/alpha',
      },
      {
        name: 'beta-plugin',
        title: 'Beta Plugin',
        versions: [{ version: '2.1.0', publishTimestamp: 3000 }],
      },
      {
        name: 'legacy-plugin',
        title: 'Legacy Plugin',
        versions: [{ version: '0.4.0', publishTimestamp: 500, engines: { dsh: '^0.1.0' } }],
      },
    ],
  }

  function assembleCatalogProviders(root: string, fetcher?: typeof fetch): ReturnType<typeof createUnavailableFirstService> {
    return createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      extensions: () => readExtensionsUserLayer({ root } as never),
      pluginCatalog: createPluginCatalogReader(fetcher === undefined ? {} : { fetcher, ttlMs: 0 }),
    })
  }

  function callCatalog(
    providers: ReturnType<typeof createUnavailableFirstService>,
    path = '/.sage/extensions/catalog',
    init: RequestInit = {},
    callerBinding: typeof caller | null = caller,
  ) {
    return handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, init),
      { callerBinding, providers },
    )
  }

  it('rejects methods outside GET', async () => {
    const response = await callCatalog(assembleCatalogProviders(await freshRoot()), '/.sage/extensions/catalog', { method: 'POST' })
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toContain('GET')
  })

  it('answers the route-specific stable denial while the provider is absent', async () => {
    const response = await callCatalog(createUnavailableFirstService(null))
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['code', 'correlation', 'retryable', 'stage'])
    expect(body).toMatchObject({ code: 'plugin-catalog-unavailable', stage: 'local-system', retryable: true })
  })

  it('serves a bounded, peer-graded slice of the remote index', async () => {
    const fetcher = vi.fn(async () => Response.json(catalogPayload))
    const response = await callCatalog(assembleCatalogProviders(await freshRoot(), fetcher as never))
    expect(response.status).toBe(200)
    const body = await response.json() as { state?: string, total?: number, items?: Array<Record<string, unknown>> }
    expect(body.state).toBe('read')
    expect(body.total).toBe(3)
    expect(body.items).toHaveLength(3)
    const byName = new Map(body.items!.map((item) => [item.name, item]))
    expect(byName.get('alpha-plugin')).toMatchObject({ peerStatus: 'ok', enginesDsh: '>=0.2.0-rc.2', version: '1.0.0', description: '甲插件' })
    expect(byName.get('beta-plugin')).toMatchObject({ peerStatus: 'unknown', enginesDsh: null })
    expect(byName.get('legacy-plugin')).toMatchObject({ peerStatus: 'incompatible', enginesDsh: '^0.1.0' })
    // Empty query feeds order by recency: beta (3000) > alpha (2000) > legacy (500).
    expect(body.items!.map((item) => item.name)).toEqual(['beta-plugin', 'alpha-plugin', 'legacy-plugin'])
  })

  it('filters by the q param and echoes it back', async () => {
    const fetcher = vi.fn(async () => Response.json(catalogPayload))
    const response = await callCatalog(
      assembleCatalogProviders(await freshRoot(), fetcher as never),
      '/.sage/extensions/catalog?q=alpha&limit=10',
    )
    const body = await response.json() as { state?: string, query?: string, total?: number, items?: Array<Record<string, unknown>> }
    expect(body).toMatchObject({ state: 'read', query: 'alpha', total: 1 })
    expect(body.items![0]).toMatchObject({ name: 'alpha-plugin' })
  })

  it('degrades to the named unavailable on fetch failure and on invalid shape (negative controls)', async () => {
    const failing = vi.fn(async () => { throw new Error('network down') })
    const denied = await callCatalog(assembleCatalogProviders(await freshRoot(), failing as never))
    expect(await denied.json()).toMatchObject({ code: 'plugin-catalog-unavailable' })

    const badShape = vi.fn(async () => Response.json({ format: 2, plugins: 'nope' }))
    const invalid = await callCatalog(assembleCatalogProviders(await freshRoot(), badShape as never))
    expect(await invalid.json()).toMatchObject({ code: 'plugin-catalog-unavailable' })
  })

  it('denies an unverified caller', async () => {
    const fetcher = vi.fn(async () => Response.json(catalogPayload))
    const response = await callCatalog(assembleCatalogProviders(await freshRoot(), fetcher as never), '/.sage/extensions/catalog', {}, null)
    expect(response.status).toBe(403)
  })
})

/** T17 (ADR-0486): `/.sage/extensions/install` — the generational install write + status
 *  read. The REAL store drives these cases (injected materialize, never a spawned pnpm):
 *  a POST lands the ledger + mount row and reports the running job; domain refusals keep
 *  their own code on the 200 transport; a missing provider stays the named
 *  `plugin-install-unavailable`, never a guessed empty. */
describe('/.sage/extensions/install — generational install route', () => {
  const INSTALL_REQUEST = { name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url' } as const
  const NOW = '2026-11-15T00:00:00.000Z'

  function assembleInstallProviders(
    root: string,
    storeOptions: Parameters<typeof createPluginInstallStore>[0] | 'absent',
    contaminated = false,
  ): ReturnType<typeof createUnavailableFirstService> {
    const base = {
      viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated, generation: 7 }) as never,
      extensions: () => readExtensionsUserLayer({ root } as never),
    }
    if (storeOptions === 'absent') {
      return createSageAppServiceProviders(base as never)
    }
    const store = createPluginInstallStore(storeOptions)
    return createSageAppServiceProviders({
      ...base,
      pluginInstall: (request: Parameters<typeof store.install>[0]) => store.install(request),
      pluginInstallStatus: () => store.status(),
    } as never)
  }

  function installDeps(root: string): Parameters<typeof createPluginInstallStore>[0] {
    const seedDir = join(root, 'seed')
    return {
      paths: { root } as never,
      packaged: false,
      seedDir,
      shellRoot: root,
      now: () => NOW,
      materialize: () => new Promise(() => { /* the transaction stays running for the route read */ }),
    }
  }

  function callInstall(
    providers: ReturnType<typeof createUnavailableFirstService>,
    init: RequestInit = {},
    callerBinding: typeof caller | null = caller,
  ) {
    return handleSageServiceRequest(
      new Request('dsh-app://app/.sage/extensions/install', init),
      { callerBinding, providers },
    )
  }

  it('denies an unverified caller on both verbs', async () => {
    const providers = assembleInstallProviders(await freshRoot(), installDeps(await freshRoot()))
    expect((await callInstall(providers, {}, null)).status).toBe(403)
    expect((await callInstall(providers, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INSTALL_REQUEST) }, null)).status).toBe(403)
  })

  it('rejects unsupported methods, non-JSON bodies and malformed shapes', async () => {
    const providers = assembleInstallProviders(await freshRoot(), installDeps(await freshRoot()))
    const methodResponse = await callInstall(providers, { method: 'DELETE' })
    expect(methodResponse.status).toBe(405)
    const typeResponse = await callInstall(providers, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })
    expect(typeResponse.status).toBe(415)
    const badShape = await callInstall(providers, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x' }) })
    expect(badShape.status).toBe(400)
    expect(await badShape.json()).toMatchObject({ code: 'invalid-plugin-install', stage: 'intent', retryable: false })
  })

  it('answers the route-specific stable denial while the provider is absent', async () => {
    const providers = assembleInstallProviders(await freshRoot(), 'absent')
    const read = await callInstall(providers)
    expect(read.status).toBe(200)
    expect(await read.json()).toMatchObject({ code: 'plugin-install-unavailable', stage: 'local-system', retryable: true })
    const write = await callInstall(providers, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INSTALL_REQUEST) })
    expect(write.status).toBe(200)
    expect(await write.json()).toMatchObject({ code: 'plugin-install-unavailable', stage: 'local-system', retryable: true })
  })

  it('a contaminated frame degrades to the named unavailable on both verbs', async () => {
    const providers = assembleInstallProviders(await freshRoot(), installDeps(await freshRoot()), true)
    expect(await (await callInstall(providers)).json()).toMatchObject({ code: 'plugin-install-unavailable' })
    const write = await callInstall(providers, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(INSTALL_REQUEST) })
    expect(await write.json()).toMatchObject({ code: 'plugin-install-unavailable' })
  })

  it('POST accepts through the real store: job running, ledger and mount row committed', async () => {
    const root = await freshRoot()
    await mkdir(join(root, 'seed'), { recursive: true })
    await writeFile(join(root, 'seed', 'package.json'), JSON.stringify({ name: 'seed', dependencies: {} }))
    const providers = assembleInstallProviders(root, installDeps(root))
    const response = await callInstall(providers, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(INSTALL_REQUEST),
    })
    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body).toMatchObject({ state: 'accepted', job: { phase: 'running', name: 'dsh-read-url', mountId: 'dsh-read-url' } })
    // Durable inputs landed before the transaction returned — proof beats optimism.
    const ledger = JSON.parse(await readFile(join(root, 'plugin-installs.json'), 'utf8')) as { entries?: unknown[] }
    expect(ledger.entries).toEqual([{ name: 'dsh-read-url', spec: 'latest', mountId: 'dsh-read-url', requestedAt: NOW }])
    const read = await callInstall(providers)
    expect(await read.json()).toMatchObject({
      state: 'read',
      job: { phase: 'running' },
      installs: [{ name: 'dsh-read-url', state: 'staged', mountDeclared: true }],
    })
  })

  it('domain refusals keep their own code on the 200 transport', async () => {
    const root = await freshRoot()
    await mkdir(join(root, 'seed'), { recursive: true })
    await writeFile(join(root, 'seed', 'package.json'), JSON.stringify({ name: 'seed', dependencies: { 'dsh-read-url': '1.0.0' } }))
    const providers = assembleInstallProviders(root, installDeps(root))
    const response = await callInstall(providers, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(INSTALL_REQUEST),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'refused', code: 'already-installed' })
  })
})
