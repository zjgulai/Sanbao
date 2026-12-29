import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createPreferences } from '../src/main/settings/preferences.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { IDENTITY_EXEMPT_PATHS, shouldGateIdentity } from '../src/appservice/identity-route-gate.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

/**
 * Ticket 020 (US-107~113).
 *
 * The acceptance lines that live here: the two entries read and write the one authoritative value,
 * "已保存" only appears after a confirmed save, a failed save falls back to the stored value, and
 * the preferences with no entry stay that way.
 */

const cleanups = useCleanupStack()

async function fresh() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-prefs-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  let counter = 0
  const store = createPreferences({
    file: join(dir, 'display.prefs'),
    now: () => `2026-10-02T12:00:0${String(++counter)}.000Z`,
    randomKey: () => randomBytes(32),
  })
  return { store, dir }
}

describe('the preference record', () => {
  it('starts with nothing saved and the eight-item defaults, and only a confirmed save sets savedAt', async () => {
    const { store, dir } = await fresh()
    const initial = store.snapshot(null)
    expect(initial.savedAt).toBeNull()
    expect(initial.requested).toEqual({
      theme: 'light', language: 'zh', density: 'follow', fontStyle: 'sans',
      contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
    })
    // Default theme is explicit `light`, so it resolves even with no system observation.
    expect(initial.effectiveTheme).toBe('light')

    const saved = store.save({ theme: 'dark' }, false)
    expect(saved?.savedAt).toBe('2026-10-02T12:00:01.000Z')
    expect(saved?.requested.theme).toBe('dark')
    expect(saved?.effectiveTheme).toBe('dark')
    // Sealed at rest: no plaintext preference key values in the file.
    expect(readFileSync(join(dir, 'display.prefs'), 'utf8')).not.toContain('"theme"')
  })

  it('keeps all eight values across a restart, with the followed theme resolved by the restart observation', async () => {
    const { dir } = await fresh()
    const first = createPreferences({
      file: join(dir, 'display.prefs'),
      now: () => '2026-10-02T12:00:07.000Z',
      randomKey: () => randomBytes(32),
    })
    const written = {
      theme: 'system' as const, language: 'en' as const, density: 'compact' as const, fontStyle: 'serif' as const,
      contentWidth: 'wide' as const, terminalTheme: 'manual' as const, fileIcons: 'material' as const, iconAppearance: 'dark', style: 'sage',
    }
    expect(first.save(written, false)?.requested).toEqual(written)

    // A restart is a second store over the same directory: same device key file, same record.
    const restarted = createPreferences({
      file: join(dir, 'display.prefs'),
      now: () => '2026-10-02T13:00:00.000Z',
      randomKey: () => randomBytes(32),
    })
    const snapshot = restarted.snapshot(true)
    // 实际生效值 after the restart: the eight stored values come back, and `system` resolves
    // through the observation the restart sees — never through a recorded guess.
    expect(snapshot.requested).toEqual(written)
    expect(snapshot.savedAt).toBe('2026-10-02T12:00:07.000Z')
    expect(snapshot.effectiveTheme).toBe('dark')
    expect(restarted.snapshot(false).effectiveTheme).toBe('light')
    expect(restarted.snapshot(null).effectiveTheme).toBeNull()
  })

  it('resolves the followed theme through the observation main owns', async () => {
    const { store } = await fresh()
    store.save({ theme: 'system' }, true)
    expect(store.snapshot(true).effectiveTheme).toBe('dark')
    expect(store.snapshot(false).effectiveTheme).toBe('light')
    // An observation that is not available is its own state, never a guessed theme.
    expect(store.snapshot(null).effectiveTheme).toBeNull()
  })

  it('keeps the previous value when a save cannot be written', async () => {
    const { dir } = await fresh()
    // A regular file where the records directory should be makes every write fail.
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'blocker'), 'not a directory')
    const store = createPreferences({
      file: join(dir, 'blocker', 'display.prefs'),
      now: () => '2026-10-02T12:00:09.000Z',
      randomKey: () => randomBytes(32),
    })
    expect(store.save({ theme: 'light', fontStyle: 'serif' }, false)).toBeUndefined()
    // Nothing was recorded: the snapshot still shows the defaults, not the attempt.
    expect(store.snapshot(false).requested.theme).toBe('light')
    expect(store.snapshot(false).requested.fontStyle).toBe('sans')
    expect(store.snapshot(false).savedAt).toBeNull()
  })

  it('refuses to save over a record it could not read, and leaves that record byte-identical', async () => {
    // The data-loss shape: a one-field patch is written back as the WHOLE record, so merging it
    // onto "defaults because the read failed" would persist the defaults over the user's real
    // values. The refusal is the fix; the byte check is what proves nothing was rewritten.
    const { dir } = await fresh()
    const { writeFileSync, readFileSync } = await import('node:fs')
    const file = join(dir, 'display.prefs')
    const corrupt = 'this is not a sealed record'
    writeFileSync(file, corrupt, { mode: 0o600 })
    const before = readFileSync(file)

    const store = createPreferences({ file, now: () => '2026-10-02T12:00:10.000Z', randomKey: () => randomBytes(32) })
    const snapshot = store.snapshot(false)
    // Unreadable is its own state, not "never saved".
    expect(snapshot.readState).toBe('unreadable')
    expect(snapshot.savedAt).toBeNull()

    expect(store.save({ theme: 'dark' }, false)).toBeUndefined()
    expect(readFileSync(file)).toEqual(before)
    expect(store.snapshot(false).readState).toBe('unreadable')
  })

  it('keeps the three read outcomes distinct: absent, read, unreadable', async () => {
    const { store, dir } = await fresh()
    // absent: nothing written yet.
    expect(store.snapshot(false).readState).toBe('absent')
    // read: a confirmed save produces a trustworthy record.
    expect(store.save({ theme: 'dark' }, false)).not.toBeUndefined()
    expect(store.snapshot(false).readState).toBe('read')
    expect(store.snapshot(false).savedAt).not.toBeNull()
    // unreadable: the file exists but cannot be trusted (here: truncated to a non-record).
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'display.prefs'), 'garbage', { mode: 0o600 })
    expect(store.snapshot(false).readState).toBe('unreadable')
  })

  it('TRT-2: never writes through a planted predictable .tmp symlink', async () => {
    const { store, dir } = await fresh()
    const { symlinkSync, writeFileSync, readFileSync, readdirSync } = await import('node:fs')
    const victim = join(dir, 'victim.txt')
    writeFileSync(victim, 'untouched')
    symlinkSync(victim, join(dir, 'display.prefs.tmp'))
    expect(store.save({ theme: 'dark' }, false)).not.toBeUndefined()
    expect(readFileSync(victim, 'utf8')).toBe('untouched')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp') && name !== 'display.prefs.tmp')).toEqual([])
  })
})

