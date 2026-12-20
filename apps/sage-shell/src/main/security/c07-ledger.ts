/**
 * T-W4-05 (WP12 / A9): the C07 authorization ledger.
 *
 * Every decision is one row in `<root>/authority/c07-authorization.v1.json`:
 *   - the directory is created `0700` and the file is written `0600` by the shared atomic writer
 *     (`tmp + rename`, O_EXCL | O_NOFOLLOW);
 *   - the newest `MAX_RECORDS` rows survive, so a long-lived root stays bounded;
 *   - a malformed file is quarantined by the shared reader and read as an empty ledger, never as
 *     a partial set of decisions.
 *
 * The ledger never decides anything; it stores what `domain/tool-authorization.ts` decided.
 */
import { dirname, join } from 'node:path'

import {
  readJsonObjectWithCorruptBackup,
  writeAtomicJson0600,
} from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import {
  PERMISSION_DIMENSIONS,
  buildC07Record,
  decideToolPermission,
  type C07AuthorizationRecord,
  type DimensionState,
  type PermissionDimensionFact,
  type ToolDecision,
  type ToolEffect,
} from '../../domain/tool-authorization.js'

export const C07_LEDGER_SCHEMA = 'sage.c07.authorization.v1'
export const C07_MAX_RECORDS = 500

export type C07ExpertWhitelistTrigger = 'initial-bind' | 'lead-switch' | 'branch-delegation'

export interface C07ExpertWhitelistAuditMeta {
  readonly fromExpertId: string | null
  readonly toExpertId: string
  readonly presetId: string
  readonly profileId: string
  readonly trigger: C07ExpertWhitelistTrigger
  readonly allowedCategories: readonly string[]
  readonly allowedTools: readonly string[]
  readonly allowedKnowledgeBaseIds: readonly string[]
  readonly allowedMcpServers: readonly string[]
}

export interface C07ExpertWhitelistAuditInput {
  readonly at: string
  readonly matterRef: string | null
  readonly fromExpertId: string | null
  readonly toExpertId: string
  readonly presetId: string
  readonly profileId: string
  readonly trigger: C07ExpertWhitelistTrigger
  readonly orgPolicyState: DimensionState
  readonly knowledgeScopeState: DimensionState
  readonly allowExternalWrite: boolean
  readonly allowedCategories: readonly string[]
  readonly allowedTools: readonly string[]
  readonly allowedKnowledgeBaseIds: readonly string[]
  readonly allowedMcpServers: readonly string[]
}

export type C07AuditLedgerRecord = C07AuthorizationRecord & {
  readonly expertSwitch?: C07ExpertWhitelistAuditMeta
}

export function c07LedgerPath(root: string): string {
  return join(root, DATA_FILES.c07Authorization)
}

/** `bindingsFile` is `<root>/session/bindings…`; its grandparent is the root. */
export function c07LedgerPathFromBindings(bindingsFile: string): string {
  return join(dirname(dirname(bindingsFile)), DATA_FILES.c07Authorization)
}

const DECISIONS: readonly ToolDecision[] = ['allow', 'ask', 'deny']
const EFFECTS: readonly ToolEffect[] = ['read_only', 'destructive', 'unknown']
const TRIGGERS: readonly C07ExpertWhitelistTrigger[] = ['initial-bind', 'lead-switch', 'branch-delegation']

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isExpertSwitchMeta(value: unknown): value is C07ExpertWhitelistAuditMeta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const meta = value as Record<string, unknown>
  if (meta.fromExpertId !== null && typeof meta.fromExpertId !== 'string') return false
  if (typeof meta.toExpertId !== 'string' || meta.toExpertId === '') return false
  if (typeof meta.presetId !== 'string' || meta.presetId === '') return false
  if (typeof meta.profileId !== 'string' || meta.profileId === '') return false
  if (!TRIGGERS.includes(meta.trigger as C07ExpertWhitelistTrigger)) return false
  return isStringList(meta.allowedCategories)
    && isStringList(meta.allowedTools)
    && isStringList(meta.allowedKnowledgeBaseIds)
    && isStringList(meta.allowedMcpServers)
}

function isDimensionFact(value: unknown): value is PermissionDimensionFact {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 2) return false
  if (!(PERMISSION_DIMENSIONS as readonly string[]).includes(String(record.dimension))) return false
  return record.state === 'granted' || record.state === 'denied' || record.state === 'unknown'
}

