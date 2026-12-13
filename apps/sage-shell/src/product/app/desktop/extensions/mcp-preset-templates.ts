/**
 * MKB-03: Curated MCP connector quick-start templates and renderer-safe JSON parser.
 * Zero machine-local paths or real secrets are stored here.
 */

export interface McpHeaderRowDraft {
  readonly id: number
  readonly name: string
  readonly value: string
  readonly credentialRef?: string | null
  readonly configured?: boolean
}

export interface McpFormV2Draft {
  readonly serverName: string
  readonly displayName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: readonly McpHeaderRowDraft[]
  readonly envMode: 'preserve' | 'replace'
  readonly additionalWritableRoots: readonly string[]
  readonly url: string
  readonly headers: readonly McpHeaderRowDraft[]
  readonly autoCreateKnowledgeBase: boolean
  /** T-W2-02: optional labelled identity. Empty keeps the legacy serverName defaults. */
  readonly connectorType?: string
  readonly accountId?: string
  readonly permissionTier?: 'read_only' | 'draft_write'
}

export interface McpPresetTemplate {
  readonly id: 'kb-agent-qa' | 'kb-agent-qa-prod' | 'kb-nativo' | 'content-audit' | 'ad-growth'
  readonly displayName: string
  readonly summary: string
  readonly setupNote: string
  readonly draft: McpFormV2Draft
}

let draftRowSeq = 100
export function nextDraftRowId(): number {
  draftRowSeq += 1
  return draftRowSeq
}

const SENSITIVE_HEADER_RE = /authorization|api[-_]?key|token|secret|cookie/iu

export function isSensitiveHeaderKey(name: string): boolean {
  return SENSITIVE_HEADER_RE.test(name.trim())
}

export const MCP_PRESET_TEMPLATES: readonly McpPresetTemplate[] = [
  {
    id: 'kb-agent-qa',
    displayName: '广告投放知识库',
    summary: '接入本地广告投放知识图谱与方法论检索服务，支持 11 个工具。',
    setupNote: '请将 <AD_PROJECT_ROOT> 替换为本机项目绝对路径；若需允许提案写入队列，可在高级区补充 staging 目录。',
    draft: {
      serverName: 'kb-agent-qa',
      displayName: '广告投放知识库',
      transport: 'stdio',
      command: '<AD_PROJECT_ROOT>/.venv/bin/python',
      args: ['-m', 'kb_ops.mcp'],
      cwd: '<AD_PROJECT_ROOT>/src',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: '',
      headers: [],
      autoCreateKnowledgeBase: true,
    },
  },
  {
    id: 'kb-nativo',
    displayName: 'NativeAgent知识库',
    summary: '接入项目 AI 组织与工程方法远程知识库，支持检索与质量回执。',
    setupNote: '请在 Authorization 输入框粘贴访问密钥原文，系统将安全写入本地凭据库并自动脱敏引用。',
    draft: {
      serverName: 'kb-nativo',
      displayName: 'NativeAgent知识库',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://agent.sagegogo.com/kb/mcp/',
      headers: [
        {
          id: 1,
          name: 'Authorization',
          value: '',
          credentialRef: 'MCP_KB_NATIVO_AUTH',
          configured: false,
        },
      ],
      autoCreateKnowledgeBase: true,
    },
  },
  {
    id: 'kb-agent-qa-prod',
    displayName: '广告投放知识库（云端）',
    summary: '接入远程广告投放知识图谱与方法论检索服务，支持 10 个只读工具。',
    setupNote: '请在 Authorization 输入框粘贴访问密钥原文，系统将安全写入本地凭据库并自动脱敏引用。',
    draft: {
      serverName: 'kb-agent-qa-prod',
      displayName: '广告投放知识库（云端）',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://ad.sagegogo.com/mcp/',
      headers: [
        {
          id: 1,
          name: 'Authorization',
          value: '',
          credentialRef: 'MCP_KB_AGENT_QA_PROD_AUTH',
          configured: false,
        },
      ],
      autoCreateKnowledgeBase: true,
    },
  },
  {
    id: 'content-audit',
    displayName: '守衡 · 内容审核',
    summary: '接入多模态品牌图文与素材合规审核服务，支持 7 个工具与 1–20 图幂等审核。',
    setupNote: '请在 Authorization 输入框粘贴成员静态 Bearer 密钥，系统将安全写入本地凭据库并自动脱敏引用。',
    draft: {
      serverName: 'content-audit',
      displayName: '守衡 · 内容审核',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://ca.luteos.com/mcp',
      headers: [
        {
          id: 1,
          name: 'Authorization',
          value: '',
          credentialRef: 'MCP_CONTENT_AUDIT_AUTH',
          configured: false,
        },
      ],
      autoCreateKnowledgeBase: true,
    },
  },
  {
    id: 'ad-growth',
    displayName: 'AD-Growth 双脑增长与数据枢纽',
    summary: '接入跨境增长分析、投放合规诊断与数据枢纽服务，支持按岗位分包加载。',
    setupNote: '请在 Authorization 输入框粘贴访问密钥原文，系统将安全写入本地凭据库并自动脱敏引用。',
    draft: {
      serverName: 'ad-growth',
      displayName: 'AD-Growth 双脑增长与数据枢纽',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://aigc.sagegogo.com/mcp',
      headers: [
        {
          id: 1,
          name: 'Authorization',
          value: '',
          credentialRef: 'MCP_AD_GROWTH_AUTH',
          configured: false,
        },
      ],
      autoCreateKnowledgeBase: false,
    },
  },
]

