/** B03: the device-local approval-grant ledger with post-write sealed readback verification.
 *
 * One sealed document at `<root>/approvals/grants.v1` (schema `sage.approval-grants.v1`,
 * mode 0600, shared device key), written with one atomic rename — the same durability
 * contract as the notification ledger. A grant is the user's recorded decision that a
 * class of future approval waits may be answered `allowed-once` without asking again.
 *
 * No grant auto-answers MCP write or unknown tools, regardless of scope.
 * A grant only auto-answers other waits when the wait's own facts prove coverage — the
 * matter ref, the matter's trusted default workspace root, or the connector id parsed
 * from the tool name. `file` scope is never registered because the relay wait carries
 * no file reference to match against; registering it would grant nothing it claims.
 *
 * `allowedOnce` grants are single-use: the first covering wait consumes them. `expiresAt`
 * is an ISO instant or null. Revoked and expired grants never cover.
 */
import { existsSync, lstatSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type { ApprovalGrantScope, ApprovalGrantToolClassScope, ApprovalGrantView } from '../../appservice/contracts.js'
export type { ApprovalGrantToolClassScope }

import { createDeviceSealer, readSealedDocument } from '../matter/draft-store.js'
import { classifyMcpToolClass } from '../../base/mcp-tool-classifier.js'
import { summarizeApprovalRisk } from '../../base/expert-tool-policy-core.js'
import { toolEffect } from '../../domain/tool-authorization.js'
import { capabilityLeaseProductSlugForTool, type ScopedCapabilityLeaseStore } from './scoped-capability-lease.js'
import { isRecord, parseArrayStrict } from '../../base/record.js'

const FILE_VERSION = 'sage.approval-grants.v1'
const MAX_GRANTS = 64
const MAX_FILE_BYTES = 64 * 1024
const MAX_REF_CHARS = 512
const MAX_ID_CHARS = 128

export type ApprovalGrantScopeKind = 'matter' | 'workspace' | 'connector'
const TOOL_CLASSES: readonly ApprovalGrantToolClassScope[] = ['readonly', 'feedback', 'write', 'all']

export interface ApprovalGrant {
  readonly grantId: string
  readonly scope: ApprovalGrantScopeKind
  /** matter → matterRef; workspace → trusted default workspace root; connector → connector id. */
  readonly ref: string
  readonly allowedOnce: boolean
  readonly expiresAt: string | null
  readonly createdAt: string
  /** The approval request whose answer created this grant — the audit link. */
  readonly sourceRequestId: string
  readonly consumedAt: string | null
  readonly revokedAt: string | null
  readonly toolClass?: ApprovalGrantToolClassScope
}

export interface ApprovalGrantStoreDeps {
  readonly file: string
  readonly now: () => string
  readonly nextId: () => string
  readonly randomKey: () => Buffer
  readonly allowFeedbackWithReadonly?: (connectorId: string) => boolean
}

export interface ApprovalGrantStore {
  /** Grants that could cover a wait for this matter — the revocation surface's read. */
  readonly list: () => readonly ApprovalGrantView[] | null
  readonly register: (input: {
    readonly scope: ApprovalGrantScopeKind
    readonly ref: string
    readonly allowedOnce: boolean
    readonly expiresAt: string | null
    readonly sourceRequestId: string
    readonly toolClass?: ApprovalGrantToolClassScope
  }) => ApprovalGrant | null
  /** The covering grant for one wait, or null. A covering `allowedOnce` grant is consumed
   *  by the match itself — coverage is the use. */
  readonly covers: (input: {
    readonly matterRef: string
    readonly workspaceRoot: string | undefined
    readonly toolName: string
  }) => ApprovalGrant | null
  readonly revoke: (grantId: string) => boolean
}

const SCOPES: readonly ApprovalGrantScopeKind[] = ['matter', 'workspace', 'connector']

/** `mcp__<connector>__<tool>` — the connector id is the middle segment; anything else has none. */
export function approvalConnectorId(toolName: string): string | null {
  const parts = toolName.split('__')
  return parts.length >= 3 && parts[0] === 'mcp' && parts[1] !== '' && parts[1] !== undefined ? parts[1]! : null
}

function parseGrant(value: unknown): ApprovalGrant | null {
  if (!isRecord(value)) return null
  const { grantId, scope, ref, allowedOnce, expiresAt, createdAt, sourceRequestId, consumedAt, revokedAt, toolClass } = value
  if (typeof grantId !== 'string' || grantId === '' || grantId.length > MAX_ID_CHARS) return null
  if (typeof scope !== 'string' || !(SCOPES as readonly string[]).includes(scope)) return null
  if (typeof ref !== 'string' || ref.trim() === '' || ref.length > MAX_REF_CHARS) return null
  if (typeof allowedOnce !== 'boolean') return null
  if (expiresAt !== null && (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt)))) return null
  if (typeof createdAt !== 'string' || createdAt === '') return null
  if (typeof sourceRequestId !== 'string' || sourceRequestId === '' || sourceRequestId.length > MAX_ID_CHARS) return null
  if (consumedAt !== null && (typeof consumedAt !== 'string' || consumedAt === '')) return null
  if (revokedAt !== null && (typeof revokedAt !== 'string' || revokedAt === '')) return null
  if (toolClass !== undefined && (typeof toolClass !== 'string' || !(TOOL_CLASSES as readonly string[]).includes(toolClass))) return null
  return {
    grantId, scope: scope as ApprovalGrantScopeKind, ref, allowedOnce, expiresAt, createdAt,
    sourceRequestId, consumedAt, revokedAt,
    ...(toolClass === undefined ? {} : { toolClass: toolClass as ApprovalGrantToolClassScope }),
  }
}

