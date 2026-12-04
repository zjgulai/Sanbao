/** E2E-09 helpers extracted from `page.tsx` to preserve the 800-line ceiling. */
import type { ExpertTeamEntry } from './expert-directory.js'

export interface PlaybookStepDraft {
  readonly instruction: string
  readonly expertRef: string | null
  readonly dependsOn?: readonly number[]
}

export interface PlaybookDraft {
  readonly name: string
  readonly steps: readonly { readonly instruction: string; readonly expertRef: string }[]
}

export function buildTeamPlaybookDraft(
  team: ExpertTeamEntry,
  members: readonly { readonly id: string; readonly title: string; readonly alias: string }[],
): PlaybookDraft {
  const steps = members.length > 0
    ? members.map((member, index) => ({
      instruction: `第 ${String(index + 1)} 步 · 由${member.alias !== '' ? `${member.alias}（${member.title}）` : member.title}完成本席分工分析`,
      expertRef: member.id,
    }))
    : [{ instruction: `围绕「${team.name}」执行协同分工任务`, expertRef: '' }]
  return {
    name: `${team.name} 协同流程`,
    steps,
  }
}

export async function runDesktopPlaybook(playbookRef: string, onStarted: () => void): Promise<string | null> {
  const res = await fetch('/.sage/playbook', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'run', playbookRef }),
  }).catch(() => null)
  if (res === null || !res.ok) return 'playbook-request-failed'
  const out = await res.json().catch(() => null) as { state?: string; code?: string } | null
  if (out?.state !== 'started') return out?.code ?? 'playbook-not-started'
  onStarted()
  return null
}

export async function saveDesktopPlaybook(
  request: { readonly name: string; readonly steps: readonly PlaybookStepDraft[] },
  onSaved: () => void,
): Promise<string | null> {
  const response = await fetch('/.sage/playbook', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'save', name: request.name, steps: request.steps, savedFrom: 'orchestration' }),
  }).catch(() => null)
  if (response === null || !response.ok) return 'playbook-request-failed'
  const outcome = await response.json().catch(() => null) as { state?: string; code?: string } | null
  if (outcome?.state !== 'saved') return outcome?.code ?? 'playbook-not-saved'
  onSaved()
  return null
}

export async function updateDesktopPlaybook(
  request: { readonly playbookRef: string; readonly name: string; readonly steps: readonly PlaybookStepDraft[] },
  onUpdated: () => void,
): Promise<string | null> {
  const response = await fetch('/.sage/playbook', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'update', playbookRef: request.playbookRef, name: request.name, steps: request.steps }),
  }).catch(() => null)
  if (response === null || !response.ok) return 'playbook-request-failed'
  const outcome = await response.json().catch(() => null) as { state?: string; code?: string } | null
  if (outcome?.state !== 'saved') return outcome?.code ?? 'playbook-not-saved'
  onUpdated()
  return null
}

export async function deleteDesktopPlaybook(
  playbookRef: string,
  onDeleted: () => void,
): Promise<string | null> {
  const response = await fetch('/.sage/playbook', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'delete', playbookRef }),
  }).catch(() => null)
  if (response === null || !response.ok) return 'playbook-request-failed'
  const outcome = await response.json().catch(() => null) as { state?: string; code?: string } | null
  if (outcome?.state !== 'deleted') return outcome?.code ?? 'playbook-not-deleted'
  onDeleted()
  return null
}
