/**
 * Wave 2E Phase C (CUX-12 / CUX-14) main-side session UX orchestration.
 *
 * Isolates SSE tool/attention hint framing and post-turn suggestion generation into `main/session/`
 * so `main/index.ts` stays below its 1,680-line ceiling and `MODULE_ROSTERS` remains intact.
 */
import type {
  ApprovalStatus,
  AttentionSummaryView,
  ClarificationStatus,
  MatterRenameResult,
  SessionChannelStatus,
  SessionSuggestionsOutcome,
  SessionSuggestionsRequest,
} from '../../appservice/contracts.js'
import type { RootEligibility } from '../../base/root-eligibility.js'
import { DEFAULT_TURN_CREDIT_WINDOW_BYTES, createTurnMuxController } from '../../base/turn-mux-controller.js'
import type { SessionChannel } from './session-channel.js'
import { createSessionAttention, type AttentionActiveMatterFact } from './session-attention.js'
import { createSessionSuggestions, type SuggestionTurnSnapshot } from './session-suggestions.js'
import type { NotificationDeepLink } from '../notification/notification-delivery.js'
import { createPowerBlockerRuntime } from '../runtime/power-blocker-runtime.js'
import type { PowerBlockerLeaseHandle } from '../runtime/power-blocker-runtime.js'
import type { PowerBlockerPort } from '../runtime/power-blocker-lease.js'

export interface DeepLinkWindowHost {
  isDestroyed(): boolean
  isMinimized(): boolean
  restore(): void
  show(): void
  focus(): void
  readonly webContents: {
    executeJavaScript(code: string): Promise<unknown>
  }
}

/** CUX-15 (B5): bring primary window forward on OS notification click and dispatch the
 *  sanctioned custom DOM event so the desktop surface opens the target matter and focuses Dock. */
