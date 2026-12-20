/**
 * TKT-F2-02: True Concurrent Multi-Expert Fan-out Stage Scheduler (driving `A07d / 21`).
 *
 * Groups independent expert sub-branches into topological parallel stages, executes ready
 * branches concurrently with bounded concurrency (`concurrency = 3` default), `Promise.allSettled`,
 * and an independent `AbortController` per branch so single-branch failures or `[暂停此分支]`
 * pause/cancel requests never abort or fail sibling branches.
 */
import type { ExpertLaneDeliverable, ExpertLaneDomain } from '../../domain/deterministic-merger.js'
import { ExpertDagError } from './expert-dag-coordinator.js'

export const DEFAULT_EXPERT_FANOUT_CONCURRENCY = 3

export type ExpertFanOutBranchState =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'paused'
  | 'cancelled'
  | 'failed'
  | 'skipped_dependency'

export interface ExpertFanOutBranchTask<TValue> {
  readonly branchId: string
  readonly seatId: string
  readonly domain: ExpertLaneDomain
  readonly objective: string
  readonly stageHint?: number
  readonly dependsOnBranchIds?: readonly string[]
  readonly timeoutMs?: number
  readonly execute: (context: {
    readonly branchId: string
    readonly seatId: string
    readonly domain: ExpertLaneDomain
    readonly objective: string
    readonly stageIndex: number
    readonly dependencyDeliverables: readonly ExpertLaneDeliverable[]
    readonly signal: AbortSignal
  }) => Promise<TValue>
}

export interface ExpertFanOutBranchResult<TValue = ExpertLaneDeliverable> {
  readonly branchId: string
  readonly seatId: string
  readonly domain: ExpertLaneDomain
  readonly objective: string
  readonly stageIndex: number
  readonly state: Exclude<ExpertFanOutBranchState, 'queued' | 'running'>
  readonly durationMs: number
  /** Fixed-precision string formatted for `font-variant-numeric: tabular-nums` in `A07d / 21`. */
  readonly durationTabular: string
  readonly summary: string
  readonly subSessionId: string | null
  readonly errorCode: string | null
  readonly value: TValue | null
}

export interface ExpertFanOutStageSummary<TValue = ExpertLaneDeliverable> {
  readonly stageIndex: number
  readonly wallClockMs: number
  readonly durationTabular: string
  readonly succeededCount: number
  readonly pausedCount: number
  readonly cancelledCount: number
  readonly failedCount: number
  readonly skippedCount: number
  readonly summary: string
  readonly branches: readonly ExpertFanOutBranchResult<TValue>[]
}

export interface ExpertFanOutLiveBranchView {
  readonly branchId: string
  readonly seatId: string
  readonly stageIndex: number
  readonly state: ExpertFanOutBranchState
  readonly subSessionId: string | null
}

export interface ExpertFanOutScheduleController {
  readonly pauseBranch: (branchId: string) => boolean
  readonly cancelBranch: (branchId: string) => boolean
  readonly bindSubSession: (branchId: string, subSessionId: string) => void
  readonly getBranchResult: (branchId: string) => ExpertFanOutBranchResult | undefined
  readonly listBranches: () => readonly ExpertFanOutLiveBranchView[]
}

export function formatTabularDurationMs(durationMs: number): string {
  const safeMs = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0
  if (safeMs < 60_000) {
    return `${(safeMs / 1000).toFixed(2)}s`
  }
  const totalSeconds = safeMs / 1000
  const minutes = Math.floor(totalSeconds / 60)
  const remSeconds = totalSeconds - minutes * 60
  return `${String(minutes).padStart(2, '0')}:${remSeconds.toFixed(2).padStart(5, '0')}`
}

