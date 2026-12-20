/** Main-only personal commerce session boundary. No matter authority is implied. */
import type { CloudCommerceAction, CloudCommerceRequest } from '../../appservice/cloud-commerce-contracts.js'
import type { RootEligibility } from '../../base/root-eligibility.js'
import type { TokenVault, VaultLease } from '../authority/token-vault.js'
import type { IdentitySessionManager } from '../authority/identity-session-manager.js'
import { createCloudCommerceClient, resolveCloudCommerceBaseUrl, type CloudCommerceClientDeps } from './cloud-commerce-client.js'
import { createDesktopGovernanceClient } from './desktop-governance-client.js'
import { createDesktopStoreClient } from './desktop-store-client.js'
import type { AccessPlanSessionHandlers } from './access-plan-session-handlers.js'
import type { LocalOperationRecovery } from '../extensions/operation-receipt-store.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'

export const cloudRefusal = (code: string): Response => Response.json({ state: 'refused', code })
export interface CloudCommerceSessionDeps {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly resourcesPath?: string
  readonly buildStampBaseUrl?: string | null
  readonly buildStampWebsiteUrl?: string | null
  readonly vault: TokenVault
  readonly identitySessions: Pick<IdentitySessionManager, 'ensureFresh'>
  readonly rootEligibility: RootEligibility
  readonly openExternal: (url: string) => Promise<unknown>
  readonly fetchImpl?: CloudCommerceClientDeps['fetchImpl']
  readonly localOperationRecovery?: LocalOperationRecovery
  readonly accessPlanHandlers?: AccessPlanSessionHandlers
}
export function createCloudCommerceSessionService(deps: CloudCommerceSessionDeps) {
  const pending = new Set<AbortController>()
  const readStamp = () => {
    if (!deps.isPackaged) return null
    const resourcesPath = deps.resourcesPath
      ?? (typeof process !== 'undefined' && typeof (process as { resourcesPath?: unknown }).resourcesPath === 'string'
        ? (process as { resourcesPath: string }).resourcesPath
        : undefined)
    return resourcesPath ? readArtifactBuildStamp(resourcesPath) : null
  }
  const resolveApiConfig = () => {
    const buildStampBaseUrl = deps.buildStampBaseUrl !== undefined
      ? deps.buildStampBaseUrl
      : readStamp()?.cloudCommerceBaseUrl
    return resolveCloudCommerceBaseUrl({
      isPackaged: deps.isPackaged,
      env: deps.env,
      buildStampBaseUrl,
    })
  }
  const resolveWebsiteConfig = () => {
    const buildStampWebsiteUrl = deps.buildStampWebsiteUrl !== undefined
      ? deps.buildStampWebsiteUrl
      : readStamp()?.cloudCommerceWebsiteUrl
    return resolveCloudCommerceBaseUrl({
      isPackaged: deps.isPackaged,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: deps.env.SAGE_CLOUD_COMMERCE_WEBSITE_URL },
      buildStampBaseUrl: buildStampWebsiteUrl,
    })
  }
  const sameLease = (lease: VaultLease): boolean => {
    const current = deps.vault.sessionLease()
    return current?.epoch === lease.epoch && current.sessionRef === lease.sessionRef
  }
  const clientDeps = (baseUrl: string, signal: AbortSignal, lease: VaultLease) => ({
    baseUrl,
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    signal,
    accessToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.accessToken ?? null : null,
    rootGeneration: () => deps.rootEligibility.current()?.generation ?? null,
  })
  return {
    cancelPending() { for (const controller of pending) controller.abort(); pending.clear(); deps.accessPlanHandlers?.clearCachedPlans() },
    async read(request: CloudCommerceRequest): Promise<Response> {
      if (request.resource === 'store-access-plan-pending') {
        if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
        if (deps.rootEligibility.current() === null) return cloudRefusal('cloud-root-closed')
        return Response.json(deps.accessPlanHandlers.consumePending())
      }
      const config = resolveApiConfig()
      if (!config.ok) return cloudRefusal(config.code)
      const root = deps.rootEligibility.current()
      if (root === null) return cloudRefusal('cloud-root-closed')
      const lease = deps.vault.sessionLease()
      const identitySession = deps.vault.identitySession()
      const identity = identitySession?.identityHandle
      const material = deps.vault.refreshMaterial()
      if (lease === null || identity === undefined || identitySession?.issuer === 'urn:sage:local-byok' || !material?.accessToken) {
        return cloudRefusal('cloud-signed-out')
      }
      const controller = new AbortController(); pending.add(controller)
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') return cloudRefusal(fresh.code ?? 'cloud-signed-out')
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        const client = createCloudCommerceClient(clientDeps(config.baseUrl, controller.signal, lease))
        let result: unknown
        if (request.resource === 'store-access-plan-receipts') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          result = deps.accessPlanHandlers.readReceipts()
        } else if (request.resource === 'store-access-plan-preview') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          const store = createDesktopStoreClient(clientDeps(config.baseUrl, controller.signal, lease))
          result = await deps.accessPlanHandlers.preview(request.code, store)
        } else if (request.resource === 'connector-impact' || request.resource === 'knowledge-resource-tree') {
          const governance = createDesktopGovernanceClient(clientDeps(config.baseUrl, controller.signal, lease))
          const outcome = request.resource === 'connector-impact'
            ? await governance.impact(request.connectionId)
            : await governance.resourceTree(request.connectionId)
          if (outcome.state !== 'read') return Response.json(outcome)
          result = outcome.data
        } else if (request.resource === 'store-runs' || request.resource === 'store-run' || request.resource === 'store-drafts') {
          result = await readStore(deps, config.baseUrl, controller.signal, sameLease, lease, request)
        } else if (request.resource === 'order-detail') {
          result = await client.orderDetail(request.orderId)
        } else if (request.resource === 'orders' || request.resource === 'usage') {
          result = await client[request.resource](request.offset)
        } else {
          result = await client[request.resource]()
        }
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        return Response.json(result)
      } catch { return cloudRefusal('cloud-unreachable') }
      finally { pending.delete(controller) }
    },
    async action(action: CloudCommerceAction): Promise<Response> {
      if ((action.action === 'operation-retry' || action.action === 'operation-reconcile')
        && deps.localOperationRecovery?.handles(action.operationId)) {
        const localOutcome = action.action === 'operation-retry'
          ? await deps.localOperationRecovery.retry(action.operationId, action.stepKey)
          : await deps.localOperationRecovery.reconcile(action.operationId)
        return Response.json(localOutcome)
      }
      if (action.action === 'open-website') {
        const config = resolveWebsiteConfig()
        if (!config.ok) return cloudRefusal(config.code === 'cloud-not-configured' ? 'cloud-website-not-configured' : 'cloud-website-url-invalid')
        try {
          if (action.section === 'billing-credits') {
            await deps.openExternal(new URL('/pages/billing.html#credits', config.baseUrl).toString())
          } else {
            await deps.openExternal(config.baseUrl)
          }
          return Response.json({ state: 'opened' })
        }
        catch { return cloudRefusal('cloud-website-open-failed') }
      }
      const config = resolveApiConfig()
      if (!config.ok) return cloudRefusal(config.code)
      const root = deps.rootEligibility.current()
      if (root === null) return cloudRefusal('cloud-root-closed')
      const lease = deps.vault.sessionLease()
      const identitySession = deps.vault.identitySession()
      const identity = identitySession?.identityHandle
      const material = deps.vault.refreshMaterial()
      if (lease === null || identity === undefined || identitySession?.issuer === 'urn:sage:local-byok' || !material?.accessToken) {
        return cloudRefusal('cloud-signed-out')
      }
      const controller = new AbortController(); pending.add(controller)
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') return cloudRefusal(fresh.code ?? 'cloud-signed-out')
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') return cloudRefusal('cloud-generation-stale')
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) return cloudRefusal('cloud-session-stale')
        const depsForCloud = clientDeps(config.baseUrl, controller.signal, lease)
        let result: unknown
        if (action.action === 'store-access-plan-confirm' || action.action === 'store-access-plan-receipt-flush') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          const store = createDesktopStoreClient(depsForCloud)
          result = action.action === 'store-access-plan-confirm'
            ? await deps.accessPlanHandlers.confirm(action, store)
            : await deps.accessPlanHandlers.flushReceipts(action.code, store)
        } else if (action.action === 'knowledge-validate-range' || action.action === 'knowledge-query-preview'
          || action.action === 'operation-retry' || action.action === 'operation-reconcile') {
          const governance = createDesktopGovernanceClient(depsForCloud)
          const outcome = action.action === 'knowledge-validate-range' ? await governance.validateRange(action)
            : action.action === 'knowledge-query-preview' ? await governance.queryPreview(action.baseId, action.query)
              : action.action === 'operation-retry' ? await governance.retry(action.operationId, action.stepKey)
                : await governance.reconcile(action.operationId)
          if (outcome.state !== 'read') return Response.json(outcome)
          result = outcome.data
        } else {
          const store = createDesktopStoreClient(depsForCloud)
          result = await store.act(action)
        }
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
