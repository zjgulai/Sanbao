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
