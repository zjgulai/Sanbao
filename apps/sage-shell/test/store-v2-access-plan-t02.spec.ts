import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { canonicalJson } from '../src/base/canonical-json.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  normalizeKnowledgeOwnershipScope,
  type AccessPlanItemWire,
} from '../src/domain/access-plan-contracts.js'
import {
  createAccessPlanCoordinator,
  type AccessPlanComponentSupplementalSpecs,
} from '../src/main/commerce/access-plan-coordinator.js'
import { isAccessPlanItemCompatible } from '../src/main/commerce/access-plan-item-mounters.js'
import {
  createAccessPlanReceiptQueue,
  type AccessPlanReceiptQueue,
} from '../src/main/commerce/access-plan-receipt-queue.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { readExpertDirectory } from '../src/main/extensions/expert-directory-store.js'
import { skillBodyExists } from '../src/main/extensions/skill-install.js'
import { readExpertKnowledgeBindings } from '../src/main/knowledge/expert-kb-bindings.js'
import { readKnowledgeBases } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { exportSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import {
  CAPABILITY_SEVEN_DIMENSIONS,
  computeCapabilitySevenDimVector,
  evaluateCapabilitySevenDimGate,
} from '../src/security/capability-registry.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const ACCOUNT_ID = '12345678-1234-4234-8234-123456789abc'
const PLAN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const PLAN_CODE = 'AP-20261218-8F3K'
const FAKE_API_KEY = 'sk-live-SuperSecretApiKey987654321'

function makeFakeLogtoJwt(scopes: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'at+jwt' }), 'utf8').toString('base64url')
  const body = Buffer.from(
    JSON.stringify({
      iss: 'https://auth.sagegogo.com/oidc',
      sub: 'user_logto_01',
      aud: 'https://api.store.sagegogo.com',
      scope: scopes,
      exp: 1_900_000_000,
    }),
    'utf8',
  ).toString('base64url')
  const sig = Buffer.from('signature-bytes-for-test-only-123456', 'utf8').toString('base64url')
  return `${header}.${body}.${sig}`
}

function buildUpstreamPlanPullWire(options: {
  readonly planCode?: string
  readonly items: readonly AccessPlanItemWire[]
  readonly automationSlugs?: readonly string[]
}) {
  const planCode = options.planCode ?? PLAN_CODE
  const scopeObj = {
    schema_version: '1.0',
    brand: ['acme'],
    market: ['US'],
    channel: ['shopify'],
    product: ['sku-core-001'],
    period: { mode: 'unbounded' },
    campaign: '*',
  }
  const payload = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: PLAN_ID,
    plan_code: planCode,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_01',
    issued_at: '2026-12-18T00:00:00.000Z',
    expires_at: '2027-01-01T00:00:00.000Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: scopeObj,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(scopeObj), 'utf8')),
    sanbao_resource_mapping: {
      工作流: options.items.filter((i) => i.asset_kind === 'workflow').map((i) => i.slug),
      专家: options.items.filter((i) => i.asset_kind === 'workbench').map((i) => i.slug),
      知识中心: options.items.filter((i) => i.asset_kind === 'knowledge_base').map((i) => i.slug),
      扩展: options.items
        .filter((i) => i.asset_kind === 'skill' || i.asset_kind === 'tool_service' || i.asset_kind === 'extension_package')
        .map((i) => i.slug),
      自动化: [...(options.automationSlugs ?? [])],
    },
    items: [...options.items],
  }
  const payloadSha256 = sha256Hex(Buffer.from(canonicalJson(payload), 'utf8'))
  return {
    plan_id: PLAN_ID,
    plan_code: planCode,
    account_id: ACCOUNT_ID,
    plan_state: 'claimed_pending' as const,
    receipt_overall_state: 'pending' as const,
    envelope: {
      format: ACCESS_PLAN_ENVELOPE_FORMAT,
      payload,
      payload_sha256: payloadSha256,
      signing_key_id: 'sage-store-ap-k1',
      signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
      signature: 'a'.repeat(64),
    },
    verification_hint: {
      expected_account_id: ACCOUNT_ID,
      expected_payload_sha256: payloadSha256,
      max_permission_tier: 'read_only' as const,
    },
  }
}

