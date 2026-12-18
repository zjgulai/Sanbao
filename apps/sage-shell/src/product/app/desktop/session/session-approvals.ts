/** B03 extraction: the approval-domain wire types and their tolerant parser, split out of
 *  session.ts (800-line ceiling). Same degrade-don't-fail contract as the sibling parsers —
 *  a malformed lapsed/receipt/grant item lands in `partialWarning`, never fails the read. */
import { reference } from './session-parse.js'
import { isRecord } from '../../../../base/record.js'

export interface DesktopApprovalSummary {
  readonly action: string
  readonly target: string
  readonly scope: string
}

export interface DesktopApprovalCard {
  readonly requestId: string
  readonly toolName: string
  /** W8-B: the durable tool call this wait guards — the in-flow anchor. Null when the asker
   *  supplied none; the card then stays in the pending strip rather than guessing a position. */
  readonly callId: string | null
  readonly reason: string | null
  readonly withdrawable: boolean
  readonly turnTainted?: boolean
  readonly summary?: DesktopApprovalSummary
  /** T-W6-01: a locally minted chat business action. Present = the dock renders the amber
   *  状态待核定 card; the technical intent stays in the collapsed diagnostic. */
  readonly businessAction?: { readonly actionId: string, readonly intent: string, readonly label: string }
}
export interface DesktopApprovalLapsed extends DesktopApprovalCard {
  readonly lapse: 'stopped' | 'gone'
}
export interface DesktopApprovalReceipt {
  readonly requestId: string
  readonly state: 'accepted' | 'effective' | 'lapsed' | 'unknown' | 'pending_verification'
  readonly outcome: 'allowed-once' | 'rejected' | 'withdrawn' | null
  readonly submittedAt: string
  readonly code: string | null
  readonly verifyOnly: boolean
  readonly revisionId?: string | null
  /** B03: `grant` = a recorded grant auto-answered this wait (audit distinction); `remote-im` =
   *  a verified IM principal spent a single-use remote approval code (S054). */
  readonly via?: 'user' | 'grant' | 'remote-im'
}
export type DesktopApprovalGrantToolClass = 'readonly' | 'feedback' | 'write' | 'all'
const GRANT_TOOL_CLASSES = new Set<string>(['readonly', 'feedback', 'write', 'all'])

/** B03 / MKB-07: one grant scope the approval card can offer — mirrors the appservice contract. */
export interface DesktopApprovalGrantScope {
  readonly scope: 'matter' | 'workspace' | 'file' | 'connector'
  readonly ref: string
  readonly allowedOnce: boolean
  readonly expiresAt: string | null
  readonly toolClass?: DesktopApprovalGrantToolClass
}
/** B03 / MKB-07: one live grant as the revocation surface lists it. */
export interface DesktopApprovalGrant {
  readonly grantId: string
  readonly scope: 'matter' | 'workspace' | 'connector'
  readonly ref: string
  readonly allowedOnce: boolean
  readonly expiresAt: string | null
  readonly createdAt: string
  readonly toolClass?: DesktopApprovalGrantToolClass
}
export interface DesktopApprovals {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly pending: readonly DesktopApprovalCard[]
  readonly lapsed?: readonly DesktopApprovalLapsed[]
  readonly receipts?: readonly DesktopApprovalReceipt[]
  readonly activeGrants?: readonly DesktopApprovalGrant[]
  readonly partialWarning?: string | null
  readonly code: string | null
}

