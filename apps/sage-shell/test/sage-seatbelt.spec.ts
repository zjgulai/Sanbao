/** BR-63/BR-64: the shared Seatbelt profile generator and the Sage-owned provider.
 *
 *  `sageWritableRoots` is a deliberate mirror of the pin `writableRoots()` — the
 *  Electron main process cannot import seed packages, so parity is pinned here
 *  against the real pin module on every run. The provider test exercises the
 *  actual `confine()` contract (wrapped argv + enforcement metadata) on darwin.
 */
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'

import {
  SANDBOX_EXEC,
  SageSandboxInvalidRootError,
  SageSandboxUnavailableError,
  buildSageSeatbeltProfile,
  canonicalSandboxPath,
  sageWritableRoots,
  seatbeltConfinedArgv,
} from '../src/profile/sage-seatbelt.js'
import { provideSageSandbox } from '../src/host/sage-sandbox.js'

const SEED_DSH_SANDBOX = pathToFileURL(join(import.meta.dirname, '..', 'seed', 'node_modules', '@deepseek-ai', 'dsh-sandbox', 'lib', 'index.js')).href

const bases: string[] = []
afterAll(() => {
  for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true })
})
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  bases.push(dir)
  return dir
}

describe('sageWritableRoots parity with pin writableRoots', () => {
  it('matches the pin helper across the policy matrix', async () => {
    const { writableRoots } = await import(SEED_DSH_SANDBOX) as {
      writableRoots: (policy: { mode: string, workspaceRoot: string, additionalWritableRoots?: readonly string[] }) => string[]
    }
    const workspace = tempDir('sage-seatbelt-ws-')
    const extra = realpathSync.native(tempDir('sage-seatbelt-extra-'))
    const policies = [
      { mode: 'read-only', workspaceRoot: workspace },
      { mode: 'workspace-write', workspaceRoot: workspace },
      { mode: 'workspace-write', workspaceRoot: workspace, additionalWritableRoots: [extra] },
      { mode: 'workspace-write', workspaceRoot: join(workspace, 'does-not-exist') },
      { mode: 'danger-full-access', workspaceRoot: workspace },
    ]
    for (const policy of policies) {
      expect(sageWritableRoots(policy)).toEqual(writableRoots(policy))
    }
  })

  it('rejects the same invalid grants the pin helper rejects', async () => {
    const { writableRoots } = await import(SEED_DSH_SANDBOX) as {
      writableRoots: (policy: { mode: string, workspaceRoot: string, additionalWritableRoots?: readonly string[] }) => string[]
    }
    const workspace = tempDir('sage-seatbelt-ws-')
    const file = join(workspace, 'a-file')
    writeFileSync(file, 'x')
    const link = join(workspace, 'a-link')
    symlinkSync(workspace, link, 'dir')
    for (const bad of [file, link, join(workspace, 'missing')]) {
      const policy = { mode: 'workspace-write', workspaceRoot: workspace, additionalWritableRoots: [bad] }
      expect(() => sageWritableRoots(policy)).toThrowError(SageSandboxInvalidRootError)
      expect(() => writableRoots(policy)).toThrow()
      try {
        sageWritableRoots(policy)
      } catch (error) {
        expect((error as { code?: string }).code).toBe('SANDBOX_INVALID_ROOT')
      }
    }
  })
})

describe('buildSageSeatbeltProfile', () => {
  it('emits the proven rule order: allow default, read denies, write deny, write allows', () => {
    const profile = buildSageSeatbeltProfile({
      writableRoots: ['/writable-a', '/writable-b'],
      readDenyRoots: ['/protected-a', '/protected-b'],
    })
    expect(profile).toBe(
      '(version 1)(allow default)'
      + '(deny file-read* (subpath "/protected-a") (subpath "/protected-b"))'
      + '(deny file-write*)'
      + '(allow file-write* (literal "/dev/null"))'
      + '(allow file-write* (subpath "/writable-a") (subpath "/writable-b"))',
    )
  })

  it('omits empty rule groups and escapes SBPL string metacharacters', () => {
    const profile = buildSageSeatbeltProfile({ writableRoots: [], readDenyRoots: [] })
    expect(profile).toBe('(version 1)(allow default)(deny file-write*)(allow file-write* (literal "/dev/null"))')
    const quoted = buildSageSeatbeltProfile({ writableRoots: [], readDenyRoots: ['/root/with "quote" and \\ backslash'] })
    expect(quoted).toContain('(deny file-read* (subpath "/root/with \\"quote\\" and \\\\ backslash"))')
  })
})

