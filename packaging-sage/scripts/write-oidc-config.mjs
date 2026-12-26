/** Write the packaged (non-secret) OIDC config into Contents/Resources.
 * Production packaging must pass all required SAGE_OIDC_* values; missing values abort
 * the package instead of producing an app that silently cannot sign in. */
import { writeFileSync } from 'node:fs'

export const DEFAULT_PACKAGED_OIDC_SCOPES =
  'openid profile email phone offline_access urn:logto:scope:organizations desktop.commerce.read desktop.store'
export const REQUIRED_RESOURCE_SCOPES = Object.freeze(['desktop.commerce.read', 'desktop.store'])

export function packagedOidcScopesIssue(scopes) {
  if (typeof scopes !== 'string' || scopes.trim() === '') return 'missing packaged OIDC value: SAGE_OIDC_SCOPES'
  const granted = new Set(scopes.trim().split(/\s+/))
  const missing = REQUIRED_RESOURCE_SCOPES.filter((scope) => !granted.has(scope))
  return missing.length === 0 ? null : `packaged OIDC scopes missing: ${missing.join(', ')}`
}

function writePackagedOidcConfig(output, env = process.env) {
  const required = ['SAGE_OIDC_ISSUER', 'SAGE_OIDC_CLIENT_ID', 'SAGE_OIDC_REDIRECT_URI', 'SAGE_OIDC_RESOURCE']
  const values = {}
  for (const key of [...required, 'SAGE_OIDC_LOGIN_TIMEOUT_MS']) {
    const value = env[key]
    if (value === undefined || value === '') {
      if (required.includes(key)) throw new Error('missing packaged OIDC value: ' + key)
      continue
    }
    values[key] = value
  }
  values.SAGE_OIDC_SCOPES = env.SAGE_OIDC_SCOPES?.trim() || DEFAULT_PACKAGED_OIDC_SCOPES
  const scopeIssue = packagedOidcScopesIssue(values.SAGE_OIDC_SCOPES)
  if (scopeIssue !== null) throw new Error(scopeIssue)
  writeFileSync(output, JSON.stringify(values, null, 2) + '\n', { mode: 0o644 })
  process.stdout.write('oidc config written: ' + output + '\n')
}

if (process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const output = process.argv[2]
  if (!output) throw new Error('usage: write-oidc-config.mjs <output.json>')
  writePackagedOidcConfig(output)
}
