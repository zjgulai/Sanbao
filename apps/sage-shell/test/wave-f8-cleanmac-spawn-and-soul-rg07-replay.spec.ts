import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import {
  CURRENT_SAGE_CONTRACT_EPOCH,
  createCloudCommerceClient,
  type CloudCommerceClientDeps,
} from '../src/main/commerce/cloud-commerce-client.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createDesktopGovernanceClient } from '../src/main/commerce/desktop-governance-client.js'
import {
  protocolNegotiationHeaders,
  resolveSageDesktopVersion,
} from '../src/main/commerce/desktop-protocol.js'
import {
  createDesktopStoreClient,
  type DesktopStoreClient,
  type DesktopStoreMatterBinding,
} from '../src/main/commerce/desktop-store-client.js'
import { createDirectAccessPlanArtifactPuller } from '../src/main/commerce/main-access-plan-wiring.js'
import {
  createStoreFilesAndDeliverablesRuntime,
  parseLocalReviewSampleBytes,
  validateStoreUploadFile,
  VOC_DATASET_MAX_BYTES,
} from '../src/main/commerce/store-files-and-deliverables.js'
import {
  D04_05_SELLER_SANITIZATION_RULES,
  sanitizeSellerText,
  scanSellerText,
} from '../src/domain/seller-sanitization-pipeline.js'
import {
  evaluateRgReplayGate,
  RG_GATE_IDS,
} from '../src/domain/matter-replay-gate.js'
import {
  replayRgBundleFromSqlite,
  tamperRgEventPayload,
  writeRgBundleToSqlite,
} from './support/soul-rg-sqlite-replay.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(root, '../Sage-Native-soul/docs/contracts')
const SOUL_SCHEMA = join(CONTRACTS_DIR, 'sage-matter-event-replay-v1.schema.json')
const SOUL_FIXTURES = join(CONTRACTS_DIR, 'fixtures/matter-event-replay/contract.fixtures.json')
const SOUL_D0405 = join(CONTRACTS_DIR, 'sage-d04-05-seller-sanitization-v1.json')
const soulAvailable = existsSync(SOUL_SCHEMA) && existsSync(SOUL_FIXTURES)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !soulAvailable) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing matter-event-replay contracts at ${CONTRACTS_DIR}`)
}

const dirs: string[] = []
function temporaryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-wave-f8-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

const PRODUCT_VERSION = (JSON.parse(readFileSync(join(root, 'packaging-sage/product.json'), 'utf8')) as {
  readonly version: string
}).version
const FIXTURE_TOKEN = 'fixture-access-token'
const FIXTURE_ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'
const FIXTURE_CONNECTION_ID = '22222222-2222-4222-8222-222222222222'
const FIXTURE_RUN_ID = 'R123456789'
const FIXTURE_CLIENT_REQUEST_ID = '33333333-3333-4333-8333-333333333333'
const FIXTURE_TRANSFER_ID = '44444444-4444-4444-8444-444444444444'
const FIXTURE_FILE_ID = '55555555-5555-4555-8555-555555555555'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function headerValue(headers: HeadersInit | undefined, name: string): string | null {
  if (headers === undefined) return null
  const headersObj = headers instanceof Headers ? headers : new Headers(headers)
  return headersObj.get(name)
}

function cloudDeps(fetchImpl: CloudCommerceClientDeps['fetchImpl']): CloudCommerceClientDeps {
  return {
    baseUrl: 'https://commerce.example.test',
    isPackaged: false,
    accessToken: () => FIXTURE_TOKEN,
    billingAccountId: () => FIXTURE_ACCOUNT_ID,
    rootGeneration: () => 1,
    fetchImpl,
  }
}

describe('Wave S2-Desktop protocol negotiation, revocation, voc_dataset & matter binding', () => {
  it('resolves desktop version from the single >= 0.2.11 source and Epoch 1.4', () => {
    expect(PRODUCT_VERSION).toMatch(/^\d+\.\d+\.\d+$/u)
    expect(resolveSageDesktopVersion()).toBe(PRODUCT_VERSION)
    expect(resolveSageDesktopVersion('0.2.10')).toBe(PRODUCT_VERSION)
    expect(resolveSageDesktopVersion('0.2.12')).toBe('0.2.12')
    expect(CURRENT_SAGE_CONTRACT_EPOCH).toBe('1.4')
    expect(protocolNegotiationHeaders()).toEqual({
      'X-Sage-Desktop-Version': PRODUCT_VERSION,
      'X-Sage-Contract-Epoch': '1.4',
    })
  })

  it('injects X-Sage-Desktop-Version and X-Sage-Contract-Epoch across all desktop clients', async () => {
    const seen: Array<{ readonly url: string; readonly headers: Record<string, string> }> = []
    const assertNegotiation = (headers: Record<string, string>, label: string): void => {
      expect(Number(headers['X-Sage-Desktop-Version']?.split('.')[0] ?? 0), label).toBeGreaterThanOrEqual(0)
      expect(headers['X-Sage-Desktop-Version'], label).toBe(PRODUCT_VERSION)
      expect(headers['X-Sage-Contract-Epoch'], label).toBe('1.4')
    }

    // 1) cloud commerce client
    const cloudClient = createCloudCommerceClient(cloudDeps(async (url, init) => {
      const headers = init.headers as Record<string, string>
      seen.push({ url, headers })
      return jsonResponse({ state: 'read', account: { id: 'acct-1', displayName: 'Demo', email: 'demo@example.test' } })
    }))
    const accountResult = await cloudClient.account()
    expect(accountResult.state).toBe('read')
    expect(seen.at(-1)?.url).toBe('https://commerce.example.test/api/desktop/account')
    assertNegotiation(seen.at(-1)!.headers, 'cloud-commerce-client')

    // 2) desktop store client
    const storeClient = createDesktopStoreClient({
      baseUrl: 'https://commerce.example.test',
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        seen.push({ url, headers: init.headers as Record<string, string> })
        return jsonResponse({ accounts: [{ id: FIXTURE_ACCOUNT_ID, name: 'Personal', kind: 'personal', role: 'owner' }] })
      },
    })
    const accountsResult = await storeClient.accounts()
    expect(accountsResult.state).toBe('read')
    expect(seen.at(-1)?.url).toBe('https://commerce.example.test/api/desktop/store/accounts')
    assertNegotiation(seen.at(-1)!.headers, 'desktop-store-client')

    // 3) desktop governance client
    const governanceClient = createDesktopGovernanceClient({
      baseUrl: 'https://commerce.example.test',
      accessToken: () => FIXTURE_TOKEN,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        seen.push({ url, headers: init.headers as Record<string, string> })
        if (url.endsWith('/api/desktop/store/accounts')) {
          return jsonResponse({ accounts: [{ id: FIXTURE_ACCOUNT_ID, kind: 'personal', role: 'owner' }] })
        }
        return jsonResponse({
          state: 'read',
          connectionId: FIXTURE_CONNECTION_ID,
          connectorType: 'notion',
          displayName: 'Demo KB',
          authState: 'connected',
          boundKnowledgeBaseIds: [],
          affectedExpertIds: [],
          affectedWorkflowSlugs: [],
          remoteRevocation: 'configured',
        })
      },
    })
    const impact = await governanceClient.impact(FIXTURE_CONNECTION_ID)
    expect(impact.state).toBe('read')
    assertNegotiation(seen.at(-1)!.headers, 'desktop-governance-client')

    // 4) direct access-plan artifact puller
    const puller = createDirectAccessPlanArtifactPuller({
      baseUrl: 'https://commerce.example.test',
      isPackaged: false,
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      fetchImpl: async (url, init) => {
        seen.push({ url, headers: init.headers as Record<string, string> })
        return jsonResponse({ state: 'refused', code: 'HOST_VERSION_UNSUPPORTED' }, 426)
      },
    })
    const pulled = await puller('AP-20261222-ABCD', 'artifact-1')
    expect(pulled).toEqual({ state: 'refused', code: 'HOST_VERSION_UNSUPPORTED' })
    assertNegotiation(seen.at(-1)!.headers, 'direct-access-plan-puller')
  })

  it('revokes Bearer tokens via POST /api/desktop/token/revoke and handles offline logout safely', async () => {
    const calls: Array<{ readonly url: string; readonly init: RequestInit }> = []
    const client = createCloudCommerceClient(cloudDeps(async (url, init) => {
      calls.push({ url, init })
      return jsonResponse({ state: 'revoked', revoked: true, jti: true })
    }))
    const outcome = await client.revokeToken()
    expect(outcome).toEqual({ state: 'read', data: { revoked: true, jti: true } })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://commerce.example.test/api/desktop/token/revoke')
    expect(calls[0]!.init.method).toBe('POST')
    expect(String(calls[0]!.init.body)).toBe(JSON.stringify({ reason: 'desktop_self_logout' }))
    expect(headerValue(calls[0]!.init.headers, 'x-sage-desktop-version')).toBe(PRODUCT_VERSION)
    expect(headerValue(calls[0]!.init.headers, 'x-sage-contract-epoch')).toBe('1.4')

    // Offline session-service revocation resolves without blocking local sign-out.
    const vault = createTokenVault({ mintSessionRef: () => 'session-revoke-offline' })
    vault.signIn(vault.beginPending()!, {
      accessToken: FIXTURE_TOKEN,
      idToken: 'fixture-id',
      displayName: null,
      identityHandle: 'fixture-identity',
      issuer: 'fixture-issuer',
      authenticatedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('fixture-root')
    const service = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://commerce.example.test' },
      vault,
      rootEligibility,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      openExternal: async () => undefined,
      fetchImpl: async () => { throw new Error('offline') },
    })
    await expect(service.revokeToken(FIXTURE_TOKEN)).resolves.toBeUndefined()
    expect(vault.identitySession()).not.toBeNull()
  })

  it('invalidates cloud sessions on 401 desktop-token-revoked and projects 426 upgrade_required honestly', async () => {
    const makeService = (
      response: () => Response,
      options: { readonly onInvalidated?: (reason: 'identity-lost' | 'sign-out') => void; readonly sessionRef: string },
    ) => {
      const vault = createTokenVault({ mintSessionRef: () => options.sessionRef })
      vault.signIn(vault.beginPending()!, {
        accessToken: FIXTURE_TOKEN,
        idToken: 'fixture-id',
        displayName: null,
        identityHandle: 'fixture-identity',
        issuer: 'fixture-issuer',
        authenticatedAt: '2026-01-01T00:00:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
      })
      const rootEligibility = createRootEligibility()
      rootEligibility.activate('fixture-root')
      const billingAccountStore = {
        readProjection: (opts?: { readonly syncState?: string; readonly syncErrorKind?: string }) => ({
          accounts: [],
          activeBillingAccountId: null,
          initialAccountConfirmed: false,
          accountState: 'needs_initial_selection' as const,
          needsInitialSelection: true,
          fallbackNotice: null,
          syncState: opts?.syncState ?? 'ok',
          ...(opts?.syncErrorKind === undefined ? {} : { syncErrorKind: opts.syncErrorKind }),
          lastSyncedAt: null,
          activeQuoteBlock: null,
          initialModal: 'none' as const,
        }),
      }
      const service = createCloudCommerceSessionService({
        isPackaged: false,
        env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://commerce.example.test' },
        vault,
        rootEligibility,
        identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
        openExternal: async () => undefined,
        fetchImpl: async () => response(),
        billingAccountStore: billingAccountStore as never,
        ...(options.onInvalidated === undefined ? {} : { onCloudSessionInvalidated: options.onInvalidated }),
      })
      return { vault, service }
    }

    const invalidated: string[] = []
    const revoked = makeService(
      () => jsonResponse({ state: 'refused', code: 'desktop-token-revoked' }, 401),
      { onInvalidated: (reason) => invalidated.push(reason), sessionRef: 'session-revoked' },
    )
    const revokedResponse = await revoked.service.read({ resource: 'billing-accounts' })
    expect(revokedResponse.status).toBe(200)
    const revokedBody = await revokedResponse.json() as { state: string; data: { syncState: string; syncErrorKind: string } }
    expect(revokedBody.state).toBe('read')
    expect(revokedBody.data.syncState).toBe('auth_error')
    expect(revokedBody.data.syncErrorKind).toBe('desktop-token-revoked')
    expect(revoked.vault.identitySession()).toBeNull()
    expect(invalidated).toEqual(['identity-lost'])

    for (const code of ['HOST_VERSION_UNSUPPORTED', 'UPGRADE_REQUIRED'] as const) {
      const upgrade = makeService(
        () => jsonResponse({ state: 'refused', code }, 426),
        { sessionRef: `session-upgrade-${code}` },
      )
      const upgradeResponse = await upgrade.service.read({ resource: 'billing-accounts' })
      const upgradeBody = await upgradeResponse.json() as { state: string; data: { syncState: string; syncErrorKind: string } }
      expect(upgradeBody.state).toBe('read')
      expect(upgradeBody.data.syncState).toBe('auth_error')
      expect(upgradeBody.data.syncErrorKind).toBe('upgrade_required')
      expect(upgrade.vault.identitySession()).not.toBeNull()
    }
  })

  it('validates voc_dataset CSV/JSONL, rejects binary/real ASIN, and uploads multipart + chunked', async () => {
    const csvBytes = Buffer.from('review_id,rating,text\nrev-1,5,Great quality\nrev-2,4,Fast shipping\n', 'utf8')
    const validCsv = validateStoreUploadFile({ filename: 'reviews.csv', bytes: new Uint8Array(csvBytes), purpose: 'voc_dataset' })
    expect(validCsv).toMatchObject({ ok: true, filename: 'reviews.csv', purpose: 'voc_dataset', contentType: 'text/csv' })

    const jsonlBytes = Buffer.from('{"review_id":"r1","text":"good"}\n{"review_id":"r2","text":"ok"}\n', 'utf8')
    const validJsonl = validateStoreUploadFile({ filename: 'reviews.jsonl', bytes: new Uint8Array(jsonlBytes), purpose: 'voc_dataset' })
    expect(validJsonl).toMatchObject({ ok: true, contentType: 'application/x-ndjson' })

    const singleLineCsv = Buffer.from('review_id,text\n', 'utf8')
    expect(validateStoreUploadFile({ filename: 'reviews.csv', bytes: new Uint8Array(singleLineCsv), purpose: 'voc_dataset' }))
      .toEqual({ ok: false, code: 'INPUT_INVALID' })

    const badJsonl = Buffer.from('{"ok":true}\n[1,2,3]\n', 'utf8')
    expect(validateStoreUploadFile({ filename: 'reviews.jsonl', bytes: new Uint8Array(badJsonl), purpose: 'voc_dataset' }))
      .toEqual({ ok: false, code: 'INPUT_INVALID' })

    const binaryBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02])
    expect(validateStoreUploadFile({ filename: 'reviews.csv', bytes: binaryBytes, purpose: 'voc_dataset' }))
      .toEqual({ ok: false, code: 'INPUT_INVALID' })

    // Construct real-ASIN literal without writing it verbatim in source.
    const realAsin = `${'B0'}${'05GL9NE2'}`
    const dirtyCsv = Buffer.from(`review_id,text\nrev-1,Order ${realAsin} arrived broken\n`, 'utf8')
    expect(validateStoreUploadFile({ filename: 'dirty.csv', bytes: new Uint8Array(dirtyCsv), purpose: 'voc_dataset' }))
      .toEqual({ ok: false, code: 'INPUT_INVALID' })

    const oversized = new Uint8Array(VOC_DATASET_MAX_BYTES + 1)
    expect(validateStoreUploadFile({ filename: 'huge.csv', bytes: oversized, purpose: 'voc_dataset' }))
      .toEqual({ ok: false, code: 'INPUT_INVALID' })

    // Multipart HTTP upload through desktop-store-client
    let capturedUrl = ''
    let capturedInit: RequestInit | undefined
    const store = createDesktopStoreClient({
      baseUrl: 'https://commerce.example.test',
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        capturedUrl = url
        capturedInit = init
        return jsonResponse({
          file: {
            id: FIXTURE_FILE_ID,
            filename: 'reviews.csv',
            size: csvBytes.byteLength,
            content_type: 'text/csv',
            expires_at: '2026-12-31T00:00:00Z',
          },
        }, 201)
      },
    })
    const uploaded = await store.uploadFile({ filename: 'reviews.csv', bytes: new Uint8Array(csvBytes), purpose: 'voc_dataset' })
    expect(uploaded).toMatchObject({ state: 'read', data: { id: FIXTURE_FILE_ID, content_type: 'text/csv' } })
    expect(capturedUrl).toBe('https://commerce.example.test/api/desktop/store/files')
    expect(headerValue(capturedInit?.headers, 'x-sage-desktop-version')).toBe(PRODUCT_VERSION)
    expect(headerValue(capturedInit?.headers, 'x-sage-contract-epoch')).toBe('1.4')
    const multipartBody = Buffer.from(capturedInit?.body as Uint8Array).toString('utf8')
    expect(multipartBody).toContain('name="purpose"\r\n\r\nvoc_dataset\r\n')
    expect(multipartBody.match(/name="file"/gu)).toHaveLength(1)
    expect(multipartBody).toContain('Content-Type: text/csv')

    // Chunked upload path preserves purpose='voc_dataset'
    const uploadedFiles: Array<{ readonly filename: string; readonly purpose?: string; readonly bytes: Uint8Array }> = []
    const runtime = createStoreFilesAndDeliverablesRuntime({ sageRoot: temporaryDir() })
    const stubStore = {
      uploadFile: async (input: { readonly filename: string; readonly purpose?: string; readonly bytes: Uint8Array }) => {
        uploadedFiles.push(input)
        return {
          state: 'read' as const,
          data: {
            id: FIXTURE_FILE_ID,
            filename: input.filename,
            size: input.bytes.byteLength,
            content_type: 'text/csv' as const,
            expires_at: '2026-12-31T00:00:00Z',
          },
        }
      },
    } as unknown as DesktopStoreClient
    const split = Math.ceil(csvBytes.byteLength / 2)
    const firstChunk = await runtime.handleCustomStoreAction(stubStore, {
      action: 'store-upload-chunk',
      transferId: FIXTURE_TRANSFER_ID,
      filename: 'reviews.csv',
      chunkIndex: 0,
      totalChunks: 2,
      base64Chunk: csvBytes.subarray(0, split).toString('base64'),
      purpose: 'voc_dataset',
    })
    expect(firstChunk).toMatchObject({ state: 'read', data: { staged: true, receivedChunks: 1, totalChunks: 2 } })
    const secondChunk = await runtime.handleCustomStoreAction(stubStore, {
      action: 'store-upload-chunk',
      transferId: FIXTURE_TRANSFER_ID,
      filename: 'reviews.csv',
      chunkIndex: 1,
      totalChunks: 2,
      base64Chunk: csvBytes.subarray(split).toString('base64'),
      purpose: 'voc_dataset',
    })
    expect(secondChunk).toMatchObject({ state: 'read', data: { staged: false, file: { id: FIXTURE_FILE_ID } } })
    expect(uploadedFiles).toHaveLength(1)
    expect(uploadedFiles[0]!.purpose).toBe('voc_dataset')
    expect(Buffer.from(uploadedFiles[0]!.bytes).equals(csvBytes)).toBe(true)
  })

  it('binds matters and confirms matter receipts through desktop-store-client', async () => {
    const requests: Array<{ readonly url: string; readonly body: unknown }> = []
    const binding: DesktopStoreMatterBinding = {
      binding_id: 'bind-1',
      matter_ref: 'M-204',
      display_matter_ref: '#M-204',
      execution_context: 'matter_linked',
      re_executed: false,
      additional_credits_charged: 0,
      requires_independent_receiver_acceptance: true,
      requires_independent_recipient_acceptance: true,
      recipient_acceptance_state: 'pending_independent_recipient',
      bound_by_id: 'user-1',
      independent_recipient_id: null,
      recipient_decided_at: null,
      created_at: '2026-12-22T00:00:00Z',
    }
    const envelope = (withBinding: boolean) => ({
      run_id: FIXTURE_RUN_ID,
      workflow: 'user-sentiment-analysis',
      run_state: 'delivered',
      execution_mode: 'standalone',
      execution_context: withBinding ? 'matter_linked' : 'standalone',
      auto_create_matter: false,
      stop_and_release_audit: { execution_stop_state: 'completed', reservation_release_state: 'released_zero_charge' },
      matter_binding: withBinding ? binding : null,
      bound_matters: withBinding ? [binding] : [],
    })
    const client = createDesktopStoreClient({
      baseUrl: 'https://commerce.example.test',
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        requests.push({ url, body: JSON.parse(String(init.body)) })
        return jsonResponse(envelope(true), 201)
      },
    })
    const bound = await client.bindMatter(FIXTURE_RUN_ID, 'M-204', FIXTURE_CLIENT_REQUEST_ID)
    expect(bound.state).toBe('read')
    if (bound.state === 'read') {
      expect(bound.data.matter_binding?.matter_ref).toBe('M-204')
      expect(bound.data.matter_binding?.display_matter_ref).toBe('#M-204')
    }
    expect(requests[0]).toEqual({
      url: `https://commerce.example.test/api/desktop/store/runs/${FIXTURE_RUN_ID}/bind-matter`,
      body: { matter_ref: 'M-204', client_request_id: FIXTURE_CLIENT_REQUEST_ID },
    })

    const confirmed = await client.confirmMatterReceipt(FIXTURE_RUN_ID, 'accept', FIXTURE_CLIENT_REQUEST_ID)
    expect(confirmed.state).toBe('read')
    expect(requests[1]).toEqual({
      url: `https://commerce.example.test/api/desktop/store/runs/${FIXTURE_RUN_ID}/confirm-matter-receipt`,
      body: { decision: 'accept', client_request_id: FIXTURE_CLIENT_REQUEST_ID },
    })
  })

  it('aligns all 24 D04-05 v1.4 sanitization rules between runtime pipeline and terminology gate', async () => {
    const gateModule = await import(pathToFileURL(join(root, 'scripts/gates/gate-ui-terminology.mjs')).href) as {
      readonly D04_05_FORBIDDEN_RULES: readonly { readonly id: string; readonly pattern: RegExp }[]
      readonly matchD0405Rules: (text: string) => readonly { readonly id: string; readonly matched: string }[]
    }
    expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)
    expect(gateModule.D04_05_FORBIDDEN_RULES).toHaveLength(24)
    expect(D04_05_SELLER_SANITIZATION_RULES.map((rule) => rule.ruleId))
      .toEqual(gateModule.D04_05_FORBIDDEN_RULES.map((rule) => rule.id))

    if (existsSync(SOUL_D0405)) {
      const contract = JSON.parse(readFileSync(SOUL_D0405, 'utf8')) as {
        readonly contract_version: string
        readonly rules: readonly { readonly rule_id: string; readonly severity?: string }[]
      }
      expect(contract.contract_version).toBe('1.4')
      expect(contract.rules).toHaveLength(24)
      expect(contract.rules.map((rule) => rule.rule_id)).toEqual(D04_05_SELLER_SANITIZATION_RULES.map((rule) => rule.ruleId))
    }

    const newRules = [
      { ruleId: 'RULE-OFFICIAL-REVIEW-ID', text: 'ORV-20261222-ABC' },
      { ruleId: 'RULE-INTERNAL-FLOW-ID', text: 'FLOW-PAYOUT-01' },
      { ruleId: 'RULE-MGT-SKILL-SLOT-ID', text: 'SKILL-MGT-01-LEAD' },
      { ruleId: 'RULE-SOURCE-CATALOG-ID', text: `${'SRC'}-999` },
      { ruleId: 'RULE-INTERNAL-COST-MICROS', text: `${'cost'}_micros` },
      { ruleId: 'RULE-INTERNAL-PROTOCOL-JARGON', text: 'MCP JSON-RPC Cordis' },
    ] as const
    for (const item of newRules) {
      const scan = scanSellerText(item.text)
      expect(scan.allMatches.some((hit) => hit.ruleId === item.ruleId), item.ruleId).toBe(true)
      const gateHits = gateModule.matchD0405Rules(item.text)
      expect(gateHits.some((hit) => hit.id === item.ruleId), item.ruleId).toBe(true)
    }
    expect(scanSellerText(newRules[5].text).hardBlocks).toHaveLength(0)
    expect(scanSellerText(newRules[5].text).uiWarnings.map((hit) => hit.ruleId)).toContain('RULE-INTERNAL-PROTOCOL-JARGON')
    expect(sanitizeSellerText(newRules[0].text).hardBlocks.map((hit) => hit.ruleId)).toContain('RULE-OFFICIAL-REVIEW-ID')
  })

  it('slims payload artifacts and keeps produce-inputs slimming between normalization and closure digest', async () => {
    const { slimPayload } = await import(pathToFileURL(join(root, 'packaging-sage/scripts/payload-slimming.mjs')).href) as {
      readonly slimPayload: (dir: string) => void
    }
    const dir = temporaryDir()
    const nested = join(dir, 'node_modules', 'pkg')
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(dir, 'index.js.map'), 'map')
    writeFileSync(join(dir, '.DS_Store'), 'ds')
    writeFileSync(join(dir, 'biblio.dbf'), 'dbf')
    writeFileSync(join(dir, 'biblio.dbt'), 'dbt')
    writeFileSync(join(dir, 'keep.js'), 'export {}')
    writeFileSync(join(nested, 'package.json'), JSON.stringify({
      name: 'pkg',
      version: '1.0.0',
      _where: '/Users/builder/work',
      _args: ['--foo'],
      description: 'built in /Users/builder/repo',
      license: 'MIT',
    }, null, 2))
    writeFileSync(join(nested, 'index.js.map'), 'map')

    slimPayload(dir)

    expect(existsSync(join(dir, 'index.js.map'))).toBe(false)
    expect(existsSync(join(dir, '.DS_Store'))).toBe(false)
    expect(existsSync(join(dir, 'biblio.dbf'))).toBe(false)
    expect(existsSync(join(dir, 'biblio.dbt'))).toBe(false)
    expect(existsSync(join(nested, 'index.js.map'))).toBe(false)
    expect(existsSync(join(dir, 'keep.js'))).toBe(true)
    const sanitized = JSON.parse(readFileSync(join(nested, 'package.json'), 'utf8')) as Record<string, unknown>
    expect(sanitized).toEqual({ name: 'pkg', version: '1.0.0', license: 'MIT' })

    const produceSource = readFileSync(join(root, 'packaging-sage/scripts/produce-inputs.mjs'), 'utf8')
    const normalizeIdx = produceSource.indexOf('normalizeInstalledProfile(')
    const slimIdx = produceSource.indexOf('slimPayload(appRuntime)')
    const writePackageIdx = produceSource.indexOf('writeRuntimePackage(appRuntime)')
    expect(normalizeIdx).toBeGreaterThan(0)
    expect(slimIdx).toBeGreaterThan(normalizeIdx)
    expect(writePackageIdx).toBeGreaterThan(slimIdx)
  })

  it('parses local CSV/JSONL review samples for the A05c upload → quote → run chain', () => {
    const jsonl = Buffer.from(
      '{"text":"Great quality","rating":5,"date":"2026-12-20T00:00:00Z"}\n'
      + '{"body":"Too small","stars":2,"date":"2026-12-19T00:00:00Z"}\n'
      + '{"text":"Old review","rating":1,"date":"2020-01-01T00:00:00Z"}\n',
      'utf8',
    )
    const parsed = parseLocalReviewSampleBytes({
      filename: 'reviews.jsonl',
      bytes: new Uint8Array(jsonl),
      days: 30,
      nowMs: Date.parse('2026-12-22T00:00:00Z'),
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.data.validReviews).toBe(2)
      expect(parsed.data.productRef).toContain('SYN0000101')
      expect(parsed.data.reviewsCsv).toContain('Great quality')
      expect(parsed.data.reviewsCsv).not.toContain('Old review')
    }
    const malformed = Buffer.from('{"text":"ok"}\n[1,2,3]\n', 'utf8')
    expect(parseLocalReviewSampleBytes({
      filename: 'reviews.jsonl',
      bytes: new Uint8Array(malformed),
      days: 30,
    })).toEqual({ ok: false, code: 'INPUT_INVALID' })
  })

  it('accepts loopback HTTP store origins only in unpackaged runs and still refuses them when packaged', async () => {
    const seen: string[] = []
    const fetchImpl = async (url: string): Promise<Response> => {
      seen.push(url)
      return jsonResponse({
        plan_id: '11111111-1111-4111-8111-111111111111',
        plan_code: 'AP-20261222-LOOP',
        account_id: FIXTURE_ACCOUNT_ID,
        plan_state: 'issued',
        receipt_overall_state: 'unknown',
        envelope: {},
        verification_hint: {},
      })
    }
    const unpackaged = createDesktopStoreClient({
      baseUrl: 'http://127.0.0.1:5443',
      isPackaged: false,
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl,
    })
    const outcome = await unpackaged.getAccessPlan('AP-20261222-LOOP')
    expect(seen[0]).toBe('http://127.0.0.1:5443/api/desktop/store/access-plans/AP-20261222-LOOP')
    expect(outcome.state).toBe('refused')
    if (outcome.state === 'refused') expect(outcome.code).not.toBe('store-origin-untrusted')

    const packaged = createDesktopStoreClient({
      baseUrl: 'http://127.0.0.1:5443',
      isPackaged: true,
      accessToken: () => FIXTURE_TOKEN,
      billingAccountId: () => FIXTURE_ACCOUNT_ID,
      rootGeneration: () => 1,
      fetchImpl,
    })
    expect(await packaged.getAccessPlan('AP-20261222-LOOP')).toEqual({ state: 'refused', code: 'store-origin-untrusted' })
    expect(seen).toHaveLength(1)
  })
})

