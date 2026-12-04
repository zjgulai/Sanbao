/**
 * G-12B (ADR-0584): Unified runtime probe/debug switch reader and output primitives.
 *
 * Lives in `base/` with zero value imports (ADR-0563) so main, appservice, and host child
 * processes share identical switch checking and probe emission while keeping Host's runtime
 * closure minimal (`base/probe-log.js` in `HOST_LIB_FILES`).
 */

import type { SageEnvName } from './env-registry.js'

interface RuntimeGlobals {
  readonly process?: { readonly env?: Readonly<Record<string, string | undefined>> }
  readonly console?: {
    error: (...args: unknown[]) => void
    log: (...args: unknown[]) => void
  }
}

function runtimeEnv(): Readonly<Record<string, string | undefined>> | undefined {
  return (globalThis as RuntimeGlobals).process?.env
}

/** True when a probe/debug environment switch is explicitly set to `'1'`. */
export function isProbeEnabled(
  flag: SageEnvName,
  env?: Readonly<Record<string, string | undefined>>,
): boolean {
  return (env ?? runtimeEnv())?.[flag] === '1'
}

/** True when any probe/debug environment switch in `flags` is explicitly set to `'1'`. */
export function isAnyProbeEnabled(
  flags: readonly SageEnvName[],
  env?: Readonly<Record<string, string | undefined>>,
): boolean {
  const resolved = env ?? runtimeEnv()
  if (resolved === undefined) return false
  for (const flag of flags) {
    if (resolved[flag] === '1') return true
  }
  return false
}

/** Write a gated probe/debug line to stderr while preserving exact tag and argument shape. */
export function writeProbeStderr(tag: string, ...args: readonly unknown[]): void {
  const logger = (globalThis as RuntimeGlobals).console
  if (logger === undefined) return
  if (args.length === 0) logger.error(tag)
  else logger.error(tag, ...args)
}

/** Write a gated probe/debug line to stdout (for Host child probes whose stderr buffers fatals). */
export function writeProbeStdout(tag: string, ...args: readonly unknown[]): void {
  const logger = (globalThis as RuntimeGlobals).console
  if (logger === undefined) return
  if (args.length === 0) logger.log(tag)
  else logger.log(tag, ...args)
}

/** Emit a probe/debug line to stderr only when `flag === '1'`. */
export function emitProbeStderr(
  flag: SageEnvName,
  tag: string,
  ...args: readonly unknown[]
): void {
  if (isProbeEnabled(flag)) writeProbeStderr(tag, ...args)
}

/** Emit a probe/debug line to stdout only when `flags` is (or contains a flag) set to `'1'`. */
export function emitProbeStdout(
  flags: SageEnvName | readonly SageEnvName[],
  tag: string,
  ...args: readonly unknown[]
): void {
  const enabled = typeof flags === 'string' ? isProbeEnabled(flags) : isAnyProbeEnabled(flags)
  if (enabled) writeProbeStdout(tag, ...args)
}
