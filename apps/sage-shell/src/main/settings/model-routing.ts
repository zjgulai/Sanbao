/**
 * A17 ① (ADR-0493 D23): per-preset default route and its fallback chain.
 *
 * Task kinds are presets — the same id a session already carries — so a rule never has to invent a
 * taxonomy of its own. The policy is device-local JSON; an absent file is an honest empty policy,
 * a malformed one is `unavailable` (never "no rules", which would read as "use the default").
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const ROUTING_POLICY_SCHEMA = 'sage.model-routing.v1'
export const MAX_ROUTING_RULES = 64
export const MAX_FALLBACKS = 3

export interface RouteChoice {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** ADR-0670 T1: built-in local model route profiles. Configuration only names endpoints;
 *  a local model id is required in the routing rule before it can participate in failover. */
export const LOCAL_MODEL_ROUTE_DEFAULTS = Object.freeze({
  'ollama-local': Object.freeze({
    provider: 'ollama-local',
    displayName: 'Ollama (本机)',
    api: 'openai-completions',
    baseURL: 'http://127.0.0.1:11434/v1',
  }),
  'lmstudio-local': Object.freeze({
    provider: 'lmstudio-local',
    displayName: 'LM Studio (本机)',
    api: 'openai-completions',
    baseURL: 'http://127.0.0.1:1234/v1',
  }),
} as const)

export type RouteTier = 'cloud' | 'proxy' | 'local'

const LOCAL_PROVIDER_PATTERN = /(?:ollama|lm-?studio|local(?:[-_]?model)?|localhost)/iu
const PROXY_PROVIDER_PATTERN = /(?:proxy|relay|gateway|openrouter|oneapi|newapi|aggregator|中转|代理)/iu
const OFFICIAL_CLOUD_PROVIDERS = new Set([
  'deepseek', 'deepseek-official', 'openai', 'anthropic', 'google', 'gemini', 'azure', 'bedrock', 'vertex',
])

function isLoopbackOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/gu, '')
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1') return true
  if (host.startsWith('127.')) return true
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host)
  if (ipv4 === null) return false
  const first = Number(ipv4[1])
  const second = Number(ipv4[2])
  return first === 10 || (first === 192 && second === 168) || (first === 172 && second >= 16 && second <= 31)
}

/** Classify a route into the three failover tiers: cloud → proxy → local. */
export function classifyRouteTier(route: { readonly provider: string; readonly baseURL?: string | null }): RouteTier {
  const provider = route.provider.trim().toLowerCase()
  if (LOCAL_PROVIDER_PATTERN.test(provider)) return 'local'
  if (typeof route.baseURL === 'string' && route.baseURL !== '') {
    try {
      const parsed = new URL(route.baseURL)
      if (isLoopbackOrPrivateHost(parsed.hostname)) return 'local'
    } catch {
      // An unparsable baseURL stays classified by its provider id, never assumed local.
    }
  }
  if (PROXY_PROVIDER_PATTERN.test(provider)) return 'proxy'
  if (OFFICIAL_CLOUD_PROVIDERS.has(provider)) return 'cloud'
  if (typeof route.baseURL === 'string' && route.baseURL !== '') return 'proxy'
  return 'cloud'
}

function routeKey(choice: RouteChoice): string {
  return `${choice.provider}/${choice.model}`
}

/** ADR-0670 T1: ordered failover chain: primary first, then non-local fallbacks (proxy), then
 *  local Ollama/LM Studio fallbacks last. `localRoutes` are extra configured local choices
 *  discovered from the Host's saved `llm-pi-ai` routes. Deduped by provider/model. */
export function resolveFailoverChain(
  rules: readonly RoutingRule[],
  preset: string,
  options?: { readonly localRoutes?: readonly RouteChoice[] },
): readonly RouteChoice[] {
  const rule = rules.find((entry) => entry.preset === preset)
  if (rule === undefined) return []
  const declaredLocal = rule.fallbacks.filter((choice) => classifyRouteTier(choice) === 'local')
  const declaredOther = rule.fallbacks.filter((choice) => classifyRouteTier(choice) !== 'local')
  const extraLocal = (options?.localRoutes ?? []).filter((choice) => classifyRouteTier(choice) === 'local')
  const ordered: RouteChoice[] = []
  const seen = new Set<string>()
  for (const choice of [rule.primary, ...declaredOther, ...declaredLocal, ...extraLocal]) {
    const key = routeKey(choice)
    if (seen.has(key)) continue
    seen.add(key)
    ordered.push(choice)
  }
  return ordered
}