const live = (grant: ApprovalGrant, now: string): boolean => {
  if (grant.revokedAt !== null || grant.consumedAt !== null) return false
  if (grant.expiresAt === null) return true
  // BUG-2.3a: compare numeric epoch ms (fail-closed on NaN) instead of raw ASCII strings where 'Z' > '.'.
  const expiresMs = Date.parse(grant.expiresAt)
  const nowMs = Date.parse(now)
  return Number.isFinite(expiresMs) && Number.isFinite(nowMs) && expiresMs > nowMs
}

const viewOf = (grant: ApprovalGrant): ApprovalGrantView => ({
  grantId: grant.grantId,
  scope: grant.scope,
  ref: grant.ref,
  allowedOnce: grant.allowedOnce,
  expiresAt: grant.expiresAt,
  createdAt: grant.createdAt,
  ...(grant.toolClass === undefined ? {} : { toolClass: grant.toolClass }),
})

export function createApprovalGrantStore(deps: ApprovalGrantStoreDeps): ApprovalGrantStore {
  const directory = join(deps.file, '..')
  const keyFile = join(directory, '.device-key')
  const sealer = createDeviceSealer({ keyFile, directory, randomKey: deps.randomKey })

  const hasPlantedSymlink = (): boolean => {
    try {
      if (existsSync(deps.file) && lstatSync(deps.file).isSymbolicLink()) return true
      if (existsSync(keyFile) && lstatSync(keyFile).isSymbolicLink()) return true
      return false
    } catch {
      return true
    }
  }

  const sameGrant = (a: ApprovalGrant, b: ApprovalGrant): boolean =>
    a.grantId === b.grantId
    && a.scope === b.scope
    && a.ref === b.ref
    && a.allowedOnce === b.allowedOnce
    && a.expiresAt === b.expiresAt
    && a.createdAt === b.createdAt
    && a.sourceRequestId === b.sourceRequestId
    && a.consumedAt === b.consumedAt
    && a.revokedAt === b.revokedAt
    && (a.toolClass ?? undefined) === (b.toolClass ?? undefined)

  /** `null` is the named unavailable state: every non-absent failure folds here, never to empty. */
  const read = (): readonly ApprovalGrant[] | null => {
    if (hasPlantedSymlink()) return null
    const opened = readSealedDocument(deps.file, sealer, FILE_VERSION, MAX_FILE_BYTES)
    if (opened === 'absent') return []
    return opened === null ? null : parseArrayStrict(opened.items, parseGrant)
  }

  const write = (items: readonly ApprovalGrant[]): boolean => {
    try {
      if (hasPlantedSymlink()) return false
      const sealed = sealer.seal({ schemaVersion: FILE_VERSION, items })
      if (!writeAtomicBytes0600(deps.file, sealed).ok) return false
      if (process.platform !== 'win32') {
        const fileStat = lstatSync(deps.file)
        if (fileStat.isSymbolicLink() || (fileStat.mode & 0o777) !== 0o600) return false
        if (existsSync(keyFile)) {
          const keyStat = lstatSync(keyFile)
          if (keyStat.isSymbolicLink() || (keyStat.mode & 0o777) !== 0o600) return false
        }
      }
      // Post-write sealed readback verification: fail closed on any tamper, truncation, or mismatch.
      const readback = read()
      if (readback === null || readback.length !== items.length) return false
      for (let i = 0; i < items.length; i += 1) {
        const expected = items[i]
        const actual = readback[i]
        if (expected === undefined || actual === undefined || !sameGrant(expected, actual)) return false
      }
      return true
    } catch {
      return false
    }
  }

  /** Keep the newest MAX_GRANTS; revoked entries are evicted before live ones. */
  const capped = (items: readonly ApprovalGrant[]): readonly ApprovalGrant[] => {
    if (items.length <= MAX_GRANTS) return items
    const ranked = items.map((grant, index) => ({ grant, index }))
    ranked.sort((left, right) => {
      const leftDead = left.grant.revokedAt !== null || left.grant.consumedAt !== null ? 0 : 1
      const rightDead = right.grant.revokedAt !== null || right.grant.consumedAt !== null ? 0 : 1
      if (leftDead !== rightDead) return leftDead - rightDead
      if (left.grant.createdAt === right.grant.createdAt) return left.index - right.index
      return left.grant.createdAt < right.grant.createdAt ? -1 : 1
    })
    return ranked.slice(-MAX_GRANTS).map((entry) => entry.grant)
  }

  const coversMatch = (grant: ApprovalGrant, input: {
    readonly matterRef: string
    readonly workspaceRoot: string | undefined
    readonly toolName: string
  }): boolean => {
    // This exclusion precedes every scope, including legacy all and single-use grants.
    if (input.toolName.trim().toLowerCase().startsWith('mcp__') && classifyMcpToolClass(input.toolName) === 'write') return false
    if (grant.scope === 'matter') return grant.ref === input.matterRef
    if (grant.scope === 'workspace') return input.workspaceRoot !== undefined && grant.ref === input.workspaceRoot
    const connectorId = approvalConnectorId(input.toolName)
    if (connectorId === null || connectorId !== grant.ref) return false
    const tier = grant.toolClass ?? 'all'
    if (tier === 'all') return true
    const actualClass = classifyMcpToolClass(input.toolName)
    if (tier === 'readonly') {
      return actualClass === 'readonly' || (actualClass === 'feedback' && deps.allowFeedbackWithReadonly?.(connectorId) === true)
    }
    if (tier === 'feedback') return actualClass === 'feedback'
    return false
  }

  return {
    list() {
      const items = read()
      if (items === null) return null
      return items.filter((grant) => live(grant, deps.now())).map(viewOf)
    },
    register(input) {
      const items = read()
      if (items === null) return null
      if (!SCOPES.includes(input.scope)
        || input.ref.trim() === '' || input.ref.length > MAX_REF_CHARS
        || input.sourceRequestId.trim() === '' || input.sourceRequestId.length > MAX_ID_CHARS
        || (input.expiresAt !== null && !Number.isFinite(Date.parse(input.expiresAt)))
        || (input.toolClass !== undefined && !TOOL_CLASSES.includes(input.toolClass))) {
        return null
      }
      // A manual allowed-once answer applies to the current request, not to a future write wait.
      if (input.scope === 'connector' && input.toolClass === 'write') {
        return null
      }
      const duplicate = items.find((grant) => grant.scope === input.scope && grant.ref === input.ref
        && (grant.toolClass ?? undefined) === (input.toolClass ?? undefined)
        && grant.allowedOnce === input.allowedOnce && grant.expiresAt === input.expiresAt
        && grant.revokedAt === null && grant.consumedAt === null)
      if (duplicate !== undefined) return duplicate
      const grant: ApprovalGrant = {
        grantId: `grant-${deps.nextId()}`,
        scope: input.scope,
        ref: input.ref,
        allowedOnce: input.allowedOnce,
        expiresAt: input.expiresAt,
        createdAt: deps.now(),
        sourceRequestId: input.sourceRequestId,
        consumedAt: null,
        revokedAt: null,
        ...(input.toolClass === undefined ? {} : { toolClass: input.toolClass }),
      }
      return write(capped([...items, grant])) ? grant : null
    },
    covers(input) {
      const items = read()
      if (items === null) return null
      const now = deps.now()
      for (const grant of items) {
        if (!live(grant, now) || !coversMatch(grant, input)) continue
        if (grant.allowedOnce) {
          const consumed: ApprovalGrant = { ...grant, consumedAt: now }
          const next = items.map((entry) => entry.grantId === grant.grantId ? consumed : entry)
          if (!write(next)) return null
          return consumed
        }
        return grant
      }
      return null
    },
    revoke(grantId) {
      const items = read()
      if (items === null) return false
      const index = items.findIndex((grant) => grant.grantId === grantId)
      if (index < 0) return false
      const existing = items[index]
      if (existing === undefined || existing.revokedAt !== null) return false
      const revoked: ApprovalGrant = { ...existing, revokedAt: deps.now() }
      return write(items.map((entry, entryIndex) => entryIndex === index ? revoked : entry))
    },
  }
}

