/** Main-only personal commerce session boundary. No matter authority is implied. */
import type { CloudCommerceAction, CloudCommerceRequest } from '../../appservice/cloud-commerce-contracts.js'
import type { RootEligibility } from '../../base/root-eligibility.js'
import type { TokenVault, VaultLease } from '../authority/token-vault.js'
import type { IdentitySessionManager } from '../authority/identity-session-manager.js'
import { createCloudCommerceClient, resolveCloudCommerceBaseUrl, type CloudCommerceClientDeps } from './cloud-commerce-client.js'
import { createDesktopStoreClient } from './desktop-store-client.js'

export const cloudRefusal = (code: string): Response => Response.json({ state: 'refused', code })
export interface CloudCommerceSessionDeps {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly vault: TokenVault
  readonly identitySessions: Pick<IdentitySessionManager, 'ensureFresh'>
  readonly rootEligibility: RootEligibility
  readonly openExternal: (url: string) => Promise<unknown>
  readonly fetchImpl?: CloudCommerceClientDeps['fetchImpl']
}
export function createCloudCommerceSessionService(deps: CloudCommerceSessionDeps) {
  const pending = new Set<AbortController>()
  const sameLease = (lease: VaultLease): boolean => {
    const current = deps.vault.sessionLease()
    return current?.epoch === lease.epoch && current.sessionRef === lease.sessionRef
  }
  return {
    cancelPending() { for (const controller of pending) controller.abort(); pending.clear() },
    async read(request: CloudCommerceRequest): Promise<Response> {
      const config = resolveCloudCommerceBaseUrl(deps)
      if (!config.ok) return cloudRefusal(config.code)
      const root = deps.rootEligibility.current()
      if (root === null) return cloudRefusal('cloud-root-closed')
      const lease = deps.vault.sessionLease()
      const identity = deps.vault.identitySession()?.identityHandle
      if (lease === null || identity === undefined) return cloudRefusal('cloud-signed-out')
      const controller = new AbortController(); pending.add(controller)
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') return cloudRefusal(fresh.code ?? 'cloud-signed-out')
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        const client = createCloudCommerceClient({ baseUrl: config.baseUrl, ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }), signal: controller.signal,
          accessToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.accessToken ?? null : null,
          rootGeneration: () => deps.rootEligibility.current()?.generation ?? null })
        const result = request.resource === 'store-runs' || request.resource === 'store-run' || request.resource === 'store-drafts'
          ? await readStore(deps, config.baseUrl, controller.signal, sameLease, lease, request)
          : request.resource === 'order-detail' ? await client.orderDetail(request.orderId)
            : request.resource === 'orders' || request.resource === 'usage' ? await client[request.resource](request.offset)
              : await client[request.resource]()
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        return Response.json(result)
      } catch { return cloudRefusal('cloud-unreachable') }
      finally { pending.delete(controller) }
    },
    async action(action: CloudCommerceAction): Promise<Response> {
      if (action.action === 'open-website') {
        const config = resolveCloudCommerceBaseUrl({ isPackaged: deps.isPackaged, env: { SAGE_CLOUD_COMMERCE_BASE_URL: deps.env.SAGE_CLOUD_COMMERCE_WEBSITE_URL } })
        if (!config.ok) return cloudRefusal(config.code === 'cloud-not-configured' ? 'cloud-website-not-configured' : 'cloud-website-url-invalid')
        try { await deps.openExternal(config.baseUrl); return Response.json({ state: 'opened' }) }
        catch { return cloudRefusal('cloud-website-open-failed') }
      }
      const config = resolveCloudCommerceBaseUrl(deps)
      if (!config.ok) return cloudRefusal(config.code)
      const root = deps.rootEligibility.current()
      if (root === null) return cloudRefusal('cloud-root-closed')
      const lease = deps.vault.sessionLease()
      const identity = deps.vault.identitySession()?.identityHandle
      if (lease === null || identity === undefined) return cloudRefusal('cloud-signed-out')
      const controller = new AbortController(); pending.add(controller)
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') return cloudRefusal(fresh.code ?? 'cloud-signed-out')
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        const store = createDesktopStoreClient({ baseUrl: config.baseUrl, ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }), signal: controller.signal,
          accessToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.accessToken ?? null : null,
          rootGeneration: () => deps.rootEligibility.current()?.generation ?? null })
        const result = await store.act(action)
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        return Response.json(result)
      } catch { return cloudRefusal('cloud-unreachable') }
      finally { pending.delete(controller) }
    },
  }
}

async function readStore(
  deps: CloudCommerceSessionDeps,
  baseUrl: string,
  signal: AbortSignal,
  sameLease: (lease: VaultLease) => boolean,
  lease: VaultLease,
  request: Extract<CloudCommerceRequest, { resource: 'store-runs' | 'store-run' | 'store-drafts' }>,
) {
  const store = createDesktopStoreClient({ baseUrl, ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }), signal,
    accessToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.accessToken ?? null : null,
    rootGeneration: () => deps.rootEligibility.current()?.generation ?? null })
  if (request.resource === 'store-runs') return store.runs()
  if (request.resource === 'store-run') return store.run(request.runId)
  return store.drafts(request.runId)
}
