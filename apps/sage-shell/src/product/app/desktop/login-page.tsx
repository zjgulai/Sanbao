/** S001 登录: the signed-out front door.
 *
 *  The app has exactly one auth act — the OIDC authorization flow, whose provider choice (social,
 *  enterprise SSO, email) happens on the sign-in page the flow opens. So the surface offers two
 *  real choices and nothing else: sign in, or enter with the local trial identity. Both are
 *  full-size buttons; the trial entry used to be an underlined line of small text
 *  (2026-11-15 overhaul; the single-CTA rationale is ADR-0463).
 */
import type { ReactNode } from 'react'
import { FirstRunFrame } from './first-run-frame.js'
import { PRODUCT_CLAIMS } from './product-claims.js'
import { DESKTOP_COPY } from './ui/copy-catalog.js'
import { Icon } from './ui/icons.js'

export function LoginPage({ busy, notice, onLogin, onTrial }: {
  readonly busy: boolean
  readonly notice: string | null
  readonly onLogin: () => void
  readonly onTrial: () => void
}): ReactNode {
  return <FirstRunFrame screen="S001" className="login-page">
    <div className="first-run-panel">
      <h1>{DESKTOP_COPY.firstRun.loginTitle}</h1>
      <p className="first-run-lede">{DESKTOP_COPY.firstRun.loginSubtitle}</p>
      <button type="button" className="login-primary" aria-label={DESKTOP_COPY.firstRun.loginAction} disabled={busy} onClick={onLogin}>
        <Icon name="user" size={18} />
        {busy ? DESKTOP_COPY.firstRun.loginWaiting : DESKTOP_COPY.firstRun.loginAction}
      </button>
      <p className="login-hint">{DESKTOP_COPY.firstRun.loginHint}</p>
      {notice !== null && notice !== '' ? <p className="login-note" role="status">{notice}</p> : null}
      <hr className="login-divider" />
      <button type="button" className="login-trial" aria-label="先试用，不登录" onClick={onTrial}>
        {DESKTOP_COPY.firstRun.trialAction}
      </button>
      <p className="login-hint">{`试用身份的任务和${PRODUCT_CLAIMS.dataLocality}`}</p>
      <p className="login-terms">继续即表示同意《服务条款》与《隐私政策》。</p>
    </div>
  </FirstRunFrame>
}
