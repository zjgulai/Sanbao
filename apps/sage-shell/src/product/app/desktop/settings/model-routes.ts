/**
 * ADR-0339: the saved-model-routes controller — the settings Models pane's narrow port over
 * `/.sage/model-config` plus the credential write it pairs with. Saves never trigger a provider
 * request; the connectivity test is its own explicit action whose result binds to the attempt's
 * configuration and credential facts (it demotes to 仅历史 when they move).
 */
import { SAGE_CREDENTIALS_PATH, SAGE_MODEL_CONFIG_PATH, SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** A connectivity test may block on a 20s host clock; give the renderer headroom past it. */
export const SAGE_MODEL_TEST_TIMEOUT_MS = 30_000
/** The catalog read and the default switch touch the host settings stack; same 30s headroom. */
export const SAGE_MODEL_CONFIG_TIMEOUT_MS = 30_000
/** Window event fired when the default model or available provider routes change. */
export const MODEL_DEFAULT_CHANGED_EVENT = 'sage:model-default-changed'

function dispatchModelDefaultChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MODEL_DEFAULT_CHANGED_EVENT))
  }
}

/** ADR-0344: the base's one official DeepSeek route (llm-deepseek-api-key/src/index.ts:15). The
 *  host still validates the provider against the live directory before any write — a rename
 *  reads back as a named refusal, never a silent wrong write. */
export const DEEPSEEK_OFFICIAL_PROVIDER = 'deepseek-official'

export interface ModelRouteCredentialRead {
  readonly name: string
  readonly configured: boolean
}

export interface ModelRouteTestRead {
  readonly state: 'ok' | 'auth_failed' | 'failed' | 'unknown' | 'unreachable' | 'credential-missing' | 'unsupported' | 'builtin'
  readonly latencyMs?: number
  readonly host?: string
  readonly modelIds?: readonly string[]
  readonly testedAt: string
  readonly current: boolean
}

export interface ModelRouteRead {
  readonly route: string
  readonly displayName?: string
  readonly api: string | null
  readonly baseURL: string | null
  /** ADR-0343: a key-only route whose endpoint and models are the installed catalog's. */
  readonly catalog?: boolean
  readonly apiKeyEnv?: string
  readonly modelCount: number
  readonly modelIds: readonly string[]
  readonly credential: ModelRouteCredentialRead | null
  readonly test: ModelRouteTestRead | null
}

/** ADR-0343: one entry of the installed configurable-provider directory. `declared` false
 *  means the installed catalog ships this provider — a key-only profile is complete for it. */
export interface ModelProviderRead {
  readonly provider: string
  readonly displayName: string
  readonly declared: boolean
  readonly error?: string
}

export type ModelProvidersOutcome =
  | { readonly kind: 'read', readonly providers: readonly ModelProviderRead[] }
  | { readonly kind: 'unavailable', readonly code: string }

export type ModelRoutesListRead =
  | { readonly kind: 'read', readonly routes: readonly ModelRouteRead[], readonly namespaceRevision: number | null }
  | { readonly kind: 'unavailable', readonly code: string }

export type ModelRouteSaveOutcome =
  | { readonly kind: 'saved' }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unreachable' }

export type ModelRouteTestOutcome =
  | { readonly kind: 'tested', readonly test: ModelRouteTestRead }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unreachable' }

/** ADR-0340: the live catalog the composer selector renders (defensively mapped). */
import type { ModelCatalogModelRead, ModelCatalogRead } from '../../../../appservice/contracts.js'
export type { ModelCatalogModelRead, ModelCatalogRead }

export type ModelCatalogOutcome =
  | { readonly kind: 'read', readonly catalog: ModelCatalogRead }
  | { readonly kind: 'unavailable', readonly code: string }

