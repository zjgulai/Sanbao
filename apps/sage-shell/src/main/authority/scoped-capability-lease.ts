/**
 * 4-Tuple Scoped Capability Lease Store (`SAGE-W3-02`, `ADR-0668`).
 *
 * Binds `30m` capability leases deterministically to `(matterId, productSlug, toolName, canonicalWorkspace)`.
 * Unconditionally refuses and bypasses leases whenever `destructiveHint === true` or `turnTainted === true`.
 */
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

import { canonicalJson } from '../../base/canonical-json.js'
import { normalizeProductSlug } from '../../base/mcp-universal-contract.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { sha256Hex } from '../../profile/digest.js'

export const DEFAULT_CAPABILITY_LEASE_TTL_MS = 30 * 60 * 1000
const LEASE_FILE_SCHEMA = 'sage.approvals.capability-leases.v1'
const MAX_LEASES = 128

export interface CapabilityLeaseTuple {
  readonly matterId: string
  readonly productSlug: string
  readonly toolName: string
  readonly canonicalWorkspace: string
}

export interface CapabilityLeaseSecurityContext {
  readonly destructiveHint?: boolean
  readonly turnTainted?: boolean
}

export interface CapabilityLeaseRecord {
  readonly leaseKey: string
  readonly matterId: string
  readonly productSlug: string
  readonly toolName: string
  readonly canonicalWorkspace: string
  readonly issuedAtMs: number
  readonly expiresAtMs: number
  readonly sourceApprovalId?: string
}

export type CapabilityLeaseIssueOutcome =
  | { readonly ok: true; readonly lease: CapabilityLeaseRecord }
  | { readonly ok: false; readonly code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED' | 'ERR_LEASE_TUPLE_INVALID'; readonly reasonZh: string }

export type CapabilityLeaseCheckOutcome =
  | { readonly ok: true; readonly allowed: true; readonly code: 'LEASE_ACTIVE_PASS'; readonly lease: CapabilityLeaseRecord }
  | { readonly ok: true; readonly allowed: false; readonly code: 'LEASE_EXPIRED_OR_ABSENT' }
  | { readonly ok: false; readonly allowed: false; readonly code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED' | 'ERR_LEASE_TUPLE_INVALID'; readonly reasonZh: string }

export interface ScopedCapabilityLeaseStore {
  issueLease(
    tuple: CapabilityLeaseTuple,
    security?: CapabilityLeaseSecurityContext & { readonly ttlMs?: number; readonly sourceApprovalId?: string },
  ): CapabilityLeaseIssueOutcome
  checkLease(
    tuple: CapabilityLeaseTuple,
    security?: CapabilityLeaseSecurityContext,
  ): CapabilityLeaseCheckOutcome
  revokeLease(tuple: CapabilityLeaseTuple): boolean
  revokeMatterLeases(matterId: string): number
  listActiveLeases(): readonly CapabilityLeaseRecord[]
}

function normalizeWorkspacePath(raw: string): string | null {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.includes('\0') || !isAbsolute(trimmed)) return null
  try {
    return realpathSync.native(trimmed)
  } catch {
    return resolve(trimmed)
  }
}

function normalizeTuple(tuple: CapabilityLeaseTuple): CapabilityLeaseTuple | null {
  const matterId = tuple.matterId.trim()
  const productSlug = tuple.productSlug.trim()
  const toolName = tuple.toolName.trim()
  const canonicalWorkspace = normalizeWorkspacePath(tuple.canonicalWorkspace)
  if (matterId === '' || productSlug === '' || toolName === '' || canonicalWorkspace === null) return null
  return { matterId, productSlug, toolName, canonicalWorkspace }
}

export function computeCapabilityLeaseKey(tuple: CapabilityLeaseTuple): string | null {
  const norm = normalizeTuple(tuple)
  if (norm === null) return null
  return sha256Hex(canonicalJson({
    canonicalWorkspace: norm.canonicalWorkspace,
    matterId: norm.matterId,
    productSlug: norm.productSlug,
    toolName: norm.toolName,
  }))
}

export function capabilityLeaseStorePath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.approvalsCapabilityLeases)
}

/** Stable product slug dimension for a real approval tool name: MCP tools use their connector
 *  slug, everything else falls in the local product bucket. */
export function capabilityLeaseProductSlugForTool(toolName: string): string {
  if (!toolName.startsWith('mcp__')) return 'local'
  const server = toolName.split('__')[1] ?? ''
  return normalizeProductSlug(server === '' ? 'mcp' : server)
}

