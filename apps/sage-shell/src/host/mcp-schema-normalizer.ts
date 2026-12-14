/**
 * Cross-Model JSON Schema Normalizer & `>18` L0 Tool Folding Meta-Tools (`SAGE-W1-03`, `ADR-0666`).
 *
 * Host layer invariant: imports only `../base/*`.
 * - Guarantees root `{ type: 'object', properties: ... }`.
 * - Recursively strips `$schema`, `$id`, and prototype-pollution keys.
 * - Normalizes nullable union types (`type: ['string', 'null']`, `anyOf`/`oneOf` with `null`)
 *   into cross-model compatible `{ ..., nullable: true }` shapes.
 * - Defines `sage_search_mcp_tools` & `sage_read_mcp_resource` progressive disclosure meta-tools.
 */
import type { McpToolDescriptor } from '../base/mcp-universal-contract.js'
import { isRecord } from '../base/record.js'

export const SAGE_SEARCH_MCP_TOOLS_NAME = 'sage_search_mcp_tools'
export const SAGE_READ_MCP_RESOURCE_NAME = 'sage_read_mcp_resource'

const STRIPPED_SCHEMA_KEYS = new Set(['$schema', '$id', '__proto__', 'constructor', 'prototype'])

function normalizeSchemaNode(node: unknown): Record<string, unknown> {
  if (!isRecord(node)) return {}

  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(node)) {
    if (STRIPPED_SCHEMA_KEYS.has(key)) continue
    out[key] = val
  }

  // Normalize JSON Schema Draft 2020-12 type array `["string", "null"]`
  if (Array.isArray(out.type)) {
    const strTypes = out.type.filter((item): item is string => typeof item === 'string')
    const hasNull = strTypes.includes('null')
    const nonNull = strTypes.filter((t) => t !== 'null')
    if (hasNull && nonNull.length === 1) {
      out.type = nonNull[0]!
      out.nullable = true
    } else if (nonNull.length > 0) {
      out.type = nonNull[0]!
    } else {
      delete out.type
    }
  }

  // Normalize `anyOf` / `oneOf` nullable two-branch unions `[{ type: T }, { type: "null" }]`
  for (const unionKey of ['anyOf', 'oneOf'] as const) {
    const branches = out[unionKey]
    if (!Array.isArray(branches)) continue
    const recordBranches = branches.filter(isRecord)
    if (recordBranches.length !== branches.length || recordBranches.length < 2) {
      out[unionKey] = recordBranches.map((b) => normalizeSchemaNode(b))
      continue
    }
    const nonNullBranches = recordBranches.filter((b) => b.type !== 'null')
    const hasNullBranch = nonNullBranches.length < recordBranches.length
    if (hasNullBranch && nonNullBranches.length === 1) {
      const normalizedSingle = normalizeSchemaNode(nonNullBranches[0]!)
      delete out[unionKey]
      for (const [k, v] of Object.entries(normalizedSingle)) {
        if (!Object.hasOwn(out, k)) out[k] = v
      }
      out.nullable = true
    } else {
      out[unionKey] = nonNullBranches.map((b) => normalizeSchemaNode(b))
      if (hasNullBranch) out.nullable = true
    }
  }

  if (isRecord(out.properties)) {
    const cleanProps: Record<string, unknown> = {}
    for (const [propName, propVal] of Object.entries(out.properties)) {
      if (STRIPPED_SCHEMA_KEYS.has(propName)) continue
      cleanProps[propName] = normalizeSchemaNode(propVal)
    }
    out.properties = cleanProps
  }

  if (isRecord(out.items)) {
    out.items = normalizeSchemaNode(out.items)
  } else if (Array.isArray(out.items)) {
    out.items = out.items.map((item) => normalizeSchemaNode(item))
  }

  if (isRecord(out.additionalProperties)) {
    out.additionalProperties = normalizeSchemaNode(out.additionalProperties)
  }

  return out
}

export function normalizeMcpInputSchema(rawSchema: unknown): Readonly<Record<string, unknown>> {
  const normalized = normalizeSchemaNode(rawSchema)
  const properties = isRecord(normalized.properties) ? normalized.properties : {}
  const required = Array.isArray(normalized.required)
    ? normalized.required.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : undefined

  const root: Record<string, unknown> = {
    ...normalized,
    type: 'object',
    properties,
  }
  if (required !== undefined) {
    root.required = required
  } else {
    delete root.required
  }
  return root
}

export function buildFoldedMcpMetaTools(): readonly McpToolDescriptor[] {
  return [
    {
      rawName: SAGE_SEARCH_MCP_TOOLS_NAME,
      namespacedName: SAGE_SEARCH_MCP_TOOLS_NAME,
      connectorSlug: 'sage_meta',
      description: '按关键词或连接器标识检索已挂载的外部工具 Schema 与调用名称（渐进披露）。',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '工具名或功能描述搜索词' },
          connectorSlug: { type: 'string', description: '可选连接器 productSlug 过滤' },
          limit: { type: 'number', description: '返回最大条数（默认 10，上限 30）' },
        },
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    {
      rawName: SAGE_READ_MCP_RESOURCE_NAME,
      namespacedName: SAGE_READ_MCP_RESOURCE_NAME,
      connectorSlug: 'sage_meta',
      description: '按连接器 productSlug 与资源 URI 读取或列举外部连接器暴露的只读资源。',
      inputSchema: {
        type: 'object',
        properties: {
          connectorSlug: { type: 'string', description: '目标连接器 productSlug' },
          uri: { type: 'string', description: '可选资源 URI；缺省时列举该连接器可用资源' },
        },
        required: ['connectorSlug'],
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
  ]
}

export function searchRegisteredMcpTools(
  allTools: readonly McpToolDescriptor[],
  query: string,
  connectorSlug?: string,
  limit = 10,
): readonly McpToolDescriptor[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((tok) => tok !== '')
  const boundedLimit = Math.max(1, Math.min(30, Math.trunc(limit)))

  const scored: Array<{ readonly tool: McpToolDescriptor; readonly score: number }> = []
  for (const tool of allTools) {
    if (connectorSlug !== undefined && connectorSlug.trim() !== '' && tool.connectorSlug !== connectorSlug.trim()) {
      continue
    }
    if (tokens.length === 0) {
      scored.push({ tool, score: 1 })
      continue
    }
    const haystackName = `${tool.namespacedName} ${tool.rawName}`.toLowerCase()
    const haystackDesc = (tool.description ?? '').toLowerCase()
    let score = 0
    for (const tok of tokens) {
      if (haystackName.includes(tok)) score += 3
      else if (haystackDesc.includes(tok)) score += 1
    }
    if (score > 0) {
      scored.push({ tool, score })
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.tool.namespacedName.localeCompare(b.tool.namespacedName, 'en'))
    .slice(0, boundedLimit)
    .map((entry) => entry.tool)
}
