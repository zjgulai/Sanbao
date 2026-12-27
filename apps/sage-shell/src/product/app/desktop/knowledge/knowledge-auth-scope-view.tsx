/**
 * Wave R3 (Stitch 2.7 `app_42`): 知识中心 › 授权范围视图。
 *
 * Strictly consumes real `DesktopReadoutKnowledge` projections and `domain/knowledge-access.ts`
 * invariants: single-layer ownership (permissions never bubble upward), `sage_pack` read-only
 * guarantee, honest `'未知'` document counts for external connectors, real expert bindings from
 * `expertKnowledgeBindings`, and live citation-toggle / navigation actions. Zero mock data.
 */
import { useState, type ReactNode } from 'react'

import type { KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import type { DesktopKnowledgeBase, DesktopReadoutKnowledge } from '../client/client.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { InfoPopover, StatusDot, type StatusDotTone } from '../ui/atelier-primitives.js'
import { DESKTOP_COPY } from '../ui/copy-catalog.js'
import type { DesktopCopyCatalog } from '../ui/copy-catalog-en.js'
import { useDesktopCopy } from '../ui/i18n.js'
import { ownershipOf, accessTierText } from './knowledge-ownership-view.js'
import { OWNERSHIP_LABELS, RANGE_VALIDATION_LABELS } from './knowledge-scope-copy.js'

const OWNERSHIP_LAYERS: readonly KnowledgeOwnershipScope[] = [
  'personal',
  'org',
  'business_domain',
  'business_scenario',
  'company',
  'sage_pack',
]

function externalStatusTone(base: DesktopKnowledgeBase): StatusDotTone {
  const binding = base.mcpBinding
  if (binding === undefined) return 'warning'
  if (binding.connectorRemoved === true) return 'danger'
  const state = binding.sourceRange?.validationState
  if (state === 'verified') return 'success'
  if (state === 'inaccessible' || state === 'stale') return 'danger'
  if (state === 'unsupported') return 'warning'
  return 'neutral'
}

function expertDisplayLabel(expertId: string, fallbackDisplay: string): string {
  const expert = EXPERT_REGISTRY.experts.find((entry) => entry.id === expertId || entry.alias === expertId)
  if (expert !== undefined) return `${expert.alias} · ${expert.title}`
  return fallbackDisplay !== '' ? fallbackDisplay : expertId
}

function externalRangeStatusText(base: DesktopKnowledgeBase, copy: DesktopCopyCatalog = DESKTOP_COPY): string | null {
  if (base.kind !== 'mcp') return null
  const binding = base.mcpBinding
  if (binding === undefined) return '外部连接待核对'
  if (binding.connectorRemoved === true) return copy.knowledge.mcpDisconnected
  if (binding.sourceRange !== undefined) {
    return RANGE_VALIDATION_LABELS[binding.sourceRange.validationState] ?? binding.sourceRange.validationState
  }
  return '未声明范围'
}

export function KnowledgeAuthScopeView({
  readoutKnowledge,
  sessionRedactedCount = null,
  onToggleBaseCitation,
  onToggleAllCitations,
  onOpenBase,
}: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly sessionRedactedCount?: number | null
  readonly onToggleBaseCitation?: (baseId: string, nextEnabled: boolean) => void
  readonly onToggleAllCitations?: (nextEnabled: boolean) => Promise<void> | void
  readonly onOpenBase: (baseId: string) => void
}): ReactNode {
  const copy = useDesktopCopy()
  const [bulkBusy, setBulkBusy] = useState(false)
  const [layerFilter, setLayerFilter] = useState<'all' | KnowledgeOwnershipScope>('all')

  if (readoutKnowledge === undefined) {
    return <div className="empty-card"><p className="page-note" role="status">知识库授权范围尚未读取。</p></div>
  }
  if (readoutKnowledge.state === 'unavailable') {
    return <div className="empty-card"><p className="page-note" role="status" data-reason={readoutKnowledge.reason}>知识库暂时读不出来，这不代表没有授权配置。</p></div>
  }

  const bases = readoutKnowledge.bases
  const bindings = readoutKnowledge.expertKnowledgeBindings ?? []
  const allCitationPaused = bases.length > 0 && bases.every((base) => base.citationEnabled === false)
  const visibleBases = layerFilter === 'all' ? bases : bases.filter((base) => ownershipOf(base) === layerFilter)
  const layerCounts = bases.reduce<Record<KnowledgeOwnershipScope, number>>((acc, base) => {
    const layer = ownershipOf(base)
    acc[layer] += 1
    return acc
  }, { personal: 0, org: 0, business_domain: 0, business_scenario: 0, company: 0, sage_pack: 0 })
  const localCount = bases.filter((base) => base.kind !== 'mcp').length
  const mcpCount = bases.filter((base) => base.kind === 'mcp').length
  const enabledCount = bases.filter((base) => base.citationEnabled !== false).length
  const disabledCount = bases.length - enabledCount
  const attentionBases = bases.filter((base) => {
    if (base.kind !== 'mcp') return false
    const binding = base.mcpBinding
    if (binding === undefined) return true
    if (binding.connectorRemoved === true) return true
    return binding.sourceRange !== undefined && binding.sourceRange.validationState !== 'verified'
  })

  const runBulkToggle = async (): Promise<void> => {
    if (bulkBusy || onToggleAllCitations === undefined) return
    setBulkBusy(true)
    try {
      await onToggleAllCitations(allCitationPaused)
    } finally {
      setBulkBusy(false)
    }
  }

  return <div className="kb-auth-view" aria-label="知识库授权范围">
    <div className="kb-auth-header-bar" role="region" aria-label="权限隔离规则提示">
      <div className="kb-auth-header-title">
        <strong>六层归属权限矩阵</strong>
        <InfoPopover
          label="查看六层权限不向上冒规则"
          content="六层归属权限不向上冒：每座知识库仅归属单一层级，组织成员不会自动继承业务域或经营场景权限；交集命中无权资料时仅提示「有 1 条你无权查看的依据」，绝不透出正文片段。"
        />
      </div>
      {bases.length > 0 && onToggleAllCitations !== undefined
        ? <button type="button" className="text-button"
          aria-label={allCitationPaused ? '恢复全部引用' : '暂停全部引用'}
          title={allCitationPaused ? '恢复全部引用' : '暂停全部引用'}
          disabled={bulkBusy}
          onClick={() => { void runBulkToggle() }}>
          {bulkBusy ? '正在更新…' : allCitationPaused ? '恢复全部引用' : '暂停全部引用'}
        </button>
        : null}
    </div>

    <div className="kb-auth-redacted-bar" role="status">
      <StatusDot
        tone={sessionRedactedCount !== null && sessionRedactedCount > 0 ? 'warning' : 'neutral'}
        label={sessionRedactedCount !== null && sessionRedactedCount > 0
          ? <span data-redacted-count={String(sessionRedactedCount)}>
            {sessionRedactedCount === 1
              ? '有 1 条你无权查看的依据（当前会话命中 1 条无权查看的依据，仅报计数，绝不透出正文）。'
              : `已拦截，有 ${String(sessionRedactedCount)} 条你无权查看的依据（当前会话命中 ${String(sessionRedactedCount)} 条无权查看的依据，仅报计数，绝不透出正文）。`}
          </span>
          : sessionRedactedCount === 0
            ? <span data-redacted-count="0">当前会话未命中你无权查看的依据（0 条拦截）。</span>
            : <span data-redacted-count="inactive">当前未在活动会话中，暂无本次会话拦截计数。</span>}
      />
    </div>

    {bases.length === 0
      ? <div className="empty-card"><p className="page-note" role="status">当前还没有已登记的知识库；创建本地或外部知识库后，可在此统一核查层级权限与引用策略。</p></div>
      : <>
        <div className="sg-facet-row" role="group" aria-label="按六层归属筛选">
          <button type="button" className="sg-facet-chip" aria-pressed={layerFilter === 'all'}
            onClick={() => setLayerFilter('all')}>{`全部层级 · ${String(bases.length)}`}</button>
          {OWNERSHIP_LAYERS.map((layer) => (
            <button key={layer} type="button" className="sg-facet-chip"
              data-layer-summary={layer}
              aria-pressed={layerFilter === layer}
              onClick={() => setLayerFilter(layer)}>
              {`${OWNERSHIP_LABELS[layer]} · ${String(layerCounts[layer])}`}
            </button>
          ))}
        </div>
        <div className="kb-auth-table-wrap">
        <table className="kb-auth-table" aria-label="知识库授权范围矩阵">
          <thead>
            <tr>
              <th scope="col">知识库分区</th>
              <th scope="col">资料数</th>
              <th scope="col">已授权专家</th>
              <th scope="col">权限层级与引用策略</th>
              <th scope="col">最近更新</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {visibleBases.length === 0
              ? <tr><td colSpan={6}><p className="page-note">当前权限层级下暂无已登记的知识库。</p></td></tr>
              : visibleBases.map((base) => {
              const isMcp = base.kind === 'mcp'
              const layer = ownershipOf(base)
              const citationEnabled = base.citationEnabled !== false
              const baseBindings = bindings.filter((item) => item.baseId === base.baseId && item.enabled)
              const externalStatus = externalRangeStatusText(base, copy)
              return <tr key={base.baseId} data-auth-base-id={base.baseId} data-ownership-layer={layer}>
                <td>
                  <strong>{base.name}</strong>
                  <span className="kb-auth-meta-line">{`${OWNERSHIP_LABELS[layer]} · ${isMcp ? copy.knowledge.kindMcp : copy.knowledge.kindLocal}`}</span>
                </td>
                <td className="kb-auth-num" {...(isMcp ? { 'data-document-count': 'unknown' } : {})}>
                  {isMcp ? '未知' : `${String(base.documentCount)} 条`}
                </td>
                <td>
                  {baseBindings.length === 0
                    ? <span className="page-note">按对话显式带入</span>
                    : <div className="kb-auth-chips">
                      {baseBindings.map((binding) => (
                        <span key={`${binding.expertId}:${binding.baseId ?? ''}`} className="kb-auth-chip">
                          {expertDisplayLabel(binding.expertId, binding.displayName)}
                        </span>
                      ))}
                    </div>}
                </td>
                <td>
                  <div className="kb-auth-status-stack">
                    <StatusDot
                      tone={citationEnabled ? 'success' : 'warning'}
                      label={citationEnabled ? '对话自动引用' : '引用关闭态'}
                    />
                    <span className="kb-auth-tier-text">{accessTierText(base)}</span>
                    {externalStatus === null ? null : <StatusDot tone={externalStatusTone(base)} label={externalStatus} />}
                  </div>
                </td>
                <td className="kb-auth-num">{base.updatedAt}</td>
                <td>
                  <div className="kb-auth-actions">
                    {onToggleBaseCitation !== undefined
                      ? <button type="button" className="text-button"
                        aria-label={`${citationEnabled ? '暂停引用' : '开启引用'} ${base.name}`}
                        title={`${citationEnabled ? '暂停引用' : '开启引用'} ${base.name}`}
                        onClick={() => onToggleBaseCitation(base.baseId, !citationEnabled)}>
                        {citationEnabled ? '暂停引用' : '开启引用'}
                      </button>
                      : null}
                    <button type="button" className="text-button"
                      aria-label={`查看授权详情 ${base.name}`}
                      title={`查看授权详情 ${base.name}`}
                      onClick={() => onOpenBase(base.baseId)}>查看详情</button>
                  </div>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      </>}

    <div className="kb-auth-governance-grid">
      <section className="kb-auth-card" aria-label="全局脱敏与隔离规则">
        <h3>全局脱敏与隔离规则</h3>
        <ul className="kb-auth-rules-list">
          <li>六层单选归属不向上冒：个人、组织、业务域、经营场景、公司与 Sage 知识包各自独立判权。</li>
          <li>Sage 知识包（官方只读）恒定只读（可检索 · 可引用），企业补充制度与话术须落在「组织」层。</li>
          <li>跨层检索命中未授权文档时，仅统计拒绝条数，绝不在上下文或日志中透出原文摘录。</li>
        </ul>
      </section>
      <section className="kb-auth-card" aria-label="当前范围核查摘要">
        <h3>当前范围核查摘要</h3>
        <p className="page-note kb-auth-num">
          {`本地库 ${String(localCount)} 座 · 外部按需连接 ${String(mcpCount)} 座`}
        </p>
        <p className="page-note kb-auth-num">
          {`对话自动引用已开启 ${String(enabledCount)} 座 · 引用关闭态 ${String(disabledCount)} 座`}
        </p>
        {attentionBases.length === 0
          ? <p className="page-note">当前未发现连接断开或待重新校验的外部知识库。</p>
          : <ul className="kb-auth-attention-list">
            {attentionBases.map((base) => (
              <li key={base.baseId}>
                <span>{`${base.name}（${externalRangeStatusText(base, copy) ?? '待核查'}）`}</span>
                <button type="button" className="text-button" aria-label={`核查异常知识库 ${base.name}`}
                  title={`核查异常知识库 ${base.name}`}
                  onClick={() => onOpenBase(base.baseId)}>去核查</button>
              </li>
            ))}
          </ul>}
      </section>
    </div>
  </div>
}