export type RoutingStrategyPreference = 'balanced' | 'deep' | 'fast'
export type RoutingStageKey = 'primary' | 'deepAnalysis' | 'structuredData'

const DEEP_MODEL_HINT = /(?:opus|reasoner|o1|o3|o4|r1|gpt-5\.4(?!-mini)|pro\b|sonnet-4)/iu
const ULTRA_FAST_MODEL_HINT = /(?:mini|flash|haiku|lite|nano|fast|turbo)/iu
const CHAT_MODEL_HINT = /chat\b/iu

function parseStageOverride(value: string | undefined): RouteChoice | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const slash = trimmed.indexOf('/')
  if (slash <= 0 || slash === trimmed.length - 1) return null
  const provider = trimmed.slice(0, slash)
  const model = trimmed.slice(slash + 1)
  return parseChoice({ provider, model })
}

/** Wave M4 (ADR-0695 / Stitch 70): apply persisted `modelRoutingStrategy` and `stageModelPrefs`
 *  when resolving a task stage's failover chain. Unset preferences keep the exact rule order. */
export function resolveStrategyAwareRouteChain(
  rules: readonly RoutingRule[],
  preset: string,
  options?: {
    readonly localRoutes?: readonly RouteChoice[]
    readonly strategy?: RoutingStrategyPreference
    readonly stageKey?: RoutingStageKey
    readonly stageModelPrefs?: Readonly<Partial<Record<RoutingStageKey, string>>>
  },
): readonly RouteChoice[] {
  const baseChain = resolveFailoverChain(rules, preset, options?.localRoutes === undefined ? undefined : { localRoutes: options.localRoutes })
  const stageChoice = options?.stageKey === undefined
    ? null
    : parseStageOverride(options.stageModelPrefs?.[options.stageKey])

  let ordered = baseChain
  if (options?.strategy === 'deep') {
    const deep = baseChain.filter((choice) => DEEP_MODEL_HINT.test(choice.model))
    const rest = baseChain.filter((choice) => !DEEP_MODEL_HINT.test(choice.model))
    ordered = [...deep, ...rest]
  } else if (options?.strategy === 'fast') {
    const rank = (m: string) => ULTRA_FAST_MODEL_HINT.test(m) ? 0 : CHAT_MODEL_HINT.test(m) ? 1 : 2
    ordered = [...baseChain].sort((a, b) => rank(a.model) - rank(b.model))
  }

  if (stageChoice === null) return ordered
  const seen = new Set<string>([routeKey(stageChoice)])
  const deduped = [stageChoice]
  for (const choice of ordered) {
    const key = routeKey(choice)
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(choice)
  }
  return deduped
}

/** Runtime failure classes that justify trying the next route (401/403/429/5xx, transport,
 *  timeout, quota, missing/invalid credential). A caller mistake (invalid payload, aborted
 *  turn, context overflow, unknown model) is never masked by another provider. */
const RUNTIME_FAILOVER_CODES = new Set([
  'AUTH', 'RATE_LIMIT', 'QUOTA', 'ACCOUNT_QUOTA', 'SERVER', 'TIMEOUT', 'TRANSPORT',
  'EMPTY_RESPONSE', 'INVALID_CREDENTIAL', 'MISSING_CREDENTIAL',
  'llm/auth-failed', 'llm/network-failed', 'llm/rate-limited', 'llm/provider-failed',
  'bridge-provider-failed', 'bridge-provider-unavailable',
  'session/model-unavailable', 'session/provider-models-unavailable',
])