export type ModelDefaultOutcome =
  | { readonly kind: 'set', readonly selection: { readonly provider: string, readonly model: string, readonly reasoningEffort?: string } }
  | { readonly kind: 'refused', readonly code: string }
  | { readonly kind: 'unreachable' }

export interface ModelRoutesController {
  list(): Promise<ModelRoutesListRead>
  saveRoute(request: { readonly route: string, readonly profile: ModelRouteDraftProfile | ModelRouteCatalogDraftProfile, readonly expectedRevision?: number }): Promise<ModelRouteSaveOutcome>
  removeRoute(request: { readonly route: string }): Promise<ModelRouteSaveOutcome>
  saveCredential(request: { readonly name: string, readonly value: string }): Promise<ModelRouteSaveOutcome>
  unsetCredential(request: { readonly name: string }): Promise<ModelRouteSaveOutcome>
  testConnection(route: string): Promise<ModelRouteTestOutcome>
  testDraftConnection?(request: {
    readonly provider?: string
    readonly route?: string
    readonly api?: ModelRouteDraftProfile['api']
    readonly baseURL?: string
    readonly apiKey?: string
  }): Promise<ModelRouteTestOutcome>
  catalog(): Promise<ModelCatalogOutcome>
  providers(): Promise<ModelProvidersOutcome>
  saveProviderModels(request: { readonly provider: string, readonly modelIds: readonly string[] }): Promise<ModelRouteSaveOutcome>
  setDefault(request: { readonly provider: string, readonly model: string, readonly reasoningEffort?: string }): Promise<ModelDefaultOutcome>
  /** A17 ①: install the per-preset routing rules (validated in main). */
  saveRouting(rules: readonly unknown[]): Promise<{ readonly kind: 'saved' } | { readonly kind: 'refused', readonly code: string } | { readonly kind: 'unreachable' }>
}

/** The draft half of one route the editor may declare — same shape the route grammar accepts. */
export interface ModelRouteDraftProfile {
  readonly displayName?: string
  readonly api: 'openai-completions' | 'openai-responses' | 'anthropic-messages'
  readonly baseURL: string
  readonly apiKeyEnv?: string
  readonly models: readonly { readonly id: string }[]
}

/** ADR-0343: the key-only draft for a catalog-shipped provider. */
export interface ModelRouteCatalogDraftProfile {
  readonly displayName?: string
  readonly apiKeyEnv: string
}

type ModelRoutesFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

function postJson(path: string, body: unknown, fetcher: ModelRoutesFetch, timeoutMs: number): Promise<unknown | undefined> {
  return fetcher(path, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).then(async (response) => {
    const receipt: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      return isRecord(receipt) && typeof receipt.code === 'string' ? receipt : undefined
    }
    return receipt
  }).catch(() => undefined)
}

function readTest(value: unknown): ModelRouteTestRead | null {
  if (!isRecord(value)) return null
  const state = value.state
  if (state !== 'ok' && state !== 'auth_failed' && state !== 'failed' && state !== 'unknown' && state !== 'unreachable' && state !== 'credential-missing' && state !== 'unsupported' && state !== 'builtin') return null
  if (typeof value.testedAt !== 'string') return null
  return {
    state,
    ...(typeof value.latencyMs === 'number' ? { latencyMs: value.latencyMs } : {}),
    ...(typeof value.host === 'string' ? { host: value.host } : {}),
    ...(Array.isArray(value.modelIds) ? { modelIds: value.modelIds.filter((id): id is string => typeof id === 'string') } : {}),
    testedAt: value.testedAt,
    current: value.current === true,
  }
}

