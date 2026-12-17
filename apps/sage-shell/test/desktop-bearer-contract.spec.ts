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
  readonly input: Record<string, unknown>
  readonly expect: { readonly accepted: boolean }
}
type Fixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly cases: readonly Case[]
}
type Endpoint = { readonly resource: string; readonly kind: 'read' | 'action' }
type Schema = { readonly contract_version: string; readonly endpoints: readonly Endpoint[] }

describe.skipIf(!available)('desktop-bearer v1 shared fixtures (Sage consumer)', () => {
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema

  it('pins the same contract version as the shared contract', () => {
    expect(fixtures.contract).toBe('sage-desktop-bearer-v1')
    expect(fixtures.contract_version).toBe('1.0')
    expect(schema.contract_version).toBe(fixtures.contract_version)
  })

  it.each(fixtures.cases)('case $id is parsed as expected', (testCase) => {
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
})

if (!available) {
  // Visible skip reason: the shared contract home is not present in a single-repo checkout.
  console.warn(`[desktop-bearer-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
