import type { ReactNode } from 'react'

import { getFeatureGate, type FeatureGateId, type FeatureGateState } from '../../../feature-gate.js'
import { Icon } from './icons.js'

const STATE_BADGE_LABELS: Readonly<Record<Exclude<FeatureGateState, 'wired'>, string>> = {
  'cloud-pending': '云端能力待接入',
  deferred: '后续版本开放',
  retired: '已下线',
}

export interface FeatureGateNoticeProps {
  readonly gateId: FeatureGateId
  readonly variant?: 'inline' | 'banner'
  readonly compact?: boolean
  readonly className?: string
}

/**
 * E2E-01 (ADR-0590): Shared honest status notice for Bucket B / D feature gates.
 *
 * Reads directly from `FEATURE_GATES` so unavailable cloud/deferred features always disclose their
 * exact boundary and local fallback without ad-hoc "coming soon" guesses.
 */
export function FeatureGateNotice({
  gateId,
  variant = 'banner',
  compact = false,
  className,
}: FeatureGateNoticeProps): ReactNode {
  const gate = getFeatureGate(gateId)
  if (gate.state === 'wired') return null

  const badge = STATE_BADGE_LABELS[gate.state]
  const classes = [
    'sg-feature-gate',
    `sg-feature-gate-${variant}`,
    ...(compact ? ['is-compact'] : []),
    ...(className === undefined || className === '' ? [] : [className]),
  ].join(' ')

  if (variant === 'inline') {
    return (
      <div
        className={classes}
        role="status"
        data-feature-gate-id={gate.id}
        data-feature-gate-state={gate.state}
        data-owner-adr={gate.ownerAdr}
      >
        <Icon name="info" size={14} />
        <span className="sg-feature-gate-badge">{badge}</span>
        <span className="sg-feature-gate-summary">
          {compact ? gate.honestSummary : `${gate.honestSummary} ${gate.fallbackGuidance}`}
        </span>
      </div>
    )
  }

  return (
    <aside
      className={classes}
      role="status"
      data-feature-gate-id={gate.id}
      data-feature-gate-state={gate.state}
      data-owner-adr={gate.ownerAdr}
    >
      <div className="sg-feature-gate-head">
        <span className="sg-feature-gate-title-row">
          <Icon name="info" size={16} />
          <strong className="sg-feature-gate-title">{gate.title}</strong>
        </span>
        <span className="sg-feature-gate-badge">{badge}</span>
      </div>
      <p className="sg-feature-gate-summary">{gate.honestSummary}</p>
      {compact || gate.fallbackGuidance === '' ? null : (
        <p className="sg-feature-gate-guidance">{gate.fallbackGuidance}</p>
      )}
    </aside>
  )
}
