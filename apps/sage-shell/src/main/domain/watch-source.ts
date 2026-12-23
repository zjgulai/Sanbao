/**
 * T9 / Wave B: the filesystem-watch Source — the second Source instance of the
 * domain layer (the first is the automation timer in automation-scheduler.ts).
 *
 * Why a main-side watcher instead of the mounted fs-observation feed:
 * `workspaceFiles/changes` only opens against a **live session** bound to the
 * root (`resolveFileScope`), and the `fs/observed` clues it replays come from
 * instrumented tool writes — the OS is not watched. A domain watch must fire on
 * files dropped by anything (including before any Session exists), so the
 * Source owns a plain `fs.watch` over device-declared directories. That is a
 * deliberate deviation from the design note's "不新建 watcher" — the mounted
 * pathway cannot see the event class this Source exists for.
 *
 * Read position (superagent: the Source holds it, a restart never replays):
 * a sealed snapshot at `<root>/domain/watch-state.v1` records each watcher's
 * last-seen `{relpath: 'mtimeMs:size'}`. On arm:
 *  - no snapshot → the current listing IS the baseline; nothing fires (a first
 *    boot cannot mint Tickets for files that predate the rule),
 *  - snapshot present → diff against the current listing; files added or
 *    changed while the app was down are unread events and fire exactly once
 *    (the event id carries the version, so a re-diff is a domain duplicate,
 *    never a second Ticket).
 *
 * `fs.watch` is armed non-recursive on each directory (direct entries only —
 * the same depth the harness's own WorkspaceChangeFeed watches). Rules live in
 * `<root>/domain/watch-sources.json` (plain JSON, `sage.domain.watch.v1`) and
 * are read at arm time; `reload()` re-reads them after rule mutations, so edits
 * apply without restarting the app.
 */
import { existsSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from 'node:fs'
import { writeAtomicBytes0600, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type { DomainTrigger } from './types.js'
import { expandAdoptablePath, nullableString, type AdoptablePathOptions } from './declaration-fields.js'

import { createDeviceSealer, readSealedDocument } from '../matter/draft-store.js'
import { isRecord } from '../../base/record.js'

const RULES_VERSION = 'sage.domain.watch.v1'
const STATE_VERSION = 'sage.domain.watch-state.v1'
const MAX_FILE_BYTES = 256 * 1024
/** Collapse fs.watch's event burst into one diff pass. */
const DEBOUNCE_MS = 250

/** One declared watch rule — the Source instance's declaration AND the Mandate
 *  executor facts it hands to every Trigger it mints. */
export interface DomainWatchRule {
  readonly watchId: string
  /** Human-facing label for the Panel card (falls back to watchId). */
  readonly name: string | null
  /** Absolute directory to watch (direct entries only). */
  readonly directory: string
  /** The Mandate instruction prefix; the changed file's path is appended. */
  readonly instruction: string
  /** Executor binding: session cwd + expert preset. Either may be null — the
   *  dispatch port answers executor-unbound rather than guessing. */
  readonly workspaceRoot: string | null
  readonly expertRef: string | null
  /** Optional session-binding key; dispatch derives `domain:fs-watch:<id>` when null. */
  readonly matterRef: string | null
  /** E2E-04: absent means enabled; explicit `false` disarms this rule without deleting it. */
  readonly enabled?: boolean
  /** Opt-in headless automation: dispatch immediately on trigger without manual ticket click. */
  readonly autoDispatch?: boolean
}

export interface DomainWatchStatusEntry {
  readonly watchId: string
  readonly directory: string
  readonly armed: boolean
  readonly reason: string | null
}

export interface DomainWatchSource {
  readonly start: () => void
  readonly stop: () => void
  readonly reload: () => void
  readonly status: () => readonly DomainWatchStatusEntry[]
}

export interface DomainWatchSourceDeps {
  readonly rulesFile: string
  readonly stateFile: string
  readonly ingest: (trigger: DomainTrigger) => void
  readonly now: () => string
  readonly randomKey: () => Buffer
}

const bounded = (value: unknown, max = 512): value is string =>
  typeof value === 'string' && value !== '' && value.length <= max

type WatchRulesDocumentRead =
  | { readonly state: 'absent' }
  | { readonly state: 'unreadable' }
  | { readonly state: 'read'; readonly rules: readonly DomainWatchRule[] }

function parseWatchRule(entry: unknown, options?: AdoptablePathOptions): DomainWatchRule | null {
  if (!isRecord(entry)) return null
  const { watchId, name, directory, instruction, workspaceRoot, expertRef, matterRef, enabled, autoDispatch } = entry
  if (!bounded(watchId, 128) || !/^[a-z0-9][a-z0-9-]*$/u.test(watchId)) return null
  if (name !== undefined && name !== null && !bounded(name, 200)) return null
  const expandedDirectory = expandAdoptablePath(directory, options)
  if (expandedDirectory === null) return null
  if (typeof instruction !== 'string' || instruction.length > 4000) return null
  if (!nullableString(workspaceRoot, 4096) || !nullableString(expertRef, 256) || !nullableString(matterRef, 256)) return null
  const expandedWorkspaceRoot = workspaceRoot === null ? null : expandAdoptablePath(workspaceRoot, options)
  if (workspaceRoot !== null && expandedWorkspaceRoot === null) return null
  if (enabled !== undefined && typeof enabled !== 'boolean') return null
  if (autoDispatch !== undefined && typeof autoDispatch !== 'boolean') return null
  return {
    watchId,
    name: typeof name === 'string' ? name : null,
    directory: expandedDirectory,
    instruction,
    workspaceRoot: expandedWorkspaceRoot,
    expertRef,
    matterRef,
    ...(typeof enabled === 'boolean' ? { enabled } : {}),
    ...(typeof autoDispatch === 'boolean' ? { autoDispatch } : {}),
  }
}

function readWatchRulesDocument(rulesFile: string): WatchRulesDocumentRead {
  let value: unknown
  try {
    if (!existsSync(rulesFile)) return { state: 'absent' }
    if (statSync(rulesFile).size > MAX_FILE_BYTES) return { state: 'unreadable' }
    value = JSON.parse(readFileSync(rulesFile, 'utf8'))
  } catch {
    return { state: 'unreadable' }
  }
  if (!isRecord(value) || value.version !== RULES_VERSION || !Array.isArray(value.rules)) return { state: 'unreadable' }
  const rules: DomainWatchRule[] = []
  const seen = new Set<string>()
  for (const entry of value.rules) {
    const parsed = parseWatchRule(entry)
    if (parsed === null || seen.has(parsed.watchId)) return { state: 'unreadable' }
    seen.add(parsed.watchId)
    rules.push(parsed)
  }
  return { state: 'read', rules }
}

/** Rules are a device-local config: plain JSON. An unreadable or invalid document
 *  returns an empty rule set — the Source reports it honestly through `status`
 *  rather than watching something undeclared. */
export function loadDomainWatchRules(rulesFile: string): readonly DomainWatchRule[] {
  const doc = readWatchRulesDocument(rulesFile)
  return doc.state === 'read' ? doc.rules : []
}

function writeWatchRulesDocument(rulesFile: string, rules: readonly DomainWatchRule[]): boolean {
  return writeAtomicJson0600(rulesFile, { version: RULES_VERSION, rules }).ok
}

export function upsertDomainWatchRule(rulesFile: string, rule: DomainWatchRule): boolean {
  const parsed = parseWatchRule(rule)
  if (parsed === null) return false
  const doc = readWatchRulesDocument(rulesFile)
  if (doc.state === 'unreadable') return false
  const existing = doc.state === 'read' ? doc.rules : []
  const merged = [...existing.filter((r) => r.watchId !== parsed.watchId), parsed]
  return writeWatchRulesDocument(rulesFile, merged)
}

export function toggleDomainWatchRule(rulesFile: string, watchId: string, enabled: boolean): boolean {
  const doc = readWatchRulesDocument(rulesFile)
  if (doc.state !== 'read') return false
  if (!doc.rules.some((r) => r.watchId === watchId)) return false
  const next = doc.rules.map((r) => (r.watchId === watchId ? { ...r, enabled } : r))
  return writeWatchRulesDocument(rulesFile, next)
}

export function removeDomainWatchRule(rulesFile: string, watchId: string): boolean {
  const doc = readWatchRulesDocument(rulesFile)
  if (doc.state === 'unreadable') return false
  if (doc.state !== 'read' || !doc.rules.some((r) => r.watchId === watchId)) return true
  return writeWatchRulesDocument(rulesFile, doc.rules.filter((r) => r.watchId !== watchId))
}

/** One directory listing entry's version token — mtime+size is the Source's own
 *  freshness fact (never parsed, only compared). */
interface WatchEntryMap { readonly [relpath: string]: string }

interface WatchSnapshot {
  readonly entries: WatchEntryMap
  readonly armedAt: string
}

interface WatchStateDocument {
  readonly watchers: Record<string, WatchSnapshot>
}

function listDirectFiles(directory: string): WatchEntryMap | null {
  let names: string[]
  try {
    names = readdirSync(directory)
  } catch {
    return null
  }
  const entries: Record<string, string> = {}
  for (const name of names) {
    if (name.startsWith('.')) continue
    const absolute = join(directory, name)
    try {
      const stat = statSync(absolute)
      if (!stat.isFile()) continue
      entries[name] = `${String(stat.mtimeMs)}:${String(stat.size)}`
    } catch {
      continue
    }
  }
  return entries
}

export function createDomainWatchSource(deps: DomainWatchSourceDeps): DomainWatchSource {
  const stateDirectory = join(deps.stateFile, '..')
  const sealer = createDeviceSealer({
    keyFile: join(stateDirectory, '.device-key'),
    directory: stateDirectory,
    randomKey: deps.randomKey,
  })
  const watchers = new Map<string, FSWatcher>()
  const pending = new Map<string, ReturnType<typeof setTimeout>>()
  const statuses: DomainWatchStatusEntry[] = []

  const readState = (): WatchStateDocument => {
    const opened = readSealedDocument(deps.stateFile, sealer, STATE_VERSION, MAX_FILE_BYTES)
    if (opened === 'absent' || opened === null || !isRecord(opened.watchers)) return { watchers: {} }
    const watchers: Record<string, WatchSnapshot> = {}
    for (const [watchId, raw] of Object.entries(opened.watchers)) {
      if (!isRecord(raw) || !isRecord(raw.entries)) return { watchers: {} }
      const entries: Record<string, string> = {}
      for (const [relpath, version] of Object.entries(raw.entries)) {
        if (typeof relpath !== 'string' || typeof version !== 'string') return { watchers: {} }
        entries[relpath] = version
      }
      watchers[watchId] = { entries, armedAt: typeof raw.armedAt === 'string' ? raw.armedAt : '' }
    }
    return { watchers }
  }

  const writeState = (document: WatchStateDocument): boolean => {
    try {
      return writeAtomicBytes0600(deps.stateFile, sealer.seal({ schemaVersion: STATE_VERSION, ...document })).ok
    } catch {
      return false
    }
  }

  /** Diff `current` against the watcher's persisted position, fire one Trigger
   *  per added/changed file, then commit the new position. Deletions are not
   *  work requests — they only move the position forward. */
  const diff = (rule: DomainWatchRule, state: WatchStateDocument): void => {
    const current = listDirectFiles(rule.directory)
    if (current === null) {
      const entry = statuses.find((item) => item.watchId === rule.watchId)
      if (entry !== undefined) {
        // Status entries are frozen reads of one rule's arm state; a post-arm
        // list failure flips the armed fact by name, never silently.
        statuses.splice(statuses.indexOf(entry), 1, { ...entry, armed: false, reason: 'watch-directory-unreadable' })
      }
      return
    }
    const snapshot = state.watchers[rule.watchId]
    if (snapshot === undefined) {
      // First arm: the listing is the baseline — pre-existing files are not events.
      state.watchers[rule.watchId] = { entries: { ...current }, armedAt: deps.now() }
      writeState(state)
      return
    }
    const changed: readonly string[] = Object.keys(current).filter(
      (relpath) => snapshot.entries[relpath] !== current[relpath],
    ).sort()
    if (changed.length === 0) {
      // Deletions still move the position forward so a recreate reads as new.
      const removed = Object.keys(snapshot.entries).some((relpath) => !(relpath in current))
      if (removed) {
        state.watchers[rule.watchId] = { entries: { ...current }, armedAt: snapshot.armedAt }
        writeState(state)
      }
      return
    }
    for (const relpath of changed) {
      const version = current[relpath]
      const absolute = join(rule.directory, relpath)
      deps.ingest({
        sourceId: `fs-watch:${rule.watchId}`,
        // The version token is the event identity: a rewrite of the same file is
        // a new event, an unchanged file is the same event — a domain duplicate.
        sourceEventId: `${relpath}#${version ?? ''}`,
        threadKey: `watch:${rule.watchId}`,
        occurredAt: deps.now(),
        summary: `${rule.name ?? `监听 ${rule.watchId}`}：新文件 ${relpath}`,
        instruction: `${rule.instruction}\n\n触发文件：${absolute}`,
        scope: {
          kind: 'fs-watch',
          watchId: rule.watchId,
          directory: rule.directory,
          matterRef: rule.matterRef,
          workspaceRoot: rule.workspaceRoot,
          expertRef: rule.expertRef,
        },
        ...(rule.autoDispatch === true ? { autoDispatch: true } : {}),
        payload: { watchId: rule.watchId, relPath: relpath, absolutePath: absolute, fileVersion: version ?? '' },
      })
    }
    state.watchers[rule.watchId] = { entries: { ...current }, armedAt: snapshot.armedAt }
    writeState(state)
  }

  const scheduleDiff = (rule: DomainWatchRule, state: WatchStateDocument): void => {
    const existing = pending.get(rule.watchId)
    if (existing !== undefined) clearTimeout(existing)
    pending.set(rule.watchId, setTimeout(() => {
      pending.delete(rule.watchId)
      diff(rule, state)
    }, DEBOUNCE_MS))
  }

  const start = (): void => {
    statuses.length = 0
    const rules = loadDomainWatchRules(deps.rulesFile)
    const state = readState()
    for (const rule of rules) {
      if (rule.enabled === false) {
        statuses.push({ watchId: rule.watchId, directory: rule.directory, armed: false, reason: 'watch-disabled' })
        continue
      }
      // Path containment: a rule may only watch directories under itself —
      // resolve() above already dropped `..`; a symlinked directory is the
      // user's own declared fact, same contract as workspace adoption.
      if (!existsSync(rule.directory) || !statSync(rule.directory).isDirectory()) {
        statuses.push({ watchId: rule.watchId, directory: rule.directory, armed: false, reason: 'watch-directory-missing' })
        continue
      }
      // Arm position first: a file dropped between diff and watch-open is seen
      // by the NEXT event's diff (its version differs from the snapshot).
      diff(rule, state)
      try {
        const watcher = watch(rule.directory, { persistent: false }, () => scheduleDiff(rule, state))
        watcher.on('error', () => {
          const entry = statuses.find((item) => item.watchId === rule.watchId)
          if (entry !== undefined) {
            statuses.splice(statuses.indexOf(entry), 1, { ...entry, armed: false, reason: 'watch-error' })
          }
        })
        watchers.set(rule.watchId, watcher)
        statuses.push({ watchId: rule.watchId, directory: rule.directory, armed: true, reason: null })
      } catch {
        statuses.push({ watchId: rule.watchId, directory: rule.directory, armed: false, reason: 'watch-unsupported' })
      }
    }
  }

  const stop = (): void => {
    for (const timer of pending.values()) clearTimeout(timer)
    pending.clear()
    for (const watcher of watchers.values()) watcher.close()
    watchers.clear()
  }

  return {
    start,
    stop,
    reload() {
      stop()
      start()
    },
    status: () => [...statuses],
  }
}
