/** ADR-0449 (frame 03 → 04): start a matter from the home composer's first message.
 *
 * Two phases, because matter creation requires a human-visible confirmation card (Ticket 025):
 *   prepare(text)  → draft/create → draft/update(goal/deliverable/responsibility) → draft/prepare-confirm
 *   start(prepared) → draft/convert(card) → workspace/adopt{mode:'unassigned'} → matter/link + set-default → context/select
 *
 * Every step is an existing audited route; this module holds no authority and invents no id. A
 * refusal stops the chain and is reported by its own code. The implicit workspace is Sage's own
 * 「未关联工作区」 directory (frame 03 names that group in the sidebar). */
import type { ActionConfirmationCard } from '../../../../appservice/action-confirmations.js'
import type { KickoffPlan } from '../../../../appservice/contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

export const QUICK_START_FIELDS = {
  deliverable: '会话产出',
  responsibility: 'Sage 助手（自动）',
} as const

export type QuickStartPrepared = { readonly draftId: string, readonly goal: string, readonly card: ActionConfirmationCard }
export type QuickStartOutcome<T> = { readonly state: 'ok', readonly value: T } | { readonly state: 'refused', readonly step: string, readonly code: string }
/** User-edited confirm-card fields. When present they replace the QUICK_START_FIELDS defaults
 *  written at prepare time, and the confirmation must be re-fingerprinted before convert. */
export type QuickStartFieldOverrides = { readonly deliverable: string, readonly responsibility: string }
/** 帧 04 七段规划卡：模型草稿，确认前可编辑——绝不当作确定性规格渲染。 */
export type KickoffPlanState =
  | { readonly state: 'loading' }
  | { readonly state: 'read', readonly plan: KickoffPlan }
  | { readonly state: 'unavailable', readonly code: string }
/** The planner turn is a bounded agent run (main-side budget 90s); the generic 5s request
 *  timeout would cut every real plan off mid-turn, so this call carries its own ceiling. */
const KICKOFF_PLAN_TIMEOUT_MS = 100_000

async function post(path: string, body: Record<string, unknown>, timeoutMs = SAGE_REQUEST_TIMEOUT_MS): Promise<unknown> {
  try {
    const response = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
    })
    return await response.json().catch(() => undefined)
  } catch {
    return undefined
  }
}

function codeOf(value: unknown, fallback: string): string {
  return isRecord(value) && typeof value.code === 'string' && value.code !== '' ? value.code : fallback
}

export async function prepareQuickStart(text: string): Promise<QuickStartOutcome<QuickStartPrepared>> {
  const goal = text.trim()
  const created = await post('/.sage/draft/create', { rawInput: goal })
  const latest = isRecord(created) && created.state === 'unlocked' && Array.isArray(created.drafts) ? created.drafts.at(-1) : undefined
  const draftId = isRecord(latest) && typeof latest.draftId === 'string' && latest.draftId !== '' ? latest.draftId : null
  if (draftId === null) return { state: 'refused', step: 'draft/create', code: codeOf(created, 'draft-unavailable') }
  const updated = await post('/.sage/draft/update', { draftId, fields: { goal, ...QUICK_START_FIELDS } })
  if (!isRecord(updated) || updated.state !== 'unlocked') return { state: 'refused', step: 'draft/update', code: codeOf(updated, 'draft-unavailable') }
  const prepared = await post('/.sage/draft/prepare-confirm', { draftId })
  if (!isRecord(prepared) || prepared.state !== 'prepared' || !isRecord(prepared.card)
    || typeof prepared.card.confirmationId !== 'string' || prepared.card.confirmationId === '') {
    return { state: 'refused', step: 'draft/prepare-confirm', code: codeOf(prepared, 'confirmation-unavailable') }
  }
  return { state: 'ok', value: { draftId, goal, card: prepared.card as unknown as ActionConfirmationCard } }
}

/** 帧 04：为已准备好的草稿拉一次七段规划。denied/refused/unavailable 全部收成
 *  unavailable + 具名 code——规划是建议性的，任何失败都不阻塞确认卡本身。 */
