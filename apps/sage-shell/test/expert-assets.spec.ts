import { mkdtempSync, cpSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { loadExpertRendererAssets, loadThemedExpertAvatarAssets, assertExpertProjectionCurrent, validateExpertAvatarSourceManifest } from '../../../scripts/experts/renderer-assets.mjs'

const assetsRoot = fileURLToPath(new URL('../../../assets/experts/', import.meta.url))
const cleanups: string[] = []

afterEach(() => {
  for (const root of cleanups.splice(0)) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sage-expert-assets-'))
  cleanups.push(root)
  const assets = join(root, 'experts')
  cpSync(assetsRoot, assets, { recursive: true })
  return { root, assets }
}

function mutateCatalog(assets: string, mutate: (catalog: any) => void): void {
  const path = join(assets, 'expert-registry.json')
  const catalog = JSON.parse(readFileSync(path, 'utf8'))
  mutate(catalog)
  writeFileSync(path, JSON.stringify(catalog))
}

describe('EP-1 bundled expert assets', () => {
  it('builds 53 same-origin 256x256 WebP avatars and a design-only renderer projection from the repository', () => {
    const result = loadExpertRendererAssets(assetsRoot)
    expect(result.registry.counts).toEqual({ managers: 3, agents: 50, total: 53 })
    expect(result.registry.experts).toHaveLength(53)
    expect(result.registry.designStatus).toBe('design_only')
    expect(Object.keys(result.avatarAssets)).toHaveLength(53)
    expect(result.registry.experts[0]?.alias).toBe('天時')
    for (const expert of result.registry.experts) {
      const relativePath = `avatars/${expert.id.toLowerCase()}/light/list-64.webp`
      expect(expert.avatar).toBe(`/assets/experts/${relativePath}`)
      const bytes = Buffer.from(result.avatarAssets[expert.avatar], 'base64')
      expect(bytes).toEqual(readFileSync(join(assetsRoot, relativePath)))
      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
      expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
      expect(expert).not.toHaveProperty('sourceRefs')
      expect(expert).not.toHaveProperty('soulDigest')
      expect(expert).not.toHaveProperty('productionAuthorized')
    }
  })

  it.each(['width', 'height', 'truncated', 'truncated-with-length'] as const)('rejects a %s mismatch before sealing an avatar', (mismatch) => {
    const { assets } = fixture()
    const avatar = join(assets, 'avatars/agt-001/light/list-64.webp')
    const bytes = readFileSync(avatar)
    expect(bytes.toString('ascii', 12, 16)).toBe('VP8 ')
    if (mismatch === 'truncated') writeFileSync(avatar, bytes.subarray(0, 29))
    else if (mismatch === 'truncated-with-length') {
      const truncated = Buffer.from(bytes.subarray(0, 29))
      truncated.writeUInt32LE(truncated.length - 8, 4)
      writeFileSync(avatar, truncated)
    } else {
      bytes.writeUInt16LE(512, mismatch === 'width' ? 26 : 28)
      writeFileSync(avatar, bytes)
    }
    expect(() => loadExpertRendererAssets(assets)).toThrow(/WebP avatar/)
  })

  it('rejects a canvas-only WebP without image data', () => {
    const { assets } = fixture()
    const bytes = Buffer.alloc(30)
    bytes.write('RIFF', 0)
    bytes.writeUInt32LE(22, 4)
    bytes.write('WEBPVP8X', 8)
    bytes.writeUInt32LE(10, 16)
    bytes.writeUIntLE(255, 24, 3)
    bytes.writeUIntLE(255, 27, 3)
    writeFileSync(join(assets, 'avatars/agt-001/light/list-64.webp'), bytes)
    expect(() => loadExpertRendererAssets(assets)).toThrow(/WebP avatar/)
  })

  it.each(['VP8L', 'VP8X'] as const)('checks the declared dimensions of a %s container', (kind) => {
    const { assets } = fixture()
    const avatar = join(assets, 'avatars/agt-001/light/list-64.webp')
    const image = Buffer.from('UklGRiQAAABXRUJQVlA4TBgAAAAv/8A/AAdQwAIWsP8BAEX6/58i+p/6338=', 'base64')
    const bytes = kind === 'VP8L' ? Buffer.from(image) : Buffer.concat([image.subarray(0, 12), Buffer.alloc(18), image.subarray(12)])
    bytes.writeUInt32LE(bytes.length - 8, 4)
    if (kind === 'VP8X') {
      bytes.write('VP8X', 12)
      bytes.writeUInt32LE(10, 16)
    }
    const setSize = (width: number, height: number): void => {
      if (kind === 'VP8L') bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21)
      else {
        bytes.writeUIntLE(width - 1, 24, 3)
        bytes.writeUIntLE(height - 1, 27, 3)
      }
      writeFileSync(avatar, bytes)
    }
    setSize(256, 256)
    expect(() => loadExpertRendererAssets(assets)).not.toThrow()
    setSize(512, 256)
    expect(() => loadExpertRendererAssets(assets)).toThrow(/WebP avatar/)
    setSize(256, 512)
    expect(() => loadExpertRendererAssets(assets)).toThrow(/WebP avatar/)
  })

  it('rejects a stale generated module without rewriting it', () => {
    const { root, assets } = fixture()
    const output = join(root, 'expert-registry.generated.ts')
    const generated = loadExpertRendererAssets(assets).moduleSource
    writeFileSync(output, generated)
    expect(() => assertExpertProjectionCurrent(assets, output)).not.toThrow()
    writeFileSync(output, generated.replace('天時', '过期目录'))
    const stale = readFileSync(output, 'utf8')
    expect(() => assertExpertProjectionCurrent(assets, output)).toThrow(/stale/)
    expect(readFileSync(output, 'utf8')).toBe(stale)
  })

  it('rejects a missing referenced avatar instead of emitting a broken URL', () => {
    const { assets } = fixture()
    const avatar = join(assets, 'avatars/agt-001/light/list-64.webp')
    renameSync(avatar, `${avatar}.missing`)
    expect(() => loadExpertRendererAssets(assets)).toThrow(/avatar/)
  })

  it.each([
    ['duplicate ID', (catalog: any) => { catalog.experts[1].id = catalog.experts[0].id }],
    ['counter drift', (catalog: any) => { catalog.counts.agents = 49 }],
    ['authority promotion', (catalog: any) => { catalog.experts[0].productionAuthorized = true }],
    ['path traversal', (catalog: any) => { catalog.experts[0].avatar = '../foreign.webp' }],
    ['wrong role avatar', (catalog: any) => { catalog.experts[0].avatar = 'avatars/agt-001/light/list-64.webp' }],
  ])('rejects %s at the catalogue boundary', (_name, mutate) => {
    const { assets } = fixture()
    mutateCatalog(assets, mutate)
    expect(() => loadExpertRendererAssets(assets)).toThrow()
  })

  it('seals 265 themed 256x256 WebP avatars across 5 packs and rejects tampering', () => {
    const { assets } = fixture()
    const themed = loadThemedExpertAvatarAssets(assets)
    expect(Object.keys(themed)).toHaveLength(265)
    for (const pack of ['photo', 'iso', 'collage', 'flat', 'line']) {
      expect(Object.hasOwn(themed, `/assets/experts/themed/${pack}/mgt-001.webp`)).toBe(true)
      expect(Object.hasOwn(themed, `/assets/experts/themed/${pack}/agt-050.webp`)).toBe(true)
    }
    const target = join(assets, 'themed-avatars/collage/agt-001.webp')
    const bytes = readFileSync(target)
    writeFileSync(target, bytes.subarray(0, 18))
    expect(() => loadThemedExpertAvatarAssets(assets)).toThrow(/WebP/)
  })

  it('pins the upstream avatar manifest sha and all 265+53 derived avatar files', () => {
    const info = validateExpertAvatarSourceManifest(assetsRoot)
    expect(info).toEqual({
      upstreamManifestSha256: 'ec176980fabc155e4724bb6a5da16990e5fcc12a2a3eab8bdbfd90a0efd8def5',
      themedCount: 265,
      fallbackCount: 53,
    })
    const { assets } = fixture()
    const manifestPath = join(assets, 'avatar-source-manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.styles.collage[0].sourceSha256 = '0'.repeat(64)
    writeFileSync(manifestPath, JSON.stringify(manifest))
    expect(() => validateExpertAvatarSourceManifest(assets)).toThrow(/upstream item/)
    const upstreamPath = join(assets, 'avatars-upstream-manifest.json')
    const upstream = JSON.parse(readFileSync(upstreamPath, 'utf8'))
    upstream.updatedAt = '2026-12-14'
    writeFileSync(upstreamPath, JSON.stringify(upstream))
    expect(() => validateExpertAvatarSourceManifest(assets)).toThrow(/sha256/)
  })
})
