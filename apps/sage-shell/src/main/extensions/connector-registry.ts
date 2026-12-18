/**
 * Universal ConnectorRegistry & L1 Manifest Auto-Discovery (MCP-HOST-01 & SAGE-W1-02, `ADR-0666`):
 * - Compatible with standard `{ "mcpServers": { "<id>": { ... } } }` plus optional `sage` block.
 * - Maintains strict isolation & deep freeze between `ad_kb` (`https://ad.sagegogo.com/mcp/`) and
 *   `ad_growth` (`https://aigc.sagegogo.com/mcp`) enterprise presets.
 * - Corrupt `registry.json` resilience (`registry.json.corrupt.<ts>.bak` `0600` + empty-safe boot).
 * - Authenticated manifest discovery (`/.well-known/mcp.json` -> `/api/v4/mcp-manifest` with decrypted
 *   `Authorization` / `X-MCP-Token`), 3-step `revokeConnector` wipe, and zero-secret `exportSanitizedConnectors`.
 */
import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { freezeDeep } from '../../base/freeze.js'
import {
  DEFAULT_WAIT_BUDGET_SEC,
  PRODUCT_SLUG_RE,
  SECRET_PLACEHOLDER_EXACT_RE,
  extractSecretPlaceholders,
  isValidProductSlug,
  normalizeProductSlug,
  type ConnectorTier,
  type L1McpManifest,
  type SageGovernanceConfig,
  type SanitizedConnectorView,
  type UnannotatedToolFallback,
  type UniversalConnectorRecord,
  type UniversalTransport,
} from '../../base/mcp-universal-contract.js'
import { isRecord } from '../../base/record.js'
import { createRedactingRingLogger, type RedactingRingLogger } from '../../base/redacting-ring-logger.js'
import { safeJsonParse } from '../../base/safe-json.js'
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { checkRedirectHop, checkSsrfUrl } from '../security/ssrf-guard.js'
import type { ConnectorSecretVault } from './connector-secret-vault.js'
import {
  isSensitiveEnvKeyName,
  isSensitiveHeaderKeyName,
  looksLikeHighEntropySecret,
  projectConnectorForRenderer,
  scrubConnectorSecrets,
  type ConnectorScrubErrorCode,
  type UrlQuerySecretMode,
} from './secret-scrubber.js'

const { O_NOFOLLOW, O_RDONLY } = constants
const MAX_REGISTRY_BYTES = 2 * 1024 * 1024

export const CONNECTORS_REGISTRY_SCHEMA = 'sage.connectors.registry.v1'

export const AD_GROWTH_AVAILABLE_TOOLSETS = freezeDeep([
  'core',
  'meta_ops',
  'creative_compliance',
  'omnichannel',
  'causal_defense',
  'data_hub_admin',
] as const)

export interface EnterpriseConnectorPreset {
  readonly id: 'ad_kb' | 'ad_growth'
  readonly displayName: string
  readonly canonicalUrl: string
  readonly availableToolsets?: readonly string[]
  readonly defaultToolsets?: readonly string[]
  readonly sage: SageGovernanceConfig
}

export const ENTERPRISE_CONNECTOR_PRESETS: Readonly<Record<'ad_kb' | 'ad_growth', EnterpriseConnectorPreset>> =
  freezeDeep({
    ad_kb: {
      id: 'ad_kb',
      displayName: 'AD-Agent 广告投放知识库',
      canonicalUrl: 'https://ad.sagegogo.com/mcp/',
      sage: {
        tier: 'L1-EMG',
        productSlug: 'ad_kb',
        transport: 'streamable-http',
        waitBudgetSec: DEFAULT_WAIT_BUDGET_SEC,
        unannotatedToolFallback: 'require-approval',
      },
    },
    ad_growth: {
      id: 'ad_growth',
      displayName: 'AD-Growth 双脑增长与数据枢纽',
      canonicalUrl: 'https://aigc.sagegogo.com/mcp',
      availableToolsets: AD_GROWTH_AVAILABLE_TOOLSETS,
      defaultToolsets: ['core'],
      sage: {
        tier: 'L1-EMG',
        productSlug: 'ad_growth',
        transport: 'streamable-http',
        toolsets: ['core'],
        waitBudgetSec: DEFAULT_WAIT_BUDGET_SEC,
        unannotatedToolFallback: 'require-approval',
      },
    },
  })

