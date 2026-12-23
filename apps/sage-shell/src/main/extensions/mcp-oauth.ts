/**
 * BC-14: MCP Connector OAuth 2.1 + PKCE S256 + RFC 9728 Protected Resource Discovery + RFC 8707 binding.
 *
 * Security & persistence boundaries:
 * - Reuses `createLoopbackTransport` and `guardOpenExternalCloseListen` from `main/authority/oidc-runtime.ts`.
 * - Stores `'Bearer ' + accessToken` strictly in Host `credentials` via `credentials/set` (`MCP_OAUTH_<NAME>_ACCESS`),
 *   and refresh token in Host `credentials` (`MCP_OAUTH_<NAME>_REFRESH`) plus device-sealed main store
 *   (`$SAGE_ROOT/extensions/mcp-oauth.v1`) so plaintext tokens never land in `cordis.local.patch.yml` or metadata JSON.
 * - Binds RFC 8707 `resource` on both authorization URL and token exchange / refresh requests.
 */
import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { McpWriteOutcome } from './mcp.js'
import { createLoopbackTransport, guardOpenExternalCloseListen, type LoopbackTransport } from '../authority/oidc-runtime.js'
import { createDeviceSealer, readSealedDocument } from '../matter/draft-store.js'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { isRecord } from '../../base/record.js'
import { MCP_CREDENTIAL_NAME } from '../../protocol.js'
import { checkSsrfUrl } from '../security/ssrf-guard.js'

const SCHEMA_VERSION = 'sage.mcp.oauth.v1'
const MAX_SEALED_BYTES = 256 * 1024
const REQUEST_TIMEOUT_MS = 15_000
const DEFAULT_CALLBACK_TIMEOUT_MS = 120_000
const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u

export type McpOAuthFetch = (input: string, init?: RequestInit) => Promise<{
  readonly ok: boolean
  readonly status: number
  json(): Promise<unknown>
}>

export interface McpOAuthMetadata {
  readonly resource: string
  readonly authorizationServer: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly registrationEndpoint?: string
  /** RFC 8414 / RFC 7009 revocation endpoint, when the authorization server publishes one. */
  readonly revocationEndpoint?: string
}

/** T-W2-02: local revocation always happens; the remote axis reports its own honest state. */
export type McpOAuthRevokeOutcome =
  | {
    readonly state: 'revoked'
    readonly remote: 'revoked' | 'unavailable' | 'failed'
    readonly local: 'cleared' | 'vault-only'
    readonly code?: string
  }
  | { readonly state: 'refused'; readonly code: string }

export interface PkcePair {
  readonly codeVerifier: string
  readonly codeChallenge: string
  readonly method: 'S256'
}

export function mcpOAuthCredentialNames(serverName: string): {
  readonly accessRef: string
  readonly refreshRef: string
} {
  const token = serverName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .slice(0, 36) || 'SERVER'
  const accessRef = `MCP_OAUTH_${token}_ACCESS`
  const refreshRef = `MCP_OAUTH_${token}_REFRESH`
  return {
    accessRef: MCP_CREDENTIAL_NAME.test(accessRef) ? accessRef : 'MCP_OAUTH_SERVER_ACCESS',
    refreshRef: MCP_CREDENTIAL_NAME.test(refreshRef) ? refreshRef : 'MCP_OAUTH_SERVER_REFRESH',
  }
}

export function generatePkcePair(randomBytesFn: (size: number) => Buffer = nodeRandomBytes): PkcePair {
  const verifier = randomBytesFn(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url')
  return { codeVerifier: verifier, codeChallenge: challenge, method: 'S256' }
}

export function canonicalMcpResourceUri(rawUrl: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return null
  }
  const proto = parsed.protocol.toLowerCase()
  const host = parsed.hostname.toLowerCase()
  const isLoopback = host === '127.0.0.1' || host === 'localhost'
  if (proto !== 'https:' && !(proto === 'http:' && isLoopback)) return null
  if (parsed.username !== '' || parsed.password !== '') return null
  const verdict = checkSsrfUrl(parsed.href, {
    allowedSchemes: proto === 'http:' ? ['http:'] : ['https:'],
    allowLoopback: isLoopback,
  })
  if (!verdict.ok) return null
  parsed.hash = ''
  return parsed.toString()
}

