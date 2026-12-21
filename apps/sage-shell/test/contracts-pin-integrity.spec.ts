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
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !soulAvailable) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing contracts-pin.json at ${SOUL_PIN_PATH}`)
}

const EXPECTED_SOUL_COMMIT = '4c22a6a02e5e039a377bec34492d45c6e9a6ff1a'
const EXPECTED_SOUL_PIN_SHA256 = '69eb1c7c0f392fc32049cb66b77e22acdb7f73b22e59dabe798cfe438efb4d14'
const EXPECTED_CONTRACT_EPOCH = '1.3'
const HEX_64_RE = /^[0-9a-f]{64}$/u

const EXPECTED_36_CONTRACT_FILES = [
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
  'docs/contracts/bindings/capability-binding.v2.json',
  'docs/contracts/bindings/capability-trace-manifest.v1.json',
  'docs/contracts/bindings/seat-bindings.v1.json',
  'docs/contracts/desktop-identity-provisioning-v1.md',
  'docs/contracts/registries/sage-commercial-catalog-purchase-2026-12.v1.schema.json',
  'docs/contracts/registries/sage-commercial-catalog-purchase-2026-12.v1.json',
  'docs/contracts/registries/sage-compatibility-matrix-v1.schema.json',
  'docs/contracts/registries/sage-compatibility-matrix-v1.json',
  'docs/contracts/registries/sage-error-codes-v1.json',
  'docs/contracts/schemas/sage-identity-provisioning-v1.schema.json',
  'docs/contracts/fixtures/identity-provisioning/contract.fixtures.json',
  'docs/contracts/schemas/sage-bindings-v1.schema.json',
  'docs/contracts/schemas/capability-trace-manifest-v1.schema.json',
  'docs/contracts/schemas/sage-operating-scope-v1.schema.json',
  'docs/contracts/schemas/sage-acceptance-ledger-v1.schema.json',
  'docs/contracts/schemas/sage-governance-signoff-v1.schema.json',
  'docs/contracts/catalogs/experts-53.v1.json',
  'docs/contracts/catalogs/duty-slots.v1.json',
  'docs/contracts/catalogs/seller-taxonomy-117.v1.json',
  'docs/contracts/catalogs/work-packages-138.v1.json',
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
  readonly contract_epoch?: string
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

describe('contracts-pin.json 36-contract Epoch v1.3 lock & calculator/sanitization/registry gate', () => {
  const pin = JSON.parse(readFileSync(SAGE_PIN_PATH, 'utf8')) as ConsumerPinDoc

  it('pins Sage-Native-soul Epoch v1.3 with all 36 locked contracts including registries, catalogs, calculators & 24-rule sanitization', () => {
    expect(pin.pin_format).toBe('sage-contracts-pin-v1.1')
    expect(pin.contract_epoch).toBe(EXPECTED_CONTRACT_EPOCH)
    expect(pin.consumer).toBe('Sage')
    expect(pin.soul_repo).toBe('Sage-Native-soul')
    expect(pin.soul_commit).toBe(EXPECTED_SOUL_COMMIT)
    expect(pin.soul_pin_sha256).toBe(EXPECTED_SOUL_PIN_SHA256)
    expect(pin.pin_state).toBe('pinned')
    expect(pin.contracts).toHaveLength(36)

    const files = pin.contracts.map((c) => c.file)
    expect(new Set(files).size).toBe(36)
    expect(files).toEqual([...EXPECTED_36_CONTRACT_FILES])

    for (const entry of pin.contracts) {
      expect(HEX_64_RE.test(entry.sha256), `${entry.file} sha256`).toBe(true)
      expect(entry.contract_version.length).toBeGreaterThan(0)
    }

    const byFile = new Map(pin.contracts.map((c) => [c.file, c]))
    expect(byFile.get('docs/contracts/sage-deterministic-calculators-v1.schema.json')?.contract_version).toBe('1.2')
    expect(byFile.get('docs/contracts/fixtures/deterministic-calculators/contract.fixtures.json')?.contract_version).toBe('1.2')
    expect(byFile.get('docs/contracts/sage-d04-05-seller-sanitization-v1.schema.json')?.contract_version).toBe('1.2')
    expect(byFile.get('docs/contracts/sage-d04-05-seller-sanitization-v1.json')?.contract_version).toBe('1.2')
    expect(byFile.get('docs/contracts/registries/sage-compatibility-matrix-v1.schema.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/registries/sage-compatibility-matrix-v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/registries/sage-error-codes-v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/bindings/capability-binding.v2.json')?.contract_version).toBe('2.0')
    expect(byFile.get('docs/contracts/bindings/capability-trace-manifest.v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/schemas/capability-trace-manifest-v1.schema.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/schemas/sage-operating-scope-v1.schema.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/schemas/sage-acceptance-ledger-v1.schema.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/schemas/sage-governance-signoff-v1.schema.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/catalogs/experts-53.v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/catalogs/duty-slots.v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/catalogs/seller-taxonomy-117.v1.json')?.contract_version).toBe('1.3')
    expect(byFile.get('docs/contracts/catalogs/work-packages-138.v1.json')?.contract_version).toBe('1.3')
  })

  describe.skipIf(!soulAvailable)('live SHA-256 verification against shared contract home', () => {
    it('matches upstream docs/contracts/contracts-pin.json SHA-256 and all 36 contract file digests (with tamper self-test)', () => {
      const soulPinBytes = readFileSync(SOUL_PIN_PATH)
      expect(sha256Hex(soulPinBytes)).toBe(EXPECTED_SOUL_PIN_SHA256)
      const soulPin = JSON.parse(soulPinBytes.toString('utf8')) as {
        readonly pin_format: string
        readonly contract_epoch: string
        readonly contracts: readonly PinnedContractEntry[]
      }
      expect(soulPin.pin_format).toBe('sage-contracts-pin-v1.1')
      expect(soulPin.contract_epoch).toBe(EXPECTED_CONTRACT_EPOCH)
      const normalizedSoulContracts = soulPin.contracts.map((r) => ({
        file: r.file,
        kind: r.kind,
        contract_version: r.contract_version,
        sha256: r.sha256,
      }))
      expect(pin.contracts).toEqual(normalizedSoulContracts)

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
      expect([...diskFiles].sort()).toEqual([...EXPECTED_36_CONTRACT_FILES].sort())

      // Negative tamper probe (P-02): mutating a pinned digest must fail verification.
      const tampered = pin.contracts.map((row, idx) =>
        idx === 11 ? { ...row, sha256: '0'.repeat(64) } : row,
      )
      expect(verifyPinEntriesAgainstDisk(tampered, SOUL_ROOT)).toHaveLength(1)
    })

    it('verifies Epoch v1.3 invariants for calculators, 24-rule sanitization, compatibility matrix & 130 error codes', () => {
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
      expect(calcSchema.contract_version).toBe('1.2')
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
      expect(calcFixtures.valid_invocations.length).toBeGreaterThanOrEqual(7)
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
      expect(sanitizationRuleset.contract_version).toBe('1.2')
      expect(sanitizationRuleset.rules).toHaveLength(24)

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
      expect(triggeredRuleIds.size).toBe(24)

      const compatMatrix = JSON.parse(
        readFileSync(join(CONTRACTS_DIR, 'registries/sage-compatibility-matrix-v1.json'), 'utf8'),
      ) as { readonly contract_epoch: string; readonly engine_interface_registry: readonly unknown[] }
      expect(compatMatrix.contract_epoch).toBe(EXPECTED_CONTRACT_EPOCH)
      expect(compatMatrix.engine_interface_registry.length).toBeGreaterThanOrEqual(14)

      const errRegistry = JSON.parse(
        readFileSync(join(CONTRACTS_DIR, 'registries/sage-error-codes-v1.json'), 'utf8'),
      ) as { readonly codes: readonly unknown[] }
      expect(errRegistry.codes.length).toBeGreaterThanOrEqual(130)
    })
  })
})

if (!soulAvailable) {
  console.warn(`[contracts-pin-integrity] live disk check skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
