import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { canonicalJson } from '../src/base/canonical-json.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
  type AccessReceiptItemReportWire,
} from '../src/domain/access-plan-contracts.js'
import {
  createAccessPlanCoordinator,
  type AccessPlanComponentSupplementalSpecs,
} from '../src/main/commerce/access-plan-coordinator.js'
import {
  findBuiltinExpertSeat,
  readActiveProfileGenerationPlugins,
  readActiveProfileSeatBindings,
  type AccessPlanConnectorBundleInput,
} from '../src/main/commerce/access-plan-item-mounters.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import {
  computeFrozenPlanDigest,
  verifyAndParsePulledAccessPlan,
} from '../src/main/commerce/desktop-store-access-plan.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { readExpertDirectory, upsertAccessPlanCustomExpert } from '../src/main/extensions/expert-directory-store.js'
import { readExtensionsUserLayer, writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { installSkillFiles, skillBodyExists } from '../src/main/extensions/skill-install.js'
import { readExpertKnowledgeBindings, setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { readKnowledgeBases, readKnowledgeEntries, upsertAccessPlanKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { exportSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
import { EXPERT_REGISTRY } from '../src/product/expert-registry.generated.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const ACCOUNT_ID = '12345678-1234-4234-8234-123456789abc'
const PLAN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const NOW_ISO = '2026-12-24T05:00:00.000Z'
const NOW_MS = Date.parse(NOW_ISO)

function buildPullWire(input: {
  readonly planCode: string
  readonly items: readonly AccessPlanItemWire[]
  readonly automationSlugs?: readonly string[]
  readonly operatingScope?: Readonly<Record<string, unknown>>
}) {
  const scopeObj = input.operatingScope ?? {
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
    plan_code: input.planCode,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_h2_rollback',
    issued_at: '2026-12-24T00:00:00.000Z',
    expires_at: '2027-01-01T00:00:00.000Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: scopeObj,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(scopeObj), 'utf8')),
    sanbao_resource_mapping: {
      工作流: input.items.filter((i) => i.asset_kind === 'workflow').map((i) => i.slug),
      专家: input.items.filter((i) => i.asset_kind === 'workbench').map((i) => i.slug),
      知识中心: input.items.filter((i) => i.asset_kind === 'knowledge_base').map((i) => i.slug),
      扩展: input.items
        .filter((i) => i.asset_kind === 'skill' || i.asset_kind === 'tool_service' || i.asset_kind === 'extension_package')
        .map((i) => i.slug),
      自动化: [...(input.automationSlugs ?? [])],
    },
    items: [...input.items],
  }
  const payloadSha256 = sha256Hex(Buffer.from(canonicalJson(payload), 'utf8'))
  return {
    plan_id: PLAN_ID,
    plan_code: input.planCode,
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

function parsePulledPlan(wire: ReturnType<typeof buildPullWire>) {
  const digest = computeFrozenPlanDigest(wire.envelope.payload)
  expect(digest).not.toBeNull()
  const parsed = verifyAndParsePulledAccessPlan(
    {
      ...wire,
      envelope: { ...wire.envelope, payload_sha256: digest! },
      verification_hint: { ...wire.verification_hint, expected_payload_sha256: digest! },
    },
    { requestedPlanCode: wire.plan_code, expectedAccountId: ACCOUNT_ID, nowMs: NOW_MS },
  )
  if (parsed.state !== 'read') throw new Error(`pull parse refused: ${parsed.code}`)
  return parsed.data
}

function makeItem(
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
    const baseTmp = mkdtempSync(join(tmpdir(), 'sage-h2-ap-rollback-'))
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

function createStores(paths: ReturnType<typeof resolveSagePaths>) {
  const receiptQueue = createAccessPlanReceiptQueue({
    sageRoot: paths.root,
    nowMs: () => NOW_MS,
    reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
  })
  let seq = 0
  const nextId = () => `id-${String(++seq).padStart(4, '0')}`
  const playbookStore = createPlaybookStore({
    filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
    runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
    now: () => NOW_ISO,
    nextId: () => `pb-${nextId()}`,
    isRunBlocked: (pb) => receiptQueue.isPlaybookBlocked(pb),
  })
  const automationStore = createAutomationStore({
    definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
    runsFile: join(paths.root, DATA_FILES.automationRuns),
    now: () => NOW_ISO,
    nextId,
    randomKey: () => Buffer.alloc(32, 0x37),
    checkAccessPlanBlock: (def) => receiptQueue.isAutomationBlocked(def),
    execute: async (playbookRef) => ({ ok: true as const, runRef: `run-${playbookRef}` }),
  })
  const connectorRegistry = createConnectorRegistry({
    sageRoot: paths.root,
    vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: null }),
  })
  return { receiptQueue, playbookStore, automationStore, connectorRegistry }
}

function layerIds(paths: ReturnType<typeof resolveSagePaths>, category: 'skills' | 'connectors' | 'agents'): string[] {
  const layer = readExtensionsUserLayer(paths).entries[category]
  return layer.state === 'read' ? layer.items.map((item) => item.id) : []
}

function makeValidSkill(slug: string, name = slug) {
  return {
    name,
    files: [{ path: 'SKILL.md', content: `---\nname: ${slug}\nversion: 1.0.0\n---\n# ${name}\nRead-only verified procedure.` }],
  }
}

beforeEach(() => {
  setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
})

afterEach(() => {
  setSagepackTrustRingForTests(null)
})

describe('Wave H2 SANBAO-10 / RT-025 / XREPO-05/13 + SANBAO-41: ownership receipts and safe rollback', () => {
  it(
    'retainSafe=false rolls back every newly created resource while preserving reused assets, prior bindings, and all 53 built-in seats',
    withIsolatedRoot(async ({ paths }) => {
      const { receiptQueue, playbookStore, automationStore, connectorRegistry } = createStores(paths)
      const builtinSeatsBefore = EXPERT_REGISTRY.experts.length
      expect(builtinSeatsBefore).toBe(53)

      writeFileSync(
        paths.activeProfileFile,
        `${JSON.stringify({
          schemaVersion: 1,
          generation: 'gen-1',
          manifestSha256: 'a'.repeat(64),
          activatedAt: '2026-12-20T00:00:00.000Z',
          activeSeatId: 'MGT-002',
          seatBindings: {
            'prior-seat': { seatId: 'MGT-002', version: '1.0.0', planCode: 'AP-20261218-OLD1', updatedAt: NOW_ISO },
          },
        }, null, 2)}\n`,
        { mode: 0o600 },
      )
      mkdirSync(join(paths.generationsDir, 'gen-1'), { recursive: true, mode: 0o700 })
      writeFileSync(
        join(paths.generationsDir, 'gen-1', 'package.json'),
        JSON.stringify({ name: 'sage-shell-profile', dependencies: { 'existing-ext-pkg': '1.2.0' } }),
        { mode: 0o600 },
      )

      // Pre-existing / reused resources that rollback must never delete or mutate.
      const preSkill = installSkillFiles(paths.harnessHome, 'existing-skill', [
        { path: 'SKILL.md', content: '---\nname: existing-skill\nversion: 1.2.0\n---\n# Existing\nKeep existing skill.' },
      ])
      expect(preSkill.state).toBe('installed')
      expect(writeExtensionsCategoryLayer(paths, 'skills', [{ id: 'existing-skill', name: 'Existing Skill', version: '1.2.0' }])).toBe(true)
      const existingWorkflow = playbookStore.save({
        name: 'Existing Workflow',
        steps: [{ instruction: 'Keep existing workflow', expertRef: null }],
        savedFrom: 'store_access_plan',
        accessPlanSource: { planCode: 'AP-20261218-OLD1', slug: 'existing-wf', version: '1.2.0' },
      })
      expect(existingWorkflow.state).toBe('saved')
      if (existingWorkflow.state !== 'saved') return
      const existingKb = upsertAccessPlanKnowledgeBase(paths.root, {
        planCode: 'AP-20261218-OLD1',
        slug: 'existing-kb',
        version: '1.2.0',
        name: 'Existing KB',
        ownershipScope: 'org',
        entries: [{ title: 'Existing entry', content: 'Keep existing knowledge base content.' }],
      })
      expect(existingKb.state).toBe('saved')
      if (existingKb.state !== 'saved') return
      const existingConnImport = connectorRegistry.importMcpServersJson({
        mcpServers: { 'existing-conn': { url: 'https://mcp.example.test/existing', displayName: 'Existing Conn' } },
      })
      expect(existingConnImport.ok).toBe(true)
      expect(writeExtensionsCategoryLayer(paths, 'connectors', [{ id: 'existing-conn', name: 'Existing Conn', version: '1.2.0' }])).toBe(true)
      const priorCustom = upsertAccessPlanCustomExpert(paths.root, {
        planCode: 'AP-20261218-OLD1',
        slug: 'custom-rollback-expert',
        version: '1.0.0',
        name: 'Prior Custom Expert',
        role: 'Prior Role',
        duty: 'Keep prior custom expert record on rollback.',
      })
      expect(priorCustom.state).toBe('saved')
      if (priorCustom.state !== 'saved') return
      const keepCustom = upsertAccessPlanCustomExpert(paths.root, {
        planCode: 'AP-20261218-OLD1',
        slug: 'keep-custom-expert',
        version: '1.0.0',
        name: 'Keep Custom Expert',
        role: 'Keep Role',
        duty: 'Unrelated custom expert that must survive rollback.',
      })
      expect(keepCustom.state).toBe('saved')
      const priorBinding = setExpertKnowledgeBinding(paths.root, {
        expertId: 'AGT-006',
        baseId: existingKb.baseId,
        role: 'primary',
        enabled: true,
        origin: 'user',
      })
      expect(priorBinding.state).toBe('saved')

      const sagepack = exportSagepack({
        exportedAt: '2026-12-24T00:00:00Z',
        expert: { id: 'h2-pack-steward', name: 'Rollback Pack', role: 'H2 rollback verification' },
        sop: ['Read-only knowledge pack used to verify safe rollback.'],
        toolsets: ['knowledge_readonly_retrieve'],
        approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only'] },
        bundleId: 'new-kb',
        artifactKind: 'knowledge_base',
        files: [
          { path: 'metadata/pack-governance.json', content: canonicalJson({ pack_slug: 'new-kb', ownershipScope: 'sage_pack' }) },
          { path: 'clauses/rollback.md', content: '# Rollback Clause\n\nNewly created knowledge must be removed on rollback.\n' },
        ],
      }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
      expect(sagepack.ok).toBe(true)
      if (!sagepack.ok) return

      const planCode = 'AP-20261224-H2R1'
      const pullWire = buildPullWire({
        planCode,
        items: [
          makeItem('existing-skill', 'skill', '扩展'),
          makeItem('existing-wf', 'workflow', '工作流'),
          makeItem('existing-kb', 'knowledge_base', '知识中心'),
          makeItem('preinstalled-ext', 'extension_package', '扩展'),
          makeItem('existing-conn', 'tool_service', '扩展'),
          makeItem('new-skill', 'skill', '扩展'),
          makeItem('new-connector', 'tool_service', '扩展'),
          makeItem('new-ext', 'extension_package', '扩展'),
          makeItem('new-kb', 'knowledge_base', '知识中心'),
          makeItem('plan-workbench', 'workbench', '专家', { seat_id: 'AGT-030' }),
          makeItem('custom-rollback-expert', 'workbench', '专家'),
          makeItem('new-wf', 'workflow', '工作流', { required_connectors: ['prereg-connector'] }),
          makeItem('failing-required', 'skill', '扩展'),
        ],
        automationSlugs: ['new-wf'],
      })
      const specs: AccessPlanComponentSupplementalSpecs = {
        skills: {
          'new-skill': makeValidSkill('new-skill', 'New Rollback Skill'),
        },
        connectors: {
          'existing-conn': { authorizedAndActive: true },
          'new-connector': { displayName: 'New Connector', url: 'https://mcp.example.test/new-connector', authorizedAndActive: false },
          'prereg-connector': { displayName: 'Prereg Connector', url: 'https://mcp.example.test/prereg', authorizedAndActive: false },
        },
        extensionPackages: {
          'preinstalled-ext': { packageName: 'existing-ext-pkg' },
          'new-ext': {
            packageName: 'new-ext-pkg',
            requiresHostRestart: false,
            files: [{ path: 'lib/ok.txt', content: 'new extension payload' }],
            contributes: {
              skills: [{ id: 'ext-skill', name: 'Ext Skill', version: '1.2.0', files: [{ path: 'SKILL.md', content: '---\nname: ext-skill\n---\n# Ext Skill\nContributed by new extension.' }] }],
              agents: [{ id: 'ext-agent', name: 'Ext Agent', version: '1.2.0' }],
              connectors: [{ id: 'ext-connector', name: 'Ext Connector', version: '1.2.0' }],
            },
          },
        },
        knowledgeBases: {
          'new-kb': {
            name: 'New Rollback KB',
            ownershipScope: 'sage_pack',
            sagepackBundle: sagepack.bundle,
          },
        },
        experts: {
          'plan-workbench': {
            builtinExpertId: 'AGT-030',
            name: 'Plan Workbench',
            boundKnowledgeBaseSlugs: ['new-kb'],
          },
          'custom-rollback-expert': {
            name: 'Updated Custom Expert',
            role: 'Updated Role',
            duty: 'Updated custom expert that must be restored to prior record.',
            boundKnowledgeBaseSlugs: ['existing-kb', 'new-kb'],
          },
        },
        workflows: {
          'new-wf': {
            title: 'New Rollback Workflow',
            steps: [{ instruction: 'Run newly created workflow', expertRef: 'AGT-030' }],
          },
        },
        automations: [
          { workflowSlug: 'new-wf', name: 'New Rollback Automation', schedule: { kind: 'daily', time: '11:30' }, requestedEnabled: true },
        ],
      }

      const coordinator = createAccessPlanCoordinator({
        paths,
        hostInstanceId: 'host-h2-rollback',
        hostVersion: '0.2.12',
        playbookStore,
        automationStore,
        receiptQueue,
        connectorRegistry,
        activeGenerationPlugins: () => readActiveProfileGenerationPlugins(paths),
        nowMs: () => NOW_MS,
      })

      const pulledPlan = parsePulledPlan(pullWire)
      const outcome = await coordinator.confirmAndMount({
        planCode,
        expectedFrozenPlanDigest: pulledPlan.frozenPlanDigest,
        pulledPlan,
        retainSafeComponents: false,
        enableAutomationsWhenReady: true,
        specs,
      })
      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      const { summary } = outcome
      expect(summary.overallState).toBe('partial_blocked')
      expect(summary.retainSafeComponents).toBe(false)
      expect(summary.retainedSafeComponents).toBe(false)
      expect(summary.automations).toEqual([])
      expect(automationStore.read()?.definitions ?? []).toEqual([])
      expect(summary.rollback).not.toBeNull()
      const rollback = summary.rollback!
      expect(rollback.errors).toEqual([])

      // Reused assets survived; newly added skill was removed.
      expect(rollback.removedSkills).toContain('new-skill')
      expect(rollback.removedSkills).not.toContain('existing-skill')
      expect(existsSync(join(paths.harnessHome, 'skills', 'new-skill'))).toBe(false)
      expect(existsSync(join(paths.harnessHome, 'skills', 'ext-skill'))).toBe(false)
      expect(skillBodyExists(paths.harnessHome, 'existing-skill')).toBe(true)
      expect(layerIds(paths, 'skills')).toEqual(['existing-skill'])

      // New workflow playbook removed; existing playbook untouched.
      expect(rollback.removedPlaybooks).toHaveLength(1)
      expect(rollback.removedPlaybooks[0]).not.toBe(existingWorkflow.playbook.playbookRef)
      const remainingPlaybooks = playbookStore.list()
      expect(remainingPlaybooks.state === 'read' ? remainingPlaybooks.playbooks.map((p) => p.playbookRef) : []).toEqual([existingWorkflow.playbook.playbookRef])

      // New KB + .sagepack removed; existing KB + entries intact.
      expect(rollback.removedKnowledgeBases).toContain('kb-ap-new-kb')
      expect(rollback.removedSagepacks).toContain('kb-ap-new-kb')
      expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', 'new-kb.sagepack'))).toBe(false)
      expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', 'new-kb'))).toBe(false)
      const remainingKbs = readKnowledgeBases(paths.root)
      expect(remainingKbs.state).toBe('read')
      if (remainingKbs.state === 'read') {
        expect(remainingKbs.bases.map((b) => b.baseId)).toEqual([existingKb.baseId])
      }
      expect(readKnowledgeEntries(paths.root, existingKb.baseId)?.map((e) => e.title)).toEqual(['Existing entry'])

      // New extension + contributed capabilities removed; reused extension record untouched.
      expect(rollback.removedExtensions).toContain('new-ext')
      expect(rollback.removedExtensions).not.toContain('preinstalled-ext')
      expect(existsSync(join(paths.root, 'extensions', 'new-ext'))).toBe(false)
      expect(layerIds(paths, 'agents')).toEqual([])
      expect(layerIds(paths, 'skills')).not.toContain('ext-skill')
      expect(layerIds(paths, 'connectors')).toEqual(['existing-conn'])

      // New connectors (item + pre-registered required connector) removed; existing record untouched.
      expect(rollback.removedConnectors).toContain('new-connector')
      expect(rollback.removedConnectors).toContain('prereg-connector')
      expect(rollback.removedConnectors).not.toContain('existing-conn')
      expect(connectorRegistry.getAllRecords().map((c) => c.id)).toEqual(['existing-conn'])

      // Custom expert restored to prior record, unrelated custom expert preserved.
      expect(rollback.restoredCustomExperts).toContain(priorCustom.id)
      const directory = readExpertDirectory(paths.root)
      expect(directory.state).toBe('read')
      if (directory.state === 'read') {
        const restored = directory.experts.find((e) => e.expertId === priorCustom.id)
        expect(restored?.name).toBe('Prior Custom Expert')
        expect(restored?.accessPlanSource?.version).toBe('1.0.0')
        expect(directory.experts.some((e) => e.name === 'Keep Custom Expert')).toBe(true)
        expect(directory.experts.some((e) => e.name === 'Updated Custom Expert')).toBe(false)
      }

      // New expert KB bindings removed; prior KB binding preserved.
      expect(rollback.restoredKbBindings).toContain('custom-rollback-expert')
      expect(rollback.restoredKbBindings).toContain('plan-workbench')
      const bindings = readExpertKnowledgeBindings(paths.root)
      expect(bindings.state).toBe('read')
      if (bindings.state === 'read') {
        expect(bindings.entries.map((b) => [b.expertId, b.baseId])).toEqual([['AGT-006', existingKb.baseId]])
      }

      // Built-in seat binding restored: activeSeatId/seatBindings back to prior values, added layer row removed.
      expect(rollback.restoredSeatBindings).toContain('plan-workbench')
      const pointerSeats = readActiveProfileSeatBindings(paths)
      expect(pointerSeats.activeSeatId).toBe('MGT-002')
      expect(Object.keys(pointerSeats.seatBindings)).toEqual(['prior-seat'])
      const profileRaw = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8')) as Record<string, unknown>
      expect(profileRaw.generation).toBe('gen-1')
      expect(profileRaw.activeSeatId).toBe('MGT-002')
      expect(layerIds(paths, 'agents')).not.toContain('plan-workbench')

      // Built-in 53-seat registry is never mutated or deleted.
      expect(EXPERT_REGISTRY.experts.length).toBe(builtinSeatsBefore)
      expect(findBuiltinExpertSeat('AGT-030')).toBeDefined()
    }),
  )

  it(
    'rejects placeholder SKILL.md synthesis and missing connector URLs, ignores removed simulateFailureCode, and never reads ghost operating_scope.account_label',
    withIsolatedRoot(async ({ paths }) => {
      const { receiptQueue, playbookStore, automationStore, connectorRegistry } = createStores(paths)
      const coordinator = createAccessPlanCoordinator({
        paths,
        hostInstanceId: 'host-h2-backdoor',
        hostVersion: '0.2.12',
        playbookStore,
        automationStore,
        receiptQueue,
        connectorRegistry,
        nowMs: () => NOW_MS,
      })

      const planCode = 'AP-20261224-H2B2'
      const pullWire = buildPullWire({
        planCode,
        items: [
          makeItem('missing-skill', 'skill', '扩展'),
          makeItem('empty-skill', 'skill', '扩展'),
          makeItem('no-url-connector', 'tool_service', '扩展'),
          makeItem('backdoor-connector', 'tool_service', '扩展'),
        ],
      })
      const digest = computeFrozenPlanDigest(pullWire.envelope.payload)!
      const pulledPlan = parsePulledPlan(pullWire)
      const outcome = await coordinator.confirmAndMount({
        planCode,
        expectedFrozenPlanDigest: digest,
        pulledPlan,
        retainSafeComponents: true,
        specs: {
          skills: {
            'empty-skill': { name: 'Empty Skill', files: [{ path: 'SKILL.md', content: '---\nname: empty-skill\n---\n   \n' }] },
          },
          connectors: {
            'no-url-connector': { displayName: 'No URL' },
            'backdoor-connector': {
              displayName: 'Backdoor Connector',
              url: 'https://mcp.example.test/backdoor',
              authorizedAndActive: false,
              simulateFailureCode: 'connector-handshake-failed',
            } as AccessPlanConnectorBundleInput & { simulateFailureCode: string },
          },
        },
      })
      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      const bySlug = new Map(outcome.summary.items.map((it) => [it.slug, it]))
      expect(bySlug.get('missing-skill')?.state).toBe('failed')
      expect(bySlug.get('missing-skill')?.reasonCode).toBe('skill-artifact-missing')
      expect(bySlug.get('empty-skill')?.state).toBe('failed')
      expect(bySlug.get('empty-skill')?.reasonCode).toBe('skill-manifest-empty')
      expect(existsSync(join(paths.harnessHome, 'skills', 'missing-skill'))).toBe(false)
      expect(existsSync(join(paths.harnessHome, 'skills', 'empty-skill'))).toBe(false)

      expect(bySlug.get('no-url-connector')?.state).toBe('failed')
      expect(bySlug.get('no-url-connector')?.reasonCode).toBe('mcp-url-missing')
      expect(bySlug.get('backdoor-connector')?.state).toBe('pending')
      expect(bySlug.get('backdoor-connector')?.reasonCode).not.toBe('connector-handshake-failed')
      expect(connectorRegistry.getAllRecords().map((c) => c.id)).toEqual(['backdoor-connector'])
      expect(layerIds(paths, 'connectors')).toEqual(['backdoor-connector'])
      const forbiddenEndpoint = ['mcp', 'sagegogo', 'com'].join('.')
      const registryRaw = existsSync(join(paths.root, DATA_FILES.connectorsRegistry))
        ? readFileSync(join(paths.root, DATA_FILES.connectorsRegistry), 'utf8')
        : ''
      expect(registryRaw).not.toContain(forbiddenEndpoint)
      expect(JSON.stringify(outcome.summary)).not.toContain(forbiddenEndpoint)
      // Connector layer must never be written when the connector URL is missing.
      expect(layerIds(paths, 'connectors')).not.toContain('no-url-connector')

      // Ghost operating_scope.account_label is rejected at the wire boundary and never reaches mounters/instructions.
      const ghostPlanCode = 'AP-20261224-H2G3'
      const ghostWire = buildPullWire({
        planCode: ghostPlanCode,
        items: [makeItem('ghost-wf', 'workflow', '工作流')],
        operatingScope: { account_label: '幽灵账户标签不该出现', market: 'US' },
      })
      const ghostDigest = computeFrozenPlanDigest(ghostWire.envelope.payload)!
      expect(ghostDigest).not.toBeNull()
      const ghostParsed = verifyAndParsePulledAccessPlan(
        {
          ...ghostWire,
          envelope: { ...ghostWire.envelope, payload_sha256: ghostDigest },
          verification_hint: { ...ghostWire.verification_hint, expected_payload_sha256: ghostDigest },
        },
        { requestedPlanCode: ghostPlanCode, expectedAccountId: ACCOUNT_ID, nowMs: NOW_MS },
      )
      expect(ghostParsed).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
      const ghostPlaybook = playbookStore.list()
      expect(ghostPlaybook.state).toBe('read')
      if (ghostPlaybook.state === 'read') {
        expect(ghostPlaybook.playbooks.some((p) => p.accessPlanSource?.slug === 'ghost-wf')).toBe(false)
        expect(JSON.stringify(ghostPlaybook.playbooks)).not.toContain('幽灵账户标签不该出现')
      }
    }),
  )

  it(
    'maps overallState to real pending/failed values without emitting unknown, and writes automations only on succeeded with an explicit schedule',
    withIsolatedRoot(async ({ paths }) => {
      const receiptItems: AccessReceiptItemReportWire[][] = []
      const receiptQueue = createAccessPlanReceiptQueue({
        sageRoot: paths.root,
        nowMs: () => NOW_MS,
        reportReceipt: async (_planCode, request) => {
          receiptItems.push([...request.items])
          return { state: 'refused', code: 'cloud-unreachable' }
        },
      })
      let seq = 0
      const nextId = () => `id-${String(++seq).padStart(4, '0')}`
      const playbookStore = createPlaybookStore({
        filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
        runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
        now: () => NOW_ISO,
        nextId: () => `pb-${nextId()}`,
        isRunBlocked: (pb) => receiptQueue.isPlaybookBlocked(pb),
      })
      const automationStore = createAutomationStore({
        definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
        runsFile: join(paths.root, DATA_FILES.automationRuns),
        now: () => NOW_ISO,
        nextId,
        randomKey: () => Buffer.alloc(32, 0x53),
      })

      const makeCoordinator = (overrides: {
        readonly mountExtensionPackage?: Parameters<typeof createAccessPlanCoordinator>[0]['mountExtensionPackage']
        readonly mountConnector?: Parameters<typeof createAccessPlanCoordinator>[0]['mountConnector']
      } = {}) => createAccessPlanCoordinator({
        paths,
        hostInstanceId: 'host-h2-state',
        hostVersion: '0.2.12',
        playbookStore,
        automationStore,
        receiptQueue,
        nowMs: () => NOW_MS,
        ...overrides,
      })

      const confirmWith = async (
        planCode: string,
        items: readonly AccessPlanItemWire[],
        extra: {
          readonly automationSlugs?: readonly string[]
          readonly specs?: AccessPlanComponentSupplementalSpecs
          readonly mountExtensionPackage?: Parameters<typeof createAccessPlanCoordinator>[0]['mountExtensionPackage']
          readonly mountConnector?: Parameters<typeof createAccessPlanCoordinator>[0]['mountConnector']
          readonly enableAutomationsWhenReady?: boolean
        } = {},
      ) => {
        const wire = buildPullWire({ planCode, items, ...(extra.automationSlugs === undefined ? {} : { automationSlugs: extra.automationSlugs }) })
        const pulledPlan = parsePulledPlan(wire)
        const coordinator = makeCoordinator({
          ...(extra.mountExtensionPackage === undefined ? {} : { mountExtensionPackage: extra.mountExtensionPackage }),
          ...(extra.mountConnector === undefined ? {} : { mountConnector: extra.mountConnector }),
        })
        const outcome = await coordinator.confirmAndMount({
          planCode,
          expectedFrozenPlanDigest: pulledPlan.frozenPlanDigest,
          pulledPlan,
          retainSafeComponents: true,
          ...(extra.enableAutomationsWhenReady === undefined ? {} : { enableAutomationsWhenReady: extra.enableAutomationsWhenReady }),
          ...(extra.specs === undefined ? {} : { specs: extra.specs }),
        })
        expect(outcome.ok).toBe(true)
        if (!outcome.ok) throw new Error('unexpected refused confirm')
        return outcome.summary
      }

      // Real pending mapping: no succeeded items and at least one pending item -> pending.
      const pendingSummary = await confirmWith(
        'AP-20261224-H2P4',
        [makeItem('staged-plugin', 'extension_package', '扩展')],
        { mountExtensionPackage: () => ({ state: 'staged-restart-required', restartRequired: true }) },
      )
      expect(pendingSummary.items[0]?.state).toBe('pending')
      expect(pendingSummary.overallState).toBe('pending')
      expect(pendingSummary.automations).toEqual([])

      // All failed maps to failed (even with retainSafeComponents=true) and writes no automation.
      const failedSummary = await confirmWith(
        'AP-20261224-H2F5',
        [makeItem('failing-skill', 'skill', '扩展')],
      )
      expect(failedSummary.items[0]?.state).toBe('failed')
      expect(failedSummary.overallState).toBe('failed')
      expect(failedSummary.automations).toEqual([])

      // All unknown_timeout never emits the removed dead 'unknown' overall branch.
      const unknownSummary = await confirmWith(
        'AP-20261224-H2U6',
        [makeItem('timeout-connector', 'tool_service', '扩展')],
        {
          mountConnector: () => ({ state: 'unknown_timeout', code: 'connector-operation-timeout' }),
        },
      )
      expect(unknownSummary.items[0]?.state).toBe('unknown')
      expect(unknownSummary.overallState).toBe('failed')
      expect(unknownSummary.overallState).not.toBe('unknown')
      expect(receiptItems.at(-1)?.map((it) => it.state)).toEqual(['unknown'])
      expect(automationStore.read()?.definitions ?? []).toEqual([])

      // Succeeded plan without explicit schedule: no fabricated default 09:00 automation is written.
      const successItems = [
        makeItem('auto-skill', 'skill', '扩展'),
        makeItem('auto-wf', 'workflow', '工作流'),
      ]
      const successSpecs: AccessPlanComponentSupplementalSpecs = {
        skills: { 'auto-skill': makeValidSkill('auto-skill', 'Auto Skill') },
        workflows: { 'auto-wf': { title: 'Auto Workflow', steps: [{ instruction: 'Run auto workflow', expertRef: null }] } },
      }
      const succeededWithoutSchedule = await confirmWith('AP-20261224-H2A7', successItems, {
        automationSlugs: ['auto-wf'],
        specs: successSpecs,
        enableAutomationsWhenReady: true,
      })
      expect(succeededWithoutSchedule.overallState).toBe('succeeded')
      expect(succeededWithoutSchedule.automations).toEqual([])
      expect(automationStore.read()?.definitions ?? []).toEqual([])

      // Explicit caller schedule on a succeeded plan creates the enabled definition.
      const succeededWithSchedule = await confirmWith('AP-20261224-H2A7', successItems, {
        automationSlugs: ['auto-wf'],
        specs: {
          ...successSpecs,
          automations: [{ workflowSlug: 'auto-wf', name: 'Explicit Auto', schedule: { kind: 'daily', time: '11:45' }, requestedEnabled: true }],
        },
        enableAutomationsWhenReady: true,
      })
      expect(succeededWithSchedule.overallState).toBe('succeeded')
      expect(succeededWithSchedule.automations).toHaveLength(1)
      expect(succeededWithSchedule.automations[0]).toMatchObject({
        workflowSlug: 'auto-wf',
        enabled: true,
        lockedByPartialBlock: false,
      })
      const definitions = automationStore.read()?.definitions ?? []
      expect(definitions).toHaveLength(1)
      expect(definitions[0]?.schedule).toEqual({ kind: 'daily', time: '11:45' })
      expect(definitions[0]?.enabled).toBe(true)
    }),
  )
})
