/**
 * T-W7-02: main-owned HTTPS client for the Sage-2.0 desktop governance ports.
 *
 * Contract source (read-only cross-check, 2026-12-12):
 *   `Sage-2.0/backend/desktop_governance/api.py` (connector impact, six-layer range,
 *   operation retry/reconcile) and `backend/urls.py` (route table).
 *
 * Invariants:
 *  - The base URL and bearer token are injected; no host is hardcoded.
 *  - `X-Billing-Account` is resolved from the existing `/api/desktop/store/accounts` read.
 *  - Responses are bounded to 256 KiB and field-checked before the renderer sees them.
 *  - Server refusal codes pass through unchanged. No retry and no cache.
 */
import { isRecord } from '../../base/record.js'
import { readBoundedCloudBody } from './cloud-commerce-client.js'
import { protocolNegotiationHeaders } from './desktop-protocol.js'

export const DESKTOP_GOVERNANCE_TIMEOUT_MS = 10_000
export const DESKTOP_GOVERNANCE_MAX_BODY_BYTES = 256 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const MAX_TEXT = 4096

export type DesktopGovernanceResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: string }

export interface DesktopConnectorImpact {
  readonly connectionId: string
  readonly connectorType: string
  readonly displayName: string
  readonly authState: string
  readonly boundKnowledgeBaseIds: readonly string[]
  readonly affectedExpertIds: readonly string[]
  readonly affectedWorkflowSlugs: readonly string[]
  readonly remoteRevocation: 'configured' | 'unavailable'
}

export interface DesktopResourceNode {
  readonly externalId: string
  readonly label: string
  readonly isDynamicContainer: boolean
  readonly containerId?: string
}

export interface DesktopResourceTree {
  readonly nodes: readonly DesktopResourceNode[]
  readonly reason?: string
}

export interface DesktopValidateRangeRequest {
  readonly baseId: string
  readonly connectionId: string
  readonly rangeMode: 'entire_connection' | 'scoped_containers'
  readonly containerRefs: readonly {
    readonly externalId: string
    readonly isDynamicContainer: boolean
    readonly label?: string
  }[]
}

export interface DesktopGovernanceClientDeps {
  readonly baseUrl: string
  readonly accessToken: () => string | null
  readonly rootGeneration: () => number | null
  readonly billingAccountId?: () => string | null
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly desktopVersion?: string
}

export interface DesktopGovernanceClient {
  readonly impact: (connectionId: string) => Promise<DesktopGovernanceResult<DesktopConnectorImpact>>
  readonly resourceTree: (connectionId: string) => Promise<DesktopGovernanceResult<DesktopResourceTree>>
  readonly validateRange: (request: DesktopValidateRangeRequest) => Promise<DesktopGovernanceResult<unknown>>
  readonly queryPreview: (baseId: string, query: string) => Promise<DesktopGovernanceResult<unknown>>
  readonly retry: (operationId: string, stepKey: string) => Promise<DesktopGovernanceResult<unknown>>
  readonly reconcile: (operationId: string) => Promise<DesktopGovernanceResult<unknown>>
}

const refused = (code: string): { readonly state: 'refused'; readonly code: string } => ({ state: 'refused', code })
const text = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_TEXT
const stringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length <= 64 && value.every((item) => typeof item === 'string' && item.length <= 512)

function parseAccounts(value: unknown): readonly { readonly id: string; readonly kind: string; readonly role: string; readonly status?: string }[] | null {
  if (!isRecord(value) || !Array.isArray(value.accounts) || value.accounts.length > 64) return null
  const accounts: { id: string; kind: string; role: string; status?: string }[] = []
  for (const raw of value.accounts) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !UUID.test(raw.id)) return null
    if (typeof raw.role !== 'string' || raw.role.length > 40) return null
    if (raw.kind !== undefined && (typeof raw.kind !== 'string' || raw.kind.length > 40)) return null
    if (raw.status !== undefined && (typeof raw.status !== 'string' || raw.status.length > 40)) return null
    accounts.push({
      id: raw.id,
      kind: raw.kind ?? '',
      role: raw.role,
      ...(typeof raw.status === 'string' ? { status: raw.status } : {}),
    })
  }
  return accounts
}

function parseImpact(value: unknown): DesktopConnectorImpact | null {
  if (!isRecord(value) || value.state !== 'read') return null
  if (!text(value.connectionId) || !UUID.test(value.connectionId)) return null
  if (!text(value.connectorType) || typeof value.displayName !== 'string' || value.displayName.length > 160) return null
  if (typeof value.authState !== 'string' || value.authState.length > 40) return null
  if (!stringArray(value.boundKnowledgeBaseIds) || !stringArray(value.affectedExpertIds)) return null
  if (!stringArray(value.affectedWorkflowSlugs)) return null
  if (value.remoteRevocation !== 'configured' && value.remoteRevocation !== 'unavailable') return null
  return {
    connectionId: value.connectionId,
    connectorType: value.connectorType,
    displayName: value.displayName,
    authState: value.authState,
    boundKnowledgeBaseIds: value.boundKnowledgeBaseIds,
    affectedExpertIds: value.affectedExpertIds,
    affectedWorkflowSlugs: value.affectedWorkflowSlugs,
    remoteRevocation: value.remoteRevocation,
  }
}

