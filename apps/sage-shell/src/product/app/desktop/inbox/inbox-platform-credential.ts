/** ADR-0515 / W9-A2: the platform inbox credential seam for the renderer.
 *
 * The Feishu adapter consumes ONE write-only credential per platform type, whose value is
 * a JSON object `{ "appId": "...", "appSecret": "..." }` — the composite-material shape
 * ADR-0515 D2 fixed. This module owns the wire calls to `/.sage/credentials` for those
 * names: describe answers presence/source/writability only, set sends the composed value
 * once. No value is ever read back, cached, logged, or echoed — same contract as the
 * model credential card, addressed by name. */
import { SAGE_CREDENTIALS_PATH, SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

export const FEISHU_PLATFORM_CREDENTIAL = 'FEISHU_APP_CREDENTIAL' as const
export const WECOM_PLATFORM_CREDENTIAL = 'WECOM_APP_CREDENTIAL' as const
export const DINGTALK_PLATFORM_CREDENTIAL = 'DINGTALK_APP_CREDENTIAL' as const
export const TELEGRAM_PLATFORM_CREDENTIAL = 'TELEGRAM_BOT_CREDENTIAL' as const

/** The credential NAME a platform channel of this type resolves through — derived, never
 *  free-typed, so a channel cannot point the resolver at an unrelated secret. */
export function platformCredentialNameFor(type: 'feishu' | 'wecom' | 'dingtalk' | 'telegram'): string {
  if (type === 'feishu') return FEISHU_PLATFORM_CREDENTIAL
  if (type === 'wecom') return WECOM_PLATFORM_CREDENTIAL
  if (type === 'dingtalk') return DINGTALK_PLATFORM_CREDENTIAL
  return TELEGRAM_PLATFORM_CREDENTIAL
}

export type PlatformCredentialRead =
  | {
    readonly kind: 'read'
    readonly configured: boolean
    readonly source: 'env' | 'file' | null
    readonly writable: boolean
  }
  | { readonly kind: 'unavailable', readonly code?: string }

export type PlatformCredentialSave =
  | { readonly kind: 'saved' }
  | { readonly kind: 'refused', readonly code?: string }
  | { readonly kind: 'unreachable' }

type CredentialFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

function postCredential(
  body: Record<string, unknown>,
  fetcher: CredentialFetch,
): Promise<unknown | undefined> {
  return fetcher(SAGE_CREDENTIALS_PATH, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  }).then(async (response) => {
    const receipt: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      return isRecord(receipt) && typeof receipt.code === 'string' ? receipt : undefined
    }
    return receipt
  }).catch(() => undefined)
}

export function classifyPlatformCredentialDescribe(receipt: unknown, name: string): PlatformCredentialRead {
  if (!isRecord(receipt)) return { kind: 'unavailable', code: 'unreachable' }
  if (receipt.state !== 'read') {
    return typeof receipt.code === 'string'
      ? { kind: 'unavailable', code: receipt.code }
      : { kind: 'unavailable', code: 'unrecognised' }
  }
  if (!Array.isArray(receipt.entries)) return { kind: 'unavailable', code: 'unrecognised' }
  const entry = receipt.entries.find(
    (candidate): candidate is Record<string, unknown> => isRecord(candidate) && candidate.name === name,
  )
  if (entry === undefined) return { kind: 'unavailable', code: 'unrecognised' }
  return {
    kind: 'read',
    configured: entry.configured === true,
    source: entry.source === 'env' || entry.source === 'file' ? entry.source : null,
    writable: entry.writable === true,
  }
}

export function classifyPlatformCredentialSave(receipt: unknown): PlatformCredentialSave {
  if (!isRecord(receipt)) return { kind: 'unreachable' }
  if (receipt.state === 'saved') return { kind: 'saved' }
  if (typeof receipt.code === 'string') return { kind: 'refused', code: receipt.code }
  return { kind: 'refused', code: 'unrecognised' }
}

export async function describePlatformCredential(
  name: string,
  fetcher: CredentialFetch = fetch,
): Promise<PlatformCredentialRead> {
  return classifyPlatformCredentialDescribe(
    await postCredential({ action: 'describe', name }, fetcher),
    name,
  )
}

/** The Feishu app credential value: the provider parses `{appId, appSecret}` from the
 *  stored JSON (inbox-provider-platform.ts). Composition lives here so the wire value
 *  has exactly one home; the store's 8–512 no-control-char rule is satisfied by the
 *  JSON.stringify escaping. */
export async function saveFeishuAppCredential(
  appId: string,
  appSecret: string,
  fetcher: CredentialFetch = fetch,
): Promise<PlatformCredentialSave> {
  const value = JSON.stringify({ appId: appId.trim(), appSecret: appSecret.trim() })
  return classifyPlatformCredentialSave(
    await postCredential({ action: 'set', name: FEISHU_PLATFORM_CREDENTIAL, value }, fetcher),
  )
}

/** The WeCom webhook verification credential `{ verifyKey, hmacSecret?, webhookKey? }` sent once to `/.sage/credentials`. */
export async function saveWecomWebhookCredential(
  verifyKey: string,
  hmacSecret = '',
  webhookKeyOrFetcher: string | CredentialFetch = '',
  maybeFetcher?: CredentialFetch,
): Promise<PlatformCredentialSave> {
  const webhookKey = typeof webhookKeyOrFetcher === 'string' ? webhookKeyOrFetcher.trim() : ''
  const fetcher: CredentialFetch = typeof webhookKeyOrFetcher === 'function'
    ? webhookKeyOrFetcher
    : (maybeFetcher ?? fetch)
  const secretTrimmed = hmacSecret.trim()
  const value = JSON.stringify({
    verifyKey: verifyKey.trim(),
    ...(secretTrimmed === '' ? {} : { hmacSecret: secretTrimmed }),
    ...(webhookKey === '' ? {} : { webhookKey }),
  })
  return classifyPlatformCredentialSave(
    await postCredential({ action: 'set', name: WECOM_PLATFORM_CREDENTIAL, value }, fetcher),
  )
}

/** The DingTalk credential `{ verifyKey, secret, accessToken? }` sent once to `/.sage/credentials`. */
export async function saveDingtalkCredential(
  secret: string,
  accessToken = '',
  fetcher: CredentialFetch = fetch,
): Promise<PlatformCredentialSave> {
  const tokenTrimmed = accessToken.trim()
  const secretTrimmed = secret.trim()
  const value = JSON.stringify({
    verifyKey: secretTrimmed,
    secret: secretTrimmed,
    ...(tokenTrimmed === '' ? {} : { accessToken: tokenTrimmed }),
  })
  return classifyPlatformCredentialSave(
    await postCredential({ action: 'set', name: DINGTALK_PLATFORM_CREDENTIAL, value }, fetcher),
  )
}

/** The Telegram Bot credential `{ botToken }` sent once to `/.sage/credentials`. */
export async function saveTelegramBotCredential(
  botToken: string,
  fetcher: CredentialFetch = fetch,
): Promise<PlatformCredentialSave> {
  const value = JSON.stringify({ botToken: botToken.trim() })
  return classifyPlatformCredentialSave(
    await postCredential({ action: 'set', name: TELEGRAM_PLATFORM_CREDENTIAL, value }, fetcher),
  )
}
