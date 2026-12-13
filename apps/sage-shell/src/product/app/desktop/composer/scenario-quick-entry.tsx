/**
 * WP29.5 / X19 / ADR-0659 D3: Home surface Business Scenario quick entry below `试试这些`.
 *
 * Reuses existing Stitch 2.7 home/facet CSS classes (`welcome-suggestions`, `sg-facet-row`,
 * `sg-facet-chip`, `suggestion-grid`, `suggestion-card`) so CSS class coverage stays 1:1.
 * Never renders internal sub-ID codes (`1.1`, `SH1`, `SCN-*`) in seller-visible text.
 */
import { useState, type ReactNode } from 'react'

import {
  BUSINESS_SCENARIO_CATEGORIES,
  PLATFORM_TAGS,
  listFocusAreasByScenario,
  type BusinessFocusArea,
  type BusinessScenarioId,
} from '../../../../domain/business-scenarios-catalog.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { useDesktopLocale } from '../ui/i18n.js'
import { Icon } from '../ui/icons.js'

const PLATFORM_LABEL_ZH = new Map(PLATFORM_TAGS.map((tag) => [tag.id, tag.labelZh]))
const PLATFORM_LABEL_EN = new Map(PLATFORM_TAGS.map((tag) => [tag.id, tag.labelEn]))

function expertLabel(expertId: string): string {
  const expert = EXPERT_REGISTRY.experts.find((item) => item.id === expertId)
  return expert === undefined ? expertId : `${expert.alias}（${expert.title}）`
}

function buildScenarioPrompt(
  scenarioName: string,
  focus: BusinessFocusArea,
  locale: 'zh' | 'en',
): string {
  const focusName = locale === 'en' ? focus.nameEn : focus.nameZh
  const expert = expertLabel(focus.leadExpertId)
  const platformName = focus.platform === 'general'
    ? ''
    : locale === 'en'
      ? ` (${PLATFORM_LABEL_EN.get(focus.platform) ?? ''})`
      : `（${PLATFORM_LABEL_ZH.get(focus.platform) ?? ''}）`
  return locale === 'en'
    ? `Start a task under Business scenario "${scenarioName}" -> "${focusName}"${platformName}. Coordinate with lead expert ${expert}: clarify the goal, constraints, and next actionable checks.`
    : `请围绕经营场景「${scenarioName}」中的「${focusName}」${platformName}协助我梳理目标、可用资料与关键约束，由牵头专家 ${expert} 协助推进并给出可执行方案。`
}

export function ScenarioQuickEntry({
  onSelectPrompt,
}: {
  readonly onSelectPrompt: (prompt: string) => void
}): ReactNode {
  const locale = useDesktopLocale()
  const [selectedId, setSelectedId] = useState<BusinessScenarioId>('market_entry_listing')
  const activeScenario = BUSINESS_SCENARIO_CATEGORIES.find((cat) => cat.id === selectedId) ?? BUSINESS_SCENARIO_CATEGORIES[0]!
  const focusAreas = listFocusAreasByScenario(activeScenario.id)
  const scenarioTitle = locale === 'en' ? activeScenario.nameEn : activeScenario.nameZh

  return <section
    className="welcome-suggestions"
    data-scenario-quick-entry="true"
    aria-label={locale === 'en' ? 'Start from a business scenario' : '从一个经营场景开始'}>
    <div className="welcome-suggestions-head">
      <h2 className="welcome-suggestions-title">
        {locale === 'en' ? 'Start from a business scenario' : '从一个经营场景开始'}
      </h2>
      <span className="page-note">
        {locale === 'en' ? `${String(BUSINESS_SCENARIO_CATEGORIES.length)} scenarios` : `${String(BUSINESS_SCENARIO_CATEGORIES.length)} 类经营场景`}
      </span>
    </div>
    <div className="sg-facet-row" role="group" aria-label={locale === 'en' ? 'Business scenario selector' : '首页经营场景选择'}>
      {BUSINESS_SCENARIO_CATEGORIES.map((category) => (
        <button
          key={category.id}
          type="button"
          className="sg-facet-chip"
          aria-pressed={category.id === activeScenario.id}
          onClick={() => setSelectedId(category.id)}>
          {locale === 'en' ? category.shortNameEn : category.nameZh}
        </button>
      ))}
    </div>
    <div className="suggestion-grid" role="group" aria-label={`${scenarioTitle} 细分入口`}>
      {focusAreas.map((focus) => {
        const focusTitle = locale === 'en' ? focus.nameEn : focus.nameZh
        const leadExpert = EXPERT_REGISTRY.experts.find((item) => item.id === focus.leadExpertId)
        const platformText = focus.platform === 'general'
          ? null
          : (locale === 'en' ? PLATFORM_LABEL_EN.get(focus.platform) : PLATFORM_LABEL_ZH.get(focus.platform)) ?? null
        const metaParts = [
          platformText,
          leadExpert === undefined ? null : (locale === 'en' ? `Lead: ${leadExpert.alias}` : `牵头专家：${leadExpert.alias}`),
        ].filter((part): part is string => part !== null)
        return (
          <button
            key={focus.subId}
            type="button"
            className="suggestion-card"
            aria-label={`${scenarioTitle} ${focusTitle}`}
            onClick={() => onSelectPrompt(buildScenarioPrompt(scenarioTitle, focus, locale))}>
            <span className="suggestion-icon" aria-hidden="true"><Icon name="compose" size={16} /></span>
            <span className="suggestion-copy">
              <strong>{focusTitle}</strong>
              {metaParts.length > 0 ? <span className="page-note">{metaParts.join(' · ')}</span> : null}
            </span>
          </button>
        )
      })}
    </div>
  </section>
}
