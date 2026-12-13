import { closeSync, constants, lstatSync, openSync, readFileSync } from 'node:fs'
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

export function readWorkspaceMemoryMd(workspaceRoot: string): WorkspaceMemoryReadOutcome {
  if (!isValidWorkspaceRoot(workspaceRoot)) return { state: 'unavailable', code: 'workspace-memory-invalid' }
  const target = join(workspaceRoot, WORKSPACE_MEMORY_FILENAME)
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
  const written = writeAtomicBytes0600(join(workspaceRoot, WORKSPACE_MEMORY_FILENAME), nextText)
  if (!written.ok) return { state: 'refused', code: 'workspace-memory-write-failed' }
  const added = linesToAppend.filter((l) => l.startsWith('- ')).length
  return { state: 'saved', added, skippedDuplicates }
}
