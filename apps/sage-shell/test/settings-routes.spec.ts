/** The `/.sage/settings` local settings chain — the closed families behind one sealed
 *  document.
 *
 *  The contract: a main-owned GET/POST over a sealed `<SAGE_ROOT>/preferences/settings.v1`
 *  document (`createDeviceSealer`, 0600, schema `sage.settings.v1`), with a family
 *  whitelist and per-family closed parsers. This file is the closure evidence for the 400
 *  family/key/value discipline, the restart semantics, the sealed store file, and the
 *  ADR-0392 data-safety rules.
 *
 *  A14 removed the voice family. The pane was already gone (ADR-0474); this file now also
 *  proves that a legacy document carrying a `voice` section still reads (the section is an
 *  unknown key: ignored on read, dropped on the next save) — no migration runs. */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import {
  DEFAULT_DISPLAY_PREFERENCE_VALUES,
  GENERAL_SETTINGS_DEFAULTS,
  GENERAL_SETTINGS_KEYS,
} from '../src/appservice/contracts.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createSettings } from '../src/main/settings/settings.js'

const caller = { correlation: 'settings:one' } as const

const cleanups = useCleanupStack()

/** A 0700 settings root; the store will live at `<root>/preferences/settings.v1`. */
async function freshRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sage-settings-'))
  cleanups.push(() => rm(root, { recursive: true, force: true }))
  return root
}

/** The settings store rides the same sealed device store family as the display preferences
 *  (one shared `.device-key` under `<root>/preferences`), with its own document and schema. */
function assembleSettingsProviders(root: string): ReturnType<typeof createUnavailableFirstService> {
  const settings = createSettings({
    file: join(root, 'preferences', 'settings.v1'),
    now: () => new Date().toISOString(),
    randomKey: () => randomBytes(32),
  })
  return createSageAppServiceProviders({
    settings: () => settings.snapshot(),
    settingsSave: (request) => settings.save(request),
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-out',
      snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
      identitySession: () => null,
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 7 }) as never,
    preferences: vi.fn(() => ({
      requested: { ...DEFAULT_DISPLAY_PREFERENCE_VALUES },
      savedAt: null,
      effectiveTheme: null,
      systemDark: false,
      applies: 'live' as const,
    })),
  })
}

function call(
  providers: ReturnType<typeof createUnavailableFirstService>,
  init: RequestInit = {},
  callerBinding: typeof caller | null = caller,
) {
  return handleSageServiceRequest(
    new Request('dsh-app://app/.sage/settings', init),
    { callerBinding, providers },
  )
}

function post(providers: ReturnType<typeof createUnavailableFirstService>, body: unknown, callerBinding: typeof caller | null = caller) {
  return call(providers, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }, callerBinding)
}

/** A section an older build wrote. A14 removed the family; the document must still read. */
const LEGACY_VOICE_SECTION = { correctionWords: ['sanbao-fixture'], speakSpeed: 'normal' } as const

describe('GET/POST /.sage/settings — admission and method discipline', () => {
  it('denies an unverified caller', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    const response = await call(providers, {}, null)
    expect(response.status).toBe(403)
  })

  it('rejects methods outside GET and POST', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    const response = await call(providers, { method: 'PUT' })
    expect(response.status).toBe(405)
    const allow = response.headers.get('allow') ?? ''
    expect(allow).toContain('GET')
    expect(allow).toContain('POST')
  })

  it('answers the route-specific stable denial while the store is absent', async () => {
    const response = await call(createUnavailableFirstService(null))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = await response.json() as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['code', 'correlation', 'retryable', 'stage'])
    expect(body).toMatchObject({
      code: 'settings-unavailable',
      stage: 'local-system',
      retryable: true,
    })
    expect(typeof body.correlation).toBe('string')
  })
})

