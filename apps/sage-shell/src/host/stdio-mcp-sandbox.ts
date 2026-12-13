/**
 * Clean `stdio` Sandbox & Process-Group Pool (`StdioMcpSandbox`, MCP-HOST-02):
 * - Spawns with `shell: false`, `detached: true` (dedicated PGID), and resolved binary path.
 * - Minimal whitelist environment (`PATH`, `HOME`, `TMPDIR`, `LANG`, `PYTHONUTF8`) + connector
 *   explicitly declared decrypted env; NEVER spreads `process.env` and strips all `undefined`/`null` keys.
 * - Blocks sensitive `cwd` paths (`~/.ssh`, `~/Library/Keychains`, `~/.gnupg`, `~/.aws`, `~/.kube`, `/etc`, `/System`, `$SAGE_ROOT`).
 * - Strips ANSI codes & non-JSON banners from `stdout`, enforces max frame byte cap, scrubs
 *   secrets in `stderr` into a 200-line ring buffer, and kills entire PGID tree on close/timeout.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { realpathSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { DEFAULT_STDIO_HANDSHAKE_TIMEOUT_MS, type McpToolAnnotations } from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'
import { isUnderRoot } from '../profile/root-identity.js'
import type { RawMcpTool } from './universal-http-mcp-client.js'

const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/gu
const STDERR_RING_MAX_LINES = 200
const DEFAULT_MAX_FRAME_BYTES = 4 * 1024 * 1024

export interface StdioMcpSandboxOptions {
  readonly command: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly resolvedPath: string
  readonly homeDir?: string
  readonly tmpDir?: string
  readonly explicitEnv?: Readonly<Record<string, string | undefined | null>>
  readonly protectedRoots?: readonly string[]
  readonly secretValues?: readonly string[]
  readonly handshakeTimeoutMs?: number
  readonly maxFrameBytes?: number
  readonly killGraceMs?: number
}

export interface StdioMcpConnectInfo {
  readonly transportUsed: 'stdio'
  readonly protocolVersion: string | null
  readonly serverInfo?: { readonly name?: string; readonly version?: string }
  readonly handshakeMs: number
  readonly pid: number
}

export interface StdioMcpSandbox {
  connect(signal?: AbortSignal): Promise<StdioMcpConnectInfo>
  listTools(signal?: AbortSignal): Promise<readonly RawMcpTool[]>
  listResources(signal?: AbortSignal): Promise<readonly unknown[]>
  callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>
  getStderrDiagnostics(): readonly string[]
  getPid(): number | null
  close(): Promise<void>
}

function scrubStdioText(text: string, secretValues: readonly string[]): string {
  let out = text
  const candidates = new Set<string>()
  for (const secret of secretValues) {
    if (typeof secret !== 'string' || secret.length < 4) continue
    candidates.add(secret)
    candidates.add(encodeURIComponent(secret))
  }
  for (const secret of [...candidates].sort((a, b) => b.length - a.length)) {
    out = out.replaceAll(secret, '[REDACTED]')
  }
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/giu, '$1[REDACTED]')
  out = out.replace(/\b(?:sge_|mn_(?:live|test)_|sk-[A-Za-z0-9_-]{6,})\S*/gu, '[REDACTED]')
  return out
}

export function buildCleanStdioEnvironment(options: {
  readonly resolvedPath: string
  readonly homeDir: string
  readonly tmpDir: string
  readonly explicitEnv?: Readonly<Record<string, string | undefined | null>>
}): Record<string, string> {
  const cleanChildEnv: Record<string, string> = {
    PATH: options.resolvedPath,
    HOME: options.homeDir,
    TMPDIR: options.tmpDir,
    LANG: 'en_US.UTF-8',
    PYTHONUTF8: '1',
  }
  if (options.explicitEnv !== undefined) {
    for (const [key, val] of Object.entries(options.explicitEnv)) {
      if (val === undefined || val === null || typeof val !== 'string') {
        delete cleanChildEnv[key]
        continue
      }
      cleanChildEnv[key] = val
    }
  }
  return cleanChildEnv
}

