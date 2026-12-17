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
 * P1-T12: the real-machine session-control probe.
 *
 * It boots the real Electron main process, the real Host and the real `/.sage/*` routes in a
 * fresh 0700 root. It never serves a fixture document and never injects a bridge. Every case
 * either reports a real reading or a named blocker; a missing prerequisite is never a pass.
 *
 * What this file does NOT prove is stated in the result itself: without a signed-in identity a
 * fresh root cannot reach the session family, so the three cases report `identity-signed-out`.
 * The probe is written to run the cases when the root really is signed in.
 */

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const probe = fileURLToPath(new URL('./support/session-control-real-probe.mjs', import.meta.url))
const prefix = 'SAGE_SESSION_CONTROL_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 275_000
const TEST_TIMEOUT_MS = 480_000
const BLOCKERS = new Set([
  'identity-signed-out',
  'no-active-matter',
  'no-executing-turn',
  'no-pending-input',
  'no-trusted-workspace',
  'send-refused',
  'resume-refused',
  'state-unavailable',
  'unknown-not-injectable',
])

interface ProbeCase {
  readonly id: string
  readonly status: 'passed' | 'blocked' | 'failed'
  readonly reason?: string
  readonly readings?: unknown
}

interface ProbeResult {
  readonly booted: boolean
  readonly bootstrap: { readonly auth?: { readonly status?: string } } | null
  readonly cases: readonly ProbeCase[]
  readonly cleanup: { readonly hostExitRequested: boolean; readonly forceExitUsed?: boolean }
  readonly fatal: string | null
}

async function freshRoot(): Promise<string> {
  const parent = realpathSync(tmpdir())
  const root = await mkdtemp(join(parent, 'sage-session-control-'))
  await chmod(root, 0o700)
  return root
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

async function runProbe(root: string): Promise<{ code: number | null, signal: NodeJS.Signals | null, result: ProbeResult, stderr: string }> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, SAGE_ROOT: root, SAGE_SESSION_CONTROL_PROBE_ROOT: root }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(process.execPath, [probe, `--sage-probe-root=${root}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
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
        reject(new Error(`session-control probe did not report once (code=${String(code)}, signal=${String(signal)}):\n${stdout}\n${stderr}`))
        return
      }
      try {
        resolve({ code, signal, result: JSON.parse(lines[0]!.slice(prefix.length)) as ProbeResult, stderr })
      } catch (error) {
        reject(error)
      }
    })
  })
}

describe('P1-T12 real session-control probe', () => {
  it('boots the real app in a fresh 0700 root and reports readings or named blockers', async () => {
    buildProductionLibrary()
    const root = await freshRoot()
    try {
      const info = await lstat(root)
      expect(info.isSymbolicLink()).toBe(false)
      expect(info.isDirectory()).toBe(true)
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      expect(realpathSync(root)).toBe(root)

      materialize(root)
      const { code, signal, result, stderr } = await runProbe(root)
      console.log('P1-T12 probe result:', JSON.stringify(result))
      const diagnostics = `\nprobe stderr:\n${stderr}`

      expect(result.fatal, diagnostics).toBeNull()
      expect(result.booted, diagnostics).toBe(true)
      expect(signal, diagnostics).toBeNull()
      // The app exits through its own before-quit path (host.stop -> app.exit(0)).
      expect(code, diagnostics).toBe(0)
      expect(result.cleanup.hostExitRequested).toBe(true)
      expect(result.bootstrap?.auth?.status).toBeDefined()

      expect(result.cases.map((item) => item.id).sort()).toEqual([
        'resume-dispatch', 'stop-paused', 'unknown-reconcile',
      ])
      for (const item of result.cases) {
        expect(['passed', 'blocked', 'failed'], `${item.id} status`).toContain(item.status)
        if (item.status === 'failed') throw new Error(`${item.id} failed: ${JSON.stringify(item)}${diagnostics}`)
        if (item.status === 'blocked') {
          expect(item.reason, `${item.id} must name its blocker`).toBeDefined()
          expect(BLOCKERS.has(item.reason ?? ''), `${item.id} blocker: ${String(item.reason)}`).toBe(true)
        }
      }

      // No Host or Electron process may survive the probe root.
      await expectNoOrphans([root], 'orphan processes tied to the probe root')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
})
