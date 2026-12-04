/**
 * QDR.S12 真机缺陷回归：失败的回合不得继承上一回合的正文。
 *
 * 2026-10-27 真机读数：在没有 DEEPSEEK_API_KEY 的实例上发送，`sessionChannel.reply` 是
 * `{ text: <上一轮成功回复>, failed: true }`，界面因此在「回合失败」上方展示了一段看起来
 * 成功的答复。根因是 `turn/start` 清了 `lastTurnEnd` 却留着 `assistantText`。
 */
import { describe, expect, it } from 'vitest'
import { foldSessionFrames, turnEndError, turnEndKind } from '../src/main/session/session-channel.js'
import { explainTurnFailure, rawTurnFailureLine } from '../src/product/app/turn-failure.js'

const event = (seq: number, type: string, data: Record<string, unknown> = {}) => ({ type: 'event', event: { seq, type, data, at: '2026-10-27T00:00:00.000Z' } })
const assistant = (seq: number, text: string) => event(seq, 'assistant/message', { message: { content: [{ type: 'text', text }] } })

describe('QDR.S12 · 失败回合不继承上一轮正文', () => {
  it('turn/start 清空 assistantText —— 上一轮的成功正文不得进入失败轮', () => {
    const fold = foldSessionFrames([
      event(1, 'turn/start', { turn: 1 }),
      assistant(2, '第一步先把异常落实到具体单据上'),
      event(3, 'turn/end', { reason: 'completed' }),
      event(4, 'turn/start', { turn: 2 }),
    ])
    expect(fold.assistantText).toBeNull()
    expect(fold.lastTurnEnd).toBeNull()
    expect(fold.lastTurnError).toBeNull()
  })

  it('失败轮的正文保持为空，而不是退回上一轮的文本', () => {
    const fold = foldSessionFrames([
      event(1, 'turn/start', { turn: 1 }),
      assistant(2, '上一轮的成功答复'),
      event(3, 'turn/end', { reason: 'completed' }),
      event(4, 'turn/start', { turn: 2 }),
      event(5, 'turn/end', { reason: { kind: 'error', error: { code: 'MISSING_CREDENTIAL', message: 'no credential' } } }),
    ])
    expect(fold.assistantText).toBeNull()
    expect(fold.lastTurnEnd).toBe('error')
    expect(fold.lastTurnError?.code).toBe('MISSING_CREDENTIAL')
  })

  it('成功的连续两轮仍然各自保留自己的正文', () => {
    const fold = foldSessionFrames([
      event(1, 'turn/start', { turn: 1 }),
      assistant(2, '第一轮'),
      event(3, 'turn/end', { reason: 'completed' }),
      event(4, 'turn/start', { turn: 2 }),
      assistant(5, '第二轮'),
      event(6, 'turn/end', { reason: 'completed' }),
    ])
    expect(fold.assistantText).toBe('第二轮')
    expect(fold.lastTurnEnd).toBe('completed')
  })

  it('turnEndKind / turnEndError 原样交出机器事实', () => {
    expect(turnEndKind({ reason: 'error' })).toBe('error')
    expect(turnEndKind({ reason: { kind: 'error' } })).toBe('error')
    const error = { code: 'MISSING_CREDENTIAL', message: 'no credential for provider route "deepseek-official"' }
    expect(turnEndError({ reason: { kind: 'error', error } })?.code).toBe('MISSING_CREDENTIAL')
    expect(turnEndError({ reason: 'error' })).toBeNull()
  })

  it('失败分类保留原始 code，机器事实不被文案吞掉', () => {
    const error = { code: 'MISSING_CREDENTIAL', message: 'no credential' }
    const explained = explainTurnFailure(error)
    expect(explained.kind).toBe('credential')
    expect(explained.nextStep).not.toBeNull()
    expect(rawTurnFailureLine(error)).toContain('MISSING_CREDENTIAL')
  })

  it('没有 error 时不编造原因', () => {
    expect(explainTurnFailure(undefined).kind).toBe('unknown')
    expect(rawTurnFailureLine(undefined)).toBeNull()
  })
})
