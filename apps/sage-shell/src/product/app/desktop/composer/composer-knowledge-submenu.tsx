import type { ReactNode } from 'react'

export interface ComposerKnowledgeItem {
  readonly baseId: string
  readonly name: string
  readonly kind: 'local' | 'mcp'
  readonly isExpertRecommended: boolean
  readonly selected: boolean
  readonly mountState?: 'mounted' | 'saved' | 'saved-no-tools' | 'unavailable'
  readonly toolCount?: number
}

export interface ComposerKnowledgeSubmenuProps {
  readonly activeExpertName: string | null
  readonly items: readonly ComposerKnowledgeItem[]
  readonly onToggleBase: (baseId: string, nextSelected: boolean) => void
}

function renderStatusHint(item: ComposerKnowledgeItem): ReactNode {
  if (item.kind === 'local') {
    return <span className="sg-mcp-probe-meta">本地</span>
  }
  if (item.mountState === 'mounted') {
    return <span className="sg-mcp-cred-badge" data-status="mounted">已挂载 · {String(item.toolCount ?? 0)} 工具</span>
  }
  const text = item.mountState === 'saved' ? '待重启生效' : '暂不可用'
  return <span className="sg-feature-gate-badge" data-status="unmounted">{text}</span>
}

export function ComposerKnowledgeSubmenu({
  activeExpertName,
  items,
  onToggleBase,
}: ComposerKnowledgeSubmenuProps): ReactNode {
  const expertDefaults = items.filter((item) => item.isExpertRecommended)
  const otherBases = items.filter((item) => !item.isExpertRecommended)

  const renderGroup = (title: string, rows: readonly ComposerKnowledgeItem[]): ReactNode => {
    if (rows.length === 0) return null
    return <div className="sg-mcp-v2">
      <div className="sidebar-label">{title}</div>
      {rows.map((item) => (
        <div key={item.baseId} className="sg-feature-gate-head">
          <label className="sg-checkbox">
            <input type="checkbox"
              data-base-id={item.baseId}
              checked={item.selected}
              onChange={(event) => onToggleBase(item.baseId, event.target.checked)} />
            <span className="sg-checkbox-box" />
            <span className="sg-checkbox-label">{item.name}</span>
          </label>
          {renderStatusHint(item)}
        </div>
      ))}
    </div>
  }

  return <div className="sg-mcp-v2" role="region" aria-label="选择本会话参考知识库">
    {items.length === 0
      ? <p className="sg-inline-notice">暂无可用知识库，请先在知识中心或连接器中创建。</p>
      : <>
        {renderGroup(
          activeExpertName !== null && activeExpertName !== ''
            ? `当前专家已绑定库 · ${activeExpertName}`
            : '当前专家已绑定库',
          expertDefaults,
        )}
        {renderGroup('其他可选知识库', otherBases)}
      </>}
  </div>
}
