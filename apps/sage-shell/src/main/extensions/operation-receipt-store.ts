/**
 * UI-11 (`app_a16b_ui_11`): Persistent local `OperationStepReceipt` store + single-step retry / reconcile recovery.
 *
 * Invariants:
 * - Atomic `0600` persistence under `$SAGE_ROOT/extensions/operation-receipts.json`, bounded to 64 operations.
 * - Zero secrets, tokens, or raw machine paths stored in step summaries.
 * - `reconcile` inspects ONLY `unknown_timeout` or `pending` steps and never rebuilds completed steps.
 * - `retryStep` retries ONLY the named `failed` step with `retryableSingleStep: true` (refusing `unknown_timeout`).
 */
import type { OperationStepReceipt } from '../../domain/evo-contracts.js'
import { isRecord } from '../../base/record.js'
import { readJsonObjectWithCorruptBackup, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

const SCHEMA_VERSION = 'sage.extensions.operation-receipts.v1'
const MAX_OPERATIONS = 64
const MAX_STEPS = 16
const MAX_ID_LEN = 128
const MAX_SUMMARY_LEN = 240
const VALID_STEP_KEYS = new Set<OperationStepReceipt['stepKey']>([
  'save_connection',
  'verify_auth',
  'register_kb',
  'validate_range',
  'bind_expert',
  'verify_runtime',
])
const VALID_STATES = new Set<OperationStepReceipt['state']>([
  'succeeded',
  'failed',
  'pending',
  'unknown_timeout',
])

export type OperationTargetType = 'mcp' | 'plugin' | 'kb'

export interface OperationReceiptRecord {
  readonly operationId: string
  readonly targetType: OperationTargetType
  readonly targetRef: string
  readonly steps: readonly OperationStepReceipt[]
  readonly updatedAt: string
}

export interface OperationReceiptStore {
  readonly list: () => readonly OperationReceiptRecord[]
  readonly get: (operationId: string) => OperationReceiptRecord | null
  readonly record: (entry: {
    readonly operationId: string
    readonly targetType: OperationTargetType
    readonly targetRef: string
    readonly steps: readonly OperationStepReceipt[]
  }) => OperationReceiptRecord | null
  readonly reconcile: (
    operationId: string,
    probe: (
      record: OperationReceiptRecord,
      step: OperationStepReceipt,
    ) => Promise<Pick<OperationStepReceipt, 'state'> & Partial<Pick<OperationStepReceipt, 'reasonCode' | 'retainedObjectSummary' | 'retryableSingleStep'>>>,
  ) => Promise<OperationReceiptRecord | null>
  readonly retryStep: (
    operationId: string,
    stepKey: OperationStepReceipt['stepKey'],
    runStep: (
      record: OperationReceiptRecord,
      step: OperationStepReceipt,
    ) => Promise<Pick<OperationStepReceipt, 'state'> & Partial<Pick<OperationStepReceipt, 'reasonCode' | 'retainedObjectSummary' | 'retryableSingleStep'>>>,
  ) => Promise<
    | { readonly ok: true; readonly record: OperationReceiptRecord }
    | { readonly ok: false; readonly code: string }
  >
}

export interface LocalOperationRecovery {
  readonly handles: (operationId: string) => boolean
  readonly retry: (
    operationId: string,
    stepKey: OperationStepReceipt['stepKey'],
  ) => Promise<{ readonly operationSteps: readonly OperationStepReceipt[] } | { readonly state: 'refused' | 'unavailable'; readonly code: string }>
  readonly reconcile: (
    operationId: string,
  ) => Promise<{ readonly operationSteps: readonly OperationStepReceipt[] } | { readonly state: 'refused' | 'unavailable'; readonly code: string }>
}

function cleanBounded(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim().slice(0, maxLen)
  return trimmed === '' ? undefined : trimmed
}

function sanitizeStep(operationId: string, raw: unknown): OperationStepReceipt | null {
  if (!isRecord(raw)) return null
  if (typeof raw.stepKey !== 'string' || !VALID_STEP_KEYS.has(raw.stepKey as OperationStepReceipt['stepKey'])) return null
  if (typeof raw.state !== 'string' || !VALID_STATES.has(raw.state as OperationStepReceipt['state'])) return null
  const summary = cleanBounded(raw.retainedObjectSummary, MAX_SUMMARY_LEN)
  const reasonCode = cleanBounded(raw.reasonCode, 96)
  return {
    operationId,
    stepKey: raw.stepKey as OperationStepReceipt['stepKey'],
    state: raw.state as OperationStepReceipt['state'],
    retryableSingleStep: raw.retryableSingleStep === true,
    ...(summary === undefined ? {} : { retainedObjectSummary: summary }),
    ...(reasonCode === undefined ? {} : { reasonCode }),
  }
}

function parseRecord(raw: unknown): OperationReceiptRecord | null {
  if (!isRecord(raw)) return null
  const operationId = cleanBounded(raw.operationId, MAX_ID_LEN)
  const targetRef = cleanBounded(raw.targetRef, MAX_ID_LEN)
  const updatedAt = cleanBounded(raw.updatedAt, 64)
  if (operationId === undefined || targetRef === undefined || updatedAt === undefined) return null
  if (raw.targetType !== 'mcp' && raw.targetType !== 'plugin' && raw.targetType !== 'kb') return null
  if (!Array.isArray(raw.steps) || raw.steps.length === 0 || raw.steps.length > MAX_STEPS) return null
  const steps: OperationStepReceipt[] = []
  for (const item of raw.steps) {
    const clean = sanitizeStep(operationId, item)
    if (clean === null) return null
    steps.push(clean)
  }
  return { operationId, targetType: raw.targetType, targetRef, steps, updatedAt }
}

export function createOperationReceiptStore(deps: {
  readonly filePath: string
  readonly now: () => string
}): OperationReceiptStore {
  const load = (): OperationReceiptRecord[] => {
    const raw = readJsonObjectWithCorruptBackup(deps.filePath)
    if (raw === null || raw.schemaVersion !== SCHEMA_VERSION || !Array.isArray(raw.records)) return []
    const out: OperationReceiptRecord[] = []
    for (const item of raw.records) {
      const parsed = parseRecord(item)
      if (parsed !== null) out.push(parsed)
    }
    return out
  }

  const saveAll = (records: readonly OperationReceiptRecord[]): boolean => {
    const trimmed = records.slice(-MAX_OPERATIONS)
    return writeAtomicJson0600(deps.filePath, {
      schemaVersion: SCHEMA_VERSION,
      records: trimmed,
    }).ok
  }

  return {
    list: () => load(),
    get: (operationId) => load().find((entry) => entry.operationId === operationId) ?? null,
    record: (entry) => {
      const opId = cleanBounded(entry.operationId, MAX_ID_LEN)
      const targetRef = cleanBounded(entry.targetRef, MAX_ID_LEN)
      if (opId === undefined || targetRef === undefined) return null
      const cleanSteps = entry.steps
        .map((step) => sanitizeStep(opId, { ...step, operationId: opId }))
        .filter((step): step is OperationStepReceipt => step !== null)
        .slice(0, MAX_STEPS)
      if (cleanSteps.length === 0) return null
      const nextRecord: OperationReceiptRecord = {
        operationId: opId,
        targetType: entry.targetType,
        targetRef,
        steps: cleanSteps,
        updatedAt: deps.now(),
      }
      const existing = load().filter((row) => row.operationId !== opId)
      existing.push(nextRecord)
      return saveAll(existing) ? nextRecord : null
    },
    reconcile: async (operationId, probe) => {
      const current = load().find((entry) => entry.operationId === operationId)
      if (current === undefined) return null
      let changed = false
      const nextSteps: OperationStepReceipt[] = []
      for (const step of current.steps) {
        if (step.state !== 'unknown_timeout' && step.state !== 'pending') {
          nextSteps.push(step)
          continue
        }
        changed = true
        try {
          const outcome = await probe(current, step)
          nextSteps.push({
            ...step,
            state: outcome.state,
            ...(outcome.retainedObjectSummary === undefined
              ? {}
              : { retainedObjectSummary: outcome.retainedObjectSummary }),
            ...(outcome.reasonCode === undefined ? {} : { reasonCode: outcome.reasonCode }),
            retryableSingleStep: outcome.retryableSingleStep ?? (outcome.state === 'failed'),
          })
        } catch {
          nextSteps.push(step)
        }
      }
      if (!changed) return current
      const updated: OperationReceiptRecord = {
        ...current,
        steps: nextSteps,
        updatedAt: deps.now(),
      }
      const remaining = load().filter((row) => row.operationId !== operationId)
      remaining.push(updated)
      return saveAll(remaining) ? updated : null
    },
    retryStep: async (operationId, stepKey, runStep) => {
      const current = load().find((entry) => entry.operationId === operationId)
      if (current === undefined) return { ok: false, code: 'operation-receipt-not-found' }
      const target = current.steps.find((entry) => entry.stepKey === stepKey)
      if (target === undefined) return { ok: false, code: 'operation-step-not-found' }
      if (target.state === 'unknown_timeout') return { ok: false, code: 'operation-must-reconcile-first' }
      if (target.state !== 'failed' || !target.retryableSingleStep) {
        return { ok: false, code: 'operation-step-not-retryable' }
      }
      const outcome: Pick<OperationStepReceipt, 'state'> & Partial<Pick<OperationStepReceipt, 'retryableSingleStep' | 'retainedObjectSummary' | 'reasonCode'>> =
        await runStep(current, target).catch(() => ({
          state: 'failed' as const,
          reasonCode: 'operation-retry-failed',
          retryableSingleStep: true,
        }))
      const nextSteps = current.steps.map((step): OperationStepReceipt => {
        if (step.stepKey !== stepKey) return step
        return {
          operationId: step.operationId,
          stepKey: step.stepKey,
          state: outcome.state,
          retryableSingleStep: outcome.retryableSingleStep ?? (outcome.state === 'failed'),
          ...(outcome.retainedObjectSummary !== undefined
            ? { retainedObjectSummary: outcome.retainedObjectSummary }
            : step.retainedObjectSummary !== undefined
              ? { retainedObjectSummary: step.retainedObjectSummary }
              : {}),
          ...(outcome.reasonCode !== undefined ? { reasonCode: outcome.reasonCode } : {}),
        }
      })
      const updated: OperationReceiptRecord = {
        ...current,
        steps: nextSteps,
        updatedAt: deps.now(),
      }
      const remaining = load().filter((row) => row.operationId !== operationId)
      remaining.push(updated)
      if (!saveAll(remaining)) return { ok: false, code: 'persistence-unavailable' }
      return { ok: true, record: updated }
    },
  }
}

export function createLocalOperationRecovery(deps: {
  readonly store: OperationReceiptStore
  readonly isMcpServerMounted: (serverName: string) => Promise<boolean>
  readonly findBoundKnowledgeBaseIds: (ref: string) => readonly string[] | undefined
  readonly probeMcpServer?: (serverName: string) => Promise<{ readonly ok: boolean; readonly code?: string }>
  readonly isPluginPending?: (name: string) => Promise<'installed' | 'uninstalled' | 'pending' | 'failed'>
}): LocalOperationRecovery {
  return {
    handles: (operationId) => deps.store.get(operationId) !== null,
    reconcile: async (operationId) => {
      const updated = await deps.store.reconcile(operationId, async (rec, step) => {
        if (rec.targetType === 'mcp') {
          if (step.stepKey === 'register_kb') {
            const kbs = deps.findBoundKnowledgeBaseIds(rec.targetRef) ?? []
            return kbs.length > 0
              ? { state: 'succeeded', retainedObjectSummary: `已关联 ${String(kbs.length)} 个知识库`, retryableSingleStep: false }
              : { state: 'pending', reasonCode: 'kb-binding-pending', retryableSingleStep: false }
          }
          if (step.stepKey === 'verify_runtime' || step.stepKey === 'verify_auth') {
            const mounted = await deps.isMcpServerMounted(rec.targetRef).catch(() => false)
            return mounted
              ? { state: 'succeeded', retainedObjectSummary: '已挂载到当前运行时工具表', retryableSingleStep: false }
              : { state: 'pending', reasonCode: 'mcp-tools-awaiting-restart', retryableSingleStep: false }
          }
        }
        if (rec.targetType === 'plugin') {
          const pluginState = await deps.isPluginPending?.(rec.targetRef).catch(() => 'pending' as const)
          const isUninstall = rec.operationId.startsWith('plugin-uninstall:')
          if (pluginState === 'failed') return { state: 'failed', reasonCode: 'plugin-transaction-failed', retryableSingleStep: true }
          if (isUninstall) {
            return pluginState === 'uninstalled'
              ? { state: 'succeeded', retryableSingleStep: false }
              : { state: 'pending', retryableSingleStep: false }
          }
          if (pluginState === 'installed') return { state: 'succeeded', retryableSingleStep: false }
          return { state: 'pending', retryableSingleStep: false }
        }
        if (rec.targetType === 'kb') {
          const kbs = deps.findBoundKnowledgeBaseIds(rec.targetRef) ?? []
          return kbs.length > 0
            ? { state: 'succeeded', retryableSingleStep: false }
            : { state: 'pending', retryableSingleStep: false }
        }
        return { state: step.state, retryableSingleStep: step.retryableSingleStep }
      })
      if (updated === null) return { state: 'refused', code: 'operation-receipt-not-found' }
      return { operationSteps: updated.steps }
    },
    retry: async (operationId, stepKey) => {
      const outcome = await deps.store.retryStep(operationId, stepKey, async (rec, step) => {
        if (rec.targetType === 'mcp' && (step.stepKey === 'verify_auth' || step.stepKey === 'verify_runtime')) {
          if (deps.probeMcpServer !== undefined) {
            const probed = await deps.probeMcpServer(rec.targetRef)
            return probed.ok
              ? { state: 'succeeded', retainedObjectSummary: '连通性与工具探测通过', retryableSingleStep: false }
              : { state: 'failed', reasonCode: probed.code ?? 'mcp-probe-failed', retryableSingleStep: true }
          }
          const mounted = await deps.isMcpServerMounted(rec.targetRef).catch(() => false)
          return mounted
            ? { state: 'succeeded', retainedObjectSummary: '已在运行时挂载', retryableSingleStep: false }
            : { state: 'failed', reasonCode: 'mcp-not-mounted', retryableSingleStep: true }
        }
        if (step.stepKey === 'register_kb') {
          const kbs = deps.findBoundKnowledgeBaseIds(rec.targetRef) ?? []
          return kbs.length > 0
            ? { state: 'succeeded', retainedObjectSummary: `已关联 ${String(kbs.length)} 个知识库`, retryableSingleStep: false }
            : { state: 'failed', reasonCode: 'kb-not-bound', retryableSingleStep: true }
        }
        return { state: 'failed', reasonCode: 'operation-retry-handler-unavailable', retryableSingleStep: true }
      })
      if (!outcome.ok) return { state: 'refused', code: outcome.code }
      return { operationSteps: outcome.record.steps }
    },
  }
}
