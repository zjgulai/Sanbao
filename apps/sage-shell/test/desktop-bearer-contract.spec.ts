import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseCloudCommerceAction, parseCloudCommerceRequest } from '../src/appservice/cloud-commerce-contracts.js'

// D-68: consumer test reads the shared contract home (soul repo) so both ends pin one fixture set.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const FIXTURES = join(CONTRACTS_DIR, 'fixtures/desktop-bearer/contract.fixtures.json')
const SCHEMA = join(CONTRACTS_DIR, 'sage-desktop-bearer-v1.schema.json')
const available = existsSync(FIXTURES) && existsSync(SCHEMA)

type Case = {
  readonly id: string
  readonly op: 'read' | 'action'
  readonly grammar?: 'cloud-commerce' | 'desktop-bearer'
  readonly input: Record<string, unknown>
  readonly expect: { readonly accepted: boolean }
}
type Fixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly cases: readonly Case[]
  readonly matter_ref_cases: readonly { readonly value: string; readonly valid: boolean }[]
  readonly refusal_envelopes: readonly { readonly id: string; readonly expect: { readonly code: string; readonly envelope: string } }[]
}
type Endpoint = {
  readonly resource: string
  readonly kind: 'read' | 'action'
  readonly scope?: string | null
  readonly refusal_codes?: readonly string[]
}
type Schema = {
  readonly contract_version: string
  readonly matter_ref_pattern: string
  readonly endpoints: readonly Endpoint[]
  readonly refusal_codes: readonly { readonly code: string; readonly envelopes: readonly string[] }[]
}

const V11_ACTIONS: readonly string[] = ['store-dataset-upload', 'store-matter-bind', 'store-matter-accept']

describe.skipIf(!available)('desktop-bearer v1 shared fixtures (Sage consumer)', () => {
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema
  const cloudCommerceCases = fixtures.cases.filter((c) => c.grammar !== 'desktop-bearer')

  it('pins the same contract version as the shared contract', () => {
    expect(fixtures.contract).toBe('sage-desktop-bearer-v1')
    expect(fixtures.contract_version).toBe('1.1')
    expect(schema.contract_version).toBe(fixtures.contract_version)
  })

  it.each(cloudCommerceCases)('case $id is parsed as expected', (testCase) => {
    if (testCase.op === 'read') {
      const parsed = parseCloudCommerceRequest(new URLSearchParams(testCase.input as Record<string, string>))
      expect(parsed !== undefined).toBe(testCase.expect.accepted)
      if (parsed) expect(parsed.resource).toBe(testCase.input.resource)
      return
    }
    const parsed = parseCloudCommerceAction(JSON.stringify(testCase.input))
    expect(parsed !== undefined).toBe(testCase.expect.accepted)
    if (parsed) expect(parsed.action).toBe(testCase.input.action)
  })

  it('fixtures cover every endpoint declared by the contract', () => {
    const coveredRead = new Set(fixtures.cases.filter((c) => c.op === 'read' && c.expect.accepted).map((c) => c.input.resource))
    const coveredAction = new Set(fixtures.cases.filter((c) => c.op === 'action' && c.expect.accepted).map((c) => c.input.action))
    for (const endpoint of schema.endpoints) {
      const covered = endpoint.kind === 'read' ? coveredRead : coveredAction
      expect(covered.has(endpoint.resource), `no accepted fixture for ${endpoint.kind}:${endpoint.resource}`).toBe(true)
    }
  })

  it('v1.1 actions are declared as desktop.store actions with contract refusal codes', () => {
    for (const resource of V11_ACTIONS) {
      const endpoint = schema.endpoints.find((e) => e.resource === resource)
      expect(endpoint, `missing v1.1 endpoint ${resource}`).toBeDefined()
      expect(endpoint?.kind).toBe('action')
      expect(endpoint?.scope).toBe('desktop.store')
    }
    const bind = schema.endpoints.find((e) => e.resource === 'store-matter-bind')
    for (const code of ['INVALID_MATTER_REF', 'MATTER_ALREADY_BOUND', 'RUN_NOT_DELIVERED']) {
      expect(bind?.refusal_codes).toContain(code)
    }
    const accept = schema.endpoints.find((e) => e.resource === 'store-matter-accept')
    for (const code of ['MATTER_BINDING_NOT_FOUND', 'INDEPENDENT_RECIPIENT_REQUIRED']) {
      expect(accept?.refusal_codes).toContain(code)
    }
  })

  it('matter_ref fixtures match the contract short-code pattern', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    expect(fixtures.matter_ref_cases.length).toBeGreaterThan(0)
    for (const item of fixtures.matter_ref_cases) {
      expect(pattern.test(item.value), `matter_ref ${JSON.stringify(item.value)}`).toBe(item.valid)
    }
  })

  it('refusal envelope fixtures stay inside the contract closed set', () => {
    const codes = new Map(schema.refusal_codes.map((row) => [row.code, row]))
    for (const fixture of fixtures.refusal_envelopes) {
      const row = codes.get(fixture.expect.code)
      expect(row, `unknown refusal code ${fixture.expect.code}`).toBeDefined()
      expect(row?.envelopes).toContain(fixture.expect.envelope)
    }
  })
})

if (!available) {
  // Visible skip reason: the shared contract home is not present in a single-repo checkout.
  console.warn(`[desktop-bearer-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
