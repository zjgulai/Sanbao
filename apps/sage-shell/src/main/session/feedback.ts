import { randomUUID } from "node:crypto"
import { existsSync, readFileSync, renameSync } from "node:fs"
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
/** Ticket 048 (US-223/224): the feedback entry — user text + structured diagnostics only.
 *
 * The rules the ticket names:
 *
 * - **The payload is exactly the user's text plus structured diagnostics** (`code` / `stage` /
 *   `correlation`): nothing is ever attached automatically — this store reads no log, no stack,
 *   no machine path, no credential (its only inputs are the request and the injected sink). The
 *   payload's key set is asserted by the spec, so an added field cannot ride along silently.
 * - **The receipt distinguishes 已接收 from 结果未知** (US-224): a confirmed hand-over is
 *   `accepted`; a sink failure/unreadable ack is `unknown` (recorded, verify-only); a named sink
 *   refusal is `refused`. There is NO remote sink in production today — the port stays unwired
 *   and answers a named 缺项 instead of pretending a submission.
 * - **Unknown never resubmits** (US-224): `verify` returns the recorded receipt for the SAME
 *   requestId and dispatches nothing; a duplicate click on 核对 cannot reach the sink again.
 * - No log upload, no crash auto-report, no ticket-system integration (ticket boundary).
 */
import type { FeedbackReceiptView, FeedbackStatus } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'

/** The sink port: a Sage-side dependency (the future feedback destination), never a bridge call. */
export type FeedbackSink = (payload: FeedbackPayload) => unknown | Promise<unknown>

export interface FeedbackDiagnostics {
  readonly code: string | null
  readonly stage: string | null
  readonly correlation: string | null
}

export interface FeedbackPayload {
  readonly requestId: string
  readonly at: string
  readonly text: string
  readonly diagnostics: FeedbackDiagnostics
}

export interface FeedbackDeps {
  readonly filePath?: string
  /** Production wires a local file sink when filePath is given; absent sink + absent filePath stays unavailable. */
  readonly sink?: FeedbackSink
  readonly now: () => string
  readonly nextId: () => string
}

export interface FeedbackStore {
  readonly submit: (input: { readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }) => Promise<FeedbackReceiptView>
  readonly verify: (input: { readonly requestId: string }) => Promise<FeedbackReceiptView>
  readonly status: () => FeedbackStatus
}

const MAX_TEXT = 4000
const MAX_FIELD = 128
const MAX_RECEIPTS = 16

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max && !value.includes('\u0000')
    ? value
    : null
}

export function createFeedback(deps: FeedbackDeps): FeedbackStore {
  const receipts: FeedbackReceiptView[] = []
  const submissions: FeedbackPayload[] = []
  if (deps.filePath !== undefined && existsSync(deps.filePath)) {
    try {
      const raw = readFileSync(deps.filePath)
      const text = raw.toString('utf8')
      if (Buffer.from(text, 'utf8').equals(raw)) {
        const parsed: unknown = JSON.parse(text)
        if (isRecord(parsed)) {
          if (Array.isArray(parsed.receipts)) {
            for (const r of parsed.receipts as FeedbackReceiptView[]) {
              if (r && typeof r.state === 'string') receipts.push(r)
            }
          }
          if (Array.isArray(parsed.submissions)) {
            for (const s of parsed.submissions as FeedbackPayload[]) {
              if (s && typeof s.requestId === 'string') submissions.push(s)
            }
          }
        }
      }
    } catch {
      try { renameSync(deps.filePath, `${deps.filePath}.corrupt-${randomUUID()}`) } catch {}
    }
  }
  const persist = (): boolean => {
    if (deps.filePath === undefined) return true
    return writeAtomicJson0600(deps.filePath, { schemaVersion: 1, receipts, submissions }).ok
  }
  const effectiveSink: FeedbackSink | undefined = deps.sink ?? (deps.filePath === undefined ? undefined : (payload: FeedbackPayload) => {
    submissions.push(payload)
    while (submissions.length > MAX_RECEIPTS) submissions.shift()
    return { ok: true }
  })

  return {
    async submit(input) {
      const text = typeof input.text === 'string' ? input.text.trim() : ''
      if (text === '' || text.length > MAX_TEXT) {
        return { state: 'refused', requestId: null, at: null, code: 'feedback-text-invalid' }
      }
      const code = input.code === undefined ? null : bounded(input.code, MAX_FIELD)
      const stage = input.stage === undefined ? null : bounded(input.stage, MAX_FIELD)
      const correlation = input.correlation === undefined ? null : bounded(input.correlation, MAX_FIELD)
      if ((input.code !== undefined && code === null) || (input.stage !== undefined && stage === null) || (input.correlation !== undefined && correlation === null)) {
        return { state: 'refused', requestId: null, at: null, code: 'feedback-diagnostics-invalid' }
      }
      if (effectiveSink === undefined) {
        // The missing destination is a named 未就绪 — nothing was submitted, nothing is recorded.
        return { state: 'unavailable', requestId: null, at: null, code: 'feedback-sink-unavailable' }
      }
      const requestId = deps.nextId()
      const at = deps.now()
      let state: 'accepted' | 'unknown'
      let failureCode: string | null = null
      try {
        const outcome = await effectiveSink({ requestId, at, text, diagnostics: { code, stage, correlation } })
        if (isRecord(outcome) && outcome.ok === false && typeof outcome.code === 'string') {
          return { state: 'refused', requestId: null, at: null, code: outcome.code }
        }
        // A readable ack is the hand-over confirmation; anything else is 结果未知 (verify only).
        state = isRecord(outcome) && outcome.ok === true ? 'accepted' : 'unknown'
        if (state === 'unknown') failureCode = 'feedback-ack-unreadable'
      } catch (error) {
        state = 'unknown'
        failureCode = isRecord(error) && typeof error.code === 'string' ? error.code : 'feedback-sink-failed'
      }
      // ADR-0493 D15: the receipt states the shipped policy, so "已提交" can never be read as
      // "sent to a remote service" while the host telemetry chain stays unwired.
      const receipt: FeedbackReceiptView = { state, requestId, at, code: failureCode, policy: 'local-only' }
      const prevReceipts = [...receipts]
      receipts.push(receipt)
      while (receipts.length > MAX_RECEIPTS) receipts.shift()
      if (!persist()) {
        receipts.splice(0, receipts.length, ...prevReceipts)
        if (deps.sink === undefined) submissions.pop()
        return { state: 'refused', requestId, at, code: 'persistence-unavailable' }
      }
      return receipt
    },

    async verify(input) {
      // Verify NEVER resubmits: it returns the recorded receipt for the same requestId only.
      const found = receipts.find((receipt) => receipt.requestId === input.requestId)
      if (found === undefined) {
        return { state: 'not-found', requestId: input.requestId, at: null, code: 'feedback-receipt-not-found' }
      }
      return found
    },

    status() {
      return { state: 'read', receipts: [...receipts] }
    },
  }
}
