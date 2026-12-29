import { classifyMcpToolClass } from '../base/mcp-tool-classifier.js'
import { isRecord } from '../base/record.js'

/** Bounded callId-keyed taint marks written by `tools/pre-execute` and read by the approval relay. */
export interface ApprovalTurnTaintRegistry {
  mark(callKey: string, tainted: boolean): void
  isTainted(callKey: string): boolean
}

export function createApprovalTurnTaintRegistry(maxEntries = 256): ApprovalTurnTaintRegistry {
  const marks = new Map<string, boolean>()
  return {
    mark(callKey, tainted) {
      marks.delete(callKey)
      marks.set(callKey, tainted)
      while (marks.size > maxEntries) {
        const oldest = marks.keys().next().value
        if (oldest === undefined) break
        marks.delete(oldest)
      }
    },
    isTainted(callKey) {
      return marks.get(callKey) === true
    },
  }
}

/** DEF-MCP-01 + P1-5a: MCP write tools (and, when `readSandboxMode` is supplied and returns
 *  `'workspace-write'`, workspace-mutating file/shell tools) need a per-call user decision. The
 *  base's `tools/pre-execute` waterfall is the only ask seam covering every registered tool. */
type Decision = { readonly kind: string }

const FILE_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'write_file',
  'edit_file',
  'multi_edit',
  'apply_patch',
  'create_file',
  'delete_file',
  'notebook_edit',
])

const SHELL_TOOLS: ReadonlySet<string> = new Set([
  'bash',
  'shell',
  'terminal',
  'run_command',
  'exec_command',
])

// Mirrors the destructive entries of domain/tool-authorization.ts BUILTIN_TOOL_EFFECTS because
// host/ may only import base, protocol, and profile (ADR-0549).
const DESTRUCTIVE_BUILTIN_TOOLS: ReadonlySet<string> = new Set([
  'write',
  'write_file',
  'write_to_file',
  'edit',
  'apply_patch',
  'replace_file_content',
  'multi_replace_file_content',
  'delete_file',
  'remove_file',
  'bash',
  'run_command',
  'shell',
  'exec',
  'terminal',
])

function isWorkspaceWriteToolName(name: string): boolean {
  const trimmed = name.trim()
  const normalized = trimmed.toLowerCase()
  return FILE_WRITE_TOOLS.has(normalized) || DESTRUCTIVE_BUILTIN_TOOLS.has(trimmed)
}

const MUTATING_SHELL_RE = /(?:^|[\s;&|(`/])(?:python3?|perl|ruby|rm|mv|cp|tee|truncate|chmod|chown)(?=$|[\s;&|)`])|\bnode\s+(?:-e|--eval)\b|\b(?:openpyxl|pandas)\b|\.save\(|write_|\bsed\s+-i\b|\bgit\s+(?:reset|checkout)\b|>>|>(?!&\d)/iu

function extractShellCommand(args: unknown): string {
  if (typeof args === 'string') return args
  if (!isRecord(args)) return ''
  for (const key of ['command', 'cmd', 'script'] as const) {
    const val = args[key]
    if (typeof val === 'string' && val.trim() !== '') return val
  }
  return ''
}

export interface McpToolApprovalHostContext {
  on(
    name: 'tools/pre-execute',
    listener: (
      exec: {
        readonly name?: unknown
        readonly arguments?: unknown
        readonly agent?: unknown
        readonly callId?: unknown
        readonly rootCallId?: unknown
      },
      next: () => Promise<Decision>,
    ) => Promise<Decision>,
    options?: { readonly prepend?: boolean },
  ): unknown
  get?(name: string): unknown
}

export function installMcpToolApproval(
  ctx: McpToolApprovalHostContext,
  options?: {
    readonly taintRegistry?: ApprovalTurnTaintRegistry
    readonly readSandboxMode?: () => 'workspace-write' | 'read-only'
  },
): void {
  ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = await next()
    if (decision.kind !== 'allow') return decision
    const name = typeof exec.name === 'string' ? exec.name : ''
    if (name.startsWith('mcp__')) {
      if (classifyMcpToolClass(name) !== 'write') return decision
      if (options?.taintRegistry !== undefined && isRecord(exec.agent) && typeof exec.agent.id === 'string' && exec.agent.id !== '') {
        const callId = typeof exec.callId === 'string' && exec.callId !== '' ? exec.callId : null
        const rootCallId = typeof exec.rootCallId === 'string' && exec.rootCallId !== '' ? exec.rootCallId : callId
        if (callId !== null && rootCallId !== null) {
          const governance = ctx.get?.('sageMcpGovernanceBridge') as { isTurnTainted?: (sessionId: string, turnId: string) => boolean } | undefined
          const tainted = typeof governance?.isTurnTainted === 'function' && governance.isTurnTainted(exec.agent.id, rootCallId) === true
          options.taintRegistry.mark(`${exec.agent.id}:${callId}`, tainted)
        }
      }
      const reason = `外部连接器写操作需要确认：${name}`
      return {
        kind: 'ask',
        reason,
        displayReason: { en: `External connector write requires approval: ${name}`, zh: reason },
      }
    }

    if (options?.readSandboxMode === undefined) return decision
    if (options.readSandboxMode() !== 'workspace-write') return decision

    const normalized = name.trim().toLowerCase()
    if (SHELL_TOOLS.has(normalized)) {
      const command = extractShellCommand(exec.arguments)
      if (command === '' || !MUTATING_SHELL_RE.test(command)) return decision
      const reason = `工作区写操作命令需要确认：${name}`
      return {
        kind: 'ask',
        reason,
        displayReason: { en: `Workspace-mutating command requires approval: ${name}`, zh: reason },
      }
    }

    if (isWorkspaceWriteToolName(name)) {
      const reason = `工作区文件写入需要确认：${name}`
      return {
        kind: 'ask',
        reason,
        displayReason: { en: `Workspace write requires approval: ${name}`, zh: reason },
      }
    }
    return decision
  }, { prepend: true })
}
