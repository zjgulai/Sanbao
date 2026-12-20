/**
 * TKT-F2-03 (ADR-0699): Durable pre-binding journal (`sessions/bindings.json.journal`) so a crash
 * between `session/create` and `bindings.json` commit never loses the Host session identity.
 */
import { existsSync, readFileSync } from 'node:fs'

import { isRecord } from '../../base/record.js'
import { readSessionBindings } from './session-bindings.js'

export type DurableBindingsWriter = (targetPath: string, value: unknown) => { readonly ok: boolean }

export function pendingSessionBindingsJournalPath(bindingsFile: string): string {
  return `${bindingsFile}.journal`
}

export function readPendingSessionBindingsJournal(bindingsFile: string): Record<string, string> {
  const journalFile = pendingSessionBindingsJournalPath(bindingsFile)
  if (!existsSync(journalFile)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(journalFile, 'utf8'))
    if (!isRecord(parsed)) return {}
    const entries: Record<string, string> = {}
    for (const [matterRef, sessionId] of Object.entries(parsed)) {
      if (matterRef !== '' && typeof sessionId === 'string' && sessionId !== '') {
        entries[matterRef] = sessionId
      }
    }
    return entries
  } catch {
    return {}
  }
}

/**
 * Replays any pre-bind journaled `matterRef -> sessionId` mappings written immediately after
 * `session/create` before `bindings.json` finished committing. Safe across process crashes:
 * only writes when `bindings.json` is readable or absent (never clobbers an unreadable table).
 */
export function reconcilePendingSessionBindingsWith(
  bindingsFile: string,
  writeDurableJson: DurableBindingsWriter,
  options?: { readonly now?: () => string },
): { readonly recoveredBindings: Readonly<Record<string, string>>; readonly pendingCount: number } {
  const journal = readPendingSessionBindingsJournal(bindingsFile)
  const journalKeys = Object.keys(journal)
  if (journalKeys.length === 0) return { recoveredBindings: {}, pendingCount: 0 }
  const read = readSessionBindings({
    bindingsFile,
    ...(options?.now === undefined ? {} : { archive: { now: options.now } }),
  })
  if (read.state === 'unreadable') {
    return { recoveredBindings: {}, pendingCount: journalKeys.length }
  }
  const current = read.state === 'read' ? read.bindings : {}
  const recovered: Record<string, string> = {}
  const merged: Record<string, string> = { ...current }
  for (const [matterRef, sessionId] of Object.entries(journal)) {
    if (merged[matterRef] === undefined) {
      merged[matterRef] = sessionId
      recovered[matterRef] = sessionId
    }
  }
  if (Object.keys(recovered).length > 0) {
    const written = writeDurableJson(bindingsFile, merged)
    if (!written.ok) {
      return { recoveredBindings: {}, pendingCount: journalKeys.length }
    }
  }
  writeDurableJson(pendingSessionBindingsJournalPath(bindingsFile), {})
  return { recoveredBindings: recovered, pendingCount: 0 }
}

export function createPendingBindingsJournalTracker(
  bindingsFile: string,
  writeDurableJson: DurableBindingsWriter,
) {
  const journalFile = pendingSessionBindingsJournalPath(bindingsFile)
  const unrecordedSessions = new Set<string>()
  const unrecordedSessionIds = new Map<string, string>()

  const hydrate = (): void => {
    const journal = readPendingSessionBindingsJournal(bindingsFile)
    if (Object.keys(journal).length === 0) return
    const existing = readSessionBindings({ bindingsFile })
    const committed = existing.state === 'read' ? existing.bindings : {}
    let dirty = false
    const remaining: Record<string, string> = {}
    for (const [matterRef, sessionId] of Object.entries(journal)) {
      if (committed[matterRef] !== undefined) {
        dirty = true
        continue
      }
      remaining[matterRef] = sessionId
      unrecordedSessionIds.set(matterRef, sessionId)
      unrecordedSessions.add(matterRef)
    }
    if (dirty) writeDurableJson(journalFile, remaining)
  }

  const persistEntry = (matterRef: string, sessionId: string): void => {
    const next = { ...readPendingSessionBindingsJournal(bindingsFile), [matterRef]: sessionId }
    writeDurableJson(journalFile, next)
  }

  const clearEntry = (matterRef: string): void => {
    const current = readPendingSessionBindingsJournal(bindingsFile)
    if (!(matterRef in current)) return
    const next: Record<string, string> = {}
    for (const [key, val] of Object.entries(current)) {
      if (key !== matterRef) next[key] = val
    }
    writeDurableJson(journalFile, next)
  }

  hydrate()
  return { unrecordedSessions, unrecordedSessionIds, persistEntry, clearEntry }
}
