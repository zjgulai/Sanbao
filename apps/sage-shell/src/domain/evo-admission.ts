/**
 * WP20 / WP11.10 / A18 / A19 / V27 (ADR-0659 D4): 4-object admission standard, Store release
 * declaration trimming, and unified object placement resolver.
 *
 * Pure domain module (`src/domain/`): zero `node:*`, `electron`, `react`, or `product/` imports.
 */

import {
  BUSINESS_FOCUS_AREAS,
  getFocusAreaById,
  type BusinessScenarioId,
} from './business-scenarios-catalog.js'
import { isDeclaredExtensionPoint } from './evo-registry.js'

export type EvoObjectKind = 'workflow' | 'expert' | 'automation' | 'extension'

export type StoreReleaseState = 'released' | 'internal_only' | 'preparing' | 'withheld'

export type StoreActorRole = 'seller' | 'internal_beta'

export interface StoreReleaseDeclaration {
  readonly objectKind: EvoObjectKind
  readonly objectId: string
  readonly releaseState: StoreReleaseState
  readonly allowedUserRoles?: readonly StoreActorRole[]
}

export interface WorkflowAdmissionSpec {
  readonly kind: 'workflow'
  readonly slug: string
  readonly title: string
  readonly subScenarioId: string
  readonly inputsSchemaVersion: string
  readonly deliverables: readonly string[]
  readonly billingUnit: 'per_report' | 'per_run' | 'free'
  readonly requiredConnectors: readonly string[]
  readonly optionalConnectors: readonly string[]
  readonly leadExpertId: string
  readonly skillIds: readonly string[]
  readonly stepKnowledgeBaseIds: readonly string[]
  readonly minVerificationLevel: 'L0' | 'L1' | 'L2' | 'L3'
}

export interface ExpertAdmissionSpec {
  readonly kind: 'expert'
  readonly expertId: string
  readonly title: string
  readonly subScenarioIds: readonly string[]
  readonly defaultKnowledgeBaseIds: readonly string[]
  readonly skillIds: readonly string[]
}

export interface AutomationAdmissionSpec {
  readonly kind: 'automation'
  readonly definitionId: string
  readonly title: string
  /** E11: automations always run an explicit workflow via `workflow_ref`. */
  readonly executionRefKind: 'workflow_ref' | 'free_prompt'
  readonly workflowSlug: string
  readonly subScenarioId: string
  /** E12: single-run cost cap must remain undefined for automations. */
  readonly maxCreditsPerRun?: number | undefined
}

export interface ExtensionAdmissionSpec {
  readonly kind: 'extension'
  readonly id: string
  readonly extensionKind: 'plugin' | 'skill' | 'connector'
  readonly displayName: string
  readonly extensionPoint?: string
  readonly subScenarioId?: string
  readonly isKnowledgeMcp?: boolean
  readonly isBuiltinTool?: boolean
}

export type EvoAdmissionSpec =
  | WorkflowAdmissionSpec
  | ExpertAdmissionSpec
  | AutomationAdmissionSpec
  | ExtensionAdmissionSpec

export type ObjectAdmissionVerdict =
  | { readonly ok: true; readonly derivedScenarioId?: BusinessScenarioId }
  | {
      readonly ok: false
      readonly code:
        | 'admission-missing-field'
        | 'admission-orphan-subscenario'
        | 'admission-undeclared-extension-point'
        | 'admission-invalid-automation-ref'
      readonly field: string
    }

export type ResolvedObjectPlacement =
  | 'workflows'
  | 'experts'
  | 'automation'
  | 'extensions:plugins'
  | 'extensions:skills'
  | 'extensions:connectors'
  | 'knowledge_center'
  | 'builtin_tools'

const DEFAULT_VALID_SUB_IDS: ReadonlySet<string> = new Set(
  BUSINESS_FOCUS_AREAS.map((area) => area.subId),
)

