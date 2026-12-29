import type { DesktopRead } from '../client/client.js'
import { selectDesktopMatter } from './matter-selection.js'

export type MatterCasSelectionOutcome =
  | { readonly state: 'selected'; readonly alreadyActive: boolean }
  | { readonly state: 'refused'; readonly code: string }

function readActiveContextStatus(read: DesktopRead, matterRef: string): {
  readonly matched: boolean
  readonly generation: number | null
} {
  if (read.kind !== 'read') return { matched: false, generation: null }
  const ctx = read.activeContext
  return {
    matched: ctx?.state === 'active' && ctx.matterId === matterRef,
    generation: ctx?.contextGeneration ?? null,
  }
}

/**
 * Select a matter with one CAS re-read retry. After actions that may already have switched the
 * active context (such as `promoteSideChatToTask`), pass `preferReadFirst: true` so a matching
 * context succeeds quietly without issuing a stale-generation POST.
 */
export async function selectMatterWithCasRetry(input: {
  readonly matterRef: string
  readonly expectedGeneration: number | null
  readonly readState: () => Promise<DesktopRead>
  readonly preferReadFirst?: boolean
}): Promise<MatterCasSelectionOutcome> {
  if (input.preferReadFirst !== true && input.expectedGeneration !== null) {
    const initial = await selectDesktopMatter(input.matterRef, input.expectedGeneration)
    if (initial.state === 'selected') return { state: 'selected', alreadyActive: false }
    const fresh = await input.readState()
    const status = readActiveContextStatus(fresh, input.matterRef)
    if (status.matched) return { state: 'selected', alreadyActive: true }
    if (status.generation !== null && status.generation !== input.expectedGeneration) {
      const retried = await selectDesktopMatter(input.matterRef, status.generation)
      return retried.state === 'selected'
        ? { state: 'selected', alreadyActive: false }
        : { state: 'refused', code: retried.code }
    }
    return { state: 'refused', code: initial.code }
  }

  const fresh = await input.readState()
  const status = readActiveContextStatus(fresh, input.matterRef)
  if (status.matched) return { state: 'selected', alreadyActive: true }
  if (status.generation === null) return { state: 'refused', code: 'active-context-unavailable' }
  const retried = await selectDesktopMatter(input.matterRef, status.generation)
  return retried.state === 'selected'
    ? { state: 'selected', alreadyActive: false }
    : { state: 'refused', code: retried.code }
}
