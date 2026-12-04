/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'

import {
  approvalOutcomeLabel, artifactKindLabel, failureCopy, grantScopeLabel, outcomeLabel,
  processToolAction, toolStateLabel, toolTarget, toolVerb,
} from '../../src/product/app/desktop/session/session-copy.js'

// ADR-0546 D11: session-copy.ts is the single copy home. These tests pin the whole
// §6 table (verbs, states, scopes, artifact kinds, failure fallback) so later waves
// (C02/C04) can refactor call sites without the copy drifting.

describe('toolVerb (§6.1)', () => {
  const cases: ReadonlyArray<[string, string]> = [
    ['bash', '处理数据'], ['shell', '处理数据'], ['exec', '处理数据'],
    ['run_command', '处理数据'], ['terminal', '处理数据'],
    ['web_search', '检索网页'], ['WebSearch', '检索网页'], ['search', '检索网页'],
    ['web_fetch', '阅读网页'], ['WebFetch', '阅读网页'], ['fetch', '阅读网页'],
    ['read', '查看资料'], ['glob', '查看资料'], ['grep', '查看资料'], ['ls', '查看资料'],
    ['list', '查看资料'], ['file_read', '查看资料'],
    ['write', '生成文件'],
    ['edit', '修改文件'], ['apply_patch', '修改文件'],
    ['ask_user_question', '向你提问'], ['ask_user', '向你提问'], ['question', '向你提问'],
  ]
  it('covers every §6.1 tool name', () => {
    for (const [tool, verb] of cases) expect(toolVerb(tool)).toBe(verb)
  })
  it('unknown tool speaks the generic verb, never the raw name', () => {
    expect(toolVerb('mystery_tool')).toBe('执行步骤')
    expect(toolVerb('mystery_tool')).not.toContain('mystery')
  })
})

describe('processToolAction (process-projection signature)', () => {
  it('bash family changed to 处理数据 (the only intended behavior change vs B2)', () => {
    expect(processToolAction('bash')).toBe('处理数据')
    expect(processToolAction('terminal')).toBe('处理数据')
  })
  it('other known verbs keep their prior values at existing call sites', () => {
    expect(processToolAction('web_search')).toBe('检索网页')
    expect(processToolAction('web_fetch')).toBe('阅读网页')
    expect(processToolAction('read')).toBe('查看资料')
    expect(processToolAction('write')).toBe('生成文件')
    expect(processToolAction('edit')).toBe('修改文件')
    expect(processToolAction('apply_patch')).toBe('修改文件')
    expect(processToolAction('ask_user')).toBe('向你提问')
  })
  it('unknown tool returns null so the raw name survives in the process projection', () => {
    expect(processToolAction('mystery_tool')).toBeNull()
  })
})

describe('toolTarget (§6.1)', () => {
  it('search target trimmed to 30 chars', () => {
    const long = 'a'.repeat(50)
    expect(toolTarget('web_search', long)).toBe('a'.repeat(30))
  })
  it('URL target reduced to host', () => {
    expect(toolTarget('web_fetch', 'https://www.amazon.com/dp/B0?ref=x')).toBe('www.amazon.com')
  })
  it('file target reduced to basename (posix and windows separators)', () => {
    expect(toolTarget('read', '/tmp/listing/us.csv')).toBe('us.csv')
    expect(toolTarget('read', 'C:\\data\\listing.csv')).toBe('listing.csv')
    expect(toolTarget('edit', 'plain-name.md')).toBe('plain-name.md')
  })
  it('command and empty targets show nothing', () => {
    expect(toolTarget('bash', 'ls -la /tmp')).toBeNull()
    expect(toolTarget('read', '')).toBeNull()
  })
  it('malformed URL falls back to a bounded prefix, not a throw', () => {
    expect(toolTarget('web_fetch', 'https://')).not.toBeNull()
  })
})

describe('toolStateLabel (§6.2)', () => {
  it('maps all three lifecycle states', () => {
    expect(toolStateLabel('running')).toBe('进行中')
    expect(toolStateLabel('done')).toBe('完成')
    expect(toolStateLabel('failed')).toBe('没成功')
  })
})

describe('approvalOutcomeLabel (§6.2, semantics unchanged — C8)', () => {
  it('renames the two allowed outcomes only', () => {
    expect(approvalOutcomeLabel('allowed-once')).toBe('允许这一次')
    expect(approvalOutcomeLabel('rejected')).toBe('不允许')
    expect(approvalOutcomeLabel('allowed-always')).toBeNull()
  })
})

describe('grantScopeLabel (§6.2)', () => {
  it('maps the three scopes', () => {
    expect(grantScopeLabel('matter')).toBe('本任务内')
    expect(grantScopeLabel('workspace')).toBe('本工作区内')
    expect(grantScopeLabel('connector')).toBe('此连接器')
    expect(grantScopeLabel('unknown-scope')).toBeNull()
  })
})

describe('outcomeLabel (§6.2)', () => {
  it('maps unknown outcome, stream break, and deferred pause', () => {
    expect(outcomeLabel('outcome-unknown')).toBe('结果还没确认')
    expect(outcomeLabel('stream-broken')).toBe('实时显示中断，内容以保存记录为准')
    expect(outcomeLabel('deferred')).toBe('已暂停，消息会在继续后发送')
    expect(outcomeLabel('other')).toBeNull()
  })
})

describe('artifactKindLabel (§6.2)', () => {
  it('maps all nine artifact kinds', () => {
    const expected: ReadonlyArray<[string, string]> = [
      ['text', '文本'], ['markdown', '文档'], ['code', '代码'], ['image', '图片'],
      ['html', '网页'], ['pdf', 'PDF'], ['csv', '表格'], ['office', 'Office 文件'], ['binary', '文件'],
    ]
    for (const [kind, label] of expected) expect(artifactKindLabel(kind)).toBe(label)
    expect(artifactKindLabel('unknown-kind')).toBeNull()
  })
})

describe('failureCopy (§6.4)', () => {
  it('registered codes speak their copy', () => {
    expect(failureCopy('timeout').title).toBe('这一步超时了')
    expect(failureCopy('cancelled').title).toBe('这一步已停止')
    expect(failureCopy('permission-denied').title).toBe('这一步没有权限')
    expect(failureCopy('rate_limit').title).toBe('请求太快')
  })
  it('unknown code gets the fixed fallback — the raw code is never interpolated', () => {
    const copy = failureCopy('weird_code_xyz')
    expect(copy.title).toBe('这一步没有完成')
    expect(copy.body).toBe('可以稍后重试，或查看技术详情')
    expect(JSON.stringify(copy)).not.toContain('weird_code_xyz')
  })
})
