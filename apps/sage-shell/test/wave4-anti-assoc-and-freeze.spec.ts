import { createIsolatedMemoryPartitionDriver } from './support/store-memory-partition.js'
/**
 * Wave 4 acceptance — anti-association isolation, proxy fail-closed, write freeze, PII scrub
 * (`SAGE-W4-01` / `SAGE-W4-02`, `ADR-0669`). Proven with no Electron and no outbound network:
 * 1. two store partitions -> 100% cookie isolation, 0 crossover; 2. an `allowedWorkspaces` mismatch
 * refuses the DE store under the US workspace; 3. a dead dedicated proxy against a live loopback
 * target -> 100% fail-closed with exactly 0 direct requests observed by that target; 4.
 * `commerce/stores.json` holds 0 plaintext proxy credentials; 5. `isTrusted: false` clicks on seller
 * write buttons are 100% blocked and every refusal lands in `ledger-v1.sqlite3`; 6. read-only order
 * refresh masks buyer name / phone / email / street completely and sums net revenue to the cent.
 */
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { createStorePartitionVault, type StoreSecretVaultPort } from '../src/main/commerce/store-partition-vault.js'
import {
  createStoreProxyKillSwitch,
  parseDedicatedProxyEndpoint,
  type WebRequestBeforeSurface,
} from '../src/main/shell/store-proxy-killswitch.js'
import {
  createCommerceWriteFreezeGuard,
  evaluateSellerDomAction,
  evaluateSellerPartitionNavigation,
} from '../src/main/shell/commerce-write-freeze.js'
import {
  buildInventoryFacts,
  runControlledStoreReadonlyRefresh,
  summarizeOrders,
  type StoreOrderLine,
} from '../src/main/commerce/store-data-refresh-pipeline.js'
import { openLedgerSqliteStore } from '../src/persistence/ledger-sqlite-store.js'

const BUYER_NAMES = ['Max Mustermann', 'Anna Schmidt']
const BUYER_PHONES = ['+49 151 1234 5678', '+49 170 987 6543']
const BUYER_EMAILS = ['max.mustermann@example.test', 'anna.schmidt@example.test']
const BUYER_STREETS = ['Lindenstrasse 14', 'Bahnhofstrasse 5']

const ORDERS: StoreOrderLine[] = [
  { orderId: '112-9078-0001', sku: 'ST-001', units: 2, unitPrice: 29.99, refund: 0,
    buyerName: BUYER_NAMES[0] as string, buyerPhone: BUYER_PHONES[0] as string,
    buyerEmail: BUYER_EMAILS[0] as string, shipStreet: BUYER_STREETS[0] as string },
  { orderId: '112-9078-0002', sku: 'ST-002', units: 1, unitPrice: 15.5, refund: 1.25,
    buyerName: BUYER_NAMES[1] as string, buyerPhone: BUYER_PHONES[1] as string,
    buyerEmail: BUYER_EMAILS[1] as string, shipStreet: BUYER_STREETS[1] as string },
]

let root = ''
let usWorkspace = ''
let deWorkspace = ''

function fakeVault(): StoreSecretVaultPort & { readonly sealed: Map<string, string> } {
  const sealed = new Map<string, string>()
  return {
    sealed,
    setSecret(refId, plaintext) { sealed.set(refId, plaintext); return { ok: true } },
    getSecret(refId) { return sealed.get(refId) ?? null },
  }
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'sage-w4-'))
  usWorkspace = join(root, 'ws-us')
  deWorkspace = join(root, 'ws-de')
  mkdirSync(usWorkspace, { recursive: true, mode: 0o700 })
  mkdirSync(deWorkspace, { recursive: true, mode: 0o700 })
})

afterEach(() => { rmSync(join(root, 'data'), { recursive: true, force: true }) })
afterAll(() => { rmSync(root, { recursive: true, force: true }) })