describe('the settings families store and read back their own keys', () => {
  it('rejects an unknown family', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    const response = await post(providers, { family: 'sanbao-fixture', patch: {} })
    expect(response.status).toBe(400)
  })

  // R2 (ADR-0442): the general family gained its closed write parser for the five rows the
  // general pane switches. Another family's section must survive the save, or a toggle write
  // would silently reset it.
  it('round-trips a general write and leaves the usage section untouched', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 30 } })).status).toBe(200)

    const saved = await post(providers, { family: 'general', patch: { promptSuggestions: true, foldReplyProcess: false } })
    expect(saved.status).toBe(200)
    const receipt = await saved.json() as Record<string, unknown>
    expect(receipt.state).toBe('saved')
    expect(receipt.family).toBe('general')

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.general).toMatchObject({ promptSuggestions: true, foldReplyProcess: false })
    expect(body.families?.usage?.planRemainingPercent).toBe(30)
  })

  it('rejects a non-boolean general value, an unknown general key and an empty patch', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, { family: 'general', patch: { promptSuggestions: 'yes' } })).status).toBe(400)
    expect((await post(providers, { family: 'general', patch: { sanbaoUnknownKey: true } })).status).toBe(400)
    expect((await post(providers, { family: 'general', patch: {} })).status).toBe(400)
  })
})

/** Seed a sealed settings document exactly as an older build would have written it. The sealer
 *  reuses `.device-key` when the file already exists, so the store under test opens it with the
 *  same key. */
function seedSettingsDocument(root: string, document: unknown): void {
  const directory = join(root, 'preferences')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const sealer = createDeviceSealer({
    keyFile: join(directory, '.device-key'),
    directory,
    randomKey: () => randomBytes(32),
  })
  writeFileSync(join(directory, 'settings.v1'), sealer.seal(document), { mode: 0o600 })
}

describe('an unreadable settings document refuses every write (ADR-0392)', () => {
  /**
   * The defect: `read` folded oversize / seal failure / schema mismatch / read error into the same
   * defaults as "no file", and `save` merged a one-key patch into those defaults and renamed the
   * result over the real document. Measured shape before the fix: a save silently replaced
   * every other key of its own family AND the whole general family with defaults.
   */
  it('reports unreadable instead of defaults, and refuses a save without touching the bytes', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: { promptSuggestions: true } },
      savedAt: '2026-10-21T00:00:00.000Z',
    })
    const file = join(root, 'preferences', 'settings.v1')
    // Corrupt it the way a torn write would: valid header, broken envelope.
    writeFileSync(file, 'not-a-sealed-envelope')
    const before = readFileSync(file)

    const store = createSettings({ file, now: () => new Date().toISOString(), randomKey: () => randomBytes(32) })
    const snapshot = store.snapshot()
    expect(snapshot).toMatchObject({ readState: 'unreadable', code: 'settings-unreadable', savedAt: null })

    expect(store.save({ family: 'usage', patch: { planRemainingPercent: 45 } })).toBeUndefined()
    // Fail closed means the file is exactly as it was — not repaired, not rewritten.
    expect(readFileSync(file)).toEqual(before)
  })

  it('reports absent only when the file does not exist, and saves from there', async () => {
    const root = await freshRoot()
    const store = createSettings({ file: join(root, 'preferences', 'settings.v1'), now: () => new Date().toISOString(), randomKey: () => randomBytes(32) })
    expect(store.snapshot()).toMatchObject({ readState: 'absent', code: null })
    expect(store.save({ family: 'usage', patch: { planRemainingPercent: 45 } })).toMatchObject({ readState: 'read' })
    expect(store.snapshot()).toMatchObject({ readState: 'read' })
  })

  it('reports a schema mismatch by its own name rather than as empty', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, { schemaVersion: 'sage.settings.v0', families: {}, savedAt: 't' })
    const store = createSettings({ file: join(root, 'preferences', 'settings.v1'), now: () => new Date().toISOString(), randomKey: () => randomBytes(32) })
    expect(store.snapshot()).toMatchObject({ readState: 'unreadable', code: 'settings-schema-invalid' })
    expect(store.save({ family: 'usage', patch: { planRemainingPercent: 45 } })).toBeUndefined()
  })
})

