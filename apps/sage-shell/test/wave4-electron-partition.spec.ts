/**
 * SAGE-W4-01: real-machine Electron partition isolation probe.
 *
 * Spawns the actual Electron binary against a standalone probe script to verify Chromium's native
 * `session.fromPartition` behavior: cookies in separate partitions are completely isolated (0
 * crossover), clearing one leaves the other intact, and `setProxy` resolves through Chromium's
 * network service. Zero external network requests, zero accounts.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electronBinary from 'electron'
import { describe, expect, it } from 'vitest'

const PROBE_SCRIPT = fileURLToPath(new URL('./support/wave4-electron-partition-probe.mjs', import.meta.url))
const PREFIX = 'SAGE_ELECTRON_PARTITION_ISOLATION_RESULT '

describe('SAGE-W4-01 real Electron partition isolation probe', () => {
  it('proves real Chromium session partitions isolate cookies with 0 crossover and resolve proxy without direct leak', async () => {
    const run = await new Promise<{ readonly code: number | null; readonly result: { readonly ok: boolean; readonly resolvedProxy: string } }>((resolve, reject) => {
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      const child = spawn(electronBinary, [PROBE_SCRIPT], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (d) => { stdout += d.toString() })
      child.stderr.on('data', (d) => { stderr += d.toString() })
      child.on('error', reject)
      child.on('close', (code) => {
        const line = stdout.split('\n').find((l) => l.startsWith(PREFIX))
        if (line === undefined) {
          reject(new Error(`probe did not output result prefix. Code: ${String(code)}\nstderr: ${stderr}\nstdout: ${stdout}`))
          return
        }
        try {
          const parsed = JSON.parse(line.slice(PREFIX.length)) as { readonly ok: boolean; readonly resolvedProxy: string }
          resolve({ code, result: parsed })
        } catch (err) {
          reject(err)
        }
      })
    })

    expect(run.code).toBe(0)
    expect(run.result.ok).toBe(true)
    expect(run.result.resolvedProxy).toContain('PROXY 127.0.0.1:9')
    expect(run.result.resolvedProxy).not.toContain('DIRECT')
  })
})
