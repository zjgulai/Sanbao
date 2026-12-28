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
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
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

const TEST_SUMMARY_SCHEMA = 'sage.model-test-summary.v1'
const ROUTE_LIST_CONCURRENCY = 4
const TEST_STATES = new Set<TestRecord['state']>([
  'ok', 'auth_failed', 'failed', 'unknown', 'unreachable', 'credential-missing', 'unsupported', 'builtin',
])

function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s+/gu, ' ').trim()
  return trimmed === '' ? undefined : trimmed.slice(0, max)
}

/** Summary fields are metadata only: the host is stripped to an authority, model ids are bounded
 *  and no credential value or request header can enter the persisted envelope. */
function sanitizeTestRecord(record: TestRecord): TestRecord {
  const host = record.host === undefined
    ? undefined
    : boundedText(record.host.replace(/^.*@/u, '').replace(/[/?#].*$/u, ''), 255)
  const modelIds = record.modelIds === undefined
    ? undefined
    : record.modelIds.filter((id): id is string => typeof id === 'string' && id.trim() !== '').slice(0, 64)
  const latencyMs = typeof record.latencyMs === 'number' && Number.isFinite(record.latencyMs) && record.latencyMs >= 0
    ? record.latencyMs
    : undefined
  const revision = typeof record.revision === 'number' && Number.isSafeInteger(record.revision) ? record.revision : undefined
  return {
    state: record.state,
    ...(latencyMs === undefined ? {} : { latencyMs }),
    ...(host === undefined ? {} : { host }),
    ...(modelIds === undefined ? {} : { modelIds }),
    ...(revision === undefined ? {} : { revision }),
    credentialConfigured: record.credentialConfigured === true,
    testedAt: boundedText(record.testedAt, 64) ?? new Date(0).toISOString(),
  }
}

interface PersistedTestRecord extends TestRecord {
  readonly route: string
}

function parsePersistedTestRecord(value: unknown): PersistedTestRecord | null {
  if (!isPlainRecord(value)) return null
  const route = boundedText(value.route, 128)
  const state = value.state
  const testedAt = boundedText(value.testedAt, 64)
  if (route === undefined || typeof state !== 'string' || !TEST_STATES.has(state as TestRecord['state'])) return null
  if (testedAt === undefined || typeof value.credentialConfigured !== 'boolean') return null
  if (value.latencyMs !== undefined && (typeof value.latencyMs !== 'number' || !Number.isFinite(value.latencyMs) || value.latencyMs < 0)) return null
  if (value.host !== undefined && (typeof value.host !== 'string' || value.host.length > 255)) return null
  if (value.modelIds !== undefined && (!Array.isArray(value.modelIds) || value.modelIds.some((id) => typeof id !== 'string' || id.length > 256))) return null
  if (value.revision !== undefined && (typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision))) return null
  const record = sanitizeTestRecord({
    state: state as TestRecord['state'],
    ...(typeof value.latencyMs === 'number' ? { latencyMs: value.latencyMs } : {}),
    ...(typeof value.host === 'string' ? { host: value.host } : {}),
    ...(Array.isArray(value.modelIds) ? { modelIds: value.modelIds as readonly string[] } : {}),
    ...(typeof value.revision === 'number' ? { revision: value.revision } : {}),
    credentialConfigured: value.credentialConfigured,
    testedAt,
  })
  return { ...record, route }
}

function readPersistedTestSummary(filePath: string | undefined): Map<string, TestRecord> {
  const records = new Map<string, TestRecord>()
  if (filePath === undefined) return records
  const entries = readEnvelope(filePath, TEST_SUMMARY_SCHEMA, parsePersistedTestRecord)
  if (entries === 'absent' || entries === 'invalid') return records
  for (const entry of entries) {
    const { route, ...record } = entry
    records.set(route, record)
  }
  return records
}

function persistTestSummary(filePath: string | undefined, records: ReadonlyMap<string, TestRecord>): void {
  if (filePath === undefined) return
  const entries: PersistedTestRecord[] = [...records.entries()].map(([route, record]) => ({ route, ...record }))
  try {
    writeEnvelope(filePath, TEST_SUMMARY_SCHEMA, entries)
  } catch {
    // Persistence is best-effort; the in-memory record still answers this session honestly.
  }
}

async function mapBounded<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length)
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      out[index] = await run(items[index]!)
    }
  }
  const width = Math.min(Math.max(1, limit), items.length)
  await Promise.all(Array.from({ length: width }, () => worker()))
  return out
}