function makePlanItem(
  slug: string,
  assetKind: AccessPlanItemWire['asset_kind'],
  bucket: AccessPlanItemWire['sanbao_bucket'],
  overrides?: Partial<AccessPlanItemWire>,
): AccessPlanItemWire {
  return {
    slug,
    asset_kind: assetKind,
    pinned_version: '1.2.0',
    capability_standard_version: '1.0.0',
    engine_interface_version: 'mcp-v1',
    dependency_tier: 'all',
    required: true,
    permission_tier: 'read_only',
    sanbao_bucket: bucket,
    required_connectors: [],
    ...overrides,
  }
}

function withIsolatedRoot(fn: (ctx: {
  readonly rootDir: string
  readonly paths: ReturnType<typeof resolveSagePaths>
}) => Promise<void> | void) {
  return async () => {
    const baseTmp = mkdtempSync(join(tmpdir(), 'sage-ap-t02-'))
    const rootDir = join(baseTmp, 'sage-root')
    const paths = resolveSagePaths({ home: join(baseTmp, 'home'), platform: 'darwin', root: rootDir })
    ensureSageDirectoriesSync(paths)
    try {
      await fn({ rootDir, paths })
    } finally {
      rmSync(baseTmp, { recursive: true, force: true })
    }
  }
}

function createHarnessStores(
  paths: ReturnType<typeof resolveSagePaths>,
  receiptQueue: AccessPlanReceiptQueue,
  options?: { readonly onAutomationExecute?: () => void },
) {
  let seq = 0
  const nextId = () => `id-${String(++seq).padStart(4, '0')}`
  const playbookStore = createPlaybookStore({
    filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
    runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
    now: () => '2026-12-18T05:00:00.000Z',
    nextId: () => `pb-${nextId()}`,
    isRunBlocked: (pb) => receiptQueue.isPlaybookBlocked(pb),
  })
  const automationStore = createAutomationStore({
    definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
    runsFile: join(paths.root, DATA_FILES.automationRuns),
    now: () => '2026-12-18T05:00:00.000Z',
    nextId,
    randomKey: () => Buffer.alloc(32, 0x42),
    checkAccessPlanBlock: (def) => receiptQueue.isAutomationBlocked(def),
    execute: async (playbookRef) => {
      options?.onAutomationExecute?.()
      return { ok: true as const, runRef: `run-${playbookRef}` }
    },
  })
  const connectorRegistry = createConnectorRegistry({
    sageRoot: paths.root,
    vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: null }),
  })
  return { playbookStore, automationStore, connectorRegistry }
}

beforeEach(() => {
  setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
})

afterEach(() => {
  setSagepackTrustRingForTests(null)
})

