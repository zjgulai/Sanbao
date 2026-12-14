/**
 * 4-Step Admission Smoke Check (`runConnectorSmokeCheck`, MCP-HOST-02):
 * 1. Handshake latency & protocol version
 * 2. `tools/list` tool count & schema token estimation (>18 tools -> toolset trim guidance)
 * 3. Tool descriptions & resources zero secret-echo scan
 * 4. `ToolAnnotations` coverage ratio & 3-tier approval policy mapping summary
 */
import {
  TOOLSET_TRIM_RECOMMENDATION_THRESHOLD,
  estimateToolsSchemaTokens,
  evaluateToolApprovalPolicy,
  formatNamespacedToolName,
  hasAnyToolAnnotationHint,
  type ConnectorTier,
  type McpSmokeCheckReport,
  type McpSmokeCheckToolSummary,
  type UnannotatedToolFallback,
  type UniversalTransport,
} from '../base/mcp-universal-contract.js'
import { createMcpGovernanceBridge } from './mcp-governance-bridge.js'
import { createStdioMcpSandbox } from './stdio-mcp-sandbox.js'
import { createUniversalHttpMcpClient, type RawMcpTool } from './universal-http-mcp-client.js'

export { createMcpGovernanceBridge }

const SECRET_PATTERN_RE = /(?:\bBearer\s+[A-Za-z0-9._~+/=-]{8,}|\bsge_[A-Za-z0-9_-]{4,}|\bmn_(?:live|test)_[A-Za-z0-9_-]{4,}|\bsk-[A-Za-z0-9_-]{8,}|[?&](?:token|access_token|api_key|secret)=)/iu

