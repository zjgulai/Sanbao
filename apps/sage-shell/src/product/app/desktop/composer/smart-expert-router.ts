/**
 * Wave D9.7 (ADR-0734, Loop 11): local keyword/domain intent matcher across all 53 experts
 * in EXPERT_REGISTRY (zero LLM latency or token cost) + SmartExpertRecommendationBar
 * rendered purely with React.createElement (no JSX in .ts).
 */
import { createElement, useEffect, useState, type ReactNode } from 'react'

import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'

export interface D97ExpertRouteMatch {
  readonly expert: ExpertRecord
  readonly score: number
  readonly matchedKeywords: readonly string[]
  readonly domainLabel: string
}

export interface D97ExpertRouteBarProps {
  readonly draft: string
  readonly activeExpert?: ExpertRecord | null | undefined
  readonly onApply: (expert: ExpertRecord) => void
  readonly onSwitch?: (() => void) | undefined
  readonly disabled?: boolean | undefined
}

// Compact [expertId, keywords] table (keeps desktop-bundle.js lean while covering all core domains).
const DOMAIN_RULES: readonly (readonly [string, string])[] = [
  ['AGT-016', '毛利|利润|核算|测算|定价|净利|盈亏|成本|补货|备货|断货|roi|roas|预测|库存'],
  ['AGT-043', 'epr|欧代|侵权|合规|主图|法务|专利|商标|认证|包装法|电池法|weee|gdpr'],
  ['AGT-030', 'listing|文案|脚本|达人|红人|brief|种草|创意|短视频|tiktok|kol|ugc'],
  ['AGT-006', '差评|评论|voc|痛点|评价|口碑|吐槽'],
  ['AGT-007', '选品|竞品|蓝海|市场机会|趋势|进入|竞争'],
  ['AGT-019', '头程|物流|海运|空派|铁路|关务|清关|材积重|货代|运费'],
  ['AGT-014', '1688|oem|odm|工厂|供应商|找货|询盘|moq|打样'],
  ['AGT-003', '经营分析|复盘|决策'],
  ['AGT-026', '促销|秒杀|coupon|捆绑'],
  ['AGT-042', 'vat|税务|报税|税金|税号'],
  ['AGT-040', '对账|回款|结算|gmv|账单'],
  ['AGT-017', '滞销|库龄|清仓|周转|冗余'],
  ['AGT-032', '广告|投放|ppc|acos|tacos|竞价'],
  ['AGT-021', 'amazon|亚马逊|周报'],
  ['AGT-023', '独立站|shopify|转化率|弃购'],
  ['AGT-027', '封店|申诉|绩效|账号健康'],
  ['AGT-037', '售后|退货|客诉|补发|退款|索赔'],
  ['AGT-028', '本地化|德语|法语|日语|翻译'],
]

const EXPERT_BY_ID = new Map<string, ExpertRecord>(EXPERT_REGISTRY.experts.map((expert) => [expert.id, expert]))

export function matchExpertsForGoalIntent(goalText: string): readonly D97ExpertRouteMatch[] {
  const q = goalText.trim().toLowerCase()
  if (q.length < 2) return []

  const scores = new Map<string, { expert: ExpertRecord; score: number; keywords: string[] }>()
  const add = (expert: ExpertRecord, delta: number, kw: string): void => {
    const prev = scores.get(expert.id)
    if (prev === undefined) { scores.set(expert.id, { expert, score: delta, keywords: [kw] }); return }
    prev.score += delta
    if (!prev.keywords.includes(kw)) prev.keywords.push(kw)
  }

  for (const [expertId, raw] of DOMAIN_RULES) {
    const expert = EXPERT_BY_ID.get(expertId)
    if (expert === undefined) continue
    for (const kw of raw.split('|')) {
      if (q.includes(kw)) add(expert, 4, kw)
    }
  }

  // Fallback across all 53 experts by alias or title token.
  for (const expert of EXPERT_REGISTRY.experts) {
    if (expert.alias !== '' && q.includes(expert.alias.toLowerCase())) add(expert, 6, expert.alias)
    for (const part of expert.title.toLowerCase().split(/[与和及/\s、()（）]+/u)) {
      if (part.length >= 2 && q.includes(part)) add(expert, 2, part)
    }
  }

  return [...scores.values()]
    .sort((a, b) => (b.score - a.score) || a.expert.id.localeCompare(b.expert.id))
    .slice(0, 2)
    .map((m) => ({ expert: m.expert, score: m.score, matchedKeywords: m.keywords, domainLabel: m.expert.title }))
}

export const D97_EXPERT_MATCH_DEBOUNCE_MS = 400

export function SmartExpertRecommendationBar({
  draft,
  activeExpert = null,
  onApply,
  onSwitch,
  disabled = false,
}: D97ExpertRouteBarProps): ReactNode {
  const [matches, setMatches] = useState<readonly D97ExpertRouteMatch[]>([])
  const [dismissed, setDismissed] = useState<string | null>(null)

  useEffect(() => {
    const trimmed = draft.trim()
    if (trimmed.length < 2 || disabled) { setMatches([]); return undefined }
    const timer = setTimeout(() => setMatches(matchExpertsForGoalIntent(trimmed)), D97_EXPERT_MATCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [draft, disabled])

  if (disabled || matches.length === 0) return null
  const sig = matches.map((m) => m.expert.id).join(',')
  const primary = matches[0]!
  if (dismissed === sig || (activeExpert?.id === primary.expert.id && matches.length === 1)) return null

  const names = matches.map((m) => m.expert.alias).join(' · ')
  return createElement(
    'div',
    { className: 'd97-expert-bar', role: 'status', 'aria-live': 'polite', 'data-d97-expert-match': sig },
    createElement('span', { className: 'd97-expert-bar-copy' },
      createElement('span', { className: 'd97-kb-dot', 'data-tone': 'brand', 'aria-hidden': 'true' }),
      `已按目标匹配 ${names}`,
    ),
    createElement('span', { className: 'd97-expert-bar-actions' },
      createElement('button', {
        type: 'button',
        className: 'text-button',
        'data-action': 'apply-matched-expert',
        onClick: () => { onApply(primary.expert); setDismissed(sig) },
      }, `应用 ${primary.expert.alias}`),
      onSwitch !== undefined
        ? createElement('button', { type: 'button', className: 'text-button', 'data-action': 'switch-matched-expert', onClick: onSwitch }, '更换专家')
        : null,
      createElement('button', {
        type: 'button',
        className: 'd97-expert-bar-close',
        'aria-label': '忽略专家推荐',
        'data-action': 'dismiss-matched-expert',
        onClick: () => setDismissed(sig),
      }, '×'),
    ),
  )
}