export function classifyModelRoutesList(receipt: unknown): ModelRoutesListRead {
  if (!isRecord(receipt)) return { kind: 'unavailable', code: 'unreachable' }
  if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'unavailable', code: receipt.code }
  if (receipt.state !== 'read' || !Array.isArray(receipt.routes)) return { kind: 'unavailable', code: 'unrecognised' }
  const routes: ModelRouteRead[] = []
  for (const candidate of receipt.routes) {
    if (!isRecord(candidate) || typeof candidate.route !== 'string') continue
    const catalog = candidate.catalog === true
    const api = typeof candidate.api === 'string' ? candidate.api : null
    const baseURL = typeof candidate.baseURL === 'string' ? candidate.baseURL : null
    if (!catalog && (api === null || baseURL === null)) continue
    const credential = isRecord(candidate.credential) && typeof candidate.credential.name === 'string'
      ? { name: candidate.credential.name, configured: candidate.credential.configured === true }
      : null
    routes.push({
      route: candidate.route,
      ...(typeof candidate.displayName === 'string' ? { displayName: candidate.displayName } : {}),
      api,
      baseURL,
      ...(catalog ? { catalog: true as const } : {}),
      ...(typeof candidate.apiKeyEnv === 'string' ? { apiKeyEnv: candidate.apiKeyEnv } : {}),
      modelCount: typeof candidate.modelCount === 'number' ? candidate.modelCount : 0,
      modelIds: Array.isArray(candidate.modelIds) ? candidate.modelIds.filter((id): id is string => typeof id === 'string') : [],
      credential,
      test: readTest(candidate.test),
    })
  }
  return {
    kind: 'read',
    routes,
    namespaceRevision: typeof receipt.namespaceRevision === 'number' && Number.isSafeInteger(receipt.namespaceRevision) ? receipt.namespaceRevision : null,
  }
}

function classifyWrite(receipt: unknown): ModelRouteSaveOutcome {
  if (!isRecord(receipt)) return { kind: 'unreachable' }
  if (receipt.state === 'saved' || receipt.state === 'removed' || receipt.state === 'provider-models-saved') return { kind: 'saved' }
  if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'refused', code: receipt.code }
  return { kind: 'refused', code: 'unrecognised' }
}

function readCatalogReceipt(receipt: unknown): ModelCatalogOutcome {
  if (!isRecord(receipt)) return { kind: 'unavailable', code: 'unreachable' }
  if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'unavailable', code: receipt.code }
  if (receipt.state !== 'catalog' || !isRecord(receipt.catalog)) return { kind: 'unavailable', code: 'unrecognised' }
  const raw = receipt.catalog
  const groups = Array.isArray(raw.groups)
    ? raw.groups.flatMap((group) => {
      if (!isRecord(group) || typeof group.id !== 'string' || !Array.isArray(group.models)) return []
      const models = group.models.flatMap((model) => {
        if (!isRecord(model) || typeof model.id !== 'string') return []
        const efforts = Array.isArray(model.reasoningEfforts)
          ? model.reasoningEfforts.flatMap((effort) => isRecord(effort) && typeof effort.id === 'string'
            ? [{ id: effort.id, ...(typeof effort.name === 'string' ? { name: effort.name } : {}) }]
            : [])
          : undefined
        return [{
          id: model.id,
          ...(typeof model.name === 'string' ? { name: model.name } : {}),
          ...(efforts === undefined || efforts.length === 0 ? {} : { reasoningEfforts: efforts }),
        }]
      })
      return [{ id: group.id, name: typeof group.name === 'string' ? group.name : group.id, models }]
    })
    : []
  const failures = Array.isArray(raw.failures)
    ? raw.failures.flatMap((failure) => isRecord(failure) && typeof failure.id === 'string'
      ? [{ id: failure.id, name: typeof failure.name === 'string' ? failure.name : failure.id, message: typeof failure.message === 'string' ? failure.message : '不可用' }]
      : [])
    : []
  const selection = isRecord(raw.default) && typeof raw.default.provider === 'string' && typeof raw.default.model === 'string'
    ? {
        provider: raw.default.provider,
        model: raw.default.model,
        ...(typeof raw.default.reasoningEffort === 'string' ? { reasoningEffort: raw.default.reasoningEffort } : {}),
      }
    : null
  return { kind: 'read', catalog: { default: selection, groups, failures } }
}

