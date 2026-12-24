import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  autoUpdater: {
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn(),
  },
}))

import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
} from '../src/domain/access-plan-contracts.js'
import { SAGE_ENV_REGISTRY } from '../src/base/env-registry.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import {
  EXTERNAL_STORE_INSTALL_DOCS_URL,
  EXTERNAL_STORE_MCP_V1_URL,
  PRODUCTION_CLOUD_COMMERCE_BASE_URL,
  createCloudCommerceClient,
  isProductionReleaseBuildStamp,
  normalizeCloudCommerceOrigin,
  parsePublicBillingCatalog,
  resolveCloudCommerceBaseUrl,
} from '../src/main/commerce/cloud-commerce-client.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { computeFrozenPlanDigest } from '../src/main/commerce/desktop-store-access-plan.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { createDirectAccessPlanArtifactPuller } from '../src/main/commerce/main-access-plan-wiring.js'
import {
  PRODUCTION_UPDATE_FEED_URL,
  createMainAutoUpdater,
  parseSquirrelManifest,
  resolveMainUpdateFeedUrl,
} from '../src/main/shell/auto-updater.js'
import { readArtifactBuildStamp } from '../src/main/shell/build-stamp.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const savedUpdateFeedEnv = process.env.SAGE_UPDATE_FEED_URL

afterEach(() => {
  if (savedUpdateFeedEnv === undefined) {
    delete process.env.SAGE_UPDATE_FEED_URL
  } else {
    process.env.SAGE_UPDATE_FEED_URL = savedUpdateFeedEnv
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const PERSONAL_ACCOUNT_ID = '11111111-1111-4111-8111-000000000001'
const PLAN_CODE = 'AP-20261221-PROD01'
const MINIMAL_1X1_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
])

function makeScopedBearerJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT' }), 'utf8').toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({ scope: 'openid profile desktop.commerce.read desktop.store' }),
    'utf8',
  ).toString('base64url')
  return `${header}.${payload}.sig`
}

function makeAccessPlanWire(accountId: string, planCode: string) {
  const rawPayload = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: '33333333-3333-4333-8333-000000000003',
    plan_code: planCode,
    plan_kind: 'initial',
    account_id: accountId,
    created_by_user_id: 'user-prod-01',
    issued_at: '2026-12-21T00:00:00Z',
    expires_at: '2099-12-31T23:59:59Z',
    max_permission_tier: 'read_only',
    operating_scope: {
      schema_version: '1.0',
      brand: ['acme'],
      market: ['US'],
      channel: ['shopify'],
      product: ['sku-core-001'],
      period: { mode: 'unbounded' },
      campaign: '*',
    },
    operating_scope_sha256: 'a'.repeat(64),
    sanbao_resource_mapping: {
      工作流: ['user-sentiment-analysis'],
      专家: [],
      知识中心: [],
      扩展: [],
      自动化: [],
    },
    items: [
      {
        slug: 'user-sentiment-analysis',
        asset_kind: 'workflow',
        pinned_version: '1.0.0',
        capability_standard_version: '2026-12',
        engine_interface_version: 'sage-v1',
        dependency_tier: 'all',
        required: true,
        permission_tier: 'read_only',
        sanbao_bucket: '工作流',
        required_connectors: [],
      },
    ],
  }
  const digest = computeFrozenPlanDigest(rawPayload)!
  return {
    plan_id: rawPayload.plan_id,
    plan_code: planCode,
    account_id: accountId,
    plan_state: 'issued',
    receipt_overall_state: 'pending',
    envelope: {
      format: ACCESS_PLAN_ENVELOPE_FORMAT,
      payload: rawPayload,
      payload_sha256: digest,
      signing_key_id: 'store-key-2026-12',
      signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
      signature: 'b'.repeat(64),
    },
    verification_hint: {
      expected_account_id: accountId,
      expected_payload_sha256: digest,
      max_permission_tier: 'read_only',
    },
  }
}

