/**
 * ADR-0334: the instance credential port over the host bridge.
 *
 * Values are write-only end to end: this module never returns, logs, caches or echoes a secret,
 * and the describe half answers only presence/source/writability for the app-owned names. The
 * host handler keeps its own name allowlist; this port mirrors it so a bad name is refused
 * before any bridge call, and both directions require an identity session (a signed-out app
 * must not accept or probe secrets).
 */
import type { CredentialEntryView, CredentialOutcome } from '../../appservice/contracts.js'
import { admitDeviceInstanceConfig } from '../../appservice/device-instance-config-admission.js'
import { asBridgeAnswer, type BridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'

/** The names this product addresses. Mirrors the host handler's allowlist deliberately: the
 *  describe loop and the write guard must agree, and the spec pins the agreement. */
export const APP_CREDENTIAL_NAMES: readonly string[] = [
  'DEEPSEEK_API_KEY',
  'FEISHU_APP_CREDENTIAL',
  'WECOM_APP_CREDENTIAL',
  'DINGTALK_APP_CREDENTIAL',
  'TELEGRAM_BOT_CREDENTIAL',
  'STORE_MCP_API_KEY',
  'EMAIL_NOTIFICATION_CREDENTIAL',
]

/** ADR-0515 D5: the only names the main-side resolver will ask the bridge for — mirrors the
 *  host's PLATFORM_CREDENTIAL_NAMES. The returned value lives only inside the caller's frame
 *  (the inbox platform provider); this module never logs, caches, or persists it. */
export const PLATFORM_CREDENTIAL_NAMES: readonly string[] = [
  'FEISHU_APP_CREDENTIAL', 'WECOM_APP_CREDENTIAL', 'DINGTALK_APP_CREDENTIAL', 'TELEGRAM_BOT_CREDENTIAL',
]

async function callBridgeAnswer(
  callBridge: BridgeCaller,
  endpoint: string,
  payload: readonly unknown[],
): Promise<BridgeAnswer> {
  // A refusal arrives two ways across the seam: a resolved {ok:false, code} answer, or a
  // rejected promise carrying {code} (the host-process bridge rejects failed calls). Both are
  // the honest named cause; collapsing the rejection into a blanket failure would hide it.
  try {
    return asBridgeAnswer(await callBridge(endpoint, payload))
  } catch (error) {
    const code = error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : 'bridge-unreachable'
    return { ok: false, code }
  }
}

function describeEntry(name: string, raw: unknown): CredentialEntryView {
  const record = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const source = record.source === 'env' || record.source === 'file' ? record.source : null
  return {
    name,
    configured: record.configured === true,
    source: record.configured === true ? source : null,
    writable: record.writable === true,
  }
}

export interface SealedCredentialStorePort {
  isAvailable(): boolean
  setSecret(name: string, plaintext: string): { readonly ok: true } | { readonly ok: false; readonly code: string }
  deleteSecret(name: string): boolean
  migrateAndScrubHarnessCredentialsYaml(harnessHome: string): { readonly migrated: number; readonly scrubbed: number }
}

export interface CredentialsPortOptions {
  readonly sealedStore?: SealedCredentialStorePort
  readonly harnessHome?: string
}

export function createCredentials(
  callBridge: BridgeCaller,
  identitySession: () => unknown | null,
  options?: CredentialsPortOptions,
) {
  return async (request: {
    readonly action: 'describe' | 'set' | 'unset'
    readonly name: string
    readonly value?: string
  }): Promise<CredentialOutcome> => {
    const admission = admitDeviceInstanceConfig({ operation: 'credentials', identitySession })
    if (admission.state === 'refused') {
      return { state: 'refused', code: admission.code, retryable: admission.retryable }
    }
    // Per-name authorization is the host's call (fixed set ∪ refs declared by saved model
    // routes); the route parser already enforced the POSIX ref grammar at the boundary. The
    // earlier fixed-name gate here made declared refs unreachable — caught by the 018-closeout
    // live proof (the "written but never exercised" class).
    if (request.action === 'describe') {
      // One requested name per read: the instance card asks for its fixed name, the model rows
      // ask for their declared refs. The host answers presence/source for whatever name the
      // route accepted.
      const answer = await callBridgeAnswer(callBridge, 'credentials/describe', [{ name: request.name }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      return { state: 'read', entries: [describeEntry(request.name, answer.result)] }
    }
    if (request.action === 'unset') {
      if (options?.sealedStore !== undefined) {
        if (!options.sealedStore.isAvailable()) {
          return { state: 'refused', code: 'safe-storage-unavailable', retryable: false }
        }
        const answer = await callBridgeAnswer(callBridge, 'credentials/unsetSealed', [{ name: request.name }])
        if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
        options.sealedStore.deleteSecret(request.name)
        return { state: 'removed', name: request.name }
      }
      const answer = await callBridgeAnswer(callBridge, 'credentials/unset', [{ name: request.name }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      return { state: 'removed', name: request.name }
    }
    // The value never leaves this call frame: no local state, no log line, no echo.
    // Wave F1: when `sealedStore` is wired, NEVER fall back to plaintext `credentials/set` if OS keychain is unavailable.
    if (options?.sealedStore !== undefined) {
      if (!options.sealedStore.isAvailable()) {
        return { state: 'refused', code: 'safe-storage-unavailable', retryable: false }
      }
      const answer = await callBridgeAnswer(callBridge, 'credentials/setSealed', [{ name: request.name, value: request.value ?? '' }])
      if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
      const sealed = options.sealedStore.setSecret(request.name, request.value ?? '')
      if (!sealed.ok) {
        await callBridgeAnswer(callBridge, 'credentials/unsetSealed', [{ name: request.name }]).catch(() => undefined)
        return { state: 'refused', code: sealed.code, retryable: false }
      }
      if (options.harnessHome !== undefined) {
        options.sealedStore.migrateAndScrubHarnessCredentialsYaml(options.harnessHome)
      }
      return { state: 'saved', name: request.name }
    }
    const answer = await callBridgeAnswer(callBridge, 'credentials/set', [{ name: request.name, value: request.value ?? '' }])
    if (!answer.ok) return { state: 'refused', code: answer.code, retryable: true }
    return { state: 'saved', name: request.name }
  }
}

export type CredentialResolveOutcome =
  | { readonly state: 'resolved'; readonly value: string }
  | { readonly state: 'refused'; readonly code: string }

/** ADR-0515: the platform-transport read port. Only the two platform credential names are
 *  asked for; the host independently refuses everything else, so this guard is the first of
 *  two walls, not the only one. Same identity-session admission as describe/set/unset. */
export function createCredentialResolver(callBridge: BridgeCaller, identitySession: () => unknown | null) {
  return async (name: string): Promise<CredentialResolveOutcome> => {
    const admission = admitDeviceInstanceConfig({ operation: 'credentials', identitySession })
    if (admission.state === 'refused') {
      return { state: 'refused', code: admission.code }
    }
    if (!PLATFORM_CREDENTIAL_NAMES.includes(name)) {
      return { state: 'refused', code: 'credential-name-refused' }
    }
    const answer = await callBridgeAnswer(callBridge, 'credentials/resolve', [{ name }])
    if (!answer.ok) return { state: 'refused', code: answer.code }
    const record = answer.result !== null && typeof answer.result === 'object'
      ? answer.result as Record<string, unknown> : {}
    if (typeof record.value !== 'string' || record.value === '') {
      return { state: 'refused', code: 'credential-value-malformed' }
    }
    return { state: 'resolved', value: record.value }
  }
}
