import { isRecord } from '../../../../base/record.js'

/** A11: the device capability projection as the desktop renders it. `read` carries the live state
 *  of the device facts, `unavailable` names the missing composition. */
export type DesktopRuntimeCapabilities =
  | {
      readonly state: 'read'
      readonly sandboxMode: 'workspace-write' | 'read-only'
      readonly agentTeamEnabled: boolean
      readonly worktreeIsolationEnabled: boolean
      readonly sessionSearchEnabled: boolean
      readonly commerceOperatorsMcpEnabled: boolean
      readonly knowledgeRecallMcpEnabled?: boolean
      readonly companionBrowserEnabled: boolean
      readonly pairingCode: string | null
      readonly pairingExpiresAt: string | null
      readonly pairingAllowLan?: boolean
      readonly pairingUrl?: string | null
      readonly pairingLanEnabled?: boolean
      readonly pairingQrSvg?: string | null
      readonly embeddingConfig?: {
        readonly enabled: boolean
        readonly baseUrl: string
        readonly model: string
        readonly hasApiKey: boolean
      }
      readonly workspaceLock?: {
        readonly locked: boolean
        readonly reason: string | null
        readonly lockedAt: string | null
        readonly hasPassphrase: boolean
      }
    }
  | { readonly state: 'unavailable' }

/** Strictly validates the optional `runtimeCapabilities` slot from `/.sage/state`. */
export function parseRuntimeCapabilities(value: unknown): DesktopRuntimeCapabilities | null {
  if (!isRecord(value)) return null
  if (value.state === 'unavailable') return { state: 'unavailable' }
  if (value.state !== 'read') return null
  const bool = (key: string): boolean | null => typeof value[key] === 'boolean' ? value[key] as boolean : null
  const sandboxMode = value.sandboxMode === 'workspace-write' || value.sandboxMode === 'read-only' ? value.sandboxMode : null
  const agentTeamEnabled = bool('agentTeamEnabled')
  const worktreeIsolationEnabled = bool('worktreeIsolationEnabled')
  const sessionSearchEnabled = bool('sessionSearchEnabled')
  const commerceOperatorsMcpEnabled = bool('commerceOperatorsMcpEnabled')
  const knowledgeRecallMcpEnabled = value.knowledgeRecallMcpEnabled === undefined ? true : bool('knowledgeRecallMcpEnabled')
  const companionBrowserEnabled = bool('companionBrowserEnabled')
  const pairingCode = value.pairingCode === null || typeof value.pairingCode === 'string' ? value.pairingCode : undefined
  const pairingExpiresAt = value.pairingExpiresAt === null || typeof value.pairingExpiresAt === 'string' ? value.pairingExpiresAt : undefined
  if (sandboxMode === null || agentTeamEnabled === null || worktreeIsolationEnabled === null
    || sessionSearchEnabled === null || commerceOperatorsMcpEnabled === null || knowledgeRecallMcpEnabled === null || companionBrowserEnabled === null
    || pairingCode === undefined || pairingExpiresAt === undefined) return null
  const pairingAllowLan = typeof value.pairingAllowLan === 'boolean' ? value.pairingAllowLan : undefined
  const pairingUrl = value.pairingUrl === null || typeof value.pairingUrl === 'string' ? value.pairingUrl : undefined
  const pairingLanEnabled = typeof value.pairingLanEnabled === 'boolean' ? value.pairingLanEnabled : undefined
  const pairingQrSvg = value.pairingQrSvg === null || typeof value.pairingQrSvg === 'string' ? value.pairingQrSvg : undefined
  const rawEmbed = isRecord(value.embeddingConfig) ? value.embeddingConfig : null
  const embeddingConfig = rawEmbed !== null
    && typeof rawEmbed.enabled === 'boolean'
    && typeof rawEmbed.baseUrl === 'string'
    && typeof rawEmbed.model === 'string'
    && typeof rawEmbed.hasApiKey === 'boolean'
    ? {
        enabled: rawEmbed.enabled,
        baseUrl: rawEmbed.baseUrl,
        model: rawEmbed.model,
        hasApiKey: rawEmbed.hasApiKey,
      }
    : undefined
  const rawLock = isRecord(value.workspaceLock) ? value.workspaceLock : null
  const workspaceLock = rawLock !== null
    && typeof rawLock.locked === 'boolean'
    && typeof rawLock.hasPassphrase === 'boolean'
    && (rawLock.reason === null || typeof rawLock.reason === 'string')
    && (rawLock.lockedAt === null || typeof rawLock.lockedAt === 'string')
    ? {
        locked: rawLock.locked,
        reason: rawLock.reason,
        lockedAt: rawLock.lockedAt,
        hasPassphrase: rawLock.hasPassphrase,
      }
    : undefined
  return {
    state: 'read', sandboxMode, agentTeamEnabled, worktreeIsolationEnabled, sessionSearchEnabled,
    commerceOperatorsMcpEnabled, knowledgeRecallMcpEnabled, companionBrowserEnabled, pairingCode, pairingExpiresAt,
    ...(pairingAllowLan === undefined ? {} : { pairingAllowLan }),
    ...(pairingUrl === undefined ? {} : { pairingUrl }),
    ...(pairingLanEnabled === undefined ? {} : { pairingLanEnabled }),
    ...(pairingQrSvg === undefined ? {} : { pairingQrSvg }),
    ...(embeddingConfig === undefined ? {} : { embeddingConfig }),
    ...(workspaceLock === undefined ? {} : { workspaceLock }),
  }
}
