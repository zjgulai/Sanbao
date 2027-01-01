/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, createElement, createRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../../src/base/root-eligibility.js'
import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import type { SageAppServiceOptions } from '../../src/main/app-service-options.js'
import { createLoopbackTransport } from '../../src/main/authority/oidc-runtime.js'
import { createTokenVault } from '../../src/main/authority/token-vault.js'
import { createCloudCommerceRunners } from '../../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../../src/main/commerce/cloud-commerce-session-service.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { beginStateRead, resetStateReadGuard } from '../../src/product/app/desktop/client/read-guard.js'
import { ComposerRuntimeBar } from '../../src/product/app/desktop/composer/composer-runtime-bar.js'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { SAGE_ATELIER_STAGE_CSS } from '../../src/product/app/desktop/session/styles-atelier-stage.js'
import { CloudAccountSection } from '../../src/product/app/desktop/settings/cloud-account-section.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { SAGE_DESKTOP_OVERHAUL_CSS } from '../../src/product/app/desktop/styles-overhaul.js'
import { CMDK_PALETTE_ATTR, CMDK_PALETTE_SELECTOR, CommandPaletteModal } from '../../src/product/app/desktop/ui/command-palette-modal.js'
import { DesktopShellOverlays } from '../../src/product/app/desktop/ui/desktop-shell-overlays.js'
import { explainRefusal } from '../../src/product/app/desktop/ui/reason-copy.js'
import { AccountEntry } from '../../src/product/app/desktop/ui/sidebar-account-entry.js'
import { useDesktopAccountAndLock } from '../../src/product/app/desktop/ui/use-desktop-account-and-lock.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const roots: Root[] = []
const hosts: HTMLDivElement[] = []
const servers: Server[] = []
const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const noop = () => undefined
const noopAsync = async () => undefined
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePrefs = { kind: 'unavailable' as const, code: null }
const inertPrefs: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePrefs, saving: false, lastSave: 'idle' }),
  subscribe: () => noop,
  refresh: async () => unavailablePrefs,
  save: async () => ({ outcome: 'refused', read: unavailablePrefs }),
}

function mountNode(node: ReactNode) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  roots.push(root)
  hosts.push(container)
  return {
    container,
    rerender: async (next: ReactNode) => { await act(async () => { root.render(next) }) },
  }
}

async function flushMicrotasks(rounds = 4): Promise<void> {
  await act(async () => { for (let i = 0; i < rounds; i += 1) await Promise.resolve() })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  resetStateReadGuard()
})

