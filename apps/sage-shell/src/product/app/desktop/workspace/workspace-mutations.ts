import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { WorkspaceMeta, WorkspaceMutationRequest } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/**
 * Ticket 012 (write half): the desktop client for `POST /.sage/workspace/mutate` — rename,
 * delete-registration and reorder over one route.
 *
 * Route: `route-skeleton.ts:35` (path), `:297-308` (dispatch) and `:1600-1622`
 * (`parseWorkspaceMutation`, whose exact-member grammar this file mirrors locally). The answer
 * is `WorkspaceMutationOutcome` (`contracts.ts:143-158`), produced by the provider in
 * `main/workspace/workspace-mutations.ts` and folded by `composition.ts:759-772`.
 *
 * Three honest ends, and only `settled` may change a row:
 *
 *   - `settled` — the service named the mutation back. Rename and delete must name the same
 *     workspace that was asked for; a reorder must return a complete, usable order. Anything
 *     else is `unknown`, because a row change that cannot be verified must not be drawn.
 *   - `refused(code)` — a determinate refusal, with the service's own code kept. Sources: the
 *     identity gate's `{code, stage:'identity', retryable, correlation}` (no `state`; the handler
 *     provably did not run), the route's `{state:'refused', kind, code}`, the request-grammar
 *     400, and the pre-dispatch transport verdicts (400/403/405/413/415).
 *   - `unknown` — a transport failure or timeout, a non-2xx that is not a pre-dispatch verdict,
 *     or a 200 body whose shape is not recognised. Main may already have executed the write, so
 *     this never becomes `refused`. Keep the list as it is, re-read `/.sage/state`, and only
 *     then judge.
 *
 * Delete removes the registration only. The base's own `delete` is documented as "Delete one
 * Workspace registration without deleting its directory or Sessions"
 * (`vendor/dsh-desktop/deepseek-harness/packages/api/workspace-controller/src/commands.ts:94-104`),
 * and this bridge has no filesystem reach at all. No result from this file may be worded as
 * "the directory was deleted" or "the files were removed"; a settled delete says the registration
 * is gone and the directory content was never touched.
 *
 * One service code is deliberately not taken at face value. `workspace-mutation-failed` is
 * emitted by `composition.ts:767` from *any* throw of the provider, and the provider's bridge can
 * throw `bridge-result-unknown` after the write frame already left Electron
 * (`main/runtime/host-process.ts:605-614`): it sends the frame, then rejects when no answer arrives in
 * 10 s. The response cannot distinguish that timeout from a pre-dispatch failure, so the code is
 * folded to `unknown` — with the code kept for diagnostics — instead of being shown as "nothing
 * happened". `WorkspaceMutationOutcome` itself has no unknown state (`contracts.ts:154-158`), so
 * this client is the only place that can keep the distinction honest.
 *
 * The client's deadline (`SAGE_REQUEST_TIMEOUT_MS`, 5 s) is shorter than main's bridge deadline
 * (10 s), so an aborted request is genuinely indeterminate: main may still settle it afterwards.
 */

const PATHS = {
  mutate: '/.sage/workspace/mutate',
} as const

/** The route's own 400 code (`route-skeleton.ts:305`), reused for a locally rejected request. */
const INVALID = 'invalid-workspace-mutation'
/** Only used when a `{state:'refused'}` body carries no code; the service's own code always wins. */
const REFUSED_WITHOUT_CODE = 'request-refused'
/** The one refusal code that is not determinate for a write; see the module comment. */
const AMBIGUOUS_FAILURE = 'workspace-mutation-failed'

/** Mirrors `parseWorkspaceMutation` bounds (`route-skeleton.ts:1605,1612`). */
export const WORKSPACE_REF_MAX_LENGTH = 256
export const WORKSPACE_TITLE_MAX_LENGTH = 200

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: INVALID,
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

/** A settled mutation, and exactly what each variant proves:
 *  - rename: the display title changed; the directory path did not.
 *  - delete: the registration is gone; the directory and its files were not touched.
 *  - reorder: the complete new registration order. */
