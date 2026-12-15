import { readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { describeReasonFamily, explainRefusal, recentRefusals } from '../../src/product/app/desktop/ui/reason-copy.js'

/** B3 (2026-11-15): page copy speaks the user's language. A machine reason code must not be
 *  interpolated into a visible sentence (`…（${x.code}）`); it goes through `explainRefusal`
 *  and is read in 设置 › 帮助与诊断.
 *
 *  2026-11-16 B3 收尾：13 个带并发改动的文件全部清零（49 处插值），棘轮表撤除——现在每个
 *  文件的上限都是 0。同期补上两类漏网形状：
 *  - 字面量原因码：`（market-provider-unavailable）` 这类写死在文案里的 kebab-case 码
 *    （只查 .tsx；.ts 里的 skill-sop 目录是喂给模型的目录数据，不是页面文案）；
 *  - 冒号直出：`保存被拒绝：${outcome.code}`、`（${outcome.kind}）`、`（${step}：${code}）`
 *    这几种不带括号或变量名不含 code/reason 的写法已在本批逐点改走 explainRefusal /
 *    recordRefusal / data-reason，由人工复核覆盖，正则不保证穷尽。 */
const desktopDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product', 'app', 'desktop')
const productDir = join(desktopDir, '..', '..')

/** Every file whose strings can reach the screen: the UI tree with its module subdirectories,
 *  plus the shared product logic ADR-0556 moved out of the UI tree. A scan that only listed the
 *  top of `desktop/` would silently stop reading most of the copy. */
function copySources(keep: (file: string) => boolean): Array<{ readonly name: string, readonly source: string }> {
  const roots = [desktopDir, ...['experts', 'commerce', 'models'].map((dir) => join(productDir, dir))]
  const sources = roots.flatMap((root) => (readdirSync(root, { recursive: true }) as string[])
    .filter(keep)
    .map((file) => ({ name: file, source: readFileSync(join(root, file), 'utf8') })))
  expect(sources.length).toBeGreaterThan(100)
  return sources
}
// Three shapes: a bracket that opens with the code, 「原因码 ${…}」, and 「（原因 ${…}」. The first
// version required the bracket to close right after the expression and missed `（${code} · …）`.
const CODE_IN_COPY = /[（(]\$\{[^}]*(?:code|reason)|原因码 ?\$\{|（原因 \$\{/gu
// A kebab-case machine code inside brackets, written literally: （xxx-yyy）. Requires at least
// one hyphen so ordinary parenthesised words never match.
const KEBAB_CODE_IN_COPY = /[（(][a-z][a-z0-9]*(?:-[a-z0-9]+)+[）)]/gu
// JSX expression containers leak codes the template-literal regex cannot see: `（{x.code}）` and
// `：{x.reason}`. Opening bracket is fullwidth （ or a colon only — ASCII `(` would match every
// function call and object literal in TS code. Function calls are excluded by the no-parens class
// (explainRefusal/describeReasonFamily stay legal), and a leading `key:` lookahead excludes object
// literals like `({ kind: 'x', code: y })`.
const JSX_CODE_IN_COPY = /[（：:]\{\s*(?!\s*['"\w$]+\s*:)[^(){}]*\b(?:code|reason)\b[^(){}]*\}/gu

// B3 收尾 (2026-11-16): internal domain vocabulary must not reach visible copy. Whole-word,
// case-sensitive matches inside quoted literals and JSX text — camelCase identifiers
// (matterList, onMoveIssue, pressureTokens) have no word boundary and never match.
// User decision: Host / Matter / Issue / Token are forbidden; MCP / Agent / Harness /
// Profile / Playbook are exempt product or protocol terms.
const FORBIDDEN_TERM = /\b(?:Host|Matter|Issue|Token|Qoder)\b/u
const TERM_IN_LITERAL = /(['"`])[^'"`\n]*\b(?:Host|Matter|Issue|Token|Qoder)\b[^'"`\n]*\1/gu
const TERM_IN_JSX_TEXT = />[^<>{}\n]*\b(?:Host|Matter|Issue|Token|Qoder)\b[^<>{}\n]*</gu
// Model-facing catalogs and prompt labels are data for the agent, not page copy — same
// exemption the kebab-code ratchet already grants .ts catalog files. skill-display-titles
// is generated from assets/experts; its single '上下文Token压缩' residue is tracked at the
// source asset, not patched by hand in the generated file.
const TERM_SCAN_EXEMPT = /^(?:skill-sop-catalog-[ab]|relay-hub-engine|skill-display-titles)\.ts$/u

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:'"`])\/\/[^\n]*/gu, '$1')
}

describe('desktop copy voice (B3)', () => {
  it('keeps reason codes out of visible sentences, file by file', () => {
    const over: string[] = []
    for (const { name, source } of copySources((file) => /\.tsx?$/u.test(file))) {
      const count = source.match(CODE_IN_COPY)?.length ?? 0
      if (count > 0) over.push(`${name}: ${String(count)}`)
    }
    expect(over, 'use explainRefusal(what, code) instead of interpolating the code').toEqual([])
  })

  it('keeps kebab-case reason codes out of .tsx copy, comments excluded', () => {
    const over: string[] = []
    for (const { name, source } of copySources((file) => file.endsWith('.tsx'))) {
      const count = stripComments(source).match(KEBAB_CODE_IN_COPY)?.length ?? 0
      if (count > 0) over.push(`${name}: ${String(count)}`)
    }
    expect(over, 'a literal reason code in brackets is still a reason code — use data-reason or explainRefusal').toEqual([])
  })

  it('keeps JSX expression containers from leaking codes into copy', () => {
    const over: string[] = []
    for (const { name, source } of copySources((file) => file.endsWith('.tsx'))) {
      const count = stripComments(source).match(JSX_CODE_IN_COPY)?.length ?? 0
      if (count > 0) over.push(`${name}: ${String(count)}`)
    }
    expect(over, '（{x.code}）/：{x.reason} render the raw code — route through explainRefusal or data-reason').toEqual([])
  })

  it('keeps internal domain terms out of quoted copy and JSX text', () => {
    const over: string[] = []
    for (const { name, source: raw } of copySources((file) => /\.tsx?$/u.test(file) && !TERM_SCAN_EXEMPT.test(basename(file)))) {
      const source = stripComments(raw)
      const hits = [...source.matchAll(new RegExp(`${TERM_IN_LITERAL.source}|${TERM_IN_JSX_TEXT.source}`, 'gu'))]
      if (hits.length > 0) over.push(`${name}: ${String(hits.length)}`)
    }
    expect(over, 'Host/Matter/Issue/Token are internal terms — say 本机/事项/工单/用量 instead').toEqual([])
  })

  it('names the cause by family and never echoes the code', () => {
    expect(describeReasonFamily('identity-refresh-unavailable')).toBe('需要先登录')
    expect(describeReasonFamily('matter-link-access-denied')).toBe('当前账号没有操作权限')
    expect(describeReasonFamily('desktop-token-scope-denied')).toBe('当前账号没有 Store 权限，请使用已授权账号或联系管理员')
    expect(describeReasonFamily('active-context-stale')).toBe('页面内容已过期，请刷新后再试')
    expect(describeReasonFamily('duplicate-id')).toBe('已经存在相同内容，请换个名称或编号')
    expect(describeReasonFamily('input-selections-limit-reached')).toBe('已经达到数量上限，请精简后再试')
    expect(describeReasonFamily('something-never-seen')).toBe('这次操作没成功，请重试')
    const sentence = explainRefusal('保存没成功', 'collaboration-store-unavailable', '——列表未改变。')
    expect(sentence).toBe('保存没成功：服务暂时连不上，请稍后重试。列表未改变。')
    expect(sentence).not.toContain('collaboration-store-unavailable')
  })

  it('records the code for diagnostics, newest first, without duplicating a repeated render', () => {
    explainRefusal('探针甲', 'probe-code-a')
    explainRefusal('探针甲', 'probe-code-a')
    explainRefusal('探针乙', null)
    const log = recentRefusals()
    expect(log[0]).toMatchObject({ what: '探针乙', code: 'unknown' })
    expect(log[1]).toMatchObject({ what: '探针甲', code: 'probe-code-a' })
    expect(log.filter((item) => item.code === 'probe-code-a')).toHaveLength(1)
    expect(log.length).toBeLessThanOrEqual(50)
  })
})
