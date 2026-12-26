/** ADR-0540: boot-time add-only grant reconcile for the production `organization-policy.json`.
 *
 * The policy file is provisioned once per data root (P0-5-T3 / ADR-0352), but the grant catalog
 * it must cover keeps growing: every new `ACTION_AUTHORITY_TABLE` or `PROJECTION_READ_OPERATIONS`
 * entry silently denies on every previously provisioned install until an operator re-provisions
 * the file (the A30 incident — `draft.create` and 47 sibling operations answered bare `denied`).
 *
 * Contract:
 * - Add-only. Existing grants are never removed, reordered or re-dimensioned; a grant whose
 *   (roleRef, operation, actionScope) triple is present but whose effectClass/requiresDecision
 *   diverges from the canonical entry is reported as `diverged`, not rewritten — dimension edits
 *   are operator-authored policy and stay operator-owned.
 * - Never creates the file. An absent policy stays absent (`policy-provider-unavailable` keeps
 *   its meaning); an unparsable or out-of-shape file is left untouched (`policy-snapshot-invalid`
 *   keeps its meaning). Reconcile heals drift, it does not provision.
 * - Runs once per boot in `main()`, before any protected effect can resolve. Trial mode owns a
 *   different file (`trial-organization-policy.json`, rewritten every launch from the
 *   gate-synced template) and never reaches this path.
 * - The expected grant set is generated from code constants only — `ACTION_AUTHORITY_TABLE`,
 *   `PROJECTION_READ_OPERATIONS`, `SELECTION_READ`/`PROJECTION_ACTION_SCOPE` and the two
 *   ADR-0352 D2 inert grants — for each role the file's membership declares. The file remains
 *   truth: this module only appends the grants the current binary already registers.
 */
import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

import { PROJECTION_READ_OPERATIONS } from '../../appservice/projection-read-admission.js'
import type { OrganizationPolicyGrant } from '../../security/identity-policy.js'
import { ACTION_AUTHORITY_TABLE } from './action-authority-table.js'
import { ORGANIZATION_POLICY_SCHEMA, loadOrganizationPolicy } from './organization-policy.js'
import { PROJECTION_ACTION_SCOPE, SELECTION_READ } from './projection-read-policy.js'

const { O_RDONLY, O_NOFOLLOW } = constants

/** ADR-0352 D2: the two grants that sit outside `ACTION_AUTHORITY_TABLE`. They are inert —
 *  `session-core-identity` answers `unavailable` for unregistered operations before the policy
 *  is read — but the canonical provisioning sample carries them, so reconcile preserves the
 *  superset. `sage-policy-grant-reconcile` asserts this list against the sample's out-of-table
 *  set; the operation names are the contract, the dimensions are never evaluated. */
const ORGANIZATION_POLICY_INERT_GRANT_SHAPES: readonly Omit<OrganizationPolicyGrant, 'roleRef'>[] = Object.freeze([
  Object.freeze({
    operation: 'session.clarification.withdraw',
    actionScope: 'session.clarification',
    effectClass: 'external-write',
    requiresDecision: false,
  }),
  Object.freeze({
    operation: 'generic-action',
    actionScope: 'generic-action',
    effectClass: 'external-write',
    requiresDecision: false,
  }),
])

/** The grant catalog the current binary requires of an `instance-operator` policy: every
 *  membership role gets one grant per registered operation, per read operation, the
 *  selection-time read and the inert pair. Field values come only from the owning constants —
 *  never re-declared here. */
export function expectedOrganizationPolicyGrants(
  roleRefs: readonly string[],
): readonly OrganizationPolicyGrant[] {
  const grants: OrganizationPolicyGrant[] = []
  for (const roleRef of roleRefs) {
    for (const entry of Object.values(ACTION_AUTHORITY_TABLE)) {
      grants.push({
        roleRef,
        operation: entry.operation,
        actionScope: entry.actionScope,
        effectClass: entry.effectClass,
        requiresDecision: entry.requiresDecision,
      })
    }
    for (const operation of PROJECTION_READ_OPERATIONS) {
      grants.push({
        roleRef,
        operation,
        actionScope: PROJECTION_ACTION_SCOPE,
        effectClass: 'local-read',
        requiresDecision: false,
      })
    }
    grants.push({
      roleRef,
      operation: SELECTION_READ.operation,
      actionScope: SELECTION_READ.actionScope,
      effectClass: 'local-read',
      requiresDecision: false,
    })
    for (const shape of ORGANIZATION_POLICY_INERT_GRANT_SHAPES) {
      grants.push({ roleRef, ...shape })
    }
  }
  return grants
}

