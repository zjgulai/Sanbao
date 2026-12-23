import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  windows: [] as Array<{
    readonly options: Record<string, unknown>
    readonly webContents: {
      setWindowOpenHandler: ReturnType<typeof vi.fn>
      isDestroyed: () => boolean
      loadURL: ReturnType<typeof vi.fn>
      on: (event: string, listener: (...args: unknown[]) => void) => void
      emit: (event: string, ...args: unknown[]) => boolean
    } & Record<string, unknown>
    readonly once: ReturnType<typeof vi.fn>
    readonly isDestroyed: ReturnType<typeof vi.fn>
    readonly show: ReturnType<typeof vi.fn>
    readonly loadURL: ReturnType<typeof vi.fn>
  }>,
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    nativeTheme: { shouldUseDarkColors: false },
    Menu: {
      setApplicationMenu: vi.fn(),
      buildFromTemplate: vi.fn(() => ({ popup: vi.fn() })),
    },
    BrowserWindow: class {
      readonly options: Record<string, unknown>
      readonly webContents: Record<string, unknown>
      readonly once = vi.fn()
      readonly isDestroyed = vi.fn(() => false)
      readonly show = vi.fn()
      readonly loadURL = vi.fn(async () => undefined)
      constructor(options: Record<string, unknown> = {}) {
        this.options = options
        this.webContents = Object.assign(new EventEmitter(), {
          setWindowOpenHandler: vi.fn(),
          isDestroyed: () => false,
          loadURL: vi.fn(async () => undefined),
          mainFrame: { framesInSubtree: [{}] },
          focus: vi.fn(),
          sendInputEvent: vi.fn(),
        })
        electronMocks.windows.push(this as never)
      }
    },
  }
})

import { generateOidcKeys, signJws } from './fixtures/oidc-keys.js'
import { FramePolicy } from '../src/main/shell/frame-policy.js'
import {
  createIsolatedSageWindow,
  createSageWindow,
  isTrustedSageNavigationUrl,
  loadTrustedUrl,
} from '../src/main/shell/window.js'
import {
  RG_GATE_IDS,
  RG_REQUIRED_CORE_EVENTS,
  evaluateRgReplayGate,
  evaluateRgReplayStream,
  type RgGateId,
  type RgReplayBundle,
  type RgReplayEvent,
} from '../src/domain/matter-replay-gate.js'
import { verifyCompactJws } from '../src/security/oidc/jws.js'
import { verifyRefreshedIdToken } from '../src/security/oidc/refresh-continuity.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '../../..')
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR ?? resolve(HERE, '../../../../Sage-Native-soul/docs/contracts')
const SCHEMA_PATH = join(CONTRACTS_DIR, 'sage-matter-event-replay-v1.schema.json')
const FIXTURES_PATH = join(CONTRACTS_DIR, 'fixtures/matter-event-replay/contract.fixtures.json')
const schemaAvailable = existsSync(SCHEMA_PATH)
const fixturesAvailable = schemaAvailable && existsSync(FIXTURES_PATH)

const NOW = 1_800_000_000
const ISSUER = 'https://auth.sagegogo.com/oidc'
const CLIENT = 'client-a'

