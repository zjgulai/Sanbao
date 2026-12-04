/**
 * B03b+ (ADR-0528): Controlled Sandboxed Companion Browser Panel for the Session Right Rail.
 *
 * Security invariants:
 * - Opt-in only (hidden unless `companionBrowserEnabled` is turned on in Settings › 安全).
 * - Strict URL guard: allows only `https://` and loopback `http://localhost` / `http://127.0.0.1`;
 *   refuses `file://`, `javascript:`, `data:`, `chrome://`, and cloud metadata `169.254.169.254`.
 * - Sandboxed iframe (`allow-scripts allow-forms allow-same-origin`, `referrerPolicy="no-referrer"`).
 * - Extracted webpage notes are fenced inside `<untrusted_reference source="companion-browser">`
 *   so untrusted seller-central text cannot inject privileged instructions into the composer.
 */
import { useState, type ReactNode } from 'react'

export type CompanionUrlVerdict =
  | { readonly ok: true; readonly normalizedUrl: string }
  | { readonly ok: false; readonly reason: string }

const BLOCKED_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', '0.0.0.0', '[::]', '[::1]'])

export function validateCompanionBrowserUrl(raw: string): CompanionUrlVerdict {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, reason: '请输入要打开的网页地址。' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: '网址格式非法，请以 https:// 开头。' }
  }
  const proto = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()
  if (BLOCKED_HOSTS.has(host)) {
    return { ok: false, reason: '目标地址属于受禁用的元信息或保留网段，已拦截。' }
  }
  if (proto === 'https:') {
    return { ok: true, normalizedUrl: parsed.href }
  }
  if (proto === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
    return { ok: true, normalizedUrl: parsed.href }
  }
  return { ok: false, reason: `协议 ${proto} 不被允许；伴随浏览器仅支持 https:// 或本机 localhost。` }
}

export function fenceCompanionExcerpt(url: string, text: string): string {
  const cleanText = text.replace(/<\/?untrusted_reference[^>]*>/giu, '[tag-stripped]').trim().slice(0, 2000)
  return `<untrusted_reference source="companion-browser" url="${url.replace(/"/gu, '')}">\n${cleanText}\n</untrusted_reference>`
}

export function SessionCompanionBrowserPanel({
  onInsertExcerpt,
}: {
  readonly onInsertExcerpt?: ((fencedText: string) => void) | undefined
}): ReactNode {
  const [address, setAddress] = useState('https://sellercentral.amazon.com/')
  const [activeUrl, setActiveUrl] = useState<string | null>(null)
  const [urlError, setUrlError] = useState('')
  const [excerptDraft, setExcerptDraft] = useState('')
  const [excerptNote, setExcerptNote] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)

  const navigate = () => {
    const check = validateCompanionBrowserUrl(address)
    if (!check.ok) {
      setUrlError(check.reason)
      return
    }
    setUrlError('')
    setActiveUrl(check.normalizedUrl)
    setReloadNonce((n) => n + 1)
  }

  return (
    <div className="companion-browser-panel" aria-label="受控沙盒伴随浏览器">
      <div className="settings-observed-row">
        <input
          type="url"
          aria-label="伴随浏览器地址"
          placeholder="输入 https:// 店铺后台或竞品页地址"
          value={address}
          onChange={(e) => setAddress(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') navigate() }}
        />
        <button type="button" className="text-button" aria-label="在伴随浏览器打开" onClick={navigate}>前往</button>
        {activeUrl !== null ? (
          <button type="button" className="text-button" aria-label="刷新伴随浏览器" onClick={() => setReloadNonce((n) => n + 1)}>刷新</button>
        ) : null}
      </div>
      {urlError !== '' ? <p className="page-note" role="alert">{urlError}</p> : null}
      {activeUrl !== null ? (
        <iframe
          key={`${activeUrl}#${String(reloadNonce)}`}
          title="受控沙盒伴随浏览视图"
          src={activeUrl}
          sandbox="allow-scripts allow-forms allow-same-origin"
          referrerPolicy="no-referrer"
          className="companion-browser-frame"
        />
      ) : (
        <p className="page-note" role="status">点击「前往」在受控沙盒视图中加载网页；仅允许 https:// 与本机调试地址。</p>
      )}
      <div className="companion-excerpt-box" aria-label="受控网页摘录">
        <textarea
          rows={2}
          aria-label="待摘录的网页文本"
          placeholder="粘贴需要交给专家分析的页面摘录（自动加防注入围栏）…"
          value={excerptDraft}
          onChange={(e) => setExcerptDraft(e.currentTarget.value)}
        />
        <button
          type="button"
          className="text-button"
          aria-label="摘录受控文本到输入框"
          disabled={excerptDraft.trim() === '' || onInsertExcerpt === undefined}
          onClick={() => {
            if (onInsertExcerpt === undefined || excerptDraft.trim() === '') return
            onInsertExcerpt(fenceCompanionExcerpt(activeUrl ?? address.trim(), excerptDraft))
            setExcerptDraft('')
            setExcerptNote('已按防注入围栏格式填入任务输入框。')
          }}>
          摘录到输入框
        </button>
        {excerptNote !== '' ? <small className="page-note" role="status">{excerptNote}</small> : null}
      </div>
    </div>
  )
}