describe('Wave F5 TKT-F5-02: https://sagegogo.com production base URL defaults (offline, zero public HTTP)', () => {
  it('resolves packaged notarized release defaults to https://sagegogo.com & latest-mac.json when env vars are empty', async () => {
    const resourcesDir = makeTempDir('sage-f5-release-res-')
    const sageRoot = makeTempDir('sage-f5-root-')
    // Exact stamp emitted by packaging-sage/scripts/write-build-metadata.mjs when SAGE_BUILD_CLOUD_COMMERCE_* env vars are unset
    writeFileSync(
      join(resourcesDir, 'sage-build.json'),
      JSON.stringify({
        schemaVersion: 4,
        product: {
          name: 'Sage',
          bundleId: 'com.lute.sage',
          version: '0.2.11',
          build: '1',
          architecture: 'arm64',
          distribution: 'release',
          trialBuild: false,
        },
        signing: {
          mode: 'developer-id',
          notarized: true,
        },
      }),
      'utf8',
    )

    const stamp = readArtifactBuildStamp(resourcesDir)
    expect(isProductionReleaseBuildStamp(stamp)).toBe(true)

    const emptyEnv = {
      SAGE_CLOUD_COMMERCE_BASE_URL: '',
      SAGE_CLOUD_COMMERCE_WEBSITE_URL: '   ',
      SAGE_UPDATE_FEED_URL: '',
    }

    expect(
      resolveCloudCommerceBaseUrl({
        isPackaged: true,
        env: emptyEnv,
        buildStampBaseUrl: stamp?.cloudCommerceBaseUrl,
        buildStamp: stamp,
      }),
    ).toEqual({ ok: true, baseUrl: 'https://sagegogo.com' })

    // Unnotarized / trial / missing-stamp packaged builds still fail closed
    expect(
      resolveCloudCommerceBaseUrl({
        isPackaged: true,
        env: emptyEnv,
        buildStamp: { distribution: 'internal', trialBuild: true, notarized: false },
      }),
    ).toEqual({ ok: false, code: 'cloud-not-configured' })

    // Auto-updater feed resolves to https://sagegogo.com/releases/latest-mac.json even when SAGE_UPDATE_FEED_URL=""
    process.env.SAGE_UPDATE_FEED_URL = '   '
    expect(resolveMainUpdateFeedUrl({ envFeedUrl: process.env.SAGE_UPDATE_FEED_URL, buildStamp: stamp }))
      .toBe('https://sagegogo.com/releases/latest-mac.json')
    const mainUpdater = createMainAutoUpdater({
      isPackaged: true,
      currentVersion: '0.2.11',
      resourcesPath: resourcesDir,
    })
    expect(mainUpdater.status()).toMatchObject({
      state: 'idle',
      currentVersion: '0.2.11',
      feedUrl: 'https://sagegogo.com/releases/latest-mac.json',
    })

    // End-to-end offline session service check across commerce, website login/billing open, multi-billing-account ledger, and Store
    const vault = createTokenVault({ mintSessionRef: () => 'sess-prod-1' })
    vault.signIn(vault.beginPending()!, {
      accessToken: makeScopedBearerJwt(),
      idToken: 'id-prod-1',
      displayName: 'Prod Operator',
      identityHandle: 'ident-prod-1',
      issuer: 'https://auth.sagegogo.com/oidc',
      authenticatedAt: '2026-12-21T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate(sageRoot)

    const seenUrls: string[] = []
    const openedUrls: string[] = []
    const fetchStub = vi.fn(async (url: string) => {
      seenUrls.push(url)
      if (url.endsWith('/api/desktop/account')) {
        return Response.json({ state: 'read', account: { id: 'u-1', displayName: 'Prod Operator', email: '' } })
      }
      if (url.endsWith('/api/desktop/store/accounts')) {
        return Response.json({
          accounts: [{ id: PERSONAL_ACCOUNT_ID, name: '个人账户', kind: 'personal', role: 'owner', status: 'active' }],
        })
      }
      if (url.endsWith('/api/desktop/billing')) {
        return Response.json({
          state: 'read',
          source: 'django-commerce',
          currency: 'CNY',
          account: { id: PERSONAL_ACCOUNT_ID, displayName: '个人账户' },
          credits: {
            available: '2000',
            reserved: '0',
            consumed: '0',
            expired: '0',
            frozen: '0',
            refunded: '0',
            batches: [],
            refunds_available: false,
          },
          capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
          subscriptions: [],
        })
      }
      if (url.endsWith('/api/desktop/store/workflows')) {
        return Response.json({
          authenticated: true,
          account_id: PERSONAL_ACCOUNT_ID,
          product_updates: true,
          items: [
            {
              slug: 'user-sentiment-analysis',
              status: 'listed',
              name_zh: '用户情绪分析',
              name_en: 'User Sentiment Analysis',
              runnable: true,
              unit_price: 200,
              signup: null,
            },
          ],
        })
      }
      if (url.endsWith('/api/desktop/store/quotes')) {
        return Response.json({
          quote: {
            quote_id: 'QT202612',
            workflow: 'user-sentiment-analysis',
            unit_price: 200,
            max_credits: 200,
            beta: false,
            summary: '标准情绪分析报价',
            blocked: false,
          },
        })
      }
      if (url.endsWith('/api/desktop/store/files')) {
        return Response.json({
          file: {
            id: 'file-prod-01',
            filename: 'hero.png',
            size: MINIMAL_1X1_PNG.byteLength,
            content_type: 'image/png',
            expires_at: '2026-12-22T00:00:00Z',
          },
        })
      }
      if (url.endsWith(`/api/desktop/store/access-plans/${PLAN_CODE}`)) {
        return Response.json(makeAccessPlanWire(PERSONAL_ACCOUNT_ID, PLAN_CODE))
      }
      if (url.endsWith(`/api/desktop/store/access-plans/${PLAN_CODE}/artifacts/user-sentiment-analysis`)) {
        return Response.json({
          plan_code: PLAN_CODE,
          artifact_delivery: null,
          bundle: { slug: 'user-sentiment-analysis', asset_kind: 'workflow', steps: [{ instruction: '分析评论情绪' }] },
        })
      }
      return Response.json({ state: 'refused', code: 'NOT_FOUND' }, { status: 404 })
    })

    const sessionService = createCloudCommerceSessionService({
      isPackaged: true,
      env: emptyEnv,
      resourcesPath: resourcesDir,
      sageRoot,
      vault,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      rootEligibility,
      openExternal: async (url) => { openedUrls.push(url) },
      fetchImpl: fetchStub,
    })

    expect((await (await sessionService.read({ resource: 'account' })).json()).state).toBe('read')
    expect((await (await sessionService.read({ resource: 'billing-accounts' })).json()).state).toBe('read')
    expect((await (await sessionService.read({ resource: 'billing' })).json()).state).toBe('read')
    expect((await (await sessionService.read({ resource: 'store-workflows' })).json()).state).toBe('read')
    expect(
      (await (await sessionService.action({
        action: 'store-quote',
        workflow: 'user-sentiment-analysis',
        productRef: 'SYN0000101',
        days: 30,
      })).json()).state,
    ).toBe('read')
    expect((await (await sessionService.action({ action: 'open-website' })).json())).toEqual({ state: 'opened' })
    expect((await (await sessionService.action({ action: 'open-website', section: 'billing-credits' })).json())).toEqual({ state: 'opened' })

    // Direct DesktopStoreClient default baseUrl (omitted) also targets https://sagegogo.com for upload & AccessPlan
    const defaultStoreClient = createDesktopStoreClient({
      accessToken: () => makeScopedBearerJwt(),
      billingAccountId: () => PERSONAL_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: fetchStub,
    })
    expect((await defaultStoreClient.uploadFile({ filename: 'hero.png', bytes: MINIMAL_1X1_PNG })).state).toBe('read')
    expect((await defaultStoreClient.getAccessPlan(PLAN_CODE)).state).toBe('read')

    // Direct AccessPlan artifact puller (main-access-plan-wiring.ts) resolves notarized release stamp to https://sagegogo.com with empty env
    const directArtifactPuller = createDirectAccessPlanArtifactPuller({
      isPackaged: true,
      env: emptyEnv,
      resourcesPath: resourcesDir,
      accessToken: () => makeScopedBearerJwt(),
      billingAccountId: () => PERSONAL_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: fetchStub,
    })
    expect((await directArtifactPuller(PLAN_CODE, 'user-sentiment-analysis')).state).toBe('read')

    // Unnotarized / missing-stamp direct artifact puller still fails closed without network call
    const unnotarizedDir = makeTempDir('sage-f5-internal-res-')
    writeFileSync(
      join(unnotarizedDir, 'sage-build.json'),
      JSON.stringify({
        schemaVersion: 4,
        product: { distribution: 'internal', trialBuild: true },
        signing: { mode: 'adhoc', notarized: false },
      }),
      'utf8',
    )
    const internalPuller = createDirectAccessPlanArtifactPuller({
      isPackaged: true,
      env: emptyEnv,
      resourcesPath: unnotarizedDir,
      accessToken: () => makeScopedBearerJwt(),
      billingAccountId: () => PERSONAL_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: fetchStub,
    })
    expect(await internalPuller(PLAN_CODE, 'user-sentiment-analysis')).toEqual({
      state: 'refused',
      code: 'cloud-not-configured',
    })

    expect(seenUrls).toEqual([
      'https://sagegogo.com/api/desktop/account',
      'https://sagegogo.com/api/desktop/store/accounts',
      'https://sagegogo.com/api/desktop/billing',
      'https://sagegogo.com/api/desktop/store/workflows',
      'https://sagegogo.com/api/desktop/store/quotes',
      'https://sagegogo.com/api/desktop/store/files',
      `https://sagegogo.com/api/desktop/store/access-plans/${PLAN_CODE}`,
      `https://sagegogo.com/api/desktop/store/access-plans/${PLAN_CODE}/artifacts/user-sentiment-analysis`,
    ])
    expect(openedUrls).toEqual([
      'https://sagegogo.com',
      'https://sagegogo.com/pages/billing.html#credits',
    ])
  })

  it('normalizes https://store.sagegogo.com API origins to https://sagegogo.com while preserving external docs and /mcp/v1 URLs', async () => {
    expect(PRODUCTION_CLOUD_COMMERCE_BASE_URL).toBe('https://sagegogo.com')
    expect(PRODUCTION_UPDATE_FEED_URL).toBe('https://sagegogo.com/releases/latest-mac.json')
    expect(EXTERNAL_STORE_INSTALL_DOCS_URL).toBe('https://store.sagegogo.com/install/market.md')
    expect(EXTERNAL_STORE_MCP_V1_URL).toBe('https://store.sagegogo.com/mcp/v1')
    expect(SAGE_ENV_REGISTRY.SAGE_CLOUD_COMMERCE_BASE_URL.defaultValue).toBe('https://sagegogo.com')
    expect(SAGE_ENV_REGISTRY.SAGE_CLOUD_COMMERCE_WEBSITE_URL.defaultValue).toBe('https://sagegogo.com')
    expect(SAGE_ENV_REGISTRY.SAGE_UPDATE_FEED_URL.defaultValue).toBe('https://sagegogo.com/releases/latest-mac.json')
    expect(SAGE_ENV_REGISTRY.SAGE_STORE_MCP_URL.defaultValue).toBe('https://store.sagegogo.com/mcp/v1')

    for (const storeVariant of [
      'https://store.sagegogo.com',
      'https://store.sagegogo.com/',
      'HTTPS://STORE.SAGEGOGO.COM:443/',
    ]) {
      expect(normalizeCloudCommerceOrigin(storeVariant)).toBe('https://sagegogo.com')
      expect(
        resolveCloudCommerceBaseUrl({
          isPackaged: false,
          env: { SAGE_CLOUD_COMMERCE_BASE_URL: storeVariant.replace(/\/+$/u, '') },
        }),
      ).toEqual({ ok: true, baseUrl: 'https://sagegogo.com' })
    }

    // External AI tool docs & Store MCP endpoint strings must NOT be rewritten to bare sagegogo.com
    expect(normalizeCloudCommerceOrigin(EXTERNAL_STORE_INSTALL_DOCS_URL)).toBe('https://store.sagegogo.com/install/market.md')
    expect(normalizeCloudCommerceOrigin(EXTERNAL_STORE_MCP_V1_URL)).toBe('https://store.sagegogo.com/mcp/v1')

    const seen: string[] = []
    const commerce = createCloudCommerceClient({
      baseUrl: 'https://store.sagegogo.com',
      accessToken: () => 'tok-norm',
      rootGeneration: () => 1,
      fetchImpl: async (url) => {
        seen.push(url)
        return Response.json({ state: 'read', account: { id: '1', displayName: 'Op', email: '' } })
      },
    })
    const store = createDesktopStoreClient({
      baseUrl: 'https://store.sagegogo.com/',
      accessToken: () => makeScopedBearerJwt(),
      billingAccountId: () => PERSONAL_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: async (url) => {
        seen.push(url)
        return Response.json({ authenticated: true, account_id: PERSONAL_ACCOUNT_ID, product_updates: true, items: [] })
      },
    })
    await commerce.account()
    await store.workflows()
    expect(seen).toEqual([
      'https://sagegogo.com/api/desktop/account',
      'https://sagegogo.com/api/desktop/store/workflows',
    ])
  })

  it('validates purchase-2026-12 12-tier billing catalog (0 one-fen test prices) and Squirrel latest-mac.json manifest', () => {
    const prodCatalogFixture = {
      version: '2026-12-19.1',
      terms_version: 'purchase-2026-12',
      currency: 'CNY',
      plans: [
        { code: 'trial', monthly_amount_minor: 0, annual_amount_minor: null },
        { code: 'pro', monthly_amount_minor: 19900, annual_amount_minor: 199000 },
        { code: 'pro_plus', monthly_amount_minor: 49900, annual_amount_minor: 499000 },
        { code: 'ultra', monthly_amount_minor: 199000, annual_amount_minor: 1990000 },
        { code: 'teams', monthly_amount_minor: 69900, annual_amount_minor: 699000 },
        { code: 'enterprise', monthly_amount_minor: null, annual_amount_minor: null },
      ],
      credit_packs: [
        { code: 'credits_pack_1k', unit_amount_minor: 11900 },
        { code: 'credits_pack_5k', unit_amount_minor: 54900 },
        { code: 'credits_pack_10k_biz', unit_amount_minor: 99000 },
        { code: 'credits_pack_50k_biz', unit_amount_minor: 469000 },
      ],
    }

    const parsedCatalog = parsePublicBillingCatalog(prodCatalogFixture)
    expect(parsedCatalog).not.toBeNull()
    expect(parsedCatalog).toMatchObject({
      version: '2026-12-19.1',
      termsVersion: 'purchase-2026-12',
      currency: 'CNY',
      planCount: 6,
      creditPackCount: 4,
      pricedTierCount: 12,
      oneFenTierCount: 0,
    })

    const contaminatedOneFen = parsePublicBillingCatalog({
      ...prodCatalogFixture,
      credit_packs: [...prodCatalogFixture.credit_packs, { code: 'smoke_1fen', unit_amount_minor: 1 }],
    })
    expect(contaminatedOneFen?.oneFenTierCount).toBe(1)

    const parsedSquirrel = parseSquirrelManifest({
      currentRelease: '0.2.11',
      url: 'https://sagegogo.com/releases/Sage-0.2.11-mac.zip',
      name: 'Sage 0.2.11',
      version: '0.2.11',
      notes: '',
      pub_date: '2026-12-19T09:06:38.295Z',
      sha256: 'c038f7e1578cc1844d6f962d225f89f5c0edc1e72fa4c0040c8be42865517f4d',
    })
    expect(parsedSquirrel).toEqual({
      url: 'https://sagegogo.com/releases/Sage-0.2.11-mac.zip',
      name: 'Sage 0.2.11',
      version: '0.2.11',
      notes: '',
      pub_date: '2026-12-19T09:06:38.295Z',
      sha256: 'c038f7e1578cc1844d6f962d225f89f5c0edc1e72fa4c0040c8be42865517f4d',
    })
  })
})
