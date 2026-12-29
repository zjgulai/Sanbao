/**
 * Clean `stdio` Sandbox & Process-Group Pool (`StdioMcpSandbox`, `MCP-HOST-02` & `SAGE-W1-03`, `ADR-0666`):
 * - Spawns with `shell: false`, `detached: true` (dedicated PGID), and resolved binary path.
 * - Minimal whitelist environment (`PATH`, `HOME`, `TMPDIR`, `LANG`, `PYTHONUTF8`, fixed
 *   `NODE_OPTIONS: '--use-system-ca'`, optional read-only `SSL_CERT_FILE`), rejecting user
 *   `explicitEnv.NODE_OPTIONS` / `LD_PRELOAD` / `DYLD_*` injection (`ERR_DANGEROUS_ENV_FORBIDDEN`).
 * - Lossless multi-chunk UTF-8 Chinese `stdout` line decoding via `StringDecoder('utf8')`,
 *   up to 64 startup non-`{` banner lines stripped, `16MB` max frame cap, `2500ms` PGID grace kill,
 *   and lazy spawn + `10m` `.unref()`ed idle child reaper with transparent reconnect.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { realpathSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

import { DEFAULT_STDIO_HANDSHAKE_TIMEOUT_MS, type McpToolAnnotations } from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'
import { createRedactingRingLogger } from '../base/redacting-ring-logger.js'
import { safeJsonParse } from '../base/safe-json.js'
import { isUnderRoot } from '../profile/root-identity.js'
import type { RawMcpTool } from './universal-http-mcp-client.js'

const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/gu
const STDERR_RING_MAX_LINES = 200
export const DEFAULT_MAX_FRAME_BYTES = 16 * 1024 * 1024
export const DEFAULT_STDIO_KILL_GRACE_MS = 2_500
export const DEFAULT_STDIO_IDLE_TIMEOUT_MS = 10 * 60 * 1_000
const MAX_STARTUP_BANNER_LINES = 64

const FORBIDDEN_ENV_OVERRIDE_RE =
  /^(?:NODE_OPTIONS|ELECTRON_RUN_AS_NODE|PYTHONPATH|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_[A-Z0-9_]*)$/iu

export interface StdioMcpSandboxOptions {
  readonly command: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly resolvedPath: string
  readonly homeDir?: string
  readonly tmpDir?: string
  readonly sslCertFile?: string
  readonly explicitEnv?: Readonly<Record<string, string | undefined | null>>
  /** Sage-owned Electron binary rows (command === process.execPath) need Node mode set
   *  explicitly; generic explicitEnv overrides stay forbidden. */
  readonly electronRunAsNode?: boolean
  readonly protectedRoots?: readonly string[]
  readonly secretValues?: readonly string[]
  readonly handshakeTimeoutMs?: number
  readonly maxFrameBytes?: number
  readonly killGraceMs?: number
  readonly idleTimeoutMs?: number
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

