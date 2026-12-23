/**
 * ADR-0709 (SANBAO-46): one ownership layer section in the knowledge centre.
 *
 * Kept in its own file under `knowledge/` so `observed-pages.tsx` stays under its line cap and
 * the single-player collapsed org/company layers have a dedicated, testable component. When
 * `collapsible` is true the section header toggles the layer body (`hidden` while collapsed),
 * while the section itself stays in the DOM so layer filters and counts remain stable.
 */
import { useState, type ReactNode } from 'react'

import type { KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import type { DesktopKnowledgeBase } from '../client/client.js'
import { OWNERSHIP_LABELS } from './knowledge-scope-copy.js'

export function KnowledgeLayerSection({
  layer,
  bases,
  hint,
  renderBase,
  collapsible = false,
  forceExpanded = false,
}: {
  readonly layer: KnowledgeOwnershipScope
  readonly bases: readonly DesktopKnowledgeBase[]
  readonly hint: string
  readonly renderBase: (base: DesktopKnowledgeBase) => ReactNode
  readonly collapsible?: boolean
  readonly forceExpanded?: boolean
}): ReactNode {
  const [expanded, setExpanded] = useState(false)
  const visible = !collapsible || expanded || forceExpanded
  const label = OWNERSHIP_LABELS[layer]
  const bodyId = `kb-ownership-layer-${layer}`
  const body = bases.length === 0
    ? <p className="page-note">暂无</p>
    : <ul className="knowledge-bases">{bases.map((base) => renderBase(base))}</ul>
  const showToggle = collapsible && !forceExpanded
  return <section className="partition-group" data-ownership-layer={layer}
    data-collapsed={collapsible && !visible ? 'true' : 'false'}
    aria-label={`${label}知识库`}>
    <h2 className="partition-group-title">
      {showToggle
        ? <button type="button" className="text-button kb-layer-toggle"
            aria-expanded={visible} aria-controls={bodyId}
            aria-label={`${visible ? '折叠' : '展开'}${label}知识库`}
            onClick={() => setExpanded((open) => !open)}>
            {label}
            <span className="partition-group-count">{String(bases.length)}</span>
          </button>
        : <>
            {label}
            <span className="partition-group-count">{String(bases.length)}</span>
          </>}
      <small className="kb-layer-hint">{hint}</small>
    </h2>
    {collapsible
      ? <div id={bodyId} data-layer-body={layer} hidden={!visible}>{body}</div>
      : body}
  </section>
}
