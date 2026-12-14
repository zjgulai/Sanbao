/**
 * ADR-0670 T1: live model-route failover for the session send/read path.
 *
 * The routing policy's primary route is selected through the Host's real
 * `session/select-model` seam. When a turn ends with a provider-level failure
 * (401/403/429/5xx, transport, timeout, quota, missing credential), the failed
 * route enters an in-memory cooldown and the next healthy route in the chain
 * (Primary Cloud → Secondary Proxy → Local Ollama/LM Studio) is selected for
 * the next request. The failed turn is never replayed automatically: approval
 * and side-effect boundaries stay exactly where the Host placed them.
 */
import { isRecord } from '../../base/record.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
import {
  createRouteHealthTracker,
  isRuntimeFailoverFailure,
  type RouteChoice,
  type RouteHealthTracker,
} from '../settings/model-routing.js'

export const ROUTE_UNUSABLE_CODES = new Set([
  'bridge-provider-unavailable',
  'bridge-provider-failed',
  'session/provider-models-unavailable',
  'session/model-unavailable',
  'llm/auth-failed',
  'llm/network-failed',
])

export interface RuntimeRouteFailure {
  readonly code: string
  readonly message?: string
  readonly status?: number
}

export interface RouteFailoverEvent {
  readonly sessionId: string
  readonly preset: string
  readonly from: RouteChoice | null
  readonly to: RouteChoice
  readonly failure: RuntimeRouteFailure
}

export interface SessionRouteFailoverDeps {
  readonly callBridge: BridgeCaller
  readonly routingChain?: (preset: string) => readonly RouteChoice[]
  readonly nowMs?: () => number
  readonly onRouteFailover?: (event: RouteFailoverEvent) => void
  readonly health?: RouteHealthTracker
}

export interface SessionRouteFailover {
  applyRoutingChain(preset: string, sessionId: string): Promise<RouteChoice | null>
  advanceAfterRuntimeFailure(input: {
    readonly sessionId: string
    readonly preset: string
    readonly failure: RuntimeRouteFailure
    readonly observed?: RouteChoice | null
  }): Promise<RouteChoice | null>
  handleTurnError(input: {
    readonly sessionId: string
    readonly preset: string | null
    readonly failure: RuntimeRouteFailure
    readonly observed?: RouteChoice | null
    readonly signature: string
  }): Promise<RouteChoice | null>
  currentRoute(sessionId: string): RouteChoice | null
  resetSession(sessionId: string): void
}

function sameChoice(left: RouteChoice | null, right: RouteChoice | null): boolean {
  return left !== null && right !== null && left.provider === right.provider && left.model === right.model
}

function selectedOf(result: unknown, fallback: RouteChoice): RouteChoice {
  if (!isRecord(result) || !isRecord(result.selected)) return fallback
  const { provider, model, reasoningEffort } = result.selected
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return fallback
  return {
    provider,
    model,
    ...(typeof reasoningEffort === 'string' && reasoningEffort !== '' ? { reasoningEffort } : {}),
  }
}

export function createSessionRouteFailover(deps: SessionRouteFailoverDeps): SessionRouteFailover {
  const health = deps.health ?? createRouteHealthTracker(
    deps.nowMs === undefined ? undefined : { nowMs: deps.nowMs },
  )
  const routes = new Map<string, { readonly preset: string; readonly choice: RouteChoice }>()
  const lastHandledError = new Map<string, string>()

  const chainOf = (preset: string): readonly RouteChoice[] => deps.routingChain?.(preset) ?? []

  const trySelect = async (
    sessionId: string,
    choice: RouteChoice,
  ): Promise<{ readonly ok: true; readonly selected: RouteChoice } | { readonly ok: false; readonly code: string; readonly canFallback: boolean }> => {
    const answer = asBridgeAnswer(await deps.callBridge('session/select-model', [{ sessionId, ...choice }]))
    if (answer.ok) return { ok: true, selected: selectedOf(answer.result, choice) }
    return {
      ok: false,
      code: answer.code,
      canFallback: ROUTE_UNUSABLE_CODES.has(answer.code) || isRuntimeFailoverFailure({ code: answer.code }),
    }
  }

  const selectFrom = async (
    sessionId: string,
    preset: string,
    chain: readonly RouteChoice[],
    startIndex: number,
    failure?: RuntimeRouteFailure,
    from?: RouteChoice | null,
  ): Promise<RouteChoice | null> => {
    for (let offset = 0; offset < chain.length; offset += 1) {
      const candidate = chain[(startIndex + offset) % chain.length]!
      if (health.isCoolingDown(candidate)) continue
      const outcome = await trySelect(sessionId, candidate)
      if (!outcome.ok) {
        if (outcome.canFallback) {
          health.markFailure(candidate, { code: outcome.code })
          continue
        }
        return routes.get(sessionId)?.choice ?? null
      }
      routes.set(sessionId, { preset, choice: outcome.selected })
      if (failure !== undefined) {
        deps.onRouteFailover?.({
          sessionId,
          preset,
          from: from ?? null,
          to: outcome.selected,
          failure,
        })
      }
      return outcome.selected
    }
    return null
  }

  const applyRoutingChain = async (preset: string, sessionId: string): Promise<RouteChoice | null> => {
    const chain = chainOf(preset)
    if (chain.length === 0) return routes.get(sessionId)?.choice ?? null
    const existing = routes.get(sessionId)
    if (existing !== undefined && existing.preset === preset && !health.isCoolingDown(existing.choice)) {
      return existing.choice
    }
    const failedIndex = existing !== undefined && existing.preset === preset
      ? chain.findIndex((choice) => sameChoice(choice, existing.choice))
      : -1
    const startIndex = failedIndex >= 0 ? failedIndex + 1 : 0
    return selectFrom(sessionId, preset, chain, startIndex)
  }

  const advanceAfterRuntimeFailure = async (input: {
    readonly sessionId: string
    readonly preset: string
    readonly failure: RuntimeRouteFailure
    readonly observed?: RouteChoice | null
  }): Promise<RouteChoice | null> => {
    const chain = chainOf(input.preset)
    if (chain.length === 0) return null
    const existing = routes.get(input.sessionId)
    const failed = existing?.choice ?? input.observed ?? chain[0] ?? null
    if (failed === null) return null
    health.markFailure(failed, input.failure)
    const failedIndex = chain.findIndex((choice) => sameChoice(choice, failed))
    const startIndex = failedIndex >= 0 ? failedIndex + 1 : 0
    return selectFrom(input.sessionId, input.preset, chain, startIndex, input.failure, failed)
  }

  return {
    applyRoutingChain,
    advanceAfterRuntimeFailure,
    async handleTurnError(input) {
      if (input.preset === null) return null
      if (!isRuntimeFailoverFailure(input.failure)) return null
      if (lastHandledError.get(input.sessionId) === input.signature) return null
      lastHandledError.set(input.sessionId, input.signature)
      return advanceAfterRuntimeFailure({
        sessionId: input.sessionId,
        preset: input.preset,
        failure: input.failure,
        ...(input.observed === undefined ? {} : { observed: input.observed }),
      })
    },
    currentRoute(sessionId) {
      return routes.get(sessionId)?.choice ?? null
    },
    resetSession(sessionId) {
      routes.delete(sessionId)
      lastHandledError.delete(sessionId)
    },
  }
}
