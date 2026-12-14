/**
 * Shared zero-dependency contracts and pure governance helpers for Sage Universal MCP Host
 * (Wave 1: MCP-HOST-01 + MCP-HOST-02).
 *
 * Placed in `base/` so `main`, `host`, `appservice`, and `renderer` share one single source of truth.
 */
import { isRecord } from './record.js'

export const PRODUCT_SLUG_RE = /^[a-z][a-z0-9_]{1,23}$/u
export const SECRET_REF_ID_RE = /^mcp_[a-z0-9_]{2,80}$/u
export const SECRET_PLACEHOLDER_TOKEN_RE = /\{\{secret:(mcp_[a-z0-9_]{2,80})\}\}/gu
export const SECRET_PLACEHOLDER_EXACT_RE = /^((?:Bearer\s+)?)\{\{secret:(mcp_[a-z0-9_]{2,80})\}\}$/u

export const DEFAULT_WAIT_BUDGET_SEC = 45
export const DEFAULT_STDIO_HANDSHAKE_TIMEOUT_MS = 15_000
export const MAX_INLINE_FILE_BYTES = 2 * 1024 * 1024
export const ARTIFACT_ARCHIVE_THRESHOLD_BYTES = 32 * 1024
export const ARTIFACT_PREVIEW_MAX_BYTES = 4 * 1024
export const TOOLSET_TRIM_RECOMMENDATION_THRESHOLD = 18
export const DEFAULT_MATTER_MCP_BUDGET_MICRO_USD = 1_000_000

export type ConnectorTier = 'L1-EMG' | 'L0-UNIVERSAL'
export type UniversalTransport = 'streamable-http' | 'sse' | 'auto-http' | 'stdio'
export type UnannotatedToolFallback = 'require-approval' | 'deny'

export interface SageGovernanceConfig {
  readonly tier: ConnectorTier
  readonly productSlug: string
  readonly transport: UniversalTransport
  readonly toolsets?: readonly string[]
  readonly waitBudgetSec: number
  readonly allowedTools?: readonly string[]
  readonly blockedTools?: readonly string[]
  readonly bindExperts?: readonly string[]
  readonly bindMatterTypes?: readonly string[]
  readonly unannotatedToolFallback: UnannotatedToolFallback
}

export interface UniversalConnectorRecord {
  readonly id: string
  readonly displayName: string
  readonly transport: UniversalTransport
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly sage: SageGovernanceConfig
  readonly updatedAt: string
}

export interface SanitizedSecretEntry {
  readonly key: string
  readonly location: 'header' | 'env' | 'url_query'
  readonly secretRef: string
  readonly configured: boolean
}

export interface SanitizedConnectorView {
  readonly id: string
  readonly displayName: string
  readonly transport: UniversalTransport
  readonly url?: string
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly nonSecretHeaders: Readonly<Record<string, string>>
  readonly nonSecretEnvKeys: readonly string[]
  readonly secretEntries: readonly SanitizedSecretEntry[]
  readonly sage: SageGovernanceConfig
  readonly updatedAt: string
}

export interface McpToolAnnotations {
  readonly title?: string
  readonly readOnlyHint?: boolean
  readonly destructiveHint?: boolean
  readonly idempotentHint?: boolean
  readonly openWorldHint?: boolean
}

export interface McpToolDescriptor {
  readonly rawName: string
  readonly namespacedName: string
  readonly connectorSlug: string
  readonly description?: string
  readonly inputSchema?: Readonly<Record<string, unknown>>
  readonly annotations?: McpToolAnnotations
}

export type McpApprovalDecision = 'SILENT_ALLOW' | 'REQUIRE_APPROVAL' | 'DENY'

export interface McpAsyncJobEnvelope {
  readonly status: 'ACCEPTED_ASYNC_RUNNING'
  readonly job_id: string
  readonly poll_tool: string
  readonly poll_interval_ms?: number
  readonly message?: string
}

export interface McpAuditRecord {
  readonly callId: string
  readonly matterId: string
  readonly connectorSlug: string
  readonly toolName: string
  readonly durationMs: number
  readonly approvalMode: McpApprovalDecision
  readonly costReceiptUsd: number | null
  readonly costMicroUsd?: number | null
  readonly artifactSha256: string | null
  readonly tainted: boolean
  readonly status: 'succeeded' | 'failed' | 'async_accepted' | 'denied' | 'cancelled'
  readonly recordedAt: string
}

export interface McpSmokeCheckToolSummary {
  readonly namespacedName: string
  readonly rawName: string
  readonly annotated: boolean
  readonly approvalDecision: McpApprovalDecision
}

export interface McpSmokeCheckReport {
  readonly ok: boolean
  readonly connectorId?: string
  readonly productSlug?: string
  readonly transportUsed: 'streamable-http' | 'sse' | 'stdio' | 'unknown'
  readonly protocolVersion: string | null
  readonly handshakeMs: number
  readonly toolCount: number
  readonly estimatedSchemaTokens: number
  readonly needsToolsetTrim: boolean
  readonly toolsetTrimAdvice: string | null
  readonly secretEchoDetected: boolean
  readonly secretEchoFindings: readonly string[]
  readonly annotatedToolCount: number
  readonly unannotatedToolCount: number
  readonly annotationCoverageRatio: number
  readonly approvalSummary: {
    readonly silentAllow: number
    readonly requireApproval: number
    readonly deny: number
  }
  readonly tools: readonly McpSmokeCheckToolSummary[]
  readonly error?: string
}

export interface L1McpManifest {
  readonly displayName?: string
  readonly productSlug?: string
  readonly url?: string
  readonly transport?: UniversalTransport
  readonly toolsets?: readonly string[]
  readonly availableToolsets?: readonly string[]
  readonly waitBudgetSec?: number
}

