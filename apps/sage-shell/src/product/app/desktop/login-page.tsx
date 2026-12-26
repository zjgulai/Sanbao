/** S001 登录: the signed-out front door.
 *
 *  The app has exactly one auth act — the OIDC authorization flow, whose provider choice (social,
 *  enterprise SSO, email) happens on the sign-in page the flow opens. So the surface offers two
 *  real choices and nothing else: sign in, or enter with the local trial identity. Both are
 *  full-size buttons; the trial entry used to be an underlined line of small text
 *  (2026-11-15 overhaul; the single-CTA rationale is ADR-0463).
 */
import { useState, type ReactNode } from 'react'
import { SAGE_LOGIN_PATH, SAGE_LOGOUT_PATH, SAGE_REQUEST_TIMEOUT_MS } from '../../contracts.js'
import { receiptCode } from './composer/desktop-composer.js'
import { FirstRunFrame } from './first-run-frame.js'
import { PRODUCT_CLAIMS } from './product-claims.js'
import { resolveDocumentDisplayVersion } from '../../shipped-version.js'
import { openDesktopExternalLink } from './session/governance.js'
import { useDesktopCopy } from './ui/i18n.js'
import { Icon } from './ui/icons.js'
import { explainRefusal, recordRefusal } from './ui/reason-copy.js'

/** Official legal destinations verified live on sagegogo.com (HTTP 200). */
export const SAGE_OFFICIAL_LEGAL_URLS = Object.freeze({
  terms: 'https://sagegogo.com/pages/terms.html',
  privacy: 'https://sagegogo.com/pages/privacy.html',
} as const)

export type SageLegalLinkKind = keyof typeof SAGE_OFFICIAL_LEGAL_URLS

/** Refuse any URL other than the two verified official legal pages before handing off to main. */
export function isOfficialSageLegalUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:'
      && parsed.hostname === 'sagegogo.com'
      && parsed.port === ''
      && parsed.username === ''
      && parsed.password === ''
      && parsed.search === ''
      && parsed.hash === ''
      && (parsed.pathname === '/pages/terms.html' || parsed.pathname === '/pages/privacy.html')
  } catch {
    return false
  }
}

export type DesktopExternalLinkResult =
  | { readonly kind: 'opened' }
  | { readonly kind: 'refused'; readonly code?: string }
  | { readonly kind: 'unknown' }

function legalLinkFailureMessage(kind: SageLegalLinkKind, code?: string): string {
  recordRefusal(kind === 'terms' ? '打开服务条款链接' : '打开隐私政策链接', code ?? 'link-open-failed')
  if (code === 'external-open-unavailable' || code === 'external-open-failed') {
    return '未能打开链接：本机暂时无法调用默认浏览器。请稍后重试，或在浏览器中访问 sagegogo.com。'
  }
  if (code === 'link-scheme-refused' || code === 'link-invalid' || code === 'link-credentials-refused' || code === 'link-too-long') {
    return '未能打开链接：官方链接未通过安全校验。请在浏览器中访问 sagegogo.com。'
  }
  return '未能打开链接，请稍后重试；也可以在浏览器中直接访问 sagegogo.com。'
}

export async function openOfficialLegalLink(
  kind: SageLegalLinkKind,
  openExternal: (url: string) => Promise<{ readonly kind: string; readonly code?: string }> = openDesktopExternalLink,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
  const url = SAGE_OFFICIAL_LEGAL_URLS[kind]
  if (!isOfficialSageLegalUrl(url)) {
    return { ok: false, message: legalLinkFailureMessage(kind, 'link-invalid') }
  }
  try {
    const outcome = await openExternal(url)
    if (outcome.kind === 'opened') return { ok: true }
    if (outcome.kind === 'refused') {
      return { ok: false, message: legalLinkFailureMessage(kind, outcome.code) }
    }
    return { ok: false, message: '没确认链接是否打开，请稍后重试，或在浏览器中访问 sagegogo.com。' }
  } catch {
    return { ok: false, message: legalLinkFailureMessage(kind, 'external-open-failed') }
  }
}

