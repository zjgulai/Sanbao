import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { extractStrict1024NpmPackage, createUnifiedMarketCatalogService } from '../src/main/market/catalog-service.js'
import { isSafeRelativeBundlePatch } from '../src/main/market/install-preview-service.js'
import { createMarketController } from '../src/main/market/market-controller.js'
import {
  addCustomMarketSource,
  marketSourcesFilePath,
  readMarketSources,
  removeCustomMarketSource,
  reorderMarketSource,
  selectActiveMarketSource,
} from '../src/main/market/market-sources-store.js'
import { safeFetchJson, validateMarketHttpsUrl } from '../src/main/market/safe-fetch.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-m2-market-'))
  tempDirs.push(dir)
  return dir
}

describe('Wave M2 (PM04–PM06, ADR-0532): multi-source market engine, SSRF guard & one-time previewId', () => {
  it('PM04: blocks non-HTTPS, embedded credentials, private/loopback/metadata IPs, unsafe redirects & >4MB payloads', async () => {
    expect(validateMarketHttpsUrl('https://1024store.dsh.sh/api/v2/plugins').ok).toBe(true)
    expect(validateMarketHttpsUrl('http://1024store.dsh.sh/api/v2/plugins')).toMatchObject({ ok: false, code: 'market-url-https-required' })
    expect(validateMarketHttpsUrl('file:///etc/passwd')).toMatchObject({ ok: false, code: 'market-url-https-required' })
    expect(validateMarketHttpsUrl('https://user:pass@example.com/feed.json')).toMatchObject({ ok: false, code: 'market-url-credentials-forbidden' })
    expect(validateMarketHttpsUrl('https://127.0.0.1/feed.json')).toMatchObject({ ok: false, code: 'market-url-private-ip-blocked' })
    expect(validateMarketHttpsUrl('https://169.254.169.254/latest/meta-data/')).toMatchObject({ ok: false, code: 'market-url-private-ip-blocked' })
    expect(validateMarketHttpsUrl('https://192.168.1.5/feed.json')).toMatchObject({ ok: false, code: 'market-url-private-ip-blocked' })
    expect(validateMarketHttpsUrl('https://[::1]/feed.json')).toMatchObject({ ok: false, code: 'market-url-private-ip-blocked' })
    expect(validateMarketHttpsUrl('https://localhost/feed.json')).toMatchObject({ ok: false, code: 'market-url-private-host-blocked' })

    // Redirect from HTTPS -> private IP is blocked
    const redirBlocked = await safeFetchJson('https://public.example.com/start', {
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/secret' } }),
    })
    expect(redirBlocked).toMatchObject({ ok: false, code: 'market-url-private-ip-blocked' })

    // Response exceeding maxBytes is blocked
    const tooLarge = await safeFetchJson('https://public.example.com/big', {
      maxBytes: 64,
      fetchImpl: async () => new Response(JSON.stringify({ huge: 'x'.repeat(200) }), { status: 200 }),
    })
    expect(tooLarge).toMatchObject({ ok: false, code: 'market-response-too-large' })

    // Sources store CRUD + built-in protection + corrupt fail-closed
    const root = freshRoot()
    const initial = readMarketSources(root)
    expect(initial.state).toBe('read')
    if (initial.state !== 'read') return
    expect(initial.config.sources.filter((s) => s.kind === 'plugin')).toHaveLength(4)
    expect(initial.config.sources.filter((s) => s.kind === 'skill')).toHaveLength(3)

    expect(addCustomMarketSource(root, { kind: 'plugin', name: 'Bad HTTP', url: 'http://evil.example.com/p.json' })).toMatchObject({ ok: false, code: 'market-url-https-required' })
    const added = addCustomMarketSource(root, { kind: 'plugin', name: '团队内部源', url: 'https://catalog.example.com/plugins.json' })
    expect(added.ok).toBe(true)
    if (!added.ok) return
    const customId = added.config.sources.find((s) => s.name === '团队内部源')!.id
    expect(selectActiveMarketSource(root, 'plugin', customId)).toMatchObject({ ok: true })
    expect(reorderMarketSource(root, 'plugin', customId, 'up')).toMatchObject({ ok: true })
    expect(removeCustomMarketSource(root, 'plugin', 'sage-curated-plugins')).toMatchObject({ ok: false, code: 'market-source-builtin-protected' })
    expect(removeCustomMarketSource(root, 'plugin', customId)).toMatchObject({ ok: true })

    writeFileSync(marketSourcesFilePath(root), '{broken-json')
    expect(readMarketSources(root)).toEqual({ state: 'unavailable', code: 'market-sources-corrupt' })
  })

  it('PM05: strictly strips shell injection from 1024Store commands, enforces Sage sovereignty blacklist & scans installed plugin skills', async () => {
    expect(extractStrict1024NpmPackage('dsh plugin --profile default add @nexscope/dsh-nexscope')).toBe('@nexscope/dsh-nexscope')
    expect(extractStrict1024NpmPackage('dsh plugin add dsh-web-search-pro')).toBe('dsh-web-search-pro')
    expect(extractStrict1024NpmPackage('dsh plugin add foo && rm -rf ~')).toBeNull()
    expect(extractStrict1024NpmPackage('dsh plugin add foo; curl evil.com')).toBeNull()
    expect(extractStrict1024NpmPackage('npx malicious-pkg')).toBeNull()

    const root = freshRoot()
    const fakeProfile = join(root, 'active-profile')
    const skillDir = join(fakeProfile, 'node_modules', 'dsh-plugin-seller-protocol', 'skills', 'amazon-ppc')
    mkdirSync(skillDir, { recursive: true })
    writeFileSync(join(skillDir, 'SKILL.md'), '---\nname: 亚马逊广告诊断\ndescription: 诊断 ACOS 与否定词\n---\n正文\n')

    const catalog = createUnifiedMarketCatalogService({
      root,
      getActiveProfileDir: () => fakeProfile,
      fetchImpl: async (url) => {
        if (url.includes('1024store.dsh.sh')) {
          return Response.json({
            items: [
              { id: 'item-good', title: 'Nexscope', installCommand: 'dsh plugin add @nexscope/dsh-nexscope', enginesDsh: '>=0.2.0-rc.2 <0.3.0' },
              { id: 'item-inject', title: 'Evil Cmd', installCommand: 'dsh plugin add evil && rm -rf /' },
              { id: 'item-blacklisted', title: 'Better Sidebar', npmPackage: 'DSH-better-sidebar' },
              { id: 'item-old', title: 'Old Memento', npmPackage: 'dsh-memento', enginesDsh: '<0.2.0' },
              { id: 'item-dcp', title: 'DCP Compaction', npmPackage: 'dsh-dcp', enginesDsh: '>=0.2.0-rc.2' },
            ],
          })
        }
        return Response.json({ items: [] })
      },
    })

    const discover = await catalog.readPage({ kind: 'plugin', sourceId: 'dsh-1024store', view: 'discover' })
    expect(discover.state).toBe('read')
    if (discover.state !== 'read') return
    expect(discover.items).toHaveLength(5)
    expect(discover.items.find((i) => i.id === 'item-good')?.installable).toBe(true)
    expect(discover.items.find((i) => i.id === 'item-inject')?.installable).toBe(false)
    expect(discover.items.find((i) => i.id === 'item-blacklisted')).toMatchObject({ installable: false })
    expect(discover.items.find((i) => i.id === 'item-blacklisted')?.blacklistedReason).toContain('ADR-0159')
    expect(discover.items.find((i) => i.id === 'item-old')).toMatchObject({ installable: false, peerStatus: 'incompatible' })
    expect(discover.items.find((i) => i.id === 'item-dcp')?.exclusiveOwnerWarning).toContain('Compaction Owner')

    const installableOnly = await catalog.readPage({ kind: 'plugin', sourceId: 'dsh-1024store', view: 'installable' })
    expect(installableOnly.state).toBe('read')
    if (installableOnly.state === 'read') {
      expect(installableOnly.items.map((i) => i.id)).toEqual(['item-good', 'item-dcp'])
    }

    // Skill source: installed-plugin-skills scans real SKILL.md inside active profile
    const pluginSkills = await catalog.readPage({ kind: 'skill', sourceId: 'installed-plugin-skills' })
    expect(pluginSkills.state).toBe('read')
    if (pluginSkills.state === 'read') {
      expect(pluginSkills.items[0]).toMatchObject({ displayName: '亚马逊广告诊断', category: 'Seller Protocol' })
    }
  })

  it('PM06: verifies npm latest + relative dsh.bundle.patch, enforces single-use previewId anti-replay & generation drift refusal, and dispatches skill/plugin installs', async () => {
    expect(isSafeRelativeBundlePatch('./cordis.patch.yml')).toBe(true)
    expect(isSafeRelativeBundlePatch('../escape.yml')).toBe(false)
    expect(isSafeRelativeBundlePatch('/etc/passwd')).toBe(false)

    const root = freshRoot()
    let currentGeneration = 'gen-alpha'
    const pluginCalls: unknown[] = []
    const skillCalls: unknown[] = []

    const controller = createMarketController({
      root,
      getActiveProfileDir: () => null,
      getActiveGeneration: () => currentGeneration,
      installPlugin: async (req) => {
        pluginCalls.push(req)
        return {
          state: 'accepted',
          job: {
            id: 'job-99', name: req.name, spec: req.spec, mountId: req.mountId,
            phase: 'running', startedAt: '2026-11-23T00:00:00.000Z', finishedAt: null,
            generation: null, code: null, detail: null, artifactSetDigest: null, pairDrift: null,
          },
        }
      },
      installSkill: async (req) => {
        skillCalls.push(req)
        return { ok: true, id: req.id }
      },
      fetchImpl: async (url) => {
        if (url === 'https://registry.npmjs.org/@wxg-prc-cpg/browser-skill-dsh-plugin/latest') {
          return Response.json({
            name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
            version: '0.2.0',
            engines: { dsh: '^0.1.5-rc.3 || ^0.2.0-rc.1' },
            dsh: { bundle: { patch: './cordis.patch.yml' } },
          })
        }
        if (url === 'https://registry.npmjs.org/modlens/latest') {
          return Response.json({
            name: 'modlens',
            version: '1.0.0',
            dsh: { bundle: { patch: '../evil.yml' } },
          })
        }
        return Response.json({}, { status: 404 })
      },
    })

    // Observe curated plugins first
    const page = await controller.readPage({ kind: 'plugin', sourceId: 'sage-curated-plugins' })
    expect(page.state).toBe('read')

    // Escaping bundle patch path is rejected at preview stage
    const badPatch = await controller.previewInstall({ sourceId: 'sage-curated-plugins', itemId: 'modlens' })
    expect(badPatch).toMatchObject({ ok: false, code: 'npm-bundle-patch-missing' })

    // Valid npm latest preview mints single-use previewId
    const okPreview = await controller.previewInstall({ sourceId: 'sage-curated-plugins', itemId: 'browser-skill' })
    expect(okPreview.ok).toBe(true)
    if (!okPreview.ok) return
    expect(okPreview.preview).toMatchObject({
      packageName: '@wxg-prc-cpg/browser-skill-dsh-plugin',
      resolvedVersion: '0.2.0',
      bundlePatchPath: './cordis.patch.yml',
      peerStatus: 'ok',
    })

    // Generation drift rejects stale preview
    currentGeneration = 'gen-beta'
    const drifted = await controller.confirmInstall(okPreview.preview.previewId)
    expect(drifted).toMatchObject({ state: 'refused', code: 'stale-preview' })

    // Fresh preview -> confirm succeeds ONCE -> replay fails!
    const freshPreview = await controller.previewInstall({ sourceId: 'sage-curated-plugins', itemId: 'browser-skill' })
    expect(freshPreview.ok).toBe(true)
    if (!freshPreview.ok) return
    const confirmed = await controller.confirmInstall(freshPreview.preview.previewId)
    expect(confirmed).toMatchObject({ state: 'accepted', kind: 'plugin' })
    expect(pluginCalls).toHaveLength(1)
    expect(pluginCalls[0]).toMatchObject({ name: '@wxg-prc-cpg/browser-skill-dsh-plugin', spec: '0.2.0', mountId: 'browser-skill' })

    const replay = await controller.confirmInstall(freshPreview.preview.previewId)
    expect(replay).toMatchObject({ state: 'refused', code: 'preview-not-found' })

    // Curated skill preview + confirm installs SKILL.md immediately
    const skillPage = await controller.readPage({ kind: 'skill', sourceId: 'sage-curated-skills' })
    expect(skillPage.state).toBe('read')
    if (skillPage.state === 'read' && skillPage.items[0] !== undefined) {
      const skPrev = await controller.previewInstall({ sourceId: 'sage-curated-skills', itemId: skillPage.items[0].id })
      expect(skPrev.ok).toBe(true)
      if (skPrev.ok) {
        const skDone = await controller.confirmInstall(skPrev.preview.previewId)
        expect(skDone).toMatchObject({ state: 'saved', kind: 'skill' })
        expect(skillCalls).toHaveLength(1)
      }
    }
  })
})
