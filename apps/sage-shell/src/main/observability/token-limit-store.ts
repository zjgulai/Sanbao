/** NA-03 (ADR-0586 D1 / ADR-0593): local device token limits & alert ledger.
 *
 *  Zero built-in default numeric limits (`null` = unset). Playbook steps share a run-level
 *  session bucket (`playbook:<playbookRef>:<runRef>:`). Reading `unavailable` telemetry or
 *  store state NEVER blocks any execution entry. Physically isolated from cloud Credits.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type {
  LocalTokenLimitAlertEntry,
  LocalTokenLimitAlertKind,
  LocalTokenLimitAlertSource,
  LocalTokenLimitStatus,
  LocalTokenLimitValues,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { readTelemetryRecords, totalTokensOf } from './run-telemetry.js'

export const TOKEN_LIMIT_EXCEEDED_CODE = 'token-limit-exceeded' as const
export const TOKEN_LIMITS_SCHEMA = 'sage.token-limits.v1' as const
export const TOKEN_LIMIT_ALERTS_SCHEMA = 'sage.token-limit-alerts.v1' as const

const MAX_ALERTS = 100

/** Normalize `matterRef` into its token accounting session bucket.
 *  Playbook runs mint `playbook:<pb>:<run>:step-<n>` per step, so stripping `step-<n>`
 *  aggregates every step of one Playbook run under `playbook:<pb>:<run>:`. */
export function tokenLimitSessionScopeKey(matterRef: string): string {
  if (matterRef.startsWith('playbook:')) {
    const parts = matterRef.split(':')
    if (parts.length >= 3 && parts[1] !== '' && parts[2] !== '') {
      return `playbook:${parts[1]}:${parts[2]}:`
    }
  }
  return matterRef
}

export type TokenLimitConfigRead =
  | {
    readonly state: 'read'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly updatedAt: string | null
  }
  | {
    readonly state: 'unavailable'
    readonly reason: 'token-limit-store-unavailable'
  }

export type TokenLimitSaveOutcome =
  | {
    readonly state: 'saved'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly updatedAt: string
  }
  | {
    readonly state: 'unavailable'
    readonly reason: 'token-limit-store-unavailable'
  }

export type TokenLimitAlertsRead =
  | { readonly state: 'read'; readonly alerts: readonly LocalTokenLimitAlertEntry[] }
  | { readonly state: 'unavailable'; readonly reason: 'token-limit-alerts-unavailable' }

export interface TokenLimitEvaluateOptions {
  readonly matterRef?: string | null
  readonly liveAdditionalTokens?: number
}

export interface TokenLimitStore {
  readonly configFile: string
  readonly alertsFile: string
  readonly readConfig: () => TokenLimitConfigRead
  readonly saveConfig: (patch: Partial<LocalTokenLimitValues>) => TokenLimitSaveOutcome
  readonly readAlerts: () => TokenLimitAlertsRead
  readonly recordAlert: (input: {
    readonly matterRef: string
    readonly source: LocalTokenLimitAlertSource
    readonly exceededKinds: readonly LocalTokenLimitAlertKind[]
  }) => LocalTokenLimitAlertEntry | undefined
  readonly evaluate: (options?: TokenLimitEvaluateOptions) => LocalTokenLimitStatus
}

function isValidLimitValue(value: unknown): value is number | null {
  return value === null
    || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER)
}

function parseAlertEntry(value: unknown): LocalTokenLimitAlertEntry | undefined {
  if (!isRecord(value)) return undefined
  const { at, matterRef, exceededKinds, source } = value
  if (typeof at !== 'string' || typeof matterRef !== 'string' || matterRef === '') return undefined
  if (!Array.isArray(exceededKinds) || exceededKinds.length === 0) return undefined
  if (!exceededKinds.every((k) => k === 'daily' || k === 'session')) return undefined
  if (source !== 'user-send' && source !== 'playbook' && source !== 'automation' && source !== 'domain') {
    return undefined
  }
  return {
    at,
    matterRef,
    exceededKinds: [...exceededKinds],
    source,
  }
}