function parsePersistedLeases(filePath: string): CapabilityLeaseRecord[] {
  if (!existsSync(filePath)) return []
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile() || st.size > 128 * 1024) return []
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== LEASE_FILE_SCHEMA || !Array.isArray(parsed.leases)) return []
    const out: CapabilityLeaseRecord[] = []
    for (const row of parsed.leases) {
      if (!isRecord(row)) continue
      if (
        typeof row.leaseKey === 'string' && row.leaseKey.length === 64
        && typeof row.matterId === 'string' && row.matterId !== ''
        && typeof row.productSlug === 'string' && row.productSlug !== ''
        && typeof row.toolName === 'string' && row.toolName !== ''
        && typeof row.canonicalWorkspace === 'string' && row.canonicalWorkspace !== ''
        && typeof row.issuedAtMs === 'number' && Number.isFinite(row.issuedAtMs)
        && typeof row.expiresAtMs === 'number' && Number.isFinite(row.expiresAtMs)
      ) {
        out.push({
          leaseKey: row.leaseKey,
          matterId: row.matterId,
          productSlug: row.productSlug,
          toolName: row.toolName,
          canonicalWorkspace: row.canonicalWorkspace,
          issuedAtMs: row.issuedAtMs,
          expiresAtMs: row.expiresAtMs,
          ...(typeof row.sourceApprovalId === 'string' ? { sourceApprovalId: row.sourceApprovalId } : {}),
        })
      }
    }
    return out
  } catch {
    return []
  }
}

export function createScopedCapabilityLeaseStore(options?: {
  readonly filePath?: string
  readonly nowMs?: () => number
  readonly defaultTtlMs?: number
}): ScopedCapabilityLeaseStore {
  const now = options?.nowMs ?? (() => Date.now())
  const defaultTtl = Math.max(1000, options?.defaultTtlMs ?? DEFAULT_CAPABILITY_LEASE_TTL_MS)
  const leases = new Map<string, CapabilityLeaseRecord>()

  if (options?.filePath !== undefined) {
    for (const item of parsePersistedLeases(options.filePath)) {
      if (item.expiresAtMs > now()) leases.set(item.leaseKey, item)
    }
  }

  const persist = (): void => {
    if (options?.filePath === undefined) return
    const currentMs = now()
    for (const [k, v] of leases) {
      if (v.expiresAtMs <= currentMs) leases.delete(k)
    }
    writeAtomicJson0600Fsync(options.filePath, {
      schemaVersion: LEASE_FILE_SCHEMA,
      leases: [...leases.values()].slice(-MAX_LEASES),
    })
  }

  return {
    issueLease(tuple, security) {
      if (security?.destructiveHint === true || security?.turnTainted === true) {
        return {
          ok: false,
          code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED',
          reasonZh: '高风险写操作或含外部不可信内容的回合严禁签发免审期，必须逐次人工确认。',
        }
      }
      const norm = normalizeTuple(tuple)
      const leaseKey = norm === null ? null : computeCapabilityLeaseKey(norm)
      if (norm === null || leaseKey === null) {
        return { ok: false, code: 'ERR_LEASE_TUPLE_INVALID', reasonZh: '免审范围四元组参数不完整或工作区路径非法。' }
      }
      const issuedAtMs = now()
      const ttl = Math.max(1000, security?.ttlMs ?? defaultTtl)
      const record: CapabilityLeaseRecord = {
        leaseKey,
        matterId: norm.matterId,
        productSlug: norm.productSlug,
        toolName: norm.toolName,
        canonicalWorkspace: norm.canonicalWorkspace,
        issuedAtMs,
        expiresAtMs: issuedAtMs + ttl,
        ...(security?.sourceApprovalId === undefined ? {} : { sourceApprovalId: security.sourceApprovalId }),
      }
      leases.set(leaseKey, record)
      if (leases.size > MAX_LEASES) {
        const oldestKey = leases.keys().next().value
        if (oldestKey !== undefined) leases.delete(oldestKey)
      }
      persist()
      return { ok: true, lease: record }
    },

    checkLease(tuple, security) {
      if (security?.destructiveHint === true || security?.turnTainted === true) {
        return {
          ok: false,
          allowed: false,
          code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED',
          reasonZh: '高风险变更或外部污染回合已自动挂起免审直通，必须人工确认。',
        }
      }
      const leaseKey = computeCapabilityLeaseKey(tuple)
      if (leaseKey === null) {
        return { ok: false, allowed: false, code: 'ERR_LEASE_TUPLE_INVALID', reasonZh: '免审四元组参数不完整。' }
      }
      const found = leases.get(leaseKey)
      if (found === undefined) return { ok: true, allowed: false, code: 'LEASE_EXPIRED_OR_ABSENT' }
      if (now() >= found.expiresAtMs) {
        leases.delete(leaseKey)
        persist()
        return { ok: true, allowed: false, code: 'LEASE_EXPIRED_OR_ABSENT' }
      }
      return { ok: true, allowed: true, code: 'LEASE_ACTIVE_PASS', lease: found }
    },

    revokeLease(tuple) {
      const leaseKey = computeCapabilityLeaseKey(tuple)
      if (leaseKey === null || !leases.delete(leaseKey)) return false
      persist()
      return true
    },

    revokeMatterLeases(matterId) {
      const target = matterId.trim()
      let count = 0
      for (const [k, v] of leases) {
        if (v.matterId === target) { leases.delete(k); count += 1 }
      }
      if (count > 0) persist()
      return count
    },

    listActiveLeases() {
      const currentMs = now()
      return [...leases.values()].filter((v) => v.expiresAtMs > currentMs)
    },
  }
}
