import { Fragment, type ReactNode } from 'react'
import { MarkdownText } from '../../markdown.js'
import { Icon } from '../ui/icons.js'
import { toolStateLabel, toolVerb } from './session-copy.js'
import { ReasoningDisclosure } from './session-message-items.js'
import { MessageFlagBadge } from './session-message-flag.js'
import { ApprovalPendingCard, ClarificationPendingCard } from './session-control-sections.js'
import type {
  DesktopApprovalCard,
  DesktopApprovalGrantScope,
  DesktopClarificationAnswer,
  DesktopClarificationCard,
} from './session.js'
import type { SessionControlResult } from './session-controls.js'
import type { DesktopStreamPart, DesktopTurnStream } from './session-turns.js'

// ADR-0546 D11 (X-C02): the default view speaks business copy from session-copy.ts.
// The raw tool name, diff counts and the old labels stay on data-* attributes and the
// tech-detail subtree — banned-word gate covers everything outside it.
const TOOL_STATE_ICON: Readonly<Record<'running' | 'done' | 'failed', 'progress' | 'check' | 'close'>> = {
  running: 'progress', done: 'check', failed: 'close',
}

/** W8-B (now X-C02): one tool call as a compact in-flow row. The default view names the
 *  business verb (「处理数据」), never the raw tool name or diff counts; both survive on
 *  data-tool-name / data-diff for the tech-detail subtree, which is exempt from the gate. */
function StreamToolRow({ part }: { readonly part: Extract<DesktopStreamPart, { readonly kind: 'tool' }> }): ReactNode {
  const diff = part.added !== null || part.removed !== null
    ? ` +${String(part.added ?? 0)} −${String(part.removed ?? 0)}`
    : ''
  return <div className="stream-tool-slot" data-tool-call={part.callId}>
    <div className="stream-tool" data-tool-state={part.state} data-tool-name={part.name} {...(diff === '' ? {} : { 'data-diff': diff })}>
      <Icon name={TOOL_STATE_ICON[part.state]} size={16} />
      <span className="stream-tool-name">{toolVerb(part.name)}</span>
      {part.file !== null ? <span className="stream-tool-file">{part.file}</span> : null}
      <span className="stream-tool-state">{toolStateLabel(part.state)}</span>
    </div>
    {part.resultText !== null && part.resultText !== ''
      ? <details className="stream-tool-result">
        <summary>结果</summary>
        <pre>{part.resultText}</pre>
      </details>
      : null}
  </div>
}

export interface SessionTurnStreamProps {
  readonly turns: readonly DesktopTurnStream[]
  /** callId → pending approval card; the card renders right after its guarded tool row. */
  readonly approvalCards: ReadonlyMap<string, DesktopApprovalCard>
  /** runSeq → pending clarification cards; they render at the run's ask_user_question call
   *  (or the run's last part when no such call survived the part bound). */
  readonly clarificationCards: ReadonlyMap<number, readonly DesktopClarificationCard[]>
  readonly onApprovalAnswer?: (requestId: string, outcome: 'allowed-once' | 'rejected', grantScopes?: readonly DesktopApprovalGrantScope[]) => Promise<SessionControlResult>
  readonly onApprovalWithdraw?: (requestId: string) => Promise<SessionControlResult>
  readonly matterRef?: string
  readonly workspaceRoot?: string
  readonly onClarificationAnswer?: (requestId: string, answers: readonly DesktopClarificationAnswer[]) => Promise<SessionControlResult>
  /** The user bubble with its real edit/flag wiring — supplied by the view so requestId →
   *  transcript-index facts stay in one place. */
  readonly renderUserPart: (part: Extract<DesktopStreamPart, { readonly kind: 'user' }>) => ReactNode
  /** Rendered once inside the newest turn's assistant body — reply actions and the settled
   *  process fold belong to the last reply, and the view owns that JSX (it returns null when
   *  the last turn has no reply to act on). */
  readonly renderLastTurnTail?: () => ReactNode
  /** The `a:{turn}` flag badge's owner turn — shown on that turn's assistant heading. */
  readonly flaggedTurn?: number | null
  readonly onOpenExternal?: (url: string) => void
}

/** W8-B: the transcript as ordered turns — user prompts, reasoning disclosures, tool rows and
 *  reply text in durable seq order, with pending approvals/clarifications inline at the run
 *  position their facts name. An anchor the projection cannot prove renders nothing here —
 *  the pending strip keeps the card (the view computes both sets from the same facts). */
