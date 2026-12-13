import { useEffect, useState, type ReactNode } from 'react'

import { Icon } from '../ui/icons.js'
import type { ArtifactRailThreadSection } from './session-artifact-rail.js'

/**
 * CUX-07 + CUX-09 (ADR-0585 §6 #14): secondary collapsed container in the right rail's Progress
 * panel housing engineering/diagnostic sections (terminal, background jobs, run archive, orchestration).
 */

export interface SessionRailTechDetailProps {
  readonly sections: readonly ArtifactRailThreadSection[]
  readonly defaultOpen?: boolean
  readonly openTick?: number
}

export function SessionRailTechDetail({
  sections,
  defaultOpen = false,
  openTick = 0,
}: SessionRailTechDetailProps): ReactNode {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => {
    if (defaultOpen || openTick > 0) setOpen(true)
  }, [defaultOpen, openTick])

  if (sections.length === 0) return null

  return <details className="rail-thread-tool sage-tech-detail sage-tech-detail-flat"
    data-tech-detail="true"
    open={open}
    onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>
      <Icon name="right" size={12} />
      <span>技术详情</span>
      <span className="kb-engine-pill kb-engine-pill-num">{`（${String(sections.length)}）`}</span>
    </summary>
    <div className="sage-tech-detail-list">
      {sections.map((section) => <details key={section.id} className="rail-thread-tool sage-tech-section" data-tech-section={section.id}>
        <summary>{section.label}</summary>
        {section.content}
      </details>)}
    </div>
  </details>
}