export interface ModelConfigRequest {
  readonly action: 'list' | 'save-route' | 'remove-route' | 'test-connection' | 'test-draft' | 'catalog' | 'set-default' | 'providers' | 'save-provider-models' | 'routing-save'
  /** A17 ①: the rule set a `routing-save` request installs. */
  readonly rules?: readonly unknown[]
  readonly route?: string
  readonly profile?: unknown
  readonly expectedRevision?: number
  readonly provider?: string
  readonly model?: string
  readonly reasoningEffort?: string
  readonly modelIds?: readonly string[]
  readonly api?: 'openai-completions' | 'openai-responses' | 'anthropic-messages'
  readonly baseURL?: string
  readonly apiKey?: string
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
    /** Canonical 0600 file for the sanitized test-connection summary; absent keeps memory-only. */
    readonly testSummaryPath?: string
  },
) {
  // One in-flight test per route; latest result per route only (a rerun supersedes its record).
  const inFlight = new Set<string>()
  const results = new Map<string, TestRecord>()
  let summaryLoaded = false
  const ensureSummaryLoaded = (): void => {
    if (summaryLoaded) return
    summaryLoaded = true
    for (const [route, record] of readPersistedTestSummary(routing?.testSummaryPath)) {
      results.set(route, record)
    }
  }
  const rememberTestRecord = (route: string, record: TestRecord): void => {
    results.set(route, sanitizeTestRecord(record))
    persistTestSummary(routing?.testSummaryPath, results)
  }

  return async (request: ModelConfigRequest): Promise<ModelConfigOutcome> => {
    const admission = admitDeviceInstanceConfig({ operation: 'model-config', identitySession })
    if (admission.state === 'refused') {
      return { state: 'refused', code: admission.code, retryable: admission.retryable }
    }

    if (request.action === 'list') {
      ensureSummaryLoaded()
      const described = await callBridgeAnswer(callBridge, 'settings/describe', [])
      if (!described.ok) return { state: 'refused', code: described.code, retryable: true }
      const listed = savedRoutes(described.result)
      if (listed === undefined) return { state: 'refused', code: 'bridge-answer-unrecognised', retryable: true }
      const routes: ModelConfigRouteRead[] = await mapBounded(listed.routes, ROUTE_LIST_CONCURRENCY, async (route) => {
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
        return { ...modelRow, credential, test }
      })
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
      ensureSummaryLoaded()
      results.delete(removed)
      persistTestSummary(routing?.testSummaryPath, results)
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

    if (request.action === 'test-draft') {
      const routeKey = (request.route ?? request.provider ?? 'draft-route').trim()
      const resolved = resolveProviderProbeTarget(
        routeKey,
        {
          ...(request.baseURL === undefined ? {} : { baseURL: request.baseURL }),
          ...(request.api === undefined ? {} : { api: request.api }),
        },
        routing?.baseUrlOverrides,
      )
      if (resolved === null) {
        return { state: 'refused', code: 'model-config-route-invalid', retryable: false }
      }
      const inlineKey = typeof request.apiKey === 'string' && request.apiKey.trim() !== '' ? request.apiKey.trim() : null
      const secret = inlineKey ?? routing?.sealedStore?.getSecret(resolved.apiKeyEnv) ?? null
      if (secret === null || secret === '') {
        return {
          state: 'tested',
          route: routeKey,
          test: { state: 'credential-missing', testedAt: now(), current: true },
        }
      }
      const flightKey = `draft:${routeKey}`
      if (inFlight.has(flightKey)) return { state: 'refused', code: 'model-test-in-flight', retryable: true }
      inFlight.add(flightKey)
      try {
        const verdict = await probeModelProviderHttpAuth({
          baseURL: resolved.baseURL,
          api: resolved.api,
          apiKey: secret,
          ...(routing?.probeTimeoutMs === undefined ? {} : { timeoutMs: routing.probeTimeoutMs }),
          ...(routing?.fetchImpl === undefined ? {} : { fetchImpl: routing.fetchImpl }),
          ...(routing?.allowLoopbackProbe === undefined ? {} : { allowLoopback: routing.allowLoopbackProbe }),
        })
        const sanitized = sanitizeTestRecord({
          state: verdict.state,
          latencyMs: verdict.latencyMs,
          ...(verdict.host === undefined ? {} : { host: verdict.host }),
          ...(verdict.modelIds === undefined ? {} : { modelIds: verdict.modelIds }),
          credentialConfigured: true,
          testedAt: now(),
        })
        return {
          state: 'tested',
          route: routeKey,
          test: {
            state: sanitized.state,
            ...(sanitized.latencyMs === undefined ? {} : { latencyMs: sanitized.latencyMs }),
            ...(sanitized.host === undefined ? {} : { host: sanitized.host }),
            ...(sanitized.modelIds === undefined ? {} : { modelIds: sanitized.modelIds }),
            testedAt: sanitized.testedAt,
            current: true,
          },
        }
      } finally {
        inFlight.delete(flightKey)
      }
    }

    const route = request.route ?? ''
    if (route === '') return { state: 'refused', code: 'model-config-route-invalid', retryable: false }
    if (inFlight.has(route)) return { state: 'refused', code: 'model-test-in-flight', retryable: true }
    inFlight.add(route)
    ensureSummaryLoaded()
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
          const record: TestRecord = sanitizeTestRecord({
            state: 'credential-missing',
            ...(listed?.revision === undefined ? {} : { revision: listed.revision }),
            credentialConfigured: false,
            testedAt: now(),
          })
          rememberTestRecord(route, record)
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
        const record: TestRecord = sanitizeTestRecord({
          state: verdict.state,
          latencyMs: verdict.latencyMs,
          ...(verdict.host === undefined ? {} : { host: verdict.host }),
          ...(verdict.modelIds === undefined ? {} : { modelIds: verdict.modelIds }),
          ...(listed?.revision === undefined ? {} : { revision: listed.revision }),
          credentialConfigured: true,
          testedAt: now(),
        })
        rememberTestRecord(route, record)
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
      const record: TestRecord = sanitizeTestRecord({ ...verdict, testedAt: now() })
      rememberTestRecord(route, record)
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
