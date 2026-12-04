/** QDR.S12（收窄版）：失败的用户可解释层。
 *
 *  三条不能折扣的规则，各自带负向对照：
 *  1. 真实存在的 code 才映射；没见过的落 unknown 并保留原文，不猜；
 *  2. 拿不到的类别（配额/限流/许可证）不出现——Sage 没有那些事实；
 *  3. 恢复动作只说真能做到的；做不到就是 null，不画假按钮。 */
import { describe, expect, it } from 'vitest'

import { explainTurnFailure, rawTurnFailureLine, turnFailureSentence } from '../src/product/app/turn-failure.js'
import { explainDesktopTurnFailure } from '../src/product/app/desktop/session/session-view.js'

describe('turn failure explanation (QDR.S12)', () => {
  it('maps the codes the durable log actually carries', () => {
    const cases: readonly [string, string][] = [
      ['TRANSPORT', 'network'],
      ['EPIPE', 'network'],
      ['TIMEOUT', 'timeout'],
      ['LLM_DOWN', 'model-unavailable'],
      ['MISSING_CREDENTIAL', 'credential'],
      ['EACCES', 'local-filesystem'],
      ['EROFS', 'local-filesystem'],
      ['ASK_ABORTED', 'aborted'],
    ]
    for (const [code, kind] of cases) {
      expect(explainTurnFailure({ code, message: 'x' }).kind, code).toBe(kind)
    }
    expect(explainDesktopTurnFailure({ code: 'QUOTA', message: 'insufficient_quota' }).kind).toBe('quota')
    expect(explainDesktopTurnFailure({ code: 'ACCOUNT_QUOTA', message: 'account quota exhausted' }).kind).toBe('quota')
    expect(explainDesktopTurnFailure({ code: 'RATE_LIMIT', message: '429 rate limit' }).kind).toBe('throttled')
    expect(explainDesktopTurnFailure({ code: 'AUTH', message: '403 permission_error: license seat required' }).kind).toBe('license')
    expect(explainDesktopTurnFailure({ code: 'AUTH', message: '401 invalid api key' }).kind).toBe('credential')
    expect(explainDesktopTurnFailure({ code: 'SERVER', message: '503 overloaded' }).kind).toBe('model-unavailable')
  })

  it('does not invent the classes Sage has no fact for', () => {
    // The source workbench has 配额耗尽 / 模型限制 / 许可证不可用 as static fixtures. Sage has no
    // QUOTA_EXHAUSTED, RATE_LIMITED or LICENSE_UNAVAILABLE in its code set, and HostQuota is not
    // routed. Mapping them here would be exactly the fixture-not-business lie.
    for (const code of ['QUOTA_EXHAUSTED', 'RATE_LIMITED', 'LICENSE_UNAVAILABLE']) {
      const explained = explainTurnFailure({ code, message: 'x' })
      expect(explained.kind, code).toBe('unknown')
      expect(explained.label, code).not.toContain('配额')
      expect(explained.label, code).not.toContain('许可证')
    }
  })

  it('falls back to unknown for an unseen code and for a missing error', () => {
    expect(explainTurnFailure({ code: 'SOMETHING_NEW', message: 'x' }).kind).toBe('unknown')
    expect(explainTurnFailure(undefined).kind).toBe('unknown')
    // Missing error must not be worded as success or as a guessed cause.
    expect(explainTurnFailure(undefined).summary).toContain('没有拿到可识别的失败原因')
  })

  it('offers no recovery step where none exists', () => {
    // A user-stopped turn is not a fault: there is nothing to fix.
    expect(explainTurnFailure({ code: 'ASK_ABORTED', message: 'user stop' }).nextStep).toBeNull()
    // Every real failure does have a step Sage can actually point at.
    for (const code of ['TRANSPORT', 'TIMEOUT', 'LLM_DOWN', 'MISSING_CREDENTIAL', 'EACCES']) {
      expect(explainTurnFailure({ code, message: 'x' }).nextStep, code).not.toBeNull()
    }
  })

  it('keeps the raw code and message so the label never hides the machine fact', () => {
    expect(rawTurnFailureLine({ code: 'TRANSPORT', message: 'transport failed' })).toBe('TRANSPORT · transport failed')
    expect(rawTurnFailureLine(undefined)).toBeNull()
  })

  it('says the same failure the same way every time it is asked', () => {
    // The same code must not produce two different sentences in two places.
    const a = explainTurnFailure({ code: 'LLM_DOWN', message: 'm' })
    const b = explainTurnFailure({ code: 'LLM_DOWN', message: 'm' })
    expect(a).toEqual(b)
  })
})

describe('turn failure sentence (QDR.S12)', () => {
  it('carries label, what happened, what to do, and the raw fact', () => {
    const line = turnFailureSentence({ code: 'MISSING_CREDENTIAL', message: 'no credential' })
    expect(line).toContain('缺少凭证')
    expect(line).toContain('没有可用的凭证')
    expect(line).toContain('补上凭证')
    // The machine fact must survive the human-readable layer.
    expect(line).toContain('MISSING_CREDENTIAL')
  })

  it('leaves no dangling tail when there is no next step', () => {
    const line = turnFailureSentence({ code: 'ASK_ABORTED', message: 'user stop' })
    expect(line).toContain('已停止')
    // A user-stopped turn is not a fault and must not be worded as one.
    expect(line).not.toContain('失败')
    expect(line.endsWith('。')).toBe(true)
  })

  it('does not present an unknown code as a known cause', () => {
    const line = turnFailureSentence({ code: 'SOMETHING_NEW', message: 'm' })
    expect(line).toContain('没有拿到可识别的失败原因')
    expect(line).toContain('SOMETHING_NEW')
  })
})
