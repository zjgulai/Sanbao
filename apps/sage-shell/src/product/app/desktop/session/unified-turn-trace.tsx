import { useEffect, useRef, type ReactNode } from 'react'

import { ThinkingDot } from '../ui/atelier-primitives.js'
import { Icon } from '../ui/icons.js'
import type { ConversationNode, StepItem } from './session-assembly.js'
import { ReasoningDisclosure } from './session-message-items.js'
import type { SessionStreamReasoningBlock } from './session-transport.js'

export function formatTurnElapsedMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatSettledThinkDuration(durationMs: number | null | undefined): string | null {
  if (durationMs === null || durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0) return null
  if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(1)}s`
  const minutes = Math.floor(durationMs / 60_000)
  const seconds = Math.round((durationMs % 60_000) / 1000)
  return seconds === 0 ? `${String(minutes)}m` : `${String(minutes)}m${String(seconds)}s`
}

export function StatusGlyph({ status }: { readonly status: Extract<ConversationNode, { kind: 'turn-status' }>['status'] }): ReactNode {
  if (status.type === 'running') return <ThinkingDot className="sage-status-dot" />
  if (status.type === 'complete') return <Icon name="check" size={14} />
  if (status.type === 'requires-action') return <Icon name="clock" size={14} />
  return <Icon name={status.reason === 'stopped' ? 'stop' : 'close'} size={14} />
}

export function StepRow({ step }: { readonly step: StepItem }): ReactNode {
  const hunks = step.hunks ?? []
  return <li className="session-step-row" data-step-state={step.state} data-step-ref={step.detailRef}>
    <Icon name={step.state === 'running' ? 'progress' : step.state === 'done' ? 'check' : 'close'} size={14} />
    <span className="session-step-verb">{step.verb}</span>
    {step.target !== null ? <span className="session-step-target">{step.target}</span> : null}
    <span className="session-step-state">{step.state === 'running' ? '进行中' : step.state === 'done' ? '完成' : '没成功'}</span>
    {(step.techDetail !== undefined && step.techDetail !== '') || hunks.length > 0
      ? <details className="sage-tech-detail" data-tech-detail="true">
        <summary>展开原始诊断详情</summary>
        {step.techDetail !== undefined && step.techDetail !== '' ? <span>{step.techDetail}</span> : null}
        {hunks.map((hunk, hunkIdx) => <div className="diff-hunk" key={hunkIdx}>
          {hunk.old !== null
            ? <pre className="diff-old">{hunk.old.split('\n').map((line, lineIdx) => <div key={lineIdx}>{`- ${line}`}</div>)}</pre>
            : null}
          {hunk.new !== null
            ? <pre className="diff-new">{hunk.new.split('\n').map((line, lineIdx) => <div key={lineIdx}>{`+ ${line}`}</div>)}</pre>
            : null}
        </div>)}
      </details>
      : null}
  </li>
}

export interface D97KbLoadedContextItem {
  readonly id: string
  readonly title: string
  readonly sourceKind?: string
}

export interface D97KbLoadedContextSummary {
  readonly loadedItems: ReadonlyArray<D97KbLoadedContextItem>
  readonly skippedByIntersectionCount: number
}

let latestD97LoadedContext: D97KbLoadedContextSummary | null = null

export function setD97LatestLoadedContext(summary: D97KbLoadedContextSummary | null): void {
  latestD97LoadedContext = summary
}

export function getD97LatestLoadedContext(): D97KbLoadedContextSummary | null {
  return latestD97LoadedContext
}

export function deriveD97LoadedContextFromSteps(steps: readonly StepItem[]): D97KbLoadedContextSummary | null {
  const loadedItems: D97KbLoadedContextItem[] = []
  let skippedByIntersectionCount = 0
  for (const step of steps) {
    const raw = `${step.verb} ${step.target ?? ''} ${step.detailRef} ${step.techDetail ?? ''}`
    const skipMatch = /跳过\s*(\d+)\s*条/u.exec(raw)
    if (skipMatch !== null) skippedByIntersectionCount = Math.max(skippedByIntersectionCount, Number.parseInt(skipMatch[1]!, 10))
    if (/知识|knowledge|\bkb:/iu.test(raw)) {
      loadedItems.push({
        id: step.callId,
        title: step.target !== null && step.target !== '' ? step.target : step.verb,
        sourceKind: /mcp|外部/iu.test(raw) ? '外部知识' : '本地知识',
      })
    }
  }
  if (loadedItems.length === 0 && skippedByIntersectionCount === 0) return latestD97LoadedContext
  return { loadedItems, skippedByIntersectionCount }
}

export interface UnifiedTurnTraceProps {
  readonly status: Extract<ConversationNode, { kind: 'turn-status' }>['status']
  readonly headline: string
  readonly steps?: readonly StepItem[]
  readonly reasoningBlocks?: readonly SessionStreamReasoningBlock[]
  readonly elapsedSeconds?: number
  readonly durationMs?: number | null
  readonly knowledgeRefCount?: number
  readonly hasAnswerText?: boolean
  readonly onFocusActionDock?: (() => void) | undefined
  readonly expandedReasoningIndices?: ReadonlySet<number> | undefined
  readonly foldReplyProcess?: boolean
  readonly onToggleReasoningBlock?: ((blockIndex: number) => void) | undefined
  readonly loadedContextSummary?: D97KbLoadedContextSummary | undefined
}

/**
 * Wave D9.6 (Loop 02, Segment 1): unified 4-in-1 collapsible process rail merging
 * reasoning blocks, tool-call pills, live/settled elapsed duration, and knowledge ref count.
 * Uses uncontrolled <details> so native summary.click() stays synchronous while auto-folding
 * the instant answer streaming starts (unless the user manually toggled it).
 */
export function UnifiedTurnTrace({
  status,
  headline,
  steps = [],
  reasoningBlocks = [],
  elapsedSeconds = 0,
  durationMs = null,
  knowledgeRefCount = 0,
  hasAnswerText = true,
  onFocusActionDock,
  expandedReasoningIndices,
  foldReplyProcess = true,
  onToggleReasoningBlock,
  loadedContextSummary,
}: UnifiedTurnTraceProps): ReactNode {
  const running = status.type === 'running'
  const toolCount = steps.length
  const effectiveLoadedContext = loadedContextSummary ?? deriveD97LoadedContextFromSteps(steps)
  const hasDisclosure = toolCount > 0 || reasoningBlocks.length > 0 || effectiveLoadedContext !== null
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const userToggledRef = useRef(false)
  const programmaticToggleRef = useRef(false)
  const prevHasAnswerRef = useRef(hasAnswerText)
  const reasoningCharLen = reasoningBlocks.reduce((sum, b) => sum + b.text.length, 0)
  const mmss = formatTurnElapsedMmSs(elapsedSeconds)
  const settledDuration = formatSettledThinkDuration(durationMs)

  // Auto-open only while actively reasoning with no answer text yet; settled turns always start closed.
  const initialOpenRef = useRef(running && !hasAnswerText && reasoningBlocks.length > 0)

  useEffect(() => {
    const transitionedToAnswer = !prevHasAnswerRef.current && hasAnswerText
    prevHasAnswerRef.current = hasAnswerText
    if (transitionedToAnswer && !userToggledRef.current && detailsRef.current !== null && detailsRef.current.open) {
      programmaticToggleRef.current = true
      detailsRef.current.open = false
    }
  }, [hasAnswerText])

  useEffect(() => {
    if (!running || hasAnswerText || scrollRef.current === null) return
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight
  }, [running, hasAnswerText, reasoningCharLen])

  const actionButton = status.type === 'requires-action' && onFocusActionDock !== undefined
    ? <button type="button" className="text-button" aria-label="前往处理待确认事项" onClick={(event) => {
      event.preventDefault()
      event.stopPropagation()
      onFocusActionDock()
    }}>
      去处理 <Icon name="down" size={14} />
    </button>
    : null

  const isGenericThinkingHeadline = headline === '' || headline === '正在思考'
  const renderRunningSummaryContent = (): ReactNode => {
    if (isGenericThinkingHeadline) {
      const label = toolCount > 0
        ? `正在思考 · 已调用 ${String(toolCount)} 项工具 · ${mmss}`
        : `正在思考 · ${mmss}`
      return <>
        <ThinkingDot className="sage-status-dot" />
        <span className="session-turn-headline" data-elapsed-mmss={mmss}>{label}</span>
      </>
    }
    return <>
      <ThinkingDot className="sage-status-dot" />
      <span className="session-turn-headline" data-elapsed-mmss={mmss}>{headline}</span>
      {elapsedSeconds > 0
        ? <span className="unified-trace-meta">{` · ${toolCount > 0 ? `已调用 ${String(toolCount)} 项工具 · ` : ''}${String(elapsedSeconds)}s`}</span>
        : toolCount > 0
          ? <span className="unified-trace-meta">{` · 已调用 ${String(toolCount)} 项工具`}</span>
          : null}
    </>
  }

  const hasSettledMetrics = status.type === 'complete' && settledDuration !== null && (toolCount > 0 || knowledgeRefCount > 0)
  const headlineHasTurnMetrics = /(?:用时|步)/u.test(headline)
  const settledSummaryText = hasSettledMetrics
    ? (headlineHasTurnMetrics
      ? `${headline} · 调用 ${String(toolCount)} 项工具 · 引用 ${String(knowledgeRefCount)} 份资料`
      : `已完成 · 已思考 ${settledDuration} · 调用 ${String(toolCount)} 项工具 · 引用 ${String(knowledgeRefCount)} 份资料`)
    : headline

  if (!hasDisclosure) {
    return <p className="session-turn-headline thinking-trace-summary unified-turn-trace-pill">
      {running ? renderRunningSummaryContent() : <>
        <StatusGlyph status={status} />
        <span>{settledSummaryText}</span>
      </>}
      {actionButton}
    </p>
  }

  const renderBody = (): ReactNode => (
    <div className="thinking-trace-body">
      {reasoningBlocks.length > 0
        ? <div className="unified-thinking-scroll" ref={scrollRef}>
          <ul className="session-step-list">
            {reasoningBlocks.map((block) => {
              const controlled = onToggleReasoningBlock !== undefined && expandedReasoningIndices !== undefined
                ? (foldReplyProcess ? expandedReasoningIndices.has(block.index) : !expandedReasoningIndices.has(block.index))
                : undefined
              return <li className="session-step-reasoning" key={`reasoning-${String(block.index)}`}>
                <ReasoningDisclosure
                  block={block}
                  running={running}
                  expanded={controlled}
                  onToggle={onToggleReasoningBlock === undefined ? undefined : () => onToggleReasoningBlock(block.index)}
                />
              </li>
            })}
          </ul>
        </div>
        : null}
      {steps.length > 0
        ? <ul className="session-step-list">
          {steps.map((step) => <StepRow step={step} key={step.callId} />)}
        </ul>
        : null}
      {effectiveLoadedContext !== null
        ? <section className="d97-loaded-context" aria-label="本次实际装载上下文">
          <div className="d97-loaded-context-head"><strong>本次实际装载上下文</strong><span>已选择 ≠ 已加载</span></div>
          {effectiveLoadedContext.loadedItems.length > 0
            ? <ul className="d97-loaded-context-list">{effectiveLoadedContext.loadedItems.map((it) => (
              <li key={it.id}><span>{it.title}</span>{it.sourceKind ? <span className="d97-loaded-context-tag">{it.sourceKind}</span> : null}</li>
            ))}</ul>
            : <p className="page-note">本轮未装载知识条目</p>}
          <p className="d97-loaded-context-skip">{`因六层权限交集跳过 ${String(effectiveLoadedContext.skippedByIntersectionCount)} 条`}</p>
        </section>
        : null}
    </div>
  )

  return <details
    ref={detailsRef}
    className="session-turn-steps thinking-trace-rail unified-turn-trace"
    open={initialOpenRef.current || undefined}
    onToggle={() => {
      if (programmaticToggleRef.current) {
        programmaticToggleRef.current = false
        return
      }
      userToggledRef.current = true
    }}
  >
    <summary className="thinking-trace-summary unified-turn-trace-pill">
      {running
        ? renderRunningSummaryContent()
        : <>
          <span className="session-turn-headline">
            <StatusGlyph status={status} />
            <span>{settledSummaryText}</span>
          </span>
          {!hasSettledMetrics && toolCount > 0
            ? <span className="unified-trace-meta">{` · 查看步骤（${String(toolCount)}）`}</span>
            : null}
        </>}
      {actionButton}
    </summary>
    {renderBody()}
  </details>
}