export function dispatchAttentionDeepLink(
  getWindow: () => DeepLinkWindowHost | null | undefined,
  deepLink: NotificationDeepLink,
): boolean {
  const win = getWindow()
  if (win === null || win === undefined || win.isDestroyed()) return false
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  const detail = JSON.stringify({
    matterRef: deepLink.matterRef,
    requestId: deepLink.requestId ?? null,
  })
  void win.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent('sage:attention-deeplink', { detail: ${detail} }))`,
  ).catch(() => undefined)
  return true
}

export interface SessionUxWiringDeps {
  readonly scopedMatterRef: () => string
  readonly sessionChannel: Pick<SessionChannel, 'followLive' | 'read'>
  readonly callBridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>
  readonly scratchDir: string
  readonly readPromptSuggestionsEnabled: () => boolean
  readonly recordUsage?: (
    matterRef: string,
    status: SessionChannelStatus,
    meta?: { readonly agentPreset?: string | null },
  ) => void
  readonly nextId: () => string
  readonly attention?: {
    readonly bindingsFile: string
    readonly listActiveMatters: () => readonly AttentionActiveMatterFact[]
    readonly readApprovals: (input: { readonly matterRef: string }) => Promise<ApprovalStatus>
    readonly readClarifications: (input: { readonly matterRef: string }) => Promise<ClarificationStatus>
    readonly now: () => string
  }
  readonly titleSync?: {
    readonly renameSession: (request: { readonly matterRef: string; readonly title: string }) => Promise<{ readonly state: 'renamed' | 'refused'; readonly code: string | null }>
    readonly renameMatter: (request: { readonly matterRef: string; readonly title: string }) => MatterRenameResult
  }
  /** BR-72 (RG10): live SSE streams refuse closed/stale roots and abort on generation change. */
  readonly rootEligibility?: RootEligibility
  /** SAGE-W1-02: Electron powerSaveBlocker port for active long-turn / stream leases. */
  readonly powerBlockerPort?: PowerBlockerPort
}

function turnSnapshotFromStatus(status: SessionChannelStatus): SuggestionTurnSnapshot | null {
  if (status.state !== 'read') return null
  const lastTurn = status.turns.length > 0 ? status.turns[status.turns.length - 1] : undefined
  const lastTurnUser = lastTurn?.parts.find((part) => part.kind === 'user')?.text
  const transcriptUser = [...status.transcript].reverse().find((row) => row.role === 'user')?.text
  const lastTurnAnswer = lastTurn?.parts
    .filter((part) => part.kind === 'text')
    .map((part) => part.text)
    .join('\n')
  return {
    execution: status.execution,
    runSeq: lastTurn?.runSeq ?? null,
    turn: lastTurn?.turn ?? null,
    endKind: lastTurn?.endKind ?? status.lastTurnEnd,
    agentPreset: status.agentPreset ?? null,
    lastUserText: lastTurnUser ?? transcriptUser ?? '',
    lastAnswerText: lastTurnAnswer && lastTurnAnswer.trim() !== ''
      ? lastTurnAnswer
      : (status.reply.text ?? ''),
  }
}

export function createSessionUxWiring(deps: SessionUxWiringDeps) {
  const suggestions = createSessionSuggestions({
    callBridge: deps.callBridge,
    scratchDir: deps.scratchDir,
    readPromptSuggestionsEnabled: deps.readPromptSuggestionsEnabled,
    readTurnSnapshot: async (matterRef) => turnSnapshotFromStatus(await deps.sessionChannel.read({ matterRef })),
    ...(deps.recordUsage === undefined ? {} : { recordUsage: deps.recordUsage }),
    nextId: deps.nextId,
  })
  const attention = deps.attention === undefined ? null : createSessionAttention(deps.attention)
  const activeStreams = new Set<AbortController>()
  const powerRuntime = deps.powerBlockerPort === undefined ? null : createPowerBlockerRuntime(deps.powerBlockerPort)

  return {
    sessionStream: async (): Promise<Response> => {
      const observed = deps.rootEligibility?.admit()
      if (observed !== undefined && observed.state === 'refused') {
        return new Response(
          JSON.stringify({ code: observed.code, stage: 'admission', retryable: false }),
          { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
        )
      }
      const streamGen = observed?.state === 'admitted' ? observed.snapshot.generation : undefined
      const matterRef = deps.scopedMatterRef()
      const abort = new AbortController()
      activeStreams.add(abort)
      const encoder = new TextEncoder()
      const streamKey = `session-stream:${deps.nextId()}`
      let powerLease: PowerBlockerLeaseHandle | null = null
      const releasePowerLease = (): void => {
        powerLease?.release()
        powerLease = null
      }
      const syncTurnActive = (active: boolean): void => {
        if (powerRuntime === null) return
        if (active && !abort.signal.aborted) {
          powerLease ??= powerRuntime.acquire(streamKey, { reason: 'session-turn' })
        } else {
          releasePowerLease()
        }
      }
      let wakePullWaiters: () => void = () => {}
      let maybeClose: () => void = () => {}
      const stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          let closed = false
          let closeRequested = false
          let pendingDeliveries = 0
          let pendingPushes = 0
          const pullWaiters: Array<() => void> = []
          wakePullWaiters = (): void => {
            for (const waiter of pullWaiters.splice(0)) waiter()
          }
          const finalize = (): void => {
            if (closed) return
            closed = true
            activeStreams.delete(abort)
            releasePowerLease()
            wakePullWaiters()
            try { streamController.close() } catch { /* already closed or cancelled */ }
          }
          maybeClose = (): void => {
            if (!closeRequested || closed || pendingDeliveries > 0 || pendingPushes > 0) return
            finalize()
          }
          const canEnqueueNow = (): boolean =>
            !closed && !abort.signal.aborted && streamController.desiredSize !== null && streamController.desiredSize > 0
          const enqueueNow = (bytes: Uint8Array): boolean => {
            if (!canEnqueueNow()) return false
            try {
              streamController.enqueue(bytes)
              return true
            } catch {
              abort.abort()
              return false
            }
          }
          let deliveryTail: Promise<void> = Promise.resolve()
          const mux = createTurnMuxController<Uint8Array>({
            windowBytes: DEFAULT_TURN_CREDIT_WINDOW_BYTES,
            onFrameAdmitted: (admitted) => {
              const bytes = admitted.payload
              if (enqueueNow(bytes)) {
                mux.ackBytes(admitted.byteLength, admitted.turnEpoch)
                return
              }
              pendingDeliveries += 1
              deliveryTail = deliveryTail.then(async () => {
                while (!closed && !abort.signal.aborted
                  && streamController.desiredSize !== null && streamController.desiredSize <= 0) {
                  await new Promise<void>((resolve) => pullWaiters.push(resolve))
                }
                if (!closed && !abort.signal.aborted) {
                  try { streamController.enqueue(bytes) } catch { abort.abort() }
                }
              }).catch(() => undefined).finally(() => {
                pendingDeliveries -= 1
                mux.ackBytes(admitted.byteLength, admitted.turnEpoch)
                maybeClose()
              })
            },
          })
          const claim = mux.claimTurn('USER_DESKTOP')
          const turnEpoch = claim.admitted ? claim.turnEpoch : mux.getCurrentEpoch()
          // T7 + CUX-12 (B1): `{text}`, `{reasoning,block}`, and `{event:'tool'|'attention',...}` hints.
          const write = (payload: Record<string, unknown>): void => {
            if (closed || abort.signal.aborted) return
            if (streamGen !== undefined && deps.rootEligibility?.admit(streamGen).state === 'refused') {
              abort.abort()
              return
            }
            const bytes = encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
            pendingPushes += 1
            void mux.pushFrame({
              originClass: 'USER_DESKTOP',
              turnEpoch,
              byteLength: bytes.byteLength,
              payload: bytes,
            }).catch(() => undefined).finally(() => {
              pendingPushes -= 1
              maybeClose()
            })
          }
          abort.signal.addEventListener('abort', () => {
            releasePowerLease()
            mux.abortTurn()
            wakePullWaiters()
            finalize()
          }, { once: true })
          void deps.sessionChannel.followLive({
            matterRef,
            signal: abort.signal,
            onDelta: (text) => write({ text }),
            onReasoning: (text, block) => write({ reasoning: text, block }),
            onHint: (hint) => write(hint),
            onTurnActive: syncTurnActive,
          }).catch(() => undefined).finally(() => {
            closeRequested = true
            maybeClose()
          })
        },
        pull() {
          wakePullWaiters()
          maybeClose()
        },
        cancel() {
          activeStreams.delete(abort)
          abort.abort()
        },
      })
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    },

    abortAllStreams: (): void => {
      for (const controller of [...activeStreams]) controller.abort()
      activeStreams.clear()
      powerRuntime?.releaseAll()
    },

    activeStreamCount: (): number => activeStreams.size,

    activePowerLeaseCount: (): number => powerRuntime?.activeCount() ?? 0,

    sessionSuggestions: (request: SessionSuggestionsRequest = {}): Promise<SessionSuggestionsOutcome> =>
      suggestions.generate(deps.scopedMatterRef(), request),

    attentionRead: (): Promise<AttentionSummaryView | undefined> =>
      attention === null ? Promise.resolve(undefined) : attention.read(),

    recordAttentionTurnEnd: (matterRef: string, endKind: string | null | undefined): void => {
      attention?.recordTurnEnd(matterRef, endKind)
    },

    clearAttentionFailure: (matterRef: string): void => {
      attention?.clearFailure(matterRef)
    },

    /** CUX-16 (C14): dual-end sync between header sessionTitle and sidebar matterAdmin.rename. */
    sessionTitle: async (request: { readonly matterRef: string; readonly title: string }) => {
      const sync = deps.titleSync
      if (sync === undefined) return { state: 'refused' as const, code: 'session-rename-unavailable' }
      const out = await sync.renameSession(request)
      if (out.state === 'renamed') {
        try { sync.renameMatter({ matterRef: request.matterRef, title: request.title.trim() }) } catch { /* best-effort mirror */ }
      }
      return out
    },

    matterAdminRename: (request: { readonly matterRef: string; readonly title: string }): MatterRenameResult => {
      const sync = deps.titleSync
      if (sync === undefined) return { state: 'refused', code: 'matter-rename-unavailable' }
      const out = sync.renameMatter(request)
      if (out.state === 'renamed') {
        const effective = out.status.rename?.effective ?? request.title.trim()
        void sync.renameSession({ matterRef: request.matterRef, title: effective }).catch(() => undefined)
      }
      return out
    },
  }
}
