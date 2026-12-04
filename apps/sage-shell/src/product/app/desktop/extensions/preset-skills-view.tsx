/** Frame 43/45 + ADR-0491 D12: the skills tab lists Sage's own preset skills by business group
 *  as matrix cards; tapping a card opens a full-page detail showing only fields the repository
 *  actually holds (title, summary, SOP brief, experts). Fields the design draws but no data
 *  source carries (前置条件 / 需要的资料 / 产出 / 验收条件) are not rendered and not
 *  placeholdered (ADR-0448 D6). */
import type { ReactNode } from 'react'
import { presetSkillCatalog, type PresetSkill } from './preset-skills.js'
import { SKILL_SOP_BRIEFS } from '../../../experts/expert-skill-bundles.js'
import { ExtensionCard, ExtensionDetailShell } from './extension-items.js'

export function presetSkillMatchesQuery(skill: PresetSkill, q: string): boolean {
  return q === '' || skill.title.toLowerCase().includes(q) || skill.id.toLowerCase().includes(q)
    || skill.experts.some((e) => e.alias.toLowerCase().includes(q) || e.title.toLowerCase().includes(q))
}

export function PresetSkillGroups({ query, onOpen, onUseSkill }: {
  readonly query: string
  readonly onOpen: (skill: PresetSkill) => void
  readonly onUseSkill?: (skill: PresetSkill) => void
}): ReactNode {
  const catalog = presetSkillCatalog()
  const q = query.trim().toLowerCase()
  return <section className="preset-skills" aria-label="预置技能">
    <p className="page-note extensions-section-label">预置技能 · {catalog.total} 项 · 按业务组</p>
    {catalog.groups.map((group) => {
      const visible = group.skills.filter((skill) => presetSkillMatchesQuery(skill, q))
      if (visible.length === 0) return null
      return <section key={group.group} className="preset-skills-group" aria-label={group.group}>
        <h2>{group.group}<span className="extensions-count">{String(visible.length)}</span></h2>
        <div className="market-snapshot-grid" role="region" aria-label={`${group.group}技能`}>
          {visible.map((skill) => <ExtensionCard key={skill.id} id={skill.id} title={skill.title}
            badges={[
              { label: '预置', badge: 'origin' },
              ...(skill.hasSop ? [{ label: '有 SOP', badge: 'info' as const }] : []),
            ]}
            description={skill.summary}
            note={`用于 ${String(skill.experts.length)} 位专家`}
            onOpen={() => onOpen(skill)}>
            {onUseSkill !== undefined
              ? <button type="button" className="text-button" aria-label={`在对话中使用 ${skill.title}`} onClick={() => onUseSkill(skill)}>使用技能</button>
              : null}
          </ExtensionCard>)}
        </div>
      </section>
    })}
  </section>
}

export function PresetSkillDetail({ skill, onBack, onUseSkill }: {
  readonly skill: PresetSkill
  readonly onBack: () => void
  readonly onUseSkill?: (skill: PresetSkill) => void
}): ReactNode {
  const brief = SKILL_SOP_BRIEFS[skill.id]
  const sopText = brief?.sop ?? [
    `【技能名称】${skill.title}（${skill.id}）`,
    `【核心职责】${skill.summary ?? '提供该业务领域的标准化分析框架与执行步骤。'}`,
    `【所属业务域】${[...new Set(skill.experts.map((e) => e.group))].join('、') || '通用业务域'}`,
    `【协同数字员工】${skill.experts.map((e) => `${e.alias}（${e.title}）`).join('、')}`,
    `【调用方式】在会话输入框或点击上方「在对话中使用此技能」加载，自动注入对应分析维度与交付结构。`,
  ].join('\n')
  return <ExtensionDetailShell backLabel="技能" title={skill.title}
    meta={`预置 · ${skill.id}${skill.hasSop ? ' · 有 SOP' : ''}`}
    ariaLabel={`技能详情 ${skill.title}`} onBack={onBack}>
    <section className="extension-detail-section" aria-label="技能功能说明">
      <div className="partition-header">
        <h2>这个技能做什么</h2>
        {onUseSkill !== undefined
          ? <button type="button" className="primary-button" aria-label={`在对话中使用 ${skill.title}`} onClick={() => onUseSkill(skill)}>在对话中使用此技能</button>
          : null}
      </div>
      <p className="extension-detail-summary">{skill.summary ?? '提供该业务领域的标准化分析框架与执行步骤。'}</p>
    </section>
    <section className="extension-detail-section" aria-label="使用专家">
      <h2>使用专家 <span>{String(skill.experts.length)}</span></h2>
      <div className="review-experts">
        {skill.experts.map((e) => <span key={e.id} className="review-expert">{`${e.alias}（${e.title} · ${e.group}）`}</span>)}
      </div>
    </section>
    <section className="extension-detail-section" aria-label="SOP 简报">
      <h2>SOP 简报与执行方法</h2>
      <pre className="extension-sop-pre" aria-label="SOP 简报内容"><code>{sopText}</code></pre>
    </section>
  </ExtensionDetailShell>
}
