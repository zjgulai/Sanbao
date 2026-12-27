/** Frame 43/45 + ADR-0491 D12: the skills tab lists Sage's own preset skills by business group
 *  as matrix cards; tapping a card opens a full-page detail showing only fields the repository
 *  actually holds (title, summary, SOP brief, experts). Fields the design draws but no data
 *  source carries (前置条件 / 需要的资料 / 产出 / 验收条件) are not rendered and not
 *  placeholdered (ADR-0448 D6).
 *
 *  T-W2-04 (EVO-R049/R050/R051): a card speaks source and body availability in one metadata line;
 *  a declaration-only skill (no SKILL.md body) can never be labelled available and its use action
 *  stays disabled. The 45 drawer adds 「运行声明需要的能力（依赖）」 with honest ready / missing /
 *  pending / unverified states. Selecting a skill never claims it is loaded. */
import { useEffect, type ReactNode } from 'react'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopMcpServer } from './mcp-actions.js'
import { presetSkillCatalog, type PresetSkill } from './preset-skills.js'
import { buildPresetSkillDependencies, type PresetSkillDependencyModel } from './preset-skill-dependencies.js'
import {
  SKILL_VERIFICATION_LEVELS, verificationBadge, verificationLevelFor, type SkillVerificationLevel,
} from './preset-skill-verification.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { SKILL_SOP_BRIEFS } from '../../../experts/expert-skill-bundles.js'
import { StatusDot } from '../ui/atelier-primitives.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { isImeComposing } from '../ui/keyboard-guards.js'
import { ExtensionCard } from './extension-items.js'

const EXPERT_AVATAR_BY_ID: ReadonlyMap<string, string> = new Map(
  EXPERT_REGISTRY.experts.map((expert) => [expert.id, expert.avatar]),
)

export function presetSkillMatchesQuery(skill: PresetSkill, q: string): boolean {
  return q === '' || skill.title.toLowerCase().includes(q) || skill.id.toLowerCase().includes(q)
    || skill.experts.some((e) => e.alias.toLowerCase().includes(q) || e.title.toLowerCase().includes(q))
}

const BODY_NOTE = '仅声明 · 无正文'

function skillMetaLine(skill: PresetSkill): string {
  return `内置 · ${skill.purpose} · ${skill.hasBody ? '有正文' : BODY_NOTE} · 用于 ${String(skill.experts.length)} 位专家`
}

