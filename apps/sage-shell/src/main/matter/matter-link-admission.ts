import { isAbsolute } from 'node:path'

import type { MatterLinkState, WorkspaceListStatus } from '../../appservice/contracts.js'

type LinkRequest = {
  readonly action: 'link' | 'unlink' | 'set-default'
  readonly matterRef: string
  readonly workspaceRef?: string
}

type LinkOperation = 'matter.link.add' | 'matter.link.remove' | 'matter.link.default.set' | 'matter.link.default.clear'
type LinkOutcome = MatterLinkState & { readonly code?: string }
type Grant =
  | { readonly state: 'allowed' }
  | { readonly state: 'denied' }
  /** P0-5-T2a: an unanswerable read-policy question, carrying its named cause when known. */
  | { readonly state: 'unavailable'; readonly code?: string }
type ActionGrant = { readonly state: 'allowed'; readonly actorRef: string } | { readonly state: 'denied' }

export interface MatterLinkAdmissionPorts {
  readonly readCaller: () => string | undefined
  readonly readIdentitySession: () => { readonly sessionRef: string; readonly identityHandle: string } | null
  readonly readFrame: () => { readonly ready: boolean; readonly contaminated: boolean; readonly generation: number }
  readonly authorizeMatterRead: (request: { readonly sessionRef: string; readonly matterRef: string }) => Grant | undefined
  readonly resolveCurrentMatter: (matterRef: string) => { readonly revisionId: string } | undefined
  readonly authorizeAction: (operation: LinkOperation) => ActionGrant | undefined
  readonly readWorkspaces: () => Promise<WorkspaceListStatus>
  readonly readLinks: () => MatterLinkState
  /** The store write is synchronous. No await separates final authority checks from append. */
  readonly write: (effect: {
    readonly operation: LinkOperation
    readonly matterRef: string
    readonly workspaceRef?: string
    readonly workspacePath?: string
    readonly actorRef: string
  }) => MatterLinkState
}

type Facts = {
  readonly caller: string
  readonly sessionRef: string
  readonly identityHandle: string
  readonly frameGeneration: number
  readonly revisionId: string
  readonly actorRef: string
  readonly workspacePath?: string
}

/** P0-5-T2a: an observe() refusal that can name its cause (e.g. `policy-provider-unavailable`). */
interface NamedRefusal {
  readonly namedCause: string
}

const unavailable = (code = 'matter-link-unavailable'): LinkOutcome => ({ state: 'unavailable', code, links: [], trail: [] })

function operationOf(request: LinkRequest): LinkOperation {
  if (request.action === 'link') return 'matter.link.add'
  if (request.action === 'unlink') return 'matter.link.remove'
  return request.workspaceRef === undefined ? 'matter.link.default.clear' : 'matter.link.default.set'
}

function validFold(fold: WorkspaceListStatus): boolean {
  if (fold.state !== 'read' || fold.frames === 0 || fold.unapplied !== 0) return false
  const ids = new Set<string>()
  for (const entry of fold.entries) {
    if (ids.has(entry.workspaceId) || !isAbsolute(entry.path)
      || entry.path !== entry.path.trim() || entry.path.includes('\u0000')) return false
    ids.add(entry.workspaceId)
  }
  return fold.order.length === ids.size && fold.order.every((id) => ids.has(id))
}