describe('SAGE-W4-01 physical store partition isolation', () => {
  it('keeps two partitions 100% isolated with zero cookie crossover', async () => {
    const vault = createStorePartitionVault({ sageRoot: root, vault: fakeVault(), partitionDriver: createIsolatedMemoryPartitionDriver() })
    expect(vault.registerStore({ storeId: 'store_us', displayName: 'US 旗舰店', platform: 'amazon_seller_central',
      market: 'US', allowedWorkspaces: [usWorkspace] }).ok).toBe(true)
    expect(vault.registerStore({ storeId: 'store_de', displayName: 'DE 欧站店铺', platform: 'amazon_seller_central',
      market: 'DE', allowedWorkspaces: [deWorkspace] }).ok).toBe(true)

    const us = vault.openAuthorizedStoreSession({ storeId: 'store_us', activeWorkspaceRoot: usWorkspace })
    const de = vault.openAuthorizedStoreSession({ storeId: 'store_de', activeWorkspaceRoot: deWorkspace })
    expect(us.ok).toBe(true)
    expect(de.ok).toBe(true)
    if (!us.ok || !de.ok) return
    expect(us.session.partitionName).toBe('persist:sage_store_store_us')
    expect(us.session.partitionName).not.toBe(de.session.partitionName)

    await us.session.setCookie({ url: 'https://sellercentral.amazon.com/x', name: 'session-id', value: 'US-SECRET-1' })
    await de.session.setCookie({ url: 'https://sellercentral.amazon.com/x', name: 'session-id', value: 'DE-SECRET-2' })
    await us.session.setStorageItem('https://sellercentral.amazon.com', 'ua-fp', 'US-FINGERPRINT')
    await de.session.setStorageItem('https://sellercentral.amazon.com', 'ua-fp', 'DE-FINGERPRINT')

    const usCookies = await us.session.getCookies({ url: 'https://sellercentral.amazon.com' })
    const deCookies = await de.session.getCookies({ url: 'https://sellercentral.amazon.com' })
    expect(usCookies.map((c) => c.value)).toEqual(['US-SECRET-1'])
    expect(deCookies.map((c) => c.value)).toEqual(['DE-SECRET-2'])
    expect(usCookies.filter((c) => c.value.includes('DE-'))).toHaveLength(0)
    expect(deCookies.filter((c) => c.value.includes('US-'))).toHaveLength(0)
    expect(await us.session.getStorageItem('https://sellercentral.amazon.com', 'ua-fp')).toBe('US-FINGERPRINT')
    expect(await de.session.getStorageItem('https://sellercentral.amazon.com', 'ua-fp')).toBe('DE-FINGERPRINT')
  })

  it('refuses the DE store when the active workspace is the US matter workspace', () => {
    const vault = createStorePartitionVault({ sageRoot: root, vault: fakeVault(), partitionDriver: createIsolatedMemoryPartitionDriver() })
    const verdict = vault.authorizeStoreOpen({ storeId: 'store_de', activeWorkspaceRoot: usWorkspace })
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.code).toBe('ERR_STORE_WORKSPACE_MISMATCH')
  })

  it('stores zero plaintext proxy credentials on disk and seals them into the vault', () => {
    const vaultPort = fakeVault()
    const vault = createStorePartitionVault({ sageRoot: root, vault: vaultPort, partitionDriver: createIsolatedMemoryPartitionDriver() })
    const registered = vault.registerStore({
      storeId: 'store_proxy', displayName: '代理隔离店铺', platform: 'meta_bm', market: 'US',
      allowedWorkspaces: [usWorkspace],
      dedicatedProxyUrl: 'http://proxyuser:proxysecret123@proxy.example.net:8080',
    })
    expect(registered.ok).toBe(true)
    const raw = readFileSync(vault.filePath, 'utf8')
    expect(raw).not.toContain('proxysecret123')
    expect(raw).not.toContain('proxyuser')
    expect(raw).not.toContain('@')
    expect(raw).toContain('proxy.example.net:8080')
    expect(vaultPort.sealed.get('proxy_store_store_proxy')).toBe('proxyuser:proxysecret123')
    expect(vault.resolveProxyAuthInMemory('store_proxy')).toEqual({ username: 'proxyuser', password: 'proxysecret123' })
    expect(lstatSync(vault.filePath).mode & 0o777).toBe(0o600)
  })
})

