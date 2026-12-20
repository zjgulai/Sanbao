/**
 * Wave F1 (ADR-0698): Lightweight 8-second HTTP auth probe for `03b` CredentialGuideCard
 * and `70` Model Settings.
 *
 * Security invariants:
 * - API keys are sent only in request headers to the resolved provider endpoint.
 * - API keys never appear in return payloads, errors, or logs.
 * - HTTP 401/403 strictly reports `auth_failed`; timeout/abort reports `unknown`;
 *   network refusal/unreachable reports `unreachable`. Zero false-green `verified`.
 */
import { isRecord } from '../../base/record.js'

export const DEFAULT_MODEL_HTTP_PROBE_TIMEOUT_MS = 8_000

export interface ProviderProbeTarget {
  readonly baseURL: string
  readonly api: string
  readonly apiKeyEnv: string
}

export interface ModelHttpProbeVerdict {
  readonly state: 'ok' | 'auth_failed' | 'failed' | 'unknown' | 'unreachable'
  readonly latencyMs: number
  readonly host?: string
  readonly modelIds?: readonly string[]
}

const CATALOG_PROVIDER_DEFAULTS: Readonly<Record<string, ProviderProbeTarget>> = Object.freeze({
  'deepseek-official': { baseURL: 'https://api.deepseek.com/v1', api: 'openai-completions', apiKeyEnv: 'DEEPSEEK_API_KEY' },
  deepseek: { baseURL: 'https://api.deepseek.com/v1', api: 'openai-completions', apiKeyEnv: 'DEEPSEEK_API_KEY' },
  openai: { baseURL: 'https://api.openai.com/v1', api: 'openai-completions', apiKeyEnv: 'OPENAI_API_KEY' },
  anthropic: { baseURL: 'https://api.anthropic.com/v1', api: 'anthropic-messages', apiKeyEnv: 'ANTHROPIC_API_KEY' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', api: 'openai-completions', apiKeyEnv: 'OPENROUTER_API_KEY' },
})

export function resolveProviderProbeTarget(
  route: string,
  savedRoute?: { readonly baseURL?: string | null; readonly api?: string | null; readonly apiKeyEnv?: string | undefined },
  baseUrlOverrides?: Readonly<Record<string, string>>,
): ProviderProbeTarget | null {
  const override = baseUrlOverrides?.[route]
  const fallback = CATALOG_PROVIDER_DEFAULTS[route]
  const baseURL = (typeof override === 'string' && override.trim() !== '')
    ? override.trim()
    : (typeof savedRoute?.baseURL === 'string' && savedRoute.baseURL.trim() !== '')
      ? savedRoute.baseURL.trim()
      : fallback?.baseURL
  if (baseURL === undefined || baseURL === '') return null
  const api = (typeof savedRoute?.api === 'string' && savedRoute.api.trim() !== '')
    ? savedRoute.api.trim()
    : (fallback?.api ?? 'openai-completions')
  const apiKeyEnv = (typeof savedRoute?.apiKeyEnv === 'string' && savedRoute.apiKeyEnv.trim() !== '')
    ? savedRoute.apiKeyEnv.trim()
    : (fallback?.apiKeyEnv ?? 'DEEPSEEK_API_KEY')
  return { baseURL, api, apiKeyEnv }
}

export async function probeModelProviderHttpAuth(input: {
  readonly baseURL: string
  readonly api: string
  readonly apiKey: string
  readonly timeoutMs?: number
  readonly fetchImpl?: typeof fetch
}): Promise<ModelHttpProbeVerdict> {
  const cleanBase = input.baseURL.replace(/\/+$/u, '')
  const probeUrl = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`
  let host: string | undefined
  try {
    host = new URL(probeUrl).host
  } catch {
    return { state: 'failed', latencyMs: 0 }
  }
  const headers: Record<string, string> = input.api === 'anthropic-messages'
    ? {
        'x-api-key': input.apiKey,
        'anthropic-version': '2023-06-01',
        accept: 'application/json',
      }
    : {
        authorization: `Bearer ${input.apiKey}`,
        accept: 'application/json',
      }
  const doFetch = input.fetchImpl ?? fetch
  const startedAt = Date.now()
  try {
    const response = await doFetch(probeUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_MODEL_HTTP_PROBE_TIMEOUT_MS),
    })
    const latencyMs = Date.now() - startedAt
    if (response.status === 401 || response.status === 403) {
      return { state: 'auth_failed', latencyMs, ...(host === undefined ? {} : { host }) }
    }
    if (!response.ok) {
      return { state: 'failed', latencyMs, ...(host === undefined ? {} : { host }) }
    }
    const modelIds: string[] = []
    try {
      const raw = (await response.text()).slice(0, 128 * 1024)
      const parsed: unknown = JSON.parse(raw)
      if (isRecord(parsed) && Array.isArray(parsed.data)) {
        for (const row of parsed.data) {
          if (modelIds.length >= 64) break
          if (isRecord(row) && typeof row.id === 'string' && row.id.trim() !== '') {
            modelIds.push(row.id.trim())
          }
        }
      }
    } catch {
      // HTTP 200 without JSON model array still proves the credential passed auth.
    }
    return {
      state: 'ok',
      latencyMs,
      ...(host === undefined ? {} : { host }),
      ...(modelIds.length > 0 ? { modelIds } : {}),
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const name = error !== null && typeof error === 'object' ? (error as { readonly name?: unknown }).name : undefined
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { state: 'unknown', latencyMs, ...(host === undefined ? {} : { host }) }
    }
    return { state: 'unreachable', latencyMs, ...(host === undefined ? {} : { host }) }
  }
}
