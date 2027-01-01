import { describeControlRefusal } from './session-controls.js'
import { explainRefusal } from '../ui/reason-copy.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DesktopRead } from '../client/client.js'
import { useNetworkStatus } from '../client/network-status.js'
import { abortActiveStateRead } from '../client/read-guard.js'
import { SUBMIT_GATE_SENTENCE, type DesktopSession, type DesktopSessionContext, type DesktopSessionAction } from './session.js'
import { consumeSessionStream, queryDesktopAttemptStatus, submitDesktopSession, type SessionStreamReasoningBlock } from './session-transport.js'
import { consumeDraftRecoveryBag, consumeQueueScopeRecoveryBag, schedulePersistDraftsToUiSession, writeDraftRecoveryBag, writeQueueScopeRecoveryBag } from './session-window-bag.js'
import {
  createSessionStreamBuffer,
  type SessionStreamBuffer,
  type SessionStreamBufferSnapshot,
} from './session-stream-buffer.js'

export type DesktopReadState = DesktopRead | { readonly kind: 'loading' }

export interface PendingSendEcho {
  readonly clientRequestId: string
  readonly matterRef: string
  readonly text: string
}

export interface SettlingStaleSnapshot {
  readonly matterRef: string
  readonly text: string
  readonly reasoning: readonly SessionStreamReasoningBlock[]
}

const HOME_DRAFT_KEY = '__home__'
let clientRequestFallbackSeq = 0

function mintClientRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
  clientRequestFallbackSeq += 1
  return `req-${String(Date.now())}-${String(clientRequestFallbackSeq)}`
}

/** How often an unbound (no session yet) surface re-reads `/.sage/state`. Slower than the bound
 *  cadence: nothing is executing, so the only thing to learn is that a session now exists. */
const UNBOUND_READ_INTERVAL_MS = 3_000
/** How many of those unbound reads are spent before the surface stops retrying. Bounded so an app
 *  that genuinely has no matter or workspace does not poll for as long as it is open; a fresh
 *  login or context selection re-arms it through the ordinary state publish. */
const UNBOUND_READ_BUDGET = 40

function sameContext(left: DesktopSessionContext, right: DesktopSessionContext): boolean {
  return left.matterRef === right.matterRef && left.revisionRef === right.revisionRef
    && left.workspaceRef === right.workspaceRef && left.workspaceRoot === right.workspaceRoot
    && left.contextGeneration === right.contextGeneration && left.frameGeneration === right.frameGeneration
    && left.sessionId === right.sessionId
}

interface DurableStreamBaseline {
  readonly matterRef: string
  readonly fingerprint: string
  readonly lastTurnEnd: string | null
}

function lastAssistantTextOf(session: DesktopSession): string {
  const messages = session.messages ?? []
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const entry = messages[index]
    if (entry?.role === 'assistant') return entry.text
  }
  return ''
}

function durableFingerprint(session: DesktopSession): string {
  const messages = session.messages ?? []
  const turns = session.turns ?? []
  const assistantLength = lastAssistantTextOf(session).length
  const lastTurn = turns[turns.length - 1]
  const lastTurnTextLength = lastTurn === undefined
    ? 0
    : (lastTurn.parts ?? []).reduce((sum, part) => sum + (part.kind === 'text' ? part.text.length : 0), 0)
  return `${session.lastTurnEnd ?? 'null'}|m:${String(messages.length)}:${String(assistantLength)}|t:${String(turns.length)}:${String(lastTurn?.runSeq ?? 'n')}:${String(lastTurn?.endKind ?? 'n')}:${String(lastTurnTextLength)}`
}

function isTurnSettledInProjection(
  session: DesktopSession,
  baseline: DurableStreamBaseline | null,
  bufferedText: string | null,
): boolean {
  if (session.execution === 'executing') return false
  if (baseline === null || baseline.matterRef !== session.context.matterRef) {
    return session.lastTurnEnd !== null
  }
  if (durableFingerprint(session) !== baseline.fingerprint) return true
  if (baseline.lastTurnEnd === null && session.lastTurnEnd !== null) return true
  if (bufferedText !== null && bufferedText !== '' && lastAssistantTextOf(session).includes(bufferedText)) return true
  return false
}

const IDLE_STREAM_SNAPSHOT: SessionStreamBufferSnapshot = {
  phase: 'idle',
  text: null,
  reasoning: [],
  matterRef: null,
}

