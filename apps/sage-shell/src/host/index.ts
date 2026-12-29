/** Plain-Node child process: boots the profile and carries API plus SPA assets over framed pipes. */

import { createReadStream, createWriteStream, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { Context } from '@deepseek-ai/cordis'
import { boot, loadLayeredEnv } from '@deepseek-ai/dsh-app-boot'
import { provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { DSH_LAUNCH_ENVIRONMENT_KEY } from '@deepseek-ai/dsh-launch-environment'
// Type-only: loads the module augmentation that declares ctx.get('connection') as HostConnectionHandle.
import type {} from '@deepseek-ai/dsh-client-connection'

declare module '@deepseek-ai/cordis' {
  interface Events {
    'fs/observed'(
      target: { readonly targetKey?: unknown, readonly displayPath?: unknown },
      observation: { readonly kind?: unknown, readonly version?: unknown },
      actor?: unknown,
    ): void
  }
}
import {
  BRIDGE_ENDPOINTS,
  MAX_BRIDGE_STREAM_FRAMES,
  HostRequestDecoder,
  SHELL_HOST_PROTOCOL_VERSION,
  SHELL_PIPE_CHUNK_BYTES,
  SHELL_REQUEST_PIPE_FD,
  SHELL_RESPONSE_PIPE_FD,
  encodeResponseData,
  encodeResponseEnd,
  encodeResponseError,
  encodeResponseStart,
  isHostCommand,
  type HostEvent,
  type HostRequestFrame,
} from '../protocol.js'
import { hydrateSealedCredentialOverlay, resolveBridgeCall, resolveBridgeStreamCall, type BridgeOutcome, type BridgeStreamEmitter, type ObservedWorkspaceClue } from './bridge-endpoints.js'
import { createAttachmentUploads } from './attachment-uploads.js'
import { createSessionPageSource } from './session-page.js'
import { createUserQuestionsRelay, installUserQuestionsRelay } from './user-questions-relay.js'
import { createApprovalRelay, installApprovalRelay } from './approval-relay.js'
import { isRecord } from '../base/record.js'
import { installMcpToolApproval, createApprovalTurnTaintRegistry, type D97PermHostPreset, type McpToolApprovalHostContext } from './mcp-tool-approval.js'
import { installProgressiveToolDisclosure, type ProgressiveToolDisclosureHostContext } from './progressive-tool-disclosure.js'
import { LOCAL_PATCH_FILE, SETTINGS_PATCH_FILE, assertActiveProfile, resolveSagePaths } from '../profile/paths.js'
import { provideSageSandbox } from './sage-sandbox.js'
import { installSageFsGuard } from './sage-fs.js'
import { installSageSubprocessGuard } from './sage-subprocess.js'
import { ROOT_CONFIG_CONTENT, SHELL_LABEL, composeShellPatches, rootConfigPath } from './composition.js'
import { installLazyExpertPresets } from './lazy-expert-presets.js'
import { materializeBuiltinPilotSkills } from './builtin-skills-materializer.js'
import { extractHardenedMcpRows, installHardenedMcpConnectors, type HardenedMcpHostContext } from './hardened-mcp-connectors.js'
import { observeRuntimeEffective } from './runtime-effective.js'
import type { FetchHandler } from './handler.js'
import type { RuntimeEffectiveObservation } from '../protocol.js'

export function scheduleDiagnosticHostHeapCompaction(
  env: Readonly<Record<string, string | undefined>> = process.env,
  delayMs = 4_000,
): boolean {
  if (env.SAGE_DIAGNOSTIC_EXPOSE_GC !== '1') return false
  let runGc: (() => void) | undefined
  try {
    setFlagsFromString('--expose_gc')
    runGc = runInNewContext('gc') as (() => void) | undefined
  } catch { /* non-fatal */ }
  const compactHostHeap = (): void => {
    try { runGc?.() } catch { /* non-fatal */ }
  }
  compactHostHeap()
  setTimeout(compactHostHeap, delayMs).unref()
  return true
}

/** One request forwarded from the shell's `dsh-app://` handler. */
export interface HostFetchCommand {
  readonly streamId: number
  readonly request: {
    readonly url: string
    readonly method: string
    readonly headers: readonly [string, string][]
  }
}

/** Controller returned to tests and to the self-executing process entry. */
export interface HostController {
  /** Installed dsh version carried by this host. */
  readonly dshVersion: string
  /** Loader state audited by dsh-app-boot before this controller is returned. */
  readonly loaderPhase: 'active'
  /** Runtime-effective registry facts observed once from the live runtime (WT-02C.2E.3). */
  readonly runtimeEffective: RuntimeEffectiveObservation
  /** Begin treating subsequent Cordis lifecycle changes as runtime invalidation. */
  armRuntimeInvalidation(): void
  /** Dispatch one custom-protocol request and stream its response to the response pipe. */
  fetch(command: HostFetchCommand, body: ReadableStream<Uint8Array> | null): Promise<void>
  /** Run one allowlisted read-only base call in this process; never reaches the render side. */
  bridgeCall(endpoint: string, payload?: readonly unknown[]): Promise<BridgeOutcome>
  /** Run one stream endpoint; frames go to `emit` in order, the promise settles with the end. */
  bridgeStream(endpoint: string, payload: readonly unknown[], emit: BridgeStreamEmitter): Promise<BridgeOutcome>
  /** Abort one in-flight request. */
  cancel(streamId: number): void
  /** Stop accepting messages and await complete host teardown. */
  dispose(): Promise<void>
}

interface NodeRequestInit extends RequestInit {
  readonly duplex?: 'half'
}

type RouteTarget = 'assets' | 'rejected'

/** Which handler owns one request pathname. The Sage product surface is main-owned (WT-02D.1): a stray /.sage request is rejected, never served. */
export function routeRequest(pathname: string): RouteTarget {
  if (pathname === '/.sage' || pathname.startsWith('/.sage/')) return 'rejected'
  if (pathname === '/api' || pathname.startsWith('/api/')
    || pathname === '/plugins' || pathname.startsWith('/plugins/')
    || pathname.startsWith('/.dsh/') || pathname === '/.sanbao' || pathname.startsWith('/.sanbao/')) return 'rejected'
  return 'assets'
}

function isInside(root: string, target: string): boolean {
  const resolved = realpathSync(target)
  return resolved === root || resolved.startsWith(root + sep)
}

function readHostSandboxMode(sageRoot: string): 'workspace-write' | 'read-only' {
  try {
    // Keep as a literal: host/ may only import base, protocol, and profile (ADR-0549).
    const parsed: unknown = JSON.parse(readFileSync(join(sageRoot, 'preferences/runtime-capabilities.json'), 'utf8'))
    return isRecord(parsed) && parsed.sandboxMode === 'read-only' ? 'read-only' : 'workspace-write'
  } catch {
    return 'workspace-write'
  }
}

export function readHostApprovalPreset(sageRoot: string): D97PermHostPreset {
  try {
    // Keep as a literal: host/ may only import base, protocol, and profile (ADR-0549).
    const parsed: unknown = JSON.parse(readFileSync(join(sageRoot, 'preferences/runtime-capabilities.json'), 'utf8'))
    if (!isRecord(parsed)) return 'workspace-write-approval'
    if (parsed.approvalPreset === 'read-only' || parsed.approvalPreset === 'workspace-write-approval' || parsed.approvalPreset === 'auto-approve') {
      return parsed.approvalPreset
    }
    return parsed.sandboxMode === 'read-only' ? 'read-only' : 'workspace-write-approval'
  } catch {
    return 'workspace-write-approval'
  }
}

function readDshVersion(profileDir: string): string {
  // Same join-based manifest path as installAnchor in composition.ts; upstream shares one helper across both call sites.
  const manifest = JSON.parse(readFileSync(
    join(profileDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    'utf8',
  )) as { version?: unknown }
  if (typeof manifest.version !== 'string') throw new Error('sage shell: installed dsh manifest has no version')
  return manifest.version
}

/**
 * Boot one materialized profile.
 * @param input - profile directory, shell overlay path, and drain-aware response writer.
 * @returns controller after every host and client-manifest row is active.
 */
export async function runShellHost(input: {
  profileDir: string
  overlayPatchPath: string
  /** A09: generated agent-preset rows; absent on a generation materialized before it existed. */
  expertPresetsPatchPath?: string
  /** Instance-local patch file merged after the overlay (ADR-0162); absent on fresh instances. */
  localPatchPath?: string
  /** ADR-0339: config-editor-owned settings document; lives at the Sage root, outside the generation. */
  settingsPatchPath: string
  /** $DSH_HOME; its cordis.patch.yml is the home patch layer of the composition equation. */
  home: string
  /** BR-63: the Sage data root; its canonical form becomes the sandbox provider's read-deny set. */
  sageRoot: string
  writeResponse: (frame: Buffer) => Promise<void>
  onRuntimeInvalidated?: () => void
  /** B-02 (P0): Decrypted secrets staged over private IPC prior to MCP connector mount. */
  initialCredentials?: Readonly<Record<string, string>> | (() => Readonly<Record<string, string>>)
  /** ADR-0670 T4: loopback-only test seam; production leaves private-network SSRF blocking on. */
  hardenedMcp?: {
    readonly allowPrivateNetwork?: boolean
    readonly authorizedWorkspaceRoots?: readonly string[]
  }
}): Promise<HostController> {
  const { writeResponse } = input
  // startHostProcess validates this against the active Sage generation before it reaches the host.
  const profileDir = input.profileDir
  const profileRoot = realpathSync(profileDir)
  const rootConfig = rootConfigPath(profileDir)
  writeFileSync(rootConfig, ROOT_CONFIG_CONTENT)
  const composition = composeShellPatches({
    profileDir,
    overlayPatchPath: input.overlayPatchPath,
    ...(input.expertPresetsPatchPath === undefined ? {} : { expertPresetsPatchPath: input.expertPresetsPatchPath }),
    ...(input.localPatchPath === undefined ? {} : { localPatchPath: input.localPatchPath }),
    settingsPatchPath: input.settingsPatchPath,
    home: input.home,
    telemetryDisabledEnv: process.env.DSH_TELEMETRY_DISABLED,
  })
  for (const [index, layerDir] of composition.layerDirs.entries()) {
    if (!isInside(profileRoot, layerDir)) {
      throw new Error(`sage shell: profile bundle ${JSON.stringify(composition.layerNames[index])} resolved outside the profile`)
    }
  }
  const environment = loadLayeredEnv(SHELL_LABEL)
  const hardenedMcpSource = extractHardenedMcpRows(composition.patches)
  // BR-63: canonicalize once — Seatbelt matches physical paths, and a root that cannot
  // be resolved fails the boot rather than silently narrowing the read-deny set.
  const sandboxProtectedRoots = [realpathSync(input.sageRoot)]
  // TKT-F2-01 (ADR-0699): idempotently materialize the 94 clean-room builtin SKILL.md bundles
  // into <DSH_HOME>/skills/<skillId>/SKILL.md ($SAGE_ROOT/harness/skills/) prior to Cordis mount,
  // without clobbering user-created custom skills.
  materializeBuiltinPilotSkills({ harnessHome: input.home })
  let current: Context | undefined
  let loaderSettled = false
  let runtimeInvalidationArmed = false
  let runtimeInvalidationPending = false
  let runtimeInvalidationSent = false
  const notifyRuntimeInvalidated = (): void => {
    if (runtimeInvalidationSent) return
    runtimeInvalidationSent = true
    input.onRuntimeInvalidated?.()
  }
  const ctx = await boot(SHELL_LABEL, rootConfig, hardenedMcpSource.patches as typeof composition.patches, (hostCtx) => {
    current = hostCtx
    hostCtx.provide(DSH_LAUNCH_ENVIRONMENT_KEY, environment)
    // ADR-0339: the settings/config-editor/plugin-manager rows gate on `profileContext`; the
    // launcher provides it here, before the plugin tree mounts. The same object composed the
    // patches above, so a config-editor recomputation is equal to this boot by construction.
    hostCtx.provide('profileContext', composition.profileContext)
    provideCmdline(hostCtx, { args: [], exit: () => {} })
    // BR-63: the Sage-owned ctx.sandbox provider registers here, before the plugin
    // tree mounts; the bundle's dsh-sandbox-local row stays disabled in the overlay.
    provideSageSandbox(hostCtx, { protectedRoots: sandboxProtectedRoots })
    // The root fiber is the whole composed runtime; a SCOPED child fiber disposing at a turn
    // or session end is routine life, not invalidation (ADR-0329).
    const rootFiber = (hostCtx as unknown as { readonly fiber?: unknown }).fiber
    hostCtx.on('internal/status', (fiber: { readonly state: number }) => {
      if (!loaderSettled || runtimeInvalidationSent) return
      if (rootFiber !== undefined && fiber !== rootFiber) return
      // cordis emits `internal/status` for EVERY fiber transition — including a lazily-activated
      // plugin's routine PENDING→LOADING→ACTIVE on first use (a session start loads the prompt
      // stack). Even for the root, only a material degradation counts: FAILED=3, DISPOSED=4,
      // or UNLOADING=5 (the observed root teardown transition; boot/lazy activation runs
      // PENDING→LOADING(1)→ACTIVE(2) and must stay silent).
      if (fiber.state !== 3 && fiber.state !== 4 && fiber.state !== 5) return
      if (!runtimeInvalidationArmed) {
        runtimeInvalidationPending = true
        return
      }
      notifyRuntimeInvalidated()
    })
  })
  loaderSettled = true
  current = ctx
  // BR-66: refuse protected-root reads on every ctx.fs read path before serving requests.
  installSageFsGuard(ctx, { protectedRoots: sandboxProtectedRoots })
  installSageSubprocessGuard(ctx, { protectedRoots: sandboxProtectedRoots })
  const rejectRequest: FetchHandler = { requestBodyMode: () => 'buffered', fetch: async () => new Response(null, { status: 404 }) }
  const handlers: Record<RouteTarget, FetchHandler> = {
    assets: rejectRequest,
    rejected: rejectRequest,
  }
  const requests = new Map<number, AbortController>()
  // Ticket 014: one registry of open upload sessions per boot. Nothing here is durable; closing it
  // fails every waiter so an in-flight commit settles before the fiber is torn down.
  const attachmentUploads = createAttachmentUploads(() => randomUUID())
  // A1a: the per-boot opaque source key. It never persists, so an old sourceRef can never be
  // replayed against a later boot; the reference is dropped with this controller on dispose.
  const sessionPageSource = createSessionPageSource(randomBytes(32))
  // Ticket 034: the shell's clarification answerer — questions raised inside this runtime are
  // claimed here and relayed to Electron main over the bridge (`session/questions` /
  // `session/answer`); disposed with the boot so no waterfall outlives its host.
  const userQuestionsRelay = createUserQuestionsRelay({ now: () => new Date().toISOString(), mintId: () => randomUUID() })
  installUserQuestionsRelay(ctx, userQuestionsRelay)
  // Ticket 041: the approval question rides the same relay shape — the Shell is the answerer.
  const approvalTaintRegistry = createApprovalTurnTaintRegistry()
  const approvalRelay = createApprovalRelay({
    now: () => new Date().toISOString(), mintId: () => randomUUID(),
    isTurnTainted: ({ sessionId, callId }) => callId !== null && approvalTaintRegistry.isTainted(`${sessionId}:${callId}`),
  })
  installApprovalRelay(ctx, approvalRelay)
  // Progressive MCP disclosure runs ahead of write approval so out-of-seat connectors deny before prompting.
  const disclosureRegistry = installProgressiveToolDisclosure(ctx as unknown as ProgressiveToolDisclosureHostContext)
  // DEF-MCP-01: MCP write tools ask through the same pipeline; the relay above is the answerer.
  installMcpToolApproval(ctx as unknown as McpToolApprovalHostContext, {
    taintRegistry: approvalTaintRegistry,
    readSandboxMode: () => readHostSandboxMode(input.sageRoot),
    readApprovalPreset: () => readHostApprovalPreset(input.sageRoot),
  })
  // B-02 (P0): yield one check tick so any FD 5 pre-ready `credentials/hydrate` IPC frame drains,
  // then populate the in-memory credential overlay strictly BEFORE mounting MCP connectors.
  await new Promise<void>((resolve) => setImmediate(resolve))
  const initialCredentials = typeof input.initialCredentials === 'function'
    ? input.initialCredentials()
    : input.initialCredentials
  if (initialCredentials !== undefined && Object.keys(initialCredentials).length > 0) {
    hydrateSealedCredentialOverlay(ctx, initialCredentials)
  }
  // SAGE-W1-03: upstream mcp-client rows removed from boot patches load through the hardened
  // transports + governance bridge with the same mcp__ names and tools/pre-execute approval.
  const hardenedMcp = await installHardenedMcpConnectors(ctx as unknown as HardenedMcpHostContext, {
    sageRoot: input.sageRoot,
    rows: hardenedMcpSource.rows,
    profileDir,
    ...(input.hardenedMcp?.allowPrivateNetwork === true ? { allowPrivateNetwork: true } : {}),
    ...(input.hardenedMcp?.authorizedWorkspaceRoots === undefined
      ? {}
      : { authorizedWorkspaceRoots: input.hardenedMcp.authorizedWorkspaceRoots }),
  })
  // MEM100-02: advertise all 53 expert presets and mount their Cordis trees lazily on first use.
  const disposeLazyExpertPresets = installLazyExpertPresets(
    ctx as unknown as { readonly get?: (name: string) => unknown },
    input.expertPresetsPatchPath,
  )
  // Ticket 015: record per-boot `fs/observed` clues so a post-turn `workspaceFiles/changes` read
  // sees files written or edited during the turn before the bounded watch opened.
  const observedFiles = new Map<string, ObservedWorkspaceClue>()
  ctx.on('fs/observed', (target: { readonly targetKey?: unknown, readonly displayPath?: unknown }, observation: { readonly kind?: unknown, readonly version?: unknown }) => {
    const rawPath = typeof target?.targetKey === 'string' && target.targetKey !== ''
      ? target.targetKey
      : typeof target?.displayPath === 'string' && target.displayPath !== ''
        ? target.displayPath
        : undefined
    if (rawPath === undefined) return
    if (observation?.kind === 'absent') {
      observedFiles.set(rawPath, { absolutePath: rawPath, absent: true })
    } else if (observation?.kind === 'present' && typeof observation.version === 'string' && observation.version !== '') {
      observedFiles.set(rawPath, { absolutePath: rawPath, version: observation.version })
    }
    while (observedFiles.size > 256) {
      const oldest = observedFiles.keys().next().value
      if (oldest === undefined) break
      observedFiles.delete(oldest)
    }
  })
  let disposing: Promise<void> | undefined

  const dispose = async (): Promise<void> => {
    disposing ??= (async () => {
      await hardenedMcp.dispose()
      await disposeLazyExpertPresets()
      userQuestionsRelay.dispose()
      approvalRelay.dispose()
      attachmentUploads.close()
      for (const controller of requests.values()) controller.abort()
      requests.clear()
      await current?.fiber.dispose()
      current = undefined
    })()
    await disposing
  }

  return {
    dshVersion: readDshVersion(profileDir),
    loaderPhase: 'active',
    runtimeEffective: await observeRuntimeEffective(ctx),
    armRuntimeInvalidation() {
      runtimeInvalidationArmed = true
      if (runtimeInvalidationPending) notifyRuntimeInvalidated()
    },
    cancel(streamId) {
      requests.get(streamId)?.abort()
    },
    async fetch(command, body) {
      if (disposing !== undefined) throw new Error('sage shell: host is disposing')
      const controller = new AbortController()
      requests.set(command.streamId, controller)
      try {
        const url = new URL(command.request.url)
        const init: NodeRequestInit = {
          method: command.request.method,
          headers: new Headers(command.request.headers.map(([name, value]) => [name, value] as [string, string])),
          ...(body === null ? {} : { body, duplex: 'half' }),
          signal: controller.signal,
        }
        const response = await handlers[routeRequest(url.pathname)].fetch(new Request(url, init))
        await writeResponse(encodeResponseStart(command.streamId, {
          status: response.status,
          headers: [...response.headers.entries()],
          hasBody: response.body !== null,
        }))
        if (response.body !== null) {
          for await (const chunk of response.body) {
            const bytes = Buffer.from(chunk)
            for (let offset = 0; offset < bytes.byteLength; offset += SHELL_PIPE_CHUNK_BYTES) {
              await writeResponse(encodeResponseData(
                command.streamId,
                bytes.subarray(offset, offset + SHELL_PIPE_CHUNK_BYTES),
              ))
            }
          }
        }
        await writeResponse(encodeResponseEnd(command.streamId))
      } catch (error) {
        if (!controller.signal.aborted) {
          await writeResponse(encodeResponseError(
            command.streamId,
            error instanceof Error ? error.message : String(error),
          ))
        }
      } finally {
        requests.delete(command.streamId)
      }
    },
    // The payload is part of the call: dropping it here made every parameterised endpoint answer
    // bridge-payload-invalid no matter what main sent.
    bridgeCall: (endpoint, payload = []) => resolveBridgeCall(ctx, endpoint, payload, {
      uploads: attachmentUploads,
      pageSource: sessionPageSource,
      observedFiles,
      profileDir,
      disclosureRegistry,
      onCredentialsMutated: () => hardenedMcp.reconcile(),
    }),
    bridgeStream: (endpoint, payload, emit) => resolveBridgeStreamCall(ctx, endpoint, payload, emit, undefined, {
      uploads: attachmentUploads,
      pageSource: sessionPageSource,
      observedFiles,
    }),
    dispose,
  }
}

/** Deliver one bridge answer to the parent; an unexpected rejection becomes a structured
 *  `bridge-internal-error` frame so an uncaught rejection can never terminate the Host process. */
export async function dispatchBridgeAnswer(
  answer: Promise<BridgeOutcome>,
  callId: string,
  send: (event: HostEvent) => void,
): Promise<void> {
  let outcome: BridgeOutcome
  try {
    outcome = await answer
  } catch {
    try {
      send({ type: 'bridge-result', callId, ok: false, code: 'bridge-internal-error' })
    } catch { /* parent IPC channel already closed */ }
    return
  }
  try {
    send(outcome.ok === true
      ? { type: 'bridge-result', callId, ok: true, result: outcome.result }
      : { type: 'bridge-result', callId, ok: false, code: outcome.code })
  } catch { /* parent IPC channel already closed */ }
}

/**
 * Run the pipe/IPC lifecycle around one booted profile until shutdown.
 * @param argv - full process argv; `argv[2]` is the Sage root and `argv[3]` is the active profile directory.
 */
export async function startHostProcess(argv: readonly string[]): Promise<void> {
  const sageRoot = argv[2]
  const requestedProfileDir = argv[3]
  if (sageRoot === undefined || requestedProfileDir === undefined || process.send === undefined) {
    throw new Error('sage shell: expected Sage root, active profile, byte pipes, and a Node IPC channel')
  }
  if (argv[4] !== undefined) {
    throw new Error(`sage shell: unsupported host argument ${JSON.stringify(argv[4])}`)
  }
  const paths = resolveSagePaths({ home: homedir(), root: sageRoot, platform: process.platform })
  const activeProfile = await assertActiveProfile(paths, requestedProfileDir)
  const profileDir = activeProfile.profileDir
  // The materializer places this bundle at <profile>/sage-host/host/index.js beside the overlay.
  const overlayPatchPath = fileURLToPath(new URL('../shell.cordis.patch.yml', import.meta.url))
  const expertPresetsPatchPath = fileURLToPath(new URL('../sage-expert-presets.patch.yml', import.meta.url))
  const localPatchPath = join(paths.root, LOCAL_PATCH_FILE)
  const requestPipe = createReadStream('', { fd: SHELL_REQUEST_PIPE_FD, autoClose: false })
  const responsePipe = createWriteStream('', { fd: SHELL_RESPONSE_PIPE_FD, autoClose: false })
  let responseWriteTail: Promise<void> = Promise.resolve()
  const waitForPipeDrain = (pipe: ReturnType<typeof createWriteStream>): Promise<void> =>
    new Promise<void>((resolvePromise, rejectPromise) => {
      if (pipe.destroyed) { rejectPromise(new Error('sage shell: Electron response pipe is unavailable')); return }
      const cleanup = (): void => {
        pipe.off('drain', onDrain)
        pipe.off('close', onClose)
        pipe.off('error', onError)
      }
      const onDrain = (): void => { cleanup(); resolvePromise() }
      const onClose = (): void => { cleanup(); rejectPromise(new Error('sage shell: Electron response pipe closed')) }
      const onError = (err: Error): void => { cleanup(); rejectPromise(err) }
      pipe.once('drain', onDrain)
      pipe.once('close', onClose)
      pipe.once('error', onError)
    })
  const writeResponse = (frame: Buffer): Promise<void> => {
    const write = responseWriteTail.then(async () => {
      if (responsePipe.destroyed) throw new Error('sage shell: Electron response pipe is unavailable')
      if (!responsePipe.write(frame)) await waitForPipeDrain(responsePipe)
    })
    responseWriteTail = write.catch(() => undefined)
    return write
  }
  // BUG-1.2: capture shutdown/signals arriving before runShellHost() finishes booting so stop()
  // never hangs waiting for the 10s SIGTERM fallback.
  let earlyShutdownRequested = false
  const earlyHydratedCredentials: Record<string, string> = {}
  const onEarlyShutdown = (): void => { earlyShutdownRequested = true }
  const send = (event: HostEvent): void => {
    if (process.send === undefined || !process.connected) return
    try {
      process.send(event)
    } catch (error) {
      // A concurrent parent disconnect owns teardown; only that closed-channel
      // condition is safe to discard while streamed responses unwind.
      if ((error as NodeJS.ErrnoException).code !== 'ERR_IPC_CHANNEL_CLOSED') throw error
    }
  }
  const onEarlyMessage = (message: unknown): void => {
    if (!isHostCommand(message)) return
    if (message.type === 'shutdown') {
      earlyShutdownRequested = true
      return
    }
    if (message.type === 'bridge-call' && message.endpoint === 'credentials/hydrate') {
      const first = message.payload[0]
      const entries = first !== null && typeof first === 'object' && !Array.isArray(first)
        ? (first as { readonly entries?: unknown }).entries
        : undefined
      let hydrated = 0
      if (entries !== null && typeof entries === 'object' && !Array.isArray(entries)) {
        for (const [name, value] of Object.entries(entries as Record<string, unknown>)) {
          if (name === '' || typeof value !== 'string' || value === '') continue
          earlyHydratedCredentials[name] = value
          hydrated += 1
        }
      }
      send({ type: 'bridge-result', callId: message.callId, ok: true, result: { hydrated } })
    }
  }
  process.on('message', onEarlyMessage)
  process.once('disconnect', onEarlyShutdown)
  process.once('SIGTERM', onEarlyShutdown)
  process.once('SIGINT', onEarlyShutdown)
  requestPipe.once('end', onEarlyShutdown)
  const controller = await runShellHost({
    profileDir,
    overlayPatchPath,
    expertPresetsPatchPath,
    localPatchPath,
    settingsPatchPath: join(paths.root, SETTINGS_PATCH_FILE),
    home: paths.harnessHome,
    sageRoot: paths.root,
    writeResponse,
    onRuntimeInvalidated: () => { send({ type: 'runtime-invalidated' }) },
    initialCredentials: () => earlyHydratedCredentials,
  })
  for (const key of Object.keys(earlyHydratedCredentials)) delete earlyHydratedCredentials[key]
  process.off('message', onEarlyMessage)
  process.off('disconnect', onEarlyShutdown)
  process.off('SIGTERM', onEarlyShutdown)
  process.off('SIGINT', onEarlyShutdown)
  requestPipe.off('end', onEarlyShutdown)
  if (earlyShutdownRequested) {
    requestPipe.destroy()
    await controller.dispose()
    if (!responsePipe.destroyed) responsePipe.destroy()
    if (process.connected) process.disconnect()
    process.exitCode = 0
    return
  }
  send({
    type: 'ready',
    protocolVersion: SHELL_HOST_PROTOCOL_VERSION,
    dshVersion: controller.dshVersion,
    profileGeneration: activeProfile.generation,
    manifestSha256: activeProfile.manifestSha256,
    loaderPhase: controller.loaderPhase,
    runtimeEffective: controller.runtimeEffective,
  })
  controller.armRuntimeInvalidation()
  // Reclaim YAML-parsing and 53-preset Cordis boot garbage so resident RSS drops post-boot.
  scheduleDiagnosticHostHeapCompaction(process.env)
  const decoder = new HostRequestDecoder()
  const requestBodies = new Map<number, ReadableStreamDefaultController<Uint8Array>>()
  const blockedRequests = new Set<number>()
  const discardedRequestBodies = new Set<number>()
  const runs = new Set<Promise<void>>()
  let lastStreamId = 0
  let requestedExitCode = 0
  let stopping: Promise<void> | undefined

  const resumeRequestPipe = (): void => {
    if (blockedRequests.size === 0) requestPipe.resume()
  }

  const stop = (exitCode = 0): Promise<void> => {
    requestedExitCode = Math.max(requestedExitCode, exitCode)
    stopping ??= (async () => {
      requestPipe.pause()
      requestPipe.removeAllListeners('data')
      const stopped = new Error('sage shell: Host is stopping')
      for (const body of requestBodies.values()) body.error(stopped)
      requestBodies.clear()
      blockedRequests.clear()
      discardedRequestBodies.clear()
      // Upstream closeSyncs both pipe fds after destroy() (desktop-host stop()); we drop the pair — registered
      // port deviation (docs/research/18-lute-shell-skeleton.md §5). With autoClose:false an errorless destroy()
      // does NOT close the fd, and the racing explicit close was the intermittent EBADF source. Natural exit
      // instead relies on the parent contract (host-process.ts stop(): destroy the request-pipe write end after
      // shutdown) — its EOF completes the pending fd-3 read so the event loop can drain.
      requestPipe.destroy()
      await controller.dispose()
      await Promise.allSettled([...runs])
      await responseWriteTail.catch(() => undefined)
      if (!responsePipe.destroyed) {
        await new Promise<void>((resolvePromise) => { responsePipe.end(resolvePromise) })
        responsePipe.destroy()
      }
      if (process.connected) process.disconnect()
      process.exitCode = requestedExitCode
    })()
    return stopping
  }

  const failTransport = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error)
    send({ type: 'fatal', message })
    void stop(1)
  }

  const beginRequest = (frame: Extract<HostRequestFrame, { type: 'start' }>): void => {
    if (frame.streamId <= lastStreamId) {
      throw new Error(`sage shell: Electron reused or reordered request stream ${String(frame.streamId)}`)
    }
    lastStreamId = frame.streamId
    let body: ReadableStream<Uint8Array> | null = null
    if (frame.hasBody) {
      body = new ReadableStream<Uint8Array>({
        start(controllerOfBody) {
          requestBodies.set(frame.streamId, controllerOfBody)
        },
        pull() {
          blockedRequests.delete(frame.streamId)
          resumeRequestPipe()
        },
        cancel() {
          requestBodies.delete(frame.streamId)
          blockedRequests.delete(frame.streamId)
          controller.cancel(frame.streamId)
          resumeRequestPipe()
        },
      })
    }
    const run = controller.fetch({
      streamId: frame.streamId,
      request: {
        url: frame.url,
        method: frame.method,
        headers: frame.headers,
      },
    }, body)
    runs.add(run)
    void run.catch(failTransport).finally(() => {
      runs.delete(run)
      const openBody = requestBodies.get(frame.streamId)
      if (openBody === undefined) return
      openBody.error(new Error('sage shell: response completed before the request body ended'))
      requestBodies.delete(frame.streamId)
      blockedRequests.delete(frame.streamId)
      discardedRequestBodies.add(frame.streamId)
      resumeRequestPipe()
    })
  }

  const handleRequestFrame = (frame: HostRequestFrame): void => {
    switch (frame.type) {
      case 'start':
        beginRequest(frame)
        return
      case 'data': {
        const body = requestBodies.get(frame.streamId)
        if (body === undefined) {
          if (discardedRequestBodies.has(frame.streamId)) return
          throw new Error(`sage shell: Electron sent body data for inactive stream ${String(frame.streamId)}`)
        }
        body.enqueue(frame.data)
        if ((body.desiredSize ?? 0) <= 0) {
          blockedRequests.add(frame.streamId)
          requestPipe.pause()
        }
        return
      }
      case 'end': {
        const body = requestBodies.get(frame.streamId)
        if (body === undefined) {
          if (discardedRequestBodies.delete(frame.streamId)) return
          throw new Error(`sage shell: Electron ended inactive body stream ${String(frame.streamId)}`)
        }
        body.close()
        requestBodies.delete(frame.streamId)
        blockedRequests.delete(frame.streamId)
        resumeRequestPipe()
        return
      }
      case 'cancel': {
        if (frame.streamId > lastStreamId) {
          throw new Error(`sage shell: Electron canceled unknown stream ${String(frame.streamId)}`)
        }
        const body = requestBodies.get(frame.streamId)
        body?.error(new Error('sage shell: Electron canceled the request'))
        requestBodies.delete(frame.streamId)
        blockedRequests.delete(frame.streamId)
        discardedRequestBodies.delete(frame.streamId)
        controller.cancel(frame.streamId)
        resumeRequestPipe()
        return
      }
      default:
        frame satisfies never
    }
  }

  requestPipe.on('data', (chunk: string | Buffer) => {
    try {
      for (const frame of decoder.push(Buffer.from(chunk))) handleRequestFrame(frame)
    } catch (error) {
      failTransport(error)
    }
  })
  requestPipe.once('end', () => {
    if (stopping !== undefined) return
    try {
      decoder.finish()
      failTransport(new Error('sage shell: Electron request pipe ended'))
    } catch (error) {
      failTransport(error)
    }
  })
  requestPipe.once('error', failTransport)
  responsePipe.once('error', failTransport)
  process.on('message', (message: unknown) => {
    if (!isHostCommand(message)) {
      send({ type: 'fatal', message: 'sage shell: invalid Electron IPC command' })
      void stop(1)
      return
    }
    if (message.type === 'bridge-call') {
      let seq = 0
      let answer: Promise<BridgeOutcome>
      try {
        answer = BRIDGE_ENDPOINTS[message.endpoint] === 'stream'
          ? controller.bridgeStream(message.endpoint, message.payload, (frame) => {
            send({ type: 'bridge-frame', callId: message.callId, seq, frame })
            seq += 1
            // Main's bound is the same constant, so one extra frame is always refused there first.
            return seq < MAX_BRIDGE_STREAM_FRAMES
          })
          : controller.bridgeCall(message.endpoint, message.payload)
      } catch {
        send({ type: 'bridge-result', callId: message.callId, ok: false, code: 'bridge-internal-error' })
        return
      }
      void dispatchBridgeAnswer(answer, message.callId, send)
      return
    }
    void stop()
  })
  process.once('disconnect', () => { void stop() })
  process.once('SIGTERM', () => { void stop() })
  process.once('SIGINT', () => { void stop() })
}

const entryPath = process.argv[1]
const isEntry = entryPath !== undefined && realpathSync(entryPath) === realpathSync(fileURLToPath(import.meta.url))
if (isEntry) {
  startHostProcess(process.argv).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (process.send !== undefined) process.send({ type: 'fatal', message } satisfies HostEvent)
    else process.stderr.write(`sage shell: ${message}\n`)
    // Upstream's entry catch (desktop-host/src/index.ts) leaves the IPC channel open and relies on the parent
    // to kill the child; we disconnect so a connected channel cannot keep the event loop alive — registered
    // port deviation (docs/research/18-lute-shell-skeleton.md §5).
    if (process.connected) process.disconnect()
    process.exitCode = 1
  })
}