describe('settings families — general writes and old files stay readable', () => {
  it('reads a legacy document carrying a removed voice section — unknown keys are ignored, not fatal', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { voice: LEGACY_VOICE_SECTION },
      savedAt: '2026-10-21T00:00:00.000Z',
    })

    const snapshot = createSettings({
      file: join(root, 'preferences', 'settings.v1'),
      now: () => new Date().toISOString(),
      randomKey: () => randomBytes(32),
    }).snapshot()

    // The whole point: a legacy file reads, it does not collapse to the empty snapshot, and the
    // removed section is not resurrected into the read shape.
    expect(snapshot.savedAt).toBe('2026-10-21T00:00:00.000Z')
    expect(snapshot.families.general).toEqual(GENERAL_SETTINGS_DEFAULTS)
    expect(Object.keys(snapshot.families.general).sort()).toEqual([...GENERAL_SETTINGS_KEYS].sort())
    expect(Object.hasOwn(snapshot.families, 'voice')).toBe(false)
  })

  it('exposes the general family on GET /.sage/settings', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    const body = await (await call(providers)).json() as { families?: Record<string, unknown> }
    expect(body.families?.general).toEqual(GENERAL_SETTINGS_DEFAULTS)
  })

  it('keeps a stored general section when a usage save rewrites the document', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: { promptSuggestions: true } },
      savedAt: '2026-10-21T00:00:00.000Z',
    })

    const providers = assembleSettingsProviders(root)
    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 45 } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.general?.promptSuggestions).toBe(true)
    expect(body.families?.usage?.planRemainingPercent).toBe(45)
  })

  it('TRT-2: settings save never writes through a planted predictable .tmp symlink', async () => {
    const root = await freshRoot()
    const { symlinkSync } = await import('node:fs')
    mkdirSync(join(root, 'preferences'), { recursive: true, mode: 0o700 })
    const victim = join(root, 'victim.txt')
    writeFileSync(victim, 'untouched')
    symlinkSync(victim, join(root, 'preferences', 'settings.v1.tmp'))
    const store = createSettings({
      file: join(root, 'preferences', 'settings.v1'),
      now: () => new Date().toISOString(),
      randomKey: () => randomBytes(32),
    })
    expect(store.save({ family: 'usage', patch: { planRemainingPercent: 45 } })).toMatchObject({ readState: 'read' })
    expect(readFileSync(victim, 'utf8')).toBe('untouched')
  })
})

/**
 * ADR-0446: the usage alert thresholds are the settings document's fourth family.
 *
 * Owner: the route + the sealed store together — the same boundary the settings families are asserted
 * at, because the failure this guards is a *round trip* failure. Three credible regressions each
 * have a case here:
 *  - the family missing from `parseSettingsWrite` → every save is a 400;
 *  - the family missing from the document read → a saved threshold reads back as `null`;
 *  - the family missing from one "untouched" slot in the save merge → a usage save silently
 *    erases another section (the bug the old nested ternaries made easy to write).
 */
