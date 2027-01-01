import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isNonEmptyString, isRecord, isSafeCount, parseArrayStrict } from '../../../../base/record.js'
import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'

/** Ticket 038: one mounted skill as the desktop renders it — display facts only; selection is a
 *  per-request reference, never an enablement write. */
export interface DesktopInputSkill {
  readonly name: string
  readonly displayName?: string | null
  readonly description: string | null
  readonly source: string | null
  readonly provider: string | null
  readonly userInvocable: boolean
  readonly modelInvocable: boolean
}

/** Ticket 038: one mounted plugin row (identity + optional version/digest). */
export interface DesktopInputPlugin {
  readonly identity: string
  readonly version: string | null
  readonly digestShort: string | null
}

export interface DesktopInputSelected {
  readonly kind: 'skill' | 'plugin'
  readonly ref: string
}

/** Ticket 038 / MKB-08: the read-only skill/plugin/knowledge projection. `unavailable` keeps
 *  the named code — an absent provider is never shown as an empty catalog. */
export interface DesktopInputSelections {
  readonly state: 'read' | 'unavailable'
  readonly skills: readonly DesktopInputSkill[]
  readonly skillsNote: string | null
  readonly plugins: readonly DesktopInputPlugin[]
  readonly pluginsNote: string | null
  readonly selected: readonly DesktopInputSelected[]
  readonly selectedKnowledgeBaseIds?: readonly string[]
  readonly excludedKnowledgeBaseIds?: readonly string[]
  readonly activePresetId?: string | null
  readonly code: string | null
  readonly at: string | null
}

/** Ticket 039: the plan/goal mode as the service projects it. `active === null` when not read —
 *  never a manufactured default. */
export type DesktopSessionPlanMode =
  | { readonly state: 'read'; readonly reason: null; readonly active: boolean; readonly pending: boolean }
  | { readonly state: 'no-session'; readonly reason: null; readonly active: null; readonly pending: false }
  | { readonly state: 'unavailable'; readonly reason: string; readonly active: null; readonly pending: false }

/** T03: one workspace row as folded from the base's `workspace/follow` stream. */
export interface DesktopWorkspaceEntry {
  readonly workspaceId: string
  readonly path: string
  readonly title: string
  readonly sessionCount: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly icon?: string
  readonly color?: string
  readonly description?: string
  readonly pathVerification?: 'verified' | 'missing'
}

export interface DesktopWorkspaceList {
  readonly state: 'read' | 'unavailable'
  readonly reason: string | null
  readonly entries: readonly DesktopWorkspaceEntry[]
  readonly order: readonly string[]
  readonly archivedSessions: number
  readonly frames: number
  readonly unapplied: number
}

/** T03: one matter ↔ workspace association (controlled view; no root, no absolute machine path). */
export interface DesktopMatterLink {
  readonly matterRef: string
  readonly workspaceRef: string
  readonly workspacePath: string
  readonly linkedAt: string
  readonly isDefault: boolean
}

export interface DesktopMatterLinks {
  readonly state: 'read' | 'unavailable'
  readonly code?: string | null
  readonly links: readonly DesktopMatterLink[]
}

/** T03: the active-context facts; reading them never activates or replaces a context. */
export type DesktopActiveContext =
  | { readonly state: 'unavailable'; readonly contextGeneration: null }
  | { readonly state: 'inactive'; readonly contextGeneration: number }
  | {
      readonly state: 'active'
      readonly contextGeneration: number
      readonly matterId: string
      readonly revisionId: string
      readonly workspaceRef: string
      readonly frameGeneration: number
    }

const WORKSPACE_REASONS = new Set([
  'not-read', 'bridge-host-not-ready', 'bridge-provider-unavailable', 'bridge-provider-failed',
  'bridge-result-not-plain-data', 'bridge-stream-overflow', 'bridge-stream-closed', 'bridge-answer-unrecognised',
])

function parseWorkspaceEntry(value: unknown): DesktopWorkspaceEntry | null {
  if (!isRecord(value)) return null
  const { workspaceId, path, title, sessionCount, createdAt, updatedAt } = value
  const optional = (candidate: unknown): string | undefined =>
    typeof candidate === 'string' && candidate !== '' ? candidate : undefined
  const icon = optional(value.icon)
  const color = optional(value.color)
  const description = optional(value.description)
  const verification = value.pathVerification === 'verified' || value.pathVerification === 'missing'
    ? value.pathVerification
    : undefined
  return isNonEmptyString(workspaceId) && typeof path === 'string'
    && typeof title === 'string' && typeof createdAt === 'string' && typeof updatedAt === 'string'
    && isSafeCount(sessionCount)
    ? {
      workspaceId, path, title, sessionCount, createdAt, updatedAt,
      ...(icon === undefined ? {} : { icon }),
      ...(color === undefined ? {} : { color }),
      ...(description === undefined ? {} : { description }),
      ...(verification === undefined ? {} : { pathVerification: verification }),
    }
    : null
}

