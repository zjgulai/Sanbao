/**
 * AP-T02 (ADR-0687 D3): Persistent `0600` outbound `AccessReceipt` retry queue,
 * `partial_blocked` dispatch-lock index, and redacted SQLite audit helper.
 *
 * Registered writer for `DATA_FILES.commerceAccessPlanReceipts` (`commerce/access-plan-receipts.v1.json`).
 *
 * Invariants:
 * - Every 4-state receipt (`succeeded | failed | pending | unknown`) is atomically persisted
 *   (`0700` parent directory, `0600` file via `writeAtomicJson0600Fsync`) BEFORE network POST.
 * - On network outage (`cloud-unreachable`) or HTTP `5xx` / `429`, the entry remains in the queue
 *   with exponential backoff (`nextRetryAtMs`, `attemptCount`) and is never dropped.
 * - Retransmission reuses the identical deterministic `idempotency_key`.
 * - Zero JWTs, API keys, or machine filesystem paths are written to queue messages or SQLite.
 */
import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { AutomationDefinition, PlaybookRecord } from '../../appservice/contracts.js'
import { canonicalJson } from '../../base/canonical-json.js'
import { isRecord } from '../../base/record.js'
import {
  ACCESS_PLAN_CODE_RE,
  type AccessReceiptItemReportWire,
  type AccessReceiptOverallState,
  type AccessReceiptReportRequestWire,
  type DesktopStoreAccessReceiptReportResponse,
} from '../../domain/access-plan-contracts.js'
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import type { LedgerCheckpoint, LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import { sha256Hex } from '../../profile/digest.js'
import type { DesktopStoreResult } from './desktop-store-client.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const ACCESS_PLAN_RECEIPTS_SCHEMA = 'sage.commerce.access-plan-receipts.v1' as const
const MAX_QUEUE_ENTRIES = 64
const MAX_QUEUE_BYTES = 256 * 1024
const BACKOFF_SCHEDULE_MS = [2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 300_000] as const

const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu
const BEARER_HEADER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{6,}=*/giu
const API_KEY_TOKEN_RE = /\b(?:sk|pk|rk|ak|ghp|gho|ghs|xox[abp]|logto)[-_][A-Za-z0-9_-]{8,}\b/giu
const MACHINE_PATH_RE = /(?:\/Users\/[^\s"',;)]+|\/home\/[^\s"',;)]+|\/private\/var\/[^\s"',;)]+|\/var\/folders\/[^\s"',;)]+|\/tmp\/[^\s"',;)]+|[A-Za-z]:\\[^\s"',;)]+)/gu

export function scrubAccessPlanSensitiveText(
  raw: string,
  extraSecrets: readonly string[] = [],
): string {
  let out = raw
  for (const secret of extraSecrets) {
    if (typeof secret === 'string' && secret.trim().length >= 6) {
      out = out.split(secret).join('[REDACTED_SECRET]')
    }
  }
  out = out
    .replace(BEARER_HEADER_RE, 'Bearer [REDACTED_TOKEN]')
    .replace(JWT_TOKEN_RE, '[REDACTED_JWT]')
    .replace(API_KEY_TOKEN_RE, '[REDACTED_KEY]')
    .replace(MACHINE_PATH_RE, '[REDACTED_PATH]')
  return out
}

function scrubAuditValue(value: unknown, extraSecrets: readonly string[]): unknown {
  if (typeof value === 'string') return scrubAccessPlanSensitiveText(value, extraSecrets)
  if (Array.isArray(value)) return value.map((item) => scrubAuditValue(item, extraSecrets))
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (/token|secret|password|authorization|api[_-]?key|jwt/iu.test(key)) {
        out[key] = '[REDACTED_FIELD]'
      } else {
        out[key] = scrubAuditValue(entry, extraSecrets)
      }
    }
    return out
  }
  return value
}

