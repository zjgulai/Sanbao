/**
 * AP-T01 (ADR-0687 D1/D2): Fail-closed `sage://` OS Deep Link intake & pending trigger queue.
 *
 * Security invariants:
 * - Only admits `sage://store/access-plan?code=<plan_code>` matching `ACCESS_PLAN_CODE_RE`
 *   (`^AP-\d{8}-[A-Z0-9]{4,8}$`).
 * - Rejects and drops any extra query parameter, token, credential, port, fragment, path
 *   traversal, control character, or unknown host/path; writes a redacted rejection audit event.
 * - Zero silent auto-mounting: a valid `plan_code` ONLY stages an in-memory `pendingPlanTrigger`
 *   and wakes/focuses the primary window. It never writes local resource files or triggers installs.
 * - Guards `setAsDefaultProtocolClient('sage')` in unpackaged dev mode so raw `Electron.app`
 *   never hijacks OS LaunchServices.
 */
import {
  ACCESS_PLAN_CODE_RE,
  type PendingAccessPlanTrigger,
  type PendingAccessPlanTriggerSource,
} from '../../domain/access-plan-contracts.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'

export const STORE_DEEPLINK_SCHEME = 'sage' as const
export const STORE_DEEPLINK_MAX_LENGTH = 256
export const STORE_DEEPLINK_AUDIT_MATTER_ID = 'store-access-plan:deeplink-guard' as const
const MAX_PENDING_TRIGGERS = 4
const MAX_BUFFERED_AUDIT_EVENTS = 16
const DEFAULT_DEDUPE_WINDOW_MS = 1_500

export type StoreDeepLinkRejectReason =
  | 'non-string-or-empty'
  | 'length-exceeded'
  | 'control-or-whitespace-char'
  | 'unsupported-scheme'
  | 'credentials-or-port-forbidden'
  | 'fragment-forbidden'
  | 'path-traversal-or-unknown-target'
  | 'extra-or-missing-query-params'
  | 'invalid-plan-code'

export type StoreDeepLinkParseResult =
  | { readonly ok: true; readonly planCode: string }
  | {
    readonly ok: false
    readonly code: 'deeplink-parameter-rejected'
    readonly reason: StoreDeepLinkRejectReason
  }

const CONTROL_OR_WHITESPACE_RE = /[\u0000-\u0020\u007f]/u
const PATH_TRAVERSAL_HINT_RE = /(?:^|[/?\\])\.{2}(?:$|[/?\\])|%2e|%5c|\\/iu

function rejectDeepLink(reason: StoreDeepLinkRejectReason): StoreDeepLinkParseResult {
  return { ok: false, code: 'deeplink-parameter-rejected', reason }
}

/**
 * Strict fail-closed parser for `sage://store/access-plan?code=<plan_code>`.
 * Never echoes raw URL parameters, credentials, tokens, or paths in rejection outputs.
 */
export function parseStoreAccessPlanDeepLink(rawUrl: unknown): StoreDeepLinkParseResult {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return rejectDeepLink('non-string-or-empty')
  if (rawUrl.length > STORE_DEEPLINK_MAX_LENGTH) return rejectDeepLink('length-exceeded')
  if (CONTROL_OR_WHITESPACE_RE.test(rawUrl)) return rejectDeepLink('control-or-whitespace-char')
  if (rawUrl.includes('#')) return rejectDeepLink('fragment-forbidden')

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return rejectDeepLink('path-traversal-or-unknown-target')
  }

  if (parsed.protocol !== 'sage:') return rejectDeepLink('unsupported-scheme')
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return rejectDeepLink('credentials-or-port-forbidden')
  }
  if (parsed.hash !== '') return rejectDeepLink('fragment-forbidden')

  // Check raw authority/path prefix BEFORE relying on URL path normalization so
  // `sage://store/foo/../access-plan` or `sage://store//access-plan` cannot normalize past the check.
  if (PATH_TRAVERSAL_HINT_RE.test(rawUrl)) {
    return rejectDeepLink('path-traversal-or-unknown-target')
  }
  if (parsed.hostname !== 'store' || parsed.pathname !== '/access-plan') {
    return rejectDeepLink('path-traversal-or-unknown-target')
  }
  if (!rawUrl.startsWith('sage://store/access-plan?')) {
    return rejectDeepLink(parsed.search === '' ? 'extra-or-missing-query-params' : 'path-traversal-or-unknown-target')
  }

  const rawQuery = rawUrl.slice('sage://store/access-plan?'.length)
  if (rawQuery.length === 0 || rawQuery.includes('&')) {
    return rejectDeepLink('extra-or-missing-query-params')
  }

  const keys = [...parsed.searchParams.keys()]
  if (keys.length !== 1 || keys[0] !== 'code' || parsed.searchParams.getAll('code').length !== 1) {
    return rejectDeepLink('extra-or-missing-query-params')
  }

  const code = parsed.searchParams.get('code') ?? ''
  if (!ACCESS_PLAN_CODE_RE.test(code) || rawQuery !== `code=${code}`) {
    return rejectDeepLink('invalid-plan-code')
  }

  return { ok: true, planCode: code }
}

