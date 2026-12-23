/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  LoginPage,
  SAGE_OFFICIAL_LEGAL_URLS,
  isOfficialSageLegalUrl,
  openOfficialLegalLink,
  runDesktopAccountAction,
} from '../../src/product/app/desktop/login-page.js'
import { recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'

const cleanups: Array<() => void> = []

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function findButton(scope: ParentNode, label: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find((item) =>
    item.getAttribute('aria-label') === label || item.textContent?.trim() === label || item.textContent?.includes(label))
  expect(found, `button: ${label}`).toBeDefined()
  return found as HTMLButtonElement
}

async function click(node: HTMLElement): Promise<void> {
  await act(async () => { node.click() })
}

async function settle(): Promise<void> {
  await act(async () => { await Promise.resolve() })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable', code: 'unavailable' })))
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

describe('Wave H2 slice B: S001 login trial busy guard and official legal links', () => {
  it('disables the trial button while busy so it cannot fire during an in-flight action', async () => {
    const onTrial = vi.fn()
    const container = mountElement(createElement(LoginPage, {
      busy: true,
      notice: null,
      onLogin: vi.fn(),
      onTrial,
      trialAvailable: true,
    }))
    const trialButton = findButton(container, '先试用，不登录')
    expect(trialButton.disabled).toBe(true)
    await click(trialButton)
    expect(onTrial).not.toHaveBeenCalled()

    const ready = mountElement(createElement(LoginPage, {
      busy: false,
      notice: null,
      onLogin: vi.fn(),
      onTrial,
      trialAvailable: true,
    }))
    const enabledTrial = findButton(ready, '先试用，不登录')
    expect(enabledTrial.disabled).toBe(false)
    await click(enabledTrial)
    expect(onTrial).toHaveBeenCalledTimes(1)
  })

  it('opens only the verified official terms and privacy URLs through the controlled external-link route', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'opened', target: { scheme: 'https', host: 'sagegogo.com' } }))
    vi.stubGlobal('fetch', fetcher)
    const container = mountElement(createElement(LoginPage, {
      busy: false,
      notice: null,
      onLogin: vi.fn(),
      onTrial: vi.fn(),
      trialAvailable: true,
    }))

    // Exact existing sentence stays intact for copy parity.
    expect(container.querySelector('.login-terms')?.textContent).toBe('继续即表示同意《服务条款》与《隐私政策》。')

    await click(findButton(container, '《服务条款》'))
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(1)
    const termsUrl = String(fetcher.mock.calls[0]?.[0])
    expect(termsUrl).toBe('/.sage/external-link')
    const termsInit = fetcher.mock.calls[0]?.[1] as RequestInit | undefined
    expect(termsInit?.method).toBe('POST')
    expect(JSON.parse(String(termsInit?.body))).toEqual({ url: SAGE_OFFICIAL_LEGAL_URLS.terms })
    expect(SAGE_OFFICIAL_LEGAL_URLS.terms).toBe('https://sagegogo.com/pages/terms.html')

    await click(findButton(container, '《隐私政策》'))
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(2)
    const privacyInit = fetcher.mock.calls[1]?.[1] as RequestInit | undefined
    expect(JSON.parse(String(privacyInit?.body))).toEqual({ url: SAGE_OFFICIAL_LEGAL_URLS.privacy })
    expect(SAGE_OFFICIAL_LEGAL_URLS.privacy).toBe('https://sagegogo.com/pages/privacy.html')
    expect(container.querySelector('.login-note')).toBeNull()
  })

  it('surfaces a user-facing failure notice when legal link open is refused, unknown, or throws', async () => {
    const refusedFetch = vi.fn(async () => Response.json({ state: 'refused', code: 'external-open-unavailable' }))
    vi.stubGlobal('fetch', refusedFetch)
    const container = mountElement(createElement(LoginPage, {
      busy: false,
      notice: null,
      onLogin: vi.fn(),
      onTrial: vi.fn(),
      trialAvailable: true,
    }))
    await click(findButton(container, '《服务条款》'))
    await settle()
    const note = container.querySelector('[role="status"]')?.textContent ?? ''
    expect(note).toContain('未能打开链接')
    expect(note).not.toContain('external-open-unavailable')
    expect(recentRefusals().some((item) => item.code === 'external-open-unavailable')).toBe(true)

    // Unknown response and thrown transport both fail closed with a failure hint.
    const unknown = await openOfficialLegalLink('privacy', async () => ({ kind: 'unknown' }))
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.message).toContain('没确认链接是否打开')

    const thrown = await openOfficialLegalLink('terms', async () => { throw new Error('no opener') })
    expect(thrown.ok).toBe(false)
    if (!thrown.ok) expect(thrown.message).toContain('未能打开链接')
  })

  it('accepts only the exact official sagegogo.com legal destinations', () => {
    expect(isOfficialSageLegalUrl('https://sagegogo.com/pages/terms.html')).toBe(true)
    expect(isOfficialSageLegalUrl('https://sagegogo.com/pages/privacy.html')).toBe(true)

    for (const rejected of [
      'http://sagegogo.com/pages/terms.html',
      'https://sagegogo.com.evil.example/pages/terms.html',
      'https://evil.example/pages/terms.html',
      'https://user:secret@sagegogo.com/pages/terms.html',
      'https://sagegogo.com/pages/terms.html?x=1',
      'https://sagegogo.com/pages/terms.html#top',
      'https://sagegogo.com/pages/other.html',
      'https://sagegogo.com/terms',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(isOfficialSageLegalUrl(rejected), rejected).toBe(false)
    }
  })
})

