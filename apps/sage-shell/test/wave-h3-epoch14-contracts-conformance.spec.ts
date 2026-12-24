import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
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
import { parseAccessPlanArtifactResponse } from '../src/main/commerce/store-files-and-deliverables.js'
import { verifyDownloadedAccessPlanArtifact } from '../src/main/commerce/desktop-store-access-plan.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import type { AccessPlanItemWire } from '../src/domain/access-plan-contracts.js'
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
    expect(importSagepack(signed.bundle).ok).toBe(false)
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

  it('XREPO-04: external trust fields are rejected before response projection', () => {
    const planCode = 'AP-20261224-ABCD'
    const item: AccessPlanItemWire = {
      slug: 'remote-kb', asset_kind: 'knowledge_base', pinned_version: '1.0.0',
      capability_standard_version: '1.0.0', engine_interface_version: 'sage-pack-v1', dependency_tier: 'all',
      required: true, permission_tier: 'read_only', sanbao_bucket: '知识中心', required_connectors: [],
      artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519' },
    }
    const signed = exportSagepack({ exportedAt: '2026-12-24T00:00:00Z', expert: { id: 'example', name: 'example', role: 'reviewer' }, sop: [], toolsets: [], approvalPolicy: { mode: 'ask-every-write', scopes: [] }, files: [{ path: 'readme.txt', content: 'signed' }] }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    if (!signed.ok) throw new Error(signed.code)
    const base = { plan_code: planCode, artifact_delivery: null, bundle: { slug: item.slug, asset_kind: item.asset_kind, sagepackBundle: signed.bundle } }
    expect(parseAccessPlanArtifactResponse(planCode, base)).not.toBeNull()
    expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item, pulled: base }).ok).toBe(true)
    for (const key of ['pinnedPublicKeyPem', 'publicKeyPem', 'trustSelfSigned']) {
      const response = { ...base, [key]: 'untrusted' }
      expect(parseAccessPlanArtifactResponse(planCode, response), key).toBeNull()
      expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item, pulled: response }).ok, key).toBe(false)
      const nested = { ...base, bundle: { ...base.bundle, untrusted: { [key]: true } } }
      expect(parseAccessPlanArtifactResponse(planCode, nested), key).toBeNull()
      expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item, pulled: nested }).ok, key).toBe(false)
    }
    const missing = { ...base, bundle: { slug: item.slug, asset_kind: item.asset_kind, entries: [{ title: 'unsigned', content: 'unsigned' }] } }
    expect(verifyDownloadedAccessPlanArtifact({ expectedPlanCode: planCode, item, pulled: missing }).ok).toBe(false)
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