/** Extract all `sage:` candidate arguments from `process.argv` / `second-instance` commandLine. */
export function extractSageDeepLinkCandidates(argv: readonly string[]): readonly string[] {
  const out: string[] = []
  for (const arg of argv) {
    if (typeof arg === 'string' && /^sage:/iu.test(arg.trim())) {
      out.push(arg)
    }
  }
  return out
}

export interface StoreDeepLinkRejectedAuditRecord {
  readonly eventId: string
  readonly source: PendingAccessPlanTriggerSource
  readonly code: 'deeplink-parameter-rejected'
  readonly reason: StoreDeepLinkRejectReason
  readonly recordedAt: string
}

export interface StoreDeepLinkIntakeDeps {
  readonly isPackaged: boolean
  readonly registerDefaultProtocolClient?: (scheme: string) => boolean
  readonly focusPrimaryWindow?: () => void
  readonly onAcceptedTrigger?: (trigger: PendingAccessPlanTrigger) => void
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly onRejectedAudit?: (record: StoreDeepLinkRejectedAuditRecord) => void
  readonly nowMs?: () => number
  readonly dedupeWindowMs?: number
}

export type StoreDeepLinkAcceptOutcome =
  | { readonly accepted: true; readonly deduplicated: boolean; readonly trigger: PendingAccessPlanTrigger }
  | {
    readonly accepted: false
    readonly code: 'deeplink-parameter-rejected'
    readonly reason: StoreDeepLinkRejectReason
  }

export interface StoreDeepLinkIntake {
  readonly registerOsProtocolClient: () => {
    readonly registered: boolean
    readonly reason: 'packaged-registered' | 'packaged-registration-failed' | 'dev-unpackaged-guarded'
  }
  readonly bindRuntime: (runtime: {
    readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
    readonly focusPrimaryWindow?: () => void
    readonly onAcceptedTrigger?: (trigger: PendingAccessPlanTrigger) => void
  }) => void
  readonly acceptUrl: (rawUrl: unknown, source: PendingAccessPlanTriggerSource) => StoreDeepLinkAcceptOutcome
  readonly acceptArgv: (argv: readonly string[], source: PendingAccessPlanTriggerSource) => readonly StoreDeepLinkAcceptOutcome[]
  readonly peekPendingTrigger: () => PendingAccessPlanTrigger | null
  readonly consumePendingTrigger: () => PendingAccessPlanTrigger | null
  readonly listPendingTriggers: () => readonly PendingAccessPlanTrigger[]
  readonly clearPendingTriggers: () => void
}

