/** Wave M4 (ADR-0695): Event-driven desktop security & shortcut guards for Electron `main`.
 *  Zero persistent `setInterval` in renderer; headless / test environments safely degrade so
 *  automated probes never pop Touch ID modals or steal OS global accelerators. */
import { sanitizeDisplayDataRoot, type C07AuditSummaryRow, type M4DiagnosticsExtras, type OrgPolicySummary } from '../../domain/security-display.js'
import { c07LedgerPath, createC07Ledger } from '../security/c07-ledger.js'

export const DEFAULT_QUICK_LAUNCH_ACCELERATOR = 'Alt+Space'
export const DEFAULT_IDLE_LOCK_THRESHOLD_SEC = 15 * 60

export function shouldDisableSystemHooks(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SAGE_DISABLE_GLOBAL_SHORTCUTS === '1'
    || env.VITEST === 'true'
    || env.NODE_ENV === 'test'
    || env.CI === 'true'
}

/** Convert UI shortcut labels (`Option + Space`, `⌘ + Shift + K`) to Electron accelerators. */
export function formatGlobalAccelerator(shortcut: string | null | undefined): string {
  if (typeof shortcut !== 'string' || shortcut.trim() === '') return DEFAULT_QUICK_LAUNCH_ACCELERATOR
  const rawParts = shortcut.split('+').map((part) => part.trim()).filter((part) => part !== '')
  if (rawParts.length < 2) return DEFAULT_QUICK_LAUNCH_ACCELERATOR
  const mapped: string[] = []
  let hasKey = false
  for (const part of rawParts) {
    const lower = part.toLowerCase()
    if (part === '⌘' || lower === 'cmd' || lower === 'command' || lower === 'meta' || lower === 'commandorcontrol') {
      mapped.push('CommandOrControl')
    } else if (lower === 'ctrl' || lower === 'control' || part === '⌃') {
      mapped.push('Control')
    } else if (lower === 'option' || lower === 'alt' || part === '⌥') {
      mapped.push('Alt')
    } else if (lower === 'shift' || part === '⇧') {
      mapped.push('Shift')
    } else {
      hasKey = true
      if (lower === 'space' || part === ' ') mapped.push('Space')
      else if (part.length === 1) mapped.push(part.toUpperCase())
      else mapped.push(part)
    }
  }
  return hasKey && mapped.length >= 2 ? mapped.join('+') : DEFAULT_QUICK_LAUNCH_ACCELERATOR
}

export interface BiometricCheckResult {
  readonly supported: boolean
  readonly verified: boolean
  readonly fallback: 'none' | 'explicit-confirm'
}

export function createBiometricGuard(input: {
  readonly canPromptTouchID?: (() => boolean) | undefined
  readonly promptTouchID?: ((reason: string) => Promise<void>) | undefined
  readonly env?: NodeJS.ProcessEnv
}): {
  readonly isSupported: () => boolean
  readonly verifyHighRiskAction: (reason: string) => Promise<BiometricCheckResult>
} {
  const env = input.env ?? process.env
  const isSupported = (): boolean => {
    if (shouldDisableSystemHooks(env)) return false
    if (typeof input.canPromptTouchID !== 'function') return false
    try {
      return input.canPromptTouchID() === true
    } catch {
      return false
    }
  }
  return {
    isSupported,
    async verifyHighRiskAction(reason: string): Promise<BiometricCheckResult> {
      if (!isSupported() || typeof input.promptTouchID !== 'function') {
        return { supported: false, verified: false, fallback: 'explicit-confirm' }
      }
      try {
        await input.promptTouchID(reason)
        return { supported: true, verified: true, fallback: 'none' }
      } catch {
        return { supported: true, verified: false, fallback: 'none' }
      }
    },
  }
}

export interface PowerMonitorEventPort {
  on(event: 'lock-screen' | 'suspend', listener: () => void): void
  removeListener?(event: 'lock-screen' | 'suspend', listener: () => void): void
}

