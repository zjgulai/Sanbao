import { useState, type ReactNode } from 'react'
import { DomainSourcesPanel, type DomainSourceWorkspaceOption } from './domain-sources-panel.js'
import type { DesktopDomain, DesktopDomainTicket } from '../lifecycle-actions.js'
import { writeDesktopDomainTicket } from '../lifecycle-actions.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { EXPERT_REGISTRY } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import { formatRelativeTime } from '../ui/relative-time.js'

/** T9: the domain Ticket list + minimal detail, living inside the Automation
 *  page (Panel 是 NotificationCenter；工单详情归属 Automation/Orchestration).
 *
 *  The list is the `domain` state slot — the same read the NotificationCenter
 *  card decided over, so the two surfaces can never disagree. `ended` rows show
 *  their named reason; a retryable end (`failed`/`executor-unbound`) offers
 *  re-confirm, the same rule main's engine enforces. */

const STATE_COPY: Record<DesktopDomainTicket['state'], string> = {
  pending: '待确认',
  confirmed: '已确认',
  running: '派发中',
  ended: '已结束',
}

const END_REASON_COPY: Record<NonNullable<DesktopDomainTicket['endReason']>, string> = {
  succeeded: '执行成功',
  failed: '执行失败',
  rejected: '已驳回',
  'executor-unbound': '执行器未绑定',
}

function ticketStateTone(
  state: DesktopDomainTicket['state'],
  endReason: DesktopDomainTicket['endReason'],
): 'success' | 'warning' | 'danger' | 'brand' | 'neutral' {
  if (state === 'pending') return 'warning'
  if (state === 'confirmed' || state === 'running') return 'brand'
  if (endReason === 'succeeded') return 'success'
  if (endReason === 'failed' || endReason === 'rejected' || endReason === 'executor-unbound') return 'danger'
  return 'neutral'
}

/** T15b: the Executor the Ticket's Mandate declares — a preset id resolves to
 *  its expert alias when the registry knows it; a workspace-only binding shows
 *  the deployment default; no workspace is the honest unbound. The wire record
 *  is an open object, so the reads stay defensive. */
function executorLabel(scope: DesktopDomainTicket['mandate']['scope']): string {
  const workspaceRoot = scope['workspaceRoot']
  const expertRef = scope['expertRef']
  if (typeof expertRef === 'string' && expertRef !== '') {
    const alias = Object.entries(EXPERT_PRESET_BUNDLES).find(([, bundle]) => bundle.presetId === expertRef)?.[0]
    const expert = alias === undefined ? undefined : EXPERT_REGISTRY.experts.find((entry) => entry.id === alias)
    return expert === undefined ? expertRef : `${expert.alias}（${expertRef}）`
  }
  return typeof workspaceRoot === 'string' && workspaceRoot !== '' ? '默认专家' : '未绑定'
}

export function DomainTicketsPanel({ domain, workspaces, onChanged }: {
  /** `state.domain`; undefined keeps the slot hidden like the schedule slot. */
  readonly domain?: DesktopDomain
  readonly workspaces?: readonly DomainSourceWorkspaceOption[] | undefined
  readonly onChanged?: (() => void | Promise<void>) | undefined
}): ReactNode {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  if (domain === undefined) return null
  const decide = async (ticket: DesktopDomainTicket, action: 'confirm' | 'reject'): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNote('')
    try {
      const outcome = await writeDesktopDomainTicket(ticket.ticketId, action)
      if (outcome.kind === 'saved') {
        await onChanged?.()
        setNote(action === 'confirm' ? '已确认执行。' : '已驳回。')
      } else if (outcome.kind === 'refused') {
        setNote(explainRefusal('处理没成功', outcome.code))
      } else {
        setNote('处理没成功，请重试。')
      }
    } finally {
      setBusy(false)
    }
  }
  return <section className="usage-card" aria-label="自动触发工单">
    <header className="automation-runs-head">
      <h2>自动触发工单</h2>
      {domain.state === 'read' ? (
        <span className="sage-tone-badge" data-tone="neutral">
          {`${String(domain.tickets.length)} 条工单 · ${String(domain.sources.length)} 个来源`}
        </span>
      ) : null}
    </header>
    {domain.state === 'unavailable'
      ? <p className="page-note" role="status" data-reason={domain.reason}>工单列表没加载出来，请重试。</p>
      : <>
        <DomainSourcesPanel sources={domain.sources} workspaces={workspaces} onChanged={onChanged} />
        {domain.tickets.length === 0
          ? <p className="page-note" role="status">还没有工单：被接受的 Trigger 会在通知中心产生待办卡，并在这里留档。</p>
          : <ul className="workspace-list" aria-label="工单列表">
            {domain.tickets.map((ticket) => {
              const open = expanded === ticket.ticketId
              const retryable = ticket.state === 'ended' && (ticket.endReason === 'failed' || ticket.endReason === 'executor-unbound')
              return <li key={ticket.ticketId} className="matter-row" data-ticket-state={ticket.state}>
                <strong>{ticket.summary}</strong>
                <span className="sage-tone-badge" data-tone={ticketStateTone(ticket.state, ticket.endReason)}>
                  {STATE_COPY[ticket.state]}{ticket.endReason === null ? '' : ` · ${END_REASON_COPY[ticket.endReason]}`}
                </span>
                <small>{ticket.instruction.slice(0, 140)}</small>
                <div className="page-tools">
                  <button type="button" className="text-button" aria-label={`工单详情 ${ticket.summary}`}
                    onClick={() => setExpanded(open ? null : ticket.ticketId)}>{open ? '收起' : '详情'}</button>
                  {ticket.state === 'pending'
                    ? <>
                      <button type="button" className="primary-button" aria-label={`确认工单 ${ticket.summary}`} disabled={busy}
                        onClick={() => { void decide(ticket, 'confirm') }}>确认执行</button>
                      <button type="button" className="text-button" aria-label={`驳回工单 ${ticket.summary}`} disabled={busy}
                        onClick={() => { void decide(ticket, 'reject') }}>驳回</button>
                    </>
                    : retryable
                      ? <button type="button" className="text-button" aria-label={`重试工单 ${ticket.summary}`} disabled={busy}
                        onClick={() => { void decide(ticket, 'confirm') }}>重新派发</button>
                      : null}
                </div>
                {open
                  ? <dl className="market-card-facts">
                    <div><dt>工单号</dt><dd>{ticket.ticketId}</dd></div>
                    <div><dt>线程</dt><dd>{ticket.threadKey}</dd></div>
                    <div><dt>策略版本</dt><dd>{ticket.mandate.policyVersion}</dd></div>
                    <div><dt>命中规则</dt><dd>{ticket.mandate.matchedRules.join('、')}</dd></div>
                    <div><dt>授权时间</dt><dd>{formatRelativeTime(ticket.mandate.grantedAt) ?? ticket.mandate.grantedAt}</dd></div>
                    <div><dt>关联事件</dt><dd>{String(ticket.triggerKeys.length)}</dd></div>
                    {ticket.lastDispatch === null ? null
                      : <div><dt>上次派发</dt><dd>{ticket.lastDispatch.code ?? 'ok'}</dd></div>}
                    <div><dt>执行器</dt><dd>{executorLabel(ticket.mandate.scope)}</dd></div>
                  </dl>
                  : null}
              </li>
            })}
          </ul>}
        {note === '' ? null : <p className="page-note" role="status">{note}</p>}
      </>}
  </section>
}
