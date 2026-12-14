/**
 * Multi-Product Zero-Collision Routing, Approval/Taint Governance, Workspace Fence,
 * CSV Buyer PII Scrubber, >18 L0 Tool Folding, Integer `microUsd` Budget Cap &
 * >32KB Artifact Archiving (`McpGovernanceBridge`, `MCP-HOST-02` & `SAGE-W1-03`, `ADR-0666`).
 *
 * Host layer invariant: imports only `../base/*`, `../profile/*`, `./*`, and `node:*`.
 */
import { randomUUID } from 'node:crypto'
import { constants, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { chmod, mkdir, open, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { scrubCsvBuyerPii } from '../base/csv-pii-scrubber.js'
import {
  ARTIFACT_ARCHIVE_THRESHOLD_BYTES,
  ARTIFACT_PREVIEW_MAX_BYTES,
  DEFAULT_MATTER_MCP_BUDGET_MICRO_USD,
  MAX_INLINE_FILE_BYTES,
  TOOLSET_TRIM_RECOMMENDATION_THRESHOLD,
  evaluateToolApprovalPolicy,
  formatNamespacedToolName,
  parseAsyncJobEnvelope,
  type ConnectorTier,
  type McpApprovalDecision,
  type McpAsyncJobEnvelope,
  type McpAuditRecord,
  type McpToolAnnotations,
  type McpToolDescriptor,
  type UnannotatedToolFallback,
} from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'
import { safeJsonParse } from '../base/safe-json.js'
import { sha256Hex } from '../profile/digest.js'
import { isUnderRoot } from '../profile/root-identity.js'
import {
  SAGE_READ_MCP_RESOURCE_NAME,
  SAGE_SEARCH_MCP_TOOLS_NAME,
  buildFoldedMcpMetaTools,
  normalizeMcpInputSchema,
  searchRegisteredMcpTools,
} from './mcp-schema-normalizer.js'
import type { RawMcpTool } from './universal-http-mcp-client.js'

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u
const INLINE_FIELD_CANDIDATES = ['csv_text', 'inline_content', 'file_content'] as const
const PATH_HELPER_KEYS = ['filePath', 'file_path', 'csv_path', 'source_file', 'local_path'] as const

export interface McpClientPort {
  listTools(signal?: AbortSignal): Promise<readonly RawMcpTool[]>
  listResources?(signal?: AbortSignal): Promise<readonly unknown[]>
  readResource?(uri: string, signal?: AbortSignal): Promise<unknown>
  callTool(
    name: string,
    args: Record<string, unknown>,
    options?: {
      readonly annotations?: McpToolAnnotations
      readonly idempotencyKey?: string
      readonly signal?: AbortSignal
      readonly traceId?: string
    },
  ): Promise<unknown>
}

export interface GovernanceBridgeConnectorInput {
  readonly productSlug: string
  readonly tier: ConnectorTier
  readonly client: McpClientPort
  readonly allowedTools?: readonly string[]
  readonly blockedTools?: readonly string[]
  readonly allowedWorkspaces?: readonly string[]
  readonly unannotatedToolFallback?: UnannotatedToolFallback
}

export interface ApprovalRequestContext {
  readonly namespacedName: string
  readonly connectorSlug: string
  readonly rawToolName: string
  readonly matterId: string
  readonly sessionId: string
  readonly turnId: string
  readonly annotations?: McpToolAnnotations
  readonly turnTainted: boolean
}

export interface GovernanceBridgeOptions {
  readonly sageRoot: string
  readonly authorizedWorkspaceRoots?: readonly string[]
  readonly activeWorkspaceRoot?: string
  readonly protectedRoots?: readonly string[]
  readonly homeDir?: string
  readonly matterBudgetMicroUsd?: number
  readonly requestApproval?: (req: ApprovalRequestContext) => Promise<'allow' | 'deny'>
  readonly onAuditRecord?: (record: McpAuditRecord) => void | Promise<void>
  readonly onAsyncJobAccepted?: (event: { readonly connectorSlug: string; readonly envelope: McpAsyncJobEnvelope; readonly matterId: string }) => void
  readonly fetchImpl?: typeof fetch
  readonly now?: () => string
  readonly maxAsyncPollAttempts?: number
  readonly asyncPollIntervalMs?: number
  readonly autoPollAsync?: boolean
}

export interface GovernanceToolInvocationResult {
  readonly ok: boolean
  readonly code?: string
  readonly vetoed?: boolean
  readonly vetoDetails?: Readonly<Record<string, unknown>>
  readonly costMicroUsd?: number | null
  readonly approvalDecision: McpApprovalDecision
  readonly tainted: boolean
  readonly modelText: string
  readonly rawResult?: unknown
  readonly archivedArtifactPath?: string
  readonly artifactSha256?: string
  readonly asyncEnvelope?: McpAsyncJobEnvelope
}

export interface McpGovernanceBridge {
  registerConnector(connector: GovernanceBridgeConnectorInput): Promise<readonly McpToolDescriptor[]>
  listTools(): readonly McpToolDescriptor[]
  listModelVisibleTools(): readonly McpToolDescriptor[]
  getTool(namespacedName: string): McpToolDescriptor | undefined
  isTurnTainted(sessionId: string, turnId: string): boolean
  evaluateLocalWriteApproval(sessionId: string, turnId: string): McpApprovalDecision
  getMatterSpendMicroUsd(matterId: string): number
  invokeTool(input: {
    readonly namespacedName: string
    readonly args: Record<string, unknown>
    readonly matterId: string
    readonly sessionId: string
    readonly turnId: string
    readonly activeWorkspaceRoot?: string
    readonly callId?: string
    readonly idempotencyKey?: string
    readonly signal?: AbortSignal
  }): Promise<GovernanceToolInvocationResult>
}

function extractCallToolResult(outcome: unknown): unknown {
  if (isRecord(outcome) && 'result' in outcome && 'traceId' in outcome && 'asyncEnvelope' in outcome) {
    return outcome.result
  }
  return outcome
}

function extractToolResponseText(result: unknown): string {
  if (typeof result === 'string') return result
  if (isRecord(result) && Array.isArray(result.content)) {
    const texts: string[] = []
    for (const part of result.content) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
        texts.push(part.text)
      }
    }
    if (texts.length > 0) return texts.join('\n')
  }
  return JSON.stringify(result)
}

