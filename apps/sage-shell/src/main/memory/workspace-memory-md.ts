import { closeSync, constants, lstatSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'

const { O_NOFOLLOW, O_RDONLY } = constants
export const WORKSPACE_MEMORY_FILENAME = 'MEMORY.md'
export const MAX_WORKSPACE_MEMORY_BYTES = 65_536
const MAX_PROMPT_INJECT_CHARS = 3_600
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })

export type WorkspaceMemoryReadOutcome =
  | { readonly state: 'absent' }
  | { readonly state: 'read'; readonly content: string }
  | { readonly state: 'unavailable'; readonly code: 'workspace-memory-invalid' | 'workspace-memory-too-large' | 'workspace-memory-symlink' | 'workspace-memory-unreadable' }

export interface WorkspaceMemoryRuleEntry {
  readonly section?: string
  readonly rule: string
}

export type WorkspaceMemoryWriteOutcome =
  | { readonly state: 'saved'; readonly added: number; readonly skippedDuplicates: number }
  | { readonly state: 'refused'; readonly code: 'workspace-memory-invalid' | 'workspace-memory-too-large' | 'workspace-memory-symlink' | 'workspace-memory-write-failed' }

function isValidWorkspaceRoot(workspaceRoot: string): boolean {
  if (typeof workspaceRoot !== 'string' || workspaceRoot.trim() === '' || !isAbsolute(workspaceRoot)) return false
  try {
    const st = lstatSync(workspaceRoot)
    return !st.isSymbolicLink() && st.isDirectory()
  } catch {
    return false
  }
}

function resolveMemoryTargetFile(workspaceRoot: string): { readonly path: string; readonly symlinkRefused: boolean } {
  const dotSageDir = join(workspaceRoot, '.sage')
  try {
    const dirSt = lstatSync(dotSageDir)
    if (dirSt.isSymbolicLink()) return { path: join(dotSageDir, WORKSPACE_MEMORY_FILENAME), symlinkRefused: true }
    if (dirSt.isDirectory()) {
      const dotSageMem = join(dotSageDir, WORKSPACE_MEMORY_FILENAME)
      try {
        const memSt = lstatSync(dotSageMem)
        if (memSt.isSymbolicLink()) return { path: dotSageMem, symlinkRefused: true }
        return { path: dotSageMem, symlinkRefused: false }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return { path: join(workspaceRoot, WORKSPACE_MEMORY_FILENAME), symlinkRefused: false }
        }
      }
    }
  } catch {
    // `.sage` absent — fall back to workspace root `MEMORY.md`
  }
  return { path: join(workspaceRoot, WORKSPACE_MEMORY_FILENAME), symlinkRefused: false }
}

export function readWorkspaceMemoryMd(workspaceRoot: string): WorkspaceMemoryReadOutcome {
  if (!isValidWorkspaceRoot(workspaceRoot)) return { state: 'unavailable', code: 'workspace-memory-invalid' }
  const resolvedTarget = resolveMemoryTargetFile(workspaceRoot)
  if (resolvedTarget.symlinkRefused) return { state: 'unavailable', code: 'workspace-memory-symlink' }
  const target = resolvedTarget.path
  let st
  try {
    st = lstatSync(target)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'absent' }
      : { state: 'unavailable', code: 'workspace-memory-unreadable' }
  }
  if (st.isSymbolicLink()) return { state: 'unavailable', code: 'workspace-memory-symlink' }
  if (!st.isFile()) return { state: 'unavailable', code: 'workspace-memory-unreadable' }
  if (st.size > MAX_WORKSPACE_MEMORY_BYTES) return { state: 'unavailable', code: 'workspace-memory-too-large' }
  if (st.size === 0) return { state: 'absent' }
  try {
    const fd = openSync(target, O_RDONLY | O_NOFOLLOW)
    try {
      const bytes = readFileSync(fd)
      const decoded = UTF8_FATAL.decode(bytes).replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').trim()
      return decoded === '' ? { state: 'absent' } : { state: 'read', content: decoded }
    } finally {
      closeSync(fd)
    }
  } catch {
    return { state: 'unavailable', code: 'workspace-memory-unreadable' }
  }
}

export function boundWorkspaceMemoryForPrompt(content: string): string {
  return content.trim().slice(0, MAX_PROMPT_INJECT_CHARS)
}

function normalizeRuleKey(text: string): string {
  return text
    .replace(/^[-*•\d.)\s]+/u, '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()
}

