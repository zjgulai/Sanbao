/**
 * T-W6-02: the one home of the knowledge ownership / range copy.
 *
 * Both the external-base detail and the edit dialog render the same six layers and five
 * validation states. Duplicating the labels in either file would let one surface drift while the
 * other still reads a stale name, so the labels live here and both import them.
 */
import type { ExternalSourceRange, KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'

export const OWNERSHIP_LABELS: Readonly<Record<KnowledgeOwnershipScope, string>> = Object.freeze({
  personal: '我的',
  org: '组织',
  business_domain: '业务域',
  business_scenario: '经营场景',
  company: '公司',
  sage_pack: 'Sage 知识包（官方只读）',
})

export const OWNERSHIP_OPTIONS: readonly { readonly value: KnowledgeOwnershipScope, readonly label: string }[] =
  Object.freeze((Object.keys(OWNERSHIP_LABELS) as KnowledgeOwnershipScope[]).map((value) => ({
    value,
    label: OWNERSHIP_LABELS[value],
  })))

export const RANGE_VALIDATION_LABELS: Readonly<Record<ExternalSourceRange['validationState'], string>> = Object.freeze({
  pending: '待验证',
  verified: '已验证',
  inaccessible: '无法访问',
  unsupported: '不支持',
  stale: '失效',
})
