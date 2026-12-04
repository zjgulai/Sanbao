import { useEffect, useRef, useState, type ReactNode } from 'react'

import type { DesktopUsage } from '../client/client.js'
import { Composer } from '../composer/desktop-composer.js'
import { SessionActionDock } from './session-action-dock.js'
import type { ActionDockQuotaInfo } from './session-estimate-panel.js'
import type { SessionControlResult } from './session-controls.js'
import type {
  DesktopApprovalGrantScope,
  DesktopApprovals,
  DesktopClarificationAnswer,
  DesktopClarifications,
} from './session.js'

/**
 * CUX-08 (ADR-0585 §5 S5): mutually-exclusive bottom slot swapping Composer <-> Action Dock.
 * Only active pending approvals/clarifications (or newly lapsed requests from the active session)
 * replace the composer; draft text and textarea caret selection survive across Dock lifecycles.
 */

type ComposerProps = Parameters<typeof Composer>[0]

export type SessionComposerSlotProps = ComposerProps & {
  readonly usage?: DesktopUsage | undefined
  readonly approvals?: DesktopApprovals | null
  readonly clarifications?: DesktopClarifications | null
  readonly onAnswerApproval?: (
    requestId: string,
    outcome: 'allowed-once' | 'rejected',
    grantScopes?: readonly DesktopApprovalGrantScope[],
  ) => Promise<SessionControlResult>
  readonly onWithdrawApproval?: (requestId: string) => Promise<SessionControlResult>
  readonly onAnswerClarification?: (
    requestId: string,
    answers: readonly DesktopClarificationAnswer[],
  ) => Promise<SessionControlResult>
  readonly onOpenBilling?: () => void
  readonly onDockSettled?: () => void
}

export function SessionComposerSlot({
  usage,
  approvals = null,
  clarifications = null,
  onAnswerApproval,
  onWithdrawApproval,
  onAnswerClarification,
  onOpenBilling,
  onDockSettled,
  ...composerProps
}: SessionComposerSlotProps): ReactNode {
  const { hasSession, matterRef, workspaceRoot } = composerProps
  const seenPendingIdsRef = useRef<Set<string>>(new Set())
  const dismissedLapsedRef = useRef<Set<string>>(new Set())
  const lastMatterRef = useRef<string | undefined>(matterRef)
  const cursorSelectionRef = useRef<{ readonly start: number; readonly end: number } | null>(null)
  const wasDockActiveRef = useRef(false)
  const [, bumpTick] = useState(0)

  if (lastMatterRef.current !== matterRef) {
    lastMatterRef.current = matterRef
    seenPendingIdsRef.current = new Set()
    dismissedLapsedRef.current = new Set()
  }

  const quota: ActionDockQuotaInfo | null = hasSession && usage?.state === 'read'
    && ((usage.plan.total > 0 && usage.plan.remaining <= 0) || (usage.resources.total > 0 && usage.resources.remaining <= 0))
    ? { exhausted: true, headline: '本月额度已用完', canOpenBilling: onOpenBilling !== undefined }
    : null
  const pendingApprovals = hasSession && approvals?.state === 'read' ? approvals.pending : []
  for (const card of pendingApprovals) {
    seenPendingIdsRef.current.add(card.requestId)
  }
  const pendingClarifications = hasSession && clarifications?.state === 'read' ? clarifications.pending : []
  const rawLapsed = hasSession && approvals?.state === 'read' ? (approvals.lapsed ?? []) : []
  const activeNewlyLapsed = rawLapsed.filter(
    (item) => seenPendingIdsRef.current.has(item.requestId) && !dismissedLapsedRef.current.has(item.requestId),
  )

  const dockActive = quota !== null || pendingApprovals.length > 0 || pendingClarifications.length > 0 || activeNewlyLapsed.length > 0
  const shouldRestoreFocus = wasDockActiveRef.current && !dockActive

  useEffect(() => {
    wasDockActiveRef.current = dockActive
  }, [dockActive])

  if (dockActive) {
    const dockApprovals: DesktopApprovals | null = approvals?.state === 'read'
      ? { ...approvals, lapsed: activeNewlyLapsed }
      : approvals
    return <div className={composerProps.sessionColumn ? 'home-composer home-composer--session' : 'home-composer'} data-composer-dock="active">
      <SessionActionDock
        {...(quota === null ? {} : { quota })}
        approvals={dockApprovals}
        clarifications={clarifications}
        {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
        {...(onAnswerApproval === undefined ? {} : {
          onAnswerApproval: (card, outcome, scopes) => onAnswerApproval(card.requestId, outcome, scopes),
        })}
        {...(onWithdrawApproval === undefined ? {} : {
          onWithdrawApproval: (card) => onWithdrawApproval(card.requestId),
        })}
        {...(onAnswerClarification === undefined ? {} : {
          onAnswerClarification: (card, answers) => onAnswerClarification(card.requestId, answers),
        })}
        onAcknowledgeLapsed={(item) => {
          dismissedLapsedRef.current.add(item.requestId)
          bumpTick((tick) => tick + 1)
          onDockSettled?.()
        }}
        {...(onOpenBilling === undefined ? {} : { onOpenBilling })}
      />
    </div>
  }

  return <Composer
    {...composerProps}
    initialSelection={shouldRestoreFocus ? cursorSelectionRef.current : null}
    restoreFocusOnMount={shouldRestoreFocus}
    onSelectionTrack={(selection) => {
      cursorSelectionRef.current = selection
    }}
  />
}
