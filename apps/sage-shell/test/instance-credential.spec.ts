/**
 * ADR-0334: the instance credential surface — the main-owned port over the host bridge plus
 * the `/.sage/credentials` route grammar. The acceptance lines that live here: a signed-out
 * app answers the identity refusal without any bridge call; a non-allowlisted name never
 * reaches the bridge; describe carries presence/source only; a set crosses exactly once and
 * the secret never appears in any outcome; malformed bodies stop at 400 before the port.
 */
import { describe, expect, it, vi } from 'vitest'

import { createCredentialResolver, createCredentials } from '../src/main/authority/instance-credential.js'
import { createMainSealedCredentialWiring, createSealedCredentialStore } from '../src/main/authority/sealed-credential-store.js'
import { resolveBridgeCall } from '../src/host/bridge-endpoints.js'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import type { CredentialOutcome } from '../src/appservice/contracts.js'

const SECRET = 'sk-instance-credential-0123456789'

function signedIn(): { identitySession: () => { readonly sessionRef: string } | null } {
  return { identitySession: () => ({ sessionRef: 'session:test' }) }
}

describe('ADR-0334: the instance credential port', () => {
  it('refuses a signed-out session by name without any bridge call', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { configured: false, writable: true } }))
    const port = createCredentials(callBridge, () => null)
    const describeOutcome: CredentialOutcome = await port({ action: 'describe', name: 'DEEPSEEK_API_KEY' })
    const setOutcome: CredentialOutcome = await port({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET })
    // Batch 2 instrument: the object is the bridge call count, not the result shape.
    expect(callBridge).toHaveBeenCalledTimes(0)
    expect(describeOutcome).toEqual({ state: 'refused', code: 'credential-identity-unavailable', retryable: true })
    expect(setOutcome).toEqual({ state: 'refused', code: 'credential-identity-unavailable', retryable: true })
  })

  it('forwards any grammar-valid name to the host — the semantic allowlist lives there (018 close-out)', async () => {
    // The fixed-name gate that used to live here made declared refs unreachable: the host is
    // the only place that can read the saved configuration and answer the name allowlist.
    const callBridge = vi.fn(async () => ({ ok: false, code: 'bridge-credential-name-refused' }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    await expect(port({ action: 'describe', name: 'ANTHROPIC_API_KEY' })).resolves.toEqual({
      state: 'refused', code: 'bridge-credential-name-refused', retryable: true,
    })
    expect(callBridge).toHaveBeenCalledWith('credentials/describe', [{ name: 'ANTHROPIC_API_KEY' }])
  })

  it('describes the allowlisted credential as presence/source/writability only', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { configured: true, source: 'file', writable: true } }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    await expect(port({ action: 'describe', name: 'DEEPSEEK_API_KEY' })).resolves.toEqual({
      state: 'read',
      entries: [{ name: 'DEEPSEEK_API_KEY', configured: true, source: 'file', writable: true }],
    })
    expect(callBridge).toHaveBeenCalledWith('credentials/describe', [{ name: 'DEEPSEEK_API_KEY' }])
  })

  it('reports an unconfigured credential without inventing a source', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { configured: false, writable: true } }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    await expect(port({ action: 'describe', name: 'DEEPSEEK_API_KEY' })).resolves.toEqual({
      state: 'read',
      entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
    })
  })

  it('passes a bridge refusal through as a typed refusal', async () => {
    const callBridge = vi.fn(async () => ({ ok: false, code: 'bridge-credential-readonly-source' }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    await expect(port({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET })).resolves.toEqual({
      state: 'refused', code: 'bridge-credential-readonly-source', retryable: true,
    })
  })

  it('maps a rejected bridge call to its named code instead of a blanket failure', async () => {
    const rejecting = vi.fn(async () => { throw { code: 'bridge-provider-unavailable' } })
    const port = createCredentials(rejecting, signedIn().identitySession)
    await expect(port({ action: 'describe', name: 'DEEPSEEK_API_KEY' })).resolves.toEqual({
      state: 'refused', code: 'bridge-provider-unavailable', retryable: true,
    })
    const opaque = createCredentials(async () => { throw new Error('socket gone') }, signedIn().identitySession)
    await expect(opaque({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET })).resolves.toEqual({
      state: 'refused', code: 'bridge-unreachable', retryable: true,
    })
  })

  it('sends the value once and never lets it into the outcome', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { saved: true } }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    const outcome = await port({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET })
    expect(outcome).toEqual({ state: 'saved', name: 'DEEPSEEK_API_KEY' })
    expect(callBridge).toHaveBeenCalledWith('credentials/set', [{ name: 'DEEPSEEK_API_KEY', value: SECRET }])
    expect(JSON.stringify(outcome)).not.toContain(SECRET)
  })

  it('unsets through the bridge and answers the typed removal', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { removed: true } }))
    const port = createCredentials(callBridge, signedIn().identitySession)
    await expect(port({ action: 'unset', name: 'DEEPSEEK_API_KEY' })).resolves.toEqual({ state: 'removed', name: 'DEEPSEEK_API_KEY' })
    expect(callBridge).toHaveBeenCalledWith('credentials/unset', [{ name: 'DEEPSEEK_API_KEY' }])
  })

  it('refuses an unrecognised bridge answer instead of guessing', async () => {
    const port = createCredentials(async () => 'not-an-answer', signedIn().identitySession)
    await expect(port({ action: 'describe', name: 'DEEPSEEK_API_KEY' })).resolves.toEqual({
      state: 'refused', code: 'bridge-answer-unrecognised', retryable: true,
    })
  })
})