describe('AP-T02: 5-Category Coordinator, WP-D08-10 7-Dim Gate, partial_blocked Lock & Receipt Retry Queue', () => {
  it(
    '③ detects 5-category resource reuse in Dry-Run Diff, persists 6-layer ownershipScope + signed .sagepack, and replays idempotently with 0 duplicates',
    withIsolatedRoot(async ({ paths }) => {
      expect(normalizeKnowledgeOwnershipScope('my')).toBe('personal')
      expect(normalizeKnowledgeOwnershipScope('org')).toBe('org')
      expect(normalizeKnowledgeOwnershipScope('domain')).toBe('business_domain')
      expect(normalizeKnowledgeOwnershipScope('scenario')).toBe('business_scenario')
      expect(normalizeKnowledgeOwnershipScope('company')).toBe('company')
      expect(normalizeKnowledgeOwnershipScope('sage_pack')).toBe('sage_pack')

      for (const liveEngineId of [
        'mcp-review-v1',
        'desktop-wb-v1',
        'skill-cv-v1',
        'sage-pack-v1',
        'ext-rubric-v1',
        'svc-collector-v1',
        'mcp-v1',
      ]) {
        expect(isAccessPlanItemCompatible(makePlanItem('live-slug', 'skill', '扩展', {
          engine_interface_version: liveEngineId,
        }))).toBe(true)
      }
      for (const unsupportedEngineId of ['gap-spec-v1', 'gap-wb-v1', 'mcp-review-v99', 'unknown-iface']) {
        expect(isAccessPlanItemCompatible(makePlanItem('gap-slug', 'skill', '扩展', {
          engine_interface_version: unsupportedEngineId,
        }))).toBe(false)
      }

      const exportedPack = exportSagepack({
        exportedAt: '2026-12-18T04:00:00.000Z',
        expert: { id: 'AGT-006', name: '听澜', role: '消费者需求与VOC研究' },
        sop: ['Read-only VOC taxonomy synthesis'],
        toolsets: ['voc-taxonomy'],
        approvalPolicy: { mode: 'ask-every-write', scopes: ['voc'] },
        bundleId: 'kb-signed-voc-pack',
        artifactKind: 'knowledge_base',
        files: [{ path: 'docs/voc-rubric.md', content: '# VOC Rubric\nNPS tier thresholds.' }],
      }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
      expect(exportedPack.ok).toBe(true)
      if (!exportedPack.ok) return

      const pullWire = buildUpstreamPlanPullWire({
        items: [
          makePlanItem('voc-taxonomy-skill', 'skill', '扩展'),
          makePlanItem('voc-readonly-mcp', 'tool_service', '扩展'),
          makePlanItem('dsh-plugin-voc-cards', 'extension_package', '扩展'),
          makePlanItem('kb-my-voc-notes', 'knowledge_base', '知识中心'),
          makePlanItem('kb-signed-voc-pack', 'knowledge_base', '知识中心'),
          makePlanItem('AGT-006', 'workbench', '专家'),
          makePlanItem('custom-voc-triager', 'workbench', '专家'),
          makePlanItem('wf-voc-weekly-digest', 'workflow', '工作流', { required_connectors: ['voc-readonly-mcp'] }),
        ],
        automationSlugs: ['wf-voc-weekly-digest'],
      })

      const ledger = openLedgerSqliteStore({ sageRoot: paths.root })
      try {
        const storeClient = createDesktopStoreClient({
          baseUrl: 'https://store.sagegogo.com',
          accessToken: () => makeFakeLogtoJwt('openid desktop.store'),
          billingAccountId: () => ACCOUNT_ID,
          rootGeneration: () => 1,
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
          fetchImpl: async (_url, init) => {
            if (init.method === 'GET') return Response.json(pullWire)
            const posted = JSON.parse(String(init.body)) as { plan_sha256: string; items: unknown[] }
            return Response.json({
              plan_code: PLAN_CODE,
              plan_state: 'succeeded',
              idempotent_replay: false,
              receipt: {
                receipt_id: 'rcpt-001',
                overall_state: 'succeeded',
                retained_safe_components: true,
                host_instance_id: 'host-mac-01',
                host_version: '0.2.11',
                plan_sha256: posted.plan_sha256,
                items: posted.items,
                reported_at: '2026-12-18T05:00:00.000Z',
                created_at: '2026-12-18T05:00:01.000Z',
              },
            })
          },
        })

        const pulled = await storeClient.getAccessPlan(PLAN_CODE)
        expect(pulled.state).toBe('read')
        if (pulled.state !== 'read') return

        const receiptQueue = createAccessPlanReceiptQueue({
          sageRoot: paths.root,
          reportReceipt: (code, req) => storeClient.reportAccessPlanReceipt(code, req),
          ledgerStore: ledger,
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        })
        const { playbookStore, automationStore, connectorRegistry } = createHarnessStores(paths, receiptQueue)

        const coordinator = createAccessPlanCoordinator({
          paths,
          hostInstanceId: 'host-mac-01',
          hostVersion: '0.2.11',
          playbookStore,
          automationStore,
          receiptQueue,
          ledgerStore: ledger,
          connectorRegistry,
          activeGenerationPlugins: () => ({ 'dsh-plugin-voc-cards': '1.2.0' }),
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        })

        const specs: AccessPlanComponentSupplementalSpecs = {
          skills: {
            'voc-taxonomy-skill': {
              name: 'VOC 分类技能',
              files: [{
                path: 'SKILL.md',
                content: '---\nname: voc-taxonomy-skill\nversion: 1.0.0\n---\n# VOC Taxonomy\nRead-only VOC taxonomy synthesis.',
              }],
            },
          },
          connectors: { 'voc-readonly-mcp': { url: 'https://mcp.sagegogo.com/voc', authorizedAndActive: true } },
          knowledgeBases: {
            'kb-my-voc-notes': {
              name: '我的 VOC 笔记',
              ownershipScope: 'my',
              entries: [{ title: 'Note 1', content: 'Battery life mentions rose 12%.' }],
            },
            'kb-signed-voc-pack': {
              name: '官方签名 VOC 知识包',
              ownershipScope: 'sage_pack',
              sagepackBundle: exportedPack.bundle,
            },
          },
          experts: {
            'AGT-006': { builtinExpertId: 'AGT-006', boundKnowledgeBaseSlugs: ['kb-signed-voc-pack'] },
            'custom-voc-triager': {
              name: 'VOC 归因专员',
              role: '跨境评论分诊专家',
              duty: '聚合差评根因并绑定知识中心口径',
              skills: ['voc-taxonomy-skill'],
              boundKnowledgeBaseSlugs: ['kb-my-voc-notes', 'kb-signed-voc-pack'],
            },
          },
          workflows: {
            'wf-voc-weekly-digest': {
              title: 'VOC 周度洞察工作流',
              steps: [
                { instruction: '拉取评论分类统计', expertRef: 'AGT-006' },
                { instruction: '生成整改优先级摘要', expertRef: null },
              ],
            },
          },
          automations: [
            {
              workflowSlug: 'wf-voc-weekly-digest',
              name: 'VOC 周度洞察自动化',
              schedule: { kind: 'daily', time: '10:15' },
              requestedEnabled: true,
            },
          ],
        }

        const preview1 = coordinator.previewDiff(pulled.data, specs)
        expect(preview1.reusedComponents.map((c) => c.slug).sort()).toEqual(['AGT-006', 'dsh-plugin-voc-cards'])
        expect(preview1.addedComponents).toHaveLength(6)
        expect(skillBodyExists(paths.harnessHome, 'voc-taxonomy-skill')).toBe(false)

        const mount1 = await coordinator.confirmAndMount({
          planCode: PLAN_CODE,
          expectedFrozenPlanDigest: pulled.data.frozenPlanDigest,
          pulledPlan: pulled.data,
          retainSafeComponents: true,
          enableAutomationsWhenReady: true,
          specs,
        })
        expect(mount1.ok).toBe(true)
        if (!mount1.ok) return
        expect(mount1.summary.overallState).toBe('succeeded')
        expect(mount1.summary.items.every((it) => it.state === 'succeeded' && it.sevenDimPassed)).toBe(true)
        expect(mount1.summary.items.every((it) => it.sevenDimTuple.every(Boolean))).toBe(true)

        expect(playbookStore.list().playbooks).toHaveLength(1)
        expect(playbookStore.list().playbooks[0]?.savedFrom).toBe('store_access_plan')
        const expertsAfter1 = readExpertDirectory(paths.root)
        expect(expertsAfter1.state === 'read' && expertsAfter1.experts).toHaveLength(1)
        const bindingsAfter1 = readExpertKnowledgeBindings(paths.root)
        expect(bindingsAfter1.state === 'read' && bindingsAfter1.entries).toHaveLength(3)
        const kbsAfter1 = readKnowledgeBases(paths.root)
        if (kbsAfter1.state === 'read') {
          expect(kbsAfter1.bases.map((b) => [b.accessPlanSource?.slug, b.ownershipScope])).toEqual([
            ['kb-my-voc-notes', 'personal'],
            ['kb-signed-voc-pack', 'sage_pack'],
          ])
        }
        expect(statSync(join(paths.harnessHome, 'skills', 'voc-taxonomy-skill')).mode & 0o777).toBe(0o700)
        expect(statSync(join(paths.harnessHome, 'skills', 'voc-taxonomy-skill', 'SKILL.md')).mode & 0o777).toBe(0o600)
        expect(statSync(join(paths.root, DATA_FILES.playbooksPlaybooks)).mode & 0o777).toBe(0o600)
        expect(automationStore.read()?.definitions[0]?.enabled).toBe(true)

        const preview2 = coordinator.previewDiff(pulled.data, specs)
        expect(preview2.reusedComponents).toHaveLength(8)
        expect(preview2.addedComponents).toHaveLength(0)

        const mount2 = await coordinator.confirmAndMount({
          planCode: PLAN_CODE,
          expectedFrozenPlanDigest: pulled.data.frozenPlanDigest,
          pulledPlan: pulled.data,
          retainSafeComponents: true,
          enableAutomationsWhenReady: true,
          specs,
        })
        expect(mount2.ok).toBe(true)
        if (!mount2.ok) return
        expect(mount2.summary.items.every((it) => it.disposition === 'reused')).toBe(true)
        expect(playbookStore.list().playbooks).toHaveLength(1)
        const expertsAfter2 = readExpertDirectory(paths.root)
        if (expertsAfter2.state === 'read') expect(expertsAfter2.experts).toHaveLength(1)
        const kbsAfter2 = readKnowledgeBases(paths.root)
        if (kbsAfter2.state === 'read') expect(kbsAfter2.bases).toHaveLength(2)
        expect(automationStore.read()?.definitions).toHaveLength(1)
      } finally {
        ledger.close()
      }
    }),
  )

  it(
    '④ enforces WP-D08-10 7-dim gate, marks restart-required plugin pending, retains safe components on required failure, locks partial_blocked, and hard-blocks automation run-now',
    withIsolatedRoot(async ({ paths }) => {
      expect(CAPABILITY_SEVEN_DIMENSIONS).toEqual([
        'mounted', 'observed', 'enabled', 'approved', 'compatible', 'authorized', 'available',
      ])
      expect(evaluateCapabilitySevenDimGate({ isAdmitted: true })).toMatchObject({
        ok: false,
        code: 'capability-facts-conflation-forbidden',
      })
      const revokedVec = computeCapabilitySevenDimVector({
        mounted: true, observed: true, enabled: true, approved: true,
        compatible: true, authorized: true, available: true, registryState: 'revoked',
      })
      expect([revokedVec.enabled, revokedVec.approved, revokedVec.authorized, revokedVec.available]).toEqual([
        false, false, false, false,
      ])

      const blockedPlanCode = 'AP-20261218-BLK1'
      const pullWire = buildUpstreamPlanPullWire({
        planCode: blockedPlanCode,
        items: [
          makePlanItem('safe-keeper-skill', 'skill', '扩展'),
          makePlanItem('safe-org-kb', 'knowledge_base', '知识中心'),
          makePlanItem('restart-needed-plugin', 'extension_package', '扩展'),
          makePlanItem('broken-spapi-connector', 'tool_service', '扩展'),
          makePlanItem('wf-blocked-inventory', 'workflow', '工作流', {
            required_connectors: ['broken-spapi-connector'],
          }),
        ],
        automationSlugs: ['wf-blocked-inventory'],
      })

      let automationExecCount = 0
      const ledger = openLedgerSqliteStore({ sageRoot: paths.root })
      try {
        const storeClient = createDesktopStoreClient({
          baseUrl: 'https://store.sagegogo.com',
          accessToken: () => makeFakeLogtoJwt('openid desktop.store'),
          billingAccountId: () => ACCOUNT_ID,
          rootGeneration: () => 1,
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
          fetchImpl: async (_url, init) => {
            if (init.method === 'GET') return Response.json(pullWire)
            const posted = JSON.parse(String(init.body)) as { plan_sha256: string; items: unknown[] }
            return Response.json({
              plan_code: blockedPlanCode,
              plan_state: 'partial_blocked',
              idempotent_replay: false,
              receipt: {
                receipt_id: 'rcpt-blk-01',
                overall_state: 'partial_blocked',
                retained_safe_components: true,
                host_instance_id: 'host-mac-01',
                host_version: '0.2.11',
                plan_sha256: posted.plan_sha256,
                items: posted.items,
                reported_at: '2026-12-18T05:00:00.000Z',
                created_at: '2026-12-18T05:00:01.000Z',
              },
            })
          },
        })

        const pulled = await storeClient.getAccessPlan(blockedPlanCode)
        expect(pulled.state).toBe('read')
        if (pulled.state !== 'read') return

        const receiptQueue = createAccessPlanReceiptQueue({
          sageRoot: paths.root,
          reportReceipt: (code, req) => storeClient.reportAccessPlanReceipt(code, req),
          ledgerStore: ledger,
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        })
        const { playbookStore, automationStore, connectorRegistry } = createHarnessStores(
          paths,
          receiptQueue,
          { onAutomationExecute: () => { automationExecCount += 1 } },
        )

        const coordinator = createAccessPlanCoordinator({
          paths,
          hostInstanceId: 'host-mac-01',
          hostVersion: '0.2.11',
          playbookStore,
          automationStore,
          receiptQueue,
          ledgerStore: ledger,
          connectorRegistry,
          mountExtensionPackage: async () => ({ state: 'staged-restart-required', restartRequired: true }),
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        })

        const outcome = await coordinator.confirmAndMount({
          planCode: blockedPlanCode,
          expectedFrozenPlanDigest: pulled.data.frozenPlanDigest,
          pulledPlan: pulled.data,
          retainSafeComponents: true,
          enableAutomationsWhenReady: true,
          specs: {
            skills: {
              'safe-keeper-skill': {
                name: '安全保留技能',
                files: [{
                  path: 'SKILL.md',
                  content: '---\nname: safe-keeper-skill\nversion: 1.0.0\n---\n# Safe Keeper\nRead-only safe-keep skill.',
                }],
              },
            },
            knowledgeBases: {
              'safe-org-kb': {
                name: '安全保留组织知识库',
                ownershipScope: 'domain',
                entries: [{ title: 'SOP', content: 'Keep safe assets intact.' }],
              },
            },
            connectors: {
              'broken-spapi-connector': { displayName: 'broken-spapi-connector' },
            },
          },
        })

        expect(outcome.ok).toBe(true)
        if (!outcome.ok) return
        expect(outcome.summary.overallState).toBe('partial_blocked')
        expect(outcome.summary.retainedSafeComponents).toBe(true)

        const bySlug = new Map(outcome.summary.items.map((it) => [it.slug, it]))
        expect(bySlug.get('safe-keeper-skill')?.state).toBe('succeeded')
        expect(bySlug.get('safe-keeper-skill')?.retainedSafe).toBe(true)
        expect(skillBodyExists(paths.harnessHome, 'safe-keeper-skill')).toBe(true)

        expect(bySlug.get('restart-needed-plugin')?.state).toBe('pending')
        expect(bySlug.get('restart-needed-plugin')?.sevenDim.observed).toBe(false)
        expect(bySlug.get('broken-spapi-connector')?.state).toBe('failed')
        expect(bySlug.get('broken-spapi-connector')?.reasonCode).toBe('mcp-url-missing')
        expect(bySlug.get('wf-blocked-inventory')?.sevenDim.available).toBe(false)

        // partial_blocked must not write disabled "junk" automation definitions to automationStore.
        expect(outcome.summary.automations).toEqual([])
        expect(automationStore.read()?.definitions ?? []).toEqual([])
        expect(automationExecCount).toBe(0)

        const pbRef = playbookStore.list().playbooks[0]!.playbookRef
        expect(await playbookStore.run({ playbookRef: pbRef })).toEqual({
          state: 'refused',
          code: 'access-plan-partial-blocked',
        })
      } finally {
        ledger.close()
      }
    }),
  )

  it(
    '⑤ persists 0600 /receipt retry queue across offline & 5xx failures, retransmits idempotently on recovery, and leaks zero secrets/paths to SQLite',
    withIsolatedRoot(async ({ rootDir, paths }) => {
      const retryPlanCode = 'AP-20261218-RTY5'
      const secretJwt = makeFakeLogtoJwt('openid profile desktop.commerce.read desktop.store')
      const pullWire = buildUpstreamPlanPullWire({
        planCode: retryPlanCode,
        items: [makePlanItem('retry-test-skill', 'skill', '扩展')],
      })

      let clockMs = Date.parse('2026-12-18T06:00:00.000Z')
      let postCallCount = 0
      const observedReceiptPosts: {
        readonly idempotencyHeader: string | undefined
        readonly bodyKeys: readonly string[]
        readonly body: Record<string, unknown>
      }[] = []

      const ledger = openLedgerSqliteStore({ sageRoot: paths.root, knownSecrets: [secretJwt, FAKE_API_KEY] })
      try {
        const storeClient = createDesktopStoreClient({
          baseUrl: 'https://store.sagegogo.com',
          accessToken: () => secretJwt,
          billingAccountId: () => ACCOUNT_ID,
          rootGeneration: () => 1,
          nowMs: () => clockMs,
          fetchImpl: async (_url, init) => {
            if (init.method === 'GET') return Response.json(pullWire)
            postCallCount += 1
            const headers = init.headers as Record<string, string>
            const parsedBody = JSON.parse(String(init.body)) as Record<string, unknown>
            observedReceiptPosts.push({
              idempotencyHeader: headers['idempotency-key'],
              bodyKeys: Object.keys(parsedBody).sort(),
              body: parsedBody,
            })
            if (postCallCount === 1) {
              throw new Error(`ECONNRESET while connecting from ${rootDir} with ${FAKE_API_KEY}`)
            }
            if (postCallCount === 2) {
              return new Response('Upstream 503 Service Unavailable', { status: 503 })
            }
            return Response.json({
              plan_code: retryPlanCode,
              plan_state: 'succeeded',
              idempotent_replay: true,
              receipt: {
                receipt_id: 'rcpt-recovered-03',
                overall_state: 'succeeded',
                retained_safe_components: true,
                host_instance_id: 'host-mac-01',
                host_version: '0.2.11',
                plan_sha256: parsedBody.plan_sha256,
                items: parsedBody.items,
                reported_at: parsedBody.reported_at,
                created_at: new Date(clockMs).toISOString(),
              },
            })
          },
        })

        const pulled = await storeClient.getAccessPlan(retryPlanCode)
        expect(pulled.state).toBe('read')
        if (pulled.state !== 'read') return

        const receiptQueue = createAccessPlanReceiptQueue({
          sageRoot: paths.root,
          reportReceipt: (code, req) => storeClient.reportAccessPlanReceipt(code, req),
          ledgerStore: ledger,
          activeAccountId: () => ACCOUNT_ID,
          knownSecrets: () => [secretJwt, FAKE_API_KEY],
          nowMs: () => clockMs,
        })
        const { playbookStore, automationStore, connectorRegistry } = createHarnessStores(paths, receiptQueue)
        const coordinator = createAccessPlanCoordinator({
          paths,
          hostInstanceId: 'host-mac-01',
          hostVersion: '0.2.11',
          playbookStore,
          automationStore,
          receiptQueue,
          ledgerStore: ledger,
          connectorRegistry,
          knownSecrets: () => [secretJwt, FAKE_API_KEY],
          nowMs: () => clockMs,
        })

        const mounted = await coordinator.confirmAndMount({
          planCode: retryPlanCode,
          expectedFrozenPlanDigest: pulled.data.frozenPlanDigest,
          pulledPlan: pulled.data,
          actor: `operator:${rootDir}/token/${FAKE_API_KEY}`,
        })
        expect(mounted.ok).toBe(true)
        if (!mounted.ok) return

        expect(postCallCount).toBe(1)
        expect(mounted.summary.receiptQueueEntry.syncState).toBe('retry_scheduled')
        expect(mounted.summary.receiptQueueEntry.nextRetryAtMs).toBe(clockMs + 2_000)
        expect(statSync(join(paths.root, 'commerce')).mode & 0o777).toBe(0o700)
        expect(statSync(receiptQueue.filePath).mode & 0o777).toBe(0o600)

        clockMs += 1_000
        expect(await receiptQueue.flushDue()).toEqual({ attempted: 0, synced: 0, stillQueued: 1 })

        clockMs += 1_500
        expect(await receiptQueue.flushDue()).toEqual({ attempted: 1, synced: 0, stillQueued: 1 })
        expect(postCallCount).toBe(2)
        expect(receiptQueue.listEntries()[0]?.lastErrorCode).toBe('store-http-503')
        expect(receiptQueue.listEntries()[0]?.nextRetryAtMs).toBe(clockMs + 4_000)

        clockMs += 4_500
        const restartedQueue = createAccessPlanReceiptQueue({
          sageRoot: paths.root,
          reportReceipt: (code, req) => storeClient.reportAccessPlanReceipt(code, req),
          ledgerStore: ledger,
          activeAccountId: () => ACCOUNT_ID,
          knownSecrets: () => [secretJwt, FAKE_API_KEY],
          nowMs: () => clockMs,
        })
        expect(await restartedQueue.flushDue()).toEqual({ attempted: 1, synced: 1, stillQueued: 0 })
        expect(postCallCount).toBe(3)
        expect(restartedQueue.listEntries()[0]?.syncState).toBe('synced')

        const firstIdem = observedReceiptPosts[0]?.idempotencyHeader
        expect(firstIdem).toMatch(/^aprcpt_[0-9a-f]{48}$/u)
        for (const call of observedReceiptPosts) {
          expect(call.idempotencyHeader).toBe(firstIdem)
          expect(call.body.idempotency_key).toBe(firstIdem)
          expect(call.bodyKeys).toEqual([
            'host_instance_id', 'host_version', 'idempotency_key', 'items',
            'plan_sha256', 'reported_at', 'retain_safe_components', 'retained_safe_components',
          ])
        }

        const auditRows = ledger.listAuditEvents(`store-access-plan:${retryPlanCode}`)
        expect(auditRows.map((r) => r.toolOrAction)).toEqual(
          expect.arrayContaining([
            'store.access_plan.confirmed',
            'store.access_plan.receipt_queued_retry',
            'store.access_plan.mounted',
            'store.access_plan.receipt_synced',
          ]),
        )

        const queueFileRaw = readFileSync(receiptQueue.filePath, 'utf8')
        const sqliteFileRaw = readFileSync(ledger.dbPath, 'latin1')
        for (const rawStorage of [queueFileRaw, sqliteFileRaw, JSON.stringify(auditRows)]) {
          expect(rawStorage).not.toContain(secretJwt)
          expect(rawStorage).not.toContain(FAKE_API_KEY)
          expect(rawStorage).not.toContain(rootDir)
        }
      } finally {
        ledger.close()
      }
    }),
  )
})