describe('the usage-threshold family round-trips through /.sage/settings', () => {
  it('saves both thresholds and reads the same numbers back', async () => {
    const providers = assembleSettingsProviders(await freshRoot())

    const saved = await post(providers, { family: 'usage', patch: { planRemainingPercent: 25 } })
    expect(saved.status).toBe(200)
    const receipt = await saved.json() as Record<string, unknown>
    expect(receipt).toMatchObject({ state: 'saved', family: 'usage' })

    expect((await post(providers, { family: 'usage', patch: { resourcesRemainingPercent: 10 } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    // The two saves merge: the second must not clear the first.
    expect(body.families?.usage).toEqual({ planRemainingPercent: 25, resourcesRemainingPercent: 10 })
  })

  it('distinguishes "no alert set" (null) from "warn at 0%" (a saved zero)', async () => {
    const providers = assembleSettingsProviders(await freshRoot())

    const absent = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(absent.families?.usage).toEqual({ planRemainingPercent: null, resourcesRemainingPercent: null })

    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 0 } })).status).toBe(200)
    const stored = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(stored.families?.usage?.planRemainingPercent).toBe(0)
    expect(stored.families?.usage?.resourcesRemainingPercent).toBeNull()
  })

  it('refuses a percent outside 0-100, an unknown key and an empty patch', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    for (const patch of [
      { planRemainingPercent: 101 },
      { planRemainingPercent: -1 },
      { planRemainingPercent: '25' },
      { sanbaoUnknownKey: 5 },
      {},
    ]) {
      const response = await post(providers, { family: 'usage', patch })
      expect(response.status, JSON.stringify(patch)).toBe(400)
    }
  })

  it('keeps the general and shortcuts sections when a usage save rewrites the document', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, { family: 'general', patch: { promptSuggestions: true } })).status).toBe(200)
    expect((await post(providers, { family: 'shortcuts', patch: { bindings: [{ command: '发送消息', keys: 'Meta+Enter' }] } })).status).toBe(200)

    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 40 } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    // Every expectation names a value that DIFFERS from that family's default — a value equal
    // to the default would stay green under a mutation that reset the section.
    expect(body.families?.general?.promptSuggestions).toBe(true)
    expect(body.families?.shortcuts?.bindings).toEqual([{ command: '发送消息', keys: 'Meta+Enter' }])
    expect(body.families?.usage?.planRemainingPercent).toBe(40)
  })

  it('reads an older document with no usage section as "no alert set", not as a read failure', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: { promptSuggestions: true }, shortcuts: { bindings: [] } },
      savedAt: '2026-10-21T00:00:00.000Z',
    })

    const body = await (await call(assembleSettingsProviders(root))).json() as {
      state?: string
      savedAt?: string
      families?: Record<string, Record<string, unknown>>
    }
    expect(body.state).toBe('read')
    expect(body.savedAt).toBe('2026-10-21T00:00:00.000Z')
    expect(body.families?.usage).toEqual({ planRemainingPercent: null, resourcesRemainingPercent: null })
  })

  it('persists a threshold across a fresh assembly over the same root', async () => {
    const root = await freshRoot()
    expect((await post(assembleSettingsProviders(root), { family: 'usage', patch: { planRemainingPercent: 15 } })).status).toBe(200)

    const body = await (await call(assembleSettingsProviders(root))).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.usage?.planRemainingPercent).toBe(15)
  })
})

/**
 * S002: the first-run guide is the settings document's fifth family. Same boundary as the other
 * families — the failure this guards is a round-trip failure: a family missing from
 * `parseSettingsWrite` makes every wizard save a 400, and a family missing from the document
 * read makes a finished guide re-appear on every launch.
 */
describe('the onboarding family round-trips through /.sage/settings', () => {
  it('saves the completed flag, step and pick lists, then reads the same values back', async () => {
    const providers = assembleSettingsProviders(await freshRoot())

    const saved = await post(providers, {
      family: 'onboarding',
      patch: { completed: true, step: 3, markets: ['美国', '日本'], channels: ['Amazon'], categories: ['母婴'] },
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ state: 'saved', family: 'onboarding' })

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.onboarding).toEqual({
      completed: true, step: 3, markets: ['美国', '日本'], channels: ['Amazon'], categories: ['母婴'],
      credentialPromptDismissed: false,
    })
  })

  it('merges a partial patch over the saved picks instead of erasing them', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, {
      family: 'onboarding',
      patch: { step: 2, markets: ['德国'], channels: [], categories: [] },
    })).status).toBe(200)
    expect((await post(providers, { family: 'onboarding', patch: { completed: true } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.onboarding).toEqual({
      completed: true, step: 2, markets: ['德国'], channels: [], categories: [],
      credentialPromptDismissed: false,
    })
  })

  it('refuses picks outside the closed S002 sets, a bad step, an unknown key and an empty patch', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    for (const patch of [
      { markets: ['火星'] },
      { channels: ['微信小店'] },
      { categories: ['图书'] },
      { step: 0 },
      { step: 4 },
      { step: '2' },
      { completed: 'yes' },
      { sanbaoUnknownKey: true },
      {},
    ]) {
      const response = await post(providers, { family: 'onboarding', patch })
      expect(response.status, JSON.stringify(patch)).toBe(400)
    }
  })

  it('keeps the onboarding section when another family save rewrites the document', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, {
      family: 'onboarding',
      patch: { completed: true, step: 3, markets: ['英国'], channels: ['独立站'], categories: ['家居'] },
    })).status).toBe(200)
    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 30 } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.onboarding).toEqual({
      completed: true, step: 3, markets: ['英国'], channels: ['独立站'], categories: ['家居'],
      credentialPromptDismissed: false,
    })
    expect(body.families?.usage?.planRemainingPercent).toBe(30)
  })

  it('reads a document written before the guide existed as "not completed", not as a read failure', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: {}, shortcuts: { bindings: [] }, usage: {} },
      savedAt: '2026-10-21T00:00:00.000Z',
    })

    const body = await (await call(assembleSettingsProviders(root))).json() as {
      state?: string
      families?: Record<string, Record<string, unknown>>
    }
    expect(body.state).toBe('read')
    expect(body.families?.onboarding).toEqual({
      completed: false, step: 1, markets: [], channels: [], categories: [],
      credentialPromptDismissed: false,
    })
  })

  it('round-trips the credential guide dismissal flag and refuses a non-boolean value', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, {
      family: 'onboarding',
      patch: { credentialPromptDismissed: true },
    })).status).toBe(200)
    expect((await post(providers, {
      family: 'onboarding',
      patch: { credentialPromptDismissed: 'yes' },
    })).status).toBe(400)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.onboarding?.credentialPromptDismissed).toBe(true)
    // The refusal above must not have clobbered the confirmed flag.
    expect(body.families?.onboarding?.completed).toBe(false)
  })
})

