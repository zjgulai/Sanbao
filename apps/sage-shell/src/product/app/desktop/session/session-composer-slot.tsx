import { useEffect, useRef, useState, type ReactNode } from 'react'

import { classifyMcpToolClass } from '../../../../base/mcp-tool-classifier.js'
import type { DesktopUsage } from '../client/client.js'
import { Composer } from '../composer/desktop-composer.js'
import { SmartExpertRecommendationBar } from '../composer/smart-expert-router.js'
import { SessionActionDock } from './session-action-dock.js'
import type { ActionDockQuotaInfo, EstimatePanelData } from './session-estimate-panel.js'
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
    capabilityLease?: boolean,
  ) => Promise<SessionControlResult>
  readonly onWithdrawApproval?: (requestId: string) => Promise<SessionControlResult>
  readonly onAnswerClarification?: (
    requestId: string,
    answers: readonly DesktopClarificationAnswer[],
  ) => Promise<SessionControlResult>
  readonly estimate?: EstimatePanelData | null
  readonly onRequestEstimate?: () => void
  readonly onApproveEstimate?: () => void
  readonly onRejectEstimate?: () => void
  readonly onEditScope?: (nextScope: string) => void
  readonly onRetryEstimate?: () => void
  readonly onExpandKnowledgeScope?: (connectorId: string) => Promise<SessionControlResult | void> | void
  readonly onOpenBilling?: () => void
  readonly onResumeAfterQuota?: () => void
  readonly onDockSettled?: () => void
}

export function SessionComposerSlot({
  usage,
  approvals = null,
  clarifications = null,
  estimate,
  onRequestEstimate,
  onApproveEstimate,
  onRejectEstimate,
  onEditScope,
  onRetryEstimate,
  onExpandKnowledgeScope,
  onAnswerApproval,
  onWithdrawApproval,
  onAnswerClarification,
  onOpenBilling,
  onResumeAfterQuota,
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

  const cloudExceeded = hasSession && usage?.state === 'read'
    && ((usage.plan.total > 0 && usage.plan.remaining <= 0) || (usage.resources.total > 0 && usage.resources.remaining <= 0))
  const localExceeded = hasSession && composerProps.localTokenLimits?.state === 'read'
    && composerProps.localTokenLimits.status === 'exceeded'
  const quota: ActionDockQuotaInfo | null = cloudExceeded
    ? { exhausted: true, headline: '本月额度已用完', canOpenBilling: onOpenBilling !== undefined }
    : localExceeded
      ? {
          exhausted: true,
          headline: '本机用量已达上限',
          detail: '已保留当前输入草稿与任务说明；可前往「用量与账单」调整本机上限后继续。',
          code: 'local-token-limit-exceeded',
          canOpenBilling: onOpenBilling !== undefined,
          resumeLabel: '调整后继续',
        }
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

  const dockEstimate: EstimatePanelData | null = estimate !== undefined
    ? estimate
    : pendingApprovals.length > 0
      ? usage?.state === 'read' && (usage.plan.total > 0 || usage.resources.total > 0)
        ? {
          state: 'estimated',
          scopeSummary: workspaceRoot ? '工作区与单次工具调用' : '当前对话单次工具调用',
          estimatedUsageLabel: usage.plan.total > 0
            ? `当前计划剩余 ${String(usage.plan.remaining)} / ${String(usage.plan.total)}`
            : `当前资源剩余 ${String(usage.resources.remaining)} / ${String(usage.resources.total)}`,
        }
        : {
          state: 'pending-estimate',
          scopeSummary: workspaceRoot ? '工作区与单次工具调用' : '当前对话单次工具调用',
          estimatedUsageLabel: null,
        }
      : null
  const dockActive = quota !== null
    || pendingApprovals.length > 0
    || pendingClarifications.length > 0
    || activeNewlyLapsed.length > 0
    || (dockEstimate !== null && dockEstimate !== undefined)
  const shouldRestoreFocus = wasDockActiveRef.current && !dockActive

  useEffect(() => {
    wasDockActiveRef.current = dockActive
  }, [dockActive])

  if (dockActive) {
    const dockApprovals: DesktopApprovals | null = approvals?.state === 'read'
      ? { ...approvals, lapsed: activeNewlyLapsed }
      : approvals
    const firstApproval = pendingApprovals[0]
    const firstApprovalIsMcpWrite = firstApproval !== undefined
      && firstApproval.toolName.startsWith('mcp__')
      && classifyMcpToolClass(firstApproval.toolName) === 'write'
    const derivedGrantScopes: DesktopApprovalGrantScope[] = []
    if (firstApproval !== undefined && !firstApprovalIsMcpWrite) {
      if (matterRef !== undefined && matterRef !== '') {
        derivedGrantScopes.push({ scope: 'matter', ref: matterRef, allowedOnce: false, expiresAt: null })
      }
      if (workspaceRoot !== undefined && workspaceRoot !== '') {
        derivedGrantScopes.push({ scope: 'workspace', ref: workspaceRoot, allowedOnce: false, expiresAt: null })
      }
    }
    return <div className={composerProps.sessionColumn ? 'home-composer home-composer--session' : 'home-composer'} data-composer-dock="active">
      <SessionActionDock
        {...(quota === null ? {} : { quota })}
        approvals={dockApprovals}
        clarifications={clarifications}
        {...(derivedGrantScopes.length > 0 ? { grantScopes: derivedGrantScopes } : {})}
        {...(dockEstimate === null ? {} : { estimate: dockEstimate })}
        {...(workspaceRoot === undefined ? {} : { workspaceRoot })}
        {...(onRequestEstimate === undefined ? {} : { onRequestEstimate })}
        {...(onApproveEstimate === undefined ? {} : { onApproveEstimate })}
        {...(onRejectEstimate === undefined ? {} : { onRejectEstimate })}
        {...(onEditScope === undefined ? {} : { onEditScope })}
        {...(onRetryEstimate === undefined ? {} : { onRetryEstimate })}
        {...(onExpandKnowledgeScope === undefined ? {} : { onExpandKnowledgeScope })}
        {...(onAnswerApproval === undefined ? {} : {
          onAnswerApproval: (card, outcome, scopes, capabilityLease) =>
            capabilityLease === true
              ? onAnswerApproval(card.requestId, outcome, scopes, true)
              : onAnswerApproval(card.requestId, outcome, scopes),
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
        {...(onResumeAfterQuota === undefined ? {} : { onResumeAfterQuota })}
      />
    </div>
  }

  const openExpertPicker = (): void => {
    if (typeof document === 'undefined') return
    document.querySelector<HTMLButtonElement>('button.composer-entry[aria-label="专家"], button.composer-binding')?.click()
  }

  return <>
    {!hasSession && !composerProps.expertLocked && composerProps.onPickExpert !== undefined
      ? <SmartExpertRecommendationBar
        draft={composerProps.draft}
        activeExpert={composerProps.activeExpert ?? null}
        onApply={(expert) => composerProps.onPickExpert?.(expert)}
        onSwitch={openExpertPicker}
      />
      : null}
    <Composer
      {...composerProps}
      initialSelection={shouldRestoreFocus ? cursorSelectionRef.current : null}
      restoreFocusOnMount={shouldRestoreFocus}
      onSelectionTrack={(selection) => {
        cursorSelectionRef.current = selection
      }}
    />
  </>
}