interface McpEndpointPolicy {
  readonly targetOrigin: string
  readonly targetLoopback: boolean
}

const TRUSTED_OFFICIAL_DOMAINS = ['sagegogo.com', 'luteos.com'] as const

function bareHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/gu, '').toLowerCase()
}

function isLoopbackHostname(hostname: string): boolean {
  const bare = bareHostname(hostname)
  return bare === '127.0.0.1' || bare === 'localhost'
}

function isTrustedOfficialHost(hostname: string): boolean {
  const bare = bareHostname(hostname)
  return TRUSTED_OFFICIAL_DOMAINS.some((domain) => bare === domain || bare.endsWith(`.${domain}`))
}

function endpointPolicyForResource(resource: string): McpEndpointPolicy | null {
  const canonical = canonicalMcpResourceUri(resource)
  if (canonical === null) return null
  const target = new URL(canonical)
  return {
    targetOrigin: target.origin,
    targetLoopback: isLoopbackHostname(target.hostname),
  }
}

function isAllowedEndpointUrl(raw: unknown, policy: McpEndpointPolicy): raw is string {
  if (typeof raw !== 'string') return false
  const canonical = canonicalMcpResourceUri(raw)
  if (canonical === null) return false
  const parsed = new URL(canonical)
  if (policy.targetLoopback) {
    if (!isLoopbackHostname(parsed.hostname)) return false
    return checkSsrfUrl(canonical, { allowedSchemes: ['https:', 'http:'], allowLoopback: true }).ok
  }
  if (isLoopbackHostname(parsed.hostname)) return false
  if (!checkSsrfUrl(canonical, { allowedSchemes: ['https:'], allowLoopback: false }).ok) return false
  return parsed.origin === policy.targetOrigin || isTrustedOfficialHost(parsed.hostname)
}

