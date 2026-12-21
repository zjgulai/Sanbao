import { join } from 'node:path'
import type { SagePaths } from '../profile/paths.js'
import type { SessionChannelStatus } from '../appservice/contracts.js'
import { EXPERT_REGISTRY } from '../product/expert-registry.generated.js'
import { isMgtAdvisoryRef, MGT_ADVISORY_FORBIDDEN_CODE } from '../product/experts/mgt-advisory.js'
import { readExpertDirectory } from './extensions/expert-directory-store.js'
import { createAccessPlanReceiptQueue } from './commerce/access-plan-receipt-queue.js'
import { createPlaybookStore } from './knowledge/playbook-store.js'
import type { SessionChannel } from './session/session-channel.js'
import { DATA_FILES } from '../persistence/data-files.js'
import { totalTokensOf } from './observability/run-telemetry.js'
import { TOKEN_LIMIT_EXCEEDED_CODE, type TokenLimitStore } from './observability/token-limit-store.js'
import { sanitizeSellerOutputText } from './domain/seller-output-guard.js'

const VERIFIER_PASS_LINE = /^\s*\[VERIFIER_PASS\]\s*$/mu
const VERIFIER_REJECT_LINE = /^\s*\[VERIFIER_REJECT\]\s*$/mu

function stripMarkdownCodeFences(text: string): string {
  const lines = text.split(/\r?\n/u)
  const out: string[] = []
  let activeFence: '`' | '~' | null = null
  for (const line of lines) {
    const fence = /^\s*(```+|~~~+)/u.exec(line)?.[1]?.[0] as '`' | '~' | undefined
    if (fence !== undefined) {
      if (activeFence === null) {
        activeFence = fence
        continue
      }
      if (activeFence === fence) {
        activeFence = null
        continue
      }
    }
    if (activeFence === null) out.push(line)
  }
  return out.join('\n')
}

export type VerifierVerdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'verifier-rejected' | 'verifier-verdict-missing' }

/**
 * NA-05 (ADR-0586 §5.5): Strict fail-closed judgment for verifier steps.
 *
 * Ignores fenced code blocks and requires a standalone verdict line:
 * - standalone `[VERIFIER_REJECT]` (with or without pass) -> failed (`verifier-rejected`)
 * - standalone `[VERIFIER_PASS]` without reject -> ok (`true`)
 * - missing standalone verdict line -> failed (`verifier-verdict-missing`)
 */
export function evaluateVerifierReply(replyText: string): VerifierVerdict {
  const outsideFences = stripMarkdownCodeFences(replyText)
  if (VERIFIER_REJECT_LINE.test(outsideFences)) return { ok: false, reason: 'verifier-rejected' }
  if (VERIFIER_PASS_LINE.test(outsideFences)) return { ok: true }
  return { ok: false, reason: 'verifier-verdict-missing' }
}

export interface PlaybookRuntimeWiringDeps {
  readonly send?: SessionChannel['send']
  readonly stop?: SessionChannel['stop']
  /** ADR-0493 D12: completion is read from the session log, never inferred from the ack. */
  readonly readStatus?: (request: { readonly matterRef: string }) => Promise<SessionChannelStatus>
  readonly resolveWorkspaceRoot?: () => string | undefined
  /** NA-01: records one telemetry v1 row when a Playbook step observes a new terminal turn edge. */
  readonly onTurnEnd?: (matterRef: string, status: SessionChannelStatus, meta?: { readonly agentPreset?: string | null }) => void
  /** NA-03: run-level + daily local token limit evaluator & alert logger. */
  readonly tokenLimits?: Pick<TokenLimitStore, 'evaluate' | 'recordAlert'>
  /** Bound for one step's turn; injected by tests. */
  readonly turnTimeoutMs?: number
  readonly pollIntervalMs?: number
}

/**
 * ADR-0441 / B6 + ADR-0493 P2/D12: the Playbook wiring lives here rather than inline in `main/index.ts`.
 *
 * `main/index.ts` is under an AST census ceiling (paper-tiger Wave 146: < 1680 lines).
 * ADR-0493 P2 wires sequential step execution; D12 splits delivery from completion: `send` only
 * returns an ack, so a step is `succeeded` only after a new `turn/end` with a non-empty reply.
 * Every other ending (error, empty reply, timeout, deferred queue, unobservable) is a named failure.
 */