describe('the preferences route', () => {
  const defaults = {
    theme: 'light', language: 'zh', density: 'follow', fontStyle: 'sans',
    contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
  } as const
  it('accepts only the eight known keys and their known values, and answers unavailable-first when unwired', async () => {
    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      preferences: () => ({ requested: { ...defaults }, savedAt: null, effectiveTheme: null, systemDark: null, applies: 'live' }),
      preferencesSave: (request) => {
        seen.push(JSON.stringify(request))
        return { requested: { ...defaults, ...request }, savedAt: 't', effectiveTheme: 'dark', systemDark: false, applies: 'live' }
      },
    })
    const post = (body: string, target = providers) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/preferences', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      { callerBinding: { correlation: 'c-020' }, providers: target } as never,
    )
    expect(await (await post(JSON.stringify({ theme: 'dark' }))).json()).toMatchObject({ state: 'saved' })
    // Each of the four new items takes its own patch on the same route.
    expect(await (await post(JSON.stringify({ fontStyle: 'serif', terminalTheme: 'manual' }))).json()).toMatchObject({ state: 'saved' })
    expect(await (await post(JSON.stringify({ contentWidth: 'wide', fileIcons: 'material', iconAppearance: 'dark' }))).json()).toMatchObject({ state: 'saved' })
    expect(await (await post(JSON.stringify({ density: 'follow' }))).json()).toMatchObject({ state: 'saved' })
    expect(seen).toEqual(['{"theme":"dark"}', '{"fontStyle":"serif","terminalTheme":"manual"}', '{"contentWidth":"wide","fileIcons":"material","iconAppearance":"dark"}', '{"density":"follow"}'])

    for (const body of [
      'not json', '{}',
      JSON.stringify({ theme: 'blue' }), JSON.stringify({ density: 'spacious' }),
      JSON.stringify({ fontStyle: 'mono' }), JSON.stringify({ contentWidth: 'full' }),
      JSON.stringify({ terminalTheme: 'auto' }), JSON.stringify({ fileIcons: 'solar' }),
      JSON.stringify({ iconAppearance: 'sepia' }),
      JSON.stringify({ theme: 'dark', extra: 1 }),
      JSON.stringify({ ...defaults, extra: 1 }),
    ]) {
      expect((await post(body)).status, body).toBe(400)
    }
    expect(await (await post(JSON.stringify({ iconAppearance: 'dark' }), createUnavailableFirstService(null, {}))).json())
      .toEqual({ state: 'refused', code: 'preferences-unavailable' })
  })

  it('accepts a style-only patch, so the write half agrees with the read half', async () => {
    // ADR-0440: the read path and the write path keep separate closed key tables, plus a
    // `keys.length > 8` ceiling. Shipping only the read half answered 400 on every style save
    // while GET kept returning the old value — a split no read-only assertion can see.
    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      preferences: () => ({ requested: { ...defaults }, savedAt: null, effectiveTheme: null, systemDark: null, applies: 'live' }),
      preferencesSave: (request) => {
        seen.push(JSON.stringify(request))
        return { requested: { ...defaults, ...request }, savedAt: 't', effectiveTheme: 'dark', systemDark: false, applies: 'live' }
      },
    })
    const post = (body: string) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/preferences', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      { callerBinding: { correlation: 'c-style' }, providers } as never,
    )
    expect(await (await post(JSON.stringify({ style: 'fashion-editorial' }))).json()).toMatchObject({ state: 'saved' })
    expect(seen).toEqual(['{"style":"fashion-editorial"}'])
    // Every shipped style is writable, including the one whose literal is shared with `theme`.
    for (const style of ['sage', 'sharp-electric', 'fashion-editorial', 'comfortable-legible', 'minimal-focus', 'dark']) {
      expect((await post(JSON.stringify({ style }))).status, style).toBe(200)
    }
    // A value outside the six is refused rather than stored.
    expect((await post(JSON.stringify({ style: 'neon' }))).status).toBe(400)
    expect((await post(JSON.stringify({ style: 'dark-mode' }))).status).toBe(400)
  })

  it('rejects every unparseable body before the write port is called', async () => {
    // A 400 alone could still be a write that was attempted and then failed. The port spy proves
    // the rejection happens at the parser: no patch ever reaches the save half.
    const saved: unknown[] = []
    const providers = createUnavailableFirstService(null, {
      preferencesSave: (request) => {
        saved.push(request)
        return { requested: { ...defaults, ...request }, savedAt: 't', effectiveTheme: 'dark', systemDark: false, applies: 'live' }
      },
    })
    const post = (body: string) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/preferences', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      { callerBinding: { correlation: 'c-parse' }, providers } as never,
    )
    for (const body of [
      'not json',
      '{}',
      JSON.stringify({ theme: 'blue' }),
      JSON.stringify({ theme: 'dark', extra: 1 }),
      JSON.stringify({ ...defaults, extra: 1 }),
    ]) {
      const response = await post(body)
      expect(response.status, body).toBe(400)
      expect(await response.json(), body).toMatchObject({
        code: 'invalid-preferences-request', stage: 'intent', retryable: false,
      })
    }
    expect(saved).toEqual([])
    // Positive control: the same port is reached — and only reached — by a well-formed patch.
    expect(await (await post(JSON.stringify({ theme: 'dark' }))).json()).toMatchObject({ state: 'saved' })
    expect(saved).toEqual([{ theme: 'dark' }])
  })

  it('stays reachable while signed out, because the write never leaves the local data root', () => {
    // ADR-0384 (2026-10-21): the write lands only in `<Sage root>/preferences/display.prefs` and
    // touches no Host, policy, store or matter port, so it belongs to the same local-projection
    // class as `/.sage/settings`. Before this change the first real DMG-06 acceptance could never
    // pass `first-save`: the acceptance chain has no login step and a fresh root is signed out.
    // The gate itself still runs one line ahead of the route handler in main/index.ts:1594 (an
    // early return before handleSageServiceRequest); this spec anchors the predicate it consults.
    expect(shouldGateIdentity('/.sage/preferences')).toBe(false)
    expect(IDENTITY_EXEMPT_PATHS.has('/.sage/preferences')).toBe(true)
    // Negative control: the exemption must not have widened the gate. Routes that reach the Host,
    // matter context or session state stay gated for a stale identity.
    for (const path of ['/.sage/state', '/.sage/session/send', '/.sage/workspace/adopt']) {
      expect(shouldGateIdentity(path), path).toBe(true)
    }
  })

  it('maps a failed save to refused and never to saved', async () => {
    // The store half already proves a failed write keeps the old value (see "keeps the previous
    // value when a save cannot be written"). This is the route half: a failed save must answer
    // refused with its own code, and must not carry a fabricated preferences snapshot.
    const failed = createUnavailableFirstService(null, { preferencesSave: () => undefined })
    const post = (providers: ReturnType<typeof createUnavailableFirstService>) => handleSageServiceRequest(
      new Request('dsh-app://app/.sage/preferences', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ theme: 'dark' }),
      }),
      { callerBinding: { correlation: 'c-failed' }, providers } as never,
    )
    const refused = await post(failed)
    expect(refused.status).toBe(200)
    expect(await refused.json()).toEqual({ state: 'refused', code: 'preferences-write-failed' })
    // Positive control: a wired save answers saved with the authoritative snapshot.
    const wired = createUnavailableFirstService(null, {
      preferencesSave: (request) => ({ requested: { ...defaults, ...request }, savedAt: '2026-10-21T00:00:00.000Z', effectiveTheme: 'dark', systemDark: false, applies: 'live' }),
    })
    expect(await (await post(wired)).json()).toMatchObject({ state: 'saved' })
  })
})

