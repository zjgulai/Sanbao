import { describe, expect, it } from 'vitest'
import { verifyWecomTimestamp } from '../src/main/inbox/inbox-provider-wecom-webhook.js'

describe('WeCom timestamp validation (SANBAO-33)', () => {
  const nowMs = 1764560000000 // 2026-10-01T08:53:20Z

  it('accepts valid timestamps within ±1h window', () => {
    expect(verifyWecomTimestamp('1764560000', nowMs)).toBe(true) // exact
    expect(verifyWecomTimestamp('1764556400', nowMs)).toBe(true) // -1h
    expect(verifyWecomTimestamp('1764563600', nowMs)).toBe(true) // +1h
    expect(verifyWecomTimestamp('1764560000000', nowMs)).toBe(true) // ms exact
  })

  it('rejects timestamps outside window or invalid', () => {
    expect(verifyWecomTimestamp('1764556399', nowMs)).toBe(false) // -1h - 1s
    expect(verifyWecomTimestamp('1764563601', nowMs)).toBe(false) // +1h + 1s
    expect(verifyWecomTimestamp('invalid', nowMs)).toBe(false)
    expect(verifyWecomTimestamp('', nowMs)).toBe(false)
  })
})