export function parseWorkspaces(value: unknown): DesktopWorkspaceList | null {
  if (!isRecord(value) || value.source !== 'workspace-follow') return null
  const { state, reason, entries, order, archivedSessions, frames, unapplied } = value
  if (state !== 'read' && state !== 'unavailable') return null
  if (reason !== null && (typeof reason !== 'string' || !WORKSPACE_REASONS.has(reason))) return null
  if (!Array.isArray(order) || !order.every(id => typeof id === 'string')) return null
  if (!isSafeCount(archivedSessions) || !isSafeCount(frames) || !isSafeCount(unapplied)) return null
  const parsed = parseArrayStrict(entries, parseWorkspaceEntry)
  return parsed === null ? null : { state, reason, entries: parsed, order: order as readonly string[], archivedSessions, frames, unapplied }
}

const LINK_ACTIONS = new Set(['linked', 'unlinked', 'default-set', 'default-cleared'])

function parseMatterLink(value: unknown): DesktopMatterLink | null {
  if (!isRecord(value)) return null
  const { matterRef, workspaceRef, workspacePath, linkedAt, isDefault } = value
  return typeof matterRef === 'string' && typeof workspaceRef === 'string' && typeof workspacePath === 'string'
    && typeof linkedAt === 'string' && typeof isDefault === 'boolean'
    ? { matterRef, workspaceRef, workspacePath, linkedAt, isDefault }
    : null
}

function isTrailRecord(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { linkId, at, action, matterRef, actorRef, workspaceRef } = value
  if (typeof linkId !== 'string' || typeof at !== 'string' || typeof matterRef !== 'string'
    || typeof actorRef !== 'string' || typeof action !== 'string' || !LINK_ACTIONS.has(action)) return false
  return workspaceRef === undefined || typeof workspaceRef === 'string'
}

export function parseMatterLinks(value: unknown): DesktopMatterLinks | null {
  if (!isRecord(value)) return null
  const { state, links, trail } = value
  if ((state !== 'read' && state !== 'unavailable') || !Array.isArray(trail) || !trail.every(isTrailRecord)) return null
  const parsed = parseArrayStrict(links, parseMatterLink)
  if (parsed === null) return null
  const code = isNonEmptyString(value.code) ? value.code : null
  return { state, ...(code === null ? {} : { code }), links: parsed }
}

export async function createDesktopKnowledgeBase(
  request: import('../../../../appservice/contracts.js').KnowledgeBaseCreateRequest,
): Promise<{
  readonly ok: boolean
  readonly baseId: string | null
  readonly code: string | null
  readonly pairing?: { readonly url: string | null; readonly expiresAt: string | null; readonly lanEnabled: boolean }
  readonly operationSteps?: readonly OperationStepReceipt[]
}> {
  try {
    const response = await fetch('/.sage/knowledge/bases', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (response.ok && isRecord(result) && result.state === 'saved' && typeof result.baseId === 'string') {
      const pairing = isRecord(result.pairing)
        && (result.pairing.url === null || typeof result.pairing.url === 'string')
        && (result.pairing.expiresAt === null || typeof result.pairing.expiresAt === 'string')
        && typeof result.pairing.lanEnabled === 'boolean'
        ? { url: result.pairing.url, expiresAt: result.pairing.expiresAt, lanEnabled: result.pairing.lanEnabled }
        : undefined
      const operationSteps = result.operationSteps === undefined ? undefined : parseOperationStepReceipts(result.operationSteps)
      if (result.operationSteps !== undefined && operationSteps === null) {
        return { ok: false, baseId: null, code: 'knowledge-receipt-malformed' }
      }
      return {
        ok: true,
        baseId: result.baseId === 'ext-declaration' ? null : result.baseId,
        code: null,
        ...(pairing === undefined ? {} : { pairing }),
        ...(operationSteps === undefined || operationSteps === null ? {} : { operationSteps }),
      }
    }
    return {
      ok: false,
      baseId: null,
      code: isRecord(result) && typeof result.code === 'string' && result.code !== ''
        ? result.code : 'knowledge-store-unavailable',
    }
  } catch {
    return { ok: false, baseId: null, code: 'knowledge-store-unavailable' }
  }
}

export async function postDesktopMatterLink(action: 'link' | 'unlink' | 'set-default', matterRef: string, workspaceRef: string | null): Promise<{ readonly ok: boolean; readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/matter/link', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(workspaceRef === null ? { action, matterRef } : { action, matterRef, workspaceRef }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    const links = parseMatterLinks(result)
    const linked = workspaceRef !== null && links?.links.some((entry) => entry.matterRef === matterRef && entry.workspaceRef === workspaceRef)
    const defaults = links?.links.filter((entry) => entry.matterRef === matterRef && entry.isDefault)
    if (response.ok && links?.state === 'read' && (
      (action === 'link' && linked)
      || (action === 'unlink' && !linked)
      || (action === 'set-default' && (workspaceRef === null ? (defaults?.length ?? 0) === 0 : (defaults?.length === 1 && defaults[0]?.workspaceRef === workspaceRef)))
    )) {
      return { ok: true, code: null }
    }
    return { ok: false, code: isRecord(result) && typeof result.code === 'string' && result.code !== ''
      ? result.code : 'matter-link-unavailable' }
  } catch {
    return { ok: false, code: 'matter-link-unavailable' }
  }
}

