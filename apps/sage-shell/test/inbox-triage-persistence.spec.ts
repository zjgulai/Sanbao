/**
 * ADR-0709 (RT-028): inbox triage persistence reuses the existing `/.sage/settings` uiSession
 * family and stores each owner's `ignoredIds`/`handledIds` in the sealed 0600 settings document
 * under `computeCommerceOwnerKey(issuer|subject)`. Restart keeps the owner's triage; account
 * switches and signed-out fallback never read another account's slot; traversal ids are refused.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  parseUiSessionPatch,
  readInboxTriageSettingsValues,
  readUiSessionSettingsValues,
  UI_SESSION_SETTINGS_DEFAULTS,
} from '../src/appservice/contracts.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { computeCommerceOwnerKey, LEGACY_UNOWNED_OWNER_KEY } from '../src/main/commerce/owner-envelope.js'
import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { createMainPreferencesAndSettingsWiring } from '../src/main/settings/onboarding-workspace-init.js'
import { resolveSagePaths } from '../src/profile/paths.js'

function makePaths(base: string) {
  const home = join(base, 'home')
  const root = join(base, 'sage-root')
  mkdirSync(home, { recursive: true })
  mkdirSync(root, { recursive: true })
  mkdirSync(join(root, 'preferences'), { recursive: true })
  return resolveSagePaths({ home, root, platform: process.platform })
}

function makeWiring(base: string, vault?: ReturnType<typeof createTokenVault>) {
  const paths = makePaths(base)
  return createMainPreferencesAndSettingsWiring({
    paths,
    ...(vault === undefined ? {} : { vault }),
    nativeTheme: { shouldUseDarkColors: false, themeSource: 'system' },
    onRebindQuickLaunch: () => undefined,
  })
}

function makeVault() {
  let seq = 0
  const vault = createTokenVault({ mintSessionRef: () => `sess-${String(++seq)}` })
  const signIn = (issuer: string, subject: string): void => {
    const flow = vault.beginPending()
    if (flow === null) throw new Error('vault flow unavailable')
    const ok = vault.signIn(flow, {
      accessToken: 'access-token',
      idToken: 'id-token',
      displayName: subject,
      identityHandle: `${issuer}:${subject}`,
      issuer,
      authenticatedAt: '2026-12-23T00:00:00.000Z',
      expiresAt: '2027-12-23T00:00:00.000Z',
      verifiedClaims: { issuer, subject, audience: ['sage'], authenticatedAt: 1 },
    })
    if (!ok) throw new Error('vault sign-in failed')
  }
  return { vault, signIn }
}

describe('RT-028 inbox triage contract', () => {
  it('keeps the existing uiSession defaults byte-shape compatible and round-trips optional inboxTriage', () => {
    expect(readUiSessionSettingsValues({})).toEqual(UI_SESSION_SETTINGS_DEFAULTS)
    const triage = { ignoredIds: ['i-1', 'item:a'], handledIds: ['i-2'] }
    expect(parseUiSessionPatch({ inboxTriage: triage })).toEqual({ inboxTriage: triage })
    expect(readUiSessionSettingsValues({ inboxTriage: triage }).inboxTriage).toEqual(triage)
    expect(parseUiSessionPatch({ sidebarCollapsed: true, inboxTriage: triage })).toEqual({
      sidebarCollapsed: true,
      inboxTriage: triage,
    })
  })

  it('refuses traversal ids, malformed shapes, oversize lists and unknown keys', () => {
    for (const bad of [
      { ignoredIds: ['../escape'], handledIds: [] },
      { ignoredIds: ['a/b'], handledIds: [] },
      { ignoredIds: ['a\\b'], handledIds: [] },
      { ignoredIds: ['bad\u0000id'], handledIds: [] },
      { ignoredIds: [' padded '], handledIds: [] },
      { ignoredIds: ['a'], handledIds: 'b' },
      { ignoredIds: ['a'], handledIds: [], extra: true },
      { ignoredIds: Array.from({ length: 201 }, (_, i) => `i-${String(i)}`), handledIds: [] },
      { ignoredIds: [''], handledIds: [] },
      {},
    ]) {
      expect(parseUiSessionPatch({ inboxTriage: bad }), JSON.stringify(bad)).toBeUndefined()
    }
    // Read-side sanitizer drops unsafe entries instead of propagating them.
    expect(readInboxTriageSettingsValues({ ignoredIds: ['../bad', 'ok-1', 'ok-1'], handledIds: ['a/b', 'ok-2'] }))
      .toEqual({ ignoredIds: ['ok-1'], handledIds: ['ok-2'] })
    expect(readInboxTriageSettingsValues({ ignoredIds: ['ok'] })).toBeUndefined()
  })
})

describe('RT-028 owner-scoped 0600 settings persistence', () => {
  it('persists per ownerKey across restart, isolates account switches and keeps unowned fallback separate', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-inbox-triage-'))
    try {
      const { vault, signIn } = makeVault()
      const { settingsWiring } = makeWiring(base, vault)
      const settingsFile = join(base, 'sage-root', 'preferences', 'settings.v1')
      const issuer = 'https://idp.example.test'

      // Signed out: safe fallback targets the unowned slot only.
      expect(await settingsWiring.settingsSave({
        family: 'uiSession',
        patch: { inboxTriage: { ignoredIds: ['legacy-1'], handledIds: ['legacy-2'] } },
      })).toBeDefined()
      expect(settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['legacy-1'], handledIds: ['legacy-2'],
      })

      // Owner A never inherits the signed-out slot.
      signIn(issuer, 'user-a')
      expect(settingsWiring.settings().families.uiSession.inboxTriage).toBeUndefined()
      const savedA = await settingsWiring.settingsSave({
        family: 'uiSession',
        patch: { inboxTriage: { ignoredIds: ['a-ignore'], handledIds: ['a-handle'] } },
      })
      expect(savedA?.families.uiSession.inboxTriage).toEqual({ ignoredIds: ['a-ignore'], handledIds: ['a-handle'] })
      expect(settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['a-ignore'], handledIds: ['a-handle'],
      })

      // Existing uiSession fields still merge beside triage and preserve A's slot.
      const savedSidebar = await settingsWiring.settingsSave({
        family: 'uiSession',
        patch: { sidebarCollapsed: true },
      })
      expect(savedSidebar?.families.uiSession.sidebarCollapsed).toBe(true)
      expect(savedSidebar?.families.uiSession.inboxTriage).toEqual({ ignoredIds: ['a-ignore'], handledIds: ['a-handle'] })

      // 0600 at rest and sealed (no plaintext triage ids in raw bytes).
      expect(statSync(settingsFile).mode & 0o777).toBe(0o600)
      expect(readFileSync(settingsFile, 'utf8')).not.toContain('a-ignore')

      // Restart with a fresh wiring on the same root and vault keeps A's triage.
      const restarted = makeWiring(base, vault)
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['a-ignore'], handledIds: ['a-handle'],
      })

      // Switch to owner B: A's triage is invisible; B has its own slot.
      vault.signOut()
      signIn(issuer, 'user-b')
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toBeUndefined()
      await restarted.settingsWiring.settingsSave({
        family: 'uiSession',
        patch: { inboxTriage: { ignoredIds: ['b-ignore'], handledIds: ['b-handle'] } },
      })
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['b-ignore'], handledIds: ['b-handle'],
      })

      // Signed out returns only the unowned slot, never A or B.
      vault.signOut()
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['legacy-1'], handledIds: ['legacy-2'],
      })

      // Switching back preserves both named owners' slots independently.
      signIn(issuer, 'user-a')
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['a-ignore'], handledIds: ['a-handle'],
      })
      vault.signOut()
      signIn(issuer, 'user-b')
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['b-ignore'], handledIds: ['b-handle'],
      })

      // The sealed document keys triage by computeCommerceOwnerKey(issuer|subject), while the
      // shared families.uiSession section stays free of triage.
      const sealer = createDeviceSealer({
        keyFile: join(base, 'sage-root', 'preferences', '.device-key'),
        directory: join(base, 'sage-root', 'preferences'),
        randomKey: () => randomBytes(32),
      })
      const opened = sealer.open(readFileSync(settingsFile)) as {
        readonly families: { readonly uiSession: Record<string, unknown> }
        readonly inboxTriageByOwner: Record<string, unknown>
      }
      const keyA = computeCommerceOwnerKey({ issuer, subject: 'user-a' })
      const keyB = computeCommerceOwnerKey({ issuer, subject: 'user-b' })
      expect(opened.inboxTriageByOwner).toEqual({
        [LEGACY_UNOWNED_OWNER_KEY]: { ignoredIds: ['legacy-1'], handledIds: ['legacy-2'] },
        [keyA]: { ignoredIds: ['a-ignore'], handledIds: ['a-handle'] },
        [keyB]: { ignoredIds: ['b-ignore'], handledIds: ['b-handle'] },
      })
      expect(opened.families.uiSession.inboxTriage).toBeUndefined()
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })

  it('keeps settings wiring without a vault working (existing callers) on the unowned 0600 slot', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-inbox-triage-novault-'))
    try {
      const { settingsWiring } = makeWiring(base)
      expect(settingsWiring.settings().families.uiSession).toEqual(UI_SESSION_SETTINGS_DEFAULTS)
      expect((await settingsWiring.settingsSave({
        family: 'uiSession',
        patch: { inboxTriage: { ignoredIds: ['local-1'], handledIds: [] } },
      }))?.families.uiSession.inboxTriage).toEqual({ ignoredIds: ['local-1'], handledIds: [] })
      const restarted = makeWiring(base)
      expect(restarted.settingsWiring.settings().families.uiSession.inboxTriage).toEqual({
        ignoredIds: ['local-1'], handledIds: [],
      })
      expect(statSync(join(base, 'sage-root', 'preferences', 'settings.v1')).mode & 0o777).toBe(0o600)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})