/** Normalize any connector identifier into a valid `^[a-z][a-z0-9_]{1,23}$` productSlug. */
export function normalizeProductSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_+/gu, '_')
  let candidate = cleaned === '' ? 'mcp_conn' : cleaned
  if (!/^[a-z]/u.test(candidate)) {
    candidate = `m_${candidate}`
  }
  candidate = candidate.slice(0, 24).replace(/_+$/gu, '')
  if (candidate.length < 2) {
    candidate = `${candidate}_x`.slice(0, 24)
  }
  return PRODUCT_SLUG_RE.test(candidate) ? candidate : 'mcp_conn'
}

export function isValidProductSlug(slug: string): boolean {
  return PRODUCT_SLUG_RE.test(slug)
}

export function formatNamespacedToolName(productSlug: string, rawToolName: string): string {
  return `${productSlug}__${rawToolName}`
}

export function parseNamespacedToolName(
  namespaced: string,
): { readonly productSlug: string; readonly rawToolName: string } | null {
  const idx = namespaced.indexOf('__')
  if (idx <= 0) return null
  const productSlug = namespaced.slice(0, idx)
  const rawToolName = namespaced.slice(idx + 2)
  if (!PRODUCT_SLUG_RE.test(productSlug) || rawToolName === '') return null
  return { productSlug, rawToolName }
}

export function extractSecretPlaceholders(value: string): readonly string[] {
  const refs = new Set<string>()
  SECRET_PLACEHOLDER_TOKEN_RE.lastIndex = 0
  for (const match of value.matchAll(SECRET_PLACEHOLDER_TOKEN_RE)) {
    const refId = match[1]
    if (typeof refId === 'string' && SECRET_REF_ID_RE.test(refId)) {
      refs.add(refId)
    }
  }
  return [...refs]
}

export function hasAnyToolAnnotationHint(annotations: McpToolAnnotations | undefined): boolean {
  if (annotations === undefined) return false
  return typeof annotations.readOnlyHint === 'boolean'
    || typeof annotations.destructiveHint === 'boolean'
    || typeof annotations.openWorldHint === 'boolean'
    || typeof annotations.idempotentHint === 'boolean'
}

export function evaluateToolApprovalPolicy(input: {
  readonly tier?: ConnectorTier
  readonly annotations?: McpToolAnnotations
  readonly unannotatedToolFallback?: UnannotatedToolFallback
  readonly turnTainted?: boolean
  readonly isLocalWrite?: boolean
}): McpApprovalDecision {
  const fallback: UnannotatedToolFallback = input.unannotatedToolFallback ?? 'require-approval'
  if (input.turnTainted === true && input.isLocalWrite === true) {
    return 'REQUIRE_APPROVAL'
  }
  if (!hasAnyToolAnnotationHint(input.annotations)) {
    return fallback === 'deny' ? 'DENY' : 'REQUIRE_APPROVAL'
  }
  const ann = input.annotations!
  if (input.turnTainted === true && (ann.readOnlyHint !== true || ann.destructiveHint === true)) {
    return 'REQUIRE_APPROVAL'
  }
  if (ann.readOnlyHint === true && ann.destructiveHint !== true && ann.openWorldHint !== true) {
    return 'SILENT_ALLOW'
  }
  return 'REQUIRE_APPROVAL'
}

function tryParseEnvelopeRecord(candidate: unknown): McpAsyncJobEnvelope | null {
  if (!isRecord(candidate)) return null
  if (candidate.status !== 'ACCEPTED_ASYNC_RUNNING') return null
  if (typeof candidate.job_id !== 'string' || candidate.job_id.trim() === '') return null
  if (typeof candidate.poll_tool !== 'string' || candidate.poll_tool.trim() === '') return null
  const pollIntervalMs = typeof candidate.poll_interval_ms === 'number'
    && Number.isFinite(candidate.poll_interval_ms)
    && candidate.poll_interval_ms >= 0
    ? candidate.poll_interval_ms
    : undefined
  const message = typeof candidate.message === 'string' && candidate.message.trim() !== ''
    ? candidate.message
    : undefined
  return {
    status: 'ACCEPTED_ASYNC_RUNNING',
    job_id: candidate.job_id.trim(),
    poll_tool: candidate.poll_tool.trim(),
    ...(pollIntervalMs === undefined ? {} : { poll_interval_ms: pollIntervalMs }),
    ...(message === undefined ? {} : { message }),
  }
}

export function parseAsyncJobEnvelope(payload: unknown): McpAsyncJobEnvelope | null {
  const direct = tryParseEnvelopeRecord(payload)
  if (direct !== null) return direct
  if (!isRecord(payload)) return null
  const sc = tryParseEnvelopeRecord(payload.structuredContent)
  if (sc !== null) return sc
  if (Array.isArray(payload.content)) {
    for (const part of payload.content) {
      if (!isRecord(part) || part.type !== 'text' || typeof part.text !== 'string') continue
      const trimmed = part.text.trim()
      if (!trimmed.startsWith('{')) continue
      try {
        const parsed: unknown = JSON.parse(trimmed)
        const envObj = tryParseEnvelopeRecord(parsed)
        if (envObj !== null) return envObj
      } catch {
        // Ignore non-JSON text chunks
      }
    }
  }
  return null
}

export function estimateToolsSchemaTokens(
  tools: readonly { readonly rawName: string; readonly description?: string; readonly inputSchema?: unknown }[],
): number {
  const serialized = JSON.stringify(tools)
  return serialized === undefined ? 0 : Math.ceil(serialized.length / 4)
}