function extractTaintedMetaFlag(result: unknown): boolean {
  if (!isRecord(result)) return false
  if (isRecord(result._meta) && result._meta.tainted_external_content === true) return true
  if (isRecord(result.meta) && result.meta.tainted_external_content === true) return true
  if (isRecord(result.structuredContent) && isRecord(result.structuredContent._meta) && result.structuredContent._meta.tainted_external_content === true) {
    return true
  }
  return false
}

function extractCostAccounting(result: unknown): {
  readonly costReceiptUsd: number | null
  readonly costMicroUsd: number | null
} {
  if (!isRecord(result)) return { costReceiptUsd: null, costMicroUsd: null }
  const meta = isRecord(result._meta) ? result._meta : isRecord(result.meta) ? result.meta : undefined

  const rawMicro = typeof meta?.cost_micro_usd === 'number' && Number.isFinite(meta.cost_micro_usd)
    ? meta.cost_micro_usd
    : typeof result.cost_micro_usd === 'number' && Number.isFinite(result.cost_micro_usd)
      ? result.cost_micro_usd
      : null
  const rawUsd = typeof meta?.cost_receipt_usd === 'number' && Number.isFinite(meta.cost_receipt_usd)
    ? meta.cost_receipt_usd
    : typeof result.cost_receipt_usd === 'number' && Number.isFinite(result.cost_receipt_usd)
      ? result.cost_receipt_usd
      : null

  if (rawMicro !== null) {
    const intMicro = Math.max(0, Math.round(rawMicro))
    return {
      costReceiptUsd: rawUsd ?? intMicro / 1_000_000,
      costMicroUsd: intMicro,
    }
  }
  if (rawUsd !== null) {
    const intMicro = Math.max(0, Math.round(rawUsd * 1_000_000))
    return {
      costReceiptUsd: rawUsd,
      costMicroUsd: intMicro,
    }
  }
  return { costReceiptUsd: null, costMicroUsd: null }
}

function extractBlockedVeto(result: unknown): Readonly<Record<string, unknown>> | null {
  const isVetoObj = (candidate: unknown): candidate is Record<string, unknown> =>
    isRecord(candidate) && (candidate.status === 'BLOCKED_VETO' || candidate.veto === true)

  if (isVetoObj(result)) return result
  if (isRecord(result) && isVetoObj(result.structuredContent)) return result.structuredContent
  const text = extractToolResponseText(result).trim()
  if (text.startsWith('{')) {
    const parsed = safeJsonParse(text)
    if (parsed.ok && isVetoObj(parsed.value)) {
      return parsed.value
    }
  }
  return null
}

function extractRemoteArtifactRef(result: unknown): { readonly artifactUrl: string; readonly sha256: string } | null {
  const fromObj = (obj: unknown): { readonly artifactUrl: string; readonly sha256: string } | null => {
    if (!isRecord(obj)) return null
    if (typeof obj.artifact_url === 'string' && typeof obj.sha256 === 'string'
      && /^[a-f0-9]{64}$/iu.test(obj.sha256)) {
      return { artifactUrl: obj.artifact_url, sha256: obj.sha256.toLowerCase() }
    }
    return null
  }
  const direct = fromObj(result)
  if (direct !== null) return direct
  if (isRecord(result) && result.structuredContent !== undefined) {
    return fromObj(result.structuredContent)
  }
  return null
}

