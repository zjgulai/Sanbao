/**
 * ADR-0339: the model-config port over the host bridge. Mirrors the credential port's shape:
 * identity gate first (zero bridge calls when signed out), answer unwrapping, and refusal codes
 * passed through verbatim. The port also owns the connectivity-test result binding — one
 * in-flight test per route (ticket 018: 不并行重复测试), and the `current` comparison between a
 * record's binding facts and the facts read now (a success only ever says "corresponds to the
 * configuration and credential it ran against"; stale records read 仅历史).
 */
import type { ModelCatalogRead, ModelConfigOutcome, ModelConfigRouteRead, ModelProviderView, ModelTestView } from '../../appservice/contracts.js'
import { admitDeviceInstanceConfig } from '../../appservice/device-instance-config-admission.js'
import { asBridgeAnswer, type BridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import { probeModelProviderHttpAuth, resolveProviderProbeTarget } from './model-http-probe.js'

async function callBridgeAnswer(callBridge: BridgeCaller, endpoint: string, payload: readonly unknown[]): Promise<BridgeAnswer> {
  try {
    return asBridgeAnswer(await callBridge(endpoint, payload))
  } catch (error) {
    const code = error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : 'bridge-unreachable'
    return { ok: false, code }
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

interface TestRecord {
  readonly state: ModelTestView['state']
  readonly latencyMs?: number
  readonly host?: string
  readonly modelIds?: readonly string[]
  readonly revision?: number
  readonly credentialConfigured: boolean
  readonly testedAt: string
}

export interface ModelConfigRequest {
  readonly action: 'list' | 'save-route' | 'remove-route' | 'test-connection' | 'catalog' | 'set-default' | 'providers' | 'save-provider-models' | 'routing-save'
  /** A17 ①: the rule set a `routing-save` request installs. */
  readonly rules?: readonly unknown[]
  readonly route?: string
  readonly profile?: unknown
  readonly expectedRevision?: number
  readonly provider?: string
  readonly model?: string
  readonly reasoningEffort?: string
  readonly modelIds?: readonly string[]
}

/** One saved route read from the llm-pi-ai namespace's layers (user wins over base). A profile
 *  without an endpoint is the key-only catalog shape (ADR-0343): its api and models are the
 *  installed catalog's defaults, so `api`/`baseURL` stay null and `catalog` is true. */
interface SavedRoute {
  readonly route: string
  readonly displayName?: string
  readonly api: string | null
  readonly baseURL: string | null
  readonly catalog: boolean
  readonly apiKeyEnv?: string
  readonly modelCount: number
  readonly modelIds: readonly string[]
}

function savedRoutes(described: unknown): { readonly routes: readonly SavedRoute[], readonly revision: number | undefined } | undefined {
  if (!isPlainRecord(described) || !Array.isArray(described.namespaces)) return undefined
  const namespace = described.namespaces.find((candidate): candidate is Record<string, unknown> =>
    isPlainRecord(candidate) && candidate.ns === 'llm-pi-ai')
  if (namespace === undefined) return { routes: [], revision: undefined }
  const revision = typeof namespace.revision === 'number' && Number.isSafeInteger(namespace.revision) ? namespace.revision : undefined
  // Effective config (redacted) is the truth: the user layer reads the receipt-sealed
  // in-generation patch file and stays empty in Sage's layout (ADR-0339).
  const section = isPlainRecord(namespace.value) ? namespace.value : isPlainRecord(namespace.user) ? namespace.user : {}
  const providers = isPlainRecord(section.providers) ? section.providers : {}
  const routes: SavedRoute[] = []
  for (const [route, raw] of Object.entries(providers)) {
    if (!isPlainRecord(raw)) continue
    const baseURL = typeof raw.baseURL === 'string' && raw.baseURL.length > 0 ? raw.baseURL : null
    routes.push({
      route,
      ...(typeof raw.displayName === 'string' ? { displayName: raw.displayName } : {}),
      api: typeof raw.api === 'string' && raw.api.length > 0 ? raw.api : null,
      baseURL,
      catalog: baseURL === null,
      ...(typeof raw.apiKeyEnv === 'string' ? { apiKeyEnv: raw.apiKeyEnv } : {}),
      modelCount: Array.isArray(raw.models) ? raw.models.length : 0,
      modelIds: Array.isArray(raw.models)
        ? raw.models.flatMap((model) => isPlainRecord(model) && typeof model.id === 'string' ? [model.id] : [])
        : [],
    })
  }
  routes.sort((left, right) => left.route.localeCompare(right.route))
  return { routes, revision }
}

/** ADR-0343: the directory receipt — which providers the installed catalog ships. */
function readProviders(value: unknown): readonly ModelProviderView[] | undefined {
  if (!isPlainRecord(value) || !Array.isArray(value.providers)) return undefined
  const providers: ModelProviderView[] = []
  for (const candidate of value.providers) {
    if (!isPlainRecord(candidate) || typeof candidate.provider !== 'string' || candidate.provider === '') continue
    providers.push({
      provider: candidate.provider,
      displayName: typeof candidate.displayName === 'string' && candidate.displayName.length > 0 ? candidate.displayName : candidate.provider,
      declared: candidate.declared === true,
      ...(typeof candidate.error === 'string' ? { error: candidate.error.slice(0, 300) } : {}),
    })
  }
  return providers
}

function readSelection(value: unknown): { readonly provider: string, readonly model: string, readonly reasoningEffort?: string } | undefined {
  if (!isPlainRecord(value) || typeof value.provider !== 'string' || typeof value.model !== 'string') return undefined
  return {
    provider: value.provider,
    model: value.model,
    ...(typeof value.reasoningEffort === 'string' ? { reasoningEffort: value.reasoningEffort } : {}),
  }
}

/** Defensive mapping of the base catalog: unknown shapes are dropped, never guessed. */
function readCatalog(value: unknown): ModelCatalogRead | undefined {
  if (!isPlainRecord(value) || !Array.isArray(value.groups)) return undefined
  const groups = value.groups.flatMap((candidate) => {
    if (!isPlainRecord(candidate) || typeof candidate.id !== 'string' || !Array.isArray(candidate.models)) return []
    const models = candidate.models.flatMap((model) => {
      if (!isPlainRecord(model) || typeof model.id !== 'string') return []
      const reasoning = isPlainRecord(model.reasoning) && Array.isArray(model.reasoning.efforts)
        ? model.reasoning.efforts.flatMap((effort) => isPlainRecord(effort) && typeof effort.id === 'string'
          ? [{ id: effort.id, ...(typeof effort.name === 'string' ? { name: effort.name } : {}) }]
          : [])
        : undefined
      return [{
        id: model.id,
        ...(typeof model.name === 'string' ? { name: model.name } : {}),
        ...(reasoning === undefined || reasoning.length === 0 ? {} : { reasoningEfforts: reasoning }),
      }]
    })
    return [{
      id: candidate.id,
      name: typeof candidate.name === 'string' ? candidate.name : candidate.id,
      models,
    }]
  })
  const failures = Array.isArray(value.failures)
    ? value.failures.flatMap((failure) => isPlainRecord(failure) && typeof failure.id === 'string'
      ? [{
          id: failure.id,
          name: typeof failure.name === 'string' ? failure.name : failure.id,
          message: typeof failure.message === 'string' ? failure.message.slice(0, 300) : '不可用',
        }]
      : [])
    : []
  return { default: readSelection(value.default) ?? null, groups, failures }
}

function readTestVerdict(result: unknown): Omit<TestRecord, 'testedAt'> | undefined {
  if (!isPlainRecord(result)) return undefined
  const state = result.state
  if (state !== 'ok' && state !== 'auth_failed' && state !== 'failed' && state !== 'unknown' && state !== 'unreachable' && state !== 'credential-missing' && state !== 'unsupported' && state !== 'builtin') return undefined
  return {
    state,
    ...(typeof result.latencyMs === 'number' ? { latencyMs: result.latencyMs } : {}),
    ...(typeof result.host === 'string' ? { host: result.host } : {}),
    ...(Array.isArray(result.modelIds) ? { modelIds: result.modelIds.filter((id): id is string => typeof id === 'string') } : {}),
    ...(typeof result.revision === 'number' && Number.isSafeInteger(result.revision) ? { revision: result.revision } : {}),
    credentialConfigured: result.credentialConfigured === true,
  }
}

export function createModelConfig(
  callBridge: BridgeCaller,
  identitySession: () => unknown | null,
  now: () => string = () => new Date().toISOString(),
  /** A17 ①: the routing policy's own read/write, injected so this port never touches the fs. */
  routing?: {
    readonly save?: (rules: readonly unknown[]) => { readonly ok: true } | { readonly ok: false, readonly code: string }
    readonly sealedStore?: {
      readonly getSecret: (name: string) => string | null
      readonly hasSecret: (name: string) => boolean
    }
    readonly baseUrlOverrides?: Readonly<Record<string, string>>
    readonly probeTimeoutMs?: number
    readonly fetchImpl?: typeof fetch
    readonly allowLoopbackProbe?: boolean
  },
) {
  // One in-flight test per route; latest result per route only (a rerun supersedes its record).
  const inFlight = new Set<string>()
  const results = new Map<string, TestRecord>()

  return async (request: ModelConfigRequest): Promise<ModelConfigOutcome> => {
    const admission = admitDeviceInstanceConfig({ operation: 'model-config', identitySession })
    if (admission.state === 'refused') {
      return { state: 'refused', code: admission.code, retryable: admission.retryable }
    }

    if (request.action === 'list') {
      const described = await callBridgeAnswer(callBridge, 'settings/describe', [])
      if (!described.ok) return { state: 'refused', code: described.code, retryable: true }
      const listed = savedRoutes(described.result)
      if (listed === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised', retryable: true }
      const routes: ModelConfigRouteRead[] = []
      for (const route of listed.routes) {
        // Credential presence is a fact about the ACTIVE provider, not the settings document —
        // asked per declared ref through the same describe half the credential card uses.
        let credential: ModelConfigRouteRead['credential'] = null
        if (route.apiKeyEnv !== undefined) {
          const presence = await callBridgeAnswer(callBridge, 'credentials/describe', [{ name: route.apiKeyEnv }])
          const configured = presence.ok && isPlainRecord(presence.result) && presence.result.configured === true
          credential = { name: route.apiKeyEnv, configured }
        }
        // A catalog row carries no models in its profile (ADR-0343): its models are read from
        // the live route materialization — the set that follows the installed catalog.
        let modelRow: SavedRoute = route
        if (route.catalog) {
          const models = await callBridgeAnswer(callBridge, 'modelConfig/models', [{ route: route.route }])
          if (models.ok && isPlainRecord(models.result) && Array.isArray(models.result.modelIds)) {
            const modelIds = models.result.modelIds.filter((id): id is string => typeof id === 'string')
            modelRow = { ...route, modelIds, modelCount: modelIds.length }
          }
        }
        const record = results.get(route.route)
        const test: ModelTestView | null = record === undefined ? null : {
          state: record.state,
          ...(record.latencyMs === undefined ? {} : { latencyMs: record.latencyMs }),
          ...(record.host === undefined ? {} : { host: record.host }),
          ...(record.modelIds === undefined ? {} : { modelIds: record.modelIds }),
          testedAt: record.testedAt,
          current: record.revision !== undefined && record.revision === listed.revision
            && record.credentialConfigured === (credential?.configured ?? false),
        }
        routes.push({ ...modelRow, credential, test })
      }
      return { state: 'read', routes, namespaceRevision: listed.revision ?? null }
    }

    if (request.action === 'save-route') {
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/save', [{
        route: request.route,
        profile: request.profile,
        ...(request.expectedRevision === undefined ? {} : { expectedRevision: request.expectedRevision }),
      }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: answer.code === 'bridge-settings-conflict' }
      return { state: 'saved', route: request.route ?? '' }
    }

    if (request.action === 'remove-route') {
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/remove', [{
        route: request.route,
        ...(request.expectedRevision === undefined ? {} : { expectedRevision: request.expectedRevision }),
      }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: answer.code === 'bridge-settings-conflict' }
      const removed = request.route ?? ''
      results.delete(removed)
      return { state: 'removed', route: removed }
    }

    if (request.action === 'routing-save') {
      if (routing?.save === undefined) return { state: 'refused', code: 'model-config-unavailable', retryable: false }
      const rules = request.rules ?? []
      const saved = routing.save(rules)
      if (!saved.ok) return { state: 'refused', code: saved.code, retryable: false }
      return { state: 'routing-saved', rules }
    }
    if (request.action === 'catalog') {
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/catalog', [])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      const catalog = readCatalog(answer.result)
      if (catalog === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised', retryable: true }
      return { state: 'catalog', catalog }
    }

    if (request.action === 'providers') {
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/providers', [])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      const providers = readProviders(answer.result)
      if (providers === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised', retryable: true }
      return { state: 'providers', providers }
    }

    if (request.action === 'save-provider-models') {
      const provider = request.provider ?? ''
      const modelIds = request.modelIds ?? []
      if (provider === '' || modelIds.length === 0) return { state: 'refused', code: 'model-config-selection-invalid', retryable: false }
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/provider-models', [{ provider, modelIds }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: answer.code === 'bridge-settings-conflict' }
      return { state: 'provider-models-saved', provider, modelIds }
    }

    if (request.action === 'set-default') {
      const provider = request.provider ?? ''
      const model = request.model ?? ''
      if (provider === '' || model === '') return { state: 'refused', code: 'model-config-selection-invalid', retryable: false }
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/default', [{
        provider,
        model,
        ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }),
      }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: answer.code === 'bridge-model-default-failed' }
      const selection = readSelection(isPlainRecord(answer.result) ? answer.result.current : undefined) ?? { provider, model }
      return { state: 'default-set', selection }
    }

    const route = request.route ?? ''
    if (route === '') return { state: 'refused', code: 'model-config-route-invalid', retryable: false }
    if (inFlight.has(route)) return { state: 'refused', code: 'model-test-in-flight', retryable: true }
    inFlight.add(route)
    try {
      if (routing?.sealedStore !== undefined) {
        const described = await callBridgeAnswer(callBridge, 'settings/describe', []).catch(() => ({ ok: false as const, code: 'bridge-unreachable' }))
        const listed = described.ok ? savedRoutes(described.result) : undefined
        const matched = listed?.routes.find((entry) => entry.route === route)
        const target = resolveProviderProbeTarget(route, matched, routing.baseUrlOverrides)
        if (target === null) {
          return { state: 'refused', code: 'bridge-model-route-unknown', retryable: false }
        }
        const secret = routing.sealedStore.getSecret(target.apiKeyEnv)
        if (secret === null || secret === '') {
          const record: TestRecord = {
            state: 'credential-missing',
            ...(listed?.revision === undefined ? {} : { revision: listed.revision }),
            credentialConfigured: false,
            testedAt: now(),
          }
          results.set(route, record)
          return {
            state: 'tested',
            route,
            test: { state: 'credential-missing', testedAt: record.testedAt, current: true },
          }
        }
        const verdict = await probeModelProviderHttpAuth({
          baseURL: target.baseURL,
          api: target.api,
          apiKey: secret,
          ...(routing.probeTimeoutMs === undefined ? {} : { timeoutMs: routing.probeTimeoutMs }),
          ...(routing.fetchImpl === undefined ? {} : { fetchImpl: routing.fetchImpl }),
          ...(routing.allowLoopbackProbe === undefined ? {} : { allowLoopback: routing.allowLoopbackProbe }),
        })
        const record: TestRecord = {
          state: verdict.state,
          latencyMs: verdict.latencyMs,
          ...(verdict.host === undefined ? {} : { host: verdict.host }),
          ...(verdict.modelIds === undefined ? {} : { modelIds: verdict.modelIds }),
          ...(listed?.revision === undefined ? {} : { revision: listed.revision }),
          credentialConfigured: true,
          testedAt: now(),
        }
        results.set(route, record)
        return {
          state: 'tested',
          route,
          test: {
            state: record.state,
            ...(record.latencyMs === undefined ? {} : { latencyMs: record.latencyMs }),
            ...(record.host === undefined ? {} : { host: record.host }),
            ...(record.modelIds === undefined ? {} : { modelIds: record.modelIds }),
            testedAt: record.testedAt,
            current: true,
          },
        }
      }
      const answer = await callBridgeAnswer(callBridge, 'modelConfig/test', [{ route }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      const verdict = readTestVerdict(answer.result)
      if (verdict === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised', retryable: true }
      const record: TestRecord = { ...verdict, testedAt: now() }
      results.set(route, record)
      return {
        state: 'tested',
        route,
        // This attempt just ran against the configuration read microseconds ago — it IS current.
        test: {
          state: record.state,
          ...(record.latencyMs === undefined ? {} : { latencyMs: record.latencyMs }),
          ...(record.host === undefined ? {} : { host: record.host }),
          ...(record.modelIds === undefined ? {} : { modelIds: record.modelIds }),
          testedAt: record.testedAt,
          current: true,
        },
      }
    } finally {
      inFlight.delete(route)
    }
  }
}
