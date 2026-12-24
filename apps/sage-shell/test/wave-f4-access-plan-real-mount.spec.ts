import { createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { canonicalJson } from '../src/base/canonical-json.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
  type StoreAccessPlanConfirmRead,
  type StoreAccessPlanPreviewRead,
} from '../src/domain/access-plan-contracts.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import {
  createAccessPlanSessionHandlers,
  type ArtifactPullCapableStoreClient,
} from '../src/main/commerce/access-plan-session-handlers.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { loadOnDemandSkillBody } from '../src/main/commerce/expert-sop-skill-loader.js'
import { createMainAccessPlanSessionHandlers } from '../src/main/commerce/main-access-plan-wiring.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { readExtensionsUserLayer } from '../src/main/extensions/extensions.js'
import { skillBodyExists } from '../src/main/extensions/skill-install.js'
import { readExpertKnowledgeBindings } from '../src/main/knowledge/expert-kb-bindings.js'
import { readKnowledgeBases, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { exportSagepack } from '../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'
import {
  ensureSageDirectoriesSync,
  readActiveProfilePointer,
  resolveSagePaths,
} from '../src/profile/paths.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const ACCOUNT_ID = '33333333-4444-4555-8666-777777777777'
const PLAN_ID_OK = '11111111-2222-4333-8444-555555555555'
const PLAN_ID_FAIL = '66666666-7777-4888-8999-aaaaaaaaaaaa'
const PLAN_CODE_OK = 'AP-20261221-F4M1'
const PLAN_CODE_FAIL = 'AP-20261221-F4F2'
const SERVER_HMAC_KEY = 'server-only-wave-f4-access-plan-hmac'

function makeDesktopStoreJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'at+jwt' }), 'utf8').toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://auth.sagegogo.com/oidc',
      sub: 'usr_wave_f4_01',
      aud: 'https://api.store.sagegogo.com',
      scope: 'openid profile desktop.commerce.read desktop.store offline_access',
      exp: 1_960_000_000,
    }),
    'utf8',
  ).toString('base64url')
  const sig = Buffer.from('wave-f4-test-jws-sig', 'utf8').toString('base64url')
  return `${header}.${payload}.${sig}`
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(text)),
  })
  res.end(text)
}

function buildSignedEnvelopeResponse(input: {
  readonly planId: string
  readonly planCode: string
  readonly items: readonly AccessPlanItemWire[]
  readonly automations?: readonly string[]
}) {
  const operatingScope = {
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
    plan_id: input.planId,
    plan_code: input.planCode,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_wave_f4_01',
    issued_at: '2026-12-21T01:00:00Z',
    expires_at: '2026-12-28T01:00:00Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: operatingScope,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')),
    sanbao_resource_mapping: {
      工作流: input.items.filter((i) => i.asset_kind === 'workflow').map((i) => i.slug),
      专家: input.items.filter((i) => i.asset_kind === 'workbench').map((i) => i.slug),
      知识中心: input.items.filter((i) => i.asset_kind === 'knowledge_base').map((i) => i.slug),
      扩展: input.items
        .filter((i) => i.asset_kind === 'skill' || i.asset_kind === 'extension_package' || i.asset_kind === 'tool_service')
        .map((i) => i.slug),
      自动化: [...(input.automations ?? [])],
    },
    items: [...input.items],
  }
  const canonicalPayload = canonicalJson(payload)
  const payloadSha256 = sha256Hex(Buffer.from(canonicalPayload, 'utf8'))
  const signature = createHmac('sha256', SERVER_HMAC_KEY).update(canonicalPayload, 'utf8').digest('hex')
  return {
    plan_id: input.planId,
    plan_code: input.planCode,
    account_id: ACCOUNT_ID,
    plan_state: 'issued' as const,
    receipt_overall_state: 'pending' as const,
    envelope: {
      format: ACCESS_PLAN_ENVELOPE_FORMAT,
      payload,
      payload_sha256: payloadSha256,
      signing_key_id: 'sage-store-ap-k1',
      signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
      signature,
    },
    verification_hint: {
      expected_account_id: ACCOUNT_ID,
      expected_payload_sha256: payloadSha256,
      max_permission_tier: 'read_only' as const,
    },
  }
}

function makeItem(
  slug: string,
  assetKind: AccessPlanItemWire['asset_kind'],
  bucket: AccessPlanItemWire['sanbao_bucket'],
  engineInterface: string,
  overrides?: Partial<AccessPlanItemWire>,
): AccessPlanItemWire {
  return {
    slug,
    asset_kind: assetKind,
    pinned_version: '1.0.0',
    capability_standard_version: '1.0.0',
    engine_interface_version: engineInterface,
    dependency_tier: 'all',
    required: true,
    permission_tier: 'read_only',
    sanbao_bucket: bucket,
    required_connectors: [],
    ...overrides,
  }
}

beforeEach(() => {
  setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
})

afterEach(() => {
  setSagepackTrustRingForTests(null)
})

