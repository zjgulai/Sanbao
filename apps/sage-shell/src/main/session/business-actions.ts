/**
 * T-W6-01: the controlled chat business-action approval flow.
 *
 * A `DiagnosticAction` is a backend-issued declaration, not an instruction: the card's availability
 * is a fact, and the intent is a closed code-level whitelist (`BUSINESS_ACTION_INTENTS`). Clicking a
 * ready action mints one pending wait here; the existing approval route (`session/approval-answer`)
 * answers it through the same protected-effect admission, and the ActionDock renders it as the amber
 * 状态待核定 card. Nothing turns green before a real receipt exists:
 *
 * - no executor wired  -> receipt `unknown` (`business-action-executor-unavailable`), verify-only;
 * - executor throws     -> receipt `unknown`, verify-only;
 * - executor succeeds   -> receipt `effective` with its own `receiptId`;
 * - rejected            -> receipt `effective` with outcome `rejected`.
 *
 * The store is main-private and memory-bound: a pending wait is not a durable authorization, and a
 * restart honestly forgets it instead of reviving an old consent.
 */
import type {
  ApprovalAnswerOutcome,
  ApprovalCardView,
  ApprovalReceiptView,
} from '../../appservice/contracts.js'
import type { DiagnosticAction } from '../../domain/evo-contracts.js'
import {
  BUSINESS_ACTION_INTENTS,
  isBusinessActionIntent,
  parseDiagnosticAction,
} from '../../domain/evo-contracts.js'

const MAX_MATTERS = 8
const MAX_PENDING_PER_MATTER = 8
const MAX_RECEIPTS_PER_MATTER = 32
const MAX_MATTER_REF = 256

export type BusinessActionExecutorResult =
  | { readonly ok: true, readonly receiptId: string }
  | { readonly ok: false, readonly code: string }

export interface BusinessActionsDeps {
  readonly now: () => string
  readonly nextId: () => string
  /** The one execution port. Absent = honest unavailable: the action is recorded, never faked. */
  readonly invoke?: (action: DiagnosticAction, matterRef: string) => Promise<BusinessActionExecutorResult>
}

export interface BusinessActionsStore {
  readonly prepare: (input: { readonly matterRef: string, readonly action: unknown }) =>
    | { readonly state: 'prepared', readonly card: ApprovalCardView }
    | { readonly state: 'refused', readonly code: string }
  readonly list: (matterRef: string) => {
    readonly pending: readonly ApprovalCardView[]
    readonly receipts: readonly ApprovalReceiptView[]
  }
  readonly has: (matterRef: string, requestId: string) => boolean
  readonly answer: (input: {
    readonly matterRef: string
    readonly requestId: string
    readonly outcome: 'allowed-once' | 'rejected'
  }) => Promise<ApprovalAnswerOutcome>
}

interface PendingRecord {
  readonly card: ApprovalCardView
  readonly action: DiagnosticAction
}

interface MatterState {
  readonly pending: PendingRecord[]
  readonly receipts: ApprovalReceiptView[]
}

function boundedMatterRef(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && value.length <= MAX_MATTER_REF && !value.includes('\u0000')
    ? value
    : null
}