export function promoteRulesToWorkspaceMemoryMd(
  workspaceRoot: string,
  entries: readonly WorkspaceMemoryRuleEntry[],
): WorkspaceMemoryWriteOutcome {
  if (!isValidWorkspaceRoot(workspaceRoot)) return { state: 'refused', code: 'workspace-memory-invalid' }
  const read = readWorkspaceMemoryMd(workspaceRoot)
  if (read.state === 'unavailable') {
    return { state: 'refused', code: read.code === 'workspace-memory-unreadable' ? 'workspace-memory-write-failed' : read.code }
  }
  const existingBody = read.state === 'read' ? read.content : '# Workspace Memory'
  const seenKeys = new Set(
    existingBody
      .split('\n')
      .map(normalizeRuleKey)
      .filter((key) => key.length >= 4),
  )

  const linesToAppend: string[] = []
  let currentSectionHeader = ''
  let skippedDuplicates = 0
  for (const entry of entries) {
    const cleanRule = entry.rule.replace(/\s+/gu, ' ').trim()
    const key = normalizeRuleKey(cleanRule)
    if (cleanRule.length < 4 || key.length < 4) continue
    if (seenKeys.has(key)) {
      skippedDuplicates += 1
      continue
    }
    seenKeys.add(key)
    const section = entry.section?.trim() ?? ''
    if (section !== '' && section !== currentSectionHeader && !existingBody.includes(`## ${section}`)) {
      linesToAppend.push('', `## ${section}`)
      currentSectionHeader = section
    }
    linesToAppend.push(`- ${cleanRule}`)
  }

  if (linesToAppend.length === 0) {
    return { state: 'saved', added: 0, skippedDuplicates }
  }
  const nextText = `${existingBody.replace(/\s+$/u, '')}\n${linesToAppend.join('\n')}\n`
  if (Buffer.byteLength(nextText, 'utf8') > MAX_WORKSPACE_MEMORY_BYTES) {
    return { state: 'refused', code: 'workspace-memory-too-large' }
  }
  const writtenTarget = resolveMemoryTargetFile(workspaceRoot)
  if (writtenTarget.symlinkRefused) return { state: 'refused', code: 'workspace-memory-symlink' }
  const written = writeAtomicBytes0600(writtenTarget.path, nextText)
  if (!written.ok) return { state: 'refused', code: 'workspace-memory-write-failed' }
  const added = linesToAppend.filter((l) => l.startsWith('- ')).length
  return { state: 'saved', added, skippedDuplicates }
}

export type WorkspaceMemoryRetractOutcome =
  | { readonly state: 'saved'; readonly removed: number }
  | { readonly state: 'refused'; readonly code: 'workspace-memory-invalid' | 'workspace-memory-symlink' | 'workspace-memory-write-failed' }

/**
 * Physically remove a distilled/promoted rule from workspace `MEMORY.md` (or `.sage/MEMORY.md`)
 * so subsequent fresh turns inject zero residue of the retracted memory.
 */
export function retractRuleFromWorkspaceMemoryMd(
  workspaceRoot: string,
  targetRule: string,
): WorkspaceMemoryRetractOutcome {
  if (!isValidWorkspaceRoot(workspaceRoot)) return { state: 'refused', code: 'workspace-memory-invalid' }
  const targetKey = normalizeRuleKey(targetRule)
  if (targetKey.length < 4) return { state: 'saved', removed: 0 }
  const read = readWorkspaceMemoryMd(workspaceRoot)
  if (read.state === 'absent') return { state: 'saved', removed: 0 }
  if (read.state === 'unavailable') {
    return {
      state: 'refused',
      code: read.code === 'workspace-memory-symlink' ? 'workspace-memory-symlink' : 'workspace-memory-write-failed',
    }
  }
  const targetFile = resolveMemoryTargetFile(workspaceRoot)
  if (targetFile.symlinkRefused) return { state: 'refused', code: 'workspace-memory-symlink' }

  let removed = 0
  const keptLines: string[] = []
  for (const line of read.content.split('\n')) {
    const trimmed = line.trim()
    if (/^[-*•]\s+/u.test(trimmed) && normalizeRuleKey(trimmed) === targetKey) {
      removed += 1
      continue
    }
    keptLines.push(line)
  }
  if (removed === 0) return { state: 'saved', removed: 0 }

  const hasRemainingRules = keptLines.some((line) => /^[-*•]\s+\S/u.test(line.trim()))
  if (!hasRemainingRules) {
    try {
      rmSync(targetFile.path, { force: true })
      return { state: 'saved', removed }
    } catch {
      return { state: 'refused', code: 'workspace-memory-write-failed' }
    }
  }

  const nextText = `${keptLines.join('\n').replace(/\s+$/u, '')}\n`
  const written = writeAtomicBytes0600(targetFile.path, nextText)
  if (!written.ok) return { state: 'refused', code: 'workspace-memory-write-failed' }
  return { state: 'saved', removed }
}

const DEFAULT_ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000
const ORPHAN_SESSION_PREFIX_RE = /^(?:side-|internal-|kickoff-|suggest-|distill-)/iu

/**
 * Clean up stale side-chat / internal helper session files under `$DSH_HOME/sessions`
 * older than `maxAgeMs` (default 24h) without following symlinks.
 */
export function cleanupOrphanSideSessions(
  dshHome: string,
  options?: { readonly maxAgeMs?: number; readonly nowMs?: number },
): { readonly scanned: number; readonly removed: number } {
  if (typeof dshHome !== 'string' || dshHome.trim() === '' || !isAbsolute(dshHome)) {
    return { scanned: 0, removed: 0 }
  }
  const sessionsDir = join(dshHome, 'sessions')
  let dirSt
  try {
    dirSt = lstatSync(sessionsDir)
  } catch {
    return { scanned: 0, removed: 0 }
  }
  if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) return { scanned: 0, removed: 0 }
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_ORPHAN_MAX_AGE_MS
  const nowMs = options?.nowMs ?? Date.now()
  let entries
  try {
    entries = readdirSync(sessionsDir, { withFileTypes: true })
  } catch {
    return { scanned: 0, removed: 0 }
  }
  let scanned = 0
  let removed = 0
  for (const entry of entries) {
    scanned += 1
    if (!ORPHAN_SESSION_PREFIX_RE.test(entry.name)) continue
    const fullPath = join(sessionsDir, entry.name)
    try {
      const st = lstatSync(fullPath)
      if (st.isSymbolicLink()) continue
      if (nowMs - st.mtimeMs < maxAgeMs) continue
      rmSync(fullPath, { recursive: st.isDirectory(), force: true })
      removed += 1
    } catch {
      // Ignore concurrent deletion / permission races.
    }
  }
  return { scanned, removed }
}
