import type { SageAppServiceOptions } from '../app-service-options.js'
import {
  clearRevokedCloudReasonIfNewSession,
  cloudRefusal,
  lookupRevokedCloudReason,
} from './cloud-commerce-session-service.js'

async function isSelfInvalidatedAuthResponse(response: Response): Promise<boolean> {
  if (typeof response.clone !== 'function') return false
  const body: unknown = await response.clone().json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false
  const record = body as { readonly state?: unknown; readonly code?: unknown; readonly data?: unknown }
  if (record.state === 'refused' && typeof record.code === 'string') {
    return record.code === 'desktop-token-revoked'
      || record.code === 'desktop-bearer-required'
      || (record.code.startsWith('desktop-token-') && record.code !== 'desktop-token-scope-denied')
  }
  if (record.state === 'read' && typeof record.data === 'object' && record.data !== null && !Array.isArray(record.data)) {
    const data = record.data as { readonly syncState?: unknown; readonly syncErrorKind?: unknown }
    return data.syncState === 'auth_error' && (data.syncErrorKind === 'token_expired' || data.syncErrorKind === 'desktop-token-revoked')
  }
  return false
}

/** Capture before the protocol's asynchronous freshness gate; never rebind an old request. */
export function createCloudCommerceRunners(options: SageAppServiceOptions) {
  clearRevokedCloudReasonIfNewSession(options.rootEligibility, options.vault)
  const root = options.rootEligibility?.current()
  const lease = typeof options.vault?.sessionLease === 'function' ? options.vault.sessionLease() : null
  function callerAndFrameAdmission(): Response | null {
    const binding = options.callerBinding
    if (binding === undefined || binding === null) return cloudRefusal('cloud-caller-unavailable')
    const frame = options.framePolicySnapshot?.()
    if (frame === undefined || !frame.ready || frame.contaminated || binding.frameGeneration === undefined || frame.generation !== binding.frameGeneration) return cloudRefusal('cloud-frame-unavailable')
    return null
  }
  function admission(): Response | null {
    const frameRefused = callerAndFrameAdmission()
    if (frameRefused !== null) return frameRefused
    const binding = options.callerBinding!
    const current = typeof options.vault?.sessionLease === 'function' ? options.vault.sessionLease() : null
    const revokedReason = lookupRevokedCloudReason(
      options.rootEligibility,
      options.vault,
      root?.generation ?? null,
      binding.sessionRef ?? lease?.sessionRef ?? null,
    )
    if (root === undefined || root === null || options.rootEligibility?.admit(root.generation).state !== 'admitted') {
      return cloudRefusal(revokedReason ?? 'cloud-generation-stale')
    }
    if (lease === null || current === null || binding.sessionRef !== lease.sessionRef || current.sessionRef !== lease.sessionRef || current.epoch !== lease.epoch) {
      return cloudRefusal(revokedReason ?? 'cloud-session-stale')
    }
    return null
  }
  return {
    cloudCommerceRead: async (request: Parameters<NonNullable<SageAppServiceOptions['cloudCommerceRead']>>[0]): Promise<Response> => {
      const refused = admission(); if (refused !== null) return refused
      if (options.cloudCommerceRead === undefined) return cloudRefusal('cloud-not-configured')
      const response = await options.cloudCommerceRead(request)
      if (callerAndFrameAdmission() === null && await isSelfInvalidatedAuthResponse(response)) return response
      return admission() ?? response
    },
    cloudCommerceAction: async (action: Parameters<NonNullable<SageAppServiceOptions['cloudCommerceAction']>>[0]): Promise<Response> => {
      const refused = admission(); if (refused !== null) return refused
      if (options.cloudCommerceAction === undefined) return cloudRefusal('cloud-not-configured')
      const response = await options.cloudCommerceAction(action)
      if (callerAndFrameAdmission() === null && await isSelfInvalidatedAuthResponse(response)) return response
      return admission() ?? response
    },
  }
}
