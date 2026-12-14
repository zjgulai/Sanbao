import type { ReactNode } from 'react'

import { isMgtAdvisoryRef } from '../../../experts/mgt-advisory.js'
import { useDesktopCopy } from '../ui/i18n.js'

/**
 * ADR-0441 / B6 + CUX-09 (ADR-0585 §6 #1): the session header's state chip and optional MGT
 * advisory badge. Orchestration moved into the right-rail Progress tech-detail drawer, so the
 * top bar stays focused on title, expert/advisory state, and side-panel toggle.
 */
export function SessionHeaderState({ state, label, agentPreset }: {
  readonly state: string
  readonly label: string
  readonly agentPreset?: string | null
  readonly onOpenOrchestration?: () => void
}): ReactNode {
  const copy = useDesktopCopy()
  return <>
    <span className="session-state" data-session-state={state} role="status">{label}</span>
    {isMgtAdvisoryRef(agentPreset)
      ? <span className="session-state" data-mgt-advisory="true">{copy.experts.mgtAdvisoryBadge}</span>
      : null}
  </>
}