export function createModelRoutesController(fetcher: ModelRoutesFetch = fetch): ModelRoutesController {
  return {
    async list(): Promise<ModelRoutesListRead> {
      return classifyModelRoutesList(await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'list' }, fetcher, SAGE_REQUEST_TIMEOUT_MS))
    },
    async saveRoute(request): Promise<ModelRouteSaveOutcome> {
      const outcome = classifyWrite(await postJson(SAGE_MODEL_CONFIG_PATH, {
        action: 'save-route',
        route: request.route,
        profile: request.profile,
        ...(request.expectedRevision === undefined ? {} : { expectedRevision: request.expectedRevision }),
      }, fetcher, SAGE_REQUEST_TIMEOUT_MS))
      if (outcome.kind === 'saved') dispatchModelDefaultChanged()
      return outcome
    },
    async removeRoute(request): Promise<ModelRouteSaveOutcome> {
      const outcome = classifyWrite(await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'remove-route', route: request.route }, fetcher, SAGE_REQUEST_TIMEOUT_MS))
      if (outcome.kind === 'saved') dispatchModelDefaultChanged()
      return outcome
    },
    async saveCredential(request): Promise<ModelRouteSaveOutcome> {
      return classifyWrite(await postJson(SAGE_CREDENTIALS_PATH, { action: 'set', name: request.name, value: request.value }, fetcher, SAGE_REQUEST_TIMEOUT_MS))
    },
    async unsetCredential(request): Promise<ModelRouteSaveOutcome> {
      return classifyWrite(await postJson(SAGE_CREDENTIALS_PATH, { action: 'unset', name: request.name }, fetcher, SAGE_REQUEST_TIMEOUT_MS))
    },
    async catalog(): Promise<ModelCatalogOutcome> {
      return readCatalogReceipt(await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'catalog' }, fetcher, SAGE_MODEL_CONFIG_TIMEOUT_MS))
    },
    async saveProviderModels(request): Promise<ModelRouteSaveOutcome> {
      const outcome = classifyWrite(await postJson(SAGE_MODEL_CONFIG_PATH, {
        action: 'save-provider-models',
        provider: request.provider,
        modelIds: request.modelIds,
      }, fetcher, SAGE_MODEL_CONFIG_TIMEOUT_MS))
      if (outcome.kind === 'saved') dispatchModelDefaultChanged()
      return outcome
    },
    async providers(): Promise<ModelProvidersOutcome> {
      const receipt = await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'providers' }, fetcher, SAGE_MODEL_CONFIG_TIMEOUT_MS)
      if (!isRecord(receipt)) return { kind: 'unavailable', code: 'unreachable' }
      if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'unavailable', code: receipt.code }
      if (receipt.state !== 'providers' || !Array.isArray(receipt.providers)) return { kind: 'unavailable', code: 'unrecognised' }
      const providers = receipt.providers.flatMap((candidate) => {
        if (!isRecord(candidate) || typeof candidate.provider !== 'string' || candidate.provider === '') return []
        return [{
          provider: candidate.provider,
          displayName: typeof candidate.displayName === 'string' && candidate.displayName !== '' ? candidate.displayName : candidate.provider,
          declared: candidate.declared === true,
          ...(typeof candidate.error === 'string' ? { error: candidate.error } : {}),
        }]
      })
      return { kind: 'read', providers }
    },
    async setDefault(request): Promise<ModelDefaultOutcome> {
      const receipt = await postJson(SAGE_MODEL_CONFIG_PATH, {
        action: 'set-default',
        provider: request.provider,
        model: request.model,
        ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }),
      }, fetcher, SAGE_MODEL_CONFIG_TIMEOUT_MS)
      if (!isRecord(receipt)) return { kind: 'unreachable' }
      if (receipt.state === 'default-set' && isRecord(receipt.selection)
        && typeof receipt.selection.provider === 'string' && typeof receipt.selection.model === 'string') {
        dispatchModelDefaultChanged()
        return {
          kind: 'set',
          selection: {
            provider: receipt.selection.provider,
            model: receipt.selection.model,
            ...(typeof receipt.selection.reasoningEffort === 'string' ? { reasoningEffort: receipt.selection.reasoningEffort } : {}),
          },
        }
      }
      if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'refused', code: receipt.code }
      return { kind: 'refused', code: 'unrecognised' }
    },
    async saveRouting(rules): Promise<{ readonly kind: 'saved' } | { readonly kind: 'refused', readonly code: string } | { readonly kind: 'unreachable' }> {
      const receipt = await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'routing-save', rules }, fetcher, SAGE_MODEL_CONFIG_TIMEOUT_MS)
      if (!isRecord(receipt)) return { kind: 'unreachable' }
      if (receipt.state === 'routing-saved') return { kind: 'saved' }
      return { kind: 'refused', code: typeof receipt.code === 'string' && receipt.code !== '' ? receipt.code : 'model-config-refused' }
    },
    async testConnection(route): Promise<ModelRouteTestOutcome> {
      const receipt = await postJson(SAGE_MODEL_CONFIG_PATH, { action: 'test-connection', route }, fetcher, SAGE_MODEL_TEST_TIMEOUT_MS)
      if (!isRecord(receipt)) return { kind: 'unreachable' }
      if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'refused', code: receipt.code }
      if (receipt.state !== 'tested') return { kind: 'refused', code: 'unrecognised' }
      const test = readTest(receipt.test)
      return test === null ? { kind: 'refused', code: 'unrecognised' } : { kind: 'tested', test }
    },
    async testDraftConnection(request): Promise<ModelRouteTestOutcome> {
      const receipt = await postJson(SAGE_MODEL_CONFIG_PATH, {
        action: 'test-draft',
        ...(request.provider === undefined ? {} : { provider: request.provider }),
        ...(request.route === undefined ? {} : { route: request.route }),
        ...(request.api === undefined ? {} : { api: request.api }),
        ...(request.baseURL === undefined ? {} : { baseURL: request.baseURL }),
        ...(request.apiKey === undefined ? {} : { apiKey: request.apiKey }),
      }, fetcher, SAGE_MODEL_TEST_TIMEOUT_MS)
      if (!isRecord(receipt)) return { kind: 'unreachable' }
      if (receipt.state === 'refused' && typeof receipt.code === 'string') return { kind: 'refused', code: receipt.code }
      if (receipt.state !== 'tested') return { kind: 'refused', code: 'unrecognised' }
      const test = readTest(receipt.test)
      return test === null ? { kind: 'refused', code: 'unrecognised' } : { kind: 'tested', test }
    },
  }
}

/** Derive the route name and its credential ref from the one field the observed form offers:
 *  the endpoint host. Deterministic, collision-free per endpoint, and readable in the list. */
/** ADR-0343: the credential ref a key-only catalog route declares — the route id in upper
 *  snake case, the same convention the endpoint-derived routes use. */
export function catalogApiKeyEnv(provider: string): string {
  return `${provider.toUpperCase().replaceAll('-', '_')}_API_KEY`
}

export function deriveRouteFromEndpoint(api: ModelRouteDraftProfile['api'], baseURL: string): { readonly route: string, readonly apiKeyEnv: string } | undefined {
  let host: string
  try {
    host = new URL(baseURL).host
  } catch {
    return undefined
  }
  const slug = host.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  if (slug === '') return undefined
  const route = `${api === 'anthropic-messages' ? 'anthropic' : 'openai'}-${slug}`.slice(0, 64).replace(/-+$/u, '')
  return { route, apiKeyEnv: `${route.toUpperCase().replaceAll('-', '_')}_API_KEY` }
}