export function createPlaybookWiring(paths: SagePaths, runtime?: PlaybookRuntimeWiringDeps) {
  const readStatus = runtime?.readStatus
  const turnTimeoutMs = runtime?.turnTimeoutMs ?? 600_000
  const pollIntervalMs = runtime?.pollIntervalMs ?? 500
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  const observeTurnEnd = async (
    matterRef: string,
    baseline: string | null,
    fallbackAgentPreset: string | null,
    beforeTokens = 0,
  ): Promise<{ readonly state: 'completed', readonly sessionId: string | null, readonly replyText: string } | { readonly state: 'failed', readonly reason: string }> => {
    if (readStatus === undefined) return { state: 'failed', reason: 'completion-unobservable' }
    const deadline = Date.now() + turnTimeoutMs
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs)
      let status: SessionChannelStatus
      try {
        status = await readStatus({ matterRef })
      } catch {
        continue
      }
      if (status.state !== 'read') continue
      if (status.lastTurnEndEdge === null || status.lastTurnEndEdge === baseline) {
        if (runtime?.tokenLimits !== undefined) {
          const liveTokens = totalTokensOf(status.tokenUsage)
          const liveDelta = liveTokens === null ? 0 : Math.max(0, liveTokens - beforeTokens)
          if (liveDelta > 0) {
            const check = runtime.tokenLimits.evaluate({ matterRef, liveAdditionalTokens: liveDelta })
            if (check.status === 'exceeded') {
              runtime.tokenLimits.recordAlert({ matterRef, source: 'playbook', exceededKinds: check.exceededKinds })
              await runtime.stop?.({ matterRef }).catch(() => undefined)
              return { state: 'failed', reason: TOKEN_LIMIT_EXCEEDED_CODE }
            }
          }
        }
        continue
      }
      try {
        runtime?.onTurnEnd?.(matterRef, status, { agentPreset: fallbackAgentPreset })
      } catch {
        // Telemetry observation must not break Playbook step completion.
      }
      const kind = status.lastTurnEnd
      if (kind !== 'completed') return { state: 'failed', reason: `turn-${kind ?? 'unknown'}` }
      if (status.reply.text === null || status.reply.text.trim() === '') {
        return { state: 'failed', reason: 'turn-empty-reply' }
      }
      return { state: 'completed', sessionId: status.sessionId, replyText: status.reply.text }
    }
    return { state: 'failed', reason: 'turn-timeout' }
  }

  const normalizeExpertId = (expertRef: string): string =>
    expertRef.startsWith('expert:') ? expertRef.slice('expert:'.length) : expertRef

  const validateExpertRef = (expertRef: string): { readonly ok: true } | { readonly ok: false, readonly reason: string } => {
    const id = normalizeExpertId(expertRef.trim())
    if (id === '') return { ok: false, reason: 'expert-not-found' }
    if (isMgtAdvisoryRef(id)) return { ok: false, reason: MGT_ADVISORY_FORBIDDEN_CODE }
    if (EXPERT_REGISTRY.experts.some((e) => e.id === id || e.alias === id)) return { ok: true }
    const custom = readExpertDirectory(paths.root)
    if (custom.state === 'read' && custom.experts.some((e) => e.expertId === id || e.name === id)) return { ok: true }
    return { ok: false, reason: 'expert-not-found' }
  }

  const receiptQueue = createAccessPlanReceiptQueue({
    sageRoot: paths.root,
    reportReceipt: async () => ({ state: 'refused', code: 'cloud-unreachable' }),
  })
  const playbooks = createPlaybookStore({
    filePath: join(paths.root, DATA_FILES.playbooksPlaybooks),
    runsFilePath: join(paths.root, DATA_FILES.playbooksRuns),
    now: () => new Date().toISOString(),
    validateExpertRef,
    isRunBlocked: (playbook) => receiptQueue.isPlaybookBlocked(playbook),
    ...(runtime?.send === undefined
      ? {}
      : {
        executeStep: async (step) => {
          if (step.expertRef !== null && isMgtAdvisoryRef(step.expertRef)) {
            return { status: 'failed' as const, reason: MGT_ADVISORY_FORBIDDEN_CODE }
          }
          const workspaceRoot = runtime.resolveWorkspaceRoot?.()
          if (workspaceRoot === undefined || workspaceRoot === '') {
            return { status: 'failed' as const, reason: 'session-workspace-unavailable' }
          }
          const expertTag = step.expertRef !== null ? `[@preset:${normalizeExpertId(step.expertRef)}] ` : ''
          const handoffLines = (step.upstreamHandoffs ?? [])
            .filter((h) => h.summary !== null && h.summary !== '')
            .map((h) => `- 步骤 ${String(h.fromOrdinal)}${h.expertRef !== null ? `（${h.expertRef}）` : ''}交接结论：${h.summary}`)
          const handoffBlock = handoffLines.length > 0
            ? `\n<playbook_handoff_envelope>\n${handoffLines.join('\n')}\n</playbook_handoff_envelope>`
            : ''
          const verifierPrefix = step.role === 'verifier'
            ? '【独立 Verifier 审校步：必须严格核查前序交接结论的事实、金额与完整性；最终必须单独一行输出 [VERIFIER_PASS]（全部通过）或 [VERIFIER_REJECT]（存在未闭合缺陷），禁止省略判决标记】'
            : ''
          const text = `${expertTag}${verifierPrefix}【Playbook 步骤 ${String(step.ordinal)}】${step.instruction}${handoffBlock}`
          const matterRef = `playbook:${step.playbookRef}:${step.runRef}:step-${String(step.ordinal)}`
          if (runtime.tokenLimits !== undefined) {
            const preCheck = runtime.tokenLimits.evaluate({ matterRef })
            if (preCheck.status === 'exceeded') {
              runtime.tokenLimits.recordAlert({ matterRef, source: 'playbook', exceededKinds: preCheck.exceededKinds })
              return { status: 'failed' as const, reason: TOKEN_LIMIT_EXCEEDED_CODE }
            }
          }
          // Baseline edge is read before the send: a new edge after it is this step's turn end.
          const before = readStatus === undefined
            ? undefined
            : await readStatus({ matterRef }).catch(() => undefined)
          const baseline = before !== undefined && before.state === 'read' ? before.lastTurnEndEdge : null
          const beforeTokens = before !== undefined && before.state === 'read'
            ? (totalTokensOf(before.tokenUsage) ?? 0)
            : 0
          const outcome = await runtime.send!({ matterRef, workspaceRoot, text })
          const resolvedPreset = step.expertRef !== null ? normalizeExpertId(step.expertRef) : null
          if (outcome.state === 'accepted') {
            const ackRef = outcome.requestId ?? outcome.sessionId
            const completion = await observeTurnEnd(matterRef, baseline, resolvedPreset, beforeTokens)
            if (completion.state === 'completed') {
              if (step.role === 'verifier') {
                const verdict = evaluateVerifierReply(completion.replyText)
                if (!verdict.ok) return { status: 'failed' as const, reason: verdict.reason, ackRef }
              }
              return {
                status: 'succeeded' as const,
                outputRef: completion.sessionId ?? ackRef,
                ackRef,
                handoffSummary: sanitizeSellerOutputText(completion.replyText.trim()).slice(0, 600),
              }
            }
            return { status: 'failed' as const, reason: completion.reason, ackRef }
          }
          if (outcome.state === 'deferred') {
            // Queued, not started: no completion evidence exists, so this is not success.
            return { status: 'failed' as const, reason: 'step-deferred', ackRef: outcome.itemId }
          }
          return { status: 'failed' as const, reason: outcome.code }
        },
      }),
  })
  return {
    playbooks: () => playbooks.list(),
    playbookRuns: () => playbooks.runs(),
    playbookSave: (request: unknown) => playbooks.save(request),
    playbookUpdate: (request: unknown) => playbooks.update(request),
    playbookDelete: (request: unknown) => playbooks.delete(request),
    playbookRun: (request: unknown) => playbooks.run(request),
  }
}
