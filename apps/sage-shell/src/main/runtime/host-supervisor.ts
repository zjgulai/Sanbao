/**
 * SANBAO-06: Host process supervision — unexpected-exit auto-restart with exponential backoff,
 * root-lock/generation revalidation before every restart, startup `readyTimeout`, and a deadline
 * for ordinary HTTP `fetch` calls.
 *
 * Keeps `ShellHostProcess` single-epoch and terminal-by-design (an epoch can never be reused);
 * the supervisor owns creating a fresh `ShellHostProcess` per epoch and swaps it atomically.
 */
import { readFileSync } from 'node:fs'

import { parseRootLockHolder } from '../../profile/bundled-profile.js'
import { hostEntryPath } from '../../profile/layout.js'
import { generationProfileDir, readActiveProfilePointer, type SagePaths } from '../../profile/paths.js'
import { rootLockPath } from '../shell/root-lock.js'
import type { HostStopFacts, ManagedStop } from '../shell/host-stop.js'
import {
  BridgeCallError,
  ShellHostProcess,
  type HostReady,
  type ShellHostRuntimeSnapshot,
  type ShellHostUnavailableReason,
} from './host-process.js'
import type { HostRuntime } from './runtime.js'
import { createHostWatchdog, type D97WatchdogController, type D97WatchdogStatus } from './host-watchdog.js'

export const DEFAULT_HOST_READY_TIMEOUT_MS = 30_000
export const DEFAULT_HOST_FETCH_DEADLINE_MS = 60_000
export const DEFAULT_HOST_RESTART_BASE_DELAY_MS = 500
export const DEFAULT_HOST_RESTART_MAX_DELAY_MS = 30_000

export type HostSupervisorRevalidation =
  | { readonly ok: true; readonly runtime?: HostRuntime }
  | { readonly ok: false; readonly code: string }

export type HostSupervisorState = 'idle' | 'starting' | 'running' | 'restarting' | 'stopped' | 'refused'

export interface HostSupervisorStatus {
  readonly state: HostSupervisorState
  readonly epoch: number
  readonly restartAttempts: number
  readonly lastRestartDelayMs: number | null
  readonly lastErrorCode: string | null
  readonly runtime: HostRuntime
}

export interface HostSupervisorOptions {
  readonly paths: SagePaths
  readonly runtime: HostRuntime
  readonly createHost?: (runtime: HostRuntime) => ShellHostProcess
  readonly revalidate?: (input: {
    readonly paths: SagePaths
    readonly runtime: HostRuntime
  }) => Promise<HostSupervisorRevalidation> | HostSupervisorRevalidation
  readonly readyTimeoutMs?: number
  readonly fetchDeadlineMs?: number
  readonly restartBaseDelayMs?: number
  readonly restartMaxDelayMs?: number
  readonly restartDelaysMs?: readonly number[]
  readonly maxRestartAttempts?: number
  readonly onHostRecovered?: (message: string) => void
  readonly onHostRestartExhausted?: (code: string) => void
  readonly onLog?: (line: string) => void
}

function unrefTimer(timer: ReturnType<typeof setTimeout> | undefined): void {
  ;(timer as { unref?: () => void } | undefined)?.unref?.()
}

/** Verify the root lock is still owned by this main process and re-read the active profile
 *  generation/pointer. A newer generation updates the runtime profileDir/entry so the restarted
 *  Host boots the current epoch instead of a stale one. */
