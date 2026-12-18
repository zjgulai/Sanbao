import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES, SKILL_SOP_BRIEFS } from '../../../experts/expert-skill-bundles.js'
import { SKILL_DISPLAY_TITLES } from '../../../experts/skill-display-titles.js'
import { normalizeCiteUrl } from '../../markdown.js'
import type { SessionEmptyTemplate } from './session-empty-state.js'
import type { DesktopTurnStream } from './session-turns.js'
import type { DesktopToolResults } from './session.js'

export const MAX_VISIBLE_TURNS = 12

const TOOL_URL_RE = /https?:\/\/[^\s<>()'"`]+/gu

export function collectVerifiedToolUrls(toolResults: DesktopToolResults | null | undefined): ReadonlySet<string> | undefined {
  if (toolResults === undefined || toolResults === null || toolResults.state !== 'read') return undefined
  const urls = new Set<string>()
  const scanText = (raw: string) => {
    if (!raw.includes('http://') && !raw.includes('https://')) return
    for (const match of raw.matchAll(TOOL_URL_RE)) {
      const cleaned = match[0].replace(/[.,;:!?)\]]+$/u, '')
      if (cleaned !== '') urls.add(normalizeCiteUrl(cleaned))
    }
  }
  for (const res of toolResults.results) {
    if (res.state !== 'read') continue
    for (const field of res.fields) {
      if (field.kind === 'link') urls.add(normalizeCiteUrl(field.url))
      else if (field.kind === 'text') scanText(field.text)
      else if (field.kind === 'key-values') field.entries.forEach((e) => scanText(e.value))
      else if (field.kind === 'table') field.rows.forEach((r) => r.forEach(scanText))
    }
  }
  return urls.size > 0 ? urls : undefined
}

export function buildEmptyTemplates(agentPreset: string | null | undefined): {
  readonly expertLabel: string | null
  readonly templates: readonly SessionEmptyTemplate[]
} {
  if (agentPreset === undefined || agentPreset === null || agentPreset.trim() === '') {
    return { expertLabel: null, templates: [] }
  }
  const normalized = agentPreset.trim().toLowerCase()
  const expert = EXPERT_REGISTRY.experts.find(
    (item) => item.id.toLowerCase() === normalized || EXPERT_PRESET_BUNDLES[item.id]?.presetId === normalized,
  )
  if (expert === undefined) return { expertLabel: null, templates: [] }
  const skillIds = EXPERT_PRESET_BUNDLES[expert.id]?.coreSkills ?? []
  const templates: SessionEmptyTemplate[] = []
  for (const skillId of skillIds) {
    if (templates.length >= 6) break
    const title = SKILL_DISPLAY_TITLES[skillId] ?? SKILL_SOP_BRIEFS[skillId]?.title
    if (title === undefined || title.trim() === '') continue
    templates.push({
      id: skillId,
      title,
      description: SKILL_SOP_BRIEFS[skillId]?.summary ?? null,
      prompt: `请按「${title}」思路帮我分析本次事项的具体方案与交付清单：`,
    })
  }
  return {
    expertLabel: `${expert.alias} · ${expert.title}`,
    templates,
  }
}

export function olderTurnKey(turn: DesktopTurnStream, index: number): string {
  return `older:${String(turn.runSeq)}:${String(turn.turn ?? index)}`
}

export function olderTurnPreview(turn: DesktopTurnStream): { readonly label: string; readonly summary: string } {
  const userPart = turn.parts.find((part) => part.kind === 'user')
  const textPart = turn.parts.find((part) => part.kind === 'text')
  const raw = userPart?.text ?? textPart?.text ?? ''
  const firstLine = raw.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? ''
  const clipped = firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine
  const label = turn.turn !== null ? `第 ${String(turn.turn)} 轮` : `历史记录 #${String(turn.runSeq)}`
  const stateLabel = turn.endKind === 'error'
    ? '没有完成'
    : turn.endKind === 'stopped' || turn.endKind === 'cancelled' || turn.endKind === 'aborted' || turn.endKind === 'blocked' || turn.endKind === 'skipped'
      ? '已停止'
      : '已完成'
  return {
    label: `${label} · ${stateLabel}`,
    summary: clipped === '' ? '点击展开该轮完整对话记录' : clipped,
  }
}

export function scrollNodeToTarget(node: HTMLElement, target: number): void {
  const reduced = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!reduced && typeof node.scrollTo === 'function') {
    node.scrollTo({ top: target, behavior: 'smooth' })
  } else {
    node.scrollTop = target
  }
}
