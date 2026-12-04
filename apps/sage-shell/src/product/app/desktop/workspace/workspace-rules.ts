/** Figma 帧 17: workspace-scoped convention rules — device-local ledger behind
 *  `/.sage/workspace-rules`. `unavailable` names its reason and never renders as an
 *  empty rule list. Writes are the four named acts; the store stamps ids, timestamps
 *  and version numbers. */
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { WorkspaceRuleWriteOutcome, WorkspaceRulesRead } from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

export type { WorkspaceRuleRecord, WorkspaceRuleVersion, WorkspaceRuleWriteOutcome, WorkspaceRulesRead } from '../../../../appservice/contracts.js'

type WorkspaceRulePostBody =
  | { readonly action: 'rule-create'; readonly workspaceRef: string; readonly title: string; readonly body: string }
  | { readonly action: 'rule-update'; readonly ruleId: string; readonly title?: string; readonly body?: string }
  | { readonly action: 'rule-remove'; readonly ruleId: string }
  | { readonly action: 'rule-rollback'; readonly ruleId: string; readonly version: number }

export async function fetchWorkspaceRules(): Promise<WorkspaceRulesRead> {
  try {
    const response = await fetch('/.sage/workspace-rules', { cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS) })
    const body: unknown = await response.json().catch(() => undefined)
    if (!isRecord(body)) return { state: 'unavailable' }
    if (body.state === 'read' && Array.isArray(body.rules)) {
      return body as unknown as WorkspaceRulesRead
    }
    return { state: 'unavailable' }
  } catch {
    return { state: 'unavailable' }
  }
}

export async function postWorkspaceRule(request: WorkspaceRulePostBody): Promise<WorkspaceRuleWriteOutcome | { readonly state: 'unavailable' }> {
  try {
    const response = await fetch('/.sage/workspace-rules', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!isRecord(body)) return { state: 'unavailable' }
    if (body.state === 'saved' || body.state === 'rejected') return body as unknown as WorkspaceRuleWriteOutcome
    return { state: 'unavailable' }
  } catch {
    return { state: 'unavailable' }
  }
}
