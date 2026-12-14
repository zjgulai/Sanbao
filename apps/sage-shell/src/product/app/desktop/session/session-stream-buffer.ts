import type { SessionStreamReasoningBlock } from './session-transport.js'
import { createStreamFrameCoalescer } from './stream-frame-coalescer.js'

/**
 * CUX-02 (ADR-0585 §4.1): rAF-batched streaming buffer + Settling Bridge state machine.
 *
 * Keeps SSE text and reasoning visible across the 0–2s gap between stream EOF and the next
 * durable `/.sage/state` poll, while never scheduling rAF timers outside active streaming.
 */

export type StreamRenderPhase = 'idle' | 'thinking' | 'streaming' | 'settling' | 'durable'

export const STREAM_SETTLING_TIMEOUT_MS = 4_000

export interface SessionStreamBufferSnapshot {
  readonly phase: StreamRenderPhase
  readonly text: string | null
  readonly reasoning: readonly SessionStreamReasoningBlock[]
  readonly matterRef: string | null
}

export interface SessionStreamBufferOptions {
  readonly onChange: (snapshot: SessionStreamBufferSnapshot) => void
  readonly settlingTimeoutMs?: number
  readonly requestFrame?: (callback: () => void) => number
  readonly cancelFrame?: (id: number) => void
  readonly setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  readonly clearTimer?: (id: ReturnType<typeof setTimeout>) => void
}

export interface ReconcileDurableInput {
  readonly matterRef: string | null
  readonly execution: 'idle' | 'executing'
  readonly streamBroken: boolean
  readonly paused: boolean
  readonly hasSettledTurn: boolean
}

export interface SessionStreamBuffer {
  snapshot(): SessionStreamBufferSnapshot
  start(matterRef: string): void
  pushText(delta: string): void
  pushReasoning(delta: string, blockIndex: number): void
  enterSettling(onTimeout?: () => void, onStale?: (retained: SessionStreamBufferSnapshot) => void): boolean
  reconcileDurable(input: ReconcileDurableInput): void
  clear(nextPhase?: 'idle' | 'durable'): void
  dispose(): void
}

const EMPTY_REASONING: readonly SessionStreamReasoningBlock[] = []

function defaultRequestFrame(callback: () => void): number {
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return globalThis.requestAnimationFrame(() => callback())
  }
  return Number(setTimeout(callback, 16))
}

function defaultCancelFrame(id: number): void {
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(id)
    return
  }
  clearTimeout(id)
}