export async function runDesktopAccountAction(input: {
  readonly action: 'login' | 'logout' | 'local-byok' | 'trial'
  readonly setAccountBusy: (busy: boolean) => void
  readonly setLoginConverging: (converging: boolean) => void
  readonly setNotice: (message: string) => void
  readonly withdraw: () => void
  readonly refreshAccount: () => Promise<unknown> | void
}): Promise<void> {
  const { action, setAccountBusy, setLoginConverging, setNotice, withdraw, refreshAccount } = input
  if (action === 'trial') {
    setAccountBusy(true)
    try {
      const response = await fetch(`${SAGE_LOGIN_PATH}?mode=trial`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
      })
      const receipt: unknown = await response.json().catch(() => undefined)
      const code = receiptCode(receipt)
      if (code === 'w2-unrouted') return
      if (code !== null) {
        setNotice(explainRefusal('本机试用未受理', code, '当前以本地界面进入。'))
      } else if (response.ok && receipt !== null && typeof receipt === 'object'
        && (receipt as { readonly auth?: unknown }).auth === 'signed-in') {
        withdraw()
      } else {
        setNotice(explainRefusal('本机试用未受理', 'trial-unavailable', '当前以本地界面进入。'))
      }
    } catch {
      setNotice(explainRefusal('本机试用未受理', 'trial-unreachable', '当前以本地界面进入。'))
    } finally {
      setAccountBusy(false)
      void refreshAccount()
    }
    return
  }
  setAccountBusy(true)
  if (action === 'login') setLoginConverging(true)
  if (action === 'login') setNotice('已打开系统浏览器授权页。完成授权后会自动返回；若浏览器没有打开，请检查默认浏览器。')
  if (action === 'local-byok') setNotice('正在启用本机密钥模式…')
  try {
    const requestUrl = action === 'login'
      ? SAGE_LOGIN_PATH
      : action === 'local-byok'
        ? `${SAGE_LOGIN_PATH}?mode=local-byok`
        : SAGE_LOGOUT_PATH
    const requestMethod = action === 'logout' ? 'POST' : 'GET'
    const response = await fetch(requestUrl, {
      method: requestMethod,
      cache: 'no-store',
      ...(action === 'login' ? {} : { signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) }),
    })
    const receipt: unknown = await response.json().catch(() => undefined)
    if (action === 'login' || action === 'local-byok') {
      const code = receiptCode(receipt)
      if (code !== null) {
        setLoginConverging(false)
        setNotice(explainRefusal('登录未受理', code, '本地状态未改变。'))
      } else if (response.ok && receipt !== null && typeof receipt === 'object'
        && (receipt as { readonly auth?: unknown }).auth === 'signed-in') {
        setNotice(action === 'local-byok'
          ? '已切换为本机密钥模式；可在账号与设置里填写并验证模型密钥。'
          : '登录成功；正在同步状态。')
        withdraw()
      } else if (!response.ok) {
        setLoginConverging(false)
        setNotice(explainRefusal('登录未受理', `http-${String(response.status)}-failed`, '本地状态未改变。'))
      } else {
        setLoginConverging(false)
        setNotice(action === 'local-byok'
          ? '本机密钥模式未启用，请重试。'
          : '登录请求已发出；完成情况以系统浏览器为准，状态将自动收敛。')
      }
    } else if (response.ok && receipt !== null && typeof receipt === 'object'
      && (receipt as { readonly auth?: unknown }).auth === 'signed-out') {
      setNotice('已退出登录；本地状态已撤回。')
      withdraw()
    } else {
      setNotice('退出未确认；状态以重新读取为准。')
    }
  } catch {
    if (action === 'login') {
      setLoginConverging(false)
      setNotice('登录请求没有送达：本机服务可能还没就绪。请稍后重试，或先以试用身份进入。')
    } else if (action === 'local-byok') {
      setNotice('本机密钥模式请求没有送达：本机服务可能还没就绪。请稍后重试。')
    } else {
      setNotice('退出请求没有送达：本机服务可能还没就绪。请稍后重试。')
    }
  } finally {
    setAccountBusy(false)
    void refreshAccount()
  }
}