export function createBusinessActions(deps: BusinessActionsDeps): BusinessActionsStore {
  const matters = new Map<string, MatterState>()

  const stateOf = (matterRef: string): MatterState => {
    let state = matters.get(matterRef)
    if (state === undefined) {
      state = { pending: [], receipts: [] }
      matters.set(matterRef, state)
      while (matters.size > MAX_MATTERS) {
        const oldest = matters.keys().next().value as string
        matters.delete(oldest)
      }
    }
    return state
  }

  const receiptOf = (
    requestId: string,
    state: ApprovalReceiptView['state'],
    outcome: ApprovalReceiptView['outcome'],
    code: string | null,
    verifyOnly: boolean,
  ): ApprovalReceiptView => ({
    requestId,
    state,
    outcome,
    submittedAt: deps.now(),
    code,
    verifyOnly,
  })

  return {
    prepare(input) {
      const matterRef = boundedMatterRef(input.matterRef)
      if (matterRef === null) return { state: 'refused', code: 'business-action-invalid-matter' }
      const action = parseDiagnosticAction(input.action)
      if (action === null) return { state: 'refused', code: 'business-action-invalid-payload' }
      // Availability is a backend fact; the renderer may only dispatch the `ready` arm.
      if (action.availability !== 'ready') return { state: 'refused', code: 'business-action-unavailable' }
      if (!isBusinessActionIntent(action.intent)) {
        return { state: 'refused', code: 'business-action-intent-not-whitelisted' }
      }
      const state = stateOf(matterRef)
      if (state.pending.length >= MAX_PENDING_PER_MATTER) {
        return { state: 'refused', code: 'business-action-queue-full' }
      }
      // One live wait per (matter, actionId): a repeat click returns no second card.
      if (state.pending.some((entry) => entry.action.actionId === action.actionId)) {
        return { state: 'refused', code: 'business-action-already-pending' }
      }
      const requestId = `ba:${deps.nextId()}`.slice(0, 128)
      const descriptor = BUSINESS_ACTION_INTENTS[action.intent]
      const card: ApprovalCardView = {
        requestId,
        toolName: `business-action:${action.intent}`,
        callId: null,
        reason: null,
        withdrawable: false,
        raisedAt: deps.now(),
        businessAction: {
          actionId: action.actionId,
          intent: action.intent,
          label: action.label,
        },
        summary: {
          action: action.label.length > 0 ? action.label : descriptor.label,
          target: '',
          scope: '当前任务',
        },
      }
      state.pending.push({ card, action })
      return { state: 'prepared', card }
    },

    list(matterRef) {
      const state = matters.get(matterRef)
      if (state === undefined) return { pending: [], receipts: [] }
      return {
        pending: state.pending.map((entry) => entry.card),
        receipts: [...state.receipts],
      }
    },

    has(matterRef, requestId) {
      const state = matters.get(matterRef)
      return state !== undefined && state.pending.some((entry) => entry.card.requestId === requestId)
    },

    async answer(input) {
      const matterRef = boundedMatterRef(input.matterRef)
      if (matterRef === null) return { state: 'refused', code: 'business-action-invalid-matter' }
      const state = stateOf(matterRef)
      const recorded = state.receipts.find((receipt) => receipt.requestId === input.requestId)
      if (recorded !== undefined) return { state: 'recorded', receipt: recorded }
      const index = state.pending.findIndex((entry) => entry.card.requestId === input.requestId)
      if (index < 0) return { state: 'refused', code: 'business-action-not-pending' }
      const entry = state.pending[index]!

      let receipt: ApprovalReceiptView
      if (input.outcome === 'rejected') {
        receipt = receiptOf(entry.card.requestId, 'effective', 'rejected', null, false)
      } else if (deps.invoke === undefined) {
        // No execution port: the decision is recorded, but nothing may read as executed.
        receipt = receiptOf(entry.card.requestId, 'unknown', null, 'business-action-executor-unavailable', true)
      } else {
        try {
          const result = await deps.invoke(entry.action, matterRef)
          receipt = result.ok
            ? receiptOf(entry.card.requestId, 'effective', 'allowed-once', null, false)
            : receiptOf(entry.card.requestId, 'unknown', null, result.code, true)
        } catch {
          receipt = receiptOf(entry.card.requestId, 'unknown', null, 'business-action-executor-outcome-unknown', true)
        }
      }

      state.pending.splice(index, 1)
      state.receipts.push(receipt)
      while (state.receipts.length > MAX_RECEIPTS_PER_MATTER) state.receipts.shift()
      return { state: 'recorded', receipt }
    },
  }
}