export function createStoreDeepLinkIntake(deps: StoreDeepLinkIntakeDeps): StoreDeepLinkIntake {
  const nowMs = deps.nowMs ?? (() => Date.now())
  const dedupeWindowMs = deps.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS
  let ledgerStore = deps.ledgerStore ?? null
  let focusPrimaryWindow = deps.focusPrimaryWindow
  let onAcceptedTrigger = deps.onAcceptedTrigger
  let auditSeq = 0

  const pendingQueue: PendingAccessPlanTrigger[] = []
  const lastAcceptedAtByCode = new Map<string, number>()
  const bufferedAudits: StoreDeepLinkRejectedAuditRecord[] = []

  function writeAuditToLedger(
    targetLedger: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'>,
    record: StoreDeepLinkRejectedAuditRecord,
  ): void {
    try {
      targetLedger.recordAuditCheckpoint(
        {
          eventId: record.eventId,
          matterId: STORE_DEEPLINK_AUDIT_MATTER_ID,
          checkpoint: 'TERMINAL',
          actor: 'system:deeplink-firewall',
          toolOrAction: 'store.deeplink.rejected',
          eventData: {
            code: record.code,
            reason: record.reason,
            source: record.source,
          },
          recordedAt: record.recordedAt,
        },
        { autoRegisterMatter: true },
      )
    } catch {
      // Fail-closed on URL drop even if SQLite is read-only or closing during shutdown.
    }
  }

  function recordRejection(source: PendingAccessPlanTriggerSource, reason: StoreDeepLinkRejectReason): void {
    const tsMs = nowMs()
    auditSeq += 1
    const record: StoreDeepLinkRejectedAuditRecord = {
      eventId: `deeplink-reject-${String(tsMs)}-${String(auditSeq)}`,
      source,
      code: 'deeplink-parameter-rejected',
      reason,
      recordedAt: new Date(tsMs).toISOString(),
    }
    deps.onRejectedAudit?.(record)
    if (ledgerStore !== null) {
      writeAuditToLedger(ledgerStore, record)
      return
    }
    if (bufferedAudits.length >= MAX_BUFFERED_AUDIT_EVENTS) bufferedAudits.shift()
    bufferedAudits.push(record)
  }

  function acceptUrl(rawUrl: unknown, source: PendingAccessPlanTriggerSource): StoreDeepLinkAcceptOutcome {
    const parsed = parseStoreAccessPlanDeepLink(rawUrl)
    if (!parsed.ok) {
      recordRejection(source, parsed.reason)
      return { accepted: false, code: parsed.code, reason: parsed.reason }
    }

    const currentMs = nowMs()
    const receivedAt = new Date(currentMs).toISOString()
    const prevMs = lastAcceptedAtByCode.get(parsed.planCode)
    lastAcceptedAtByCode.set(parsed.planCode, currentMs)

    if (prevMs !== undefined && currentMs - prevMs >= 0 && currentMs - prevMs < dedupeWindowMs) {
      const existing = [...pendingQueue].reverse().find((item) => item.planCode === parsed.planCode)
      const trigger = existing ?? { planCode: parsed.planCode, receivedAt, source }
      focusPrimaryWindow?.()
      onAcceptedTrigger?.(trigger)
      return { accepted: true, deduplicated: true, trigger }
    }

    const trigger: PendingAccessPlanTrigger = Object.freeze({
      planCode: parsed.planCode,
      receivedAt,
      source,
    })
    const existingIdx = pendingQueue.findIndex((item) => item.planCode === parsed.planCode)
    if (existingIdx !== -1) pendingQueue.splice(existingIdx, 1)
    if (pendingQueue.length >= MAX_PENDING_TRIGGERS) pendingQueue.shift()
    pendingQueue.push(trigger)
    focusPrimaryWindow?.()
    onAcceptedTrigger?.(trigger)
    return { accepted: true, deduplicated: false, trigger }
  }

  return {
    registerOsProtocolClient() {
      if (!deps.isPackaged) {
        return { registered: false, reason: 'dev-unpackaged-guarded' }
      }
      const ok = deps.registerDefaultProtocolClient?.(STORE_DEEPLINK_SCHEME) === true
      return {
        registered: ok,
        reason: ok ? 'packaged-registered' : 'packaged-registration-failed',
      }
    },
    bindRuntime(runtime) {
      if (runtime.focusPrimaryWindow !== undefined) {
        focusPrimaryWindow = runtime.focusPrimaryWindow
      }
      if (runtime.onAcceptedTrigger !== undefined) {
        onAcceptedTrigger = runtime.onAcceptedTrigger
      }
      if (runtime.ledgerStore !== undefined) {
        ledgerStore = runtime.ledgerStore
        if (ledgerStore !== null && bufferedAudits.length > 0) {
          const drained = bufferedAudits.splice(0, bufferedAudits.length)
          for (const item of drained) writeAuditToLedger(ledgerStore, item)
        }
      }
      if (pendingQueue.length > 0) {
        focusPrimaryWindow?.()
        if (onAcceptedTrigger !== undefined) {
          const pending = pendingQueue.splice(0, pendingQueue.length)
          for (const trigger of pending) onAcceptedTrigger(trigger)
        }
      }
    },
    acceptUrl,
    acceptArgv(argv, source) {
      const candidates = extractSageDeepLinkCandidates(argv)
      return candidates.map((candidate) => acceptUrl(candidate, source))
    },
    peekPendingTrigger() {
      return pendingQueue.length === 0 ? null : pendingQueue[0]!
    },
    consumePendingTrigger() {
      return pendingQueue.shift() ?? null
    },
    listPendingTriggers() {
      return [...pendingQueue]
    },
    clearPendingTriggers() {
      pendingQueue.length = 0
    },
  }
}
