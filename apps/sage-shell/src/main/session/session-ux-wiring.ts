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
import type { SessionChannel } from './session-channel.js'
import { createSessionAttention, type AttentionActiveMatterFact } from './session-attention.js'
import { createSessionSuggestions, type SuggestionTurnSnapshot } from './session-suggestions.js'
import type { NotificationDeepLink } from '../notification/notification-delivery.js'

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

  return {
    sessionStream: async (): Promise<Response> => {
      const matterRef = deps.scopedMatterRef()
      const abort = new AbortController()
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          // T7 + CUX-12 (B1): `{text}`, `{reasoning,block}`, and `{event:'tool'|'attention',...}` hints.
          const write = (payload: Record<string, unknown>): void => {
            try { streamController.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)) } catch { /* cancelled */ }
          }
          void deps.sessionChannel.followLive({
            matterRef,
            signal: abort.signal,
            onDelta: (text) => write({ text }),
            onReasoning: (text, block) => write({ reasoning: text, block }),
            onHint: (hint) => write(hint),
          }).then(() => {
            try { streamController.close() } catch { /* already cancelled */ }
          })
        },
        cancel() {
          abort.abort()
        },
      })
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    },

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