export type DesktopWorkspaceMutationSettled =
  | { readonly kind: 'rename'; readonly workspaceId: string; readonly title: string }
  | { readonly kind: 'delete'; readonly workspaceId: string }
  | { readonly kind: 'reorder'; readonly order: readonly string[] }
  /** R3: the saved display metadata for this workspace. The title is not a member — it rides
   *  `rename`, so the registry keeps the only copy. */
  | { readonly kind: 'meta'; readonly workspaceId: string; readonly meta: WorkspaceMeta }

/**
 * `code` on `unknown` is the service code that could not be trusted as a determinate refusal
 * (`workspace-mutation-failed`), or null when no readable answer arrived. It is diagnostics,
 * never a claim that the write did not run.
 */
export type DesktopWorkspaceMutationOutcome =
  | { readonly state: 'settled'; readonly mutation: DesktopWorkspaceMutationSettled }
  | { readonly state: 'refused'; readonly code: string }
  | { readonly state: 'unknown'; readonly code: string | null }

function isWorkspaceRef(value: unknown): value is string {
  return nonEmpty(value) && value.length <= WORKSPACE_REF_MAX_LENGTH
}

/** Mirror `parseWorkspaceMutation` exactly: known kind, exact member count, bounded literals.
 *  A malformed request is refused locally and never leaves the process. */
function isValidRequest(request: WorkspaceMutationRequest): boolean {
  if (!isRecord(request)) return false
  const keys = Object.keys(request)
  if (request.kind === 'delete') {
    return keys.length === 2 && isWorkspaceRef(request.workspaceId)
  }
  if (request.kind === 'rename') {
    const title = request.title
    return keys.length === 3
      && isWorkspaceRef(request.workspaceId)
      && typeof title === 'string'
      && title.trim() !== ''
      && title === title.trim()
      && title.length <= WORKSPACE_TITLE_MAX_LENGTH
  }
  if (request.kind === 'reorder') {
    return keys.length === 3
      && isWorkspaceRef(request.workspaceId)
      && (request.beforeWorkspaceId === null || isWorkspaceRef(request.beforeWorkspaceId))
      && request.beforeWorkspaceId !== request.workspaceId
  }
  if (request.kind === 'meta') {
    if (keys.length !== 3 || !isWorkspaceRef(request.workspaceId)) return false
    const meta = request.meta
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) return false
    const fields = Object.keys(meta)
    if (fields.length === 0) return false
    if (fields.some((key) => key !== 'icon' && key !== 'color' && key !== 'description')) return false
    return fields.every((key) => {
      const value = (meta as Record<string, unknown>)[key]
      return typeof value === 'string' && value !== '' && value.trim() === value && value.length <= (key === 'description' ? 500 : 40)
    })
  }
  return false
}

/** Send exactly the members the route's parser admits — never a caller's extra fields. */
function canonicalBody(request: WorkspaceMutationRequest): Record<string, unknown> {
  if (request.kind === 'rename') {
    return { kind: 'rename', workspaceId: request.workspaceId, title: request.title }
  }
  if (request.kind === 'delete') return { kind: 'delete', workspaceId: request.workspaceId }
  if (request.kind === 'meta') return { kind: 'meta', workspaceId: request.workspaceId, meta: request.meta }
  return { kind: 'reorder', workspaceId: request.workspaceId, beforeWorkspaceId: request.beforeWorkspaceId }
}

/**
 * Validate a `settled` body against the request that produced it. A settled answer about a
 * different workspace (or another verb) is not evidence for this call's row change, so it is
 * rejected rather than applied. A reorder must contain the moved workspace exactly once.
 */