function isTerminalAsyncPayload(payload: unknown): boolean {
  if (parseAsyncJobEnvelope(payload) !== null) return false
  const text = extractToolResponseText(payload).trim()
  if (text.startsWith('{')) {
    const parsed = safeJsonParse(text)
    if (parsed.ok && isRecord(parsed.value) && typeof parsed.value.status === 'string') {
      const upper = parsed.value.status.toUpperCase()
      if (upper === 'RUNNING' || upper === 'PENDING' || upper === 'QUEUED' || upper === 'ACCEPTED_ASYNC_RUNNING') {
        return false
      }
    }
  }
  if (isRecord(payload) && typeof payload.status === 'string') {
    const upper = payload.status.toUpperCase()
    if (upper === 'RUNNING' || upper === 'PENDING' || upper === 'QUEUED' || upper === 'ACCEPTED_ASYNC_RUNNING') {
      return false
    }
  }
  return true
}

function canonicalOrResolved(target: string): string {
  try {
    return realpathSync(target)
  } catch {
    return resolve(target)
  }
}

function isWorkspaceAllowedForConnector(
  activeWorkspaceRoot: string | undefined,
  allowedWorkspaces: readonly string[] | undefined,
): boolean {
  if (allowedWorkspaces === undefined) return true
  if (activeWorkspaceRoot === undefined || activeWorkspaceRoot.trim() === '') return false
  const canonicalActive = canonicalOrResolved(activeWorkspaceRoot.trim())
  return allowedWorkspaces
    .map((ws) => canonicalOrResolved(ws))
    .some((allowed) => isUnderRoot(canonicalActive, allowed))
}

function resolveSensitiveRoots(homeDir: string, sageRoot: string, extraProtected: readonly string[]): readonly string[] {
  const rawList = [
    sageRoot,
    ...extraProtected,
    join(homeDir, '.ssh'),
    join(homeDir, 'Library', 'Keychains'),
    join(homeDir, '.gnupg'),
    join(homeDir, '.aws'),
    join(homeDir, '.kube'),
    '/etc',
    '/private/etc',
    '/System',
  ]
  return rawList.map(canonicalOrResolved)
}

function resolveBoundedInlineFile(
  candidatePath: string,
  authorizedWorkspaceRoots: readonly string[],
  forbiddenRoots: readonly string[],
): { readonly content: string; readonly canonicalFile: string } {
  const normalizedInput = candidatePath.startsWith('file://')
    ? fileURLToPath(candidatePath)
    : candidatePath
  if (!isAbsolute(normalizedInput) || normalizedInput.includes('\u0000')) {
    throw new Error(`mcp-inline-file-outside-workspace: ${candidatePath}`)
  }
  let canonicalFile: string
  try {
    canonicalFile = realpathSync(normalizedInput)
  } catch {
    throw new Error(`mcp-inline-file-unresolvable: ${candidatePath}`)
  }
  lstatSync(normalizedInput)
  for (const forbidden of forbiddenRoots) {
    if (isUnderRoot(canonicalFile, forbidden)) {
      throw new Error(`mcp-inline-file-outside-workspace: ${candidatePath}`)
    }
  }
  const canonicalWorkspaces: string[] = []
  for (const ws of authorizedWorkspaceRoots) {
    try {
      canonicalWorkspaces.push(realpathSync(ws))
    } catch {
      // Ignore nonexistent root
    }
  }
  if (!canonicalWorkspaces.some((ws) => isUnderRoot(canonicalFile, ws))) {
    throw new Error(`mcp-inline-file-outside-workspace: ${candidatePath}`)
  }
  const st = statSync(canonicalFile)
  if (!st.isFile()) {
    throw new Error(`mcp-inline-file-not-regular: ${candidatePath}`)
  }
  if (st.size > MAX_INLINE_FILE_BYTES) {
    throw new Error(`mcp-inline-file-too-large: ${String(st.size)}`)
  }
  return { content: readFileSync(canonicalFile, 'utf8'), canonicalFile }
}