export function SessionTurnStream({
  turns, approvalCards, clarificationCards,
  onApprovalAnswer, onApprovalWithdraw, matterRef, workspaceRoot, onClarificationAnswer,
  renderUserPart, renderLastTurnTail, flaggedTurn = null, onOpenExternal,
}: SessionTurnStreamProps): ReactNode {
  // Per turn, the part index after which clarification cards land: the last ask_user_question
  // tool call when one exists, else the turn's last part. -1 = no anchor (never happens for a
  // mapped runSeq — the fallback covers it — but stays honest if parts are empty).
  const clarificationAnchor = new Map<number, number>()
  for (const turn of turns) {
    if ((clarificationCards.get(turn.runSeq) ?? []).length === 0) continue
    let anchor = -1
    for (let index = 0; index < turn.parts.length; index += 1) {
      const part = turn.parts[index]
      if (part !== undefined && part.kind === 'tool' && part.name === 'ask_user_question') anchor = index
    }
    clarificationAnchor.set(turn.runSeq, anchor >= 0 ? anchor : turn.parts.length - 1)
  }
  const renderClarifications = (turn: DesktopTurnStream, partIndex: number): ReactNode => {
    if (clarificationAnchor.get(turn.runSeq) !== partIndex) return null
    return (clarificationCards.get(turn.runSeq) ?? []).map((card) => <ClarificationPendingCard key={card.requestId} card={card}
      {...(onClarificationAnswer === undefined ? {} : { onAnswer: onClarificationAnswer })} />)
  }
  const lastTurnIndex = turns.length - 1
  return <>
    {turns.map((turn, turnIndex) => {
      const isLastTurn = turnIndex === lastTurnIndex
      const hasAssistantParts = turn.parts.some((part) => part.kind !== 'user')
      return <div className="turn-stream" key={turn.runSeq} data-turn-run={turn.runSeq}>
        {turn.parts.map((part, partIndex) => {
          if (part.kind !== 'user') return null
          return <Fragment key={`u:${String(part.seq)}`}>
            {renderUserPart(part)}
            {renderClarifications(turn, partIndex)}
          </Fragment>
        })}
        {hasAssistantParts
          ? <div className="assistant-message turn-stream-body">
            <div className="assistant-heading">
              <strong>Sage</strong>
              {turn.turn !== null && turn.turn === flaggedTurn ? <MessageFlagBadge /> : null}
            </div>
            {turn.parts.map((part, partIndex) => {
              if (part.kind === 'user') return null
              const key = `${part.kind}:${String(part.seq)}`
              if (part.kind === 'reasoning') {
                return <div key={key} className="turn-stream-part">
                  <ReasoningDisclosure block={{ index: part.seq, text: part.text }} running={false} />
                  {renderClarifications(turn, partIndex)}
                </div>
              }
              if (part.kind === 'tool') {
                const approval = approvalCards.get(part.callId)
                return <div key={key} className="turn-stream-part">
                  <StreamToolRow part={part} />
                  {approval !== undefined
                    ? <ApprovalPendingCard card={approval}
                      {...(onApprovalAnswer === undefined ? {} : { onAnswer: onApprovalAnswer })}
                      {...(onApprovalWithdraw === undefined ? {} : { onWithdraw: onApprovalWithdraw })}
                      {...(matterRef === undefined ? {} : { matterRef })}
                      {...(workspaceRoot === undefined ? {} : { workspaceRoot })} />
                    : null}
                  {renderClarifications(turn, partIndex)}
                </div>
              }
              return <div key={key} className="turn-stream-part reply-body">
                <MarkdownText text={part.text} {...(onOpenExternal === undefined ? {} : { onOpenExternal })} />
                {renderClarifications(turn, partIndex)}
              </div>
            })}
            {isLastTurn && renderLastTurnTail !== undefined ? renderLastTurnTail() : null}
          </div>
          : null}
        {turn.partsTruncated
          ? <p className="control-note" data-turn-parts-truncated="true">本回合内容较长，早期过程已折叠（显示最近部分）。</p>
          : null}
        {/* X-C04 (ADR-0546 §6.4): one failure home per turn — the named failure card at the
            transcript tail speaks for the whole turn; the raw message drops to data-*
            (tech-detail path), never rendered twice in the default view. */}
        {turn.endKind === 'error' && turn.endError !== null
          ? <p className="control-note" data-turn-error={turn.endError.code} data-turn-error-message={turn.endError.message} role="status">这一步没有完成，处理办法见下方失败说明。</p>
          : null}
      </div>
    })}
  </>
}
