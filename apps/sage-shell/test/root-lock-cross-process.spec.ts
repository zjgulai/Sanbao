/** BR-69/BR-73–75 Green condition: two real processes compete for one canonical root lock,
 *  and a crashed holder leaves a record that only an explicit stopped-proof may take over.
 *  Children run the built `lib/` because a child process cannot import TypeScript. */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

import { acquireRootLock, ROOT_LOCK_FILE } from '../src/main/shell/root-lock.js'

const libUrl = new URL('../lib/main/shell/root-lock.js', import.meta.url)
const roots: string[] = []
const root = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sage-root-lock-x-')))
  roots.push(dir)
  return dir
}
const cleanup = (): void => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }) }

/** Runs the built lock module in a child; resolves the reported state. */
function childAcquire(canonicalRoot: string): Promise<'held' | 'busy' | 'recovery-required'> {
  const source = `import { acquireRootLock } from ${JSON.stringify(libUrl.href)}; const r = acquireRootLock({ canonicalRoot: process.argv[1] }); process.stdout.write(r.state)`
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, canonicalRoot], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { out += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { err += chunk })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`child exited ${String(code)}: ${err}`))
      else resolve(out.trim() as 'held' | 'busy' | 'recovery-required')
    })
  })
}

describe('cross-process root lock', () => {
  it('gives one of two simultaneous child processes the lock', async () => {
    const canonical = root()
    const states = (await Promise.all([childAcquire(canonical), childAcquire(canonical)])).sort()
    expect(states).toEqual(['busy', 'held'])
    cleanup()
  }, 30_000)

  it('refuses a crashed holder until the caller proves the old writers stopped', async () => {
    const canonical = root()
    // The child exits while still holding the record: a crash-shaped residue.
    expect(await childAcquire(canonical)).toBe('held')
    const holder = JSON.parse(readFileSync(join(canonical, ROOT_LOCK_FILE), 'utf8')) as { readonly token: string, readonly pid: number }
    expect(acquireRootLock({ canonicalRoot: canonical, pid: process.pid, isProcessAlive: () => false })).toMatchObject({ state: 'busy' })
    const taken = acquireRootLock({
      canonicalRoot: canonical,
      pid: process.pid,
      isProcessAlive: () => false,
      oldWritersStopped: (previous) => previous.token === holder.token,
    })
    expect(taken.state).toBe('held')
    cleanup()
  }, 30_000)
})
