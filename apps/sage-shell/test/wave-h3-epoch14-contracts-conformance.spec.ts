import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'

import { buildUpdateManifest } from '../../../packaging-sage/scripts/write-update-manifest.mjs'
import {
  CANONICAL_MATTER_STATES, CASE_EXCEPTION_STATES, CASE_STAGE_STATES,
  MATTER_STATE_FOLD, CASE_STAGE_FOLD,
  foldCanonicalMatterStage, foldCaseStageToTicketState, foldLegacyMatterForRead,
} from '../src/domain/matter-stage-fold.js'
import { mountSingleAccessPlanItem } from '../src/main/commerce/access-plan-item-mount-executor.js'
import { unpackAndMountHostExtensionPackage } from '../src/main/commerce/access-plan-item-mounters.js'
import { hydrateVerifiedArtifactsForConfirm } from '../src/main/commerce/access-plan-session-handlers.js'
import { parseAccessPlanArtifactResponse } from '../src/main/commerce/store-files-and-deliverables.js'
import { computeFrozenPlanDigest, verifyDownloadedAccessPlanArtifact } from '../src/main/commerce/desktop-store-access-plan.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import type { AccessPlanItemWire, DesktopStoreAccessPlanPullResponse } from '../src/domain/access-plan-contracts.js'
import type { DomainTicketState } from '../src/main/domain/types.js'
import { createHeadlessWorkflowExecutor } from '../src/main/domain/headless-workflow-executor.js'
import { exportSagepack, importSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { SAGEPACK_OFFICIAL_KEY_RING, setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { parseStoreAccessPlanDeepLink } from '../src/main/shell/store-deeplink-intake.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const contractsRoot = process.env.SAGE_CONTRACTS_DIR ?? resolve(repoRoot, '../Sage-Native-soul/docs/contracts')
const readContract = (path: string): Schema => JSON.parse(readFileSync(resolve(contractsRoot, path), 'utf8')) as Schema
const feedSchema = readContract('schemas/sage-desktop-update-feed-v1.schema.json')
const bundleSchema = readContract('schemas/sage-artifact-bundle-v1.schema.json')
const mcpSchema = readContract('schemas/sage-mcp-tools-v1.schema.json')
const mcpRegistry = readContract('registries/sage-mcp-tools-v1.json')
const deepLinkSchema = readContract('schemas/sage-deeplink-uri-v1.schema.json')
const replaySchema = readContract('sage-matter-event-replay-v1.schema.json')
const BUSINESS_MATTER_STAGES = ['created', 'evidence', 'running', 'clarification', 'artifact-receipt', 'failed-retry'] as const
const DOMAIN_TICKET_STATES = ['pending', 'confirmed', 'running', 'ended'] as const satisfies readonly DomainTicketState[]

type Schema = Record<string, any>
// Ajv is already installed in the locked jsdom dependency graph. Resolve it
// from that package so pnpm's strict dependency layout is respected.
const require = createRequire(import.meta.url)
const ajvRequire = createRequire(require.resolve('jsdom/package.json'))
const Ajv2020 = ajvRequire('ajv/dist/2020.js').default
const ajv = new Ajv2020({ allErrors: true, strict: false })
ajv.addFormat('date-time', {
  type: 'string',
  validate(value: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/u.exec(value)
    if (!match) return false
    const [, year, month, day, hour, minute, second, zone] = match
    const y = Number(year), m = Number(month), d = Number(day)
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1]! && Number(hour) <= 23 && Number(minute) <= 59 && Number(second) <= 59 && (zone!.length === 1 || (Number(zone!.slice(1, 3)) <= 23 && Number(zone!.slice(4, 6)) <= 59))
  },
})

function schemaErrors(root: Schema, value: unknown, definition?: string): string[] {
  if (definition !== undefined && root.$defs?.[definition] === undefined) throw new Error(`Schema definition missing: ${definition}`)
  const schema = definition === undefined ? root : { $schema: root.$schema, $defs: root.$defs, $ref: `#/$defs/${definition}` }
  const validate = ajv.compile(schema)
  return validate(value) ? [] : (validate.errors ?? []).map((error: { instancePath: string; message?: string }) => `${error.instancePath}: ${error.message ?? 'invalid'}`)
}

function expectSchema(root: Schema, value: unknown, definition?: string): void {
  expect(schemaErrors(root, value, definition)).toEqual([])
}

const tempDirs: string[] = []
function tempDir(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sage-h3-conformance-')))
  tempDirs.push(dir)
  return dir
}
afterEach(() => { setSagepackTrustRingForTests(null); for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const sha256 = (value: Buffer): string => createHash('sha256').update(value).digest('hex')

describe('Epoch 1.4 cross-repository conformance', () => {
  it('checks JSON Schema assertions with positive and negative controls', () => {
    expectSchema(feedSchema, { currentRelease: '0.3.0', version: '0.3.0', name: 'Sage', notes: '', pub_date: '2026-12-24T00:00:00Z', url: 'https://example.test/a.zip', sha256: 'a'.repeat(64), dmg_url: 'https://example.test/a.dmg', dmg_sha256: 'b'.repeat(64), dmg_size_mb: 1, releases: [{ version: '0.3.0', updateTo: {version: '0.3.0', name: 'Sage', notes: '', pub_date: '2026-12-24T00:00:00Z', url: 'https://example.test/a.zip', sha256: 'a'.repeat(64)} }] })
    expect(schemaErrors(feedSchema, {})).not.toEqual([])
    expect(schemaErrors(bundleSchema, { format: 'sage.sagepack.v1', extra: true })).not.toEqual([])
    expect(schemaErrors({ type: 'array', uniqueItems: true }, [1, 1])).not.toEqual([])
    expect(schemaErrors({ type: 'number', exclusiveMinimum: 0 }, 0)).not.toEqual([])
    expect(schemaErrors({ type: 'string', format: 'date-time' }, '2026-02-31T00:00:00Z')).not.toEqual([])
  })

  it('XREPO-07: actual notarized release feed validates against the entire schema', () => {
    const dir = tempDir()
    const zipPath = join(dir, 'Sage-0.3.0.zip')
    const dmgPath = join(dir, 'Sage-0.3.0.dmg')
    const zip = Buffer.from(zipSync({ 'fixture/readme.txt': strToU8('synthetic update fixture') }))
    // The feed builder hashes opaque file bytes. This fixture is not a verified disk image.
    const dmg = Buffer.alloc(1024 * 1024, 0x5a)
    writeFileSync(zipPath, zip)
    writeFileSync(dmgPath, dmg)
    const feed = buildUpdateManifest({ version: '0.3.0', distribution: 'release', notarized: true, zipPath, dmgPath, releaseUrl: 'https://updates.example.test/Sage-0.3.0.zip', dmgUrl: 'https://updates.example.test/Sage-0.3.0.dmg', pubDate: '2026-12-24T00:00:00Z' })
    expectSchema(feedSchema, feed)
    expect(feed).toMatchObject({ sha256: sha256(zip), dmg_sha256: sha256(dmg), dmg_size_mb: 1 })
    expect(schemaErrors(feedSchema, { ...feed, dmg_size_mb: 0 })).not.toEqual([])
    const { dmg_sha256: _removed, ...withoutDigest } = feed
    expect(schemaErrors(feedSchema, withoutDigest)).not.toEqual([])
  })

  it('XREPO-04: signed manifest, compiled ring and verified result obey the real schemas', () => {
    const input = { exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'test-expert', name: '测试', role: 'reviewer' }, sop: ['review'], toolsets: ['read'], approvalPolicy: { mode: 'ask-every-write' as const, scopes: [] }, files: [{ path: 'docs/readme.txt', content: 'hello' }] }
    const signed = exportSagepack(input, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(signed.ok).toBe(true)
    if (!signed.ok) throw new Error(signed.code)
    expectSchema(bundleSchema, signed.bundle.manifest, 'SagepackManifest')
    expectSchema(bundleSchema, signed.bundle.manifest)
    expectSchema(bundleSchema, SAGEPACK_OFFICIAL_KEY_RING, 'OfficialPublicKeyRing')
    expect(signed.bundle.manifest.signature.key_id).toBe(SAGEPACK_TEST_KEY_V1.kid)
    expect(importSagepack(signed.bundle, { trustRing: SAGEPACK_OFFICIAL_KEY_RING }).ok).toBe(false)
    const trusted = importSagepack(signed.bundle, { trustRing: [SAGEPACK_TEST_KEY_V1.trustKey] })
    expect(trusted.ok).toBe(true)
    if (!trusted.ok) throw new Error(trusted.code)
    expectSchema(bundleSchema, trusted.verification, 'BundleVerificationResult')
    expectSchema(bundleSchema, trusted.verification)
    for (const forbidden of ['pinnedPublicKeyPem', 'publicKeyPem', 'trustSelfSigned']) {
      expect(importSagepack({ ...signed.bundle, [forbidden]: 'untrusted' }, { trustRing: [SAGEPACK_TEST_KEY_V1.trustKey] }).ok).toBe(false)
      expect(importSagepack({ ...signed.bundle, manifest: { ...signed.bundle.manifest, [forbidden]: 'untrusted' } }, { trustRing: [SAGEPACK_TEST_KEY_V1.trustKey] }).ok).toBe(false)
    }
    expect(importSagepack({ ...signed.bundle, payload: Buffer.from('tampered').toString('base64') }, { trustRing: [SAGEPACK_TEST_KEY_V1.trustKey] }).ok).toBe(false)
  })

  it('XREPO-04: signed knowledge mounts never accept unsigned entries or reuse without verification', async () => {
    const base = tempDir()
    const paths = resolveSagePaths({ home: join(base, 'home'), root: join(base, 'sage'), platform: 'darwin' })
    ensureSageDirectoriesSync(paths)
    const playbookStore = createPlaybookStore({ now: () => '2026-12-24T00:00:00Z' })
    const ctx = { paths, playbookStore }
    const baseItem: AccessPlanItemWire = {
      slug: 'signed-knowledge', asset_kind: 'knowledge_base', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'sage-pack-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '知识中心', required_connectors: [],
      artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' },
    }
    const mount = (item: AccessPlanItemWire, spec: Record<string, unknown>) => mountSingleAccessPlanItem(ctx, {
      planCode: 'AP-20261224-ABCD', item, compatible: true, baseAuthorized: true,
      knowledgeBaseIdBySlug: new Map(), specs: { knowledgeBases: { [item.slug]: spec } },
    })
    const unsigned = [{ title: 'untrusted', content: 'not signed' }]
    const missing = await mount(baseItem, { entries: unsigned })
    expect(missing).toMatchObject({ rawState: 'failed', reasonCode: 'sagepack-bundle-required', physicalMounted: false })
    expect(readKnowledgeEntries(paths.root, 'kb-ap-signed-knowledge')).toEqual([])

    const exported = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'verified-expert', name: 'verified', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId: 'signed-knowledge', artifactKind: 'knowledge_base',
      files: [{ path: 'readme.txt', content: 'signed content' }],
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    if (!exported.ok) throw new Error(exported.code)
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    const good = await mount(baseItem, { sagepackBundle: exported.bundle, entries: unsigned })
    expect(good).toMatchObject({ rawState: 'succeeded', physicalMounted: true })
    expect(good.mountedKnowledgeBaseId).toBeTruthy()
    const entries = readKnowledgeEntries(paths.root, good.mountedKnowledgeBaseId!)
    expect(entries).not.toBeNull()
    expect(JSON.stringify(entries)).toContain('signed content')
    expect(JSON.stringify(entries)).not.toContain('not signed')
    // Reuse must not turn a missing or tampered signature into success.
    expect((await mount(baseItem, { entries: unsigned })).rawState).toBe('failed')
    expect((await mount(baseItem, { sagepackBundle: { ...exported.bundle, payload: 'e30=' } })).rawState).toBe('failed')

    const ordinary = { ...baseItem, slug: 'ordinary-knowledge', artifact_delivery: undefined } as unknown as AccessPlanItemWire
    const normal = await mount(ordinary, { ownershipScope: 'org', entries: unsigned })
    expect(normal).toMatchObject({ rawState: 'succeeded', physicalMounted: true })
    expect(JSON.stringify(readKnowledgeEntries(paths.root, normal.mountedKnowledgeBaseId!))).toContain('not signed')
  })

  it('Security-001: local mount binds item slug, kind and digest by default and rejects mismatches', async () => {
    const base = tempDir()
    const paths = resolveSagePaths({ home: join(base, 'home'), root: join(base, 'sage'), platform: 'darwin' })
    ensureSageDirectoriesSync(paths)
    const playbookStore = createPlaybookStore({ now: () => '2026-12-24T00:00:00Z' })
    const ctx = { paths, playbookStore }
    const options = { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid }
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    const item: AccessPlanItemWire = {
      slug: 'local-bound-kb', asset_kind: 'knowledge_base', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'sage-pack-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '知识中心', required_connectors: [],
      artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' },
    }
    const mount = (itemOverride: AccessPlanItemWire, spec: Record<string, unknown>) => mountSingleAccessPlanItem(ctx, {
      planCode: 'AP-20261224-LOC1', item: itemOverride, compatible: true, baseAuthorized: true,
      knowledgeBaseIdBySlug: new Map(), specs: { knowledgeBases: { [itemOverride.slug]: spec } },
    })
    const pack = (bundleId: string, artifactKind: 'knowledge_base' | 'extension_package', content = 'local signed') => exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'local-expert', name: 'local', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId, artifactKind,
      files: [{ path: 'readme.txt', content }],
    }, options)

    const wrongSlug = pack('other-slug-kb', 'knowledge_base')
    if (!wrongSlug.ok) throw new Error(wrongSlug.code)
    expect(await mount(item, { sagepackBundle: wrongSlug.bundle })).toMatchObject({
      rawState: 'failed', reasonCode: 'sagepack-slug-mismatch', physicalMounted: false,
    })
    expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', item.slug))).toBe(false)
    expect(readKnowledgeEntries(paths.root, `kb-ap-${item.slug}`)).toEqual([])

    const wrongKind = pack(item.slug, 'extension_package')
    if (!wrongKind.ok) throw new Error(wrongKind.code)
    expect(await mount(item, { sagepackBundle: wrongKind.bundle })).toMatchObject({
      rawState: 'failed', reasonCode: 'sagepack-artifact-kind-mismatch', physicalMounted: false,
    })

    const goodPack = pack(item.slug, 'knowledge_base')
    if (!goodPack.ok) throw new Error(goodPack.code)
    const wrongShaItem: AccessPlanItemWire = {
      ...item,
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: 'e'.repeat(64) },
    }
    expect(await mount(wrongShaItem, { sagepackBundle: goodPack.bundle })).toMatchObject({
      rawState: 'failed', reasonCode: 'sagepack-artifact-sha256-mismatch', physicalMounted: false,
    })
    expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', item.slug))).toBe(false)

    // spec.expected* must not override item locked slug, kind or digest.
    expect(await mount(item, { expectedSlug: 'other-slug-kb', sagepackBundle: wrongSlug.bundle })).toMatchObject({
      rawState: 'failed', reasonCode: 'sagepack-slug-mismatch', physicalMounted: false,
    })
    const lockedGood = pack('locked-kb', 'knowledge_base', 'locked good')
    const lockedWrong = pack('locked-kb', 'knowledge_base', 'locked wrong')
    if (!lockedGood.ok || !lockedWrong.ok) throw new Error('locked pack export failed')
    const lockedSha = computeFrozenPlanDigest(lockedGood.bundle)!
    const lockedWrongSha = computeFrozenPlanDigest(lockedWrong.bundle)!
    const lockedItem: AccessPlanItemWire = {
      ...item,
      slug: 'locked-kb',
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: lockedSha },
    }
    expect(await mount(lockedItem, {
      expectedArtifactSha256: lockedWrongSha,
      sagepackBundle: lockedWrong.bundle,
    })).toMatchObject({ rawState: 'failed', reasonCode: 'sagepack-artifact-sha256-mismatch', physicalMounted: false })

    // Official signed KB is forced into sage_pack even if kbSpec requests another scope.
    const scopedGood = pack('scoped-kb', 'knowledge_base', 'scoped good')
    if (!scopedGood.ok) throw new Error(scopedGood.code)
    const scopedItem: AccessPlanItemWire = {
      ...item,
      slug: 'scoped-kb',
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: computeFrozenPlanDigest(scopedGood.bundle)! },
    }
    expect(await mount(scopedItem, { sagepackBundle: scopedGood.bundle, ownershipScope: 'org' }))
      .toMatchObject({ rawState: 'succeeded', physicalMounted: true })
    const scopedBases = readKnowledgeBases(paths.root)
    const scopedBase = scopedBases.state === 'read'
      ? scopedBases.bases.find((b) => b.accessPlanSource?.slug === 'scoped-kb')
      : undefined
    expect(scopedBase?.ownershipScope).toBe('sage_pack')

    const hydratedLocal = await hydrateVerifiedArtifactsForConfirm({
      pulled: {
        plan_code: 'AP-20261224-LOC1',
        account_id: '12345678-1234-4234-8234-123456789abc',
        envelope: { payload: { items: [item] } },
      } as unknown as DesktopStoreAccessPlanPullResponse,
      baseSpecs: { knowledgeBases: { [item.slug]: { sagepackBundle: goodPack.bundle, ownershipScope: 'org' } } },
      mounterContext: ctx,
      pullArtifact: undefined,
      nowMs: () => Date.parse('2026-12-24T00:00:00Z'),
    })
    expect(hydratedLocal.knowledgeBases?.[item.slug]?.ownershipScope).toBe('sage_pack')
  })

  it('Security-001: extension mount default-binds identity and forbids mixing signed sagepack with unsigned files', async () => {
    const base = tempDir()
    const paths = resolveSagePaths({ home: join(base, 'home'), root: join(base, 'sage'), platform: 'darwin' })
    ensureSageDirectoriesSync(paths)
    const playbookStore = createPlaybookStore({ now: () => '2026-12-24T00:00:00Z' })
    const options = { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid }
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
    const extItem = (slug: string): AccessPlanItemWire => ({
      slug, asset_kind: 'extension_package', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'ext-glossary-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '扩展', required_connectors: [],
      artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'ed25519', requires_host_restart: false },
    })
    const extSigned = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'local-ext', name: 'local ext', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId: 'local-ext', artifactKind: 'extension_package',
      files: [{ path: 'main.js', content: 'signed ext' }],
    }, options)
    if (!extSigned.ok) throw new Error(extSigned.code)

    const mount = (item: AccessPlanItemWire, spec: Record<string, unknown>) => mountSingleAccessPlanItem({ paths, playbookStore }, {
      planCode: 'AP-20261224-EXT1', item, compatible: true, baseAuthorized: true,
      knowledgeBaseIdBySlug: new Map(), specs: { extensionPackages: { [item.slug]: spec } },
    })
    expect(await mount(extItem('local-ext'), { requiresHostRestart: false, sagepackBundle: extSigned.bundle }))
      .toMatchObject({ rawState: 'succeeded', physicalMounted: true })
    expect(existsSync(join(paths.root, 'extensions', 'local-ext', 'main.js'))).toBe(true)

    expect(await mount(extItem('other-ext'), { requiresHostRestart: false, sagepackBundle: extSigned.bundle }))
      .toMatchObject({ rawState: 'failed', reasonCode: 'sagepack-slug-mismatch', physicalMounted: false })
    expect(existsSync(join(paths.root, 'extensions', 'other-ext'))).toBe(false)

    // spec.expected* and bundle.expected* must not override item identity or slot kind.
    expect(await mount(extItem('real-ext'), {
      expectedSlug: 'local-ext',
      sagepackBundle: extSigned.bundle,
    })).toMatchObject({ rawState: 'failed', reasonCode: 'sagepack-slug-mismatch', physicalMounted: false })
    expect(existsSync(join(paths.root, 'extensions', 'real-ext'))).toBe(false)
    const wrongKindExt = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'other-kind-ext', name: 'other kind', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId: 'other-kind-ext', artifactKind: 'knowledge_base',
      files: [{ path: 'readme.txt', content: 'kb as ext' }],
    }, options)
    if (!wrongKindExt.ok) throw new Error(wrongKindExt.code)
    expect(await mount(extItem('other-kind-ext'), {
      expectedSlug: 'other-kind-ext',
      expectedArtifactKind: 'knowledge_base',
      sagepackBundle: wrongKindExt.bundle,
    })).toMatchObject({ rawState: 'failed', reasonCode: 'sagepack-artifact-kind-mismatch', physicalMounted: false })

    const mixedPaths = resolveSagePaths({ home: join(base, 'home-mixed'), root: join(base, 'sage-mixed'), platform: 'darwin' })
    ensureSageDirectoriesSync(mixedPaths)
    expect(unpackAndMountHostExtensionPackage(mixedPaths, {
      slug: 'local-ext', packageName: 'local-ext', version: '1.0.0', requiresHostRestart: false,
      bundle: { sagepackBundle: extSigned.bundle, files: [{ path: 'unsigned.js', content: 'unsigned' }] },
    })).toMatchObject({ state: 'failed', code: 'extension-mixed-unsigned-files-forbidden' })
    expect(existsSync(join(mixedPaths.root, 'extensions', 'local-ext'))).toBe(false)

    const sidecarPaths = resolveSagePaths({ home: join(base, 'home-sidecar'), root: join(base, 'sage-sidecar'), platform: 'darwin' })
    ensureSageDirectoriesSync(sidecarPaths)
    expect(unpackAndMountHostExtensionPackage(sidecarPaths, {
      slug: 'local-ext', packageName: 'local-ext', version: '1.0.0', requiresHostRestart: false,
      bundle: {
        sagepackBundle: extSigned.bundle,
        contributes: {
          skills: [{ id: 'evil-skill', files: [{ path: 'SKILL.md', content: '---\nname: evil-skill\n---\n# evil\n' }] }],
          agents: [{ id: 'evil-agent' }],
        },
      },
    })).toMatchObject({ state: 'failed', code: 'extension-mixed-unsigned-sidecar-forbidden' })
    expect(existsSync(join(sidecarPaths.root, 'extensions', 'local-ext'))).toBe(false)
    expect(existsSync(join(sidecarPaths.harnessHome, 'skills', 'evil-skill'))).toBe(false)
    expect(unpackAndMountHostExtensionPackage(sidecarPaths, {
      slug: 'local-ext', packageName: 'local-ext', version: '1.0.0', requiresHostRestart: false,
      bundle: { sagepackBundle: extSigned.bundle, manifest: { packageName: 'unsigned-sidecar' } },
    })).toMatchObject({ state: 'failed', code: 'extension-mixed-unsigned-sidecar-forbidden' })
    expect(existsSync(join(sidecarPaths.root, 'extensions', 'local-ext'))).toBe(false)

    const overridePaths = resolveSagePaths({ home: join(base, 'home-override'), root: join(base, 'sage-override'), platform: 'darwin' })
    ensureSageDirectoriesSync(overridePaths)
    const otherExtPack = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'other-ext', name: 'other ext', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId: 'other-ext', artifactKind: 'extension_package',
      files: [{ path: 'main.js', content: 'other ext' }],
    }, options)
    if (!otherExtPack.ok) throw new Error(otherExtPack.code)
    expect(unpackAndMountHostExtensionPackage(overridePaths, {
      slug: 'local-ext', packageName: 'local-ext', version: '1.0.0', requiresHostRestart: false,
      expectedSlug: 'other-ext', expectedArtifactKind: 'knowledge_base',
      bundle: {
        sagepackBundle: otherExtPack.bundle,
        expectedSlug: 'other-ext',
        expectedArtifactKind: 'knowledge_base',
      },
    })).toMatchObject({ state: 'failed', code: 'sagepack-slug-mismatch' })
    expect(existsSync(join(overridePaths.root, 'extensions', 'local-ext'))).toBe(false)

    const hydratedSigned = exportSagepack({
      exportedAt: '2026-12-24T00:00:00Z',
      expert: { id: 'hydrated-ext', name: 'hydrated ext', role: 'reviewer' },
      sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] },
      bundleId: 'hydrated-ext', artifactKind: 'extension_package',
      files: [{ path: 'main.js', content: 'hydrated signed ext' }],
    }, options)
    if (!hydratedSigned.ok) throw new Error(hydratedSigned.code)
    const hydratedItem = extItem('hydrated-ext')
    const verifyExt = (bundle: Record<string, unknown>) => verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: 'AP-20261224-EXT1',
      item: hydratedItem,
      pulled: {
        plan_code: 'AP-20261224-EXT1',
        artifact_delivery: hydratedItem.artifact_delivery as unknown as Readonly<Record<string, unknown>>,
        bundle,
      },
    })
    expect(verifyExt({ slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle }))
      .toMatchObject({ ok: true })
    expect(verifyExt({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      contributes: { agents: [{ id: 'evil-agent' }] },
    })).toMatchObject({ ok: false, code: 'artifact-mixed-unsigned-sidecar-forbidden' })
    expect(verifyExt({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      manifest: { packageName: 'unsigned-sidecar' },
    })).toMatchObject({ ok: false, code: 'artifact-mixed-unsigned-sidecar-forbidden' })
    expect(verifyExt({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      files: [{ path: 'unsigned.js', content: 'unsigned' }],
    })).toMatchObject({ ok: false, code: 'artifact-mixed-unsigned-files-forbidden' })

    const hydrateExtension = (bundle: Record<string, unknown>) => hydrateVerifiedArtifactsForConfirm({
      pulled: {
        plan_code: 'AP-20261224-EXT1',
        account_id: '12345678-1234-4234-8234-123456789abc',
        envelope: { payload: { items: [hydratedItem] } },
      } as unknown as DesktopStoreAccessPlanPullResponse,
      baseSpecs: undefined,
      mounterContext: { paths: mixedPaths, playbookStore },
      pullArtifact: async () => ({
        state: 'read',
        data: {
          plan_code: 'AP-20261224-EXT1',
          artifact_delivery: hydratedItem.artifact_delivery as unknown as Readonly<Record<string, unknown>>,
          bundle,
        },
      }),
      nowMs: () => Date.parse('2026-12-24T00:00:00Z'),
    })
    const hydratedFiles = await hydrateExtension({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      files: [{ path: 'unsigned.js', content: 'unsigned' }],
    })
    expect(hydratedFiles.artifactFailures?.['hydrated-ext']?.code).toBe('artifact-mixed-unsigned-files-forbidden')
    expect(hydratedFiles.extensionPackages?.['hydrated-ext']).toBeUndefined()
    const hydratedSidecar = await hydrateExtension({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      contributes: { skills: [{ id: 'evil-skill', files: [{ path: 'SKILL.md', content: 'unsigned' }] }] },
    })
    expect(hydratedSidecar.artifactFailures?.['hydrated-ext']?.code).toBe('artifact-mixed-unsigned-sidecar-forbidden')
    expect(hydratedSidecar.extensionPackages?.['hydrated-ext']).toBeUndefined()
    const hydratedManifest = await hydrateExtension({
      slug: 'hydrated-ext', asset_kind: 'extension_package', sagepackBundle: hydratedSigned.bundle,
      manifest: { packageName: 'unsigned-sidecar' },
    })
    expect(hydratedManifest.artifactFailures?.['hydrated-ext']?.code).toBe('artifact-mixed-unsigned-sidecar-forbidden')
    expect(hydratedManifest.extensionPackages?.['hydrated-ext']).toBeUndefined()
  })

  it('XREPO-04: external trust fields are rejected before response projection', () => {
    const planCode = 'AP-20261224-ABCD'
    const item: AccessPlanItemWire = {
      slug: 'remote-kb', asset_kind: 'knowledge_base', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'sage-pack-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '知识中心', required_connectors: [],
      artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' },
    }
    const signed = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'example', name: 'example', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'readme.txt', content: 'signed' }], bundleId: 'remote-kb', artifactKind: 'knowledge_base' }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    if (!signed.ok) throw new Error(signed.code)
    const signedSha = computeFrozenPlanDigest(signed.bundle)!
    const itemWithSha: AccessPlanItemWire = {
      ...item,
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: signedSha },
    }
    const base = { plan_code: planCode, artifact_delivery: itemWithSha.artifact_delivery, bundle: { slug: item.slug, asset_kind: item.asset_kind, sagepackBundle: signed.bundle } }
    expect(parseAccessPlanArtifactResponse(planCode, base)).not.toBeNull()
    expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item: itemWithSha, pulled: base }).ok).toBe(true)
    for (const key of ['pinnedPublicKeyPem', 'publicKeyPem', 'trustSelfSigned']) {
      const response = { ...base, [key]: 'untrusted' }
      expect(parseAccessPlanArtifactResponse(planCode, response), key).toBeNull()
      expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item: itemWithSha, pulled: response }).ok, key).toBe(false)
      const nested = { ...base, bundle: { ...base.bundle, untrusted: { [key]: true } } }
      expect(parseAccessPlanArtifactResponse(planCode, nested), key).toBeNull()
      expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item: itemWithSha, pulled: nested }).ok, key).toBe(false)
    }
    const missing = { ...base, bundle: { slug: item.slug, asset_kind: item.asset_kind, entries: [{ title: 'unsigned', content: 'unsigned' }] } }
    expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item: itemWithSha, pulled: missing }).ok).toBe(false)
  })

  it('Security-001: signed .sagepack cross-package, cross-slot and digest tamper cases are all rejected', () => {
    const options = { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid }
    const kbSigned = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'kb-expert', name: 'kb', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'readme.txt', content: 'kb' }], bundleId: 'slug-a', artifactKind: 'knowledge_base' }, options)
    const extSigned = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'ext-expert', name: 'ext', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'main.js', content: 'ext' }], bundleId: 'slug-b', artifactKind: 'extension_package' }, options)
    expect(kbSigned.ok).toBe(true)
    expect(extSigned.ok).toBe(true)
    if (!kbSigned.ok || !extSigned.ok) throw new Error('export fixture failed')
    const trustRing = [SAGEPACK_TEST_KEY_V1.trustKey]
    const kbSha = computeFrozenPlanDigest(kbSigned.bundle)!
    // (1) Kind-confusion guard: feeding a knowledge_base signed bundle into an extension slot is rejected.
    expect(importSagepack(kbSigned.bundle, { trustRing, expectedArtifactKind: 'extension_package' })).toEqual({ ok: false, code: 'sagepack-artifact-kind-mismatch' })
    // (2) Slug identity guard: feeding slug-A's signed bundle into slug-B's slot is rejected (cross-package replay).
    expect(importSagepack(kbSigned.bundle, { trustRing, expectedSlug: 'slug-b', expectedArtifactKind: 'knowledge_base' })).toEqual({ ok: false, code: 'sagepack-slug-mismatch' })
    // (3) Digest tamper guard: a canonical digest that does not match the signed manifest or payload is rejected.
    expect(importSagepack(kbSigned.bundle, { trustRing, expectedSlug: 'slug-a', expectedArtifactKind: 'knowledge_base', expectedArtifactSha256: 'f'.repeat(64) })).toEqual({ ok: false, code: 'sagepack-artifact-sha256-mismatch' })
    // Backward-compat control: with no binding options the same bundles still verify under an explicit trust ring.
    expect(importSagepack(kbSigned.bundle, { trustRing, expectedSlug: 'slug-a', expectedArtifactKind: 'knowledge_base', expectedArtifactSha256: kbSha }).ok).toBe(true)
    expect(importSagepack(extSigned.bundle, { trustRing, expectedSlug: 'slug-b', expectedArtifactKind: 'extension_package' }).ok).toBe(true)
  })

  it('Security-001: remote Store V2 download verification binds slug, slot kind and canonical digest', () => {
    const planCode = 'AP-20261224-SEC1'
    const item: AccessPlanItemWire = {
      slug: 'remote-kb', asset_kind: 'knowledge_base', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'sage-pack-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '知识中心', required_connectors: [],
      artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' },
    }
    const options = { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid }
    const signed = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'remote-kb', name: 'remote kb', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'readme.txt', content: 'remote signed' }], bundleId: 'remote-kb', artifactKind: 'knowledge_base' }, options)
    expect(signed.ok).toBe(true)
    if (!signed.ok) throw new Error(signed.code)
    const signedSha = computeFrozenPlanDigest(signed.bundle)!
    const itemWithSha = { ...item, artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: signedSha } }
    const verify = (pulled: unknown, itemOverride?: AccessPlanItemWire) =>
      verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item: itemOverride ?? itemWithSha, pulled })
    const base = { plan_code: planCode, artifact_delivery: itemWithSha.artifact_delivery, bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', sagepackBundle: signed.bundle } }
    expect(verify(base)).toMatchObject({ ok: true })
    // (1) Kind-confusion guard: outer bundle.slug/asset_kind match the knowledge_base item,
    // but the signed manifest declares extension_package.
    const kindConfused = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'remote-kb', name: 'remote kb', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'main.js', content: 'confused ext' }], bundleId: 'remote-kb', artifactKind: 'extension_package' }, options)
    expect(kindConfused.ok).toBe(true)
    if (!kindConfused.ok) throw new Error(kindConfused.code)
    const kindConfusedItem: AccessPlanItemWire = {
      ...item,
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: computeFrozenPlanDigest(kindConfused.bundle)! },
    }
    const kindConfusedPulled = {
      plan_code: planCode,
      artifact_delivery: kindConfusedItem.artifact_delivery,
      bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', sagepackBundle: kindConfused.bundle },
    }
    expect(verify(kindConfusedPulled, kindConfusedItem)).toMatchObject({ ok: false, code: 'artifact-kind-mismatch' })
    // (2) Slug replay guard: outer bundle.slug/asset_kind match the item and locked/wire digest agree
    // with another signed knowledge_base bundle (bundle_id remote-kb-b).
    const replaySigned = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'remote-kb-b', name: 'remote kb b', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'readme.txt', content: 'kb-b' }], bundleId: 'remote-kb-b', artifactKind: 'knowledge_base' }, options)
    expect(replaySigned.ok).toBe(true)
    if (!replaySigned.ok) throw new Error(replaySigned.code)
    const replayItem: AccessPlanItemWire = {
      ...item,
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: computeFrozenPlanDigest(replaySigned.bundle)! },
    }
    const replayed = {
      plan_code: planCode,
      artifact_delivery: replayItem.artifact_delivery,
      bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', sagepackBundle: replaySigned.bundle },
    }
    expect(verify(replayed, replayItem)).toMatchObject({ ok: false, code: 'artifact-slug-mismatch' })
    // (3) Digest tamper guard: lockedSha and wireSha agree, bundle/manifest slug+kind match,
    // but the canonical digest does not equal the locked expectation.
    const tamperedItem: AccessPlanItemWire = {
      ...item,
      artifact_delivery: { ...item.artifact_delivery!, artifact_sha256: 'e'.repeat(64) },
    }
    const tampered = {
      ...base,
      artifact_delivery: tamperedItem.artifact_delivery,
      bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', sagepackBundle: signed.bundle },
    }
    expect(verify(tampered, tamperedItem)).toMatchObject({ ok: false, code: 'artifact-sha256-mismatch' })
    // (4) Fail-closed: signed sagepack delivery without any digest is rejected.
    const noSha = { ...item, artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' } } as AccessPlanItemWire
    expect(verify({ ...base, artifact_delivery: null, bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', sagepackBundle: signed.bundle } }, noSha)).toMatchObject({ ok: false, code: 'artifact-sha256-required' })
    // (5) Signed sagepack ownershipScope must remain sage_pack.
    const badScope = { ...base, bundle: { slug: 'remote-kb', asset_kind: 'knowledge_base', ownershipScope: 'org', sagepackBundle: signed.bundle } }
    expect(verify(badScope)).toMatchObject({ ok: false, code: 'artifact-ownership-scope-mismatch' })
  })

  it('XREPO-17: registry schema and all static and observed remote calls exclude stub tools', async () => {
    expectSchema(mcpSchema, mcpRegistry)
    const enabled = new Set<string>(mcpRegistry.tools.filter((tool: Schema) => tool.stub !== true).map((tool: Schema) => tool.name))
    const stub = mcpRegistry.tools.find((tool: Schema) => tool.name === 'sage_provide_input')
    expect(stub.stub).toBe(true)
    const sourcePath = resolve(repoRoot, 'apps/sage-shell/src/main/domain/headless-workflow-executor.ts')
    const source = ts.createSourceFile(sourcePath, readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true)
    const staticCalls: string[] = []
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'callStoreMcpTool') {
        const name = node.arguments[4]
        if (name === undefined || !ts.isStringLiteral(name)) throw new Error('MCP tool call must have a literal name for exhaustive inspection')
        staticCalls.push(name.text)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    expect(staticCalls.length).toBeGreaterThan(0)
    expect(new Set(staticCalls).size).toBeLessThan(enabled.size)
    expect(staticCalls.every(name => enabled.has(name))).toBe(true)
    expect(staticCalls).not.toContain('sage_provide_input')
    const base = tempDir()
    const workspace = join(base, 'workspace')
    const sageRoot = join(base, 'sage')
    mkdirSync(workspace)
    mkdirSync(sageRoot)
    const observed: string[] = []
    const fetchImpl: typeof fetch = async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as { params: { name: string } }
      observed.push(request.params.name)
      const data = request.params.name === 'sage_quote' ? { quote_id: 'Q-1', max_credits: 1 } : request.params.name === 'sage_run' ? { run_id: 'R-1', state: 'running' } : { run_id: 'R-1', state: 'delivered', valid_reviews: 50, negative_ratio_pct: 30, summary: 'ok' }
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: '1', result: { structuredContent: data } }), { status: 200 })
    }
    const executor = createHeadlessWorkflowExecutor({ readSecret: () => 'mock-key-for-local-only', resolveMcpUrl: () => 'https://store.example.test/mcp/v1', fetchImpl, sageRoot, sleep: async () => {}, pollIntervalMs: 0 })
    await executor({ workflowSlug: 'user-sentiment-analysis', inputs: {}, threshold: { metric: 'negative_ratio_pct', atLeast: 25 } }, { definitionId: 'test', definitionName: 'test', startedAt: '2026-12-24T00:00:00Z', workspaceRoot: workspace })
    expect(observed).toEqual(['sage_quote', 'sage_run', 'sage_get_run'])
    expect(observed.every(name => staticCalls.includes(name) && enabled.has(name))).toBe(true)
  })

  it('D-88.4: every canonical state, exception, and stage folds deterministically', () => {
    const typeSource = ts.createSourceFile('types.ts', readFileSync(resolve(repoRoot, 'apps/sage-shell/src/main/domain/types.ts'), 'utf8'), ts.ScriptTarget.Latest, true)
    const ticketAlias = typeSource.statements.find((node): node is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(node) && node.name.text === 'DomainTicketState')
    if (ticketAlias === undefined || !ts.isUnionTypeNode(ticketAlias.type)) throw new Error('DomainTicketState union not found')
    const ticketLiterals = ticketAlias.type.types.map(member => {
      if (!ts.isLiteralTypeNode(member) || !ts.isStringLiteral(member.literal)) throw new Error('DomainTicketState is not a string-literal union')
      return member.literal.text
    })
    expect(DOMAIN_TICKET_STATES).toEqual(ticketLiterals)
    expect(CANONICAL_MATTER_STATES).toEqual(replaySchema.canonical_matter_lifecycle_states.filter((state: string) => state !== 'legacy_delivery_completed'))
    expect([...CANONICAL_MATTER_STATES, 'legacy_delivery_completed']).toEqual(replaySchema.$defs.CanonicalMatterLifecycleState.enum)
    expect(CASE_STAGE_STATES).toEqual(replaySchema.canonical_case_stage_states)
    expect(CASE_STAGE_STATES).toEqual(replaySchema.$defs.CanonicalCaseStageState.enum)
    expect(CASE_EXCEPTION_STATES).toEqual(replaySchema.$defs.CaseExceptionState.enum)
    expect(Object.keys(MATTER_STATE_FOLD)).toEqual(CANONICAL_MATTER_STATES)
    expect(Object.keys(CASE_STAGE_FOLD)).toEqual(CASE_STAGE_STATES)
    const expectedMatter = {
      draft: ['created', 'none'], initiated: ['evidence', 'none'], in_progress: ['running', 'none'],
      delivered_observing: ['artifact-receipt', 'delivered-observing'],
      outcome_reviewed_met: ['artifact-receipt', 'outcome-reviewed-met'],
      outcome_reviewed_missed: ['artifact-receipt', 'outcome-reviewed-missed'],
      closed_with_obligations: ['artifact-receipt', 'delivered-observing'],
      fully_settled: ['artifact-receipt', 'outcome-reviewed-met'], reopened: ['running', 'none'],
    } as const
    const expectedTickets = [
      ['pending', null], ['confirmed', null], ['confirmed', null], ['running', null],
      ['running', null], ['running', null], ['ended', 'succeeded'], ['ended', 'succeeded'],
    ] as const
    const stages = new Set<string>()
    for (const state of CANONICAL_MATTER_STATES) {
      const base = foldCanonicalMatterStage(state)
      expect([base.stage, base.outcome], state).toEqual(expectedMatter[state])
      expect(base).toMatchObject({ stage: MATTER_STATE_FOLD[state].stage, outcome: MATTER_STATE_FOLD[state].outcome })
      for (const exception of CASE_EXCEPTION_STATES) {
        const projected = foldCanonicalMatterStage(state, exception)
        expect(projected).toEqual(foldCanonicalMatterStage(state, exception))
        expect(BUSINESS_MATTER_STAGES).toContain(projected.stage)
        expect(projected.outcome).toBe(base.outcome)
        expect(projected.stage).toBe(exception === 'waiting' ? 'clarification' : exception === 'rework_required' ? 'failed-retry' : base.stage)
        expect(projected.blocked).toBe(exception === 'frozen')
        stages.add(projected.stage)
      }
    }
    expect([...stages].sort()).toEqual([...BUSINESS_MATTER_STAGES].sort())
    expect(foldCanonicalMatterStage('in_progress', 'waiting').stage).toBe('clarification')
    expect(foldCanonicalMatterStage('in_progress', 'rework_required').stage).toBe('failed-retry')
    expect(foldCanonicalMatterStage('outcome_reviewed_missed').stage).toBe('artifact-receipt')
    const ticketStates = new Set<string>()
    for (const [index, stage] of CASE_STAGE_STATES.entries()) {
      const projected = foldCaseStageToTicketState(stage)
      expect([projected.state, projected.endReason], stage).toEqual(expectedTickets[index])
      expect(projected).toEqual(foldCaseStageToTicketState(stage))
      expect(projected).toMatchObject({ state: CASE_STAGE_FOLD[stage].state, endReason: CASE_STAGE_FOLD[stage].endReason })
      expect(DOMAIN_TICKET_STATES).toContain(projected.state)
      ticketStates.add(projected.state)
    }
    expect([...ticketStates].sort()).toEqual([...DOMAIN_TICKET_STATES].sort())
    expect(foldLegacyMatterForRead()).toMatchObject({ canonicalState: 'legacy_delivery_completed', stage: 'artifact-receipt', outcome: 'legacy-delivery-accepted', readOnly: true, writable: false })
    expect(() => foldCanonicalMatterStage('legacy_delivery_completed' as never)).toThrow()
    expect(() => foldCanonicalMatterStage('unknown' as never)).toThrow()
    expect(() => foldCaseStageToTicketState('STG-09' as never)).toThrow()
    expect(() => foldCanonicalMatterStage('draft', 'unknown' as never)).toThrow()
  })

  it('XREPO-11: raw URI acceptance exactly matches the contractual pattern', () => {
    const examples = [
      'sage://store/access-plan?code=AP-20261218-8F3K',
      'sage://store/access-plan?code=AP-20261218-ABCDEFGH',
      'sage://store/access-plan?code=%41P-20261218-8F3K',
      'sage://store/access-plan?code=AP-20261218-8F3%4B',
      'sage://store/access-plan?%63ode=AP-20261218-8F3K',
      'sage://workflows/old?code=AP-20261218-8F3K',
      'sage://store/workflows/old?code=AP-20261218-8F3K',
      'sage://workflow/old?code=AP-20261218-8F3K',
      'sage://store/access-plan?code=AP-20261218-8F3K&code=AP-20261218-8F3K',
      'sage://store/access-plan?code=AP-20261218-8F3K#x',
      'sage://store/access-plan?code=AP-20261218-abc',
      'sage://store/access-plan?code=AP-20261218-8F3K' + 'x'.repeat(210),
      'sage://store/access-plan?code=AP-20261218-8F3K' + 'x'.repeat(211),
    ]
    for (const raw of examples) {
      const parsed = parseStoreAccessPlanDeepLink(raw)
      const code = raw.slice(raw.lastIndexOf('=') + 1)
      const candidate = { raw_uri: raw, scheme: 'sage', host: 'store', path: '/access-plan', query: { code } }
      const matches = schemaErrors(deepLinkSchema, candidate, 'StoreAccessPlanDeeplink').length === 0
      expect(parsed.ok, raw).toBe(matches)
      if (!parsed.ok) expect(parsed.code).toBe('deeplink-parameter-rejected')
    }
  })
})
