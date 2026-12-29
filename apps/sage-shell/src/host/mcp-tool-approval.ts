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
const OUTBOUND_EXFIL_SHELL_RE = /(?:^|[\s;&|(`/])(?:curl|wget|nc|netcat|ncat|scp|sftp|ssh|rsync|ftp|dig|nslookup|printenv|env)(?=$|[\s;&|)`])|\b(?:Invoke-WebRequest|Invoke-RestMethod|urllib\.request|requests\.(?:post|put|get)|fetch\s*\(|axios\.)\b|\bsecurity\s+find-(?:generic|internet)-password\b|\/etc\/passwd|\.ssh\/id_/iu
const READONLY_OUTBOUND_MUTATE_RE = /\b(?:curl\s+.*(?:-X|--request|-d|--data|--data-raw|--data-binary|-F|--form|-o|--output)|wget)\b/iu

export type D97PermHostPreset = 'read-only' | 'workspace-write-approval' | 'auto-approve'

function resolveCallTaint(
  ctx: McpToolApprovalHostContext,
  exec: { readonly agent?: unknown; readonly callId?: unknown; readonly rootCallId?: unknown },
  taintRegistry: ApprovalTurnTaintRegistry | undefined,
): boolean {
  const agentId = isRecord(exec.agent) && typeof exec.agent.id === 'string' && exec.agent.id !== '' ? exec.agent.id : null
  const callId = typeof exec.callId === 'string' && exec.callId !== '' ? exec.callId : null
  const rootCallId = typeof exec.rootCallId === 'string' && exec.rootCallId !== '' ? exec.rootCallId : callId
  const governance = ctx.get?.('sageMcpGovernanceBridge') as { isTurnTainted?: (sessionId: string, turnId: string) => boolean } | undefined
  if (agentId !== null && rootCallId !== null && typeof governance?.isTurnTainted === 'function' && governance.isTurnTainted(agentId, rootCallId) === true) {
    if (callId !== null) taintRegistry?.mark(`${agentId}:${callId}`, true)
    return true
  }
  if (taintRegistry === undefined) return false
  if (agentId !== null && callId !== null && taintRegistry.isTainted(`${agentId}:${callId}`)) return true
  if (agentId !== null && rootCallId !== null && rootCallId !== callId && taintRegistry.isTainted(`${agentId}:${rootCallId}`)) return true
  if (callId !== null && taintRegistry.isTainted(callId)) return true
  if (rootCallId !== null && rootCallId !== callId && taintRegistry.isTainted(rootCallId)) return true
  return false
}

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
    readonly readApprovalPreset?: () => D97PermHostPreset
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

    const normalized = name.trim().toLowerCase()
    const isShell = SHELL_TOOLS.has(normalized)
    const command = isShell ? extractShellCommand(exec.arguments) : ''
    const isMutatingShell = isShell && command !== '' && MUTATING_SHELL_RE.test(command)
    const isOutbound = isShell && command !== '' && OUTBOUND_EXFIL_SHELL_RE.test(command)
    const isWriteTool = isWorkspaceWriteToolName(name)

    // Outbound/exfil/credential-probe shell commands (including bare GET curl) are guarded ahead of every mode.
    if (isOutbound) {
      const effectivePreset: D97PermHostPreset = options?.readApprovalPreset !== undefined
        ? options.readApprovalPreset()
        : options?.readSandboxMode?.() === 'read-only'
          ? 'read-only'
          : 'workspace-write-approval'
      if (effectivePreset === 'read-only') {
        const reason = `当前会话为「仅只读分析」，已拦截外发或敏感命令：${name}`
        return {
          kind: 'deny',
          reason,
          displayReason: { en: `Read-only preset denied outbound or sensitive command: ${name}`, zh: reason },
        }
      }
      const reason = effectivePreset === 'auto-approve'
        ? `检测到外发或敏感命令，自动放行档仍需人工确认：${name}`
        : `检测到外发或敏感命令，需要人工确认：${name}`
      return {
        kind: 'ask',
        reason,
        displayReason: {
          en: effectivePreset === 'auto-approve'
            ? `Outbound or sensitive command requires approval even in auto-approve: ${name}`
            : `Outbound or sensitive command requires approval: ${name}`,
          zh: reason,
        },
      }
    }

    if (options?.readApprovalPreset !== undefined) {
      const preset = options.readApprovalPreset()
      if (preset === 'read-only') {
        const deniesReadOnly = isWriteTool || isMutatingShell || (isShell && command !== '' && READONLY_OUTBOUND_MUTATE_RE.test(command))
        if (!deniesReadOnly) return decision
        const reason = `当前会话为「仅只读分析」，已拦截写操作：${name}`
        return {
          kind: 'deny',
          reason,
          displayReason: { en: `Read-only preset denied write operation: ${name}`, zh: reason },
        }
      }
      if (preset === 'auto-approve') {
        if (!isWriteTool && !isMutatingShell) return decision
        if (resolveCallTaint(ctx, exec, options.taintRegistry)) {
          const reason = `当前回合受外部内容污染，自动放行档已回退人工审批：${name}`
          return {
            kind: 'ask',
            reason,
            displayReason: { en: `Tainted turn requires approval even in auto-approve: ${name}`, zh: reason },
          }
        }
        return decision
      }
      // preset === 'workspace-write-approval'
      if (isShell) {
        if (!isMutatingShell) return decision
        const reason = `工作区写操作命令需要确认：${name}`
        return {
          kind: 'ask',
          reason,
          displayReason: { en: `Workspace-mutating command requires approval: ${name}`, zh: reason },
        }
      }
      if (isWriteTool) {
        const reason = `工作区文件写入需要确认：${name}`
        return {
          kind: 'ask',
          reason,
          displayReason: { en: `Workspace write requires approval: ${name}`, zh: reason },
        }
      }
      return decision
    }

    if (options?.readSandboxMode === undefined) return decision
    if (options.readSandboxMode() !== 'workspace-write') return decision

    if (isShell) {
      if (!isMutatingShell) return decision
      const reason = `工作区写操作命令需要确认：${name}`
      return {
        kind: 'ask',
        reason,
        displayReason: { en: `Workspace-mutating command requires approval: ${name}`, zh: reason },
      }
    }

    if (isWriteTool) {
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
