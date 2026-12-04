import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ACTION_AUTHORITY_TABLE } from '../src/main/authority/action-authority-table.js'
import {
  expectedOrganizationPolicyGrants,
  reconcileOrganizationPolicyGrants,
} from '../src/main/authority/organization-policy-reconcile.js'
import { loadOrganizationPolicy } from '../src/main/authority/organization-policy.js'
import { PROJECTION_READ_OPERATIONS } from '../src/appservice/projection-read-admission.js'

const ROLE = 'role:owner'

function policyDocument(grants: readonly unknown[], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 'sage.organization-policy.v1',
    organizationId: 'organization:sage',
    policy: { identity: 'policy:local', version: '2026-10-15-p0-internal-grant-full' },
    validFrom: '2026-10-11T00:00:00.000Z',
    expiresAt: '2027-10-11T00:00:00.000Z',
    membership: { mode: 'instance-operator', roleRefs: [ROLE] },
    grants,
    ...overrides,
  }
}

describe('organization policy grant reconcile (ADR-0540)', () => {
  let dir: string
  let policyPath: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sage-org-reconcile-'))
    policyPath = join(dir, 'organization-policy.json')
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  const writePolicy = (value: unknown) => writeFileSync(policyPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  const readPolicy = () => JSON.parse(readFileSync(policyPath, 'utf8')) as { grants: { operation: string }[] }

  it('reports absent and creates nothing when the policy file does not exist', () => {
    expect(reconcileOrganizationPolicyGrants({ policyPath })).toEqual({ state: 'absent' })
    expect(existsSync(policyPath)).toBe(false)
  })

  it('reports invalid and leaves malformed bytes untouched', () => {
    writeFileSync(policyPath, '{not json', 'utf8')
    const before = readFileSync(policyPath, 'utf8')
    expect(reconcileOrganizationPolicyGrants({ policyPath })).toEqual({ state: 'invalid' })
    expect(readFileSync(policyPath, 'utf8')).toBe(before)
  })

  it('reports current and rewrites nothing when grants already cover the catalog', () => {
    const grants = expectedOrganizationPolicyGrants([ROLE])
    writePolicy(policyDocument(grants))
    const before = readFileSync(policyPath, 'utf8')
    const result = reconcileOrganizationPolicyGrants({ policyPath })
    expect(result.state).toBe('current')
    expect(readFileSync(policyPath, 'utf8')).toBe(before)
  })

  it('appends only the missing grants and preserves every non-grant field', () => {
    const full = expectedOrganizationPolicyGrants([ROLE])
    const stale = full.filter((grant) => grant.operation !== 'draft.create' && grant.operation !== 'plan.execute-step')
    writePolicy(policyDocument(stale))
    const result = reconcileOrganizationPolicyGrants({ policyPath })
    expect(result.state).toBe('reconciled')
    if (result.state !== 'reconciled') return
    expect(result.added).toEqual(['draft.create', 'plan.execute-step'])

    const doc = readPolicy()
    expect(doc.grants).toHaveLength(full.length)
    const load = loadOrganizationPolicy({ policyPath, readFileBytes: (p) => readFileSync(p) })
    expect(load.kind).toBe('loaded')
    if (load.kind !== 'loaded') return
    expect(load.policy.organizationId).toBe('organization:sage')
    expect(load.policy.policy.identity).toBe('policy:local')
    expect(load.policy.policy.version).toBe('2026-10-15-p0-internal-grant-full')
    expect(load.policy.validFrom).toBe('2026-10-11T00:00:00.000Z')
    expect(load.policy.expiresAt).toBe('2027-10-11T00:00:00.000Z')
    expect(load.policy.roleRefs).toEqual([ROLE])
  })

  it('is idempotent: a second reconcile reports current', () => {
    writePolicy(policyDocument(expectedOrganizationPolicyGrants([ROLE]).slice(0, 40)))
    expect(reconcileOrganizationPolicyGrants({ policyPath }).state).toBe('reconciled')
    const second = reconcileOrganizationPolicyGrants({ policyPath })
    expect(second.state).toBe('current')
  })

  it('reports diverged dimensions without rewriting the operator grant', () => {
    const grants = expectedOrganizationPolicyGrants([ROLE]).map((grant) =>
      grant.operation === 'session.stop' ? { ...grant, effectClass: 'local-write' as const } : grant)
    writePolicy(policyDocument(grants))
    const result = reconcileOrganizationPolicyGrants({ policyPath })
    expect(result.state).toBe('current')
    if (result.state !== 'current') return
    expect(result.diverged).toEqual([`${ROLE} session.stop`])
    const doc = readPolicy()
    const stop = doc.grants.find((grant) => grant.operation === 'session.stop') as { effectClass?: string } | undefined
    // The file was not rewritten at all (no missing grants), so the diverged grant is untouched.
    expect(stop?.effectClass).toBe('local-write')
  })

  it('refuses to write through a symlinked policy path', async () => {
    const target = join(dir, 'real-policy.json')
    await writeFile(target, JSON.stringify(policyDocument([])), 'utf8')
    await symlink(target, policyPath)
    const result = reconcileOrganizationPolicyGrants({ policyPath })
    expect(result).toEqual({ state: 'refused', reason: 'not-plain-file' })
    // The link target keeps its original (empty-grant) content.
    expect(JSON.parse(readFileSync(target, 'utf8')).grants).toHaveLength(0)
  })

  it('generates grants for every declared membership role', () => {
    const grants = expectedOrganizationPolicyGrants(['role:owner', 'role:auditor'])
    const perRole = grants.filter((grant) => grant.roleRef === 'role:auditor')
    expect(perRole).toHaveLength(Object.keys(ACTION_AUTHORITY_TABLE).length + PROJECTION_READ_OPERATIONS.length + 3)
    expect(grants).toHaveLength(perRole.length * 2)
  })
})
