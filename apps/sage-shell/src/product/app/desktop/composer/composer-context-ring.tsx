import type { ReactNode } from 'react'

/** Figma composer binding row: the context-window usage readout as a ring, not text.
 *  Renders nothing without a real projection — absence never reads as 0%. */
export function ComposerContextRing({ pressureTokens, contextWindow }: {
  readonly pressureTokens: number | null
  readonly contextWindow: number | null
}): ReactNode {
  if (pressureTokens === null || contextWindow === null || contextWindow <= 0) return null
  const ratio = Math.min(1, Math.max(0, pressureTokens / contextWindow))
  const pct = Math.round(ratio * 100)
  const tone = pct >= 85 ? 'danger' : pct >= 60 ? 'warning' : 'accent'
  const radius = 7
  const circumference = 2 * Math.PI * radius
  const dash = circumference * ratio
  return <span className="context-ring" data-tone={tone} role="progressbar"
    aria-label={`上下文用量 ${String(pct)}%`}
    aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
    title={`上下文 ${String(pct)}%（${String(pressureTokens)} / ${String(contextWindow)} tokens）`}>
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="track" cx="9" cy="9" r={radius} fill="none" strokeWidth="2.5" />
      <circle className="fill" cx="9" cy="9" r={radius} fill="none" strokeWidth="2.5"
        strokeLinecap="round" strokeDasharray={`${String(dash)} ${String(circumference - dash)}`}
        transform="rotate(-90 9 9)" />
    </svg>
  </span>
}
