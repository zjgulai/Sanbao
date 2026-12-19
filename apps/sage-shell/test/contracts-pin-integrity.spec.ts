import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(THIS_DIR, '../../..')
const SAGE_PIN_PATH = join(REPO_ROOT, 'contracts-pin.json')
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(THIS_DIR, '../../../../Sage-Native-soul/docs/contracts')
const SOUL_ROOT = resolve(CONTRACTS_DIR, '../..')
const SOUL_PIN_PATH = join(CONTRACTS_DIR, 'contracts-pin.json')
const soulAvailable = existsSync(SOUL_PIN_PATH)

const EXPECTED_SOUL_COMMIT = 'ce84a87d3a27a919bbcb6363eb111cf3007d153b'
const EXPECTED_SOUL_PIN_SHA256 = '7f84f0db2e22ec972acc571a705582e6d23bebf2010f82638aa528ef60ff0262'
const HEX_64_RE = /^[0-9a-f]{64}$/u

const EXPECTED_18_CONTRACT_FILES = [
  'docs/contracts/sage-store-registration-access-v1.schema.json',
  'docs/contracts/sage-store-registration-access-v1.examples.json',
  'docs/contracts/sage-store-registration-access-v1.validation.json',
  'docs/contracts/sage-desktop-bearer-v1.schema.json',
  'docs/contracts/fixtures/desktop-bearer/contract.fixtures.json',
  'docs/contracts/sage-matter-event-replay-v1.schema.json',
  'docs/contracts/fixtures/matter-event-replay/contract.fixtures.json',
  'docs/contracts/sage-access-plan-v1.schema.json',
  'docs/contracts/fixtures/access-plan/contract.fixtures.json',
  'docs/contracts/sage-access-receipt-v1.schema.json',
  'docs/contracts/fixtures/access-receipt/contract.fixtures.json',
  'docs/contracts/sage-deterministic-calculators-v1.schema.json',
  'docs/contracts/fixtures/deterministic-calculators/contract.fixtures.json',
  'docs/contracts/sage-d04-05-seller-sanitization-v1.schema.json',
  'docs/contracts/sage-d04-05-seller-sanitization-v1.json',
  'docs/contracts/bindings/capability-binding.v1.json',
  'docs/contracts/bindings/seat-bindings.v1.json',
  'docs/contracts/desktop-identity-provisioning-v1.md',
] as const

const EXPECTED_FOUR_CALCULATOR_KINDS = [
  'gross_margin_breakeven_roas',
  'first_leg_dimensional_freight',
  'listing_compliance_threshold',
  'tiered_1688_procurement_quote',
] as const