describe('ADR-0334: the /.sage/credentials route', () => {
  const outcomes: CredentialOutcome[] = []
  const providers = createUnavailableFirstService(null, {
    credentials: async (request) => {
      if (request.action === 'describe') {
        outcomes.push({ state: 'read', entries: [{ name: request.name, configured: false, source: null, writable: true }] })
      } else if (request.action === 'unset') {
        outcomes.push({ state: 'removed', name: request.name })
      } else {
        outcomes.push({ state: 'saved', name: request.name })
      }
      return outcomes[outcomes.length - 1]!
    },
  })

  const post = (body: string, target = providers) => handleSageServiceRequest(
    new Request('dsh-app://app/.sage/credentials', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
    { callerBinding: { correlation: 'c-034' }, providers: target } as never,
  )

  it('describes through the port and answers the typed read', async () => {
    outcomes.length = 0
    const response = await post(JSON.stringify({ action: 'describe', name: 'DEEPSEEK_API_KEY' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      state: 'read', entries: [{ name: 'DEEPSEEK_API_KEY', configured: false, source: null, writable: true }],
    })
  })

  it('accepts a set and the response never carries the value', async () => {
    outcomes.length = 0
    const response = await post(JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET }))
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({ state: 'saved', name: 'DEEPSEEK_API_KEY' })
    expect(text).not.toContain(SECRET)
  })

  it('accepts an unset and answers the typed removal', async () => {
    outcomes.length = 0
    const response = await post(JSON.stringify({ action: 'unset', name: 'DEEPSEEK_API_KEY' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'removed', name: 'DEEPSEEK_API_KEY' })
  })

  it('stops malformed bodies at 400 before the port', async () => {
    outcomes.length = 0
    for (const body of [
      'not json', '{}', '[]',
      JSON.stringify({ action: 'describe', name: 'deepseek_api_key' }),
      JSON.stringify({ action: 'describe', name: '1KEY' }),
      JSON.stringify({ action: 'describe', name: '' }),
      JSON.stringify({ action: 'describe', name: 'A'.repeat(129) }),
      JSON.stringify({ action: 'describe', name: 'DEEPSEEK_API_KEY', value: SECRET }),
      JSON.stringify({ action: 'describe', name: 'DEEPSEEK_API_KEY', extra: 1 }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY' }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: 'short' }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: ` ${SECRET}` }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: `has\u0000control` }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: 'x'.repeat(513) }),
      JSON.stringify({ action: 'set', name: 'DEEPSEEK_API_KEY', value: 42 }),
    ]) {
      const response = await post(body)
      expect(response.status, body).toBe(400)
      expect(await response.json()).toMatchObject({ code: 'invalid-credential-request' })
    }
    expect(outcomes).toHaveLength(0)
  })

  it('refuses wrong methods and content types at the transport layer', async () => {
    const get = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/credentials', { method: 'GET' }),
      { callerBinding: { correlation: 'c-034' }, providers } as never,
    )
    expect(get.status).toBe(405)
    expect(get.headers.get('allow')).toBe('POST')
    const wrongType = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/credentials', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }),
      { callerBinding: { correlation: 'c-034' }, providers } as never,
    )
    expect(wrongType.status).toBe(415)
  })

  it('answers the composition default when no credential port is wired', async () => {
    const bare = createUnavailableFirstService(null, {})
    const response = await post(JSON.stringify({ action: 'describe', name: 'DEEPSEEK_API_KEY' }), bare)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'refused', code: 'credentials-unavailable', retryable: true })
  })
})