export function recordRedactedAccessPlanAudit(
  ledgerStore: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null | undefined,
  input: {
    readonly eventId: string
    readonly planCode: string
    readonly checkpoint: LedgerCheckpoint
    readonly actor?: string
    readonly toolOrAction: string
    readonly artifactSha256?: string | null
    readonly details: Readonly<Record<string, unknown>>
    readonly recordedAt: string
    readonly knownSecrets?: readonly string[]
  },
): void {
  if (ledgerStore == null) return
  const secrets = (input.knownSecrets ?? []).filter((s) => typeof s === 'string' && s.length > 0)
  const sanitizedDetails = scrubAuditValue(input.details, secrets) as Readonly<Record<string, unknown>>
  ledgerStore.recordAuditCheckpoint(
    {
      eventId: scrubAccessPlanSensitiveText(input.eventId, secrets),
      matterId: `store-access-plan:${input.planCode}`,
      checkpoint: input.checkpoint,
      actor: scrubAccessPlanSensitiveText(input.actor ?? 'desktop:access-plan-coordinator', secrets),
      toolOrAction: input.toolOrAction,
      artifactSha256: input.artifactSha256 ?? null,
      eventData: sanitizedDetails,
      recordedAt: input.recordedAt,
    },
    { autoRegisterMatter: true, knownSecrets: secrets },
  )
}

export function computeReceiptBackoffMs(attemptCount: number): number {
  const index = Math.max(0, Math.min(attemptCount - 1, BACKOFF_SCHEDULE_MS.length - 1))
  return BACKOFF_SCHEDULE_MS[index] ?? 300_000
}

export function isRetryableReceiptFailureCode(code: string): boolean {
  if (code === 'cloud-unreachable' || code === 'cloud-response-too-large') return true
  if (/^store-http-(?:5\d\d|429)$/u.test(code)) return true
  if (
    code === 'desktop-auth-unconfigured'
    || code === 'desktop-jwks-unavailable'
    || code === 'SERVICE_UNAVAILABLE'
    || code === 'INTERNAL_ERROR'
    || code === 'RATE_LIMITED'
    || code === 'GATEWAY_TIMEOUT'
  ) {
    return true
  }
  return false
}

export function buildAccessReceiptIdempotencyKey(input: {
  readonly planCode: string
  readonly planSha256: string
  readonly accountId: string
  readonly retainSafeComponents: boolean
  readonly items: readonly Pick<AccessReceiptItemReportWire, 'slug' | 'state' | 'retained_safe' | 'reason_code'>[]
}): string {
  const accountIdSha256 = sha256Hex(Buffer.from(input.accountId.trim().toLowerCase(), 'utf8'))
  const fingerprint = canonicalJson({
    accountIdSha256,
    items: input.items.map((it) => ({
      reason_code: it.reason_code,
      retained_safe: it.retained_safe,
      slug: it.slug,
      state: it.state,
    })),
    planCode: input.planCode,
    planSha256: input.planSha256,
    retainSafeComponents: input.retainSafeComponents,
  })
  return `aprcpt_${sha256Hex(Buffer.from(fingerprint, 'utf8')).slice(0, 48)}`
}

export type AccessReceiptSyncState =
  | 'pending_send'
  | 'retry_scheduled'
  | 'synced'
  | 'failed_terminal'

export interface AccessPlanReceiptQueueEntry {
  readonly planCode: string
  readonly planSha256: string
  /** SHA-256 of lowercase `accountId` — avoids persisting raw tenant UUIDs while preventing cross-account leaks. */
  readonly accountIdSha256: string
  readonly overallState: AccessReceiptOverallState
  readonly receiptRequest: AccessReceiptReportRequestWire
  readonly blockedAutomationIds: readonly string[]
  readonly blockedPlaybookRefs: readonly string[]
  readonly blockedWorkflowSlugs: readonly string[]
  readonly syncState: AccessReceiptSyncState
  readonly attemptCount: number
  readonly nextRetryAtMs: number | null
  readonly lastErrorCode: string | null
  readonly remoteReceiptId: string | null
  readonly updatedAt: string
}

interface PersistedReceiptQueueDocument {
  readonly schemaVersion: typeof ACCESS_PLAN_RECEIPTS_SCHEMA
  readonly updatedAt: string
  readonly entries: readonly AccessPlanReceiptQueueEntry[]
}

