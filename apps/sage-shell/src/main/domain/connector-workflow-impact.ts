/**
 * T-W7-02: derive the workflow slugs a connector revocation would affect.
 *
 * Two local declaration families are scanned:
 *  1. `workflow_ref` automation definitions — a stored input value that equals the connector's
 *     server name, connection id, connector type or account id is a real dependency reference.
 *  2. Installed Playbook records — a step instruction naming `mcp__<server>__<tool>` is a real
 *     connector call. Free-text display names are deliberately not matched: they are not identity.
 *
 * No local record currently carries a first-class connector-ref column; the result is derived from
 * what is actually stored. An absent match stays an empty list, never a guessed slug.
 */
import type { AutomationDefinition, PlaybookRecord } from '../../appservice/contracts.js'

export interface ConnectorIdentityRefs {
  readonly serverName: string
  readonly connectionId?: string
  readonly connectorType?: string
  readonly accountId?: string
}

function lowered(values: readonly (string | undefined)[]): readonly string[] {
  return values
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim().toLowerCase())
}

export function connectorWorkflowSlugs(
  definitions: readonly AutomationDefinition[],
  playbooks: readonly PlaybookRecord[],
  refs: ConnectorIdentityRefs,
): readonly string[] {
  const slugs = new Set<string>()
  const inputValues = lowered([refs.connectionId, refs.connectorType, refs.accountId, refs.serverName])
  for (const definition of definitions) {
    if (definition.contentKind !== 'workflow_ref' || definition.workflow === undefined) continue
    const values = lowered(Object.values(definition.workflow.inputs).map((value) =>
      typeof value === 'string' ? value : undefined))
    if (values.some((value) => inputValues.includes(value))) slugs.add(definition.workflow.workflowSlug)
  }
  const toolRef = `mcp__${refs.serverName.toLowerCase()}__`
  for (const playbook of playbooks) {
    if (playbook.steps.some((step) => step.instruction.toLowerCase().includes(toolRef))) {
      slugs.add(playbook.playbookRef)
    }
  }
  return [...slugs].sort((left, right) => left.localeCompare(right, 'en'))
}