export function groupBranchesIntoParallelStages<TValue>(
  tasks: readonly ExpertFanOutBranchTask<TValue>[],
): readonly (readonly ExpertFanOutBranchTask<TValue>[])[] {
  const byId = new Map<string, ExpertFanOutBranchTask<TValue>>()
  for (const task of tasks) {
    if (byId.has(task.branchId)) {
      throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', `duplicate branchId: ${task.branchId}`)
    }
    byId.set(task.branchId, task)
  }
  for (const task of tasks) {
    for (const dep of task.dependsOnBranchIds ?? []) {
      if (!byId.has(dep)) {
        throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', `branch ${task.branchId} depends on unknown ${dep}`)
      }
    }
  }

  const resolved = new Set<string>()
  const remaining = new Map(byId)
  const stages: Array<readonly ExpertFanOutBranchTask<TValue>[]> = []

  while (remaining.size > 0) {
    const depsReady: ExpertFanOutBranchTask<TValue>[] = []
    for (const candidate of remaining.values()) {
      if ((candidate.dependsOnBranchIds ?? []).every((dep) => resolved.has(dep))) {
        depsReady.push(candidate)
      }
    }
    if (depsReady.length === 0) {
      throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', 'dependency cycle in expert fan-out branches')
    }
    const minStageHint = Math.min(
      ...depsReady.map((item) => (typeof item.stageHint === 'number' && Number.isFinite(item.stageHint) ? item.stageHint : 0)),
    )
    const wave = depsReady.filter((item) => {
      const hint = typeof item.stageHint === 'number' && Number.isFinite(item.stageHint) ? item.stageHint : 0
      return hint <= minStageHint
    })
    stages.push(wave)
    for (const item of wave) {
      remaining.delete(item.branchId)
      resolved.add(item.branchId)
    }
  }
  return stages
}

/**
 * Run async factories with bounded concurrency (`concurrency >= 1`) and settle all via
 * `Promise.allSettled` so no rejection can cancel or mask sibling completions.
 */
async function runBoundedAllSettled<TItem, TOut>(
  items: readonly TItem[],
  concurrency: number,
  worker: (item: TItem) => Promise<TOut>,
): Promise<readonly PromiseSettledResult<TOut>[]> {
  const limit = Math.max(1, Math.floor(concurrency))
  const outcomes: Array<PromiseSettledResult<TOut>> = new Array(items.length)
  let cursor = 0

  const runnerCount = Math.min(limit, items.length)
  const runners = Array.from({ length: runnerCount }, async () => {
    for (;;) {
      const currentIndex = cursor
      cursor += 1
      if (currentIndex >= items.length) return
      const item = items[currentIndex]!
      const settled = await Promise.allSettled([worker(item)])
      outcomes[currentIndex] = settled[0]!
    }
  })

  await Promise.allSettled(runners)
  return outcomes
}