interface PersistedRegistryEnvelope {
  readonly schemaVersion: typeof CONNECTORS_REGISTRY_SCHEMA
  readonly updatedAt: string
  readonly connectors: Record<string, UniversalConnectorRecord>
}

export type RegistryImportOutcome =
  | {
    readonly ok: true
    readonly connectors: readonly SanitizedConnectorView[]
    readonly strippedQueryParamsById: Readonly<Record<string, readonly string[]>>
  }
  | {
    readonly ok: false
    readonly code:
      | 'mcp-json-invalid'
      | 'mcp-json-empty'
      | 'mcp-connector-invalid'
      | 'connector-slug-conflict'
      | ConnectorScrubErrorCode
    readonly connectorId?: string
  }

export type ManifestDiscoveryOutcome =
  | { readonly ok: true; readonly manifest: L1McpManifest; readonly sourceUrl: string }
  | { readonly ok: false; readonly code: string }

export interface ConnectorRevocationOutcome {
  readonly ok: boolean
  readonly purgedSecretRefs: readonly string[]
  readonly terminated: boolean
}

export interface SanitizedExportEnvelope {
  readonly mcpServers: Readonly<Record<string, Record<string, unknown>>>
}

export function connectorRegistryPath(sageRoot: string): string {
  return join(sageRoot, DATA_FILES.connectorsRegistry)
}

function parseTransport(raw: unknown, hasCommand: boolean, hasUrl: boolean): UniversalTransport | null {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase()
    if (normalized === 'streamable-http' || normalized === 'http') return 'streamable-http'
    if (normalized === 'sse') return 'sse'
    if (normalized === 'auto-http') return 'auto-http'
    if (normalized === 'stdio') return 'stdio'
    return null
  }
  if (hasCommand) return 'stdio'
  if (hasUrl) return 'auto-http'
  return null
}

function parseStringArrayField(raw: unknown): readonly string[] | undefined {
  if (raw === undefined || !Array.isArray(raw)) return undefined
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim())
}

function parseSageGovernance(
  connectorId: string,
  spec: Record<string, unknown>,
  inferredTransport: UniversalTransport,
): SageGovernanceConfig | null {
  const rawSage = spec.sage
  if (rawSage !== undefined && !isRecord(rawSage)) return null
  const sageObj = rawSage ?? {}

  const tier: ConnectorTier = sageObj.tier === 'L1-EMG' ? 'L1-EMG' : 'L0-UNIVERSAL'
  if (sageObj.tier !== undefined && sageObj.tier !== 'L1-EMG' && sageObj.tier !== 'L0-UNIVERSAL') {
    return null
  }

  let productSlug: string
  if (sageObj.productSlug !== undefined) {
    if (typeof sageObj.productSlug !== 'string') return null
    const candidate = sageObj.productSlug.trim()
    if (!isValidProductSlug(candidate)) return null
    productSlug = candidate
  } else {
    productSlug = normalizeProductSlug(connectorId)
  }
  if (!PRODUCT_SLUG_RE.test(productSlug)) return null

  const transport = sageObj.transport !== undefined
    ? parseTransport(sageObj.transport, inferredTransport === 'stdio', inferredTransport !== 'stdio')
    : inferredTransport
  if (transport === null) return null

  const waitBudgetSec = typeof sageObj.waitBudgetSec === 'number'
    && Number.isFinite(sageObj.waitBudgetSec)
    && sageObj.waitBudgetSec > 0
    && sageObj.waitBudgetSec <= 300
    ? Math.trunc(sageObj.waitBudgetSec)
    : DEFAULT_WAIT_BUDGET_SEC

  const fallback: UnannotatedToolFallback = sageObj.unannotatedToolFallback === 'deny'
    ? 'deny'
    : 'require-approval'
  if (
    sageObj.unannotatedToolFallback !== undefined
    && sageObj.unannotatedToolFallback !== 'require-approval'
    && sageObj.unannotatedToolFallback !== 'deny'
  ) {
    return null
  }

  const toolsets = parseStringArrayField(sageObj.toolsets)
  const allowedTools = parseStringArrayField(sageObj.allowedTools)
  const blockedTools = parseStringArrayField(sageObj.blockedTools)
  const bindExperts = parseStringArrayField(sageObj.bindExperts)
  const bindMatterTypes = parseStringArrayField(sageObj.bindMatterTypes)

  return {
    tier,
    productSlug,
    transport,
    ...(toolsets === undefined ? {} : { toolsets }),
    waitBudgetSec,
    ...(allowedTools === undefined ? {} : { allowedTools }),
    ...(blockedTools === undefined ? {} : { blockedTools }),
    ...(bindExperts === undefined ? {} : { bindExperts }),
    ...(bindMatterTypes === undefined ? {} : { bindMatterTypes }),
    unannotatedToolFallback: fallback,
  }
}

