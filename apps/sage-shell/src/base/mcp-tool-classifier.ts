/**
 * Fail-closed classification of external MCP tools into approval risk classes:
 * - 'readonly': read/search/graph/health inspection tools
 * - 'feedback': lightweight quality/outcome telemetry feedback tools
 * - 'write': mutating tools AND any unknown/unrecognized tool names (fail-closed)
 */

export type McpToolClass = 'readonly' | 'feedback' | 'write'

const EXACT_READONLY_TOOLS = new Set([
  'kb_search',
  'kb_read',
  'kb_list',
  'kb_query',
  'kb_graph',
  'kb_audit',
  'kb_conflicts',
  'kb_stats',
  'kb_health',
  'kb_get_card',
  'kb_get_qa',
  'kb_graph_search',
  'kb_graph_neighbors',
  'kb_graph_path',
  'kb_graph_community',
  'ad_list',
  'ad_get',
  'ad_query',
  'ad_read',
  'ad_search',
  'ad_stats',
  'ad_report',
  'commerce_margin_calc',
  'commerce_freight_calc',
  'commerce_1688_sourcing_calc',
  'commerce_compliance_check',
  'gross_margin_breakeven_roas',
  'first_leg_dimensional_freight',
  'listing_compliance_threshold',
  'tiered_1688_procurement_quote',
  'companion_web_extract',
  'workspace_memory_read',
  'review_describe',
  'review_get_job',
  'review_get_image',
  'review_get_annotation',
  'review_health',
])

const EXACT_FEEDBACK_TOOLS = new Set([
  'kb_feedback',
])

const READONLY_PREFIX_RE = /^(?:get|read|list|search|query|fetch|stats|health|audit|conflicts|graph|(?:kb|ad)_(?:get|read|list|query|search|stats|report))(?:_|$)/u
const FEEDBACK_PREFIX_RE = /^(?:feedback|report_outcome)(?:_|$)/u
const WRITE_SEGMENT_TOKENS = new Set([
  'ingest',
  'propose',
  'write',
  'create',
  'update',
  'delete',
  'post',
  'put',
  'patch',
  'push',
  'merge',
  'send',
  'exec',
  'run',
  'apply',
  'remove',
  'drop',
  'set',
  'mutate',
  'save',
  'upload',
  'sync',
  'modify',
  'publish',
  'submit',
  'cancel',
])

function extractMcpActionName(toolName: string): string {
  const trimmed = toolName.trim().toLowerCase()
  if (!trimmed.startsWith('mcp__')) return trimmed
  const sepIndex = trimmed.indexOf('__', 5)
  if (sepIndex === -1) return ''
  return trimmed.slice(sepIndex + 2).trim()
}

function hasMutatingSegment(action: string): boolean {
  const parts = action.split(/[^a-z0-9]+/u).filter((part) => part.length > 0)
  return parts.some((part) => WRITE_SEGMENT_TOKENS.has(part))
}

export function classifyMcpToolClass(toolName: string): McpToolClass {
  const action = extractMcpActionName(toolName)
  if (action === '' || hasMutatingSegment(action)) {
    return 'write'
  }
  if (EXACT_READONLY_TOOLS.has(action) || READONLY_PREFIX_RE.test(action)) {
    return 'readonly'
  }
  if (EXACT_FEEDBACK_TOOLS.has(action) || FEEDBACK_PREFIX_RE.test(action)) {
    return 'feedback'
  }
  // Fail-closed: any unrecognized MCP tool is treated as write until explicitly allowlisted.
  return 'write'
}
