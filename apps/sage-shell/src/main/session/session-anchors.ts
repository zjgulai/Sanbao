/** Ticket 035 (US-183/184): message anchors — turn jump points read through the pure history seam.
 *
 * The rules the ticket names:
 *
 * - **Anchors are (turn, run) references with a short preview.** The preview is the run's own
 *   first user text, bounded here — reading anchors never drags a full transcript across the
 *   bridge and never activates the session (`session/page` is the only call, exactly as 009).
 * - **Locate is a read, not an action.** Opening one target re-reads one bounded page window
 *   around that run and answers its short preview; a target that cannot be read stays `missing`
 *   with its reason (US-184), so the rail keeps its scene instead of collapsing to a blank.
 * - Hover shows nothing remote: every effect here is an explicit read.
 */

import type {
  SessionAnchorListOutcome,
  SessionAnchorLocateOutcome,
  SessionAnchorView,
  SessionAnchorsStatus,
} from '../../appservice/contracts.js'
import { runsOfRecords } from './session-history.js'
import { readRunList, readTargetRun, type RunWindow } from './session-run-window.js'
import { readSessionBindings } from './session-bindings.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

const PAGE_MESSAGES = 400
const MAX_ANCHORS = 50
const MAX_PREVIEW_CHARS = 140
const MAX_LOCATE_PREVIEW_CHARS = 300

export interface SessionAnchorsDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
  readonly now: () => string
}

function previewOf(text: string | null, max: number): string | null {
  if (text === null) return null
  const trimmed = text.trim()
  if (trimmed === '') return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

function viewsOf(windows: readonly RunWindow[]): SessionAnchorView[] {
  return windows.map((window) => {
    const run = runsOfRecords(window.events.map((event) => ({ type: 'event', event }))).runs[0]
    return {
      runSeq: window.runSeq,
      turn: run?.turn ?? null,
      promptPreview: previewOf(run?.firstUserText ?? null, MAX_PREVIEW_CHARS),
    }
  })
}

export interface SessionAnchorsStore {
  readonly read: (input: { readonly matterRef: string }) => Promise<SessionAnchorListOutcome>
  readonly locate: (input: { readonly matterRef: string, readonly runSeq: number }) => Promise<SessionAnchorLocateOutcome>
  readonly status: (matterRef: string) => SessionAnchorsStatus
}

export function createSessionAnchors(deps: SessionAnchorsDeps): SessionAnchorsStore {

  let state: {
    matterRef: string
    sessionId: string
    anchors: readonly SessionAnchorView[]
    resolvedThroughSeq: number
    sourceRef: string
    located: SessionAnchorsStatus['located']
    at: string
  } | null = null

  return {
    async read(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'unavailable', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'no-session' }
      // 纯历史接点：只有 session/page（读锚点不激活执行、不整段载入正文）。
      const listed = await readRunList({ callBridge: deps.callBridge }, {
        sessionId, maxMessages: PAGE_MESSAGES, maxRuns: MAX_ANCHORS,
      })
      if (!listed.ok) return { state: 'unavailable', code: listed.code }
      const anchors = viewsOf(listed.windows)
      state = {
        matterRef: input.matterRef,
        sessionId,
        anchors,
        resolvedThroughSeq: listed.resolvedThroughSeq,
        sourceRef: listed.sourceRef,
        located: state !== null && state.matterRef === input.matterRef ? state.located : null,
        at: deps.now(),
      }
      return { state: 'read', anchors }
    },

    async locate(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'missing', runSeq: input.runSeq, code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'no-session' }
      // 定位=对目标运行一次有界窗口读（US-184：不可读=missing+原因，保现场不空白）。
      if (state === null || state.matterRef !== input.matterRef || state.sessionId !== sessionId) {
        return { state: 'missing', runSeq: input.runSeq, code: 'history-run-not-in-page' }
      }
      const index = state.anchors.findIndex((anchor) => anchor.runSeq === input.runSeq)
      if (index < 0) return { state: 'missing', runSeq: input.runSeq, code: 'history-run-not-in-page' }
      const upperBound = index > 0 ? state.anchors[index - 1]!.runSeq : state.resolvedThroughSeq + 1
      const target = await readTargetRun({ callBridge: deps.callBridge }, {
        sessionId,
        maxMessages: PAGE_MESSAGES,
        targetRunSeq: input.runSeq,
        upperBound,
        source: { throughSeq: state.resolvedThroughSeq, sourceRef: state.sourceRef },
      })
      if (!target.ok) return { state: 'missing', runSeq: input.runSeq, code: target.code }
      const run = runsOfRecords(target.events.map((event) => ({ type: 'event', event }))).runs[0]
      if (run === undefined) return { state: 'missing', runSeq: input.runSeq, code: 'history-run-not-in-page' }
      const promptPreview = previewOf(run.firstUserText, MAX_LOCATE_PREVIEW_CHARS)
      state = { ...state, located: { runSeq: input.runSeq, promptPreview } }
      return { state: 'located', runSeq: run.runSeq, turn: run.turn, promptPreview }
    },

    status(matterRef) {
      if (state === null || state.matterRef !== matterRef) {
        return { state: 'read', anchors: [], located: null, code: null, at: null }
      }
      return { state: 'read', anchors: state.anchors, located: state.located, code: null, at: state.at }
    },
  }
}
