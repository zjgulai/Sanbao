import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { canonicalJson } from '../src/base/canonical-json.js'
import { SAGE_ENV_REGISTRY } from '../src/base/env-registry.js'
import {
  ACCESS_PLAN_CODE_RE,
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
} from '../src/domain/access-plan-contracts.js'
import { DEFAULT_OIDC_SCOPES, resolveOidcConfig } from '../src/main/authority/oidc-config.js'
import { createAccessPlanCoordinator } from '../src/main/commerce/access-plan-coordinator.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import {
  computeFrozenPlanDigest,
  createSafeStorageBearerTokenReader,
} from '../src/main/commerce/desktop-store-access-plan.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { readExpertDirectory } from '../src/main/extensions/expert-directory-store.js'
import { skillBodyExists } from '../src/main/extensions/skill-install.js'
import { readKnowledgeBases } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import {
  STORE_DEEPLINK_AUDIT_MATTER_ID,
  createStoreDeepLinkIntake,
  parseStoreAccessPlanDeepLink,
} from '../src/main/shell/store-deeplink-intake.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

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

function makeSkillPlanWire() {
  const scopeObj = {
    schema_version: '1.0',
    brand: ['acme'],
    market: ['US'],
    channel: ['shopify'],
    product: ['sku-core-001'],
    period: { mode: 'unbounded' },
    campaign: '*',
  }
  const item: AccessPlanItemWire = {
    slug: 'voc-clean-skill',
    asset_kind: 'skill',
    pinned_version: '1.2.0',
    capability_standard_version: '1.0.0',
    engine_interface_version: 'mcp-v1',
    dependency_tier: 'all',
    required: true,
    permission_tier: 'read_only',
    sanbao_bucket: '扩展',
    required_connectors: [],
  }
  const payload = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: PLAN_ID,
    plan_code: PLAN_CODE,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_01',
    issued_at: '2026-12-18T00:00:00.000Z',
    expires_at: '2027-01-01T00:00:00.000Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: scopeObj,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(scopeObj), 'utf8')),
    sanbao_resource_mapping: { 工作流: [], 专家: [], 知识中心: [], 扩展: ['voc-clean-skill'], 自动化: [] },
    items: [item],
  }
  const payloadSha256 = sha256Hex(Buffer.from(canonicalJson(payload), 'utf8'))
  return {
    plan_id: PLAN_ID,
    plan_code: PLAN_CODE,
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

function withIsolatedRoot(fn: (paths: ReturnType<typeof resolveSagePaths>) => Promise<void> | void) {
  return async () => {
    const baseTmp = mkdtempSync(join(tmpdir(), 'sage-ap-t01-'))
    const paths = resolveSagePaths({ home: join(baseTmp, 'home'), platform: 'darwin', root: join(baseTmp, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    try {
      await fn(paths)
    } finally {
      rmSync(baseTmp, { recursive: true, force: true })
    }
  }
}

describe('AP-T01: sage:// Deep Link Firewall, OIDC desktop.store Alignment & frozenPlanDigest TOCTOU Guard', () => {
  it(
    '① intercepts illegal sage:// URLs & credential smuggling fail-closed, guards dev protocol registration, and never silently auto-mounts',
    withIsolatedRoot(async (paths) => {
      expect(ACCESS_PLAN_CODE_RE.source).toBe('^AP-\\d{8}-[A-Z0-9]{4,8}$')
      const jwt = makeFakeLogtoJwt('openid desktop.store')

      const illegalUrls = [
        '',
        'https://store/access-plan?code=AP-20261218-8F3K',
        'dsh-app://store/access-plan?code=AP-20261218-8F3K',
        `sage://admin:${FAKE_API_KEY}@store/access-plan?code=AP-20261218-8F3K`,
        'sage://store:8443/access-plan?code=AP-20261218-8F3K',
        `sage://store/access-plan?code=AP-20261218-8F3K&token=${jwt}`,
        `sage://store/access-plan?code=AP-20261218-8F3K&api_key=${FAKE_API_KEY}`,
        'sage://store/access-plan?code=AP-20261218-8F3K&code=AP-20261218-9999',
        'sage://store/access-plan?code=AP-20261218-8F3K#fragment',
        'sage://store/../access-plan?code=AP-20261218-8F3K',
        'sage://store/access-plan/%2e%2e?code=AP-20261218-8F3K',
        'sage://unknown-host/access-plan?code=AP-20261218-8F3K',
        'sage://store/other-route?code=AP-20261218-8F3K',
        'sage://store/access-plan?code=AP-20261218-abc',
        'sage://store/access-plan?code=AP-20261218-TOO99LONG99',
        'sage://store/access-plan?code=../../etc/passwd',
      ]

      for (const bad of illegalUrls) {
        const res = parseStoreAccessPlanDeepLink(bad)
        expect(res.ok, `URL should be rejected: ${bad}`).toBe(false)
        if (!res.ok) {
          expect(res.code).toBe('deeplink-parameter-rejected')
          expect(JSON.stringify(res)).not.toContain(jwt)
          expect(JSON.stringify(res)).not.toContain(FAKE_API_KEY)
        }
      }

      const registerSpy = vi.fn(() => true)
      const focusSpy = vi.fn()
      let clockMs = 1_760_000_000_000
      const ledger = openLedgerSqliteStore({ sageRoot: paths.root })
      try {
        const devIntake = createStoreDeepLinkIntake({
          isPackaged: false,
          registerDefaultProtocolClient: registerSpy,
          focusPrimaryWindow: focusSpy,
          ledgerStore: ledger,
          nowMs: () => clockMs,
        })
        expect(devIntake.registerOsProtocolClient()).toEqual({
          registered: false,
          reason: 'dev-unpackaged-guarded',
        })
        expect(registerSpy).not.toHaveBeenCalled()

        const prodIntake = createStoreDeepLinkIntake({
          isPackaged: true,
          registerDefaultProtocolClient: registerSpy,
        })
        expect(prodIntake.registerOsProtocolClient()).toEqual({
          registered: true,
          reason: 'packaged-registered',
        })
        expect(registerSpy).toHaveBeenCalledWith('sage')

        const rejectedOutcome = devIntake.acceptUrl(
          `sage://store/access-plan?code=AP-20261218-8F3K&token=${jwt}`,
          'open-url',
        )
        expect(rejectedOutcome.accepted).toBe(false)
        expect(devIntake.peekPendingTrigger()).toBeNull()
        expect(focusSpy).not.toHaveBeenCalled()

        const accepted1 = devIntake.acceptUrl(`sage://store/access-plan?code=${PLAN_CODE}`, 'open-url')
        expect(accepted1).toMatchObject({
          accepted: true,
          deduplicated: false,
          trigger: { planCode: PLAN_CODE, source: 'open-url' },
        })
        expect(focusSpy).toHaveBeenCalledTimes(1)

        clockMs += 400
        const acceptedDup = devIntake.acceptArgv(
          ['/Applications/Sage.app/Contents/MacOS/Sage', `sage://store/access-plan?code=${PLAN_CODE}`],
          'second-instance',
        )
        expect(acceptedDup[0]).toMatchObject({ accepted: true, deduplicated: true })
        expect(devIntake.listPendingTriggers()).toHaveLength(1)

        expect(readKnowledgeBases(paths.root)).toEqual({ state: 'read', bases: [] })
        expect(readExpertDirectory(paths.root)).toEqual({ state: 'read', experts: [], teams: [] })

        const audits = ledger.listAuditEvents(STORE_DEEPLINK_AUDIT_MATTER_ID)
        expect(audits).toHaveLength(1)
        expect(audits[0]?.toolOrAction).toBe('store.deeplink.rejected')
        const rawSqliteText = readFileSync(ledger.dbPath, 'latin1')
        expect(rawSqliteText).not.toContain(jwt)
        expect(rawSqliteText).not.toContain(FAKE_API_KEY)
      } finally {
        ledger.close()
      }
    }),
  )

  it(
    '② aligns OIDC desktop.store scope, sends unsealed Bearer + X-Billing-Account, and blocks TOCTOU frozenPlanDigest tampering with PLAN_SNAPSHOT_MISMATCH',
    withIsolatedRoot(async (paths) => {
      expect(DEFAULT_OIDC_SCOPES.split(/\s+/u)).toEqual(
        expect.arrayContaining(['openid', 'desktop.commerce.read', 'desktop.store']),
      )
      expect(SAGE_ENV_REGISTRY.SAGE_OIDC_SCOPES.defaultValue).toBe(DEFAULT_OIDC_SCOPES)
      const oidcResolved = resolveOidcConfig({
        SAGE_OIDC_ISSUER: 'https://auth.sagegogo.com/oidc',
        SAGE_OIDC_CLIENT_ID: 'sanbao-desktop',
        SAGE_OIDC_REDIRECT_URI: 'http://127.0.0.1:43120/callback',
        SAGE_OIDC_RESOURCE: 'https://store.sagegogo.com',
      })
      expect(oidcResolved.ok).toBe(true)
      if (oidcResolved.ok) {
        expect(oidcResolved.config.scopes.split(/\s+/u)).toContain('desktop.store')
      }

      const validJwt = makeFakeLogtoJwt('openid profile desktop.commerce.read desktop.store')
      const missingScopeJwt = makeFakeLogtoJwt('openid profile desktop.commerce.read')
      const sealedBuf = Buffer.from(`sealed:${validJwt}`, 'utf8')
      const unsealToken = createSafeStorageBearerTokenReader({
        sealedAccessToken: () => sealedBuf,
        cipher: {
          isEncryptionAvailable: () => true,
          decryptString: (buf) => buf.toString('utf8').replace(/^sealed:/u, ''),
        },
      })
      expect(unsealToken()).toBe(validJwt)

      const noScopeFetch = vi.fn(async () => Response.json({}))
      const noScopeClient = createDesktopStoreClient({
        baseUrl: 'https://store.sagegogo.com',
        accessToken: () => missingScopeJwt,
        billingAccountId: () => ACCOUNT_ID,
        rootGeneration: () => 1,
        fetchImpl: noScopeFetch,
      })
      expect(await noScopeClient.getAccessPlan(PLAN_CODE)).toEqual({
        state: 'refused',
        code: 'desktop-token-scope-denied',
      })
      expect(noScopeFetch).not.toHaveBeenCalled()

      const insecureClient = createDesktopStoreClient({
        baseUrl: 'http://store.sagegogo.com',
        accessToken: unsealToken,
        billingAccountId: () => ACCOUNT_ID,
        rootGeneration: () => 1,
        fetchImpl: noScopeFetch,
      })
      expect(await insecureClient.getAccessPlan(PLAN_CODE)).toEqual({
        state: 'refused',
        code: 'store-origin-untrusted',
      })

      const wireBody = makeSkillPlanWire()
      const capturedRequests: { url: string; headers: Record<string, string> }[] = []
      const storeClient = createDesktopStoreClient({
        baseUrl: 'https://store.sagegogo.com',
        accessToken: unsealToken,
        billingAccountId: () => ACCOUNT_ID,
        rootGeneration: () => 1,
        nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        fetchImpl: async (url, init) => {
          capturedRequests.push({ url, headers: init.headers as Record<string, string> })
          return Response.json(wireBody)
        },
      })

      const pulled = await storeClient.getAccessPlan(PLAN_CODE)
      expect(pulled.state).toBe('read')
      if (pulled.state !== 'read') return
      expect(capturedRequests).toHaveLength(1)
      expect(capturedRequests[0]?.url).toBe(`https://sagegogo.com/api/desktop/store/access-plans/${PLAN_CODE}`)
      expect(capturedRequests[0]?.headers.authorization).toBe(`Bearer ${validJwt}`)
      expect(capturedRequests[0]?.headers['x-billing-account']).toBe(ACCOUNT_ID)
      expect(pulled.data.frozenPlanDigest).toBe(wireBody.envelope.payload_sha256)
      expect(computeFrozenPlanDigest(pulled.data.envelope.rawPayload)).toBe(pulled.data.frozenPlanDigest)

      const ledger = openLedgerSqliteStore({ sageRoot: paths.root })
      try {
        const receiptReportSpy = vi.fn()
        const receiptQueue = createAccessPlanReceiptQueue({
          sageRoot: paths.root,
          reportReceipt: receiptReportSpy,
          ledgerStore: ledger,
          knownSecrets: () => [validJwt],
        })
        const playbookStore = createPlaybookStore({
          filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
          runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
          now: () => '2026-12-18T05:00:00.000Z',
        })
        const automationStore = createAutomationStore({
          definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
          runsFile: join(paths.root, DATA_FILES.automationRuns),
          now: () => '2026-12-18T05:00:00.000Z',
          nextId: () => '0001',
          randomKey: () => Buffer.alloc(32, 0x42),
        })
        const coordinator = createAccessPlanCoordinator({
          paths,
          hostInstanceId: 'host-mac-01',
          hostVersion: '0.2.11',
          playbookStore,
          automationStore,
          receiptQueue,
          ledgerStore: ledger,
          connectorRegistry: createConnectorRegistry({
            sageRoot: paths.root,
            vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: null }),
          }),
          knownSecrets: () => [validJwt],
          nowMs: () => Date.parse('2026-12-18T05:00:00.000Z'),
        })

        const wrongDigestOutcome = await coordinator.confirmAndMount({
          planCode: PLAN_CODE,
          expectedFrozenPlanDigest: 'f'.repeat(64),
          pulledPlan: pulled.data,
        })
        expect(wrongDigestOutcome).toMatchObject({ ok: false, code: 'PLAN_SNAPSHOT_MISMATCH' })

        const mutatedPlan = {
          ...pulled.data,
          envelope: {
            ...pulled.data.envelope,
            rawPayload: {
              ...pulled.data.envelope.rawPayload,
              max_permission_tier: 'elevated_tampered',
            },
          },
        }
        const mutatedOutcome = await coordinator.confirmAndMount({
          planCode: PLAN_CODE,
          expectedFrozenPlanDigest: pulled.data.frozenPlanDigest,
          pulledPlan: mutatedPlan,
        })
        expect(mutatedOutcome).toMatchObject({ ok: false, code: 'PLAN_SNAPSHOT_MISMATCH' })

        expect(skillBodyExists(paths.harnessHome, 'voc-clean-skill')).toBe(false)
        expect(receiptReportSpy).not.toHaveBeenCalled()
        const mismatchAudits = ledger.listAuditEvents(`store-access-plan:${PLAN_CODE}`)
        expect(mismatchAudits.some((e) => e.toolOrAction === 'store.access_plan.snapshot_mismatch')).toBe(true)
      } finally {
        ledger.close()
      }
    }),
  )

  it('⓪ drains pending deep-link triggers FIFO via head peek, shift consume, and ordered cold-start replay', () => {
    let clockMs = 1_760_000_000_000
    const notified: string[] = []
    const focusSpy = vi.fn()
    const intake = createStoreDeepLinkIntake({
      isPackaged: false,
      nowMs: () => clockMs,
    })
    const codes = [
      'AP-20261218-AAAA',
      'AP-20261218-BBBB',
      'AP-20261218-CCCC',
      'AP-20261218-DDDD',
      'AP-20261218-EEEE',
    ]
    for (const code of codes) {
      const outcome = intake.acceptUrl(`sage://store/access-plan?code=${code}`, 'open-url')
      expect(outcome.accepted).toBe(true)
      clockMs += 1_000
    }

    // Capacity 4 evicts oldest; peek/list preserve FIFO head-first order.
    expect(intake.peekPendingTrigger()?.planCode).toBe(codes[1])
    expect(intake.listPendingTriggers().map((trigger) => trigger.planCode)).toEqual(codes.slice(1))

    intake.bindRuntime({
      focusPrimaryWindow: focusSpy,
      onAcceptedTrigger: (trigger) => {
        notified.push(trigger.planCode)
      },
    })
    expect(notified).toEqual(codes.slice(1))
    expect(focusSpy).toHaveBeenCalledTimes(1)
    expect(intake.listPendingTriggers()).toEqual([])
    expect(intake.peekPendingTrigger()).toBeNull()
    expect(intake.consumePendingTrigger()).toBeNull()

    const warmIntake = createStoreDeepLinkIntake({
      isPackaged: false,
      nowMs: () => clockMs,
    })
    for (const code of codes.slice(0, 3)) {
      expect(warmIntake.acceptUrl(`sage://store/access-plan?code=${code}`, 'open-url').accepted).toBe(true)
      clockMs += 1_000
    }
    expect(warmIntake.peekPendingTrigger()?.planCode).toBe(codes[0])
    expect(warmIntake.consumePendingTrigger()?.planCode).toBe(codes[0])
    expect(warmIntake.peekPendingTrigger()?.planCode).toBe(codes[1])
    expect(warmIntake.consumePendingTrigger()?.planCode).toBe(codes[1])
    expect(warmIntake.consumePendingTrigger()?.planCode).toBe(codes[2])
    expect(warmIntake.consumePendingTrigger()).toBeNull()
  })
})