describe('Wave F4 (TKT-F4-03 / B-04): Zero-write preview, /artifacts/<slug> verified download, and all 6 main-process mounters', () => {
  it('writes 0 bytes on preview, pulls & verifies /artifacts/<slug> on confirm, mounts all 6 asset kinds, binds JSON profile-current.json seatId, locks partial_blocked automations, and posts 4-state AccessReceipt', async () => {
    const tmpBase = mkdtempSync(join(tmpdir(), 'sage-f4-ap-mount-'))
    const rootDir = join(tmpBase, 'sage-root')
    const paths = resolveSagePaths({ home: join(tmpBase, 'home'), platform: 'darwin', root: rootDir })
    ensureSageDirectoriesSync(paths)

    // Pre-seed JSON `profile-current.json` pointer + generation `package.json` to prove JSON pointer parsing!
    const activeGen = 'sage-shell-gen-f401'
    const genDir = join(paths.generationsDir, activeGen)
    mkdirSync(genDir, { recursive: true, mode: 0o700 })
    writeFileSync(
      join(genDir, 'package.json'),
      JSON.stringify({ name: 'sage-shell-profile', dependencies: { 'preinstalled-host-ext': '1.0.0' } }, null, 2),
      { mode: 0o600 },
    )
    const initialPointerRaw = `${JSON.stringify(
      {
        schemaVersion: 1,
        generation: activeGen,
        manifestSha256: 'a'.repeat(64),
        activatedAt: '2026-12-20T00:00:00.000Z',
      },
      null,
      2,
    )}\n`
    writeFileSync(paths.activeProfileFile, initialPointerRaw, { mode: 0o600 })

    // Build real Sage-2.0 (`store_v2_wave2_bundles.py`) skill & Ed25519 `.sagepack` payloads!
    const downloadedSkillBody = [
      '---',
      'name: safety-distance-measure',
      'version: 1.0.0',
      'description: 画面安全距离测算技能（Clean-Room M2 声明式只读技能包）',
      'permission_ceiling: read_only',
      '---',
      '',
      '# 画面安全距离测算技能',
      '',
      '## 执行规程',
      '1. 读取输入商品主图的画布宽高与前景主体边界框像素坐标。',
      '2. 调用确定性核算器 `listing_compliance_threshold` 核算四边留白比例。',
      '',
      '## 负向边界与缺依据弃权',
      '- 缺失原图尺寸时返回 `INDETERMINATE_MISSING_INPUT`。',
    ].join('\n')
    const skillBundle = {
      slug: 'safety-distance-measure',
      asset_kind: 'skill',
      pinned_version: '1.0.0',
      name: '画面安全距离测算技能',
      files: [{ path: 'SKILL.md', content: downloadedSkillBody }],
    }
    const skillSha256 = sha256Hex(Buffer.from(canonicalJson(skillBundle.files), 'utf8'))

    const kbSagepack = exportSagepack({
      exportedAt: '2026-12-19T00:00:00Z',
      expert: { id: 'compliance-steward', name: '安界', role: '跨境合规与商品图文规则复核' },
      sop: ['仅引用公开平台官方图文规范与法定标签导则，只读挂载于 sage_pack 作用域。'],
      toolsets: ['knowledge_readonly_retrieve'],
      approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only', 'sage_pack'] },
      bundleId: 'platform-general-compliance-pack',
      artifactKind: 'knowledge_base',
      files: [
        {
          path: 'metadata/pack-governance.json',
          content: canonicalJson({ pack_slug: 'platform-general-compliance-pack', ownershipScope: 'sage_pack' }),
        },
        {
          path: 'clauses/hero-image-and-claim-baseline.md',
          content: '# 跨境电商平台主图留白与宣称合规基线\n\n1. 主视觉核心主体距画布四边安全留白占比不得低于 6.0%。\n',
        },
      ],
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(kbSagepack.ok).toBe(true)
    if (!kbSagepack.ok) return
    const kbBundle = {
      slug: 'platform-general-compliance-pack',
      asset_kind: 'knowledge_base',
      pinned_version: '1.2.0',
      name: '平台通用图文合规规则包',
      ownershipScope: 'sage_pack',
      sagepackBundle: kbSagepack.bundle,
    }
    const kbSha256 = sha256Hex(Buffer.from(canonicalJson(kbBundle.sagepackBundle), 'utf8'))

    const extSagepack = exportSagepack({
      exportedAt: '2026-12-19T00:00:00Z',
      expert: { id: 'locale-glossary-steward', name: '译境', role: '多站点禁用宣称词表核对' },
      sop: ['只读提供多站点禁用宣称替代建议词表。'],
      toolsets: ['locale_glossary_lookup'],
      approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only'] },
      bundleId: 'multi-market-locale-glossary',
      artifactKind: 'extension_package',
      files: [
        { path: 'lexicon/restricted-claims.json', content: JSON.stringify({ market: 'US', terms: ['100% cure'] }) },
      ],
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(extSagepack.ok).toBe(true)
    if (!extSagepack.ok) return
    const activeExtBundle = {
      slug: 'multi-market-locale-glossary',
      asset_kind: 'extension_package',
      pinned_version: '1.0.0',
      name: '多站点禁用宣称词表扩展包',
      requiresHostRestart: false,
      sagepackBundle: extSagepack.bundle,
    }
    const activeExtSha256 = sha256Hex(Buffer.from(canonicalJson(activeExtBundle.sagepackBundle), 'utf8'))

    const restartExtBundle = {
      slug: 'category-rubric-maternity-baby',
      asset_kind: 'extension_package',
      pinned_version: '1.0.0',
      name: '母婴喂养品类审核规则扩展包',
      requiresHostRestart: true,
      files: [{ path: 'rubrics/maternity-feeding.md', content: '# 母婴喂养接触材质细则\n适用年龄提示必检。' }],
    }
    const restartExtSha256 = sha256Hex(Buffer.from(canonicalJson(restartExtBundle.files), 'utf8'))

    const items: readonly AccessPlanItemWire[] = [
      makeItem('preinstalled-host-ext', 'extension_package', '扩展', 'ext-rubric-v1', {
        artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'hmac-sha256', target_mount_subpath: 'extensions/preinstalled-host-ext/manifest.json', requires_host_restart: true },
      }),
      makeItem('safety-distance-measure', 'skill', '扩展', 'skill-cv-v1', {
        capability_standard_version: '1.2.0',
        artifact_delivery: { delivery_mode: 'atomic_skill_bundle', signature_alg: 'hmac-sha256', artifact_sha256: skillSha256, target_mount_subpath: 'harness/skills/safety-distance-measure/SKILL.md', requires_host_restart: false },
      }),
      makeItem('platform-general-compliance-pack', 'knowledge_base', '知识中心', 'sage-pack-v1', {
        pinned_version: '1.2.0',
        capability_standard_version: '1.2.0',
        artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519', artifact_sha256: kbSha256, target_mount_subpath: 'knowledge/sage_pack/platform-general-compliance-pack.sagepack', requires_host_restart: false },
      }),
      makeItem('multi-market-locale-glossary', 'extension_package', '扩展', 'ext-glossary-v1', {
        dependency_tier: 'optional',
        required: false,
        artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'ed25519', artifact_sha256: activeExtSha256, target_mount_subpath: 'extensions/multi-market-locale-glossary/manifest.json', requires_host_restart: false },
      }),
      makeItem('category-rubric-maternity-baby', 'extension_package', '扩展', 'ext-rubric-v1', {
        artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'hmac-sha256', artifact_sha256: restartExtSha256, target_mount_subpath: 'extensions/category-rubric-maternity-baby/manifest.json', requires_host_restart: true },
      }),
      makeItem('creative-compliance-workbench', 'workbench', '专家', 'desktop-wb-v1', {
        capability_standard_version: '1.1.0',
        seat_id: 'AGT-030',
        artifact_delivery: { delivery_mode: 'claim_check_workbench', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
      makeItem('public-review-collector-service', 'tool_service', '扩展', 'svc-collector-v1', {
        artifact_delivery: { delivery_mode: 'connector_descriptor', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
      makeItem('content-review', 'workflow', '工作流', 'mcp-review-v1', {
        pinned_version: '1.3.0',
        capability_standard_version: '1.2.0',
        required_connectors: ['public-review-collector-service', 'shopify-orders-readonly'],
        seat_id: 'AGT-030',
        artifact_delivery: { delivery_mode: 'remote_managed_run', signature_alg: 'none_remote_ref', requires_host_restart: false },
      }),
    ]

    const bearerJwt = makeDesktopStoreJwt()
    const artifactPullRequests: string[] = []
    const receivedReceipts: Record<string, unknown>[] = []

    const artifactPayloadsBySlug: Readonly<Record<string, { readonly delivery: unknown; readonly bundle: unknown }>> = {
      'safety-distance-measure': {
        delivery: items.find((i) => i.slug === 'safety-distance-measure')!.artifact_delivery,
        bundle: skillBundle,
      },
      'platform-general-compliance-pack': {
        delivery: items.find((i) => i.slug === 'platform-general-compliance-pack')!.artifact_delivery,
        bundle: kbBundle,
      },
      'multi-market-locale-glossary': {
        delivery: items.find((i) => i.slug === 'multi-market-locale-glossary')!.artifact_delivery,
        bundle: activeExtBundle,
      },
      'category-rubric-maternity-baby': {
        delivery: items.find((i) => i.slug === 'category-rubric-maternity-baby')!.artifact_delivery,
        bundle: restartExtBundle,
      },
    }

    const server = createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.headers.authorization !== `Bearer ${bearerJwt}`) {
        sendJson(res, 401, { state: 'refused', code: 'desktop-bearer-required' })
        return
      }
      if (req.method === 'GET' && reqUrl.pathname === '/api/desktop/store/accounts') {
        sendJson(res, 200, {
          accounts: [{ id: ACCOUNT_ID, name: 'Sage 合成基准旗舰账户', kind: 'enterprise', role: 'owner' }],
        })
        return
      }
      if (req.headers['x-billing-account'] !== ACCOUNT_ID) {
        sendJson(res, 403, { error: { code: 'ACCOUNT_MISMATCH', message: 'Account mismatch' } })
        return
      }
      if (req.method === 'GET' && reqUrl.pathname === `/api/desktop/store/access-plans/${PLAN_CODE_OK}`) {
        sendJson(res, 200, buildSignedEnvelopeResponse({
          planId: PLAN_ID_OK,
          planCode: PLAN_CODE_OK,
          items,
          automations: ['content-review'],
        }))
        return
      }
      const artMatch = /^\/api\/desktop\/store\/access-plans\/([A-Za-z0-9-]+)\/artifacts\/([A-Za-z0-9._-]+)$/u.exec(
        reqUrl.pathname,
      )
      if (req.method === 'GET' && artMatch !== null) {
        const [, pCode, slug] = artMatch
        artifactPullRequests.push(`${pCode}:${slug}`)
        const entry = pCode === PLAN_CODE_OK && slug !== undefined ? artifactPayloadsBySlug[slug] : undefined
        if (entry === undefined) {
          sendJson(res, 404, { error: { code: 'ARTIFACT_BUNDLE_NOT_AVAILABLE', message: 'No downloadable bundle' } })
          return
        }
        sendJson(res, 200, {
          plan_code: pCode,
          artifact_delivery: entry.delivery,
          bundle: entry.bundle,
        })
        return
      }
      if (req.method === 'POST' && reqUrl.pathname === `/api/desktop/store/access-plans/${PLAN_CODE_OK}/receipt`) {
        const parsed = JSON.parse(await readBody(req)) as Record<string, unknown>
        const allowedStates = new Set(['succeeded', 'failed', 'pending', 'unknown'])
        const wireItems = parsed.items as Array<{ state: string; required: boolean }>
        if (!Array.isArray(wireItems) || !wireItems.every((it) => allowedStates.has(it.state))) {
          sendJson(res, 422, { error: { code: 'INVALID_RECEIPT_ITEM', message: 'Invalid 4-state enum' } })
          return
        }
        receivedReceipts.push(parsed)
        const anyReqUnready = wireItems.some((it) => it.required && it.state !== 'succeeded')
        const overall = anyReqUnready ? 'partial_blocked' : 'succeeded'
        sendJson(res, 200, {
          plan_code: PLAN_CODE_OK,
          plan_state: overall,
          idempotent_replay: false,
          receipt: {
            receipt_id: 'rcpt-wave-f4-0001',
            overall_state: overall,
            retained_safe_components: Boolean(parsed.retained_safe_components),
            host_instance_id: parsed.host_instance_id,
            host_version: parsed.host_version,
            plan_sha256: parsed.plan_sha256,
            items: parsed.items,
            reported_at: parsed.reported_at,
            created_at: '2026-12-21T02:00:01Z',
          },
        })
        return
      }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found' } })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port
    const baseUrl = `http://127.0.0.1:${String(port)}`
    const ledger = openLedgerSqliteStore({ sageRoot: paths.root, knownSecrets: [bearerJwt] })

    try {
      const clockMs = Date.parse('2026-12-21T02:00:00.000Z')
      const guardQueue = createAccessPlanReceiptQueue({
        sageRoot: paths.root,
        reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
      })
      let seq = 0
      const playbookStore = createPlaybookStore({
        filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
        runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
        now: () => '2026-12-21T02:00:00.000Z',
        nextId: () => `pb-f4-${String(++seq)}`,
        isRunBlocked: (pb) => guardQueue.isPlaybookBlocked(pb),
      })
      let autoFired = false
      const automationStore = createAutomationStore({
        definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
        runsFile: join(paths.root, DATA_FILES.automationRuns),
        now: () => '2026-12-21T02:00:00.000Z',
        nextId: () => `auto-f4-${String(++seq)}`,
        randomKey: () => Buffer.alloc(32, 0x61),
        checkAccessPlanBlock: (def) => guardQueue.isAutomationBlocked(def),
        execute: async (ref) => {
          autoFired = true
          return { ok: true, runRef: `run-${ref}` }
        },
      })
      const connectorRegistry = createConnectorRegistry({
        sageRoot: paths.root,
        vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: null }),
      })

      const vault = createTokenVault({ mintSessionRef: () => 'sess-f4-01' })
      vault.signIn(vault.beginPending()!, {
        accessToken: bearerJwt,
        idToken: 'id-token-f4',
        displayName: 'Wave F4 Tester',
        identityHandle: 'usr_wave_f4_01',
        issuer: 'https://auth.sagegogo.com/oidc',
        authenticatedAt: '2026-12-21T01:50:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
      })
      const rootEligibility = createRootEligibility()
      rootEligibility.activate(paths.root)

      const localFetch = (url: string, init: RequestInit) =>
        fetch(url.replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, baseUrl), init)

      const accessPlanHandlers = createMainAccessPlanSessionHandlers({
        paths,
        hostInstanceId: 'sage-f4-host-01',
        hostVersion: '0.2.12',
        isPackaged: false,
        env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
        vault,
        rootEligibility,
        connectorRegistry,
        playbookStore,
        automationStore,
        fetchImpl: localFetch,
        ledgerStore: ledger,
        nowMs: () => clockMs,
        supplementalSpecsForPlan: () => ({
          connectors: {
            'public-review-collector-service': {
              displayName: 'Public Review Collector',
              url: 'https://mcp.example.test/public-review-collector',
              authorizedAndActive: false,
            },
            'shopify-orders-readonly': {
              displayName: 'Shopify Orders Readonly',
              url: 'https://mcp.example.test/shopify-orders-readonly',
              authorizedAndActive: false,
            },
          },
        }),
      })

      const sessionService = createCloudCommerceSessionService({
        isPackaged: false,
        env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
        sageRoot: paths.root,
        vault,
        identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
        rootEligibility,
        openExternal: async () => {},
        accessPlanHandlers,
        fetchImpl: localFetch,
      })

      const invokeCommerce = async (query: string, method: 'GET' | 'POST', body?: unknown) => {
        const runners = createCloudCommerceRunners({
          vault,
          rootEligibility,
          callerBinding: {
            correlation: 'f4:cloud-commerce',
            frameGeneration: 1,
            sessionRef: vault.sessionLease()!.sessionRef,
          },
          framePolicySnapshot: () => ({
            generation: 1,
            ready: true,
            contaminated: false,
            contaminationReasons: [],
          }),
          cloudCommerceRead: sessionService.read,
          cloudCommerceAction: sessionService.action,
        } as unknown as SageAppServiceOptions)
        const providers = createUnavailableFirstService(null, runners)
        return handleSageServiceRequest(
          new Request(`dsh-app://app/.sage/cloud-commerce${query}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
          {
            callerBinding: {
              correlation: 'f4:cloud-commerce',
              frameGeneration: 1,
              sessionRef: vault.sessionLease()!.sessionRef,
            },
            providers,
          },
        )
      }

      // 1. DRY-RUN PREVIEW: 0 bytes written to $SAGE_ROOT mount targets and 0 /artifacts/<slug> calls!
      const previewRes = await invokeCommerce(`?resource=store-access-plan-preview&code=${PLAN_CODE_OK}`, 'GET')
      expect(previewRes.status).toBe(200)
      const previewBody = (await previewRes.json()) as StoreAccessPlanPreviewRead
      expect(previewBody.state).toBe('read')
      // JSON `profile-current.json` was parsed safely so `preinstalled-host-ext@1.0.0` is reused!
      expect(previewBody.reusedComponents.map((c) => c.slug)).toEqual(['preinstalled-host-ext'])
      expect(previewBody.addedComponents).toHaveLength(7)
      expect(artifactPullRequests).toEqual([])
      expect(existsSync(join(paths.harnessHome, 'skills'))).toBe(false)
      expect(existsSync(join(paths.root, 'knowledge', 'sage_pack'))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.knowledgeBasesIndex))).toBe(false)
      expect(existsSync(join(paths.root, 'extensions'))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.playbooksPlaybooks))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.automationDefinitions))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.connectorsRegistry))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.commerceAccessPlanReceipts))).toBe(false)
      expect(readFileSync(paths.activeProfileFile, 'utf8')).toBe(initialPointerRaw)

      // 2. CONFIRM MOUNT: pulls /artifacts/<slug>, verifies SHA-256 & Ed25519, and mounts all 6 asset kinds!
      const confirmRes = await invokeCommerce('', 'POST', {
        action: 'store-access-plan-confirm',
        code: PLAN_CODE_OK,
        frozenPlanDigest: previewBody.frozenPlanDigest,
        retainSafeComponents: true,
      })
      expect(confirmRes.status).toBe(200)
      const confirmBody = (await confirmRes.json()) as StoreAccessPlanConfirmRead
      expect(confirmBody.state).toBe('mounted')
      expect(confirmBody.overallState).toBe('partial_blocked')
      expect(confirmBody.receiptSync.syncState).toBe('synced')
      expect(confirmBody.receiptSync.remoteReceiptId).toBe('rcpt-wave-f4-0001')

      // Reused plugin was NOT re-downloaded; all 4 downloadable non-reused bundles WERE pulled & verified!
      expect(artifactPullRequests).toEqual([
        `${PLAN_CODE_OK}:safety-distance-measure`,
        `${PLAN_CODE_OK}:platform-general-compliance-pack`,
        `${PLAN_CODE_OK}:multi-market-locale-glossary`,
        `${PLAN_CODE_OK}:category-rubric-maternity-baby`,
      ])

      const itemBySlug = new Map(confirmBody.items.map((it) => [it.slug, it]))
      expect(itemBySlug.get('preinstalled-host-ext')?.disposition).toBe('reused')
      expect(itemBySlug.get('preinstalled-host-ext')?.state).toBe('succeeded')

      // (a) Skill -> materialized in `$SAGE_ROOT/harness/skills/<slug>/SKILL.md` & loaded by Wave F2 `loadOnDemandSkillBody`!
      expect(itemBySlug.get('safety-distance-measure')?.state).toBe('succeeded')
      const onDemandLoaded = loadOnDemandSkillBody(paths, 'safety-distance-measure')
      expect(onDemandLoaded).not.toBeNull()
      expect(onDemandLoaded?.source).toBe('harness-skills')
      expect(onDemandLoaded?.rawContent).toBe(downloadedSkillBody)
      expect(onDemandLoaded?.methodBody).toContain('listing_compliance_threshold')

      // (b) Knowledge base -> unpacked into `$SAGE_ROOT/knowledge/sage_pack/` with `ownershipScope: 'sage_pack'` and real cards!
      expect(itemBySlug.get('platform-general-compliance-pack')?.state).toBe('succeeded')
      expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', 'platform-general-compliance-pack.sagepack'))).toBe(true)
      expect(
        existsSync(
          join(paths.root, 'knowledge', 'sage_pack', 'platform-general-compliance-pack', 'clauses', 'hero-image-and-claim-baseline.md'),
        ),
      ).toBe(true)
      const kbs = readKnowledgeBases(paths.root)
      expect(kbs.state).toBe('read')
      if (kbs.state === 'read') {
        const pack = kbs.bases.find((b) => b.accessPlanSource?.slug === 'platform-general-compliance-pack')
        expect(pack).toBeDefined()
        expect(pack?.ownershipScope).toBe('sage_pack')
        expect(pack?.documentCount).toBeGreaterThan(0)
        const cards = readKnowledgeEntries(paths.root, pack!.baseId)
        expect(cards).not.toBeNull()
        expect(cards!.length).toBeGreaterThan(0)
        expect(cards![0]?.content).toContain('安全留白占比不得低于 6.0%')
      }

      // (c) Extension packages -> unpacked into `$SAGE_ROOT/extensions/<slug>/`, contributed capabilities registered,
      //     `requires_host_restart: false` -> `succeeded` vs `requires_host_restart: true` -> `pending`!
      expect(itemBySlug.get('multi-market-locale-glossary')?.state).toBe('succeeded')
      expect(existsSync(join(paths.root, 'extensions', 'multi-market-locale-glossary', 'manifest.json'))).toBe(true)
      expect(existsSync(join(paths.root, 'extensions', 'multi-market-locale-glossary', 'lexicon', 'restricted-claims.json'))).toBe(true)
      expect(itemBySlug.get('category-rubric-maternity-baby')?.state).toBe('pending')
      expect(itemBySlug.get('category-rubric-maternity-baby')?.reasonCode).toBe('plugin-restart-required')
      expect(existsSync(join(paths.root, 'extensions', 'category-rubric-maternity-baby', 'rubrics', 'maternity-feeding.md'))).toBe(true)

      const extLayers = readExtensionsUserLayer(paths)
      expect(extLayers.entries.agents.state).toBe('read')
      if (extLayers.entries.agents.state === 'read') {
        const agentIds = extLayers.entries.agents.items.map((a) => a.id)
        expect(agentIds).toContain('creative-compliance-workbench')
        expect(agentIds).not.toContain('locale-glossary-helper')
      }

      // (d) Workbench / DutySlot -> honors `seat_id: 'AGT-030'`, updates `profile-current.json` without breaking pointer validation, and binds KB!
      expect(itemBySlug.get('creative-compliance-workbench')?.state).toBe('succeeded')
      const updatedPointer = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8')) as Record<string, unknown>
      expect(updatedPointer.activeSeatId).toBe('AGT-030')
      expect((updatedPointer.seatBindings as Record<string, { seatId: string }>)['creative-compliance-workbench']?.seatId).toBe('AGT-030')
      expect(await readActiveProfilePointer(paths)).toEqual({
        generation: activeGen,
        manifestSha256: 'a'.repeat(64),
        activatedAt: '2026-12-20T00:00:00.000Z',
      })
      const kbBindings = readExpertKnowledgeBindings(paths.root)
      expect(kbBindings.state).toBe('read')
      if (kbBindings.state === 'read') {
        expect(kbBindings.entries.some((b) => b.expertId === 'AGT-030' && b.baseId === 'kb-ap-platform-general-compliance-pack')).toBe(true)
      }

      // (e) Connectors (`tool_service` + `required_connectors`) -> pre-registered in `connectorRegistry` as pending-auth with ZERO plaintext secrets!
      expect(itemBySlug.get('public-review-collector-service')?.state).toBe('pending')
      const sanitizedConnectors = connectorRegistry.listSanitized()
      expect(sanitizedConnectors.map((c) => c.id).sort()).toEqual([
        'public-review-collector-service',
        'shopify-orders-readonly',
      ])
      for (const view of sanitizedConnectors) {
        expect(view.secretEntries).toHaveLength(1)
        expect(view.secretEntries[0]?.configured).toBe(false)
      }
      const registryDiskRaw = readFileSync(join(paths.root, DATA_FILES.connectorsRegistry), 'utf8')
      expect(registryDiskRaw).not.toContain(bearerJwt)
      expect(registryDiskRaw).toContain('{{secret:mcp_')

      // (f) Workflow -> saved in `playbookStore` with real multi-step instructions bound to `AGT-030`!
      const playbooks = playbookStore.list().playbooks
      expect(playbooks).toHaveLength(1)
      expect(playbooks[0]?.steps.length).toBeGreaterThanOrEqual(3)
      expect(playbooks[0]?.steps[0]?.expertRef).toBe('AGT-030')
      expect(playbooks[0]?.steps[1]?.instruction).toContain('platform-general-compliance-pack')

      // (g) 7-Dim Readiness Gate & `partial_blocked` dispatch lock!
      expect(itemBySlug.get('content-review')?.sevenDim.available).toBe(false)
      expect(itemBySlug.get('content-review')?.state).toBe('pending')
      // partial_blocked must not write disabled "junk" automation definitions; the saved
      // workflow playbook stays refuse-locked via the durable receipt queue.
      expect(confirmBody.automations).toEqual([])
      expect(automationStore.read()?.definitions ?? []).toEqual([])
      const savedPlaybook = playbookStore.list().playbooks[0]!
      expect(await playbookStore.run({ playbookRef: savedPlaybook.playbookRef })).toEqual({
        state: 'refused',
        code: 'access-plan-partial-blocked',
      })
      expect(autoFired).toBe(false)
      expect(receivedReceipts).toHaveLength(1)
    } finally {
      ledger.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      rmSync(tmpBase, { recursive: true, force: true })
    }
  })

  it('fails closed on /artifacts/<slug> 403 OFFICIAL_REVIEW_PUBLISH_REQUIRED, 500, SHA-256 mismatch, and Ed25519 signature tamper with ZERO placeholder files written, and honors structural storeClient.getAccessPlanArtifact', async () => {
    const tmpBase = mkdtempSync(join(tmpdir(), 'sage-f4-ap-failclosed-'))
    const paths = resolveSagePaths({ home: join(tmpBase, 'home'), platform: 'darwin', root: join(tmpBase, 'sage-root') })
    ensureSageDirectoriesSync(paths)

    try {
      const goodPack = exportSagepack({
        exportedAt: '2026-12-19T00:00:00Z',
        expert: { id: 'AGT-044', name: '安界', role: '合规审查' },
        sop: ['只读合规校验'],
        toolsets: ['kb_read'],
        approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only'] },
        bundleId: 'tampered-sig-kb',
        artifactKind: 'knowledge_base',
        files: [{ path: 'clauses/rule.md', content: '# Rule\nStrict clause.' }],
      }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
      expect(goodPack.ok).toBe(true)
      if (!goodPack.ok) return

      // Corrupt the Ed25519 signature while matching the outer canonical JSON SHA-256 to prove inner Ed25519 verification fails closed!
      const corruptedSagepack = {
        ...goodPack.bundle,
        signature: Buffer.alloc(64, 0x19).toString('base64'),
      }
      const corruptedKbSha256 = sha256Hex(Buffer.from(canonicalJson(corruptedSagepack), 'utf8'))

      const failItems: readonly AccessPlanItemWire[] = [
        makeItem('unreviewed-skill', 'skill', '扩展', 'skill-cv-v1', {
          artifact_delivery: { delivery_mode: 'atomic_skill_bundle', signature_alg: 'hmac-sha256', target_mount_subpath: 'harness/skills/unreviewed-skill/SKILL.md', requires_host_restart: false },
        }),
        makeItem('tampered-sha-skill', 'skill', '扩展', 'skill-cv-v1', {
          artifact_delivery: { delivery_mode: 'atomic_skill_bundle', signature_alg: 'hmac-sha256', artifact_sha256: 'e'.repeat(64), target_mount_subpath: 'harness/skills/tampered-sha-skill/SKILL.md', requires_host_restart: false },
        }),
        makeItem('tampered-sig-kb', 'knowledge_base', '知识中心', 'sage-pack-v1', {
          artifact_delivery: { delivery_mode: 'signed_sagepack_archive', signature_alg: 'ed25519', artifact_sha256: corruptedKbSha256, target_mount_subpath: 'knowledge/sage_pack/tampered-sig-kb.sagepack', requires_host_restart: false },
        }),
        makeItem('upstream-500-ext', 'extension_package', '扩展', 'ext-rubric-v1', {
          artifact_delivery: { delivery_mode: 'host_extension_bundle', signature_alg: 'hmac-sha256', artifact_sha256: 'd'.repeat(64), target_mount_subpath: 'extensions/upstream-500-ext/manifest.json', requires_host_restart: true },
        }),
      ]

      const planWire = buildSignedEnvelopeResponse({
        planId: PLAN_ID_FAIL,
        planCode: PLAN_CODE_FAIL,
        items: failItems,
      })

      const baseClient = createDesktopStoreClient({
        baseUrl: 'https://store.sagegogo.com',
        accessToken: () => makeDesktopStoreJwt(),
        billingAccountId: () => ACCOUNT_ID,
        rootGeneration: () => 1,
        nowMs: () => Date.parse('2026-12-21T03:00:00.000Z'),
        fetchImpl: async (_url, init) => {
          if (init.method === 'GET') return Response.json(planWire)
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          return Response.json({
            plan_code: PLAN_CODE_FAIL,
            plan_state: 'failed',
            idempotent_replay: false,
            receipt: {
              receipt_id: 'rcpt-fail-closed-01',
              overall_state: 'failed',
              retained_safe_components: false,
              host_instance_id: body.host_instance_id,
              host_version: body.host_version,
              plan_sha256: body.plan_sha256,
              items: body.items,
              reported_at: body.reported_at,
              created_at: '2026-12-21T03:00:01Z',
            },
          })
        },
      })

      const seamCalls: string[] = []
      const seamClient: ArtifactPullCapableStoreClient = {
        ...baseClient,
        getAccessPlanArtifact: async (planCode, slug) => {
          seamCalls.push(`${planCode}:${slug}`)
          if (slug === 'unreviewed-skill') {
            return { state: 'refused', code: 'OFFICIAL_REVIEW_PUBLISH_REQUIRED' }
          }
          if (slug === 'tampered-sha-skill') {
            return {
              state: 'read',
              data: {
                plan_code: planCode,
                artifact_delivery: null,
                bundle: {
                  slug,
                  asset_kind: 'skill',
                  files: [{ path: 'SKILL.md', content: '---\nname: tampered-sha-skill\n---\n# Tampered\nBody' }],
                },
              },
            }
          }
          if (slug === 'tampered-sig-kb') {
            return {
              state: 'read',
              data: {
                plan_code: planCode,
                artifact_delivery: null,
                bundle: {
                  slug,
                  asset_kind: 'knowledge_base',
                  ownershipScope: 'sage_pack',
                  sagepackBundle: corruptedSagepack,
                },
              },
            }
          }
          return { state: 'refused', code: 'store-http-500' }
        },
      }

      const playbookStore = createPlaybookStore({
        filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
        runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
        now: () => '2026-12-21T03:00:00.000Z',
      })
      const automationStore = createAutomationStore({
        definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
        runsFile: join(paths.root, DATA_FILES.automationRuns),
        now: () => '2026-12-21T03:00:00.000Z',
        nextId: () => 'auto-fc-1',
        randomKey: () => Buffer.alloc(32, 0x22),
      })
      const handlers = createAccessPlanSessionHandlers({
        paths,
        hostVersion: '0.2.12',
        playbookStore,
        automationStore,
        nowMs: () => Date.parse('2026-12-21T03:00:00.000Z'),
      })

      const preview = await handlers.preview(PLAN_CODE_FAIL, seamClient)
      expect(preview.state).toBe('read')
      if (preview.state !== 'read') return
      expect(seamCalls).toEqual([])

      const confirmed = await handlers.confirm(
        {
          code: PLAN_CODE_FAIL,
          frozenPlanDigest: preview.frozenPlanDigest,
          retainSafeComponents: false,
        },
        seamClient,
      )
      expect(confirmed.state).toBe('mounted')
      if (confirmed.state !== 'mounted') return
      expect(confirmed.overallState).toBe('failed')
      expect(seamCalls).toEqual([
        `${PLAN_CODE_FAIL}:unreviewed-skill`,
        `${PLAN_CODE_FAIL}:tampered-sha-skill`,
        `${PLAN_CODE_FAIL}:tampered-sig-kb`,
        `${PLAN_CODE_FAIL}:upstream-500-ext`,
      ])

      const outcomeBySlug = new Map(confirmed.items.map((it) => [it.slug, it]))
      expect(outcomeBySlug.get('unreviewed-skill')?.state).toBe('failed')
      expect(outcomeBySlug.get('unreviewed-skill')?.reasonCode).toBe('OFFICIAL_REVIEW_PUBLISH_REQUIRED')
      expect(outcomeBySlug.get('tampered-sha-skill')?.state).toBe('failed')
      expect(outcomeBySlug.get('tampered-sha-skill')?.reasonCode).toBe('artifact-sha256-mismatch')
      expect(outcomeBySlug.get('tampered-sig-kb')?.state).toBe('failed')
      expect(outcomeBySlug.get('tampered-sig-kb')?.reasonCode).toBe('sagepack-signature-invalid')
      expect(outcomeBySlug.get('upstream-500-ext')?.state).toBe('failed')
      expect(outcomeBySlug.get('upstream-500-ext')?.reasonCode).toBe('store-http-500')

      // ZERO fake placeholder files or empty 0-card KBs were written!
      expect(skillBodyExists(paths.harnessHome, 'unreviewed-skill')).toBe(false)
      expect(skillBodyExists(paths.harnessHome, 'tampered-sha-skill')).toBe(false)
      expect(loadOnDemandSkillBody(paths, 'unreviewed-skill')).toBeNull()
      expect(loadOnDemandSkillBody(paths, 'tampered-sha-skill')).toBeNull()
      expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', 'tampered-sig-kb.sagepack'))).toBe(false)
      const kbs = readKnowledgeBases(paths.root)
      expect(kbs.state === 'read' && kbs.bases).toEqual([])
      expect(existsSync(join(paths.root, 'extensions', 'upstream-500-ext'))).toBe(false)
    } finally {
      rmSync(tmpBase, { recursive: true, force: true })
    }
  })
})