export interface AccessPlanReceiptQueueDeps {
  readonly sageRoot: string
  readonly reportReceipt: (
    planCode: string,
    receipt: AccessReceiptReportRequestWire,
  ) => Promise<DesktopStoreResult<DesktopStoreAccessReceiptReportResponse>>
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly activeAccountId?: () => string | null
  readonly knownSecrets?: () => readonly string[]
  readonly nowMs?: () => number
}

export interface EnqueueAccessReceiptInput {
  readonly planCode: string
  readonly accountId: string
  readonly overallState: AccessReceiptOverallState
  readonly receiptRequest: AccessReceiptReportRequestWire
  readonly blockedAutomationIds?: readonly string[]
  readonly blockedPlaybookRefs?: readonly string[]
  readonly blockedWorkflowSlugs?: readonly string[]
}

export interface AccessPlanReceiptQueue {
  readonly filePath: string
  readonly listEntries: () => readonly AccessPlanReceiptQueueEntry[]
  readonly enqueueAndReport: (input: EnqueueAccessReceiptInput) => Promise<AccessPlanReceiptQueueEntry>
  readonly flushDue: (options?: { readonly force?: boolean; readonly nowMs?: number }) => Promise<{
    readonly attempted: number
    readonly synced: number
    readonly stillQueued: number
  }>
  readonly isAutomationBlocked: (definition: Pick<AutomationDefinition, 'definitionId' | 'playbookRef' | 'workflow'>) =>
    | { readonly blocked: false }
    | { readonly blocked: true; readonly code: 'access-plan-partial-blocked'; readonly planCode: string }
  readonly isPlaybookBlocked: (playbook: Pick<PlaybookRecord, 'playbookRef' | 'accessPlanSource'>) =>
    | { readonly blocked: false }
    | { readonly blocked: true; readonly code: 'access-plan-partial-blocked'; readonly planCode: string }
}

export function accessPlanReceiptQueuePath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.commerceAccessPlanReceipts)
}

function parseEntry(raw: unknown): AccessPlanReceiptQueueEntry | null {
  if (!isRecord(raw)) return null
  if (typeof raw.planCode !== 'string' || !ACCESS_PLAN_CODE_RE.test(raw.planCode)) return null
  if (typeof raw.planSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(raw.planSha256)) return null
  if (typeof raw.accountIdSha256 !== 'string' || !/^[0-9a-f]{64}$/u.test(raw.accountIdSha256)) return null
  if (
    raw.overallState !== 'succeeded'
    && raw.overallState !== 'partial_blocked'
    && raw.overallState !== 'failed'
    && raw.overallState !== 'pending'
    && raw.overallState !== 'unknown'
  ) {
    return null
  }
  if (
    raw.syncState !== 'pending_send'
    && raw.syncState !== 'retry_scheduled'
    && raw.syncState !== 'synced'
    && raw.syncState !== 'failed_terminal'
  ) {
    return null
  }
  if (!isRecord(raw.receiptRequest) || typeof raw.receiptRequest.idempotency_key !== 'string') return null
  if (typeof raw.attemptCount !== 'number' || !Number.isSafeInteger(raw.attemptCount) || raw.attemptCount < 0) return null
  if (raw.nextRetryAtMs !== null && (typeof raw.nextRetryAtMs !== 'number' || !Number.isFinite(raw.nextRetryAtMs))) return null
  if (raw.lastErrorCode !== null && typeof raw.lastErrorCode !== 'string') return null
  if (raw.remoteReceiptId !== null && typeof raw.remoteReceiptId !== 'string') return null
  if (typeof raw.updatedAt !== 'string' || Number.isNaN(Date.parse(raw.updatedAt))) return null
  if (
    !Array.isArray(raw.blockedAutomationIds)
    || !Array.isArray(raw.blockedPlaybookRefs)
    || !Array.isArray(raw.blockedWorkflowSlugs)
  ) {
    return null
  }
  return {
    planCode: raw.planCode,
    planSha256: raw.planSha256,
    accountIdSha256: raw.accountIdSha256,
    overallState: raw.overallState,
    receiptRequest: raw.receiptRequest as unknown as AccessReceiptReportRequestWire,
    blockedAutomationIds: raw.blockedAutomationIds.filter((x): x is string => typeof x === 'string'),
    blockedPlaybookRefs: raw.blockedPlaybookRefs.filter((x): x is string => typeof x === 'string'),
    blockedWorkflowSlugs: raw.blockedWorkflowSlugs.filter((x): x is string => typeof x === 'string'),
    syncState: raw.syncState,
    attemptCount: raw.attemptCount,
    nextRetryAtMs: raw.nextRetryAtMs,
    lastErrorCode: raw.lastErrorCode,
    remoteReceiptId: raw.remoteReceiptId,
    updatedAt: raw.updatedAt,
  }
}

