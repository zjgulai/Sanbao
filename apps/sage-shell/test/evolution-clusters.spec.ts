import { describe, expect, it } from 'vitest'

import type { DesktopPlaybookRun } from '../src/product/app/desktop/client/client.js'
import { clusterPlaybookFailures } from '../src/product/app/desktop/experts/evolution-clusters.js'

const run = (runRef: string, startedAt: string, steps: Array<{ ordinal: number, status: 'succeeded' | 'failed' | 'skipped' | 'unrun' | 'running', reason: string | null, endedAt?: string | null, expertRef?: string | null }>): DesktopPlaybookRun => ({
  runRef,
  playbookRef: 'book-1',
  playbookName: '新品上架',
  stepCount: steps.length,
  startedAt,
  steps: steps.map((step) => ({
    ordinal: step.ordinal,
    instruction: `步骤 ${String(step.ordinal)}`,
    expertRef: step.expertRef ?? null,
    status: step.status,
    outputRef: null,
    reason: step.reason,
    startedAt,
    endedAt: step.endedAt ?? null,
  })),
})

describe('A16 failure clustering', () => {
  it('counts only failed steps and groups them by exact reason, newest first', () => {
    const report = clusterPlaybookFailures([
      run('run:1', '2026-11-18T09:00:00.000Z', [
        { ordinal: 1, status: 'failed', reason: 'turn-timeout', endedAt: '2026-11-18T09:05:00.000Z' },
        { ordinal: 2, status: 'succeeded', reason: null },
      ]),
      run('run:2', '2026-11-19T09:00:00.000Z', [
        { ordinal: 1, status: 'failed', reason: 'turn-timeout', endedAt: '2026-11-19T09:04:00.000Z', expertRef: 'expert-1' },
        { ordinal: 2, status: 'failed', reason: 'expert-not-found', endedAt: '2026-11-19T09:06:00.000Z' },
        { ordinal: 3, status: 'skipped', reason: null },
      ]),
    ])
    expect(report.runsScanned).toBe(2)
    expect(report.failedSteps).toBe(3)
    expect(report.omittedClusters).toBe(0)
    expect(report.clusters.map((cluster) => [cluster.reason, cluster.count])).toEqual([
      ['turn-timeout', 2],
      ['expert-not-found', 1],
    ])
    expect(report.clusters[0]?.latestAt).toBe('2026-11-19T09:04:00.000Z')
    expect(report.clusters[0]?.samples[0]).toMatchObject({ runRef: 'run:2', ordinal: 1, expertRef: 'expert-1' })
    expect(report.clusters[0]?.samples).toHaveLength(2)
  })

  it('clusters a failed step without a reason under one honest key instead of dropping it', () => {
    const report = clusterPlaybookFailures([
      run('run:1', '2026-11-18T09:00:00.000Z', [{ ordinal: 1, status: 'failed', reason: null }]),
      run('run:2', '2026-11-18T10:00:00.000Z', [{ ordinal: 1, status: 'failed', reason: '  ' }]),
    ])
    expect(report.failedSteps).toBe(2)
    expect(report.clusters).toHaveLength(1)
    expect(report.clusters[0]?.reason).toBe('原因未记录')
    expect(report.clusters[0]?.count).toBe(2)
  })

  it('is empty for runs with no failed steps and caps samples per cluster', () => {
    expect(clusterPlaybookFailures([run('run:1', '2026-11-18T09:00:00.000Z', [{ ordinal: 1, status: 'succeeded', reason: null }])]))
      .toMatchObject({ failedSteps: 0, clusters: [] })
    const many = Array.from({ length: 8 }, (_, index) => run(`run:${String(index)}`, `2026-11-18T0${String(index)}:00:00.000Z`, [
      { ordinal: 1, status: 'failed', reason: 'turn-timeout', endedAt: `2026-11-18T0${String(index)}:01:00.000Z` },
    ]))
    const report = clusterPlaybookFailures(many)
    expect(report.clusters[0]?.count).toBe(8)
    expect(report.clusters[0]?.samples).toHaveLength(5)
  })
})
