/**
 * Pure Node URL/SSRF guard & public web excerpt sanitizer shared by Companion Browser
 * (`companion-browser.ts`) and stdio MCP operators (`commerce-operator-service.ts`).
 * Keep Electron-free so `ELECTRON_RUN_AS_NODE=1` MCP workers load cleanly.
 */

const MAX_COMPANION_URL_LENGTH = 2048
export const MAX_COMPANION_EXTRACT_CHARS = 16_000
const MAX_FETCH_HTML_BYTES = 512 * 1024

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
  '[::]',
  '[::1]',
])

function isPrivateOrMetadataHost(rawHost: string, allowLoopbackIpv4: boolean): boolean {
  const host = rawHost.toLowerCase()
  if (BLOCKED_HOSTS.has(host)) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return !allowLoopbackIpv4 || (host !== 'localhost')
  }
  if (host.startsWith('[')) {
    const inner = host.slice(1, -1)
    return inner === '::' || inner === '::1' || inner.startsWith('fe80:') || inner.startsWith('fc') || inner.startsWith('fd')
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host)
  if (ipv4 === null) return false
  const octets = ipv4.slice(1).map((n) => Number.parseInt(n, 10))
  if (octets.some((o) => o < 0 || o > 255)) return true
  const [a = 0, b = 0] = octets
  if (a === 127) return !(allowLoopbackIpv4 && host === '127.0.0.1')
  if (a === 10 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

export function validateCompanionUrl(raw: string):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly code: string } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, code: 'companion-url-invalid' }
  if (trimmed.length > MAX_COMPANION_URL_LENGTH) return { ok: false, code: 'companion-url-too-long' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'companion-url-invalid' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, code: 'companion-credentials-refused' }
  }
  const proto = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()
  const isLoopback = host === 'localhost' || host === '127.0.0.1'
  if (isPrivateOrMetadataHost(host, proto === 'http:' && isLoopback)) {
    return { ok: false, code: 'companion-host-refused' }
  }
  if (proto === 'https:') return { ok: true, url: parsed.toString() }
  if (proto === 'http:' && isLoopback) return { ok: true, url: parsed.toString() }
  return { ok: false, code: 'companion-scheme-refused' }
}

/** Strict public HTTPS-only validator for autonomous MCP operator fetch tools (blocks http:// and loopback). */
export function validateOperatorHttpsUrl(raw: string):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly code: string } {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: false, code: 'companion-url-invalid' }
  if (trimmed.length > MAX_COMPANION_URL_LENGTH) return { ok: false, code: 'companion-url-too-long' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'companion-url-invalid' }
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, code: 'companion-credentials-refused' }
  }
  if (parsed.protocol.toLowerCase() !== 'https:') {
    return { ok: false, code: 'companion-scheme-refused' }
  }
  if (isPrivateOrMetadataHost(parsed.hostname.toLowerCase(), false)) {
    return { ok: false, code: 'companion-host-refused' }
  }
  return { ok: true, url: parsed.toString() }
}

export function formatCompanionUntrustedExcerpt(url: string, title: string, markdown: string): string {
  const safeUrl = url.replace(/"/gu, '')
  const sanitize = (text: string): string =>
    text.replace(/<\/?untrusted_reference[^>]*>/giu, '[tag-stripped]').trim()
  const safeTitle = sanitize(title)
  const safeBody = sanitize(markdown)
  const combined = (safeTitle === '' ? safeBody : `# ${safeTitle}\n\n${safeBody}`).trim().slice(0, MAX_COMPANION_EXTRACT_CHARS)
  return `<untrusted_reference source="companion-browser" url="${safeUrl}">\n${combined}\n</untrusted_reference>`
}

function htmlToPlainExcerpt(html: string): { readonly title: string; readonly body: string } {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/iu.exec(html)
  const decode = (s: string) => s
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&nbsp;/gu, ' ')
  const title = decode((titleMatch?.[1] ?? '').replace(/<[^>]+>/gu, ' ')).replace(/\s+/gu, ' ').trim()
  const body = decode(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|br)>/giu, '\n')
      .replace(/<[^>]+>/gu, ' '),
  )
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')
  return { title, body }
}

export async function fetchSanitizedPublicWebExcerpt(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { readonly ok: true; readonly url: string; readonly title: string; readonly excerpt: string }
  | { readonly ok: false; readonly code: string; readonly message: string }
> {
  let current = validateOperatorHttpsUrl(rawUrl)
  if (!current.ok) {
    return { ok: false, code: current.code, message: `URL 被安全策略拦截：${current.code}` }
  }
  for (let hop = 0; hop < 3; hop += 1) {
    try {
      const res = await fetchImpl(current.url, {
        method: 'GET',
        redirect: 'manual',
        headers: { accept: 'text/html, text/plain, text/markdown;q=0.9' },
        signal: AbortSignal.timeout(10_000),
      })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (location === null || location.trim() === '') {
          return { ok: false, code: 'companion-redirect-invalid', message: '网页重定向缺少 Location。' }
        }
        const resolved = new URL(location, current.url).toString()
        current = validateOperatorHttpsUrl(resolved)
        if (!current.ok) {
          return { ok: false, code: current.code, message: `重定向目标被拦截：${current.code}` }
        }
        continue
      }
      if (!res.ok) {
        return { ok: false, code: `companion-http-${String(res.status)}`, message: `网页返回 HTTP ${String(res.status)}。` }
      }
      const rawText = (await res.text()).slice(0, MAX_FETCH_HTML_BYTES)
      const contentType = res.headers.get('content-type')?.toLowerCase() ?? ''
      const extracted = contentType.includes('text/html') || /<html\b|<body\b/iu.test(rawText)
        ? htmlToPlainExcerpt(rawText)
        : { title: '', body: rawText.trim() }
      return {
        ok: true,
        url: current.url,
        title: extracted.title,
        excerpt: formatCompanionUntrustedExcerpt(current.url, extracted.title, extracted.body),
      }
    } catch {
      return { ok: false, code: 'companion-fetch-failed', message: '网页请求超时或网络连接失败。' }
    }
  }
  return { ok: false, code: 'companion-redirect-limit', message: '网页重定向次数过多，已中断请求。' }
}