describe('Wave H2 slice B: OIDC JWK use/key_ops and bidirectional audience set equality', () => {
  it('accepts unannotated legitimate keys and declared sig/verify keys, and rejects non-verify declarations', async () => {
    const keys = await generateOidcKeys()
    const token = signJws(keys, 'test-rsa', 'RS256', {}, { sub: 'user-1' })
    const baseKey = keys.jwks.keys[0]!

    const withoutUse = { ...baseKey }
    delete (withoutUse as Record<string, unknown>).use
    expect(verifyCompactJws({ untrustedToken: token, jwks: { keys: [withoutUse] }, acceptedAlgs: ['RS256'] }).ok).toBe(true)

    expect(verifyCompactJws({
      untrustedToken: token,
      jwks: { keys: [{ ...baseKey, use: 'sig', key_ops: ['verify'] }] },
      acceptedAlgs: ['RS256'],
    }).ok).toBe(true)

    const onlyKeyOps = { ...withoutUse, key_ops: ['verify'] }
    expect(verifyCompactJws({ untrustedToken: token, jwks: { keys: [onlyKeyOps] }, acceptedAlgs: ['RS256'] }).ok).toBe(true)

    const badKeys: Array<Record<string, unknown>> = [
      { ...baseKey, use: 'enc' },
      { ...baseKey, use: 123 },
      { ...baseKey, use: 'sig', key_ops: ['encrypt'] },
      { ...baseKey, use: 'sig', key_ops: ['sign'] },
      { ...baseKey, use: 'sig', key_ops: [] },
      { ...baseKey, use: 'sig', key_ops: 'verify' },
      { ...baseKey, use: 'sig', key_ops: ['verify', 1] },
      { ...baseKey, use: 'sig', key_ops: null },
      { ...baseKey, use: 'enc', key_ops: ['verify'] },
    ]
    for (const jwk of badKeys) {
      expect(verifyCompactJws({ untrustedToken: token, jwks: { keys: [jwk] }, acceptedAlgs: ['RS256'] }))
        .toEqual({ ok: false, reason: 'key-type-mismatch' })
    }

    // EC keys with undeclared metadata also stay compatible.
    const esToken = signJws(keys, 'test-ec', 'ES256', {}, { sub: 'user-1' })
    const ec = { ...keys.jwks.keys[1]! }
    delete (ec as Record<string, unknown>).use
    expect(verifyCompactJws({ untrustedToken: esToken, jwks: { keys: [ec] }, acceptedAlgs: ['ES256'] }).ok).toBe(true)
  })

  it('compares refreshed ID-token audiences as sets in both directions (duplicate bypass rejected)', async () => {
    const keys = await generateOidcKeys()
    const previous = {
      subject: 'subject-1',
      audience: [CLIENT, 'client-b'],
      authorizedParty: CLIENT,
      authenticatedAt: NOW - 1000,
      nonce: 'nonce-1',
    } as const
    const baseClaims = {
      iss: ISSUER,
      sub: 'subject-1',
      azp: CLIENT,
      exp: NOW + 600,
      iat: NOW,
      auth_time: NOW - 1000,
      nonce: 'nonce-1',
    }
    const verify = (aud: string | string[], prev = previous) => verifyRefreshedIdToken({
      untrustedToken: signJws(keys, 'test-rsa', 'RS256', {}, { ...baseClaims, aud }),
      jwks: keys.jwks,
      expectedIssuer: ISSUER,
      clientId: CLIENT,
      now: NOW,
      clockSkewSeconds: 60,
      previous: prev,
    })

    // Order-insensitive set equality passes.
    expect(verify(['client-b', CLIENT]).ok).toBe(true)

    // Previous had two distinct audiences, refreshed token repeats one twice: old length check
    // passed because both arrays had length 2 while Set(refreshed) only contained CLIENT.
    expect(verify([CLIENT, CLIENT])).toEqual({ ok: false, reason: 'continuity-mismatch' })

    // Reverse direction: previous has duplicates, refreshed has the real second audience.
    expect(verify([CLIENT, 'client-b'], { ...previous, audience: [CLIENT, CLIENT] }))
      .toEqual({ ok: false, reason: 'continuity-mismatch' })

    // Same length, different member, and shorter subset all fail closed.
    expect(verify([CLIENT, 'client-c'])).toEqual({ ok: false, reason: 'continuity-mismatch' })
    expect(verify([CLIENT])).toEqual({ ok: false, reason: 'continuity-mismatch' })
  })
})