export async function fetchKickoffPlan(draftId: string): Promise<KickoffPlanState> {
  const outcome = await post('/.sage/draft/kickoff-plan', { draftId }, KICKOFF_PLAN_TIMEOUT_MS)
  const plan = isRecord(outcome) && outcome.state === 'read' && isRecord(outcome.plan) ? outcome.plan : undefined
  const fields = ['goal', 'scope', 'deliverable', 'constraints', 'acceptance', 'capabilityGaps', 'executionPlan'] as const
  if (plan !== undefined && fields.every((field) => typeof plan[field] === 'string')) {
    return { state: 'read', plan: plan as unknown as KickoffPlan }
  }
  return { state: 'unavailable', code: codeOf(outcome, 'kickoff-plan-unavailable') }
}

export async function startQuickMatter(prepared: QuickStartPrepared, expectedContextGeneration: number, preferredWorkspaceRef?: string, fieldOverrides?: QuickStartFieldOverrides): Promise<QuickStartOutcome<{ readonly matterRef: string }>> {
  // The confirmation card is fingerprinted on the intent the convert will rebuild; edited fields
  // change that fingerprint, so the chain must re-write, re-prepare and spend the FRESH card —
  // the card the user saw described the old values and must not silently cover the new ones.
  let confirmationId = prepared.card.confirmationId
  if (fieldOverrides !== undefined) {
    const updated = await post('/.sage/draft/update', { draftId: prepared.draftId, fields: { deliverable: fieldOverrides.deliverable, responsibility: fieldOverrides.responsibility } })
    if (!isRecord(updated) || updated.state !== 'unlocked') {
      return { state: 'refused', step: 'draft/update', code: codeOf(updated, 'draft-unavailable') }
    }
    const reprepared = await post('/.sage/draft/prepare-confirm', { draftId: prepared.draftId })
    if (!isRecord(reprepared) || reprepared.state !== 'prepared' || !isRecord(reprepared.card)
      || typeof reprepared.card.confirmationId !== 'string' || reprepared.card.confirmationId === '') {
      return { state: 'refused', step: 'draft/prepare-confirm', code: codeOf(reprepared, 'confirmation-unavailable') }
    }
    confirmationId = reprepared.card.confirmationId
  }
  const converted = await post('/.sage/draft/convert', { draftId: prepared.draftId, confirmationId })
  if (!isRecord(converted) || converted.state !== 'converted' || typeof converted.matterRef !== 'string' || converted.matterRef === '') {
    return { state: 'refused', step: 'draft/convert', code: codeOf(converted, 'draft-unavailable') }
  }
  const matterRef = converted.matterRef
  // C1: a directory the user picked in the composer replaces the implicit 「未关联工作区」 —
  // the session's cwd is fixed at creation, so the choice must land before the first send.
  let workspaceRef: string
  if (preferredWorkspaceRef !== undefined && preferredWorkspaceRef !== '') {
    workspaceRef = preferredWorkspaceRef
  } else {
    const adopted = await post('/.sage/workspace/adopt', { mode: 'unassigned' })
    if (!isRecord(adopted) || adopted.state !== 'adopted' || typeof adopted.workspaceId !== 'string') {
      return { state: 'refused', step: 'workspace/adopt', code: codeOf(adopted, 'workspace-adoption-unavailable') }
    }
    workspaceRef = adopted.workspaceId
  }
  for (const action of ['link', 'set-default'] as const) {
    const linked = await post('/.sage/matter/link', { action, matterRef, workspaceRef })
    if (!isRecord(linked) || linked.state !== 'read') return { state: 'refused', step: `matter/link:${action}`, code: codeOf(linked, 'matter-link-unavailable') }
  }
  const selected = await post('/.sage/context/select', { matterId: matterRef, expectedContextGeneration })
  if (!isRecord(selected) || selected.state !== 'selected') return { state: 'refused', step: 'context/select', code: codeOf(selected, 'active-context-unavailable') }
  return { state: 'ok', value: { matterRef } }
}