export function isRuntimeFailoverFailure(failure: { readonly code?: unknown; readonly status?: unknown }): boolean {
  if (typeof failure.code === 'string' && RUNTIME_FAILOVER_CODES.has(failure.code)) return true
  if (typeof failure.status === 'number' && Number.isInteger(failure.status)) {
    if (failure.status === 401 || failure.status === 403 || failure.status === 429) return true
    if (failure.status >= 500 && failure.status <= 599) return true
  }
  const code = typeof failure.code === 'string' ? failure.code : ''
  const httpMatch = /\b(?:401|403|429|5\d\d)\b/u.exec(code)
  return httpMatch !== null
}

export interface RouteHealthTracker {
  markFailure(choice: RouteChoice, failure?: { readonly code?: unknown; readonly status?: unknown }): void
  isCoolingDown(choice: RouteChoice): boolean
  clear(choice: RouteChoice): void
  clearAll(): void
}

/** In-memory route cooldown tracker. A rate-limited route cools for 60s; every other outage
 *  class cools for 180s, matching the relay-hub conventions without persisting failure state. */
export function createRouteHealthTracker(options?: {
  readonly nowMs?: () => number
  readonly rateLimitCooldownMs?: number
  readonly defaultCooldownMs?: number
}): RouteHealthTracker {
  const now = options?.nowMs ?? (() => Date.now())
  const rateLimitMs = options?.rateLimitCooldownMs ?? 60_000
  const defaultMs = options?.defaultCooldownMs ?? 180_000
  const cooldownUntil = new Map<string, number>()
  return {
    markFailure(choice, failure) {
      const until = now() + (failure !== undefined && isRuntimeFailoverFailure(failure) && (
        failure.status === 429 || failure.code === 'RATE_LIMIT' || failure.code === 'QUOTA' || failure.code === 'ACCOUNT_QUOTA'
      ) ? rateLimitMs : defaultMs)
      const key = routeKey(choice)
      cooldownUntil.set(key, Math.max(cooldownUntil.get(key) ?? 0, until))
    },
    isCoolingDown(choice) {
      const until = cooldownUntil.get(routeKey(choice))
      if (until === undefined) return false
      if (until <= now()) {
        cooldownUntil.delete(routeKey(choice))
        return false
      }
      return true
    },
    clear(choice) {
      cooldownUntil.delete(routeKey(choice))
    },
    clearAll() {
      cooldownUntil.clear()
    },
  }
}

export interface RoutingRule {
  /** The agent preset this rule applies to, e.g. `agt-001` or `standard`. */
  readonly preset: string
  readonly primary: RouteChoice
  readonly fallbacks: readonly RouteChoice[]
}

export type RoutingPolicy = { readonly state: 'read'; readonly rules: readonly RoutingRule[] } | { readonly state: 'unavailable' }

export function routingPolicyPath(root: string): string {
  return join(root, DATA_FILES.modelRoutingPolicy)
}

const SAFE_PRESET = /^[a-z][a-z0-9-]{0,63}$/u
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/u

function parseChoice(value: unknown): RouteChoice | null {
  if (!isRecord(value)) return null
  const { provider, model, reasoningEffort } = value
  if (typeof provider !== 'string' || !SAFE_ID.test(provider)) return null
  if (typeof model !== 'string' || !SAFE_ID.test(model)) return null
  if (reasoningEffort !== undefined && (typeof reasoningEffort !== 'string' || !SAFE_ID.test(reasoningEffort))) return null
  return { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
}

function parseRule(value: unknown): RoutingRule | null {
  if (!isRecord(value)) return null
  const { preset, primary, fallbacks } = value
  if (typeof preset !== 'string' || !SAFE_PRESET.test(preset)) return null
  const parsedPrimary = parseChoice(primary)
  if (parsedPrimary === null) return null
  if (!Array.isArray(fallbacks) || fallbacks.length > MAX_FALLBACKS) return null
  const parsedFallbacks: RouteChoice[] = []
  for (const entry of fallbacks) {
    const choice = parseChoice(entry)
    if (choice === null) return null
    parsedFallbacks.push(choice)
  }
  return { preset, primary: parsedPrimary, fallbacks: parsedFallbacks }
}

export function readRoutingPolicy(root: string): RoutingPolicy {
  const file = routingPolicyPath(root)
  if (!existsSync(file)) return { state: 'read', rules: [] }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== ROUTING_POLICY_SCHEMA || !Array.isArray(parsed.rules)) {
      return { state: 'unavailable' }
    }
    if (parsed.rules.length > MAX_ROUTING_RULES) return { state: 'unavailable' }
    const rules: RoutingRule[] = []
    const seen = new Set<string>()
    for (const entry of parsed.rules) {
      const rule = parseRule(entry)
      if (rule === null || seen.has(rule.preset)) return { state: 'unavailable' }
      seen.add(rule.preset)
      rules.push(rule)
    }
    return { state: 'read', rules }
  } catch {
    return { state: 'unavailable' }
  }
}

