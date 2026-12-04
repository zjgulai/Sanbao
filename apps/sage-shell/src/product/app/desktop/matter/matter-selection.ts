import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

type SelectionOutcome = { readonly state: 'selected' } | { readonly state: 'refused'; readonly code: string }

export async function selectDesktopMatter(matterId: string, expectedContextGeneration: number): Promise<SelectionOutcome> {
  try {
    const response = await fetch('/.sage/context/select', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterId, expectedContextGeneration }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (response.ok && isRecord(result) && result.state === 'selected' && isRecord(result.context)
      && result.context.state === 'active' && result.context.matterId === matterId
      && typeof result.context.contextGeneration === 'number'
      && Number.isSafeInteger(result.context.contextGeneration)
      && result.context.contextGeneration > expectedContextGeneration) return { state: 'selected' }
    return { state: 'refused', code: isRecord(result) && typeof result.code === 'string' && result.code.trim() !== ''
      ? result.code : 'active-context-unavailable' }
  } catch {
    return { state: 'refused', code: 'active-context-unavailable' }
  }
}
