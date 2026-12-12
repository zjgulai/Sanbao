/**
 * Main-owned caller gate for privileged `dsh-app://app/.sage/*` requests (ADR-0175 / E2E-14 CB1).
 *
 * Chromium omits both `Origin` and `Referer` on same-origin `dsh-app:` fetches because the custom
 * scheme is registered with `corsEnabled: false`. This gate observes unforgeable Chromium sender
 * facts in `webRequest.onBeforeRequest`, attaches a single-use nonce in `onBeforeSendHeaders`
 * (stripping any renderer-injected copy), and consumes that nonce in `protocol.handle`.
 */
import { randomBytes } from 'node:crypto'
import { SAGE_APP_ORIGIN } from '../../product/contracts.js'
import { isSageServicePath } from '../../appservice/route-skeleton.js'

export const SAGE_CALLER_PROOF_HEADER = 'x-sage-caller-proof' as const

export interface CallerGateFrameLike {
  readonly origin?: string | null
  readonly detached?: boolean
  readonly parent?: unknown
  readonly top?: unknown
  isDestroyed(): boolean
}

export interface CallerGateWebContentsLike {
  readonly id: number
  readonly session: unknown
  readonly mainFrame: CallerGateFrameLike
  isDestroyed(): boolean
}

export interface CallerGateWindowLike {
  readonly webContents: CallerGateWebContentsLike
  isDestroyed(): boolean
}

export interface CallerGateBeforeRequestDetails {
  readonly id: number
  readonly url: string
  readonly webContentsId?: number
  readonly webContents?: CallerGateWebContentsLike
  readonly frame?: CallerGateFrameLike | null
  readonly resourceType: string
}

export interface CallerGateBeforeSendHeadersDetails {
  readonly id: number
  readonly url: string
  readonly requestHeaders: Record<string, string>
}

export interface CallerGateSessionLike {
  readonly webRequest: {
    onBeforeRequest(
      filter: { urls: string[] },
      listener: (
        details: CallerGateBeforeRequestDetails,
        callback: (response: { cancel?: boolean }) => void,
      ) => void,
    ): void
    onBeforeRequest(listener: null): void
    onBeforeSendHeaders(
      filter: { urls: string[] },
      listener: (
        details: CallerGateBeforeSendHeadersDetails,
        callback: (response: { requestHeaders?: Record<string, string> }) => void,
      ) => void,
    ): void
    onBeforeSendHeaders(listener: null): void
  }
}

export interface SageCallerGateHandle {
  resolveVerifiedOrigin(request: Request): string | null
  dispose(): void
}

const DEFAULT_PROOF_TTL_MS = 30_000
const PRUNE_THRESHOLD = 64

interface PendingProof {
  readonly nonce: string
  readonly expiresAt: number
}

interface VerifiedOriginEntry {
  readonly origin: string
  readonly expiresAt: number
}

function parseSageServiceRequestUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'dsh-app:' || !isSageServicePath(parsed.pathname)) return null
    return parsed
  } catch {
    return null
  }
}

function pruneExpired<K, V extends { readonly expiresAt: number }>(map: Map<K, V>, nowMs: number): void {
  if (map.size <= PRUNE_THRESHOLD) return
  for (const [key, entry] of map) {
    if (entry.expiresAt < nowMs) map.delete(key)
  }
}

export function installSageCallerGate(
  targetSession: CallerGateSessionLike,
  getExpectedWindow: () => CallerGateWindowLike | null,
  options?: {
    readonly now?: () => number
    readonly ttlMs?: number
    readonly mintNonce?: () => string
    /** T-W3-04: main-created secondary privileged windows admitted by the same frame proof.
     *  Each entry is still checked against its own live mainFrame; this is an allowlist, not a
     *  relaxation of the origin/frame checks. */
    readonly getAdditionalWindows?: () => readonly CallerGateWindowLike[]
  },
): SageCallerGateHandle {
  const now = options?.now ?? (() => Date.now())
  const ttlMs = options?.ttlMs ?? DEFAULT_PROOF_TTL_MS
  const mintNonce = options?.mintNonce ?? (() => randomBytes(24).toString('base64url'))
  const pendingByRequestId = new Map<number, PendingProof>()
  const verifiedByNonce = new Map<string, VerifiedOriginEntry>()

  targetSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (parseSageServiceRequestUrl(details.url) === null) {
      callback({})
      return
    }

    const expected = getExpectedWindow()
    const expectedContents = [expected, ...(options?.getAdditionalWindows?.() ?? [])]
      .filter((window): window is CallerGateWindowLike => window !== null && !window.isDestroyed())
      .map((window) => window.webContents)
    const frame = details.frame ?? null
    const allowed = frame !== null
      && details.webContents !== undefined
      && expectedContents.some((contents) => details.webContentsId === contents.id
        && details.webContents === contents
        && details.webContents.session === targetSession
        && !details.webContents.isDestroyed()
        && frame === contents.mainFrame)
      && frame.origin === SAGE_APP_ORIGIN
      && frame.detached === false
      && !frame.isDestroyed()
      && frame.parent === null
      && frame.top === frame
      && details.resourceType === 'xhr'

    if (!allowed || typeof frame.origin !== 'string') {
      callback({ cancel: true })
      return
    }

    const currentTime = now()
    pruneExpired(pendingByRequestId, currentTime)
    pruneExpired(verifiedByNonce, currentTime)
    const nonce = mintNonce()
    const expiresAt = currentTime + ttlMs
    pendingByRequestId.set(details.id, { nonce, expiresAt })
    verifiedByNonce.set(nonce, { origin: frame.origin, expiresAt })
    callback({})
  })

  targetSession.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    if (parseSageServiceRequestUrl(details.url) === null) {
      callback({})
      return
    }

    const requestHeaders: Record<string, string> = {}
    for (const [key, value] of Object.entries(details.requestHeaders)) {
      if (key.toLowerCase() !== SAGE_CALLER_PROOF_HEADER) {
        requestHeaders[key] = value
      }
    }

    const pending = pendingByRequestId.get(details.id)
    pendingByRequestId.delete(details.id)
    if (pending !== undefined && pending.expiresAt >= now()) {
      requestHeaders[SAGE_CALLER_PROOF_HEADER] = pending.nonce
    }
    callback({ requestHeaders })
  })

  return {
    resolveVerifiedOrigin(request: Request): string | null {
      const nonce = request.headers.get(SAGE_CALLER_PROOF_HEADER)
      if (nonce === null || nonce.length === 0) return null
      const entry = verifiedByNonce.get(nonce)
      verifiedByNonce.delete(nonce)
      if (entry === undefined || entry.expiresAt < now()) return null
      return entry.origin
    },
    dispose(): void {
      targetSession.webRequest.onBeforeRequest(null)
      targetSession.webRequest.onBeforeSendHeaders(null)
      pendingByRequestId.clear()
      verifiedByNonce.clear()
    },
  }
}