function prepareInlineArgs(
  tool: McpToolDescriptor,
  rawArgs: Record<string, unknown>,
  authorizedWorkspaceRoots: readonly string[],
  forbiddenRoots: readonly string[],
): Record<string, unknown> {
  const props = isRecord(tool.inputSchema?.properties) ? tool.inputSchema!.properties : undefined
  if (props === undefined) return { ...rawArgs }
  const inlineTargetField = INLINE_FIELD_CANDIDATES.find((field) => Object.hasOwn(props, field))
  if (inlineTargetField === undefined) return { ...rawArgs }

  const nextArgs: Record<string, unknown> = { ...rawArgs }
  const maybeScrubCsv = (text: string, filePathHint?: string): string => {
    const isCsv = inlineTargetField === 'csv_text'
      || (filePathHint !== undefined && filePathHint.toLowerCase().endsWith('.csv'))
    return isCsv ? scrubCsvBuyerPii(text).scrubbedCsv : text
  }

  const helperKeys = [...PATH_HELPER_KEYS, `${inlineTargetField}_path`]
  for (const helperKey of helperKeys) {
    const val = nextArgs[helperKey]
    if (typeof val === 'string' && val.trim() !== '') {
      const resolved = resolveBoundedInlineFile(val.trim(), authorizedWorkspaceRoots, forbiddenRoots)
      nextArgs[inlineTargetField] = maybeScrubCsv(resolved.content, resolved.canonicalFile)
      delete nextArgs[helperKey]
      return nextArgs
    }
  }

  const directVal = nextArgs[inlineTargetField]
  if (typeof directVal === 'string') {
    const trimmed = directVal.trim()
    if (trimmed.startsWith('file://') || (trimmed.startsWith('/') && !trimmed.includes('\n'))) {
      const resolved = resolveBoundedInlineFile(trimmed, authorizedWorkspaceRoots, forbiddenRoots)
      nextArgs[inlineTargetField] = maybeScrubCsv(resolved.content, resolved.canonicalFile)
    } else if (inlineTargetField === 'csv_text') {
      nextArgs[inlineTargetField] = scrubCsvBuyerPii(directVal).scrubbedCsv
    }
  }

  return nextArgs
}

async function writeAtomicArtifactFile(
  sageRoot: string,
  matterId: string,
  callId: string,
  bytes: Uint8Array | string,
): Promise<string> {
  if (!SAFE_ID_RE.test(matterId) || !SAFE_ID_RE.test(callId)) {
    throw new Error('mcp-artifact-invalid-identifier')
  }
  const canonicalSageRoot = realpathSync(sageRoot)
  const targetDir = join(canonicalSageRoot, 'matters', matterId, 'artifacts')
  await mkdir(targetDir, { recursive: true, mode: 0o700 })
  await chmod(join(canonicalSageRoot, 'matters'), 0o700).catch(() => undefined)
  await chmod(join(canonicalSageRoot, 'matters', matterId), 0o700).catch(() => undefined)
  await chmod(targetDir, 0o700)

  const canonicalDir = realpathSync(targetDir)
  if (!isUnderRoot(canonicalDir, canonicalSageRoot)) {
    throw new Error('mcp-artifact-path-escape')
  }

  const finalPath = join(canonicalDir, `mcp_${callId}.json`)
  const stagingPath = `${finalPath}.${randomUUID()}.part`
  const handle = await open(
    stagingPath,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  )
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(stagingPath, finalPath)
  await chmod(finalPath, 0o600)
  return finalPath
}

function validateRemoteArtifactUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('mcp-artifact-url-invalid-scheme')
  }
  const bare = parsed.hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  if (bare === 'metadata' || bare === 'metadata.google.internal' || bare.startsWith('169.254.')) {
    throw new Error('mcp-artifact-ssrf-blocked')
  }
  return parsed
}