function isNonBlank(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function validateWorkflowSpec(
  spec: WorkflowAdmissionSpec,
  validSubIds: ReadonlySet<string>,
): ObjectAdmissionVerdict {
  if (!isNonBlank(spec.slug)) return { ok: false, code: 'admission-missing-field', field: 'slug' }
  if (!isNonBlank(spec.title)) return { ok: false, code: 'admission-missing-field', field: 'title' }
  if (!isNonBlank(spec.subScenarioId)) return { ok: false, code: 'admission-missing-field', field: 'subScenarioId' }
  if (!validSubIds.has(spec.subScenarioId)) return { ok: false, code: 'admission-orphan-subscenario', field: 'subScenarioId' }
  if (!isNonBlank(spec.inputsSchemaVersion)) return { ok: false, code: 'admission-missing-field', field: 'inputsSchemaVersion' }
  if (spec.deliverables.length === 0) return { ok: false, code: 'admission-missing-field', field: 'deliverables' }
  if (!isNonBlank(spec.leadExpertId)) return { ok: false, code: 'admission-missing-field', field: 'leadExpertId' }
  const focus = getFocusAreaById(spec.subScenarioId)
  return focus === undefined
    ? { ok: true }
    : { ok: true, derivedScenarioId: focus.scenarioId }
}

function validateExpertSpec(
  spec: ExpertAdmissionSpec,
  validSubIds: ReadonlySet<string>,
): ObjectAdmissionVerdict {
  if (!isNonBlank(spec.expertId)) return { ok: false, code: 'admission-missing-field', field: 'expertId' }
  if (!isNonBlank(spec.title)) return { ok: false, code: 'admission-missing-field', field: 'title' }
  if (spec.subScenarioIds.length === 0) return { ok: false, code: 'admission-missing-field', field: 'subScenarioIds' }
  for (const subId of spec.subScenarioIds) {
    if (!validSubIds.has(subId)) return { ok: false, code: 'admission-orphan-subscenario', field: 'subScenarioIds' }
  }
  const primary = getFocusAreaById(spec.subScenarioIds[0]!)
  return primary === undefined ? { ok: true } : { ok: true, derivedScenarioId: primary.scenarioId }
}

function validateAutomationSpec(
  spec: AutomationAdmissionSpec,
  validSubIds: ReadonlySet<string>,
): ObjectAdmissionVerdict {
  if (!isNonBlank(spec.definitionId)) return { ok: false, code: 'admission-missing-field', field: 'definitionId' }
  if (!isNonBlank(spec.title)) return { ok: false, code: 'admission-missing-field', field: 'title' }
  if (spec.executionRefKind !== 'workflow_ref') return { ok: false, code: 'admission-invalid-automation-ref', field: 'executionRefKind' }
  if (spec.maxCreditsPerRun !== undefined) return { ok: false, code: 'admission-invalid-automation-ref', field: 'maxCreditsPerRun' }
  if (!isNonBlank(spec.workflowSlug)) return { ok: false, code: 'admission-missing-field', field: 'workflowSlug' }
  if (!validSubIds.has(spec.subScenarioId)) return { ok: false, code: 'admission-orphan-subscenario', field: 'subScenarioId' }
  const focus = getFocusAreaById(spec.subScenarioId)
  return focus === undefined ? { ok: true } : { ok: true, derivedScenarioId: focus.scenarioId }
}

function validateExtensionSpec(
  spec: ExtensionAdmissionSpec,
  validSubIds: ReadonlySet<string>,
): ObjectAdmissionVerdict {
  if (!isNonBlank(spec.id)) return { ok: false, code: 'admission-missing-field', field: 'id' }
  if (!isNonBlank(spec.displayName)) return { ok: false, code: 'admission-missing-field', field: 'displayName' }
  if (spec.extensionKind === 'plugin' && !isDeclaredExtensionPoint(spec.extensionPoint)) {
    return { ok: false, code: 'admission-undeclared-extension-point', field: 'extensionPoint' }
  }
  if (spec.subScenarioId !== undefined) {
    if (!validSubIds.has(spec.subScenarioId)) return { ok: false, code: 'admission-orphan-subscenario', field: 'subScenarioId' }
    const focus = getFocusAreaById(spec.subScenarioId)
    return focus === undefined ? { ok: true } : { ok: true, derivedScenarioId: focus.scenarioId }
  }
  return { ok: true }
}

/** Validate any Evo object spec against WP20 admission requirements and the 52-focus catalog. */
export function validateObjectAdmission(
  spec: EvoAdmissionSpec,
  validSubIds: ReadonlySet<string> = DEFAULT_VALID_SUB_IDS,
): ObjectAdmissionVerdict {
  switch (spec.kind) {
    case 'workflow':
      return validateWorkflowSpec(spec, validSubIds)
    case 'expert':
      return validateExpertSpec(spec, validSubIds)
    case 'automation':
      return validateAutomationSpec(spec, validSubIds)
    case 'extension':
      return validateExtensionSpec(spec, validSubIds)
  }
}

/** A19 / V27: Unreleased, internal-only (for seller role), or withheld objects fail closed in UI. */
export function isObjectVisibleToSeller(
  release: StoreReleaseDeclaration | undefined,
  actorRole: StoreActorRole = 'seller',
): boolean {
  if (release === undefined || release.releaseState === 'withheld') return false
  if (release.releaseState === 'internal_only') return actorRole === 'internal_beta'
  if (release.allowedUserRoles !== undefined && !release.allowedUserRoles.includes(actorRole)) {
    return false
  }
  return true
}

/** WP20.5: Determine canonical desktop placement; knowledge MCP -> knowledge_center, builtin -> builtin_tools. */
export function resolveObjectPlacement(spec: EvoAdmissionSpec): ResolvedObjectPlacement {
  if (spec.kind === 'workflow') return 'workflows'
  if (spec.kind === 'expert') return 'experts'
  if (spec.kind === 'automation') return 'automation'
  if (spec.isBuiltinTool === true) return 'builtin_tools'
  if (spec.isKnowledgeMcp === true) return 'knowledge_center'
  if (spec.extensionKind === 'plugin') return 'extensions:plugins'
  if (spec.extensionKind === 'skill') return 'extensions:skills'
  return 'extensions:connectors'
}
