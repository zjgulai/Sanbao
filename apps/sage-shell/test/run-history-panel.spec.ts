/** QDR.O12: the execution-record surface.
 *
 *  三条不能折扣的规则，各自带负向对照：
 *  1. 「没读过」「没有会话」「读不出」「真的空」是四件事，说话不能雷同；
 *  2. 摘要说的是运行与结局，不是 runSeq 与字段名；
 *  3. Issue 与 run 没有关联事实——本模块不提供按 Issue 过滤的能力。 */
import { describe, expect, it } from 'vitest'

import {
  classifyRunHistory,
  runOutcomeLabel,
  runSummaryLine,
  type RunSummary,
} from '../src/product/app/desktop/session/run-history-panel.js'

const run = (over: Partial<RunSummary> = {}): RunSummary => ({
  runSeq: 4, turn: 1, provider: 'deepseek-official', model: 'deepseek-flash',
  endReason: 'completed', messages: 4, ...over,
})

describe('run history classification (QDR.O12)', () => {
  it('keeps the four empty answers apart', () => {
    const read0 = classifyRunHistory({ kind: 'read', runs: [], hasMore: false, nextBeforeSeq: null })
    const noSession = classifyRunHistory({ kind: 'no-session' })
    const refused = classifyRunHistory({ kind: 'refused', code: 'session-history-unavailable' })
    const unknown = classifyRunHistory({ kind: 'unknown' })

    expect(read0.kind).toBe('read')
    expect(noSession.kind).toBe('no-session')
    expect(refused.kind).toBe('refused')
    expect(unknown.kind).toBe('unknown')
    // The load-bearing negative: a transport failure must not read as "no history".
    expect(unknown.kind).not.toBe('read')
    expect(refused.kind).not.toBe('no-session')
  })

  it('carries the real run facts through unchanged', () => {
    const read = classifyRunHistory({
      kind: 'read',
      runs: [{ runSeq: 4, turn: 1, provider: 'deepseek-official', model: 'deepseek-flash', endSeq: 18, endReason: 'completed', messages: 4 }],
      hasMore: false,
      nextBeforeSeq: null,
    })
    expect(read.kind).toBe('read')
    if (read.kind !== 'read') return
    expect(read.runs).toHaveLength(1)
    expect(read.runs[0]!.runSeq).toBe(4)
    expect(read.runs[0]!.endReason).toBe('completed')
    // endSeq is a log coordinate, not something the surface shows.
    expect('endSeq' in read.runs[0]!).toBe(false)
  })

  it('does not invent a run for an empty read', () => {
    const read = classifyRunHistory({ kind: 'read', runs: [], hasMore: false, nextBeforeSeq: null })
    if (read.kind !== 'read') throw new Error('expected read')
    expect(read.runs).toHaveLength(0)
  })
})

describe('run summary line (QDR.O12)', () => {
  it('names the run, the model and the outcome', () => {
    const line = runSummaryLine(run())
    expect(line).toContain('第 4 次运行')
    expect(line).toContain('deepseek-official/deepseek-flash')
    expect(line).toContain('已完成')
    expect(line).toContain('4 条消息')
  })

  it('says what it does not know instead of guessing', () => {
    expect(runSummaryLine(run({ provider: null, model: null }))).toContain('未记录模型')
    expect(runSummaryLine(run({ endReason: null }))).toContain('结局未记录')
  })

  it('gives each outcome its own word — failure is not "completed"', () => {
    const completed = runSummaryLine(run({ endReason: 'completed' }))
    const failed = runSummaryLine(run({ endReason: 'error' }))
    const aborted = runSummaryLine(run({ endReason: 'aborted' }))
    expect(completed).not.toContain('失败')
    expect(failed).toContain('失败')
    expect(failed).not.toContain('已完成')
    expect(aborted).toContain('已停止')
  })
})

describe('run outcome label (QDR.O12)', () => {
  it('is the one place that words an outcome — list and detail read it', () => {
    // Live run caught the split: the list said 「已完成」 while the detail said 「结局：completed」.
    expect(runOutcomeLabel('completed')).toBe('已完成')
    expect(runOutcomeLabel('error')).toBe('失败')
    expect(runOutcomeLabel('aborted')).toBe('已停止')
    expect(runOutcomeLabel(null)).toBe('结局未记录')
    // An unseen reason keeps its raw value rather than being mapped to a known word.
    expect(runOutcomeLabel('weird')).toBe('结局：weird')
  })
})
