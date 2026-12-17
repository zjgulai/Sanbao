/**
 * SAGE-W5-04a: real Electron cold-start 30s idle zero-telemetry probe spec.
 *
 * Runs a fresh-root trial-mode cold start (no login, no external business API; external network
 * requests are cancelled by the probe's observer), asserts the observation JSON is complete and
 * contains a real loopback webRequest observation, and runs the analytics-domain injection
 * negative control which must make `checkObservedLifecycleRequests` fail.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { buildProductionLibrary } from './support/build-production-library.js'
import { expectNoOrphans } from './support/orphan-processes.js'

const shellRoot = fileURLToPath(new URL('..', import.meta.url))
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url))
const PROBE_PATH = fileURLToPath(new URL('./support/zero-telemetry-cold-start-probe.mjs', import.meta.url))
const RESULT_PREFIX = 'SAGE_ZERO_TELEMETRY_RESULT '
const MATERIALIZE_TIMEOUT_MS = 180_000
const KILLER_TIMEOUT_MS = 225_000
const TEST_TIMEOUT_MS = 420_000

interface ProbeResult {
  readonly outcome: string
  readonly observedCount: number
  readonly observerReachable: boolean
  readonly completed: boolean
  readonly negativeControl: string | null
  readonly fatal: string | null
}

interface Observation {
  readonly schemaVersion: string
  readonly kind: string
  readonly probe: string
  readonly completed: boolean
  readonly observerReachable: boolean
  readonly idleMs: number
  readonly observedRequests: readonly string[]
  readonly negativeControl: string | null
  readonly fatal: string | null
}

async function gateModule(): Promise<{
  checkObservedLifecycleRequests: (requests: unknown) => { passed: boolean; violations: readonly string[] }
  checkZeroTelemetry: (input: { files: unknown[]; observationPath?: string; observedRequests?: readonly string[] }) => { passed: boolean; violations: readonly string[] }
  collectTelemetryScanFiles: (root: string) => Array<{ path: string; text: string }>
  ZERO_TELEMETRY_OBSERVATION_REL_PATH: string
}> {
  return await import('../../../scripts/gates/gate-zero-telemetry.mjs') as never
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

function freshRoot(): string {
  const root = realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), 'sage-zero-telemetry-')))
  chmodSync(root, 0o700)
  return root
}

async function runProbe(
  root: string,
  observationFile: string,
  extraEnv: Record<string, string>,
): Promise<{ readonly code: number | null; readonly result: ProbeResult; readonly stderr: string }> {
  return await new Promise((resolve, reject) => {
    const env: Record<string, string | undefined> = {
      ...process.env,
      SAGE_ROOT: root,
      SAGE_TRIAL_MODE: '1',
      SAGE_ZERO_TELEMETRY_PROBE_ROOT: root,
      SAGE_ZERO_TELEMETRY_OBSERVATION_FILE: observationFile,
      ...extraEnv,
    }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.SAGE_ZERO_TELEMETRY_OBSERVATION_FILE_OVERRIDE
    const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [PROBE_PATH], {
      cwd: shellRoot,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (action: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(killer)
      try { process.kill(-child.pid!, 'SIGKILL') } catch { /* already exited */ }
      action()
    }
    const killer = setTimeout(() => {
      finish(() => { reject(new Error(`zero-telemetry probe exceeded ${String(Math.round(KILLER_TIMEOUT_MS / 1000))}s\nstderr:\n${stderr}\nstdout:\n${stdout}`)) })
    }, KILLER_TIMEOUT_MS)
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    child.once('error', (error) => { finish(() => { reject(error) }) })
    child.once('close', (code) => {
      finish(() => {
        const line = stdout.split(/\r?\n/u).find((entry) => entry.startsWith(RESULT_PREFIX))
        if (line === undefined) {
          reject(new Error(`probe did not report result (code=${String(code)})\nstderr:\n${stderr}\nstdout:\n${stdout}`))
          return
        }
        resolve({ code, result: JSON.parse(line.slice(RESULT_PREFIX.length)) as ProbeResult, stderr })
      })
    })
  })
}

describe('SAGE-W5-04a real Electron cold-start zero-telemetry observation', () => {
  it('records a complete 30s cold-start observation', async () => {
    buildProductionLibrary()
    const gate = await gateModule()
    const root = freshRoot()
    const observationFile = join(repoRoot, gate.ZERO_TELEMETRY_OBSERVATION_REL_PATH)
    try {
      materialize(root)
      const normal = await runProbe(root, observationFile, {})
      expect(normal.result.fatal, normal.stderr).toBeNull()
      expect(normal.result.completed).toBe(true)
      expect(normal.result.observerReachable).toBe(true)
      expect(normal.code).toBe(0)
      expect(existsSync(observationFile)).toBe(true)
      const observation = JSON.parse(readFileSync(observationFile, 'utf8')) as Observation
      expect(observation.schemaVersion).toBe('sage.zero-telemetry.observation.v1')
      expect(observation.kind).toBe('zero-telemetry-cold-start')
      expect(observation.probe).toBe('zero-telemetry-cold-start-probe')
      expect(observation.completed).toBe(true)
      expect(observation.observerReachable).toBe(true)
      expect(observation.idleMs).toBeGreaterThanOrEqual(30_000)
      expect(observation.observedRequests.length).toBeGreaterThan(0)
      expect(observation.observedRequests.some((url) => url.includes('__zero_telemetry_marker__'))).toBe(true)
      const checked = gate.checkObservedLifecycleRequests(observation.observedRequests)
      expect(checked.passed, JSON.stringify(checked.violations)).toBe(true)
      const gated = gate.checkZeroTelemetry({
        files: gate.collectTelemetryScanFiles(repoRoot),
        observationPath: observationFile,
      })
      expect(gated.passed, JSON.stringify(gated.violations)).toBe(true)
      await expectNoOrphans([root], 'orphan processes tied to the zero-telemetry probe root')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)

  it('rejects an injected analytics URL in the negative control probe', async () => {
    buildProductionLibrary()
    const gate = await gateModule()
    const negativeRoot = freshRoot()
    const negativeFile = join(tmpdir(), `sage-zero-telemetry-negative-${String(Date.now())}.json`)
    try {
      materialize(negativeRoot)
      const negative = await runProbe(negativeRoot, negativeFile, {
        SAGE_ZERO_TELEMETRY_PROBE_INJECT_URL: 'https://www.google-analytics.com/x',
        SAGE_ZERO_TELEMETRY_IDLE_MS: '1500',
      })
      expect(negative.result.fatal, negative.stderr).toBeNull()
      expect(negative.code).toBe(0)
      const negativeObservation = JSON.parse(readFileSync(negativeFile, 'utf8')) as Observation
      expect(negativeObservation.observedRequests).toContain('https://www.google-analytics.com/x')
      const rejected = gate.checkObservedLifecycleRequests(negativeObservation.observedRequests)
      expect(rejected.passed).toBe(false)
      expect(rejected.violations.join('\n')).toContain('google-analytics.com')
      const gatedRejected = gate.checkZeroTelemetry({
        files: gate.collectTelemetryScanFiles(repoRoot),
        observationPath: negativeFile,
      })
      expect(gatedRejected.passed).toBe(false)
      await expectNoOrphans([negativeRoot], 'orphan processes tied to the negative zero-telemetry probe root')
    } finally {
      rmSync(negativeRoot, { recursive: true, force: true })
      rmSync(negativeFile, { force: true })
    }
  }, TEST_TIMEOUT_MS)
})
