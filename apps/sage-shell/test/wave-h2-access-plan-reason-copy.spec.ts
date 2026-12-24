import { describe, expect, it } from 'vitest'

import { describeKickoffPlanUnavailable, describeReasonFamily } from '../src/product/app/desktop/ui/reason-copy.js'

/** 27 authoritative refusal codes from the read-only AccessPlan/Receipt contracts. */
const AUTHORITATIVE_ACCESS_PLAN_CODES = [
  'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED',
  'ACCESS_PLAN_NOT_FOUND',
  'ACCOUNT_CONTEXT_REQUIRED',
  'ACCOUNT_FORBIDDEN',
  'ACCOUNT_MISMATCH',
  'ACCOUNT_REQUIRED',
  'CLAIM_TICKET_EXPIRED',
  'EXPLICIT_GAP_NOT_MOUNTABLE',
  'IDEMPOTENCY_CONFLICT',
  'INCOMPLETE_RECEIPT_ITEMS',
  'INVALID_CLAIM_TICKET',
  'INVALID_RECEIPT_ITEM',
  'INVALID_REQUEST',
  'METHOD_NOT_ALLOWED',
  'PERMISSION_TIER_EXCEEDS_STORE_BOUNDARY',
  'PLAN_ALREADY_FINALIZED',
  'PLAN_DIGEST_MISMATCH',
  'PLAN_SNAPSHOT_MISMATCH',
  'PROVISIONING_RATE_LIMITED',
  'access-plan-partial-blocked',
  'desktop-account-ambiguous',
  'desktop-account-disabled',
  'desktop-account-not-linked',
  'desktop-auth-unconfigured',
  'desktop-bearer-required',
  'desktop-request-invalid',
  'desktop-token-scope-denied',
] as const

describe('Wave H2 AccessPlan/Receipt refusal copy (SANBAO-41)', () => {
  it('maps all 27 authoritative AP/AR codes to dedicated seller-facing Chinese copy', () => {
    expect(AUTHORITATIVE_ACCESS_PLAN_CODES).toHaveLength(27)
    const seen = new Map<string, string>()
    for (const code of AUTHORITATIVE_ACCESS_PLAN_CODES) {
      const copy = describeReasonFamily(code)
      expect(copy, code).not.toBe('这次操作没成功，请重试')
      expect(copy, code).not.toContain(code)
      expect(copy, code).not.toMatch(/\b(?:Host|Matter|Issue|Token|Qoder)\b/u)
      seen.set(code, copy)
    }
    expect(new Set(seen.values()).size).toBeGreaterThanOrEqual(25)
    expect(describeReasonFamily('desktop-token-scope-denied')).toBe('当前账号没有 Store 权限，请使用已授权账号或联系管理员')
    expect(describeReasonFamily('desktop-account-ambiguous')).not.toBe(describeReasonFamily('desktop-account-disabled'))
    expect(describeReasonFamily('ACCESS_PLAN_NOT_FOUND')).not.toBe('这次操作没成功，请重试')
    expect(describeReasonFamily('PROVISIONING_RATE_LIMITED')).toContain('限流')
  })

  it('maps OFFICIAL_REVIEW_PUBLISH_REQUIRED and the 4 calculator outcome codes distinctly from generic families', () => {
    const official = describeReasonFamily('OFFICIAL_REVIEW_PUBLISH_REQUIRED')
    expect(official).toContain('官方评审')
    expect(official).not.toBe('这次操作没成功，请重试')
    expect(official).not.toBe(describeReasonFamily('REVIEW_REQUIRED'))
    for (const code of ['OK', 'NEED_INPUT', 'MOQ_NOT_MET', 'COMPLIANCE_RULE_BREACHED']) {
      const copy = describeReasonFamily(code)
      expect(copy, code).not.toBe('这次操作没成功，请重试')
      expect(copy, code).not.toContain(code)
    }
  })

  it('rewrites remaining engineering jargon in shared reason copy to seller-facing Chinese (gate-ui-terminology)', () => {
    const scheduleUnsupported = describeReasonFamily('launch-agent-schedule-unsupported')
    const scheduleSyncFailed = describeReasonFamily('launch-agent-sync-failed')
    expect(scheduleUnsupported).not.toMatch(/Cron|LaunchAgent|LaunchAgents|512 个时间点/u)
    expect(scheduleSyncFailed).not.toMatch(/LaunchAgent|LaunchAgents|~\/Library/u)
    expect(scheduleUnsupported).toContain('按间隔')
    expect(scheduleSyncFailed).toContain('权限')
    const kickoff = describeKickoffPlanUnavailable('kickoff-plan-turn-error')
    expect(kickoff).not.toContain('API Key')
    expect(kickoff).toContain('模型密钥')
  })
})
