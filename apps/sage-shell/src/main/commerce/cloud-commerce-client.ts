/**
 * BC-19 (BR-21 transport seam): main-owned HTTPS client for the personal commerce resource API
 * (`/api/desktop/*`, docs/specs/2026-11-25-account-identity-contract.md §5.3).
 *
 * Invariants:
 *  - The bearer token is read from main memory per call and only ever placed in the
 *    `Authorization` header: no cookie, query or body token, `credentials: 'omit'`.
 *  - Base URL must be https and pass the SSRF verdict used by the market fetcher.
 *  - Bounded: 10 s timeout, 256 KiB response cap, offset range check before any request.
 *  - The root generation is captured before the request and re-read after it; a changed or closed
 *    generation drops the late answer (a logged-out or switched subject never receives it).
 *  - Refusals carry only named codes — never the server message, the token or the URL.
 *  - DTOs are validated against the documented contract. Order-like pages validate only the
 *    documented invariants (source, integer minor-unit amounts, CNY, next_offset); exact item
 *    fields are pinned against the live resource server in the BC-19 production-link ticket.
 *
 * Not yet mounted behind a route: adding a `/.sage/*` operation changes the audited route matrix
 * and is deferred until the resource server is reachable (see ADR-0647).
 */
import { isRecord } from '../../base/record.js'
import { validateMarketHttpsUrl } from '../market/safe-fetch.js'

export const CLOUD_COMMERCE_TIMEOUT_MS = 10_000
export const CLOUD_COMMERCE_MAX_BODY_BYTES = 256 * 1024
const MAX_OFFSET = 10_000_000

export type CloudRefusalCode =
  | 'cloud-signed-out'
  | 'cloud-root-closed'
  | 'cloud-generation-stale'
  | 'cloud-request-invalid'
  | 'cloud-unreachable'
  | 'cloud-response-too-large'
  | 'cloud-response-invalid'
  | 'cloud-unauthorized'
  | 'cloud-forbidden'
  | 'cloud-not-found'
  | 'cloud-server-error'
  | 'cloud-request-rejected'
  | 'desktop-account-not-linked'
  | 'desktop-account-not-provisioned'

export type CloudResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: CloudRefusalCode }

export interface CloudAccount {
  readonly id: number
  readonly displayName: string
  readonly email: string
}

export interface CloudPage {
  readonly items: readonly Record<string, unknown>[]
  readonly nextOffset: number | null
}

export interface CloudCommerceClient {
  readonly account: () => Promise<CloudResult<CloudAccount>>
  readonly orders: (offset: number) => Promise<CloudResult<CloudPage>>
}

export interface CloudCommerceClientDeps {
  readonly baseUrl: string
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly accessToken: () => string | null
  readonly rootGeneration: () => number | null
  readonly timeoutMs?: number
}

const refuse = (code: CloudRefusalCode): { readonly state: 'refused'; readonly code: CloudRefusalCode } =>
  ({ state: 'refused', code })

async function readBounded(response: Response): Promise<string | 'too-large'> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > CLOUD_COMMERCE_MAX_BODY_BYTES) return 'too-large'
  const reader = response.body?.getReader()
  if (reader === undefined) {
    const text = await response.text()
    return Buffer.byteLength(text, 'utf8') > CLOUD_COMMERCE_MAX_BODY_BYTES ? 'too-large' : text
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value === undefined) continue
    total += value.byteLength
    if (total > CLOUD_COMMERCE_MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined)
      return 'too-large'
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function refusalForStatus(status: number, body: unknown): CloudRefusalCode {
  const serverCode = isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string'
    ? body.error.code
    : null
  if (status === 401) return 'cloud-unauthorized'
  if (status === 403) {
    if (serverCode === 'desktop-account-not-linked') return 'desktop-account-not-linked'
    if (serverCode === 'desktop-account-not-provisioned') return 'desktop-account-not-provisioned'
    return 'cloud-forbidden'
  }
  if (status === 404) return 'cloud-not-found'
  if (status >= 500) return 'cloud-server-error'
  return 'cloud-request-rejected'
}

function parseAccount(value: unknown): CloudAccount | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value).sort()
  if (keys.join(',') !== 'displayName,email,id') return null
  if (!Number.isSafeInteger(value.id) || typeof value.displayName !== 'string' || typeof value.email !== 'string') return null
  return { id: value.id as number, displayName: value.displayName, email: value.email }
}

function parsePage(value: unknown): CloudPage | null {
  if (!isRecord(value) || value.source !== 'django-commerce' || !Array.isArray(value.items)) return null
  const next = value.next_offset
  if (next !== null && !(Number.isSafeInteger(next) && (next as number) >= 0)) return null
  const items: Record<string, unknown>[] = []
  for (const item of value.items) {
    if (!isRecord(item)) return null
    if ('amount' in item && !(Number.isSafeInteger(item.amount) && (item.amount as number) >= 0)) return null
    if ('currency' in item && item.currency !== 'CNY') return null
    items.push(item)
  }
  return { items, nextOffset: next as number | null }
}

export function createCloudCommerceClient(deps: CloudCommerceClientDeps): CloudCommerceClient {
  const verdict = validateMarketHttpsUrl(deps.baseUrl)
  if (!verdict.ok) throw new Error(`cloud commerce base URL must be a public https URL (${verdict.code})`)
  const base = verdict.url.replace(/\/$/u, '')
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? CLOUD_COMMERCE_TIMEOUT_MS

  async function get<T>(path: string, parse: (value: unknown) => T | null): Promise<CloudResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refuse('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refuse('cloud-root-closed')

    let response: Response
    let text: string | 'too-large'
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      })
      text = await readBounded(response)
    } catch {
      return refuse('cloud-unreachable')
    }
    if (deps.rootGeneration() !== generation) return refuse('cloud-generation-stale')
    if (text === 'too-large') return refuse('cloud-response-too-large')

    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    if (response.status < 200 || response.status >= 300) return refuse(refusalForStatus(response.status, body))
    const data = body === undefined ? null : parse(body)
    return data === null ? refuse('cloud-response-invalid') : { state: 'read', data }
  }

  return {
    account: () => get('/api/desktop/account', parseAccount),
    orders: (offset) => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
        return Promise.resolve(refuse('cloud-request-invalid'))
      }
      return get(`/api/desktop/orders?offset=${String(offset)}`, parsePage)
    },
  }
}