export function LoginPage({ busy, notice, appVersion, onLogin, onLocalByok, onTrial, trialAvailable = false }: {
  readonly busy: boolean
  readonly notice: string | null
  /** Optional runtime app version; falls back to the shipped release version matching settings-profile-pane. */
  readonly appVersion?: string | null
  readonly onLogin: () => void
  readonly onLocalByok?: () => void
  readonly onTrial?: () => void
  /** ADR-0371: only a build with the local trial identity active may offer trial entry. */
  readonly trialAvailable?: boolean
}): ReactNode {
  const copy = useDesktopCopy()
  const displayVersion = resolveDocumentDisplayVersion(appVersion)
  const [legalNotice, setLegalNotice] = useState<string | null>(null)
  const [legalOpening, setLegalOpening] = useState(false)
  const handleOpenLegal = (kind: SageLegalLinkKind): void => {
    if (legalOpening) return
    setLegalOpening(true)
    setLegalNotice(null)
    void openOfficialLegalLink(kind).then((result) => {
      if (!result.ok) setLegalNotice(result.message)
    }).finally(() => { setLegalOpening(false) })
  }
  const loginVisibleText = copy.firstRun.loginAction === '使用账号登录' ? '使用 Sage 账号登录' : copy.firstRun.loginAction
  return <FirstRunFrame
    screen="S001"
    className="login-page"
    footer={<span className="first-run-version">{`Sage v${displayVersion} · ${PRODUCT_CLAIMS.dataLocality}`}</span>}
  >
    <div className="first-run-panel">
      <h1>{copy.firstRun.loginTitle}</h1>
      <p className="first-run-lede">{trialAvailable ? copy.firstRun.loginSubtitle : copy.firstRun.loginSubtitleSignInOnly}</p>
      <button type="button" className={`login-primary${busy ? ' ds1-solid-disabled' : ''}`} aria-label={busy ? copy.firstRun.loginWaiting : copy.firstRun.loginAction} disabled={busy} aria-disabled={busy || undefined} onClick={onLogin}>
        <Icon name="user" size={18} />
        {busy ? copy.firstRun.loginWaiting : loginVisibleText}
      </button>
      <p className="login-hint">{copy.firstRun.loginHint}</p>
      {notice !== null && notice !== '' ? <p className="login-note" role="status">{notice}</p> : null}
      <hr className="login-divider" />
      {onLocalByok !== undefined ? (
        <button type="button" className={`login-trial login-local-byok${busy ? ' ds1-solid-disabled' : ''}`} aria-label={copy.firstRun.localByokAction} disabled={busy} aria-disabled={busy || undefined} onClick={onLocalByok}>
          {copy.firstRun.localByokAction}
        </button>
      ) : null}
      {trialAvailable && onTrial !== undefined ? (
        <>
          <button type="button" className={`login-trial${busy ? ' ds1-solid-disabled' : ''}`} aria-label="先试用，不登录" disabled={busy} aria-disabled={busy || undefined} onClick={onTrial}>
            {copy.firstRun.trialAction}
          </button>
          <p className="login-hint">{`试用身份的任务和${PRODUCT_CLAIMS.dataLocality}`}</p>
        </>
      ) : (
        <p className="login-hint">{copy.firstRun.trialUnavailableHint}</p>
      )}
      <p className="login-terms">继续即表示同意<button type="button" className={`login-legal-link${legalOpening ? ' ds1-solid-disabled' : ''}`} disabled={legalOpening} aria-disabled={legalOpening || undefined} onClick={() => { handleOpenLegal('terms') }}>《服务条款》</button>与<button type="button" className={`login-legal-link${legalOpening ? ' ds1-solid-disabled' : ''}`} disabled={legalOpening} aria-disabled={legalOpening || undefined} onClick={() => { handleOpenLegal('privacy') }}>《隐私政策》</button>。</p>
      {legalNotice !== null ? <p className="login-note" role="status">{legalNotice}</p> : null}
    </div>
  </FirstRunFrame>
}
