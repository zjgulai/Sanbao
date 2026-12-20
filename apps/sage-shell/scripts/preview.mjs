/**
 * Launch the isolated Sage preview profile, then start Electron with its own preview home and CDP port.
 */

import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { basename, resolve } from 'node:path'
import { ensureSageDirectories, resolveSagePaths } from '../lib/profile/paths.js'
import { materializeProfile } from '../lib/profile/materialize.js'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const root = process.env.SAGE_ROOT ?? resolve(shellRoot, '../..', '.sage-preview')
// Keep the fake HOME beside the Sage root: a HOME inside root would make its
// legacy `.dsh` descendant overlap the root and correctly fail SagePaths.
const home = resolve(root, '..', `${basename(root)}-home`)
const paths = resolveSagePaths({ home, root })
const port = process.env.SAGE_CDP_PORT ?? '9463'

// The matter store requires HOME to resolve to an existing physical directory (business-matter-event-store
// `invalid-config`); a fake HOME that only exists on paper turns every draft/convert into
// `matter-store-invalid-config` (measured 2026-11-09 on the batch 2a preview).
await mkdir(home, { recursive: true })
await ensureSageDirectories(paths)
const profile = await materializeProfile({ seedDir: `${shellRoot}seed`, shellRoot, paths })

process.stdout.write(`sage shell preview: profile ${profile.profileDir}\n`)
process.stdout.write(`sage shell preview: CDP http://127.0.0.1:${port}; validate the Sage state/retry surface in the isolated profile\n`)

const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => name !== 'DSH_HOME'
    && !name.startsWith('LUTE_SHELL_')
    // This file's whole job is to launch real Electron (a GUI app). Under a pnpm lifecycle script
    // the parent is Electron-as-node and `nodeCommand()` hands that down as ELECTRON_RUN_AS_NODE;
    // inherited here, Electron starts as node and cannot export BrowserWindow — the window never
    // appears and every CDP wait times out (measured 2026-11-09 via gate sage-idle-render).
    && name !== 'ELECTRON_RUN_AS_NODE'),
)

// Forward `--use-mock-keychain` only when explicitly requested by isolated probe runs so
// interactive `pnpm run preview` keeps normal OS keychain behavior.
const electronArgs = [
  '.',
  '--remote-debugging-address=127.0.0.1',
  `--remote-debugging-port=${port}`,
  ...(process.argv.includes('--use-mock-keychain') ? ['--use-mock-keychain'] : []),
]

const child = spawn(resolve(shellRoot, 'node_modules/.bin/electron'), electronArgs, {
  cwd: shellRoot,
  stdio: 'inherit',
  env: {
    ...environment,
    HOME: home,
    SAGE_ROOT: paths.root,
    SAGE_DEVTOOLS: process.env.SAGE_DEVTOOLS ?? '0',
  },
})

child.once('close', code => { process.exitCode = code ?? 0 })