export function createExpertFanOutScheduleController(options?: {
  readonly onBranchAborted?: (input: {
    readonly branchId: string
    readonly action: 'paused' | 'cancelled'
    readonly subSessionId: string | null
  }) => void
}) {
  const branchStates = new Map<string, {
    seatId: string
    stageIndex: number
    state: ExpertFanOutBranchState
    requestedStop: 'paused' | 'cancelled' | null
    controller: AbortController
    subSessionId: string | null
    result?: ExpertFanOutBranchResult
  }>()

  const stopBranch = (branchId: string, action: 'paused' | 'cancelled'): boolean => {
    const entry = branchStates.get(branchId)
    if (entry === undefined) return false
    if (entry.state !== 'queued' && entry.state !== 'running') return false
    entry.requestedStop = action
    entry.state = action
    entry.controller.abort(new Error(`branch-${action}:${branchId}`))
    options?.onBranchAborted?.({ branchId, action, subSessionId: entry.subSessionId })
    return true
  }

  const controller: ExpertFanOutScheduleController = {
    pauseBranch: (branchId) => stopBranch(branchId, 'paused'),
    cancelBranch: (branchId) => stopBranch(branchId, 'cancelled'),
    bindSubSession(branchId, subSessionId) {
      const entry = branchStates.get(branchId)
      if (entry === undefined || subSessionId.trim() === '') return
      entry.subSessionId = subSessionId.trim()
      if (entry.requestedStop !== null) {
        options?.onBranchAborted?.({ branchId, action: entry.requestedStop, subSessionId: entry.subSessionId })
      }
    },
    getBranchResult: (branchId) => branchStates.get(branchId)?.result,
    listBranches: () => [...branchStates.entries()].map(([branchId, entry]) => ({
      branchId,
      seatId: entry.seatId,
      stageIndex: entry.stageIndex,
      state: entry.state,
      subSessionId: entry.subSessionId,
    })),
  }

  const executeSchedule = async <TValue>(input: {
    readonly tasks: readonly ExpertFanOutBranchTask<TValue>[]
    readonly concurrency?: number
    readonly parentSignal?: AbortSignal
    readonly extractDeliverable: (value: TValue) => {
      readonly deliverable: ExpertLaneDeliverable
      readonly summary: string
      readonly subSessionId?: string | null
    }
  }): Promise<{
    readonly stages: readonly ExpertFanOutStageSummary<ExpertLaneDeliverable>[]
    readonly branches: readonly ExpertFanOutBranchResult<ExpertLaneDeliverable>[]
    readonly deliverables: readonly ExpertLaneDeliverable[]
    readonly wallClockMs: number
    readonly serialSumMs: number
  }> => {
    if (input.parentSignal?.aborted) {
      throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', 'expert fan-out aborted before start')
    }
    const groupedStages = groupBranchesIntoParallelStages(input.tasks)
    for (let stageIdx = 0; stageIdx < groupedStages.length; stageIdx += 1) {
      for (const task of groupedStages[stageIdx]!) {
        const existing = branchStates.get(task.branchId)
        if (existing === undefined) {
          branchStates.set(task.branchId, {
            seatId: task.seatId,
            stageIndex: stageIdx,
            state: 'queued',
            requestedStop: null,
            controller: new AbortController(),
            subSessionId: null,
          })
        }
      }
    }

    const onParentAbort = (): void => {
      for (const [branchId, entry] of branchStates.entries()) {
        if (entry.state === 'queued' || entry.state === 'running') {
          entry.requestedStop ??= 'cancelled'
          entry.controller.abort(input.parentSignal?.reason ?? new Error(`parent-aborted:${branchId}`))
        }
      }
    }
    if (input.parentSignal !== undefined) {
      input.parentSignal.addEventListener('abort', onParentAbort, { once: true })
    }

    const succeededDeliverables = new Map<string, ExpertLaneDeliverable>()
    const allBranchResults: ExpertFanOutBranchResult<ExpertLaneDeliverable>[] = []
    const stageSummaries: ExpertFanOutStageSummary<ExpertLaneDeliverable>[] = []
    const scheduleStart = performance.now()
    const concurrency = input.concurrency ?? DEFAULT_EXPERT_FANOUT_CONCURRENCY

    try {
      for (let stageIndex = 0; stageIndex < groupedStages.length; stageIndex += 1) {
        const wave = groupedStages[stageIndex]!
        const stageStart = performance.now()

        const settledResults = await runBoundedAllSettled(
          wave,
          concurrency,
          async (task): Promise<ExpertFanOutBranchResult<ExpertLaneDeliverable>> => {
            const stateEntry = branchStates.get(task.branchId)!
            const currentRequestedStop = (): 'paused' | 'cancelled' | null => stateEntry.requestedStop
            const missingDep = (task.dependsOnBranchIds ?? []).find((depId) => !succeededDeliverables.has(depId))
            if (missingDep !== undefined) {
              const skipped: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                branchId: task.branchId,
                seatId: task.seatId,
                domain: task.domain,
                objective: task.objective,
                stageIndex,
                state: 'skipped_dependency',
                durationMs: 0,
                durationTabular: formatTabularDurationMs(0),
                summary: `前置分支 ${missingDep} 未完成，已跳过本分支`,
                subSessionId: stateEntry.subSessionId,
                errorCode: 'dependency-not-satisfied',
                value: null,
              }
              stateEntry.state = 'skipped_dependency'
              stateEntry.result = skipped
              return skipped
            }

            if (stateEntry.requestedStop !== null || stateEntry.controller.signal.aborted) {
              const stopState = stateEntry.requestedStop ?? 'cancelled'
              const stoppedBeforeRun: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                branchId: task.branchId,
                seatId: task.seatId,
                domain: task.domain,
                objective: task.objective,
                stageIndex,
                state: stopState,
                durationMs: 0,
                durationTabular: formatTabularDurationMs(0),
                summary: stopState === 'paused' ? `分支 ${task.seatId} 已暂停` : `分支 ${task.seatId} 已取消`,
                subSessionId: stateEntry.subSessionId,
                errorCode: stopState === 'paused' ? 'expert-branch-paused' : 'expert-branch-cancelled',
                value: null,
              }
              stateEntry.state = stopState
              stateEntry.result = stoppedBeforeRun
              return stoppedBeforeRun
            }

            let timeoutTimer: ReturnType<typeof setTimeout> | undefined
            if (typeof task.timeoutMs === 'number' && task.timeoutMs > 0) {
              timeoutTimer = setTimeout(() => {
                stateEntry.controller.abort(new Error(`branch-timeout:${String(task.timeoutMs)}ms`))
              }, task.timeoutMs)
            }

            stateEntry.state = 'running'
            const branchStart = performance.now()
            try {
              const depDeliverables = (task.dependsOnBranchIds ?? []).map((id) => succeededDeliverables.get(id)!)
              const rawValue = await task.execute({
                branchId: task.branchId,
                seatId: task.seatId,
                domain: task.domain,
                objective: task.objective,
                stageIndex,
                dependencyDeliverables: depDeliverables,
                signal: stateEntry.controller.signal,
              })
              const postExecStop = currentRequestedStop()
              if (postExecStop !== null || stateEntry.controller.signal.aborted) {
                const stopState: 'paused' | 'cancelled' = postExecStop ?? 'cancelled'
                const durationMs = Number((performance.now() - branchStart).toFixed(2))
                const stopped: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                  branchId: task.branchId,
                  seatId: task.seatId,
                  domain: task.domain,
                  objective: task.objective,
                  stageIndex,
                  state: stopState,
                  durationMs,
                  durationTabular: formatTabularDurationMs(durationMs),
                  summary: stopState === 'paused' ? `分支 ${task.seatId} 已暂停` : `分支 ${task.seatId} 已取消`,
                  subSessionId: stateEntry.subSessionId,
                  errorCode: stopState === 'paused' ? 'expert-branch-paused' : 'expert-branch-cancelled',
                  value: null,
                }
                stateEntry.state = stopState
                stateEntry.result = stopped
                return stopped
              }
              const extracted = input.extractDeliverable(rawValue)
              if (extracted.subSessionId !== undefined && extracted.subSessionId !== null) {
                stateEntry.subSessionId = extracted.subSessionId
              }
              const durationMs = Number((performance.now() - branchStart).toFixed(2))
              const succeeded: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                branchId: task.branchId,
                seatId: task.seatId,
                domain: task.domain,
                objective: task.objective,
                stageIndex,
                state: 'succeeded',
                durationMs,
                durationTabular: formatTabularDurationMs(durationMs),
                summary: extracted.summary,
                subSessionId: stateEntry.subSessionId,
                errorCode: null,
                value: extracted.deliverable,
              }
              succeededDeliverables.set(task.branchId, extracted.deliverable)
              stateEntry.state = 'succeeded'
              stateEntry.result = succeeded
              return succeeded
            } catch (error) {
              const durationMs = Number((performance.now() - branchStart).toFixed(2))
              const caughtStop = currentRequestedStop()
              if (caughtStop !== null) {
                const stopState = caughtStop
                const stopped: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                  branchId: task.branchId,
                  seatId: task.seatId,
                  domain: task.domain,
                  objective: task.objective,
                  stageIndex,
                  state: stopState,
                  durationMs,
                  durationTabular: formatTabularDurationMs(durationMs),
                  summary: stopState === 'paused' ? `分支 ${task.seatId} 已暂停` : `分支 ${task.seatId} 已取消`,
                  subSessionId: stateEntry.subSessionId,
                  errorCode: stopState === 'paused' ? 'expert-branch-paused' : 'expert-branch-cancelled',
                  value: null,
                }
                stateEntry.state = stopState
                stateEntry.result = stopped
                return stopped
              }
              const errMsg = error instanceof Error ? error.message : String(error)
              const errCode = error instanceof ExpertDagError
                ? error.code
                : (errMsg.trim() !== '' ? errMsg.slice(0, 120) : 'expert-branch-failed')
              const failed: ExpertFanOutBranchResult<ExpertLaneDeliverable> = {
                branchId: task.branchId,
                seatId: task.seatId,
                domain: task.domain,
                objective: task.objective,
                stageIndex,
                state: 'failed',
                durationMs,
                durationTabular: formatTabularDurationMs(durationMs),
                summary: `分支 ${task.seatId} 执行未完成（${errCode}）`,
                subSessionId: stateEntry.subSessionId,
                errorCode: errCode,
                value: null,
              }
              stateEntry.state = 'failed'
              stateEntry.result = failed
              return failed
            } finally {
              if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
            }
          },
        )

        const stageWallClockMs = Number((performance.now() - stageStart).toFixed(2))
        const stageBranches: ExpertFanOutBranchResult<ExpertLaneDeliverable>[] = settledResults.map((res, idx) => {
          if (res.status === 'fulfilled') return res.value
          const task = wave[idx]!
          return {
            branchId: task.branchId,
            seatId: task.seatId,
            domain: task.domain,
            objective: task.objective,
            stageIndex,
            state: 'failed',
            durationMs: 0,
            durationTabular: formatTabularDurationMs(0),
            summary: `分支 ${task.seatId} 异常终止`,
            subSessionId: null,
            errorCode: 'expert-branch-unhandled-rejection',
            value: null,
          }
        })

        allBranchResults.push(...stageBranches)

        const succeededCount = stageBranches.filter((b) => b.state === 'succeeded').length
        const pausedCount = stageBranches.filter((b) => b.state === 'paused').length
        const cancelledCount = stageBranches.filter((b) => b.state === 'cancelled').length
        const failedCount = stageBranches.filter((b) => b.state === 'failed').length
        const skippedCount = stageBranches.filter((b) => b.state === 'skipped_dependency').length
        const stageDurationTabular = formatTabularDurationMs(stageWallClockMs)
        const branchSnippets = stageBranches
          .map((b) => `${b.seatId}[${b.state} ${b.durationTabular}]: ${b.summary.slice(0, 120)}`)
          .join('；')
        stageSummaries.push({
          stageIndex,
          wallClockMs: stageWallClockMs,
          durationTabular: stageDurationTabular,
          succeededCount,
          pausedCount,
          cancelledCount,
          failedCount,
          skippedCount,
          summary: `阶段 ${String(stageIndex + 1)}（耗时 ${stageDurationTabular}，完成 ${String(succeededCount)}/${String(stageBranches.length)}）：${branchSnippets}`,
          branches: stageBranches,
        })

        if (input.parentSignal?.aborted) {
          throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', 'expert fan-out aborted by parent signal')
        }
      }
    } finally {
      if (input.parentSignal !== undefined) {
        input.parentSignal.removeEventListener('abort', onParentAbort)
      }
    }

    const wallClockMs = Number((performance.now() - scheduleStart).toFixed(2))
    const serialSumMs = Number(
      allBranchResults.reduce((acc, item) => acc + item.durationMs, 0).toFixed(2),
    )

    return {
      stages: stageSummaries,
      branches: allBranchResults,
      deliverables: [...succeededDeliverables.values()],
      wallClockMs,
      serialSumMs,
    }
  }

  return {
    controller,
    executeSchedule,
  }
}
