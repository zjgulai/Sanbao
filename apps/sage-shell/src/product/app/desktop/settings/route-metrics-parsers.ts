/** A17: the model-config slot's per-route aggregate — extracted from client-readout-parsers so
 *  that file stays under the 800-line census cap. */
import { isRecord } from '../../../../base/record.js'

export interface DesktopRouteMetrics {
  readonly routes: readonly {
    readonly route: string
    readonly turns: number
    readonly turnsWithoutTokens: number
    readonly failedTurns: number
    readonly inputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number
    readonly cacheWriteTokens: number
    /** ADR-0504: raw failure codes, top 5. Absent in older payloads → empty. */
    readonly failuresByCode: readonly { readonly code: string, readonly turns: number }[]
    readonly failureCodesOmitted: number
  }[]
  readonly unattributedTurns: number
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

export function parseModelConfigRouteMetrics(input: unknown): DesktopRouteMetrics | undefined {
  if (!isRecord(input) || !isRecord(input.routeMetrics)) return undefined
  const raw = input.routeMetrics
  if (!Array.isArray(raw.routes) || !isCount(raw.unattributedTurns)) return undefined
  const routes: DesktopRouteMetrics['routes'][number][] = []
  for (const bucket of raw.routes) {
    if (!isRecord(bucket) || typeof bucket.route !== 'string' || bucket.route === '') return undefined
    if (!isCount(bucket.turns) || !isCount(bucket.turnsWithoutTokens) || !isCount(bucket.failedTurns)) return undefined
    if (!isCount(bucket.inputTokens) || !isCount(bucket.outputTokens)) return undefined
    if (!isCount(bucket.cacheReadTokens) || !isCount(bucket.cacheWriteTokens)) return undefined
    // ADR-0504: absent in pre-0504 payloads; present-but-malformed is still a refusal.
    const codes = bucket.failuresByCode === undefined ? [] : bucket.failuresByCode
    const omitted = bucket.failureCodesOmitted === undefined ? 0 : bucket.failureCodesOmitted
    if (!Array.isArray(codes) || !isCount(omitted)) return undefined
    const failuresByCode: { readonly code: string, readonly turns: number }[] = []
    for (const entry of codes) {
      if (!isRecord(entry) || typeof entry.code !== 'string' || entry.code === '' || !isCount(entry.turns)) return undefined
      failuresByCode.push({ code: entry.code, turns: entry.turns })
    }
    routes.push({
      route: bucket.route, turns: bucket.turns, turnsWithoutTokens: bucket.turnsWithoutTokens,
      failedTurns: bucket.failedTurns, inputTokens: bucket.inputTokens, outputTokens: bucket.outputTokens,
      cacheReadTokens: bucket.cacheReadTokens, cacheWriteTokens: bucket.cacheWriteTokens,
      failuresByCode, failureCodesOmitted: omitted,
    })
  }
  return { routes, unattributedTurns: raw.unattributedTurns }
}

/** A17 ①: the per-preset routing rules as the status carries them. `unavailable` is a distinct
 *  answer from "no rules", so it survives parsing. */
export interface DesktopRoutingRule {
  readonly preset: string
  readonly primary: { readonly provider: string, readonly model: string }
  readonly fallbacks: readonly { readonly provider: string, readonly model: string }[]
}

export type DesktopRoutingPolicy =
  | { readonly state: 'read', readonly rules: readonly DesktopRoutingRule[] }
  | { readonly state: 'unavailable' }

const parseRouteChoice = (value: unknown): { readonly provider: string, readonly model: string } | null => {
  if (!isRecord(value) || typeof value.provider !== 'string' || value.provider === '') return null
  if (typeof value.model !== 'string' || value.model === '') return null
  return { provider: value.provider, model: value.model }
}

export function parseRoutingPolicy(input: unknown): DesktopRoutingPolicy | undefined {
  if (!isRecord(input)) return undefined
  if (input.state === 'unavailable') return { state: 'unavailable' }
  if (input.state !== 'read' || !Array.isArray(input.rules)) return undefined
  const rules: DesktopRoutingRule[] = []
  for (const entry of input.rules) {
    if (!isRecord(entry) || typeof entry.preset !== 'string' || entry.preset === '') return undefined
    const primary = parseRouteChoice(entry.primary)
    if (primary === null || !Array.isArray(entry.fallbacks)) return undefined
    const fallbacks: { readonly provider: string; readonly model: string }[] = []
    for (const fallback of entry.fallbacks) {
      const choice = parseRouteChoice(fallback)
      if (choice === null) return undefined
      fallbacks.push(choice)
    }
    rules.push({ preset: entry.preset, primary, fallbacks })
  }
  return { state: 'read', rules }
}
