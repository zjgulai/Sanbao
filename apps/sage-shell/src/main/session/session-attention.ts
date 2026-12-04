/**
 * CUX-15 (B5): cross-matter attention aggregator (`GET /.sage/attention`).
 *
 * Collects three real main-owned signals across active matters:
 *  1. Pending approvals (`approvals.read`) -> `待确认`
 *  2. Pending clarifications (`clarifications.read`) -> `待回答`
 *  3. Failed/interrupted turns recorded by turn-end adjudication -> `没有完成`
 *
 * Bounded scan (`MAX_SCAN = 8`, active matter first then updatedAt desc) matches the relay stores'
 * own active-matter cache capacity so refreshes never evict cached windows.
 */
import type {
  ApprovalStatus,
  AttentionItemView,
  AttentionKind,
  AttentionSummaryView,
  ClarificationStatus,
} from '../../appservice/contracts.js'
import { readSessionBindings } from './session-bindings.js'

const MAX_SCAN = 8
const MAX_LABEL_CHARS = 80
const MAX_FAILED_TRACKED = 64

const KIND_PRIORITY: Readonly<Record<AttentionKind, number>> = {
  approval: 0,
  clarification: 1,
  failed: 2,
}

export interface AttentionActiveMatterFact {
  readonly matterRef: string
  readonly title: string
  readonly updatedAt: string
  readonly active?: boolean
}

export interface SessionAttentionDeps {
  readonly bindingsFile: string
  readonly listActiveMatters: () => readonly AttentionActiveMatterFact[]
  readonly readApprovals: (input: { readonly matterRef: string }) => Promise<ApprovalStatus>
  readonly readClarifications: (input: { readonly matterRef: string }) => Promise<ClarificationStatus>
  readonly now: () => string
}

export interface SessionAttentionStore {
  readonly read: () => Promise<AttentionSummaryView>
  readonly recordTurnEnd: (matterRef: string, endKind: string | null | undefined) => void
  readonly clearFailure: (matterRef: string) => void
}

function clipLabel(raw: string): string {
  const normalized = raw.replace(/\s+/gu, ' ').trim()
  if (normalized === '') return '需要你处理'
  return normalized.length <= MAX_LABEL_CHARS ? normalized : `${normalized.slice(0, MAX_LABEL_CHARS - 1)}…`
}

function failureLabelFor(endKind: string): string {
  if (endKind === 'interrupted') return '回合被中断'
  if (endKind === 'max-tokens') return '回复超出长度上限'
  return '没有完成'
}

export function createSessionAttention(deps: SessionAttentionDeps): SessionAttentionStore {
  const failedByMatter = new Map<string, { readonly endKind: string; readonly label: string; readonly updatedAt: string }>()

  return {
    recordTurnEnd(matterRef: string, endKind: string | null | undefined): void {
      if (matterRef === '') return
      if (endKind === null || endKind === undefined || endKind === '' || endKind === 'completed' || endKind === 'aborted') {
        failedByMatter.delete(matterRef)
        return
      }
      failedByMatter.set(matterRef, {
        endKind,
        label: failureLabelFor(endKind),
        updatedAt: deps.now(),
      })
      if (failedByMatter.size > MAX_FAILED_TRACKED) {
        const oldest = failedByMatter.keys().next().value
        if (oldest !== undefined) failedByMatter.delete(oldest)
      }
    },

    clearFailure(matterRef: string): void {
      if (matterRef !== '') failedByMatter.delete(matterRef)
    },

    async read(): Promise<AttentionSummaryView> {
      const matters = [...deps.listActiveMatters()]
      matters.sort((left, right) => {
        if (Boolean(left.active) !== Boolean(right.active)) return left.active ? -1 : 1
        return right.updatedAt.localeCompare(left.updatedAt) || left.matterRef.localeCompare(right.matterRef)
      })

      const bindingsRead = readSessionBindings({ bindingsFile: deps.bindingsFile })
      const bindings = bindingsRead.state === 'read' ? bindingsRead.bindings : {}
      const candidates = matters.filter((item) => bindings[item.matterRef] !== undefined).slice(0, MAX_SCAN)

      const items: AttentionItemView[] = []

      await Promise.all(candidates.map(async (matter) => {
        const [approvalResult, clarificationResult] = await Promise.all([
          deps.readApprovals({ matterRef: matter.matterRef }).catch((): null => null),
          deps.readClarifications({ matterRef: matter.matterRef }).catch((): null => null),
        ])
        if (approvalResult?.state === 'read') {
          for (const card of approvalResult.pending) {
            const summaryText = card.summary !== undefined
              ? [card.summary.action, card.summary.target].filter((part) => typeof part === 'string' && part.trim() !== '').join(' · ')
              : ''
            items.push({
              kind: 'approval',
              matterRef: matter.matterRef,
              matterTitle: matter.title,
              requestId: card.requestId,
              label: clipLabel(summaryText !== '' ? summaryText : (card.toolName || '需要你确认')),
              updatedAt: matter.updatedAt,
            })
          }
        }
        if (clarificationResult?.state === 'read') {
          for (const card of clarificationResult.pending) {
            const firstQuestion = card.questions[0]?.question ?? card.questions[0]?.header ?? '需要你补充'
            items.push({
              kind: 'clarification',
              matterRef: matter.matterRef,
              matterTitle: matter.title,
              requestId: card.requestId,
              label: clipLabel(firstQuestion),
              updatedAt: card.raisedAt || matter.updatedAt,
            })
          }
        }
      }))

      for (const matter of matters) {
        const failed = failedByMatter.get(matter.matterRef)
        if (failed === undefined) continue
        items.push({
          kind: 'failed',
          matterRef: matter.matterRef,
          matterTitle: matter.title,
          requestId: null,
          label: clipLabel(failed.label),
          updatedAt: failed.updatedAt,
        })
      }

      items.sort((left, right) => {
        const rank = KIND_PRIORITY[left.kind] - KIND_PRIORITY[right.kind]
        if (rank !== 0) return rank
        return right.updatedAt.localeCompare(left.updatedAt) || left.matterRef.localeCompare(right.matterRef)
      })

      let approval = 0
      let clarification = 0
      let failed = 0
      for (const item of items) {
        if (item.kind === 'approval') approval += 1
        else if (item.kind === 'clarification') clarification += 1
        else failed += 1
      }

      return {
        state: 'read',
        total: items.length,
        counts: { approval, clarification, failed },
        items,
        updatedAt: deps.now(),
      }
    },
  }
}