describe('ADR-0515: the platform credential resolver', () => {
  it('refuses a signed-out session by name without any bridge call', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { value: 'x' } }))
    const resolve = createCredentialResolver(callBridge, () => null)
    await expect(resolve('FEISHU_APP_CREDENTIAL')).resolves.toEqual({ state: 'refused', code: 'credential-identity-unavailable' })
    expect(callBridge).toHaveBeenCalledTimes(0)
  })

  it('refuses every non-platform name locally — DEEPSEEK_API_KEY never reaches the bridge', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { value: 'x' } }))
    const resolve = createCredentialResolver(callBridge, signedIn().identitySession)
    for (const name of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'feishu_app_credential']) {
      await expect(resolve(name)).resolves.toEqual({ state: 'refused', code: 'credential-name-refused' })
    }
    expect(callBridge).toHaveBeenCalledTimes(0)
  })

  it('resolves a platform name and returns the value to the caller frame only', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { value: SECRET, source: 'file' } }))
    const resolve = createCredentialResolver(callBridge, signedIn().identitySession)
    await expect(resolve('FEISHU_APP_CREDENTIAL')).resolves.toEqual({ state: 'resolved', value: SECRET })
    await expect(resolve('WECOM_APP_CREDENTIAL')).resolves.toEqual({ state: 'resolved', value: SECRET })
    expect(callBridge).toHaveBeenNthCalledWith(1, 'credentials/resolve', [{ name: 'FEISHU_APP_CREDENTIAL' }])
    expect(callBridge).toHaveBeenNthCalledWith(2, 'credentials/resolve', [{ name: 'WECOM_APP_CREDENTIAL' }])
  })

  it('passes a bridge refusal through by name', async () => {
    const callBridge = vi.fn(async () => ({ ok: false, code: 'bridge-credential-not-configured' }))
    const resolve = createCredentialResolver(callBridge, signedIn().identitySession)
    await expect(resolve('FEISHU_APP_CREDENTIAL')).resolves.toEqual({ state: 'refused', code: 'bridge-credential-not-configured' })
  })

  it('names a malformed resolved payload instead of passing a non-string value', async () => {
    const callBridge = vi.fn(async () => ({ ok: true, result: { value: 42 } }))
    const resolve = createCredentialResolver(callBridge, signedIn().identitySession)
    await expect(resolve('FEISHU_APP_CREDENTIAL')).resolves.toEqual({ state: 'refused', code: 'credential-value-malformed' })
  })
})

