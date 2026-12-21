import { randomUUID } from 'node:crypto'
import type { AutomationWorkflowRef } from '../../domain/automation-workflow.js'
import { openLedgerSqliteStore, type LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import { createPatrolSqliteStore } from '../../persistence/patrol-sqlite-store.js'
import { createCyberneticPatrolEngine, type CyberneticPatrolPlan } from './cybernetic-patrol-engine.js'
import { createAutoGoldenEvalHarvester } from './auto-golden-eval-harvester.js'
import {
  settleAutomationC7Outcome,
  type HeadlessWorkflowExecutionContext,
  type HeadlessWorkflowExecutionOutcome,
} from './headless-workflow-executor.js'

export const LOCAL_PATROL_WORKFLOW_SLUG = 'local-sense-gate-patrol'
export interface LocalPatrolWorkflowDeps {
  readonly sageRoot: string
  readonly primary: (workflow: AutomationWorkflowRef, context: HeadlessWorkflowExecutionContext) => Promise<HeadlessWorkflowExecutionOutcome>
  readonly authorizeMatter?: (matterId: string) => Promise<boolean>
  readonly notify: (matterId: string, summary: string) => void
  /** ADR-0670 T5-2: startup-opened shared ledger store (falls back to lazy open when absent). */
  readonly sharedLedger?: LedgerSqliteStore
}

function parsePlan(workflow: AutomationWorkflowRef, planId: string): CyberneticPatrolPlan | null {
  const input = workflow.inputs
  if (input.localPatrolEnabled !== true || typeof input.matterRef !== 'string'
    || !/^matter:[A-Za-z0-9_-]{1,128}$/u.test(input.matterRef)
    || typeof input.skuCode !== 'string' || !input.skuCode || input.skuCode.length > 64
    || typeof input.market !== 'string' || !['US', 'CA', 'EU', 'DE', 'UK', 'JP'].includes(input.market)) return null
  const minInventoryCoveragePct = input.minInventoryCoveragePct
  const minMarginPct = input.minMarginPct
  if (typeof minInventoryCoveragePct !== 'number' || !Number.isFinite(minInventoryCoveragePct) || minInventoryCoveragePct < 0 || minInventoryCoveragePct > 100
    || typeof minMarginPct !== 'number' || !Number.isFinite(minMarginPct) || minMarginPct < 0 || minMarginPct > 100) return null
  return { planId, matterId: input.matterRef, skuCode: input.skuCode, market: input.market, minInventoryCoveragePct, minMarginPct }
}

/** No startup read of business data: the owned ledger is opened only after a plan and fresh read grant are present. */
export function createLocalPatrolWorkflowExecutor(deps: LocalPatrolWorkflowDeps) {
  let ledger: LedgerSqliteStore | null = null
  let engine: ReturnType<typeof createCyberneticPatrolEngine> | null = null
  let stopped = false
  const bootId = randomUUID()
  const authorizeMatter = async (matterId: string) => !stopped && await deps.authorizeMatter?.(matterId) === true
  return {
    async execute(workflow: AutomationWorkflowRef, context: HeadlessWorkflowExecutionContext): Promise<HeadlessWorkflowExecutionOutcome> {
      if (stopped) return { state: 'not-wired' }
      if (workflow.workflowSlug !== LOCAL_PATROL_WORKFLOW_SLUG) return deps.primary(workflow, context)
      const failed = (reason: string): HeadlessWorkflowExecutionOutcome => {
        const settled = settleAutomationC7Outcome({
          definitionId: context.definitionId,
          definitionName: context.definitionName,
          workflow,
          runRef: null,
          runState: 'preflight_blocked',
          failureCode: reason,
        })
        return {
          state: 'executed', outcome: 'failed', reason, runRef: null,
          summary: '本地巡检未完成；请核对事项权限与已核准指标。',
          routing: { deliverable: null, inbox: false, runRecord: true, notify: false, charge: false, reason },
          c7Settlement: settled.c7,
        }
      }
      const plan = parsePlan(workflow, context.definitionId)
      if (plan === null) return failed('patrol-plan-invalid')
      if (!await authorizeMatter(plan.matterId)) return failed('patrol-matter-not-authorized')
      try {
        if (ledger === null) ledger = deps.sharedLedger ?? openLedgerSqliteStore({ sageRoot: deps.sageRoot })
        if (engine === null) {
          engine = createCyberneticPatrolEngine({
            ledger, store: createPatrolSqliteStore(ledger), bootId, authorizeMatter,
            notify: notice => deps.notify(notice.matterId, notice.summary),
            // SAGE-W5-04: a ROLLBACK_REQUIRED recheck becomes a scrubbed golden-eval candidate.
            onRollbackRequired: input => {
              const worst = Object.entries(input.baseline).map(([key, value]) => {
                const actual = input.metrics[key]
                return { key, value, driftPct: actual === undefined || value <= 0 ? 0 : ((actual - value) / value) * 100 }
              }).sort((a, b) => a.driftPct - b.driftPct)[0]
              if (worst === undefined) return
              createAutoGoldenEvalHarvester({ root: deps.sageRoot }).harvest({
                source: 'rollback-required', matterRef: input.matterId, requestId: input.planId,
                toolName: 'cybernetic-patrol', reason: '复核指标恶化达到20%；禁止自动回滚，需人工审批。',
                inputSummary: `recheck:${input.taskId}`, baselineMetric: { key: worst.key, value: worst.value },
                driftPct: Number(worst.driftPct.toFixed(2)),
              })
            },
          })
          engine.start()
        }
        const result = await engine.run(plan)
        if (result.state !== 'healthy') return failed(result.state === 'approval-required' ? 'patrol-approval-required' : result.state === 'busy' ? 'patrol-previous-run-in-flight' : result.code)
        return {
          state: 'executed', outcome: 'succeeded', reason: null,
          runRef: `patrol:${plan.planId}:${result.seq}`, summary: '本地已核准指标在健康区间；模型调用0次，外部写入0次。',
          routing: { deliverable: null, inbox: false, runRecord: true, notify: false, charge: false, reason: 'local-patrol-healthy' },
        }
      } catch { return failed('patrol-store-unavailable') }
    },
    stop() {
      stopped = true
      engine?.stop()
      engine = null
      if (ledger !== null && ledger !== deps.sharedLedger) ledger.close()
      ledger = null
    },
  }
}
