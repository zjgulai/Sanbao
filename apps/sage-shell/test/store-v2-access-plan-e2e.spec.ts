import { createHmac } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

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
  type StoreAccessPlanPendingRead,
  type StoreAccessPlanPreviewRead,
  type StoreAccessPlanReceiptsRead,
} from '../src/domain/access-plan-contracts.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import {
  createAccessPlanSessionHandlers,
  dispatchStoreAccessPlanDeepLink,
} from '../src/main/commerce/access-plan-session-handlers.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { skillBodyExists } from '../src/main/extensions/skill-install.js'
import { readKnowledgeBases } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { createStoreDeepLinkIntake } from '../src/main/shell/store-deeplink-intake.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const ACCOUNT_ID = '22222222-3333-4444-8555-666666666666'
const PLAN_ID = '99999999-aaaa-4bbb-8ccc-dddddddddddd'
const PLAN_CODE = 'AP-20261218-E2E1'
const SERVER_ONLY_HMAC_SECRET = 'server-only-hmac-key-never-in-desktop-client'

function makeLogtoBearerJwt(scopes: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'at+jwt' }), 'utf8').toString('base64url')
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://auth.sagegogo.com/oidc',
      sub: 'usr_e2e_desktop_01',
      aud: 'https://api.store.sagegogo.com',
      scope: scopes,
      exp: 1_950_000_000,
    }),
    'utf8',
  ).toString('base64url')
  const sig = Buffer.from('test-jws-signature-payload-bytes', 'utf8').toString('base64url')
  return `${header}.${payload}.${sig}`
}

function readHttpBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function writeJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
  })
  res.end(body)
}

function buildSignedStoreAccessPlanResponse(planCode: string) {
  const items: readonly AccessPlanItemWire[] = [
    {
      slug: 'AGT-001',
      asset_kind: 'workbench',
      pinned_version: '1.0.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: '1.0.0',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '专家',
      required_connectors: [],
    },
    {
      slug: 'amazon-refund-audit-skill',
      asset_kind: 'skill',
      pinned_version: '1.1.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: '1.0.0',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '扩展',
      required_connectors: [],
    },
    {
      slug: 'refund-policy-kb',
      asset_kind: 'knowledge_base',
      pinned_version: '1.0.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: '1.0.0',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '知识中心',
      required_connectors: [],
    },
    {
      slug: 'modlens-store-bridge',
      asset_kind: 'extension_package',
      pinned_version: '2.4.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: '1.0.0',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '扩展',
      required_connectors: ['amazon-sp-readonly'],
    },
    {
      slug: 'daily-refund-triage-flow',
      asset_kind: 'workflow',
      pinned_version: '1.3.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: '1.0.0',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '工作流',
      required_connectors: ['amazon-sp-readonly'],
    },
  ]

  const operatingScope = {
    account_label: 'Sage 跨境旗舰计费账户',
    reserved_credits: 120,
    daily_run_quota: 24,
    allowed_domains: ['sellingpartnerapi-na.amazon.com'],
  }
  const payload = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: PLAN_ID,
    plan_code: planCode,
    plan_kind: 'initial' as const,
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_e2e_desktop_01',
    issued_at: '2026-12-18T01:00:00Z',
    expires_at: '2026-12-25T01:00:00Z',
    max_permission_tier: 'read_only' as const,
    operating_scope: operatingScope,
    operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')),
    sanbao_resource_mapping: {
      工作流: ['daily-refund-triage-flow'],
      专家: ['AGT-001'],
      知识中心: ['refund-policy-kb'],
      扩展: ['amazon-refund-audit-skill', 'modlens-store-bridge'],
      自动化: ['daily-refund-triage-flow'],
    },
    items,
  }
  const canonicalPayload = canonicalJson(payload)
  const payloadSha256 = sha256Hex(Buffer.from(canonicalPayload, 'utf8'))
  const signature = createHmac('sha256', SERVER_ONLY_HMAC_SECRET)
    .update(canonicalPayload, 'utf8')
    .digest('hex')

  return {
    plan_id: PLAN_ID,
    plan_code: planCode,
    account_id: ACCOUNT_ID,
    plan_state: 'issued',
    receipt_overall_state: 'pending',
    envelope: {
      format: ACCESS_PLAN_ENVELOPE_FORMAT,
      payload,
      payload_sha256: payloadSha256,
      signing_key_id: 'store-v2-k1',
      signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
      signature,
    },
    verification_hint: {
      expected_account_id: ACCOUNT_ID,
      expected_payload_sha256: payloadSha256,
      max_permission_tier: 'read_only',
    },
  }
}