/** The first link can precede active matter selection. The candidate grants neither read nor write. */
export function createMatterLinkAdmission(ports: MatterLinkAdmissionPorts): (request: LinkRequest) => Promise<LinkOutcome> {
  return async (request) => {
    if (typeof request.matterRef !== 'string' || !request.matterRef || request.matterRef.length > 256
      || (request.action !== 'link' && request.action !== 'unlink' && request.action !== 'set-default')
      || (request.action !== 'set-default' && request.workspaceRef === undefined)
      || (request.workspaceRef !== undefined && (typeof request.workspaceRef !== 'string' || !request.workspaceRef || request.workspaceRef.length > 256))) {
      return unavailable()
    }
    const operation = operationOf(request)
    // P0-5-T2a: `observe` may name its refusal (e.g. the policy file is absent). A bare
    // `undefined` keeps the pre-T2a generic `matter-link-unavailable`.
    const observe = async (): Promise<Facts | NamedRefusal | undefined> => {
      const caller = ports.readCaller()
      const session = ports.readIdentitySession()
      const frame = ports.readFrame()
      if (!caller || session === null || !frame.ready || frame.contaminated) return undefined
      const readGrant = ports.authorizeMatterRead({ sessionRef: session.sessionRef, matterRef: request.matterRef })
      if (readGrant?.state === 'unavailable' && readGrant.code !== undefined) return { namedCause: readGrant.code }
      if (readGrant?.state !== 'allowed') return undefined
      const current = ports.resolveCurrentMatter(request.matterRef)
      if (current === undefined || !current.revisionId) return undefined
      const fold = await ports.readWorkspaces()
      if (!validFold(fold)) return undefined
      const links = ports.readLinks()
      if (links.state !== 'read') return undefined
      const workspace = fold.entries.find((entry) => entry.workspaceId === request.workspaceRef)
      const linked = links.links.filter((entry) => entry.matterRef === request.matterRef && entry.workspaceRef === request.workspaceRef)
      if (linked.length > 1) return undefined
      if (operation === 'matter.link.add' && workspace === undefined) return undefined
      if (operation === 'matter.link.default.set' && (workspace === undefined || linked.length !== 1)) return undefined
      if (workspace !== undefined && linked.length === 1 && linked[0]?.workspacePath !== workspace.path) return undefined
      const grant = ports.authorizeAction(operation)
      if (grant?.state !== 'allowed' || !grant.actorRef) return undefined
      return {
        caller,
        sessionRef: session.sessionRef,
        identityHandle: session.identityHandle,
        frameGeneration: frame.generation,
        revisionId: current.revisionId,
        actorRef: grant.actorRef,
        ...(workspace === undefined ? {} : { workspacePath: workspace.path }),
      }
    }
    try {
      const initial = await observe()
      if (initial === undefined) return unavailable()
      if ('namedCause' in initial) return unavailable(initial.namedCause)
      const fresh = await observe()
      if (fresh !== undefined && 'namedCause' in fresh) return unavailable(fresh.namedCause)
      if (fresh === undefined || fresh.caller !== initial.caller
        || fresh.sessionRef !== initial.sessionRef || fresh.identityHandle !== initial.identityHandle
        || fresh.frameGeneration !== initial.frameGeneration || fresh.revisionId !== initial.revisionId
        || fresh.actorRef !== initial.actorRef || fresh.workspacePath !== initial.workspacePath) return unavailable()
      const liveCaller = ports.readCaller()
      const liveSession = ports.readIdentitySession()
      const liveFrame = ports.readFrame()
      const liveMatter = ports.resolveCurrentMatter(request.matterRef)
      const liveReadGrant = liveSession === null ? undefined : ports.authorizeMatterRead({ sessionRef: liveSession.sessionRef, matterRef: request.matterRef })
      const liveActionGrant = ports.authorizeAction(operation)
      if (liveCaller !== fresh.caller || liveSession?.sessionRef !== fresh.sessionRef
        || liveSession?.identityHandle !== fresh.identityHandle
        || !liveFrame.ready || liveFrame.contaminated || liveFrame.generation !== fresh.frameGeneration
        || liveMatter?.revisionId !== fresh.revisionId || liveReadGrant?.state !== 'allowed'
        || liveActionGrant?.state !== 'allowed' || liveActionGrant.actorRef !== fresh.actorRef) return unavailable()
      // The last read/write grants are fresh. No await separates them from the sync append.
      const written = ports.write({
        operation,
        matterRef: request.matterRef,
        ...(request.workspaceRef === undefined ? {} : { workspaceRef: request.workspaceRef }),
        ...(operation !== 'matter.link.add' || fresh.workspacePath === undefined ? {} : { workspacePath: fresh.workspacePath }),
        actorRef: fresh.actorRef,
      })
      if (written.state !== 'read') return unavailable('matter-link-outcome-unknown')
      return {
        state: 'read',
        links: written.links.filter((entry) => entry.matterRef === request.matterRef),
        trail: written.trail.filter((entry) => entry.matterRef === request.matterRef),
      }
    } catch {
      // The append may have happened before an exception. The caller must read back, not replay.
      return unavailable('matter-link-outcome-unknown')
    }
  }
}