function quarantineCorruptRegistryFile(filePath: string, timestampMs: number): void {
  const backupPath = `${filePath}.corrupt.${String(timestampMs)}.bak`
  try {
    renameSync(filePath, backupPath)
    chmodSync(backupPath, 0o600)
  } catch {
    // Best-effort backup; cold start still proceeds with empty safe map
  }
}

function readRegistryMap(filePath: string, nowMs: () => number): Record<string, UniversalConnectorRecord> | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_REGISTRY_BYTES) {
    return null
  }
  if (st.size === 0) {
    quarantineCorruptRegistryFile(filePath, nowMs())
    return {}
  }
  let raw: string
  try {
    const fd = openSync(filePath, O_RDONLY | O_NOFOLLOW)
    try {
      raw = readFileSync(fd, 'utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }

  const parsedOutcome = safeJsonParse(raw)
  if (!parsedOutcome.ok) {
    quarantineCorruptRegistryFile(filePath, nowMs())
    return {}
  }
  const parsed = parsedOutcome.value
  if (!isRecord(parsed) || parsed.schemaVersion !== CONNECTORS_REGISTRY_SCHEMA || !isRecord(parsed.connectors)) {
    quarantineCorruptRegistryFile(filePath, nowMs())
    return {}
  }

  const out: Record<string, UniversalConnectorRecord> = {}
  for (const [id, item] of Object.entries(parsed.connectors)) {
    if (!isRecord(item) || typeof item.id !== 'string' || !isRecord(item.sage) || typeof item.sage.productSlug !== 'string') {
      quarantineCorruptRegistryFile(filePath, nowMs())
      return {}
    }
    out[id] = item as unknown as UniversalConnectorRecord
  }
  return out
}

function writeRegistryMap(filePath: string, connectors: Record<string, UniversalConnectorRecord>, nowIso: string): boolean {
  const dir = dirname(filePath)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
  } catch {
    return false
  }
  const envelope: PersistedRegistryEnvelope = {
    schemaVersion: CONNECTORS_REGISTRY_SCHEMA,
    updatedAt: nowIso,
    connectors,
  }
  const written = writeAtomicJson0600Fsync(filePath, envelope)
  if (!written.ok) return false
  try {
    chmodSync(filePath, 0o600)
  } catch {
    return false
  }
  return true
}

function extractManifestAuthHeaders(
  input: {
    readonly headers?: Readonly<Record<string, string>>
    readonly token?: string
    readonly vault?: ConnectorSecretVault
  },
): Record<string, string> {
  const rawCombined: Record<string, string> = {}
  if (input.headers !== undefined) {
    for (const [key, val] of Object.entries(input.headers)) {
      if (typeof val === 'string' && val.trim() !== '') rawCombined[key] = val.trim()
    }
  }
  if (input.token !== undefined && input.token.trim() !== '') {
    const tok = input.token.trim()
    rawCombined.Authorization = /^Bearer\s+/iu.test(tok) ? tok : `Bearer ${tok}`
  }
  if (Object.keys(rawCombined).length === 0) return {}

  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(rawCombined)) {
    const lower = key.trim().toLowerCase()
    if (lower !== 'authorization' && lower !== 'x-mcp-token') continue
    const exact = SECRET_PLACEHOLDER_EXACT_RE.exec(val.trim())
    if (exact !== null && exact[2] !== undefined) {
      if (input.vault === undefined) continue
      const plain = input.vault.getSecret(exact[2])
      if (plain === null) continue
      const prefix = exact[1] ?? ''
      out[key] = prefix !== '' && /^Bearer\s+/iu.test(plain) ? plain : `${prefix}${plain}`
    } else if (val.includes('{{secret:')) {
      if (input.vault === undefined) continue
      let missing = false
      const resolved = val.replace(/\{\{secret:(mcp_[a-z0-9_]{2,80})\}\}/gu, (_full, refId: string) => {
        const plain = input.vault!.getSecret(refId)
        if (plain === null) {
          missing = true
          return ''
        }
        return plain
      })
      if (!missing && resolved.trim() !== '') out[key] = resolved
    } else {
      out[key] = val
    }
  }
  return out
}

