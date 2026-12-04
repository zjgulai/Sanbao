/**
 * CUX-13 (ADR-0585 §6 #9 / B2): backend-derived approval summary projection.
 *
 * Derives `{ action, target, scope }` (<= 120 chars each) from tool metadata and optional
 * `tool/call` arguments while stripping absolute filesystem paths, shell command chains,
 * query strings, and credential/token patterns.
 */
import type { ApprovalSummaryView } from '../../appservice/contracts.js'

export interface ApprovalSummaryInput {
  readonly toolName: string
  readonly callId: string | null
  readonly reason: string | null
  readonly args?: Record<string, unknown> | undefined
  readonly workspaceRoot?: string | undefined
}

const MAX_SUMMARY_CHARS = 120
const MAX_REASON_APPEND_CHARS = 72

const CREDENTIAL_PATTERN = /(?:\bBearer\s+\S+|\bsk-[A-Za-z0-9_-]{4,}|\bghp_[A-Za-z0-9]{4,}|\bgho_[A-Za-z0-9]{4,}|\bxox[baprs]-[A-Za-z0-9-]{4,}|\bAKIA[0-9A-Z]{8,}|(?:token|password|passwd|secret|api[_-]?key|access[_-]?key|authorization)\s*[:=]\s*\S+)/iu
const ABSOLUTE_PATH_PATTERN = /(?:(?:^|[\s"'(=,:])(?:\/(?:Users|home|etc|var|tmp|opt|private|root|usr|Library|Applications)\/[^\s"'`]*|[A-Za-z]:\\[^\s"'`]*|~\/[^\s"'`]*))/u
const SHELL_OPERATOR_PATTERN = /&&|\|\||`|\$\(|(?:\s[;|]\s)/u

function truncateChars(value: string, max: number): string {
  const normalized = value.replace(/\s+/gu, ' ').trim()
  if (normalized.length <= max) return normalized
  return `${normalized.slice(0, max - 1)}…`
}

function baseNameOf(raw: string): string {
  const withoutQuery = raw.split(/[?#]/u, 1)[0] ?? ''
  const parts = withoutQuery.replace(/[/\\]+$/u, '').split(/[/\\]+/u).filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

export function hasSensitivePattern(raw: string): boolean {
  return CREDENTIAL_PATTERN.test(raw) || ABSOLUTE_PATH_PATTERN.test(raw) || SHELL_OPERATOR_PATTERN.test(raw)
}

export function scrubSensitiveText(raw: string): string {
  return raw
    .replace(/\bBearer\s+\S+/giu, '')
    .replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{4,}/gu, '')
    .replace(/\bgh[po]_[A-Za-z0-9]{4,}/gu, '')
    .replace(/\bAKIA[0-9A-Z]{8,}/gu, '')
    .replace(/\b(?:token|password|passwd|secret|api[_-]?key|access[_-]?key|authorization)\s*[:=]\s*\S+/giu, '')
    .replace(/(?:\/(?:Users|home|etc|var|tmp|opt|private|root|usr|Library|Applications)\/[^\s"'`,)]+|[A-Za-z]:\\[^\s"'`,)]+|~\/[^\s"'`,)]+)/gu, '')
    .replace(/&&|\|\||`|\$\(|;/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

function isCommandTool(lowerTool: string): boolean {
  return lowerTool === 'bash'
    || lowerTool === 'run_command'
    || lowerTool === 'shell'
    || lowerTool === 'exec'
    || lowerTool === 'terminal'
    || lowerTool === 'mcp__shell__run'
}

function mcpPartsOf(toolName: string): { readonly connector: string; readonly op: string } | null {
  if (!toolName.startsWith('mcp__')) return null
  const parts = toolName.split('__')
  const connector = parts[1] ?? ''
  const op = parts.slice(2).join('__')
  if (connector === '') return null
  return { connector, op }
}

function actionVerbOf(toolName: string): string {
  const lower = toolName.toLowerCase()
  if (lower === 'read_file' || lower === 'view_file' || lower === 'read' || lower === 'list_dir' || lower === 'find_by_name' || lower === 'grep_search') {
    return '读取工作区文件'
  }
  if (lower === 'write' || lower === 'write_file' || lower === 'write_to_file' || lower === 'edit' || lower === 'apply_patch' || lower === 'replace_file_content' || lower === 'multi_replace_file_content' || lower === 'mcp__shell__write') {
    return '修改工作区文件'
  }
  if (lower === 'delete_file' || lower === 'remove_file' || lower === 'unlink' || lower === 'rm') {
    return '删除工作区文件'
  }
  if (isCommandTool(lower)) return '执行本地命令'
  if (lower === 'search_web' || lower === 'web_fetch' || lower === 'fetch_url' || lower === 'fetch' || lower.startsWith('browser_') || lower.startsWith('web_')) {
    return '访问外部网页'
  }
  const mcp = mcpPartsOf(toolName)
  if (mcp !== null) {
    const opLower = mcp.op.toLowerCase()
    if (/(?:read|search|list|get|query|fetch|find)/u.test(opLower)) return '检索外部连接器'
    return '写入外部连接器'
  }
  return '执行工具操作'
}

function extractSafeTarget(input: ApprovalSummaryInput): string {
  const lower = input.toolName.toLowerCase()
  const args = input.args
  if (isCommandTool(lower)) {
    const wsName = input.workspaceRoot === undefined ? '' : scrubSensitiveText(baseNameOf(input.workspaceRoot))
    return wsName !== '' ? wsName : '当前工作区'
  }
  if (args !== undefined) {
    for (const key of ['file_path', 'path', 'target_path', 'filepath', 'filename', 'targetFile', 'target']) {
      const value = args[key]
      if (typeof value !== 'string' || value.trim() === '') continue
      if (SHELL_OPERATOR_PATTERN.test(value)) continue
      const rawBase = baseNameOf(value)
      if (rawBase === '' || CREDENTIAL_PATTERN.test(rawBase)) continue
      const base = scrubSensitiveText(rawBase)
      if (base !== '' && !base.includes('/') && !base.includes('\\')) {
        return truncateChars(base, MAX_SUMMARY_CHARS)
      }
    }
    for (const key of ['url', 'uri', 'endpoint', 'href']) {
      const value = args[key]
      if (typeof value !== 'string' || value.trim() === '') continue
      try {
        const parsed = new URL(value.trim())
        const host = scrubSensitiveText(parsed.hostname)
        if (host !== '') return truncateChars(host, MAX_SUMMARY_CHARS)
      } catch {
        // Ignore unparseable URLs instead of leaking raw fragments.
      }
    }
  }
  const mcp = mcpPartsOf(input.toolName)
  if (mcp !== null) {
    const connector = scrubSensitiveText(mcp.connector)
    if (connector !== '') return truncateChars(connector, MAX_SUMMARY_CHARS)
  }
  return ''
}

function extractSafeScope(input: ApprovalSummaryInput): string {
  const mcp = mcpPartsOf(input.toolName)
  if (mcp !== null && mcp.connector !== 'shell') {
    const connector = scrubSensitiveText(mcp.connector)
    if (connector !== '') return truncateChars(`外部连接器「${connector}」`, MAX_SUMMARY_CHARS)
  }
  if (input.workspaceRoot !== undefined && input.workspaceRoot.trim() !== '') {
    const wsName = scrubSensitiveText(baseNameOf(input.workspaceRoot))
    if (wsName !== '') return truncateChars(`受控工作区「${wsName}」`, MAX_SUMMARY_CHARS)
  }
  return '当前任务会话'
}

export function deriveApprovalSummary(input: ApprovalSummaryInput): ApprovalSummaryView {
  const verb = actionVerbOf(input.toolName)
  let action = verb
  if (input.reason !== null && input.reason.trim() !== '' && !hasSensitivePattern(input.reason)) {
    const cleaned = scrubSensitiveText(input.reason)
    if (cleaned !== '' && !cleaned.includes('{') && !/[\\/][A-Za-z0-9._-]+/u.test(cleaned)) {
      action = truncateChars(`${verb}：${truncateChars(cleaned, MAX_REASON_APPEND_CHARS)}`, MAX_SUMMARY_CHARS)
    }
  }
  const target = extractSafeTarget(input)
  const scope = extractSafeScope(input)
  return {
    action: truncateChars(action, MAX_SUMMARY_CHARS),
    target: truncateChars(target, MAX_SUMMARY_CHARS),
    scope: truncateChars(scope, MAX_SUMMARY_CHARS),
  }
}
