#!/usr/bin/env node
/**
 * A22+ (ADR-0528): Standalone Read-Only Stdio MCP Server for Cross-Border Deterministic Operators.
 *
 * Speaks JSON-RPC 2.0 newline-delimited MCP (`protocolVersion: "2024-11-05"`) over stdin/stdout,
 * exposing `commerce_margin_calc`, `commerce_freight_calc`, `commerce_1688_sourcing_calc`, and
 * `commerce_compliance_check` backed directly by `executeCommerceOperatorCall` so the Host LLM
 * can invoke deterministic penny-accurate calculations mid-turn without inventing numbers.
 */
import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { fetchSanitizedPublicWebExcerpt } from './shell/companion-url-guard.js'
import { promoteRulesToWorkspaceMemoryMd, readWorkspaceMemoryMd } from './memory/workspace-memory-md.js'
import {
  executeCommerceOperatorCall,
  type CommerceOperatorCall,
  type CommerceOperatorName,
} from './commerce/commerce-operator-service.js'
import {
  DETERMINISTIC_CALCULATOR_MCP_TOOL_DEFINITIONS,
  invokeDeterministicCalculatorTool,
  isDeterministicCalculatorToolName,
} from './commerce/deterministic-calculator-service.js'
import { isRecord } from '../base/record.js'

export const COMMERCE_MCP_SERVER_NAME = 'sage-commerce-operators'
export const COMMERCE_MCP_SERVER_VERSION = '1.0.0'
export const COMMERCE_MCP_PROTOCOL_VERSION = '2024-11-05'

