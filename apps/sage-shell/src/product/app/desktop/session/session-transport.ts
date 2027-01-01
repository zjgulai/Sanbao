/**
 * 会话线的出站半：提交、停止、恢复、流消费、尝试状态查询。
 *
 * 与 session.ts（入站解析）分开：这里的路由与拒绝码随服务端契约变，那边的解析随
 * 响应载荷形状变，是两类不同的变化原因。类型与解析原语仍由 session.ts 持有，
 * 这里只引用，不复制。
 */
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SESSION_OPERATION_TIMEOUT_MS } from '../../../contracts.js'
import {
  generation,
  reference,
  type DesktopAttemptStatus,
  type DesktopSession,
  type DesktopSessionAction,
  type DesktopSessionOutcome,
} from './session.js'
import { isRecord } from '../../../../base/record.js'

// A refused receipt is the service asserting "not accepted" — a determinate verdict the caller may
// retry safely, whatever the specific code says. Only one code is genuinely indeterminate: when the
// service itself could not confirm the protected effect's outcome it refuses with
// protected-effect-outcome-unknown, and re-sending could duplicate the effect.
const OUTCOME_UNKNOWN_REFUSAL = 'protected-effect-outcome-unknown'
const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request', 403: 'caller-denied', 405: 'method-not-allowed',
  413: 'request-too-large', 415: 'content-type-rejected',
}
const PATHS = { send: '/.sage/session/send', stop: '/.sage/session/stop', resume: '/.sage/session/resume', attemptStatus: '/.sage/session/attempt-status', stream: '/.sage/session/stream', suggestions: '/.sage/session/suggestions' } as const
export const SESSION_STOP_SETTLED_EVENT = 'sage:session-stop-settled' as const
const references = (value: unknown): boolean => Array.isArray(value) && value.every(reference)

export async function submitDesktopSession(session: DesktopSession | null, action: DesktopSessionAction): Promise<DesktopSessionOutcome> {
  if (session === null
    || (action.kind === 'stop'
      ? session.context.sessionId === null && session.execution !== 'executing'
      : !session.canSubmit || (action.kind === 'resume' && !session.paused))) {
    return { kind: 'refused', code: 'session-context-unavailable' }
  }
  if (action.kind === 'send' && (action.text.trim().length === 0 || action.text.length > 65_536)) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  const sendMode = action.kind === 'send' && action.mode === 'steer' ? 'steer' : 'queue'
  const sendPreset = action.kind === 'send'
    && typeof action.agentPreset === 'string' && action.agentPreset.trim() !== ''
    ? action.agentPreset.trim()
    : undefined
  const body = JSON.stringify({
    matterRef: session.context.matterRef,
    ...(action.kind === 'stop' ? {} : { workspaceRoot: session.context.workspaceRoot }),
    ...(action.kind === 'send' ? { text: action.text, mode: sendMode, ...(sendPreset === undefined ? {} : { agentPreset: sendPreset }), ...(action.knowledgeSelection === undefined ? {} : { knowledgeSelection: action.knowledgeSelection }) } : {}),
  })
  // Session prompts and queued/steered messages allow up to 256 KiB UTF-8 JSON bodies.
  if (new TextEncoder().encode(body).byteLength > 256 * 1024) return { kind: 'refused', code: 'request-too-large' }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (action.kind === 'send' && typeof action.clientRequestId === 'string' && action.clientRequestId !== '') {
    headers['x-sage-client-request-id'] = action.clientRequestId
  }
  try {
    const requestInit: RequestInit = {
      method: 'POST', headers, body,
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_SESSION_OPERATION_TIMEOUT_MS),
      ...(action.kind === 'stop' ? { priority: 'high' } : {}),
    } as RequestInit
    const response = await fetch(PATHS[action.kind], requestInit)
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!response.ok) return { kind: 'unknown' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'unknown' }
    if (result.stage === 'identity') {
      return { kind: 'refused', code: typeof result.code === 'string' && result.code !== '' ? result.code : 'identity-refresh-unavailable' }
    }
    if (result.state === 'refused') {
      if (result.code === OUTCOME_UNKNOWN_REFUSAL) return { kind: 'unknown' }
      return typeof result.code === 'string'
        ? { kind: 'refused', code: result.code } : { kind: 'unknown' }
    }
    if (action.kind === 'send') {
      if (result.state === 'deferred' && reference(result.itemId)) return { kind: 'deferred', itemId: result.itemId }
      if (result.state === 'accepted' && reference(result.sessionId) && reference(result.requestId)
        && result.mode === sendMode && (session.context.sessionId === null || result.sessionId === session.context.sessionId)) {
        return { kind: 'accepted', sessionId: result.sessionId, requestId: result.requestId }
      }
      return { kind: 'unknown' }
    }
    // A stop/resume receipt can carry a non-null reconciliation code while the queue snapshot was
    // unavailable (session-channel.ts). The state itself is still determinate, so it settles; the
    // follow-up projection remains the authority for the queue facts it could not reconcile.
    if (!references(result.drained) || !references(result.consumed)
      || (result.dispatched !== undefined && !references(result.dispatched))
      || (result.code !== null && typeof result.code !== 'string')
      || (result.revision !== undefined && !generation(result.revision))) return { kind: 'unknown' }
    const settled = action.kind === 'stop' ? result.state === 'stopped' && result.paused === true
      : (result.state === 'resumed' && result.paused === false) || (result.state === 'interrupted' && result.paused === true)
    if (settled && action.kind === 'stop' && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(SESSION_STOP_SETTLED_EVENT, { detail: { matterRef: session.context.matterRef } }))
    }
    return settled ? { kind: 'settled', action: action.kind, interrupted: result.state === 'interrupted' } : { kind: 'unknown' }
  } catch {
    return { kind: 'unknown' }
  }
}

