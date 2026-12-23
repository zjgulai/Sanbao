/** The locally stored settings families behind `/.sage/settings`.
 *
 * One sealed device document at `<root>/preferences/settings.v1` (schema `sage.settings.v1`,
 * mode 0600, shared `.device-key` with the display preferences), written atomically. The wire
 * parser lives in appservice/contracts.ts and is reused here, so what the route accepts and
 * what the file stores can never drift apart. A save failure is a refusal (undefined), never a
 * silent keep — the surface reverts to the stored value on its next read.
 *
 * ADR-0709 (RT-028): inbox triage (`ignoredIds` / `handledIds`) reuses the existing `uiSession`
 * family and is stored per owner inside this same sealed 0600 document under the owner key
 * derived from the live vault identity (`computeCommerceOwnerKey(issuer|subject)`). Only the
 * current owner's slot is merged into the snapshot; the shared `families.uiSession` section never
 * stores triage, so a signed-out or different account can never read another owner's triage.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import {
  parseInboxTriageSettingsPatch,
  readAccessibilitySettingsValues,
  readGeneralSettingsValues,
  readInboxTriageSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUiSessionSettingsValues,
  readUsageThresholdValues,
  type InboxTriageSettingsValues,
  type SettingsFamilies,
  type SettingsStatus,
  type SettingsWriteRequest,
  type UiSessionSettingsValues,
} from '../../appservice/contracts.js'

import { computeCommerceOwnerKey, LEGACY_UNOWNED_OWNER_KEY, type CommerceOwnerIdentity } from '../commerce/owner-envelope.js'
import { createDeviceSealer } from '../matter/draft-store.js'

/**
 * ADR-0392 D1: three states, never two. This lives here rather than in appservice/contracts.ts
 * on purpose — that file must not carry any second "unread" vocabulary (US-115, enforced by
 * reminder-discipline.spec.ts). The wire DTO stays `SettingsStatus`; the extra state is a local
 * fact the write path needs, not a new wire field.
 */
export type SettingsReadState = 'absent' | 'read' | 'unreadable'

export interface SettingsSnapshot extends SettingsStatus {
  readonly readState: SettingsReadState
  /** Named cause when readState is 'unreadable'; null otherwise. */
  readonly code: string | null
}

export interface SettingsStoreDeps {
  readonly file: string
  readonly now: () => string
  readonly randomKey: () => Buffer
  /** Resolves the live signed-in identity for owner-scoped UI state (inbox triage). */
  readonly resolveOwner?: () => CommerceOwnerIdentity | null
}

export interface SettingsStore {
  readonly snapshot: () => SettingsSnapshot
  /** Merge one validated patch and return the new snapshot; undefined means the write failed. */
  readonly save: (request: SettingsWriteRequest) => SettingsSnapshot | undefined
}

const FILE_VERSION = 'sage.settings.v1'
const INBOX_TRIAGE_OWNERS_KEY = 'inboxTriageByOwner'
const HEX_64_RE = /^[0-9a-f]{64}$/u
const MAX_INBOX_TRIAGE_OWNERS = 32
const MAX_SETTINGS_BYTES = 64 * 1024

interface ParsedSettingsDocument {
  readonly snapshot: SettingsSnapshot
  readonly baseFamilies: SettingsFamilies
  readonly triageByOwner: Readonly<Record<string, InboxTriageSettingsValues>>
}

function defaultFamilies(): SettingsFamilies {
  return {
    general: readGeneralSettingsValues(null),
    shortcuts: readShortcutSettingsValues(null),
    usage: readUsageThresholdValues(null),
    onboarding: readOnboardingSettingsValues(null),
    notifications: readNotificationSettingsValues(null),
    accessibility: readAccessibilitySettingsValues(null),
    uiSession: readUiSessionSettingsValues(null),
  }
}

function readInboxTriageMap(raw: unknown): Record<string, InboxTriageSettingsValues> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, InboxTriageSettingsValues> = {}
  let count = 0
  for (const [ownerKey, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_INBOX_TRIAGE_OWNERS) break
    if (ownerKey !== LEGACY_UNOWNED_OWNER_KEY && !HEX_64_RE.test(ownerKey)) continue
    const parsed = readInboxTriageSettingsValues(value)
    if (parsed === undefined) continue
    out[ownerKey] = parsed
    count += 1
  }
  return out
}