export function useDesktopSession(readState: () => Promise<DesktopRead>) {
  const [state, setState] = useState<DesktopReadState>({ kind: 'loading' })
  const stateRef = useRef<DesktopReadState>(state)
  const [staleOffline, setStaleOffline] = useState(false)
  const staleOfflineRef = useRef(false)
  const [pendingSend, setPendingSend] = useState<PendingSendEcho | null>(null)
  /** T-W2-05: each queued user task freezes the knowledge scope it was submitted with. */
  const initialQueueScopesRef = useRef<Record<string, string> | null>(null)
  if (initialQueueScopesRef.current === null) initialQueueScopesRef.current = consumeQueueScopeRecoveryBag()
  const [queueKnowledgeScopes, setQueueKnowledgeScopes] = useState<Readonly<Record<string, string>>>(initialQueueScopesRef.current)
  const [settlingStale, setSettlingStale] = useState<SettlingStaleSnapshot | null>(null)
  const initialDraftsRef = useRef<Record<string, string> | null>(null)
  if (initialDraftsRef.current === null) initialDraftsRef.current = consumeDraftRecoveryBag()
  const initialHomeDraft = initialDraftsRef.current[HOME_DRAFT_KEY] ?? ''
  const [draft, setDraft] = useState(initialHomeDraft)
  const draftRef = useRef({ text: initialHomeDraft, revision: 0 })
  const draftsByMatterRef = useRef<Map<string, string>>(new Map(Object.entries(initialDraftsRef.current)))
  const activeDraftMatterRef = useRef<string | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef<symbol | null>(null)
  const stopInFlight = useRef(false)
  const streamingAbort = useRef<AbortController | null>(null)
  const uncertainMatters = useRef(new Set<string>())
  const uncertainBaselines = useRef(new Map<string, string>())
  const awaitingIdlePolls = useRef(new Map<string, number>())
  const [, setUncertaintyRevision] = useState(0)
  const epoch = useRef(0)
  const sequence = useRef(0)
  const mounted = useRef(false)
  /** Background reads spent while no session was bound. Reset as soon as one appears, so the
   *  budget bounds a genuinely empty app rather than the app's whole lifetime. */
  const unboundReads = useRef(0)

  const changeDraft = (text: string) => {
    draftRef.current = { text, revision: draftRef.current.revision + 1 }
    const key = activeDraftMatterRef.current ?? HOME_DRAFT_KEY
    if (text === '') draftsByMatterRef.current.delete(key)
    else draftsByMatterRef.current.set(key, text)
    setDraft(text)
    schedulePersistDraftsToUiSession(draftsByMatterRef.current)
  }
  useEffect(() => {
    if (typeof window === 'undefined') return
    const flushDrafts = () => {
      const key = activeDraftMatterRef.current ?? HOME_DRAFT_KEY
      if (draftRef.current.text === '') draftsByMatterRef.current.delete(key)
      else draftsByMatterRef.current.set(key, draftRef.current.text)
      writeDraftRecoveryBag(draftsByMatterRef.current)
    }
    window.addEventListener('pagehide', flushDrafts)
    window.addEventListener('beforeunload', flushDrafts)
    return () => {
      window.removeEventListener('pagehide', flushDrafts)
      window.removeEventListener('beforeunload', flushDrafts)
    }
  }, [])
  // ADR-0297: one read-only reconciliation query per background read while the matter is
  // uncertain. Settle when no active attempt remains, when the active attempt has concrete
  // turn evidence (`turn-running` / `turn-ended`), or when the durable projection itself has
  // moved (`executing` or fingerprint changed). Stay locked only on `awaiting-evidence` with
  // an unchanged non-executing snapshot.
  const clearUncertainty = useCallback((matterRef: string, message: string): void => {
    if (!uncertainMatters.current.has(matterRef)) return
    uncertainMatters.current.delete(matterRef)
    uncertainBaselines.current.delete(matterRef)
    awaitingIdlePolls.current.delete(matterRef)
    setUncertaintyRevision(value => value + 1)
    setNotice(message)
  }, [])
  const resolvingUncertainty = useRef(false)
  const resolveUncertainty = useCallback(async (matterRef: string, countAwaitingIdle = true): Promise<void> => {
    if (resolvingUncertainty.current) return
    resolvingUncertainty.current = true
    try {
      const status = await queryDesktopAttemptStatus()
      if (!mounted.current || !uncertainMatters.current.has(matterRef)) return
      const activeEvidence = status.kind === 'read' && status.matterRef === matterRef
        ? status.active?.evidence
        : undefined
      if (activeEvidence !== 'awaiting-evidence') awaitingIdlePolls.current.delete(matterRef)
      if (status.kind === 'read' && status.matterRef === matterRef) {
        if (status.active === null) {
          clearUncertainty(matterRef, status.last === null
            ? '已核对：没有进行中的发送。'
            : `已核对：上一条发送已结算（${status.last.status === 'failed' ? '失败' : '成功'}），以会话记录为准。`)
          return
        }
        if (status.active.evidence === 'turn-running') {
          clearUncertainty(matterRef, '已核对：会话正在执行，已恢复实时流式跟随。')
          return
        }
        if (status.active.evidence === 'turn-ended') {
          clearUncertainty(matterRef, '已核对：上一轮执行已结束，以会话记录为准。')
          return
        }
      }
      const latest = stateRef.current.kind === 'read' ? stateRef.current.session : undefined
      const baseline = uncertainBaselines.current.get(matterRef)
      if (latest !== undefined && latest.context.matterRef === matterRef
        && (latest.execution === 'executing' || (baseline !== undefined && durableFingerprint(latest) !== baseline))) {
        clearUncertainty(
          matterRef,
          latest.execution === 'executing'
            ? '已核对：会话正在执行，已恢复实时流式跟随。'
            : '已核对：会话记录已更新，已解除锁定。',
        )
        return
      }
      if (countAwaitingIdle && activeEvidence === 'awaiting-evidence'
        && latest !== undefined && latest.context.matterRef === matterRef && latest.execution === 'idle') {
        const nextCount = (awaitingIdlePolls.current.get(matterRef) ?? 0) + 1
        awaitingIdlePolls.current.set(matterRef, nextCount)
        if (nextCount >= 2) {
          clearUncertainty(matterRef, '已核对：未检测到运行中的生成，已解除发送锁定，可重新发送。')
        }
      }
    } finally {
      resolvingUncertainty.current = false
    }
  }, [clearUncertainty])
  const publish = useCallback((next: DesktopReadState, nextStaleOffline = false) => {
    stateRef.current = next
    staleOfflineRef.current = nextStaleOffline
    setStaleOffline(nextStaleOffline)
    setState(next)
  }, [])
  // Foreground reads (first load, explicit retry) clear the surface while they run; background
  // reads (polling, pre/post-action checks) keep the last projection so the session view is not
  // unmounted every couple of seconds. On a background transport outage (`unavailable`) while a
  // readable snapshot exists, retain it in `stale-offline` read-only mode instead of blanking the
  // transcript; `blocked` (auth/policy) and foreground reads always publish immediately.
  const refresh = useCallback(async (mode: 'foreground' | 'background', countAwaitingIdle = true): Promise<DesktopRead | null> => {
    const capturedEpoch = epoch.current
    const request = ++sequence.current
    if (mode === 'foreground') publish({ kind: 'loading' }, false)
    let result: DesktopRead
    try {
      result = await readState()
    } catch {
      result = { kind: 'unavailable' }
    }
    if (!mounted.current || capturedEpoch !== epoch.current || request !== sequence.current) return null
    if (mode === 'background' && result.kind === 'unavailable' && stateRef.current.kind === 'read') {
      if (!staleOfflineRef.current) {
        staleOfflineRef.current = true
        setStaleOffline(true)
      }
      return stateRef.current
    }
    publish(result, false)
    if (result.kind === 'read' && result.session !== undefined
      && uncertainMatters.current.has(result.session.context.matterRef)) {
      void resolveUncertainty(result.session.context.matterRef, countAwaitingIdle)
    }
    return result
  }, [readState, publish, resolveUncertainty])

  const handleReconnect = useCallback(() => {
    if (!mounted.current) return
    void refresh('background')
  }, [refresh])
  const { online } = useNetworkStatus(handleReconnect)
  const onlineRef = useRef(online)
  onlineRef.current = online

  useEffect(() => {
    mounted.current = true
    epoch.current += 1
    void refresh('foreground')
    return () => { mounted.current = false; epoch.current += 1; sequence.current += 1 }
  }, [refresh])

  // Inbox acceptance can precede turn/start, so idle bound sessions must also be observed.
  //
  // The unbound case is polled too, on a slower cadence and a bounded budget. Gating the whole
  // effect on `state.session !== undefined` made it self-locking: the mount-time read reports the
  // state that exists *before* a session is bound, the effect then returns without arming a
  // timer, and nothing else can ever publish a new state — `state.session` was the one thing that
  // could have changed the effect's own dependency. Measured on the packaged app 2026-10-23: the
  // host delivered the projection and `classifyDesktopState` parsed it, but the composer chip
  // stayed absent because the renderer still held its mount-time snapshot.
  //
  // The budget keeps a genuinely empty app (no matter, no workspace) from polling forever; it
  // resets the moment a session appears so a later unbind re-arms it.
  useEffect(() => {
    if (busy || state.kind === 'loading' || state.kind === 'blocked') return
    const bound = state.kind === 'read' && state.session !== undefined
    if (bound) {
      unboundReads.current = 0
    } else if (unboundReads.current >= UNBOUND_READ_BUDGET) {
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let unchangedStreak = 0
    const executingNow = state.kind === 'read' && state.session?.execution === 'executing'
    const IDLE_BACKOFF_MS = [2_000, 4_000, 8_000, 15_000] as const
    const nextDelayMs = (): number => {
      if (!bound) return UNBOUND_READ_INTERVAL_MS
      if (executingNow) return 2_000
      return IDLE_BACKOFF_MS[Math.min(unchangedStreak, IDLE_BACKOFF_MS.length - 1)]!
    }
    const hasActiveRun = (): boolean => executingNow || streamingAbort.current !== null
    const isHidden = (): boolean => typeof document !== 'undefined' && document.hidden === true
    const pauseWhenHidden = (): boolean => isHidden() && !hasActiveRun()
    const schedule = (): void => {
      if (cancelled || timer !== null || pauseWhenHidden()) return
      if (!bound && unboundReads.current >= UNBOUND_READ_BUDGET) return
      timer = setTimeout(() => {
        timer = null
        if (cancelled || pauseWhenHidden()) return
        if (!bound) unboundReads.current += 1
        void refresh('background').then((next) => {
          // If readDesktopState returned an identical reference (304 Not Modified / same hash),
          // back off exponentially while idle and re-arm without waking React.
          if (!cancelled && next === stateRef.current) {
            unchangedStreak += 1
            schedule()
          }
        })
      }, nextDelayMs())
    }
    const wakeNow = (): void => {
      if (cancelled || isHidden()) return
      unchangedStreak = 0
      if (timer !== null) { clearTimeout(timer); timer = null }
      void refresh('background').then((next) => {
        if (!cancelled && next === stateRef.current) schedule()
      })
    }
    const onVisibility = (): void => {
      if (cancelled) return
      if (isHidden()) {
        if (!hasActiveRun() && timer !== null) { clearTimeout(timer); timer = null }
        return
      }
      wakeNow()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    if (typeof window !== 'undefined') window.addEventListener('focus', wakeNow)
    schedule()
    return () => {
      cancelled = true
      if (timer !== null) clearTimeout(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      if (typeof window !== 'undefined') window.removeEventListener('focus', wakeNow)
    }
  }, [state, busy, refresh])

  // ADR-0298 + ADR-0585 CUX-02: rAF-batched live stream with Settling Bridge so stream EOF
  // never flashes blank before the durable projection arrives.
  const [streamSnapshot, setStreamSnapshot] = useState<SessionStreamBufferSnapshot>(IDLE_STREAM_SNAPSHOT)
  const streamBaseline = useRef<DurableStreamBaseline | null>(null)
  const liveSession = state.kind === 'read' ? state.session : undefined
  const liveSessionRef = useRef<DesktopSession | undefined>(liveSession)
  liveSessionRef.current = liveSession
  const liveMatterRef = liveSession?.context.matterRef ?? null
  useEffect(() => {
    if (liveMatterRef === null) return
    const prevMatter = activeDraftMatterRef.current
    if (prevMatter !== null && prevMatter !== liveMatterRef) {
      if (draftRef.current.text === '') draftsByMatterRef.current.delete(prevMatter)
      else draftsByMatterRef.current.set(prevMatter, draftRef.current.text)
      const restored = draftsByMatterRef.current.get(liveMatterRef) ?? ''
      draftRef.current = { text: restored, revision: draftRef.current.revision + 1 }
      setDraft(restored)
      setSettlingStale((current) => current !== null && current.matterRef !== liveMatterRef ? null : current)
    } else if (prevMatter === null && draftRef.current.text === '') {
      const restored = draftsByMatterRef.current.get(liveMatterRef) ?? ''
      if (restored !== '') {
        draftRef.current = { text: restored, revision: draftRef.current.revision + 1 }
        setDraft(restored)
      }
    }
    activeDraftMatterRef.current = liveMatterRef
  }, [liveMatterRef])
  const bufferRef = useRef<SessionStreamBuffer | null>(null)
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastHintRefreshAtRef = useRef(0)
  const ensureBuffer = useCallback((): SessionStreamBuffer => {
    if (bufferRef.current === null) {
      bufferRef.current = createSessionStreamBuffer({
        onChange: (next) => {
          if (mounted.current) setStreamSnapshot(next)
        },
      })
    }
    return bufferRef.current
  }, [])
  useEffect(() => () => {
    if (hintTimerRef.current !== null) {
      clearTimeout(hintTimerRef.current)
      hintTimerRef.current = null
    }
    bufferRef.current?.dispose()
    bufferRef.current = null
  }, [])

  const streamKey = liveSession !== undefined && liveSession.execution === 'executing'
    ? liveSession.context.matterRef
    : null
  useEffect(() => {
    if (streamKey === null) {
      if (hintTimerRef.current !== null) {
        clearTimeout(hintTimerRef.current)
        hintTimerRef.current = null
      }
      streamingAbort.current?.abort()
      streamingAbort.current = null
      return
    }
    if (streamingAbort.current !== null) return
    const abort = new AbortController()
    streamingAbort.current = abort
    const snapshotSession = liveSessionRef.current
    streamBaseline.current = snapshotSession === undefined
      ? null
      : {
          matterRef: snapshotSession.context.matterRef,
          fingerprint: durableFingerprint(snapshotSession),
          lastTurnEnd: snapshotSession.lastTurnEnd,
        }
    const buffer = ensureBuffer()
    setSettlingStale(null)
    buffer.start(streamKey)
    const scheduleHintRefresh = () => {
      if (!mounted.current || abort.signal.aborted) return
      const now = Date.now()
      const elapsed = now - lastHintRefreshAtRef.current
      if (elapsed >= 250 && hintTimerRef.current === null) {
        lastHintRefreshAtRef.current = now
        void refresh('background')
        return
      }
      if (hintTimerRef.current !== null) return
      const waitMs = Math.max(0, 250 - elapsed)
      hintTimerRef.current = setTimeout(() => {
        hintTimerRef.current = null
        if (!mounted.current || abort.signal.aborted) return
        lastHintRefreshAtRef.current = Date.now()
        void refresh('background')
      }, waitMs)
    }
    void consumeSessionStream(abort.signal, (text) => {
      if (!mounted.current) return
      buffer.pushText(text)
    }, (text, blockIndex) => {
      if (!mounted.current) return
      buffer.pushReasoning(text, blockIndex)
    }, () => {
      scheduleHintRefresh()
    }).finally(() => {
      if (hintTimerRef.current !== null) {
        clearTimeout(hintTimerRef.current)
        hintTimerRef.current = null
      }
      if (streamingAbort.current === abort) {
        streamingAbort.current = null
        const enteredSettling = buffer.enterSettling(
          () => { if (mounted.current) void refresh('background') },
          (retained) => {
            if (!mounted.current || retained.matterRef === null) return
            const text = retained.text ?? ''
            if (text === '' && retained.reasoning.length === 0) return
            setSettlingStale({ matterRef: retained.matterRef, text, reasoning: retained.reasoning })
          },
        )
        if (enteredSettling && mounted.current) void refresh('background')
      }
    })
    return () => {
      abort.abort()
      if (hintTimerRef.current !== null) {
        clearTimeout(hintTimerRef.current)
        hintTimerRef.current = null
      }
      if (streamingAbort.current === abort) streamingAbort.current = null
    }
  }, [streamKey, refresh, ensureBuffer])

  useEffect(() => {
    if (state.kind === 'loading') return
    const buffer = bufferRef.current
    if (buffer === null) return
    const session = state.kind === 'read' ? state.session : undefined
    if (session === undefined) {
      buffer.reconcileDurable({
        matterRef: null,
        execution: 'idle',
        streamBroken: false,
        paused: false,
        hasSettledTurn: false,
      })
      return
    }
    const buffered = buffer.snapshot().text
    const baseline = streamBaseline.current
    const settled = isTurnSettledInProjection(session, baseline, buffered)
    buffer.reconcileDurable({
      matterRef: session.context.matterRef,
      execution: session.execution,
      streamBroken: session.streamBroken,
      paused: session.paused,
      hasSettledTurn: settled,
    })
    if (session.execution !== 'executing' && settled) {
      streamBaseline.current = null
      setSettlingStale(null)
      setNotice((current) =>
        current === '已进入收件箱，执行进度以会话记录为准。'
          || current === '已保留到待继续队列，尚未派发。'
          || current === '已收到操作回执，正在核对最新会话状态。'
          ? ''
          : current)
    } else if (session.streamBroken || session.paused) {
      setSettlingStale(null)
    }
  }, [state])

  const retry = () => {
    if (inFlight.current !== null || stateRef.current.kind === 'loading') return
    void refresh('foreground')
  }
  /** ADR-0300: artifact actions answer through their own routes; the caller pulls the fresh
   *  projection without clearing the surface. */
  const refreshNow = useCallback(() => { void refresh('background') }, [refresh])

  const actOnSession = async (
    kind: DesktopSessionAction['kind'],
    options?: { readonly mode?: 'queue' | 'steer'; readonly agentPreset?: string; readonly knowledgeSelection?: import('../../../../domain/evo-contracts.js').KnowledgeSelectionIntent; readonly knowledgeSummary?: string },
  ): Promise<void> => {
    if (kind === 'stop') {
      if (stopInFlight.current) return
      const read = stateRef.current
      const current = read.kind === 'read' ? read.session : undefined
      if (current === undefined) {
        setNotice('当前没有可停止的会话。')
        return
      }
      stopInFlight.current = true
      const startedEpoch = epoch.current
      if (hintTimerRef.current !== null) {
        clearTimeout(hintTimerRef.current)
        hintTimerRef.current = null
      }
      const activeStream = streamingAbort.current
      streamingAbort.current = null
      activeStream?.abort()
      bufferRef.current?.enterSettling(
        () => { if (mounted.current) void refresh('background') },
        (retained) => {
          if (!mounted.current || retained.matterRef === null) return
          const text = retained.text ?? ''
          if (text === '' && retained.reasoning.length === 0) return
          setSettlingStale({ matterRef: retained.matterRef, text, reasoning: retained.reasoning })
        },
      )
      abortActiveStateRead()
      try {
        const outcome = await submitDesktopSession(current, { kind: 'stop' })
        if (!mounted.current || startedEpoch !== epoch.current) return
        if (outcome.kind === 'settled') {
          if (uncertainMatters.current.delete(current.context.matterRef)) {
            uncertainBaselines.current.delete(current.context.matterRef)
            awaitingIdlePolls.current.delete(current.context.matterRef)
            setUncertaintyRevision(value => value + 1)
          }
          setNotice(outcome.interrupted ? '恢复过程中再次暂停，以最新会话状态为准。' : '已收到操作回执，正在核对最新会话状态。')
        } else if (outcome.kind === 'refused') {
          setNotice(describeControlRefusal(outcome.code) ?? explainRefusal('停止未受理', outcome.code, ''))
        } else {
          setNotice('停止回执未确认，正在核对最新会话状态。')
        }
        await refresh('background')
      } finally {
        stopInFlight.current = false
      }
      return
    }
    if (inFlight.current !== null || (kind === 'send' && draftRef.current.text.trim() === '')) return
    const read = stateRef.current
    const current = read.kind === 'read' ? read.session : undefined
    if (current === undefined) {
      if (read.kind === 'blocked') {
        setNotice(read.code.startsWith('identity')
          ? '请先登录后再发送：在左下角「账号与设置」登录，草稿已为你保留。'
          : '连接异常，本次没发出去，草稿已保留。可在「帮助与诊断」导出排查包。')
      } else if (read.kind === 'read' && read.activeContext?.state === 'active') {
        setNotice('当前对话还没有准备好，本次没发出去，草稿已保留。')
      } else {
        setNotice('请先选一个工作区并创建任务后再发送，草稿已保留。')
      }
      return
    }
    if (uncertainMatters.current.has(current.context.matterRef)) {
      setNotice('结果未知：仅可重新读取核对，不能重复发送；草稿已保留。')
      return
    }
    if (!onlineRef.current || staleOfflineRef.current) {
      setNotice('当前处于离线只读快照，请等待恢复连接或点击重试后再发送；草稿已保留。')
      return
    }
    if (!current.canSubmit) {
      // The named gate reason, never one flat sentence: the user must be able to tell what to fix.
      setNotice(SUBMIT_GATE_SENTENCE[current.submitBlocked ?? 'matter-not-ready'])
      return
    }
    const operation = Symbol(kind)
    inFlight.current = operation
    setBusy(true)
    const startedEpoch = epoch.current
    const submitted = draftRef.current
    const clientRequestId = kind === 'send' ? mintClientRequestId() : undefined
    if (kind === 'send' && clientRequestId !== undefined) {
      setPendingSend({ clientRequestId, matterRef: current.context.matterRef, text: submitted.text })
    }
    try {
      // The pre-submit freshness check must not race the 2s poll for the shared sequence guard: a
      // poll whose read started later would discard this read (null) and turn a valid context into
      // a false "context changed" refusal. Polling is suspended by busy, so read directly, guard
      // only on epoch/mount, and publish the fresh projection (including a withdrawn context) —
      // any read that completes later is at least as fresh, so last writer wins is safe here.
      let freshRead: DesktopRead
      try {
        freshRead = await readState()
      } catch {
        freshRead = { kind: 'unavailable' }
      }
      if (!mounted.current || startedEpoch !== epoch.current) return
      // BUG-6.2a: advance sequence so any earlier in-flight background poll cannot overwrite freshRead.
      sequence.current += 1
      publish(freshRead, false)
      const fresh = freshRead?.kind === 'read' ? freshRead.session : undefined
      if (fresh === undefined || !sameContext(current.context, fresh.context)) {
        setNotice('上下文已失效或发生变化，本次未提交，草稿已保留。')
        return
      }
      // The context still matches, so a fresh gate refusal has its own named cause — reporting it
      // as a changed context would send the user to inspect a context that did not move.
      if (!fresh.canSubmit) {
        setNotice(SUBMIT_GATE_SENTENCE[fresh.submitBlocked ?? 'matter-not-ready'])
        return
      }
      let submitSession = fresh
      if (kind === 'send' && fresh.paused && (fresh.pending?.length ?? 0) === 0) {
        const resumed = await submitDesktopSession(fresh, { kind: 'resume' })
        if (!mounted.current || startedEpoch !== epoch.current) return
        if (resumed.kind === 'settled' && !resumed.interrupted) {
          submitSession = { ...fresh, paused: false }
        } else if (resumed.kind === 'refused') {
          setNotice(describeControlRefusal(resumed.code) ?? explainRefusal('恢复会话未受理', resumed.code, '草稿已保留。'))
          return
        } else {
          setNotice('会话仍处于暂停状态，本次未发送，草稿已保留。')
          await refresh('background')
          return
        }
      }
      const action: DesktopSessionAction = kind === 'send'
        ? {
            kind,
            text: submitted.text,
            ...(options?.mode === undefined ? {} : { mode: options.mode }),
            ...(options?.agentPreset === undefined ? {} : { agentPreset: options.agentPreset }),
            ...(options?.knowledgeSelection === undefined ? {} : { knowledgeSelection: options.knowledgeSelection }),
            ...(clientRequestId === undefined ? {} : { clientRequestId }),
          }
        : { kind }
      let outcome = await submitDesktopSession(submitSession, action)
      // On a cold root, the first send right after kickoff can arrive before the background
      // runtime-inventory scan settles (`runtime-inventory-pending`). Wait briefly and retry
      // while the context has not moved, so the user's first message is not dropped into a refusal.
      for (let retryAttempt = 0; outcome.kind === 'refused' && outcome.code === 'runtime-inventory-pending' && retryAttempt < 6; retryAttempt += 1) {
        setNotice(`正在准备本机运行环境（第 ${String(retryAttempt + 1)}/6 次检查）…`)
        await new Promise((resolve) => setTimeout(resolve, 1500))
        if (!mounted.current || startedEpoch !== epoch.current) return
        const latest = stateRef.current.kind === 'read' ? stateRef.current.session : undefined
        if (latest !== undefined && !sameContext(current.context, latest.context)) return
        outcome = await submitDesktopSession(submitSession, action)
      }
      if (outcome.kind === 'unknown') {
        uncertainMatters.current.add(current.context.matterRef)
        uncertainBaselines.current.set(current.context.matterRef, durableFingerprint(current))
        awaitingIdlePolls.current.delete(current.context.matterRef)
      }
      if (!mounted.current || startedEpoch !== epoch.current) return
      const latest = stateRef.current.kind === 'read' ? stateRef.current.session : undefined
      if (latest === undefined || !sameContext(current.context, latest.context)) return
      if (outcome.kind === 'unknown') {
        setUncertaintyRevision(value => value + 1)
        setNotice('结果未知：不能确认是否已受理，禁止重发；草稿已保留。')
      } else if (outcome.kind === 'refused') {
        setNotice(describeControlRefusal(outcome.code) ?? explainRefusal('本次操作未受理', outcome.code, '草稿已保留。'))
      } else if (outcome.kind === 'accepted' || outcome.kind === 'deferred') {
        if (outcome.kind === 'deferred' && options?.knowledgeSummary !== undefined) {
          setQueueKnowledgeScopes((prev) => {
            const next = { ...prev, [outcome.itemId]: options.knowledgeSummary! }
            writeQueueScopeRecoveryBag(next)
            return next
          })
        }
        if (draftRef.current.revision === submitted.revision) changeDraft('')
        setNotice(outcome.kind === 'accepted' ? '已进入收件箱，执行进度以会话记录为准。' : '已保留到待继续队列，尚未派发。')
      } else {
        setNotice(outcome.interrupted ? '恢复过程中再次暂停，以最新会话状态为准。' : '已收到操作回执，正在核对最新会话状态。')
      }
      await refresh('background', false)
    } finally {
      if (inFlight.current === operation) {
        inFlight.current = null
        if (mounted.current) {
          setPendingSend(null)
          setBusy(false)
        }
      }
    }
  }

  const session = state.kind === 'read' ? state.session : undefined
  // uncertainMatters is a ref, so re-rendering on it needs a state bump (setUncertaintyRevision);
  // the bump itself carries no value.
  const uncertain = session === undefined
    ? uncertainMatters.current.size > 0 : uncertainMatters.current.has(session.context.matterRef)
  // Logout withdraws immediately: supersede every in-flight read or submission (epoch and
  // sequence bumps) and re-pull even while the surface is loading — the retry guard above must
  // not swallow the withdrawal.
  const withdraw = () => {
    if (hintTimerRef.current !== null) {
      clearTimeout(hintTimerRef.current)
      hintTimerRef.current = null
    }
    streamingAbort.current?.abort()
    streamingAbort.current = null
    streamBaseline.current = null
    bufferRef.current?.clear('idle')
    setSettlingStale(null)
    setPendingSend(null)
    staleOfflineRef.current = false
    setStaleOffline(false)
    epoch.current += 1
    sequence.current += 1
    // BUG-6.2b: scope uncertainMatters to the active auth session so logout never leaks uncertainty.
    if (uncertainMatters.current.size > 0) {
      uncertainMatters.current.clear()
      uncertainBaselines.current.clear()
      awaitingIdlePolls.current.clear()
      setUncertaintyRevision(value => value + 1)
    } else {
      awaitingIdlePolls.current.clear()
    }
    void refresh('foreground')
  }
  return { state, session, draft, changeDraft, notice, setNotice, busy, uncertain, online, staleOffline, pendingSend, settlingStale,
    streamingText: streamSnapshot.text, streamingReasoning: streamSnapshot.reasoning, streamPhase: streamSnapshot.phase,
    refreshNow, retry, withdraw, actOnSession, queueKnowledgeScopes,
    forgetQueueScope: (itemId: string) => setQueueKnowledgeScopes((prev) => {
      if (!(itemId in prev)) return prev
      const next = { ...prev }
      delete next[itemId]
      writeQueueScopeRecoveryBag(next)
      return next
    }) }
}