type PinnedContractEntry = {
  readonly file: string
  readonly kind: string
  readonly contract_version: string
  readonly sha256: string
}
type ConsumerPinDoc = {
  readonly pin_format: string
  readonly consumer: string
  readonly soul_repo: string
  readonly soul_commit: string
  readonly soul_pin_sha256: string
  readonly pin_state: string
  readonly updated_at: string
  readonly contracts: readonly PinnedContractEntry[]
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function verifyPinEntriesAgainstDisk(
  entries: readonly PinnedContractEntry[],
  soulRoot: string,
): readonly string[] {
  const failures: string[] = []
  for (const row of entries) {
    const abs = resolve(soulRoot, row.file)
    if (!existsSync(abs)) {
      failures.push(`missing:${row.file}`)
      continue
    }
    const actual = sha256Hex(readFileSync(abs))
    if (actual !== row.sha256) {
      failures.push(`mismatch:${row.file}:${actual}`)
    }
  }
  return failures
}

describe('contracts-pin.json 18-contract lock & Wave 2 calculator/sanitization preflight gate', () => {
  const pin = JSON.parse(readFileSync(SAGE_PIN_PATH, 'utf8')) as ConsumerPinDoc

  it('pins Sage-Native-soul @ ce84a87 with all 18 locked contracts including deterministic calculators & D04-05 sanitization', () => {
    expect(pin.pin_format).toBe('sage-contracts-pin-v1')
    expect(pin.consumer).toBe('Sage')
    expect(pin.soul_repo).toBe('Sage-Native-soul')
    expect(pin.soul_commit).toBe(EXPECTED_SOUL_COMMIT)
    expect(pin.soul_pin_sha256).toBe(EXPECTED_SOUL_PIN_SHA256)
    expect(pin.pin_state).toBe('pinned')
    expect(pin.contracts).toHaveLength(18)

    const files = pin.contracts.map((c) => c.file)
    expect(new Set(files).size).toBe(18)
    expect(files).toEqual([...EXPECTED_18_CONTRACT_FILES])

    for (const entry of pin.contracts) {
      expect(HEX_64_RE.test(entry.sha256), `${entry.file} sha256`).toBe(true)
      expect(entry.contract_version.length).toBeGreaterThan(0)
    }

    const byFile = new Map(pin.contracts.map((c) => [c.file, c]))
    expect(byFile.get('docs/contracts/sage-deterministic-calculators-v1.schema.json')).toEqual({
      file: 'docs/contracts/sage-deterministic-calculators-v1.schema.json',
      kind: 'schema',
      contract_version: '1.0',
      sha256: '015fd25e5fc1b6c2ebba386a3fb1c645ad6b88b07900e5aefc75f774987c9b7b',
    })
    expect(byFile.get('docs/contracts/fixtures/deterministic-calculators/contract.fixtures.json')).toEqual({
      file: 'docs/contracts/fixtures/deterministic-calculators/contract.fixtures.json',
      kind: 'fixture',
      contract_version: '1.0',
      sha256: '76d04b3135ce27f63a759cf74ebc528c4b4f180cad7fdb453a9e9a1f6c9c3c55',
    })
    expect(byFile.get('docs/contracts/sage-d04-05-seller-sanitization-v1.schema.json')).toEqual({
      file: 'docs/contracts/sage-d04-05-seller-sanitization-v1.schema.json',
      kind: 'schema',
      contract_version: '1.0',
      sha256: '9f7acaadc3c63c93fc9be842180dc634d5ff6195ecd71f6067fe80727f779cdb',
    })
    expect(byFile.get('docs/contracts/sage-d04-05-seller-sanitization-v1.json')).toEqual({
      file: 'docs/contracts/sage-d04-05-seller-sanitization-v1.json',
      kind: 'ruleset',
      contract_version: '1.0',
      sha256: 'a1e4c678b8af9764df7f78f8f913a92a2b6b88e81add3de0b1a32b500bb54c01',
    })
  })

  describe.skipIf(!soulAvailable)('live SHA-256 verification against shared contract home', () => {
    it('matches upstream docs/contracts/contracts-pin.json SHA-256 and all 18 contract file digests (with tamper self-test)', () => {
      const soulPinBytes = readFileSync(SOUL_PIN_PATH)
      expect(sha256Hex(soulPinBytes)).toBe(EXPECTED_SOUL_PIN_SHA256)
      const soulPin = JSON.parse(soulPinBytes.toString('utf8')) as {
        readonly pin_format: string
        readonly contracts: readonly PinnedContractEntry[]
      }
      expect(soulPin.pin_format).toBe('sage-contracts-pin-v1')
      expect(pin.contracts).toEqual(soulPin.contracts)

      expect(verifyPinEntriesAgainstDisk(pin.contracts, SOUL_ROOT)).toEqual([])

      const walk = (dir: string, acc: string[] = []): string[] => {
        for (const ent of readdirSync(dir)) {
          if (ent === '.DS_Store') continue
          const full = join(dir, ent)
          if (statSync(full).isDirectory()) walk(full, acc)
          else acc.push(relative(SOUL_ROOT, full).replace(/\\/gu, '/'))
        }
        return acc
      }
      const diskFiles = walk(CONTRACTS_DIR).filter(
        (relPath) => relPath !== 'docs/contracts/README.md' && relPath !== 'docs/contracts/contracts-pin.json',
      )
      expect([...diskFiles].sort()).toEqual([...EXPECTED_18_CONTRACT_FILES].sort())

      // Negative tamper probe (P-02): mutating a pinned digest must fail verification.
      const tampered = pin.contracts.map((row, idx) =>
        idx === 11 ? { ...row, sha256: '0'.repeat(64) } : row,
      )
      expect(verifyPinEntriesAgainstDisk(tampered, SOUL_ROOT)).toHaveLength(1)
    })

    it('verifies Wave 2 preflight contract invariants for sage-deterministic-calculators-v1 and sage-d04-05-seller-sanitization-v1', () => {
      const calcSchema = JSON.parse(
        readFileSync(join(CONTRACTS_DIR, 'sage-deterministic-calculators-v1.schema.json'), 'utf8'),
      ) as {
        readonly $id: string
        readonly contract_version: string
        readonly calculator_kinds: readonly string[]
        readonly $defs: { readonly Verdict: { readonly enum: readonly string[] } }
      }
      const calcFixtures = JSON.parse(
        readFileSync(join(CONTRACTS_DIR, 'fixtures/deterministic-calculators/contract.fixtures.json'), 'utf8'),
      ) as {
        readonly contract: string
        readonly contract_version: string
        readonly valid_invocations: readonly {
          readonly id: string
          readonly record: {
            readonly calculator_kind: string
            readonly llm_freehand_arithmetic_allowed: boolean
            readonly verdict: string
            readonly missing_fields: readonly string[]
            readonly outputs: Record<string, unknown> | null
          }
        }[]
        readonly invalid_invocations: readonly { readonly id: string; readonly base: string; readonly mutations: readonly unknown[] }[]
      }

      expect(calcSchema.$id).toBe('urn:sage:contracts:deterministic-calculators:v1')
      expect(calcSchema.contract_version).toBe('1.0')
      expect(calcSchema.calculator_kinds).toEqual([...EXPECTED_FOUR_CALCULATOR_KINDS])
      expect(calcSchema.$defs.Verdict.enum).toEqual(['PASS', 'FAIL', 'INDETERMINATE_MISSING_INPUT'])
      expect(calcFixtures.contract).toBe('sage-deterministic-calculators-v1')
      expect(calcFixtures.contract_version).toBe(calcSchema.contract_version)

      const coveredKinds = new Set<string>()
      for (const item of calcFixtures.valid_invocations) {
        coveredKinds.add(item.record.calculator_kind)
        expect(item.record.llm_freehand_arithmetic_allowed, item.id).toBe(false)
        if (item.record.verdict === 'INDETERMINATE_MISSING_INPUT') {
          expect(item.record.outputs, item.id).toBeNull()
          expect(item.record.missing_fields.length, item.id).toBeGreaterThan(0)
        } else {
          expect(item.record.outputs, item.id).not.toBeNull()
        }
      }
      expect([...coveredKinds].sort()).toEqual([...EXPECTED_FOUR_CALCULATOR_KINDS].sort())
      expect(calcFixtures.invalid_invocations.length).toBeGreaterThanOrEqual(7)

      const sanitizationRuleset = JSON.parse(
        readFileSync(join(CONTRACTS_DIR, 'sage-d04-05-seller-sanitization-v1.json'), 'utf8'),
      ) as {
        readonly contract: string
        readonly contract_version: string
        readonly rules: readonly { readonly rule_id: string; readonly pattern: string; readonly flags: string }[]
        readonly clean_samples: readonly { readonly id: string; readonly sample_text: string }[]
        readonly blocked_samples: readonly {
          readonly id: string
          readonly sample_text?: string
          readonly sample_segments?: readonly string[]
          readonly expected_rule_ids: readonly string[]
        }[]
      }
      expect(sanitizationRuleset.contract).toBe('sage-d04-05-seller-sanitization-v1')
      expect(sanitizationRuleset.contract_version).toBe('1.0')
      expect(sanitizationRuleset.rules).toHaveLength(18)

      const scan = (text: string): readonly string[] =>
        sanitizationRuleset.rules
          .filter((rule) => new RegExp(rule.pattern, rule.flags || '').test(text))
          .map((rule) => rule.rule_id)

      for (const clean of sanitizationRuleset.clean_samples) {
        expect(scan(clean.sample_text), clean.id).toEqual([])
      }
      const triggeredRuleIds = new Set<string>()
      for (const blocked of sanitizationRuleset.blocked_samples) {
        const text = blocked.sample_text ?? (blocked.sample_segments ?? []).join('')
        const hits = scan(text)
        for (const expectedId of blocked.expected_rule_ids) {
          expect(hits, `${blocked.id}:${expectedId}`).toContain(expectedId)
          triggeredRuleIds.add(expectedId)
        }
      }
      expect(triggeredRuleIds.size).toBe(18)
    })
  })
})

if (!soulAvailable) {
  console.warn(`[contracts-pin-integrity] live disk check skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
