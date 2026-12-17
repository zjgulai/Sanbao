import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmod, lstat, mkdtemp, rm, stat } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { expectNoOrphans } from './support/orphan-processes.js'

import { buildProductionLibrary } from './support/build-production-library.js'

/**
 * P1-T13: the real-machine desktop send probe.
 *
 * Boots the real Electron main process, the real Host and the real `/.sage/*` routes in a fresh
 * 0700 root, enables trial mode, drives the composer with CDP input and records what
 * `/.sage/session/send` actually answered. A missing prerequisite is a named blocker, never a
 * pass; a determinate refusal is a valid outcome of this ticket.
 */

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const probe = fileURLToPath(new URL('./support/desktop-send-probe.mjs', import.meta.url))
const prefix = 'SAGE_DESKTOP_SEND_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 400_000
const TEST_TIMEOUT_MS = 600_000
const CLASSIFICATIONS = new Set(['accepted', 'deferred', 'refused', 'unknown', 'blocked', 'unrecognised'])
const BLOCKERS = new Set([
  'identity-signed-out',
  'no-active-matter',
  'matter-list-empty',
  'matter-list-unreadable',
  'no-default-link',
  'context-select-refused',
  'no-trusted-workspace',
  'no-send-request-observed',
  'state-unavailable',
])

interface ProbeResult {
  readonly booted: boolean
  readonly trialModeEnv: string | null
  readonly bootstrap: { readonly auth?: { readonly status?: string } } | null
  readonly canSubmit: { readonly value?: boolean } | null
  readonly submitSurface: Record<string, unknown> | null
  readonly typed: boolean
  readonly sendRequest: { readonly status?: number, readonly body?: unknown } | null
  readonly receipt: Record<string, unknown> | null
  readonly dialogStub?: { readonly installed?: boolean, readonly calls?: number } | null
  readonly adopt?: Record<string, unknown> | null
  readonly sessionCoreRoutes?: Record<string, { readonly state?: string; readonly code?: string } | null>
  readonly classification: string | null
  readonly blockers: ReadonlyArray<{ readonly id: string, readonly reason: string }>
  readonly cleanup: { readonly hostExitRequested: boolean, readonly forceExitUsed?: boolean }
  readonly fatal: string | null
}

async function freshRoot(): Promise<string> {
  const parent = realpathSync(tmpdir())
  const root = await mkdtemp(join(parent, 'sage-desktop-send-'))
  await chmod(root, 0o700)
  return root
}

/** The workspace the probe adopts. Kept outside the data root: a data root is never a workspace. */
async function freshWorkspace(root: string): Promise<string> {
  const parent = realpathSync(tmpdir())
  const workspace = await mkdtemp(join(parent, 'sage-desktop-send-ws-'))
  await chmod(workspace, 0o700)
  expect(realpathSync(workspace)).toBe(workspace)
  expect(workspace.startsWith(root)).toBe(false)
  return workspace
}

