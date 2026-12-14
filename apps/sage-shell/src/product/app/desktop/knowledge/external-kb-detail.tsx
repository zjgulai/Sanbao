/** T-W2-03 (UI-05 / UI-06, Stitch 39 / 42): the external-connection knowledge detail.
 *
 * Ownership and range are orthogonal facts, never merged with the free-text usage protocol.
 * The document count is unknown for an external library — it must never read 0 or a tool count.
 * A removed connector keeps its failure reason instead of silently becoming a normal base.
 */
import { useState, type ReactNode } from 'react'

import type { DesktopKnowledgeBase } from '../client/client-readout-parsers.js'
import { ExternalKbScopeEdit } from './external-kb-scope-edit.js'
import { OWNERSHIP_LABELS, RANGE_VALIDATION_LABELS } from './knowledge-scope-copy.js'
import { ExternalQueryPreview } from './mcp-query-preview.js'
import { LifecycleBoundaryLegend, OperationReceiptPanel } from './operation-receipts-view.js'

const VALIDATION_LABELS: Readonly<Record<string, string>> = RANGE_VALIDATION_LABELS

export function ExternalKnowledgeBaseDetail({ base, onSaved }: { readonly base: DesktopKnowledgeBase, readonly onSaved?: () => void }): ReactNode {
  const [editing, setEditing] = useState(false)
  const binding = base.mcpBinding
  if (binding === undefined) return null
  const range = binding.sourceRange
  const removedReason = binding.connectorRemovedReason === undefined
    ? '连接已被删除'
    : binding.connectorRemovedReason === 'connector-removed' ? '连接已被删除' : binding.connectorRemovedReason
  return <section className="usage-card" aria-label="外部连接知识库详情">
    <header className="automation-runs-head">
      <h2>外部连接库</h2>
      <span className="sage-tone-badge" data-tone={binding.connectorRemoved === true ? 'danger' : 'success'}>
        {binding.connectorRemoved === true ? `连接已移除（${removedReason}）` : '已绑定'}
      </span>
    </header>
    <dl className="market-card-facts">
      <div><dt>连接器</dt><dd>{binding.mcpServerName}</dd></div>
      <div><dt>资料归属</dt><dd data-ownership-scope={binding.ownershipScope ?? 'personal'}>{OWNERSHIP_LABELS[binding.ownershipScope ?? 'personal']}</dd></div>
      <div><dt>资料范围</dt><dd data-range-mode={range?.rangeMode ?? 'unstated'}>
        {range === undefined
          ? '未声明'
          : range.rangeMode === 'entire_connection' ? '整个连接' : `指定文档或容器 · ${String(range.containerRefs.length)} 项`}
      </dd></div>
      {range !== undefined
        ? <div><dt>范围校验</dt><dd data-validation-state={range.validationState}><span className="sage-tone-badge" data-tone={range.validationState === 'verified' ? 'success' : range.validationState === 'stale' ? 'danger' : 'warning'}>{VALIDATION_LABELS[range.validationState] ?? range.validationState}</span></dd></div>
        : null}
      <div><dt>文档数</dt><dd data-document-count="unknown">未知</dd></div>
      <div><dt>状态</dt><dd>{binding.connectorRemoved === true ? `连接已移除（${removedReason}）` : '已绑定'}</dd></div>
      <div><dt>降级提示</dt><dd>{binding.unavailableFallbackText || '默认提示'}</dd></div>
    </dl>
    {range?.containerRefs.some((ref) => ref.isDynamicContainer) === true
      ? <p className="page-note">动态容器 · 按需查询，不自动同步。</p>
      : null}
    {binding.usageProtocol !== ''
      ? <details className="sage-tech-detail-flat" data-tech-detail="true">
        <summary>检索使用规程（不是范围隔离）</summary>
        <pre className="tool-result-text">{binding.usageProtocol}</pre>
      </details>
      : null}
    <p className="page-note">检索使用规程只影响提示词；范围隔离由服务端按资料范围执行。</p>
    <div className="knowledge-detail-actions">
      <button type="button" className="text-button" aria-label={`编辑归属与范围 ${base.name}`}
        onClick={() => setEditing(true)}>编辑归属与范围</button>
    </div>
    {editing
      ? <ExternalKbScopeEdit base={base} onClose={() => setEditing(false)} {...(onSaved === undefined ? {} : { onSaved })} />
      : null}
    <ExternalQueryPreview baseId={base.baseId} />
    <OperationReceiptPanel receipts={null} />
    <LifecycleBoundaryLegend />
  </section>
}