describe('AP-T03 + AP-T04: Store V2 AccessPlan full closed-loop over Mock Store HTTP & dsh-app:///.sage/cloud-commerce', () => {
  it('completes sage:// wake -> preview diff -> TOCTOU guard -> 5-category mount + partial_blocked lock -> 503 retry receipt delivery -> redacted SQLite ledger', async () => {
    const tmpBase = mkdtempSync(join(tmpdir(), 'sage-ap-e2e-'))
    const rootDir = join(tmpBase, 'sage-root')
    const paths = resolveSagePaths({ home: join(tmpBase, 'home'), platform: 'darwin', root: rootDir })
    ensureSageDirectoriesSync(paths)

    const bearerJwt = makeLogtoBearerJwt('openid profile desktop.commerce.read desktop.store offline_access')
    let simulateReceipt503 = true
    const receivedReceipts: Array<{
      readonly authHeader: string | undefined
      readonly billingAccount: string | undefined
      readonly idempotencyKey: string | undefined
      readonly body: Record<string, unknown>
    }> = []
    const receiptsByIdem = new Map<string, Record<string, unknown>>()

    const mockServer = createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      const auth = req.headers.authorization
      if (auth !== `Bearer ${bearerJwt}`) {
        writeJson(res, 401, { state: 'refused', code: 'desktop-bearer-required' })
        return
      }
      if (req.method === 'GET' && reqUrl.pathname === '/api/desktop/store/accounts') {
        writeJson(res, 200, {
          accounts: [
            {
              id: ACCOUNT_ID,
              name: 'Sage 跨境旗舰计费账户',
              kind: 'personal',
              role: 'owner',
            },
          ],
        })
        return
      }
      if (req.headers['x-billing-account'] !== ACCOUNT_ID) {
        writeJson(res, 403, { error: { code: 'ACCOUNT_MISMATCH', message: 'Billing account mismatch' } })
        return
      }
      if (req.method === 'GET' && reqUrl.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}`) {
        writeJson(res, 200, buildSignedStoreAccessPlanResponse(PLAN_CODE))
        return
      }
      if (req.method === 'POST' && reqUrl.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}/receipt`) {
        const rawText = await readHttpBody(req)
        const parsed = JSON.parse(rawText) as Record<string, unknown>
        const allowedKeys = new Set([
          'idempotency_key',
          'host_instance_id',
          'host_version',
          'plan_sha256',
          'retain_safe_components',
          'retained_safe_components',
          'reported_at',
          'host_signature',
          'items',
        ])
        if (!Object.keys(parsed).every((k) => allowedKeys.has(k))) {
          writeJson(res, 422, { error: { code: 'VALIDATION_ERROR', message: 'Unexpected field' } })
          return
        }
        const idemHeader = typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : undefined
        receivedReceipts.push({
          authHeader: auth,
          billingAccount: String(req.headers['x-billing-account']),
          idempotencyKey: idemHeader,
          body: parsed,
        })
        if (simulateReceipt503) {
          writeJson(res, 503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary store maintenance' } })
          return
        }
        const idemKey = String(parsed.idempotency_key)
        const replay = receiptsByIdem.has(idemKey)
        const items = parsed.items as Array<{ required: boolean; state: string }>
        const hasRequiredNotSucceeded = items.some((it) => it.required && it.state !== 'succeeded')
        const overallState = hasRequiredNotSucceeded ? 'partial_blocked' : 'succeeded'
        const serializedReceipt = receiptsByIdem.get(idemKey) ?? {
          receipt_id: 'rcpt-e2e-0001',
          overall_state: overallState,
          retained_safe_components: Boolean(parsed.retained_safe_components),
          host_instance_id: parsed.host_instance_id,
          host_version: parsed.host_version,
          plan_sha256: parsed.plan_sha256,
          items: parsed.items,
          reported_at: parsed.reported_at,
          created_at: '2026-12-18T03:00:00Z',
        }
        receiptsByIdem.set(idemKey, serializedReceipt)
        writeJson(res, 200, {
          plan_code: PLAN_CODE,
          plan_state: overallState,
          receipt: serializedReceipt,
          idempotent_replay: replay,
        })
        return
      }
      writeJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Unknown route' } })
    })

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()))
    const port = (mockServer.address() as AddressInfo).port
    const ledger = openLedgerSqliteStore({ sageRoot: paths.root, knownSecrets: [bearerJwt] })

    try {
      let clockMs = Date.parse('2026-12-18T03:00:00.000Z')
      const executedScripts: string[] = []
      const fakeWindow = {
        isDestroyed: () => false,
        isMinimized: () => false,
        restore: () => {},
        show: () => {},
        focus: () => {},
        webContents: {
          executeJavaScript: async (script: string) => {
            executedScripts.push(script)
            return true
          },
        },
      }

      const deepLinkIntake = createStoreDeepLinkIntake({
        isPackaged: true,
        registerDefaultProtocolClient: () => true,
        nowMs: () => clockMs,
      })
      deepLinkIntake.bindRuntime({
        ledgerStore: ledger,
        focusPrimaryWindow: () => fakeWindow.focus(),
        onAcceptedTrigger: (trigger) => {
          dispatchStoreAccessPlanDeepLink(() => fakeWindow, trigger)
        },
      })

      const guardQueue = createAccessPlanReceiptQueue({
        sageRoot: paths.root,
        reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
      })
      let idSeq = 0
      const playbookStore = createPlaybookStore({
        filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
        runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
        now: () => new Date(clockMs).toISOString(),
        nextId: () => `pb-e2e-${String(++idSeq)}`,
        isRunBlocked: (pb) => guardQueue.isPlaybookBlocked(pb),
      })
      let automationExecuted = false
      const automationStore = createAutomationStore({
        definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
        runsFile: join(paths.root, DATA_FILES.automationRuns),
        now: () => new Date(clockMs).toISOString(),
        nextId: () => `auto-e2e-${String(++idSeq)}`,
        randomKey: () => Buffer.alloc(32, 0x37),
        checkAccessPlanBlock: (def) => guardQueue.isAutomationBlocked(def),
        execute: async (ref) => {
          automationExecuted = true
          return { ok: true, runRef: `run-${ref}` }
        },
      })

      const vault = createTokenVault({ mintSessionRef: () => 'sess-e2e-1' })
      vault.signIn(vault.beginPending()!, {
        accessToken: bearerJwt,
        idToken: 'id-token-placeholder',
        displayName: 'E2E User',
        identityHandle: 'usr_e2e_desktop_01',
        issuer: 'https://auth.sagegogo.com/oidc',
        authenticatedAt: '2026-12-18T02:55:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
      })
      const rootEligibility = createRootEligibility()
      rootEligibility.activate(paths.root)

      const accessPlanHandlers = createAccessPlanSessionHandlers({
        paths,
        hostInstanceId: 'sage-e2e-host-01',
        hostVersion: '0.2.11',
        playbookStore,
        automationStore,
        deepLinkIntake,
        ledgerStore: ledger,
        knownSecrets: () => [bearerJwt],
        nowMs: () => clockMs,
        supplementalSpecsForPlan: () => ({
          knowledgeBases: {
            'refund-policy-kb': {
              name: '亚马逊退款政策知识库',
              ownershipScope: 'scenario',
              entries: [{ title: '退款时效规则', content: '北美站点 30 天退货窗口核对清单。' }],
            },
          },
          skills: {
            'amazon-refund-audit-skill': {
              name: '亚马逊退款核查技能',
              files: [{ path: 'SKILL.md', content: '---\nname: amazon-refund-audit-skill\n---\n执行只读退款核查。' }],
            },
          },
          automations: [
            {
              workflowSlug: 'daily-refund-triage-flow',
              name: '每日退款异常巡检',
              schedule: { kind: 'daily', time: '09:00' },
              requestedEnabled: true,
            },
          ],
        }),
      })

      const sessionService = createCloudCommerceSessionService({
        isPackaged: false,
        env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
        vault,
        identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
        rootEligibility,
        openExternal: async () => {},
        accessPlanHandlers,
        fetchImpl: (url, init) => {
          const localUrl = url.replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, `http://127.0.0.1:${String(port)}`)
          return fetch(localUrl, init)
        },
      })

      const invokeRoute = async (query: string, method: 'GET' | 'POST', body?: unknown) => {
        const runners = createCloudCommerceRunners({
          vault,
          rootEligibility,
          callerBinding: {
            correlation: 'e2e:cloud-commerce',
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
              correlation: 'e2e:cloud-commerce',
              frameGeneration: 1,
              sessionRef: vault.sessionLease()!.sessionRef,
            },
            providers,
          },
        )
      }

      // Step 1: OS Deep Link wake stages pending trigger and dispatches window CustomEvent with ZERO disk writes.
      const wakeOutcome = deepLinkIntake.acceptUrl(
        `sage://store/access-plan?code=${PLAN_CODE}`,
        'open-url',
      )
      expect(wakeOutcome.accepted).toBe(true)
      expect(executedScripts).toHaveLength(1)
      expect(executedScripts[0]).toContain('sage:store-access-plan-deeplink')
      expect(executedScripts[0]).toContain(PLAN_CODE)
      expect(existsSync(join(paths.root, DATA_FILES.playbooksPlaybooks))).toBe(false)
      expect(existsSync(join(paths.root, DATA_FILES.commerceAccessPlanReceipts))).toBe(false)

      // Step 2: Renderer consumes pending trigger once via GET /.sage/cloud-commerce?resource=store-access-plan-pending.
      const pendingRes1 = await invokeRoute('?resource=store-access-plan-pending', 'GET')
      expect(pendingRes1.status).toBe(200)
      const pendingBody1 = (await pendingRes1.json()) as StoreAccessPlanPendingRead
      expect(pendingBody1.pending?.planCode).toBe(PLAN_CODE)
      const pendingRes2 = await invokeRoute('?resource=store-access-plan-pending', 'GET')
      const pendingBody2 = (await pendingRes2.json()) as StoreAccessPlanPendingRead
      expect(pendingBody2.pending).toBeNull()

      // Step 3: Pull & Dry-Run preview diff over Mock Store HTTP server — still ZERO disk writes!
      const previewRes = await invokeRoute(`?resource=store-access-plan-preview&code=${PLAN_CODE}`, 'GET')
      expect(previewRes.status).toBe(200)
      const previewBody = (await previewRes.json()) as StoreAccessPlanPreviewRead
      expect(previewBody.state).toBe('read')
      expect(previewBody.planCode).toBe(PLAN_CODE)
      expect(previewBody.accountLabel).toBe('Sage 跨境旗舰计费账户')
      expect(previewBody.quotaSummary.reservedCredits).toBe(120)
      expect(previewBody.reusedComponents.map((c) => c.slug)).toEqual(['AGT-001'])
      expect(previewBody.addedComponents.map((c) => c.slug)).toEqual(
        expect.arrayContaining([
          'amazon-refund-audit-skill',
          'refund-policy-kb',
          'modlens-store-bridge',
          'daily-refund-triage-flow',
        ]),
      )
      expect(previewBody.automationSlugs).toEqual(['daily-refund-triage-flow'])
      expect(existsSync(join(paths.root, DATA_FILES.playbooksPlaybooks))).toBe(false)

      // Step 4: TOCTOU tampered frozenPlanDigest is blocked immediately with PLAN_SNAPSHOT_MISMATCH.
      const tamperedDigest = `${previewBody.frozenPlanDigest.slice(0, 63)}${previewBody.frozenPlanDigest.endsWith('0') ? '1' : '0'}`
      const tamperRes = await invokeRoute('', 'POST', {
        action: 'store-access-plan-confirm',
        code: PLAN_CODE,
        frozenPlanDigest: tamperedDigest,
        retainSafeComponents: true,
      })
      expect(await tamperRes.json()).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })
      expect(existsSync(join(paths.root, DATA_FILES.playbooksPlaybooks))).toBe(false)

      // Step 5: Explicit confirm with valid frozenPlanDigest + initial Store 503 on /receipt.
      // Because `modlens-store-bridge` requires app restart (`pending`), required 7-dim gate is not 7/7,
      // locking overallState to `partial_blocked` while retaining safe workflow/kb/skill components.
      const confirmRes = await invokeRoute('', 'POST', {
        action: 'store-access-plan-confirm',
        code: PLAN_CODE,
        frozenPlanDigest: previewBody.frozenPlanDigest,
        retainSafeComponents: true,
      })
      expect(confirmRes.status).toBe(200)
      const confirmBody = (await confirmRes.json()) as StoreAccessPlanConfirmRead
      expect(confirmBody.state).toBe('mounted')
      expect(confirmBody.overallState).toBe('partial_blocked')
      expect(confirmBody.retainedSafeComponents).toBe(true)
      expect(confirmBody.receiptSync.syncState).toBe('pending')

      const pluginItem = confirmBody.items.find((i) => i.slug === 'modlens-store-bridge')
      expect(pluginItem?.state).toBe('pending')
      expect(pluginItem?.sevenDimPassed).toBe(false)

      const skillItem = confirmBody.items.find((i) => i.slug === 'amazon-refund-audit-skill')
      expect(skillItem?.state).toBe('succeeded')
      expect(skillItem?.sevenDimPassed).toBe(true)
      expect(skillBodyExists(paths.harnessHome, 'amazon-refund-audit-skill')).toBe(true)

      const kbs = readKnowledgeBases(paths.root)
      expect(kbs.state).toBe('read')
      if (kbs.state === 'read') {
        const mountedKb = kbs.bases.find((b) => b.name === '亚马逊退款政策知识库')
        expect(mountedKb?.ownershipScope).toBe('business_scenario')
      }

      // Automation is forced disabled and hard-locked against both `enable` and `run-now`.
      expect(confirmBody.automations).toHaveLength(1)
      const autoDefId = confirmBody.automations[0]!.definitionId
      expect(confirmBody.automations[0]!.enabled).toBe(false)
      expect(confirmBody.automations[0]!.lockedByPartialBlock).toBe(true)

      const runNowAttempt = await automationStore.writeRequest({
        operation: 'run-now',
        definitionId: autoDefId,
      })
      expect(runNowAttempt).toEqual({ state: 'refused', code: 'access-plan-partial-blocked' })
      expect(automationExecuted).toBe(false)

      const savedPlaybook = playbookStore.list().playbooks[0]!
      const playbookRunAttempt = await playbookStore.run({ playbookRef: savedPlaybook.playbookRef })
      expect(playbookRunAttempt).toEqual({ state: 'refused', code: 'access-plan-partial-blocked' })

      // Receipt queue file exists on disk with strict 0600 permissions while Store returned 503.
      const queuePath = join(paths.root, DATA_FILES.commerceAccessPlanReceipts)
      expect(statSync(queuePath).mode & 0o777).toBe(0o600)
      expect(receivedReceipts).toHaveLength(1)
      const firstIdemKey = receivedReceipts[0]!.idempotencyKey
      expect(firstIdemKey).toMatch(/^aprcpt_[0-9a-f]{48}$/u)

      // Step 6: Store recovers (200 OK) -> manual flush delivers receipt idempotently with same key.
      simulateReceipt503 = false
      clockMs += 5_000
      const flushRes = await invokeRoute('', 'POST', {
        action: 'store-access-plan-receipt-flush',
        code: PLAN_CODE,
      })
      expect(flushRes.status).toBe(200)
      const flushBody = (await flushRes.json()) as StoreAccessPlanReceiptsRead
      expect(flushBody.entries[0]?.syncState).toBe('synced')
      expect(flushBody.entries[0]?.remoteReceiptId).toBe('rcpt-e2e-0001')
      expect(receivedReceipts).toHaveLength(2)
      expect(receivedReceipts[1]?.idempotencyKey).toBe(firstIdemKey)

      // Step 7: Redacted SQLite audit checkpoints contain zero JWTs or machine paths.
      const auditEvents = ledger.listAuditEvents(`store-access-plan:${PLAN_CODE}`)
      expect(auditEvents.map((e) => e.toolOrAction)).toEqual(
        expect.arrayContaining([
          'store.access_plan.confirmed',
          'store.access_plan.mounted',
          'store.access_plan.receipt_queued_retry',
          'store.access_plan.receipt_synced',
        ]),
      )
      const sqliteBytes = readFileSync(ledger.dbPath, 'latin1')
      expect(sqliteBytes).not.toContain(bearerJwt)
      expect(sqliteBytes).not.toContain(rootDir)

      // Step 8: Route grammar fail-closed checks on malformed code / extra fields.
      expect((await invokeRoute('?resource=store-access-plan-preview&code=../../evil', 'GET')).status).toBe(400)
      expect((await invokeRoute('', 'POST', {
        action: 'store-access-plan-confirm',
        code: PLAN_CODE,
        frozenPlanDigest: previewBody.frozenPlanDigest,
        retainSafeComponents: true,
        extraToken: 'forbidden',
      })).status).toBe(400)
    } finally {
      ledger.close()
      await new Promise<void>((resolve) => mockServer.close(() => resolve()))
      rmSync(tmpBase, { recursive: true, force: true })
    }
  })
})