describe('SAGE-W4-01 proxy fail-closed kill-switch', () => {
  let targetServer: Server
  let targetPort = 0
  let targetHits = 0
  let deadProxyPort = 0

  beforeAll(async () => {
    targetServer = createServer((_req, res) => { targetHits += 1; res.writeHead(200).end('LEAKED-HOST-IP') })
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => {
      targetPort = (targetServer.address() as { port: number }).port
      resolve()
    }))
    const occupied = createServer()
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', resolve))
    deadProxyPort = (occupied.address() as { port: number }).port
    await new Promise<void>((resolve) => occupied.close(() => resolve()))
  })

  afterAll(async () => { await new Promise<void>((resolve) => targetServer.close(() => resolve())) })

  it('rejects DIRECT, multi-clause, credential-bearing and malformed proxy rules', () => {
    expect(parseDedicatedProxyEndpoint('DIRECT').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('http://a.example:8080;DIRECT').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('http://u:p@a.example:8080').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('ftp://a.example:21').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('not a url').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('http://a.example:0').ok).toBe(false)
    expect(parseDedicatedProxyEndpoint('http://127.0.0.1:8080')).toEqual({
      ok: true, scheme: 'http:', host: '127.0.0.1', port: 8080, cleanRule: 'http://127.0.0.1:8080',
    })
  })

  it('trips the kill-switch on a dead dedicated proxy and lets 0 requests reach the target', async () => {
    const vault = createStorePartitionVault({ sageRoot: root, vault: fakeVault(), partitionDriver: createIsolatedMemoryPartitionDriver() })
    expect(vault.registerStore({ storeId: 'store_ks', displayName: '熔断店铺', platform: 'shopify_admin',
      market: 'US', allowedWorkspaces: [usWorkspace] }).ok).toBe(true)
    const opened = vault.openAuthorizedStoreSession({ storeId: 'store_ks', activeWorkspaceRoot: usWorkspace })
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    const session = opened.session
    const killSwitch = createStoreProxyKillSwitch({
      storeId: 'store_ks',
      partitionSession: session,
      dedicatedProxyRule: `http://127.0.0.1:${String(deadProxyPort)}`,
      probeTimeoutMs: 400,
      allowTestLoopbackTarget: true,
    })

    const applied = await killSwitch.applyStrictPartitionProxy()
    expect(applied).toEqual({
      ok: false,
      code: 'ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH',
      safetyScreen: { titleZh: '专属代理离线 · 已启动防关联断网保护', detailZh: expect.any(String) },
    })
    expect(killSwitch.isKillSwitchTripped()).toBe(true)
    expect(killSwitch.lastFailureReason()).toBe('ECONNREFUSED')
    expect(session.getAppliedProxy()).toEqual({ proxyRules: 'http://0.0.0.0:1', proxyBypassRules: '<-loopback>' })

    const url = `http://127.0.0.1:${String(targetPort)}/orders.csv`
    const dispatched = await killSwitch.dispatchGuardedHttpGet(url)
    if (dispatched.ok) return expect(dispatched.ok).toBe(false)
    expect(dispatched.code).toBe('ERR_DEDICATED_PROXY_OFFLINE_KILLSWITCH')
    expect('safetyScreen' in dispatched && dispatched.safetyScreen?.titleZh).toContain('防关联断网保护')
    expect(targetHits).toBe(0)

    const cancelled: string[] = []
    const allowed: string[] = []
    const webRequest: WebRequestBeforeSurface = {
      onBeforeRequest(listener) {
        listener({ url }, (response) => { (response.cancel ? cancelled : allowed).push(url) })
      },
    }
    killSwitch.attachWebRequestInterception(webRequest)
    expect(cancelled).toEqual([url])
    expect(allowed).toEqual([])
    expect(targetHits).toBe(0)
  })

  it('blocks SSRF, private-space and metadata targets before any proxy is consulted', async () => {
    const vault = createStorePartitionVault({ sageRoot: root, vault: fakeVault(), partitionDriver: createIsolatedMemoryPartitionDriver() })
    expect(vault.registerStore({ storeId: 'store_ssrf', displayName: 'SSRF 店铺', platform: 'meta_bm',
      market: 'US', allowedWorkspaces: [usWorkspace] }).ok).toBe(true)
    const opened = vault.openAuthorizedStoreSession({ storeId: 'store_ssrf', activeWorkspaceRoot: usWorkspace })
    if (!opened.ok) return expect(opened.ok).toBe(true)
    const killSwitch = createStoreProxyKillSwitch({ storeId: 'store_ssrf', partitionSession: opened.session })
    const refused = ['http://169.254.169.254/latest/meta-data/', 'http://10.0.0.8/admin', 'http://192.168.1.1/',
      'http://100.64.0.1/', 'http://[fd00::1]/', 'https://metadata.google.internal/', 'https://localhost:9/']
    for (const url of refused) {
      const verdict = await killSwitch.evaluateStoreOutboundRequest(url)
      expect(verdict.allowed, url).toBe(false)
      if (!verdict.allowed) expect(verdict.code, url).toBe('ERR_STORE_SSRF_BLOCKED')
    }
    expect(targetHits).toBe(0)
  })
})