function parseSettled(
  value: Record<string, unknown>,
  request: WorkspaceMutationRequest,
): DesktopWorkspaceMutationSettled | null {
  if (value.kind === 'rename') {
    if (request.kind !== 'rename' || value.workspaceId !== request.workspaceId || !nonEmpty(value.title)) return null
    return { kind: 'rename', workspaceId: request.workspaceId, title: value.title }
  }
  if (value.kind === 'delete') {
    if (request.kind !== 'delete' || value.workspaceId !== request.workspaceId) return null
    return { kind: 'delete', workspaceId: request.workspaceId }
  }
  if (value.kind === 'meta') {
    if (request.kind !== 'meta' || value.workspaceId !== request.workspaceId) return null
    if (value.meta === null || typeof value.meta !== 'object' || Array.isArray(value.meta)) return null
    const fields = value.meta as Record<string, unknown>
    const meta: Record<string, string> = {}
    for (const key of ['icon', 'color', 'description'] as const) {
      const field = fields[key]
      if (field === undefined) continue
      if (typeof field !== 'string' || field === '') return null
      meta[key] = field
    }
    return { kind: 'meta', workspaceId: request.workspaceId, meta: meta as WorkspaceMeta }
  }
  if (value.kind !== 'reorder' || request.kind !== 'reorder' || !Array.isArray(value.order)) return null
  const order: string[] = []
  for (const candidate of value.order) {
    if (!nonEmpty(candidate)) return null
    order.push(candidate)
  }
  // A partial order, or one that lost the moved row, cannot be applied faithfully.
  if (!order.includes(request.workspaceId)) return null
  if (new Set(order).size !== order.length) return null
  return { kind: 'reorder', order }
}

/**
 * Fold one answer into the three honest ends.
 *
 * The identity gate answers before the handler runs and carries no `state`
 * (`main/index.ts:1616-1626`); mapping it to `unknown` would imply the write may have happened.
 * The projection-read denial shape (`{state:'unavailable'|'denied'|'stale', code:'projection-read-*',
 * stage, retryable, correlation}`) is recognised too: if admission ever fronts this route, the
 * denial is likewise determinate. Today the route does not ride `runProjectionRead`.
 */
export function classifyDesktopWorkspaceMutation(
  input: unknown,
  request: WorkspaceMutationRequest,
): DesktopWorkspaceMutationOutcome {
  if (!isRecord(input)) return { state: 'unknown', code: null }
  if (input.stage === 'identity') {
    return { state: 'refused', code: nonEmpty(input.code) ? input.code : 'identity-refresh-unavailable' }
  }
  if (nonEmpty(input.stage)
    && (input.state === 'unavailable' || input.state === 'denied' || input.state === 'stale')
    && nonEmpty(input.code)) {
    return { state: 'refused', code: input.code }
  }
  if (input.state === 'refused') {
    if (!nonEmpty(input.code)) return { state: 'refused', code: REFUSED_WITHOUT_CODE }
    if (input.code === AMBIGUOUS_FAILURE) return { state: 'unknown', code: input.code }
    // A refusal about another verb is not an answer about this request.
    if (input.kind !== request.kind) return { state: 'unknown', code: null }
    return { state: 'refused', code: input.code }
  }
  if (input.state !== 'settled') return { state: 'unknown', code: null }
  const mutation = parseSettled(input, request)
  return mutation === null ? { state: 'unknown', code: null } : { state: 'settled', mutation }
}

/**
 * Run one rename / delete-registration / reorder.
 *
 * Only `settled` may update the list. On `refused` and `unknown` the list stays as it is; on
 * `unknown`, re-read `/.sage/state` first — its `workspaceMutation` and `workspaces` slots
 * (`contracts.ts:2020-2021`, `composition.ts:684`) carry the evidence of what main actually ran.
 * The state slot always holds the most recent mutation, not a receipt for this call, so it only
 * reconciles this request when its kind and workspace id match.
 */
export async function mutateDesktopWorkspace(
  request: WorkspaceMutationRequest,
): Promise<DesktopWorkspaceMutationOutcome> {
  if (!isValidRequest(request)) return { state: 'refused', code: INVALID }
  try {
    const response = await fetch(PATHS.mutate, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(canonicalBody(request)),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
    // A write route: every other non-2xx may follow a dispatch, so it is never a refusal.
    if (!response.ok) return { state: 'unknown', code: null }
    return classifyDesktopWorkspaceMutation(await response.json(), request)
  } catch {
    return { state: 'unknown', code: null }
  }
}