describe('Wave H2 slice B: login/trial/logout failure prompts preserve HTTP 200 refusal contract', () => {
  function actionHarness() {
    const busy: boolean[] = []
    const converging: boolean[] = []
    const notices: string[] = []
    let withdrawCalls = 0
    let refreshCalls = 0
    return {
      busy, converging, notices,
      get withdrawCalls() { return withdrawCalls },
      get refreshCalls() { return refreshCalls },
      input: {
        setAccountBusy: (value: boolean) => { busy.push(value) },
        setLoginConverging: (value: boolean) => { converging.push(value) },
        setNotice: (message: string) => { notices.push(message) },
        withdraw: () => { withdrawCalls += 1 },
        refreshAccount: () => { refreshCalls += 1 },
      },
    }
  }

  it('surfaces a failure notice when trial fetch rejects or returns a non-signed-in HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const networkFail = actionHarness()
    await runDesktopAccountAction({ action: 'trial', ...networkFail.input })
    expect(networkFail.notices.at(-1)).toContain('本机试用未受理')
    expect(networkFail.notices.at(-1)).toContain('当前以本地界面进入')
    expect(networkFail.busy).toEqual([true, false])
    expect(networkFail.refreshCalls).toBe(1)

    vi.stubGlobal('fetch', vi.fn(async () => new Response('server error', { status: 500 })))
    const httpFail = actionHarness()
    await runDesktopAccountAction({ action: 'trial', ...httpFail.input })
    expect(httpFail.notices.at(-1)).toContain('本机试用未受理')
    expect(httpFail.busy).toEqual([true, false])

    // HTTP 200 refusal receipt shape (code + stage) remains honored.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: 'trial-mode-unavailable',
      stage: 'login',
      retryable: false,
      correlation: 'c-1',
    }, { status: 200 })))
    const refusal = actionHarness()
    await runDesktopAccountAction({ action: 'trial', ...refusal.input })
    expect(refusal.notices.at(-1)).toContain('本机试用未受理')
    expect(refusal.notices.at(-1)).not.toContain('trial-mode-unavailable')
    expect(recentRefusals().some((item) => item.code === 'trial-mode-unavailable')).toBe(true)
  })

  it('withdraws on signed-in trial receipt and keeps HTTP 200 login refusal message unchanged', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ auth: 'signed-in', displayName: '试用' }, { status: 202 })))
    const trialOk = actionHarness()
    await runDesktopAccountAction({ action: 'trial', ...trialOk.input })
    expect(trialOk.withdrawCalls).toBe(1)
    expect(trialOk.notices).toEqual([])

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      code: 'idp-unreachable',
      stage: 'login',
      retryable: true,
      correlation: 'c-2',
    }, { status: 200 })))
    const loginRefusal = actionHarness()
    await runDesktopAccountAction({ action: 'login', ...loginRefusal.input })
    expect(loginRefusal.converging).toContain(false)
    expect(loginRefusal.notices.at(-1)).toBe('登录未受理：服务暂时连不上，请稍后重试。本地状态未改变。')
  })

  it('surfaces distinct failure notices for HTTP errors, local-byok transport failure and logout failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })))
    const loginHttpFail = actionHarness()
    await runDesktopAccountAction({ action: 'login', ...loginHttpFail.input })
    expect(loginHttpFail.converging).toContain(false)
    expect(loginHttpFail.notices.at(-1)).toContain('登录未受理')
    expect(loginHttpFail.notices.at(-1)).toContain('本地状态未改变')

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('closed') }))
    const byokFail = actionHarness()
    await runDesktopAccountAction({ action: 'local-byok', ...byokFail.input })
    expect(byokFail.notices.at(-1)).toContain('本机密钥模式请求没有送达')

    const logoutFail = actionHarness()
    await runDesktopAccountAction({ action: 'logout', ...logoutFail.input })
    expect(logoutFail.notices.at(-1)).toContain('退出请求没有送达')
  })
})
