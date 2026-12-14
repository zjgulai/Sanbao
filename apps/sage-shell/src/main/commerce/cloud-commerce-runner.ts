import type { SageAppServiceOptions } from '../app-service-options.js'
import { cloudRefusal } from './cloud-commerce-session-service.js'

/** Capture before the protocol's asynchronous freshness gate; never rebind an old request. */
export function createCloudCommerceRunners(options: SageAppServiceOptions) {
  const root = options.rootEligibility?.current()
  const lease = typeof options.vault?.sessionLease === 'function' ? options.vault.sessionLease() : null
  function admission(): Response | null {
    const binding = options.callerBinding
    if (binding === undefined || binding === null) return cloudRefusal('cloud-caller-unavailable')
    const frame = options.framePolicySnapshot?.()
    if (frame === undefined || !frame.ready || frame.contaminated || binding.frameGeneration === undefined || frame.generation !== binding.frameGeneration) return cloudRefusal('cloud-frame-unavailable')
    if (root === undefined || root === null || options.rootEligibility?.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
    const current = typeof options.vault?.sessionLease === 'function' ? options.vault.sessionLease() : null
    if (lease === null || current === null || binding.sessionRef !== lease.sessionRef || current.sessionRef !== lease.sessionRef || current.epoch !== lease.epoch) return cloudRefusal('cloud-session-stale')
    return null
  }
  return {
    cloudCommerceRead: async (request: Parameters<NonNullable<SageAppServiceOptions['cloudCommerceRead']>>[0]): Promise<Response> => {
      const refused = admission(); if (refused !== null) return refused
      if (options.cloudCommerceRead === undefined) return cloudRefusal('cloud-not-configured')
      const response = await options.cloudCommerceRead(request)
      return admission() ?? response
    },
    cloudCommerceAction: async (action: Parameters<NonNullable<SageAppServiceOptions['cloudCommerceAction']>>[0]): Promise<Response> => {
      const refused = admission(); if (refused !== null) return refused
      if (options.cloudCommerceAction === undefined) return cloudRefusal('cloud-not-configured')
      const response = await options.cloudCommerceAction(action)
      return admission() ?? response
    },
  }
}
