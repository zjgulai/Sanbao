import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'

/** A09 D21: the runtime half of the expert catalogue. `designStatus` stays the design-time
 *  fact; this roster is projected from `/.sage/state` → `capability.agentPresets`, the
 *  runtime-effective preset list main observed from the live host. */
export interface DesktopExpertRoster {
  readonly observed: boolean
  readonly presets: readonly { readonly id: string; readonly enabled: boolean }[]
}

export type ExpertRuntimeState = 'runnable' | 'catalog-only' | 'preset-unavailable' | 'unverified'

export const EXPERT_RUNTIME_LABEL: Record<ExpertRuntimeState, string> = {
  runnable: '可运行',
  'catalog-only': '仅目录',
  'preset-unavailable': '预设未启用',
  unverified: '未核验',
}

/** Catalog-only is structural: no preset row exists for the id, so no surface may imply a
 *  runtime identity. Preset-unavailable means the roster answered but the row is missing or
 *  failed to activate. Unverified means the roster itself could not be read — never claim
 *  runnable on an unobserved roster. */
export function expertRuntimeState(expertId: string, roster: DesktopExpertRoster | undefined): ExpertRuntimeState {
  const presetId = EXPERT_PRESET_BUNDLES[expertId]?.presetId
  if (presetId === undefined) return 'catalog-only'
  if (roster === undefined || roster.observed !== true) return 'unverified'
  const row = roster.presets.find((preset) => preset.id === presetId)
  return row?.enabled === true ? 'runnable' : 'preset-unavailable'
}