function materialize(root: string): void {
  const result = spawnSync(process.execPath, ['scripts/materialize.mjs'], {
    cwd: shellRoot,
    env: { ...process.env, SAGE_ROOT: root, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: MATERIALIZE_TIMEOUT_MS,
  })
  if (result.status !== 0) {
    const errCode = (result.error as NodeJS.ErrnoException | undefined)?.code ?? result.error?.message ?? 'none'
    throw new Error(`materialize failed (status=${String(result.status)}, signal=${String(result.signal)}, error=${errCode}):\n${result.stdout}\n${result.stderr}`)
  }
}

async function runProbe(root: string, workspace: string): Promise<{ code: number | null, signal: NodeJS.Signals | null, result: ProbeResult, stderr: string }> {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      SAGE_ROOT: root,
      SAGE_SEND_PROBE_ROOT: root,
      SAGE_SEND_PROBE_WORKSPACE: workspace,
      SAGE_TRIAL_MODE: '1',
    }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(process.execPath, [probe, `--sage-probe-root=${root}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    // Layer above the probe's own 375 s watchdog + 10 s forceExit; the vitest timeout is the outermost bound.
    const killer = setTimeout(() => { child.kill('SIGKILL') }, KILLER_TIMEOUT_MS)
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 512 * 1024) child.kill('SIGKILL')
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    child.once('error', (error) => { clearTimeout(killer); reject(error) })
    child.once('close', (code, signal) => {
      clearTimeout(killer)
      const lines = stdout.split(/\r?\n/u).filter((line) => line.startsWith(prefix))
      if (lines.length !== 1) {
        reject(new Error(`desktop send probe did not report once (code=${String(code)}, signal=${String(signal)}):\n${stdout}\n${stderr}`))
        return
      }
      try {
        resolve({ code, signal, result: JSON.parse(lines[0]!.slice(prefix.length)) as ProbeResult, stderr })
      } catch (error) { reject(error) }
    })
  })
}

describe('P1-T13 real desktop send probe', () => {
  it('boots the real app in a fresh 0700 root and records a determinate send outcome', async () => {
    buildProductionLibrary()
    const root = await freshRoot()
    const workspace = await freshWorkspace(root)
    try {
      const info = await lstat(root)
      expect(info.isSymbolicLink()).toBe(false)
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      expect(realpathSync(root)).toBe(root)

      materialize(root)
      const { code, signal, result, stderr } = await runProbe(root, workspace)
      console.log('P1-T13 probe result:', JSON.stringify(result))
      const diagnostics = `\nprobe stderr:\n${stderr}`

      expect(result.fatal, diagnostics).toBeNull()
      expect(result.booted, diagnostics).toBe(true)
      expect(result.trialModeEnv).toBe('1')
      expect(signal, diagnostics).toBeNull()
      expect(code, diagnostics).toBe(0)
      expect(result.cleanup.hostExitRequested).toBe(true)
      // The only stubbed seam is the OS modal. If the stub never answered the adopt title, the
      // reading below describes a root that never had a workspace, and that must be visible.
      expect(result.dialogStub?.installed, diagnostics).toBe(true)
      expect(result.classification, diagnostics).not.toBeNull()
      expect(CLASSIFICATIONS.has(result.classification ?? ''), String(result.classification)).toBe(true)
      // Session-core routes are probed after a send outcome is observed; a named early blocker
      // (for example `no-send-request-observed`) returns before exercising those routes.
      if (result.classification !== 'blocked') {
        expect(result.sessionCoreRoutes?.attachmentUpload?.code).toBe('attachment-unknown')
        expect(result.sessionCoreRoutes?.attachmentCancel?.code).toBe('attachment-unknown')
        expect(result.sessionCoreRoutes?.sessionEditSave?.code).not.toBe('protected-effect-unavailable')
        expect(result.sessionCoreRoutes?.sessionEditSave?.code).not.toBe('protected-effect-denied')
        expect(result.sessionCoreRoutes?.planMode?.code).not.toBe('protected-effect-unavailable')
        expect(result.sessionCoreRoutes?.planMode?.code).not.toBe('protected-effect-denied')
        expect(result.sessionCoreRoutes?.sideChatCreate?.code).not.toBe('protected-effect-unavailable')
        expect(result.sessionCoreRoutes?.sideChatCreate?.code).not.toBe('protected-effect-denied')
      }
      for (const blocker of result.blockers) {
        expect(BLOCKERS.has(blocker.reason), `blocker: ${blocker.reason}`).toBe(true)
      }
      // A real accepted receipt must be an HTTP 200 body carrying the accepted state.
      if (result.classification === 'accepted') {
        expect(result.sendRequest?.status).toBe(200)
        expect((result.receipt as { state?: unknown } | null)?.state).toBe('accepted')
      }

      await expectNoOrphans([root], 'orphan processes tied to the probe root')
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(workspace, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
})
