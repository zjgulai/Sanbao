/** The locally stored settings families behind `/.sage/settings`.
 *
 * One sealed device document at `<root>/preferences/settings.v1` (schema `sage.settings.v1`,
 * mode 0600, shared `.device-key` with the display preferences), written atomically. The wire
 * parser lives in appservice/contracts.ts and is reused here, so what the route accepts and
 * what the file stores can never drift apart. A save failure is a refusal (undefined), never a
 * silent keep — the surface reverts to the stored value on its next read.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import {
  readGeneralSettingsValues,
  readNotificationSettingsValues,
  readOnboardingSettingsValues,
  readShortcutSettingsValues,
  readUsageThresholdValues,
  type SettingsFamilies,
  type SettingsStatus,
  type SettingsWriteRequest,
} from '../../appservice/contracts.js'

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
}

export interface SettingsStore {
  readonly snapshot: () => SettingsSnapshot
  /** Merge one validated patch and return the new snapshot; undefined means the write failed. */
  readonly save: (request: SettingsWriteRequest) => SettingsSnapshot | undefined
}

const FILE_VERSION = 'sage.settings.v1'

export function createSettings(deps: SettingsStoreDeps): SettingsStore {
  const sealer = createDeviceSealer({
    keyFile: join(deps.file, '..', '.device-key'),
    directory: join(deps.file, '..'),
    randomKey: deps.randomKey,
  })

  /**
   * ADR-0392 D1. Only "the file does not exist" may fold to defaults. Every other failure —
   * oversize, seal failure, schema mismatch, read error — is `unreadable`, and `save` refuses on
   * it. Before this, `save` merged a one-key patch into the defaults and renamed that over the
   * real file, permanently replacing every other settings key and the whole general family.
   */
  const read = (): SettingsSnapshot => {
    const defaults: SettingsFamilies = {
      general: readGeneralSettingsValues(null),
      shortcuts: readShortcutSettingsValues(null),
      usage: readUsageThresholdValues(null),
      onboarding: readOnboardingSettingsValues(null),
      notifications: readNotificationSettingsValues(null),
    }
    const absent: SettingsSnapshot = { families: defaults, savedAt: null, readState: 'absent', code: null }
    const unreadable = (code: string): SettingsSnapshot => ({ families: defaults, savedAt: null, readState: 'unreadable', code })
    if (!existsSync(deps.file)) return absent
    try {
      if (statSync(deps.file).size > 64 * 1024) return unreadable('settings-oversize')
      const opened = sealer.open(readFileSync(deps.file))
      if (opened === null || typeof opened !== 'object' || Array.isArray(opened)) return unreadable('settings-unreadable')
      const record = opened as Record<string, unknown>
      if (record.schemaVersion !== FILE_VERSION || typeof record.savedAt !== 'string') return unreadable('settings-schema-invalid')
      const families = record.families !== null && typeof record.families === 'object' && !Array.isArray(record.families)
        ? record.families as Record<string, unknown>
        : null
      // A file written before the general family existed has no `general` key. It must still read:
      // the family falls back per key to its defaults, and the document keeps its savedAt. Treating
      // that file as unavailable would turn every old root into a read failure.
      return {
        families: {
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
        },
        savedAt: record.savedAt,
        readState: 'read',
        code: null,
      }
    } catch {
      return unreadable('settings-unreadable')
    }
  }

  return {
    snapshot: read,
    save(request) {
      const current = read()
      // D2: refuse over an unreadable record. Merging a patch into defaults and renaming that over
      // the file is silent destruction of everything the patch did not name.
      if (current.readState === 'unreadable') return undefined
      // Each family merges only its own patch, and every other section is written back untouched:
      // a general save must never erase the shortcuts or usage section, or the reverse
      // (R2/R6/ADR-0446). Written as one line per family so adding a family cannot leave a stale
      // "other" slot behind — the nested-ternary form this replaced got harder to check with each
      // addition, and a wrong untouched slot is silent data loss.
      const families: SettingsFamilies = {
        general: request.family === 'general'
          ? readGeneralSettingsValues({ ...current.families.general, ...request.patch })
          : current.families.general,
        // R6: the patch is the complete binding list, so this family replaces wholesale.
        shortcuts: request.family === 'shortcuts'
          ? readShortcutSettingsValues(request.patch)
          : current.families.shortcuts,
        usage: request.family === 'usage'
          ? readUsageThresholdValues({ ...current.families.usage, ...request.patch })
          : current.families.usage,
        // The wizard sends complete pick lists, so a present key replaces wholesale; absent
        // keys keep their saved value through the spread-then-read merge.
        onboarding: request.family === 'onboarding'
          ? readOnboardingSettingsValues({ ...current.families.onboarding, ...request.patch })
          : current.families.onboarding,
        notifications: request.family === 'notifications'
          ? readNotificationSettingsValues({ ...current.families.notifications, ...request.patch })
          : current.families.notifications,
      }
      const savedAt = deps.now()
      try {
        if (!writeAtomicBytes0600(deps.file, sealer.seal({
          schemaVersion: FILE_VERSION,
          families,
          savedAt,
        })).ok) return undefined
      } catch {
        return undefined
      }
      return { families, savedAt, readState: 'read', code: null }
    },
  }
}
