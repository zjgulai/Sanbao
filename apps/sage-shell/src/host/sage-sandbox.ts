/** BR-63: the Sage-owned `ctx.sandbox` provider.
 *
 *  Registered programmatically in the `runShellHost` boot callback — before the
 *  plugin tree mounts — while the bundle's `sandbox` row (dsh-sandbox-local) stays
 *  disabled in `config/shell.cordis.patch.yml`. Every confined consumer
 *  (`SandboxBashExecutor` shell tool, `dsh-terminal-bash` PTY, command hooks via
 *  `ctx.shell`) routes through `ctx.sandbox.confine`, so this one provider covers
 *  all of them with pin code untouched.
 *
 *  `confine()` emits the single SBPL profile proven by the BR-55 E6 and BR-56
 *  production-seam experiments: `(allow default)` plus `(deny file-read* …)` on the
 *  protected Sage data roots plus the provider-equivalent write contract
 *  (`writableRoots` semantics mirrored in profile/sage-seatbelt.ts). Seatbelt is
 *  the only backend — on non-macOS hosts or when `sandbox-exec` fails its probe,
 *  `confine` throws `SageSandboxUnavailableError` (fail closed, never a silent
 *  unconfined argv). `danger-full-access` never reaches `confine` per the pin
 *  contract; any unrecognized mode fails closed the same way.
 */
import { spawnSync } from 'node:child_process'

import type { Context } from '@deepseek-ai/cordis'

import {
  SANDBOX_EXEC,
  SEATBELT_DENIAL_SIGNATURES,
  SEATBELT_RUNNER_FAILURE_RULES,
  SageSandboxUnavailableError,
  buildSageSeatbeltProfile,
  sageWritableRoots,
  seatbeltConfinedArgv,
  type SageSeatbeltPolicy,
} from '../profile/sage-seatbelt.js'

const SEATBELT_PROBE_TIMEOUT_MS = 5000
/** Exercises profile parse + apply with a deny rule present; the probed path never exists. */
const SEATBELT_PROBE_PROFILE = '(version 1)(allow default)(deny file-read* (subpath "/sage-seatbelt-probe"))(deny file-write*)(allow file-write* (literal "/dev/null"))'

/**
 * Provide `ctx.sandbox` on the host root context. `protectedRoots` must already be
 * canonical (the caller realpaths the Sage data root); they are denied `file-read*`
 * for the lifetime of this provider — a root-set change means a new host boot,
 * which rebuilds the provider and every profile derived from it.
 */
export function provideSageSandbox(ctx: Context, input: { readonly protectedRoots: readonly string[] }): void {
  const readDenyRoots = [...new Set(input.protectedRoots)]
  let seatbeltProbe: Promise<boolean> | undefined
  const ensureSeatbelt = (): Promise<boolean> => {
    seatbeltProbe ??= Promise.resolve().then(() => {
      if (process.platform !== 'darwin') return false
      try {
        return spawnSync(SANDBOX_EXEC, ['-p', SEATBELT_PROBE_PROFILE, '--', '/usr/bin/true'], {
          timeout: SEATBELT_PROBE_TIMEOUT_MS,
          stdio: 'ignore',
        }).status === 0
      } catch {
        return false
      }
    })
    return seatbeltProbe
  }
  ctx.provide('sandbox', {
    async confine(argv: readonly string[], policy: SageSeatbeltPolicy, signal?: AbortSignal) {
      signal?.throwIfAborted?.()
      if (policy.mode !== 'read-only' && policy.mode !== 'workspace-write') {
        throw new SageSandboxUnavailableError(String(policy.mode), 'the Sage seatbelt provider only confines read-only and workspace-write policies')
      }
      if (!(await ensureSeatbelt())) {
        throw new SageSandboxUnavailableError(policy.mode, 'sandbox-exec probe failed on this host')
      }
      const profile = buildSageSeatbeltProfile({
        writableRoots: sageWritableRoots(policy),
        readDenyRoots,
      })
      return {
        argv: seatbeltConfinedArgv(argv, profile),
        enforcement: 'full' as const,
        denialSignatures: [...SEATBELT_DENIAL_SIGNATURES],
        runnerFailureRules: SEATBELT_RUNNER_FAILURE_RULES.map((rule) => ({ fatalSignatures: [...rule.fatalSignatures] })),
      }
    },
  })
}