/** One reasoning block as the wire groups it: `index` is the model block index, `text` the
 *  accumulated reasoning of that block so far. Presentation only — never part of the durable fold. */
export interface SessionStreamReasoningBlock {
  readonly index: number
  readonly text: string
}

/** CUX-12 (B1): lightweight stream hint pushed during SSE follow. Advisory only — triggers
 *  throttled background refresh without mutating durable ConversationNodes. */
export type DesktopSessionStreamHint =
  | { readonly event: 'tool'; readonly callId: string; readonly name: string; readonly state: 'running' | 'done' | 'failed' }
  | { readonly event: 'attention'; readonly kind: 'approval' | 'clarification'; readonly requestId: string }

function parseStreamHint(payload: Record<string, unknown>): DesktopSessionStreamHint | null {
  if (payload.event === 'tool'
    && typeof payload.callId === 'string' && payload.callId !== ''
    && typeof payload.name === 'string'
    && (payload.state === 'running' || payload.state === 'done' || payload.state === 'failed')) {
    return { event: 'tool', callId: payload.callId, name: payload.name, state: payload.state }
  }
  if (payload.event === 'attention'
    && (payload.kind === 'approval' || payload.kind === 'clarification')
    && typeof payload.requestId === 'string' && payload.requestId !== '') {
    return { event: 'attention', kind: payload.kind, requestId: payload.requestId }
  }
  return null
}

/** ADR-0298: consume the live session stream (SSE) while a turn runs. Deltas are pushed to the
 *  caller as they arrive; the stream ends at the turn end or when the caller aborts (the durable
 *  read remains the final word — this adds live presentation only). Transport failures are
 *  silent: the durable fold still renders.
 *  `onReasoning` carries `{reasoning, block}` frames so 思考过程 blocks stay separate from the
 *  answer text; it is optional because older mains only ever sent `{text}`.
 *  `onHint` carries `{event: 'tool'|'attention', ...}` advisory frames (CUX-12). */