describe('Wave H2 slice B: privileged window navigation URL parse failure fails closed', () => {
  it('validates dsh-app URLs and rejects malformed or foreign schemes', () => {
    expect(isTrustedSageNavigationUrl('dsh-app://app/index.html')).toBe(true)
    expect(isTrustedSageNavigationUrl('https://evil.example/')).toBe(false)
    expect(isTrustedSageNavigationUrl('javascript:alert(1)')).toBe(false)
    expect(isTrustedSageNavigationUrl('http://[::1')).toBe(false)
    expect(isTrustedSageNavigationUrl('::::')).toBe(false)
    expect(isTrustedSageNavigationUrl('')).toBe(false)
  })

  it('createSageWindow will-navigate prevents malformed URL parse failures instead of throwing open', () => {
    const policy = new FramePolicy()
    const window = createSageWindow(policy)
    const contents = window.webContents
    const listeners = (contents as unknown as { listeners: (event: string) => Array<(event: { preventDefault: () => void }, url: string) => void> })
      .listeners('will-navigate')
    expect(listeners.length).toBeGreaterThan(0)
    const onChange = listeners[0]!

    for (const url of ['http://[::1', '::::', 'not a url']) {
      const preventDefault = vi.fn()
      expect(() => { onChange({ preventDefault }, url) }).not.toThrow()
      expect(preventDefault, url).toHaveBeenCalledTimes(1)
    }

    const foreignPrevent = vi.fn()
    onChange({ preventDefault: foreignPrevent }, 'https://evil.example/')
    expect(foreignPrevent).toHaveBeenCalledTimes(1)

    const trustedPrevent = vi.fn()
    onChange({ preventDefault: trustedPrevent }, 'dsh-app://app/index.html')
    expect(trustedPrevent).not.toHaveBeenCalled()
  })

  it('createIsolatedSageWindow fails closed when allowNavigation throws on malformed URLs', () => {
    const parent = createSageWindow(new FramePolicy())
    const isolated = createIsolatedSageWindow({
      parent,
      width: 800,
      height: 600,
      minWidth: 400,
      minHeight: 300,
      allowNavigation: (url) => new URL(url).protocol === 'dsh-app:',
    })
    const listeners = (isolated.webContents as unknown as {
      listeners: (event: string) => Array<(event: { preventDefault: () => void }, url: string) => void>
    }).listeners('will-navigate')
    const onNavigate = listeners[0]!

    const malformedPrevent = vi.fn()
    expect(() => { onNavigate({ preventDefault: malformedPrevent }, 'http://[::1') }).not.toThrow()
    expect(malformedPrevent).toHaveBeenCalledTimes(1)

    const trustedPrevent = vi.fn()
    onNavigate({ preventDefault: trustedPrevent }, 'dsh-app://app/isolated.html')
    expect(trustedPrevent).not.toHaveBeenCalled()
  })

  it('loadTrustedUrl records main-owned intent and loads the URL', async () => {
    const policy = new FramePolicy()
    const window = createSageWindow(policy)
    await loadTrustedUrl(window, policy, 'dsh-app://app/index.html')
    expect(window.loadURL).toHaveBeenCalledWith('dsh-app://app/index.html')
    expect(policy.onNavigationWill({ isMainFrame: true, isSameDocument: false, url: 'dsh-app://app/index.html' }).preventDefault).toBe(false)
  })
})

const GOVERNANCE_EVENTS = new Set([
  'case-stage-transitioned',
  'runtime-gate-7d-evaluated',
  'independent-review-completed',
  'risk-acceptance-signed',
  'external-side-effect-committed',
  'compensation-or-rollback-recorded',
  'authority-revoked-or-halted',
  'settlement-reconciled',
  'competency-evidence-appended',
])

function makeEvent(index: number, eventType: string): RgReplayEvent {
  return {
    stream_version: index + 1,
    event_id: `ev-${index + 1}-${eventType}`,
    event_layer: GOVERNANCE_EVENTS.has(eventType) ? 'case_and_governance' : 'matter_core',
    event_type: eventType,
    occurred_at: '2026-12-23T00:00:00Z',
    payload: {},
    payload_sha256: '0'.repeat(64),
  }
}

function makeBundle(gateId: RgGateId, eventTypes: readonly string[]): RgReplayBundle {
  return {
    schema_version: '1.0',
    gate_id: gateId,
    bundle_id: `wave-h2-${gateId}`,
    matter_ref: 'M-101',
    events: eventTypes.map((eventType, index) => makeEvent(index, eventType)),
  }
}

function validEventTypes(gateId: RgGateId): string[] {
  const core = [...RG_REQUIRED_CORE_EVENTS[gateId]]
  if (gateId === 'RG-06') core.push('settlement-reconciled')
  return core
}