async function fetchJsonSafe(fetcher: McpOAuthFetch, url: string): Promise<unknown | null> {
  try {
    const response = await fetcher(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

export async function discoverMcpOAuthMetadata(
  serverUrl: string,
  fetcher: McpOAuthFetch = (u, init) => fetch(u, init),
): Promise<{ readonly ok: true; readonly metadata: McpOAuthMetadata } | { readonly ok: false; readonly code: string }> {
  const canonical = canonicalMcpResourceUri(serverUrl)
  if (canonical === null) return { ok: false, code: 'mcp-oauth-url-invalid' }
  const policy = endpointPolicyForResource(canonical)
  if (policy === null) return { ok: false, code: 'mcp-oauth-url-invalid' }
  const targetUrl = new URL(canonical)
  const pathnameSuffix = targetUrl.pathname !== '/' ? targetUrl.pathname.replace(/\/+$/u, '') : ''
  const prmCandidates = [
    ...(pathnameSuffix !== '' ? [`${targetUrl.origin}/.well-known/oauth-protected-resource${pathnameSuffix}`] : []),
    `${targetUrl.origin}/.well-known/oauth-protected-resource`,
  ]
  let prm: Record<string, unknown> | null = null
  let asList: readonly unknown[] = []
  for (const url of prmCandidates) {
    const doc = await fetchJsonSafe(fetcher, url)
    if (isRecord(doc) && Array.isArray(doc.authorization_servers)) {
      prm = doc
      asList = doc.authorization_servers
      break
    }
  }
  if (prm === null) return { ok: false, code: 'mcp-oauth-discovery-failed' }
  const firstAs = asList.find((entry: unknown): entry is string => isAllowedEndpointUrl(entry, policy))
  if (firstAs === undefined) return { ok: false, code: 'mcp-oauth-as-missing' }
  const asUrl = new URL(firstAs)
  const resource = isAllowedEndpointUrl(prm.resource, policy) ? canonicalMcpResourceUri(prm.resource) ?? canonical : canonical

  const asCandidates = [
    `${asUrl.origin}/.well-known/oauth-authorization-server`,
    `${asUrl.origin}/.well-known/openid-configuration`,
  ]
  let asMeta: Record<string, unknown> | null = null
  for (const url of asCandidates) {
    const doc = await fetchJsonSafe(fetcher, url)
    if (isRecord(doc) && isAllowedEndpointUrl(doc.authorization_endpoint, policy) && isAllowedEndpointUrl(doc.token_endpoint, policy)) {
      asMeta = doc
      break
    }
  }
  if (asMeta === null) return { ok: false, code: 'mcp-oauth-as-metadata-invalid' }
  if (Array.isArray(asMeta.code_challenge_methods_supported)
    && !asMeta.code_challenge_methods_supported.includes('S256')) {
    return { ok: false, code: 'mcp-oauth-pkce-unsupported' }
  }
  return {
    ok: true,
    metadata: {
      resource,
      authorizationServer: firstAs,
      authorizationEndpoint: asMeta.authorization_endpoint as string,
      tokenEndpoint: asMeta.token_endpoint as string,
      ...(isAllowedEndpointUrl(asMeta.registration_endpoint, policy) ? { registrationEndpoint: asMeta.registration_endpoint } : {}),
      ...(isAllowedEndpointUrl(asMeta.revocation_endpoint, policy) ? { revocationEndpoint: asMeta.revocation_endpoint } : {}),
    },
  }
}

export function buildMcpAuthorizationUrl(input: {
  readonly authorizationEndpoint: string
  readonly clientId: string
  readonly redirectUri: string
  readonly codeChallenge: string
  readonly state: string
  readonly resource: string
  readonly scope?: string
}): string {
  const url = new URL(input.authorizationEndpoint)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('code_challenge', input.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', input.state)
  url.searchParams.set('resource', input.resource)
  if (input.scope !== undefined && input.scope.trim() !== '') {
    url.searchParams.set('scope', input.scope.trim())
  }
  return url.toString()
}

interface TokenEndpointResponse {
  readonly accessToken: string
  readonly refreshToken?: string
  readonly expiresInSec?: number
}

async function postTokenEndpoint(
  fetcher: McpOAuthFetch,
  tokenEndpoint: string,
  params: URLSearchParams,
  resource: string,
): Promise<{ readonly ok: true; readonly token: TokenEndpointResponse } | { readonly ok: false; readonly code: string }> {
  const policy = endpointPolicyForResource(resource)
  if (policy === null || !isAllowedEndpointUrl(tokenEndpoint, policy)) {
    return { ok: false, code: 'mcp-oauth-url-invalid' }
  }
  let body: unknown
  try {
    const response = await fetcher(tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: params.toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { ok: false, code: 'mcp-oauth-token-http-failed' }
    body = await response.json()
  } catch {
    return { ok: false, code: 'mcp-oauth-token-network-error' }
  }
  if (!isRecord(body) || typeof body.access_token !== 'string' || body.access_token === '') {
    return { ok: false, code: 'mcp-oauth-token-invalid' }
  }
  return {
    ok: true,
    token: {
      accessToken: body.access_token,
      ...(typeof body.refresh_token === 'string' && body.refresh_token !== '' ? { refreshToken: body.refresh_token } : {}),
      ...(typeof body.expires_in === 'number' && Number.isFinite(body.expires_in) && body.expires_in > 0 ? { expiresInSec: body.expires_in } : {}),
    },
  }
}

export function exchangeMcpOAuthCode(input: {
  readonly tokenEndpoint: string
  readonly clientId: string
  readonly code: string
  readonly redirectUri: string
  readonly codeVerifier: string
  readonly resource: string
  readonly fetcher?: McpOAuthFetch
}) {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: input.clientId,
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
    resource: input.resource,
  })
  return postTokenEndpoint(input.fetcher ?? ((u, init) => fetch(u, init)), input.tokenEndpoint, params, input.resource)
}

export function refreshMcpOAuthToken(input: {
  readonly tokenEndpoint: string
  readonly clientId: string
  readonly refreshToken: string
  readonly resource: string
  readonly fetcher?: McpOAuthFetch
}) {
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: input.clientId,
    refresh_token: input.refreshToken,
    resource: input.resource,
  })
  return postTokenEndpoint(input.fetcher ?? ((u, init) => fetch(u, init)), input.tokenEndpoint, params, input.resource)
}

interface StoredOAuthRefreshEntry {
  readonly clientId: string
  readonly tokenEndpoint: string
  readonly resource: string
  readonly refreshToken: string
  readonly revocationEndpoint?: string
}

export interface McpOAuthCoordinatorDeps {
  readonly sageRoot: string
  readonly openExternal: (url: string) => Promise<void>
  readonly setCredential: (name: string, value: string) => Promise<boolean>
  /** T-W2-02: delete a Host credential ref; revocation must make later reads fail immediately. */
  readonly unsetCredential?: (name: string) => Promise<boolean>
  readonly fetcher?: McpOAuthFetch
  readonly createTransport?: () => LoopbackTransport
  readonly randomBytes?: (size: number) => Buffer
  readonly timeoutMs?: number
}

export function createMcpOAuthCoordinator(deps: McpOAuthCoordinatorDeps) {
  const fetcher: McpOAuthFetch = deps.fetcher ?? ((u, init) => fetch(u, init))
  const rnd = deps.randomBytes ?? nodeRandomBytes
  const vaultFile = join(deps.sageRoot, DATA_FILES.extensionsMcpOAuth)
  const sealer = createDeviceSealer({
    keyFile: join(deps.sageRoot, 'extensions', '.device-key'),
    directory: join(deps.sageRoot, 'extensions'),
    randomKey: () => rnd(32),
  })

  const readVault = (): Record<string, StoredOAuthRefreshEntry> => {
    if (!existsSync(vaultFile)) return {}
    const doc = readSealedDocument(vaultFile, sealer, SCHEMA_VERSION, MAX_SEALED_BYTES)
    if (doc === null || doc === 'absent' || !isRecord(doc.servers)) return {}
    const out: Record<string, StoredOAuthRefreshEntry> = {}
    for (const [k, raw] of Object.entries(doc.servers)) {
      if (isRecord(raw) && typeof raw.clientId === 'string' && typeof raw.tokenEndpoint === 'string'
        && typeof raw.resource === 'string' && typeof raw.refreshToken === 'string') {
        out[k] = {
          clientId: raw.clientId,
          tokenEndpoint: raw.tokenEndpoint,
          resource: raw.resource,
          refreshToken: raw.refreshToken,
          ...(typeof raw.revocationEndpoint === 'string' ? { revocationEndpoint: raw.revocationEndpoint } : {}),
        }
      }
    }
    return out
  }

  const writeVaultEntry = (serverName: string, entry: StoredOAuthRefreshEntry): void => {
    const existing = readVault()
    const next = { ...existing, [serverName]: entry }
    writeAtomicBytes0600(vaultFile, sealer.seal({ schemaVersion: SCHEMA_VERSION, servers: next }))
  }

  const dynamicRegisterClient = async (registrationEndpoint: string, redirectUri: string): Promise<string | null> => {
    try {
      const response = await fetcher(registrationEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          client_name: 'Sage Desktop MCP Connector',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (!response.ok) return null
      const doc = await response.json()
      return isRecord(doc) && typeof doc.client_id === 'string' && doc.client_id !== '' ? doc.client_id : null
    } catch {
      return null
    }
  }

  const persistTokens = async (
    serverName: string,
    clientId: string,
    tokenEndpoint: string,
    resource: string,
    token: TokenEndpointResponse,
    revocationEndpoint?: string,
  ): Promise<McpWriteOutcome> => {
    const refs = mcpOAuthCredentialNames(serverName)
    const accessOk = await deps.setCredential(refs.accessRef, `Bearer ${token.accessToken}`)
    if (!accessOk) return { state: 'refused', code: 'mcp-credential-write-failed' }
    if (token.refreshToken !== undefined) {
      await deps.setCredential(refs.refreshRef, token.refreshToken)
      writeVaultEntry(serverName, {
        clientId,
        tokenEndpoint,
        resource,
        refreshToken: token.refreshToken,
        ...(revocationEndpoint === undefined ? {} : { revocationEndpoint }),
      })
    }
    const expiresAt = token.expiresInSec !== undefined
      ? new Date(Date.now() + token.expiresInSec * 1000).toISOString()
      : null
    return {
      state: 'oauth-authorized',
      serverName,
      credentialRef: refs.accessRef,
      resource,
      expiresAt,
    }
  }

  const authorize = async (input: {
    readonly serverName: string
    readonly url: string
    readonly clientId?: string
    readonly scope?: string
  }): Promise<McpWriteOutcome> => {
    if (!SERVER_NAME_RE.test(input.serverName.trim())) return { state: 'refused', code: 'mcp-name-invalid' }
    const discovery = await discoverMcpOAuthMetadata(input.url, fetcher)
    if (!discovery.ok) return { state: 'refused', code: discovery.code }
    const { metadata } = discovery
    const transport = deps.createTransport ? deps.createTransport() : createLoopbackTransport()
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const callbackPromise = new Promise<{ readonly code: string; readonly state: string }>((resolve, reject) => {
      const timeoutMs = deps.timeoutMs ?? DEFAULT_CALLBACK_TIMEOUT_MS
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        void transport.closeListen()
        reject(new Error('mcp-oauth-timeout'))
      }, timeoutMs)
      timer.unref?.()
      void transport.listen(0, (req) => {
        if (settled) return
        settled = true
        if (timer !== undefined) clearTimeout(timer)
        const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
        const code = parsed.searchParams.get('code') ?? ''
        const state = parsed.searchParams.get('state') ?? ''
        const errorParam = parsed.searchParams.get('error')
        if (errorParam !== null && errorParam !== '') {
          reject(new Error('mcp-oauth-denied'))
          return
        }
        resolve({ code, state })
      }).catch((err) => {
        if (settled) return
        settled = true
        if (timer !== undefined) clearTimeout(timer)
        reject(err)
      })
    })

    // Wait briefly until transport binds its ephemeral port before computing redirect_uri.
    for (let i = 0; i < 40 && transport.port === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 5))
    }
    if (transport.port === 0) {
      if (timer !== undefined) clearTimeout(timer)
      await transport.closeListen()
      return { state: 'unavailable', code: 'mcp-oauth-loopback-unavailable' }
    }
    const redirectUri = `http://127.0.0.1:${String(transport.port)}/callback`
    const resolvedClientId = input.clientId?.trim() || (
      metadata.registrationEndpoint !== undefined
        ? await dynamicRegisterClient(metadata.registrationEndpoint, redirectUri)
        : null
    )
    if (resolvedClientId === null || resolvedClientId === '') {
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      await transport.closeListen()
      return { state: 'refused', code: 'mcp-oauth-client-id-required' }
    }

    const pkce = generatePkcePair(rnd)
    const expectedState = rnd(24).toString('base64url')
    const authUrl = buildMcpAuthorizationUrl({
      authorizationEndpoint: metadata.authorizationEndpoint,
      clientId: resolvedClientId,
      redirectUri,
      codeChallenge: pkce.codeChallenge,
      state: expectedState,
      resource: metadata.resource,
      ...(input.scope === undefined ? {} : { scope: input.scope }),
    })

    try {
      const guardedOpen = guardOpenExternalCloseListen(deps.openExternal, () => transport.closeListen())
      await guardedOpen(authUrl)
      const callback = await callbackPromise
      if (callback.code === '' || callback.state !== expectedState) {
        return { state: 'refused', code: 'mcp-oauth-state-mismatch' }
      }
      const exchanged = await exchangeMcpOAuthCode({
        tokenEndpoint: metadata.tokenEndpoint,
        clientId: resolvedClientId,
        code: callback.code,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
        resource: metadata.resource,
        fetcher,
      })
      if (!exchanged.ok) return { state: 'refused', code: exchanged.code }
      return persistTokens(input.serverName.trim(), resolvedClientId, metadata.tokenEndpoint, metadata.resource, exchanged.token, metadata.revocationEndpoint)
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'mcp-oauth-failed'
      const code = msg.startsWith('mcp-oauth-') ? msg : 'mcp-oauth-failed'
      return { state: 'refused', code }
    } finally {
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      await transport.closeListen()
    }
  }

  const refresh = async (input: {
    readonly serverName: string
    readonly url: string
    readonly clientId?: string
  }): Promise<McpWriteOutcome> => {
    const serverName = input.serverName.trim()
    const vault = readVault()
    const stored = vault[serverName]
    if (stored === undefined) return { state: 'refused', code: 'mcp-oauth-refresh-missing' }
    const canonical = canonicalMcpResourceUri(input.url)
    const resource = canonical ?? stored.resource
    const policy = endpointPolicyForResource(resource)
    if (policy === null || !isAllowedEndpointUrl(stored.tokenEndpoint, policy)) {
      return { state: 'refused', code: 'mcp-oauth-url-invalid' }
    }
    const clientId = input.clientId?.trim() || stored.clientId
    const refreshed = await refreshMcpOAuthToken({
      tokenEndpoint: stored.tokenEndpoint,
      clientId,
      refreshToken: stored.refreshToken,
      resource,
      fetcher,
    })
    if (!refreshed.ok) return { state: 'refused', code: refreshed.code }
    return persistTokens(serverName, clientId, stored.tokenEndpoint, resource, refreshed.token, stored.revocationEndpoint)
  }

  const revoke = async (input: {
    readonly serverName: string
    readonly fetcher?: McpOAuthFetch
  }): Promise<McpOAuthRevokeOutcome> => {
    const serverName = input.serverName.trim()
    if (!SERVER_NAME_RE.test(serverName)) return { state: 'refused', code: 'mcp-name-invalid' }
    const refs = mcpOAuthCredentialNames(serverName)
    const vault = readVault()
    const stored = vault[serverName]

    // Local first: delete the sealed vault entry, then the Host credential refs. A later read
    // must fail even when the remote service is unreachable.
    if (stored !== undefined) {
      const next = { ...vault }
      delete next[serverName]
      writeAtomicBytes0600(vaultFile, sealer.seal({ schemaVersion: SCHEMA_VERSION, servers: next }))
    }
    let local: 'cleared' | 'vault-only' = 'vault-only'
    if (deps.unsetCredential !== undefined) {
      const accessCleared = await deps.unsetCredential(refs.accessRef)
      const refreshCleared = await deps.unsetCredential(refs.refreshRef)
      if (!accessCleared && !refreshCleared) return { state: 'refused', code: 'mcp-credential-unset-failed' }
      local = 'cleared'
    }

    if (stored?.revocationEndpoint === undefined) {
      return { state: 'revoked', remote: 'unavailable', local, code: 'remote-revoke-unavailable' }
    }
    const revokePolicy = endpointPolicyForResource(stored.resource)
    if (revokePolicy === null || !isAllowedEndpointUrl(stored.revocationEndpoint, revokePolicy)) {
      return { state: 'revoked', remote: 'unavailable', local, code: 'remote-revoke-unavailable' }
    }
    try {
      const response = await (input.fetcher ?? fetcher)(stored.revocationEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          token: stored.refreshToken,
          token_type_hint: 'refresh_token',
          client_id: stored.clientId,
        }).toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (!response.ok) return { state: 'revoked', remote: 'failed', local, code: 'remote-revoke-failed' }
      return { state: 'revoked', remote: 'revoked', local }
    } catch {
      return { state: 'revoked', remote: 'failed', local, code: 'remote-revoke-failed' }
    }
  }

  return { authorize, refresh, revoke }
}

export {
  authorizeLogtoPassthrough,
  buildLogtoSessionToken,
  createLogtoMcpPassthroughBroker,
  normalizeLogtoPassthroughDeclaration,
  parseAccessTokenClaims,
  type LogtoMcpPassthroughBroker,
  type LogtoMcpPassthroughDeps,
  type LogtoPassthroughDeclaration,
  type LogtoPassthroughGrant,
  type LogtoPassthroughResult,
  type LogtoSessionToken,
} from './logto-mcp-passthrough.js'
