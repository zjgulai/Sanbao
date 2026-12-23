/**
 * ADR-0709 (SANBAO-46): pin recommended experts from the seller's existing onboarding business
 * profile (`markets` / `channels` / `categories`).
 *
 * Every recommendation is derived from existing canonical data — the onboarding pick lists, the
 * business-scenario/focus-area catalog, and the built-in expert registry text — and is filtered
 * against the real directory. No profile, no match, or a failed settings read yields an empty list
 * (safe fallback: the full directory renders unchanged, never a fabricated expert).
 */
import { isRecord } from '../../../../base/record.js'
import { readOnboardingSettingsValues } from '../../../../appservice/contracts.js'
import {
  BUSINESS_FOCUS_AREAS,
  BUSINESS_SCENARIO_CATEGORIES,
  type BusinessScenarioId,
  type PlatformTag,
} from '../../../../domain/business-scenarios-catalog.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SETTINGS_PATH } from '../../../contracts.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'

export interface BusinessProfile {
  readonly markets: readonly string[]
  readonly channels: readonly string[]
  readonly categories: readonly string[]
}

const CHANNEL_PLATFORM_TAGS: Readonly<Record<string, readonly PlatformTag[]>> = {
  Amazon: ['amazon'],
  '独立站': ['shopify'],
  'TikTok Shop': ['tiktok_shop'],
}

const CHANNEL_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  Amazon: ['amazon'],
  '独立站': ['独立站', 'shopify'],
  'TikTok Shop': ['tiktok', '短视频'],
  Temu: ['新市场', '定价促销', '商品组合'],
  '线下零售': ['零售渠道', '商品组合', '采购'],
  'B2B 批发': ['b2b', '采购', '合同履约'],
}

const MARKET_SCENARIOS: readonly BusinessScenarioId[] = ['market_entry_listing', 'going_global_readiness_policy']
const MARKET_KEYWORDS: readonly string[] = ['市场', '本地化', '跨境', '关务', '税务', '合规', '准入']

const CATEGORY_ROLE_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  '家用小家电': ['产品定义', '质量控制', '产品合规', '跨境物流', '仓储履约', '产品验证'],
  '个护美妆': ['产品合规', '产品定义', '品牌战略', '内容与创意', '消费者需求', '宣称审查'],
  '母婴': ['产品合规', '质量控制', '售后客诉', '产品定义', '用户教育'],
  '户外运动': ['产品组合', '产品定义', '品牌战略', '内容与创意', '工业设计'],
  '家居': ['工业设计', '质量控制', '库存与商品生命周期', '产品定义', '产品合规'],
  '3C 配件': ['硬件结构', '软件算法', '产品合规', '产品验证', '产品定义'],
}

const DEFAULT_RECOMMENDATION_LIMIT = 6

function expertSearchText(expert: ExpertRecord): string {
  return [
    expert.alias,
    expert.title,
    expert.mission,
    ...(expert.traits ?? []),
    expert.group ?? '',
  ].join(' ').toLowerCase()
}

function addScore(scores: Map<string, number>, expertId: string, delta: number, available: ReadonlySet<string>): void {
  if (!available.has(expertId)) return
  scores.set(expertId, (scores.get(expertId) ?? 0) + delta)
}

export function recommendExpertsForProfile(
  profile: BusinessProfile | null | undefined,
  directory: readonly ExpertRecord[],
  limit = DEFAULT_RECOMMENDATION_LIMIT,
): readonly ExpertRecord[] {
  if (profile === null || profile === undefined) return []
  if (profile.markets.length === 0 && profile.channels.length === 0 && profile.categories.length === 0) return []
  const available = new Set(directory.map((expert) => expert.id))
  if (available.size === 0) return []
  const scores = new Map<string, number>()
  const scenarioById = new Map(BUSINESS_SCENARIO_CATEGORIES.map((scenario) => [scenario.id, scenario]))

  const addScenario = (scenarioId: BusinessScenarioId, weight: number): void => {
    const scenario = scenarioById.get(scenarioId)
    if (scenario === undefined) return
    for (const expertId of scenario.leadExpertIds) addScore(scores, expertId, weight * 2, available)
    for (const expertId of scenario.collabExpertIds) addScore(scores, expertId, weight, available)
  }

  if (profile.markets.length > 0) {
    for (const scenarioId of MARKET_SCENARIOS) addScenario(scenarioId, 2)
  }
  for (const channel of profile.channels) {
    const keywords = CHANNEL_KEYWORDS[channel] ?? [channel.toLowerCase()]
    for (const expert of directory) {
      const text = expertSearchText(expert)
      for (const keyword of keywords) {
        if (keyword !== '' && text.includes(keyword.toLowerCase())) addScore(scores, expert.id, 4, available)
      }
    }
    for (const tag of CHANNEL_PLATFORM_TAGS[channel] ?? []) {
      const matchedAreas = BUSINESS_FOCUS_AREAS.filter((area) => area.platform === tag)
      const scenarioIds = new Set<BusinessScenarioId>()
      for (const area of matchedAreas) {
        addScore(scores, area.leadExpertId, 2, available)
        scenarioIds.add(area.scenarioId)
      }
      for (const scenarioId of scenarioIds) addScenario(scenarioId, 1)
    }
  }
  if (profile.markets.length > 0) {
    for (const expert of directory) {
      const text = expertSearchText(expert)
      for (const keyword of MARKET_KEYWORDS) {
        if (text.includes(keyword)) addScore(scores, expert.id, 1, available)
      }
    }
  }
  for (const category of profile.categories) {
    const keywords = CATEGORY_ROLE_KEYWORDS[category] ?? []
    for (const expert of directory) {
      const text = expertSearchText(expert)
      for (const keyword of keywords) {
        if (text.includes(keyword.toLowerCase())) addScore(scores, expert.id, 4, available)
      }
    }
  }
  const ranked = directory
    .map((expert, index) => ({ expert, index, score: scores.get(expert.id) ?? 0 }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
  return ranked.slice(0, Math.max(0, limit)).map((entry) => entry.expert)
}

/** Reads the existing onboarding business profile from `/.sage/settings`; failures mean no profile. */
export async function fetchBusinessProfile(): Promise<BusinessProfile | null> {
  if (typeof fetch !== 'function') return null
  try {
    const response = await fetch(SAGE_SETTINGS_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body: unknown = await response.json()
    if (!isRecord(body) || body.state !== 'read' || !isRecord(body.families)) return null
    const onboarding = readOnboardingSettingsValues(body.families.onboarding)
    const profile: BusinessProfile = {
      markets: onboarding.markets,
      channels: onboarding.channels,
      categories: onboarding.categories,
    }
    return profile.markets.length === 0 && profile.channels.length === 0 && profile.categories.length === 0
      ? null
      : profile
  } catch {
    return null
  }
}