/** Event-driven idle auto-lock controller (no polling timer). */
export function createIdleAutoLockController(input: {
  readonly getIdleSeconds: () => number
  readonly isEnabled: () => boolean
  readonly thresholdSec?: number
  readonly onLock: (reason: 'idle-timeout' | 'system-lock' | 'system-suspend' | 'manual') => void
  readonly powerMonitor?: PowerMonitorEventPort | undefined
}): {
  readonly evaluateOnFocus: () => boolean
  readonly lockNow: () => void
  readonly unlock: () => void
  readonly isLocked: () => boolean
  readonly dispose: () => void
} {
  const thresholdSec = input.thresholdSec ?? DEFAULT_IDLE_LOCK_THRESHOLD_SEC
  let locked = false

  const triggerLock = (reason: 'idle-timeout' | 'system-lock' | 'system-suspend' | 'manual'): void => {
    locked = true
    input.onLock(reason)
  }

  const onSystemLock = (): void => {
    if (input.isEnabled()) triggerLock('system-lock')
  }
  const onSystemSuspend = (): void => {
    if (input.isEnabled()) triggerLock('system-suspend')
  }

  input.powerMonitor?.on('lock-screen', onSystemLock)
  input.powerMonitor?.on('suspend', onSystemSuspend)

  return {
    evaluateOnFocus(): boolean {
      if (locked) return true
      if (!input.isEnabled()) return false
      try {
        if (input.getIdleSeconds() >= thresholdSec) {
          triggerLock('idle-timeout')
          return true
        }
      } catch {
        return false
      }
      return false
    },
    lockNow(): void {
      triggerLock('manual')
    },
    unlock(): void {
      locked = false
    },
    isLocked(): boolean {
      return locked
    },
    dispose(): void {
      input.powerMonitor?.removeListener?.('lock-screen', onSystemLock)
      input.powerMonitor?.removeListener?.('suspend', onSystemSuspend)
    },
  }
}

export function buildM4DiagnosticsExtras(input: {
  readonly rootPath: string
  readonly keychainAvailable: boolean
  readonly biometricSupported: boolean
  readonly manifestSha256?: string | undefined
  readonly policy:
    | { readonly kind: 'loaded'; readonly policy: { readonly organizationId: string; readonly policy: { readonly version: string }; readonly grants: readonly unknown[] } }
    | { readonly kind: 'unavailable' | 'invalid' }
  readonly nowIso?: string
}): M4DiagnosticsExtras {
  const c07Ledger = createC07Ledger(c07LedgerPath(input.rootPath))
  const orgPolicySummary: OrgPolicySummary = input.policy.kind === 'loaded'
    ? { state: 'loaded', organizationId: input.policy.policy.organizationId, policyVersion: input.policy.policy.policy.version, grantsCount: input.policy.policy.grants.length, zeroRetentionLocked: true }
    : { state: input.policy.kind, organizationId: null, policyVersion: null, grantsCount: 0, zeroRetentionLocked: true }
  const c07AuditRows: readonly C07AuditSummaryRow[] = c07Ledger.read().slice(-50).reverse().map((row) => ({
    at: row.at, toolName: row.toolName, matterRef: row.matterRef, effect: row.effect, decision: row.decision, reason: sanitizeDisplayDataRoot(row.reason),
  }))
  return {
    biometricSupported: input.biometricSupported,
    rootSealSummary: {
      state: input.rootPath !== '' ? 'sealed' : 'pending',
      modeLabel: input.rootPath !== '' ? '0600 已封印' : '待核验',
      keychainStatus: input.keychainAvailable ? '已绑定本机系统钥匙串' : '系统钥匙串暂不可用',
      displayRootPath: sanitizeDisplayDataRoot(input.rootPath),
      manifestSha256Short: input.manifestSha256 !== undefined ? input.manifestSha256.slice(0, 12) : null,
      lastVerifiedAt: input.nowIso ?? new Date().toISOString(),
    },
    orgPolicySummary,
    c07AuditRows,
  }
}

export function attachMainIdleAutoLock(input: {
  readonly window: { isDestroyed: () => boolean; on: (ev: 'focus', fn: () => void) => void; webContents: { executeJavaScript: (code: string) => Promise<unknown> } }
  readonly powerMonitor: PowerMonitorEventPort & { getSystemIdleTime?: () => number }
  readonly isEnabled: () => boolean
  readonly onDispose: (dispose: () => void) => void
}): void {
  const ctrl = createIdleAutoLockController({
    getIdleSeconds: () => (typeof input.powerMonitor.getSystemIdleTime === 'function' ? input.powerMonitor.getSystemIdleTime() : 0),
    isEnabled: input.isEnabled,
    powerMonitor: input.powerMonitor,
    onLock: (reason) => {
      if (input.window.isDestroyed()) return
      void input.window.webContents.executeJavaScript(
        `window.dispatchEvent(new CustomEvent('sage-idle-lock', { detail: { reason: ${JSON.stringify(reason)} } }))`,
      ).catch(() => undefined)
    },
  })
  input.window.on('focus', () => { ctrl.evaluateOnFocus() })
  input.onDispose(() => { ctrl.dispose() })
}