afterEach(async () => {
  while (roots.length > 0) act(() => { roots.pop()!.unmount() })
  while (hosts.length > 0) hosts.pop()!.remove()
  for (const s of servers.splice(0)) {
    if (s.listening) await new Promise<void>((done) => { s.close(() => done()) })
  }
  vi.unstubAllGlobals()
  vi.useRealTimers()
  resetStateReadGuard()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

describe('Wave v0.4.2-Prep: Contract Epoch 1.6 (51/51) & 7 Desktop Polish Closures (ADR-0737)', () => {
  it('1. locks contracts-pin.json at Epoch 1.6 (51/51) with 4 SDP-01 (1.5) & 3 identity-provisioning-v2 (2.0)', () => {
    const pin = JSON.parse(readFileSync(resolve(REPO_ROOT, 'contracts-pin.json'), 'utf8')) as {
      readonly contract_epoch: string
      readonly soul_commit: string
      readonly soul_pin_sha256: string
      readonly contracts: readonly { readonly file: string; readonly contract_version: string }[]
    }
    expect(pin.contract_epoch).toBe('1.6')
    expect(pin.soul_commit).toBe('028c592d33ce38a5acac14a30cf54d27b2302c96')
    expect(pin.soul_pin_sha256).toBe('35424efddcb97ceb1bd9668a1c50cd0902b08e2c0da9f3112403bca766dab50d')
    expect(pin.contracts).toHaveLength(51)
    const versions = new Map(pin.contracts.map((item) => [item.file, item.contract_version]))
    for (const f of [
      'docs/contracts/schemas/sage-data-resolve-or-collect-v1.schema.json',
      'docs/contracts/schemas/sage-gold-dataset-slice-v1.schema.json',
      'docs/contracts/schemas/sage-inbound-signal-envelope-v1.schema.json',
      'docs/contracts/schemas/sage-outcome-feedback-v1.schema.json',
    ]) expect(versions.get(f), f).toBe('1.5')
    for (const f of [
      'docs/contracts/schemas/sage-identity-provisioning-v2.schema.json',
      'docs/contracts/fixtures/identity-provisioning/contract-v2.fixtures.json',
      'docs/contracts/desktop-identity-provisioning-v2.md',
    ]) expect(versions.get(f), f).toBe('2.0')
  })

  it('2. preserves D-72 401 desktop-token-revoked across runner + rootEligibility invalidation with zero retry and Chinese revocation copy', async () => {
    const vault = createTokenVault({ mintSessionRef: () => 'session-d72-1' })
    vault.signIn(vault.beginPending()!, {
      accessToken: 'revoked-token', idToken: 'revoked-id', displayName: '测试商家',
      identityHandle: 'seller-d72', issuer: 'https://auth.sagegogo.com/oidc',
      authenticatedAt: '2027-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('root-d72-initial')
    const upstreamFetch = vi.fn(async () => Response.json({ state: 'refused', code: 'desktop-token-revoked' }, { status: 401 }))
    const invalidated = vi.fn(() => { rootEligibility.activate('root-d72-rotated') })
    const service = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test', SAGE_CLOUD_COMMERCE_WEBSITE_URL: 'https://web.example.test' },
      vault, rootEligibility,
      identitySessions: { ensureFresh: vi.fn(async () => ({ state: 'fresh' as const })) },
      openExternal: vi.fn(noopAsync),
      fetchImpl: upstreamFetch,
      onCloudSessionInvalidated: invalidated,
    })
    const runner = createCloudCommerceRunners({
      vault, rootEligibility,
      callerBinding: { correlation: 'd72-corr', frameGeneration: 1, sessionRef: vault.sessionLease()!.sessionRef },
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
      cloudCommerceRead: service.read, cloudCommerceAction: service.action,
    } as unknown as SageAppServiceOptions)

    expect(await (await runner.cloudCommerceRead({ resource: 'account' })).json()).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(invalidated).toHaveBeenCalledTimes(1)
    expect(vault.sessionLease()).toBeNull()
    expect(upstreamFetch).toHaveBeenCalledTimes(1)
    expect(explainRefusal('云账号读取失败', 'desktop-token-revoked')).toContain('当前登录已在其他设备撤销，请重新登录 Sage 账号')

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'desktop-token-revoked' }, { status: 401 })))
    const { container } = mountNode(createElement(CloudAccountSection, { auth: 'signed-in', busy: false }))
    await flushMicrotasks()
    expect(container.textContent).toContain('当前登录已在其他设备撤销，请重新登录 Sage 账号')
  })

  it('3. serves inline Chinese business HTML on real loopback OIDC /callback and escapes XSS payloads', async () => {
    const okTransport = createLoopbackTransport((s) => { servers.push(s) })
    await okTransport.listen(0, noop)
    const okRes = await fetch(`http://127.0.0.1:${String(okTransport.port)}/callback?state=s1&code=auth_code_1`)
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const okHtml = await okRes.text()
    expect(okHtml).toContain('#F8FAFC')
    expect(okHtml).toContain('#0F172A')
    expect(okHtml).toContain('#396397')
    expect(okHtml).not.toMatch(/https?:\/\//i)
    expect(okHtml).toContain('登录已回传 · 正在返回 Sage，可直接关闭此标签页')
    await okTransport.closeListen()

    const errTransport = createLoopbackTransport((s) => { servers.push(s) })
    await errTransport.listen(0, noop)
    const errRes = await fetch(`http://127.0.0.1:${String(errTransport.port)}/callback?error=${encodeURIComponent('<img src=x onerror=alert(1)>')}`)
    expect(errRes.status).toBe(200)
    expect(errRes.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const errHtml = await errRes.text()
    expect(errHtml).toContain('登录未完成或已取消 · 请切回 Sage 重试')
    expect(errHtml).toContain('&lt;img')
    expect(errHtml).not.toContain('<img')
    expect(errHtml).not.toContain('<script')
    expect(errHtml).not.toMatch(/https?:\/\//i)
    await errTransport.closeListen()
  })

  it('4. renders direct login CTA for local-byok and relogin CTA for identity-refresh-unavailable & 401 desktop-token-revoked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'cloud-signed-out' })))
    const byokAction = vi.fn(noopAsync)
    const byokRead: DesktopBootstrapRead = {
      kind: 'read',
      state: { auth: 'signed-in', runtime: 'ready', displayName: '本机密钥模式', identityFailure: null } as unknown as Extract<DesktopBootstrapRead, { readonly kind: 'read' }>['state'],
    }
    const byokMount = mountNode(createElement(AccountEntry, {
      account: { read: byokRead, busy: false, onAction: byokAction, onRefresh: noopAsync },
      navigate: noop, preferences: inertPrefs,
    }))
    await flushMicrotasks()
    await act(async () => { byokMount.container.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!.click() })
    const byokLoginBtn = document.body.querySelector<HTMLButtonElement>('[aria-label="登录 Sage 账号"]')
    expect(byokLoginBtn).not.toBeNull()
    await act(async () => { byokLoginBtn!.click() })
    expect(byokAction).toHaveBeenCalledWith('login')

    const signedInBootstrap: DesktopBootstrapRead = {
      kind: 'read',
      state: { auth: 'signed-in', runtime: 'ready', displayName: '李商家', identityFailure: null } as unknown as Extract<DesktopBootstrapRead, { readonly kind: 'read' }>['state'],
    }
    const stableReadBootstrap = async (): Promise<DesktopBootstrapRead> => signedInBootstrap
    const onStaleAction = vi.fn(noopAsync)
    function StaleAccountHarness({ blockedCode }: { readonly blockedCode: string | null }) {
      const hook = useDesktopAccountAndLock({
        readBootstrap: stableReadBootstrap, withdraw: noop, refreshNow: noop, setNotice: noop,
        desktopBlockedCode: blockedCode,
      })
      return createElement(AccountEntry, {
        account: { read: hook.accountRead, busy: false, authStaleCode: hook.authStaleCode, onAction: onStaleAction, onRefresh: noopAsync },
        navigate: noop, preferences: inertPrefs,
      })
    }

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'refused', code: 'identity-refresh-unavailable' }, { status: 401 })))
    const staleMount = mountNode(createElement(StaleAccountHarness, { blockedCode: 'identity-refresh-unavailable' }))
    await flushMicrotasks()
    await act(async () => { staleMount.container.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!.click() })
    const reloginBtn1 = document.body.querySelector<HTMLButtonElement>('[aria-label="重新登录 Sage 账号"]')
    expect(reloginBtn1).not.toBeNull()
    await act(async () => { reloginBtn1!.click() })
    expect(onStaleAction).toHaveBeenCalledWith('login')

    onStaleAction.mockClear()
    await staleMount.rerender(createElement(StaleAccountHarness, { blockedCode: null }))
    await flushMicrotasks()
    await act(async () => {
      window.dispatchEvent(new CustomEvent('sage:cloud-auth-invalidated', { detail: { code: 'desktop-token-revoked' } }))
    })
    await flushMicrotasks()
    await act(async () => { staleMount.container.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!.click() })
    const reloginBtn2 = document.body.querySelector<HTMLButtonElement>('[aria-label="重新登录 Sage 账号"]')
    expect(reloginBtn2).not.toBeNull()
    await act(async () => { reloginBtn2!.click() })
    expect(onStaleAction).toHaveBeenCalledWith('login')
  })

  it('5. throttles window.focus and visibilitychange rechecks (immediate first fire + 1500ms cooldown) in DesktopShellOverlays & CloudAccountSection', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'))
    const fireFocusBurst = async () => {
      await act(async () => { window.dispatchEvent(new Event('focus')) })
      await flushMicrotasks()
      for (let i = 0; i < 5; i += 1) {
        vi.advanceTimersByTime(200)
        await act(async () => {
          window.dispatchEvent(new Event('focus'))
          document.dispatchEvent(new Event('visibilitychange'))
        })
        await flushMicrotasks()
      }
    }

    const overlayFetch = vi.fn(async () => Response.json({ state: 'refused', code: 'desktop-account-not-linked' }))
    vi.stubGlobal('fetch', overlayFetch)
    mountNode(createElement(DesktopShellOverlays, {
      state: { kind: 'read', runtime: { status: 'ready', message: '', retryable: false } },
      searchOpen: false, setSearchOpen: noop, searchTrigger: createRef<HTMLButtonElement>(),
      navigate: noop, setPage: noop, setComposeNew: noop, setSelectedWorkspaceId: noop,
      setInitialExpertId: noop, setFocusTaskInput: noop, setNotice: noop,
      openMatterFromRoster: noop, refreshNow: noop,
      billingAccounts: { activeBillingAccountId: null, accounts: [], syncState: 'auth_error', syncErrorKind: 'website_unlinked', fallbackNotice: null } as unknown as BillingAccountProjection,
      firstAccountConfirmed: true, onConfirmFirstAccount: noop,
      workspaceLocked: false, workspaceLockReason: null, onUnlockWorkspace: noop,
    }))
    await flushMicrotasks()
    await fireFocusBurst()
    expect(overlayFetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await flushMicrotasks()
    expect(overlayFetch).toHaveBeenCalledTimes(2)
    act(() => { roots.pop()!.unmount() })
    hosts.pop()!.remove()

    const sectionFetch = vi.fn(async () => Response.json({ state: 'refused', code: 'desktop-account-not-linked' }))
    vi.stubGlobal('fetch', sectionFetch)
    mountNode(createElement(CloudAccountSection, { auth: 'signed-in', busy: false }))
    await flushMicrotasks()
    expect(sectionFetch).toHaveBeenCalledTimes(1)
    sectionFetch.mockClear()
    await fireFocusBurst()
    expect(sectionFetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await flushMicrotasks()
    expect(sectionFetch).toHaveBeenCalledTimes(2)
  })

  it('6. verifies Wave D9.8 P3-①②④: 0 credits badge, strict 4px grid & styles-session 223L, and CommandPaletteModal selector contract', () => {
    for (const estimatedCredits of [undefined, null, 0] as const) {
      const props = estimatedCredits === undefined ? { activeExpert: null } : { activeExpert: null, estimatedCredits }
      const { container } = mountNode(createElement(ComposerRuntimeBar, props))
      expect(container.querySelector('.dsh-billing-track')?.textContent).toBe('本机模型 · 0 credits')
    }

    for (const sel of [
      '.thinking-trace-rail', '.thinking-trace-summary', '.thinking-trace-body',
      '.reasoning-block', '.session-scroll-bottom-row', '.scroll-to-latest-btn', '.action-dock-levitating',
    ]) {
      const ruleRe = new RegExp(`[^\\n{}]*${sel.replace('.', '\\.')}[^{]*\\{([^}]*)\\}`, 'gu')
      const matches = [...SAGE_ATELIER_STAGE_CSS.matchAll(ruleRe)]
      expect(matches.length, sel).toBeGreaterThan(0)
      for (const m of matches) {
        for (const decl of (m[1] ?? '').matchAll(/(?:margin|padding|gap|min-height)[a-z-]*\s*:\s*([^;]+)/gu)) {
          for (const px of (decl[1] ?? '').matchAll(/(-?\d+(?:\.\d+)?)px/gu)) {
            expect(Math.abs(Number(px[1])) % 4, `${sel} -> ${decl[0]}`).toBe(0)
          }
        }
      }
    }
    const stylesSessionText = readFileSync(resolve(REPO_ROOT, 'apps/sage-shell/src/product/app/desktop/session/styles-session.ts'), 'utf8')
    expect((stylesSessionText.match(/\n/gu) ?? []).length).toBe(223)

    const cmdkMount = mountNode(createElement(CommandPaletteModal, {
      searchTrigger: createRef<HTMLButtonElement>(),
      matterList: { state: 'read', code: null, counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 }, items: [] },
      navigate: noop, onClose: noop,
    }))
    const paletteEl = cmdkMount.container.querySelector(CMDK_PALETTE_SELECTOR)
    expect(paletteEl?.getAttribute(CMDK_PALETTE_ATTR)).toBe('true')
    expect(SAGE_DESKTOP_OVERHAUL_CSS).toContain(`.sg-dialog${CMDK_PALETTE_SELECTOR}`)
    expect(SAGE_DESKTOP_OVERHAUL_CSS).toContain(CMDK_PALETTE_SELECTOR)
  })

  it('7. verifies Wave D9.8 P3-③: stop button clears in < 900ms upon 200 stopped during slow 1,800ms readState while deferring paused badge', async () => {
    const base = desktopSessionPayload()
    const executingSnap = classifyDesktopState({ ...base, sessionChannel: { ...base.sessionChannel, execution: 'executing', lastTurnEnd: null, paused: false } })
    const pausedSnap = classifyDesktopState({ ...base, sessionChannel: { ...base.sessionChannel, execution: 'idle', paused: true } })
    let readCount = 0
    const slowReads: Promise<DesktopRead>[] = []
    const readState = vi.fn(async (): Promise<DesktopRead> => {
      readCount += 1
      if (readCount === 1) return executingSnap
      const pending = new Promise<DesktopRead>((done) => { setTimeout(() => done(pausedSnap), 1_800) })
      slowReads.push(pending)
      return pending
    })
    const stopPriorities: Array<string | undefined> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/session/stop') {
        stopPriorities.push((init as RequestInit & { readonly priority?: string } | undefined)?.priority)
        return Response.json({ state: 'stopped', paused: true, drained: [], consumed: [], code: null })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const { container } = mountNode(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController: inertPrefs }))
    await flushMicrotasks()
    const stopBtn = container.querySelector<HTMLButtonElement>('[data-composer-action="stop"]')
    expect(stopBtn).not.toBeNull()

    const inFlightRead = beginStateRead(5_000)
    const t0 = performance.now()
    act(() => { stopBtn!.click() })
    await act(async () => { await new Promise((done) => setTimeout(done, 40)) })
    expect(inFlightRead.signal.aborted).toBe(true)
    expect(stopPriorities).toEqual(['high'])
    expect(performance.now() - t0).toBeLessThan(900)
    expect(container.querySelector('[data-composer-action="stop"]')).toBeNull()
    expect(container.querySelector('[data-session-state="paused"]')).toBeNull()

    await act(async () => { await Promise.all(slowReads) })
    await flushMicrotasks()
    expect(container.querySelector('[data-session-state="paused"]')).not.toBeNull()
  }, 10_000)
})