function parseResourceTree(value: unknown): DesktopResourceTree | null {
  if (!isRecord(value) || value.state !== 'read' || !Array.isArray(value.nodes) || value.nodes.length > 512) return null
  const nodes: DesktopResourceNode[] = []
  for (const raw of value.nodes) {
    if (!isRecord(raw) || !text(raw.externalId) || typeof raw.label !== 'string') return null
    if (typeof raw.isDynamicContainer !== 'boolean') return null
    if (raw.containerId !== undefined && (typeof raw.containerId !== 'string' || raw.containerId.length > 160)) return null
    nodes.push({
      externalId: raw.externalId,
      label: raw.label,
      isDynamicContainer: raw.isDynamicContainer,
      ...(raw.containerId === undefined ? {} : { containerId: raw.containerId }),
    })
  }
  return { nodes, ...(typeof value.reason === 'string' ? { reason: value.reason } : {}) }
}

function parseObject(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null
}

function refusalCode(status: number, body: unknown): string {
  if (isRecord(body)) {
    if (isRecord(body.error) && typeof body.error.code === 'string' && body.error.code !== '') return body.error.code
    if (typeof body.code === 'string' && body.code !== '') return body.code
  }
  if (status === 401) return 'desktop-bearer-required'
  if (status === 426) return 'UPGRADE_REQUIRED'
  if (status >= 500 || status === 429) return `store-http-${String(status)}`
  return 'cloud-response-invalid'
}

export function createDesktopGovernanceClient(deps: DesktopGovernanceClientDeps): DesktopGovernanceClient {
  const base = deps.baseUrl.replace(/\/$/u, '')
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? DESKTOP_GOVERNANCE_TIMEOUT_MS
  const negotiationHeaders = protocolNegotiationHeaders(deps.desktopVersion)
  let accountId: string | undefined

  async function call<T>(
    path: string,
    init: { readonly method: 'GET' | 'POST'; readonly body?: unknown },
    parse: (body: unknown) => T | null,
    withAccount = true,
  ): Promise<DesktopGovernanceResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refused('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refused('cloud-root-closed')
    let account: string | null = null
    if (withAccount) {
      const resolved = await resolveAccount()
      if ('code' in resolved) return refused(resolved.code)
      account = resolved.id
    }
    const headers: Record<string, string> = { ...negotiationHeaders, accept: 'application/json', authorization: `Bearer ${token}` }
    if (account !== null) headers['x-billing-account'] = account
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    let response: Response
    let raw: string | 'too-large'
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        redirect: 'manual',
        credentials: 'omit',
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: deps.signal === undefined
          ? AbortSignal.timeout(timeoutMs)
          : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)]),
      })
      raw = await readBoundedCloudBody(response, DESKTOP_GOVERNANCE_MAX_BODY_BYTES)
    } catch {
      return refused('cloud-unreachable')
    }
    if (deps.rootGeneration() !== generation) return refused('cloud-generation-stale')
    if (raw === 'too-large') return refused('cloud-response-too-large')
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return refused('cloud-response-invalid')
    }
    if (!response.ok) return refused(refusalCode(response.status, body))
    const data = parse(body)
    return data === null ? refused('cloud-response-invalid') : { state: 'read', data }
  }

  async function resolveAccount(): Promise<{ readonly id: string } | { readonly code: string }> {
    const explicit = deps.billingAccountId?.()?.trim().toLowerCase() ?? null
    if (explicit !== null && explicit !== '') {
      return UUID.test(explicit) ? { id: explicit } : { code: 'cloud-request-invalid' }
    }
    if (accountId !== undefined) return { id: accountId }
    const result = await call('/api/desktop/store/accounts', { method: 'GET' }, parseAccounts, false)
    if (result.state !== 'read') return { code: result.code }
    const active = result.data.filter((account) => account.status === undefined || account.status === 'active')
    if (active.length === 0) return { code: 'store-account-unavailable' }
    if (active.length > 1) return { code: 'store-account-selection-required' }
    accountId = active[0]!.id
    return { id: accountId }
  }

  return {
    impact: (connectionId) => call(
      `/api/desktop/connectors/impact?connection_id=${encodeURIComponent(connectionId)}`,
      { method: 'GET' }, parseImpact),
    resourceTree: (connectionId) => call(
      `/api/desktop/knowledge/resource-tree?connection_id=${encodeURIComponent(connectionId)}`,
      { method: 'GET' }, parseResourceTree),
    validateRange: (request) => call('/api/desktop/knowledge/validate-range', {
      method: 'POST',
      body: {
        baseId: request.baseId,
        connectionId: request.connectionId,
        rangeMode: request.rangeMode,
        containerRefs: request.containerRefs,
      },
    }, parseObject),
    queryPreview: (baseId, query) => call('/api/desktop/knowledge/query-preview', {
      method: 'POST', body: { baseId, query },
    }, parseObject),
    retry: (operationId, stepKey) => call(`/api/desktop/operations/${encodeURIComponent(operationId)}/retry`, {
      method: 'POST', body: { stepKey },
    }, parseObject),
    reconcile: (operationId) => call(`/api/desktop/operations/${encodeURIComponent(operationId)}/reconcile`, {
      method: 'POST', body: {},
    }, parseObject),
  }
}