export function parseApprovals(input: unknown): DesktopApprovals | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.pending)) return null
  const pending: DesktopApprovalCard[] = []
  for (const card of input.pending) {
    if (!isRecord(card) || !reference(card.requestId) || !reference(card.toolName)
      || (card.reason !== null && card.reason !== undefined && typeof card.reason !== 'string')
      || typeof card.withdrawable !== 'boolean') return null
    let summary: DesktopApprovalSummary | undefined
    if (isRecord(card.summary)
      && typeof card.summary.action === 'string' && card.summary.action.length <= 120
      && typeof card.summary.target === 'string' && card.summary.target.length <= 120
      && typeof card.summary.scope === 'string' && card.summary.scope.length <= 120) {
      summary = { action: card.summary.action, target: card.summary.target, scope: card.summary.scope }
    }
    pending.push({
      requestId: card.requestId, toolName: card.toolName,
      callId: typeof card.callId === 'string' && card.callId !== '' ? card.callId : null,
      reason: typeof card.reason === 'string' ? card.reason : null, withdrawable: card.withdrawable,
      ...(card.turnTainted === true ? { turnTainted: true } : {}),
      ...(summary === undefined ? {} : { summary }),
      ...(isRecord(card.businessAction)
        && typeof card.businessAction.actionId === 'string' && card.businessAction.actionId !== ''
        && typeof card.businessAction.intent === 'string' && card.businessAction.intent !== ''
        && typeof card.businessAction.label === 'string'
        ? { businessAction: { actionId: card.businessAction.actionId, intent: card.businessAction.intent, label: card.businessAction.label } }
        : {}),
    })
  }
  const lapsed: DesktopApprovalLapsed[] = []
  const receipts: DesktopApprovalReceipt[] = []
  const warnings: string[] = []
  if (input.lapsed !== undefined) {
    if (!Array.isArray(input.lapsed)) warnings.push('lapsed-malformed')
    else for (const item of input.lapsed) {
      if (!isRecord(item) || !reference(item.requestId) || !reference(item.toolName)
        || (item.reason !== null && item.reason !== undefined && typeof item.reason !== 'string')
        || typeof item.withdrawable !== 'boolean'
        || (item.lapse !== 'stopped' && item.lapse !== 'gone')) warnings.push('lapsed-item-malformed')
      else lapsed.push({ requestId: item.requestId, toolName: item.toolName, callId: typeof item.callId === 'string' && item.callId !== '' ? item.callId : null, reason: typeof item.reason === 'string' ? item.reason : null, withdrawable: item.withdrawable, lapse: item.lapse })
    }
  }
  if (input.receipts !== undefined) {
    if (!Array.isArray(input.receipts)) warnings.push('receipts-malformed')
    else for (const item of input.receipts) {
      if (!isRecord(item) || !reference(item.requestId) || typeof item.submittedAt !== 'string'
        || (item.state !== 'accepted' && item.state !== 'effective' && item.state !== 'lapsed' && item.state !== 'unknown' && item.state !== 'pending_verification')
        || (item.outcome !== null && item.outcome !== undefined && item.outcome !== 'allowed-once' && item.outcome !== 'rejected' && item.outcome !== 'withdrawn')
        || (item.code !== null && item.code !== undefined && typeof item.code !== 'string')
        || typeof item.verifyOnly !== 'boolean') warnings.push('receipt-item-malformed')
      else receipts.push({ requestId: item.requestId, state: item.state, outcome: typeof item.outcome === 'string' ? item.outcome : null, submittedAt: item.submittedAt, code: typeof item.code === 'string' ? item.code : null, verifyOnly: item.verifyOnly, ...(typeof item.revisionId === 'string' && item.revisionId !== '' ? { revisionId: item.revisionId } : item.revisionId === null ? { revisionId: null } : {}), ...(item.via === 'grant' || item.via === 'remote-im' ? { via: item.via as 'grant' | 'remote-im' } : {}) })
    }
  }
  const grants: DesktopApprovalGrant[] = []
  if (input.activeGrants !== undefined) {
    if (!Array.isArray(input.activeGrants)) warnings.push('activeGrants-malformed')
    else for (const item of input.activeGrants) {
      if (!isRecord(item) || !reference(item.grantId) || typeof item.ref !== 'string' || item.ref === ''
        || (item.scope !== 'matter' && item.scope !== 'workspace' && item.scope !== 'connector')
        || typeof item.allowedOnce !== 'boolean'
        || (item.expiresAt !== null && typeof item.expiresAt !== 'string')
        || typeof item.createdAt !== 'string'
        || (item.toolClass !== undefined && (typeof item.toolClass !== 'string' || !GRANT_TOOL_CLASSES.has(item.toolClass)))) warnings.push('grant-item-malformed')
      else grants.push({
        grantId: item.grantId, scope: item.scope, ref: item.ref, allowedOnce: item.allowedOnce,
        expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : null, createdAt: item.createdAt,
        ...(typeof item.toolClass === 'string' ? { toolClass: item.toolClass as DesktopApprovalGrantToolClass } : {}),
      })
    }
  }
  return { state: input.state, pending, lapsed, receipts, ...(input.activeGrants === undefined ? {} : { activeGrants: grants }), partialWarning: warnings.length > 0 ? warnings.join(',') : null, code: typeof input.code === 'string' ? input.code : null }
}