function isC07Record(value: unknown): value is C07AuditLedgerRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (typeof record.at !== 'string' || record.at === '') return false
  if (typeof record.toolName !== 'string' || record.toolName === '') return false
  if (record.matterRef !== null && typeof record.matterRef !== 'string') return false
  if (!EFFECTS.includes(record.effect as ToolEffect)) return false
  if (!DECISIONS.includes(record.decision as ToolDecision)) return false
  if (typeof record.reason !== 'string' || record.reason === '') return false
  if (record.expertSwitch !== undefined && !isExpertSwitchMeta(record.expertSwitch)) return false
  return Array.isArray(record.dimensions) && record.dimensions.length === PERMISSION_DIMENSIONS.length
    && record.dimensions.every(isDimensionFact)
}

function validateDocument(value: Record<string, unknown>): boolean {
  return value.schemaVersion === C07_LEDGER_SCHEMA
    && Array.isArray(value.records)
    && value.records.every(isC07Record)
}

export function buildC07ExpertWhitelistAuditRecord(input: C07ExpertWhitelistAuditInput): C07AuditLedgerRecord {
  const hasMutationCapability = input.allowedCategories.includes('write')
    || input.allowedCategories.includes('edit')
    || input.allowedCategories.includes('bash')
    || input.allowExternalWrite
  const effect: ToolEffect = input.orgPolicyState === 'denied' || input.allowedCategories.length === 0
    ? 'unknown'
    : (hasMutationCapability ? 'destructive' : 'read_only')
  const permission = decideToolPermission({
    effect,
    dimensions: {
      company_open: input.orgPolicyState === 'denied' ? 'denied' : 'granted',
      org_domain_scenario_grant: input.orgPolicyState,
      expert_workflow_declaration: input.allowedCategories.length > 0 ? 'granted' : 'denied',
      initiator_access: 'granted',
      connector_account_tier: input.allowedMcpServers.length > 0 ? 'granted' : 'unknown',
      task_frozen_knowledge_selection: input.knowledgeScopeState,
    },
  })
  const base = buildC07Record({
    at: input.at,
    toolName: `expert_whitelist:${input.toExpertId}`,
    matterRef: input.matterRef,
    effect,
    decision: {
      ...permission,
      reason: `expert-whitelist-refresh(${input.trigger}): ${input.fromExpertId ?? 'standard'}->${input.toExpertId} (${input.profileId}) categories=[${input.allowedCategories.join(',')}] tools=${String(input.allowedTools.length)} kbs=[${input.allowedKnowledgeBaseIds.join(',')}] mcp=[${input.allowedMcpServers.join(',')}]`,
    },
  })
  return {
    ...base,
    expertSwitch: {
      fromExpertId: input.fromExpertId,
      toExpertId: input.toExpertId,
      presetId: input.presetId,
      profileId: input.profileId,
      trigger: input.trigger,
      allowedCategories: [...input.allowedCategories],
      allowedTools: [...input.allowedTools],
      allowedKnowledgeBaseIds: [...input.allowedKnowledgeBaseIds],
      allowedMcpServers: [...input.allowedMcpServers],
    },
  }
}

export interface C07Ledger {
  readonly append: (record: C07AuditLedgerRecord) => boolean
  readonly appendExpertWhitelistRefresh: (input: C07ExpertWhitelistAuditInput) => boolean
  readonly read: () => readonly C07AuditLedgerRecord[]
  readonly file: string
}

export function createC07Ledger(file: string): C07Ledger {
  const read = (): readonly C07AuditLedgerRecord[] => {
    const doc = readJsonObjectWithCorruptBackup(file, validateDocument)
    return doc === null ? [] : doc.records as readonly C07AuditLedgerRecord[]
  }
  const append = (record: C07AuditLedgerRecord): boolean => {
    if (!isC07Record(record)) return false
    const next = [...read(), record].slice(-C07_MAX_RECORDS)
    return writeAtomicJson0600(file, { schemaVersion: C07_LEDGER_SCHEMA, records: next }).ok
  }
  return {
    file,
    read,
    append,
    appendExpertWhitelistRefresh(input) {
      return append(buildC07ExpertWhitelistAuditRecord(input))
    },
  }
}
