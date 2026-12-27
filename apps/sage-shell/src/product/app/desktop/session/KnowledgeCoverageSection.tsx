import type { ReactNode } from 'react'
import { InfoPopover } from '../ui/atelier-primitives.js'
import type {
  KnowledgeCoverageSummaryDTO,
  KnowledgeQueryState,
  KnowledgeQueryView,
  KnowledgeSkillView,
  KnowledgeSourceView,
} from '../../../../domain/evo-contracts.js'

export type {
  KnowledgeCoverageSummaryDTO,
  KnowledgeQueryState,
  KnowledgeQueryView,
  KnowledgeSkillView,
  KnowledgeSourceView,
}

/**
 * UI-10 (T-W3-03, Stitch A07): the knowledge-query process and coverage-gap section.
 *
 * Rendered inside the conversation process area as a flat technical detail block — zero outer
 * frame, a 2px left hairline — never as a nested card. It reports what actually happened:
 * queried library, hit / no-hit / partial / refused / timeout, dual-graded sources
 * (already-verified local source vs external link), and the skills that were really loaded.
 * An unknown fact stays unknown; nothing falls back silently to the whole workspace.
 */

/** The renderer view is the same DTO the tool-result projection carries (single home). */
export type KnowledgeCoverageView = KnowledgeCoverageSummaryDTO

const QUERY_STATE: Readonly<Record<KnowledgeQueryState, { readonly label: string; readonly tone: 'success' | 'muted' | 'warning' | 'danger' }>> = {
  hit: { label: '有命中', tone: 'success' },
  no_hit: { label: '无命中', tone: 'muted' },
  partial: { label: '部分结果', tone: 'warning' },
  refused: { label: '已拒绝', tone: 'danger' },
  timeout: { label: '超时', tone: 'danger' },
}

const SKILL_STATE: Readonly<Record<KnowledgeSkillView['state'], { readonly label: string; readonly tone: 'success' | 'neutral' | 'muted' }>> = {
  loaded: { label: '已加载', tone: 'success' },
  supplemented: { label: '专家按需补充', tone: 'neutral' },
  unknown: { label: '状态未知', tone: 'muted' },
}

function queryDetail(query: KnowledgeQueryView): string {
  if (query.detail !== undefined && query.detail.trim() !== '') return query.detail
  if (query.state === 'hit') {
    return query.hitCount === undefined ? '本地库 · 有命中' : `本地库 · 搜索命中 ${String(query.hitCount)} 条`
  }
  if (query.state === 'no_hit') return '已查询 · 无命中'
  if (query.state === 'partial') return '部分范围无权限 · 未完整纳入结论'
  if (query.state === 'refused') return '拒绝访问 · 未纳入结论'
  return '读取超时 · 未纳入结论'
}

export function KnowledgeCoverageSection({ coverage, onOpenExternal }: {
  readonly coverage: KnowledgeCoverageView
  readonly onOpenExternal?: (url: string) => void
}): ReactNode {
  const gap = coverage.queries.some((query) => query.state !== 'hit')
  const localSources = coverage.sources.filter((source) => source.kind === 'verified_local')
  const externalSources = coverage.sources.filter((source) => source.kind === 'external')
  const redactedCount = coverage.redactedCount ?? 0
  return <section className="knowledge-coverage sage-tech-detail-flat" data-node-kind="knowledge-coverage" aria-label="知识库查询过程与技能加载">
    <div className="knowledge-coverage-head">
      <span className="knowledge-coverage-title">{`本次检索与覆盖状态（已查 ${String(coverage.queries.length)} 项 · ${gap ? '存在覆盖缺口' : '覆盖完整'}）`}</span>
      {redactedCount > 0
        ? <span className="sage-tone-badge" data-tone="warning" data-redacted-count={String(redactedCount)}>
          {`已自动脱敏 ${String(redactedCount)} 处敏感信息`}
        </span>
        : null}
      <span className="knowledge-coverage-note">未静默回退全工作区</span>
    </div>
    {redactedCount > 0
      ? <div className="knowledge-coverage-privacy coverage-permission-bar" data-permission-intersection="true">
        <span>{`权限交集提示：有 ${String(redactedCount)} 条你无权查看的依据（仅报计数，不展示原文与来源）`}</span>
        <span className="sage-tone-badge" data-tone="neutral">六层归属权限不向上冒</span>
        <InfoPopover label="查看权限交集说明" content="系统按六层归属权限自动求交集，无权查看的依据仅保留脱敏计数，不展示原文、标题或来源路径。" />
      </div>
      : null}
    {coverage.queries.length === 0
      ? <p className="knowledge-query-empty">本次没有知识库查询记录。</p>
      : <div className="knowledge-coverage-grid">
        {coverage.queries.map((query) => {
          const state = QUERY_STATE[query.state]
          return <div className="knowledge-query" key={query.queryId} data-query-id={query.queryId} data-query-state={query.state}>
            <div className="knowledge-query-head">
              <span className="knowledge-query-label">{query.libraryLabel}</span>
              <span className="knowledge-query-state" data-tone={state.tone}>{state.label}</span>
            </div>
            <span className="knowledge-query-detail">{queryDetail(query)}</span>
          </div>
        })}
      </div>}
    <div className="knowledge-coverage-sources">
      <div className="knowledge-source-group" data-source-grade="verified_local">
        <span className="knowledge-source-label">{`已核验本地源（${String(localSources.length)}）`}</span>
        {localSources.length === 0
          ? <span className="knowledge-source-empty">无</span>
          : localSources.map((source) => <span className="knowledge-source" key={source.refId} data-source-kind="verified_local">{source.label}</span>)}
      </div>
      <div className="knowledge-source-group" data-source-grade="external">
        <span className="knowledge-source-label">{`外链（${String(externalSources.length)}）`}</span>
        {externalSources.length === 0
          ? <span className="knowledge-source-empty">无</span>
          : externalSources.map((source) => source.url === undefined
            ? <span className="knowledge-source" key={source.refId} data-source-kind="external">{source.label}</span>
            : <button type="button" className="knowledge-source knowledge-source-link" key={source.refId}
              data-source-kind="external"
              aria-label={`打开外链 ${source.label}`}
              onClick={onOpenExternal === undefined ? undefined : () => { onOpenExternal(source.url!) }}>
              {source.label}
            </button>)}
      </div>
    </div>
    <div className="knowledge-skills">
      <span className="knowledge-skills-label">技能实际加载：</span>
      {coverage.skills.length === 0
        ? <span className="knowledge-skill" data-skill-state="none">未补充技能</span>
        : coverage.skills.map((skill) => {
          const state = SKILL_STATE[skill.state]
          return <span className="knowledge-skill" key={skill.skillId} data-skill-state={skill.state} data-tone={state.tone}>
            {`${skill.label} · ${state.label}`}
          </span>
        })}
    </div>
  </section>
}