export const COMMERCE_MCP_TOOL_DEFINITIONS = [
  {
    name: 'commerce_margin_calc',
    description: '确定性核算跨境单品净利、净利率、ROI 与盈亏平衡 ROAS（分位精度）。',
    inputSchema: {
      type: 'object',
      required: [
        'salePriceUsd',
        'unitCostCny',
        'firstLegFreightUsd',
        'fbaFeeUsd',
        'platformReferralRate',
        'adAcosRate',
        'returnAllowanceRate',
        'fxUsdToCny',
      ],
      properties: {
        salePriceUsd: { type: ['number', 'string'], description: '目标售价（USD）' },
        unitCostCny: { type: ['number', 'string'], description: '单件采购成本（CNY）' },
        firstLegFreightUsd: { type: ['number', 'string'], description: '头程运费（USD，必须显式提供）' },
        fbaFeeUsd: { type: ['number', 'string'], description: '尾程/FBA 配送费（USD，必须显式提供）' },
        platformReferralRate: { type: ['number', 'string'], description: '平台佣金率（必须显式提供）' },
        adAcosRate: { type: ['number', 'string'], description: '广告占比（必须显式提供）' },
        returnAllowanceRate: { type: ['number', 'string'], description: '退货损益预留率（必须显式提供）' },
        fxUsdToCny: { type: ['number', 'string'], description: '美元兑人民币汇率（显式提供）' },
      },
    },
  },
  {
    name: 'commerce_freight_calc',
    description: '确定性核算材积重（L×W×H/6000）、计费重与空运/海运头程折算成本。',
    inputSchema: {
      type: 'object',
      required: ['actualWeightKg', 'lengthCm', 'widthCm', 'heightCm', 'fxUsdToCny'],
      properties: {
        actualWeightKg: { type: ['number', 'string'], description: '实重（kg）' },
        lengthCm: { type: ['number', 'string'], description: '长（cm）' },
        widthCm: { type: ['number', 'string'], description: '宽（cm）' },
        heightCm: { type: ['number', 'string'], description: '高（cm）' },
        airRateCnyPerKg: { type: ['number', 'string'], description: '空运单价（CNY/kg，缺省估算 42）' },
        seaRateCnyPerKg: { type: ['number', 'string'], description: '海运单价（CNY/kg，缺省估算 11）' },
        fxUsdToCny: { type: ['number', 'string'], description: '汇率（显式提供）' },
      },
    },
  },
  {
    name: 'commerce_1688_sourcing_calc',
    description: '确定性核算 1688 起订量（MOQ）含国内运费与包材的批次总资金与单件到仓成本。',
    inputSchema: {
      type: 'object',
      required: ['unitPriceCny', 'moqUnits', 'fxUsdToCny'],
      properties: {
        unitPriceCny: { type: ['number', 'string'], description: '工厂单价（CNY）' },
        moqUnits: { type: 'integer', description: '起订量（件）' },
        domesticShippingCny: { type: ['number', 'string'], description: '国内头程运费（CNY）' },
        packagingPerUnitCny: { type: ['number', 'string'], description: '单件包材与贴标费（CNY）' },
        fxUsdToCny: { type: ['number', 'string'], description: '汇率（显式提供）' },
      },
    },
  },
  {
    name: 'commerce_compliance_check',
    description: '扫描欧美日站点 Listing 违禁绝对化宣称并返回目标市场必查认证清单。',
    inputSchema: {
      type: 'object',
      required: ['market', 'listingText'],
      properties: {
        market: { type: 'string', enum: ['US', 'DE', 'EU', 'UK', 'JP'], description: '目标站点' },
        category: { type: 'string', description: '类目（可选）' },
        listingText: { type: 'string', description: '待审查文案全文' },
      },
    },
  },
  {
    name: 'companion_web_extract',
    description: '只读抓取公开 HTTPS 网页的正文摘要并隔离于不可信引用块（严禁内网/本地回环地址）。',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: { type: 'string', description: '公开 HTTPS 网址' },
      },
    },
  },
  {
    name: 'workspace_memory_read',
    description: '只读读取当前工作区的受控 MEMORY.md 长期记忆内容（拒绝符号链接，限制 64KB）。',
    inputSchema: {
      type: 'object',
      required: ['workspaceRoot'],
      properties: {
        workspaceRoot: { type: 'string', description: '当前工作区绝对路径' },
      },
    },
  },
  {
    name: 'workspace_memory_write',
    description: '受控向当前工作区 MEMORY.md 写入去重后的长期经营规则或经验条目（需授权）。',
    inputSchema: {
      type: 'object',
      required: ['workspaceRoot', 'rule'],
      properties: {
        workspaceRoot: { type: 'string', description: '当前工作区绝对路径' },
        section: { type: 'string', description: '可选二级标题分组名' },
        rule: { type: 'string', description: '拟沉淀的工作区长期规则或结论（至少 4 个字符）' },
      },
    },
  },
  ...DETERMINISTIC_CALCULATOR_MCP_TOOL_DEFINITIONS,
] as const

const ABSTAIN_FINAL_INSTRUCTION =
  "ABSTAIN_FINAL_DO_NOT_RETRY: Required user parameters are missing. Do NOT call this tool again in this turn; display '—' honestly and ask the user to provide the missing parameters."

const VALID_OPERATORS = new Set<CommerceOperatorName>([
  'commerce_margin_calc',
  'commerce_freight_calc',
  'commerce_1688_sourcing_calc',
  'commerce_compliance_check',
])

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0'
  readonly id: string | number | null
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string }
}

