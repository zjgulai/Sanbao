import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// D-85: matter event export/replay contract consumer test (Sage side).
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const SCHEMA = join(CONTRACTS_DIR, 'sage-matter-event-replay-v1.schema.json')
const FIXTURES = join(CONTRACTS_DIR, 'fixtures/matter-event-replay/contract.fixtures.json')
const available = existsSync(SCHEMA) && existsSync(FIXTURES)

// Mirrors Sage apps/sage-shell/src/domain/business-matter.ts BusinessMatterEvent union.
const EVENT_TYPES = [
  'matter-created',
  'revision-entered',
  'clarification-requested',
  'decision-recorded',
  'session-op-recorded',
  'decision-revoked',
  'attempt-started',
  'attempt-failed',
  'attempt-succeeded',
  'attempt-dispatch-unknown',
  'revision-reconfirmed',
  'artifact-recorded',
  'receipt-recorded',
  'matter-outcome-reviewed',
  'matter-stopped',
]
const REQUIRED_DEFS = [
  'MatterExport',
  'MatterEventEnvelope',
  'ObservationTimer',
  'OutcomeReviewRecord',
  'ReplayValidation',
  'IdempotencyKey',
  'MatterRef',
]

type ExportRecord = {
  readonly schema_version: string
  readonly matter_ref: string
  readonly stream: readonly { readonly stream_version: number; readonly event_id: string; readonly event_type: string; readonly payload: unknown }[]
}
type Fixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly matter_ref_cases: readonly { readonly value: string; readonly valid: boolean }[]
  readonly valid_exports: readonly { readonly id: string; readonly record: ExportRecord }[]
  readonly invalid_exports: readonly { readonly id: string; readonly base: string; readonly mutations: readonly unknown[]; readonly expect: string }[]
}
type Schema = {
  readonly contract_version: string
  readonly matter_ref_pattern: string
  readonly event_types: readonly string[]
  readonly replay_error_codes: readonly string[]
  readonly $defs: Record<string, unknown>
}

describe.skipIf(!available)('matter-event-replay v1 shared fixtures (Sage consumer)', () => {
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures

  it('pins the same contract version as the shared contract', () => {
    expect(fixtures.contract).toBe('sage-matter-event-replay-v1')
    expect(fixtures.contract_version).toBe('1.0')
    expect(schema.contract_version).toBe(fixtures.contract_version)
  })

  it('declares the required record kinds and the full event-type set', () => {
    for (const name of REQUIRED_DEFS) expect(schema.$defs[name], `missing $defs.${name}`).toBeDefined()
    expect([...schema.event_types].sort()).toEqual([...EVENT_TYPES].sort())
    expect(schema.replay_error_codes).toContain('semantic-replay-failed')
    expect(schema.replay_error_codes).toContain('stream-version-gap')
  })

  it('valid exports are structurally replayable (contiguous versions, unique ids, known types, short matter_ref)', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    for (const item of fixtures.valid_exports) {
      const record = item.record
      expect(record.schema_version).toBe('1.0')
      expect(pattern.test(record.matter_ref), `${item.id}: matter_ref ${record.matter_ref}`).toBe(true)
      expect(record.stream.length).toBeGreaterThan(0)
      const ids = new Set<string>()
      record.stream.forEach((event, index) => {
        expect(event.stream_version, `${item.id}: stream_version`).toBe(index + 1)
        expect(ids.has(event.event_id), `${item.id}: duplicate event_id ${event.event_id}`).toBe(false)
        ids.add(event.event_id)
        expect(schema.event_types, `${item.id}: event_type ${event.event_type}`).toContain(event.event_type)
        expect(typeof event.payload === 'object' && event.payload !== null && !Array.isArray(event.payload)).toBe(true)
      })
    }
  })

  it('matter_ref cases match the contract pattern', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    for (const item of fixtures.matter_ref_cases) {
      expect(pattern.test(item.value), `matter_ref ${JSON.stringify(item.value)}`).toBe(item.valid)
    }
  })

  it('invalid export fixtures mutate a known base and expect failure', () => {
    const bases = new Set(fixtures.valid_exports.map((item) => item.id))
    for (const item of fixtures.invalid_exports) {
      expect(bases.has(item.base), `${item.id}: unknown base ${item.base}`).toBe(true)
      expect(item.mutations.length, `${item.id}: mutations must be non-empty`).toBeGreaterThan(0)
      expect(item.expect).toBe('fail')
    }
  })
})

if (!available) {
  console.warn(`[matter-event-replay-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
