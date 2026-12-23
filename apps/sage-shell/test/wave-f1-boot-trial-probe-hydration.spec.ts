/**
 * Wave F1 (ADR-0698) fixture-free integration verification (zero `src/web-harness/`):
 * 1. B-02: Deferred 01b root-gate -> hydrateHostOnBoot -> host.start() -> MCP connector mount order.
 * 2. B-05: Cold-boot overdue automation catch-up (0 TDZ ReferenceError) + idempotent `powerMonitor` resume.
 * 3. Trial parity: `GET /.sage/login?mode=trial`, `02` onboarding scope + default workspace creation,
 *    all 4 `A08f` deterministic calculators, and `safeStorage`-only API key (zero plaintext fallback).
 * 4. `03b` CredentialGuideCard wired to real Main `credentialsPort` + `modelConfig` + local `node:http`
 *    server (`401 -> auth_failed`, `200 -> verified`, closed port -> `network_unreachable` + retry).
 */
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false },
}))

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { claimAndProvisionTrialRootSync } from '../src/main/shell/sage-boot-state.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createMainSealedCredentialWiring } from '../src/main/authority/sealed-credential-store.js'
import type { SafeStorageCipherPort } from '../src/main/authority/token-vault-persistence.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { invokeDeterministicCalculatorTool } from '../src/main/commerce/deterministic-calculator-service.js'
import { createDomainAutomationWiring } from '../src/main/main-domain-wiring.js'
import { runGatedBootHydrationAndHostStart } from '../src/main/runtime/boot-host-hydration.js'
import { ensureRuntimeCapabilitiesPatchInitializedSync } from '../src/main/runtime/runtime-capabilities-store.js'
import { createModelConfig } from '../src/main/settings/model-config.js'
import {
  adoptInitialDefaultBusinessWorkspace,
  createMainPreferencesAndSettingsWiring,
  ensureInitialDefaultWorkspace,
} from '../src/main/settings/onboarding-workspace-init.js'
import { createCredentials } from '../src/main/authority/instance-credential.js'
import { hydrateSealedCredentialOverlay } from '../src/host/bridge-endpoints.js'
import { installHardenedMcpConnectors } from '../src/host/hardened-mcp-connectors.js'
import { resolveSagePaths, type SagePaths } from '../src/profile/paths.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { CredentialGuideCard } from '../src/product/app/desktop/desktop-home-content.js'
import { createInstanceCredentialController } from '../src/product/app/desktop/settings/instance-credential.js'
import { createModelRoutesController } from '../src/product/app/desktop/settings/model-routes.js'
import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { writeAtomicBytes0600 } from '../src/persistence/atomic-json-store.js'
import { readFileSync as readRaw } from 'node:fs'

const tempDirs: string[] = []
const activeCleanups: Array<() => void | Promise<void>> = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeMockKeychainCipher(available = true): SafeStorageCipherPort {
  const prefix = Buffer.from('MOCKSEAL:')
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain: string) => Buffer.concat([prefix, Buffer.from(plain, 'utf8')]),
    decryptString: (buf: Buffer) => {
      if (!buf.subarray(0, prefix.byteLength).equals(prefix)) throw new Error('bad-seal')
      return buf.subarray(prefix.byteLength).toString('utf8')
    },
  }
}

function makeSagePaths(base: string): SagePaths {
  const home = join(base, 'home')
  const root = join(base, 'sage-root')
  mkdirSync(home, { recursive: true })
  const paths = resolveSagePaths({ home, root, platform: process.platform })
  mkdirSync(paths.root, { recursive: true })
  mkdirSync(paths.harnessHome, { recursive: true })
  mkdirSync(join(paths.root, 'authority'), { recursive: true })
  mkdirSync(join(paths.root, 'preferences'), { recursive: true })
  mkdirSync(join(paths.root, 'automation'), { recursive: true })
  return paths
}

function scanTreeForSubstring(dir: string, needle: string): string[] {
  const hits: string[] = []
  const visit = (current: string): void => {
    for (const entry of readdirSync(current)) {
      const full = join(current, entry)
      const st = statSync(full)
      if (st.isDirectory()) visit(full)
      else if (st.isFile() && st.size <= 2 * 1024 * 1024) {
        if (readRaw(full, 'utf8').includes(needle)) hits.push(full)
      }
    }
  }
  if (existsSync(dir)) visit(dir)
  return hits
}