export function createAccessPlanReceiptQueue(deps: AccessPlanReceiptQueueDeps): AccessPlanReceiptQueue {
  const filePath = accessPlanReceiptQueuePath(deps.sageRoot)
  const dirPath = dirname(filePath)
  const nowMs = deps.nowMs ?? (() => Date.now())

  function readPersistedEntries(): AccessPlanReceiptQueueEntry[] {
    let st
    try {
      st = lstatSync(filePath)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw new Error('access-plan-receipt-queue-unreadable')
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_QUEUE_BYTES) {
      throw new Error('access-plan-receipt-queue-unsafe')
    }
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    let rawText = ''
    try {
      rawText = readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
    const parsed: unknown = JSON.parse(rawText)
    if (!isRecord(parsed) || parsed.schemaVersion !== ACCESS_PLAN_RECEIPTS_SCHEMA || !Array.isArray(parsed.entries)) {
      throw new Error('access-plan-receipt-queue-corrupt')
    }
    const out: AccessPlanReceiptQueueEntry[] = []
    for (const item of parsed.entries) {
      const entry = parseEntry(item)
      if (entry === null) throw new Error('access-plan-receipt-queue-corrupt')
      out.push(entry)
    }
    return out
  }

  function persistEntries(entries: readonly AccessPlanReceiptQueueEntry[], tsIso: string): void {
    mkdirSync(dirPath, { recursive: true, mode: 0o700 })
    chmodSync(dirPath, 0o700)
    const bounded = entries.slice(-MAX_QUEUE_ENTRIES)
    const doc: PersistedReceiptQueueDocument = {
      schemaVersion: ACCESS_PLAN_RECEIPTS_SCHEMA,
      updatedAt: tsIso,
      entries: bounded,
    }
    const written = writeAtomicJson0600Fsync(filePath, doc)
    if (!written.ok) {
      throw new Error(`access-plan-receipt-queue-write-failed:${written.code}`)
    }
  }

  function sanitizeRequestForStorageAndWire(
    req: AccessReceiptReportRequestWire,
    secrets: readonly string[],
  ): AccessReceiptReportRequestWire {
    return {
      idempotency_key: req.idempotency_key,
      host_instance_id: scrubAccessPlanSensitiveText(req.host_instance_id, secrets).slice(0, 120),
      host_version: scrubAccessPlanSensitiveText(req.host_version, secrets).slice(0, 32),
      plan_sha256: req.plan_sha256,
      retain_safe_components: req.retain_safe_components,
      retained_safe_components: req.retained_safe_components,
      reported_at: req.reported_at,
      ...(req.host_signature === undefined ? {} : { host_signature: req.host_signature.slice(0, 256) }),
      items: req.items.map((item) => ({
        slug: item.slug,
        asset_kind: item.asset_kind,
        required: item.required,
        state: item.state,
        retained_safe: item.retained_safe,
        reason_code: scrubAccessPlanSensitiveText(item.reason_code, secrets).slice(0, 80),
        message: scrubAccessPlanSensitiveText(item.message, secrets).slice(0, 300),
      })),
    }
  }

  async function transmitEntry(
    entry: AccessPlanReceiptQueueEntry,
    currentMs: number,
  ): Promise<AccessPlanReceiptQueueEntry> {
    const tsIso = new Date(currentMs).toISOString()
    const secrets = deps.knownSecrets?.() ?? []
    let outcome: DesktopStoreResult<DesktopStoreAccessReceiptReportResponse>
    try {
      outcome = await deps.reportReceipt(entry.planCode, entry.receiptRequest)
    } catch {
      outcome = { state: 'refused', code: 'cloud-unreachable' }
    }

    if (outcome.state === 'read') {
      const syncedEntry: AccessPlanReceiptQueueEntry = {
        ...entry,
        syncState: 'synced',
        attemptCount: entry.attemptCount + 1,
        nextRetryAtMs: null,
        lastErrorCode: null,
        remoteReceiptId: outcome.data.receipt.receipt_id,
        updatedAt: tsIso,
      }
      recordRedactedAccessPlanAudit(deps.ledgerStore, {
        eventId: `ap-receipt-sync-${entry.planCode}-${String(currentMs)}`,
        planCode: entry.planCode,
        checkpoint: 'TERMINAL',
        toolOrAction: 'store.access_plan.receipt_synced',
        artifactSha256: entry.planSha256,
        details: {
          attemptCount: syncedEntry.attemptCount,
          idempotencyKey: entry.receiptRequest.idempotency_key,
          idempotentReplay: outcome.data.idempotent_replay,
          overallState: outcome.data.receipt.overall_state,
          remoteReceiptId: outcome.data.receipt.receipt_id,
        },
        recordedAt: tsIso,
        knownSecrets: secrets,
      })
      return syncedEntry
    }

    if (outcome.code === 'cloud-signed-out') {
      // Session paused/signed-out: keep queued without burning retry attempts or dropping receipt.
      return {
        ...entry,
        syncState: 'retry_scheduled',
        nextRetryAtMs: currentMs + computeReceiptBackoffMs(Math.max(1, entry.attemptCount + 1)),
        lastErrorCode: outcome.code,
        updatedAt: tsIso,
      }
    }

    const nextAttempt = entry.attemptCount + 1
    if (isRetryableReceiptFailureCode(outcome.code)) {
      const backoffMs = computeReceiptBackoffMs(nextAttempt)
      const retryEntry: AccessPlanReceiptQueueEntry = {
        ...entry,
        syncState: 'retry_scheduled',
        attemptCount: nextAttempt,
        nextRetryAtMs: currentMs + backoffMs,
        lastErrorCode: outcome.code,
        updatedAt: tsIso,
      }
      recordRedactedAccessPlanAudit(deps.ledgerStore, {
        eventId: `ap-receipt-retry-${entry.planCode}-${String(currentMs)}-${String(nextAttempt)}`,
        planCode: entry.planCode,
        checkpoint: 'ASYNC_HANDOFF',
        toolOrAction: 'store.access_plan.receipt_queued_retry',
        artifactSha256: entry.planSha256,
        details: {
          attemptCount: nextAttempt,
          backoffMs,
          errorCode: outcome.code,
          idempotencyKey: entry.receiptRequest.idempotency_key,
          overallState: entry.overallState,
        },
        recordedAt: tsIso,
        knownSecrets: secrets,
      })
      return retryEntry
    }

    return {
      ...entry,
      syncState: 'failed_terminal',
      attemptCount: nextAttempt,
      nextRetryAtMs: null,
      lastErrorCode: outcome.code,
      updatedAt: tsIso,
    }
  }

  return {
    filePath,
    listEntries() {
      return readPersistedEntries()
    },
    async enqueueAndReport(input) {
      const currentMs = nowMs()
      const tsIso = new Date(currentMs).toISOString()
      const secrets = deps.knownSecrets?.() ?? []
      const accountIdSha256 = sha256Hex(Buffer.from(input.accountId.trim().toLowerCase(), 'utf8'))
      const cleanRequest = sanitizeRequestForStorageAndWire(input.receiptRequest, secrets)
      const isBlocked = input.overallState === 'partial_blocked' || input.overallState === 'failed'
      const initialEntry: AccessPlanReceiptQueueEntry = {
        planCode: input.planCode,
        planSha256: cleanRequest.plan_sha256,
        accountIdSha256,
        overallState: input.overallState,
        receiptRequest: cleanRequest,
        blockedAutomationIds: isBlocked ? [...new Set(input.blockedAutomationIds ?? [])] : [],
        blockedPlaybookRefs: isBlocked ? [...new Set(input.blockedPlaybookRefs ?? [])] : [],
        blockedWorkflowSlugs: isBlocked ? [...new Set(input.blockedWorkflowSlugs ?? [])] : [],
        syncState: 'pending_send',
        attemptCount: 0,
        nextRetryAtMs: currentMs,
        lastErrorCode: null,
        remoteReceiptId: null,
        updatedAt: tsIso,
      }

      // Atomic durable persist (`0600`) MUST happen BEFORE any network attempt.
      const existing = readPersistedEntries().filter((e) => e.planCode !== input.planCode)
      persistEntries([...existing, initialEntry], tsIso)

      const updatedEntry = await transmitEntry(initialEntry, nowMs())
      const latest = readPersistedEntries().filter((e) => e.planCode !== input.planCode)
      persistEntries([...latest, updatedEntry], updatedEntry.updatedAt)
      return updatedEntry
    },
    async flushDue(options) {
      const currentMs = options?.nowMs ?? nowMs()
      const force = options?.force === true
      const activeAcc = deps.activeAccountId?.() ?? null
      const activeAccHash = activeAcc !== null && activeAcc.trim() !== ''
        ? sha256Hex(Buffer.from(activeAcc.trim().toLowerCase(), 'utf8'))
        : null

      const entries = readPersistedEntries()
      let attempted = 0
      let synced = 0
      const nextEntries: AccessPlanReceiptQueueEntry[] = []

      for (const entry of entries) {
        const pendingOrRetry = entry.syncState === 'pending_send' || entry.syncState === 'retry_scheduled'
        const accountMatches = activeAccHash === null || entry.accountIdSha256 === activeAccHash
        const due = force || entry.nextRetryAtMs === null || entry.nextRetryAtMs <= currentMs
        if (!pendingOrRetry || !accountMatches || !due) {
          nextEntries.push(entry)
          continue
        }
        attempted += 1
        const after = await transmitEntry(entry, currentMs)
        if (after.syncState === 'synced') synced += 1
        nextEntries.push(after)
      }

      if (attempted > 0) {
        persistEntries(nextEntries, new Date(currentMs).toISOString())
      }
      const stillQueued = nextEntries.filter(
        (e) => e.syncState === 'pending_send' || e.syncState === 'retry_scheduled',
      ).length
      return { attempted, synced, stillQueued }
    },
    isAutomationBlocked(definition) {
      const entries = readPersistedEntries()
      for (const entry of entries) {
        if (entry.overallState !== 'partial_blocked' && entry.overallState !== 'failed') continue
        if (entry.blockedAutomationIds.includes(definition.definitionId)) {
          return { blocked: true, code: 'access-plan-partial-blocked', planCode: entry.planCode }
        }
        if (definition.playbookRef !== null && entry.blockedPlaybookRefs.includes(definition.playbookRef)) {
          return { blocked: true, code: 'access-plan-partial-blocked', planCode: entry.planCode }
        }
        if (definition.workflow !== undefined && entry.blockedWorkflowSlugs.includes(definition.workflow.workflowSlug)) {
          return { blocked: true, code: 'access-plan-partial-blocked', planCode: entry.planCode }
        }
      }
      return { blocked: false }
    },
    isPlaybookBlocked(playbook) {
      const entries = readPersistedEntries()
      for (const entry of entries) {
        if (entry.overallState !== 'partial_blocked' && entry.overallState !== 'failed') continue
        if (entry.blockedPlaybookRefs.includes(playbook.playbookRef)) {
          return { blocked: true, code: 'access-plan-partial-blocked', planCode: entry.planCode }
        }
        if (
          playbook.accessPlanSource !== undefined
          && playbook.accessPlanSource.planCode === entry.planCode
        ) {
          return { blocked: true, code: 'access-plan-partial-blocked', planCode: entry.planCode }
        }
      }
      return { blocked: false }
    },
  }
}