export function assertSafeStdioCwd(
  rawCwd: string | undefined,
  options: { readonly homeDir: string; readonly tmpDir: string; readonly protectedRoots?: readonly string[] },
): string {
  const candidate = rawCwd !== undefined && rawCwd.trim() !== '' ? rawCwd.trim() : options.tmpDir
  let canonical: string
  try {
    canonical = realpathSync(candidate)
  } catch {
    throw new Error(`mcp-stdio-cwd-unresolvable: ${candidate}`)
  }
  let isDir = false
  try {
    isDir = statSync(canonical).isDirectory()
  } catch {
    isDir = false
  }
  if (!isDir) {
    throw new Error(`mcp-stdio-cwd-not-directory: ${canonical}`)
  }

  let canonicalHome = options.homeDir
  try {
    canonicalHome = realpathSync(options.homeDir)
  } catch {
    // Keep provided path when home directory does not exist in unit test
  }

  const forbiddenDirs = [
    join(canonicalHome, '.ssh'),
    join(canonicalHome, 'Library', 'Keychains'),
    join(canonicalHome, '.gnupg'),
    join(canonicalHome, '.aws'),
    join(canonicalHome, '.kube'),
    '/etc',
    '/private/etc',
    '/System',
    '/private/var/db',
  ]
  for (const forbidden of forbiddenDirs) {
    let canonicalForbidden = forbidden
    try {
      canonicalForbidden = realpathSync(forbidden)
    } catch {
      // Directory may not exist on this host
    }
    if (isUnderRoot(canonical, canonicalForbidden)) {
      throw new Error(`mcp-stdio-cwd-forbidden: ${canonical}`)
    }
  }

  for (const root of options.protectedRoots ?? []) {
    let canonicalRoot = root
    try {
      canonicalRoot = realpathSync(root)
    } catch {
      // Keep as-is
    }
    if (isUnderRoot(canonical, canonicalRoot)) {
      throw new Error(`mcp-stdio-cwd-protected-root: ${canonical}`)
    }
  }

  return canonical
}

function parseRawStdioTool(raw: unknown): RawMcpTool | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || raw.name.trim() === '') return null
  const description = typeof raw.description === 'string' ? raw.description : undefined
  const inputSchema = isRecord(raw.inputSchema) ? raw.inputSchema : undefined
  let annotations: McpToolAnnotations | undefined
  if (isRecord(raw.annotations)) {
    annotations = {
      ...(typeof raw.annotations.title === 'string' ? { title: raw.annotations.title } : {}),
      ...(typeof raw.annotations.readOnlyHint === 'boolean' ? { readOnlyHint: raw.annotations.readOnlyHint } : {}),
      ...(typeof raw.annotations.destructiveHint === 'boolean' ? { destructiveHint: raw.annotations.destructiveHint } : {}),
      ...(typeof raw.annotations.idempotentHint === 'boolean' ? { idempotentHint: raw.annotations.idempotentHint } : {}),
      ...(typeof raw.annotations.openWorldHint === 'boolean' ? { openWorldHint: raw.annotations.openWorldHint } : {}),
    }
  }
  return {
    name: raw.name.trim(),
    ...(description === undefined ? {} : { description }),
    ...(inputSchema === undefined ? {} : { inputSchema }),
    ...(annotations === undefined ? {} : { annotations }),
  }
}

