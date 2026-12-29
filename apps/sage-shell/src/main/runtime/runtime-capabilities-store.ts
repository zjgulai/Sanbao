/**
 * Wave 7 B02 + B03 (ADR-0526): Governed 0.2.2-rc.5 Native Capabilities, Process Sandbox Mode,
 * and Ephemeral Mobile Pairing Store.
 *
 * Persists user policy in `$SAGE_ROOT/preferences/runtime-capabilities.json` (0600) and
 * projects Cordis host-layer overrides (`tool-agent-team`, `worktree` + `tool-worktree`,
 * `session-query-sqlite`, `sandbox-policy`) into `cordis.local.patch.yml` alongside `mcp.ts`
 * rows (preserving every `mcp-client-*` row), re-sealing the active generation via `ADR-0518`
 * `applyLocalPatchRemint`.
 */
import { randomInt } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { LOCAL_PATCH_FILE, type SagePaths } from '../../profile/paths.js'
import { applyLocalPatchRemint, withLocalPatchMutex, type LocalPatchWriteOutcome } from './generation-remint.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicBytes0600, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const RUNTIME_CAPABILITIES_SCHEMA = 'sage.runtime-capabilities.v1'

export type SandboxMode = 'workspace-write' | 'read-only'
export type D97PermApprovalPreset = 'read-only' | 'workspace-write-approval' | 'auto-approve'

const APPROVAL_PRESETS = new Set<D97PermApprovalPreset>(['read-only', 'workspace-write-approval', 'auto-approve'])

function parseApprovalPreset(value: unknown): D97PermApprovalPreset | undefined {
  return typeof value === 'string' && APPROVAL_PRESETS.has(value as D97PermApprovalPreset)
    ? (value as D97PermApprovalPreset)
    : undefined
}

function presetForSandboxMode(sandboxMode: SandboxMode): D97PermApprovalPreset {
  return sandboxMode === 'read-only' ? 'read-only' : 'workspace-write-approval'
}

export interface MobilePairingState {
  readonly enabled: boolean
  readonly pairingCode: string | null
  readonly expiresAt: string | null
  readonly allowLan?: boolean
}

export interface RuntimeCapabilitiesConfig {
  readonly sandboxMode: SandboxMode
  readonly approvalPreset?: D97PermApprovalPreset
  readonly agentTeamEnabled: boolean
  readonly worktreeIsolationEnabled: boolean
  readonly sessionSearchEnabled: boolean
  readonly commerceOperatorsMcpEnabled: boolean
  readonly knowledgeRecallMcpEnabled: boolean
  readonly companionBrowserEnabled: boolean
  readonly mobilePairing: MobilePairingState
  readonly computerUsePolicy: 'locked-adr-0500'
  readonly updatedAt: string
}

export const DEFAULT_RUNTIME_CAPABILITIES: Omit<RuntimeCapabilitiesConfig, 'updatedAt'> = {
  sandboxMode: 'workspace-write',
  agentTeamEnabled: true,
  worktreeIsolationEnabled: false,
  sessionSearchEnabled: false,
  commerceOperatorsMcpEnabled: true,
  knowledgeRecallMcpEnabled: true,
  companionBrowserEnabled: false,
  mobilePairing: { enabled: false, pairingCode: null, expiresAt: null, allowLan: false },
  computerUsePolicy: 'locked-adr-0500',
}

export interface RuntimeCapabilitiesPatch {
  readonly sandboxMode?: SandboxMode
  readonly approvalPreset?: D97PermApprovalPreset
  readonly agentTeamEnabled?: boolean
  readonly worktreeIsolationEnabled?: boolean
  readonly sessionSearchEnabled?: boolean
  readonly commerceOperatorsMcpEnabled?: boolean
  readonly knowledgeRecallMcpEnabled?: boolean
  readonly companionBrowserEnabled?: boolean
  readonly mobilePairingAction?: 'mint' | 'revoke'
  readonly mobilePairingAllowLan?: boolean
}

const OWNED_CAPABILITY_ROW_IDS = new Set([
  'sandbox-policy',
  'tool-agent-team',
  'session-query-sqlite',
  'worktree',
  'tool-worktree',
  'mcp-client-sage-commerce-operators',
  'mcp-client-sage-knowledge-recall',
])

export function capabilitiesFilePath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.preferencesRuntimeCapabilities)
}

export type RuntimeCapabilitiesReadState =
  | { readonly state: 'absent' }
  | { readonly state: 'read'; readonly config: RuntimeCapabilitiesConfig }
  | { readonly state: 'corrupt'; readonly code: 'runtime-capabilities-corrupt'; readonly message: string }