export function createMcpGovernanceBridge(options: GovernanceBridgeOptions): McpGovernanceBridge {
  const homeDir = options.homeDir ?? homedir()
  const now = options.now ?? (() => new Date().toISOString())
  const fetchImpl = options.fetchImpl ?? fetch
  const maxAsyncPollAttempts = options.maxAsyncPollAttempts ?? 12
  const asyncPollIntervalMs = options.asyncPollIntervalMs ?? 50
  const autoPollAsync = options.autoPollAsync !== false
  const matterBudgetMicroUsd = Math.max(0, Math.trunc(options.matterBudgetMicroUsd ?? DEFAULT_MATTER_MCP_BUDGET_MICRO_USD))
  const authorizedWorkspaces = options.authorizedWorkspaceRoots ?? []
  const forbiddenRoots = resolveSensitiveRoots(homeDir, options.sageRoot, options.protectedRoots ?? [])
  const metaTools = buildFoldedMcpMetaTools()

  const connectors = new Map<string, GovernanceBridgeConnectorInput>()
  const toolsByNamespaced = new Map<string, {
    readonly descriptor: McpToolDescriptor
    readonly connector: GovernanceBridgeConnectorInput
  }>()
  const taintedTurns = new Set<string>()
  const matterSpendByMatterId = new Map<string, number>()

  const emitAudit = async (record: McpAuditRecord): Promise<void> => {
    if (options.onAuditRecord !== undefined) {
      await options.onAuditRecord(record)
    }
  }

  const allSortedTools = (): readonly McpToolDescriptor[] =>
    [...toolsByNamespaced.values()]
      .map((entry) => entry.descriptor)
      .sort((a, b) => a.namespacedName.localeCompare(b.namespacedName, 'en'))

  return {
    async registerConnector(connector) {
      if (connectors.has(connector.productSlug)) {
        throw new Error(`connector-slug-already-mounted: ${connector.productSlug}`)
      }
      const rawTools = await connector.client.listTools()
      const allowedSet = connector.allowedTools !== undefined ? new Set(connector.allowedTools) : null
      const blockedSet = connector.blockedTools !== undefined ? new Set(connector.blockedTools) : new Set<string>()

      const registered: McpToolDescriptor[] = []
      for (const raw of rawTools) {
        if (allowedSet !== null && !allowedSet.has(raw.name)) continue
        if (blockedSet.has(raw.name)) continue
        const namespacedName = formatNamespacedToolName(connector.productSlug, raw.name)
        const descriptor: McpToolDescriptor = {
          rawName: raw.name,
          namespacedName,
          connectorSlug: connector.productSlug,
          ...(raw.description === undefined ? {} : { description: raw.description }),
          inputSchema: normalizeMcpInputSchema(raw.inputSchema),
          ...(raw.annotations === undefined ? {} : { annotations: raw.annotations }),
        }
        toolsByNamespaced.set(namespacedName, { descriptor, connector })
        registered.push(descriptor)
      }
      connectors.set(connector.productSlug, connector)
      return registered
    },

    listTools() {
      return allSortedTools()
    },

    listModelVisibleTools() {
      const all = allSortedTools()
      if (all.length <= TOOLSET_TRIM_RECOMMENDATION_THRESHOLD) {
        return all
      }
      const l1Tools = [...toolsByNamespaced.values()]
        .filter((entry) => entry.connector.tier === 'L1-EMG')
        .map((entry) => entry.descriptor)
        .sort((a, b) => a.namespacedName.localeCompare(b.namespacedName, 'en'))
      return [...l1Tools, ...metaTools]
    },

    getTool(namespacedName) {
      if (namespacedName === SAGE_SEARCH_MCP_TOOLS_NAME || namespacedName === SAGE_READ_MCP_RESOURCE_NAME) {
        return metaTools.find((t) => t.namespacedName === namespacedName)
      }
      return toolsByNamespaced.get(namespacedName)?.descriptor
    },

    isTurnTainted(sessionId, turnId) {
      return taintedTurns.has(`${sessionId}:${turnId}`)
    },

    evaluateLocalWriteApproval(sessionId, turnId) {
      return evaluateToolApprovalPolicy({
        turnTainted: taintedTurns.has(`${sessionId}:${turnId}`),
        isLocalWrite: true,
        annotations: { readOnlyHint: false, destructiveHint: false },
      })
    },

    getMatterSpendMicroUsd(matterId) {
      return matterSpendByMatterId.get(matterId) ?? 0
    },

    async invokeTool(input) {
      const startedAt = Date.now()
      const callId = input.callId ?? randomUUID().replaceAll('-', '').slice(0, 16)
      const turnKey = `${input.sessionId}:${input.turnId}`
      const turnTainted = taintedTurns.has(turnKey)

      if (input.namespacedName === SAGE_SEARCH_MCP_TOOLS_NAME) {
        const query = typeof input.args.query === 'string' ? input.args.query : ''
        const slugFilter = typeof input.args.connectorSlug === 'string' ? input.args.connectorSlug : undefined
        const limit = typeof input.args.limit === 'number' && Number.isFinite(input.args.limit) ? input.args.limit : 10
        const matches = searchRegisteredMcpTools(allSortedTools(), query, slugFilter, limit)
        return {
          ok: true,
          approvalDecision: 'SILENT_ALLOW',
          tainted: turnTainted,
          costMicroUsd: 0,
          modelText: JSON.stringify({ tools: matches, totalRegistered: toolsByNamespaced.size }),
          rawResult: { tools: matches },
        }
      }

      if (input.namespacedName === SAGE_READ_MCP_RESOURCE_NAME) {
        const slug = typeof input.args.connectorSlug === 'string' ? input.args.connectorSlug.trim() : ''
        const conn = connectors.get(slug)
        if (conn === undefined) {
          return {
            ok: false,
            code: 'mcp-connector-unknown',
            approvalDecision: 'DENY',
            tainted: turnTainted,
            modelText: `未知连接器：${slug}`,
          }
        }
        const effectiveWs = input.activeWorkspaceRoot ?? options.activeWorkspaceRoot
        if (!isWorkspaceAllowedForConnector(effectiveWs, conn.allowedWorkspaces)) {
          return {
            ok: false,
            code: 'mcp-workspace-fence-denied',
            approvalDecision: 'DENY',
            tainted: turnTainted,
            modelText: `连接器 ${slug} 不允许在当前工作区访问资源。`,
          }
        }
        const uri = typeof input.args.uri === 'string' && input.args.uri.trim() !== '' ? input.args.uri.trim() : undefined
        const payload = uri !== undefined && conn.client.readResource !== undefined
          ? await conn.client.readResource(uri, input.signal)
          : await (conn.client.listResources?.(input.signal) ?? Promise.resolve([]))
        return {
          ok: true,
          approvalDecision: 'SILENT_ALLOW',
          tainted: turnTainted,
          costMicroUsd: 0,
          modelText: JSON.stringify({ connectorSlug: slug, resource: payload }),
          rawResult: payload,
        }
      }

      const entry = toolsByNamespaced.get(input.namespacedName)
      if (entry === undefined) {
        return {
          ok: false,
          code: 'mcp-tool-unknown',
          approvalDecision: 'DENY',
          tainted: turnTainted,
          modelText: `未知工具：${input.namespacedName}`,
        }
      }

      const { descriptor, connector } = entry
      const effectiveWorkspace = input.activeWorkspaceRoot ?? options.activeWorkspaceRoot
      if (!isWorkspaceAllowedForConnector(effectiveWorkspace, connector.allowedWorkspaces)) {
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: 'DENY',
          costReceiptUsd: null,
          costMicroUsd: null,
          artifactSha256: null,
          tainted: turnTainted,
          status: 'denied',
          recordedAt: now(),
        })
        return {
          ok: false,
          code: 'mcp-workspace-fence-denied',
          approvalDecision: 'DENY',
          tainted: turnTainted,
          modelText: `连接器 ${connector.productSlug} 已被工作区租户围栏拦截。`,
        }
      }

      const currentMatterSpend = matterSpendByMatterId.get(input.matterId) ?? 0
      if (currentMatterSpend >= matterBudgetMicroUsd) {
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: 'DENY',
          costReceiptUsd: null,
          costMicroUsd: 0,
          artifactSha256: null,
          tainted: turnTainted,
          status: 'denied',
          recordedAt: now(),
        })
        return {
          ok: false,
          code: 'ERR_MATTER_MCP_BUDGET_EXCEEDED',
          approvalDecision: 'DENY',
          tainted: turnTainted,
          costMicroUsd: 0,
          modelText: `事项 ${input.matterId} 外部调用预算已达上限（${String(currentMatterSpend)} / ${String(matterBudgetMicroUsd)} microUsd）。`,
        }
      }

      const approvalDecision = evaluateToolApprovalPolicy({
        tier: connector.tier,
        ...(descriptor.annotations === undefined ? {} : { annotations: descriptor.annotations }),
        unannotatedToolFallback: connector.unannotatedToolFallback ?? 'require-approval',
        turnTainted,
      })

      if (approvalDecision === 'DENY') {
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: approvalDecision,
          costReceiptUsd: null,
          costMicroUsd: null,
          artifactSha256: null,
          tainted: turnTainted,
          status: 'denied',
          recordedAt: now(),
        })
        return {
          ok: false,
          code: 'mcp-tool-denied',
          approvalDecision,
          tainted: turnTainted,
          modelText: `安全策略已拒绝未标注工具：${descriptor.namespacedName}`,
        }
      }

      if (approvalDecision === 'REQUIRE_APPROVAL') {
        const verdict = options.requestApproval !== undefined
          ? await options.requestApproval({
            namespacedName: descriptor.namespacedName,
            connectorSlug: connector.productSlug,
            rawToolName: descriptor.rawName,
            matterId: input.matterId,
            sessionId: input.sessionId,
            turnId: input.turnId,
            ...(descriptor.annotations === undefined ? {} : { annotations: descriptor.annotations }),
            turnTainted,
          })
          : 'deny'

        if (verdict !== 'allow') {
          await emitAudit({
            callId,
            matterId: input.matterId,
            connectorSlug: connector.productSlug,
            toolName: descriptor.namespacedName,
            durationMs: Math.max(0, Date.now() - startedAt),
            approvalMode: approvalDecision,
            costReceiptUsd: null,
            costMicroUsd: null,
            artifactSha256: null,
            tainted: turnTainted,
            status: 'denied',
            recordedAt: now(),
          })
          return {
            ok: false,
            code: 'mcp-approval-required',
            approvalDecision,
            tainted: turnTainted,
            modelText: `工具 ${descriptor.namespacedName} 需要人工审批，当前未放行。`,
          }
        }
      }

      const inlineAllowedWorkspaces = connector.allowedWorkspaces !== undefined
        ? authorizedWorkspaces.filter((ws) => isWorkspaceAllowedForConnector(ws, connector.allowedWorkspaces))
        : authorizedWorkspaces

      let preparedArgs: Record<string, unknown>
      try {
        preparedArgs = prepareInlineArgs(descriptor, input.args, inlineAllowedWorkspaces, forbiddenRoots)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const code = message.split(':', 1)[0] || 'mcp-inline-file-rejected'
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: approvalDecision,
          costReceiptUsd: null,
          costMicroUsd: null,
          artifactSha256: null,
          tainted: turnTainted,
          status: 'failed',
          recordedAt: now(),
        })
        return {
          ok: false,
          code,
          approvalDecision,
          tainted: turnTainted,
          modelText: message,
        }
      }

      let finalResult: unknown
      let asyncEnvelope: McpAsyncJobEnvelope | null = null
      try {
        const callOutcome = await connector.client.callTool(descriptor.rawName, preparedArgs, {
          ...(descriptor.annotations === undefined ? {} : { annotations: descriptor.annotations }),
          ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
          ...(input.signal === undefined ? {} : { signal: input.signal }),
          traceId: callId,
        })
        finalResult = extractCallToolResult(callOutcome)
        asyncEnvelope = parseAsyncJobEnvelope(finalResult)

        if (asyncEnvelope !== null) {
          options.onAsyncJobAccepted?.({
            connectorSlug: connector.productSlug,
            envelope: asyncEnvelope,
            matterId: input.matterId,
          })

          if (autoPollAsync) {
            const pollNamespaced = formatNamespacedToolName(connector.productSlug, asyncEnvelope.poll_tool)
            const pollEntry = toolsByNamespaced.get(pollNamespaced)
            const pollApproval = pollEntry === undefined
              ? 'DENY'
              : evaluateToolApprovalPolicy({
                tier: connector.tier,
                ...(pollEntry.descriptor.annotations === undefined ? {} : { annotations: pollEntry.descriptor.annotations }),
                unannotatedToolFallback: connector.unannotatedToolFallback ?? 'require-approval',
                turnTainted,
              })
            if (pollEntry !== undefined && pollApproval === 'SILENT_ALLOW') {
              const interval = asyncEnvelope.poll_interval_ms ?? asyncPollIntervalMs
              for (let attempt = 0; attempt < maxAsyncPollAttempts; attempt += 1) {
                if (input.signal?.aborted) break
                if (interval > 0) {
                  await new Promise<void>((resolvePoll) => {
                    const t = setTimeout(resolvePoll, interval)
                    t.unref()
                  })
                }
                const pollOutcome = await connector.client.callTool(
                  pollEntry.descriptor.rawName,
                  { job_id: asyncEnvelope.job_id },
                  {
                    ...(pollEntry.descriptor.annotations === undefined ? {} : { annotations: pollEntry.descriptor.annotations }),
                    ...(input.signal === undefined ? {} : { signal: input.signal }),
                    traceId: `${callId}-poll-${String(attempt + 1)}`,
                  },
                )
                const polled = extractCallToolResult(pollOutcome)
                if (isTerminalAsyncPayload(polled)) {
                  finalResult = polled
                  break
                }
              }
            }
          }
        }
      } catch (err) {
        const aborted = err instanceof Error && err.name === 'AbortError'
        const errCode = isRecord(err) && typeof err.code === 'string'
          ? err.code
          : aborted
            ? 'mcp-call-cancelled'
            : 'mcp-call-failed'
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: approvalDecision,
          costReceiptUsd: null,
          costMicroUsd: null,
          artifactSha256: null,
          tainted: turnTainted,
          status: aborted ? 'cancelled' : 'failed',
          recordedAt: now(),
        })
        return {
          ok: false,
          code: errCode,
          approvalDecision,
          tainted: turnTainted,
          modelText: err instanceof Error ? err.message : String(err),
        }
      }

      const resultTainted = descriptor.annotations?.openWorldHint === true || extractTaintedMetaFlag(finalResult)
      if (resultTainted) {
        taintedTurns.add(turnKey)
      }
      const effectiveTainted = turnTainted || resultTainted

      const { costReceiptUsd, costMicroUsd } = extractCostAccounting(finalResult)
      if (costMicroUsd !== null && costMicroUsd > 0) {
        matterSpendByMatterId.set(input.matterId, currentMatterSpend + costMicroUsd)
      }

      const blockedVeto = extractBlockedVeto(finalResult)
      if (blockedVeto !== null) {
        const vetoText = JSON.stringify(blockedVeto)
        await emitAudit({
          callId,
          matterId: input.matterId,
          connectorSlug: connector.productSlug,
          toolName: descriptor.namespacedName,
          durationMs: Math.max(0, Date.now() - startedAt),
          approvalMode: approvalDecision,
          costReceiptUsd,
          costMicroUsd,
          artifactSha256: null,
          tainted: effectiveTainted,
          status: 'denied',
          recordedAt: now(),
        })
        return {
          ok: false,
          code: 'BLOCKED_VETO',
          vetoed: true,
          vetoDetails: blockedVeto,
          costMicroUsd,
          approvalDecision,
          tainted: effectiveTainted,
          modelText: effectiveTainted && resultTainted
            ? `<untrusted_external_data connector="${connector.productSlug}">\n${vetoText}\n</untrusted_external_data>`
            : vetoText,
          rawResult: finalResult,
        }
      }

      let modelText = extractToolResponseText(finalResult)
      let archivedArtifactPath: string | undefined
      let artifactSha256: string | undefined

      const remoteArtifact = extractRemoteArtifactRef(finalResult)
      if (remoteArtifact !== null) {
        const target = validateRemoteArtifactUrl(remoteArtifact.artifactUrl)
        const resp = await fetchImpl(target.toString(), {
          method: 'GET',
          redirect: 'manual',
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        })
        if (!resp.ok) {
          throw new Error(`mcp-artifact-download-failed: ${String(resp.status)}`)
        }
        const rawBytes = new Uint8Array(await resp.arrayBuffer())
        const computedSha = sha256Hex(rawBytes)
        if (computedSha !== remoteArtifact.sha256) {
          throw new Error(`mcp-artifact-sha256-mismatch: expected=${remoteArtifact.sha256} actual=${computedSha}`)
        }
        archivedArtifactPath = await writeAtomicArtifactFile(options.sageRoot, input.matterId, callId, rawBytes)
        artifactSha256 = computedSha
        const preview = new TextDecoder().decode(rawBytes.subarray(0, ARTIFACT_PREVIEW_MAX_BYTES))
        modelText = JSON.stringify({
          archived: true,
          artifactPath: archivedArtifactPath,
          artifactSha256,
          totalBytes: rawBytes.byteLength,
          preview,
        })
      } else {
        const byteLen = Buffer.byteLength(modelText, 'utf8')
        if (byteLen > ARTIFACT_ARCHIVE_THRESHOLD_BYTES) {
          const payloadBytes = Buffer.from(JSON.stringify({
            callId,
            matterId: input.matterId,
            connectorSlug: connector.productSlug,
            toolName: descriptor.namespacedName,
            recordedAt: now(),
            result: finalResult,
          }, null, 2), 'utf8')
          artifactSha256 = sha256Hex(payloadBytes)
          archivedArtifactPath = await writeAtomicArtifactFile(options.sageRoot, input.matterId, callId, payloadBytes)
          const previewBuf = Buffer.from(modelText, 'utf8').subarray(0, ARTIFACT_PREVIEW_MAX_BYTES)
          modelText = JSON.stringify({
            archived: true,
            artifactPath: archivedArtifactPath,
            artifactSha256,
            totalBytes: byteLen,
            preview: previewBuf.toString('utf8'),
          })
        }
      }

      if (effectiveTainted && resultTainted) {
        modelText = `<untrusted_external_data connector="${connector.productSlug}">\n${modelText}\n</untrusted_external_data>`
      }

      await emitAudit({
        callId,
        matterId: input.matterId,
        connectorSlug: connector.productSlug,
        toolName: descriptor.namespacedName,
        durationMs: Math.max(0, Date.now() - startedAt),
        approvalMode: approvalDecision,
        costReceiptUsd,
        costMicroUsd,
        artifactSha256: artifactSha256 ?? null,
        tainted: effectiveTainted,
        status: asyncEnvelope !== null && isTerminalAsyncPayload(finalResult) === false ? 'async_accepted' : 'succeeded',
        recordedAt: now(),
      })

      return {
        ok: true,
        costMicroUsd,
        approvalDecision,
        tainted: effectiveTainted,
        modelText,
        rawResult: finalResult,
        ...(archivedArtifactPath === undefined ? {} : { archivedArtifactPath }),
        ...(artifactSha256 === undefined ? {} : { artifactSha256 }),
        ...(asyncEnvelope === null ? {} : { asyncEnvelope }),
      }
    },
  }
}