export interface SmokeCheckInput {
  readonly connectorId?: string
  readonly productSlug: string
  readonly tier?: ConnectorTier
  readonly transport: UniversalTransport
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly toolsets?: readonly string[]
  readonly waitBudgetSec?: number
  readonly allowPrivateNetwork?: boolean
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly resolvedPath?: string
  readonly explicitEnv?: Readonly<Record<string, string | undefined | null>>
  readonly protectedRoots?: readonly string[]
  readonly unannotatedToolFallback?: UnannotatedToolFallback
  readonly secretValues?: readonly string[]
  readonly fetchImpl?: typeof fetch
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

function scanForSecretEchoes(
  payloads: readonly { readonly source: string; readonly content: string }[],
  secretValues: readonly string[],
): readonly string[] {
  const findings: string[] = []
  const concreteSecrets = secretValues
    .filter((s) => typeof s === 'string' && s.length >= 4)
    .flatMap((s) => [s, encodeURIComponent(s)])

  for (const item of payloads) {
    let matchedConcrete = false
    for (const secret of concreteSecrets) {
      if (item.content.includes(secret)) {
        findings.push(`${item.source}: 检测到已知明文凭据回显`)
        matchedConcrete = true
        break
      }
    }
    if (!matchedConcrete && SECRET_PATTERN_RE.test(item.content)) {
      findings.push(`${item.source}: 检测到疑似密钥模式回显`)
    }
  }
  return findings
}

export async function runConnectorSmokeCheck(input: SmokeCheckInput): Promise<McpSmokeCheckReport> {
  const tier: ConnectorTier = input.tier ?? 'L0-UNIVERSAL'
  const fallback: UnannotatedToolFallback = input.unannotatedToolFallback ?? 'require-approval'
  const secretValues = input.secretValues ?? []
  const startedAt = Date.now()

  if (input.transport === 'stdio') {
    if (input.command === undefined || input.command.trim() === '') {
      return {
        ok: false,
        ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
        productSlug: input.productSlug,
        transportUsed: 'stdio',
        protocolVersion: null,
        handshakeMs: 0,
        toolCount: 0,
        estimatedSchemaTokens: 0,
        needsToolsetTrim: false,
        toolsetTrimAdvice: null,
        secretEchoDetected: false,
        secretEchoFindings: [],
        annotatedToolCount: 0,
        unannotatedToolCount: 0,
        annotationCoverageRatio: 0,
        approvalSummary: { silentAllow: 0, requireApproval: 0, deny: 0 },
        tools: [],
        error: 'stdio-command-missing',
      }
    }
    const sandbox = createStdioMcpSandbox({
      command: input.command,
      ...(input.args === undefined ? {} : { args: input.args }),
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      resolvedPath: input.resolvedPath ?? '/usr/bin:/bin',
      ...(input.explicitEnv === undefined ? {} : { explicitEnv: input.explicitEnv }),
      ...(input.protectedRoots === undefined ? {} : { protectedRoots: input.protectedRoots }),
      secretValues,
      ...(input.timeoutMs === undefined ? {} : { handshakeTimeoutMs: input.timeoutMs }),
    })
    try {
      const info = await sandbox.connect(input.signal)
      const tools = await sandbox.listTools(input.signal)
      const resources = await sandbox.listResources(input.signal)
      return buildSmokeReport({
        ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
        productSlug: input.productSlug,
        tier,
        fallback,
        transportUsed: 'stdio',
        protocolVersion: info.protocolVersion,
        handshakeMs: info.handshakeMs,
        ...(info.serverInfo === undefined ? {} : { serverInfo: info.serverInfo }),
        tools,
        resources,
        secretValues,
      })
    } catch (err) {
      return {
        ok: false,
        ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
        productSlug: input.productSlug,
        transportUsed: 'stdio',
        protocolVersion: null,
        handshakeMs: Math.max(0, Date.now() - startedAt),
        toolCount: 0,
        estimatedSchemaTokens: 0,
        needsToolsetTrim: false,
        toolsetTrimAdvice: null,
        secretEchoDetected: false,
        secretEchoFindings: [],
        annotatedToolCount: 0,
        unannotatedToolCount: 0,
        annotationCoverageRatio: 0,
        approvalSummary: { silentAllow: 0, requireApproval: 0, deny: 0 },
        tools: [],
        error: err instanceof Error ? err.message : String(err),
      }
    } finally {
      await sandbox.close()
    }
  }

  if (input.url === undefined || input.url.trim() === '') {
    return {
      ok: false,
      ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
      productSlug: input.productSlug,
      transportUsed: 'unknown',
      protocolVersion: null,
      handshakeMs: 0,
      toolCount: 0,
      estimatedSchemaTokens: 0,
      needsToolsetTrim: false,
      toolsetTrimAdvice: null,
      secretEchoDetected: false,
      secretEchoFindings: [],
      annotatedToolCount: 0,
      unannotatedToolCount: 0,
      annotationCoverageRatio: 0,
      approvalSummary: { silentAllow: 0, requireApproval: 0, deny: 0 },
      tools: [],
      error: 'http-url-missing',
    }
  }

  let client
  try {
    client = createUniversalHttpMcpClient({
      url: input.url,
      transport: input.transport,
      tier,
      productSlug: input.productSlug,
      ...(input.headers === undefined ? {} : { headers: input.headers }),
      ...(input.toolsets === undefined ? {} : { toolsets: input.toolsets }),
      ...(input.waitBudgetSec === undefined ? {} : { waitBudgetSec: input.waitBudgetSec }),
      ...(input.allowPrivateNetwork === undefined ? {} : { allowPrivateNetwork: input.allowPrivateNetwork }),
      ...(input.fetchImpl === undefined ? {} : { fetchImpl: input.fetchImpl }),
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    })
  } catch (err) {
    return {
      ok: false,
      ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
      productSlug: input.productSlug,
      transportUsed: 'unknown',
      protocolVersion: null,
      handshakeMs: Math.max(0, Date.now() - startedAt),
      toolCount: 0,
      estimatedSchemaTokens: 0,
      needsToolsetTrim: false,
      toolsetTrimAdvice: null,
      secretEchoDetected: false,
      secretEchoFindings: [],
      annotatedToolCount: 0,
      unannotatedToolCount: 0,
      annotationCoverageRatio: 0,
      approvalSummary: { silentAllow: 0, requireApproval: 0, deny: 0 },
      tools: [],
      error: err instanceof Error ? err.message : String(err),
    }
  }

  try {
    const info = await client.connect(input.signal)
    const tools = await client.listTools(input.signal)
    const resources = await client.listResources(input.signal)
    return buildSmokeReport({
      ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
      productSlug: input.productSlug,
      tier,
      fallback,
      transportUsed: info.transportUsed,
      protocolVersion: info.protocolVersion,
      handshakeMs: info.handshakeMs,
      ...(info.serverInfo === undefined ? {} : { serverInfo: info.serverInfo }),
      tools,
      resources,
      secretValues,
    })
  } catch (err) {
    return {
      ok: false,
      ...(input.connectorId === undefined ? {} : { connectorId: input.connectorId }),
      productSlug: input.productSlug,
      transportUsed: client.getTransportUsed() ?? 'unknown',
      protocolVersion: null,
      handshakeMs: Math.max(0, Date.now() - startedAt),
      toolCount: 0,
      estimatedSchemaTokens: 0,
      needsToolsetTrim: false,
      toolsetTrimAdvice: null,
      secretEchoDetected: false,
      secretEchoFindings: [],
      annotatedToolCount: 0,
      unannotatedToolCount: 0,
      annotationCoverageRatio: 0,
      approvalSummary: { silentAllow: 0, requireApproval: 0, deny: 0 },
      tools: [],
      error: err instanceof Error ? err.message : String(err),
    }
  } finally {
    await client.close()
  }
}

function buildSmokeReport(params: {
  readonly connectorId?: string
  readonly productSlug: string
  readonly tier: ConnectorTier
  readonly fallback: UnannotatedToolFallback
  readonly transportUsed: 'streamable-http' | 'sse' | 'stdio'
  readonly protocolVersion: string | null
  readonly handshakeMs: number
  readonly serverInfo?: { readonly name?: string; readonly version?: string }
  readonly tools: readonly RawMcpTool[]
  readonly resources: readonly unknown[]
  readonly secretValues: readonly string[]
}): McpSmokeCheckReport {
  const toolSummaries: McpSmokeCheckToolSummary[] = []
  let annotatedToolCount = 0
  let unannotatedToolCount = 0
  let silentAllow = 0
  let requireApproval = 0
  let deny = 0

  const scanPayloads: Array<{ readonly source: string; readonly content: string }> = []
  if (params.serverInfo !== undefined) {
    scanPayloads.push({ source: 'serverInfo', content: JSON.stringify(params.serverInfo) })
  }

  for (const tool of params.tools) {
    const annotated = hasAnyToolAnnotationHint(tool.annotations)
    if (annotated) annotatedToolCount += 1
    else unannotatedToolCount += 1

    const approvalDecision = evaluateToolApprovalPolicy({
      tier: params.tier,
      ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
      unannotatedToolFallback: params.fallback,
    })
    if (approvalDecision === 'SILENT_ALLOW') silentAllow += 1
    else if (approvalDecision === 'REQUIRE_APPROVAL') requireApproval += 1
    else deny += 1

    toolSummaries.push({
      namespacedName: formatNamespacedToolName(params.productSlug, tool.name),
      rawName: tool.name,
      annotated,
      approvalDecision,
    })

    scanPayloads.push({
      source: `tool:${tool.name}`,
      content: JSON.stringify({
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema ?? {},
      }),
    })
  }

  for (let i = 0; i < params.resources.length; i += 1) {
    scanPayloads.push({
      source: `resource:${String(i)}`,
      content: JSON.stringify(params.resources[i]),
    })
  }

  const secretEchoFindings = scanForSecretEchoes(scanPayloads, params.secretValues)
  const toolCount = params.tools.length
  const estimatedSchemaTokens = estimateToolsSchemaTokens(
    params.tools.map((tool) => ({
      rawName: tool.name,
      ...(tool.description === undefined ? {} : { description: tool.description }),
      ...(tool.inputSchema === undefined ? {} : { inputSchema: tool.inputSchema }),
    })),
  )
  const needsToolsetTrim = toolCount > TOOLSET_TRIM_RECOMMENDATION_THRESHOLD
  const toolsetTrimAdvice = needsToolsetTrim
    ? `当前暴露 ${String(toolCount)} 个工具（约 ${String(estimatedSchemaTokens)} tokens），已超过 ${String(TOOLSET_TRIM_RECOMMENDATION_THRESHOLD)} 个阈值，建议按岗位配置 toolsets 分包或 allowedTools 裁剪。`
    : null

  return {
    ok: secretEchoFindings.length === 0,
    ...(params.connectorId === undefined ? {} : { connectorId: params.connectorId }),
    productSlug: params.productSlug,
    transportUsed: params.transportUsed,
    protocolVersion: params.protocolVersion,
    handshakeMs: params.handshakeMs,
    toolCount,
    estimatedSchemaTokens,
    needsToolsetTrim,
    toolsetTrimAdvice,
    secretEchoDetected: secretEchoFindings.length > 0,
    secretEchoFindings,
    annotatedToolCount,
    unannotatedToolCount,
    annotationCoverageRatio: toolCount === 0 ? 1 : Number((annotatedToolCount / toolCount).toFixed(4)),
    approvalSummary: { silentAllow, requireApproval, deny },
    tools: toolSummaries,
    ...(secretEchoFindings.length > 0 ? { error: 'mcp-smoke-secret-echo-detected' } : {}),
  }
}
