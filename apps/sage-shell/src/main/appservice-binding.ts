/** Main-owned caller binding for /.sage/* (spec §3.4, D4 + E2E-14 CB1 complete). */
import { randomUUID } from 'node:crypto'
import { SAGE_APP_ORIGIN } from '../product/contracts.js'
import { isSageServiceUrl } from '../appservice/route-skeleton.js'
import type { FramePolicyState } from './shell/frame-policy.js'
import type { CallerBinding } from '../appservice/contracts.js'

type FramePolicyLike = { snapshot(): FramePolicyState }

export interface SageCallerAuthorityBindings {
  readonly readVerifiedOrigin?: (request: Request) => string | null
  readonly readActiveSession?: () => { readonly sessionRef: string } | null
  readonly hasReadPolicy?: () => boolean
}

export function verifySageServiceCaller(
  url: URL,
  request: Request,
  framePolicy: FramePolicyLike,
  authority?: SageCallerAuthorityBindings,
): CallerBinding | null {
  if (!isSageServiceUrl(url)) return null

  const origin = request.headers.get('origin')
  if (origin !== null && origin !== SAGE_APP_ORIGIN) return null
  const resolvedOrigin = authority?.readVerifiedOrigin !== undefined
    ? authority.readVerifiedOrigin(request)
    : origin
  if (resolvedOrigin !== SAGE_APP_ORIGIN) return null

  const frame = framePolicy.snapshot()
  if (!frame.ready || frame.contaminated) return null

  const activeSession = authority?.readActiveSession?.() ?? null
  const readPolicyBound = authority?.hasReadPolicy?.() === true
  return {
    correlation: randomUUID(),
    frameGeneration: frame.generation,
    ...(authority?.readActiveSession === undefined ? {} : { sessionRef: activeSession?.sessionRef ?? null }),
    ...(authority?.hasReadPolicy === undefined ? {} : { readPolicyBound }),
  }
}
