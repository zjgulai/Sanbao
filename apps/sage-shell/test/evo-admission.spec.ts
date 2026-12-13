import { describe, expect, it } from 'vitest'

import {
  isObjectVisibleToSeller,
  resolveObjectPlacement,
  validateObjectAdmission,
  type AutomationAdmissionSpec,
  type ExpertAdmissionSpec,
  type ExtensionAdmissionSpec,
  type StoreReleaseDeclaration,
  type WorkflowAdmissionSpec,
} from '../src/domain/evo-admission.js'

const VALID_WORKFLOW: WorkflowAdmissionSpec = {
  kind: 'workflow',
  slug: 'user-sentiment-analysis',
  title: '用户情绪分析',
  subScenarioId: '2.1',
  inputsSchemaVersion: '1.0',
  deliverables: ['分析简报', '主题编码表', '合规客服话术'],
  billingUnit: 'per_report',
  requiredConnectors: [],
  optionalConnectors: ['amazon-sp-api'],
  leadExpertId: 'AGT-006',
  skillIds: ['voc-sentiment-cluster'],
  stepKnowledgeBaseIds: ['kb-voc-core'],
  minVerificationLevel: 'L2',
}

describe('WP20 / A18 / A19 / V27 evo-admission guard', () => {
  it('validates all four Evo object types and derives canonical scenarioId from subScenarioId', () => {
    expect(validateObjectAdmission(VALID_WORKFLOW)).toEqual({
      ok: true,
      derivedScenarioId: 'product_opportunity_improvement',
    })

    const expert: ExpertAdmissionSpec = {
      kind: 'expert',
      expertId: 'AGT-032',
      title: '效果广告投放',
      subScenarioIds: ['3.4', 'TT4'],
      defaultKnowledgeBaseIds: ['kb-agent-qa'],
      skillIds: ['amazon-ppc-campaign-manager'],
    }
    expect(validateObjectAdmission(expert)).toEqual({
      ok: true,
      derivedScenarioId: 'store_growth_promotions',
    })

    const automation: AutomationAdmissionSpec = {
      kind: 'automation',
      definitionId: 'auto-weekly-voc',
      title: '每周差评复盘',
      executionRefKind: 'workflow_ref',
      workflowSlug: 'user-sentiment-analysis',
      subScenarioId: '2.1',
    }
    expect(validateObjectAdmission(automation)).toEqual({
      ok: true,
      derivedScenarioId: 'product_opportunity_improvement',
    })

    const skill: ExtensionAdmissionSpec = {
      kind: 'extension',
      id: 'listing-check',
      extensionKind: 'skill',
      displayName: '上新文案核查',
      subScenarioId: '1.3',
    }
    expect(validateObjectAdmission(skill)).toEqual({
      ok: true,
      derivedScenarioId: 'market_entry_listing',
    })
  })

  it('rejects missing fields, orphan subScenarioId (A18), invalid automation refs, and undeclared extension points', () => {
    expect(validateObjectAdmission({ ...VALID_WORKFLOW, subScenarioId: '99.9' })).toEqual({
      ok: false,
      code: 'admission-orphan-subscenario',
      field: 'subScenarioId',
    })
    expect(validateObjectAdmission({ ...VALID_WORKFLOW, deliverables: [] })).toEqual({
      ok: false,
      code: 'admission-missing-field',
      field: 'deliverables',
    })
    expect(validateObjectAdmission({
      kind: 'automation',
      definitionId: 'auto-bad',
      title: '自由提示词自动化',
      executionRefKind: 'free_prompt',
      workflowSlug: 'user-sentiment-analysis',
      subScenarioId: '2.1',
    })).toEqual({
      ok: false,
      code: 'admission-invalid-automation-ref',
      field: 'executionRefKind',
    })
    expect(validateObjectAdmission({
      kind: 'automation',
      definitionId: 'auto-cap',
      title: '带费用上限自动化',
      executionRefKind: 'workflow_ref',
      workflowSlug: 'user-sentiment-analysis',
      subScenarioId: '2.1',
      maxCreditsPerRun: 100,
    })).toEqual({
      ok: false,
      code: 'admission-invalid-automation-ref',
      field: 'maxCreditsPerRun',
    })
    expect(validateObjectAdmission({
      kind: 'extension',
      id: 'bad-plugin',
      extensionKind: 'plugin',
      displayName: '未声明扩展点插件',
      extensionPoint: 'network',
    })).toEqual({
      ok: false,
      code: 'admission-undeclared-extension-point',
      field: 'extensionPoint',
    })
  })

  it('trims unreleased, withheld, and internal-only Store declarations before seller render (A19 / V27)', () => {
    const released: StoreReleaseDeclaration = { objectKind: 'workflow', objectId: 'user-sentiment-analysis', releaseState: 'released' }
    const preparing: StoreReleaseDeclaration = { objectKind: 'workflow', objectId: 'ad-diagnosis', releaseState: 'preparing' }
    const internalOnly: StoreReleaseDeclaration = { objectKind: 'workflow', objectId: 'canary', releaseState: 'internal_only' }
    const withheld: StoreReleaseDeclaration = { objectKind: 'workflow', objectId: 'blocked', releaseState: 'withheld' }

    expect(isObjectVisibleToSeller(released, 'seller')).toBe(true)
    expect(isObjectVisibleToSeller(preparing, 'seller')).toBe(true)
    expect(isObjectVisibleToSeller(internalOnly, 'seller')).toBe(false)
    expect(isObjectVisibleToSeller(internalOnly, 'internal_beta')).toBe(true)
    expect(isObjectVisibleToSeller(withheld, 'seller')).toBe(false)
    expect(isObjectVisibleToSeller(withheld, 'internal_beta')).toBe(false)
    expect(isObjectVisibleToSeller(undefined, 'seller')).toBe(false)
  })

  it('resolves WP20.5 placement across workflows, experts, extensions, knowledge center, and builtin tools', () => {
    expect(resolveObjectPlacement(VALID_WORKFLOW)).toBe('workflows')
    expect(resolveObjectPlacement({
      kind: 'extension',
      id: 'kb-agent-qa',
      extensionKind: 'connector',
      displayName: '广告知识连接',
      isKnowledgeMcp: true,
    })).toBe('knowledge_center')
    expect(resolveObjectPlacement({
      kind: 'extension',
      id: 'roas-calc',
      extensionKind: 'plugin',
      displayName: '确定性核算工具',
      extensionPoint: 'system_tools',
      isBuiltinTool: true,
    })).toBe('builtin_tools')
    expect(resolveObjectPlacement({
      kind: 'extension',
      id: 'modlens',
      extensionKind: 'plugin',
      displayName: 'ModLens',
      extensionPoint: 'visualization',
    })).toBe('extensions:plugins')
  })
})