describe('Wave H2 slice B: RG-01..RG-07 replay gate required core events and empty-stream closure', () => {
  it('passes a minimal stream that satisfies the gate required core events', () => {
    for (const gateId of RG_GATE_IDS) {
      const evaluation = evaluateRgReplayGate(makeBundle(gateId, validEventTypes(gateId)))
      expect(evaluation, gateId).toEqual({
        gate_id: gateId,
        bundle_id: `wave-h2-${gateId}`,
        status: 'passed',
        blocking_error_code: null,
      })
    }
  })

  it('fails closed on empty or missing event streams for every RG gate', () => {
    for (const gateId of RG_GATE_IDS) {
      const empty = evaluateRgReplayGate({ ...makeBundle(gateId, []), events: [] })
      expect(empty.status, gateId).toBe('blocked')
      expect(empty.blocking_error_code, gateId).toBe('invalid-envelope')

      const missing = evaluateRgReplayGate({ ...makeBundle(gateId, []), events: undefined } as unknown as RgReplayBundle)
      expect(missing.status, gateId).toBe('blocked')
      expect(missing.blocking_error_code, gateId).toBe('invalid-envelope')
    }
  })

  it('fails closed when any schema-required core event is missing for each gate', () => {
    for (const gateId of RG_GATE_IDS) {
      const required = RG_REQUIRED_CORE_EVENTS[gateId]
      for (const missingType of required) {
        const remaining = validEventTypes(gateId).filter((eventType) => eventType !== missingType)
        const evaluation = evaluateRgReplayGate(makeBundle(gateId, remaining))
        expect(evaluation.status, `${gateId} missing ${missingType}`).toBe('blocked')
        const expected = gateId === 'RG-01' && missingType === 'matter-outcome-reviewed'
          ? 'work-order-conflated-as-matter-outcome'
          : 'semantic-replay-failed'
        expect(evaluation.blocking_error_code, `${gateId} missing ${missingType}`).toBe(expected)
      }
    }
  })

  it('fails closed on unknown gate ids and malformed event envelopes', () => {
    const unknownGate = evaluateRgReplayGate({
      ...makeBundle('RG-01', validEventTypes('RG-01')),
      gate_id: 'RG-99',
    })
    expect(unknownGate).toMatchObject({ status: 'blocked', blocking_error_code: 'invalid-envelope' })

    const unknownDirect = evaluateRgReplayStream({
      ...makeBundle('RG-01', validEventTypes('RG-01')),
      gate_id: 'RT-01',
    })
    expect(unknownDirect).toBe('invalid-envelope')

    const malformed = evaluateRgReplayStream({
      ...makeBundle('RG-01', validEventTypes('RG-01')),
      events: [null as unknown as RgReplayEvent],
    })
    expect(malformed).toBe('invalid-envelope')
  })

  it.skipIf(!schemaAvailable)('matches the pinned first-hand schema required_core_events', () => {
    const schemaBytes = readFileSync(SCHEMA_PATH)
    const schemaHash = createHash('sha256').update(schemaBytes).digest('hex')
    const pin = JSON.parse(readFileSync(join(REPO_ROOT, 'contracts-pin.json'), 'utf8')) as {
      readonly contracts: ReadonlyArray<{ readonly file: string; readonly sha256: string }>
    }
    const pinned = pin.contracts.find((entry) => entry.file === 'docs/contracts/sage-matter-event-replay-v1.schema.json')
    expect(pinned?.sha256).toBe(schemaHash)

    const schema = JSON.parse(schemaBytes.toString('utf8')) as {
      readonly replay_gates: ReadonlyArray<{ readonly gate_id: RgGateId; readonly required_core_events: readonly string[] }>
    }
    expect(schema.replay_gates.map((gate) => gate.gate_id)).toEqual([...RG_GATE_IDS])
    for (const gate of schema.replay_gates) {
      expect(RG_REQUIRED_CORE_EVENTS[gate.gate_id], gate.gate_id).toEqual(gate.required_core_events)
    }
  })

  it.skipIf(!fixturesAvailable)('passes all pinned golden RG-01..RG-07 bundles', () => {
    const fixtures = JSON.parse(readFileSync(FIXTURES_PATH, 'utf8')) as {
      readonly rg_gate_bundles: { readonly valid_gate_replays: readonly RgReplayBundle[] }
    }
    for (const bundle of fixtures.rg_gate_bundles.valid_gate_replays) {
      expect(evaluateRgReplayGate(bundle), bundle.bundle_id).toEqual({
        gate_id: bundle.gate_id,
        bundle_id: bundle.bundle_id,
        status: 'passed',
        blocking_error_code: null,
      })
    }
  })
})