describe('the notifications family round-trips through /.sage/settings', () => {
  it('saves matrix cells, the DND window and the badge, then reads the same values back', async () => {
    const providers = assembleSettingsProviders(await freshRoot())

    const saved = await post(providers, {
      family: 'notifications',
      patch: {
        needsActionPush: true, taskDoneEmail: true, mentionInApp: false,
        dndEnabled: true, dndStart: '23:30', dndEnd: '07:15', badgeNeedsAction: false,
      },
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ state: 'saved', family: 'notifications' })

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.notifications).toEqual({
      needsActionInApp: true, needsActionPush: true, needsActionEmail: false,
      taskDoneInApp: true, taskDonePush: false, taskDoneEmail: true,
      mentionInApp: false, mentionPush: false, mentionEmail: false,
      billingInApp: true, billingPush: false, billingEmail: false,
      dndEnabled: true, dndStart: '23:30', dndEnd: '07:15', badgeNeedsAction: false,
    })
  })

  it('merges a partial patch over the saved matrix instead of erasing untouched cells', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, {
      family: 'notifications',
      patch: { billingPush: true, dndEnabled: true },
    })).status).toBe(200)
    expect((await post(providers, { family: 'notifications', patch: { taskDoneInApp: false } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    const notifications = body.families?.notifications ?? {}
    expect(notifications.billingPush).toBe(true)
    expect(notifications.dndEnabled).toBe(true)
    expect(notifications.taskDoneInApp).toBe(false)
    expect(notifications.needsActionInApp).toBe(true)
  })

  it('refuses non-boolean cells, malformed clock strings, unknown keys and an empty patch', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    for (const patch of [
      { needsActionInApp: 'yes' },
      { dndStart: '25:00' },
      { dndEnd: '8:00' },
      { dndStart: 2200 },
      { badgeNeedsAction: 1 },
      { sanbaoUnknownKey: true },
      {},
    ]) {
      const response = await post(providers, { family: 'notifications', patch })
      expect(response.status, JSON.stringify(patch)).toBe(400)
    }
  })

  it('keeps the notifications section when another family save rewrites the document', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    expect((await post(providers, {
      family: 'notifications',
      patch: { mentionEmail: true, dndStart: '21:00' },
    })).status).toBe(200)
    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 30 } })).status).toBe(200)

    const body = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(body.families?.notifications?.mentionEmail).toBe(true)
    expect(body.families?.notifications?.dndStart).toBe('21:00')
    expect(body.families?.usage?.planRemainingPercent).toBe(30)
  })

  it('reads a document written before the family existed as the Figma defaults, not a read failure', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: {}, shortcuts: { bindings: [] }, usage: {}, onboarding: {} },
      savedAt: '2026-10-21T00:00:00.000Z',
    })

    const body = await (await call(assembleSettingsProviders(root))).json() as {
      state?: string
      families?: Record<string, Record<string, unknown>>
    }
    expect(body.state).toBe('read')
    expect(body.families?.notifications).toEqual({
      needsActionInApp: true, needsActionPush: false, needsActionEmail: false,
      taskDoneInApp: true, taskDonePush: false, taskDoneEmail: false,
      mentionInApp: true, mentionPush: false, mentionEmail: false,
      billingInApp: true, billingPush: false, billingEmail: false,
      dndEnabled: false, dndStart: '22:00', dndEnd: '08:00', badgeNeedsAction: true,
    })
  })
})