export function parseActiveContext(value: unknown): DesktopActiveContext | null {
  if (!isRecord(value)) return null
  const { state, contextGeneration, matterId, revisionId, workspaceRef, frameGeneration } = value
  if (state === 'unavailable') return contextGeneration === null ? { state, contextGeneration: null } : null
  if (!isSafeCount(contextGeneration)) return null
  if (state === 'inactive') return { state, contextGeneration }
  if (state !== 'active' || !isNonEmptyString(matterId) || !isNonEmptyString(revisionId)
    || !isNonEmptyString(workspaceRef) || !isSafeCount(frameGeneration)) return null
  return { state, contextGeneration, matterId, revisionId, workspaceRef, frameGeneration }
}

function parseInputSkill(value: unknown): DesktopInputSkill | null {
  if (!isRecord(value)) return null
  const { name, displayName, description, source, provider, userInvocable, modelInvocable } = value
  if (displayName !== undefined && displayName !== null && typeof displayName !== 'string') return null
  return typeof name === 'string' && name !== ''
    && (description === null || typeof description === 'string')
    && (source === null || typeof source === 'string')
    && (provider === null || typeof provider === 'string')
    && typeof userInvocable === 'boolean' && typeof modelInvocable === 'boolean'
    ? {
      name,
      ...(displayName === undefined ? {} : { displayName }),
      description, source, provider, userInvocable, modelInvocable,
    }
    : null
}

function parseInputPlugin(value: unknown): DesktopInputPlugin | null {
  if (!isRecord(value)) return null
  const { identity, version, digestShort } = value
  return typeof identity === 'string' && identity !== ''
    && (version === null || typeof version === 'string')
    && (digestShort === null || typeof digestShort === 'string')
    ? { identity, version, digestShort }
    : null
}

export function parseInputSelections(value: unknown): DesktopInputSelections | null {
  if (!isRecord(value) || (value.state !== 'read' && value.state !== 'unavailable')) return null
  if ((value.skillsNote !== null && typeof value.skillsNote !== 'string')
    || (value.pluginsNote !== null && typeof value.pluginsNote !== 'string')
    || (value.code !== null && typeof value.code !== 'string')
    || (value.at !== null && typeof value.at !== 'string')) return null
  const skills = parseArrayStrict(value.skills, parseInputSkill)
  const plugins = skills === null ? null : parseArrayStrict(value.plugins, parseInputPlugin)
  const selected = plugins === null ? null : parseArrayStrict<DesktopInputSelected>(value.selected, (c) =>
    isRecord(c) && (c.kind === 'skill' || c.kind === 'plugin') && isNonEmptyString(c.ref) ? { kind: c.kind, ref: c.ref } : null)
  if (skills === null || plugins === null || selected === null) return null
  const strList = (raw: unknown): readonly string[] | undefined => Array.isArray(raw) ? raw.filter((id): id is string => isNonEmptyString(id)) : undefined
  const selectedKb = strList(value.selectedKnowledgeBaseIds), excludedKb = strList(value.excludedKnowledgeBaseIds)
  const activePresetId = value.activePresetId === null || typeof value.activePresetId === 'string' ? value.activePresetId : undefined
  return {
    state: value.state, skills, skillsNote: value.skillsNote, plugins, pluginsNote: value.pluginsNote, selected,
    ...(selectedKb !== undefined && selectedKb.length > 0 ? { selectedKnowledgeBaseIds: selectedKb } : {}),
    ...(excludedKb !== undefined && excludedKb.length > 0 ? { excludedKnowledgeBaseIds: excludedKb } : {}),
    ...(activePresetId !== undefined ? { activePresetId } : {}),
    code: value.code, at: value.at,
  }
}

export function parseSessionPlanMode(value: unknown): DesktopSessionPlanMode | null {
  if (!isRecord(value)) return null
  if (value.state === 'unavailable') {
    return typeof value.reason === 'string' && value.reason !== ''
      && value.active === null && value.pending === false
      ? { state: 'unavailable', reason: value.reason, active: null, pending: false }
      : null
  }
  if (value.state === 'no-session') {
    return value.reason === null && value.active === null && value.pending === false
      ? { state: 'no-session', reason: null, active: null, pending: false }
      : null
  }
  if (value.state !== 'read' || value.reason !== null
    || typeof value.active !== 'boolean' || typeof value.pending !== 'boolean') return null
  return { state: 'read', reason: null, active: value.active, pending: value.pending }
}

export function parseExpertRoster(value: unknown): DesktopExpertRoster | null {
  if (!isRecord(value) || typeof value.observed !== 'boolean') return null
  if (value.observed !== true) return { observed: false, presets: [] }
  const presets = parseArrayStrict(value.agentPresets, (entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !/^[a-z0-9-]{1,64}$/u.test(entry.id)) return null
    if (entry.state !== 'enabled' && entry.state !== 'configured-not-enabled') return null
    return { id: entry.id, enabled: entry.state === 'enabled' }
  })
  return presets === null ? null : { observed: true, presets }
}
