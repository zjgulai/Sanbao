/** Ticket 020 (US-107~113) + ticket 047 (US-220~222): the eight persistable display
 * preferences, with one authoritative device value.
 *
 * The record keeps the states the surface must not merge (US-110): what was **requested** and when
 * it was last **saved**. What is *effective* is computed here: `system` resolves through the
 * desktop observation main owns (US-111), so a follower cannot claim a theme nobody observed.
 *
 * The 047 expansion widens the same record from three items to eight — the same port, the same
 * envelope, one value. A record sealed by the three-item build is a version this build never
 * wrote: it reads back as defaults, never as a half-adopted eight-item value.
 */
import {  } from 'node:crypto'
import { existsSync, readFileSync, renameSync, statSync } from 'node:fs'
import { writeAtomicBytes0600 } from '../../persistence/atomic-json-store.js'
import { join } from 'node:path'

import type { DisplayPreferenceValues } from '../../appservice/contracts.js'
import { DEFAULT_DISPLAY_PREFERENCE_VALUES } from '../../appservice/contracts.js'

import { createDeviceSealer } from '../matter/draft-store.js'

export type PreferenceValues = DisplayPreferenceValues

export interface PreferencesSnapshot {
  readonly requested: PreferenceValues
  /** null until the first successful save: "立即保存" wording never stands in for this (US-110). */
  readonly savedAt: string | null
  /** The theme actually in effect; null when `system` was requested but nothing observed it. */
  readonly effectiveTheme: 'light' | 'dark' | null
  readonly systemDark: boolean | null
  /** Theme and density apply live; the remaining six values are persisted for later RUNTIME-03 slices. */
  readonly applies: 'live'
  /**
   * Which of the three read outcomes produced this snapshot.
   *
   * `absent` and `read` are the states the surface has always shown. `unreadable` means the record
   * EXISTS but could not be trusted (seal failure, version mismatch, oversize, unparseable). It must
   * not read as "never saved": `requested` then carries the defaults only because there is nothing
   * better to render, and a save on top of it would persist those defaults over the user's real
   * values — which is the data loss this field exists to stop.
   */
  readonly readState: 'absent' | 'read' | 'unreadable'
}

export interface PreferencesStoreDeps {
  readonly file: string
  readonly now: () => string
  readonly randomKey: () => Buffer
}

export interface PreferencesStore {
  readonly snapshot: (systemDark: boolean | null) => PreferencesSnapshot
  /** Save a patch and return the new snapshot; a write failure is a refusal, not a silent keep. */
  readonly save: (patch: Partial<PreferenceValues>, systemDark: boolean | null) => PreferencesSnapshot | undefined
}

const DEFAULTS: PreferenceValues = DEFAULT_DISPLAY_PREFERENCE_VALUES
const FILE_VERSION = 'sage.preferences.v2'

function readValues(value: unknown): PreferenceValues {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return DEFAULTS
  const record = value as Record<string, unknown>
  const theme = record.theme === 'light' || record.theme === 'dark' || record.theme === 'system' ? record.theme : DEFAULTS.theme
  const language = record.language === 'zh' || record.language === 'en' ? record.language : DEFAULTS.language
  const density = record.density === 'follow' || record.density === 'comfortable' || record.density === 'compact' ? record.density : DEFAULTS.density
  const fontStyle = record.fontStyle === 'sans' || record.fontStyle === 'serif' ? record.fontStyle : DEFAULTS.fontStyle
  const contentWidth = record.contentWidth === 'standard' || record.contentWidth === 'wide' ? record.contentWidth : DEFAULTS.contentWidth
  const terminalTheme = record.terminalTheme === 'follow' || record.terminalTheme === 'manual' ? record.terminalTheme : DEFAULTS.terminalTheme
  const fileIcons = record.fileIcons === 'product' || record.fileIcons === 'material' ? record.fileIcons : DEFAULTS.fileIcons
  const iconAppearance = record.iconAppearance === 'system' || record.iconAppearance === 'light' || record.iconAppearance === 'dark' ? record.iconAppearance : DEFAULTS.iconAppearance
  // Preserve explicit user choice across all 6 shipped styles (including `fashion-editorial`), while absent
  // or unrecognized values fall back cleanly to DEFAULTS.style (`sage`).
  const style = record.style === 'sage' || record.style === 'sharp-electric' || record.style === 'fashion-editorial' || record.style === 'comfortable-legible' || record.style === 'minimal-focus' || record.style === 'dark' ? record.style : DEFAULTS.style
  return { theme, language, density, fontStyle, contentWidth, terminalTheme, fileIcons, iconAppearance, style }
}

