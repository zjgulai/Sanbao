/** PM10 (ADR-0534): the packaged-lineage pnpm runner.
 *
 *  A packaged `Sage.app` ships no system pnpm and no guarantee the user has one on
 *  PATH. The bundle therefore carries the pinned pnpm distribution under
 *  `<resources>/app/pnpm-runtime/` (produce-inputs copies it) and this runner
 *  executes `bin/pnpm.mjs` through the Electron binary itself with
 *  `ELECTRON_RUN_AS_NODE=1` — the same mechanism the host runtime and the MCP
 *  stdio bridges already use, so no second runtime ships.
 *
 *  Output is captured and tail-bounded: a route-triggered install has no terminal,
 *  so the report rides the failure detail exactly like the dev `runPnpmInstall`. */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { PluginInstallError } from '../../profile/plugin-generation-inputs.js'

const PNPM_OUTPUT_LIMIT = 64 * 1024

/** Resolve the bundled pnpm entry inside the packaged app runtime tree
 *  (`Contents/Resources/app/pnpm-runtime`); null when the bundle lacks it — the
 *  caller then refuses packaged installs by name instead of improvising. */
export function packagedPnpmEntry(shellRoot: string): string | null {
  const entry = join(shellRoot, 'pnpm-runtime', 'bin', 'pnpm.mjs')
  return existsSync(entry) ? entry : null
}

export type PackagedPnpmInstall = (profileDir: string, frozen: boolean) => Promise<void>

/** Build the `(profileDir, frozen)` install callback `plugin-install.ts` consumes.
 *  `env` supplies the child environment once (login-shell PATH + HOME); it is
 *  resolved lazily on first use so tests and dev boots never pay for it. */
export function createPackagedPnpmInstall(input: {
  readonly shellRoot: string
  readonly env?: () => Promise<NodeJS.ProcessEnv>
}): PackagedPnpmInstall | undefined {
  const entry = packagedPnpmEntry(input.shellRoot)
  if (entry === null) return undefined
  const envProvider = input.env ?? (async () => ({ ...process.env }))
  return async (profileDir: string, frozen: boolean): Promise<void> => {
    const env = await envProvider()
    const args = [entry, 'install', '--dir', profileDir, '--prod', '--ignore-scripts']
    if (frozen) args.push('--frozen-lockfile')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: profileDir,
        env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let stdout = ''
      let stderr = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => { if (stdout.length < PNPM_OUTPUT_LIMIT) stdout += chunk })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => { if (stderr.length < PNPM_OUTPUT_LIMIT) stderr += chunk })
      child.once('error', (error) => {
        reject(new PluginInstallError('pnpm-unavailable', `packaged pnpm failed to start: ${error.message}`))
      })
      child.once('close', (code) => {
        if (code !== 0) {
          const report = `${stderr.trim()}\n${stdout.trim()}`.trim()
          reject(new PluginInstallError(
            'plugin-resolve-failed',
            `packaged pnpm install failed with ${String(code)}: ${report.slice(-512)}`,
          ))
          return
        }
        resolve()
      })
    })
  }
}
