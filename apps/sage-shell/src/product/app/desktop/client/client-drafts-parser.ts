import { isRecord } from '../../../../base/record.js'


/**
 * The device draft slot (`/.sage/state.draft`).
 *
 * A draft is a device-local record: its fields are the user's own working copy, `attempt` is the
 * one open creation request, and `matterRef` is stamped only from a custody receipt. The surface
 * needs two facts from it — which drafts exist, and whether one of them has an open attempt that
 * can still be cancelled. Everything else the renderer already sees through its own edit form.
 */
export interface DesktopDraftView {
  readonly draftId: string
  readonly goal: string
  readonly deliverable?: string
  readonly responsibility?: string
  readonly projectRef?: string
  readonly status: 'editing' | 'converted'
  readonly matterRef: string | null
  /** R7: the message this draft was forked from, when it was forked. */
  readonly forkSource: { readonly sessionId: string; readonly turn: number } | null
  /** The open creation attempt; `pending` is the only state an explicit cancel may clear. */
  readonly attempt: { readonly correlation: string; readonly at: string; readonly state: 'pending' | 'dispatching' | 'unknown' | 'failed' } | null
  readonly complete: boolean
  readonly updatedAt: string
}

export interface DesktopDrafts {
  readonly state: 'unlocked' | 'locked' | 'unavailable'
  readonly drafts: readonly DesktopDraftView[]
  readonly code: string | null
}

function parseDraftView(input: unknown): DesktopDraftView | null {
  if (!isRecord(input)) return null
  if (typeof input.draftId !== 'string' || input.draftId === '') return null
  if (input.status !== 'editing' && input.status !== 'converted') return null
  if (input.complete !== true && input.complete !== false) return null
  if (typeof input.updatedAt !== 'string') return null
  if (input.matterRef !== null && typeof input.matterRef !== 'string') return null
  const fields = input.fields
  if (!isRecord(fields) || typeof fields.goal !== 'string') return null
  let attempt: DesktopDraftView['attempt'] = null
  if (input.attempt !== null && input.attempt !== undefined) {
    if (!isRecord(input.attempt) || typeof input.attempt.correlation !== 'string' || typeof input.attempt.at !== 'string') return null
    const state = input.attempt.state
    if (state !== 'pending' && state !== 'dispatching' && state !== 'unknown' && state !== 'failed') return null
    attempt = { correlation: input.attempt.correlation, at: input.attempt.at, state }
  }
  let forkSource: DesktopDraftView['forkSource'] = null
  if (input.forkSource !== null && input.forkSource !== undefined) {
    if (!isRecord(input.forkSource)
      || typeof input.forkSource.sessionId !== 'string' || input.forkSource.sessionId === ''
      || typeof input.forkSource.turn !== 'number' || !Number.isSafeInteger(input.forkSource.turn) || input.forkSource.turn < 0) return null
    forkSource = { sessionId: input.forkSource.sessionId, turn: input.forkSource.turn }
  }
  return {
    draftId: input.draftId,
    goal: fields.goal,
    ...(typeof fields.deliverable === 'string' && fields.deliverable !== '' ? { deliverable: fields.deliverable } : {}),
    ...(typeof fields.responsibility === 'string' && fields.responsibility !== '' ? { responsibility: fields.responsibility } : {}),
    ...(typeof fields.projectRef === 'string' && fields.projectRef !== '' ? { projectRef: fields.projectRef } : {}),
    status: input.status,
    matterRef: input.matterRef,
    forkSource,
    attempt,
    complete: input.complete,
    updatedAt: input.updatedAt,
  }
}

export function parseDrafts(input: unknown): DesktopDrafts | null {
  if (!isRecord(input)) return null
  if (input.state !== 'unlocked' && input.state !== 'locked' && input.state !== 'unavailable') return null
  if (!Array.isArray(input.drafts)) return null
  const drafts: DesktopDraftView[] = []
  for (const candidate of input.drafts) {
    const parsed = parseDraftView(candidate)
    if (parsed === null) return null
    drafts.push(parsed)
  }
  const code = input.code === undefined || input.code === null
    ? null
    : (typeof input.code === 'string' ? input.code : undefined)
  if (code === undefined) return null
  return { state: input.state, drafts, code }
}