export function createStdioMcpSandbox(options: StdioMcpSandboxOptions): StdioMcpSandbox {
  const home = options.homeDir ?? homedir()
  const tmp = options.tmpDir ?? tmpdir()
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_STDIO_HANDSHAKE_TIMEOUT_MS
  const maxFrameBytes = options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES
  const killGraceMs = options.killGraceMs ?? 800
  const secretValues = options.secretValues ?? []

  let child: ChildProcess | null = null
  let childExited = false
  let closing = false
  let nextRpcId = 1
  const stderrRing: string[] = []
  const pending = new Map<number, {
    readonly resolve: (val: unknown) => void
    readonly reject: (err: Error) => void
  }>()

  const pushStderrLine = (line: string): void => {
    const cleaned = scrubStdioText(line.replace(ANSI_ESCAPE_RE, '').trimEnd(), secretValues)
    if (cleaned === '') return
    stderrRing.push(cleaned)
    while (stderrRing.length > STDERR_RING_MAX_LINES) {
      stderrRing.shift()
    }
  }

  const failAllPending = (error: Error): void => {
    for (const waiter of pending.values()) {
      waiter.reject(error)
    }
    pending.clear()
  }

  const killProcessGroup = async (): Promise<void> => {
    const proc = child
    if (proc === null) return
    const pid = proc.pid
    if (pid === undefined || childExited) return

    const exitPromise = new Promise<void>((resolve) => {
      if (childExited) {
        resolve()
        return
      }
      proc.once('exit', () => resolve())
      proc.once('close', () => resolve())
    })

    const sendGroupSignal = (sig: NodeJS.Signals): void => {
      try {
        process.kill(-pid, sig)
      } catch {
        try {
          proc.kill(sig)
        } catch {
          // Process already exited
        }
      }
    }

    sendGroupSignal('SIGTERM')
    await Promise.race([
      exitPromise,
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, killGraceMs)
        timer.unref()
      }),
    ])

    if (!childExited) {
      sendGroupSignal('SIGKILL')
      await Promise.race([
        exitPromise,
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 400)
          timer.unref()
        }),
      ])
    }
  }

  const sendJsonRpc = (method: string, params: Record<string, unknown>, timeoutMs?: number, signal?: AbortSignal): Promise<unknown> => {
    if (child === null || child.stdin === null || childExited || closing) {
      return Promise.reject(new Error('mcp-stdio-not-running'))
    }
    const id = nextRpcId++
    const line = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`

    return new Promise<unknown>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        pending.delete(id)
        cleanup()
        if (child !== null && child.stdin !== null && !childExited) {
          try {
            child.stdin.write(`${JSON.stringify({
              jsonrpc: '2.0',
              method: 'notifications/cancelled',
              params: { requestId: id, reason: 'client-cancelled' },
            })}\n`)
          } catch {
            // Ignore write failures
          }
        }
        const err = new Error('The operation was aborted')
        err.name = 'AbortError'
        reject(err)
      }
      if (signal?.aborted) {
        onAbort()
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })

      if (timeoutMs !== undefined && timeoutMs > 0) {
        timer = setTimeout(() => {
          pending.delete(id)
          cleanup()
          reject(new Error(`mcp-stdio-timeout-${String(timeoutMs)}ms`))
        }, timeoutMs)
        timer.unref()
      }

      pending.set(id, {
        resolve: (val) => {
          cleanup()
          resolve(val)
        },
        reject: (err) => {
          cleanup()
          reject(err)
        },
      })

      try {
        child!.stdin!.write(line)
      } catch (err) {
        pending.delete(id)
        cleanup()
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  const sendNotification = (method: string, params: Record<string, unknown>): void => {
    if (child === null || child.stdin === null || childExited || closing) return
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
    } catch {
      // Ignore best-effort notification failure
    }
  }

  return {
    async connect(signal) {
      if (child !== null) {
        throw new Error('mcp-stdio-already-connected')
      }
      const startedAt = Date.now()
      const safeCwd = assertSafeStdioCwd(options.cwd, {
        homeDir: home,
        tmpDir: tmp,
        ...(options.protectedRoots === undefined ? {} : { protectedRoots: options.protectedRoots }),
      })
      const cleanEnvObj = buildCleanStdioEnvironment({
        resolvedPath: options.resolvedPath,
        homeDir: home,
        tmpDir: tmp,
        ...(options.explicitEnv === undefined ? {} : { explicitEnv: options.explicitEnv }),
      })

      const spawned = spawn(options.command, [...(options.args ?? [])], {
        cwd: safeCwd,
        env: cleanEnvObj,
        shell: false,
        detached: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      child = spawned
      childExited = false

      let stdoutBuf = Buffer.alloc(0)
      spawned.stdout?.on('data', (chunk: Buffer) => {
        stdoutBuf = stdoutBuf.byteLength === 0 ? chunk : Buffer.concat([stdoutBuf, chunk])
        if (stdoutBuf.byteLength > maxFrameBytes) {
          stdoutBuf = Buffer.alloc(0)
          failAllPending(new Error('mcp-stdio-frame-limit-exceeded'))
          void killProcessGroup()
          return
        }
        let newlineIdx = stdoutBuf.indexOf(0x0a)
        while (newlineIdx !== -1) {
          const rawLine = stdoutBuf.subarray(0, newlineIdx).toString('utf8')
          stdoutBuf = stdoutBuf.subarray(newlineIdx + 1)
          const stripped = rawLine.replace(ANSI_ESCAPE_RE, '').trim()
          if (stripped.startsWith('{')) {
            try {
              const parsed: unknown = JSON.parse(stripped)
              if (isRecord(parsed) && typeof parsed.id === 'number') {
                const waiter = pending.get(parsed.id)
                if (waiter !== undefined) {
                  pending.delete(parsed.id)
                  if (isRecord(parsed.error)) {
                    waiter.reject(new Error(typeof parsed.error.message === 'string' ? parsed.error.message : 'mcp-stdio-rpc-error'))
                  } else {
                    waiter.resolve(parsed.result)
                  }
                }
              }
            } catch {
              // Ignore non-JSON banner or malformed diagnostic line
            }
          }
          newlineIdx = stdoutBuf.indexOf(0x0a)
        }
      })

      let stderrPartial = ''
      spawned.stderr?.setEncoding('utf8')
      spawned.stderr?.on('data', (chunk: string) => {
        stderrPartial += chunk
        const lines = stderrPartial.split('\n')
        stderrPartial = lines.pop() ?? ''
        for (const line of lines) pushStderrLine(line)
      })
      spawned.stderr?.on('end', () => {
        if (stderrPartial !== '') {
          pushStderrLine(stderrPartial)
          stderrPartial = ''
        }
      })

      spawned.on('error', (err) => {
        childExited = true
        failAllPending(err instanceof Error ? err : new Error(String(err)))
      })
      spawned.on('exit', (code, sig) => {
        childExited = true
        failAllPending(new Error(`mcp-stdio-exited: code=${String(code)} signal=${String(sig)}`))
      })

      try {
        const initRes = await sendJsonRpc('initialize', {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'sage-desktop-host', version: '0.2.7' },
        }, handshakeTimeoutMs, signal)
        sendNotification('notifications/initialized', {})
        const initObj = isRecord(initRes) ? initRes : {}
        const protocolVersion = typeof initObj.protocolVersion === 'string' ? initObj.protocolVersion : '2025-03-26'
        const serverInfo = isRecord(initObj.serverInfo)
          ? {
            ...(typeof initObj.serverInfo.name === 'string' ? { name: initObj.serverInfo.name } : {}),
            ...(typeof initObj.serverInfo.version === 'string' ? { version: initObj.serverInfo.version } : {}),
          }
          : undefined
        return {
          transportUsed: 'stdio',
          protocolVersion,
          ...(serverInfo === undefined ? {} : { serverInfo }),
          handshakeMs: Math.max(0, Date.now() - startedAt),
          pid: spawned.pid ?? -1,
        }
      } catch (err) {
        await killProcessGroup()
        throw err
      }
    },

    async listTools(signal) {
      const res = await sendJsonRpc('tools/list', {}, undefined, signal)
      if (!isRecord(res) || !Array.isArray(res.tools)) return []
      return res.tools
        .map(parseRawStdioTool)
        .filter((tool): tool is RawMcpTool => tool !== null)
    },

    async listResources(signal) {
      try {
        const res = await sendJsonRpc('resources/list', {}, undefined, signal)
        if (!isRecord(res) || !Array.isArray(res.resources)) return []
        return res.resources
      } catch {
        return []
      }
    },

    async callTool(name, args, signal) {
      return sendJsonRpc('tools/call', { name, arguments: args }, undefined, signal)
    },

    getStderrDiagnostics() {
      return [...stderrRing]
    },

    getPid() {
      return child?.pid ?? null
    },

    async close() {
      closing = true
      failAllPending(new Error('mcp-stdio-closed'))
      await killProcessGroup()
      child = null
    },
  }
}