/** The chain a preset should try, primary first. Empty when no rule names this preset — the
 *  caller then keeps the deployment default rather than inventing a route. */
export function resolveRouteChain(rules: readonly RoutingRule[], preset: string): readonly RouteChoice[] {
  const rule = rules.find((entry) => entry.preset === preset)
  return rule === undefined ? [] : [rule.primary, ...rule.fallbacks]
}

const BUILTIN_VISION_MODEL_PATTERN = /(?:gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-sonnet-4|claude-opus-4|gemini|qwen.*vl|deepseek.*vl|pixtral|llava|vision|-vl\b)/iu

export function isVisionCapableModel(model: string, customVisionModels?: ReadonlySet<string>): boolean {
  if (customVisionModels?.has(model)) return true
  return BUILTIN_VISION_MODEL_PATTERN.test(model)
}

export interface ModalityAwareRouteResolution {
  readonly chain: readonly RouteChoice[]
  readonly upgradedForVision: boolean
  readonly visionWarning: string | null
}

/** A27 (any2skill Ch10): modality-aware route selection. When image attachments are present,
 *  promotes the first vision-capable choice in `[primary, ...fallbacks]` to lead, or emits an
 *  explicit warning when every configured model in the chain is text-only. */
export function resolveModalityAwareRoute(
  rules: readonly RoutingRule[],
  preset: string,
  options?: { readonly hasImages?: boolean; readonly visionCapableModels?: ReadonlySet<string> },
): ModalityAwareRouteResolution {
  const baseChain = resolveRouteChain(rules, preset)
  if (options?.hasImages !== true || baseChain.length === 0) {
    return { chain: baseChain, upgradedForVision: false, visionWarning: null }
  }
  const firstVisionIdx = baseChain.findIndex((c) => isVisionCapableModel(c.model, options.visionCapableModels))
  if (firstVisionIdx === -1) {
    return {
      chain: baseChain,
      upgradedForVision: false,
      visionWarning: '当前选路链未包含支持视觉识别的多模态模型，图片内容可能无法直接解析。',
    }
  }
  if (firstVisionIdx === 0) {
    return { chain: baseChain, upgradedForVision: false, visionWarning: null }
  }
  const visionLead = baseChain[firstVisionIdx]!
  const reordered = [visionLead, ...baseChain.filter((_, idx) => idx !== firstVisionIdx)]
  return { chain: reordered, upgradedForVision: true, visionWarning: null }
}

/**
 * Replace the policy. Validation runs before any write, so a rejected set leaves the previous file
 * intact; the temp file is same-directory, 0600, and the rename is the only commit point.
 */
export function writeRoutingPolicy(root: string, rules: readonly RoutingRule[]): { readonly ok: true } | { readonly ok: false, readonly code: string } {
  if (rules.length > MAX_ROUTING_RULES) return { ok: false, code: 'routing-rule-limit-reached' }
  const validated: RoutingRule[] = []
  const seen = new Set<string>()
  for (const rule of rules) {
    const parsed = parseRule(rule)
    if (parsed === null) return { ok: false, code: 'routing-rule-invalid' }
    if (seen.has(parsed.preset)) return { ok: false, code: 'routing-rule-duplicate' }
    seen.add(parsed.preset)
    validated.push(parsed)
  }
  const written = writeAtomicJson0600(routingPolicyPath(root), { schemaVersion: ROUTING_POLICY_SCHEMA, rules: validated })
  return written.ok ? { ok: true } : { ok: false, code: 'routing-policy-write-failed' }
}