const clipNoticeText = (text: string): string => (text.length > 200 ? `${text.slice(0, 200)}…` : text)

/** B03: the two approval-lifecycle hooks index.ts used to assemble inline — kept here so the
 *  grant ledger's coverage check and ref verification live next to the store they drive.
 *
 *  `onApprovalPending` fires once per newly-observed wait: a covering grant answers it
 *  `allowed-once` through the normal answer path (`via: 'grant'`, no notification — nothing
 *  is being asked); an uncovered wait notifies exactly as before. `onApprovalGrantScopes`
 *  fires after an accepted answer carrying scopes: every scope's ref must equal the value
 *  main resolves from the matter's own facts, so a client-asserted ref grants nothing. */
export function createApprovalGrantHooks(deps: {
  readonly grants: ApprovalGrantStore
  readonly capabilityLeases?: ScopedCapabilityLeaseStore
  readonly workspaceRootOf: (matterRef: string) => string | undefined
  readonly answer: (request: {
    readonly matterRef: string
    readonly requestId: string
    readonly outcome: 'allowed-once'
    readonly via: 'grant'
  }) => Promise<unknown>
  readonly deliver: (notice: {
    readonly category: 'needsAction'
    readonly kind: 'task'
    readonly title: string
    readonly body: string
    readonly deepLink?: { readonly matterRef: string; readonly requestId?: string | null }
  }) => void
}) {
  return {
    onApprovalPending(event: {
      readonly matterRef: string
      readonly requestId: string
      readonly toolName: string
      readonly reason: string | null
      readonly turnTainted?: boolean
    }): void {
      const deliverNotice = (): void => {
        const reason = event.reason === null || event.reason === '' ? '' : ` — ${clipNoticeText(event.reason)}`
        deps.deliver({
          category: 'needsAction',
          kind: 'task',
          title: '需要你批准',
          body: `${clipNoticeText(event.toolName)}${reason}`,
          deepLink: { matterRef: event.matterRef, requestId: event.requestId },
        })
      }
      const workspaceRoot = deps.workspaceRootOf(event.matterRef)
      const covered = deps.grants.covers({
        matterRef: event.matterRef,
        workspaceRoot: deps.workspaceRootOf(event.matterRef),
        toolName: event.toolName,
      })
      if (covered !== null) {
        // Never fire-and-forget silently: if auto-answer fails or is refused after consuming a
        // grant, fall back to notifying the user so the approval cannot stall forever.
        void Promise.resolve(
          deps.answer({ matterRef: event.matterRef, requestId: event.requestId, outcome: 'allowed-once', via: 'grant' }),
        ).then(
          (outcome) => {
            if (isRecord(outcome) && (outcome.state === 'refused' || outcome.state === 'unavailable')) {
              deliverNotice()
            }
          },
          () => {
            deliverNotice()
          },
        )
        return
      }
      if (deps.capabilityLeases !== undefined && workspaceRoot !== undefined) {
        const destructiveHint = summarizeApprovalRisk(event.toolName, event.reason).riskLevel === 'high'
          || toolEffect(event.toolName) === 'destructive'
        const lease = deps.capabilityLeases.checkLease({
          matterId: event.matterRef,
          productSlug: capabilityLeaseProductSlugForTool(event.toolName),
          toolName: event.toolName,
          canonicalWorkspace: workspaceRoot,
        }, { destructiveHint, turnTainted: event.turnTainted === true })
        if (lease.ok && lease.allowed) {
          void Promise.resolve(
            deps.answer({ matterRef: event.matterRef, requestId: event.requestId, outcome: 'allowed-once', via: 'grant' }),
          ).then(
            (outcome) => {
              if (isRecord(outcome) && (outcome.state === 'refused' || outcome.state === 'unavailable')) {
                deliverNotice()
              }
            },
            () => {
              deliverNotice()
            },
          )
          return
        }
      }
      deliverNotice()
    },
    onApprovalGrantScopes(input: {
      readonly scopes: readonly ApprovalGrantScope[]
      readonly matterRef: string
      readonly requestId: string
      readonly toolName: string
    }): void {
      const workspaceRoot = deps.workspaceRootOf(input.matterRef)
      const connectorId = approvalConnectorId(input.toolName)
      for (const scope of input.scopes) {
        // `file` never registers: the wait carries no file reference to match against.
        if (scope.scope === 'file') continue
        const ref = scope.scope === 'matter' ? input.matterRef
          : scope.scope === 'workspace' ? workspaceRoot
          : connectorId
        if (ref === undefined || scope.ref !== ref) continue
        deps.grants.register({
          scope: scope.scope,
          ref,
          allowedOnce: scope.allowedOnce,
          expiresAt: scope.expiresAt,
          sourceRequestId: input.requestId,
          ...(scope.scope === 'connector' && scope.toolClass !== undefined ? { toolClass: scope.toolClass } : {}),
        })
      }
    },
  }
}