async function fetchManifestCandidate(
  url: string,
  fetchImpl: typeof fetch,
  allowLoopback: boolean,
  timeoutMs: number,
  authHeaders: Readonly<Record<string, string>>,
): Promise<Response | null> {
  const initial = checkSsrfUrl(url, { allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'], allowLoopback })
  if (!initial.ok) return null
  const initialOrigin = new URL(initial.url).origin
  let currentUrl = initial.url
  let currentHeaders: Record<string, string> = { accept: 'application/json', ...authHeaders }

  for (let hop = 0; hop < 4; hop += 1) {
    const resp = await fetchImpl(currentUrl, {
      method: 'GET',
      headers: currentHeaders,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location')
      if (loc === null || loc.trim() === '') return null
      const nextHop = checkRedirectHop(currentUrl, loc, {
        allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'],
        allowLoopback,
      })
      if (!nextHop.ok) return null
      if (new URL(nextHop.url).origin !== initialOrigin) {
        currentHeaders = { accept: 'application/json' }
      }
      currentUrl = nextHop.url
      continue
    }
    return resp
  }
  return null
}

function parseManifestBody(raw: unknown, fallbackOrigin: string): L1McpManifest | null {
  if (!isRecord(raw)) return null
  const displayName = typeof raw.displayName === 'string' && raw.displayName.trim() !== ''
    ? raw.displayName.trim()
    : typeof raw.name === 'string' && raw.name.trim() !== ''
      ? raw.name.trim()
      : undefined
  const rawSlug = typeof raw.productSlug === 'string'
    ? raw.productSlug
    : typeof raw.slug === 'string'
      ? raw.slug
      : undefined
  const productSlug = rawSlug !== undefined && rawSlug.trim() !== ''
    ? normalizeProductSlug(rawSlug)
    : undefined
  const url = typeof raw.mcpUrl === 'string' && raw.mcpUrl.trim() !== ''
    ? raw.mcpUrl.trim()
    : typeof raw.url === 'string' && raw.url.trim() !== ''
      ? raw.url.trim()
      : typeof raw.endpoint === 'string' && raw.endpoint.trim() !== ''
        ? new URL(raw.endpoint.trim(), fallbackOrigin).toString()
        : undefined
  const transport = parseTransport(raw.transport, false, true) ?? undefined
  const availableToolsets = parseStringArrayField(raw.availableToolsets ?? raw.toolsets)
  const defaultToolsets = parseStringArrayField(raw.defaultToolsets ?? raw.toolsets)
  const waitBudgetSec = typeof raw.waitBudgetSec === 'number' && Number.isFinite(raw.waitBudgetSec) && raw.waitBudgetSec > 0
    ? Math.trunc(raw.waitBudgetSec)
    : undefined

  return {
    ...(displayName === undefined ? {} : { displayName }),
    ...(productSlug === undefined ? {} : { productSlug }),
    ...(url === undefined ? {} : { url }),
    ...(transport === undefined ? {} : { transport }),
    ...(defaultToolsets === undefined ? {} : { toolsets: defaultToolsets }),
    ...(availableToolsets === undefined ? {} : { availableToolsets }),
    ...(waitBudgetSec === undefined ? {} : { waitBudgetSec }),
  }
}

export interface DiscoverManifestOptions {
  readonly fetchImpl?: typeof fetch
  readonly allowLoopback?: boolean
  readonly allowPrivateNetwork?: boolean
  readonly timeoutMs?: number
  readonly headers?: Readonly<Record<string, string>>
  readonly token?: string
  readonly vault?: ConnectorSecretVault
  readonly productSlug?: string
  readonly connectorId?: string
}

export async function discoverL1Manifest(
  baseUrl: string,
  options?: DiscoverManifestOptions,
): Promise<ManifestDiscoveryOutcome> {
  const allowLoopback = options?.allowLoopback === true || options?.allowPrivateNetwork === true
  const verdict = checkSsrfUrl(baseUrl, {
    allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'],
    allowLoopback,
  })
  if (!verdict.ok) {
    return { ok: false, code: verdict.code }
  }
  const fetchImpl = options?.fetchImpl ?? fetch
  const timeoutMs = options?.timeoutMs ?? 8_000
  const origin = new URL(verdict.url).origin
  const authHeaders = extractManifestAuthHeaders({
    ...(options?.headers === undefined ? {} : { headers: options.headers }),
    ...(options?.token === undefined ? {} : { token: options.token }),
    ...(options?.vault === undefined ? {} : { vault: options.vault }),
  })
  const candidates = [`${origin}/.well-known/mcp.json`, `${origin}/api/v4/mcp-manifest`]

  for (const candidateUrl of candidates) {
    try {
      const resp = await fetchManifestCandidate(candidateUrl, fetchImpl, allowLoopback, timeoutMs, authHeaders)
      if (resp === null || !resp.ok) continue
      const rawText = await resp.text()
      const parsedJson = safeJsonParse(rawText)
      if (!parsedJson.ok) continue
      const parsed = parseManifestBody(parsedJson.value, origin)
      if (parsed !== null) {
        return { ok: true, manifest: parsed, sourceUrl: candidateUrl }
      }
    } catch {
      // Try fallback candidate
    }
  }
  return { ok: false, code: 'mcp-manifest-not-found' }
}

function sanitizeMapForSafeExport(
  source: Readonly<Record<string, string>> | undefined,
  kind: 'header' | 'env',
): Readonly<Record<string, string>> | undefined {
  if (source === undefined) return undefined
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(source)) {
    const isSecret = extractSecretPlaceholders(val).length > 0
      || looksLikeHighEntropySecret(val)
      || (kind === 'header' ? isSensitiveHeaderKeyName(key) : isSensitiveEnvKeyName(key))
    out[key] = isSecret ? '' : val
  }
  return Object.keys(out).length === 0 ? undefined : out
}

export interface ConnectorRegistry {
  readonly filePath: string
  importMcpServersJson(
    rawOrObj: string | Record<string, unknown>,
    options?: { readonly querySecretMode?: UrlQuerySecretMode },
  ): RegistryImportOutcome
  upsertConnector(
    id: string,
    spec: Record<string, unknown>,
    options?: { readonly querySecretMode?: UrlQuerySecretMode },
  ): RegistryImportOutcome
  installPreset(
    presetId: 'ad_kb' | 'ad_growth',
    options?: { readonly token?: string; readonly toolsets?: readonly string[] },
  ): RegistryImportOutcome
  removeConnector(id: string, options?: { readonly clearSecrets?: boolean }): boolean
  revokeConnector(
    id: string,
    options?: { readonly terminateSession?: (record: UniversalConnectorRecord) => void | Promise<void> },
  ): Promise<ConnectorRevocationOutcome>
  exportSanitizedConnectors(): SanitizedExportEnvelope
  getConnectorLogger(id: string): RedactingRingLogger
  listSanitized(): readonly SanitizedConnectorView[]
  getRecord(id: string): UniversalConnectorRecord | undefined
  getAllRecords(): readonly UniversalConnectorRecord[]
  discoverManifest(
    baseUrl: string,
    options?: Omit<DiscoverManifestOptions, 'fetchImpl' | 'vault'>,
  ): Promise<ManifestDiscoveryOutcome>
}

export function createConnectorRegistry(options: {
  readonly sageRoot: string
  readonly vault: ConnectorSecretVault
  readonly homeDir?: string
  readonly protectedRoots?: readonly string[]
  readonly fetchImpl?: typeof fetch
  readonly now?: () => string
  readonly nowMs?: () => number
  readonly onTerminateConnector?: (record: UniversalConnectorRecord) => void | Promise<void>
}): ConnectorRegistry {
  const filePath = connectorRegistryPath(options.sageRoot)
  const now = options.now ?? (() => new Date().toISOString())
  const nowMs = options.nowMs ?? (() => Date.now())
  const protectedRoots = [options.sageRoot, ...(options.protectedRoots ?? [])]
  const connectorLoggers = new Map<string, RedactingRingLogger>()

  const purgeConnectorSecretRefs = (
    removed: UniversalConnectorRecord,
    remainingMap: Readonly<Record<string, UniversalConnectorRecord>>,
  ): readonly string[] => {
    const referencedByOthers = new Set(
      Object.values(remainingMap).flatMap((rec) =>
        projectConnectorForRenderer(rec, options.vault).secretEntries.map((s) => s.secretRef),
      ),
    )
    const candidateRefs = new Set<string>(
      projectConnectorForRenderer(removed, options.vault).secretEntries.map((s) => s.secretRef),
    )
    const slugPrefix = `mcp_${removed.sage.productSlug}_`
    for (const refId of options.vault.listSecretRefs()) {
      if (refId.startsWith(slugPrefix)) candidateRefs.add(refId)
    }
    const purged: string[] = []
    for (const refId of [...candidateRefs].sort((a, b) => a.localeCompare(b, 'en'))) {
      if (!referencedByOthers.has(refId) && options.vault.deleteSecret(refId)) {
        purged.push(refId)
      }
    }
    return purged
  }

  const upsertEntries = (
    serverEntries: readonly [string, unknown][],
    querySecretMode?: UrlQuerySecretMode,
  ): RegistryImportOutcome => {
    const existing = readRegistryMap(filePath, nowMs)
    if (existing === null) {
      return { ok: false, code: 'persistence-unavailable' }
    }
    const nextMap: Record<string, UniversalConnectorRecord> = { ...existing }
    const updatedViews: SanitizedConnectorView[] = []
    const strippedQueryParamsById: Record<string, readonly string[]> = {}
    const timestamp = now()

    for (const [rawId, rawSpec] of serverEntries) {
      const id = rawId.trim()
      if (id === '' || id.length > 64 || !isRecord(rawSpec)) {
        return { ok: false, code: 'mcp-connector-invalid', connectorId: id || rawId }
      }

      const hasCommand = typeof rawSpec.command === 'string' && rawSpec.command.trim() !== ''
      const hasUrl = typeof rawSpec.url === 'string' && rawSpec.url.trim() !== ''
      const topTransport = parseTransport(rawSpec.type ?? rawSpec.transport, hasCommand, hasUrl)
      if (topTransport === null) {
        return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
      }

      const sage = parseSageGovernance(id, rawSpec, topTransport)
      if (sage === null) {
        return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
      }

      const conflicting = Object.values(nextMap).find(
        (other) => other.id !== id && other.sage.productSlug === sage.productSlug,
      )
      if (conflicting !== undefined) {
        return { ok: false, code: 'connector-slug-conflict', connectorId: id }
      }

      const displayName = typeof rawSpec.displayName === 'string' && rawSpec.displayName.trim() !== ''
        ? rawSpec.displayName.trim()
        : id

      if (sage.transport === 'stdio') {
        const command = typeof rawSpec.command === 'string' ? rawSpec.command.trim() : ''
        if (command === '') {
          return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
        }
        const args = rawSpec.args === undefined
          ? []
          : Array.isArray(rawSpec.args) && rawSpec.args.every((a) => typeof a === 'string')
            ? [...(rawSpec.args as readonly string[])]
            : null
        if (args === null) {
          return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
        }
        const cwd = typeof rawSpec.cwd === 'string' && rawSpec.cwd.trim() !== '' ? rawSpec.cwd.trim() : undefined
        const rawEnv = rawSpec.env === undefined ? {} : rawSpec.env
        if (!isRecord(rawEnv)) {
          return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
        }

        const scrubbed = scrubConnectorSecrets(
          {
            productSlug: sage.productSlug,
            args,
            ...(cwd === undefined ? {} : { cwd }),
            ...(options.homeDir === undefined ? {} : { homeDir: options.homeDir }),
            protectedRoots,
            env: rawEnv as Readonly<Record<string, string | undefined | null>>,
            ...(querySecretMode === undefined ? {} : { querySecretMode }),
          },
          options.vault,
        )
        if (!scrubbed.ok) {
          return { ok: false, code: scrubbed.code, connectorId: id }
        }

        const record: UniversalConnectorRecord = {
          id,
          displayName,
          transport: 'stdio',
          command,
          args,
          ...(cwd === undefined ? {} : { cwd }),
          env: scrubbed.env,
          sage,
          updatedAt: timestamp,
        }
        nextMap[id] = record
        updatedViews.push(projectConnectorForRenderer(record, options.vault))
        continue
      }

      const rawUrl = typeof rawSpec.url === 'string' ? rawSpec.url.trim() : ''
      if (rawUrl === '') {
        return { ok: false, code: 'mcp-url-invalid', connectorId: id }
      }
      const rawHeaders = rawSpec.headers === undefined ? {} : rawSpec.headers
      if (!isRecord(rawHeaders)) {
        return { ok: false, code: 'mcp-connector-invalid', connectorId: id }
      }

      const scrubbed = scrubConnectorSecrets(
        {
          productSlug: sage.productSlug,
          url: rawUrl,
          headers: rawHeaders as Readonly<Record<string, string | undefined | null>>,
          ...(querySecretMode === undefined ? {} : { querySecretMode }),
        },
        options.vault,
      )
      if (!scrubbed.ok) {
        return { ok: false, code: scrubbed.code, connectorId: id }
      }
      if (scrubbed.strippedQueryParams.length > 0) {
        strippedQueryParamsById[id] = scrubbed.strippedQueryParams
      }

      const record: UniversalConnectorRecord = {
        id,
        displayName,
        transport: sage.transport,
        url: scrubbed.url ?? rawUrl,
        headers: scrubbed.headers,
        sage,
        updatedAt: timestamp,
      }
      nextMap[id] = record
      updatedViews.push(projectConnectorForRenderer(record, options.vault))
    }

    if (!writeRegistryMap(filePath, nextMap, timestamp)) {
      return { ok: false, code: 'persistence-unavailable' }
    }
    return { ok: true, connectors: updatedViews, strippedQueryParamsById }
  }

  return {
    filePath,

    importMcpServersJson(rawOrObj, importOptions) {
      let parsed: unknown
      if (typeof rawOrObj === 'string') {
        const safe = safeJsonParse(rawOrObj)
        if (!safe.ok) return { ok: false, code: 'mcp-json-invalid' }
        parsed = safe.value
      } else {
        parsed = rawOrObj
      }
      if (!isRecord(parsed)) return { ok: false, code: 'mcp-json-invalid' }
      const serverMap = isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed
      const entries = Object.entries(serverMap)
      if (entries.length === 0) return { ok: false, code: 'mcp-json-empty' }
      return upsertEntries(entries, importOptions?.querySecretMode)
    },

    upsertConnector(id, spec, upsertOptions) {
      return upsertEntries([[id, spec]], upsertOptions?.querySecretMode)
    },

    installPreset(presetId, presetOptions) {
      const preset = ENTERPRISE_CONNECTOR_PRESETS[presetId]
      const toolsets = presetOptions?.toolsets ?? preset.sage.toolsets
      const headers: Record<string, string> = {}
      if (presetOptions?.token !== undefined && presetOptions.token.trim() !== '') {
        const tok = presetOptions.token.trim()
        headers.Authorization = /^Bearer\s+/iu.test(tok) ? tok : `Bearer ${tok}`
      }
      const spec: Record<string, unknown> = {
        displayName: preset.displayName,
        type: preset.sage.transport,
        url: preset.canonicalUrl,
        ...(Object.keys(headers).length === 0 ? {} : { headers }),
        sage: {
          ...preset.sage,
          ...(toolsets === undefined ? {} : { toolsets: [...toolsets] }),
        },
      }
      return upsertEntries([[preset.id, spec]])
    },

    removeConnector(id, removeOptions) {
      const existing = readRegistryMap(filePath, nowMs)
      if (existing === null || !Object.hasOwn(existing, id)) return false
      const removed = existing[id]!
      const nextMap: Record<string, UniversalConnectorRecord> = { ...existing }
      delete nextMap[id]
      if (!writeRegistryMap(filePath, nextMap, now())) return false
      if (removeOptions?.clearSecrets === true) {
        purgeConnectorSecretRefs(removed, nextMap)
      }
      connectorLoggers.get(id)?.clear()
      connectorLoggers.delete(id)
      return true
    },

    async revokeConnector(id, revokeOptions) {
      const existing = readRegistryMap(filePath, nowMs)
      if (existing === null || !Object.hasOwn(existing, id)) {
        return { ok: false, purgedSecretRefs: [], terminated: false }
      }
      const removed = existing[id]!
      const nextMap: Record<string, UniversalConnectorRecord> = { ...existing }
      delete nextMap[id]

      // Step 1: terminate active HTTP session (`DELETE /mcp`) or kill stdio process group
      let terminated = false
      const terminator = revokeOptions?.terminateSession ?? options.onTerminateConnector
      if (terminator !== undefined) {
        try {
          await terminator(removed)
          terminated = true
        } catch {
          terminated = false
        }
      }

      // Step 2: purge all associated secretRefs from safeStorage vault
      const purgedSecretRefs = purgeConnectorSecretRefs(removed, nextMap)

      // Step 3: atomically rewrite registry.json without the connector & clear ring logger
      const persisted = writeRegistryMap(filePath, nextMap, now())
      connectorLoggers.get(id)?.clear()
      connectorLoggers.delete(id)
      return { ok: persisted, purgedSecretRefs, terminated }
    },

    exportSanitizedConnectors() {
      const existing = readRegistryMap(filePath, nowMs) ?? {}
      const mcpServers: Record<string, Record<string, unknown>> = {}
      for (const id of Object.keys(existing).sort((a, b) => a.localeCompare(b, 'en'))) {
        const rec = existing[id]!
        const cleanHeaders = sanitizeMapForSafeExport(rec.headers, 'header')
        const cleanEnv = sanitizeMapForSafeExport(rec.env, 'env')
        mcpServers[id] = {
          displayName: rec.displayName,
          type: rec.transport,
          ...(rec.url === undefined ? {} : { url: rec.url }),
          ...(rec.command === undefined ? {} : { command: rec.command }),
          ...(rec.args === undefined ? {} : { args: [...rec.args] }),
          ...(rec.cwd === undefined ? {} : { cwd: rec.cwd }),
          ...(cleanHeaders === undefined ? {} : { headers: cleanHeaders }),
          ...(cleanEnv === undefined ? {} : { env: cleanEnv }),
          sage: { ...rec.sage },
        }
      }
      return { mcpServers }
    },

    getConnectorLogger(id) {
      let logger = connectorLoggers.get(id)
      if (logger === undefined) {
        logger = createRedactingRingLogger({
          capacity: 200,
          knownSecrets: options.vault.allSecretValuesForRedaction(),
        })
        connectorLoggers.set(id, logger)
      }
      return logger
    },

    listSanitized() {
      const existing = readRegistryMap(filePath, nowMs)
      if (existing === null) return []
      return Object.values(existing)
        .sort((a, b) => a.id.localeCompare(b.id, 'en'))
        .map((record) => projectConnectorForRenderer(record, options.vault))
    },

    getRecord(id) {
      const existing = readRegistryMap(filePath, nowMs)
      if (existing === null) return undefined
      return existing[id]
    },

    getAllRecords() {
      const existing = readRegistryMap(filePath, nowMs)
      if (existing === null) return []
      return Object.values(existing).sort((a, b) => a.id.localeCompare(b.id, 'en'))
    },

    discoverManifest(baseUrl, discoverOptions) {
      const existing = readRegistryMap(filePath, nowMs) ?? {}
      let storedHeaders: Record<string, string> = {}
      if (discoverOptions?.connectorId !== undefined && Object.hasOwn(existing, discoverOptions.connectorId)) {
        storedHeaders = options.vault.resolveRecordSecrets(existing[discoverOptions.connectorId]!).headers
      } else {
        try {
          const targetOrigin = new URL(baseUrl).origin
          const matched = Object.values(existing).find((rec) => {
            if (rec.url === undefined) return false
            try {
              return new URL(rec.url).origin === targetOrigin
            } catch {
              return false
            }
          })
          if (matched !== undefined) {
            storedHeaders = options.vault.resolveRecordSecrets(matched).headers
          }
        } catch {
          // Invalid URL will be rejected cleanly by discoverL1Manifest
        }
      }

      const mergedHeaders = {
        ...storedHeaders,
        ...(discoverOptions?.headers ?? {}),
      }

      return discoverL1Manifest(baseUrl, {
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        vault: options.vault,
        ...discoverOptions,
        ...(Object.keys(mergedHeaders).length === 0 ? {} : { headers: mergedHeaders }),
      })
    },
  }
}

/** Read declared `bindExperts` for a connector id / productSlug from the universal registry. */
export function readConnectorBoundExperts(sageRoot: string, serverName: string): readonly string[] {
  const map = readRegistryMap(connectorRegistryPath(sageRoot), Date.now)
  if (map === null) return []
  const wanted = serverName.trim().toLowerCase().replace(/-/gu, '_')
  const out = new Set<string>()
  for (const [connectorId, record] of Object.entries(map)) {
    const idNorm = connectorId.trim().toLowerCase().replace(/-/gu, '_')
    const slugNorm = record.sage.productSlug.trim().toLowerCase().replace(/-/gu, '_')
    if (idNorm !== wanted && slugNorm !== wanted) continue
    for (const expertId of record.sage.bindExperts ?? []) {
      if (expertId.trim() !== '') out.add(expertId.trim())
    }
  }
  return [...out]
}
