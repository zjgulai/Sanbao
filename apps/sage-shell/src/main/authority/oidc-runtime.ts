/** Production transports for the OIDC login adapter (WT-02B.2B D1 main wiring):
 * a real node:http loopback server, the global fetch, and node crypto randomness.
 * Electron's shell.openExternal stays injected by the main wiring (index.ts) — this
 * module keeps the same electron-free shape as oidc-adapter so tests can load it
 * under ELECTRON_RUN_AS_NODE without a running Electron app. */
import { randomBytes as nodeRandomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { OidcAdapterDeps } from './oidc-adapter.js'
import type { OidcConfig } from './oidc-config.js'
import { createOidcAdapter } from './oidc-adapter.js'
import type { TokenVault } from './token-vault.js'

export interface LoopbackTransport {
  /** Bind 127.0.0.1 on the requested port (production: the fixed 3000; tests: 0 for OS assignment). */
  listen(requestedPort: number, handler: (req: IncomingMessage) => void): Promise<void>
  /** Idempotent teardown; safe to call after the one-shot server already closed itself. */
  closeListen(): Promise<void>
  /** The actually bound port (meaningful after listen resolves; 0 before). */
  readonly port: number
}

export function escapeOidcCallbackHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function renderOidcCallbackHtml(searchParams: URLSearchParams): string {
  const rawError = (searchParams.get('error') ?? '').trim()
  const succeeded = !searchParams.has('error') && (searchParams.get('code') ?? '').trim() !== ''
  const title = succeeded ? 'Sage 登录已回传' : 'Sage 登录未完成'
  const headline = succeeded
    ? '登录已回传 · 正在返回 Sage，可直接关闭此标签页'
    : '登录未完成或已取消 · 请切回 Sage 重试'
  const subtitle = succeeded
    ? '授权信息已安全回传至本机 Sage 客户端，无需在此页面继续操作。'
    : '本次浏览器授权未能完成，请切回 Sage 桌面端重新发起登录。'
  const diag = !succeeded && rawError !== ''
    ? `<p class="diag" data-oidc-error="true">${escapeOidcCallbackHtml(rawError.slice(0, 120))}</p>`
    : ''
  const dotColor = succeeded ? '#396397' : '#94A3B8'
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { height: 100%; }
body { background: #F8FAFC; color: #0F172A; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; display: flex; align-items: center; justify-content: center; padding: 24px; line-height: 1.5; }
.card { width: 100%; max-width: 440px; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 32px 28px; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06); }
.brand { display: inline-flex; align-items: center; gap: 8px; margin-bottom: 20px; font-size: 13px; font-weight: 600; color: #396397; }
.dot { width: 8px; height: 8px; border-radius: 4px; background: ${dotColor}; display: inline-block; }
.headline { font-size: 18px; font-weight: 600; color: #0F172A; margin-bottom: 12px; }
.subtitle { font-size: 14px; color: #475569; }
.diag { margin-top: 16px; padding: 8px 12px; border-radius: 8px; background: #F1F5F9; border: 1px solid #E2E8F0; color: #64748B; font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; word-break: break-all; }
</style>
</head>
<body>
<main class="card" role="main">
<div class="brand"><span class="dot" aria-hidden="true"></span><span>Sage</span></div>
<h1 class="headline">${headline}</h1>
<p class="subtitle">${subtitle}</p>
${diag}
</main>
</body>
</html>`
}

/** One-shot loopback listener: the first callback request is answered, then the server closes. */
export function createLoopbackTransport(onServer?: (server: Server) => void): LoopbackTransport {
  let server: Server | null = null
  let boundPort = 0
  return {
    async listen(requestedPort: number, handler: (req: IncomingMessage) => void): Promise<void> {
      if (server !== null && server.listening) {
        throw new Error('oidc-runtime: loopback server is already listening')
      }
      const next = createServer((req, res) => {
        const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
        if (req.method !== 'GET' || reqUrl.pathname !== '/callback') {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' })
          res.end('Not Found')
          return
        }
        handler(req)
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          connection: 'close',
        })
        res.end(renderOidcCallbackHtml(reqUrl.searchParams))
        next.close()
      })
      server = next
      onServer?.(next)
      try {
        await new Promise<void>((resolve, reject) => {
          const onListenError = (error: Error) => { reject(error) }
          next.once('error', onListenError)
          next.listen(requestedPort, '127.0.0.1', () => {
            const address = next.address()
            boundPort = typeof address === 'object' && address !== null ? address.port : 0
            next.off('error', onListenError)
            // After listen, socket-level errors on this one-shot server are non-actionable
            // noise; keep a handler so they cannot crash the main process.
            next.on('error', () => undefined)
            resolve()
          })
        })
      } catch (error) {
        server = null
        throw error
      }
    },
    async closeListen(): Promise<void> {
      const current = server
      server = null
      if (current === null || !current.listening) return
      await new Promise<void>((resolve) => { current.close(() => resolve()) })
    },
    get port(): number { return boundPort },
  }
}

/** Task 3 Important-②: when the system browser fails to open, the loopback server must be
 * closed before the error propagates — the adapter's throw path never reaches its own
 * closeListen, and a leaked fixed port 3000 would kill every later login with EADDRINUSE. */
export function guardOpenExternalCloseListen(
  openExternal: (url: string) => Promise<void>,
  closeListen: () => Promise<void>,
): (url: string) => Promise<void> {
  return async (url: string) => {
    try {
      await openExternal(url)
    } catch (error) {
      await closeListen()
      throw error
    }
  }
}

export interface ProductionAdapterOptions {
  /** Resolved at bootstrap; null keeps login fail-closed instead of using a compiled default. */
  readonly config: OidcConfig | null
  /** Real system-browser open — the main wiring passes Electron's shell.openExternal. */
  readonly openExternal: (url: string) => Promise<void>
  /** WT-02B.2C: identity-handle resolver (main-owned in-memory registry).
   * WT-02B.2F: verified candidate org refs (lookup hints) ride along. */
  readonly resolveIdentity: (input: {
    readonly issuer: string
    readonly subject: string
    readonly candidateOrgRefs: readonly string[]
  }) => { readonly identityHandle: string }
}

/** Assemble the production deps around the kernel adapter: global fetch, real loopback
 * transport, node randomness, wall-clock seconds. Tokens only ever land in the vault. */
export function createProductionAdapter(vault: TokenVault, options: ProductionAdapterOptions) {
  const loopback = createLoopbackTransport()
  const deps: OidcAdapterDeps = {
    config: options.config,
    fetchImpl: fetch,
    openExternal: guardOpenExternalCloseListen(options.openExternal, () => loopback.closeListen()),
    now: () => Math.floor(Date.now() / 1000),
    listen: (port: number, handler: (req: IncomingMessage) => void) => loopback.listen(port, handler),
    closeListen: () => loopback.closeListen(),
    boundPort: () => loopback.port,
    randomBytes: (n: number) => nodeRandomBytes(n),
    resolveIdentity: options.resolveIdentity,
  }
  return { adapter: createOidcAdapter(deps), loopback }
}
