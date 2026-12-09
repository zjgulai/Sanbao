import { explainRefusal, recordRefusal } from '../ui/reason-copy.js'
import { useEffect, useRef, useState, type ReactNode } from 'react'

type AccountRead =
  | { readonly state: 'read'; readonly data: { readonly displayName: string; readonly email: string } }
  | { readonly state: 'refused'; readonly code: string }

const ROUTE = '/.sage/cloud-commerce'
const refused = (code: string): AccountRead => ({ state: 'refused', code })
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function refusalCode(body: unknown): string | null {
  return record(body) && typeof body.code === 'string'
    && (body.state === 'refused' || body.stage === 'identity') ? body.code : null
}
function parseRead(body: unknown, ok: boolean): AccountRead {
  const code = refusalCode(body)
  if (code !== null) return refused(code)
  if (ok && record(body) && body.state === 'read' && record(body.data)
    && typeof body.data.id === 'string' && body.data.id.trim() !== ''
    && typeof body.data.displayName === 'string' && typeof body.data.email === 'string') {
    return { state: 'read', data: { displayName: body.data.displayName, email: body.data.email } }
  }
  return refused('cloud-response-invalid')
}
function refusalText(code: string): string {
  recordRefusal('云账号读取失败', code)
  if (code === 'desktop-account-not-linked') return '请先在浏览器完成一次网站登录，再返回 Sage 重试。请使用同一个账号。'
  if (code === 'cloud-session-stale') return '登录状态已更新，请重新读取云账号。'
  if (code === 'cloud-generation-stale') return '数据根状态已变更，请重新读取云账号。'
  if (code === 'cloud-not-configured') return '云账号服务未配置。'
  if (code === 'cloud-signed-out' || code === 'signed-out' || code.startsWith('identity-refresh-')) return '请先登录 Sage，再重新读取云账号。'
  if (code === 'desktop-token-scope-denied' || code === 'scope-denied' || code === 'caller-denied') return '无权读取云账号。'
  if (code === 'cloud-unreachable') return '网络连接失败，请重新读取。'
  return explainRefusal('云账号读取失败', code)
}

/** Isolated cloud readout; the desktop identity and local billing remain independent. */
export function CloudAccountSection({ auth, busy }: {
  readonly auth: 'signed-in' | 'signed-out' | 'pending'
  readonly busy: boolean
}): ReactNode {
  const [read, setRead] = useState<AccountRead | null>(null)
  const [revision, setRevision] = useState(0)
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const openRequest = useRef<AbortController | null>(null)
  const canRead = auth === 'signed-in' && !busy
  useEffect(() => {
    setRead(null)
    setNotice(null)
    setOpening(false)
    if (!canRead) return
    const controller = new AbortController()
    void (async () => {
      let result: AccountRead
      try {
        const response = await fetch(`${ROUTE}?resource=account`, { signal: controller.signal })
        result = parseRead(await response.json(), response.ok)
      } catch { result = refused('cloud-unreachable') }
      if (!controller.signal.aborted) setRead(result)
    })()
    return () => { controller.abort() }
  }, [auth, busy, canRead, revision])
  useEffect(() => () => { openRequest.current?.abort() }, [auth, busy])

  const openWebsite = async () => {
    if (openRequest.current !== null && !openRequest.current.signal.aborted) return
    const controller = new AbortController()
    openRequest.current = controller
    setOpening(true)
    setNotice(null)
    try {
      const response = await fetch(ROUTE, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'open-website' }), signal: controller.signal,
      })
      const body: unknown = await response.json()
      if (controller.signal.aborted) return
      setNotice(response.ok && record(body) && body.state === 'opened'
        ? '已请求打开网站。请在浏览器完成登录后重新读取。'
        : explainRefusal('网站未能打开', refusalCode(body) ?? 'cloud-response-invalid'))
    } catch {
      if (!controller.signal.aborted) setNotice('网站未能打开，请稍后重试。')
    } finally {
      if (!controller.signal.aborted) setOpening(false)
      if (openRequest.current === controller) openRequest.current = null
    }
  }
  const visible = !canRead ? refused(auth === 'signed-out' ? 'cloud-signed-out' : 'cloud-session-stale') : read
  return <section className="settings-observed-group settings-observed-card" aria-label="云账号">
    <h3>云账号</h3>
    <div role="status" aria-live="polite">
      {visible === null ? <p className="settings-observed-note">正在读取云账号…</p>
        : visible.state === 'refused' ? <p className="settings-observed-note" data-reason={visible.code}>{refusalText(visible.code)}</p>
          : visible.data.displayName.trim() === '' && visible.data.email.trim() === ''
            ? <p className="settings-observed-note">暂无云账号资料。</p>
            : <div className="settings-profile-identity"><span><strong>{visible.data.displayName}</strong><small>{visible.data.email}</small></span></div>}
    </div>
    <div className="settings-profile-row">
      <button type="button" className="text-button" disabled={busy || opening} onClick={() => { void openWebsite() }}>打开网站</button>
      <button type="button" className="text-button" disabled={!canRead || read === null} onClick={() => { setRead(null); setRevision(value => value + 1) }}>重新读取</button>
    </div>
    {notice !== null ? <p className="settings-observed-note" role="status">{notice}</p> : null}
  </section>
}
