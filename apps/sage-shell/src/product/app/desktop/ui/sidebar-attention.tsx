/**
 * CUX-15 (B5): sidebar 「等你处理 n」 aggregator view & per-matter attention badges.
 *
 * Reads `GET /.sage/attention` on structural `state` transitions (no standalone polling timer)
 * so 60s idle windows perform zero fetches and zero React re-renders. Hides the section completely
 * when `total === 0`.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import type { DesktopReadState } from '../session/session-controller.js'
import { Icon } from './icons.js'

export type DesktopAttentionKind = 'approval' | 'clarification' | 'failed'

export interface DesktopAttentionItem {
  readonly kind: DesktopAttentionKind
  readonly matterRef: string
  readonly matterTitle: string
  readonly requestId: string | null
  readonly label: string
  readonly updatedAt: string
}

export interface DesktopAttentionSummary {
  readonly state: 'read'
  readonly total: number
  readonly counts: {
    readonly approval: number
    readonly clarification: number
    readonly failed: number
  }
  readonly items: readonly DesktopAttentionItem[]
  readonly updatedAt: string
}

export const ATTENTION_BADGE_LABEL: Readonly<Record<DesktopAttentionKind, string>> = {
  approval: '待确认',
  clarification: '待回答',
  failed: '没有完成',
}

function parseAttentionSummary(value: unknown): DesktopAttentionSummary | null {
  if (!isRecord(value) || value.state !== 'read' || typeof value.total !== 'number' || !Array.isArray(value.items)) {
    return null
  }
  if (!isRecord(value.counts)
    || typeof value.counts.approval !== 'number'
    || typeof value.counts.clarification !== 'number'
    || typeof value.counts.failed !== 'number') {
    return null
  }
  const items: DesktopAttentionItem[] = []
  for (const raw of value.items) {
    if (!isRecord(raw)) return null
    if (raw.kind !== 'approval' && raw.kind !== 'clarification' && raw.kind !== 'failed') return null
    if (typeof raw.matterRef !== 'string' || raw.matterRef === '') return null
    if (typeof raw.matterTitle !== 'string' || typeof raw.label !== 'string') return null
    if (raw.requestId !== null && typeof raw.requestId !== 'string') return null
    if (typeof raw.updatedAt !== 'string') return null
    items.push({
      kind: raw.kind,
      matterRef: raw.matterRef,
      matterTitle: raw.matterTitle,
      requestId: raw.requestId,
      label: raw.label,
      updatedAt: raw.updatedAt,
    })
  }
  return {
    state: 'read',
    total: value.total,
    counts: {
      approval: value.counts.approval,
      clarification: value.counts.clarification,
      failed: value.counts.failed,
    },
    items,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
  }
}

export async function fetchDesktopAttention(): Promise<DesktopAttentionSummary | null> {
  if (typeof fetch !== 'function') return null
  try {
    const response = await fetch('/.sage/attention', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const body: unknown = await response.json()
    return parseAttentionSummary(body)
  } catch {
    return null
  }
}

function attentionTriggerKey(state: DesktopReadState, enabled: boolean): string | null {
  if (!enabled || state.kind !== 'read') return null
  const hasActiveMatter = state.matterList?.state === 'read' && state.matterList.items.some((item) => item.lifecycle === 'active')
  const hasPendingWait = (state.session?.approvals?.state === 'read' && state.session.approvals.pending.length > 0)
    || (state.session?.clarifications?.state === 'read' && state.session.clarifications.pending.length > 0)
  if (!hasActiveMatter && !hasPendingWait) return null
  const active = state.activeContext?.state === 'active' ? state.activeContext.matterId : ''
  const execution = state.session?.execution ?? ''
  const lastTurnEnd = state.session?.lastTurnEnd ?? ''
  const approvalsCount = state.session?.approvals?.state === 'read' ? state.session.approvals.pending.length : -1
  const clarificationsCount = state.session?.clarifications?.state === 'read' ? state.session.clarifications.pending.length : -1
  const matters = state.matterList?.state === 'read'
    ? `${String(state.matterList.counts.action)}:${String(state.matterList.counts.inProgress)}:${String(state.matterList.items.length)}:${state.matterList.items.slice(0, 8).map((item) => `${item.matterRef ?? ''}:${item.updatedAt}`).join(',')}`
    : ''
  return `${active}|${execution}|${lastTurnEnd}|${String(approvalsCount)}|${String(clarificationsCount)}|${matters}`
}

function attentionFingerprint(summary: DesktopAttentionSummary | null): string | null {
  if (summary === null) return null
  return JSON.stringify({ total: summary.total, counts: summary.counts, items: summary.items })
}

export function useDesktopAttention(state: DesktopReadState, enabled = true): DesktopAttentionSummary | null {
  const [summary, setSummary] = useState<DesktopAttentionSummary | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const fingerprintRef = useRef<string | null>(null)
  const triggerKey = attentionTriggerKey(state, enabled)

  useEffect(() => {
    const onDeepLink = () => setRefreshTick((tick) => tick + 1)
    window.addEventListener('sage:attention-deeplink', onDeepLink)
    return () => window.removeEventListener('sage:attention-deeplink', onDeepLink)
  }, [])

  useEffect(() => {
    if (triggerKey === null) {
      if (fingerprintRef.current !== null) {
        fingerprintRef.current = null
        setSummary(null)
      }
      return
    }
    let cancelled = false
    void fetchDesktopAttention().then((next) => {
      if (cancelled) return
      const nextFp = attentionFingerprint(next)
      if (nextFp === fingerprintRef.current) return
      fingerprintRef.current = nextFp
      setSummary(next)
    })
    return () => { cancelled = true }
  }, [triggerKey, refreshTick])

  return summary
}

export function attentionBadgeForMatter(
  summary: DesktopAttentionSummary | null | undefined,
  matterRef: string | null,
): { readonly kind: DesktopAttentionKind; readonly label: string } | null {
  if (summary === null || summary === undefined || matterRef === null) return null
  const match = summary.items.find((item) => item.matterRef === matterRef)
  return match === undefined ? null : { kind: match.kind, label: ATTENTION_BADGE_LABEL[match.kind] }
}

export function SidebarAttention({ summary, onSelectItem }: {
  readonly summary: DesktopAttentionSummary | null | undefined
  readonly onSelectItem: (item: DesktopAttentionItem) => void
}): ReactNode {
  const [expanded, setExpanded] = useState(true)
  if (summary === null || summary === undefined || summary.total === 0) return null
  return <section className="sidebar-attention" aria-label="等你处理">
    <button type="button" className="sidebar-attention-header" aria-expanded={expanded}
      onClick={() => setExpanded((cur) => !cur)}>
      <span className="sidebar-attention-title"><Icon name="bell" size={16} />等你处理</span>
      <span className="sidebar-badge" aria-label={`等你处理 ${String(summary.total)} 项`}>{summary.total}</span>
    </button>
    {expanded
      ? <div className="sidebar-attention-list" role="list" aria-label="等你处理列表">
        {summary.items.map((item, idx) => <button type="button" key={`${item.kind}:${item.matterRef}:${item.requestId ?? String(idx)}`}
          className="sidebar-attention-item"
          data-attention-kind={item.kind}
          role="listitem"
          aria-label={`${ATTENTION_BADGE_LABEL[item.kind]} · ${item.matterTitle} · ${item.label}`}
          onClick={() => onSelectItem(item)}>
          <span className="sidebar-attention-badge" data-attention-kind={item.kind}>{ATTENTION_BADGE_LABEL[item.kind]}</span>
          <span className="sidebar-attention-matter">{item.matterTitle}</span>
          <small className="sidebar-attention-note">{item.label}</small>
        </button>)}
      </div>
      : null}
  </section>
}
