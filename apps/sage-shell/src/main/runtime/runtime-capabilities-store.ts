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
import { applyLocalPatchRemint, type LocalPatchWriteOutcome } from './generation-remint.js'
import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const RUNTIME_CAPABILITIES_SCHEMA = 'sage.runtime-capabilities.v1'

export type SandboxMode = 'workspace-write' | 'read-only'

export interface MobilePairingState {
  readonly enabled: boolean
  readonly pairingCode: string | null
  readonly expiresAt: string | null
  readonly allowLan?: boolean
}

export interface RuntimeCapabilitiesConfig {
  readonly sandboxMode: SandboxMode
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

export function readRuntimeCapabilities(sageRoot: string): RuntimeCapabilitiesConfig {
  const file = capabilitiesFilePath(sageRoot)
  const fallback: RuntimeCapabilitiesConfig = {
    ...DEFAULT_RUNTIME_CAPABILITIES,
    updatedAt: '1970-01-01T00:00:00.000Z',
  }
  if (!existsSync(file)) return fallback
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(parsed) || parsed.schemaVersion !== RUNTIME_CAPABILITIES_SCHEMA) return fallback
    const sandboxMode: SandboxMode = parsed.sandboxMode === 'read-only' ? 'read-only' : 'workspace-write'
    const mp = isRecord(parsed.mobilePairing) ? parsed.mobilePairing : {}
    return {
      sandboxMode,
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
    }
  } catch {
    return fallback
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

export function applyRuntimeCapabilitiesSync(
  paths: SagePaths,
  patch: RuntimeCapabilitiesPatch,
):
  | { readonly ok: true; readonly config: RuntimeCapabilitiesConfig }
  | { readonly ok: false; readonly code: string } {
  const prev = readRuntimeCapabilities(paths.root)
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

  const next: RuntimeCapabilitiesConfig = {
    sandboxMode: patch.sandboxMode ?? prev.sandboxMode,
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
  const preserved = readExistingNonCapabilityRows(patchFile)
  if (!preserved.ok) return { ok: false, code: 'local-patch-unreadable' }

  const combinedRows = [...preserved.rows, ...buildCapabilityPatchRows(next, paths.root)]
  if (!writeLocalPatchAtomic(patchFile, combinedRows)) return { ok: false, code: 'local-patch-write-failed' }
  if (!writeCapabilitiesFile(paths.root, next)) return { ok: false, code: 'capabilities-write-failed' }
  const patchBytes = combinedRows.length === 0 ? undefined : Buffer.from(`${JSON.stringify(combinedRows, null, 2)}\n`, 'utf8')
  void applyLocalPatchRemint({ paths, patchBytes, writePatch: () => true }).catch(() => undefined)
  return { ok: true, config: next }
}

/**
 * Ensures first-boot `$SAGE_ROOT` materializes built-in MCP server rows (Knowledge Recall &
 * Commerce Operators) into `cordis.local.patch.yml` and `runtime-capabilities.json` BEFORE
 * `reconcileGenerationPairingAtBoot` and `host.start()` so MCP tools work out of the box without
 * requiring a user toggle+restart. Safe-mode resets or explicit user preferences remain untouched.
 */
export function ensureRuntimeCapabilitiesPatchInitializedSync(paths: SagePaths): boolean {
  const capFile = capabilitiesFilePath(paths.root)
  const patchFile = join(paths.root, LOCAL_PATCH_FILE)
  if (existsSync(capFile) || existsSync(patchFile)) return false
  const initial: RuntimeCapabilitiesConfig = {
    ...DEFAULT_RUNTIME_CAPABILITIES,
    updatedAt: new Date().toISOString(),
  }
  const rows = buildCapabilityPatchRows(initial, paths.root)
  if (rows.length === 0) return false
  if (!writeLocalPatchAtomic(patchFile, rows)) return false
  return writeCapabilitiesFile(paths.root, initial)
}

export async function updateRuntimeCapabilities(
  paths: SagePaths,
  patch: RuntimeCapabilitiesPatch,
  remintFn?: (input: { readonly patchBytes: Buffer | undefined; readonly writePatch: () => boolean }) => Promise<LocalPatchWriteOutcome>,
): Promise<
  | { readonly ok: true; readonly config: RuntimeCapabilitiesConfig }
  | { readonly ok: false; readonly code: string }
> {
  const prev = readRuntimeCapabilities(paths.root)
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

  const next: RuntimeCapabilitiesConfig = {
    sandboxMode: patch.sandboxMode ?? prev.sandboxMode,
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
  const preserved = readExistingNonCapabilityRows(patchFile)
  if (!preserved.ok) return { ok: false, code: 'local-patch-unreadable' }

  const combinedRows = [...preserved.rows, ...buildCapabilityPatchRows(next, paths.root)]
  const patchBytes = combinedRows.length === 0 ? undefined : Buffer.from(`${JSON.stringify(combinedRows, null, 2)}\n`, 'utf8')
  const remint = remintFn ?? ((inp) => applyLocalPatchRemint({ paths, ...inp }))
  const outcome = await remint({
    patchBytes,
    writePatch: () => writeLocalPatchAtomic(patchFile, combinedRows),
  })
  if (outcome.kind === 'refused') return { ok: false, code: outcome.code }
  if (!writeCapabilitiesFile(paths.root, next)) return { ok: false, code: 'capabilities-write-failed' }
  return { ok: true, config: next }
}
