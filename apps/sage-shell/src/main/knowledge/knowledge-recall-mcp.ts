#!/usr/bin/env node
/**
 * NA-10 (ADR-0586 / G05): Read-only Global Knowledge & Memory Recall Stdio MCP Server.
 *
 * Security invariants:
 * - Hard-locked to `'global'` scope (`activeWorkspaceRef: null`, `skipCitationIncrement: true`):
 *   workspace-scoped knowledge bases (`ws:<id>`) never enter results even if requested.
 * - Rejects any `workspace` / `workspaceId` / `workspaceRef` / `activeWorkspaceRef` / `scope`
 *   / `scopeKey` parameter with `workspace-scope-forbidden`.
 * - Respects `recallEnabled: false` (`memory-recall-disabled`) and unavailable store states.
 * - Wraps output in `<untrusted_reference source="global-recall">` after `redactOutboundSecrets`
 *   and `sanitizeUntrustedReference`, and logs zero-content audit trails.
 */
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

import { isRecord } from '../../base/record.js'
import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'
import type { SagePaths } from '../../profile/paths.js'
import type { JsonRpcResponse } from '../commerce-mcp-server.js'
import { sanitizeUntrustedReference } from '../commerce/commerce-session-bridge.js'
import { appendZeroContentAuditLog } from '../commerce/qoder-domain-stores.js'
import { deniedEvidenceSentence } from '../../domain/knowledge-access.js'
import { recallMemory, type MemoryRecallHit } from '../memory/memory-recall.js'
import { readMemoryStore } from '../memory/memory-store.js'
import {
  evaluateKnowledgeThreeWayIntersection,
  type ExpertWorkflowKnowledgeDeclaration,
  type ExternalDynamicContainerState,
  type KnowledgeOrganizationAuthorization,
  type KnowledgeSelectionIntentCompat,
} from './knowledge-intersection-guard.js'
import { readKnowledgeBases, readKnowledgeEntries } from './knowledge-store.js'
import { c07LedgerPath, createC07Ledger } from '../security/c07-ledger.js'

export const KNOWLEDGE_RECALL_MCP_SERVER_NAME = 'sage-knowledge-recall'
export const KNOWLEDGE_RECALL_MCP_SERVER_VERSION = '1.0.0'
export const KNOWLEDGE_RECALL_MCP_PROTOCOL_VERSION = '2024-11-05'

export const KNOWLEDGE_RECALL_MCP_TOOL_DEFINITIONS = [
  {
    name: 'sage_knowledge_recall',
    description: '只读检索本机全局（global）记忆条目与个人作用域知识库摘要；禁止跨工作区查询。',
    inputSchema: {
      type: 'object',
      required: ['query'],
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: '检索关键词或问题（仅匹配全局记忆与个人知识库）' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: '返回条数上限（1..10，默认 5）' },
      },
    },
  },
] as const

const ALLOWED_ARG_KEYS = new Set(['query', 'limit'])
const FORBIDDEN_SCOPE_KEYS = new Set([
  'workspace',
  'workspaceId',
  'workspaceRef',
  'activeWorkspaceRef',
  'scope',
  'scopeKey',
])

export interface KnowledgeRecallGuardOptions {
  readonly organizationAuthorization?: KnowledgeOrganizationAuthorization
  readonly expertWorkflowDeclaration?: ExpertWorkflowKnowledgeDeclaration
  readonly knowledgeSelection?: KnowledgeSelectionIntentCompat
  readonly externalContainerStates?: Readonly<Record<string, ExternalDynamicContainerState>>
  readonly matterRef?: string | null
  readonly recordC07Ledger?: boolean
}

export type KnowledgeRecallToolOutcome =
  | {
    readonly ok: true
    readonly scope: 'global'
    readonly hits: readonly MemoryRecallHit[]
    readonly wrappedText: string
    readonly deniedCount?: number
    readonly deniedNotice?: string | null
  }
  | {
    readonly ok: false
    readonly code:
      | 'sage-root-unavailable'
      | 'invalid-arguments'
      | 'workspace-scope-forbidden'
      | 'invalid-query'
      | 'invalid-limit'
      | 'memory-store-unavailable'
      | 'memory-recall-disabled'
      | 'recall-index-unavailable'
    readonly message: string
    readonly hits: readonly []
  }

