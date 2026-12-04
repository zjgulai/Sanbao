/** A07: the renderer side of the compaction read. Display-only and tolerant (the session.ts
 *  convention): a malformed compaction is omitted, never guessed. Absence means "this read
 *  window carried none", never "never compacted" — the read window is bounded. */
import { isRecord } from '../../../../base/record.js'

export interface DesktopCompactionView {
  readonly at: number | null
  readonly trigger: 'auto' | 'manual'
  readonly kind: 'summary' | 'prune' | 'none'
  readonly shadowedTokens: number | null
  readonly provider: string | null
  readonly model: string | null
  readonly inputTokens: number | null
  readonly outputTokens: number | null
  readonly error: string | null
}

export interface DesktopContextUsage {
  readonly pressureTokens: number | null
  readonly contextWindow: number | null
  readonly compaction?: DesktopCompactionView
  readonly imageOffloadCount?: number
  readonly cacheHitPercent?: number
}

const countOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

const strOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

export function parseCompactionView(value: unknown): DesktopCompactionView | undefined {
  if (!isRecord(value)) return undefined
  if (value.trigger !== 'auto' && value.trigger !== 'manual') return undefined
  if (value.kind !== 'summary' && value.kind !== 'prune' && value.kind !== 'none') return undefined
  const at = value.at === null ? null : typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : undefined
  if (at === undefined) return undefined
  return {
    at,
    trigger: value.trigger,
    kind: value.kind,
    shadowedTokens: countOrNull(value.shadowedTokens),
    provider: strOrNull(value.provider),
    model: strOrNull(value.model),
    inputTokens: countOrNull(value.inputTokens),
    outputTokens: countOrNull(value.outputTokens),
    error: strOrNull(value.error),
  }
}

export function parseContextUsage(input: unknown): DesktopContextUsage | null {
  if (!isRecord(input)) return null
  const pressureTokens = countOrNull(input.pressureTokens)
  const contextWindow = typeof input.contextWindow === 'number' && Number.isSafeInteger(input.contextWindow) && input.contextWindow > 0
    ? input.contextWindow : null
  const compaction = parseCompactionView(input.compaction)
  const imageOffloadCount = typeof input.imageOffloadCount === 'number' && Number.isSafeInteger(input.imageOffloadCount) && input.imageOffloadCount > 0
    ? input.imageOffloadCount : undefined
  const cacheHitPercent = typeof input.cacheHitPercent === 'number' && Number.isSafeInteger(input.cacheHitPercent) && input.cacheHitPercent >= 0 && input.cacheHitPercent <= 100
    ? input.cacheHitPercent : undefined
  if (pressureTokens === null && contextWindow === null && compaction === undefined && imageOffloadCount === undefined && cacheHitPercent === undefined) return null
  return {
    pressureTokens,
    contextWindow,
    ...(compaction === undefined ? {} : { compaction }),
    ...(imageOffloadCount === undefined ? {} : { imageOffloadCount }),
    ...(cacheHitPercent === undefined ? {} : { cacheHitPercent }),
  }
}
