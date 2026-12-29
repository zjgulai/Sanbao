/**
 * Wave F5 (ADR-0702 / TKT-F5-02): Full-Product 8-Scenario (`S1`..`S8`) Fixture-Free Local `127.0.0.1` E2E Suite.
 *
 * Verifies all 8 core product journeys end-to-end on real main-process services + isolated temp `$SAGE_ROOT`
 * + isolated temp `homeDir` + local `127.0.0.1` `node:http` Mock LLM & Mock `Sage-2.0` servers:
 * - ZERO fixture-UI harness imports or dependencies.
 * - ZERO public HTTP calls (100% loopback `127.0.0.1` ephemeral `node:http` servers).
 * - ZERO real host `~/Documents` access (`~/Documents/Sage-Inbox` expands inside isolated temp `homeDir`).
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => tmpdir() },
  shell: { openExternal: async () => undefined, openPath: async () => '' },
  powerSaveBlocker: { start: () => 1, stop: () => undefined, isStarted: () => false },
}))
vi.mock('../src/main/files/excel-diff-window.js', () => ({
  createExcelDiffWindow: () => ({ open: () => true, current: () => null, close: () => undefined }),
}))

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSessionSendIdempotencyLedger } from '../src/appservice/session-send-idempotency.js'
import type { StoreAccessPlanConfirmRead, StoreAccessPlanPreviewRead } from '../src/domain/access-plan-contracts.js'
import type { DeterministicCalculatorInvocation, DimFreightOutputs, ListingComplianceOutputs, MarginRoasOutputs, Procurement1688Outputs } from '../src/domain/deterministic-calculators.js'
import { installHardenedMcpConnectors } from '../src/host/hardened-mcp-connectors.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createCredentials } from '../src/main/authority/instance-credential.js'
import { readRootOwner, rootOwnerPath, verifyRootOwnerSeal, writeRootOwner } from '../src/main/authority/root-owner.js'
import { createMainSealedCredentialWiring } from '../src/main/authority/sealed-credential-store.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createAccessPlanReceiptQueue } from '../src/main/commerce/access-plan-receipt-queue.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { ownerIdentityFromVault } from '../src/main/commerce/owner-envelope.js'
import { ALL_53_SEAT_IDS, SEAT_DUTY_SLOT_CATALOG, buildBuiltinSeatPromptAssembly, loadOnDemandSkillBody } from '../src/main/commerce/expert-sop-skill-loader.js'
import { createMainAccessPlanSessionHandlers } from '../src/main/commerce/main-access-plan-wiring.js'
import { SYNTHETIC_BENCHMARK_URL, computeDocumentRevisionId } from '../src/main/commerce/store-files-and-deliverables.js'
import { expandAdoptablePath } from '../src/main/domain/declaration-fields.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import type { DomainNotifyInput } from '../src/main/domain/engine.js'
import { createConnectorRegistry } from '../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../src/main/extensions/connector-secret-vault.js'
import { writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { createExcelDiffWiring } from '../src/main/files/excel-diff-wiring.js'
import { readXlsxWorkbook } from '../src/main/files/ooxml.js'
import { mutateInboxChannels, readInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { FILE_DROP_SENDER_LABEL } from '../src/main/inbox/inbox-provider-file.js'
import { parseDocumentBuffer } from '../src/main/knowledge/document-parser.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import { executeKnowledgeRecallTool } from '../src/main/knowledge/knowledge-recall-mcp.js'
import { appendKnowledgeEntry, createKnowledgeBase, createMcpKnowledgeBase, importKnowledgeDocument, readKnowledgeBases, readKnowledgeEntries, upsertAccessPlanKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import { executeGuardedKnowledgeRetrieval, resolveSessionKnowledgeInjection } from '../src/main/knowledge/session-kb-context.js'
import { createExcelDiffReviewRunner } from '../src/main/local-system-runners.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { createInboxWiring } from '../src/main/main-inbox-wiring.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'
import { distillTurnMemoryCandidates } from '../src/main/memory/memory-candidates.js'
import { memoryItemsPath, mutateMemoryStore, readMemoryStore } from '../src/main/memory/memory-store.js'
import { promoteRulesToWorkspaceMemoryMd, readWorkspaceMemoryMd } from '../src/main/memory/workspace-memory-md.js'
import { runGatedBootHydrationAndHostStart } from '../src/main/runtime/boot-host-hydration.js'
import { c07LedgerPath, createC07Ledger } from '../src/main/security/c07-ledger.js'
import { createPlans } from '../src/main/session/plans.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { createModelConfig } from '../src/main/settings/model-config.js'
import { adoptInitialDefaultBusinessWorkspace, createMainPreferencesAndSettingsWiring, ensureInitialDefaultWorkspace } from '../src/main/settings/onboarding-workspace-init.js'
import { claimAndProvisionTrialRootSync } from '../src/main/shell/sage-boot-state.js'
import { createStoreDeepLinkIntake } from '../src/main/shell/store-deeplink-intake.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'
import { ensureSageDirectoriesSync, readActiveProfilePointer } from '../src/profile/paths.js'
import { dismissDesktopBillingFallback, fetchDesktopBillingAccounts, fetchDesktopCloudBilling, selectDesktopBillingAccount, type DesktopMatterLinks, type DesktopMatterList, type DesktopWorkspaceEntry } from '../src/product/app/desktop/client/client.js'
import { confirmDesktopExcelDiff, listDesktopExcelWritebackSnapshots, openDesktopExcelDiff } from '../src/product/app/desktop/composer/excel-diff.js'
import { listDesktopFileCandidates } from '../src/product/app/desktop/composer/files.js'
import { appealStoreRun, applyStoreReviewReplacement, cancelStoreRun, confirmStoreReviewReplacement, estimateStoreSentiment, exportStoreDraft, quoteStoreWorkflow, readStoreDrafts, readStoreWorkflows, startStoreRun, uploadAndQuoteContentReview } from '../src/product/app/desktop/extensions/store-run-client.js'
import { STORE_APPEAL_REASON_MAX_LENGTH, appealOpen, cancelSettlementSummary, chargeText, copyUnlocked, validateAppealInput } from '../src/product/app/desktop/extensions/store-run-contract.js'
import { DeterministicCalculatorCard } from '../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import { createInstanceCredentialController } from '../src/product/app/desktop/settings/instance-credential.js'
import { createModelRoutesController } from '../src/product/app/desktop/settings/model-routes.js'
import { WorkspaceDetailView } from '../src/product/app/desktop/workspace/workspace-detail-view.js'
import { F5_ENTERPRISE_ACCOUNT_ID, F5_PERSONAL_ACCOUNT_ID, F5_PLAN_CODE, F5_RUN_AUDIT_XLSX_ID, F5_RUN_CANCEL_ID, F5_RUN_SENTIMENT_OK_ID, F5_SENTIMENT_DRAFT_ID, buildOoxmlTestWorkbook, createIsolatedF5Sandbox, makeDesktopStoreBearerJwt, makeDeterministicPngBytes, makeMockSafeStorageCipher, readRawBody, scanDirForPlaintext, sha256Prefixed, startF5LocalCommerceMcpServer, startF5LocalLlmAndProbeServer, startF5MockSage20Server, startLoopbackServer, wireF5CommerceAppService, writeJson } from './helpers/wave-f5-local-servers.js'
import { createProtocolStackRig } from './support/wave-f2-mock-llm-rig.js'
import { setSagepackTrustRingForTests } from '../src/main/knowledge/sagepack-trust-ring.js'
import { SAGEPACK_TEST_KEY_V1 } from './helpers/sagepack-trust.js'

const REAL_NODE_FETCH = globalThis.fetch.bind(globalThis)
const cleanups: Array<() => void | Promise<void>> = []
const registerCleanup = (fn: () => void | Promise<void>): void => { cleanups.push(fn) }

async function mountJSDOMReact(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1/' })
  for (const [k, v] of [['window', dom.window], ['document', dom.window.document], ['HTMLElement', dom.window.HTMLElement], ['Node', dom.window.Node], ['IS_REACT_ACT_ENVIRONMENT', true]] as const) {
    vi.stubGlobal(k, v)
  }
  const host = dom.window.document.createElement('div')
  dom.window.document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(node) })
  registerCleanup(() => { act(() => root.unmount()); host.remove(); dom.window.close() })
  for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  return host
}

beforeEach(() => {
  setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])
})

afterEach(async () => {
  globalThis.fetch = REAL_NODE_FETCH
  for (const fn of cleanups.splice(0).reverse()) await fn()
  setSagepackTrustRingForTests(null)
  vi.unstubAllGlobals()
})

describe('Wave F5 (ADR-0702 / TKT-F5-02): Full-Product 8-Scenario Local 127.0.0.1 E2E Suite', () => {
  it('S1: Empty $SAGE_ROOT cold boot -> 01b root owner seal -> 02 onboarding default workspace init -> 03b safeStorage API key & 127.0.0.1 probe -> 03 first streaming turn with 53-seat SOP injection', async () => {
    const env = createIsolatedF5Sandbox('f5-s1-coldboot-', registerCleanup, { emptyColdBoot: true })
    const validKey = 'sk-f5-s1-valid-secret-key-2026'
    const wrongKey = 'sk-f5-s1-wrong-key-401'
    const cipher = makeMockSafeStorageCipher(true)
    const llm = await startF5LocalLlmAndProbeServer(registerCleanup, validKey)

    expect(existsSync(env.root)).toBe(false)
    expect(readRootOwner(env.root, (p) => readFileSync(p, 'utf8'))).toEqual({ state: 'absent' })

    const bootEvents: string[] = []
    let releaseGate!: () => void
    const gateHold = new Promise<void>((resolve) => { releaseGate = resolve })
    const bootPromise = runGatedBootHydrationAndHostStart({
      runRootGate: async () => {
        await gateHold
        ensureSageDirectoriesSync(env.paths)
        mkdirSync(join(env.root, 'sessions'), { recursive: true, mode: 0o700 })
        mkdirSync(join(env.root, 'data', 'business-matter'), { recursive: true, mode: 0o700 })
        const written = writeRootOwner({
          canonicalRoot: env.root, mode: 'trial', identity: 'device:f5-s1-cold-boot-owner',
          existing: readRootOwner(env.root, (p) => readFileSync(p, 'utf8')),
          ports: { sealIdentity: (plain) => cipher.encryptString(plain).toString('base64') },
          now: () => '2026-12-21T05:00:00.000Z',
        })
        expect(written.state).toBe('written')
        bootEvents.push('01b-root-owner-sealed')
        return true
      },
      hydrateHostOnBoot: async () => { bootEvents.push('hydrateHostOnBoot'); return { hydrated: 0 } },
      startHost: async () => { bootEvents.push('host.start'); return { started: true } },
    })
    await new Promise((r) => setTimeout(r, 15))
    expect(bootEvents).toEqual([])
    releaseGate()
    expect((await bootPromise).state).toBe('started')
    expect(bootEvents).toEqual(['01b-root-owner-sealed', 'hydrateHostOnBoot', 'host.start'])

    const ownerDisk = readRootOwner(env.root, (p) => readFileSync(p, 'utf8'))
    if (ownerDisk.state !== 'valid') throw new Error('expected valid root owner')
    expect(statSync(rootOwnerPath(env.root)).mode & 0o777).toBe(0o600)
    expect(readFileSync(rootOwnerPath(env.root), 'utf8')).not.toContain('device:f5-s1-cold-boot-owner')
    expect(verifyRootOwnerSeal(ownerDisk.owner, (s) => cipher.decryptString(Buffer.from(s, 'base64')))).toEqual({
      ok: true, identity: 'device:f5-s1-cold-boot-owner',
    })

    const vault = createTokenVault({ mintSessionRef: () => 'sess-f5-s1' })
    const adoptedWorkspaces: Array<{ workspaceId: string; path: string; title: string }> = []
    const readWorkspaces = async () => ({ state: 'read' as const, entries: adoptedWorkspaces, order: adoptedWorkspaces.map((w) => w.workspaceId), frames: 1, unapplied: 0 })
    const { settingsWiring } = createMainPreferencesAndSettingsWiring({
      paths: env.paths,
      nativeTheme: { shouldUseDarkColors: false, themeSource: 'system' },
      onRebindQuickLaunch: () => undefined,
      onOnboardingCompleted: () => ensureInitialDefaultWorkspace({
        readWorkspaces,
        adoptDefaultWorkspace: () => adoptInitialDefaultBusinessWorkspace({
          documentsDir: env.documentsDir, paths: env.paths, trialActive: true, env: {}, protectedRoots: [env.root], readWorkspaces,
          callBridge: async (endpoint, payload) => {
            if (endpoint !== 'workspace/create') return { ok: false, code: 'unsupported' }
            const entry = { workspaceId: 'ws-s1-default', path: (payload?.[0] as { path: string }).path, title: '默认工作区' }
            adoptedWorkspaces.push(entry)
            return { ok: true, result: { workspace: entry } }
          },
        }),
      }),
    })
    const providers = createSageAppServiceProviders({
      vault,
      adapter: { startLogin: async () => ({ ok: false, code: 'unused' }), refreshSession: async () => ({ ok: false, code: 'unused' }), revokeSession: async () => undefined } as never,
      viewState: { status: 'ready', message: 'ok', retryable: true },
      callerBinding: { origin: 'dsh-app://app', correlation: 'f5-s1', sessionRef: 'sess-f5-s1' },
      trialActive: true,
      provisionTrialRoot: (now) => claimAndProvisionTrialRootSync(env.paths, now),
      sagePaths: env.paths,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }),
      settings: settingsWiring.settings, settingsSave: settingsWiring.settingsSave, onboarding: settingsWiring.onboarding,
    })

    const loginRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/login?mode=trial', { method: 'GET' }), { callerBinding: { origin: 'dsh-app://app', correlation: 'f5-s1-login' }, providers })
    expect(loginRes.status).toBe(202)
    expect(existsSync(env.paths.trialOrganizationPolicyFile)).toBe(true)

    const onboardRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ family: 'onboarding', patch: { completed: true, step: 3, roleTitle: '北美跨境运营负责人', markets: ['美国'], channels: ['Amazon'], categories: ['家用小家电'] } }),
      }),
      { callerBinding: { origin: 'dsh-app://app', correlation: 'f5-s1-onboard', sessionRef: vault.identitySession()!.sessionRef }, providers },
    )
    expect(onboardRes.status).toBe(200)
    expect(adoptedWorkspaces).toHaveLength(1)
    expect(adoptedWorkspaces[0]!.path.startsWith(env.documentsDir)).toBe(true)
    expect(existsSync(adoptedWorkspaces[0]!.path)).toBe(true)

    const { sealedStore } = createMainSealedCredentialWiring({
      sageRoot: env.root, harnessHome: env.paths.harnessHome, cipher,
      callBridge: async () => ({ ok: true, result: { saved: true } }),
      identitySession: () => vault.identitySession(),
    })
    const credentialsPort = createCredentials(async () => ({ ok: true, result: { saved: true } }), () => vault.identitySession(), { sealedStore, harnessHome: env.paths.harnessHome })
    const modelRoutesPort = createModelConfig(async () => ({ ok: false, code: 'bridge-offline' }), () => vault.identitySession(), () => '2026-12-21T05:01:00.000Z', {
      sealedStore, baseUrlOverrides: { 'deepseek-official': llm.baseUrl }, probeTimeoutMs: 5_000, allowLoopbackProbe: true,
    })
    const probeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (url === '/.sage/credentials') return Response.json(await credentialsPort(body as never))
      if (url === '/.sage/model-config') return Response.json(await modelRoutesPort(body as never))
      return Response.json({ state: 'refused' }, { status: 404 })
    }
    const credCtrl = createInstanceCredentialController(probeFetch)
    const routesCtrl = createModelRoutesController(probeFetch)
    expect((await credCtrl.save(wrongKey)).kind).toBe('saved')
    expect(await routesCtrl.testConnection('deepseek-official')).toMatchObject({ kind: 'tested', test: { state: 'auth_failed' } })
    expect((await credCtrl.save(validKey)).kind).toBe('saved')
    expect(await routesCtrl.testConnection('deepseek-official')).toMatchObject({ kind: 'tested', test: { state: 'ok' } })
    expect(llm.probeHits.map((h) => h.status)).toEqual([401, 200])
    expect(scanDirForPlaintext(env.root, validKey)).toEqual([])
    expect(scanDirForPlaintext(env.root, wrongKey)).toEqual([])

    const unavailableCred = createMainSealedCredentialWiring({ sageRoot: env.root, harnessHome: env.paths.harnessHome, cipher: makeMockSafeStorageCipher(false), callBridge: async () => ({ ok: true, result: {} }), identitySession: () => vault.identitySession() })
    expect(await unavailableCred.credentialsPort({ action: 'set', name: 'DEEPSEEK_API_KEY', value: validKey })).toEqual({ state: 'refused', code: 'safe-storage-unavailable', retryable: false })

    expect(ALL_53_SEAT_IDS).toHaveLength(53)
    for (const seatId of ALL_53_SEAT_IDS) {
      const built = buildBuiltinSeatPromptAssembly(SEAT_DUTY_SLOT_CATALOG[seatId]!)
      expect(built.seatSopLines[0]).toContain(`席位 DutySlot 职责边界与执行 SOP（${seatId}`)
      expect(built.seatSopLines[0]).toContain('INDETERMINATE_MISSING_INPUT')
    }
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:f5-s1'], registerCleanup })
    expect((await rig.postSessionSendHttp({ matterRef: 'matter:f5-s1', clientRequestId: 'cid-f5-s1-turn1', agentPreset: 'agt-005', text: '请对德国站 SYN0000101 首批促销毛利底线做独立内控复核' })).status).toBe(200)
    await rig.waitForAllHostTurns()
    expect(llm.requestCount()).toBe(1)
    const userPrompt = llm.requests[0]!.messages.find((m) => m.role === 'user')!.content
    expect(llm.requests[0]!.system).toContain('你是「守衡」，岗位是「内控审计与独立复核」')
    expect(userPrompt).toContain('席位 DutySlot 职责边界与执行 SOP（AGT-005 · 守衡 · 内控审计与独立复核）')
    expect(userPrompt).toContain('已声明≠已加载')
    expect((await rig.sessionChannel.read({ matterRef: 'matter:f5-s1' })).reply.text).toContain('SYN0000101')
  })

  it('S2: In-session real invocation of A08f 4 cross-border deterministic calculators over 127.0.0.1 MCP JSON-RPC (exact decimal output + missing-parameter honest abstain)', async () => {
    const env = createIsolatedF5Sandbox('f5-s2-calcs-', registerCleanup)
    const llm = await startF5LocalLlmAndProbeServer(registerCleanup)
    const commerceMcp = await startF5LocalCommerceMcpServer(registerCleanup)

    const mountedTools: string[] = []
    const installer = await installHardenedMcpConnectors(
      {
        get: (name: string) =>
          name === 'credentials' ? { describe: async (ref: string) => ({ configured: false, source: null, writable: true, ref }), resolve: async () => undefined }
          : name === 'tools' ? { register: (def: { name: string }) => { mountedTools.push(def.name); return () => undefined } }
          : undefined,
        provide: () => undefined,
      },
      {
        sageRoot: env.root, allowPrivateNetwork: true,
        rows: [{ id: 'mcp-client-sage-commerce-operators', config: { transport: 'streamable-http', serverName: 'sage-commerce-operators', url: commerceMcp.mcpUrl } }],
        toolDefinitionFactory: (_ctx, spec) => ({ name: spec.name }),
      },
    )
    registerCleanup(() => installer.dispose())
    expect(installer.failures).toEqual([])
    expect(mountedTools).toEqual(expect.arrayContaining([
      'mcp__sage-commerce-operators__gross_margin_breakeven_roas',
      'mcp__sage-commerce-operators__first_leg_dimensional_freight',
      'mcp__sage-commerce-operators__listing_compliance_threshold',
      'mcp__sage-commerce-operators__tiered_1688_procurement_quote',
    ]))

    const callCalcHttp = async (name: string, args: Record<string, unknown>) => {
      const res = await REAL_NODE_FETCH(commerceMcp.mcpUrl, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: `s2-${name}`, method: 'tools/call', params: { name, arguments: args } }),
      })
      const rpc = (await res.json()) as { result: { content: Array<{ text: string }> } }
      return JSON.parse(rpc.result.content[0]!.text) as
        | { ok: true; invocation: DeterministicCalculatorInvocation; missing_inputs: readonly string[] }
        | { ok: false; code: string }
    }

    const invocations: DeterministicCalculatorInvocation[] = []
    let freehandRefusedCode = ''
    llm.setAsyncReplyResolver(async () => {
      const margin = await callCalcHttp('gross_margin_breakeven_roas', {
        currency: 'USD', unit_declarations: { quantity_unit: 'piece' },
        inputs: { selling_price: '29.99', landed_cogs: '6.50', platform_referral_fee: '4.50', fulfillment_fee: '5.20', return_reserve: '1.20', min_target_margin_pct: '20' },
      })
      const freight = await callCalcHttp('first_leg_dimensional_freight', {
        currency: 'USD', unit_declarations: { length_unit: 'cm', weight_unit: 'kg', quantity_unit: 'carton' },
        inputs: { carton_length: '50', carton_width: '40', carton_height: '30', actual_weight_per_carton: '8', carton_count: 10, dimensional_divisor: '6000', rate_tiers: [{ min_weight: '0', max_weight: '200', rate_per_unit_weight: '1.50' }] },
      })
      const compliance = await callCalcHttp('listing_compliance_threshold', {
        currency: 'USD', unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
        inputs: { marketplace: 'US', package_length: '40', package_width: '25', package_height: '15', package_weight: '2.5', max_allowed_longest_side: '45', max_allowed_length_plus_girth: '165', max_allowed_weight: '9', title_char_length: 120, max_allowed_title_chars: 200 },
      })
      const quote1688 = await callCalcHttp('tiered_1688_procurement_quote', {
        currency: 'CNY', unit_declarations: { quantity_unit: 'piece' },
        inputs: { order_qty: 500, moq: 200, mold_or_setup_fee: '1000', domestic_freight_fee: '300', price_brackets: [{ min_qty: 200, max_qty: 999, unit_price: '18.50' }] },
      })
      const abstain = await callCalcHttp('gross_margin_breakeven_roas', {
        currency: 'EUR', unit_declarations: { quantity_unit: 'piece' }, inputs: { selling_price: '39.90' },
      })
      const refused = await callCalcHttp('gross_margin_breakeven_roas', {
        currency: 'USD', llm_freehand_arithmetic_allowed: true, unit_declarations: { quantity_unit: 'piece' }, inputs: { selling_price: '29.99' },
      })
      if (!refused.ok) freehandRefusedCode = refused.code
      for (const item of [margin, freight, compliance, quote1688, abstain]) {
        if (!item.ok) throw new Error(`calculator failed: ${item.code}`)
        invocations.push(item.invocation)
      }
      const mOut = (margin.ok ? margin.invocation.outputs : null) as MarginRoasOutputs
      return `SYN0000101 四项核算直出：净毛利 USD ${mOut.gross_profit_before_ad}，保本 ROAS ${mOut.breakeven_roas}；缺参项返回 INDETERMINATE_MISSING_INPUT。`
    })

    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:f5-s2'], registerCleanup })
    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:f5-s2', clientRequestId: 'cid-f5-s2-calcs', agentPreset: 'agt-016',
      text: '请对 SYN0000101 执行四项跨境确定性核算，并对缺少成本参数的欧元站如实弃权',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()

    expect(commerceMcp.toolCalls).toHaveLength(6)
    expect(freehandRefusedCode).toBe('LLM_FREEHAND_ARITHMETIC_FORBIDDEN')
    const [mInv, fInv, cInv, pInv, abstainInv] = invocations as [
      DeterministicCalculatorInvocation, DeterministicCalculatorInvocation,
      DeterministicCalculatorInvocation, DeterministicCalculatorInvocation, DeterministicCalculatorInvocation,
    ]
    expect(mInv.outputs as MarginRoasOutputs).toEqual({ gross_profit_before_ad: '12.59', gross_profit_minor_units: 1259, gross_margin_pct: '41.9807', breakeven_roas: '2.3820', meets_target_margin: true })
    expect(fInv.outputs as DimFreightOutputs).toMatchObject({ dimensional_weight_per_carton: '10.0000', chargeable_weight_per_carton: '10.0000', total_chargeable_weight: '100.0000', applied_rate_per_unit: '1.50', total_freight_amount: '150.00', total_freight_minor_units: 15000 })
    expect(cInv.outputs as ListingComplianceOutputs).toEqual({ computed_length_plus_girth: '120.0', max_dimension_exceeded: false, weight_exceeded: false, title_length_exceeded: false, compliance_passed: true, breached_rules: [] })
    expect(pInv.outputs as Procurement1688Outputs).toEqual({ moq_satisfied: true, applied_unit_price: '18.50', subtotal_amount: '9250.00', total_quote_amount: '10550.00', total_quote_minor_units: 1055000, landed_unit_cost: '21.1000' })
    expect(abstainInv.verdict).toBe('INDETERMINATE_MISSING_INPUT')
    expect(abstainInv.outputs).toBeNull()
    expect(abstainInv.missing_fields).toEqual(expect.arrayContaining(['landed_cogs', 'platform_referral_fee', 'fulfillment_fee']))

    const cardDom = await mountJSDOMReact(createElement(DeterministicCalculatorCard, { card: { skuRef: 'SYN0000101', invocations } }))
    expect(cardDom.textContent).toContain('4 项已直出')
    expect(cardDom.textContent).toContain('1 项缺参弃权')
    expect(cardDom.textContent).toContain('无法计算 · 缺少必填依据（不编造默认估算值）')
  })

  it('S3: A06 edit/delete plan steps -> 3-expert real parallel HTTP SSE Fan-out -> x-sage-client-request-id network-failure retry idempotency', async () => {
    const env = createIsolatedF5Sandbox('f5-s3-plan-fanout-', registerCleanup)
    const llm = await startF5LocalLlmAndProbeServer(registerCleanup)
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:f5-s3-plan', 'matter:f5-s3-fanout', 'matter:f5-s3-idemp'], registerCleanup })

    let seq = 0
    const confirmations = createActionConfirmationStore({ now: () => '2026-12-21T05:10:00.000Z', nextId: () => `cf-s3-${String(++seq)}` })
    const plans = createPlans({ filePath: join(env.root, DATA_FILES.mattersPlans), now: () => `2026-12-21T05:10:0${String(++seq)}.000Z`, nextId: () => `plan-s3-${String(++seq)}`, premises: () => ({ state: 'read', environmentRef: 'ws-de', environmentPresent: true, reason: null }), confirmations: { store: confirmations, facts: () => ({ environmentRef: 'ws-de' }) } })
    const created = plans.create({ matterRef: 'matter:f5-s3-plan', title: 'SYN0000101 初稿（STALE_TITLE_SENTINEL）', steps: ['核查德国海外仓可售天数', '被删除步骤：全量未审外呼（DELETED_STEP_S3_SENTINEL）', '测算广告预算（旧约束 STALE_CONSTRAINT_S3_SENTINEL）', '复核欧盟详情页宣称合规'] })
    if (created.state !== 'ok') throw new Error('plan create failed')
    expect(plans.update({ planId: created.planId, title: 'SYN0000101 德国站定稿执行计划', steps: [{ title: '核查德国海外仓可售天数', expertId: 'AGT-016', constraint: 'DOS < 14 天禁止扩量' }, { title: '复核欧盟详情页宣称合规', expertId: 'AGT-044', constraint: '零绝对化疗效承诺' }, { title: '测算含 19% VAT 净毛利广告预算', expertId: 'AGT-003', constraint: '净利率 >= 15%' }] }).state).toBe('ok')
    expect(plans.accept({ planId: created.planId }).state).toBe('ok')
    expect((await rig.postSessionSendHttp({ matterRef: 'matter:f5-s3-plan', clientRequestId: 'cid-f5-s3-plan-1', text: '按已确认定稿计划启动首轮汇总' })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const planReq = llm.requests[0]!
    expect(planReq.rawBody).toContain('<sage_accepted_plan')
    expect(planReq.rawBody).toContain('DOS < 14 天禁止扩量')
    expect(planReq.rawBody).not.toContain('DELETED_STEP_S3_SENTINEL')
    expect(planReq.rawBody).not.toContain('STALE_CONSTRAINT_S3_SENTINEL')

    llm.setStreamDelayMs(180)
    llm.setReplyResolver((req) => {
      const joined = req.messages.map((m) => m.content).join('\n')
      if (joined.includes('fan-out:AGT-032')) return JSON.stringify({ summary: 'ROAS 3.9 建议扩量', recommendation: 'scale_up', proposedBudgetDeltaPct: 25 })
      if (joined.includes('fan-out:AGT-016')) return JSON.stringify({ summary: '可售 9.5 天建议控量', recommendation: 'throttle_down', dosDays: 9.5, minSafeDosDays: 14 })
      return JSON.stringify({ summary: '欧盟宣称核查通过', recommendation: 'hold', p0ComplianceVeto: false })
    })
    const beforeFanout = llm.requestCount(), t0 = performance.now()
    const fanout = await rig.satellites.expertFanOut.run({ matterRef: 'matter:f5-s3-fanout', workspaceRoot: env.workspaceRoot, lanes: [{ branchId: 'b1', seatId: 'AGT-032', objective: 'SYN0000101 广告扩量测算', domain: 'ad_growth' }, { branchId: 'b2', seatId: 'AGT-016', objective: 'SYN0000101 库存周转核查', domain: 'supply_inventory' }, { branchId: 'b3', seatId: 'AGT-044', objective: 'SYN0000101 欧盟合规审查', domain: 'creative_compliance' }] })
    const elapsedMs = performance.now() - t0
    if (!fanout.ok) throw new Error('fanout failed')
    expect(llm.requestCount() - beforeFanout).toBe(3)
    expect(elapsedMs).toBeLessThan(360)
    expect(fanout.branches.map((b) => b.state)).toEqual(['succeeded', 'succeeded', 'succeeded'])
    expect(fanout.overallDecision).toBe('BLOCKED_BY_CONFLICT')

    llm.setStreamDelayMs(45)
    let holdGatewayResponse = true
    const gateway = await startLoopbackServer(registerCleanup, async (req, res) => {
      const payload = JSON.parse((await readRawBody(req)).toString('utf8')) as { matterRef: string; text: string }
      const out = await rig.postSessionSendHttp({ matterRef: payload.matterRef, clientRequestId: String(req.headers['x-sage-client-request-id'] ?? ''), agentPreset: 'agt-005', text: payload.text })
      if (holdGatewayResponse) { holdGatewayResponse = false; await new Promise((r) => setTimeout(r, 80)); if (res.destroyed) return }
      writeJson(res, out.status, out.body)
    })
    const countBeforeIdemp = llm.requestCount(), dropAbort = new AbortController()
    setTimeout(() => dropAbort.abort(), 15)
    await expect(REAL_NODE_FETCH(`${gateway.baseUrl}/session-send`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sage-client-request-id': 'cid-f5-s3-netdrop-001' }, body: JSON.stringify({ matterRef: 'matter:f5-s3-idemp', text: '网络抖动重试幂等核算 SYN0000101' }), signal: dropAbort.signal })).rejects.toThrow()
    const [retry1, retry2] = await Promise.all([
      REAL_NODE_FETCH(`${gateway.baseUrl}/session-send`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sage-client-request-id': 'cid-f5-s3-netdrop-001' }, body: JSON.stringify({ matterRef: 'matter:f5-s3-idemp', text: '网络抖动重试幂等核算 SYN0000101' }) }).then((r) => r.json() as Promise<Record<string, unknown>>),
      rig.postSessionSendHttp({ matterRef: 'matter:f5-s3-idemp', clientRequestId: 'cid-f5-s3-netdrop-001', agentPreset: 'agt-005', text: '网络抖动重试幂等核算 SYN0000101' }).then((r) => r.body),
    ])
    const reopened = createSessionSendIdempotencyLedger({ storageDir: join(env.root, 'sessions'), now: () => '2026-12-21T05:12:00.000Z' })
    registerCleanup(() => reopened.close())
    const retryAfterReopen = await rig.postSessionSendHttp({ matterRef: 'matter:f5-s3-idemp', clientRequestId: 'cid-f5-s3-netdrop-001', agentPreset: 'agt-005', text: '网络抖动重试幂等核算 SYN0000101', idempotencyLedger: reopened })
    await rig.waitForAllHostTurns()
    expect(retry1.state).toBe('accepted')
    expect(retry2).toEqual(retry1)
    expect(retryAfterReopen.body).toEqual(retry1)
    expect(llm.requestCount() - countBeforeIdemp).toBe(1)
  })

  it('S4: X-Billing-Account multi-account switch & revoked auto-fallback -> user-sentiment-analysis <30 reviews unbilled (0 credits) & reviewed_ready 3-file deliverable in bound workspace', async () => {
    const env = createIsolatedF5Sandbox('f5-s4-sentiment-', registerCleanup)
    const bearerJwt = makeDesktopStoreBearerJwt()
    const sage20 = await startF5MockSage20Server(registerCleanup, { bearerJwt })
    const wired = wireF5CommerceAppService({ sageRoot: env.root, workspaceRoot: env.workspaceRoot, bearerJwt, localBase: sage20.baseUrl, correlation: 'f5:s4', realFetch: REAL_NODE_FETCH })
    vi.stubGlobal('fetch', vi.fn(wired.routeFetch))

    expect((await fetchDesktopBillingAccounts()).kind).toBe('read')
    expect((await selectDesktopBillingAccount({ accountId: F5_PERSONAL_ACCOUNT_ID, confirmInitial: true })).ok).toBe(true)
    expect((await selectDesktopBillingAccount({ accountId: F5_ENTERPRISE_ACCOUNT_ID })).ok).toBe(true)
    expect(createBillingAccountStore({ sageRoot: env.root, resolveOwner: () => ownerIdentityFromVault(wired.vault) }).activeAccountId()).toBe(F5_ENTERPRISE_ACCOUNT_ID)

    sage20.state.seenBillingHeaders.length = 0
    const entBilling = await fetchDesktopCloudBilling()
    expect(entBilling.kind === 'read' ? entBilling.snapshot.credits.available : '').toBe('6400')
    expect(sage20.state.seenBillingHeaders.find((h) => h.path === '/api/desktop/billing')?.account).toBe(F5_ENTERPRISE_ACCOUNT_ID)

    sage20.state.enterpriseDisabled = true
    sage20.state.seenBillingHeaders.length = 0
    expect((await readStoreWorkflows()).state).toBe('read')
    expect(sage20.state.seenBillingHeaders.filter((h) => h.path === '/api/desktop/store/workflows').map((h) => h.account)).toEqual([
      F5_ENTERPRISE_ACCOUNT_ID, F5_PERSONAL_ACCOUNT_ID,
    ])
    const fallbackProj = await fetchDesktopBillingAccounts()
    expect(fallbackProj.kind === 'read' ? fallbackProj.projection.accountState : '').toBe('fallback_personal')
    expect(fallbackProj.kind === 'read' ? fallbackProj.projection.activeBillingAccountId : '').toBe(F5_PERSONAL_ACCOUNT_ID)
    expect((await dismissDesktopBillingFallback()).ok).toBe(true)

    expect(await estimateStoreSentiment(SYNTHETIC_BENCHMARK_URL, 30)).toEqual({
      state: 'read', data: { state: 'ok', estimatedReviews: 18, tier: 'insufficient', suggest90Days: true },
    })
    expect((await quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: SYNTHETIC_BENCHMARK_URL, days: 30 })).state).toBe('read')
    const sub30Run = await startStoreRun('QS430')
    if (sub30Run.state !== 'read') throw new Error('expected sub30 run')
    expect(sub30Run.data).toMatchObject({ charged: 0, reserved: 0, releasedCredits: 200, sampleTier: 'insufficient', failureCode: 'SAMPLE_INSUFFICIENT' })
    expect(chargeText(sub30Run.data)).toBe('未计费')
    expect(sage20.state.personalCredits).toBe(1280)

    expect((await quoteStoreWorkflow({ workflow: 'user-sentiment-analysis', productRef: SYNTHETIC_BENCHMARK_URL, days: 90 })).state).toBe('read')
    expect((await startStoreRun('QS490')).state).toBe('read')
    expect(sage20.state.personalCredits).toBe(1080)

    const lockedDrafts = await readStoreDrafts(F5_RUN_SENTIMENT_OK_ID)
    if (lockedDrafts.state !== 'read') throw new Error('drafts read failed')
    expect(copyUnlocked(lockedDrafts.data.drafts[0]!)).toBe(false)
    expect(await exportStoreDraft(F5_SENTIMENT_DRAFT_ID, 'export')).toEqual({ state: 'refused', code: 'REVIEW_REQUIRED' })

    sage20.state.draftState = 'reviewed_ready'
    const unlockedDrafts = await readStoreDrafts(F5_RUN_SENTIMENT_OK_ID)
    if (unlockedDrafts.state !== 'read') throw new Error('unlocked drafts read failed')
    expect(copyUnlocked(unlockedDrafts.data.drafts[0]!)).toBe(true)
    const exportedDraft = await exportStoreDraft(F5_SENTIMENT_DRAFT_ID, 'export')
    if (exportedDraft.state !== 'read' || exportedDraft.data.workspaceFile === null) throw new Error('draft export failed')

    const runDir = join(env.workspaceRoot, 'deliverables', F5_RUN_SENTIMENT_OK_ID)
    expect(readdirSync(runDir).sort()).toEqual(['reviews.csv', 'sentiment-report.md', 'topic-coding.csv'])
    expect(readFileSync(join(runDir, 'sentiment-report.md'), 'utf8')).toBe(sage20.payloads.reportMd)
    expect(readFileSync(join(runDir, 'reviews.csv'), 'utf8')).toBe(`\ufeff${sage20.payloads.reviewsCsv}`)
    expect(readFileSync(join(runDir, 'topic-coding.csv'), 'utf8')).toBe(`\ufeff${sage20.payloads.topicsCsv}`)
    expect(readFileSync(join(env.workspaceRoot, exportedDraft.data.workspaceFile.relativePath), 'utf8')).toBe(sage20.payloads.reviewedDraftMd)
    expect((await listDesktopFileCandidates(env.workspaceRoot, `deliverables/${F5_RUN_SENTIMENT_OK_ID}`)).state).toBe('read')
  })

  it('S5: content-review /files multipart binary upload -> generalized quote -> /cancel partial reservation refund & full .xlsx audit summary + A09 1000-char appeal -> A10b', async () => {
    const env = createIsolatedF5Sandbox('f5-s5-content-review-', registerCleanup)
    const bearerJwt = makeDesktopStoreBearerJwt()
    const copyFile = join(env.workspaceRoot, 'listing-copy.md')
    const initialCopy = '# Blender Pro\n- 100% 临床零菌保障\n- Quiet blade\n'
    writeFileSync(copyFile, initialCopy, 'utf8')
    const rev0 = computeDocumentRevisionId(initialCopy)

    const pngInputsDir = join(env.baseDir, 'png-inputs')
    mkdirSync(pngInputsDir, { recursive: true })
    const pngBlobs = [
      { name: 'claim-1.png', bytes: makeDeterministicPngBytes(1200, 13) },
      { name: 'blank-2.png', bytes: makeDeterministicPngBytes(380, 29) },
      { name: 'spec-3.png', bytes: makeDeterministicPngBytes(520, 47) },
    ].map((s) => {
      const p = join(pngInputsDir, s.name)
      writeFileSync(p, s.bytes)
      const buf = readFileSync(p)
      return { name: s.name, size: buf.byteLength, expectedBytes: Buffer.from(buf), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }
    })

    const sage20 = await startF5MockSage20Server(registerCleanup, { bearerJwt, copyInitialRevisionId: rev0 })
    const wired = wireF5CommerceAppService({ sageRoot: env.root, workspaceRoot: env.workspaceRoot, bearerJwt, localBase: sage20.baseUrl, correlation: 'f5:s5', realFetch: REAL_NODE_FETCH })
    vi.stubGlobal('fetch', vi.fn(wired.routeFetch))
    expect((await fetchDesktopBillingAccounts()).kind).toBe('read')
    expect((await selectDesktopBillingAccount({ accountId: F5_PERSONAL_ACCOUNT_ID, confirmInitial: true })).ok).toBe(true)

    const upQuote = await uploadAndQuoteContentReview({ category: '家用小家电', files: pngBlobs })
    if (upQuote.state !== 'read') throw new Error(`multipart upload + quote failed: ${upQuote.code}`)
    expect(sage20.state.uploadedFiles).toHaveLength(3)
    for (let i = 0; i < 3; i += 1) {
      expect(sage20.state.uploadedFiles[i]?.purpose).toBe('input')
      expect(sage20.state.uploadedFiles[i]?.bytes.equals(pngBlobs[i]!.expectedBytes)).toBe(true)
    }

    const fiveIds = ['1', '2', '3', '4', '5'].map((n) => `f5555555-5555-4555-8555-00000000000${n}`)
    expect((await quoteStoreWorkflow({ workflow: 'industrial-content-audit', category: '家用小家电', fileIds: fiveIds, imageCount: 5 })).state).toBe('read')
    expect((await startStoreRun('QS5CNL5')).state).toBe('read')
    const cancelled = await cancelStoreRun(F5_RUN_CANCEL_ID)
    if (cancelled.state !== 'read') throw new Error('cancel failed')
    expect(cancelSettlementSummary(cancelled.data)).toEqual({
      deliveredCount: 2, chargedCredits: 20, releasedCredits: 30, headline: '已取消 · 交付 2 张 · 未审预留已退回',
    })

    expect((await startStoreRun(upQuote.data.quote.quoteId)).state).toBe('read')
    const xlsxPath = join(env.workspaceRoot, 'deliverables', F5_RUN_AUDIT_XLSX_ID, `audit-summary-${F5_RUN_AUDIT_XLSX_ID}.xlsx`)
    expect(existsSync(xlsxPath)).toBe(true)
    const xlsxBuf = readFileSync(xlsxPath)
    expect(Object.keys(unzipSync(new Uint8Array(xlsxBuf)))).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']))
    const parsedWb = readXlsxWorkbook(xlsxBuf)
    expect(parsedWb.state).toBe('read')
    if (parsedWb.state === 'read') {
      expect([...parsedWb.sheets[0]!.cells.values()].map((c) => c.value)).toEqual(expect.arrayContaining(['不符合', '无法判断·未计费', '符合', 'CLAIM-STERILE-02']))
    }

    const stagedRep = await applyStoreReviewReplacement({
      runId: F5_RUN_AUDIT_XLSX_ID, proposalId: 'u1-1', filePath: 'listing-copy.md', revisionId: rev0,
      replacementText: '食品接触级易洗材质', ruleCitation: 'CLAIM-STERILE-02',
      occurrenceRefs: [{ filePath: 'listing-copy.md', revisionId: rev0, startLine: 2, endLine: 2, exactQuote: '100% 临床零菌保障' }],
    })
    if (stagedRep.state !== 'read') throw new Error('stage replacement failed')
    expect((await confirmStoreReviewReplacement(stagedRep.data.draftId, rev0)).state).toBe('read')
    expect(readFileSync(copyFile, 'utf8')).toContain('食品接触级易洗材质')

    expect(STORE_APPEAL_REASON_MAX_LENGTH).toBe(1000)
    const over1001 = '申'.repeat(1001)
    expect(validateAppealInput({ reason: over1001, item: '判定偏差' }).ok).toBe(false)
    expect(await appealStoreRun(F5_RUN_AUDIT_XLSX_ID, over1001, { item: '判定偏差', units: ['1'] })).toEqual({ state: 'refused', code: 'INPUT_INVALID' })
    expect(sage20.state.appealHits).toBe(0)

    const exact1000 = `SYN0000101-${'核'.repeat(989)}`
    expect(exact1000).toHaveLength(1000)
    const appealed = await appealStoreRun(F5_RUN_AUDIT_XLSX_ID, exact1000, { item: '判定偏差', units: ['1'] })
    expect(sage20.state.appealHits).toBe(1)
    if (appealed.state !== 'read') throw new Error('1000-char appeal failed')
    expect(appealed.data).toMatchObject({ appealStatus: 'appealing', canAppeal: false, canAccept: false, appeal: { number: 'A500000001', state: 'open', reason: exact1000 } })
    expect(appealOpen(appealed.data, new Date('2026-12-21T05:00:00Z'))).toBe(false)
  })

  it('S6: sage://store/access-plan preview zero-byte write -> /artifacts/<slug> Ed25519/SHA-256 mount of 6 asset classes -> mounted SKILL.md on-demand turn -> 4-state AccessReceipt', async () => {
    const env = createIsolatedF5Sandbox('f5-s6-accessplan-', registerCleanup)
    const activeGen = 'sage-shell-gen-f5-s6'
    mkdirSync(join(env.paths.generationsDir, activeGen), { recursive: true, mode: 0o700 })
    writeFileSync(join(env.paths.generationsDir, activeGen, 'package.json'), JSON.stringify({ name: 'sage-shell-profile', dependencies: {} }), { mode: 0o600 })
    const pointerBefore = `${JSON.stringify({ schemaVersion: 1, generation: activeGen, manifestSha256: 'c'.repeat(64), activatedAt: '2026-12-21T00:00:00.000Z' }, null, 2)}\n`
    writeFileSync(env.paths.activeProfileFile, pointerBefore, { mode: 0o600 })

    const bearerJwt = makeDesktopStoreBearerJwt()
    const sage20 = await startF5MockSage20Server(registerCleanup, { bearerJwt })
    const ledger = openLedgerSqliteStore({ sageRoot: env.paths.root, knownSecrets: [bearerJwt] })
    registerCleanup(() => ledger.close())
    const guardQueue = createAccessPlanReceiptQueue({ sageRoot: env.paths.root, reportReceipt: async () => ({ state: 'refused', code: 'offline' }) })
    let seq = 0
    const playbookStore = createPlaybookStore({
      filePath: join(env.paths.root, DATA_FILES.playbooksPlaybooks), runsFilePath: join(env.paths.root, DATA_FILES.playbooksRuns),
      now: () => '2026-12-21T04:30:00.000Z', nextId: () => `pb-s6-${String(++seq)}`, isRunBlocked: (pb) => guardQueue.isPlaybookBlocked(pb),
    })
    const automationStore = createAutomationStore({
      definitionsFile: join(env.paths.root, DATA_FILES.automationDefinitions), runsFile: join(env.paths.root, DATA_FILES.automationRuns),
      now: () => '2026-12-21T04:30:00.000Z', nextId: () => `auto-s6-${String(++seq)}`, randomKey: () => Buffer.alloc(32, 0x56),
      checkAccessPlanBlock: (def) => guardQueue.isAutomationBlocked(def),
    })
    const connectorRegistry = createConnectorRegistry({ sageRoot: env.paths.root, vault: createConnectorSecretVault({ sageRoot: env.paths.root, cipher: null }) })

    const deepLinkIntake = createStoreDeepLinkIntake({ isPackaged: false, ledgerStore: ledger, nowMs: () => 1_766_290_000_000 })
    expect(deepLinkIntake.acceptUrl(`sage://store/access-plan?code=${F5_PLAN_CODE}&token=leak`, 'open-url').accepted).toBe(false)
    expect(deepLinkIntake.acceptUrl(`sage://store/access-plan?code=${F5_PLAN_CODE}`, 'open-url').accepted).toBe(true)
    const consumedCode = deepLinkIntake.consumePendingTrigger()!.planCode
    expect(consumedCode).toBe(F5_PLAN_CODE)

    const baseWired = wireF5CommerceAppService({ sageRoot: env.paths.root, bearerJwt, localBase: sage20.baseUrl, correlation: 'f5:s6-init', realFetch: REAL_NODE_FETCH })
    const accessPlanHandlers = createMainAccessPlanSessionHandlers({
      paths: env.paths, hostInstanceId: 'sage-f5-s6-host', hostVersion: '0.2.12', isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
      vault: baseWired.vault, rootEligibility: baseWired.rootEligibility, connectorRegistry, playbookStore, automationStore,
      fetchImpl: baseWired.forwardFetch, ledgerStore: ledger, nowMs: () => Date.parse('2026-12-21T04:30:00.000Z'),
      supplementalSpecsForPlan: () => ({
        connectors: {
          'public-review-collector-service': {
            displayName: 'Public Review Collector',
            url: 'https://mcp.example.test/public-review-collector',
            authorizedAndActive: false,
          },
          'storefront-readonly-connector': {
            displayName: 'Storefront Readonly Connector',
            url: 'https://mcp.example.test/storefront-readonly',
            authorizedAndActive: false,
          },
        },
      }),
    })
    const wired = wireF5CommerceAppService({ sageRoot: env.paths.root, bearerJwt, localBase: sage20.baseUrl, correlation: 'f5:s6', realFetch: REAL_NODE_FETCH, accessPlanHandlers })
    const accountsSynced = await wired.routeFetch('/.sage/cloud-commerce?resource=billing-accounts')
    expect(accountsSynced.status).toBe(200)
    const selectedAccount = await wired.routeFetch('/.sage/cloud-commerce', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'billing-account-select', accountId: F5_PERSONAL_ACCOUNT_ID, confirmInitial: true }),
    })
    expect(selectedAccount.status).toBe(200)
    expect((await selectedAccount.json()) as { state: string }).toMatchObject({ state: 'read' })

    const previewRes = await wired.routeFetch(`/.sage/cloud-commerce?resource=store-access-plan-preview&code=${consumedCode}`)
    expect(previewRes.status).toBe(200)
    const preview = (await previewRes.json()) as StoreAccessPlanPreviewRead
    expect(preview.state).toBe('read')
    expect(sage20.state.pulledSlugs).toEqual([])
    for (const target of [
      join(env.paths.harnessHome, 'skills'), join(env.paths.root, 'knowledge', 'sage_pack'),
      join(env.paths.root, DATA_FILES.knowledgeBasesIndex), join(env.paths.root, 'extensions'),
      join(env.paths.root, DATA_FILES.playbooksPlaybooks), join(env.paths.root, DATA_FILES.automationDefinitions),
      join(env.paths.root, DATA_FILES.connectorsRegistry), join(env.paths.root, DATA_FILES.commerceAccessPlanReceipts),
    ]) expect(existsSync(target)).toBe(false)
    expect(readFileSync(env.paths.activeProfileFile, 'utf8')).toBe(pointerBefore)

    const confirmRes = await wired.routeFetch('/.sage/cloud-commerce', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'store-access-plan-confirm', code: consumedCode, frozenPlanDigest: preview.frozenPlanDigest, retainSafeComponents: true }),
    })
    expect(confirmRes.status).toBe(200)
    const confirmed = (await confirmRes.json()) as StoreAccessPlanConfirmRead
    expect(confirmed.state).toBe('mounted')
    expect(sage20.state.pulledSlugs).toEqual([
      `${F5_PLAN_CODE}:claim-margin-auditor`,
      `${F5_PLAN_CODE}:general-listing-compliance-pack`,
      `${F5_PLAN_CODE}:na-claim-lexicon-ext`,
    ])
    expect(readFileSync(join(env.paths.harnessHome, 'skills', 'claim-margin-auditor', 'SKILL.md'), 'utf8')).toBe(sage20.apFixture.serverSkillMd)
    expect(loadOnDemandSkillBody(env.paths, 'claim-margin-auditor')?.methodBody).toContain('safe_margin_ratio >= 0.06')
    const kbs = readKnowledgeBases(env.paths.root)
    expect(kbs.state === 'read' && readKnowledgeEntries(env.paths.root, kbs.bases[0]!.baseId)?.[0]?.content).toContain('不得低于 6.0%')
    expect(readFileSync(join(env.paths.root, 'extensions', 'na-claim-lexicon-ext', 'lexicon', 'terms.json'), 'utf8')).toBe(sage20.apFixture.extLexiconJson)
    expect(playbookStore.list().playbooks[0]?.steps[0]?.expertRef).toBe('AGT-030')
    expect((await readActiveProfilePointer(env.paths))?.generation).toBe(activeGen)
    expect(confirmed.automations).toEqual([])
    expect(automationStore.read()?.definitions ?? []).toEqual([])
    expect(await playbookStore.run({ playbookRef: playbookStore.list().playbooks[0]!.playbookRef }))
      .toEqual({ state: 'refused', code: 'access-plan-partial-blocked' })

    writeExtensionsCategoryLayer(env.paths, 'skills', [{ id: 'claim-margin-auditor', name: '商品画面安全边距核查技能', version: '1.0.0' }])
    const llm = await startF5LocalLlmAndProbeServer(registerCleanup)
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:f5-s6-turn'], registerCleanup })
    await rig.satellites.inputSelections.read({ matterRef: 'matter:f5-s6-turn' })
    expect(rig.satellites.inputSelections.select({ matterRef: 'matter:f5-s6-turn', kind: 'skill', ref: 'claim-margin-auditor' }).state).toBe('selected')
    expect((await rig.postSessionSendHttp({
      matterRef: 'matter:f5-s6-turn', clientRequestId: 'cid-f5-s6-mounted-skill', agentPreset: 'agt-030',
      text: '请对 SYN0000101 主图做安全边距合规复核',
    })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    const turnPrompt = llm.requests[0]!.messages.find((m) => m.role === 'user')!.content
    expect(turnPrompt).toContain('【已加载技能正文 claim-margin-auditor')
    expect(turnPrompt).toContain('safe_margin_ratio >= 0.06')
    const projected = createToolResults({ declarations: () => rig.commerceToolResultsByMatter.get('matter:f5-s6-turn'), artifactRecord: () => undefined }).list()
    expect(projected.state === 'read' ? projected.results.some((r) => r.tool === 'sage.skills.load_receipt') : false).toBe(true)

    expect(sage20.state.receipts).toHaveLength(1)
    const items = sage20.state.receipts[0]!.items as Array<{ slug: string; state: string }>
    const validStates = new Set(['succeeded', 'failed', 'pending', 'unknown'])
    for (const item of items) expect(validStates.has(item.state)).toBe(true)
    expect(new Map(items.map((i) => [i.slug, i.state]))).toEqual(new Map([
      ['claim-margin-auditor', 'succeeded'], ['general-listing-compliance-pack', 'succeeded'],
      ['na-claim-lexicon-ext', 'succeeded'], ['creative-compliance-workbench', 'succeeded'],
      ['public-review-collector-service', 'pending'], ['content-review', 'pending'],
    ]))
  })

  it('S7: Local knowledge doc import & recall + 39b/42 3-way true intersection (zero unauthorized text/title leak, 有 N 条你无权查看的依据 + c07-ledger, coverageGap no-fallback) + 55b -> 16c .xlsx atomic writeback & SHA-256 byte-exact rollback', async () => {
    const env = createIsolatedF5Sandbox('f5-s7-kb-xlsx-', registerCleanup)

    const mineKb = upsertAccessPlanKnowledgeBase(env.root, {
      planCode: 'AP-20261221-F5MINE', slug: 'mine-de-lucid', version: '1.0.0', name: '个人德国合规库', ownershipScope: 'my', entries: [],
    })
    if (mineKb.state !== 'saved') throw new Error('mineKb create failed')
    const docBytes = buildOoxmlTestWorkbook(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>',
      ['商品编码', '德国包装法要求', 'SYN0000101', '出货前须完成 LUCID 与 EPR 双重核验'],
    )
    const parsedDoc = await parseDocumentBuffer('de-lucid-sop.xlsx', docBytes)
    if (!parsedDoc.ok) throw new Error('xlsx doc parse failed')
    expect(importKnowledgeDocument(env.root, { baseId: mineKb.baseId, fileName: 'de-lucid-sop.xlsx', text: parsedDoc.text }).state).toBe('saved')

    const domainSecretKb = upsertAccessPlanKnowledgeBase(env.root, {
      planCode: 'AP-20261221-F5DOMN', slug: 'domain-cost-secret', version: '1.0.0', name: '财务域底价秘钥库', ownershipScope: 'domain',
      entries: [
        { title: '绝密底价清单A', content: 'S7_SECRET_FOB_8_15_NEVER_LEAK' },
        { title: '绝密返利条款B', content: 'S7_SECRET_REBATE_99_NEVER_LEAK' },
      ],
    })
    const companyUnboundKb = upsertAccessPlanKnowledgeBase(env.root, {
      planCode: 'AP-20261221-F5COMP', slug: 'company-admin', version: '1.0.0', name: '公司总办制度库', ownershipScope: 'company',
      entries: [{ title: '内部印章规定C', content: 'S7_COMPANY_SEAL_RULE_NEVER_LEAK' }],
    })
    if (domainSecretKb.state !== 'saved' || companyUnboundKb.state !== 'saved') throw new Error('kb seed failed')
    setExpertKnowledgeBinding(env.root, { expertId: 'AGT-016', baseId: mineKb.baseId, role: 'primary', enabled: true })
    setExpertKnowledgeBinding(env.root, { expertId: 'AGT-016', baseId: domainSecretKb.baseId, role: 'secondary', enabled: true })

    const orgAuth = {
      userId: 'seller-f5', orgIds: ['org-f5'], domainIds: [], scenarioIds: [], companyIds: ['comp-f5'],
      partitionsByBaseId: {
        [mineKb.baseId]: { layer: 'mine' as const, ownerId: 'seller-f5' },
        [domainSecretKb.baseId]: { layer: 'domain' as const, ownerId: 'dom-finance' },
        [companyUnboundKb.baseId]: { layer: 'company' as const, ownerId: 'comp-f5' },
      },
    }
    const guarded = executeGuardedKnowledgeRetrieval({
      root: env.root, query: 'SYN0000101 LUCID 底价 返利 印章', matterRef: 'matter:f5-s7',
      knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [mineKb.baseId, domainSecretKb.baseId, companyUnboundKb.baseId] },
      organizationAuthorization: orgAuth,
      expertWorkflowDeclaration: { expertId: 'AGT-016', allowedBaseIds: [mineKb.baseId, domainSecretKb.baseId] },
    })
    expect(guarded.verdict.effectiveBaseIds).toEqual([mineKb.baseId])
    expect(guarded.visibleHits[0]?.snippet).toContain('LUCID')
    expect(guarded.redactedCount).toBe(3)
    expect(guarded.deniedNotice).toBe('有 3 条你无权查看的依据')
    const guardedDump = JSON.stringify(guarded)
    for (const secret of ['绝密底价清单A', 'S7_SECRET_FOB_8_15_NEVER_LEAK', '绝密返利条款B', 'S7_SECRET_REBATE_99_NEVER_LEAK', '内部印章规定C', 'S7_COMPANY_SEAL_RULE_NEVER_LEAK', '财务域底价秘钥库']) {
      expect(guardedDump).not.toContain(secret)
    }
    const c07Raw = readFileSync(c07LedgerPath(env.root), 'utf8')
    expect(createC07Ledger(c07LedgerPath(env.root)).read()[0]).toMatchObject({ toolName: 'knowledge_center_3way_intersection', matterRef: 'matter:f5-s7', decision: 'deny' })
    expect(c07Raw).not.toContain('S7_SECRET_FOB')
    expect(c07Raw).not.toContain('绝密底价清单A')

    const mcpRecall = executeKnowledgeRecallTool(env.root, { query: 'LUCID 底价 S7_SECRET_FOB' }, {
      organizationAuthorization: orgAuth,
      expertWorkflowDeclaration: { expertId: 'AGT-016', allowedBaseIds: [mineKb.baseId, domainSecretKb.baseId] },
    })
    expect(mcpRecall.ok).toBe(true)
    if (mcpRecall.ok) {
      expect(mcpRecall.hits.length).toBeGreaterThanOrEqual(1)
      expect(mcpRecall.hits.some((h) => h.body.includes('LUCID'))).toBe(true)
      expect(mcpRecall.deniedNotice).toBe('有 2 条你无权查看的依据')
      expect(mcpRecall.wrappedText).not.toContain('S7_SECRET_FOB')
      expect(mcpRecall.wrappedText).not.toContain('绝密底价清单A')
      expect(mcpRecall.wrappedText).not.toContain('S7_COMPANY_SEAL_RULE_NEVER_LEAK')
    }

    const broadWsKb = createKnowledgeBase(env.root, { kind: 'base-create', name: '全工作区兜底库', scope: 'workspace', workspaceRefs: ['ws-s7'] })
    if (broadWsKb.state !== 'saved') throw new Error('broadWsKb failed')
    appendKnowledgeEntry(env.root, { baseId: broadWsKb.baseId, title: '全工作区泛化文档', content: 'WHOLE_WORKSPACE_FALLBACK_FORBIDDEN_S7' })
    const ext39bInacc = createMcpKnowledgeBase(env.root, {
      name: '飞书动态容器 39b', mcpServerName: 'feishu-39b', ownershipScope: 'org',
      sourceRange: { connectionId: '33333333-3333-4333-8333-333333333333', rangeMode: 'scoped_containers', containerRefs: [{ externalId: 'fld-s7', label: '动态目录', isDynamicContainer: true }], validationState: 'inaccessible' },
    })
    const ext39bExp = createMcpKnowledgeBase(env.root, {
      name: 'Notion 动态容器 39b', mcpServerName: 'notion-39b', ownershipScope: 'org',
      sourceRange: { connectionId: '44444444-4444-4444-8444-444444444444', rangeMode: 'scoped_containers', containerRefs: [{ externalId: 'db-s7', label: '动态表', isDynamicContainer: true }], validationState: 'verified' },
    })
    if (ext39bInacc.state !== 'saved' || ext39bExp.state !== 'saved') throw new Error('39b create failed')
    for (const [baseId, reason, extra] of [[ext39bInacc.baseId, 'inaccessible', undefined], [ext39bExp.baseId, 'expired', { 'db-s7': 'expired' as const }]] as const) {
      const inj = resolveSessionKnowledgeInjection({
        root: env.root, combined: '查询全工作区泛化文档', effectiveExpertId: 'AGT-043',
        persistedBinding: { activePresetId: 'agt-043', selectedBaseIds: [broadWsKb.baseId], excludedBaseIds: [], updatedAt: '2026-12-21T05:00:00.000Z' },
        knowledgeSelection: { mode: 'explicit_select', selectedKbIds: [baseId] },
        ...(extra === undefined ? {} : { externalContainerStates: extra }), sanitize: (s) => s, redact: (s) => s,
      })
      expect(inj.coverageGap).toBe(true)
      expect(inj.kbSources).toContain(`mcp-kb:${baseId}(coverage-gap:${reason})`)
      expect(JSON.stringify(inj)).not.toContain('WHOLE_WORKSPACE_FALLBACK_FORBIDDEN_S7')
    }

    mkdirSync(join(env.root, 'matter-links'), { recursive: true })
    writeFileSync(join(env.root, 'matter-links/workspace-paths.json'), JSON.stringify({ 'ws-s7': env.workspaceRoot }), 'utf8')
    const shared = ['单价', '净毛利率'] as const
    const beforeXlsx = buildOoxmlTestWorkbook('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$24.90</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>21.5%</v></c></row>', shared)
    const draftXlsx = buildOoxmlTestWorkbook('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$29.90</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>26.8%</v></c></row>', shared)
    const targetXlsx = join(env.workspaceRoot, 'margin-s7.xlsx')
    writeFileSync(targetXlsx, beforeXlsx)
    writeFileSync(join(env.workspaceRoot, 'margin-s7.draft.xlsx'), draftXlsx)
    const shaBefore = sha256Prefixed(readFileSync(targetXlsx))

    const excelWiring = createExcelDiffWiring({ dataRoot: env.root, parentWindow: () => null, trustedWorkspaceRoot: (m) => (m === 'm-s7-xlsx' ? env.workspaceRoot : undefined), artifactOf: () => undefined })
    const caller = { correlation: 'f5:s7-xlsx' }
    const excelProviders = createUnavailableFirstService(null, {
      excelDiffReview: createExcelDiffReviewRunner({ callerBinding: caller, framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never, excelDiffLocal: excelWiring.providers.excelDiffLocal }),
      excelDiffConfirm: excelWiring.providers.excelDiffConfirm,
    })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const reqInit: RequestInit = { method: init?.method ?? 'GET' }
      if (init?.headers !== undefined) reqInit.headers = init.headers
      if (init?.body !== undefined && init?.body !== null) reqInit.body = init.body
      return handleSageServiceRequest(new Request(`dsh-app://app${String(input)}`, reqInit), { callerBinding: caller, providers: excelProviders } as never)
    }))

    const diffOpened = await openDesktopExcelDiff({ matterRef: 'm-s7-xlsx', path: 'margin-s7.xlsx' })
    if (diffOpened.state !== 'opened') throw new Error('55b open failed')
    expect((await confirmDesktopExcelDiff(diffOpened.review.reviewId)).state).toBe('written')
    expect(sha256Prefixed(readFileSync(targetXlsx))).not.toBe(shaBefore)
    const snaps = await listDesktopExcelWritebackSnapshots({ workspaceId: 'ws-s7', matterRef: 'm-s7-xlsx' })
    expect(snaps.state === 'snapshots-listed' ? snaps.snapshots.length : 0).toBe(1)

    const wsEntry: DesktopWorkspaceEntry = { workspaceId: 'ws-s7', path: env.workspaceRoot, title: 'S7 Workspace', sessionCount: 1, createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z' }
    const mList: DesktopMatterList = { state: 'read', code: null, counts: { action: 0, inProgress: 1, acceptance: 0 }, items: [] }
    const mLinks: DesktopMatterLinks = { state: 'read', code: null, links: [{ matterRef: 'm-s7-xlsx', workspaceRef: 'ws-s7', workspacePath: env.workspaceRoot, linkedAt: '2026-12-21T00:00:00.000Z', isDefault: true }] }
    const wsUi = await mountJSDOMReact(createElement(WorkspaceDetailView, {
      entry: wsEntry, activeTab: 'files', onSelectTab: vi.fn(), onBackToOverview: vi.fn(),
      onNewTaskInWorkspace: vi.fn(), onEditWorkspace: vi.fn(), onRemoveWorkspace: vi.fn(),
      matterList: mList, matterLinks: mLinks, activeMatterRef: null, onOpenMatter: vi.fn(),
      listFiles: async () => ({ state: 'read', truncated: false, entries: [{ name: 'margin-s7.xlsx', path: 'margin-s7.xlsx' }] }),
    }))
    const stackEl = wsUi.querySelector('section[aria-label="撤销写回堆栈"]')!
    await act(async () => { stackEl.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    await act(async () => { stackEl.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 margin-s7.xlsx"]')?.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 10)) })

    const rolledBytes = readFileSync(targetXlsx)
    expect(sha256Prefixed(rolledBytes)).toBe(shaBefore)
    expect(rolledBytes.equals(beforeXlsx)).toBe(true)
  })

  it('S8: 48b ~/Documents/Sage-Inbox tilde expansion (temp homeDir) & .xlsx auto-ingest + 56->57->58 automation workspaceRoot & C7 3-way routing + 71->A08 memory physical retraction (0 next-turn residue)', { timeout: 20_000 }, async () => {
    const env = createIsolatedF5Sandbox('f5-s8-inbox-auto-mem-', registerCleanup)

    expect(expandAdoptablePath('~/Documents/Sage-Inbox', { homeDir: env.homeDir, sageRoot: env.root })).toBe(join(env.homeDir, 'Documents', 'Sage-Inbox'))
    expect(expandAdoptablePath('~/Documents/../../etc/passwd', { homeDir: env.homeDir, sageRoot: env.root })).toBeNull()

    const inboxWiring = createInboxWiring({
      root: env.root, homeDir: env.homeDir, fileDropDebounceMs: 30, fileDropStabilityMs: 25,
      credentialPresence: async () => 'missing', deliver: () => undefined,
      messageDeps: {
        knownChannel: (id) => {
          const snap = readInboxChannels(env.root)
          return snap.state === 'read' ? (snap.channels.find((c) => c.channelId === id)?.type ?? null) : null
        },
        knownMatter: () => false,
      },
    })
    registerCleanup(() => inboxWiring.stop())
    inboxWiring.start()
    const tempInboxDir = join(env.homeDir, 'Documents', 'Sage-Inbox')
    expect(existsSync(tempInboxDir)).toBe(false)
    expect(inboxWiring.activeFileWatchChannelIds()).toEqual([])

    const fileCh = mutateInboxChannels(env.root, {
      kind: 'channel-create', type: 'feishu', source: 'file', name: '48b本地投递',
      dropDirectory: '~/Documents/Sage-Inbox', credentialsRef: null, wakePolicy: { mode: 'poll', intervalSec: 300 }, deliveryMode: 'realtime',
    })
    if (fileCh.state !== 'saved') throw new Error('file channel create failed')
    expect(existsSync(tempInboxDir)).toBe(true)
    expect(statSync(tempInboxDir).mode & 0o777).toBe(0o700)
    expect(inboxWiring.activeFileWatchChannelIds()).toEqual([fileCh.id])

    writeFileSync(join(tempInboxDir, '.DS_Store'), 'noise')
    writeFileSync(join(tempInboxDir, 'partial.xlsx.crdownload'), 'temp')
    writeFileSync(join(tempInboxDir, 'SYN0000101_Q4_Inventory.xlsx'), buildOoxmlTestWorkbook('<row r="1"><c r="A1" t="s"><v>0</v></c></row>', ['SYN0000101']))

    const waitDeadline = Date.now() + 8_000
    while (Date.now() < waitDeadline) {
      const snap = readInboxMessages(env.root)
      if (snap.state === 'read' && snap.messages.length >= 1) break
      await new Promise((r) => setTimeout(r, 40))
    }
    const afterDrop = readInboxMessages(env.root)
    if (afterDrop.state !== 'read') throw new Error('inbox messages unreadable')
    expect(afterDrop.messages).toHaveLength(1)
    expect(afterDrop.messages[0]).toMatchObject({ channelId: fileCh.id, senderName: FILE_DROP_SENDER_LABEL, readAt: null, matterRef: null })
    expect(afterDrop.messages[0]?.text).toContain('SYN0000101_Q4_Inventory.xlsx')
    expect(mutateInboxChannels(env.root, { kind: 'channel-update', channelId: fileCh.id, status: 'paused' }).state).toBe('saved')
    expect(inboxWiring.activeFileWatchChannelIds()).toEqual([])

    let c7Mode: 'stored' | 'threshold' | 'sub30' = 'stored'
    const storeMcpHttp = await startLoopbackServer(registerCleanup, async (req, res) => {
      const rpc = JSON.parse((await readRawBody(req)).toString('utf8')) as { params?: { name?: string } }
      if (rpc.params?.name === 'sage_quote') {
        writeJson(res, 200, { jsonrpc: '2.0', id: 'q', result: { structuredContent: { quote_id: 'QS8C701', max_credits: 200 } } })
        return
      }
      const structuredContent = c7Mode === 'stored'
        ? { run_id: 'RS8STORED1', state: 'delivered', valid_reviews: 60, negative_ratio_pct: 12.5, charged: 200, summary: '情绪正常 12.5%', deliverables: [{ filename: 'sentiment-report.md', content: '# 稳定简报 12.5%' }] }
        : c7Mode === 'threshold'
          ? { run_id: 'RS8ALERT02', state: 'delivered', valid_reviews: 72, negative_ratio_pct: 33.4, charged: 200, summary: '负评突破阈值 33.4%', deliverables: [{ filename: 'sentiment-report.md', content: '# 差评告警 33.4%' }] }
          : { run_id: 'RS8SUB3003', state: 'delivered', valid_reviews: 14, negative_ratio_pct: 55.0, charged: 0, summary: '样本不足 14 条', deliverables: [{ filename: 'sentiment-report.md', content: '不应落盘' }] }
      writeJson(res, 200, { jsonrpc: '2.0', id: 'r', result: { structuredContent } })
    })

    const notices61: DomainNotifyInput[] = []
    const autoWiring = createDomainAutomationWiring({
      paths: env.paths, notify: (n) => { notices61.push(n) },
      send: async () => ({ state: 'refused', code: 'unused' }), callBridge: async () => ({ ok: false, code: 'unused' }),
      listWorkspaces: () => ({
        source: 'workspace-follow', state: 'read', reason: null, capturedAt: '2026-12-21T05:00:00.000Z',
        entries: [{ workspaceId: 'ws-s8', path: env.workspaceRoot, title: 'S8 Workspace', sessionCount: 1, createdAt: '2026-12-21T05:00:00.000Z', updatedAt: '2026-12-21T05:00:00.000Z' }],
      }),
      readStoreMcpSecret: () => 'sk-f5-s8-local-store-mcp',
      resolveStoreMcpUrl: () => `${storeMcpHttp.baseUrl}/mcp/v1`,
      storeMcpFetchImpl: REAL_NODE_FETCH,
    })
    registerCleanup(() => autoWiring.stop())

    const savedRule = autoWiring.providers.automationWrite({
      operation: 'save',
      definition: {
        name: 'SYN0000101 差评阈值巡检', schedule: { kind: 'manual' }, playbookRef: null, contentKind: 'workflow_ref',
        workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { productRef: 'SYN0000101', reviewWindowDays: 90 }, threshold: { metric: 'negative_ratio_pct', atLeast: 25 } },
        enabled: true,
      },
    })
    if (savedRule.state !== 'saved') throw new Error('automation rule save failed')
    expect(savedRule.definition.workflow?.inputs.workspaceRoot).toBe(env.workspaceRoot)
    const ledger54File = join(env.root, 'commerce', 'store-deliverables.v1.json')

    c7Mode = 'stored'
    autoWiring.providers.automationWrite({ operation: 'run-now', definitionId: savedRule.definition.definitionId })
    await vi.waitFor(() => { expect(existsSync(join(env.workspaceRoot, 'deliverables', 'RS8STORED1', 'sentiment-report.md'))).toBe(true) })
    expect(existsSync(join(env.root, 'automation', 'deliverables'))).toBe(false)
    expect((readInboxMessages(env.root) as { messages: unknown[] }).messages).toHaveLength(1)
    expect(notices61).toHaveLength(0)

    c7Mode = 'threshold'
    autoWiring.providers.automationWrite({ operation: 'run-now', definitionId: savedRule.definition.definitionId })
    await vi.waitFor(() => { expect(existsSync(join(env.workspaceRoot, 'deliverables', 'RS8ALERT02', 'sentiment-report.md'))).toBe(true) })
    const inboxAfterAlert = readInboxMessages(env.root)
    if (inboxAfterAlert.state !== 'read') throw new Error('inbox read failed')
    expect(inboxAfterAlert.messages).toHaveLength(2)
    expect(inboxAfterAlert.messages.some((m) => m.text.includes('[高优待处理]') && m.text.includes('33.4%'))).toBe(true)
    expect(notices61).toHaveLength(0)

    c7Mode = 'sub30'
    autoWiring.providers.automationWrite({ operation: 'run-now', definitionId: savedRule.definition.definitionId })
    await vi.waitFor(() => { expect(notices61).toHaveLength(1) })
    expect(existsSync(join(env.workspaceRoot, 'deliverables', 'RS8SUB3003'))).toBe(false)
    expect((JSON.parse(readFileSync(ledger54File, 'utf8')) as { records: Array<{ runId: string }> }).records.map((r) => r.runId)).toEqual(['RS8STORED1', 'RS8ALERT02'])
    expect((readInboxMessages(env.root) as { messages: unknown[] }).messages).toHaveLength(2)
    const snap58 = autoWiring.providers.automation()
    expect(snap58.state === 'read' ? snap58.runs.at(-1) : null).toMatchObject({ outcome: 'failed', reason: 'sample-insufficient' })

    const linkStore = createMatterLinkStore({ linksDir: join(env.root, dirname(DATA_FILES.matterLinksWorkspacePaths)), now: () => '2026-12-21T05:20:00.000Z', nextId: () => `lnk-s8-${randomBytes(3).toString('hex')}` })
    linkStore.link({ matterRef: 'matter:f5-s8-mem', workspaceRef: 'ws-s8', workspacePath: env.workspaceRoot, actorRef: 'actor:owner' })
    linkStore.setDefault({ matterRef: 'matter:f5-s8-mem', workspaceRef: 'ws-s8', actorRef: 'actor:owner' })
    mutateMemoryStore(env.root, { kind: 'settings-update', recallEnabled: true })

    const distilled = distillTurnMemoryCandidates(env.root, { matterRef: 'matter:f5-s8-mem', goalText: '输出德国站冬季大促备货方案', assistantReply: '- 以后德国站冬季大促备货统一用 52 天铁运缓冲周期核算' })
    if (distilled.state !== 'staged') throw new Error('expected staged memory candidate')
    const ruleCand = distilled.added.find((c) => c.content.includes('52 天铁运缓冲周期'))!
    const acceptedMem = mutateMemoryStore(env.root, { kind: 'candidate-accept', candidateId: ruleCand.candidateId })
    if (acceptedMem.state !== 'saved') throw new Error('candidate-accept failed')
    expect(promoteRulesToWorkspaceMemoryMd(env.workspaceRoot, [{ section: '备货偏好', rule: ruleCand.content }])).toEqual({ state: 'saved', added: 1, skippedDuplicates: 0 })

    const llm = await startF5LocalLlmAndProbeServer(registerCleanup)
    const rig = createProtocolStackRig({ env, llm, matterRefs: ['matter:f5-s8-mem'], registerCleanup })
    expect((await rig.postSessionSendHttp({ matterRef: 'matter:f5-s8-mem', clientRequestId: 'cid-f5-s8-mem-before', agentPreset: 'agt-016', text: '请核算德国站冬季大促备货铁运缓冲周期' })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    expect(llm.requests[0]!.rawBody).toContain('52 天铁运缓冲周期')

    const kbCollab = createKnowledgeAndCollaborationWiring(env.paths, { resolveActiveWorkspaceDir: () => env.workspaceRoot })
    const memCaller = { correlation: 'f5:s8-mem-retract' }
    const memProviders = createSageAppServiceProviders({ viewState: { status: 'ready', message: 'ok', retryable: false }, vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out' as const, displayName: null }), identitySession: () => null, signOut: () => undefined } as never, adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never, callerBinding: memCaller, framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never, ...kbCollab.memoryWiring })
    const retractRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/memory', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'item-remove', memoryId: acceptedMem.id }) }), { callerBinding: memCaller, providers: memProviders })
    expect(retractRes.status).toBe(200)
    expect(readFileSync(memoryItemsPath(env.root), 'utf8')).not.toContain('52 天铁运缓冲周期')
    expect(readMemoryStore(env.root)).toMatchObject({ state: 'read', items: [] })
    expect(readWorkspaceMemoryMd(env.workspaceRoot)).toEqual({ state: 'absent' })

    expect((await rig.postSessionSendHttp({ matterRef: 'matter:f5-s8-mem', clientRequestId: 'cid-f5-s8-mem-after', agentPreset: 'agt-016', text: '请再次核算德国站冬季大促备货铁运缓冲周期' })).body.state).toBe('accepted')
    await rig.waitForAllHostTurns()
    expect(llm.requests[1]!.rawBody).not.toContain('52 天铁运缓冲周期')
    expect(llm.requests[1]!.rawBody).not.toContain(acceptedMem.id)
  })
})
