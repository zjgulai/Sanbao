import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  ACCESS_PLAN_REFUSAL_COPY,
  CALCULATOR_OUTCOME_COPY,
  GOVERNANCE_GATE_COPY,
  OFFICIAL_REVIEW_PUBLISH_GATE,
  describeReasonFamily,
} from '../src/product/app/desktop/ui/reason-copy.js'
import {
  D04_05_HARD_BLOCK_RULES,
  D04_05_SELLER_SANITIZATION_RULES,
  D04_05_UI_WARNING_RULES,
  sanitizeSellerText,
  scanSellerText,
} from '../src/domain/seller-sanitization-pipeline.js'
import { SERVER_REFUSAL_HTTP } from '../src/main/commerce/cloud-commerce-client.js'
import {
  D04_05_FORBIDDEN_RULES,
  D04_05_RULE_SEVERITY_COUNTS,
  FORBIDDEN_TERMS,
  checkUiTerminology,
  containsTerm,
  matchD0405Rules,
} from '../../../scripts/gates/gate-ui-terminology.mjs'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(THIS_DIR, '../../../../Sage-Native-soul/docs/contracts')
const ERROR_CODES_PATH = join(CONTRACTS_DIR, 'registries/sage-error-codes-v1.json')
const SANITIZATION_PATH = join(CONTRACTS_DIR, 'sage-d04-05-seller-sanitization-v1.json')
const available = existsSync(ERROR_CODES_PATH) && existsSync(SANITIZATION_PATH)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !available) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing Wave H3 Epoch 1.4 contracts at ${CONTRACTS_DIR}`)
}

type ErrorCodeEntry = {
  readonly code: string
  readonly http: number | null
  readonly envelopes: readonly string[]
  readonly sources: readonly string[]
  readonly code_class: string
  readonly semantic_class?: string
  readonly seller_title?: string
  readonly seller_guidance?: string
}
type ErrorCodeRegistry = {
  readonly contract: string
  readonly contract_version: string
  readonly total_codes: number
  readonly codes: readonly ErrorCodeEntry[]
  readonly total_calculator_outcome_codes: number
  readonly calculator_outcome_codes: readonly {
    readonly code: string
    readonly code_class: string
    readonly semantic_class: string
    readonly http: null
    readonly description: string
  }[]
}
type SanitizationRule = {
  readonly rule_id: string
  readonly category: string
  readonly severity: 'hard_block' | 'ui_warning'
  readonly pattern: string
  readonly flags: string
  readonly forbidden_scope: string
  readonly replacement_guidance: string
}
type SanitizationContract = {
  readonly contract: string
  readonly contract_version: string
  readonly rules: readonly SanitizationRule[]
  readonly clean_samples: readonly {
    readonly id: string
    readonly surface: string
    readonly sample_text: string
  }[]
  readonly blocked_samples: readonly {
    readonly id: string
    readonly sample_text?: string
    readonly sample_segments?: readonly string[]
    readonly expected_rule_ids: readonly string[]
  }[]
}

const GENERIC_FALLBACK = '这次操作没成功，请重试'

function expectSellerCopyClean(copy: string, label: string, code?: string): void {
  expect(copy, label).not.toBe('')
  expect(copy, label).not.toBe(GENERIC_FALLBACK)
  expect(copy, label).toMatch(/[\u4e00-\u9fff]/u)
  if (code !== undefined) expect(copy, `${label} raw-code leak`).not.toContain(code)
  for (const term of FORBIDDEN_TERMS) {
    expect(containsTerm(copy, term), `${label} forbidden term ${term}`).toBe(false)
  }
  expect(matchD0405Rules(copy), `${label} D04-05 leak`).toEqual([])
}

describe.skipIf(!available)('Wave H3 Epoch 1.4 error-code seller copy alignment', () => {
  const registry = JSON.parse(readFileSync(ERROR_CODES_PATH, 'utf8')) as ErrorCodeRegistry
  const apArCodes = registry.codes
    .filter((entry) => entry.sources.includes('sage-access-plan-v1') || entry.sources.includes('sage-access-receipt-v1'))
    .map((entry) => entry.code)
  const outcomeCodes = registry.calculator_outcome_codes.map((entry) => entry.code)

  it('pins sage-error-codes-v1 Epoch 1.4 with 131 codes, 27 AP/AR codes and 4 calculator outcomes', () => {
    expect(registry.contract).toBe('sage-error-codes-v1')
    expect(registry.contract_version).toBe('1.4')
    expect(registry.total_codes).toBe(131)
    expect(registry.codes).toHaveLength(131)
    expect(apArCodes).toHaveLength(27)
    expect(registry.total_calculator_outcome_codes).toBe(4)
    expect(registry.calculator_outcome_codes).toHaveLength(4)
    expect(outcomeCodes).toEqual(['OK', 'NEED_INPUT', 'MOQ_NOT_MET', 'COMPLIANCE_RULE_BREACHED'])
  })

  it('covers all 27/27 AP/AR codes with dedicated, terminology-clean seller copy', () => {
    const copies = new Set<string>()
    for (const code of apArCodes) {
      expect(Object.hasOwn(ACCESS_PLAN_REFUSAL_COPY, code), code).toBe(true)
      const copy = describeReasonFamily(code)
      expect(copy, code).toBe(ACCESS_PLAN_REFUSAL_COPY[code])
      expectSellerCopyClean(copy, code, code)
      copies.add(copy)
    }
    expect(copies.size).toBe(27)
  })

  it('maps all 4/4 calculator_outcome_codes to dedicated seller copy', () => {
    expect(outcomeCodes).toHaveLength(4)
    const copies = new Set<string>()
    for (const code of outcomeCodes) {
      expect(Object.hasOwn(CALCULATOR_OUTCOME_COPY, code), code).toBe(true)
      const copy = describeReasonFamily(code)
      expect(copy, code).toBe(CALCULATOR_OUTCOME_COPY[code])
      expectSellerCopyClean(copy, code, code)
      copies.add(copy)
    }
    expect(copies.size).toBe(4)
    expect(describeReasonFamily('OK')).not.toContain('没成功')
  })

  it('pins OFFICIAL_REVIEW_PUBLISH_REQUIRED to HTTP 409 / governance_gate_block with dedicated copy', () => {
    const entry = registry.codes.find((item) => item.code === 'OFFICIAL_REVIEW_PUBLISH_REQUIRED')
    expect(entry).toBeDefined()
    expect(entry?.http).toBe(409)
    expect(entry?.code_class).toBe('governance_gate')
    expect(entry?.semantic_class).toBe('governance_gate_block')
    expect(entry?.envelopes).toContain('error')
    expect(OFFICIAL_REVIEW_PUBLISH_GATE).toEqual({
      code: 'OFFICIAL_REVIEW_PUBLISH_REQUIRED',
      http: 409,
      codeClass: 'governance_gate',
      semanticClass: 'governance_gate_block',
    })
    expect(SERVER_REFUSAL_HTTP.OFFICIAL_REVIEW_PUBLISH_REQUIRED).toBe(409)
    expect(Object.hasOwn(GOVERNANCE_GATE_COPY, 'OFFICIAL_REVIEW_PUBLISH_REQUIRED')).toBe(true)
    const copy = describeReasonFamily('OFFICIAL_REVIEW_PUBLISH_REQUIRED')
    expect(copy).toBe(GOVERNANCE_GATE_COPY.OFFICIAL_REVIEW_PUBLISH_REQUIRED)
    expect(copy).not.toBe(describeReasonFamily('REVIEW_REQUIRED'))
    expect(copy).toContain('官方评审')
    expectSellerCopyClean(copy, 'OFFICIAL_REVIEW_PUBLISH_REQUIRED', 'OFFICIAL_REVIEW_PUBLISH_REQUIRED')
  })

  it('resolves all 131 registry codes to seller-facing Chinese copy without raw-code or terminology leaks', () => {
    for (const entry of registry.codes) {
      const copy = describeReasonFamily(entry.code)
      expect(copy, entry.code).toMatch(/[\u4e00-\u9fff]/u)
      expect(copy, `${entry.code} raw-code leak`).not.toContain(entry.code)
      for (const term of FORBIDDEN_TERMS) {
        expect(containsTerm(copy, term), `${entry.code} forbidden term ${term}`).toBe(false)
      }
      expect(matchD0405Rules(copy), `${entry.code} D04-05 leak`).toEqual([])
    }
  })
})

describe.skipIf(!available)('Wave H3 Epoch 1.4 D04-05 sanitization severity and samples', () => {
  const contract = JSON.parse(readFileSync(SANITIZATION_PATH, 'utf8')) as SanitizationContract

  it('aligns 24 rules with 23 hard_block + 1 ui_warning (#24) across contract, pipeline and gate', () => {
    expect(contract.contract).toBe('sage-d04-05-seller-sanitization-v1')
    expect(contract.contract_version).toBe('1.4')
    expect(contract.rules).toHaveLength(24)
    expect(contract.rules.filter((rule) => rule.severity === 'hard_block')).toHaveLength(23)
    expect(contract.rules.filter((rule) => rule.severity === 'ui_warning')).toHaveLength(1)
    expect(contract.rules.slice(0, 23).every((rule) => rule.severity === 'hard_block')).toBe(true)
    expect(contract.rules[23]?.rule_id).toBe('RULE-INTERNAL-PROTOCOL-JARGON')
    expect(contract.rules[23]?.severity).toBe('ui_warning')

    expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)
    expect(D04_05_HARD_BLOCK_RULES).toHaveLength(23)
    expect(D04_05_UI_WARNING_RULES).toHaveLength(1)
    expect(D04_05_UI_WARNING_RULES[0]?.ruleId).toBe('RULE-INTERNAL-PROTOCOL-JARGON')

    const pipelineTuples = D04_05_SELLER_SANITIZATION_RULES.map((rule) => [
      rule.ruleId,
      rule.severity,
      rule.pattern,
      rule.flags,
    ])
    const contractTuples = contract.rules.map((rule) => [
      rule.rule_id,
      rule.severity,
      rule.pattern,
      rule.flags,
    ])
    expect(pipelineTuples).toEqual(contractTuples)

    expect(D04_05_FORBIDDEN_RULES).toHaveLength(24)
    expect(D04_05_FORBIDDEN_RULES.map((rule) => rule.id)).toEqual(contract.rules.map((rule) => rule.rule_id))
    expect(D04_05_FORBIDDEN_RULES.map((rule) => rule.severity)).toEqual(contract.rules.map((rule) => rule.severity))
    expect(D04_05_RULE_SEVERITY_COUNTS).toEqual({ hard_block: 23, ui_warning: 1 })
    for (const [index, rule] of D04_05_FORBIDDEN_RULES.entries()) {
      const expected = contract.rules[index]
      expect(rule.pattern.source, rule.id).toBe(expected?.pattern)
      const gateFlags = rule.pattern.flags.replace(/u/gu, '')
      expect(gateFlags, rule.id).toBe(expected?.flags ?? '')
    }
  })

  it('intercepts all 24/24 blocked samples with severity-accurate hard_block vs ui_warning routing', () => {
    expect(contract.blocked_samples).toHaveLength(24)
    const covered = new Set<string>()
    let hardBlockSamples = 0

    for (const sample of contract.blocked_samples) {
      const text = sample.sample_text ?? (sample.sample_segments ?? []).join('')
      const scan = scanSellerText(text)
      const matchedIds = scan.allMatches.map((hit) => hit.ruleId)
      const gateHits = matchD0405Rules(text)
      let expectsHardBlock = false

      for (const ruleId of sample.expected_rule_ids) {
        const rule = contract.rules.find((item) => item.rule_id === ruleId)
        expect(rule, `${sample.id}:${ruleId}`).toBeDefined()
        expect(matchedIds, `${sample.id}:${ruleId}`).toContain(ruleId)
        covered.add(ruleId)
        const gateHit = gateHits.find((hit) => hit.id === ruleId)
        expect(gateHit, `${sample.id}:gate:${ruleId}`).toBeDefined()
        expect(gateHit?.severity, `${sample.id}:gate:${ruleId}`).toBe(rule?.severity)

        if (rule?.severity === 'hard_block') {
          expectsHardBlock = true
          expect(scan.hardBlocks.some((hit) => hit.ruleId === ruleId), `${sample.id}:${ruleId} hard_block`).toBe(true)
        } else {
          expect(scan.uiWarnings.some((hit) => hit.ruleId === ruleId), `${sample.id}:${ruleId} ui_warning`).toBe(true)
          expect(scan.hardBlocks.some((hit) => hit.ruleId === ruleId), `${sample.id}:${ruleId} must not hard-block`).toBe(false)
        }
      }

      expect(scan.ok, `${sample.id} hard-block verdict`).toBe(!expectsHardBlock)
      if (expectsHardBlock) hardBlockSamples += 1
      const cleaned = sanitizeSellerText(text, { redactUiWarnings: true })
      expect(cleaned.redactedCount, sample.id).toBeGreaterThan(0)
      expect(scanSellerText(cleaned.sanitizedText).allMatches, `${sample.id} residual leak`).toEqual([])
    }

    expect(covered.size).toBe(24)
    expect(hardBlockSamples).toBe(23)

    const protocolSample = contract.blocked_samples.find((sample) => sample.expected_rule_ids.includes('RULE-INTERNAL-PROTOCOL-JARGON'))
    expect(protocolSample).toBeDefined()
    const protocolText = protocolSample?.sample_text ?? (protocolSample?.sample_segments ?? []).join('')
    const protocolScan = scanSellerText(protocolText)
    expect(protocolScan.ok).toBe(true)
    expect(protocolScan.hardBlocks).toEqual([])
    expect(protocolScan.uiWarnings.length).toBeGreaterThan(0)
    expect(protocolScan.uiWarnings.every((hit) => hit.severity === 'ui_warning')).toBe(true)
    expect(sanitizeSellerText(protocolText).sanitizedText).toBe(protocolText)
    expect(sanitizeSellerText(protocolText).redactedCount).toBe(0)
  })

  it('produces 0/15 false positives across all 15 expanded clean samples in pipeline and gate', () => {
    expect(contract.clean_samples).toHaveLength(15)
    for (const sample of contract.clean_samples) {
      const scan = scanSellerText(sample.sample_text)
      expect(scan.ok, sample.id).toBe(true)
      expect(scan.hardBlocks, sample.id).toEqual([])
      expect(scan.uiWarnings, sample.id).toEqual([])
      expect(scan.allMatches, sample.id).toEqual([])
      const sanitized = sanitizeSellerText(sample.sample_text)
      expect(sanitized.sanitizedText, sample.id).toBe(sample.sample_text)
      expect(sanitized.redactedCount, sample.id).toBe(0)
      const strictSanitized = sanitizeSellerText(sample.sample_text, { redactUiWarnings: true })
      expect(strictSanitized.sanitizedText, sample.id).toBe(sample.sample_text)
      expect(strictSanitized.redactedCount, sample.id).toBe(0)
      expect(matchD0405Rules(sample.sample_text), sample.id).toEqual([])
      for (const term of FORBIDDEN_TERMS) {
        expect(containsTerm(sample.sample_text, term), `${sample.id}:${term}`).toBe(false)
      }
      const gate = checkUiTerminology({
        files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<p>${sample.sample_text}</p>` }],
      })
      expect(gate.passed, `${sample.id}: ${gate.violations.join(' | ')}`).toBe(true)
      expect(gate.warnings, sample.id).toEqual([])
    }
  })

  it('keeps gate-ui-terminology severity behavior aligned (#1..#23 hard_block, #24 ui_warning)', () => {
    const hardSample = '请前往 ST-03 我的能力页查看状态'
    const hardHits = matchD0405Rules(hardSample)
    expect(hardHits.map((hit) => [hit.id, hit.severity])).toEqual([['RULE-STORE-ROUTE-CODE', 'hard_block']])
    const hardGate = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<p>${hardSample}</p>` }],
    })
    expect(hardGate.passed).toBe(false)
    expect(hardGate.violations.some((message) => message.includes('RULE-STORE-ROUTE-CODE') && message.includes('hard_block'))).toBe(true)
    expect(hardGate.warnings).toEqual([])

    const warningSample = '协议层 Cordis 已连接'
    const warningHits = matchD0405Rules(warningSample)
    expect(warningHits.length).toBeGreaterThan(0)
    for (const hit of warningHits) {
      expect(hit.id).toBe('RULE-INTERNAL-PROTOCOL-JARGON')
      expect(hit.severity).toBe('ui_warning')
    }
    const warningGate = checkUiTerminology({
      files: [{ path: 'apps/sage-shell/src/product/app/desktop/x.tsx', text: `<p>${warningSample}</p>` }],
    })
    expect(warningGate.violations.some((message) => message.includes('RULE-INTERNAL-PROTOCOL-JARGON') && message.includes('ui_warning'))).toBe(true)
    expect(warningGate.warnings.some((message) => message.includes('RULE-INTERNAL-PROTOCOL-JARGON'))).toBe(true)
    expect(warningGate.note).toContain('23 hard_block + 1 ui_warning')
  })
})