describe('seatbeltConfinedArgv and errors', () => {
  it('wraps argv as sandbox-exec -p <profile> -- <argv>', () => {
    expect(seatbeltConfinedArgv(['bash', '-c', 'true'], 'PROFILE')).toEqual([SANDBOX_EXEC, '-p', 'PROFILE', '--', 'bash', '-c', 'true'])
    expect(SANDBOX_EXEC).toBe('/usr/bin/sandbox-exec')
  })

  it('error classes carry the pin code and name', () => {
    const unavailable = new SageSandboxUnavailableError('workspace-write', 'detail')
    expect(unavailable.code).toBe('SANDBOX_UNAVAILABLE')
    expect(unavailable.name).toBe('SandboxUnavailableError')
    expect(unavailable.message).toContain('workspace-write')
    const invalid = new SageSandboxInvalidRootError('/x', 'bad')
    expect(invalid.code).toBe('SANDBOX_INVALID_ROOT')
    expect(invalid.name).toBe('SandboxInvalidRootError')
  })

  it('canonicalSandboxPath resolves existing paths and keeps lexical spelling otherwise', () => {
    const dir = tempDir('sage-seatbelt-canon-')
    expect(canonicalSandboxPath(dir)).toBe(realpathSync.native(dir))
    const missing = join(dir, 'missing')
    expect(canonicalSandboxPath(missing)).toBe(missing)
  })
})

describe('provideSageSandbox', () => {
  it('registers ctx.sandbox whose confine returns the wrapped argv with seatbelt metadata', async () => {
    const ctx = new Context()
    const protectedRoot = tempDir('sage-seatbelt-protected-')
    provideSageSandbox(ctx, { protectedRoots: [realpathSync.native(protectedRoot)] })
    const sandbox = (ctx as unknown as { sandbox: { confine: (argv: string[], policy: object, signal?: AbortSignal) => Promise<{ argv: string[], enforcement: string, denialSignatures: string[], runnerFailureRules: unknown[] }> } }).sandbox
    expect(sandbox).toBeDefined()
    const workspace = tempDir('sage-seatbelt-ws-')
    const confined = await sandbox.confine(['/bin/echo', 'hi'], { mode: 'workspace-write', workspaceRoot: workspace })
    expect(confined.argv[0]).toBe(SANDBOX_EXEC)
    expect(confined.argv[1]).toBe('-p')
    expect(confined.argv[2]).toContain(`(deny file-read* (subpath "${realpathSync.native(protectedRoot)}"))`)
    expect(confined.argv[2]).toContain('(deny file-write*)')
    expect(confined.argv.slice(3)).toEqual(['--', '/bin/echo', 'hi'])
    expect(confined.enforcement).toBe('full')
    expect(confined.denialSignatures).toEqual(['operation not permitted'])
    expect(confined.runnerFailureRules).toEqual([{ fatalSignatures: ['sandbox-exec: '] }])
  })

  it('fails closed on an unrecognized mode and on read-only with no writable roots', async () => {
    const ctx = new Context()
    provideSageSandbox(ctx, { protectedRoots: [] })
    const sandbox = (ctx as unknown as { sandbox: { confine: (argv: string[], policy: object) => Promise<unknown> } }).sandbox
    const workspace = tempDir('sage-seatbelt-ws-')
    await expect(sandbox.confine(['true'], { mode: 'danger-full-access', workspaceRoot: workspace }))
      .rejects.toMatchObject({ code: 'SANDBOX_UNAVAILABLE' })
    const readOnly = await sandbox.confine(['true'], { mode: 'read-only', workspaceRoot: workspace }) as { argv: string[] }
    expect(readOnly.argv[2]).not.toContain('(allow file-write* (subpath')
  })
})
