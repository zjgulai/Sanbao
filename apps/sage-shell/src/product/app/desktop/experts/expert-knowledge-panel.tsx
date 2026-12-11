import { useState, type ReactNode } from 'react'

import { Button } from '../ui/button.js'

export interface ExpertKnowledgeBindingItem {
  readonly baseId: string
  readonly name: string
  readonly kind: 'local' | 'mcp'
  readonly role: 'primary' | 'secondary'
  readonly origin: 'recommended' | 'user'
  readonly enabled: boolean
  readonly configured: boolean
  readonly mountState?: 'mounted' | 'saved' | 'saved-no-tools' | 'unavailable'
  readonly toolCount?: number
}

export type ExpertKnowledgeBindingState = 'recommended_unconnected' | 'bound_unavailable' | 'bound_queryable'

/** T-W2-04 / UI-07 / WP8.3: the three binding states the expert page must keep apart. A disabled
 *  or unmounted binding is still bound — it is unavailable, not unbound. */
export function expertKnowledgeBindingState(item: ExpertKnowledgeBindingItem): ExpertKnowledgeBindingState {
  if (!item.configured) return item.origin === 'recommended' ? 'recommended_unconnected' : 'bound_unavailable'
  if (!item.enabled) return 'bound_unavailable'
  if (item.kind === 'mcp' && item.mountState !== 'mounted') return 'bound_unavailable'
  return 'bound_queryable'
}

export const EXPERT_KNOWLEDGE_STATE_LABEL: Readonly<Record<ExpertKnowledgeBindingState, string>> = {
  recommended_unconnected: '推荐未接入',
  bound_unavailable: '已绑定不可用',
  bound_queryable: '已绑定可查询',
}

export interface AvailableKnowledgeBaseOption {
  readonly baseId: string
  readonly name: string
  readonly kind: 'local' | 'mcp'
}

export interface ExpertKnowledgePanelProps {
  readonly expertId: string
  readonly bindings: readonly ExpertKnowledgeBindingItem[]
  readonly availableBases: readonly AvailableKnowledgeBaseOption[]
  readonly onToggleBinding: (baseId: string, enabled: boolean) => void
  readonly onAddBinding: (baseId: string, role: 'primary' | 'secondary') => void
  readonly onRemoveBinding: (baseId: string) => void
  readonly onOpenConnectorSetup?: (baseId: string) => void
  /** T-W2-04: per-base failure copy from the real save route. A key without an entry is clean. */
  readonly bindingErrors?: Readonly<Record<string, { readonly message: string; readonly code?: string }>>
}

function bindingStateLabel(item: ExpertKnowledgeBindingItem): string {
  if (!item.configured) return '未接入，前往连接器配置'
  if (item.kind === 'local') return '本地知识库'
  if (item.mountState === 'mounted') return `已挂载 · ${String(item.toolCount ?? 0)} 工具可用`
  if (item.mountState === 'saved') return '待重启生效'
  return '暂不可用'
}

export function ExpertKnowledgePanel({
  expertId,
  bindings,
  availableBases,
  onToggleBinding,
  onAddBinding,
  onRemoveBinding,
  onOpenConnectorSetup,
  bindingErrors = {},
}: ExpertKnowledgePanelProps): ReactNode {
  const unboundBases = availableBases.filter(
    (option) => !bindings.some((binding) => binding.baseId === option.baseId),
  )
  const [selectedBaseId, setSelectedBaseId] = useState(unboundBases[0]?.baseId ?? '')
  const [selectedRole, setSelectedRole] = useState<'primary' | 'secondary'>('secondary')

  const effectiveSelectedId = unboundBases.some((b) => b.baseId === selectedBaseId)
    ? selectedBaseId
    : (unboundBases[0]?.baseId ?? '')

  return <section className="sg-card-flush" aria-label={`个人岗位知识库 ${expertId}`}>
    <div className="sg-card-header">
      <div className="sg-card-header-text">
        <span className="sg-card-header-title">个人岗位知识库</span>
        <span className="sg-card-header-subtitle">对话与任务执行时优先参考已启用的专属资料；解绑仅解除关联，不删除知识库</span>
      </div>
    </div>

    {bindings.length === 0
      ? <p className="sg-inline-notice">当前专家暂未绑定专属知识库，可在下方从可用知识库添加。</p>
      : <ul className="sg-list">
        {bindings.map((item) => {
          const statusLabel = bindingStateLabel(item)
          const statusTone = !item.configured
            ? 'unconfigured'
            : item.kind === 'mcp' && item.mountState !== 'mounted'
              ? 'unmounted'
              : 'ready'

          const bindingState = expertKnowledgeBindingState(item)
          const error = bindingErrors[item.baseId]

          return <li key={item.baseId} className="matter-row" data-status={statusTone} data-kb-state={bindingState}>
            <label className="sg-checkbox">
              <input type="checkbox"
                data-base-id={item.baseId}
                checked={item.enabled}
                disabled={!item.configured}
                onChange={(event) => onToggleBinding(item.baseId, event.target.checked)} />
              <span className="sg-checkbox-box" />
              <span className="sg-checkbox-label">{item.name}</span>
            </label>

            <span className="sg-count-badge sg-count-badge-brand">
              {item.role === 'primary' ? '主绑定' : '协同'}
            </span>
            <span className="sg-count-badge sg-count-badge-brand">
              {item.origin === 'recommended' ? '推荐' : '自选'}
            </span>
            <span className="sg-tag" data-kb-state={bindingState}>{EXPERT_KNOWLEDGE_STATE_LABEL[bindingState]}</span>

            {!item.configured && onOpenConnectorSetup !== undefined
              ? <button type="button" className="sg-inline-notice-action"
                onClick={() => onOpenConnectorSetup(item.baseId)}>
                {statusLabel}
              </button>
              : <span className="sg-mcp-probe-meta" data-status={statusTone}>{statusLabel}</span>}

            {item.origin === 'user'
              ? <Button variant="ghost" data-remove-base-id={item.baseId}
                title="仅解除专家关联，不删除知识库"
                onClick={() => onRemoveBinding(item.baseId)}>移除</Button>
              : null}
            {error === undefined
              ? null
              : <p className="page-note" role="status" data-reason={error.code ?? 'knowledge-binding-failed'}>{error.message}</p>}
          </li>
        })}
      </ul>}

    {unboundBases.length > 0
      ? <div className="sg-dialog-actions expert-kb-add-row">
        <select className="sg-select" aria-label="选择知识库" value={effectiveSelectedId}
          onChange={(event) => setSelectedBaseId(event.target.value)}>
          {unboundBases.map((base) => (
            <option key={base.baseId} value={base.baseId}>
              {base.name} · {base.kind === 'mcp' ? '外部 MCP' : '本地库'}
            </option>
          ))}
        </select>
        <select className="sg-select" aria-label="绑定层级" value={selectedRole}
          onChange={(event) => setSelectedRole(event.target.value as 'primary' | 'secondary')}>
          <option value="secondary">协同参考</option>
          <option value="primary">主绑定</option>
        </select>
        <Button variant="secondary" disabled={effectiveSelectedId === ''}
          onClick={() => { if (effectiveSelectedId !== '') onAddBinding(effectiveSelectedId, selectedRole) }}>
          添加绑定
        </Button>
      </div>
      : null}
  </section>
}
