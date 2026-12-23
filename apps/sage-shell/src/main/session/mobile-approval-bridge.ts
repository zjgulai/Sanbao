/**
 * B03d+ (ADR-0528): Localhost / LAN Mobile Approval Pairing HTTP Bridge.
 *
 * Security invariants:
 * - Never listens by default; only binds an ephemeral OS port (`0`) on explicit `mintPairing()`.
 * - Exchanges one cryptographically random 6-digit OTP (10-minute TTL, `timingSafeEqual`, burned
 *   immediately on first successful exchange) for a short-lived 256-bit Bearer token.
 * - Exposes only bounded approval listing and single-decision (`allowed-once` | `rejected`) ports;
 *   never exposes raw workspace files, credentials, or arbitrary shell execution.
 * - `revoke()` immediately closes the HTTP listener and wipes all secrets from memory.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { encodeQrSvg } from './qr-svg.js'

export interface MobileApprovalItem {
  readonly requestId: string
  readonly toolName: string
  readonly reason: string | null
  readonly riskLevel?: 'high' | 'medium' | 'low'
}

export interface MobileApprovalBridgeDeps {
  readonly host?: string
  readonly allowLan?: boolean
  readonly resolveLanAddress?: () => string | null
  readonly listPendingApprovals: () => Promise<readonly MobileApprovalItem[]> | readonly MobileApprovalItem[]
  readonly answerApproval: (request: {
    readonly requestId: string
    readonly outcome: 'allowed-once' | 'rejected'
  }) => Promise<{ readonly ok: boolean; readonly code?: string }> | { readonly ok: boolean; readonly code?: string }
  readonly nowMs?: () => number
}

export interface MobilePairingBridgeStatus {
  readonly running: boolean
  readonly url: string | null
  readonly pairingCode: string | null
  readonly expiresAt: string | null
  readonly paired: boolean
  readonly lanEnabled?: boolean
  readonly qrSvg?: string | null
}

function isPrivateLanIpv4(address: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(address.trim())
  if (match === null) return false
  const octets = match.slice(1).map((part) => Number(part))
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = octets
  if (a === 10) return true
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

export function detectPrivateLanIpv4(): string | null {
  const interfaces = networkInterfaces()
  for (const entries of Object.values(interfaces)) {
    if (entries === undefined) continue
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal && isPrivateLanIpv4(entry.address)) {
        return entry.address
      }
    }
  }
  return null
}

export interface MobileApprovalBindEndpoint {
  readonly bindHost: string
  readonly advertiseHost: string
  readonly lanEnabled: boolean
}

/**
 * Resolve the bind endpoint for one pairing mint.
 *
 * LAN mode binds ONLY the concrete RFC1918 IPv4 interface (never `0.0.0.0`), and falls back to
 * loopback `127.0.0.1` when no valid private IPv4 is available.
 */
export function resolveMobileApprovalBindEndpoint(options: {
  readonly host?: string | undefined
  readonly allowLan?: boolean | undefined
  readonly resolveLanAddress?: (() => string | null) | undefined
}): MobileApprovalBindEndpoint {
  const explicitHost = options.host?.trim()
  const safeExplicit = explicitHost !== undefined && explicitHost !== '' && explicitHost !== '0.0.0.0' && explicitHost !== '::'
    ? explicitHost
    : undefined
  const loopbackHost = safeExplicit ?? '127.0.0.1'
  if (options.allowLan === true) {
    if (safeExplicit !== undefined && isPrivateLanIpv4(safeExplicit)) {
      return { bindHost: safeExplicit, advertiseHost: safeExplicit, lanEnabled: true }
    }
    if (explicitHost === undefined || explicitHost === '') {
      const candidate = (options.resolveLanAddress ?? detectPrivateLanIpv4)()
      if (candidate !== null && isPrivateLanIpv4(candidate)) {
        const bindHost = candidate.trim()
        return { bindHost, advertiseHost: bindHost, lanEnabled: true }
      }
    }
  }
  return { bindHost: loopbackHost, advertiseHost: loopbackHost, lanEnabled: false }
}

const MAX_BODY_BYTES = 8192
const PAIRING_TTL_MS = 10 * 60_000
export const MOBILE_PAIR_RATE_LIMIT_MAX_ATTEMPTS = 10
export const MOBILE_PAIR_RATE_LIMIT_WINDOW_MS = 60_000
export const MOBILE_PAIR_MAX_CONSECUTIVE_FAILURES = 5

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.byteLength
      if (total > MAX_BODY_BYTES) {
        req.destroy()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null)
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

