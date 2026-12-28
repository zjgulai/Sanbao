// @vitest-environment jsdom
/**
 * Wave D8.5: 10-Vein Fullstack Wiring Closure E2E Test Suite (10/10).
 *
 * Exercises real main-process IPC routes (`handleSageServiceRequest` + `createUnavailableFirstService`),
 * real disk/SQLite/0600-vault persistence, real OOXML `.xlsx` SHA-256 round-trip rollback,
 * real signed `AccessPlan` (`brand:"*"`) `.sagepack` mounting, and real React DOM surfaces.
 */
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/main/files/excel-diff-window.js', () => ({
  createExcelDiffWindow: () => ({
    open: () => true,
    current: () => null,
    close: () => undefined,
  }),
}))

import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import { handleSageServiceRequest } from '../../src/appservice/route-skeleton.js'
import { canonicalJson } from '../../src/base/canonical-json.js'
import { createRootEligibility } from '../../src/base/root-eligibility.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
  type StoreAccessPlanConfirmRead,
  type StoreAccessPlanPreviewRead,
} from '../../src/domain/access-plan-contracts.js'
import { sanitizeActivationUrl, type BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import { DATA_FILES } from '../../src/persistence/data-files.js'
import { readKnowledgeBases } from '../../src/main/knowledge/knowledge-store.js'
import { createSageAppServiceProviders } from '../../src/main/app-service.js'
import { createSealedCredentialStore } from '../../src/main/authority/sealed-credential-store.js'
import { createTokenVault } from '../../src/main/authority/token-vault.js'
import { createAccessPlanReceiptQueue } from '../../src/main/commerce/access-plan-receipt-queue.js'
import { createCloudCommerceSessionService } from '../../src/main/commerce/cloud-commerce-session-service.js'
import { createDesktopStoreClient } from '../../src/main/commerce/desktop-store-client.js'
import { invokeDeterministicCalculatorTool } from '../../src/main/commerce/deterministic-calculator-service.js'
import { createMainAccessPlanSessionHandlers } from '../../src/main/commerce/main-access-plan-wiring.js'
import { createStoreWorkflowCatalogStore } from '../../src/main/commerce/store-catalog-and-signups.js'
import { createAutomationStore } from '../../src/main/domain/automation-store.js'
import { createConnectorRegistry } from '../../src/main/extensions/connector-registry.js'
import { createConnectorSecretVault } from '../../src/main/extensions/connector-secret-vault.js'
import { readMcpMetadata, setMcpMetadataAuthState, upsertMcpMetadata } from '../../src/main/extensions/mcp-metadata-store.js'
import { createOperationReceiptStore } from '../../src/main/extensions/operation-receipt-store.js'
import { createExcelDiffWiring } from '../../src/main/files/excel-diff-wiring.js'
import { mutateInboxChannels, readInboxChannels } from '../../src/main/inbox/inbox-channel-store.js'
import { createPlaybookStore } from '../../src/main/knowledge/playbook-store.js'
import { exportSagepack } from '../../src/main/knowledge/sagepack-bundle.js'
import { setSagepackTrustRingForTests } from '../../src/main/knowledge/sagepack-trust-ring.js'
import { createExcelDiffReviewRunner } from '../../src/main/local-system-runners.js'
import { createDraftStore } from '../../src/main/matter/draft-store.js'
import { readRuntimeCapabilities, updateRuntimeCapabilities } from '../../src/main/runtime/runtime-capabilities-store.js'
import { handleWorkspaceLockRequest, readWorkspaceLockView, workspaceLockPath } from '../../src/main/security/workspace-lock-store.js'
import { createApprovals } from '../../src/main/session/approvals.js'
import { createToolResults } from '../../src/main/session/tool-results.js'
import { createModelConfig } from '../../src/main/settings/model-config.js'
import { openLedgerSqliteStore } from '../../src/persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../../src/profile/paths.js'
import { MarkdownText } from '../../src/product/app/markdown.js'
import { parseRuntimeCapabilities } from '../../src/product/app/desktop/client/client-runtime-parser.js'
import { buildUsageLedgerCsv, parseAppealVerdict, parseUsageLedgerSnapshot } from '../../src/product/app/desktop/client/commerce-closure-parsers.js'
import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { confirmDesktopExcelDiff, listDesktopExcelWritebackSnapshots, openDesktopExcelDiff, rollbackDesktopExcelSnapshot } from '../../src/product/app/desktop/composer/excel-diff.js'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'
import { ConnectorDrawer } from '../../src/product/app/desktop/extensions/connector-drawer.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'
import { InboxDecisionPane } from '../../src/product/app/desktop/inbox/inbox-decision-workbench.js'
import { runDesktopAccountAction } from '../../src/product/app/desktop/login-page.js'
import { ArtifactStagePane, useArtifactStageController } from '../../src/product/app/desktop/session/artifact-stage-pane.js'
import { assembleConversation } from '../../src/product/app/desktop/session/session-assembly.js'
import { SessionBatchProgressCard } from '../../src/product/app/desktop/session/session-batch-progress-card.js'
import { renderConversationNodes } from '../../src/product/app/desktop/session/session-card-registry.js'
import { parseToolResults } from '../../src/product/app/desktop/session/session-tool-results.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'
import { AddModelCredentialModal } from '../../src/product/app/desktop/settings/add-model-credential-modal.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { WorkspaceLockModal } from '../../src/product/app/desktop/settings/workspace-lock-modal.js'
import { DesktopShellOverlays } from '../../src/product/app/desktop/ui/desktop-shell-overlays.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import { useDesktopAccountAndLock } from '../../src/product/app/desktop/ui/use-desktop-account-and-lock.js'
import { UndoWritebackStack } from '../../src/product/app/desktop/workspace/undo-writeback-stack.js'
import { SAGEPACK_TEST_KEY_V1 } from '../helpers/sagepack-trust.js'

const roots: Root[] = []
const hosts: HTMLDivElement[] = []
const tempDirs: string[] = []
const serversToClose: Array<() => Promise<void>> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function collectAllFilesRecursive(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) out.push(...collectAllFilesRecursive(full))
    else out.push(full)
  }
  return out
}

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLDivElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  hosts.push(host)
  await act(async () => {
    root.render(createElement(DesktopLocaleProvider, { locale: 'zh', children: node }))
  })
  return host
}

async function flushUi(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function makeFakeCipher() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`ENC:${Buffer.from(plain, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (cipher: Buffer) => {
      const raw = cipher.toString('utf8')
      if (!raw.startsWith('ENC:')) throw new Error('corrupt-cipher')
      return Buffer.from(raw.slice(4), 'base64').toString('utf8')
    },
  }
}

function routeFetch(providers: ReturnType<typeof createUnavailableFirstService>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const reqUrl = rawUrl.startsWith('http') || rawUrl.startsWith('dsh-app://') ? rawUrl : `dsh-app://app${rawUrl}`
    const reqInit: RequestInit = { method: init?.method ?? 'GET' }
    if (init?.headers !== undefined) reqInit.headers = init.headers
    if (init?.body !== undefined && init?.body !== null) reqInit.body = init.body
    const handled = await handleSageServiceRequest(
      new Request(reqUrl, reqInit),
      { callerBinding: { correlation: 'corr-d85' }, providers } as never,
    )
    return handled ?? new Response(JSON.stringify({ state: 'refused', code: 'not-found' }), { status: 404 })
  }) as typeof fetch
}

function buildOoxmlWorkbook(sheetXml: string, sharedStrings: readonly string[]): Buffer {
  const archive: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="核算表" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><sst count="${String(sharedStrings.length)}" uniqueCount="${String(sharedStrings.length)}">`
      + `${sharedStrings.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(archive, { mtime: new Date('2026-06-15T00:00:00.000Z') }))
}

function sha256Labeled(bytes: Buffer): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

function readHttpBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function writeHttpJson(res: ServerResponse, status: number, payload: unknown): void {
  const text = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(Buffer.byteLength(text)) })
  res.end(text)
}

