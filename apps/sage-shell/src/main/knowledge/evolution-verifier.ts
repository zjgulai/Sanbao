/**
 * A25 (any2skill Ch8 Self-Evolution Loop):
 * 1. Read-Only Immutable Verifier Guard (`verifyImmutableEvolutionTarget`): evolving proposals
 *    must NEVER modify the evaluation ruler (`scripts/eval/`, `docs/eval/`, `scripts/gates/`, `test/`, `exemptions.json`).
 * 2. Cryptographic Regression Report Verifier (`verifySignedEvalReport`): recomputes `sha256`
 *    `reportDigest` over `tasks` and requires zero baseline regressions (`regressions.length === 0`).
 * 3. Four-Carrier Minimal Diff Formatter (`buildMinimalCarrierDiff`): produces bounded, reviewable
 *    minimal diffs for `memory`, `workspace-rule`, `skill-md`, and `model-routing`.
 */
import { createHash } from 'node:crypto'
import type { EvolutionProposalCarrier } from '../../appservice/contracts.js'

const IMMUTABLE_RULER_PATTERNS: readonly RegExp[] = [
  /(?:^|\/)scripts\/eval\//iu,
  /(?:^|\/)docs\/eval\//iu,
  /(?:^|\/)scripts\/gates\//iu,
  /(?:^|\/)test\//iu,
  /(?:^|\/)exemptions\.json\b/iu,
  /(?:^|\/)decisions\.json\b/iu,
  /(?:^|\/)route-authority-matrix\.json\b/iu,
]

export type EvolutionVerifierVerdict =
  | { readonly ok: true }
  | {
    readonly ok: false
    readonly code:
      | 'verifier-immutable-target'
      | 'verifier-malformed-report'
      | 'verifier-digest-mismatch'
      | 'verifier-regression-detected'
      | 'verifier-diff-invalid'
    readonly message: string
  }

export function verifyImmutableEvolutionTarget(
  targetRef?: string | null,
  minimalDiff?: string | null,
): EvolutionVerifierVerdict {
  const candidates = [targetRef ?? '', minimalDiff ?? '']
  for (const text of candidates) {
    if (text === '') continue
    if (IMMUTABLE_RULER_PATTERNS.some((re) => re.test(text))) {
      return {
        ok: false,
        code: 'verifier-immutable-target',
        message: '进化提案试图触碰只读评测尺或门禁测试文件，已被防作弊守卫拦截。',
      }
    }
  }
  if (minimalDiff !== undefined && minimalDiff !== null && minimalDiff !== '') {
    if (minimalDiff.length > 8192 || (!minimalDiff.includes('@@') && !minimalDiff.startsWith('+') && !minimalDiff.startsWith('{'))) {
      return {
        ok: false,
        code: 'verifier-diff-invalid',
        message: '最小变更补丁格式非法或超出有界长度上限。',
      }
    }
  }
  return { ok: true }
}

export function verifySignedEvalReport(rawReport: unknown): EvolutionVerifierVerdict {
  if (typeof rawReport !== 'object' || rawReport === null || Array.isArray(rawReport)) {
    return { ok: false, code: 'verifier-malformed-report', message: '回归评测报告结构非法。' }
  }
  const rec = rawReport as Record<string, unknown>
  if (rec.schema !== 'sage.eval.v1' || !Array.isArray(rec.tasks) || typeof rec.reportDigest !== 'string') {
    return { ok: false, code: 'verifier-malformed-report', message: '缺少 sage.eval.v1 签名字段或任务列表。' }
  }
  const canonical = JSON.stringify(
    rec.tasks.map((t) => {
      const row = typeof t === 'object' && t !== null ? (t as Record<string, unknown>) : {}
      return {
        id: row.id,
        passed: Boolean(row.passed),
        failures: Array.isArray(row.failures) ? row.failures : [],
      }
    }),
  )
  const expectedDigest = `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`
  if (rec.reportDigest !== expectedDigest) {
    return {
      ok: false,
      code: 'verifier-digest-mismatch',
      message: '回归评测报告摘要验签未通过，任务通过状态疑似被篡改。',
    }
  }
  const baseline = rec.baseline
  if (typeof baseline === 'object' && baseline !== null && Array.isArray((baseline as Record<string, unknown>).regressions)) {
    const regs = (baseline as { regressions: unknown[] }).regressions
    if (regs.length > 0) {
      return {
        ok: false,
        code: 'verifier-regression-detected',
        message: `基线评测检出 ${String(regs.length)} 项回退，禁止晋级该提案。`,
      }
    }
  }
  return { ok: true }
}

export function buildMinimalCarrierDiff(input: {
  readonly carrier: EvolutionProposalCarrier
  readonly targetRef: string
  readonly additionLine: string
  readonly contextLine?: string
}): string {
  const cleanAdd = input.additionLine.replace(/\r?\n/gu, ' ').trim()
  const ctx = input.contextLine?.replace(/\r?\n/gu, ' ').trim() ?? '## Rules'
  return [
    `--- a/${input.targetRef}`,
    `+++ b/${input.targetRef}`,
    '@@ -1,1 +1,2 @@',
    ` ${ctx}`,
    `+${cleanAdd}`,
  ].join('\n')
}
