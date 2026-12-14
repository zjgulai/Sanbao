/**
 * Contained workspace writeback draft materializer for `open_workspace_writeback`.
 *
 * Writes relative draft files inside a verified, non-symlink workspace root using
 * `O_NOFOLLOW | O_CREAT | O_WRONLY | O_TRUNC` at mode `0600`. When a destination path
 * already exists on disk, writes to `<stem>.draft<ext>` so pre-existing user files are
 * never silently overwritten.
 */
import { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, realpathSync, writeSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const { O_CREAT, O_NOFOLLOW, O_TRUNC, O_WRONLY } = constants
const MAX_DRAFT_BYTES = 256 * 1024

export type MaterializeWritebackOutcome =
  | { readonly ok: true; readonly writtenPath: string; readonly bytesWritten: number }
  | { readonly ok: false; readonly code: 'session-workspace-unavailable' | 'workspace-path-outside-root' | 'writeback-symlink-refused' | 'workspace-write-too-large' | 'workspace-write-failed' }

function isSafeNoSymlinkChain(rootCanonical: string, targetAbs: string): boolean {
  const rel = relative(rootCanonical, targetAbs)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return false
  const segments = rel.split(/[\\/]/u).filter((s) => s !== '')
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) return false
  let cur = rootCanonical
  for (let i = 0; i < segments.length; i += 1) {
    cur = join(cur, segments[i]!)
    if (!existsSync(cur)) continue
    try {
      const st = lstatSync(cur)
      if (st.isSymbolicLink()) return false
      if (i < segments.length - 1 && !st.isDirectory()) return false
      if (i === segments.length - 1 && !st.isFile()) return false
    } catch {
      return false
    }
  }
  return true
}

function nonClobberingDraftPath(rootCanonical: string, requestedRel: string): string | null {
  const candidate = resolve(rootCanonical, requestedRel)
  const rel = relative(rootCanonical, candidate)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
  if (!existsSync(candidate)) return candidate
  const dir = dirname(candidate)
  const ext = extname(candidate)
  const stem = basename(candidate, ext)
  const withDraft = ext !== '' ? join(dir, `${stem}.draft${ext}`) : join(dir, `${stem}.draft.md`)
  if (!existsSync(withDraft)) return withDraft
  return join(dir, `${stem}.draft-${Date.now()}${ext || '.md'}`)
}

export function materializeWorkspaceWritebackDraft(input: {
  readonly workspaceRoot: string
  readonly relativePath?: string
  readonly content: string
}): MaterializeWritebackOutcome {
  if (typeof input.workspaceRoot !== 'string' || !isAbsolute(input.workspaceRoot)) {
    return { ok: false, code: 'session-workspace-unavailable' }
  }
  let rootSt
  let rootCanonical: string
  try {
    rootSt = lstatSync(input.workspaceRoot)
    if (rootSt.isSymbolicLink() || !rootSt.isDirectory()) {
      return { ok: false, code: 'session-workspace-unavailable' }
    }
    rootCanonical = realpathSync(input.workspaceRoot)
  } catch {
    return { ok: false, code: 'session-workspace-unavailable' }
  }
  const byteLength = Buffer.byteLength(input.content, 'utf8')
  if (byteLength === 0 || byteLength > MAX_DRAFT_BYTES) {
    return { ok: false, code: 'workspace-write-too-large' }
  }

  const rawRel = typeof input.relativePath === 'string' && input.relativePath.trim() !== ''
    ? input.relativePath.trim()
    : `.sage/writebacks/writeback-${Date.now()}.md`
  const resolvedRel = isAbsolute(rawRel) ? relative(rootCanonical, rawRel) : rawRel
  if (resolvedRel === '' || resolvedRel.startsWith('..') || isAbsolute(resolvedRel)) {
    return { ok: false, code: 'workspace-path-outside-root' }
  }
  const targetAbs = nonClobberingDraftPath(rootCanonical, resolvedRel)
  if (targetAbs === null || !targetAbs.startsWith(rootCanonical + sep)) {
    return { ok: false, code: 'workspace-path-outside-root' }
  }
  if (!isSafeNoSymlinkChain(rootCanonical, targetAbs)) {
    return { ok: false, code: 'writeback-symlink-refused' }
  }

  try {
    mkdirSync(dirname(targetAbs), { recursive: true, mode: 0o700 })
    if (!isSafeNoSymlinkChain(rootCanonical, targetAbs)) {
      return { ok: false, code: 'writeback-symlink-refused' }
    }
    const fd = openSync(targetAbs, O_CREAT | O_WRONLY | O_TRUNC | O_NOFOLLOW, 0o600)
    try {
      writeSync(fd, input.content, undefined, 'utf8')
    } finally {
      closeSync(fd)
    }
    return { ok: true, writtenPath: targetAbs, bytesWritten: byteLength }
  } catch {
    return { ok: false, code: 'workspace-write-failed' }
  }
}