/** Pure JSON-RPC 2.0 handler for MCP stdio framing; returns null for notifications (no id). */
export function handleCommerceMcpMessage(raw: unknown): JsonRpcResponse | null {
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
        protocolVersion: COMMERCE_MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: COMMERCE_MCP_SERVER_NAME, version: COMMERCE_MCP_SERVER_VERSION },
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
      result: { tools: COMMERCE_MCP_TOOL_DEFINITIONS },
    }
  }

  if (raw.method === 'tools/call') {
    const params = isRecord(raw.params) ? raw.params : null
    const toolName = typeof params?.name === 'string' ? params.name : ''
    const args = isRecord(params?.arguments) ? params.arguments : null
    if (toolName === 'companion_web_extract') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: 'companion_web_extract requires async stdio loop' },
      }
    }
    if (toolName === 'workspace_memory_read') {
      const workspaceRoot = typeof args?.workspaceRoot === 'string' ? args.workspaceRoot : ''
      const readRes = readWorkspaceMemoryMd(workspaceRoot)
      const isErr = readRes.state === 'unavailable'
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(readRes) }],
          isError: isErr,
        },
      }
    }
    if (toolName === 'workspace_memory_write') {
      const workspaceRoot = typeof args?.workspaceRoot === 'string' ? args.workspaceRoot : ''
      const rule = typeof args?.rule === 'string' ? args.rule : ''
      const section = typeof args?.section === 'string' && args.section.trim() !== '' ? args.section.trim() : undefined
      const writeRes = promoteRulesToWorkspaceMemoryMd(workspaceRoot, [{ ...(section === undefined ? {} : { section }), rule }])
      const isErr = writeRes.state !== 'saved'
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(writeRes) }],
          isError: isErr,
        },
      }
    }
    if (isDeterministicCalculatorToolName(toolName)) {
      if (args === null) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing arguments object for deterministic calculator' },
        }
      }
      const calcOutcome = invokeDeterministicCalculatorTool(toolName, args)
      const mcpPayload = calcOutcome.ok
        ? (calcOutcome.invocation.verdict === 'INDETERMINATE_MISSING_INPUT'
          ? {
            ...calcOutcome,
            agent_instruction: ABSTAIN_FINAL_INSTRUCTION,
          }
          : calcOutcome)
        : {
          ...calcOutcome,
          message: `${calcOutcome.message} Expected JSON shape: { currency: "USD", unit_declarations: { length_unit: "cm", weight_unit: "kg", quantity_unit: "carton" }, inputs: { ... } }`,
        }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(mcpPayload) }],
          isError: !calcOutcome.ok,
        },
      }
    }
    if (!VALID_OPERATORS.has(toolName as CommerceOperatorName) || args === null) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Unknown or malformed operator call' },
      }
    }
    const call = { ...args, operator: toolName } as unknown as CommerceOperatorCall
    const outcome = executeCommerceOperatorCall(call)
    const modelOutcome = outcome.ok && outcome.metrics !== null && outcome.operator === 'commerce_margin_calc'
      && outcome.metrics.hasFeasibleBreakEvenRoas === false
      ? { ...outcome, metrics: { ...outcome.metrics, breakEvenRoas: '无可行保本 ROAS' } }
      : outcome.ok && 'verdict' in outcome && outcome.verdict === 'INDETERMINATE_MISSING_INPUT'
        ? { ...outcome, agent_instruction: ABSTAIN_FINAL_INSTRUCTION }
        : outcome
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(modelOutcome) }],
        isError: !outcome.ok,
      },
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: 'Method not found' },
  }
}

function startStdioLoop(): void {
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
    void handleCommerceMcpMessageAsync(parsed).then((response) => {
      if (response !== null) {
        process.stdout.write(`${JSON.stringify(response)}\n`)
      }
    })
  })
}

export async function handleCommerceMcpMessageAsync(raw: unknown): Promise<JsonRpcResponse | null> {
  if (isRecord(raw) && raw.jsonrpc === '2.0' && raw.method === 'tools/call') {
    const hasId = raw.id !== undefined
    const id = typeof raw.id === 'string' || typeof raw.id === 'number' ? raw.id : null
    if (!hasId) return null
    const params = isRecord(raw.params) ? raw.params : null
    const toolName = typeof params?.name === 'string' ? params.name : ''
    const args = isRecord(params?.arguments) ? params.arguments : null
    if (toolName === 'companion_web_extract') {
      const url = typeof args?.url === 'string' ? args.url : ''
      if (url.trim() === '') {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Missing required string url' } }
      }
      const outcome = await fetchSanitizedPublicWebExcerpt(url)
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(outcome) }],
          isError: !outcome.ok,
        },
      }
    }
  }
  return handleCommerceMcpMessage(raw)
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  startStdioLoop()
}