function setInputValue(input: HTMLInputElement, next: string): void {
  const win = input.ownerDocument.defaultView!
  const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(input, next)
    input.dispatchEvent(new win.Event('input', { bubbles: true }))
  })
}

async function flushUi(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })
}

function startLocalProbeServer(handler: (authHeader: string | undefined, url: string) => { status: number; body: unknown }): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const out = handler(req.headers.authorization, req.url ?? '/')
      res.writeHead(out.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(out.body))
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo
      resolve({ server, baseUrl: `http://127.0.0.1:${String(addr.port)}/v1` })
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => { server.close(() => resolve()) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  while (activeCleanups.length > 0) await activeCleanups.pop()?.()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

describe('Wave F1 (ADR-0698) fixture-free runtime closure', () => {
  it('Test 1 (B-02): enforces 01b root-gate -> hydrateHostOnBoot -> host.start -> MCP connector mount with encrypted token', async () => {
    const root = makeTempDir('sage-f1-b02-')
    const paths = makeSagePaths(root)
    const token = 'mcp-secret-token-f1-9876543210'
    const cipher = makeMockKeychainCipher(true)

    const seedWiring = createMainSealedCredentialWiring({
      sageRoot: paths.root,
      harnessHome: paths.harnessHome,
      cipher,
      callBridge: async () => ({ ok: true, result: {} }),
      identitySession: () => ({ sessionRef: 'sess-1' }),
    })
    expect(seedWiring.sealedStore.setSecret('MCP_TEST_CONNECTOR_TOKEN', token).ok).toBe(true)
    expect(readFileSync(seedWiring.sealedStore.filePath, 'utf8')).not.toContain(token)

    // Minimal local HTTP MCP server requiring Authorization: Bearer <token>.
    const mcpServer = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'unauthorized' }))
        return
      }
      let raw = ''
      req.on('data', (chunk) => { raw += String(chunk) })
      req.on('end', () => {
        const msg = JSON.parse(raw || '{}') as { id?: number; method?: string }
        res.writeHead(200, { 'content-type': 'application/json' })
        if (msg.method === 'initialize') {
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'f1-mcp', version: '1.0.0' } } }))
          return
        }
        if (msg.method === 'tools/list') {
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'ping_ok', description: 'ok', inputSchema: { type: 'object', properties: {} } }] } }))
          return
        }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }))
      })
    })
    await new Promise<void>((resolve) => mcpServer.listen(0, '127.0.0.1', () => resolve()))
    activeCleanups.push(() => closeServer(mcpServer))
    const mcpUrl = `http://127.0.0.1:${String((mcpServer.address() as AddressInfo).port)}/mcp`

    const events: string[] = []
    let hydrateDoneAt = 0
    let hostStartAt = 0
    let staged: Readonly<Record<string, string>> = {}
    let resolveGate!: (admitted: boolean) => void
    const gatePromise = new Promise<boolean>((resolve) => { resolveGate = resolve })

    const bootWiring = createMainSealedCredentialWiring({
      sageRoot: paths.root,
      harnessHome: paths.harnessHome,
      cipher,
      callBridge: async () => ({ ok: false, code: 'bridge-host-not-ready' }),
      identitySession: () => ({ sessionRef: 'sess-1' }),
      stageBootCredentials: (entries) => {
        staged = { ...entries }
        return Object.keys(entries).length
      },
      isHostActive: () => false,
    })

    const bootTask = runGatedBootHydrationAndHostStart({
      runRootGate: async () => {
        const ok = await gatePromise
        if (ok) events.push('root-gate-admitted')
        return ok
      },
      hydrateHostOnBoot: async () => {
        const out = await bootWiring.hydrateHostOnBoot()
        hydrateDoneAt = Date.now()
        events.push('hydrateHostOnBoot')
        return out
      },
      startHost: async () => {
        hostStartAt = Date.now()
        events.push('host.start')
        const credService = {
          describe: async (ref: string) => ({ configured: false, source: null, writable: true, ref }),
          resolve: async () => undefined,
        }
        const registeredTools: string[] = []
        const hostCtx = {
          get: (name: string) => (name === 'credentials' ? credService : name === 'tools' ? { register: (def: { name: string }) => { registeredTools.push(def.name); return () => undefined } } : undefined),
          provide: () => undefined,
        }
        expect(hydrateSealedCredentialOverlay(hostCtx, staged)).toBe(1)
        events.push('installHardenedMcpConnectors')
        const installer = await installHardenedMcpConnectors(hostCtx, {
          sageRoot: paths.root,
          allowPrivateNetwork: true,
          rows: [{
            id: 'mcp-client-f1-test',
            config: {
              transport: 'streamable-http',
              serverName: 'f1-test',
              url: mcpUrl,
              expandTemplates: true,
              headers: { Authorization: 'Bearer ${credential:MCP_TEST_CONNECTOR_TOKEN}' },
            },
          }],
          toolDefinitionFactory: (_ctx, spec) => ({ name: spec.name }),
        })
        activeCleanups.push(() => installer.dispose())
        return { installer, registeredTools }
      },
    })

    // While 01b confirmation is pending, neither hydration nor host.start may execute.
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(events).toEqual([])

    resolveGate(true)
    const outcome = await bootTask
    expect(outcome.state).toBe('started')
    expect(events).toEqual(['root-gate-admitted', 'hydrateHostOnBoot', 'host.start', 'installHardenedMcpConnectors'])
    expect(hydrateDoneAt).toBeLessThanOrEqual(hostStartAt)
    if (outcome.state === 'started') {
      expect(outcome.ready.installer.failures).toEqual([])
      expect(outcome.ready.installer.installed).toHaveLength(1)
      expect(outcome.ready.registeredTools).toContain('mcp__f1-test__ping_ok')
    }
  })

  it('Test 2 (B-05): runs cold-boot overdue catch-up with 0 ReferenceError and idempotent powerMonitor resume', async () => {
    const root = makeTempDir('sage-f1-b05-')
    const paths = makeSagePaths(root)
    let nowIso = '2026-12-20T10:00:00.000Z'
    const automationDir = join(paths.root, 'automation')
    const sealer = createDeviceSealer({
      keyFile: join(automationDir, '.device-key'),
      directory: automationDir,
      randomKey: () => Buffer.alloc(32, 7),
    })
    // Seed an overdue rule using `catchUpPolicy: 'run_once_on_wake'` alias.
    writeAtomicBytes0600(
      join(paths.root, DATA_FILES.automationDefinitions),
      sealer.seal({
        schemaVersion: 'sage.automation.definitions.v1',
        definitions: [{
          definitionId: 'def-wake-1',
          name: '休眠唤醒补跑巡检',
          schedule: { kind: 'minutes', everyMinutes: 30 },
          playbookRef: 'pb-wake-1',
          enabled: true,
          nextRunAt: '2026-12-20T09:00:00.000Z',
          catchUpPolicy: 'run_once_on_wake',
        }],
      }),
    )
    const runs: string[] = []
    const powerMonitor = new EventEmitter()
    const wiring = createDomainAutomationWiring({
      paths,
      notify: () => undefined,
      send: async () => ({ state: 'refused' as const, code: 'unused' }),
      callBridge: async () => ({ ok: true, result: {} }),
      execute: async (playbookRef) => {
        runs.push(`${playbookRef}@${nowIso}`)
        return { ok: true, runRef: `run-${String(runs.length)}` }
      },
      deferInitialCatchUp: true,
      powerMonitor,
      now: () => nowIso,
    })
    activeCleanups.push(() => wiring.stop())

    // Cold-boot deferred catch-up executes exactly once with zero TDZ ReferenceError.
    expect(() => wiring.runWakeCatchUp(nowIso)).not.toThrow()
    await flushUi()
    expect(runs).toEqual(['pb-wake-1@2026-12-20T10:00:00.000Z'])

    // Repeating resume for the same period is a no-op; advancing past nextRunAt fires exactly once.
    powerMonitor.emit('resume')
    await flushUi()
    expect(runs).toHaveLength(1)

    nowIso = '2026-12-20T11:00:00.000Z'
    powerMonitor.emit('resume')
    powerMonitor.emit('resume')
    await flushUi()
    expect(runs).toEqual([
      'pb-wake-1@2026-12-20T10:00:00.000Z',
      'pb-wake-1@2026-12-20T11:00:00.000Z',
    ])
  })

  it('Test 3 (Trial parity): persists GET /.sage/login?mode=trial, 02 onboarding + default workspace, 4 A08f calculators, and safeStorage fail-closed', async () => {
    const root = makeTempDir('sage-f1-trial-')
    const docsDir = makeTempDir('sage-f1-docs-')
    const paths = makeSagePaths(root)
    const cipher = makeMockKeychainCipher(true)
    const vault = createTokenVault({ mintSessionRef: () => 'trial-sess-1' })

    const workspaces: Array<{ workspaceId: string; path: string; title: string }> = []
    const readWorkspaces = async () => ({
      state: 'read' as const,
      entries: workspaces.map((w) => ({ workspaceId: w.workspaceId, path: w.path, title: w.title })),
      order: workspaces.map((w) => w.workspaceId),
      frames: 1,
      unapplied: 0,
    })

    const { settingsWiring } = createMainPreferencesAndSettingsWiring({
      paths,
      nativeTheme: { shouldUseDarkColors: false, themeSource: 'system' },
      onRebindQuickLaunch: () => undefined,
      onOnboardingCompleted: () => ensureInitialDefaultWorkspace({
        readWorkspaces,
        adoptDefaultWorkspace: () => adoptInitialDefaultBusinessWorkspace({
          documentsDir: docsDir,
          paths,
          trialActive: true,
          env: {},
          protectedRoots: [paths.root],
          readWorkspaces,
          callBridge: async (endpoint, payload) => {
            if (endpoint === 'workspace/create') {
              const reqPath = (payload?.[0] as { path: string }).path
              const entry = { workspaceId: 'ws-default-1', path: reqPath, title: '默认工作区' }
              workspaces.push(entry)
              return { ok: true, result: { workspace: entry } }
            }
            return { ok: false, code: 'unsupported' }
          },
        }),
      }),
    })

    const providers = createSageAppServiceProviders({
      vault,
      adapter: { startLogin: async () => ({ ok: false, code: 'unused' }), refreshSession: async () => ({ ok: false, code: 'unused' }), revokeSession: async () => undefined } as never,
      viewState: { status: 'ready', message: 'ok', retryable: true },
      callerBinding: { origin: 'dsh-app://app', correlation: 'f1-corr', sessionRef: 'trial-sess-1' },
      trialActive: true,
      provisionTrialRoot: (now) => claimAndProvisionTrialRootSync(paths, now),
      sagePaths: paths,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }),
      settings: settingsWiring.settings,
      settingsSave: settingsWiring.settingsSave,
      onboarding: settingsWiring.onboarding,
    })

    // 1) Local trial login persists trial root & policy and activates session.
    const loginRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/login?mode=trial', { method: 'GET' }),
      { callerBinding: { origin: 'dsh-app://app', correlation: 'f1-login' }, providers },
    )
    expect(loginRes.status).toBe(202)
    expect(await loginRes.json()).toMatchObject({ auth: 'signed-in', authMode: 'trial' })
    expect(existsSync(paths.trialOrganizationPolicyFile)).toBe(true)

    // 2) Completing 02 onboarding persists scope (shared with 74 Profile) and creates default workspace.
    const settingsRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          family: 'onboarding',
          patch: { completed: true, step: 3, roleTitle: '北美跨境运营负责人', markets: ['美国'], channels: ['Amazon'], categories: ['家用小家电'] },
        }),
      }),
      { callerBinding: { origin: 'dsh-app://app', correlation: 'f1-onboarding', sessionRef: vault.identitySession()!.sessionRef }, providers },
    )
    expect(settingsRes.status).toBe(200)
    expect(await settingsRes.json()).toMatchObject({ state: 'saved', family: 'onboarding' })
    expect(settingsWiring.settings().families.onboarding).toMatchObject({
      completed: true,
      roleTitle: '北美跨境运营负责人',
      markets: ['美国'],
      channels: ['Amazon'],
      categories: ['家用小家电'],
    })
    expect(workspaces).toHaveLength(1)
    expect(existsSync(workspaces[0]!.path)).toBe(true)

    // 3) Trial mode initializes built-in commerce operators MCP patch and executes all 4 A08f calculators.
    expect(ensureRuntimeCapabilitiesPatchInitializedSync(paths)).toBe(true)
    expect(readFileSync(join(paths.root, 'cordis.local.patch.yml'), 'utf8')).toContain('mcp-client-sage-commerce-operators')
    const calcMargin = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: { selling_price: '29.99', landed_cogs: '6.50', platform_referral_fee: '4.50', fulfillment_fee: '5.20', return_reserve: '1.20', min_target_margin_pct: '20' },
    })
    const calcFreight = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'USD',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg', quantity_unit: 'carton' },
      inputs: { carton_length: '50', carton_width: '40', carton_height: '30', actual_weight_per_carton: '8', carton_count: 10, dimensional_divisor: '6000', rate_tiers: [{ min_weight: '0', max_weight: '200', rate_per_unit_weight: '1.50' }] },
    })
    const calcCompliance = invokeDeterministicCalculatorTool('listing_compliance_threshold', {
      currency: 'USD',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: { marketplace: 'US', package_length: '40', package_width: '25', package_height: '15', package_weight: '2.5', max_allowed_longest_side: '45', max_allowed_length_plus_girth: '165', max_allowed_weight: '9', title_char_length: 120, max_allowed_title_chars: 200 },
    })
    const calcQuote = invokeDeterministicCalculatorTool('tiered_1688_procurement_quote', {
      currency: 'CNY',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: { order_qty: 500, moq: 200, mold_or_setup_fee: '1000', domestic_freight_fee: '300', price_brackets: [{ min_qty: 200, max_qty: 999, unit_price: '18.50' }] },
    })
    for (const outcome of [calcMargin, calcFreight, calcCompliance, calcQuote]) {
      expect(outcome.ok).toBe(true)
      if (outcome.ok) expect(outcome.invocation.outputs).not.toBeNull()
    }

    // 4) Trial API key persists sealed via safeStorage with 0 plaintext on disk, and fails closed when unavailable.
    const secret = 'sk-trial-secret-9876543210'
    const sealedWiring = createMainSealedCredentialWiring({
      sageRoot: paths.root,
      harnessHome: paths.harnessHome,
      cipher,
      callBridge: async () => ({ ok: true, result: { saved: true } }),
      identitySession: () => vault.identitySession(),
    })
    expect(await sealedWiring.credentialsPort({ action: 'set', name: 'DEEPSEEK_API_KEY', value: secret }))
      .toEqual({ state: 'saved', name: 'DEEPSEEK_API_KEY' })
    expect(scanTreeForSubstring(paths.root, secret)).toEqual([])

    const unavailableCred = createMainSealedCredentialWiring({
      sageRoot: paths.root,
      harnessHome: paths.harnessHome,
      cipher: makeMockKeychainCipher(false),
      callBridge: async () => { throw new Error('must-not-fallback-to-plaintext') },
      identitySession: () => vault.identitySession(),
    })
    expect(await unavailableCred.credentialsPort({ action: 'set', name: 'DEEPSEEK_API_KEY', value: secret }))
      .toEqual({ state: 'refused', code: 'safe-storage-unavailable', retryable: false })
  })

  it('Test 4 (03b real HTTP probe): drives idle -> saving -> verifying -> auth_failed (401) -> verified (200) -> network_unreachable', async () => {
    const root = makeTempDir('sage-f1-probe-')
    const paths = makeSagePaths(root)
    const cipher = makeMockKeychainCipher(true)
    const validKey = 'sk-live-valid-key-200'
    const invalidKey = 'sk-wrong-key-401'

    const { server, baseUrl } = await startLocalProbeServer((auth, url) => {
      if (url === '/v1/models' && auth === `Bearer ${validKey}`) {
        return { status: 200, body: { data: [{ id: 'deepseek-chat' }] } }
      }
      return { status: 401, body: { error: { message: 'invalid api key' } } }
    })
    activeCleanups.push(() => closeServer(server))

    const { sealedStore } = createMainSealedCredentialWiring({
      sageRoot: paths.root,
      harnessHome: paths.harnessHome,
      cipher,
      callBridge: async () => ({ ok: true, result: { saved: true } }),
      identitySession: () => ({ sessionRef: 'probe-sess' }),
    })
    const credentialsPort = createCredentials(async () => ({ ok: true, result: { saved: true } }), () => ({ sessionRef: 'probe-sess' }), {
      sealedStore,
      harnessHome: paths.harnessHome,
    })
    const modelRoutesPort = createModelConfig(
      async () => ({ ok: false, code: 'bridge-offline' }),
      () => ({ sessionRef: 'probe-sess' }),
      () => '2026-12-20T12:00:00.000Z',
      {
        sealedStore,
        baseUrlOverrides: { 'deepseek-official': baseUrl },
        probeTimeoutMs: 8_000,
        allowLoopbackProbe: true,
      },
    )

    const localFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (url === '/.sage/credentials') {
        return Response.json(await credentialsPort(body as Parameters<typeof credentialsPort>[0]))
      }
      if (url === '/.sage/model-config') {
        return Response.json(await modelRoutesPort(body as Parameters<typeof modelRoutesPort>[0]))
      }
      return Response.json({ state: 'refused', code: 'unrouted' }, { status: 404 })
    }

    const credCtrl = createInstanceCredentialController(localFetch)
    const routesCtrl = createModelRoutesController(localFetch)
    const onSaved = vi.fn()

    const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1/' })
    const savedGlobals = new Map<string, PropertyDescriptor | undefined>()
    const installGlobal = (key: string, value: unknown): void => {
      savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
    }
    for (const [key, value] of [
      ['window', dom.window],
      ['document', dom.window.document],
      ['HTMLElement', dom.window.HTMLElement],
      ['HTMLInputElement', dom.window.HTMLInputElement],
      ['Node', dom.window.Node],
      ['Event', dom.window.Event],
      ['MouseEvent', dom.window.MouseEvent],
      ['navigator', dom.window.navigator],
    ] as const) installGlobal(key, value)
    vi.resetModules()
    const { createRoot } = await import('react-dom/client')
    const container = dom.window.document.createElement('div')
    dom.window.document.body.append(container)
    const reactRoot = createRoot(container)
    activeCleanups.push(() => {
      act(() => reactRoot.unmount())
      container.remove()
      dom.window.close()
      for (const [key, desc] of savedGlobals) {
        if (desc === undefined) delete (globalThis as Record<string, unknown>)[key]
        else Object.defineProperty(globalThis, key, desc)
      }
    })

    act(() => {
      reactRoot.render(createElement(CredentialGuideCard, {
        guide: {
          onConfigure: () => undefined,
          onDismiss: () => undefined,
          onSave: (value) => credCtrl.save(value),
          onTest: () => routesCtrl.testConnection('deepseek-official'),
        },
        onSaved,
      }))
    })

    const section = () => container.querySelector('section.sg-credential-guide')!
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="DeepSeek API Key"]')!
    const submit = () => container.querySelector<HTMLButtonElement>('button[aria-label="保存 API Key"]')!
    expect(section().getAttribute('data-phase')).toBe('idle')

    // 401 rejected -> auth_failed, onSaved NOT called.
    setInputValue(input(), invalidKey)
    await act(async () => { submit().click() })
    await flushUi()
    expect(section().getAttribute('data-phase')).toBe('auth_failed')
    expect(onSaved).not.toHaveBeenCalled()

    // 200 accepted -> verified, onSaved called, zero plaintext on disk.
    setInputValue(input(), validKey)
    await act(async () => { submit().click() })
    await flushUi()
    expect(section().getAttribute('data-phase')).toBe('verified')
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(scanTreeForSubstring(paths.root, validKey)).toEqual([])
    expect(scanTreeForSubstring(paths.root, invalidKey)).toEqual([])

    // Shut down server -> network_unreachable with retry affordance.
    await closeServer(server)
    setInputValue(input(), validKey)
    await act(async () => { submit().click() })
    await flushUi()
    expect(section().getAttribute('data-phase')).toBe('network_unreachable')
    expect(container.querySelector('button[aria-label="重新探测"]')).not.toBeNull()
  })
})