export function readRuntimeCapabilitiesState(sageRoot: string): RuntimeCapabilitiesReadState {
  const file = capabilitiesFilePath(sageRoot)
  if (!existsSync(file)) return { state: 'absent' }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== RUNTIME_CAPABILITIES_SCHEMA) {
      return {
        state: 'corrupt',
        code: 'runtime-capabilities-corrupt',
        message: `runtime capabilities file has an unsupported schema (${file})`,
      }
    }
    const fallback: RuntimeCapabilitiesConfig = {
      ...DEFAULT_RUNTIME_CAPABILITIES,
      updatedAt: '1970-01-01T00:00:00.000Z',
    }
    const sandboxMode: SandboxMode = parsed.sandboxMode === 'read-only' ? 'read-only' : 'workspace-write'
    const approvalPreset = parseApprovalPreset(parsed.approvalPreset)
    const mp = isRecord(parsed.mobilePairing) ? parsed.mobilePairing : {}
    return {
      state: 'read',
      config: {
        sandboxMode,
        ...(approvalPreset === undefined ? {} : { approvalPreset }),
        agentTeamEnabled: parsed.agentTeamEnabled !== false,
        worktreeIsolationEnabled: parsed.worktreeIsolationEnabled === true,
        sessionSearchEnabled: parsed.sessionSearchEnabled === true,
        commerceOperatorsMcpEnabled: parsed.commerceOperatorsMcpEnabled !== false,
        knowledgeRecallMcpEnabled: parsed.knowledgeRecallMcpEnabled !== false,
        companionBrowserEnabled: parsed.companionBrowserEnabled === true,
        mobilePairing: {
          enabled: mp.enabled === true,
          pairingCode: typeof mp.pairingCode === 'string' ? mp.pairingCode : null,
          expiresAt: typeof mp.expiresAt === 'string' ? mp.expiresAt : null,
          allowLan: mp.allowLan === true,
        },
        computerUsePolicy: 'locked-adr-0500',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
      },
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return {
      state: 'corrupt',
      code: 'runtime-capabilities-corrupt',
      message: `runtime capabilities file is unreadable (${file}): ${detail}`,
    }
  }
}

export function readRuntimeCapabilities(sageRoot: string): RuntimeCapabilitiesConfig {
  const state = readRuntimeCapabilitiesState(sageRoot)
  if (state.state === 'read') return state.config
  return {
    ...DEFAULT_RUNTIME_CAPABILITIES,
    updatedAt: '1970-01-01T00:00:00.000Z',
  }
}

function writeCapabilitiesFile(sageRoot: string, cfg: RuntimeCapabilitiesConfig): boolean {
  return writeAtomicJson0600(capabilitiesFilePath(sageRoot), { schemaVersion: RUNTIME_CAPABILITIES_SCHEMA, ...cfg }).ok
}

function isCapabilityOwnedRow(row: unknown): boolean {
  if (!isRecord(row)) return false
  if (typeof row.id === 'string' && OWNED_CAPABILITY_ROW_IDS.has(row.id)) return true
  if (Array.isArray(row.insert)) {
    return row.insert.every((item) => isRecord(item) && typeof item.id === 'string' && OWNED_CAPABILITY_ROW_IDS.has(item.id))
  }
  return false
}

