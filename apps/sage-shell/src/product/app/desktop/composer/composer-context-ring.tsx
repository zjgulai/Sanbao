import type { ReactNode } from 'react'

const DEFAULT_CONTEXT_WINDOW = 128_000
const COMPACT_EVENT_NAME = 'sage:context-compact-requested'

function formatTokensK(tokens: number): string {
  return `${String(Math.round(tokens / 1000))}K`
}

/** Wave D9.7 (ADR-0734): 14x14 pure-SVG context capacity ring (zero gradients).
 *  Renders nothing when pressureTokens is absent — absence never reads as 0%. */
export function ComposerContextRing({ pressureTokens, contextWindow, onCompact }: {
  readonly pressureTokens: number | null
  readonly contextWindow?: number | null
  readonly onCompact?: () => void
}): ReactNode {
  if (pressureTokens === null) return null
  const resolvedWindow = contextWindow !== null && contextWindow !== undefined && contextWindow > 0
    ? contextWindow
    : DEFAULT_CONTEXT_WINDOW
  const ratio = Math.min(1, Math.max(0, pressureTokens / resolvedWindow))
  const pct = Math.round(ratio * 100)
  const warn = pct >= 75
  const tone = warn ? 'warning' : 'brand'
  const strokeVar = warn ? 'var(--sage-warning)' : 'var(--sage-brand)'
  const radius = 5.5
  const circumference = 2 * Math.PI * radius
  const dash = circumference * ratio
  const label = `当前上下文 ${formatTokensK(pressureTokens)} / ${formatTokensK(resolvedWindow)} (${String(pct)}%)`
  const triggerCompact = (): void => {
    if (onCompact !== undefined) {
      onCompact()
      return
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(COMPACT_EVENT_NAME, { detail: { source: 'context-ring', pct } }))
    }
  }
  const ring = (
    <span className="context-ring" data-tone={tone} role="progressbar"
      aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      title={`${label}（${String(pressureTokens)} / ${String(resolvedWindow)} tokens）`}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle className="track" cx="7" cy="7" r={radius} fill="none" strokeWidth="2" />
        <circle className="fill" cx="7" cy="7" r={radius} fill="none" stroke={strokeVar} strokeWidth="2"
          strokeLinecap="round" strokeDasharray={`${String(dash)} ${String(circumference - dash)}`}
          transform="rotate(-90 7 7)" />
      </svg>
    </span>
  )
  if (!warn) return ring
  return (
    <span className="context-ring-wrap">
      {ring}
      <button type="button" className="context-ring-compact-btn" data-action="context-compact"
        aria-label="一键压缩省流" title="压缩当前上下文以释放窗口并节省额度" onClick={triggerCompact}>
        一键压缩省流
      </button>
    </span>
  )
}
