import type { ReactNode } from 'react'

import type { DesktopAcceptance, DesktopArtifacts } from '../client/client.js'
import type { DesktopApprovals } from './session-approvals.js'
import type { DesktopClarifications, DesktopToolResults } from './session.js'

/** W1 (2026-11-20 session redesign, direction A + C): the top-bar stage rail. Every stage
 *  state is derived from props the projection already delivered — the rail never invents a
 *  phase. `done` = durable evidence exists, `waiting` = a real pending item needs the user,
 *  `active` = work is in flight right now, `error` = the last turn failed, `todo` = no fact yet. */
export type SessionStageState = 'done' | 'active' | 'waiting' | 'error' | 'todo'

export interface SessionStage {
  readonly id: 'created' | 'evidence' | 'clarify' | 'run' | 'artifact' | 'receipt'
  readonly label: string
  readonly state: SessionStageState
  readonly hint: string | null
}

export interface SessionStageRailInput {
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly paused: boolean
  readonly streamBroken: boolean
  readonly approvals: DesktopApprovals | null
  readonly clarifications: DesktopClarifications | null
  readonly toolResults: DesktopToolResults | null
  readonly artifacts?: DesktopArtifacts
  readonly acceptance?: DesktopAcceptance
}

export function sessionStages(input: SessionStageRailInput): readonly SessionStage[] {
  const executing = input.execution === 'executing'
  const evidenceCount = input.toolResults !== null && input.toolResults.state === 'read'
    ? input.toolResults.results.length
    : 0
  const approvalPending = input.approvals !== null && input.approvals.state === 'read' ? input.approvals.pending.length : 0
  const clarificationPending = input.clarifications !== null && input.clarifications.state === 'read' ? input.clarifications.pending.length : 0
  const decisionPending = approvalPending + clarificationPending
  // `lapsed` is an expiry, not a user decision — it never marks 澄清 done.
  const decisionAnswered = (input.clarifications !== null && input.clarifications.state === 'read' && input.clarifications.receipts.length > 0)
    || (input.approvals !== null && input.approvals.state === 'read'
      && ((input.approvals.receipts?.length ?? 0) > 0 || (input.approvals.activeGrants?.length ?? 0) > 0))
  const artifactCount = input.artifacts !== undefined && input.artifacts.state === 'read' ? input.artifacts.cards.length : 0
  const receiptCount = input.acceptance !== undefined && input.acceptance.state === 'read' ? input.acceptance.decisions.length : 0

  const runState: SessionStageState = input.streamBroken ? 'error'
    : input.lastTurnEnd === 'error' ? 'error'
      : executing ? 'active'
        : input.lastTurnEnd !== null ? 'done' : 'todo'
  const runHint = input.streamBroken ? '连接中断'
    : input.lastTurnEnd === 'error' ? '本轮失败'
      : executing ? (input.paused ? '已暂停' : '正在执行')
        : null

  return [
    { id: 'created', label: '创建', state: 'done', hint: '已交办' },
    {
      id: 'evidence', label: '证据',
      state: evidenceCount > 0 ? 'done' : executing ? 'active' : 'todo',
      hint: evidenceCount > 0 ? `${String(evidenceCount)} 项执行记录` : null,
    },
    {
      id: 'clarify', label: '澄清',
      state: decisionPending > 0 ? 'waiting' : decisionAnswered ? 'done' : 'todo',
      hint: decisionPending > 0
        ? `待你：${[approvalPending > 0 ? `批准 ${String(approvalPending)}` : null, clarificationPending > 0 ? `回答 ${String(clarificationPending)}` : null].filter((part) => part !== null).join(' · ')}`
        : null,
    },
    { id: 'run', label: '运行', state: runState, hint: runHint },
    {
      id: 'artifact', label: '产物',
      state: artifactCount > 0 ? 'done' : 'todo',
      hint: artifactCount > 0 ? `${String(artifactCount)} 个产物` : null,
    },
    {
      id: 'receipt', label: '回执',
      state: receiptCount > 0 ? 'done' : 'todo',
      hint: receiptCount > 0 ? `${String(receiptCount)} 项验收` : null,
    },
  ]
}

export function SessionStageRail(props: SessionStageRailInput): ReactNode {
  const stages = sessionStages(props)
  // aria-current marks where the task actually is: a waiting decision outranks the first
  // unfinished stage, because it is the thing blocking progress right now.
  const waitingIndex = stages.findIndex((stage) => stage.state === 'waiting')
  const currentIndex = waitingIndex >= 0 ? waitingIndex : stages.findIndex((stage) => stage.state !== 'done')
  return <nav className="session-stages" aria-label="任务进度">
    <ol>
      {stages.map((stage, index) => <li key={stage.id} data-stage-state={stage.state}
        aria-current={index === currentIndex ? 'step' : undefined}>
        <span className="session-stage-dot" aria-hidden="true" />
        <span className="session-stage-label">{stage.label}</span>
        {stage.hint !== null && (stage.state === 'waiting' || stage.state === 'active' || stage.state === 'error')
          ? <span className="session-stage-hint">{stage.hint}</span>
          : null}
      </li>)}
    </ol>
  </nav>
}