export function createSessionStreamBuffer(options: SessionStreamBufferOptions): SessionStreamBuffer {
  const settlingTimeoutMs = options.settlingTimeoutMs ?? STREAM_SETTLING_TIMEOUT_MS
  const requestFrame = options.requestFrame ?? defaultRequestFrame
  const cancelFrame = options.cancelFrame ?? defaultCancelFrame
  const setTimer = options.setTimer ?? ((cb, ms) => setTimeout(cb, ms))
  const clearTimer = options.clearTimer ?? ((id) => clearTimeout(id))

  let current: SessionStreamBufferSnapshot = {
    phase: 'idle',
    text: null,
    reasoning: EMPTY_REASONING,
    matterRef: null,
  }
  const pendingReasoning = new Map<number, string>()
  let rafId: number | null = null
  let settleTimerId: ReturnType<typeof setTimeout> | null = null
  let settleTimeoutCallback: (() => void) | undefined
  let settleStaleCallback: ((retained: SessionStreamBufferSnapshot) => void) | undefined
  let disposed = false
  let pendingTextFlag = false
  let lastStabilizedText = ''
  // W3: text chunks pass through the shared 16.6ms coalescer + GFM table stabilizer; its own
  // scheduler is disabled because this buffer owns the single rAF that also batches reasoning.
  const coalescer = createStreamFrameCoalescer({
    onFlush: (batch) => { lastStabilizedText = batch.stabilizedText },
    requestFrame: () => 0,
    cancelFrame: () => undefined,
  })

  const emit = (next: SessionStreamBufferSnapshot) => {
    current = next
    if (!disposed) options.onChange(next)
  }

  const cancelArmedFrame = () => {
    if (rafId !== null) {
      cancelFrame(rafId)
      rafId = null
    }
  }

  const cancelSettleTimer = () => {
    if (settleTimerId !== null) {
      clearTimer(settleTimerId)
      settleTimerId = null
    }
    settleTimeoutCallback = undefined
    settleStaleCallback = undefined
  }

  const mergePending = (nextPhaseOverride?: StreamRenderPhase): SessionStreamBufferSnapshot | null => {
    if (!pendingTextFlag && pendingReasoning.size === 0 && nextPhaseOverride === undefined) {
      return null
    }
    let nextText: string
    if (pendingTextFlag) {
      coalescer.flushNow()
      pendingTextFlag = false
      nextText = lastStabilizedText
    } else {
      nextText = current.text ?? ''
    }

    let nextReasoning = current.reasoning
    if (pendingReasoning.size > 0) {
      const blocks = current.reasoning.map((block) => ({ ...block }))
      for (const [blockIndex, delta] of pendingReasoning.entries()) {
        if (delta === '') continue
        const at = blocks.findIndex((item) => item.index === blockIndex)
        if (at < 0) blocks.push({ index: blockIndex, text: delta })
        else blocks[at] = { index: blockIndex, text: blocks[at]!.text + delta }
      }
      pendingReasoning.clear()
      nextReasoning = blocks
    }

    const nextPhase = nextPhaseOverride
      ?? (nextText !== '' || current.phase === 'streaming' ? 'streaming' : 'thinking')

    return {
      phase: nextPhase,
      text: nextText,
      reasoning: nextReasoning,
      matterRef: current.matterRef,
    }
  }

  const flushFrame = () => {
    rafId = null
    if (disposed || (current.phase !== 'thinking' && current.phase !== 'streaming')) return
    const next = mergePending()
    if (next !== null) emit(next)
  }

  const scheduleFrame = () => {
    if (disposed || rafId !== null) return
    if (current.phase !== 'thinking' && current.phase !== 'streaming') return
    rafId = requestFrame(flushFrame)
  }

  const clear = (nextPhase: 'idle' | 'durable' = 'idle') => {
    cancelArmedFrame()
    cancelSettleTimer()
    coalescer.reset()
    pendingTextFlag = false
    lastStabilizedText = ''
    pendingReasoning.clear()
    if (current.phase === nextPhase && current.text === null && current.reasoning.length === 0 && current.matterRef === null) {
      return
    }
    emit({
      phase: nextPhase,
      text: null,
      reasoning: EMPTY_REASONING,
      matterRef: null,
    })
  }

  return {
    snapshot: () => current,

    start(matterRef: string) {
      if (disposed) return
      cancelArmedFrame()
      cancelSettleTimer()
      coalescer.reset()
      pendingTextFlag = false
      lastStabilizedText = ''
      pendingReasoning.clear()
      emit({
        phase: 'thinking',
        text: '',
        reasoning: EMPTY_REASONING,
        matterRef,
      })
    },

    pushText(delta: string) {
      if (disposed || delta === '') return
      if (current.phase !== 'thinking' && current.phase !== 'streaming') return
      coalescer.pushChunk(delta)
      pendingTextFlag = true
      scheduleFrame()
    },

    pushReasoning(delta: string, blockIndex: number) {
      if (disposed || delta === '') return
      if (current.phase !== 'thinking' && current.phase !== 'streaming') return
      pendingReasoning.set(blockIndex, (pendingReasoning.get(blockIndex) ?? '') + delta)
      scheduleFrame()
    },

    enterSettling(onTimeout?: () => void, onStale?: (retained: SessionStreamBufferSnapshot) => void): boolean {
      if (disposed) return false
      if (current.phase === 'idle' || current.phase === 'durable') return false
      if (onTimeout !== undefined) settleTimeoutCallback = onTimeout
      if (onStale !== undefined) settleStaleCallback = onStale
      if (current.phase === 'settling') return true
      cancelArmedFrame()
      const flushed = mergePending('settling') ?? { ...current, phase: 'settling' as const }
      const hasContent = (flushed.text !== null && flushed.text !== '') || flushed.reasoning.length > 0
      if (!hasContent) {
        clear('idle')
        return false
      }
      emit(flushed)
      if (settleTimerId === null) {
        settleTimerId = setTimer(() => {
          const callback = settleTimeoutCallback
          const staleCallback = settleStaleCallback
          const retained = current
          settleTimerId = null
          settleTimeoutCallback = undefined
          settleStaleCallback = undefined
          if ((retained.text !== null && retained.text !== '') || retained.reasoning.length > 0) {
            staleCallback?.(retained)
          }
          clear('idle')
          callback?.()
        }, settlingTimeoutMs)
      }
      return true
    },

    reconcileDurable(input: ReconcileDurableInput) {
      if (disposed) return
      if (current.phase === 'idle' || current.phase === 'durable') return
      if (input.streamBroken || input.matterRef === null || input.matterRef !== current.matterRef) {
        clear('idle')
        return
      }
      if (input.paused) {
        clear('durable')
        return
      }
      if (input.execution !== 'executing') {
        if (input.hasSettledTurn) {
          clear('durable')
        } else if (current.phase === 'thinking' || current.phase === 'streaming') {
          this.enterSettling()
        }
      }
    },

    clear,

    dispose() {
      disposed = true
      cancelArmedFrame()
      cancelSettleTimer()
      coalescer.dispose()
      pendingTextFlag = false
      pendingReasoning.clear()
    },
  }
}
