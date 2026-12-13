/**
 * Universal ConnectorRegistry & L1 Manifest Auto-Discovery (MCP-HOST-01):
 * - Compatible with standard `{ "mcpServers": { "<id>": { ... } } }` plus optional `sage` block.
 * - Maintains strict isolation between existing `ad_kb` (`https://ad.sagegogo.com/mcp/`) and
 *   new `ad_growth` (`https://aigc.sagegogo.com/mcp`) enterprise presets.
 * - Enforces `SecretScrubber` + `safeStorage` before writing `$SAGE_ROOT/connectors/registry.json`
 *   with `0700` dir / `0600` file permissions and `tmp + fsync + rename` atomic persistence.
 */
import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  DEFAULT_WAIT_BUDGET_SEC,
  PRODUCT_SLUG_RE,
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
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { checkRedirectHop, checkSsrfUrl } from '../security/ssrf-guard.js'
import type { ConnectorSecretVault } from './connector-secret-vault.js'
import {
  projectConnectorForRenderer,
  scrubConnectorSecrets,
  type UrlQuerySecretMode,
} from './secret-scrubber.js'

const { O_NOFOLLOW, O_RDONLY } = constants
const MAX_REGISTRY_BYTES = 2 * 1024 * 1024

export const CONNECTORS_REGISTRY_SCHEMA = 'sage.connectors.registry.v1'

export const AD_GROWTH_AVAILABLE_TOOLSETS = Object.freeze([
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

export const ENTERPRISE_CONNECTOR_PRESETS: Readonly<Record<'ad_kb' | 'ad_growth', EnterpriseConnectorPreset>> = Object.freeze({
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
      | 'mcp-url-invalid'
      | 'mcp-url-query-secret-forbidden'
      | 'safe-storage-unavailable'
      | 'invalid-secret-ref'
      | 'invalid-secret-value'
      | 'persistence-unavailable'
    readonly connectorId?: string
  }

export type ManifestDiscoveryOutcome =
  | { readonly ok: true; readonly manifest: L1McpManifest; readonly sourceUrl: string }
  | { readonly ok: false; readonly code: string }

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
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) return undefined
  const items = raw
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim())
  return items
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

function readRegistryMap(filePath: string): Record<string, UniversalConnectorRecord> | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_REGISTRY_BYTES) {
    return null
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
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== CONNECTORS_REGISTRY_SCHEMA || !isRecord(parsed.connectors)) {
      return null
    }
    const out: Record<string, UniversalConnectorRecord> = {}
    for (const [id, item] of Object.entries(parsed.connectors)) {
      if (isRecord(item) && typeof item.id === 'string' && isRecord(item.sage) && typeof item.sage.productSlug === 'string') {
        out[id] = item as unknown as UniversalConnectorRecord
      }
    }
    return out
  } catch {
    return null
  }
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

async function fetchManifestCandidate(
  url: string,
  fetchImpl: typeof fetch,
  allowLoopback: boolean,
  timeoutMs: number,
): Promise<Response | null> {
  const initial = checkSsrfUrl(url, { allowedSchemes: allowLoopback ? ['https:', 'http:'] : ['https:'], allowLoopback })
  if (!initial.ok) return null
  let currentUrl = initial.url
  for (let hop = 0; hop < 4; hop += 1) {
    const resp = await fetchImpl(currentUrl, {
      method: 'GET',
      headers: { accept: 'application/json' },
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

export async function discoverL1Manifest(
  baseUrl: string,
  options?: { readonly fetchImpl?: typeof fetch; readonly allowLoopback?: boolean; readonly timeoutMs?: number },
): Promise<ManifestDiscoveryOutcome> {
  const allowLoopback = options?.allowLoopback === true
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
  const candidates = [`${origin}/.well-known/mcp.json`, `${origin}/api/v4/mcp-manifest`]

  for (const candidateUrl of candidates) {
    try {
      const resp = await fetchManifestCandidate(candidateUrl, fetchImpl, allowLoopback, timeoutMs)
      if (resp === null || !resp.ok) continue
      const body: unknown = await resp.json()
      const parsed = parseManifestBody(body, origin)
      if (parsed !== null) {
        return { ok: true, manifest: parsed, sourceUrl: candidateUrl }
      }
    } catch {
      // Try fallback candidate
    }
  }
  return { ok: false, code: 'mcp-manifest-not-found' }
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
  listSanitized(): readonly SanitizedConnectorView[]
  getRecord(id: string): UniversalConnectorRecord | undefined
  getAllRecords(): readonly UniversalConnectorRecord[]
  discoverManifest(
    baseUrl: string,
    options?: { readonly allowLoopback?: boolean; readonly timeoutMs?: number },
  ): Promise<ManifestDiscoveryOutcome>
}

export function createConnectorRegistry(options: {
  readonly sageRoot: string
  readonly vault: ConnectorSecretVault
  readonly fetchImpl?: typeof fetch
  readonly now?: () => string
}): ConnectorRegistry {
  const filePath = connectorRegistryPath(options.sageRoot)
  const now = options.now ?? (() => new Date().toISOString())

  const upsertEntries = (
    serverEntries: readonly [string, unknown][],
    querySecretMode?: UrlQuerySecretMode,
  ): RegistryImportOutcome => {
    const existing = readRegistryMap(filePath)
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
        try {
          parsed = JSON.parse(rawOrObj)
        } catch {
          return { ok: false, code: 'mcp-json-invalid' }
        }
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
      const existing = readRegistryMap(filePath)
      if (existing === null || !Object.hasOwn(existing, id)) return false
      const removed = existing[id]!
      const nextMap: Record<string, UniversalConnectorRecord> = { ...existing }
      delete nextMap[id]
      if (!writeRegistryMap(filePath, nextMap, now())) return false
      if (removeOptions?.clearSecrets === true) {
        const remainingView = Object.values(nextMap).flatMap((rec) =>
          projectConnectorForRenderer(rec, options.vault).secretEntries.map((s) => s.secretRef),
        )
        const referenced = new Set(remainingView)
        for (const entry of projectConnectorForRenderer(removed, options.vault).secretEntries) {
          if (!referenced.has(entry.secretRef)) {
            options.vault.deleteSecret(entry.secretRef)
          }
        }
      }
      return true
    },

    listSanitized() {
      const existing = readRegistryMap(filePath)
      if (existing === null) return []
      return Object.values(existing)
        .sort((a, b) => a.id.localeCompare(b.id, 'en'))
        .map((record) => projectConnectorForRenderer(record, options.vault))
    },

    getRecord(id) {
      const existing = readRegistryMap(filePath)
      if (existing === null) return undefined
      return existing[id]
    },

    getAllRecords() {
      const existing = readRegistryMap(filePath)
      if (existing === null) return []
      return Object.values(existing).sort((a, b) => a.id.localeCompare(b.id, 'en'))
    },

    discoverManifest(baseUrl, discoverOptions) {
      return discoverL1Manifest(baseUrl, {
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
        ...discoverOptions,
      })
    },
  }
}