describe('the accessibility Dynamic Type family round-trips through /.sage/settings (ADR-0636 / ADR-0640)', () => {
  it('saves compact/standard/large/x-large textScale and persists across fresh store assembly', async () => {
    const root = await freshRoot()
    const providers = assembleSettingsProviders(root)

    const initialBody = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(initialBody.families?.accessibility).toEqual({ textScale: 'standard' })

    const savedCompact = await post(providers, { family: 'accessibility', patch: { textScale: 'compact' } })
    expect(savedCompact.status).toBe(200)
    const rereadCompact = await (await call(assembleSettingsProviders(root))).json() as { families?: Record<string, Record<string, unknown>> }
    expect(rereadCompact.families?.accessibility).toEqual({ textScale: 'compact' })

    const saved = await post(providers, { family: 'accessibility', patch: { textScale: 'x-large' } })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ state: 'saved', family: 'accessibility' })

    const reread = await (await call(assembleSettingsProviders(root))).json() as { families?: Record<string, Record<string, unknown>> }
    expect(reread.families?.accessibility).toEqual({ textScale: 'x-large' })
  })

  it('refuses unknown textScale values, unknown keys and an empty patch with HTTP 400', async () => {
    const providers = assembleSettingsProviders(await freshRoot())
    for (const patch of [
      { textScale: 'huge' },
      { textScale: 16 },
      { unknownScaleKey: 'large' },
      {},
    ]) {
      const response = await post(providers, { family: 'accessibility', patch })
      expect(response.status, JSON.stringify(patch)).toBe(400)
    }
  })

  it('keeps accessibility intact across other family writes and falls back to standard on legacy files', async () => {
    const root = await freshRoot()
    seedSettingsDocument(root, {
      schemaVersion: 'sage.settings.v1',
      families: { general: { promptSuggestions: true }, shortcuts: { bindings: [] }, usage: {}, onboarding: {}, notifications: {} },
      savedAt: '2026-11-20T00:00:00.000Z',
    })
    const providers = assembleSettingsProviders(root)
    const legacyRead = await (await call(providers)).json() as { state?: string; families?: Record<string, Record<string, unknown>> }
    expect(legacyRead.state).toBe('read')
    expect(legacyRead.families?.accessibility).toEqual({ textScale: 'standard' })

    expect((await post(providers, { family: 'accessibility', patch: { textScale: 'large' } })).status).toBe(200)
    expect((await post(providers, { family: 'usage', patch: { planRemainingPercent: 25 } })).status).toBe(200)

    const after = await (await call(providers)).json() as { families?: Record<string, Record<string, unknown>> }
    expect(after.families?.accessibility).toEqual({ textScale: 'large' })
    expect(after.families?.usage?.planRemainingPercent).toBe(25)
  })
})

describe('RT-028 inbox triage rides the closed uiSession family at the route boundary', () => {
  it('round-trips inboxTriage and rejects traversal ids with HTTP 400', async () => {
    const root = await freshRoot()
    const providers = assembleSettingsProviders(root)
    const saved = await post(providers, {
      family: 'uiSession',
      patch: { inboxTriage: { ignoredIds: ['i-1', 'item:a'], handledIds: ['i-2'] } },
    })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ state: 'saved', family: 'uiSession' })

    const reread = await (await call(assembleSettingsProviders(root))).json() as {
      families?: Record<string, Record<string, unknown>>
    }
    expect(reread.families?.uiSession?.inboxTriage).toEqual({
      ignoredIds: ['i-1', 'item:a'], handledIds: ['i-2'],
    })

    for (const bad of [
      { ignoredIds: ['../escape'], handledIds: [] },
      { ignoredIds: ['a/b'], handledIds: [] },
      { ignoredIds: ['a\\b'], handledIds: [] },
      { ignoredIds: ['ok'], handledIds: [], extra: true },
    ]) {
      const response = await post(providers, { family: 'uiSession', patch: { inboxTriage: bad } })
      expect(response.status, JSON.stringify(bad)).toBe(400)
    }
  })
})
