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
  type C07AuthorizationRecord,
  type PermissionDimensionFact,
  type ToolDecision,
  type ToolEffect,
} from '../../domain/tool-authorization.js'

export const C07_LEDGER_SCHEMA = 'sage.c07.authorization.v1'
export const C07_MAX_RECORDS = 500

export function c07LedgerPath(root: string): string {
  return join(root, DATA_FILES.c07Authorization)
}

/** `bindingsFile` is `<root>/session/bindings…`; its grandparent is the root. */
export function c07LedgerPathFromBindings(bindingsFile: string): string {
  return join(dirname(dirname(bindingsFile)), DATA_FILES.c07Authorization)
}

const DECISIONS: readonly ToolDecision[] = ['allow', 'ask', 'deny']
const EFFECTS: readonly ToolEffect[] = ['read_only', 'destructive', 'unknown']

function isDimensionFact(value: unknown): value is PermissionDimensionFact {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 2) return false
  if (!(PERMISSION_DIMENSIONS as readonly string[]).includes(String(record.dimension))) return false
  return record.state === 'granted' || record.state === 'denied' || record.state === 'unknown'
}

function isC07Record(value: unknown): value is C07AuthorizationRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (typeof record.at !== 'string' || record.at === '') return false
  if (typeof record.toolName !== 'string' || record.toolName === '') return false
  if (record.matterRef !== null && typeof record.matterRef !== 'string') return false
  if (!EFFECTS.includes(record.effect as ToolEffect)) return false
  if (!DECISIONS.includes(record.decision as ToolDecision)) return false
  if (typeof record.reason !== 'string' || record.reason === '') return false
  return Array.isArray(record.dimensions) && record.dimensions.length === PERMISSION_DIMENSIONS.length
    && record.dimensions.every(isDimensionFact)
}

function validateDocument(value: Record<string, unknown>): boolean {
  return value.schemaVersion === C07_LEDGER_SCHEMA
    && Array.isArray(value.records)
    && value.records.every(isC07Record)
}

export interface C07Ledger {
  readonly append: (record: C07AuthorizationRecord) => boolean
  readonly read: () => readonly C07AuthorizationRecord[]
  readonly file: string
}

export function createC07Ledger(file: string): C07Ledger {
  const read = (): readonly C07AuthorizationRecord[] => {
    const doc = readJsonObjectWithCorruptBackup(file, validateDocument)
    return doc === null ? [] : doc.records as readonly C07AuthorizationRecord[]
  }
  return {
    file,
    read,
    append(record) {
      if (!isC07Record(record)) return false
      const next = [...read(), record].slice(-C07_MAX_RECORDS)
      return writeAtomicJson0600(file, { schemaVersion: C07_LEDGER_SCHEMA, records: next }).ok
    },
  }
}