function dayKeyUtc(iso: string): string {
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : iso.slice(0, 10)
}

export function createTokenLimitStore(deps: {
  readonly root: string
  readonly now?: () => string
}): TokenLimitStore {
  const now = deps.now ?? (() => new Date().toISOString())
  const configFile = join(deps.root, DATA_FILES.observabilityTokenLimits)
  const alertsFile = join(deps.root, DATA_FILES.observabilityTokenLimitAlerts)

  const readConfig = (): TokenLimitConfigRead => {
    if (!existsSync(configFile)) {
      return { state: 'read', dailyTokenLimit: null, sessionTokenLimit: null, updatedAt: null }
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(configFile, 'utf8'))
      if (!isRecord(parsed) || parsed.schemaVersion !== TOKEN_LIMITS_SCHEMA) {
        return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
      }
      const { dailyTokenLimit, sessionTokenLimit, updatedAt } = parsed
      if (!isValidLimitValue(dailyTokenLimit) || !isValidLimitValue(sessionTokenLimit)) {
        return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
      }
      if (updatedAt !== null && typeof updatedAt !== 'string') {
        return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
      }
      return { state: 'read', dailyTokenLimit, sessionTokenLimit, updatedAt }
    } catch {
      return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
    }
  }

  const readAlerts = (): TokenLimitAlertsRead => {
    if (!existsSync(alertsFile)) return { state: 'read', alerts: [] }
    try {
      const parsed: unknown = JSON.parse(readFileSync(alertsFile, 'utf8'))
      if (!isRecord(parsed) || parsed.schemaVersion !== TOKEN_LIMIT_ALERTS_SCHEMA || !Array.isArray(parsed.alerts)) {
        return { state: 'unavailable', reason: 'token-limit-alerts-unavailable' }
      }
      const entries: LocalTokenLimitAlertEntry[] = []
      for (const row of parsed.alerts) {
        const entry = parseAlertEntry(row)
        if (entry === undefined) return { state: 'unavailable', reason: 'token-limit-alerts-unavailable' }
        entries.push(entry)
      }
      return { state: 'read', alerts: entries }
    } catch {
      return { state: 'unavailable', reason: 'token-limit-alerts-unavailable' }
    }
  }

  const saveConfig = (patch: Partial<LocalTokenLimitValues>): TokenLimitSaveOutcome => {
    const current = readConfig()
    if (current.state === 'unavailable') return current
    const dailyTokenLimit = patch.dailyTokenLimit !== undefined ? patch.dailyTokenLimit : current.dailyTokenLimit
    const sessionTokenLimit = patch.sessionTokenLimit !== undefined ? patch.sessionTokenLimit : current.sessionTokenLimit
    if (!isValidLimitValue(dailyTokenLimit) || !isValidLimitValue(sessionTokenLimit)) {
      return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
    }
    const updatedAt = now()
    const written = writeAtomicJson0600(configFile, {
      schemaVersion: TOKEN_LIMITS_SCHEMA,
      dailyTokenLimit,
      sessionTokenLimit,
      updatedAt,
    })
    if (!written.ok) return { state: 'unavailable', reason: 'token-limit-store-unavailable' }
    return { state: 'saved', dailyTokenLimit, sessionTokenLimit, updatedAt }
  }

  const recordAlert = (input: {
    readonly matterRef: string
    readonly source: LocalTokenLimitAlertSource
    readonly exceededKinds: readonly LocalTokenLimitAlertKind[]
  }): LocalTokenLimitAlertEntry | undefined => {
    if (input.matterRef.trim() === '' || input.exceededKinds.length === 0) return undefined
    const existing = readAlerts()
    if (existing.state === 'unavailable') return undefined
    const entry: LocalTokenLimitAlertEntry = {
      at: now(),
      matterRef: input.matterRef,
      exceededKinds: [...input.exceededKinds],
      source: input.source,
    }
    const next = [...existing.alerts, entry].slice(-MAX_ALERTS)
    const written = writeAtomicJson0600(alertsFile, {
      schemaVersion: TOKEN_LIMIT_ALERTS_SCHEMA,
      alerts: next,
    })
    return written.ok ? entry : undefined
  }

  const evaluate = (options?: TokenLimitEvaluateOptions): LocalTokenLimitStatus => {
    const rawMatter = typeof options?.matterRef === 'string' && options.matterRef.trim() !== ''
      ? options.matterRef.trim()
      : null
    const sessionScopeKey = rawMatter === null ? null : tokenLimitSessionScopeKey(rawMatter)
    const liveExtra = typeof options?.liveAdditionalTokens === 'number'
      && Number.isFinite(options.liveAdditionalTokens)
      && options.liveAdditionalTokens > 0
      ? options.liveAdditionalTokens
      : 0
    const alertsRead = readAlerts()
    const alerts = alertsRead.state === 'read' ? alertsRead.alerts : []

    const config = readConfig()
    if (config.state === 'unavailable') {
      return {
        state: 'unavailable',
        status: 'unavailable',
        reason: config.reason,
        dailyTokenLimit: null,
        sessionTokenLimit: null,
        dailyTokens: null,
        sessionTokens: null,
        sessionScopeKey,
        exceededKinds: [],
        updatedAt: null,
        alerts,
      }
    }

    const records = readTelemetryRecords(deps.root)
    if (records === 'unavailable') {
      return {
        state: 'unavailable',
        status: 'unavailable',
        reason: 'run-telemetry-unavailable',
        dailyTokenLimit: config.dailyTokenLimit,
        sessionTokenLimit: config.sessionTokenLimit,
        dailyTokens: null,
        sessionTokens: null,
        sessionScopeKey,
        exceededKinds: [],
        updatedAt: config.updatedAt,
        alerts,
      }
    }

    const today = dayKeyUtc(now())
    let dailyTokens = liveExtra
    let sessionTokens: number | null = sessionScopeKey === null ? null : liveExtra
    for (const record of records) {
      const count = totalTokensOf(record.tokens)
      if (count === null) continue
      if (dayKeyUtc(record.at) === today) dailyTokens += count
      if (sessionScopeKey !== null && tokenLimitSessionScopeKey(record.matterRef) === sessionScopeKey) {
        sessionTokens = (sessionTokens ?? 0) + count
      }
    }

    if (config.dailyTokenLimit === null && config.sessionTokenLimit === null) {
      return {
        state: 'read',
        status: 'unset',
        dailyTokenLimit: null,
        sessionTokenLimit: null,
        dailyTokens,
        sessionTokens,
        sessionScopeKey,
        exceededKinds: [],
        updatedAt: config.updatedAt,
        alerts,
      }
    }

    const exceededKinds: LocalTokenLimitAlertKind[] = []
    if (config.dailyTokenLimit !== null && dailyTokens >= config.dailyTokenLimit) {
      exceededKinds.push('daily')
    }
    if (config.sessionTokenLimit !== null && sessionTokens !== null && sessionTokens >= config.sessionTokenLimit) {
      exceededKinds.push('session')
    }
    return {
      state: 'read',
      status: exceededKinds.length > 0 ? 'exceeded' : 'ok',
      dailyTokenLimit: config.dailyTokenLimit,
      sessionTokenLimit: config.sessionTokenLimit,
      dailyTokens,
      sessionTokens,
      sessionScopeKey,
      exceededKinds,
      updatedAt: config.updatedAt,
      alerts,
    }
  }

  return { configFile, alertsFile, readConfig, saveConfig, readAlerts, recordAlert, evaluate }
}