function resolveRuntimeAssetPath(relativePath: string): string {
  if (import.meta.url.startsWith('file://')) {
    return fileURLToPath(new URL(relativePath, import.meta.url))
  }
  return resolve(process.cwd(), 'lib/main', relativePath.replace(/^\.\.\//u, ''))
}

function buildBuiltInMcpRows(cfg: RuntimeCapabilitiesConfig, sageRoot?: string): unknown[] {
  const rows: unknown[] = []
  if (cfg.commerceOperatorsMcpEnabled) {
    const serverEntry = resolveRuntimeAssetPath('../commerce-mcp-server.js')
    rows.push({
      insert: [{
        id: 'mcp-client-sage-commerce-operators',
        name: '@deepseek-ai/dsh-mcp-client',
        config: {
          transport: 'stdio',
          serverName: 'sage-commerce-operators',
          command: process.execPath,
          args: [serverEntry],
          env: { ELECTRON_RUN_AS_NODE: '1' },
          cwd: '',
        },
      }],
    })
  }
  if (cfg.knowledgeRecallMcpEnabled && typeof sageRoot === 'string' && sageRoot !== '') {
    const recallServerEntry = resolveRuntimeAssetPath('../knowledge/knowledge-recall-mcp.js')
    rows.push({
      insert: [{
        id: 'mcp-client-sage-knowledge-recall',
        name: '@deepseek-ai/dsh-mcp-client',
        config: {
          transport: 'stdio',
          serverName: 'sage-knowledge-recall',
          command: process.execPath,
          args: [recallServerEntry, '--sage-root', sageRoot],
          env: { ELECTRON_RUN_AS_NODE: '1', SAGE_ROOT: sageRoot },
          cwd: '',
        },
      }],
    })
  }
  return rows
}

export function buildCapabilityPatchRows(cfg: RuntimeCapabilitiesConfig, sageRoot?: string): unknown[] {
  const rows: unknown[] = []
  if (cfg.sandboxMode === 'read-only') {
    rows.push({ id: 'sandbox-policy', config: { mode: 'read-only' } })
  }
  if (!cfg.agentTeamEnabled) {
    rows.push({ id: 'tool-agent-team', disabled: true })
  }
  if (cfg.sessionSearchEnabled) {
    rows.push({ id: 'session-query-sqlite', config: { path: ':memory:', openAt: 'first-search' } })
  }
  if (cfg.worktreeIsolationEnabled) {
    rows.push({
      insert: [
        { id: 'worktree', name: '@deepseek-ai/dsh-experimental-worktree' },
        { id: 'tool-worktree', name: '@deepseek-ai/dsh-experimental-tool-worktree' },
      ],
    })
  }
  rows.push(...buildBuiltInMcpRows(cfg, sageRoot))
  return rows
}

function readExistingNonCapabilityRows(patchFile: string): { ok: true; rows: unknown[] } | { ok: false } {
  if (!existsSync(patchFile)) return { ok: true, rows: [] }
  try {
    const stripped = readFileSync(patchFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
      .join('')
    if (stripped === '' || stripped === '[]') return { ok: true, rows: [] }
    const parsed: unknown = JSON.parse(stripped)
    if (!Array.isArray(parsed)) return { ok: false }
    return { ok: true, rows: parsed.filter((r) => !isCapabilityOwnedRow(r)) }
  } catch {
    return { ok: false }
  }
}

function writeLocalPatchAtomic(patchFile: string, rows: readonly unknown[]): boolean {
  if (rows.length === 0) {
    try { rmSync(patchFile, { force: true }); return true } catch { return false }
  }
  return writeAtomicJson0600(patchFile, rows).ok
}

function readExistingRawPatchRows(patchFile: string): { ok: true; rows: unknown[] } | { ok: false; message: string } {
  if (!existsSync(patchFile)) return { ok: true, rows: [] }
  try {
    const stripped = readFileSync(patchFile, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
      .join('')
    if (stripped === '' || stripped === '[]') return { ok: true, rows: [] }
    const parsed: unknown = JSON.parse(stripped)
    if (!Array.isArray(parsed)) {
      return { ok: false, message: `local patch file is not an array (${patchFile})` }
    }
    return { ok: true, rows: parsed }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `local patch file is unreadable (${patchFile}): ${detail}` }
  }
}

function collectPatchRowIds(rows: readonly unknown[]): Set<string> {
  const ids = new Set<string>()
  for (const row of rows) {
    if (!isRecord(row)) continue
    if (typeof row.id === 'string') ids.add(row.id)
    if (Array.isArray(row.insert)) {
      for (const item of row.insert) {
        if (isRecord(item) && typeof item.id === 'string') ids.add(item.id)
      }
    }
  }
  return ids
}

function insertRowId(row: unknown): string | null {
  if (!isRecord(row) || !Array.isArray(row.insert)) return null
  for (const item of row.insert) {
    if (isRecord(item) && typeof item.id === 'string') return item.id
  }
  return null
}

function probeFileBytes(filePath: string): { readonly ok: true; readonly bytes: Buffer | undefined } | { readonly ok: false } {
  if (!existsSync(filePath)) return { ok: true, bytes: undefined }
  try { return { ok: true, bytes: readFileSync(filePath) } } catch { return { ok: false } }
}

function restoreFileBytes(filePath: string, bytes: Buffer | undefined): boolean {
  if (bytes === undefined) {
    try { rmSync(filePath, { force: true }); return true } catch { return false }
  }
  return writeAtomicBytes0600(filePath, bytes).ok
}

export type EnsureRuntimeCapabilitiesResult =
  | { readonly ok: true; readonly changed: boolean; readonly addedRowIds: readonly string[] }
  | { readonly ok: false; readonly code: string; readonly message: string }

/**
 * Ensures built-in MCP server rows (Knowledge Recall & Commerce Operators) exist in
 * `cordis.local.patch.yml` for fresh AND existing `$SAGE_ROOT` profiles. Backfill is add-only
 * and idempotent: it preserves every user row, never adds a server the user explicitly disabled
 * in `runtime-capabilities.json`, and reports corrupt files as explicit diagnostics instead of
 * silently skipping or overwriting them.
 */
export function ensureRuntimeCapabilitiesPatchInitialized(paths: SagePaths): EnsureRuntimeCapabilitiesResult {
  const capFile = capabilitiesFilePath(paths.root)
  const patchFile = join(paths.root, LOCAL_PATCH_FILE)
  const capState = readRuntimeCapabilitiesState(paths.root)
  if (capState.state === 'corrupt') {
    return { ok: false, code: capState.code, message: capState.message }
  }
  const capExisted = capState.state === 'read'
  const initial: RuntimeCapabilitiesConfig = {
    ...DEFAULT_RUNTIME_CAPABILITIES,
    updatedAt: new Date().toISOString(),
  }
  const cfg = capState.state === 'read' ? capState.config : initial
  const patchState = readExistingRawPatchRows(patchFile)
  if (!patchState.ok) {
    return { ok: false, code: 'local-patch-unreadable', message: patchState.message }
  }
  const existingRows = patchState.rows
  const existingIds = collectPatchRowIds(existingRows)
  const missingRows: unknown[] = []
  const addedRowIds: string[] = []
  for (const row of buildBuiltInMcpRows(cfg, paths.root)) {
    const id = insertRowId(row)
    if (id === null || existingIds.has(id)) continue
    missingRows.push(row)
    addedRowIds.push(id)
  }
  if (missingRows.length === 0) {
    return { ok: true, changed: false, addedRowIds: [] }
  }
  const originalPatch = probeFileBytes(patchFile)
  if (!originalPatch.ok) {
    return { ok: false, code: 'local-patch-unreadable', message: `local patch file is unreadable (${patchFile})` }
  }
  if (!writeLocalPatchAtomic(patchFile, [...existingRows, ...missingRows])) {
    restoreFileBytes(patchFile, originalPatch.bytes)
    return { ok: false, code: 'local-patch-write-failed', message: `failed to write local patch (${patchFile})` }
  }
  if (!capExisted && !writeCapabilitiesFile(paths.root, initial)) {
    restoreFileBytes(patchFile, originalPatch.bytes)
    return { ok: false, code: 'capabilities-write-failed', message: `failed to write runtime capabilities (${capFile})` }
  }
  return { ok: true, changed: true, addedRowIds }
}

export function ensureRuntimeCapabilitiesPatchInitializedSync(paths: SagePaths): boolean {
  const result = ensureRuntimeCapabilitiesPatchInitialized(paths)
  if (!result.ok) {
    process.stderr.write(`sage shell: ${result.code}: ${result.message}\n`)
    return false
  }
  return result.changed
}

export async function updateRuntimeCapabilities(
  paths: SagePaths,
  patch: RuntimeCapabilitiesPatch,
  remintFn?: (input: { readonly patchBytes: Buffer | undefined; readonly writePatch: () => boolean }) => Promise<LocalPatchWriteOutcome>,
  options?: { readonly skipMutex?: boolean },
): Promise<
  | { readonly ok: true; readonly config: RuntimeCapabilitiesConfig }
  | { readonly ok: false; readonly code: string }
> {
  const run = async (): Promise<
    | { readonly ok: true; readonly config: RuntimeCapabilitiesConfig }
    | { readonly ok: false; readonly code: string }
  > => {
    const capState = readRuntimeCapabilitiesState(paths.root)
    if (capState.state === 'corrupt') return { ok: false, code: capState.code }
    const prev = capState.state === 'read' ? capState.config : readRuntimeCapabilities(paths.root)
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()

    const nextAllowLan = patch.mobilePairingAllowLan ?? (prev.mobilePairing.allowLan === true)
    let mobilePairing: MobilePairingState = { ...prev.mobilePairing, allowLan: nextAllowLan }
    if (patch.mobilePairingAction === 'mint') {
      const code = String(randomInt(100_000, 1_000_000))
      mobilePairing = {
        enabled: true,
        pairingCode: code,
        expiresAt: new Date(nowMs + 10 * 60_000).toISOString(),
        allowLan: nextAllowLan,
      }
    } else if (patch.mobilePairingAction === 'revoke') {
      mobilePairing = { enabled: false, pairingCode: null, expiresAt: null, allowLan: nextAllowLan }
    }

    const nextSandboxMode = patch.sandboxMode ?? prev.sandboxMode
    const nextApprovalPreset = patch.approvalPreset
      ?? (patch.sandboxMode !== undefined ? presetForSandboxMode(nextSandboxMode) : prev.approvalPreset)
    const next: RuntimeCapabilitiesConfig = {
      sandboxMode: nextSandboxMode,
      ...(nextApprovalPreset === undefined ? {} : { approvalPreset: nextApprovalPreset }),
      agentTeamEnabled: patch.agentTeamEnabled ?? prev.agentTeamEnabled,
      worktreeIsolationEnabled: patch.worktreeIsolationEnabled ?? prev.worktreeIsolationEnabled,
      sessionSearchEnabled: patch.sessionSearchEnabled ?? prev.sessionSearchEnabled,
      commerceOperatorsMcpEnabled: patch.commerceOperatorsMcpEnabled ?? prev.commerceOperatorsMcpEnabled,
      knowledgeRecallMcpEnabled: patch.knowledgeRecallMcpEnabled ?? prev.knowledgeRecallMcpEnabled,
      companionBrowserEnabled: patch.companionBrowserEnabled ?? prev.companionBrowserEnabled,
      mobilePairing,
      computerUsePolicy: 'locked-adr-0500',
      updatedAt: nowIso,
    }

    const patchFile = join(paths.root, LOCAL_PATCH_FILE)
    const capFile = capabilitiesFilePath(paths.root)
    const preserved = readExistingNonCapabilityRows(patchFile)
    if (!preserved.ok) return { ok: false, code: 'local-patch-unreadable' }

    const combinedRows = [...preserved.rows, ...buildCapabilityPatchRows(next, paths.root)]
    const patchBytes = combinedRows.length === 0 ? undefined : Buffer.from(`${JSON.stringify(combinedRows, null, 2)}\n`, 'utf8')
    const originalPatch = probeFileBytes(patchFile)
    if (!originalPatch.ok) return { ok: false, code: 'local-patch-unreadable' }
    const originalCap = probeFileBytes(capFile)
    if (!originalCap.ok) return { ok: false, code: 'capabilities-unreadable' }
    if (!writeCapabilitiesFile(paths.root, next)) return { ok: false, code: 'capabilities-write-failed' }

    const rollback = (): boolean => {
      const patchRestored = restoreFileBytes(patchFile, originalPatch.bytes)
      const capRestored = restoreFileBytes(capFile, originalCap.bytes)
      return patchRestored && capRestored
    }
    const remint = remintFn ?? ((inp) => applyLocalPatchRemint({ paths, ...inp }))
    try {
      const outcome = await remint({
        patchBytes,
        writePatch: () => writeLocalPatchAtomic(patchFile, combinedRows),
      })
      if (outcome.kind === 'refused') {
        const restored = rollback()
        return { ok: false, code: restored ? outcome.code : `${outcome.code}-rollback-failed` }
      }
    } catch (error) {
      const restored = rollback()
      const detailCode = isRecord(error) && typeof error.code === 'string' && error.code !== ''
        ? error.code
        : 'remint-failed'
      return { ok: false, code: restored ? detailCode : `${detailCode}-rollback-failed` }
    }
    return { ok: true, config: next }
  }
  return options?.skipMutex === true ? run() : withLocalPatchMutex(paths.root, run)
}

export function readD97ApprovalPreset(pathsOrRoot: SagePaths | string): D97PermApprovalPreset {
  const root = typeof pathsOrRoot === 'string' ? pathsOrRoot : pathsOrRoot.root
  const cfg = readRuntimeCapabilities(root)
  return cfg.approvalPreset ?? presetForSandboxMode(cfg.sandboxMode)
}

export async function setD97PermissionPreset(
  paths: SagePaths,
  preset: D97PermApprovalPreset,
  remintLocalPatch?: (input: { readonly patchBytes: Buffer | undefined; readonly writePatch: () => boolean }) => Promise<LocalPatchWriteOutcome>,
): Promise<
  | { readonly ok: true; readonly preset: D97PermApprovalPreset; readonly config: RuntimeCapabilitiesConfig }
  | { readonly ok: false; readonly code: string }
> {
  if (parseApprovalPreset(preset) === undefined) return { ok: false, code: 'invalid-permission-preset' }
  const sandboxMode: SandboxMode = preset === 'read-only' ? 'read-only' : 'workspace-write'
  const outcome = await updateRuntimeCapabilities(paths, { sandboxMode, approvalPreset: preset }, remintLocalPatch)
  if (!outcome.ok) return outcome
  return { ok: true, preset, config: outcome.config }
}