function grantKey(grant: Pick<OrganizationPolicyGrant, 'roleRef' | 'operation' | 'actionScope'>): string {
  return JSON.stringify([grant.roleRef, grant.operation, grant.actionScope])
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Same ordering `loadOrganizationPolicy` canonicalizes to, so a reconciled file is already
 *  in canonical form and its digest is stable across rewrites. */
function sortGrants(grants: readonly OrganizationPolicyGrant[]): OrganizationPolicyGrant[] {
  return [...grants].sort((a, b) =>
    compare(a.roleRef, b.roleRef) || compare(a.operation, b.operation) || compare(a.actionScope, b.actionScope))
}

export type OrganizationPolicyReconcileResult =
  | { readonly state: 'absent' }
  | { readonly state: 'invalid' }
  | { readonly state: 'refused'; readonly reason: 'not-plain-file' | 'unreadable' | 'write-failed' }
  | {
      readonly state: 'current' | 'reconciled'
      readonly grants: number
      /** Expected grants whose triple exists but whose effectClass/requiresDecision diverge.
       *  Reported, never rewritten (operator-authored dimensions stay operator-owned). */
      readonly diverged: readonly string[]
      /** `reconciled` only: the operation names appended, in canonical sorted order. */
      readonly added?: readonly string[]
    }

function plainPolicyFileKind(path: string): 'absent' | 'plain' | 'not-plain' | 'unreadable' {
  let entry
  try {
    entry = lstatSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'absent'
    // EACCES/ENOTDIR/ELOOP and friends: the resolve path will name its own code
    // (policy-provider-unavailable); reconcile stays fail-soft and writes nothing.
    return 'unreadable'
  }
  // A symlink is `not-plain` even when it resolves to a file: reconcile must never write
  // through a link the operator (or an attacker with root write) planted inside the data root.
  return entry.isFile() && !entry.isSymbolicLink() ? 'plain' : 'not-plain'
}

/** O_NOFOLLOW read: the bytes reconciled are the bytes `plainPolicyFileKind` classified, even
 *  if the entry was swapped between the lstat and this open. */
function readPolicyBytes(path: string): Buffer {
  const handle = openSync(path, O_RDONLY | O_NOFOLLOW)
  try {
    return readFileSync(handle)
  } finally {
    closeSync(handle)
  }
}

/** Canonical atomic write (ADR-0577): a kill mid-write leaves the previous policy intact and
 *  the next boot re-plans from it. The sole caller folds any throw to `write-failed`, so the
 *  raw fs error object was never observable; the primitive's folded code replaces it. */
function writePolicyAtomic(path: string, body: string): void {
  const written = writeAtomicBytes0600(path, body)
  if (!written.ok) throw new Error(`organization policy write failed: ${written.code}`)
}

function buildCloudDefaultOrganizationPolicy(now: Date): Record<string, unknown> {
  const roleRefs = ['role:owner'] as const
  const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString()
  return {
    schemaVersion: ORGANIZATION_POLICY_SCHEMA,
    organizationId: 'org:sage-cloud-personal',
    policy: { identity: 'urn:sage:cloud-default:personal-operator', version: 'cloud-default-v1' },
    validFrom: now.toISOString(),
    expiresAt,
    membership: { mode: 'instance-operator', roleRefs },
    grants: sortGrants(expectedOrganizationPolicyGrants(roleRefs)),
  }
}

export type CloudDefaultOrganizationPolicyResult =
  | { readonly state: 'already-present' }
  | { readonly state: 'provisioned'; readonly grants: number }
  | { readonly state: 'refused'; readonly reason: 'not-plain-file' | 'unreadable' | 'write-failed' }

export function ensureCloudDefaultOrganizationPolicy(
  target: string | { readonly sageRoot?: string; readonly policyPath?: string; readonly now?: Date },
  now = new Date(),
): CloudDefaultOrganizationPolicyResult {
  const effectiveNow = typeof target === 'string' ? now : (target.now ?? now)
  const policyPath = typeof target === 'string'
    ? (target.endsWith('.json') ? target : join(target, DATA_FILES.organizationPolicy))
    : (target.policyPath ?? (target.sageRoot !== undefined && target.sageRoot !== '' ? join(target.sageRoot, DATA_FILES.organizationPolicy) : ''))
  if (policyPath.trim() === '') return { state: 'refused', reason: 'unreadable' }
  const kind = plainPolicyFileKind(policyPath)
  if (kind === 'plain') return { state: 'already-present' }
  if (kind === 'unreadable') return { state: 'refused', reason: 'unreadable' }
  if (kind === 'not-plain') return { state: 'refused', reason: 'not-plain-file' }
  const document = buildCloudDefaultOrganizationPolicy(effectiveNow)
  try {
    writePolicyAtomic(policyPath, `${JSON.stringify(document, null, 2)}\n`)
  } catch {
    return { state: 'refused', reason: 'write-failed' }
  }
  return { state: 'provisioned', grants: (document.grants as unknown[]).length }
}

function buildLocalByokOrganizationPolicy(now: Date): Record<string, unknown> {
  const roleRefs = ['role:owner'] as const
  const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString()
  return {
    schemaVersion: ORGANIZATION_POLICY_SCHEMA,
    organizationId: 'org:sage-local-byok',
    policy: { identity: 'urn:sage:local-byok:local-operator', version: 'local-byok-v1' },
    validFrom: now.toISOString(),
    expiresAt,
    membership: { mode: 'instance-operator', roleRefs },
    grants: sortGrants(expectedOrganizationPolicyGrants(roleRefs)),
  }
}

export function ensureLocalByokOrganizationPolicy(input: {
  readonly policyPath: string
  readonly now: Date
}): OrganizationPolicyReconcileResult | { readonly state: 'provisioned'; readonly grants: number } {
  const kind = plainPolicyFileKind(input.policyPath)
  if (kind === 'unreadable') return { state: 'refused', reason: 'unreadable' }
  if (kind === 'not-plain') return { state: 'refused', reason: 'not-plain-file' }
  if (kind === 'absent') {
    const document = buildLocalByokOrganizationPolicy(input.now)
    try {
      writePolicyAtomic(input.policyPath, `${JSON.stringify(document, null, 2)}\n`)
    } catch {
      return { state: 'refused', reason: 'write-failed' }
    }
    return { state: 'provisioned', grants: (document.grants as unknown[]).length }
  }
  return reconcileOrganizationPolicyGrants({ policyPath: input.policyPath })
}

export function reconcileOrganizationPolicyGrants(input: {
  readonly policyPath: string
}): OrganizationPolicyReconcileResult {
  const { policyPath } = input
  const kind = plainPolicyFileKind(policyPath)
  if (kind === 'absent') return { state: 'absent' }
  if (kind === 'unreadable') return { state: 'refused', reason: 'unreadable' }
  if (kind === 'not-plain') return { state: 'refused', reason: 'not-plain-file' }

  const load = loadOrganizationPolicy({
    policyPath,
    readFileBytes: () => readPolicyBytes(policyPath),
  })
  // A file that vanished between lstat and open reads as `unavailable` — same answer as absent:
  // nothing to heal, and the provider keeps its own named code for the resolve path.
  if (load.kind === 'unavailable') return { state: 'absent' }
  if (load.kind === 'invalid') return { state: 'invalid' }

  const { policy } = load
  const existingByKey = new Map(policy.grants.map((grant) => [grantKey(grant), grant]))
  const expected = expectedOrganizationPolicyGrants(policy.roleRefs)

  const missing: OrganizationPolicyGrant[] = []
  const divergedSet = new Set<string>()
  for (const grant of expected) {
    const key = grantKey(grant)
    const existing = existingByKey.get(key)
    if (existing === undefined) {
      missing.push(grant)
      continue
    }
    if (existing.effectClass !== grant.effectClass || existing.requiresDecision !== grant.requiresDecision) {
      divergedSet.add(`${grant.roleRef} ${grant.operation}`)
    }
  }
  const diverged = [...divergedSet].sort()

  if (missing.length === 0) {
    return { state: 'current', grants: policy.grants.length, diverged }
  }

  // Rebuild in the file's own schema from the loaded (already strictly validated) facts: every
  // non-grant field is carried verbatim, grants are the canonical sorted union. `policy.digest`
  // is a load-time computation and is never written back — the file's policy object is
  // {identity, version} only.
  const document = {
    schemaVersion: ORGANIZATION_POLICY_SCHEMA,
    organizationId: policy.organizationId,
    policy: { identity: policy.policy.identity, version: policy.policy.version },
    validFrom: policy.validFrom,
    expiresAt: policy.expiresAt,
    membership: { mode: 'instance-operator' as const, roleRefs: policy.roleRefs },
    grants: sortGrants([...policy.grants, ...missing]),
  }
  try {
    writePolicyAtomic(policyPath, `${JSON.stringify(document, null, 2)}\n`)
  } catch {
    return { state: 'refused', reason: 'write-failed' }
  }
  return {
    state: 'reconciled',
    grants: document.grants.length,
    diverged,
    added: missing.map((grant) => grant.operation).sort(),
  }
}