interface SoulReplayEvent {
  readonly stream_version: number
  readonly event_id: string
  readonly event_layer: string
  readonly event_type: string
  readonly occurred_at?: string
  readonly payload?: Record<string, unknown>
  readonly payload_sha256?: string
  readonly matter_state_after?: string
  readonly case_ref?: string
  readonly case_stage_after?: string
}
interface SoulValidBundle {
  readonly schema_version: string
  readonly gate_id: string
  readonly bundle_id: string
  readonly matter_ref: string
  readonly case_ref: string
  readonly runtime_gate_7d?: Record<string, boolean>
  readonly events: readonly SoulReplayEvent[]
  readonly stream_digest?: { readonly algorithm: string; readonly value: string }
  readonly gate_verdict: { readonly status: string; readonly blocking_error_code: string | null }
}
interface SoulInvalidBundle {
  readonly id: string
  readonly gate_id: string
  readonly base_bundle_id: string
  readonly semantic_violation: Record<string, unknown>
  readonly expected_blocking_code: string
}

describe.skipIf(!soulAvailable)('Soul RG-01..RG-07 7/7 real SQLite replay', () => {
  it('persists and replays all 7 valid RG bundles through SQLite with digest chain verification and rejects 7 negatives', () => {
    const schema = JSON.parse(readFileSync(SOUL_SCHEMA, 'utf8')) as {
      readonly replay_gates: readonly {
        readonly gate_id: string
        readonly required_core_events: readonly string[]
        readonly required_governance_events: readonly string[]
      }[]
    }
    const fixtures = JSON.parse(readFileSync(SOUL_FIXTURES, 'utf8')) as {
      readonly rg_gate_bundles: {
        readonly valid_gate_replays: readonly SoulValidBundle[]
        readonly invalid_gate_replays: readonly SoulInvalidBundle[]
      }
    }
    expect(fixtures.rg_gate_bundles.valid_gate_replays).toHaveLength(7)
    expect(fixtures.rg_gate_bundles.invalid_gate_replays).toHaveLength(7)

    const dbPath = join(temporaryDir(), 'rg-replay.sqlite')
    const replayedById = new Map<string, ReturnType<typeof replayRgBundleFromSqlite>>()

    for (const bundle of fixtures.rg_gate_bundles.valid_gate_replays) {
      writeRgBundleToSqlite(dbPath, bundle)
      const replayed = replayRgBundleFromSqlite(dbPath, bundle.bundle_id)
      replayedById.set(bundle.bundle_id, replayed)
      expect(replayed.integrity.eventCount, bundle.gate_id).toBe(bundle.events.length)
      expect(replayed.integrity.streamVersionContiguous, bundle.gate_id).toBe(true)
      expect(replayed.integrity.payloadHashesValid, bundle.gate_id).toBe(true)
      expect(replayed.integrity.digestChainValid, bundle.gate_id).toBe(true)
      expect(replayed.integrity.rowsCanonical, bundle.gate_id).toBe(true)
      expect(replayed.integrity.headDigestHex, bundle.gate_id).toMatch(/^[0-9a-f]{64}$/u)
      expect(replayed.bundle.stream_digest).toEqual(bundle.stream_digest)

      const evaluation = evaluateRgReplayGate(replayed.bundle)
      expect(evaluation, bundle.bundle_id).toEqual({
        gate_id: bundle.gate_id,
        bundle_id: bundle.bundle_id,
        status: 'passed',
        blocking_error_code: null,
      })

      const spec = schema.replay_gates.find((gate) => gate.gate_id === bundle.gate_id)
      expect(spec, bundle.gate_id).toBeDefined()
      const eventTypes = new Set(replayed.bundle.events.map((ev) => ev.event_type))
      for (const requiredCore of spec!.required_core_events) {
        expect(eventTypes.has(requiredCore), `${bundle.gate_id}:${requiredCore}`).toBe(true)
      }
      for (const requiredGov of spec!.required_governance_events) {
        expect(eventTypes.has(requiredGov), `${bundle.gate_id}:${requiredGov}`).toBe(true)
      }
    }

    expect([...replayedById.values()].map((entry) => entry.bundle.gate_id).sort())
      .toEqual([...RG_GATE_IDS].sort())

    for (const invalid of fixtures.rg_gate_bundles.invalid_gate_replays) {
      const base = replayedById.get(invalid.base_bundle_id)
      expect(base, invalid.base_bundle_id).toBeDefined()
      const evaluation = evaluateRgReplayGate(base!.bundle, invalid.semantic_violation)
      expect(evaluation.status, invalid.id).toBe('blocked')
      expect(evaluation.blocking_error_code, invalid.id).toBe(invalid.expected_blocking_code)
    }

    // Tampering with SQLite payload bytes must break the replay digest chain.
    const firstBundle = fixtures.rg_gate_bundles.valid_gate_replays[0]!
    tamperRgEventPayload(dbPath, firstBundle.bundle_id, 1)
    const tampered = replayRgBundleFromSqlite(dbPath, firstBundle.bundle_id)
    expect(tampered.integrity.payloadHashesValid).toBe(false)
    expect(tampered.integrity.digestChainValid).toBe(false)
    expect(tampered.integrity.rowsCanonical).toBe(false)
  })
})

