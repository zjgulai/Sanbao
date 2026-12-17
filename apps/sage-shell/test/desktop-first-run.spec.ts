import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { chmod, lstat, mkdtemp, rm, stat } from 'node:fs/promises'
import { realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { expectNoOrphans } from './support/orphan-processes.js'

import { buildProductionLibrary } from './support/build-production-library.js'

/**
 * P1-T19: the real first-run product-loop probe.
 *
 * Boots the real Electron main process, Host and `/.sage/*` routes in a fresh 0700 root and
 * drives adopt → matter creation → automatic link/set-default/select → composer send with real
 * CDP input. The native directory picker is the only stubbed OS seam; the adopt route itself is
 * real. A missing prerequisite or refusal is a named blocker, never a pass.
 */

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const probe = fileURLToPath(new URL('./support/desktop-first-run-probe.mjs', import.meta.url))
const prefix = 'SAGE_DESKTOP_FIRST_RUN_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 525_000
const TEST_TIMEOUT_MS = 720_000
const CLASSIFICATIONS = new Set(['accepted', 'deferred', 'refused', 'unknown', 'blocked', 'unrecognised'])
const BLOCKER_RE = /^(identity-|state-|adopt-|workspace-|draft-|auto-bind-|context-|no-send-|send-|ui-|matter-|renderer-)/u

interface ProbeBlocker {
  readonly step: string
  readonly reason: string
  readonly detail?: unknown
}

interface ProbeResult {
  readonly booted: boolean
  readonly trialModeEnv: string | null
  readonly trialWorkspaceEnv: string | null
  readonly trialWorkspaceEffect: { readonly effective?: boolean, readonly workspaceCount?: number } | null
  readonly bootstrap: { readonly auth?: { readonly status?: string } } | null
  readonly steps: Record<string, unknown>
  readonly classification: string | null
  readonly blockers: readonly ProbeBlocker[]
  readonly cleanup: { readonly hostExitRequested: boolean, readonly forceExitUsed?: boolean }
  readonly fatal: string | null
}

async function freshDirectory(label: string): Promise<string> {
  const parent = realpathSync(tmpdir())
  const path = await mkdtemp(join(parent, `sage-first-run-${label}-`))
  await chmod(path, 0o700)
  return path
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

async function runProbe(root: string, workspaceDir: string): Promise<{ code: number | null, signal: NodeJS.Signals | null, result: ProbeResult, stderr: string, stdout: string }> {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      SAGE_ROOT: root,
      SAGE_FIRST_RUN_PROBE_ROOT: root,
      SAGE_FIRST_RUN_WORKSPACE: workspaceDir,
      SAGE_TRIAL_MODE: '1',
      SAGE_TRIAL_WORKSPACE: workspaceDir,
    }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(process.execPath, [probe, `--sage-probe-root=${root}`], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    // Layer above the probe's own 500 s watchdog + 10 s forceExit; vitest timeout is outermost.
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
        reject(new Error(`first-run probe did not report once (code=${String(code)}, signal=${String(signal)}):\n${stdout}\n${stderr}`))
        return
      }
      try {
        resolve({ code, signal, result: JSON.parse(lines[0]!.slice(prefix.length)) as ProbeResult, stderr, stdout })
      } catch (error) { reject(error) }
    })
  })
}

describe('P1-T19 real first-run product loop probe', () => {
  it('walks adopt → matter creation → auto-bind → send in a fresh 0700 root and records a determinate outcome', async () => {
    buildProductionLibrary()
    const root = await freshDirectory('root')
    const workspaceDir = await freshDirectory('workspace')
    try {
      const info = await lstat(root)
      expect(info.isSymbolicLink()).toBe(false)
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      expect(realpathSync(root)).toBe(root)
      expect((await stat(workspaceDir)).mode & 0o777).toBe(0o700)
      expect(realpathSync(workspaceDir)).toBe(workspaceDir)

      materialize(root)
      const { code, signal, result, stderr, stdout } = await runProbe(root, workspaceDir)
      // Vitest suppresses stdout for passing tests; an explicit evidence path keeps the raw
      // readings available without changing what the probe asserts.
      if (process.env.SAGE_FIRST_RUN_EVIDENCE !== undefined) {
        writeFileSync(process.env.SAGE_FIRST_RUN_EVIDENCE, `${JSON.stringify(result, null, 2)}\n`)
      }
      if (process.env.SAGE_FIRST_RUN_STDERR !== undefined) {
        writeFileSync(process.env.SAGE_FIRST_RUN_STDERR, stderr)
      }
      if (process.env.SAGE_FIRST_RUN_STDOUT !== undefined) {
        writeFileSync(process.env.SAGE_FIRST_RUN_STDOUT, stdout)
      }
      console.log('P1-T19 probe result:', JSON.stringify(result))
      const diagnostics = `\nprobe stderr:\n${stderr}`

      expect(result.fatal, diagnostics).toBeNull()
      expect(result.booted, diagnostics).toBe(true)
      expect(result.trialModeEnv).toBe('1')
      expect(result.trialWorkspaceEnv).toBe(workspaceDir)
      expect(signal, diagnostics).toBeNull()
      expect(code, diagnostics).toBe(0)
      expect(result.cleanup.hostExitRequested).toBe(true)
      expect(result.classification, diagnostics).not.toBeNull()
      expect(CLASSIFICATIONS.has(result.classification ?? ''), String(result.classification)).toBe(true)
      for (const blocker of result.blockers) {
        expect(BLOCKER_RE.test(blocker.reason), `blocker: ${blocker.reason}`).toBe(true)
      }
      // A determinate send must be a real response body; a blocked run must name its first step.
      if (result.classification === 'accepted' || result.classification === 'deferred' || result.classification === 'refused') {
        const send = result.steps.send as { readonly request?: { readonly status?: number } } | undefined
        expect(send?.request?.status, diagnostics).toBe(200)
      }
      if (result.classification === 'blocked') {
        expect(result.blockers.length, diagnostics).toBeGreaterThan(0)
      }

      await expectNoOrphans([root, workspaceDir], 'orphan processes tied to the probe roots')
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(workspaceDir, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
})