export function PresetSkillGroups({
  query,
  onOpen,
  onUseSkill,
  verificationLevels = SKILL_VERIFICATION_LEVELS,
  readoutKnowledge,
  mcpServers,
  mcpCatalogRead,
  onOpenConnectorSetup,
}: {
  readonly query: string
  readonly onOpen: (skill: PresetSkill) => void
  readonly onUseSkill?: (skill: PresetSkill) => void
  /** Ledger overrides for tests and for a future imported L3 ledger; unknown skills stay L0. */
  readonly verificationLevels?: Readonly<Record<string, SkillVerificationLevel>>
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly mcpServers?: readonly DesktopMcpServer[]
  readonly mcpCatalogRead?: boolean
  readonly onOpenConnectorSetup?: () => void
}): ReactNode {
  const catalog = presetSkillCatalog()
  const q = query.trim().toLowerCase()
  const checkDependencies = readoutKnowledge !== undefined || mcpCatalogRead === true
  return <section className="preset-skills" aria-label="预置技能">
    <p className="page-note extensions-section-label">预置技能 · {catalog.total} 项 · 内置来源 · 按业务组</p>
    {catalog.groups.map((group) => {
      const visible = group.skills.filter((skill) => presetSkillMatchesQuery(skill, q))
      if (visible.length === 0) return null
      return <section key={group.group} className="preset-skills-group" aria-label={group.group}>
        <h2>{group.group}<span className="extensions-count">{String(visible.length)}</span></h2>
        <div className="market-snapshot-grid" role="region" aria-label={`${group.group}技能`}>
          {visible.map((skill) => {
            const verified = verificationBadge(verificationLevelFor(skill.id, verificationLevels))
            const deps = checkDependencies
              ? buildPresetSkillDependencies(skill, {
                  ...(readoutKnowledge === undefined ? {} : { readoutKnowledge }),
                  ...(mcpServers === undefined ? {} : { mcpServers }),
                  ...(mcpCatalogRead === undefined ? {} : { mcpCatalogRead }),
                })
              : null
            return <ExtensionCard key={skill.id} id={skill.id} title={skill.title}
              badges={[
                { label: '预置', badge: 'origin' },
                ...(skill.hasSop ? [{ label: '有 SOP', badge: 'info' as const }] : []),
              ]}
              description={skill.summary}
              note={skillMetaLine(skill)}
              metaExtra={(
                <div className="preset-skill-seals-row">
                  <div className="preset-skill-seals" aria-label="归属专家">
                    {skill.experts.slice(0, 3).map((e) => {
                      const avatar = EXPERT_AVATAR_BY_ID.get(e.id)
                      return (
                        <ExpertPortrait
                          key={e.id}
                          expertId={e.id}
                          alias={e.alias}
                          {...(avatar === undefined ? {} : { fallbackUrl: avatar })}
                          size={24}
                        />
                      )
                    })}
                  </div>
                  {verified !== null ? (
                    <span data-skill-verified="L3">
                      <StatusDot tone="success" label={verified.label} />
                    </span>
                  ) : null}
                  {deps?.blocked === true ? <StatusDot tone="warning" label="依赖缺失" /> : null}
                </div>
              )}
              onOpen={() => onOpen(skill)}>
              {onUseSkill !== undefined
                ? skill.hasBody
                  ? <button type="button" className="text-button" aria-label={`在对话中使用 ${skill.title}`} onClick={() => onUseSkill(skill)}>使用技能</button>
                  : <button type="button" className="plugin-uninstall-locked ds1-solid-disabled" disabled aria-label={`${skill.title} 仅声明，无正文，不能使用`}
                    title="该技能只有声明与 SOP 简报，没有可加载的正文" data-skill-body="declaration-only">仅声明，无正文</button>
                : null}
              {deps?.blocked === true && onOpenConnectorSetup !== undefined
                ? <button type="button" className="sg-inline-notice-action" aria-label={`去连接器处理 ${skill.title} 依赖`}
                  onClick={onOpenConnectorSetup}>去连接器</button>
                : null}
            </ExtensionCard>
          })}
        </div>
      </section>
    })}
  </section>
}

function SkillDependencies({ model, onOpenConnectorSetup }: {
  readonly model: PresetSkillDependencyModel
  readonly onOpenConnectorSetup?: () => void
}): ReactNode {
  return <section className="extension-detail-section" aria-label="运行声明需要的能力">
    <h2>运行声明需要的能力（依赖）</h2>
    <p className="page-note">依赖是专家岗位的声明，不自动授予权限；必需项失败时不会静默隐藏。</p>
    <ul className="sg-list" data-skill-dependencies="declared">
      {model.items.map((item) => <li key={item.id} className="matter-row" data-dependency-kind={item.kind} data-dependency-state={item.state}>
        <span className="sg-count-badge sg-count-badge-brand">{item.kind === 'knowledge' ? '知识库' : item.kind === 'connector' ? '连接器' : '工具'}</span>
        <div><strong>{item.label}</strong><p>{item.detail}</p></div>
        <span className="sg-mcp-probe-meta" data-status={item.state}>{item.state === 'ready' ? '已就绪' : item.state === 'missing' ? '缺失阻塞' : item.state === 'pending' ? '待核对' : '未核验'}</span>
        {item.state === 'missing' && item.kind === 'connector' && onOpenConnectorSetup !== undefined
          ? <button type="button" className="sg-inline-notice-action" aria-label={`去连接器处理 ${item.label}`}
            onClick={onOpenConnectorSetup}>去连接器</button>
          : null}
      </li>)}
    </ul>
    {model.blocked
      ? <p className="sg-inline-notice" role="status" data-reason="skill-dependency-missing">有依赖缺失；选中该技能会保留选择并提示阻塞，不会静默换技能。</p>
      : null}
  </section>
}