export async function consumeSessionStream(
  signal: AbortSignal,
  onDelta: (text: string) => void,
  onReasoning?: (text: string, blockIndex: number) => void,
  onHint?: (hint: DesktopSessionStreamHint) => void,
): Promise<void> {
  try {
    const response = await fetch(PATHS.stream, { method: 'GET', cache: 'no-store', signal })
    if (!response.ok || response.body === null) return
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data: ')) continue
          try {
            const payload: unknown = JSON.parse(line.slice(6))
            if (isRecord(payload) && typeof payload.text === 'string') onDelta(payload.text)
            else if (isRecord(payload) && typeof payload.reasoning === 'string') {
              onReasoning?.(payload.reasoning,
                typeof payload.block === 'number' && Number.isSafeInteger(payload.block) ? payload.block : 0)
            } else if (isRecord(payload) && typeof payload.event === 'string') {
              const hint = parseStreamHint(payload)
              if (hint !== null) onHint?.(hint)
            }
          } catch {
            // A malformed frame is skipped, never guessed at.
          }
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  } catch {
    // Abort or transport failure: the durable read stays the authority.
  }
}

/** CUX-14 (B4): fetch up to 3 post-turn follow-up suggestions. Returns null on unavailable/disabled. */
export async function fetchSessionSuggestions(
  input: { readonly runSeq?: number } = {},
  signal?: AbortSignal,
): Promise<readonly string[] | null> {
  try {
    const timeout = AbortSignal.timeout(Math.max(SAGE_REQUEST_TIMEOUT_MS, 10_500))
    const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    const body = JSON.stringify(input.runSeq === undefined ? {} : { runSeq: input.runSeq })
    const response = await fetch(PATHS.suggestions, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      cache: 'no-store',
      signal: combined,
    })
    if (!response.ok) return null
    const parsed: unknown = await response.json()
    if (!isRecord(parsed) || parsed.state !== 'read' || !Array.isArray(parsed.items)) return null
    const items = parsed.items.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    return items.slice(0, 3)
  } catch {
    return null
  }
}

/** ADR-0297: one read-only attempt-status query — the reconciliation entry an unknown send's
 *  uncertainty gate uses. It asks; it never sends, retries or closes anything. */
export async function queryDesktopAttemptStatus(): Promise<DesktopAttemptStatus> {
  try {
    const response = await fetch(PATHS.attemptStatus, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_SESSION_OPERATION_TIMEOUT_MS),
    })
    if (!response.ok) return { kind: 'unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'unavailable') return { kind: 'unavailable' }
    if (result.state !== 'read' || !reference(result.matterRef)) return { kind: 'unavailable' }
    const active = result.active
    type ActiveView = { readonly attemptId: string; readonly requestId: string; readonly dispatchUnknown: boolean; readonly evidence: 'turn-running' | 'turn-ended' | 'awaiting-evidence' } | null
    let activeView: ActiveView
    if (active === null) {
      activeView = null
    } else if (isRecord(active) && reference(active.attemptId) && reference(active.requestId)
      && typeof active.dispatchUnknown === 'boolean'
      && (active.evidence === 'turn-running' || active.evidence === 'turn-ended' || active.evidence === 'awaiting-evidence')) {
      activeView = {
        attemptId: active.attemptId as string,
        requestId: active.requestId as string,
        dispatchUnknown: active.dispatchUnknown,
        evidence: active.evidence,
      }
    } else {
      return { kind: 'unavailable' }
    }
    const last = result.last
    let lastView: { readonly attemptId: string; readonly status: 'succeeded' | 'failed' | 'blocked' } | null
    if (last === null) {
      lastView = null
    } else if (isRecord(last) && reference(last.attemptId)
      && (last.status === 'succeeded' || last.status === 'failed' || last.status === 'blocked')) {
      lastView = { attemptId: last.attemptId as string, status: last.status }
    } else {
      return { kind: 'unavailable' }
    }
    return { kind: 'read', matterRef: result.matterRef, active: activeView, last: lastView }
  } catch {
    return { kind: 'unavailable' }
  }
}