describe('SAGE-W4-02 seller write freeze and Passkey navigation', () => {
  const HIGH_RISK_LABELS = ['Update Budget', 'Publish Price', 'Delete Listing', 'Issue Refund', '确认退款', '发布改价', '日预算提交']

  it('blocks 100% of untrusted high-risk seller write clicks in STRICT_READONLY', () => {
    let blocked = 0
    for (const label of HIGH_RISK_LABELS) {
      for (const isTrusted of [false, true]) {
        const verdict = evaluateSellerDomAction({ isTrusted, buttonLabel: label })
        expect(verdict.allowed, `${label} trusted=${String(isTrusted)}`).toBe(false)
        expect(verdict.code).toBe('ERR_SELLER_WRITE_FROZEN')
        if (!verdict.allowed) blocked += 1
      }
    }
    expect(blocked).toBe(HIGH_RISK_LABELS.length * 2)
    expect(evaluateSellerDomAction({ isTrusted: false, buttonLabel: '查看订单' }).allowed).toBe(false)
    expect(evaluateSellerDomAction({ isTrusted: true, actionKind: 'WRITE' }).allowed).toBe(false)
    expect(evaluateSellerDomAction({ isTrusted: true, buttonLabel: '导出订单报表' }).allowed).toBe(true)
    expect(evaluateSellerDomAction({ isTrusted: false, buttonLabel: '查看订单' }, 'GUARDED_WRITE').allowed).toBe(true)
  })

  it('keeps a real user gesture for Passkey login while denying every popup escape', () => {
    const ctx = { storeOrigin: 'https://sellercentral.amazon.com', sessionState: 'SESSION_ACTIVE' as const }
    expect(evaluateSellerPartitionNavigation({
      url: 'https://sellercentral.amazon.com/ap/signin', isMainFrame: true,
      disposition: 'foreground-tab', initiatedBy: 'user-submitted-link', isTrustedGesture: true,
    }, ctx)).toMatchObject({ allowed: true, code: 'ALLOW_SAME_PARTITION_GESTURE' })
    expect(evaluateSellerPartitionNavigation({
      url: 'https://sellercentral.amazon.com/ap/webauthn', isMainFrame: false,
      disposition: 'new-window', isTrustedGesture: true,
    }, ctx).code).toBe('DENY_POPUP_ESCAPE')
    expect(evaluateSellerPartitionNavigation({
      url: 'https://evil.example/x', isMainFrame: true, disposition: 'foreground-tab', isTrustedGesture: true,
    }, ctx).code).toBe('DENY_CROSS_PARTITION_ESCAPE')
    expect(evaluateSellerPartitionNavigation({
      url: 'https://sellercentral.amazon.com/ap/signin', isMainFrame: true,
      disposition: 'foreground-tab', initiatedBy: 'script',
    }, ctx).allowed).toBe(false)
    expect(evaluateSellerPartitionNavigation({
      url: 'https://sellercentral.amazon.com/x', isMainFrame: false, disposition: 'foreground-tab',
    }, ctx).code).toBe('ALLOW_SAME_PARTITION_SUBFRAME')
    expect(evaluateSellerPartitionNavigation({
      url: 'not-a-url', isMainFrame: true, disposition: 'foreground-tab',
    }, ctx).code).toBe('DENY_INVALID_URL')
    expect(evaluateSellerPartitionNavigation({
      url: 'https://evil.example/login', isMainFrame: true, disposition: 'foreground-tab', isTrustedGesture: true,
    }, { ...ctx, sessionState: 'REAUTH_REQUIRED' as const }).code).toBe('DENY_SESSION_REAUTH_REQUIRED')
  })

  it('logs every interception into ledger-v1.sqlite3', () => {
    const ledgerRoot = mkdtempSync(join(root, 'ledger-'))
    const ledger = openLedgerSqliteStore({ sageRoot: ledgerRoot })
    ledger.ensureMatter('matter_w4_freeze')
    const guard = createCommerceWriteFreezeGuard({
      storeId: 'store_us', storeOrigin: 'https://sellercentral.amazon.com',
      sessionState: 'SESSION_ACTIVE', ledger, matterId: 'matter_w4_freeze',
    })
    expect(guard.writeFreezeMode).toBe('STRICT_READONLY')
    for (const label of ['Update Budget', 'Publish Price']) {
      expect(guard.evaluateDomAction({ isTrusted: false, buttonLabel: label }).allowed).toBe(false)
      expect(guard.evaluateDomAction({ isTrusted: true, buttonLabel: label }).allowed).toBe(false)
    }
    expect(guard.evaluateHttp({ method: 'POST' }).allowed).toBe(false)
    expect(guard.evaluateHttp({ method: 'GET' }).allowed).toBe(true)
    expect(lstatSync(ledger.dbPath).mode & 0o777).toBe(0o600)
    ledger.checkpointWal()
    const events = ledger.listAuditEvents('matter_w4_freeze')
    ledger.close()
    expect(events).toHaveLength(5)
    expect(events.every((e) => e.toolOrAction === 'ERR_SELLER_WRITE_FROZEN')).toBe(true)
    expect(events.every((e) => e.payloadJson.includes('ERR_SELLER_WRITE_FROZEN'))).toBe(true)
  })
})

