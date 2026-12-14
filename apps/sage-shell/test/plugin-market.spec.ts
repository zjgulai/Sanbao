/** T16 (ADR-0477): the plugin-market registry contract — the semver range evaluator's
 *  truth table against the pinned Harness peer, a machine re-check of every curated
 *  peerOk claim that carries a peerRange, and the catalog reader's normalize/search/cache
 *  behavior including failure and invalid-shape honesty.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { dshPeerOk, SAGE_DSH_PEER_VERSION } from '../src/profile/dsh-peer-compat.js'
import { createPluginCatalogReader } from '../src/main/extensions/plugin-catalog.js'

describe('dsh-peer-compat: semver range evaluation against the pinned 0.2.2-rc.5 peer', () => {
  it('resolves the documented trap ranges', () => {
    expect(SAGE_DSH_PEER_VERSION).toBe('0.2.2-rc.5')
    // The npm latest trap: a ^0.1.x train is refused on a 0.2.x peer.
    expect(dshPeerOk('^0.1.5')).toBe('incompatible')
    expect(dshPeerOk('^0.1.5-rc.3')).toBe('incompatible')
    expect(dshPeerOk('>=0.2.0-rc.2')).toBe('ok')
    expect(dshPeerOk('^0.1.5-rc.3 || >=0.2.0-rc.1')).toBe('ok')
    // Our own train's floor satisfies; release floors above the rc pin still refuse
    // honestly (0.2.2-rc.5 < 0.2.2), and the next trains refuse outright.
    expect(dshPeerOk('>=0.2.1-rc.1')).toBe('ok')
    expect(dshPeerOk('>=0.2.2')).toBe('incompatible')
    expect(dshPeerOk('>=0.2.3')).toBe('incompatible')
    expect(dshPeerOk('>=0.3.0')).toBe('incompatible')
  })

  it('covers caret, tilde, exact, wildcard, hyphen and mixed comparators (runtime includePrerelease rule)', () => {
    // The runtime evaluator (dsh-app-boot) tests ranges with includePrerelease: bounds
    // decide, no prerelease-tuple opt-in — `^0.2.0`/`~0.2.0`/`~0.2.1`/`*`/`0.x` all accept
    // the rc pin while exact pins of other builds still reject it.
    expect(dshPeerOk('^0.2.0')).toBe('ok')
    expect(dshPeerOk('^0.2.0-rc.1')).toBe('ok')
    expect(dshPeerOk('~0.2.0')).toBe('ok')
    expect(dshPeerOk('~0.2.1')).toBe('ok')
    expect(dshPeerOk('~0.1.9')).toBe('incompatible')
    expect(dshPeerOk('0.2.2-rc.5')).toBe('ok')
    expect(dshPeerOk('=0.2.2-rc.5')).toBe('ok')
    expect(dshPeerOk('0.2.1-rc.5')).toBe('incompatible')
    expect(dshPeerOk('=0.2.1-rc.5')).toBe('incompatible')
    expect(dshPeerOk('0.2.0-rc.2')).toBe('incompatible')
    expect(dshPeerOk('0.2.1')).toBe('incompatible')
    expect(dshPeerOk('0.2.2')).toBe('incompatible')
    expect(dshPeerOk('*')).toBe('ok')
    expect(dshPeerOk('0.2.x')).toBe('ok')
    expect(dshPeerOk('0.x')).toBe('ok')
    expect(dshPeerOk('0.2.0-rc.1 - 0.3.0')).toBe('ok')
    expect(dshPeerOk('>0.1.9 <0.3.0')).toBe('ok')
    expect(dshPeerOk('<0.2.0')).toBe('incompatible')
    expect(dshPeerOk('>=0.2.0-rc.2 <0.3.0')).toBe('ok')
  })

  it('answers unknown for absent or unparsable ranges instead of guessing', () => {
    expect(dshPeerOk(null)).toBe('unknown')
    expect(dshPeerOk(undefined)).toBe('unknown')
    expect(dshPeerOk('')).toBe('unknown')
    expect(dshPeerOk('   ')).toBe('unknown')
    expect(dshPeerOk('latest')).toBe('unknown')
    expect(dshPeerOk('github:owner/repo')).toBe('unknown')
    // OR-groups: an unsatisfiable known range plus an unparsable one stays honest.
    expect(dshPeerOk('^0.1.5 || nonsense')).toBe('unknown')
  })
})

describe('plugin-market registry: curated peer claims are machine-checked', () => {
  const registry = JSON.parse(readFileSync(new URL('../../../assets/plugin-market/plugin-market-registry.json', import.meta.url), 'utf8')) as {
    readonly entries: ReadonlyArray<{ id: string, tier: string, peerRange: string | null, peerOk: string, installSpec: string }>
  }

  it('carries the first batch: 2 preinstalled + 2 recommended', () => {
    expect(registry.entries.filter((e) => e.tier === 'preinstalled')).toHaveLength(2)
    expect(registry.entries.filter((e) => e.tier === 'recommended')).toHaveLength(2)
    expect(registry.entries.filter((e) => e.tier === 'recommended').map((e) => e.id).sort())
      .toEqual(['browser-skill', 'modlens'])
  })

  it('every declared peerOk agrees with the real evaluator when a range exists', () => {
    for (const entry of registry.entries) {
      if (entry.peerRange === null) continue
      const computed = dshPeerOk(entry.peerRange)
      expect(computed, `${entry.id} peerRange ${entry.peerRange}`).toBe(entry.peerOk)
    }
  })

  it('the official experimental entry keeps the GitHub path spec (npm latest trap)', () => {
    const translator = registry.entries.find((e) => e.id === 'translator')
    expect(translator?.installSpec).toBe('github:deepseek-ai/deepseek-harness#path:/packages/experimental/translator')
  })
})

describe('plugin-catalog reader: normalize, search, cache and honest failure', () => {
  const payload = {
    format: 1,
    plugins: [
      {
        name: 'search-pro',
        title: 'Search Pro',
        description: { zh: '多引擎搜索', en: 'multi engine' },
        category: '数据分析',
        keywords: ['search'],
        versions: [{ version: '0.2.4', publishTimestamp: 3000, engines: { dsh: '>=0.2.0-rc.1' } }],
      },
      {
        name: 'legacy-tool',
        title: 'Legacy Tool',
        versions: [{ version: '1.0.0', publishTimestamp: 1000, engines: { dsh: '^0.0.3' } }],
      },
      { name: '', title: 'Broken' },
      'not-an-object',
    ],
  }

  it('serves only shape-valid rows, peer-graded, with invalid entries dropped', async () => {
    const fetcher = vi.fn(async () => Response.json(payload))
    const read = createPluginCatalogReader({ fetcher: fetcher as never, ttlMs: 0 })
    const result = await read({ query: '', limit: 24 })
    expect(result.state).toBe('read')
    if (result.state !== 'read') return
    expect(result.total).toBe(2)
    expect(result.items.map((item) => item.name)).toEqual(['search-pro', 'legacy-tool'])
    expect(result.items[0]).toMatchObject({ peerStatus: 'ok', enginesDsh: '>=0.2.0-rc.1', description: '多引擎搜索' })
    expect(result.items[1]).toMatchObject({ peerStatus: 'incompatible', enginesDsh: '^0.0.3' })
  })

  it('matches on name, title, description and keywords; misses return a true empty', async () => {
    const fetcher = vi.fn(async () => Response.json(payload))
    const read = createPluginCatalogReader({ fetcher: fetcher as never, ttlMs: 0 })
    const hit = await read({ query: 'search', limit: 24 })
    expect(hit.state === 'read' && hit.total).toBe(1)
    const miss = await read({ query: 'no-such-plugin-zz', limit: 24 })
    expect(miss.state === 'read' && miss.total).toBe(0)
    if (miss.state === 'read') expect(miss.items).toHaveLength(0)
  })

  it('bounds the slice to the requested limit', async () => {
    const fetcher = vi.fn(async () => Response.json(payload))
    const read = createPluginCatalogReader({ fetcher: fetcher as never, ttlMs: 0 })
    const result = await read({ query: '', limit: 1 })
    expect(result.state === 'read' && result.items).toHaveLength(1)
    expect(result.state === 'read' && result.total).toBe(2)
  })

  it('caches within the TTL and refetches after it', async () => {
    let nowMs = 1_000_000
    const fetcher = vi.fn(async () => Response.json(payload))
    const read = createPluginCatalogReader({ fetcher: fetcher as never, now: () => nowMs, ttlMs: 60_000 })
    await read({ query: '', limit: 24 })
    await read({ query: 'search', limit: 24 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    nowMs += 61_000
    await read({ query: '', limit: 24 })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('answers plugin-catalog-fetch-failed on network error and plugin-catalog-invalid on bad shape', async () => {
    const failing = createPluginCatalogReader({ fetcher: vi.fn(async () => { throw new Error('down') }) as never, ttlMs: 0 })
    expect(await failing({ query: '', limit: 24 })).toEqual({ state: 'unavailable', code: 'plugin-catalog-fetch-failed' })
    const invalid = createPluginCatalogReader({ fetcher: vi.fn(async () => Response.json({ format: 2, plugins: [] })) as never, ttlMs: 0 })
    expect(await invalid({ query: '', limit: 24 })).toEqual({ state: 'unavailable', code: 'plugin-catalog-invalid' })
    const notOk = createPluginCatalogReader({ fetcher: vi.fn(async () => new Response('no', { status: 503 })) as never, ttlMs: 0 })
    expect(await notOk({ query: '', limit: 24 })).toEqual({ state: 'unavailable', code: 'plugin-catalog-fetch-failed' })
  })
})