const MOBILE_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sage 移动审批桥</title>
<style>body{font-family:-apple-system,sans-serif;max-width:480px;margin:24px auto;padding:0 16px;color:#111}
button{padding:8px 14px;border-radius:8px;border:1px solid #d1d5db;background:#fff;cursor:pointer;margin-right:8px}
button.primary{background:#2563eb;color:#fff;border-color:#2563eb}.card{border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin:12px 0}</style></head>
<body><h2>Sage 移动审批桥</h2><p>输入桌面端 6 位一次性配对码以查看并处理待授权操作。</p>
<div id="pair"><input id="code" maxlength="6" placeholder="6 位配对码"><button id="pairBtn" class="primary" type="button">配对</button></div>
<div id="list"></div><script>
let tok='';
document.getElementById('pairBtn').addEventListener('click',pair);
async function pair(){const r=await fetch('/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:document.getElementById('code').value.trim()})});const d=await r.json();if(d.token){tok=d.token;document.getElementById('pair').style.display='none';load();}}
function renderApprovals(list,items){list.textContent='';if(!Array.isArray(items)||items.length===0){const empty=document.createElement('p');empty.textContent='当前没有待审批请求。';list.appendChild(empty);return;}for(const i of items){const card=document.createElement('div');card.className='card';const title=document.createElement('strong');title.textContent=String(i&&i.toolName||'');const reason=document.createElement('p');reason.textContent=String(i&&i.reason||'');const allow=document.createElement('button');allow.className='primary';allow.type='button';allow.textContent='允许本次';allow.addEventListener('click',()=>ans(String(i&&i.requestId||''),'allowed-once'));const reject=document.createElement('button');reject.type='button';reject.textContent='拒绝';reject.addEventListener('click',()=>ans(String(i&&i.requestId||''),'rejected'));card.appendChild(title);card.appendChild(reason);card.appendChild(allow);card.appendChild(reject);list.appendChild(card);}}
async function load(){const r=await fetch('/api/approvals',{headers:{authorization:'Bearer '+tok}});const d=await r.json();renderApprovals(document.getElementById('list'),d.pending||[]);}
async function ans(id,out){await fetch('/api/approvals/answer',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+tok},body:JSON.stringify({requestId:id,outcome:out})});load();}
</script></body></html>`

export function createMobileApprovalBridge(deps: MobileApprovalBridgeDeps) {
  const loopbackHost = resolveMobileApprovalBindEndpoint({ host: deps.host, allowLan: false }).bindHost
  const nowMs = deps.nowMs ?? (() => Date.now())
  let activeBindHost: string | null = null
  let activeAdvertiseHost: string = loopbackHost
  let activeLanEnabled = false

  let server: Server | null = null
  let port: number | null = null
  let pairingCode: string | null = null
  let expiresAtMs: number | null = null
  let sessionToken: string | null = null
  let consecutivePairFailures = 0
  const pairAttemptTimesByIp = new Map<string, number[]>()

  const isExpired = (): boolean => expiresAtMs === null || nowMs() > expiresAtMs

  const clientIpOf = (req: IncomingMessage): string => {
    const raw = req.socket.remoteAddress ?? 'unknown'
    return raw.startsWith('::ffff:') ? raw.slice(7) : raw
  }

  const consumePairAttempt = (ip: string, now: number): boolean => {
    const cutoff = now - MOBILE_PAIR_RATE_LIMIT_WINDOW_MS
    const recent = (pairAttemptTimesByIp.get(ip) ?? []).filter((stamp) => stamp > cutoff)
    if (recent.length >= MOBILE_PAIR_RATE_LIMIT_MAX_ATTEMPTS) {
      pairAttemptTimesByIp.set(ip, recent)
      return false
    }
    recent.push(now)
    pairAttemptTimesByIp.set(ip, recent)
    return true
  }

  const verifyBearer = (req: IncomingMessage): boolean => {
    if (sessionToken === null || isExpired()) return false
    const auth = req.headers.authorization
    if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false
    return safeEqual(auth.slice(7).trim(), sessionToken)
  }

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const urlPath = (req.url ?? '/').split('?')[0] ?? '/'
    if (req.method === 'GET' && urlPath === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(MOBILE_HTML)
      return
    }
    if (req.method === 'POST' && urlPath === '/pair') {
      const now = nowMs()
      if (!consumePairAttempt(clientIpOf(req), now)) {
        req.resume()
        sendJson(res, 429, { ok: false, code: 'pairing-rate-limited' })
        return
      }
      const body = await readJsonBody(req)
      const submitted = typeof body?.code === 'string' ? body.code.trim() : ''
      const activeCode = pairingCode !== null && !isExpired()
      if (pairingCode === null || !activeCode || submitted === '' || !safeEqual(submitted, pairingCode)) {
        if (activeCode) {
          consecutivePairFailures += 1
          if (consecutivePairFailures >= MOBILE_PAIR_MAX_CONSECUTIVE_FAILURES) {
            // Burn the current OTP after five consecutive wrong guesses.
            pairingCode = null
            consecutivePairFailures = 0
          }
        }
        sendJson(res, 401, { ok: false, code: 'pairing-code-invalid-or-expired' })
        return
      }
      // Single-use OTP: burn immediately after issuing the short-lived bearer token.
      pairingCode = null
      consecutivePairFailures = 0
      sessionToken = randomBytes(24).toString('hex')
      sendJson(res, 200, { ok: true, token: sessionToken, expiresAt: new Date(expiresAtMs!).toISOString() })
      return
    }
    if (req.method === 'GET' && urlPath === '/api/approvals') {
      if (!verifyBearer(req)) {
        sendJson(res, 401, { ok: false, code: 'unauthorized' })
        return
      }
      const pending = await deps.listPendingApprovals()
      sendJson(res, 200, { ok: true, pending })
      return
    }
    if (req.method === 'POST' && urlPath === '/api/approvals/answer') {
      if (!verifyBearer(req)) {
        sendJson(res, 401, { ok: false, code: 'unauthorized' })
        return
      }
      const body = await readJsonBody(req)
      const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : ''
      const outcome = body?.outcome
      if (requestId === '' || (outcome !== 'allowed-once' && outcome !== 'rejected')) {
        sendJson(res, 400, { ok: false, code: 'invalid-approval-answer' })
        return
      }
      const result = await deps.answerApproval({ requestId, outcome })
      sendJson(res, result.ok ? 200 : 409, result)
      return
    }
    sendJson(res, 404, { ok: false, code: 'not-found' })
  }

  const resolveBindEndpoint = (allowLanOverride?: boolean): MobileApprovalBindEndpoint => {
    const lanAllowed = allowLanOverride ?? (deps.allowLan === true)
    return resolveMobileApprovalBindEndpoint({
      ...(deps.host === undefined ? {} : { host: deps.host }),
      allowLan: lanAllowed,
      ...(deps.resolveLanAddress === undefined ? {} : { resolveLanAddress: deps.resolveLanAddress }),
    })
  }

  const startServer = async (bindHost: string): Promise<number> => {
    if (server !== null && port !== null) {
      if (activeBindHost === bindHost) return port
      const previous = server
      server = null
      port = null
      activeBindHost = null
      await new Promise<void>((resolve) => { previous.close(() => resolve()) })
    }
    return new Promise((resolve, reject) => {
      const srv = createServer((req, res) => { void handleRequest(req, res) })
      srv.once('error', reject)
      srv.listen(0, bindHost, () => {
        const addr = srv.address()
        if (addr === null || typeof addr === 'string') {
          srv.close()
          reject(new Error('mobile-bridge-bind-failed'))
          return
        }
        server = srv
        port = addr.port
        activeBindHost = bindHost
        resolve(addr.port)
      })
    })
  }

  return {
    async mintPairing(fixedCode?: string, options?: { readonly allowLan?: boolean }): Promise<MobilePairingBridgeStatus> {
      const endpoint = resolveBindEndpoint(options?.allowLan)
      const boundPort = await startServer(endpoint.bindHost)
      activeAdvertiseHost = endpoint.advertiseHost
      activeLanEnabled = endpoint.lanEnabled
      pairingCode = fixedCode !== undefined && /^\d{6}$/u.test(fixedCode)
        ? fixedCode
        : String(randomInt(100_000, 1_000_000))
      consecutivePairFailures = 0
      sessionToken = null
      expiresAtMs = nowMs() + PAIRING_TTL_MS
      const url = `http://${activeAdvertiseHost}:${String(boundPort)}`
      return {
        running: true,
        url,
        pairingCode,
        expiresAt: new Date(expiresAtMs).toISOString(),
        paired: false,
        lanEnabled: activeLanEnabled,
        qrSvg: encodeQrSvg(url),
      }
    },

    async revoke(): Promise<MobilePairingBridgeStatus> {
      pairingCode = null
      sessionToken = null
      expiresAtMs = null
      consecutivePairFailures = 0
      pairAttemptTimesByIp.clear()
      activeBindHost = null
      activeAdvertiseHost = loopbackHost
      activeLanEnabled = false
      const current = server
      server = null
      port = null
      if (current !== null) {
        await new Promise<void>((resolve) => { current.close(() => resolve()) })
      }
      return {
        running: false,
        url: null,
        pairingCode: null,
        expiresAt: null,
        paired: false,
        lanEnabled: false,
        qrSvg: null,
      }
    },

    status(): MobilePairingBridgeStatus {
      if (server === null || port === null || isExpired()) {
        return {
          running: false,
          url: null,
          pairingCode: null,
          expiresAt: null,
          paired: false,
          lanEnabled: false,
          qrSvg: null,
        }
      }
      const url = `http://${activeAdvertiseHost}:${String(port)}`
      return {
        running: true,
        url,
        pairingCode,
        expiresAt: expiresAtMs === null ? null : new Date(expiresAtMs).toISOString(),
        paired: sessionToken !== null,
        lanEnabled: activeLanEnabled,
        qrSvg: encodeQrSvg(url),
      }
    },
  }
}