describe('SAGE-W4-02 controlled read-only refresh', () => {
  it('sums net revenue exactly to the cent', () => {
    const summary = summarizeOrders(ORDERS)
    expect(summary.grossRevenueUsd).toBe(75.48)
    expect(summary.refundsUsd).toBe(1.25)
    expect(summary.netRevenueUsd).toBe(74.23)
    expect(summary.orderCount).toBe(2)
    expect(summary.unitsSold).toBe(3)
  })

  it('applies the 90% inventory lock to sellable stock', () => {
    const facts = buildInventoryFacts([
      { sku: 'ST-001', sellableUnits: 120, inboundUnits: 40, avgDailySales: 6 },
      { sku: 'ST-002', sellableUnits: 30, inboundUnits: 0, avgDailySales: 5 },
      { sku: 'ST-003', sellableUnits: 10, inboundUnits: 0, avgDailySales: 0 },
    ], 96)
    expect(facts[0]).toMatchObject({ daysOfSupply: 20, lockableUnits: 108, lockCleared: true })
    expect(facts[1]).toMatchObject({ daysOfSupply: 6, lockableUnits: 27, lockCleared: false })
    expect(facts[2]).toMatchObject({ daysOfSupply: null, lockableUnits: 9, lockCleared: false })
  })

  it('refuses to run without an active session', () => {
    const outcome = runControlledStoreReadonlyRefresh({
      sessionState: 'REAUTH_REQUIRED', sageRoot: root, matterId: 'matter_w4_refresh',
      storeId: 'store_de', orders: ORDERS, inventory: [],
    })
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.code).toBe('ERR_REFRESH_SESSION_NOT_ACTIVE')
  })

  it('masks 100% of buyer PII and persists 0600 artifacts with a G2 verdict', () => {
    const refreshRoot = mkdtempSync(join(root, 'refresh-'))
    const outcome = runControlledStoreReadonlyRefresh({
      sessionState: 'SESSION_ACTIVE',
      sageRoot: refreshRoot,
      matterId: 'matter_w4_refresh',
      storeId: 'store_de',
      orders: ORDERS,
      inventory: [
        { sku: 'ST-001', sellableUnits: 120, inboundUnits: 40, avgDailySales: 6 },
        { sku: 'ST-002', sellableUnits: 30, inboundUnits: 0, avgDailySales: 5 },
      ],
      requestedAdUnits: 96,
      reportedNetRevenueUsd: 74.23,
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.payload.tier).toBe('L0')
    expect(outcome.payload.gate).toBe('G2')
    expect(outcome.payload.orderReconciliation.status).toBe('PASS')
    expect(outcome.payload.orderReconciliation.varianceCents).toBe(0)
    expect(outcome.payload.orderReconciliation.summary.netRevenueUsd).toBe(74.23)
    expect(outcome.payload.orderReconciliation.summary.maskedColumnCount).toBe(4)
    expect(outcome.payload.inventoryLock.blockedSkus).toEqual(['ST-002'])
    expect(outcome.payload.status).toBe('BLOCKED')

    const csv = outcome.payload.artifacts.find((a) => a.name.endsWith('-orders.csv'))
    expect(csv).toBeDefined()
    if (csv === undefined) return
    const csvAbsolute = join(refreshRoot, csv.relPath)
    const written = readFileSync(csvAbsolute, 'utf8')
    for (const leak of [...BUYER_NAMES, ...BUYER_PHONES, ...BUYER_EMAILS, ...BUYER_STREETS]) {
      expect(written, leak).not.toContain(leak)
    }
    expect(written).toContain('112-9078-0001')
    expect(written).toContain('59.98,0.00,59.98')
    expect(written).toContain('15.50,1.25,14.25')
    expect(written.split('[PII_REDACTED]').length - 1).toBe(8)
    expect(csv.sha256).toHaveLength(64)
    expect(lstatSync(csvAbsolute).mode & 0o777).toBe(0o600)
    expect(realpathSync(csvAbsolute).startsWith(realpathSync(refreshRoot))).toBe(true)
    chmodSync(refreshRoot, 0o700)
  })
})