export type McpDraftJsonParseOutcome =
  | { readonly ok: true; readonly draft: McpFormV2Draft }
  | { readonly ok: false; readonly reason: 'mcp-json-invalid' | 'mcp-transport-sse-retired' | 'mcp-json-empty' }

export function parseMcpDraftJson(raw: string): McpDraftJsonParseOutcome {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, reason: 'mcp-json-invalid' }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'mcp-json-invalid' }
  }
  const obj = parsed as Record<string, unknown>
  const mapObj = obj.mcpServers !== null && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)
    ? (obj.mcpServers as Record<string, unknown>)
    : obj
  const entries = Object.entries(mapObj)
  if (entries.length === 0) return { ok: false, reason: 'mcp-json-empty' }

  const [serverName, specRaw] = entries[0]!
  if (specRaw === null || typeof specRaw !== 'object' || Array.isArray(specRaw)) {
    return { ok: false, reason: 'mcp-json-invalid' }
  }
  const spec = specRaw as Record<string, unknown>
  const rawType = typeof spec.type === 'string'
    ? spec.type.trim().toLowerCase()
    : typeof spec.transport === 'string'
      ? spec.transport.trim().toLowerCase()
      : (typeof spec.command === 'string' ? 'stdio' : typeof spec.url === 'string' ? 'streamable-http' : '')

  if (rawType === 'sse') {
    return { ok: false, reason: 'mcp-transport-sse-retired' }
  }

  if (rawType === 'stdio') {
    const command = typeof spec.command === 'string' ? spec.command.trim() : ''
    const cwd = typeof spec.cwd === 'string' ? spec.cwd.trim() : ''
    const args = Array.isArray(spec.args) ? spec.args.filter((a): a is string => typeof a === 'string') : []
    if (spec.env !== undefined && (spec.env === null || typeof spec.env !== 'object'
      || Array.isArray(spec.env) || Object.values(spec.env).some((value) => typeof value !== 'string'))) {
      return { ok: false, reason: 'mcp-json-invalid' }
    }
    const envObj = spec.env === undefined ? {} : spec.env as Record<string, string>
    const env: McpHeaderRowDraft[] = Object.entries(envObj)
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => ({ id: nextDraftRowId(), name: k, value: String(v) }))
    return {
      ok: true,
      draft: {
        serverName: serverName.trim(),
        displayName: serverName.trim(),
        transport: 'stdio',
        command,
        args,
        cwd,
        env,
        envMode: spec.env === undefined ? 'preserve' : 'replace',
        additionalWritableRoots: [],
        url: '',
        headers: [],
        autoCreateKnowledgeBase: true,
      },
    }
  }

  if (rawType === 'streamable-http' || rawType === 'http') {
    const url = typeof spec.url === 'string' ? spec.url.trim() : ''
    const hdrObj = spec.headers !== null && typeof spec.headers === 'object' && !Array.isArray(spec.headers)
      ? (spec.headers as Record<string, unknown>)
      : {}
    const headers: McpHeaderRowDraft[] = Object.entries(hdrObj)
      .filter(([, v]) => typeof v === 'string')
      .map(([k, v]) => {
        const text = String(v).trim()
        const isRef = /\$\{credential:MCP_[A-Z0-9_]{2,60}\}/u.test(text)
        return {
          id: nextDraftRowId(),
          name: k,
          value: isRef ? '' : text,
          credentialRef: isRef ? text.replace(/^\$\{credential:|\}$/gu, '') : null,
          configured: isRef,
        }
      })
    return {
      ok: true,
      draft: {
        serverName: serverName.trim(),
        displayName: serverName.trim(),
        transport: 'streamable-http',
        command: '',
        args: [],
        cwd: '',
        env: [],
        envMode: 'preserve',
        additionalWritableRoots: [],
        url,
        headers,
        autoCreateKnowledgeBase: true,
      },
    }
  }

  return { ok: false, reason: 'mcp-json-invalid' }
}