function resolveTheme(values: PreferenceValues, systemDark: boolean | null): 'light' | 'dark' | null {
  if (values.theme !== 'system') return values.theme
  return systemDark === null ? null : systemDark ? 'dark' : 'light'
}

export function createPreferences(deps: PreferencesStoreDeps): PreferencesStore {
  const sealer = createDeviceSealer({
    keyFile: join(deps.file, '..', '.device-key'),
    directory: join(deps.file, '..'),
    randomKey: deps.randomKey,
  })

  /**
   * Three outcomes, not two.
   *
   * The old shape folded five different facts into one: file absent (75), oversize (77), seal
   * failure (79), version/shape mismatch (81), and any thrown read (83). All returned
   * `{ values: DEFAULTS, savedAt: null }` — indistinguishable from "the user never saved". That is
   * not just a missing message: `save()` merges a one-field patch onto this record and writes the
   * whole thing back, so a single changed preference would persist DEFAULTS over the other seven.
   */
  const read = (): { values: PreferenceValues, savedAt: string | null, readState: 'absent' | 'read' | 'unreadable' } => {
    // Only "the file does not exist" is genuinely the default state. Everything else is a record
    // that exists and could not be trusted.
    if (!existsSync(deps.file)) return { values: DEFAULTS, savedAt: null, readState: 'absent' }
    try {
      // A v2 record is eight short strings plus two scalars; 64 KiB is already far beyond any
      // legitimate size, so an oversize file is a corrupt file, not an empty one.
      if (statSync(deps.file).size > 64 * 1024) return { values: DEFAULTS, savedAt: null, readState: 'unreadable' }
      const opened = sealer.open(readFileSync(deps.file))
      if (opened === null || typeof opened !== 'object' || Array.isArray(opened)) {
        return { values: DEFAULTS, savedAt: null, readState: 'unreadable' }
      }
      const record = opened as Record<string, unknown>
      // A record written by an older build is still the user's record: it must not be treated as
      // "nothing saved", or the next save would replace it wholesale.
      if (record.schemaVersion !== FILE_VERSION || typeof record.savedAt !== 'string') {
        return { values: DEFAULTS, savedAt: null, readState: 'unreadable' }
      }
      return { values: readValues(record.values), savedAt: record.savedAt, readState: 'read' }
    } catch {
      return { values: DEFAULTS, savedAt: null, readState: 'unreadable' }
    }
  }

  const snapshotOf = (
    record: { values: PreferenceValues, savedAt: string | null, readState: 'absent' | 'read' | 'unreadable' },
    systemDark: boolean | null,
  ): PreferencesSnapshot => ({
    requested: record.values,
    savedAt: record.savedAt,
    effectiveTheme: resolveTheme(record.values, systemDark),
    systemDark,
    applies: 'live',
    readState: record.readState,
  })

  return {
    snapshot: (systemDark) => snapshotOf(read(), systemDark),
    save(patch, systemDark) {
      const current = read()
      // Refuse a partial one-field patch over an unreadable record so we never overwrite the
      // other eight fields with defaults. However, when the caller submits a full 9-key record
      // (e.g. from AppearancePane) or the device key file itself was lost while the sealed
      // envelope is intact, back up the unreadable file to .corrupt-* and self-heal.
      if (current.readState === 'unreadable') {
        const isFullRecord = (
          patch.theme !== undefined && patch.language !== undefined && patch.density !== undefined
          && patch.fontStyle !== undefined && patch.contentWidth !== undefined && patch.terminalTheme !== undefined
          && patch.fileIcons !== undefined && patch.iconAppearance !== undefined && patch.style !== undefined
        )
        if (!isFullRecord) return undefined
        try {
          renameSync(deps.file, `${deps.file}.corrupt-${String(Date.now())}`)
        } catch {
          return undefined
        }
      }
      const values = readValues({ ...current.values, ...patch })
      const savedAt = deps.now()
      // A failed write must not read back as saved: the surface reverts to the stored value.
      try {
        if (!writeAtomicBytes0600(deps.file, sealer.seal({ schemaVersion: FILE_VERSION, values, savedAt })).ok) return undefined
      } catch {
        return undefined
      }
      return snapshotOf({ values, savedAt, readState: 'read' }, systemDark)
    },
  }
}