describe('a record this build does not understand', () => {
  it('falls back to the defaults instead of adopting a foreign or older schema version', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-prefs-schema-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'display.prefs')
    // First save creates the device key; then records are sealed here with the same envelope shape
    // but a schema version this build never wrote (foreign, and the older three-item record).
    const store = createPreferences({ file, now: () => 't1', randomKey: () => randomBytes(32) })
    expect(store.save({ theme: 'light' }, false)?.requested.theme).toBe('light')

    const { createCipheriv } = await import('node:crypto')
    const { writeFileSync } = await import('node:fs')
    const key = readFileSync(join(dir, '.device-key'))
    const seal = (record: unknown): void => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(JSON.stringify(record), 'utf8'), cipher.final()])
      writeFileSync(file, JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: body.toString('base64') }))
    }

    seal({ schemaVersion: 'sage.preferences.v0', values: { theme: 'dark', language: 'zh', density: 'comfortable' }, savedAt: 't9' })
    // Not adopted: the defaults come back and nothing claims it was saved.
    let snapshot = store.snapshot(false)
    expect(snapshot.requested).toEqual({
      theme: 'light', language: 'zh', density: 'follow', fontStyle: 'sans',
      contentWidth: 'standard', terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
    })
    expect(snapshot.savedAt).toBeNull()

    // The three-item record the previous build wrote is not half-adopted either: an eight-item
    // value is never claimed from a record that only asked for three.
    seal({ schemaVersion: 'sage.preferences.v1', values: { theme: 'dark', language: 'en', density: 'compact' }, savedAt: 't9' })
    snapshot = store.snapshot(false)
    expect(snapshot.requested.theme).toBe('light')
    expect(snapshot.requested.fontStyle).toBe('sans')
    expect(snapshot.savedAt).toBeNull()
  })
})
