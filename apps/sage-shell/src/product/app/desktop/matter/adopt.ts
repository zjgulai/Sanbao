import { SAGE_SESSION_OPERATION_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/** T03-C + WSX-06: the three honest ends of one adopt/pick attempt, mirroring the service's
 *  `WorkspaceAdoptOutcome` / `WorkspacePickOutcome` (appservice/contracts.ts). Never invents a fourth state. */
export type DesktopWorkspaceAdoptOutcome =
  | { readonly state: 'adopted'; readonly workspaceId: string; readonly path: string; readonly title: string }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused'; readonly code: string }

export type DesktopWorkspacePickOutcome =
  | {
      readonly state: 'picked'
      readonly candidateToken: string
      readonly suggestedTitle: string
      readonly displayPath: string
      readonly alreadyAdopted: boolean
      readonly existingWorkspace?: {
        readonly workspaceId: string
        readonly title: string
        readonly icon?: string
        readonly color?: string
        readonly description?: string
      }
    }
  | { readonly state: 'cancelled' }
  | { readonly state: 'refused'; readonly code: string }

const SAGE_WORKSPACE_PICK_PATH = '/.sage/workspace/pick'
const SAGE_WORKSPACE_ADOPT_PATH = '/.sage/workspace/adopt'
const UNRECOGNISED = 'adopt-result-unrecognised'
const PICK_UNRECOGNISED = 'pick-result-unrecognised'

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  403: 'caller-denied', 405: 'method-not-allowed', 413: 'request-too-large', 415: 'content-type-rejected',
}

function classifyPickOutcome(input: unknown): DesktopWorkspacePickOutcome {
  if (!isRecord(input)) return { state: 'refused', code: PICK_UNRECOGNISED }
  if (input.state === 'cancelled' && Object.keys(input).length === 1) return { state: 'cancelled' }
  if (input.state === 'refused' && nonEmpty(input.code)) return { state: 'refused', code: input.code }
  if (typeof input.code === 'string' && input.code !== '') return { state: 'refused', code: input.code }
  if (
    input.state === 'picked'
    && nonEmpty(input.candidateToken)
    && nonEmpty(input.suggestedTitle)
    && nonEmpty(input.displayPath)
    && typeof input.alreadyAdopted === 'boolean'
  ) {
    let existingWorkspace: Extract<DesktopWorkspacePickOutcome, { state: 'picked' }>['existingWorkspace']
    if (input.existingWorkspace !== undefined) {
      if (!isRecord(input.existingWorkspace) || !nonEmpty(input.existingWorkspace.workspaceId) || !nonEmpty(input.existingWorkspace.title)) {
        return { state: 'refused', code: PICK_UNRECOGNISED }
      }
      if (input.existingWorkspace.icon !== undefined && typeof input.existingWorkspace.icon !== 'string') {
        return { state: 'refused', code: PICK_UNRECOGNISED }
      }
      if (input.existingWorkspace.color !== undefined && typeof input.existingWorkspace.color !== 'string') {
        return { state: 'refused', code: PICK_UNRECOGNISED }
      }
      if (input.existingWorkspace.description !== undefined && typeof input.existingWorkspace.description !== 'string') {
        return { state: 'refused', code: PICK_UNRECOGNISED }
      }
      existingWorkspace = {
        workspaceId: input.existingWorkspace.workspaceId,
        title: input.existingWorkspace.title,
        ...(input.existingWorkspace.icon === undefined ? {} : { icon: input.existingWorkspace.icon }),
        ...(input.existingWorkspace.color === undefined ? {} : { color: input.existingWorkspace.color }),
        ...(input.existingWorkspace.description === undefined ? {} : { description: input.existingWorkspace.description }),
      }
    }
    return {
      state: 'picked',
      candidateToken: input.candidateToken,
      suggestedTitle: input.suggestedTitle,
      displayPath: input.displayPath,
      alreadyAdopted: input.alreadyAdopted,
      ...(existingWorkspace === undefined ? {} : { existingWorkspace }),
    }
  }
  return { state: 'refused', code: PICK_UNRECOGNISED }
}

/** Validate the response field by field against the three outcome states; any deviation resolves
 *  to a fixed honest refusal instead of being displayed as a success. */
function classifyAdoptOutcome(input: unknown): DesktopWorkspaceAdoptOutcome {
  if (!isRecord(input)) return { state: 'refused', code: UNRECOGNISED }
  if (input.state === 'cancelled' && Object.keys(input).length === 1) return { state: 'cancelled' }
  if (input.state === 'refused' && nonEmpty(input.code)) return { state: 'refused', code: input.code }
  if (input.state === 'adopted' && nonEmpty(input.workspaceId) && nonEmpty(input.path) && nonEmpty(input.title)) {
    return { state: 'adopted', workspaceId: input.workspaceId, path: input.path, title: input.title }
  }
  return { state: 'refused', code: UNRECOGNISED }
}

const SAGE_WORKSPACE_PICK_TIMEOUT_MS = 125_000

/** WSX-06: request main to pick a local directory and mint a single-use candidateToken without calling Host. */
export async function pickDesktopWorkspace(): Promise<DesktopWorkspacePickOutcome> {
  try {
    const response = await fetch(SAGE_WORKSPACE_PICK_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_WORKSPACE_PICK_TIMEOUT_MS),
    })
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
    if (!response.ok) return { state: 'refused', code: PICK_UNRECOGNISED }
    return classifyPickOutcome(await response.json())
  } catch {
    return { state: 'refused', code: PICK_UNRECOGNISED }
  }
}

/** POST the adopt route. Omitting `options` keeps the zero-body interactive/unassigned contract;
 *  supplying `{ candidateToken }` commits a directory previously returned by `pickDesktopWorkspace()`. */
export async function adoptDesktopWorkspace(options?: { readonly candidateToken?: string }): Promise<DesktopWorkspaceAdoptOutcome> {
  try {
    const token = options?.candidateToken
    const init: RequestInit = token === undefined
      ? {
          method: 'POST',
          cache: 'no-store',
          signal: AbortSignal.timeout(SAGE_SESSION_OPERATION_TIMEOUT_MS),
        }
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ candidateToken: token }),
          cache: 'no-store',
          signal: AbortSignal.timeout(SAGE_SESSION_OPERATION_TIMEOUT_MS),
        }
    const response = await fetch(SAGE_WORKSPACE_ADOPT_PATH, init)
    const transportRefusal = TRANSPORT_REFUSALS[response.status]
    if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
    if (!response.ok) return { state: 'refused', code: UNRECOGNISED }
    return classifyAdoptOutcome(await response.json())
  } catch {
    return { state: 'refused', code: UNRECOGNISED }
  }
}