function signInTestVault(sub: string, token: string) {
  const vault = createTokenVault({ mintSessionRef: () => `sess-ref-${sub}` })
  const flow = vault.beginPending()!
  vault.signIn(flow, {
    displayName: sub,
    identityHandle: sub,
    issuer: 'https://auth.sagegogo.com/oidc',
    authenticatedAt: '2026-12-28T08:00:00Z',
    expiresAt: '2032-01-01T00:00:00Z',
    accessToken: token,
    idToken: token,
    verifiedClaims: {
      iss: 'https://auth.sagegogo.com/oidc',
      sub,
      aud: 'https://api.store.sagegogo.com',
      exp: 1_960_000_000,
    } as never,
  })
  return vault
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  setSagepackTrustRingForTests(null)
  for (const root of roots.splice(0)) {
    await act(async () => { root.unmount() })
  }
  for (const host of hosts.splice(0)) host.remove()
  for (const close of serversToClose.splice(0)) await close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

describe('Wave D8.5 — 10-Vein Fullstack Wiring Closure (10/10)', () => {
  it('Vein 1 (70b 添加模型凭证): [测试连接] hits real main probe IPC & [保存模型] seals key with zero plaintext on disk', async () => {
    const sageRoot = makeTempDir('sage-d85-v1-')
    const sealed = createSealedCredentialStore({ sageRoot, cipher: makeFakeCipher() })
    const savedRoutesStore = new Map<string, Record<string, unknown>>()
    const PLAINTEXT_SECRET = 'sk-d85-ultra-secret-key-9876543210'
    let probeHits = 0

    const modelConfig = createModelConfig(
      async (endpoint, payload) => {
        if (endpoint === 'settings/describe') {
          return {
            ok: true,
            result: {
              namespaces: [{
                ns: 'llm-pi-ai',
                revision: savedRoutesStore.size + 1,
                value: { providers: Object.fromEntries(savedRoutesStore.entries()) },
              }],
            },
          }
        }
        if (endpoint === 'modelConfig/save') {
          const arg = payload[0] as { route: string; profile: Record<string, unknown> }
          savedRoutesStore.set(arg.route, arg.profile)
          return { ok: true, result: { saved: true } }
        }
        if (endpoint === 'credentials/describe') {
          const arg = payload[0] as { name: string }
          return { ok: true, result: { configured: sealed.hasSecret(arg.name) } }
        }
        return { ok: true, result: {} }
      },
      () => ({ issuer: 'https://auth.sagegogo.com/oidc', subject: 'usr-d85-1' }),
      () => '2026-12-28T08:30:00Z',
      {
        sealedStore: sealed,
        testSummaryPath: join(sageRoot, 'settings', 'model-test-summary.json'),
        fetchImpl: (async (url, init) => {
          probeHits += 1
          const auth = new Headers(init?.headers).get('authorization')
          expect(String(url)).toContain('/v1/models')
          if (auth === `Bearer ${PLAINTEXT_SECRET}`) {
            return new Response(JSON.stringify({ data: [{ id: 'custom-gpt-4o' }] }), { status: 200 })
          }
          return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
        }) as typeof fetch,
      },
    )

    const providers = createUnavailableFirstService(null, {
      modelRoutes: (req) => modelConfig(req),
      credentials: async (req) => {
        if (req.action === 'set' && req.value !== undefined) {
          const res = sealed.setSecret(req.name, req.value)
          return res.ok ? { state: 'saved', name: req.name } : { state: 'refused', code: res.code, retryable: false }
        }
        return { state: 'described', name: req.name, configured: sealed.hasSecret(req.name) }
      },
    })

    const fetcher = routeFetch(providers)
    const controller = createModelRoutesController(fetcher)

    const host = await mount(createElement(AddModelCredentialModal, {
      editRoute: null,
      closeForm: () => undefined,
      provider: 'openai-compatible',
      providerName: 'OpenAI 兼容接口',
      setProvider: () => undefined,
      panel: null,
      setPanel: () => undefined,
      catalogRoute: null,
      setCatalogRoute: () => undefined,
      catalogMode: false,
      compatible: true,
      wired: true,
      deepseekWired: false,
      credentialConfigured: false,
      modelRoutes: controller,
      providersRead: null,
      setProvidersRead: () => undefined,
      apiType: 'openai-completions',
      setApiType: () => undefined,
      endpoint: 'https://api.example-llm.com/v1',
      setEndpoint: () => undefined,
      deepseekRead: { kind: 'idle' },
      checkedModels: null,
      setCheckedModels: () => undefined,
      onLoadDeepseekModels: () => undefined,
      keyDraft: PLAINTEXT_SECRET,
      setKeyDraft: () => undefined,
      notice: null,
      saveBlockedReason: null,
      busy: false,
      derived: { route: 'openai-api-example-llm-com', apiKeyEnv: 'OPENAI_API_EXAMPLE_LLM_COM_API_KEY' },
      modelIdsCount: 1,
      canSubmit: true,
      deepseekCanSubmit: false,
      onSubmitEdit: () => undefined,
      onSubmitAdd: () => undefined,
      onSubmitDeepseek: () => undefined,
      quickPresetSlot: null,
      compatibleModelIdSlot: null,
    }))

    const testBtn = document.querySelector<HTMLButtonElement>('button[aria-label="测试连接"]')
    expect(testBtn).not.toBeNull()
    await act(async () => { testBtn!.click() })
    await flushUi()

    expect(probeHits).toBe(1)
    expect(document.body.textContent).toContain('连接正常')
    expect(document.body.textContent).not.toContain('保存后可发起真实测试')

    // Save credential to sealed vault + save route, refresh 70 list, assert zero plaintext on disk
    const credSaved = await controller.saveCredential({ name: 'OPENAI_API_EXAMPLE_LLM_COM_API_KEY', value: PLAINTEXT_SECRET })
    expect(credSaved).toEqual({ kind: 'saved' })
    const routeSaved = await controller.saveRoute({
      route: 'openai-api-example-llm-com',
      profile: {
        displayName: 'Example LLM',
        api: 'openai-completions',
        baseURL: 'https://api.example-llm.com/v1',
        apiKeyEnv: 'OPENAI_API_EXAMPLE_LLM_COM_API_KEY',
        models: [{ id: 'custom-gpt-4o' }],
      },
    })
    expect(routeSaved).toEqual({ kind: 'saved' })
    const listed = await controller.list()
    expect(listed.kind).toBe('read')
    if (listed.kind === 'read') {
      expect(listed.routes.some((r) => r.route === 'openai-api-example-llm-com' && r.credential?.configured === true)).toBe(true)
    }

    for (const file of collectAllFilesRecursive(sageRoot)) {
      const content = readFileSync(file, 'utf8')
      expect(content).not.toContain(PLAINTEXT_SECRET)
    }
    expect(host).toBeDefined()
  })

  it('Vein 2 (69b 工作区安全锁屏 z-80): real createSageAppServiceProviders + admitLocalSystemWrite HTTP closure, persists across reload, rejects empty/wrong passphrase, blocks Esc/scrim, strictly fail-closed on 503', async () => {
    const baseDir = makeTempDir('sage-d85-v2-')
    const sageRoot = join(baseDir, 'sage-root')
    const homeDir = join(baseDir, 'home')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(homeDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, root: sageRoot })
    ensureSageDirectoriesSync(paths)
    const PASSPHRASE = 'Atelier-Lock-2026!'

    // Real production main-process wiring: route-skeleton -> createSageAppServiceProviders
    // -> createKnowledgeWriteRunner -> admitLocalSystemWrite (isKnowledgeWriteOutcome) -> workspace-lock-store.
    const caller = { correlation: 'corr-d85-v2' } as const
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ready', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: caller,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
      knowledgeCreate: (request) => {
        if (request.kind === 'workspace-lock') {
          const out = handleWorkspaceLockRequest(sageRoot, request)
          return out.ok
            ? { state: 'saved' as const, baseId: 'workspace-lock', savedAt: out.savedAt, workspaceLock: out.workspaceLock }
            : { state: 'unavailable' as const, reason: out.reason }
        }
        return { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const }
      },
    })

    const observedHttp: Array<{ readonly op: string; readonly status: number; readonly body: Record<string, unknown> }> = []
    let forceUnavailable503 = false
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (forceUnavailable503) {
        return new Response(JSON.stringify({ state: 'unavailable', code: 'knowledge-store-unavailable' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      }
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const reqUrl = rawUrl.startsWith('http') || rawUrl.startsWith('dsh-app://') ? rawUrl : `dsh-app://app${rawUrl}`
      const reqInit: RequestInit = { method: init?.method ?? 'GET' }
      if (init?.headers !== undefined) reqInit.headers = init.headers
      if (init?.body !== undefined && init?.body !== null) reqInit.body = init.body
      const res = await handleSageServiceRequest(new Request(reqUrl, reqInit), { callerBinding: caller, providers })
      const cloned = res ? await res.clone().json().catch(() => ({})) as Record<string, unknown> : {}
      const reqJson = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (typeof reqJson.op === 'string') {
        observedHttp.push({ op: reqJson.op, status: res?.status ?? 404, body: cloned })
      }
      return res ?? new Response(JSON.stringify({ state: 'refused', code: 'not-found' }), { status: 404 })
    }) as typeof fetch
    vi.stubGlobal('fetch', fetcher)

    // 1) Set passphrase via real admitted HTTP route (must return 200 saved, never 503; zero plaintext on disk)
    const setupRes = await fetcher('/.sage/knowledge/bases', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'workspace-lock', op: 'set-passphrase', passphrase: PASSPHRASE }),
    })
    expect(setupRes.status).toBe(200)
    const setupJson = await setupRes.json() as { state: string; baseId: string; workspaceLock?: { hasPassphrase: boolean } }
    expect(setupJson.state).toBe('saved')
    expect(setupJson.baseId).toBe('workspace-lock')
    expect(setupJson.workspaceLock?.hasPassphrase).toBe(true)
    expect(readFileSync(workspaceLockPath(sageRoot), 'utf8')).not.toContain(PASSPHRASE)

    // 2) Session 1: Lock workspace via hook (zero extra mount fetch calls!)
    const stableReadBootstrap = async () => ({ kind: 'unavailable' as const, code: null })
    const noop = () => undefined
    let lockHandle: ReturnType<typeof useDesktopAccountAndLock> | null = null
    function LockHarness({ projected }: { readonly projected?: ReturnType<typeof readWorkspaceLockView> }) {
      const state = useDesktopAccountAndLock({
        readBootstrap: stableReadBootstrap,
        withdraw: noop,
        refreshNow: noop,
        setNotice: noop,
        projectedWorkspaceLock: projected,
      })
      lockHandle = state
      return state.workspaceLocked
        ? createElement(WorkspaceLockModal, { reason: state.workspaceLockReason, onUnlock: state.unlockWorkspace })
        : createElement('div', { 'data-unlocked': 'true' }, 'unlocked')
    }

    const callsBeforeMount = observedHttp.length
    const host1 = await mount(createElement(LockHarness))
    await flushUi()
    expect(observedHttp.length).toBe(callsBeforeMount)
    await act(async () => { lockHandle!.lockWorkspace('manual') })
    await flushUi()
    expect(host1.querySelector('[data-workspace-lock="true"]')).not.toBeNull()
    expect(observedHttp.some((h) => h.op === 'lock' && h.status === 200 && h.body.state === 'saved')).toBe(true)

    // 3) Simulate window reload: fresh mount hydrates locked=true from `/.sage/state` (`runtimeCapabilities.workspaceLock`) with ZERO extra mount fetch
    const persistedCapabilities = parseRuntimeCapabilities({
      state: 'read',
      sandboxMode: 'workspace-write',
      agentTeamEnabled: false,
      worktreeIsolationEnabled: false,
      sessionSearchEnabled: true,
      commerceOperatorsMcpEnabled: true,
      companionBrowserEnabled: false,
      pairingCode: null,
      pairingExpiresAt: null,
      workspaceLock: readWorkspaceLockView(sageRoot),
    })
    expect(persistedCapabilities?.state).toBe('read')
    const projectedLock = persistedCapabilities?.state === 'read' ? persistedCapabilities.workspaceLock : undefined
    expect(projectedLock?.locked).toBe(true)
    const callsBeforeReload = observedHttp.length
    const host2 = await mount(createElement(LockHarness, { projected: projectedLock }))
    await flushUi()
    expect(observedHttp.length).toBe(callsBeforeReload)
    const overlay = host2.querySelector<HTMLElement>('[data-workspace-lock="true"]')
    expect(overlay).not.toBeNull()
    const directReadRes = await fetcher('/.sage/knowledge/bases', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'workspace-lock', op: 'read' }),
    })
    expect(directReadRes.status).toBe(200)
    expect(observedHttp.some((h) => h.op === 'read' && h.status === 200 && h.body.state === 'saved')).toBe(true)

    // 4) Esc & backdrop click MUST be intercepted
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      overlay!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(host2.querySelector('[data-workspace-lock="true"]')).not.toBeNull()

    // 5) Empty passphrase MUST be rejected via HTTP 200 rejected (never 503, never fail-open)
    const pwdInput = host2.querySelector<HTMLInputElement>('input[aria-label="解锁密码"]')!
    const unlockBtn = host2.querySelector<HTMLButtonElement>('button[aria-label="解锁工作台"]')!
    await act(async () => { setInputValue(pwdInput, '') })
    await act(async () => { unlockBtn.click() })
    await flushUi()
    expect(host2.querySelector('[data-workspace-lock="true"]')).not.toBeNull()
    expect(host2.querySelector('[data-lock-error="true"]')?.textContent).toContain('请输入解锁口令')
    expect(observedHttp.some((h) => h.op === 'unlock' && h.status === 200 && h.body.state === 'rejected' && h.body.code === 'workspace-lock-passphrase-required')).toBe(true)

    // 6) Wrong passphrase MUST be rejected by main process via HTTP 200 rejected
    await act(async () => { setInputValue(pwdInput, 'wrong-password-999') })
    await act(async () => { unlockBtn.click() })
    await flushUi()
    expect(host2.querySelector('[data-workspace-lock="true"]')).not.toBeNull()
    expect(host2.querySelector('[data-lock-error="true"]')?.textContent).toContain('解锁口令不正确')
    expect(observedHttp.some((h) => h.op === 'unlock' && h.status === 200 && h.body.state === 'rejected' && h.body.code === 'workspace-lock-invalid-passphrase')).toBe(true)

    // 7) HTTP 503 unavailable MUST strictly fail-closed (never bypass lockscreen)
    forceUnavailable503 = true
    await act(async () => { setInputValue(pwdInput, PASSPHRASE) })
    await act(async () => { unlockBtn.click() })
    await flushUi()
    expect(host2.querySelector('[data-workspace-lock="true"]')).not.toBeNull()
    expect(host2.querySelector('[data-lock-error="true"]')?.textContent).toContain('工作区保持锁定')
    forceUnavailable503 = false

    // 8) Correct passphrase via real HTTP stack MUST unlock & persist locked=false
    await act(async () => { setInputValue(pwdInput, PASSPHRASE) })
    await act(async () => { unlockBtn.click() })
    await flushUi()
    expect(host2.querySelector('[data-workspace-lock="true"]')).toBeNull()
    expect(host2.querySelector('[data-unlocked="true"]')).not.toBeNull()
    const afterReload = handleWorkspaceLockRequest(sageRoot, { kind: 'workspace-lock', op: 'read' })
    expect(afterReload.ok && afterReload.workspaceLock.locked).toBe(false)
  })

  it('Vein 3 (A10a Side-Chat [转为独立任务 ↗]): persists new SQLite task session & switches with quoted context', async () => {
    const sageRoot = makeTempDir('sage-d85-v3-')
    const sqlite = openLedgerSqliteStore({ sageRoot })
    const draftsDir = join(sageRoot, 'drafts')
    mkdirSync(draftsDir, { recursive: true })
    const draftStore = createDraftStore({
      draftsDir,
      now: () => '2026-12-28T08:30:00Z',
      nextId: () => `draft-${randomUUID().slice(0, 8)}`,
      randomKey: () => randomBytes(32),
    })

    const confirmations = new Map<string, string>()
    let selectedMatterId: string | null = null
    const linkedCalls: string[] = []
    const calledUrls: string[] = []

    const draftWire = () => {
      const gate = draftStore.list(true)
      return gate.state === 'ready' ? { state: 'unlocked', drafts: gate.drafts } : gate
    }

    const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      calledUrls.push(url)
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url === '/.sage/draft/create') {
        draftStore.create(String(body.rawInput ?? ''), true, body.forkSource as never)
        return Response.json(draftWire())
      }
      if (url === '/.sage/draft/update') {
        draftStore.update(String(body.draftId ?? ''), { fields: (body.fields ?? {}) as never }, true)
        return Response.json(draftWire())
      }
      if (url === '/.sage/draft/prepare-confirm') {
        const draftId = String(body.draftId ?? '')
        const cid = `conf_${randomUUID().slice(0, 8)}`
        confirmations.set(cid, draftId)
        return Response.json({ state: 'prepared', card: { confirmationId: cid } })
      }
      if (url === '/.sage/draft/convert') {
        const draftId = String(body.draftId ?? '')
        const cid = String(body.confirmationId ?? '')
        expect(confirmations.get(cid)).toBe(draftId)
        const matterRef = `matter-promoted-${randomUUID().slice(0, 8)}`
        const loaded = draftStore.list(true)
        const rec = loaded.state === 'ready' ? loaded.drafts.find((d) => d.draftId === draftId) : undefined
        const goal = rec?.fields.goal ?? '侧边追问独立任务'
        sqlite.recordAuditCheckpoint({
          eventId: `evt-${randomUUID().slice(0, 8)}`,
          matterId: matterRef,
          checkpoint: 'INITIATED',
          actor: 'desktop:side-chat-promote',
          toolOrAction: 'draft/convert',
          eventData: { title: goal.slice(0, 80), source: 'side-chat-promote', goal },
          recordedAt: '2026-12-28T08:31:00Z',
        }, { autoRegisterMatter: true })
        return Response.json({ state: 'converted', matterRef })
      }
      if (url === '/.sage/workspace/adopt') {
        return Response.json({ state: 'adopted', workspaceId: 'ws-default-d85' })
      }
      if (url === '/.sage/matter/link') {
        linkedCalls.push(`${String(body.action)}:${String(body.matterRef)}:${String(body.workspaceRef)}`)
        return Response.json({ state: 'read' })
      }
      if (url === '/.sage/context/select') {
        selectedMatterId = String(body.matterId ?? '')
        return Response.json({ state: 'selected', context: { matterId: selectedMatterId, contextGeneration: 1 } })
      }
      return Response.json({ state: 'refused', code: 'unknown' }, { status: 404 })
    }) as typeof fetch
    vi.stubGlobal('fetch', fetchMock)

    const onPromoteMatterCreated = vi.fn()
    const host = await mount(createElement(DesktopSessionView, {
      title: '主任务：德国站退货率排查',
      execution: 'idle',
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      messages: [
        { role: 'user', text: '帮我分析德国站 Q4 退货率' },
        { role: 'assistant', text: '已发现核心退货归因：充电口松动占 38%，建议单独拆出包装整改任务。' },
      ],
      matterRef: 'matter-main-01',
      sessionId: 'sess-main-01',
      workspaceRoot: sageRoot,
      expectedContextGeneration: 0,
      sideChats: { state: 'read', items: [] },
      onPromoteMatterCreated,
    }))

    // Open side-panel rail if closed, then click 打开侧聊抽屉
    if (host.querySelector('button[aria-label="打开侧聊抽屉"]') === null) {
      const railToggle = host.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')
      expect(railToggle).not.toBeNull()
      await act(async () => { railToggle!.click() })
      await flushUi()
    }
    const openSideChatBtn = host.querySelector<HTMLButtonElement>('button[aria-label="打开侧聊抽屉"]')
    expect(openSideChatBtn).not.toBeNull()
    await act(async () => { openSideChatBtn!.click() })
    await flushUi()

    const promoteBtn = host.querySelector<HTMLButtonElement>('button[data-action="promote-side-chat"]')
    expect(promoteBtn).not.toBeNull()
    await act(async () => { promoteBtn!.click() })
    await flushUi(14)

    expect(calledUrls).toContain('/.sage/context/select')
    expect(onPromoteMatterCreated).toHaveBeenCalledTimes(1)
    const [newMatterRef, carriedSummary] = onPromoteMatterCreated.mock.calls[0]! as [string, string]
    expect(newMatterRef).toMatch(/^matter-promoted-/u)
    expect(carriedSummary).toContain('充电口松动')
    expect(selectedMatterId).toBe(newMatterRef)
    expect(linkedCalls).toContain(`link:${newMatterRef}:ws-default-d85`)
    expect(linkedCalls).toContain(`set-default:${newMatterRef}:ws-default-d85`)

    // Reopen fresh SQLite handle to prove durability across reload
    sqlite.close()
    const sqliteReloaded = openLedgerSqliteStore({ sageRoot })
    const events = sqliteReloaded.listAuditEvents(newMatterRef)
    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(events[0]?.checkpoint).toBe('INITIATED')
    sqliteReloaded.close()
  })

  it('Vein 4 (DSH 5 大原生闭环): permission policy gates write approval, queue steer/withdraw, multimodal intercept+restore, compaction hairline, Flighty telemetry', async () => {
    const baseDir = makeTempDir('sage-d85-v4-')
    const sageRoot = join(baseDir, 'sage-root')
    const homeDir = join(baseDir, 'home')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(homeDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, root: sageRoot })
    ensureSageDirectoriesSync(paths)

    // 4a) ComposerRuntimeBar permission persistence + real write-approval policy enforcement
    const bindingsFile = join(sageRoot, 'session-bindings.json')
    writeFileSync(bindingsFile, JSON.stringify({ 'matter-dsh-1': 'sess-dsh-1' }), 'utf8')
    const approvals = createApprovals({
      callBridge: async (endpoint) => {
        if (endpoint === 'session/approvals') {
          return {
            ok: true,
            result: {
              pending: [{
                requestId: 'req-write-1',
                toolName: 'bash',
                callId: 'call-1',
                reason: '写入价格配置',
                raisedAt: '2026-12-28T08:32:00Z',
                withdrawable: true,
              }],
            },
          }
        }
        if (endpoint === 'session/approve') return { ok: true, result: { accepted: true } }
        return { ok: true, result: { items: [] } }
      },
      bindingsFile,
      now: () => '2026-12-28T08:32:00Z',
      readSandboxMode: () => readRuntimeCapabilities(paths.root).sandboxMode,
    })

    const steerCalls: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url === '/.sage/knowledge/bases' && body.kind === 'runtime-capabilities-update') {
        const applied = await updateRuntimeCapabilities(paths, body as never, async () => ({ ok: true }))
        return Response.json(applied.ok
          ? { state: 'saved', baseId: 'runtime-capabilities', savedAt: applied.config.updatedAt }
          : { state: 'unavailable', reason: applied.code })
      }
      if (url === '/.sage/session/send') {
        steerCalls.push(body)
        return Response.json({ state: 'accepted', requestId: 'steer-req-1' })
      }
      return Response.json({ state: 'ok' })
    }) as typeof fetch)

    // 4c) Image attachment + text-only model intercept & one-click multimodal restore
    const setDefaultCalls: Array<{ provider: string; model: string }> = []
    const mockModelController = {
      list: async () => ({ kind: 'read' as const, routes: [], namespaceRevision: 1 }),
      saveRoute: async () => ({ kind: 'saved' as const }),
      removeRoute: async () => ({ kind: 'saved' as const }),
      saveCredential: async () => ({ kind: 'saved' as const }),
      unsetCredential: async () => ({ kind: 'saved' as const }),
      testConnection: async () => ({ kind: 'unreachable' as const }),
      providers: async () => ({ kind: 'read' as const, providers: [] }),
      saveProviderModels: async () => ({ kind: 'saved' as const }),
      saveRouting: async () => ({ kind: 'saved' as const }),
      catalog: async () => ({
        kind: 'read' as const,
        catalog: {
          default: { provider: 'deepseek', model: 'deepseek-chat' },
          groups: [{
            id: 'openai',
            name: 'OpenAI',
            models: [{ id: 'gpt-4o', name: 'GPT-4o 多模态' }],
          }],
          failures: [],
        },
      }),
      setDefault: async (req: { provider: string; model: string }) => {
        setDefaultCalls.push(req)
        return { kind: 'set' as const, selection: req }
      },
    }

    const onAction = vi.fn(async () => undefined)
    const setNotice = vi.fn()
    const composerHost = await mount(createElement(Composer, {
      draft: '请分析这张产品缺陷截图',
      changeDraft: () => undefined,
      notice: '',
      setNotice,
      navigate: () => undefined,
      busy: false,
      uncertain: false,
      hasSession: true,
      executing: false,
      paused: false,
      contextUsage: null,
      workspaceRoot: sageRoot,
      matterRef: 'matter-dsh-1',
      onAction,
      modelRoutesController: mockModelController,
      catalogDefault: 'deepseek-chat',
      sandboxMode: 'workspace-write',
      sessionColumn: true,
      expertLocked: true,
      attachments: {
        state: 'read',
        items: [{
          itemId: 'img-1',
          name: 'defect-photo.png',
          mimeType: 'image/png',
          bytes: 1200,
          stage: 'uploaded',
          thumbnailUrl: null,
        } as never],
      },
    }))

    // Switch ComposerRuntimeBar to read-only -> persists on disk -> blocks write approval!
    const permBtn = composerHost.querySelector<HTMLButtonElement>('button[aria-label="切换会话权限预设"]')!
    await act(async () => { permBtn.click() })
    const roOption = composerHost.querySelector<HTMLButtonElement>('button[data-preset="read-only"]')!
    await act(async () => { roOption.click() })
    await flushUi()
    expect(readRuntimeCapabilities(paths.root).sandboxMode).toBe('read-only')

    await approvals.read({ matterRef: 'matter-dsh-1' })
    const refusedUnderReadOnly = await approvals.answer({ matterRef: 'matter-dsh-1', requestId: 'req-write-1', outcome: 'allowed-once' })
    expect(refusedUnderReadOnly).toEqual({ state: 'refused', code: 'session-read-only-policy' })

    // Switch back to workspace-write -> write approval succeeds!
    await act(async () => { permBtn.click() })
    const rwOption = composerHost.querySelector<HTMLButtonElement>('button[data-preset="workspace-write-approval"]')!
    await act(async () => { rwOption.click() })
    await flushUi()
    expect(readRuntimeCapabilities(paths.root).sandboxMode).toBe('workspace-write')
    const allowedUnderWrite = await approvals.answer({ matterRef: 'matter-dsh-1', requestId: 'req-write-1', outcome: 'allowed-once' })
    expect(allowedUnderWrite.state).toBe('recorded')

    // Image + text-only model MUST intercept send, then one-click restore multimodal unblocks!
    const sendBtn = composerHost.querySelector<HTMLButtonElement>('button[data-composer-action="send"]')!
    await act(async () => { sendBtn.click() })
    expect(onAction).not.toHaveBeenCalled()
    expect(setNotice).toHaveBeenCalledWith(expect.stringContaining('纯文本模型不支持图片附件'))

    const restoreBtn = composerHost.querySelector<HTMLButtonElement>('button[aria-label="切回多模态模型"]')!
    expect(restoreBtn).not.toBeNull()
    await act(async () => { restoreBtn.click() })
    await flushUi()
    expect(setDefaultCalls).toEqual([{ provider: 'openai', model: 'gpt-4o' }])

    await act(async () => { sendBtn.click() })
    expect(onAction).toHaveBeenCalledTimes(1)

    // 4b + 4d + 4e) Queued follow-up steer/withdraw + compaction hairline + Flighty real telemetry
    const onQueueChange = vi.fn(async () => ({ ok: true, code: null }))
    const onSuggest = vi.fn()
    const sessionHost = await mount(createElement(DesktopSessionView, {
      title: '运营复盘',
      execution: 'executing',
      lastTurnEnd: null,
      paused: false,
      streamBroken: false,
      matterRef: 'matter-normal-dsh',
      workspaceRoot: sageRoot,
      messages: [{ role: 'user', text: '汇总本季度各站点退货归因' }],
      queue: {
        state: 'read',
        occurrences: [
          { queueItemId: 'q-steer-1', position: 'queued', preview: '优先核对德国站数据', truncated: false },
          { queueItemId: 'q-withdraw-2', position: 'queued', preview: '补充日本站趋势', truncated: false },
        ],
        reason: null,
      },
      contextUsage: {
        pressureTokens: 18_000,
        contextWindow: 128_000,
        compaction: {
          compactionId: 'cmp-1',
          trigger: 'manual',
          kind: 'summary',
          shadowedTokens: 12_400,
          provider: 'deepseek',
          model: 'deepseek-chat',
          at: '2026-12-28T08:33:00Z',
          error: null,
        },
      },
      turnProcess: {
        turn: 1,
        durationMs: 42_000,
        endedAt: null,
        iterations: 3,
        retries: 0,
        fileWrites: [
          { name: 'write_file', file: 'report.md', state: 'done', durationMs: 1200, added: 40, removed: 0, hunks: [] },
          { name: 'write_file', file: 'summary.csv', state: 'running', durationMs: null, added: null, removed: null, hunks: [] },
        ],
      },
      onQueueChange,
      onSuggest,
    }))

    expect(sessionHost.querySelector('[data-compaction-divider="true"]')).not.toBeNull()
    const flighty = sessionHost.querySelector('[data-flighty-telemetry="true"]')
    expect(flighty?.textContent).toContain('00:42')
    expect(flighty?.textContent).toContain('2/2 步骤')

    const steerBtn = sessionHost.querySelector<HTMLButtonElement>('[data-queue-item-id="q-steer-1"] button[data-action="steer-followup"]')!
    await act(async () => { steerBtn.click() })
    await flushUi()
    expect(onQueueChange).toHaveBeenCalledWith({ kind: 'remove', itemId: 'q-steer-1' })
    expect(steerCalls.some((c) => c.mode === 'steer' && c.text === '优先核对德国站数据')).toBe(true)

    const withdrawBtn = sessionHost.querySelector<HTMLButtonElement>('[data-queue-item-id="q-withdraw-2"] button[data-action="withdraw-followup"]')!
    await act(async () => { withdrawBtn.click() })
    await flushUi()
    expect(onQueueChange).toHaveBeenCalledWith({ kind: 'remove', itemId: 'q-withdraw-2' })
    expect(onSuggest).toHaveBeenCalledWith('补充日本站趋势', false)

    const flightyHost = await mount(createElement(SessionBatchProgressCard, {
      executing: true,
      lastTurnEnd: null,
      turnProcess: { turn: 2, durationMs: 65_000, endedAt: null, iterations: 4, retries: 0, fileWrites: [] },
    }))
    expect(flightyHost.querySelector('[data-flighty-telemetry="true"]')?.textContent).toContain('4/4 步骤 · 已耗时 01:05')
  })

  it('Vein 5 (A18 二级撤权模态 460px z-50): confirms [断开并撤销授权], calls real revoke IPC, persists ConnectorInstanceDTO authState=revoked & OperationStepReceipt', async () => {
    const sageRoot = makeTempDir('sage-d85-v5-')
    const vault = createConnectorSecretVault({ sageRoot, cipher: makeFakeCipher() })
    const registry = createConnectorRegistry({ sageRoot, vault })
    const receiptsStore = createOperationReceiptStore({
      filePath: join(sageRoot, 'op-receipts.json'),
      now: () => '2026-12-28T08:35:00Z',
    })

    const saved = registry.upsertConnector('conn-amazon-de', {
      displayName: 'Amazon DE SP-API',
      transport: 'http',
      url: 'https://mcp.amazon-de.example.com/v1',
      headers: { Authorization: 'Bearer tok-secret-amazon-de' },
    })
    expect(saved.ok).toBe(true)
    const metaSaved = upsertMcpMetadata(sageRoot, {
      serverName: 'conn-amazon-de',
      displayName: 'Amazon DE SP-API',
      transport: 'streamable-http',
      http: { url: 'https://mcp.amazon-de.example.com/v1', headers: {} },
      credentialRefs: ['MCP_CONN_AMAZON_DE_TOKEN'],
      authState: 'authorized',
      updatedAt: '2026-12-28T08:00:00Z',
    })
    expect(metaSaved.state).toBe('saved')
    setMcpMetadataAuthState(sageRoot, 'conn-amazon-de', 'authorized')

    let serverState: DesktopMcpServer = {
      serverName: 'conn-amazon-de',
      displayName: 'Amazon DE SP-API',
      transport: 'http',
      state: 'mounted',
      authState: 'authorized',
      configState: 'saved',
      runtimeState: 'verified_active',
      tools: ['list_orders', 'get_inventory'],
      affectedExpertIds: ['AGT-016'],
      affectedWorkflowSlugs: ['weekly-margin'],
      boundKnowledgeBaseIds: ['kb-amz-de'],
    }

    const host = await mount(createElement(ConnectorDrawer, {
      server: serverState,
      onClose: () => undefined,
      onRevoke: async (srv) => {
        const revoked = await registry.revokeConnector(srv.serverName)
        expect(revoked.ok).toBe(true)
        setMcpMetadataAuthState(sageRoot, srv.serverName, 'revoked')
        const opId = `mcp-revoke:${srv.serverName}:d85`
        const steps = [
          {
            operationId: opId,
            stepKey: 'save_connection' as const,
            state: 'succeeded' as const,
            retainedObjectSummary: `已清除 ${srv.serverName} 本机授权凭据`,
            retryableSingleStep: false,
          },
          {
            operationId: opId,
            stepKey: 'verify_auth' as const,
            state: 'succeeded' as const,
            retainedObjectSummary: '远端授权服务端已确认吊销',
            retryableSingleStep: false,
          },
        ]
        const recorded = receiptsStore.record({ operationId: opId, targetType: 'mcp', targetRef: srv.serverName, steps })
        serverState = { ...serverState, authState: 'revoked' }
        return { kind: 'revoked', remote: 'revoked', operationSteps: recorded?.steps ?? steps }
      },
    }))

    const revokeBtn = host.querySelector<HTMLButtonElement>('button[aria-label="撤销连接 conn-amazon-de"]')!
    await act(async () => { revokeBtn.click() })
    const confirmRevoke = Array.from(document.querySelectorAll<HTMLButtonElement>('.connector-revoke-dialog button'))
      .find((b) => b.textContent?.includes('确认撤销'))!
    await act(async () => { confirmRevoke.click() })
    await flushUi()

    expect(host.textContent).toContain('已撤销本机授权，并已通知远端服务')
    const persistedMeta = readMcpMetadata(sageRoot)
    expect(persistedMeta.state).toBe('read')
    if (persistedMeta.state === 'read') {
      expect(persistedMeta.entries.find((e) => e.serverName === 'conn-amazon-de')?.authState).toBe('revoked')
    }
    expect(receiptsStore.get('mcp-revoke:conn-amazon-de:d85')?.steps.length).toBe(2)
  })

  it('Vein 6 (48 审批台 / 48b 渠道抽屉 / 21 编排视图): real approval lease IPC with remote provenance, persistent Feishu/WeCom/File channels, multi-expert orchestration', async () => {
    const sageRoot = makeTempDir('sage-d85-v6-')
    const bindingsFile = join(sageRoot, 'session-bindings.json')
    writeFileSync(bindingsFile, JSON.stringify({ 'matter-48-1': 'sess-48-1' }), 'utf8')
    const approvals = createApprovals({
      callBridge: async (endpoint) => {
        if (endpoint === 'session/approvals') {
          return {
            ok: true,
            result: {
              pending: [{
                requestId: 'req-48-approve',
                toolName: 'price_draft_publish',
                callId: 'c-48',
                reason: '发布德国站调价草稿',
                raisedAt: '2026-12-28T08:35:00Z',
                withdrawable: true,
              }],
            },
          }
        }
        if (endpoint === 'session/approve') return { ok: true, result: { accepted: true } }
        return { ok: true, result: { items: [] } }
      },
      bindingsFile,
      now: () => '2026-12-28T08:35:00Z',
    })
    const initialApprovals = await approvals.read({ matterRef: 'matter-48-1' })
    expect(initialApprovals.state === 'read' && initialApprovals.pending.length === 1).toBe(true)

    const advancedIds: string[] = []
    const inboxHost = await mount(createElement(InboxDecisionPane, {
      item: {
        itemId: 'matter:matter-48-1',
        matterRef: 'matter-48-1',
        title: '德国站黑五调价审批',
        lifecycle: 'active',
        partition: 'action',
        updatedAt: '2026-12-28T08:34:00Z',
        workspaceTitle: '欧洲站定价工作区',
        triggers: [{ kind: 'pending-inputs', ref: 'req-48-approve', count: 1 }],
        acceptanceCandidateCount: 0,
        inbox: {
          source: { channelType: 'feishu', senderName: '运营总监王总', externalMessageId: 'fs-msg-9' },
          assignee: null,
          delegate: null,
          handoverNote: null,
        } as never,
      } as never,
      index: 0,
      total: 1,
      pendingApproval: {
        requestId: 'req-48-approve',
        toolName: 'price_draft_publish',
        reason: '发布德国站调价草稿',
        summary: { action: '发布调价草稿', target: 'DE-SKU-101' },
        withdrawable: true,
      } as never,
      approvalReceipts: [{
        requestId: 'req-48-prev',
        toolName: 'price_draft_publish',
        outcome: 'allowed-once',
        state: 'effective',
        submittedAt: '2026-12-28T08:20:00Z',
        via: 'remote-im',
      } as never],
      onAnswerApproval: async (matterRef, requestId, outcome) => {
        const res = await approvals.answer({ matterRef, requestId, outcome, via: 'remote-im' })
        return { ok: res.state === 'recorded', code: res.state === 'refused' ? res.code : null }
      },
      onDecisionAdvance: (id) => advancedIds.push(id),
      onIgnoreAndNext: () => undefined,
      onPrev: () => undefined,
      onNext: () => undefined,
    }))

    expect(inboxHost.querySelector('[data-remote-approval-provenance="remote-im"]')?.textContent).toContain('通过飞书远程批准')
    const approveBtn = inboxHost.querySelector<HTMLButtonElement>('button[aria-label="批准并下一条 price_draft_publish"]')!
    await act(async () => { approveBtn.click() })
    await flushUi()

    expect(advancedIds).toEqual(['matter:matter-48-1'])
    const afterApprovals = await approvals.read({ matterRef: 'matter-48-1' })
    expect(afterApprovals.state).toBe('read')
    if (afterApprovals.state === 'read') {
      const receipt = afterApprovals.receipts.find((r) => r.requestId === 'req-48-approve')
      expect(receipt?.outcome).toBe('allowed-once')
      expect(receipt?.via).toBe('remote-im')
    }

    // 48b) Persistent Feishu / WeCom / File channel config read/write & enable/pause toggle
    const feishuAdd = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'platform',
      name: '飞书审批群',
    })
    expect(feishuAdd.state).toBe('saved')
    const wecomAdd = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'wecom',
      source: 'platform',
      name: '企微值班机器人',
    })
    expect(wecomAdd.state).toBe('saved')
    const fileAdd = mutateInboxChannels(sageRoot, {
      kind: 'channel-create',
      type: 'feishu',
      source: 'file',
      name: '本地文件投递通道',
    })
    expect(fileAdd.state).toBe('saved')
    if (fileAdd.state === 'saved') {
      const paused = mutateInboxChannels(sageRoot, { kind: 'channel-update', channelId: fileAdd.id, status: 'paused' })
      expect(paused.state).toBe('saved')
    }
    const reloadedChannels = readInboxChannels(sageRoot)
    expect(reloadedChannels.state).toBe('read')
    if (reloadedChannels.state === 'read') {
      expect(reloadedChannels.channels.map((c) => `${c.type}:${c.source}:${c.status}`)).toEqual(
        expect.arrayContaining(['feishu:platform:active', 'wecom:platform:active', 'feishu:file:paused']),
      )
    }

    // 21) Multi-expert orchestration view consumes real multi-step playbook run state
    const orchHost = await mount(createElement(OrchestrationPage, {
      playbooks: [{
        playbookRef: 'pb-d85-1',
        name: '黑五新品多专家联审',
        updatedAt: '2026-12-28T08:00:00Z',
        steps: [
          { ordinal: 1, instruction: '知量核对毛利红线', expertRef: 'AGT-016' },
          { ordinal: 2, instruction: '律衡审核合规违禁词', expertRef: 'AGT-043', dependsOn: [1] },
          { ordinal: 3, instruction: '叙事定稿多语种 Listing', expertRef: 'AGT-030', dependsOn: [2] },
        ],
      } as never],
      playbookRuns: [{
        runId: 'pbrun-d85-1',
        playbookRef: 'pb-d85-1',
        playbookName: '黑五新品多专家联审',
        startedAt: '2026-12-28T08:30:00Z',
        steps: [
          { ordinal: 1, instruction: '知量核对毛利红线', expertRef: 'AGT-016', status: 'succeeded' },
          { ordinal: 2, instruction: '律衡审核合规违禁词', expertRef: 'AGT-043', status: 'running' },
          { ordinal: 3, instruction: '叙事定稿多语种 Listing', expertRef: 'AGT-030', status: 'unrun' },
        ],
      } as never],
    }))
    expect(orchHost.textContent).toContain('黑五新品多专家联审')
    expect(orchHost.textContent).toContain('已完成')
    expect(orchHost.textContent).toContain('运行中')
  })

  it('Vein 7 (A08g / A08h 多模态与 5 大专业舞台真输出路由): real runtime outputs auto-render Atelier 3.0 workbenches & slide into 840px stage', async () => {
    // 1) Real deterministic calculator MCP JSON
    const calcOut = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        selling_price: '49.90',
        landed_cogs: '12.50',
        platform_referral_fee: '7.49',
        fulfillment_fee: '3.20',
        return_reserve: '1.00',
        min_target_margin_pct: '25.00',
      },
    })
    expect(calcOut.ok).toBe(true)

    const rawRuntimeResults = [
      {
        resultId: 'res-calc-1',
        tool: 'mcp__sage_commerce_operators__gross_margin_breakeven_roas',
        title: '毛利与保本 ROAS 核算',
        at: '2026-12-28T08:40:00Z',
        turn: 1,
        type: 'text',
        text: JSON.stringify(calcOut.ok ? calcOut.invocation : {}),
      },
      {
        resultId: 'res-sent-1',
        tool: 'store_sentiment',
        title: '情绪分析三件套',
        at: '2026-12-28T08:40:05Z',
        turn: 1,
        type: 'store-sentiment',
        card: {
          mode: 'result',
          title: '无线耳机评论情绪三件套',
          asin: 'B0D85TEST1',
          marketplace: 'DE',
          timeWindow: '90d',
          reviewCount: 480,
          estimatedCredits: 24,
          initialSafeReplaced: true,
          deliverables: [
            { kind: 'report', filename: 'sentiment-report.md', summary: '归因报告' },
          ],
        },
      },
      {
        resultId: 'res-review-1',
        tool: 'content_review',
        title: '内容合规审核',
        at: '2026-12-28T08:40:10Z',
        turn: 1,
        type: 'content-review',
        report: {
          baselinePackageRevisionId: 'rev-d85-001',
          coverageState: 'complete',
          riskSummary: 'has_risk',
          operationState: 'idle',
          proposals: [{
            proposalId: 'p-1',
            ruleCitation: 'UWG §5 德国绝对化禁词',
            replacementText: '支持日常清洁防护',
            occurrenceRef: {
              filePath: 'listing.md',
              revisionId: 'rev-d85-001',
              startLine: 1,
              endLine: 2,
              exactQuote: '100% 零细菌',
            },
          }],
        },
      },
      {
        resultId: 'res-diag-1',
        tool: 'commerce_diagnostics',
        title: '独立站诊断',
        at: '2026-12-28T08:40:15Z',
        turn: 1,
        type: 'commerce-diagnostics',
        diagnostics: {
          coreMetrics: {
            sessions: { state: 'ok', value: 12400, periodLabel: '近7天' },
            conversionRatePct: { state: 'ok', value: 3.4, periodLabel: '近7天' },
            adSpend: { state: 'ok', value: 4200, currency: 'USD', periodLabel: '近7天' },
            roas: { state: 'missing', periodLabel: '近7天' },
          },
          derivedInsights: [{ hypothesisId: 'hyp-1', statement: '移动端结账跳出率偏高' }],
          actions: [],
        },
      },
      {
        resultId: 'res-insight-1',
        tool: 'market_insights',
        title: '市场洞察',
        at: '2026-12-28T08:40:20Z',
        turn: 1,
        type: 'market-insights',
        items: [{
          insightId: 'mi-1',
          claimText: '欧洲区消费者对 Type-C 快充需求同比增长 41%',
          evidenceLevel: 'high_confidence',
          occurrenceRefs: [{ docId: 'q4-survey.md', docTitle: 'Q4 调研纪要', excerpt: '41% 受访者首选 Type-C' }],
        }],
      },
    ]

    const projected = createToolResults({
      declarations: () => rawRuntimeResults,
      artifactRecord: () => undefined,
    }).list()
    expect(projected.state).toBe('read')
    const parsed = parseToolResults(projected)
    expect(parsed?.state).toBe('read')
    if (parsed?.state === 'read') {
      const kinds = parsed.results.map((r) => r.state === 'read' ? r.businessCard?.kind : null)
      expect(kinds).toEqual([
        'deterministic-calculator',
        'store-sentiment',
        'content-review',
        'commerce-diagnostics',
        'market-insights',
      ])
    }

    const nodes = assembleConversation({
      executing: false,
      turns: [{
        runSeq: 1,
        turn: 1,
        userText: '输出五大专业分析',
        assistantText: '已完成五大专业分析。',
        parts: [],
      } as never],
      toolResults: parsed,
    })

    function StageHarness() {
      const stage = useArtifactStageController({ initialOpen: false })
      return createElement('div', null,
        createElement('div', { 'data-thread': 'true' }, renderConversationNodes(nodes, {})),
        stage.open && stage.request !== null ? createElement(ArtifactStagePane, {
          request: stage.request,
          onClose: stage.close,
          children: createElement('div', { 'data-stage-body': 'true' }, stage.request.title),
        }) : null,
      )
    }

    const host = await mount(createElement(StageHarness))
    const entries = host.querySelectorAll('.workbench-thread-entry, [data-workbench-entry]')
    expect(entries.length).toBeGreaterThanOrEqual(5)

    // Click first workbench CTA -> slides into 840px ArtifactStagePane!
    const stageBtn = host.querySelector<HTMLButtonElement>('.artifact-trigger-cta')
    expect(stageBtn).not.toBeNull()
    await act(async () => { stageBtn!.click() })
    await flushUi()
    expect(host.querySelector('.artifact-stage-pane')).not.toBeNull()

    // Markdown protocol blocks: code block + wide sage-table + sage-chart -> Atelier 3.0 + stage event
    const stageEvents: CustomEvent[] = []
    const onStageEvent = (e: Event) => stageEvents.push(e as CustomEvent)
    window.addEventListener('sage:open-artifact-stage', onStageEvent)
    const mdText = [
      '```python\nmargin = (49.9 - 12.5) / 49.9\n```',
      '',
      '```sage-table\n{"title":"SKU 利润明细","wide":true,"columns":[{"key":"sku","label":"SKU"},{"key":"price","label":"售价","numeric":true},{"key":"cost","label":"成本","numeric":true},{"key":"fee","label":"佣金","numeric":true},{"key":"net","label":"净利","numeric":true}],"rows":[{"sku":"DE-01","price":49.9,"cost":12.5,"fee":7.5,"net":29.9}]}\n```',
      '',
      '```sage-chart\n{"kind":"waterfall","title":"单品利润瀑布","unit":"$","steps":[{"label":"售价","delta":49.9,"kind":"start"},{"label":"成本","delta":-12.5},{"label":"净利","delta":37.4,"kind":"total"}]}\n```',
    ].join('\n')
    const mdHost = await mount(createElement(MarkdownText, { text: mdText }))
    expect(mdHost.querySelector('.mm-code-s3')).not.toBeNull()
    expect(mdHost.querySelector('.mm-table-card')).not.toBeNull()
    expect(mdHost.querySelector('.mm-chart-card')).not.toBeNull()
    const chartStageBtn = mdHost.querySelector<HTMLButtonElement>('.mm-chart-card .artifact-trigger-cta')!
    await act(async () => { chartStageBtn.click() })
    window.removeEventListener('sage:open-artifact-stage', onStageEvent)
    expect(stageEvents.length).toBeGreaterThanOrEqual(1)
  })

  it('Vein 8 (55b Excel Diff 原子写回 & 16c 时光机无损回滚): real .xlsx diff writeback + 16c rollback restores 100% byte-for-byte SHA-256', async () => {
    const root = makeTempDir('sage-d85-v8-')
    const workspaceRoot = join(root, 'workspace')
    const dataRoot = join(root, 'sage-root')
    mkdirSync(workspaceRoot, { recursive: true })
    mkdirSync(join(dataRoot, 'matter-links'), { recursive: true })
    writeFileSync(join(dataRoot, 'matter-links', 'workspace-paths.json'), JSON.stringify({ 'ws-d85': workspaceRoot }), 'utf8')

    const shared = ['站点售价', '毛利率', '保本 ROAS', '总营收'] as const
    const beforeSheet = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$26.90</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>24.5%</v></c></row>'
    const draftSheet = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>$31.90</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>27.9%</v></c></row>'

    const targetXlsx = join(workspaceRoot, 'pricing.xlsx')
    const draftXlsx = join(workspaceRoot, 'pricing.draft.xlsx')
    const originalBytes = buildOoxmlWorkbook(beforeSheet, shared)
    const draftBytes = buildOoxmlWorkbook(draftSheet, shared)
    writeFileSync(targetXlsx, originalBytes)
    writeFileSync(draftXlsx, draftBytes)
    const originalSha256 = sha256Labeled(originalBytes)

    const wiring = createExcelDiffWiring({
      dataRoot,
      parentWindow: () => null,
      trustedWorkspaceRoot: (matterRef) => (matterRef === 'matter-xlsx-1' ? workspaceRoot : undefined),
      artifactOf: () => undefined,
    })

    const providers = createUnavailableFirstService(null, {
      excelDiffReview: createExcelDiffReviewRunner({
        callerBinding: { correlation: 'corr-d85-xlsx' },
        framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
        excelDiffLocal: wiring.providers.excelDiffLocal,
      }),
      excelDiffConfirm: wiring.providers.excelDiffConfirm,
    })
    const fetcher = routeFetch(providers)
    vi.stubGlobal('fetch', fetcher)

    // 55b: Open diff review & confirm atomic writeback
    const opened = await openDesktopExcelDiff({ matterRef: 'matter-xlsx-1', path: 'pricing.xlsx' })
    expect(opened.state).toBe('opened')
    if (opened.state !== 'opened') return
    expect(opened.review.originalSha256).toBe(originalSha256)
    const confirmed = await confirmDesktopExcelDiff(opened.review.reviewId)
    expect(confirmed.state).toBe('written')

    const writtenBytes = readFileSync(targetXlsx)
    expect(sha256Labeled(writtenBytes)).not.toBe(originalSha256)

    // Read snapshot list from real main-process engine
    const listedSnapshots = await listDesktopExcelWritebackSnapshots({ matterRef: 'matter-xlsx-1' })
    expect(listedSnapshots.state).toBe('snapshots-listed')
    if (listedSnapshots.state !== 'snapshots-listed') return
    expect(listedSnapshots.snapshots.length).toBeGreaterThanOrEqual(1)

    // 16c: Mount UndoWritebackStack & click one-click rollback
    const rollbackHost = await mount(createElement(UndoWritebackStack, {
      defaultOpen: true,
      excelSnapshotsLoaded: true,
      excelSnapshots: listedSnapshots.snapshots,
      onRollbackExcelSnapshot: async (snapshotId, options) => {
        const res = await rollbackDesktopExcelSnapshot({
          snapshotId,
          matterRef: 'matter-xlsx-1',
          ...(options?.forceOverwriteConflict ? { forceOverwriteConflict: true } : {}),
        })
        return res.state === 'rolled-back'
          ? { ok: true, receiptRef: res.receiptRef }
          : { ok: false, code: res.state === 'refused' ? res.code : 'rollback-failed' }
      },
    }))

    const undoBtn = Array.from(rollbackHost.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => /回滚|撤销写回/u.test(b.textContent ?? '') && !b.disabled)!
    expect(undoBtn).toBeDefined()
    await act(async () => { undoBtn.click() })
    await flushUi()

    // Assert 100% byte-for-byte SHA-256 restoration!
    const restoredBytes = readFileSync(targetXlsx)
    expect(sha256Labeled(restoredBytes)).toBe(originalSha256)
    expect(restoredBytes.equals(originalBytes)).toBe(true)
  })

  it('Vein 9 (03d 本机密钥直连 & 纯手机 403 激活横幅 + L3-DEFECT-01 单飞门控): BYOK path, URL whitelist, focus refresh, zero 403x4 storm', async () => {
    // 1) 01 -> local-byok hits /.sage/login?mode=local-byok
    const loginUrls: string[] = []
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL) => {
      loginUrls.push(String(input))
      return Response.json({ state: 'signed-in' })
    }) as typeof fetch)
    await runDesktopAccountAction({
      action: 'local-byok',
      setAccountBusy: () => undefined,
      setLoginConverging: () => undefined,
      setNotice: () => undefined,
      withdraw: () => undefined,
      refreshAccount: async () => undefined,
    })
    expect(loginUrls).toContain('/.sage/login?mode=local-byok')

    // 2) Activation URL safety whitelist (same-origin sagegogo.com or relative path only!)
    expect(sanitizeActivationUrl('/pages/auth.html?return=%2Fstore%2F')).toBe('/pages/auth.html?return=%2Fstore%2F')
    expect(sanitizeActivationUrl('https://sagegogo.com/pages/auth.html')).toBe('https://sagegogo.com/pages/auth.html')
    expect(sanitizeActivationUrl('https://evil.attacker.example/phish')).toBeUndefined()
    expect(sanitizeActivationUrl('javascript:alert(1)')).toBeUndefined()

    // 3) Phone-only 403 activation banner + window focus auto-refresh /.sage/cloud-commerce?resource=account
    const focusFetchUrls: string[] = []
    vi.stubGlobal('fetch', (async (input: RequestInfo | URL) => {
      focusFetchUrls.push(String(input))
      return Response.json({ state: 'read', account: { id: 'acc-activated-1' } })
    }) as typeof fetch)
    const refreshNow = vi.fn()
    const unlinkedProjection = {
      activeBillingAccountId: null,
      accounts: [],
      syncErrorKind: 'website_unlinked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    } as unknown as BillingAccountProjection
    const overlayHost = await mount(createElement(DesktopShellOverlays, {
      state: { kind: 'read', runtime: 'ready' } as never,
      currentPage: '新任务',
      searchOpen: false,
      setSearchOpen: () => undefined,
      searchTrigger: { current: null },
      navigate: () => undefined,
      setPage: () => undefined,
      setComposeNew: () => undefined,
      setSelectedWorkspaceId: () => undefined,
      setInitialExpertId: () => undefined,
      setFocusTaskInput: () => undefined,
      setNotice: () => undefined,
      openMatterFromRoster: () => undefined,
      openArtifactById: () => undefined,
      refreshNow,
      billingAccounts: unlinkedProjection,
      firstAccountConfirmed: true,
      onConfirmFirstAccount: () => undefined,
      workspaceLocked: false,
      workspaceLockReason: null,
      onUnlockWorkspace: () => undefined,
    }))
    expect(overlayHost.querySelector('[data-account-activation-banner="true"]')).not.toBeNull()
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await flushUi()
    expect(focusFetchUrls).toContain('/.sage/cloud-commerce?resource=account')
    expect(refreshNow).toHaveBeenCalled()
    expect(overlayHost.querySelector('[data-account-activation-banner="true"]')).toBeNull()

    // 4) L3-DEFECT-01 single-flight gate: 4 concurrent calls on 403 desktop-account-not-linked hit /api/desktop/account ONLY ONCE!
    const sageRoot = makeTempDir('sage-d85-v9-')
    const header = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'at+jwt' }), 'utf8').toString('base64url')
    const payload = Buffer.from(JSON.stringify({
      iss: 'https://auth.sagegogo.com/oidc',
      sub: 'usr_phone_only_01',
      aud: 'https://api.store.sagegogo.com',
      scope: 'openid profile desktop.commerce.read desktop.store',
      exp: 1_960_000_000,
    }), 'utf8').toString('base64url')
    const vault = signInTestVault('usr_phone_only_01', `${header}.${payload}.sig`)

    const v9RootEligibility = createRootEligibility()
    v9RootEligibility.activate(sageRoot)
    let upstreamAccountCalls = 0
    const ccService = createCloudCommerceSessionService({
      vault,
      sageRoot,
      rootEligibility: v9RootEligibility,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://sagegogo.com' },
      fetchImpl: (async (url) => {
        if (String(url).includes('/api/desktop/account')) {
          upstreamAccountCalls += 1
          await new Promise((r) => setTimeout(r, 15))
          return new Response(JSON.stringify({
            error: {
              code: 'desktop-account-not-linked',
              activation_url: '/pages/auth.html?return=%2Fstore%2F',
            },
          }), { status: 403, headers: { 'content-type': 'application/json' } })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as typeof fetch,
    })

    const results = await Promise.all([
      ccService.read({ resource: 'account' }),
      ccService.read({ resource: 'subscriptions' }),
      ccService.read({ resource: 'billing-accounts' }),
      ccService.read({ resource: 'usage' }),
    ])
    expect(upstreamAccountCalls).toBe(1)
    for (const r of results) {
      const json = await r.json() as { state?: string; code?: string; data?: { syncErrorKind?: string } }
      const unlinked = json.code === 'desktop-account-not-linked' || json.data?.syncErrorKind === 'website_unlinked'
      expect(unlinked).toBe(true)
    }
  })

  it('Vein 10 (云端商业闭环与 Store V2 全链路): A01 catalog/signup, A20c default brand:"*" AccessPlan + .sagepack mount + AccessReceipt, A13/A13b ledger & appeal state machine', async () => {
    const baseDir = makeTempDir('sage-d85-v10-')
    const sageRoot = join(baseDir, 'sage-root')
    const homeDir = join(baseDir, 'home')
    mkdirSync(sageRoot, { recursive: true })
    mkdirSync(homeDir, { recursive: true })
    const paths = resolveSagePaths({ home: homeDir, root: sageRoot })
    ensureSageDirectoriesSync(paths)
    setSagepackTrustRingForTests([SAGEPACK_TEST_KEY_V1.trustKey])

    const ACCOUNT_ID = '33333333-4444-4555-8666-777777777777'
    const PLAN_ID = '11111111-2222-4333-8444-555555555555'
    const PLAN_CODE = 'AP-20261228-D85A'
    const HMAC_KEY = 'wave-d85-access-plan-hmac-key'

    // Build signed .sagepack bundle
    const kbSrcDir = join(sageRoot, 'pack-src')
    mkdirSync(kbSrcDir, { recursive: true })
    writeFileSync(join(kbSrcDir, 'de-compliance.md'), '# 德国站合规基线\n禁止医疗与绝对化宣称。\n', 'utf8')
    const exported = exportSagepack({
      exportedAt: '2026-12-28T00:00:00Z',
      expert: { id: 'compliance-steward', name: '律衡', role: '跨境合规规则核验' },
      sop: ['仅引用公开平台官方合规基线，只读挂载于 sage_pack 作用域。'],
      toolsets: ['knowledge_readonly_retrieve'],
      approvalPolicy: { mode: 'ask-every-write', scopes: ['read_only', 'sage_pack'] },
      bundleId: 'kb-de-compliance-d85',
      artifactKind: 'knowledge_base',
      files: [{ path: 'clauses/de-compliance.md', content: readFileSync(join(kbSrcDir, 'de-compliance.md'), 'utf8') }],
    }, { privateKeyPem: SAGEPACK_TEST_KEY_V1.privateKeyPem, kid: SAGEPACK_TEST_KEY_V1.kid })
    expect(exported.ok).toBe(true)
    if (!exported.ok) return
    const kbBundle = {
      slug: 'kb-de-compliance-d85',
      asset_kind: 'knowledge_base',
      pinned_version: '1.0.0',
      name: '德国站合规知识包',
      ownershipScope: 'sage_pack',
      sagepackBundle: exported.bundle,
    }
    const sagepackSha = sha256Hex(Buffer.from(canonicalJson(kbBundle.sagepackBundle), 'utf8'))

    // Build AccessPlan with default brand: "*"
    const operatingScope = {
      schema_version: '1.0',
      brand: '*' as const,
      market: ['DE'],
      channel: ['amazon'],
      product: '*',
      period: { mode: 'unbounded' as const },
      campaign: '*',
    }
    const kbDelivery = {
      delivery_mode: 'signed_sagepack_archive' as const,
      signature_alg: 'ed25519' as const,
      artifact_sha256: sagepackSha,
      target_mount_subpath: 'knowledge/sage_pack/kb-de-compliance-d85.sagepack',
      requires_host_restart: false,
    }
    const items: AccessPlanItemWire[] = [{
      slug: 'kb-de-compliance-d85',
      asset_kind: 'knowledge_base',
      pinned_version: '1.0.0',
      capability_standard_version: '1.0.0',
      engine_interface_version: 'sage-pack-v1',
      dependency_tier: 'all',
      required: true,
      permission_tier: 'read_only',
      sanbao_bucket: '知识中心',
      required_connectors: [],
      artifact_delivery: kbDelivery,
    }]
    const payload = {
      schema_version: ACCESS_PLAN_SCHEMA_VERSION,
      plan_id: PLAN_ID,
      plan_code: PLAN_CODE,
      plan_kind: 'initial' as const,
      account_id: ACCOUNT_ID,
      created_by_user_id: 'usr_d85_store',
      issued_at: '2026-12-28T01:00:00Z',
      expires_at: '2027-01-28T01:00:00Z',
      max_permission_tier: 'read_only' as const,
      operating_scope: operatingScope,
      operating_scope_sha256: sha256Hex(Buffer.from(canonicalJson(operatingScope), 'utf8')),
      sanbao_resource_mapping: { 工作流: [], 专家: [], 知识中心: ['kb-de-compliance-d85'], 扩展: [], 自动化: [] },
      items,
    }
    const canonicalPayload = canonicalJson(payload)
    const payloadSha256 = sha256Hex(Buffer.from(canonicalPayload, 'utf8'))
    const signature = createHmac('sha256', HMAC_KEY).update(canonicalPayload, 'utf8').digest('hex')

    const receivedReceipts: Record<string, unknown>[] = []
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/api/desktop/store/accounts') {
        writeHttpJson(res, 200, {
          accounts: [{ id: ACCOUNT_ID, name: 'Sage D8.5 旗舰账户', kind: 'enterprise', role: 'owner' }],
        })
        return
      }
      if (url.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}`) {
        writeHttpJson(res, 200, {
          plan_id: PLAN_ID,
          plan_code: PLAN_CODE,
          account_id: ACCOUNT_ID,
          plan_state: 'issued',
          receipt_overall_state: 'pending',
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
            max_permission_tier: 'read_only',
          },
        })
        return
      }
      if (url.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}/artifacts/kb-de-compliance-d85`) {
        writeHttpJson(res, 200, {
          plan_code: PLAN_CODE,
          artifact_delivery: kbDelivery,
          bundle: kbBundle,
        })
        return
      }
      if (url.pathname === `/api/desktop/store/access-plans/${PLAN_CODE}/receipt`) {
        const parsed = JSON.parse(await readHttpBody(req)) as Record<string, unknown>
        receivedReceipts.push(parsed)
        writeHttpJson(res, 200, {
          plan_code: PLAN_CODE,
          plan_state: 'succeeded',
          idempotent_replay: false,
          receipt: {
            receipt_id: 'rcpt-d85-0001',
            overall_state: 'succeeded',
            retained_safe_components: true,
            host_instance_id: parsed.host_instance_id,
            host_version: parsed.host_version,
            plan_sha256: parsed.plan_sha256,
            items: parsed.items,
            reported_at: parsed.reported_at,
            created_at: '2026-12-28T08:45:01Z',
          },
        })
        return
      }
      writeHttpJson(res, 404, { code: 'not-found' })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
    serversToClose.push(() => new Promise<void>((resolve) => server.close(() => resolve())))

    const jwtHeader = Buffer.from(JSON.stringify({ alg: 'ES384', typ: 'at+jwt' }), 'utf8').toString('base64url')
    const jwtPayload = Buffer.from(JSON.stringify({
      iss: 'https://auth.sagegogo.com/oidc',
      sub: 'usr_d85_store',
      aud: 'https://api.store.sagegogo.com',
      scope: 'openid profile desktop.commerce.read desktop.store offline_access',
      exp: 1_960_000_000,
    }), 'utf8').toString('base64url')
    const token = `${jwtHeader}.${jwtPayload}.sig`
    const vault = signInTestVault('usr_d85_store', token)

    // A01: catalog & prelaunch signup persistence
    const catalogStore = createStoreWorkflowCatalogStore({
      sageRoot,
      resolveOwner: () => ({ issuer: 'https://auth.sagegogo.com/oidc', subject: 'usr_d85_store' }),
    })
    const signup = catalogStore.queueLocalSignup({ workflow: 'de-vat-filing', notify: true })
    expect(signup.workflow).toBe('de-vat-filing')
    expect(catalogStore.readSignups().some((s) => s.workflow === 'de-vat-filing')).toBe(true)

    // A20c: signed AccessPlan (brand:"*") -> preview -> confirm mount .sagepack -> AccessReceipt synced
    const v10RootEligibility = createRootEligibility()
    v10RootEligibility.activate(paths.root)
    const localFetch = ((url: RequestInfo | URL, init?: RequestInit) =>
      fetch(String(url).replace(/^https:\/\/(?:store\.)?sagegogo\.com/u, baseUrl), init)) as typeof fetch
    const ledger = openLedgerSqliteStore({ sageRoot: paths.root, knownSecrets: [token] })
    const guardQueue = createAccessPlanReceiptQueue({
      sageRoot: paths.root,
      reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
    })
    let seq = 0
    const playbookStore = createPlaybookStore({
      filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
      runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
      now: () => '2026-12-28T08:45:00Z',
      nextId: () => `pb-d85-${String(++seq)}`,
      isRunBlocked: (pb) => guardQueue.isPlaybookBlocked(pb),
    })
    const automationStore = createAutomationStore({
      definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
      runsFile: join(paths.root, DATA_FILES.automationRuns),
      now: () => '2026-12-28T08:45:00Z',
      nextId: () => `auto-d85-${String(++seq)}`,
      randomKey: () => Buffer.alloc(32, 0x62),
      checkAccessPlanBlock: (def) => guardQueue.isAutomationBlocked(def),
      execute: async (ref) => ({ ok: true, runRef: `run-${ref}` }),
    })
    const connectorRegistry = createConnectorRegistry({
      sageRoot: paths.root,
      vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: makeFakeCipher() }),
    })
    const accessPlanHandlers = createMainAccessPlanSessionHandlers({
      paths,
      hostInstanceId: 'sage-d85-host-01',
      hostVersion: '0.3.2',
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
      rootEligibility: v10RootEligibility,
      vault,
      playbookStore,
      automationStore,
      connectorRegistry,
      fetchImpl: localFetch,
      ledgerStore: ledger,
      nowMs: () => Date.parse('2026-12-28T08:45:00Z'),
    })

    const sessionService = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
      sageRoot: paths.root,
      vault,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      rootEligibility: v10RootEligibility,
      openExternal: async () => undefined,
      accessPlanHandlers,
      fetchImpl: localFetch,
    })

    const previewRes = await sessionService.read({ resource: 'store-access-plan-preview', code: PLAN_CODE } as never)
    const preview = await previewRes.json() as StoreAccessPlanPreviewRead
    expect(preview).toMatchObject({ state: 'read', planCode: PLAN_CODE, payloadSha256, maxPermissionTier: 'read_only' })
    expect(preview.addedComponents.some((c) => c.slug === 'kb-de-compliance-d85')).toBe(true)

    const confirmedRes = await sessionService.action({
      action: 'store-access-plan-confirm',
      code: PLAN_CODE,
      frozenPlanDigest: preview.frozenPlanDigest,
      retainSafeComponents: true,
    } as never)
    const confirmed = await confirmedRes.json() as StoreAccessPlanConfirmRead
    expect(confirmed.state).toBe('mounted')
    expect(confirmed.overallState).toBe('succeeded')
    expect(confirmed.receiptSync.syncState).toBe('synced')
    expect(confirmed.items.some((m) => m.slug === 'kb-de-compliance-d85' && m.state === 'succeeded')).toBe(true)
    expect(existsSync(join(paths.root, 'knowledge', 'sage_pack', 'kb-de-compliance-d85.sagepack'))).toBe(true)
    const mountedKbs = readKnowledgeBases(paths.root)
    expect(mountedKbs.state === 'read' && mountedKbs.bases.some((b) => b.name.includes('德国站合规知识包'))).toBe(true)
    expect(receivedReceipts.length).toBeGreaterThanOrEqual(1)
    ledger.close()

    // A13/A13b: billing ledger & refund parsing + quote/appeal state machine contract
    const ledgerParsed = parseUsageLedgerSnapshot({
      summary: {
        periodLabel: '2026-12 账期',
        accountLabel: 'Sage D8.5 旗舰账户',
        spentCredits: 88,
        reservedCredits: 10,
        refundedCredits: 12,
        availableCredits: 112,
        syncComplete: true,
      },
      entries: [{
        entryId: 'led-1',
        referenceNo: 'REF-D85-001',
        occurredAt: '2026-12-28T08:46:00Z',
        title: '申诉退费 · 用户舆情分析',
        detail: '申诉成立原路退回 12 credits',
        kind: 'refund',
        statusLabel: '已退费',
        creditsDelta: 12,
        creditsDisplay: '+12 credits',
        runId: 'R123456789',
      }],
      syncedAt: '2026-12-28T08:46:00Z',
      nextOffset: null,
    })
    expect(ledgerParsed).not.toBeNull()
    expect(ledgerParsed?.entries[0]?.creditsDelta).toBe(12)
    expect(buildUsageLedgerCsv(ledgerParsed!.entries)).toContain('REF-D85-001')

    const approvedAppeal = parseAppealVerdict({
      state: 'decided',
      number: 'AP-20261228-01',
      status: 'appeal_approved',
      refund_credits: 12,
      decision_reason: '样本缺失率超过阈值，复核成立',
      decided_at: '2026-12-28T08:46:00Z',
    })
    expect(approvedAppeal?.outcome).toBe('appeal_approved')
    expect(approvedAppeal?.creditsLabel).toBe('+12 credits')

    const rejectedAppeal = parseAppealVerdict({
      state: 'decided',
      number: 'AP-20261228-02',
      status: 'appeal_rejected',
      refund_credits: 0,
      decision_reason: '原产出已全部符合交付基线',
      decided_at: '2026-12-28T08:47:00Z',
    })
    expect(rejectedAppeal?.outcome).toBe('appeal_rejected')
    expect(rejectedAppeal?.creditsLabel).toBe('不予退费')
  })
})