function hashQuery(text: string): string {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

function sanitizeText(text: string): string {
  return sanitizeUntrustedReference(redactOutboundSecrets(text).redactedText)
}

function recordRecallAudit(sageRoot: string, outcome: string, queryText: string, refs: readonly string[]): void {
  if (!sageRoot.startsWith('/')) return
  appendZeroContentAuditLog({ root: sageRoot } as SagePaths, {
    action: 'mcp.sage_knowledge_recall',
    outcome,
    contextHash: hashQuery(queryText),
    sources: refs,
  })
}

export function executeKnowledgeRecallTool(
  sageRoot: string,
  args: unknown,
  guardOptions?: KnowledgeRecallGuardOptions,
): KnowledgeRecallToolOutcome {
  if (typeof sageRoot !== 'string' || !sageRoot.startsWith('/') || sageRoot.includes('\u0000')) {
    return { ok: false, code: 'sage-root-unavailable', message: 'Valid Sage root path is required.', hits: [] }
  }
  if (!isRecord(args)) {
    return { ok: false, code: 'invalid-arguments', message: 'Tool arguments must be a JSON object.', hits: [] }
  }

  for (const key of Object.keys(args)) {
    if (FORBIDDEN_SCOPE_KEYS.has(key)) {
      recordRecallAudit(sageRoot, 'refused:workspace-scope-forbidden', key, [])
      return {
        ok: false,
        code: 'workspace-scope-forbidden',
        message: 'Read-only global recall forbids workspace or scope parameters.',
        hits: [],
      }
    }
    if (!ALLOWED_ARG_KEYS.has(key)) {
      return {
        ok: false,
        code: 'invalid-arguments',
        message: `Unsupported parameter: ${key}`,
        hits: [],
      }
    }
  }

  const rawQuery = args.query
  if (typeof rawQuery !== 'string' || rawQuery.trim() === '' || rawQuery.trim().length > 1000) {
    return { ok: false, code: 'invalid-query', message: 'Parameter query must be a non-empty string (<= 1000 chars).', hits: [] }
  }
  const cleanQuery = rawQuery.trim()

  let limit = 5
  if (args.limit !== undefined) {
    if (typeof args.limit !== 'number' || !Number.isSafeInteger(args.limit) || args.limit < 1 || args.limit > 10) {
      return { ok: false, code: 'invalid-limit', message: 'Parameter limit must be an integer between 1 and 10.', hits: [] }
    }
    limit = args.limit
  }

  const memStore = readMemoryStore(sageRoot)
  if (memStore.state !== 'read') {
    recordRecallAudit(sageRoot, 'unavailable:memory-store-unavailable', cleanQuery, [])
    return {
      ok: false,
      code: 'memory-store-unavailable',
      message: 'Memory store settings are unavailable.',
      hits: [],
    }
  }
  if (!memStore.settings.recallEnabled) {
    recordRecallAudit(sageRoot, 'refused:memory-recall-disabled', cleanQuery, [])
    return {
      ok: false,
      code: 'memory-recall-disabled',
      message: 'Global memory/knowledge recall is disabled in settings.',
      hits: [],
    }
  }

  // Hard global lock: `activeWorkspaceRef: null` guarantees zero `ws:*` leakage; read-only skips citation mutations.
  const recall = recallMemory(sageRoot, cleanQuery, limit, {
    activeWorkspaceRef: null,
    skipCitationIncrement: true,
  })
  if (recall.state !== 'ok') {
    recordRecallAudit(sageRoot, 'unavailable:recall-index-unavailable', cleanQuery, [])
    return {
      ok: false,
      code: 'recall-index-unavailable',
      message: 'Local recall index is unavailable.',
      hits: [],
    }
  }

  const kbRead = readKnowledgeBases(sageRoot)
  let permittedBaseIds: Set<string> | null = null
  const entryIdToBaseId = new Map<string, string>()
  const nameToBaseIds = new Map<string, string[]>()
  if (kbRead.state === 'read') {
    const verdict = evaluateKnowledgeThreeWayIntersection({
      root: sageRoot,
      bases: kbRead.bases,
      ...(guardOptions?.knowledgeSelection === undefined
        ? { persistedSelectedBaseIds: kbRead.bases.map((b) => b.baseId) }
        : { knowledgeSelection: guardOptions.knowledgeSelection }),
      ...(guardOptions?.organizationAuthorization === undefined ? {} : { organizationAuthorization: guardOptions.organizationAuthorization }),
      ...(guardOptions?.expertWorkflowDeclaration === undefined ? {} : { expertWorkflowDeclaration: guardOptions.expertWorkflowDeclaration }),
      ...(guardOptions?.externalContainerStates === undefined ? {} : { externalContainerStates: guardOptions.externalContainerStates }),
      ...(guardOptions?.matterRef === undefined ? {} : { matterRef: guardOptions.matterRef }),
      recordC07Ledger: guardOptions !== undefined ? guardOptions.recordC07Ledger !== false : false,
    })
    if (
      guardOptions === undefined
      && !verdict.c07Appended
      && (verdict.deniedBaseIds.length > 0 || verdict.coverageGap)
    ) {
      try {
        createC07Ledger(c07LedgerPath(sageRoot)).append(verdict.c07Record)
      } catch {
        // Best-effort C07 audit append on stdio MCP tools/call denial/coverage-gap.
      }
    }
    permittedBaseIds = new Set(verdict.effectiveBaseIds)
    for (const base of kbRead.bases) {
      const idsForName = nameToBaseIds.get(base.name) ?? []
      idsForName.push(base.baseId)
      nameToBaseIds.set(base.name, idsForName)
      const entries = readKnowledgeEntries(sageRoot, base.baseId)
      if (entries !== null) {
        for (const entry of entries) {
          entryIdToBaseId.set(entry.entryId, base.baseId)
        }
      }
    }
  }

  const visibleHits: MemoryRecallHit[] = []
  let deniedCount = 0
  for (const hit of recall.hits) {
    if (permittedBaseIds !== null && hit.kind === 'knowledge') {
      const exactBaseId = entryIdToBaseId.get(hit.ref)
      if (exactBaseId !== undefined) {
        if (!permittedBaseIds.has(exactBaseId)) {
          deniedCount += 1
          continue
        }
      } else {
        const matchingBaseIds = nameToBaseIds.get(hit.label)
        if (matchingBaseIds === undefined || matchingBaseIds.length === 0 || matchingBaseIds.some((id) => !permittedBaseIds!.has(id))) {
          deniedCount += 1
          continue
        }
      }
    }
    visibleHits.push({
      kind: hit.kind,
      ref: hit.ref,
      label: sanitizeText(hit.label),
      body: sanitizeText(hit.body),
      at: hit.at,
    })
  }

  const deniedNotice = deniedEvidenceSentence(deniedCount)
  const noticeSuffix = deniedNotice !== null ? `\n【权限交集提示：${deniedNotice}】` : ''
  const wrappedText = visibleHits.length === 0
    ? `<untrusted_reference source="global-recall">（未命中全局记忆或个人知识库条目）${noticeSuffix}</untrusted_reference>`
    : `<untrusted_reference source="global-recall">\n${visibleHits.map((hit, idx) => `${String(idx + 1)}. [${hit.kind}] ${hit.label}: ${hit.body}`).join('\n')}${noticeSuffix}\n</untrusted_reference>`

  recordRecallAudit(sageRoot, 'ok', cleanQuery, visibleHits.map((hit) => hit.ref))
  return {
    ok: true,
    scope: 'global',
    hits: visibleHits,
    wrappedText,
    ...(deniedCount > 0 ? { deniedCount, deniedNotice } : {}),
  }
}

export function handleKnowledgeRecallMcpMessage(
  raw: unknown,
  options: { readonly sageRoot: string },
): JsonRpcResponse | null {
  if (!isRecord(raw) || raw.jsonrpc !== '2.0' || typeof raw.method !== 'string') {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
    }
  }
  const hasId = raw.id !== undefined
  const id = typeof raw.id === 'string' || typeof raw.id === 'number' ? raw.id : null
  if (!hasId) return null

  if (raw.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: KNOWLEDGE_RECALL_MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: KNOWLEDGE_RECALL_MCP_SERVER_NAME, version: KNOWLEDGE_RECALL_MCP_SERVER_VERSION },
      },
    }
  }

  if (raw.method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} }
  }

  if (raw.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: KNOWLEDGE_RECALL_MCP_TOOL_DEFINITIONS },
    }
  }

  if (raw.method === 'tools/call') {
    const params = isRecord(raw.params) ? raw.params : null
    const toolName = typeof params?.name === 'string' ? params.name : ''
    if (toolName !== 'sage_knowledge_recall') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown tool: ${toolName}` },
      }
    }
    const outcome = executeKnowledgeRecallTool(options.sageRoot, params?.arguments)
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(outcome) }],
        isError: !outcome.ok,
      },
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${raw.method}` },
  }
}

function resolveCliSageRoot(argv: readonly string[]): string {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--sage-root' && typeof argv[i + 1] === 'string' && argv[i + 1]!.trim() !== '') {
      return argv[i + 1]!.trim()
    }
  }
  const envRoot = process.env.SAGE_ROOT
  return typeof envRoot === 'string' ? envRoot.trim() : ''
}

function startStdioLoop(): void {
  const sageRoot = resolveCliSageRoot(process.argv.slice(2))
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (trimmed === '') return
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      const errResp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }
      process.stdout.write(`${JSON.stringify(errResp)}\n`)
      return
    }
    const resp = handleKnowledgeRecallMcpMessage(parsed, { sageRoot })
    if (resp !== null) process.stdout.write(`${JSON.stringify(resp)}\n`)
  })
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  startStdioLoop()
}
