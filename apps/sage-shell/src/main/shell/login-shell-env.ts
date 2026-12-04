/**
 * S01: Non-interactive login-shell PATH inheritance for GUI launches (macOS Finder / Dock, Linux desktop).
 *
 * When a user double-clicks `Sage.app` in Finder, launchd hands Electron a minimal PATH
 * (`/usr/bin:/bin:/usr/sbin:/sbin`). User-installed CLIs (`/opt/homebrew/bin`, `~/.local/bin`,
 * `~/.cargo/bin`, nvm, fnm, uv) are missing, so stdio MCP servers (`npx`, `uvx`, `python3`) and
 * agent bash tools fail with `ENOENT`.
 *
 * Contract:
 * - Skipped on Windows (`win32`) and when `SAGE_SKIP_LOGIN_SHELL === '1'`.
 * - Bounded by a strict wall-clock timeout (default 1500 ms); a slow/hanging rc file kills the
 *   probe and falls back cleanly to the parent's `PATH`.
 * - Wrapped in explicit start/end sentinels so MOTD banners, conda greetings or prompt hooks in
 *   `.zshrc` / `.bashrc` cannot corrupt `PATH`.
 * - Only valid absolute directory entries (`/...`, no NUL/control bytes) are merged ahead of the
 *   ambient `PATH`, deduplicated in first-seen order.
 */

import { spawn } from 'node:child_process'

export const LOGIN_SHELL_TIMEOUT_MS = 1_500
const SENTINEL_START = '__SAGE_LOGIN_PATH_START__'
const SENTINEL_END = '__SAGE_LOGIN_PATH_END__'
const SAFE_SHELL_BINARY = /^\/[A-Za-z0-9._/-]+$/u
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/u

export type LoginShellProbeRunner = (input: {
  readonly shell: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string | undefined>>
  readonly timeoutMs: number
}) => Promise<string | null>

export interface LoginShellPathResult {
  readonly path: string | undefined
  readonly source: 'skipped' | 'inherited' | 'fallback'
  readonly reason?: string
}

function isCleanAbsolutePosixDir(entry: string): boolean {
  return entry.startsWith('/') && entry.length <= 1024 && !CONTROL_CHAR.test(entry)
}

/** Merge login-shell entries ahead of ambient entries, keeping only clean absolute directories. */
export function mergePosixPaths(loginPath: string, ambientPath: string | undefined): string | undefined {
  const seen = new Set<string>()
  const merged: string[] = []
  const push = (raw: string | undefined): void => {
    if (raw === undefined) return
    for (const part of raw.split(':')) {
      const trimmed = part.trim()
      if (trimmed === '' || !isCleanAbsolutePosixDir(trimmed) || seen.has(trimmed)) continue
      seen.add(trimmed)
      merged.push(trimmed)
    }
  }
  push(loginPath)
  push(ambientPath)
  return merged.length === 0 ? ambientPath : merged.join(':')
}

/** Extract the exact substring framed by the last start/end sentinel pair. */
export function extractSentinelPath(stdout: string): string | null {
  const start = stdout.lastIndexOf(SENTINEL_START)
  if (start === -1) return null
  const contentStart = start + SENTINEL_START.length
  const end = stdout.indexOf(SENTINEL_END, contentStart)
  if (end === -1) return null
  return stdout.slice(contentStart, end)
}

const defaultRunner: LoginShellProbeRunner = ({ shell, args, env, timeoutMs }) =>
  new Promise<string | null>((resolve) => {
    let settled = false
    let stdout = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (value: string | null): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(value)
    }
    let child
    try {
      child = spawn(shell, [...args], {
        env: { ...env, TERM: 'dumb', DEBIAN_FRONTEND: 'noninteractive' },
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    } catch {
      finish(null)
      return
    }
    timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      finish(null)
    }, timeoutMs)
    timer.unref()
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < 65_536) stdout += chunk
    })
    child.on('error', () => finish(null))
    child.on('close', (code) => {
      finish(code === 0 || stdout.includes(SENTINEL_END) ? stdout : null)
    })
  })

export async function resolveLoginShellPath(input: {
  readonly platform?: NodeJS.Platform
  readonly env: Readonly<Record<string, string | undefined>>
  readonly timeoutMs?: number
  readonly runProbe?: LoginShellProbeRunner
}): Promise<LoginShellPathResult> {
  const platform = input.platform ?? process.platform
  if (platform === 'win32' || input.env.SAGE_SKIP_LOGIN_SHELL === '1') {
    return { path: input.env.PATH, source: 'skipped' }
  }
  const candidateShell = input.env.SHELL
  const shell = candidateShell !== undefined && SAFE_SHELL_BINARY.test(candidateShell)
    ? candidateShell
    : (platform === 'darwin' ? '/bin/zsh' : '/bin/sh')
  const command = `printf '${SENTINEL_START}%s${SENTINEL_END}' "$PATH"`
  const run = input.runProbe ?? defaultRunner
  const stdout = await run({
    shell,
    args: ['-ilc', command],
    env: input.env,
    timeoutMs: input.timeoutMs ?? LOGIN_SHELL_TIMEOUT_MS,
  })
  if (stdout === null) {
    return { path: input.env.PATH, source: 'fallback', reason: 'probe-failed-or-timed-out' }
  }
  const extracted = extractSentinelPath(stdout)
  if (extracted === null) {
    return { path: input.env.PATH, source: 'fallback', reason: 'sentinel-missing' }
  }
  const merged = mergePosixPaths(extracted, input.env.PATH)
  if (merged === undefined || merged === '') {
    return { path: input.env.PATH, source: 'fallback', reason: 'empty-login-path' }
  }
  return { path: merged, source: 'inherited' }
}
