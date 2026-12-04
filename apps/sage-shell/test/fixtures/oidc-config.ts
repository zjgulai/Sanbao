import type { OidcConfig } from '../../src/main/authority/oidc-config.js'

/** Test-only deployment values. Production values come from SAGE_OIDC_* env. */
export const OIDC_ISSUER = 'https://idp.test/oidc'
export const OIDC_CLIENT_ID = 'test-client'
export const OIDC_REDIRECT_URI = 'http://127.0.0.1:3000/callback'
export const OIDC_SCOPES = 'openid profile offline_access'
export const OIDC_RESOURCE = 'https://api.test'
export const OIDC_LOOPBACK_PORT = 3000
export const OIDC_LOGIN_TIMEOUT_MS = 5 * 60_000

export const TEST_OIDC_CONFIG: OidcConfig = {
  issuer: OIDC_ISSUER,
  clientId: OIDC_CLIENT_ID,
  redirectUri: OIDC_REDIRECT_URI,
  scopes: OIDC_SCOPES,
  resource: OIDC_RESOURCE,
  discoveryUrl: OIDC_ISSUER + '/.well-known/openid-configuration',
  authorizationEndpoint: OIDC_ISSUER + '/auth',
  tokenEndpoint: OIDC_ISSUER + '/token',
  jwksUri: OIDC_ISSUER + '/jwks',
  revocationEndpoint: OIDC_ISSUER + '/token/revocation',
  loopbackPort: OIDC_LOOPBACK_PORT,
  loginTimeoutMs: OIDC_LOGIN_TIMEOUT_MS,
}