export function buildCleanStdioEnvironment(options: {
  readonly resolvedPath: string
  readonly homeDir: string
  readonly tmpDir: string
  readonly sslCertFile?: string
  readonly explicitEnv?: Readonly<Record<string, string | undefined | null>>
  readonly electronRunAsNode?: boolean
}): Record<string, string> {
  const cleanChildEnv: Record<string, string> = {
    PATH: options.resolvedPath,
    HOME: options.homeDir,
    TMPDIR: options.tmpDir,
    LANG: 'en_US.UTF-8',
    PYTHONUTF8: '1',
    NODE_OPTIONS: '--use-system-ca',
  }

  if (options.explicitEnv !== undefined) {
    for (const [rawKey, val] of Object.entries(options.explicitEnv)) {
      const key = rawKey.trim()
      if (key === '') continue
      if (val === undefined || val === null || typeof val !== 'string') {
        if (!FORBIDDEN_ENV_OVERRIDE_RE.test(key) && key.toUpperCase() !== 'SSL_CERT_FILE') {
          delete cleanChildEnv[key]
        }
        continue
      }
      if (FORBIDDEN_ENV_OVERRIDE_RE.test(key)) {
        throw new Error(`ERR_DANGEROUS_ENV_FORBIDDEN: explicitEnv cannot override ${key}`)
      }
      if (key.toUpperCase() === 'SSL_CERT_FILE' && options.sslCertFile !== undefined) {
        throw new Error('ERR_DANGEROUS_ENV_FORBIDDEN: explicitEnv cannot override host sslCertFile')
      }
      cleanChildEnv[key] = val
    }
  }

  // Enforce immutable system-CA, host-configured SSL_CERT_FILE, and loopback NO_PROXY lock.
  cleanChildEnv.NODE_OPTIONS = '--use-system-ca'
  const mergedNoProxy = [...new Set([...`${cleanChildEnv.NO_PROXY ?? ''},${cleanChildEnv.no_proxy ?? ''}`.split(',').map((s) => s.trim()).filter(Boolean), '127.0.0.1', 'localhost', '::1'])].join(',')
  cleanChildEnv.NO_PROXY = mergedNoProxy
  cleanChildEnv.no_proxy = mergedNoProxy
  if (options.electronRunAsNode === true) {
    cleanChildEnv.ELECTRON_RUN_AS_NODE = '1'
  }
  if (options.sslCertFile !== undefined && options.sslCertFile.trim() !== '') {
    cleanChildEnv.SSL_CERT_FILE = options.sslCertFile.trim()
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
  const killGraceMs = options.killGraceMs ?? DEFAULT_STDIO_KILL_GRACE_MS
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_STDIO_IDLE_TIMEOUT_MS
  const stderrLogger = createRedactingRingLogger({
    capacity: STDERR_RING_MAX_LINES,
    knownSecrets: options.secretValues ?? [],
  })

  let child: ChildProcess | null = null
  let childExited = false
  let permanentlyClosed = false
  let connectInFlight: Promise<StdioMcpConnectInfo> | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  let nextRpcId = 1
  const pending = new Map<number, {
    readonly resolve: (val: unknown) => void
    readonly reject: (err: Error) => void
  }>()

  const clearIdleTimer = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
  }

  const pushStderrLine = (line: string): void => {
    const cleaned = line.replace(ANSI_ESCAPE_RE, '').trimEnd()
    if (cleaned === '') return
    stderrLogger.append(cleaned)
  }

  const failAllPending = (error: Error): void => {
    for (const waiter of pending.values()) {
      waiter.reject(error)
    }
    pending.clear()
  }

  const killProcessGroup = async (procToKill: ChildProcess | null = child): Promise<void> => {
    const proc = procToKill
    if (proc === null) return
    const pid = proc.pid
    if (pid === undefined || proc.exitCode !== null || proc.signalCode !== null) return

    const exitPromise = new Promise<void>((resolve) => {
      if (proc.exitCode !== null || proc.signalCode !== null) {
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

    const stillRunning = (() => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    })()

    if (stillRunning) {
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

  const touchIdleTimer = (): void => {
    clearIdleTimer()
    if (permanentlyClosed || idleTimeoutMs <= 0 || child === null || childExited) return
    idleTimer = setTimeout(() => {
      if (pending.size > 0) {
        touchIdleTimer()
        return
      }
      const idleProc = child
      child = null
      childExited = true
      void killProcessGroup(idleProc)
    }, idleTimeoutMs)
    idleTimer.unref()
  }

  const sendJsonRpcRaw = (
    method: string,
    params: Record<string, unknown>,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    if (child === null || child.stdin === null || childExited || permanentlyClosed) {
      return Promise.reject(new Error('mcp-stdio-not-running'))
    }
    const activeChild = child
    const id = nextRpcId++
    const line = `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`

    return new Promise<unknown>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const cleanup = (): void => {
        if (timer !== undefined) clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        touchIdleTimer()
      }
      const onAbort = (): void => {
        pending.delete(id)
        cleanup()
        if (activeChild.stdin !== null && !childExited) {
          try {
            activeChild.stdin.write(`${JSON.stringify({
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
        activeChild.stdin!.write(line)
      } catch (err) {
        pending.delete(id)
        cleanup()
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  const sendNotification = (method: string, params: Record<string, unknown>): void => {
    if (child === null || child.stdin === null || childExited || permanentlyClosed) return
    try {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`)
    } catch {
      // Ignore best-effort notification failure
    }
  }

  const spawnAndHandshake = async (signal?: AbortSignal): Promise<StdioMcpConnectInfo> => {
    if (permanentlyClosed) {
      throw new Error('mcp-stdio-closed')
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
      ...(options.sslCertFile === undefined ? {} : { sslCertFile: options.sslCertFile }),
      ...(options.explicitEnv === undefined ? {} : { explicitEnv: options.explicitEnv }),
      ...(options.electronRunAsNode === undefined ? {} : { electronRunAsNode: options.electronRunAsNode }),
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

    const stdoutDecoder = new StringDecoder('utf8')
    let stdoutTextBuf = ''
    let bufferedBytes = 0
    let sawFirstJsonFrame = false
    let startupBannerLines = 0

    const handleDecodedChunk = (decoded: string): void => {
      if (decoded === '') return
      stdoutTextBuf += decoded
      let newlineIdx = stdoutTextBuf.indexOf('\n')
      while (newlineIdx !== -1) {
        const rawLine = stdoutTextBuf.slice(0, newlineIdx)
        stdoutTextBuf = stdoutTextBuf.slice(newlineIdx + 1)
        bufferedBytes = Buffer.byteLength(stdoutTextBuf, 'utf8')
        const stripped = rawLine.replace(/\r$/u, '').replace(ANSI_ESCAPE_RE, '').trim()
        if (stripped === '') {
          newlineIdx = stdoutTextBuf.indexOf('\n')
          continue
        }
        if (stripped.startsWith('{')) {
          const parsedOutcome = safeJsonParse(stripped)
          if (parsedOutcome.ok && isRecord(parsedOutcome.value)) {
            sawFirstJsonFrame = true
            const parsed = parsedOutcome.value
            if (typeof parsed.id === 'number') {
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
          }
        } else if (!sawFirstJsonFrame) {
          startupBannerLines += 1
          if (startupBannerLines > MAX_STARTUP_BANNER_LINES) {
            stdoutTextBuf = ''
            bufferedBytes = 0
            failAllPending(new Error('mcp-stdio-banner-limit-exceeded'))
            void killProcessGroup(spawned)
            return
          }
        }
        newlineIdx = stdoutTextBuf.indexOf('\n')
      }
    }

    spawned.stdout?.on('data', (chunk: Buffer) => {
      bufferedBytes += chunk.byteLength
      if (bufferedBytes > maxFrameBytes) {
        stdoutTextBuf = ''
        bufferedBytes = 0
        failAllPending(new Error('mcp-stdio-frame-limit-exceeded'))
        void killProcessGroup(spawned)
        return
      }
      handleDecodedChunk(stdoutDecoder.write(chunk))
    })
    spawned.stdout?.on('end', () => {
      handleDecodedChunk(stdoutDecoder.end())
    })

    const stderrDecoder = new StringDecoder('utf8')
    let stderrPartial = ''
    spawned.stderr?.on('data', (chunk: Buffer) => {
      stderrPartial += stderrDecoder.write(chunk)
      const lines = stderrPartial.split('\n')
      stderrPartial = lines.pop() ?? ''
      for (const line of lines) pushStderrLine(line)
    })
    spawned.stderr?.on('end', () => {
      stderrPartial += stderrDecoder.end()
      if (stderrPartial !== '') {
        pushStderrLine(stderrPartial)
        stderrPartial = ''
      }
    })

    spawned.on('error', (err) => {
      if (child === spawned) {
        childExited = true
        child = null
        clearIdleTimer()
        failAllPending(err instanceof Error ? err : new Error(String(err)))
      }
    })
    spawned.on('exit', (code, sig) => {
      if (child === spawned) {
        childExited = true
        child = null
        clearIdleTimer()
        failAllPending(new Error(`mcp-stdio-exited: code=${String(code)} signal=${String(sig)}`))
      }
    })

    try {
      const initRes = await sendJsonRpcRaw('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'sage-desktop-host', version: '0.2.7' },
      }, handshakeTimeoutMs, signal)
      sendNotification('notifications/initialized', {})
      touchIdleTimer()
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
      clearIdleTimer()
      child = null
      childExited = true
      await killProcessGroup(spawned)
      throw err
    }
  }

  const ensureConnected = async (signal?: AbortSignal): Promise<StdioMcpConnectInfo> => {
    if (permanentlyClosed) throw new Error('mcp-stdio-closed')
    if (child !== null && !childExited) {
      touchIdleTimer()
      return {
        transportUsed: 'stdio',
        protocolVersion: '2025-03-26',
        handshakeMs: 0,
        pid: child.pid ?? -1,
      }
    }
    if (connectInFlight !== null) {
      return connectInFlight
    }
    connectInFlight = spawnAndHandshake(signal).finally(() => {
      connectInFlight = null
    })
    return connectInFlight
  }

  return {
    async connect(signal) {
      if (child !== null && !childExited) {
        throw new Error('mcp-stdio-already-connected')
      }
      return ensureConnected(signal)
    },

    async listTools(signal) {
      await ensureConnected(signal)
      const res = await sendJsonRpcRaw('tools/list', {}, undefined, signal)
      if (!isRecord(res) || !Array.isArray(res.tools)) return []
      return res.tools
        .map(parseRawStdioTool)
        .filter((tool): tool is RawMcpTool => tool !== null)
    },

    async listResources(signal) {
      try {
        await ensureConnected(signal)
        const res = await sendJsonRpcRaw('resources/list', {}, undefined, signal)
        if (!isRecord(res) || !Array.isArray(res.resources)) return []
        return res.resources
      } catch {
        return []
      }
    },

    async callTool(name, args, signal) {
      await ensureConnected(signal)
      return sendJsonRpcRaw('tools/call', { name, arguments: args }, undefined, signal)
    },

    getStderrDiagnostics() {
      return stderrLogger.lines()
    },

    getPid() {
      return child !== null && !childExited ? (child.pid ?? null) : null
    },

    async close() {
      permanentlyClosed = true
      clearIdleTimer()
      const activeProc = child
      child = null
      failAllPending(new Error('mcp-stdio-closed'))
      await killProcessGroup(activeProc)
      childExited = true
    },
  }
}
