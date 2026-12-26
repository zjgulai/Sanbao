import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { DEFAULT_PACKAGED_OIDC_SCOPES, packagedOidcScopesIssue, REQUIRED_RESOURCE_SCOPES } from '../scripts/write-oidc-config.mjs'

const SCRIPT = new URL('../scripts/write-oidc-config.mjs', import.meta.url).pathname
const BASE_ENV = {
  SAGE_OIDC_ISSUER: 'https://auth.example.test/oidc',
  SAGE_OIDC_CLIENT_ID: 'desktop-client',
  SAGE_OIDC_REDIRECT_URI: 'http://127.0.0.1:3000/callback',
  SAGE_OIDC_RESOURCE: 'https://api.example.test',
  SAGE_OIDC_SCOPES: 'openid profile desktop.commerce.read desktop.store offline_access',
}

test('required resource scopes include commerce and store', () => {
  assert.deepEqual([...REQUIRED_RESOURCE_SCOPES], ['desktop.commerce.read', 'desktop.store'])
})

test('scope validation accepts commerce and store together', () => {
  assert.equal(packagedOidcScopesIssue(BASE_ENV.SAGE_OIDC_SCOPES), null)
})

test('scope validation rejects commerce-only or store-only scopes', () => {
  assert.match(packagedOidcScopesIssue('openid profile desktop.commerce.read offline_access'), /desktop\.store/)
  assert.match(packagedOidcScopesIssue('openid profile desktop.store offline_access'), /desktop\.commerce\.read/)
  assert.match(packagedOidcScopesIssue(undefined), /SAGE_OIDC_SCOPES/)
})

test('write-oidc-config writes both resource scopes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-oidc-write-'))
  try {
    const output = join(dir, 'oidc-config.json')
    const result = spawnSync(process.execPath, [SCRIPT, output], {
      env: { ...process.env, ...BASE_ENV },
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    const written = JSON.parse(readFileSync(output, 'utf8'))
    assert.equal(written.SAGE_OIDC_SCOPES, BASE_ENV.SAGE_OIDC_SCOPES)
    assert.equal(packagedOidcScopesIssue(written.SAGE_OIDC_SCOPES), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('write-oidc-config fails closed on a missing Store scope', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-oidc-write-'))
  try {
    const output = join(dir, 'oidc-config.json')
    const result = spawnSync(process.execPath, [SCRIPT, output], {
      env: { ...process.env, ...BASE_ENV, SAGE_OIDC_SCOPES: 'openid profile desktop.commerce.read offline_access' },
      encoding: 'utf8',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /desktop\.store/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('default packaged OIDC scopes include email, phone, commerce and store', () => {
  const scopes = DEFAULT_PACKAGED_OIDC_SCOPES.split(/\s+/)
  assert.ok(scopes.includes('email'))
  assert.ok(scopes.includes('phone'))
  assert.ok(scopes.includes('desktop.commerce.read'))
  assert.ok(scopes.includes('desktop.store'))
  assert.equal(packagedOidcScopesIssue(DEFAULT_PACKAGED_OIDC_SCOPES), null)

  const dir = mkdtempSync(join(tmpdir(), 'sage-oidc-default-'))
  try {
    const output = join(dir, 'oidc-config.json')
    const { SAGE_OIDC_SCOPES: _omitted, ...envWithoutScopes } = { ...process.env, ...BASE_ENV }
    const result = spawnSync(process.execPath, [SCRIPT, output], {
      env: envWithoutScopes,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    const written = JSON.parse(readFileSync(output, 'utf8'))
    assert.equal(written.SAGE_OIDC_SCOPES, DEFAULT_PACKAGED_OIDC_SCOPES)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