export function PresetSkillDetail({ skill, onBack, onUseSkill, dependencies, onOpenConnectorSetup, verificationLevels = SKILL_VERIFICATION_LEVELS }: {
  readonly skill: PresetSkill
  readonly onBack: () => void
  readonly onUseSkill?: (skill: PresetSkill) => void
  readonly dependencies?: PresetSkillDependencyModel
  readonly onOpenConnectorSetup?: () => void
  /** Same ledger map as the card grid; only L3 renders 「已验证」. */
  readonly verificationLevels?: Readonly<Record<string, SkillVerificationLevel>>
}): ReactNode {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isImeComposing(event) && event.key === 'Escape') {
        event.preventDefault()
        onBack()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onBack])

  const brief = SKILL_SOP_BRIEFS[skill.id]
  const verified = verificationBadge(verificationLevelFor(skill.id, verificationLevels))
  const sopText = brief?.sop ?? [
    `【技能名称】${skill.title}（${skill.id}）`,
    `【核心职责】${skill.summary ?? '提供该业务领域的标准化分析框架与执行步骤。'}`,
    `【所属业务域】${[...new Set(skill.experts.map((e) => e.group))].join('、') || '通用业务域'}`,
    `【协同数字员工】${skill.experts.map((e) => `${e.alias}（${e.title}）`).join('、')}`,
    `【调用方式】在会话输入框或点击上方「在对话中使用此技能」加载，自动注入对应分析维度与交付结构。`,
  ].join('\n')
  return <>
    <div className="sage-drawer-scrim" aria-hidden="true" onClick={onBack} />
    <section className="plugin-drawer" role="dialog" aria-modal="true" aria-label="技能详情抽屉">
    <section className="plugin-drawer-body" aria-label={`技能详情 ${skill.title}`}>
      <header className="plugin-drawer-head">
        <div>
          <strong>{skill.title}</strong>
          <span className="page-note">{skillMetaLine(skill)}</span>
          {verified === null ? null : (
            <span data-skill-verified="L3">
              <StatusDot tone="success" label={verified.label} />
            </span>
          )}
        </div>
        <button type="button" className="text-button" aria-label="返回技能" title="返回技能列表" onClick={onBack}>返回技能</button>
      </header>
      <section className="extension-detail-section" aria-label="技能功能说明">
        <div className="partition-header">
          <h2>这个技能做什么</h2>
          {onUseSkill !== undefined
            ? skill.hasBody
              ? <button type="button" className="primary-button" aria-label={`在对话中使用 ${skill.title}`} onClick={() => onUseSkill(skill)}>在对话中使用此技能</button>
              : <button type="button" className="plugin-uninstall-locked ds1-solid-disabled" disabled
                aria-label={`${skill.title} 仅声明，无正文，不能使用`} data-skill-body="declaration-only"
                title="该技能只有声明与 SOP 简报，没有可加载的正文">仅声明，无正文</button>
            : null}
        </div>
        <p className="extension-detail-summary">{skill.summary ?? '提供该业务领域的标准化分析框架与执行步骤。'}</p>
      </section>
      <section className="extension-detail-section" aria-label="可用性与加载边界">
        <h2>可用性与加载边界</h2>
        <dl className="extension-facts">
          <div><dt>正文</dt><dd>{skill.hasBody ? '有正文，可加入本次请求' : BODY_NOTE}</dd></div>
          <div><dt>加载</dt><dd>已选择 ≠ 已加载；实际由专家在发送后按需加载</dd></div>
          <div><dt>来源</dt><dd>内置（随产品发布）</dd></div>
        </dl>
        {skill.hasBody ? null : <p className="sg-inline-notice" role="status" data-reason="skill-body-missing">该技能只有声明与 SOP 简报，没有可加载的正文，因此不提供「使用技能」。</p>}
      </section>
      {dependencies !== undefined
        ? <SkillDependencies model={dependencies} {...(onOpenConnectorSetup === undefined ? {} : { onOpenConnectorSetup })} />
        : null}
      <section className="extension-detail-section" aria-label="使用专家">
        <h2>使用专家 <span>{String(skill.experts.length)}</span></h2>
        <div className="review-experts">
          {skill.experts.map((e) => {
            const avatar = EXPERT_AVATAR_BY_ID.get(e.id)
            return (
              <span key={e.id} className="review-expert" title={`${e.title} · ${e.group}`}>
                <ExpertPortrait
                  expertId={e.id}
                  alias={e.alias}
                  {...(avatar === undefined ? {} : { fallbackUrl: avatar })}
                  size={24}
                />
                <span>{`${Array.from(e.alias)[0] ?? ''} · ${e.alias}`}</span>
              </span>
            )
          })}
        </div>
      </section>
      <section className="extension-detail-section" aria-label="SOP 简报">
        <h2>SOP 简报与执行方法</h2>
        <pre className="extension-sop-pre" aria-label="SOP 简报内容"><code>{sopText}</code></pre>
      </section>
    </section>
  </section>
  </>
}
