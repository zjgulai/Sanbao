import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  D04_05_HARD_BLOCK_RULES,
  D04_05_SELLER_SANITIZATION_RULES,
  D04_05_UI_WARNING_RULES,
  assertSellerPayloadClean,
  sanitizeSellerPayload,
  sanitizeSellerText,
  scanSellerText,
} from '../src/domain/seller-sanitization-pipeline.js'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(THIS_DIR, '../../../../Sage-Native-soul/docs/contracts')
const RULESET_PATH = join(CONTRACTS_DIR, 'sage-d04-05-seller-sanitization-v1.json')
const available = existsSync(RULESET_PATH)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !available) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing D04-05 sanitization ruleset at ${RULESET_PATH}`)
}

type ContractRule = {
  readonly rule_id: string
  readonly severity: 'hard_block' | 'ui_warning'
  readonly pattern: string
  readonly flags: string
}
type ContractRuleset = {
  readonly contract: string
  readonly contract_version: string
  readonly rules: readonly ContractRule[]
  readonly clean_samples: readonly { readonly id: string; readonly sample_text: string }[]
  readonly blocked_samples: readonly {
    readonly id: string
    readonly sample_text?: string
    readonly sample_segments?: readonly string[]
    readonly expected_rule_ids: readonly string[]
  }[]
}

describe('W1-07: Desktop Runtime D04-05 Seller Sanitization Pipeline (24 rules)', () => {
  it('redacts hard_block leaks, strips _internal_* keys, preserves ui_warning distinction & diagnostic bypass', () => {
    const polluted = {
      title: '通过 ORV-20261221-01 核验的 FLOW-VOC-01 方案，席位 AGT-006，管理槽 SKILL-MGT-001-03，成本 cost_micros',
      note: '远程 MCP 通道就绪',
      _internal_trace_meta: { store_workpackage_code: 'WP-ST-001' },
      trace_meta: { domain_code: 'D04-05' },
      cost_micros: 1200,
    }

    expect(() => assertSellerPayloadClean(polluted)).toThrow(/D04_05_SELLER_PAYLOAD_LEAK/)

    const cleaned = sanitizeSellerPayload(polluted)
    expect(cleaned).not.toHaveProperty('_internal_trace_meta')
    expect(cleaned).not.toHaveProperty('trace_meta')
    expect(cleaned).not.toHaveProperty('cost_micros')
    expect(cleaned.title).not.toContain('ORV-20261221-01')
    expect(cleaned.title).not.toContain('FLOW-VOC-01')
    expect(cleaned.title).not.toContain('AGT-006')
    expect(cleaned.title).not.toContain('SKILL-MGT-001-03')
    expect(cleaned.title).not.toContain('cost_micros')
    // ui_warning protocol jargon stays intact unless redactUiWarnings is explicitly enabled
    expect(cleaned.note).toBe('远程 MCP 通道就绪')
    expect(() => assertSellerPayloadClean(cleaned)).not.toThrow()

    const strictUi = sanitizeSellerText(polluted.note, { redactUiWarnings: true })
    expect(strictUi.sanitizedText).toBe('远程 [REDACTED] 通道就绪')
    expect(strictUi.uiWarnings.map((w) => w.ruleId)).toEqual(['RULE-INTERNAL-PROTOCOL-JARGON'])

    const bypassed = sanitizeSellerText(polluted.title, { allowDiagnosticBypass: true })
    expect(bypassed.bypassedForDiagnostics).toBe(true)
    expect(bypassed.sanitizedText).toBe(polluted.title)
    expect(bypassed.hardBlocks.length).toBeGreaterThanOrEqual(5)
  })

  it('counts every occurrence and stays stable across repeated scans (no shared lastIndex state)', () => {
    const text = 'ST-03 与 ST-04 都在 ST-05 里'
    const first = scanSellerText(text)
    const second = scanSellerText(text)
    const third = scanSellerText(text)
    const storeHits = (scan: typeof first) => scan.hardBlocks.filter((h) => h.ruleId === 'RULE-STORE-ROUTE-CODE')
    expect(storeHits(first).map((h) => h.match)).toEqual(['ST-03', 'ST-04', 'ST-05'])
    expect(storeHits(second)).toEqual(storeHits(first))
    expect(storeHits(third)).toEqual(storeHits(first))
    const cleaned = sanitizeSellerText(text)
    expect(cleaned.redactedCount).toBe(3)
    expect(cleaned.sanitizedText).toBe('[REDACTED] 与 [REDACTED] 都在 [REDACTED] 里')
    expect(scanSellerText(cleaned.sanitizedText).allMatches).toEqual([])
  })

  it('splits 24 rules into 23 hard_block + 1 ui_warning (#24) and keeps ui_warning non-blocking', () => {
    expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)
    expect(D04_05_HARD_BLOCK_RULES).toHaveLength(23)
    expect(D04_05_UI_WARNING_RULES).toHaveLength(1)
    expect(D04_05_UI_WARNING_RULES[0]?.ruleId).toBe('RULE-INTERNAL-PROTOCOL-JARGON')
    expect(D04_05_UI_WARNING_RULES[0]?.severity).toBe('ui_warning')

    const warningText = '请检查 Cordis 与 MCP 的 JSON-RPC 通道'
    const scan = scanSellerText(warningText)
    expect(scan.ok).toBe(true)
    expect(scan.hardBlocks).toEqual([])
    expect(scan.uiWarnings.length).toBeGreaterThan(0)
    expect(scan.uiWarnings.every((hit) => hit.ruleId === 'RULE-INTERNAL-PROTOCOL-JARGON' && hit.severity === 'ui_warning')).toBe(true)
    expect(sanitizeSellerText(warningText).sanitizedText).toBe(warningText)
    expect(sanitizeSellerText(warningText).redactedCount).toBe(0)
    const strictUi = sanitizeSellerText(warningText, { redactUiWarnings: true })
    expect(strictUi.redactedCount).toBe(scan.uiWarnings.length)
    expect(scanSellerText(strictUi.sanitizedText).allMatches).toEqual([])

    const hardText = '请前往 ST-03 我的能力页查看状态'
    const hardScan = scanSellerText(hardText)
    expect(hardScan.ok).toBe(false)
    expect(hardScan.hardBlocks.some((hit) => hit.ruleId === 'RULE-STORE-ROUTE-CODE' && hit.severity === 'hard_block')).toBe(true)
  })

  describe.skipIf(!available)('1:1 conformance against Soul sage-d04-05-seller-sanitization-v1.json (Epoch v1.4)', () => {
    const ruleset = JSON.parse(readFileSync(RULESET_PATH, 'utf8')) as ContractRuleset

    it('matches all 24 Soul rule_ids, patterns, flags, and severities verbatim', () => {
      expect(ruleset.contract).toBe('sage-d04-05-seller-sanitization-v1')
      expect(ruleset.contract_version).toBe('1.4')
      expect(ruleset.rules).toHaveLength(24)
      expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)
      expect(ruleset.rules.filter((rule) => rule.severity === 'hard_block')).toHaveLength(23)
      expect(ruleset.rules.filter((rule) => rule.severity === 'ui_warning')).toHaveLength(1)
      expect(ruleset.rules.slice(0, 23).every((rule) => rule.severity === 'hard_block')).toBe(true)
      expect(ruleset.rules[23]?.rule_id).toBe('RULE-INTERNAL-PROTOCOL-JARGON')
      expect(ruleset.rules[23]?.severity).toBe('ui_warning')

      const runtimeTuples = D04_05_SELLER_SANITIZATION_RULES.map((r) => [
        r.ruleId,
        r.severity,
        r.pattern,
        r.flags,
      ])
      const contractTuples = ruleset.rules.map((r) => [
        r.rule_id,
        r.severity,
        r.pattern,
        r.flags,
      ])
      expect(runtimeTuples).toEqual(contractTuples)
    })

    it('passes all 15 clean samples with zero false positives and catches + redacts all 24 blocked samples with severity routing', () => {
      expect(ruleset.clean_samples).toHaveLength(15)
      expect(ruleset.blocked_samples).toHaveLength(24)

      for (const sample of ruleset.clean_samples) {
        const res = scanSellerText(sample.sample_text)
        expect(res.ok, sample.id).toBe(true)
        expect(res.hardBlocks, sample.id).toEqual([])
        expect(res.uiWarnings, sample.id).toEqual([])
        expect(res.allMatches, sample.id).toEqual([])
        const sanitized = sanitizeSellerText(sample.sample_text)
        expect(sanitized.sanitizedText, sample.id).toBe(sample.sample_text)
        expect(sanitized.redactedCount, sample.id).toBe(0)
        const strictSanitized = sanitizeSellerText(sample.sample_text, { redactUiWarnings: true })
        expect(strictSanitized.sanitizedText, sample.id).toBe(sample.sample_text)
        expect(strictSanitized.redactedCount, sample.id).toBe(0)
      }

      const covered = new Set<string>()
      for (const sample of ruleset.blocked_samples) {
        const text = sample.sample_text ?? (sample.sample_segments ?? []).join('')
        const scan = scanSellerText(text)
        const matchedIds = scan.allMatches.map((m) => m.ruleId)
        let expectsHardBlock = false
        for (const expectedId of sample.expected_rule_ids) {
          expect(matchedIds, `${sample.id}:${expectedId}`).toContain(expectedId)
          covered.add(expectedId)
          const rule = ruleset.rules.find((item) => item.rule_id === expectedId)
          expect(rule, `${sample.id}:${expectedId}`).toBeDefined()
          if (rule?.severity === 'hard_block') {
            expectsHardBlock = true
            expect(scan.hardBlocks.some((hit) => hit.ruleId === expectedId), `${sample.id}:${expectedId} hard_block`).toBe(true)
          } else {
            expect(scan.uiWarnings.some((hit) => hit.ruleId === expectedId), `${sample.id}:${expectedId} ui_warning`).toBe(true)
            expect(scan.hardBlocks.some((hit) => hit.ruleId === expectedId), `${sample.id}:${expectedId} must not hard-block`).toBe(false)
          }
        }
        expect(scan.ok, `${sample.id} hard-block verdict`).toBe(!expectsHardBlock)
        const cleaned = sanitizeSellerText(text, { redactUiWarnings: true })
        expect(cleaned.redactedCount, sample.id).toBeGreaterThan(0)
        expect(scanSellerText(cleaned.sanitizedText).allMatches, `${sample.id} residual leak`).toEqual([])
      }
      expect(covered.size).toBe(24)
    })
  })
})
