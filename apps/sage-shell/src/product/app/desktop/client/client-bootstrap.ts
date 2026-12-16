import { SAGE_BOOTSTRAP_PATH, SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort()
  return keys.length === expected.length && keys.every((key, index) => key === expected[index])
}

/** T02 local-system bootstrap: the device facts the account entry may show. The parser is
 *  closed at every level — an unrecognized key or value fails to unavailable instead of being
 *  displayed unclassified. */
export type DesktopBootstrapRead =
  | {
      readonly kind: 'read'
      readonly state: {
        readonly runtime: 'ready' | 'unavailable' | 'recovering'
        readonly auth: 'signed-in' | 'signed-out' | 'pending'
        readonly theme: 'light' | 'dark' | 'system'
        readonly density: 'comfortable' | 'compact'
        /** A3: a failed auto-refresh the account surface must explain before re-login. */
        readonly identityFailure: 'identity-refresh-unavailable' | 'identity-refresh-rejected' | null
        /** ADR-0371: true only when this build runs with the local trial identity active. */
        readonly trialActive: boolean
      }
    }
  | { readonly kind: 'unavailable'; readonly code: string | null }

export function classifyBootstrapState(input: unknown): DesktopBootstrapRead {
  if (!isRecord(input)) return { kind: 'unavailable', code: null }
  if (typeof input.code === 'string') return { kind: 'unavailable', code: input.code }
  if (!exactKeys(input, ['auth', 'display', 'identityFailure', 'runtime', 'trialActive'])) return { kind: 'unavailable', code: null }
  const { runtime, auth, display } = input
  if (!isRecord(runtime) || !exactKeys(runtime, ['status'])) return { kind: 'unavailable', code: null }
  if (!isRecord(auth) || !exactKeys(auth, ['status'])) return { kind: 'unavailable', code: null }
  if (!isRecord(display) || !exactKeys(display, ['density', 'theme'])) return { kind: 'unavailable', code: null }
  if (runtime.status !== 'ready' && runtime.status !== 'unavailable' && runtime.status !== 'recovering') return { kind: 'unavailable', code: null }
  if (auth.status !== 'signed-in' && auth.status !== 'signed-out' && auth.status !== 'pending') return { kind: 'unavailable', code: null }
  if (display.theme !== 'light' && display.theme !== 'dark' && display.theme !== 'system') return { kind: 'unavailable', code: null }
  if (display.density !== 'comfortable' && display.density !== 'compact') return { kind: 'unavailable', code: null }
  if (input.identityFailure !== null
    && input.identityFailure !== 'identity-refresh-unavailable'
    && input.identityFailure !== 'identity-refresh-rejected') return { kind: 'unavailable', code: null }
  if (typeof input.trialActive !== 'boolean') return { kind: 'unavailable', code: null }
  return {
    kind: 'read',
    state: {
      runtime: runtime.status, auth: auth.status, theme: display.theme, density: display.density,
      identityFailure: input.identityFailure, trialActive: input.trialActive,
    },
  }
}

export async function readDesktopBootstrapState(): Promise<DesktopBootstrapRead> {
  try {
    const response = await fetch(SAGE_BOOTSTRAP_PATH, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { kind: 'unavailable', code: null }
    return classifyBootstrapState(await response.json())
  } catch {
    return { kind: 'unavailable', code: null }
  }
}