export async function defaultRevalidateHostRestart(input: {
  readonly paths: SagePaths
  readonly runtime: HostRuntime
  readonly rootPid?: number
}): Promise<HostSupervisorRevalidation> {
  const expectedPid = input.rootPid ?? process.pid
  let rawLock: string
  try {
    rawLock = readFileSync(rootLockPath(input.paths.root), 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'root-lock-missing' : 'root-lock-unreadable'
    return { ok: false, code }
  }
  const holder = parseRootLockHolder(rawLock)
  if (holder === null) return { ok: false, code: 'root-lock-record-invalid' }
  if (holder.pid !== expectedPid) return { ok: false, code: 'root-lock-not-owned' }

  let pointer: Awaited<ReturnType<typeof readActiveProfilePointer>>
  try {
    pointer = await readActiveProfilePointer(input.paths)
  } catch {
    return { ok: false, code: 'profile-generation-unreadable' }
  }
  if (pointer === null) return { ok: false, code: 'profile-generation-missing' }
  if (
    pointer.generation === input.runtime.expectedProfileGeneration
    && pointer.manifestSha256 === input.runtime.expectedManifestSha256
  ) {
    return { ok: true, runtime: input.runtime }
  }
  const profileDir = generationProfileDir(input.paths, pointer.generation)
  return {
    ok: true,
    runtime: {
      ...input.runtime,
      profileDir,
      entry: hostEntryPath(profileDir),
      expectedProfileGeneration: pointer.generation,
      expectedManifestSha256: pointer.manifestSha256,
    },
  }
}

export class HostSupervisor {
  private readonly paths: SagePaths
  private readonly createHost: (runtime: HostRuntime) => ShellHostProcess
  private readonly revalidate: NonNullable<HostSupervisorOptions['revalidate']>
  private readonly readyTimeoutMs: number
  private readonly fetchDeadlineMs: number
  private readonly restartBaseDelayMs: number
  private readonly restartMaxDelayMs: number
  private readonly restartDelaysMs: readonly number[] | undefined
  private readonly maxRestartAttempts: number | undefined
  private readonly onHostRecovered: ((message: string) => void) | undefined
  private readonly onHostRestartExhausted: ((code: string) => void) | undefined
  private readonly onLog: (line: string) => void
  private readonly watchdog: D97WatchdogController

  private runtime: HostRuntime
  private current: ShellHostProcess | undefined
  private attemptingHost: ShellHostProcess | undefined
  private detachUnavailable: (() => void) | undefined
  private pendingCredentials: Record<string, string> | null = null
  private startedPromise: Promise<HostReady> | undefined
  private readyOnce = false
  private stopping = false
  private state: HostSupervisorState = 'idle'
  private epoch = 0
  private restartAttempts = 0
  private lastRestartDelayMs: number | null = null
  private lastErrorCode: string | null = null
  private restartTimer: ReturnType<typeof setTimeout> | undefined
  private restartInFlight = false
  private readonly waiters: Array<{
    readonly resolve: (host: ShellHostProcess) => void
    readonly reject: (error: Error) => void
  }> = []

  constructor(options: HostSupervisorOptions) {
    this.paths = options.paths
    this.runtime = options.runtime
    this.createHost = options.createHost ?? ((runtime) => new ShellHostProcess(runtime))
    this.revalidate = options.revalidate
      ?? ((input) => defaultRevalidateHostRestart(input))
    this.readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_HOST_READY_TIMEOUT_MS
    this.fetchDeadlineMs = options.fetchDeadlineMs ?? DEFAULT_HOST_FETCH_DEADLINE_MS
    this.restartBaseDelayMs = options.restartBaseDelayMs ?? DEFAULT_HOST_RESTART_BASE_DELAY_MS
    this.restartMaxDelayMs = options.restartMaxDelayMs ?? DEFAULT_HOST_RESTART_MAX_DELAY_MS
    this.restartDelaysMs = options.restartDelaysMs
    this.maxRestartAttempts = options.maxRestartAttempts
    this.onHostRecovered = options.onHostRecovered
    this.onHostRestartExhausted = options.onHostRestartExhausted
    this.onLog = options.onLog ?? (() => undefined)
    this.watchdog = createHostWatchdog({
      restartHost: async () => true,
      ...(options.restartDelaysMs === undefined ? {} : { delaysMs: options.restartDelaysMs }),
      ...(options.maxRestartAttempts === undefined ? {} : { maxAttempts: options.maxRestartAttempts }),
      onRecovered: (message) => {
        this.onLog(`sage shell: ${message}`)
        this.onHostRecovered?.(message)
      },
    })
  }

  readWatchdogStatus(): D97WatchdogStatus {
    return this.watchdog.status()
  }

  readStatus(): HostSupervisorStatus {
    return Object.freeze({
      state: this.state,
      epoch: this.epoch,
      restartAttempts: this.restartAttempts,
      lastRestartDelayMs: this.lastRestartDelayMs,
      lastErrorCode: this.lastErrorCode,
      runtime: this.runtime,
    })
  }

  readSnapshot(): ShellHostRuntimeSnapshot {
    if (this.current !== undefined) return this.current.readSnapshot()
    return Object.freeze({
      kind: 'unavailable',
      bootId: 'host-supervisor',
      runtimeGeneration: this.epoch,
      reason: this.stopping || this.state === 'stopped'
        ? 'stopped'
        : this.state === 'refused'
          ? 'fatal'
          : this.state === 'idle' || this.state === 'starting'
            ? 'not-ready'
            : 'exit',
    })
  }

  readRuntimeEffective(): unknown {
    return this.current?.readRuntimeEffective()
  }

  readStopFacts(timedOut = false): HostStopFacts {
    return this.current?.readStopFacts(timedOut)
      ?? { exited: true, exitCode: 0, signal: null, timedOut }
  }

  stageBootCredentials(entries: Readonly<Record<string, string>>): number {
    const valid: Record<string, string> = {}
    let count = 0
    for (const [name, value] of Object.entries(entries)) {
      if (name === '' || typeof value !== 'string' || value === '') continue
      valid[name] = value
      count += 1
    }
    this.pendingCredentials = count > 0 ? valid : null
    if (this.current !== undefined) return this.current.stageBootCredentials(entries)
    return count
  }

  async start(): Promise<HostReady> {
    if (this.stopping) throw new BridgeCallError('host-stopped', 'sage shell: host supervisor is stopped')
    if (this.startedPromise !== undefined) return this.startedPromise
    this.startedPromise = this.startInitial()
    return this.startedPromise
  }

  async fetch(request: Request): Promise<Response> {
    const host = await this.ensureActiveHost()
    const controller = new AbortController()
    const onRequestAbort = (): void => { controller.abort(request.signal.reason) }
    request.signal.addEventListener('abort', onRequestAbort, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeoutError = new BridgeCallError(
      'host-fetch-timeout',
      `sage shell: host fetch exceeded ${String(this.fetchDeadlineMs)}ms`,
    )
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(timeoutError)
        reject(timeoutError)
      }, this.fetchDeadlineMs)
      unrefTimer(timer)
    })
    try {
      const init: RequestInit & { readonly duplex?: 'half' } = {
        signal: controller.signal,
        ...(request.body !== null ? { duplex: 'half' } : {}),
      }
      const delegated = host.fetch(new Request(request, init))
      return await Promise.race([delegated, timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      request.signal.removeEventListener('abort', onRequestAbort)
    }
  }

  async bridgeCall(endpoint: string, payload: readonly unknown[] = []): Promise<unknown> {
    const host = await this.ensureActiveHost()
    return host.bridgeCall(endpoint, payload)
  }

  async bridgeStream(endpoint: string, payload: readonly unknown[], onFrame: (frame: unknown) => void): Promise<unknown> {
    const host = await this.ensureActiveHost()
    return host.bridgeStream(endpoint, payload, onFrame)
  }

  async stop(): Promise<void> {
    this.beginStop()
    const host = this.current
    const attempting = this.attemptingHost
    this.current = undefined
    this.attemptingHost = undefined
    this.detachUnavailable?.()
    this.detachUnavailable = undefined
    if (attempting !== undefined && attempting !== host) {
      void attempting.stop().catch(() => undefined)
    }
    if (host === undefined) return
    await host.stop()
  }

  async stopWithFacts(budgetMs = 12_000): Promise<ManagedStop> {
    this.beginStop()
    const host = this.current
    this.current = undefined
    this.detachUnavailable?.()
    this.detachUnavailable = undefined
    if (host === undefined) return { state: 'stopped' }
    try {
      return await host.stopWithFacts(budgetMs)
    } finally {
      this.attemptingHost = undefined
    }
  }

  private async startInitial(): Promise<HostReady> {
    this.state = 'starting'
    const host = this.spawnHost(this.runtime)
    try {
      const ready = await this.awaitReady(host)
      if (this.stopping) {
        void host.stop().catch(() => undefined)
        throw new BridgeCallError('host-stopped', 'sage shell: host supervisor stopped during startup')
      }
      this.readyOnce = true
      this.state = 'running'
      this.restartAttempts = 0
      this.lastErrorCode = null
      return ready
    } catch (error) {
      this.dropHost(host)
      void host.stop().catch(() => undefined)
      this.lastErrorCode = error instanceof BridgeCallError ? error.code : 'host-start-failed'
      this.state = this.stopping ? 'stopped' : 'idle'
      throw error
    }
  }

  private spawnHost(runtime: HostRuntime): ShellHostProcess {
    const host = this.createHost(runtime)
    this.current = host
    this.epoch += 1
    this.detachUnavailable?.()
    this.detachUnavailable = host.onUnavailable((reason) => { this.handleUnavailable(host, reason) })
    if (this.pendingCredentials !== null) host.stageBootCredentials(this.pendingCredentials)
    return host
  }

  private dropHost(host: ShellHostProcess | undefined): void {
    if (host === undefined || this.current !== host) return
    this.detachUnavailable?.()
    this.detachUnavailable = undefined
    this.current = undefined
  }

  private handleUnavailable(host: ShellHostProcess, reason: ShellHostUnavailableReason): void {
    if (host !== this.current) return
    if (this.stopping || reason === 'stopped') return
    this.dropHost(host)
    if (!this.readyOnce) {
      this.lastErrorCode = reason
      return
    }
    // A host marked unavailable (e.g. runtime-invalidated) may still hold its child process;
    // make sure it cannot linger beside the replacement epoch.
    void host.stop().catch(() => undefined)
    this.lastErrorCode = reason
    this.scheduleRestart()
  }

  private async awaitReady(host: ShellHostProcess): Promise<HostReady> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new BridgeCallError(
          'host-ready-timeout',
          `sage shell: host did not become ready within ${String(this.readyTimeoutMs)}ms`,
        ))
      }, this.readyTimeoutMs)
      unrefTimer(timer)
    })
    try {
      return await Promise.race([host.start(), timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  private scheduleRestart(): void {
    if (this.stopping || !this.readyOnce) return
    if (this.restartTimer !== undefined || this.restartInFlight) return
    if (this.maxRestartAttempts !== undefined && this.restartAttempts >= this.maxRestartAttempts) {
      this.refuseRestart('host-restart-exhausted')
      return
    }
    const attempt = this.restartAttempts + 1
    this.restartAttempts = attempt
    const delay = this.restartDelaysMs !== undefined && this.restartDelaysMs.length > 0
      ? this.restartDelaysMs[Math.min(attempt - 1, this.restartDelaysMs.length - 1)]!
      : Math.min(
          this.restartBaseDelayMs * 2 ** (attempt - 1),
          this.restartMaxDelayMs,
        )
    this.lastRestartDelayMs = delay
    this.state = 'restarting'
    this.onLog(`sage shell: host restart scheduled in ${String(delay)}ms (attempt ${String(attempt)})`)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined
      void this.attemptRestart()
    }, delay)
    unrefTimer(this.restartTimer)
  }

  private refuseRestart(code: string): void {
    this.state = 'refused'
    this.lastErrorCode = code
    this.onLog(`sage shell: host restart refused (${code})`)
    this.onHostRestartExhausted?.(code)
    this.rejectWaiters(new BridgeCallError(code, `sage shell: host restart refused (${code})`))
  }

  private async attemptRestart(): Promise<void> {
    if (this.stopping) return
    this.restartInFlight = true
    this.state = 'restarting'
    let host: ShellHostProcess | undefined
    try {
      const guard = await this.revalidate({ paths: this.paths, runtime: this.runtime })
      if (!guard.ok) {
        this.restartInFlight = false
        this.refuseRestart(guard.code)
        return
      }
      if (this.stopping) return
      if (guard.runtime !== undefined) this.runtime = guard.runtime
      host = this.spawnHost(this.runtime)
      this.attemptingHost = host
      const ready = await this.awaitReady(host)
      this.attemptingHost = undefined
      if (this.stopping) {
        this.dropHost(host)
        void host.stop().catch(() => undefined)
        return
      }
      this.readyOnce = true
      this.restartAttempts = 0
      this.lastErrorCode = null
      this.state = 'running'
      this.onLog(`sage shell: host restarted (dsh ${ready.dshVersion})`)
      this.watchdog.markRecovered()
      this.resolveWaiters(host)
    } catch (error) {
      this.attemptingHost = undefined
      this.dropHost(host)
      if (host !== undefined) void host.stop().catch(() => undefined)
      if (this.stopping) return
      this.lastErrorCode = error instanceof BridgeCallError ? error.code : 'host-restart-failed'
      this.onLog(`sage shell: host restart attempt failed (${this.lastErrorCode})`)
      this.restartInFlight = false
      this.scheduleRestart()
      return
    } finally {
      this.restartInFlight = false
    }
  }

  private async ensureActiveHost(): Promise<ShellHostProcess> {
    if (this.stopping || this.state === 'stopped') {
      throw new BridgeCallError('host-stopped', 'sage shell: host supervisor is stopped')
    }
    if (this.startedPromise === undefined) await this.start()
    if (this.state === 'refused') {
      const code = this.lastErrorCode ?? 'host-restart-refused'
      throw new BridgeCallError(code, `sage shell: host is unavailable (${code})`)
    }
    if (this.current !== undefined && this.current.readSnapshot().kind === 'active') {
      return this.current
    }
    if (!this.readyOnce) {
      throw new BridgeCallError('host-not-ready', 'sage shell: host is not ready')
    }
    return new Promise<ShellHostProcess>((resolve, reject) => {
      this.waiters.push({ resolve, reject })
    })
  }

  private resolveWaiters(host: ShellHostProcess): void {
    for (const waiter of this.waiters.splice(0)) waiter.resolve(host)
  }

  private rejectWaiters(error: Error): void {
    for (const waiter of this.waiters.splice(0)) waiter.reject(error)
  }

  private beginStop(): void {
    this.stopping = true
    this.state = 'stopped'
    this.watchdog.stop()
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
    }
    this.rejectWaiters(new BridgeCallError('host-stopped', 'sage shell: host supervisor is stopped'))
  }
}

export function createHostSupervisor(options: HostSupervisorOptions): HostSupervisor {
  return new HostSupervisor(options)
}
