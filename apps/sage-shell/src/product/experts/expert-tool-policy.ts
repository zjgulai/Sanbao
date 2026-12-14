/**
 * A21 / MKB-07 + T-W4-05 (WP11.7): role-scoped tool surface from **explicit declarations**.
 *
 * Delegates canonical profile tables & category mapping to `base/expert-tool-policy-core.ts`
 * so Host runtime enforcement and UI surfaces evaluate the exact same 53-seat boundaries.
 */
import {
  EXPERT_TOOL_PROFILES,
  GROUP_TOOL_PROFILES,
  MANAGER_TOOL_PROFILES,
  resolveBuiltinSeatPolicy,
  summarizeApprovalRisk,
  toolCategoryOf,
  type ApprovalRiskSummary,
  type ExpertToolDeclaration,
  type ExpertToolPolicy,
  type ExpertToolProfileId,
} from '../../base/expert-tool-policy-core.js'
import { EXPERT_PRESET_BUNDLES } from './expert-skill-bundles.js'
import { EXPERT_REGISTRY } from '../expert-registry.generated.js'

export {
  summarizeApprovalRisk,
  toolCategoryOf,
  type ApprovalRiskSummary,
  type ExpertToolDeclaration,
  type ExpertToolPolicy,
  type ExpertToolProfileId,
}

const presetToExpertId = (): ReadonlyMap<string, string> => new Map(
  Object.entries(EXPERT_PRESET_BUNDLES).map(([expertId, bundle]) => [bundle.presetId.toLowerCase(), expertId]),
)

function profileOf(id: string | undefined): ExpertToolPolicy {
  if (id === undefined || id === '') return EXPERT_TOOL_PROFILES.undeclared
  const manager = MANAGER_TOOL_PROFILES[id]
  if (manager !== undefined) return EXPERT_TOOL_PROFILES[manager]
  if (id.startsWith('MGT-')) return EXPERT_TOOL_PROFILES['read-only-advisory']
  const expert = EXPERT_REGISTRY.experts.find((entry) => entry.id === id)
  if (expert === undefined) return resolveBuiltinSeatPolicy(id)
  const groupProfile = expert.group === null ? undefined : GROUP_TOOL_PROFILES[expert.group]
  return groupProfile === undefined ? EXPERT_TOOL_PROFILES.undeclared : EXPERT_TOOL_PROFILES[groupProfile]
}

export function resolveExpertToolPolicy(input: string | ExpertToolDeclaration): ExpertToolPolicy {
  if (typeof input === 'string') {
    const id = input.trim().split(/\s+/u)[0] ?? ''
    return profileOf(id)
  }
  if (input.declaredCategories !== undefined) {
    const allowed = [...new Set(input.declaredCategories.filter((category) => category !== ''))]
    return {
      profileId: allowed.length === 0 ? 'undeclared' : 'workspace-authoring',
      label: allowed.length === 0 ? EXPERT_TOOL_PROFILES.undeclared.label : '按角色显式声明',
      allowedCategories: allowed,
      promptDirective: allowed.length === 0
        ? EXPERT_TOOL_PROFILES.undeclared.promptDirective
        : `工具最小权限约束：仅允许角色声明的 ${allowed.join(' / ')} 类工具；未声明的能力默认不可用`,
    }
  }
  if (input.group !== undefined) {
    const profile = GROUP_TOOL_PROFILES[input.group]
    return profile === undefined ? EXPERT_TOOL_PROFILES.undeclared : EXPERT_TOOL_PROFILES[profile]
  }
  if (input.expertId !== undefined) return profileOf(input.expertId)
  if (input.presetId !== undefined) {
    const expertId = presetToExpertId().get(input.presetId.toLowerCase())
    return profileOf(expertId ?? input.presetId)
  }
  return EXPERT_TOOL_PROFILES.undeclared
}