export function createSettings(deps: SettingsStoreDeps): SettingsStore {
  const sealer = createDeviceSealer({
    keyFile: join(deps.file, '..', '.device-key'),
    directory: join(deps.file, '..'),
    randomKey: deps.randomKey,
  })

  const currentOwnerKey = (): string => {
    const identity = deps.resolveOwner?.() ?? null
    if (identity === null || identity.issuer.trim() === '' || identity.subject.trim() === '') {
      return LEGACY_UNOWNED_OWNER_KEY
    }
    return computeCommerceOwnerKey(identity)
  }

  /**
   * Build the visible snapshot: the shared `families.uiSession` never carries triage, and only
   * the current owner's slot is merged in. Any triage hand-placed in the shared section is dropped.
   */
  const renderSnapshot = (
    baseFamilies: SettingsFamilies,
    triageByOwner: Readonly<Record<string, InboxTriageSettingsValues>>,
    savedAt: string | null,
    readState: SettingsReadState,
    code: string | null,
  ): SettingsSnapshot => {
    const { inboxTriage: _sharedTriage, ...sharedUiSession } = baseFamilies.uiSession
    const ownerTriage = triageByOwner[currentOwnerKey()]
    return {
      families: {
        ...baseFamilies,
        uiSession: ownerTriage === undefined ? sharedUiSession : { ...sharedUiSession, inboxTriage: ownerTriage },
      },
      savedAt,
      readState,
      code,
    }
  }

  /**
   * ADR-0392 D1. Only "the file does not exist" may fold to defaults. Every other failure —
   * oversize, seal failure, schema mismatch, read error — is `unreadable`, and `save` refuses on
   * it. Before this, `save` merged a one-key patch into the defaults and renamed that over the
   * real file, permanently replacing every other settings key and the whole general family.
   */
  const readDocument = (): ParsedSettingsDocument => {
    const defaults = defaultFamilies()
    const unreadable = (code: string): ParsedSettingsDocument => ({
      snapshot: renderSnapshot(defaults, {}, null, 'unreadable', code),
      baseFamilies: defaults,
      triageByOwner: {},
    })
    if (!existsSync(deps.file)) {
      return {
        snapshot: renderSnapshot(defaults, {}, null, 'absent', null),
        baseFamilies: defaults,
        triageByOwner: {},
      }
    }
    try {
      if (statSync(deps.file).size > MAX_SETTINGS_BYTES) return unreadable('settings-oversize')
      const opened = sealer.open(readFileSync(deps.file))
      if (opened === null || typeof opened !== 'object' || Array.isArray(opened)) return unreadable('settings-unreadable')
      const record = opened as Record<string, unknown>
      const savedAt = record.savedAt
      if (record.schemaVersion !== FILE_VERSION || typeof savedAt !== 'string') return unreadable('settings-schema-invalid')
      const families = record.families !== null && typeof record.families === 'object' && !Array.isArray(record.families)
        ? record.families as Record<string, unknown>
        : null
      // A file written before the general family existed has no `general` key. It must still read:
      // the family falls back per key to its defaults, and the document keeps its savedAt. Treating
      // that file as unavailable would turn every old root into a read failure.
      const sharedUiSession = readUiSessionSettingsValues(families?.uiSession)
      const { inboxTriage: _sharedTriage, ...sharedUiSessionOnly } = sharedUiSession
      const baseFamilies: SettingsFamilies = {
        general: readGeneralSettingsValues(families?.general),
        // R6: a document written before the shortcuts family existed reads as an empty list.
        shortcuts: readShortcutSettingsValues(families?.shortcuts),
        // ADR-0446: same rule — a document from before this family reads as "no alert set",
        // which is the truth for it, not a read failure.
        usage: readUsageThresholdValues(families?.usage),
        // S002: a document written before the guide existed reads as "not completed" — the
        // wizard then runs once and persists, which is the first-run truth for that install.
        onboarding: readOnboardingSettingsValues(families?.onboarding),
        // S069: a document written before the notification family existed reads as the Figma
        // defaults — in-app on, push/email off, DND off — which is the truth for that install.
        notifications: readNotificationSettingsValues(families?.notifications),
        accessibility: readAccessibilitySettingsValues(families?.accessibility),
        uiSession: sharedUiSessionOnly,
      }
      // RT-028: an unowned legacy slot can never inherit a named owner's triage and vice versa.
      const triageByOwner = readInboxTriageMap(record[INBOX_TRIAGE_OWNERS_KEY])
      return {
        snapshot: renderSnapshot(baseFamilies, triageByOwner, savedAt, 'read', null),
        baseFamilies,
        triageByOwner,
      }
    } catch {
      return unreadable('settings-unreadable')
    }
  }

  return {
    snapshot: () => readDocument().snapshot,
    save(request) {
      const document = readDocument()
      // D2: refuse over an unreadable record. Merging a patch into defaults and renaming that over
      // the file is silent destruction of everything the patch did not name.
      if (document.snapshot.readState === 'unreadable') return undefined
      let triageByOwner: Record<string, InboxTriageSettingsValues> = { ...document.triageByOwner }
      let uiSessionPatch: Partial<UiSessionSettingsValues> = {}
      if (request.family === 'uiSession') {
        // RT-028: strip triage from the shared family; it lives only in the current owner's slot.
        const { inboxTriage, ...rest } = request.patch
        uiSessionPatch = rest
        if (inboxTriage !== undefined) {
          const parsedTriage = parseInboxTriageSettingsPatch(inboxTriage)
          if (parsedTriage === undefined) return undefined
          const ownerKey = currentOwnerKey()
          if (!Object.hasOwn(triageByOwner, ownerKey) && Object.keys(triageByOwner).length >= MAX_INBOX_TRIAGE_OWNERS) {
            return undefined
          }
          triageByOwner = { ...triageByOwner, [ownerKey]: parsedTriage }
        }
      }
      // Each family merges only its own patch, and every other section is written back untouched:
      // a general save must never erase the shortcuts or usage section, or the reverse
      // (R2/R6/ADR-0446). Written as one line per family so adding a family cannot leave a stale
      // "other" slot behind — the nested-ternary form this replaced got harder to check with each
      // addition, and a wrong untouched slot is silent data loss.
      const families: SettingsFamilies = {
        general: request.family === 'general'
          ? readGeneralSettingsValues({ ...document.baseFamilies.general, ...request.patch })
          : document.baseFamilies.general,
        // R6: the patch is the complete binding list, so this family replaces wholesale.
        shortcuts: request.family === 'shortcuts'
          ? readShortcutSettingsValues(request.patch)
          : document.baseFamilies.shortcuts,
        usage: request.family === 'usage'
          ? readUsageThresholdValues({ ...document.baseFamilies.usage, ...request.patch })
          : document.baseFamilies.usage,
        // The wizard sends complete pick lists, so a present key replaces wholesale; absent
        // keys keep their saved value through the spread-then-read merge.
        onboarding: request.family === 'onboarding'
          ? readOnboardingSettingsValues({ ...document.baseFamilies.onboarding, ...request.patch })
          : document.baseFamilies.onboarding,
        notifications: request.family === 'notifications'
          ? readNotificationSettingsValues({ ...document.baseFamilies.notifications, ...request.patch })
          : document.baseFamilies.notifications,
        accessibility: request.family === 'accessibility'
          ? readAccessibilitySettingsValues({ ...document.baseFamilies.accessibility, ...request.patch })
          : document.baseFamilies.accessibility,
        uiSession: request.family === 'uiSession'
          ? readUiSessionSettingsValues({ ...document.baseFamilies.uiSession, ...uiSessionPatch })
          : document.baseFamilies.uiSession,
      }
      const savedAt = deps.now()
      try {
        const sealed = sealer.seal({
          schemaVersion: FILE_VERSION,
          families,
          ...(Object.keys(triageByOwner).length === 0 ? {} : { [INBOX_TRIAGE_OWNERS_KEY]: triageByOwner }),
          savedAt,
        })
        if (Buffer.byteLength(sealed) > MAX_SETTINGS_BYTES) return undefined
        if (!writeAtomicBytes0600(deps.file, sealed).ok) return undefined
      } catch {
        return undefined
      }
      return renderSnapshot(families, triageByOwner, savedAt, 'read', null)
    },
  }
}
