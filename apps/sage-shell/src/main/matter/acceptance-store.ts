/**
 * R5: the device-local acceptance ledger.
 *
 * One sealed document at `<root>/acceptance/decisions.v1` (schema `sage.acceptance.v1`, mode 0600,
 * shared device key with the draft store), written with one atomic rename. The ledger holds two
 * facts per matter: the decisions the user actually took, and — after an acceptance that named a
 * version — the locked artifact version.
 *
 * The rule this store exists to keep: nothing here is derived from a turn ending. A decision is
 * written only when the user took it; a lock is written only from an `accepted` decision that
 * named a version; and once a matter is locked, every later decision for it is refused by name.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type {
  AcceptanceDecideOutcome,
  AcceptanceDecision,
  AcceptanceDecisionRequest,
  AcceptanceLock,
  AcceptanceStatus,
} from '../../appservice/contracts.js'

import { createDeviceSealer } from './draft-store.js'
import { isRecord } from '../../base/record.js'

const FILE_VERSION = 'sage.acceptance.v1'
// shortcut: the ledger keeps every decision and refuses to read past 256 KiB (one sealed document,
// no paging). Add compaction or per-matter files when a long-lived root approaches that size.
const MAX_FILE_BYTES = 256 * 1024

export interface AcceptanceLedger {
  readonly decisions: readonly AcceptanceDecision[]
  readonly locks: readonly AcceptanceLock[]
}

export interface AcceptanceStoreDeps {
  readonly file: string
  readonly now: () => string
  /** One decision id; the caller supplies the random source so tests stay deterministic. */
  readonly nextId: () => string
  readonly randomKey: () => Buffer
}

export interface AcceptanceStore {
  readonly snapshot: () => AcceptanceStatus
  readonly decide: (request: AcceptanceDecisionRequest) => AcceptanceDecideOutcome
}

function parseDecision(value: unknown): AcceptanceDecision | null {
  if (!isRecord(value)) return null
  const { decisionId, matterRef, outcome, reason, artifactVersion, decidedAt } = value
  if (typeof decisionId !== 'string' || decisionId === '' || decisionId.length > 128) return null
  if (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256) return null
  if (outcome !== 'accepted' && outcome !== 'returned') return null
  if (typeof reason !== 'string' || reason.length > 2000) return null
  if (outcome === 'returned' && reason.trim() === '') return null
  if (artifactVersion !== null && (typeof artifactVersion !== 'string' || artifactVersion === '' || artifactVersion.length > 256)) return null
  if (typeof decidedAt !== 'string' || decidedAt === '') return null
  return { decisionId, matterRef, outcome, reason, artifactVersion, decidedAt }
}

function parseLock(value: unknown): AcceptanceLock | null {
  if (!isRecord(value)) return null
  const { matterRef, artifactVersion, lockedAt } = value
  if (typeof matterRef !== 'string' || matterRef === '' || matterRef.length > 256) return null
  if (typeof artifactVersion !== 'string' || artifactVersion === '' || artifactVersion.length > 256) return null
  if (typeof lockedAt !== 'string' || lockedAt === '') return null
  return { matterRef, artifactVersion, lockedAt }
}

const EMPTY_LEDGER: AcceptanceLedger = { decisions: [], locks: [] }

export function createAcceptanceStore(deps: AcceptanceStoreDeps): AcceptanceStore {
  const directory = join(deps.file, '..')
  const sealer = createDeviceSealer({ keyFile: join(directory, '.device-key'), directory, randomKey: deps.randomKey })

  /** `null` is the named unavailable state: every non-absent failure folds here, never to empty. */
  const read = (): AcceptanceLedger | null => {
    if (!existsSync(deps.file)) return EMPTY_LEDGER
    try {
      if (statSync(deps.file).size > MAX_FILE_BYTES) return null
      const opened = sealer.open(readFileSync(deps.file))
      if (!isRecord(opened) || opened.schemaVersion !== FILE_VERSION) return null
      if (!Array.isArray(opened.decisions) || !Array.isArray(opened.locks)) return null
      const decisions: AcceptanceDecision[] = []
      for (const entry of opened.decisions) {
        const decision = parseDecision(entry)
        if (decision === null) return null
        decisions.push(decision)
      }
      const locks: AcceptanceLock[] = []
      for (const entry of opened.locks) {
        const lock = parseLock(entry)
        if (lock === null) return null
        locks.push(lock)
      }
      return { decisions, locks }
    } catch {
      return null
    }
  }

  const write = (ledger: AcceptanceLedger): boolean => {
    try {
      return writeAtomicBytes0600(deps.file, sealer.seal({ schemaVersion: FILE_VERSION, decisions: ledger.decisions, locks: ledger.locks })).ok
    } catch {
      return false
    }
  }

  return {
    snapshot() {
      const ledger = read()
      return ledger === null
        ? { state: 'unavailable', reason: 'acceptance-store-unavailable' }
        : { state: 'read', decisions: ledger.decisions, locks: ledger.locks }
    },
    decide(request) {
      // The route rejects a blank reason with 400; the store repeats the rule so no other caller
      // (a future port, a test harness) can write a `returned` without one.
      if (request.outcome === 'returned' && request.reason.trim() === '') {
        return { state: 'refused', code: 'acceptance-reason-required' }
      }
      if (request.lock === true && (request.outcome !== 'accepted' || request.artifactVersion === null)) {
        return { state: 'refused', code: 'acceptance-invalid' }
      }
      const ledger = read()
      if (ledger === null) return { state: 'unavailable', reason: 'acceptance-store-unavailable' }
      if (ledger.locks.some((lock) => lock.matterRef === request.matterRef)) {
        return { state: 'refused', code: 'acceptance-locked' }
      }
      const decidedAt = deps.now()
      const decision: AcceptanceDecision = {
        decisionId: `acceptance-${deps.nextId()}`,
        matterRef: request.matterRef,
        outcome: request.outcome,
        reason: request.reason,
        artifactVersion: request.artifactVersion,
        decidedAt,
      }
      const lock = request.lock === true && request.artifactVersion !== null
        ? { matterRef: request.matterRef, artifactVersion: request.artifactVersion, lockedAt: decidedAt }
        : null
      const next: AcceptanceLedger = {
        decisions: [...ledger.decisions, decision],
        ...(lock === null ? { locks: ledger.locks } : { locks: [...ledger.locks, lock] }),
      }
      return write(next)
        ? { state: 'saved', decision, lock }
        : { state: 'unavailable', reason: 'acceptance-store-unavailable' }
    },
  }
}
