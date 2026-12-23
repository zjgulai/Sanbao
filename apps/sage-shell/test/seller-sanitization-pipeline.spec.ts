import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  D04_05_SELLER_SANITIZATION_RULES,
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
  readonly severity?: 'hard_block' | 'ui_warning'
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

  describe.skipIf(!available)('1:1 conformance against Soul sage-d04-05-seller-sanitization-v1.json (Epoch v1.2)', () => {
    const ruleset = JSON.parse(readFileSync(RULESET_PATH, 'utf8')) as ContractRuleset

    it('matches all 24 Soul rule_ids, patterns, flags, and severities verbatim', () => {
      expect(ruleset.contract).toBe('sage-d04-05-seller-sanitization-v1')
      expect(ruleset.contract_version).toBe('1.2')
      expect(ruleset.rules).toHaveLength(24)
      expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)

      const runtimeTuples = D04_05_SELLER_SANITIZATION_RULES.map((r) => [
        r.ruleId,
        r.severity,
        r.pattern,
        r.flags,
      ])
      const contractTuples = ruleset.rules.map((r) => [
        r.rule_id,
        r.severity ?? 'hard_block',
        r.pattern,
        r.flags,
      ])
      expect(runtimeTuples).toEqual(contractTuples)
    })

    it('passes all clean samples and catches + redacts all 24 blocked samples', () => {
      for (const sample of ruleset.clean_samples) {
        const res = scanSellerText(sample.sample_text)
        expect(res.ok, sample.id).toBe(true)
        expect(res.allMatches, sample.id).toEqual([])
      }

      const covered = new Set<string>()
      for (const sample of ruleset.blocked_samples) {
        const text = sample.sample_text ?? (sample.sample_segments ?? []).join('')
        const scan = scanSellerText(text)
        const matchedIds = scan.allMatches.map((m) => m.ruleId)
        for (const expectedId of sample.expected_rule_ids) {
          expect(matchedIds, `${sample.id}:${expectedId}`).toContain(expectedId)
          covered.add(expectedId)
        }
        const cleaned = sanitizeSellerText(text, { redactUiWarnings: true })
        expect(cleaned.redactedCount, sample.id).toBeGreaterThan(0)
        expect(scanSellerText(cleaned.sanitizedText).allMatches, `${sample.id} residual leak`).toEqual([])
      }
      expect(covered.size).toBe(24)
    })
  })
})
