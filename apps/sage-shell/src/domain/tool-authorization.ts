/**
 * T-W4-05 (WP11.7 / WP12 / A9): the six-dimension permission intersection and the C07 record.
 *
 * What changed:
 *   - Permission is no longer guessed from a tool name or an expert title. A tool carries an
 *     explicit effect annotation (`readOnlyHint` / `destructiveHint`) or one shipped table row.
 *     An unannotated tool is `unknown` and therefore asks, never silently allowed.
 *   - The six dimensions are a closed set. A missing dimension is `unknown`, not "granted".
 *   - `read_only` is the one default-allow effect (the ticket's E13 stance); a destructive or
 *     unknown effect always asks; any explicitly denied dimension denies the whole intersection.
 *
 * Pure module: no node/electron/react imports. The atomic ledger writer lives in
 * `main/security/c07-ledger.ts`; this module only decides and names the record.
 */

export type ToolEffect = 'read_only' | 'destructive' | 'unknown'

export interface ToolEffectAnnotations {
  readonly readOnlyHint?: boolean
  readonly destructiveHint?: boolean
}

/** The shipped annotation table. A row is a declaration, not a name heuristic. */
export const BUILTIN_TOOL_EFFECTS: Readonly<Record<string, ToolEffect>> = Object.freeze({
  read_file: 'read_only',
  view_file: 'read_only',
  list_dir: 'read_only',
  find_by_name: 'read_only',
  grep_search: 'read_only',
  read: 'read_only',
  search_web: 'read_only',
  web_fetch: 'read_only',
  fetch_url: 'read_only',
  fetch: 'read_only',
  write: 'destructive',
  write_file: 'destructive',
  write_to_file: 'destructive',
  edit: 'destructive',
  apply_patch: 'destructive',
  replace_file_content: 'destructive',
  multi_replace_file_content: 'destructive',
  delete_file: 'destructive',
  remove_file: 'destructive',
  bash: 'destructive',
  run_command: 'destructive',
  shell: 'destructive',
  exec: 'destructive',
  terminal: 'destructive',
})

/**
 * Explicit annotations win. Without them only the shipped table answers; everything else is
 * `unknown` so the caller asks. A contradictory pair (`readOnlyHint: true` + `destructiveHint:
 * true`) is destructive: the stricter hint wins.
 */
export function toolEffect(toolName: string, annotations?: ToolEffectAnnotations | null): ToolEffect {
  if (annotations?.destructiveHint === true) return 'destructive'
  if (annotations?.readOnlyHint === true) return 'read_only'
  if (annotations !== undefined && annotations !== null) return 'unknown'
  return BUILTIN_TOOL_EFFECTS[toolName.trim()] ?? 'unknown'
}

export const PERMISSION_DIMENSIONS = Object.freeze([
  'company_open',
  'org_domain_scenario_grant',
  'expert_workflow_declaration',
  'initiator_access',
  'connector_account_tier',
  'task_frozen_knowledge_selection',
] as const)

export type PermissionDimension = (typeof PERMISSION_DIMENSIONS)[number]
export type DimensionState = 'granted' | 'denied' | 'unknown'

export interface PermissionDimensionFact {
  readonly dimension: PermissionDimension
  readonly state: DimensionState
}

export type ToolDecision = 'allow' | 'ask' | 'deny'

export interface ToolPermissionDecision {
  readonly decision: ToolDecision
  readonly reason: string
  /** Always all six dimensions in the fixed order. */
  readonly dimensions: readonly PermissionDimensionFact[]
}

export interface ToolPermissionInput {
  readonly effect: ToolEffect
  readonly dimensions?: Partial<Readonly<Record<PermissionDimension, DimensionState>>>
}

export function decideToolPermission(input: ToolPermissionInput): ToolPermissionDecision {
  const dimensions = PERMISSION_DIMENSIONS.map((dimension) => ({
    dimension,
    state: input.dimensions?.[dimension] ?? 'unknown',
  }))
  const denied = dimensions.find((item) => item.state === 'denied')
  if (denied !== undefined) {
    return { decision: 'deny', reason: `denied:${denied.dimension}`, dimensions }
  }
  if (input.effect === 'destructive') return { decision: 'ask', reason: 'destructive-effect', dimensions }
  if (input.effect === 'unknown') return { decision: 'ask', reason: 'unannotated-effect', dimensions }
  return { decision: 'allow', reason: 'read-only-effect', dimensions }
}

/** The one C07 row. `at` is an ISO instant supplied by the caller; no clock is read here. */
export interface C07AuthorizationRecord {
  readonly at: string
  readonly toolName: string
  readonly matterRef: string | null
  readonly effect: ToolEffect
  readonly decision: ToolDecision
  readonly reason: string
  readonly dimensions: readonly PermissionDimensionFact[]
}

export function buildC07Record(input: {
  readonly at: string
  readonly toolName: string
  readonly matterRef: string | null
  readonly effect: ToolEffect
  readonly decision: ToolPermissionDecision
}): C07AuthorizationRecord {
  return {
    at: input.at,
    toolName: input.toolName,
    matterRef: input.matterRef,
    effect: input.effect,
    decision: input.decision.decision,
    reason: input.decision.reason,
    dimensions: input.decision.dimensions,
  }
}