describe('safeStorage sealed instance credentials + .credentials.yaml scrubbing', () => {
  const xorCipher = {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(Buffer.from(plain, 'utf8').map((b) => b ^ 0x5a)),
    decryptString: (buf: Buffer) => Buffer.from(buf.map((b) => b ^ 0x5a)).toString('utf8'),
  }

  function makeHostCtx() {
    const diskStore = new Map<string, string>()
    const credService = {
      describe: async (ref: unknown) => diskStore.has(String(ref))
        ? { configured: true, source: 'file', writable: true }
        : { configured: false, source: null, writable: true },
      resolve: async (ref: unknown) => {
        const val = diskStore.get(String(ref))
        return val === undefined ? undefined : { value: val, source: 'file' }
      },
      set: async (ref: unknown, val: string) => { diskStore.set(String(ref), val) },
      unset: async (ref: unknown) => { diskStore.delete(String(ref)) },
    }
    return {
      diskStore,
      ctx: {
        get: (name: string) => (name === 'credentials' ? credService : undefined),
      },
    }
  }

  it('seals DEEPSEEK_API_KEY at 0600, hydrates in-memory host overlay, and scrubs harness .credentials.yaml', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-sealed-creds-'))
    const harnessHome = join(root, 'harness')
    mkdirSync(harnessHome, { recursive: true })
    const legacyYamlPath = join(harnessHome, '.credentials.yaml')
    const legacyKey = 'sk-legacy-plaintext-12345678'
    writeFileSync(legacyYamlPath, `DEEPSEEK_API_KEY: "${legacyKey}"\nOTHER_NOTE: keep-me-only-if-unsealed\n`, 'utf8')

    try {
      const { ctx, diskStore } = makeHostCtx()
      const callBridge = (ep: string, payload: readonly unknown[] = []) =>
        resolveBridgeCall(ctx as never, ep, payload)
      const wiring = createMainSealedCredentialWiring({
        sageRoot: root,
        harnessHome,
        cipher: xorCipher,
        callBridge,
        identitySession: signedIn().identitySession,
      })

      const boot = await wiring.hydrateHostOnBoot()
      expect(boot.migrated).toBeGreaterThanOrEqual(1)
      expect(boot.scrubbed).toBeGreaterThanOrEqual(1)

      const yamlAfterBoot = readFileSync(legacyYamlPath, 'utf8')
      expect(yamlAfterBoot).not.toContain(legacyKey)
      expect(yamlAfterBoot).not.toContain('DEEPSEEK_API_KEY')
      expect(existsSync(wiring.sealedStore.filePath)).toBe(true)
      expect(statSync(wiring.sealedStore.filePath).mode & 0o777).toBe(0o600)
      expect(readFileSync(wiring.sealedStore.filePath, 'utf8')).not.toContain(legacyKey)

      // Host credentials describe/resolve see hydrated secret from memory without plaintext on .credentials.yaml
      const credProvider = ctx.get('credentials') as { describe: (r: unknown) => Promise<unknown>; resolve: (r: unknown) => Promise<unknown> }
      await expect(credProvider.describe('DEEPSEEK_API_KEY')).resolves.toEqual({ configured: true, source: 'file', writable: true })
      await expect(credProvider.resolve('DEEPSEEK_API_KEY')).resolves.toEqual({ value: legacyKey, source: 'file' })

      // Saving a new value via credentialsPort seals it cleanly without touching diskStore (.credentials.yaml)
      const updatedKey = 'sk-updated-sealed-secret-9999'
      await expect(wiring.credentialsPort({ action: 'set', name: 'DEEPSEEK_API_KEY', value: updatedKey }))
        .resolves.toEqual({ state: 'saved', name: 'DEEPSEEK_API_KEY' })
      expect(diskStore.size).toBe(0)
      expect(wiring.sealedStore.getSecret('DEEPSEEK_API_KEY')).toBe(updatedKey)
      expect(readFileSync(wiring.sealedStore.filePath, 'utf8')).not.toContain(updatedKey)
      await expect(credProvider.resolve('DEEPSEEK_API_KEY')).resolves.toEqual({ value: updatedKey, source: 'file' })

      // Unset removes from both sealed vault and memory overlay
      await expect(wiring.credentialsPort({ action: 'unset', name: 'DEEPSEEK_API_KEY' }))
        .resolves.toEqual({ state: 'removed', name: 'DEEPSEEK_API_KEY' })
      expect(wiring.sealedStore.getSecret('DEEPSEEK_API_KEY')).toBeNull()
      await expect(credProvider.describe('DEEPSEEK_API_KEY')).resolves.toEqual({ configured: false, source: null, writable: true })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fails closed with safe-storage-unavailable when sealedStore is wired and safeStorage is unavailable (zero plaintext fallback)', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-unsealed-fallback-'))
    const callBridge = vi.fn(async () => ({ ok: true, result: { saved: true } }))
    try {
      const store = createSealedCredentialStore({
        sageRoot: root,
        cipher: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' },
      })
      const port = createCredentials(callBridge, signedIn().identitySession, { sealedStore: store })
      await expect(port({ action: 'set', name: 'DEEPSEEK_API_KEY', value: SECRET }))
        .resolves.toEqual({ state: 'refused', code: 'safe-storage-unavailable', retryable: false })
      expect(callBridge).not.toHaveBeenCalledWith('credentials/set', expect.anything())
      expect(existsSync(store.filePath)).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
