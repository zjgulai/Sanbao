/** Renderer-side contract for the expert directory routes (`/.sage/experts`, `/.sage/teams`).
 *  The wire shapes mirror `src/main/extensions/expert-directory-store.ts` records; main owns persistence,
 *  this module owns only the read side the pages consume. */

export interface CustomExpertEntry {
  readonly expertId: string
  readonly name: string
  readonly role: string
  readonly duty: string
  readonly style: string
  readonly skills: readonly string[]
  readonly tools: readonly string[]
  readonly knowledge: string
  readonly group: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ExpertTeamEntry {
  readonly teamId: string
  readonly name: string
  readonly memberRefs: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
}

export type ExpertDirectoryReadResult =
  | { readonly state: 'read'; readonly experts: readonly CustomExpertEntry[]; readonly capturedAt?: string }
  | { readonly state: 'read'; readonly teams: readonly ExpertTeamEntry[]; readonly capturedAt?: string }
  | { readonly state: 'unavailable' | string; readonly code?: string }

export async function fetchCustomExperts(): Promise<readonly CustomExpertEntry[]> {
  try {
    const response = await fetch('/.sage/experts')
    const body = await response.json() as { state?: string, experts?: readonly CustomExpertEntry[] }
    return body.state === 'read' && Array.isArray(body.experts) ? body.experts : []
  } catch {
    return []
  }
}

export async function fetchExpertTeams(): Promise<readonly ExpertTeamEntry[]> {
  try {
    const response = await fetch('/.sage/teams')
    const body = await response.json() as { state?: string, teams?: readonly ExpertTeamEntry[] }
    return body.state === 'read' && Array.isArray(body.teams) ? body.teams : []
  } catch {
    return []
  }
}

export async function postExpertDirectory(
  path: '/.sage/experts' | '/.sage/teams',
  body: Record<string, unknown>,
): Promise<{ readonly state: string, readonly id?: string, readonly code?: string, readonly message?: string }> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as { state: string, id?: string, code?: string, message?: string }
}
