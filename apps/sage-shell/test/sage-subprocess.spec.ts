import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { installSageSubprocessGuard, SageSubprocessSandboxError } from '../src/host/sage-subprocess.js'
import { buildSageSeatbeltProfile, SANDBOX_EXEC, seatbeltConfinedArgv } from '../src/profile/sage-seatbelt.js'

const rgModule = new URL('../seed/node_modules/@deepseek-ai/dsh-util-ripgrep/lib/index.js', import.meta.url).href

function root(prefix: string): string {
  return realpathSync(mkdtempSync(join(tmpdir(), prefix)))
}

function fakeCtx() {
  const specs: { argv: readonly string[]; cwd?: string }[] = []
  const service = {
    spawn: (spec: { argv: readonly string[]; cwd?: string }) => {
      specs.push(spec)
      return { done: Promise.resolve() }
    },
  }
  return { ctx: { subprocess: service }, specs }
}

const RG = '/opt/rg/bin/rg'

describe('the ripgrep subprocess guard', () => {
  it('confines every spawn by default with the read-deny profile (no program allowlist)', () => {
    const { ctx, specs } = fakeCtx()
    expect(installSageSubprocessGuard(ctx, { protectedRoots: ['/Users/alice/Library/Sage'] })).toBe(true)
    void ctx.subprocess.spawn({ argv: [RG, '--files'], cwd: '/work' })
    void ctx.subprocess.spawn({ argv: ['/usr/bin/open', '-a', 'Sage'] })

    expect(specs).toHaveLength(2)
    for (const spec of specs) {
      expect(spec?.argv[0]).toBe(SANDBOX_EXEC)
      expect(spec?.argv.join('\n')).toContain('(deny file-read* (subpath "/Users/alice/Library/Sage"))')
    }
    expect(specs[1]?.argv.slice(-3)).toEqual(['/usr/bin/open', '-a', 'Sage'])
  })

  it('passes through an argv already confined by sandbox-exec -p only when its profile denies every protected root', () => {
    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: ['/r'] })
    const validProfile = buildSageSeatbeltProfile({ readDenyRoots: ['/r', '/r/sub'], writableRoots: [] })
    const argv = seatbeltConfinedArgv([RG, '--files'], validProfile)
    void ctx.subprocess.spawn({ argv })

    expect(specs).toHaveLength(1)
    expect(specs[0]?.argv).toEqual(argv)
    expect(specs[0]?.argv.filter((arg) => arg === SANDBOX_EXEC)).toHaveLength(1)
  })

  it('accepts an allow rule only when it appears before the covering deny (last matching deny wins)', () => {
    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: ['/r'] })
    const beforeDeny = '(version 1)(allow default)(allow file-read* (literal "/r/secret.txt"))(deny file-read* (subpath "/r"))'
    void ctx.subprocess.spawn({ argv: [SANDBOX_EXEC, '-p', beforeDeny, '--', RG] })
    expect(specs).toHaveLength(1)
  })

  it('refuses unverified sandbox-exec prefixes instead of blindly trusting them', () => {
    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: ['/r'] })

    const invalidArgvs: Array<readonly string[]> = [
      [SANDBOX_EXEC, '-p', '(version 1)', '--', RG],
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)', '--', RG],
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/other"))', '--', RG],
      // A later allow re-opening the protected root invalidates the earlier deny.
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/r"))(allow file-read* (subpath "/r"))', '--', RG],
      // Even a narrower child literal/subpath allow after the deny opens a last-match-wins hole.
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/r"))(allow file-read* (literal "/r/secret.txt"))', '--', RG],
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/r"))(allow file-read* (subpath "/r/secrets"))', '--', RG],
      // An ancestor allow after the deny also reopens the root.
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/r"))(allow file-read* (subpath "/"))', '--', RG],
      // Opaque regex allow cannot be proven disjoint and is refused conservatively.
      [SANDBOX_EXEC, '-p', '(version 1)(allow default)(deny file-read* (subpath "/r"))(allow file-read* (regex #"^/r/secret"))', '--', RG],
      // A malformed/truncated profile is refused.
      [SANDBOX_EXEC, '-p', '(version 1)(deny file-read* (subpath "/r")', '--', RG],
      // Non `-p` forms cannot be verified.
      [SANDBOX_EXEC, '-f', '/tmp/profile.sb', '--', RG],
    ]
    for (const argv of invalidArgvs) {
      expect(() => ctx.subprocess.spawn({ argv })).toThrow(SageSubprocessSandboxError)
    }
    expect(specs).toHaveLength(0)
  })

  it('reports no guard when the profile exposes no subprocess service', () => {
    expect(installSageSubprocessGuard({}, { protectedRoots: ['/r'] })).toBe(false)
  })

  it('makes real ripgrep miss a protected root while the same search outside it still matches', async () => {
    const protectedRoot = root('sage-search-protected-')
    const sentinel = root('sage-search-sentinel-')
    writeFileSync(join(protectedRoot, 'secret.txt'), 'BR66-SEARCH-SENTINEL\n')
    writeFileSync(join(sentinel, 'note.txt'), 'BR66-SEARCH-SENTINEL\n')
    const { resolveRgPath } = await import(/* @vite-ignore */ rgModule) as { resolveRgPath: () => Promise<string> }
    const rgPath = await resolveRgPath()
    const profile = buildSageSeatbeltProfile({ readDenyRoots: [protectedRoot], writableRoots: ['/tmp'] })
    const run = (dir: string): string => {
      const [program, ...args] = seatbeltConfinedArgv([rgPath, '--no-config', 'BR66-SEARCH-SENTINEL', dir], profile)
      try {
        return execFileSync(program ?? SANDBOX_EXEC, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      } catch (error) {
        return (error as { stdout?: string }).stdout ?? ''
      }
    }
    expect(run(protectedRoot)).not.toContain('secret.txt')
    expect(run(sentinel)).toContain('note.txt')
  })

  it('really blocks non-ripgrep commands from reading a protected root while allowing other files', () => {
    const protectedRoot = root('sage-subprocess-protected-')
    const allowedRoot = root('sage-subprocess-allowed-')
    writeFileSync(join(protectedRoot, 'secret.txt'), 'SAGE-SUBPROCESS-SECRET\n')
    writeFileSync(join(allowedRoot, 'note.txt'), 'SAGE-SUBPROCESS-OK\n')

    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: [protectedRoot] })
    void ctx.subprocess.spawn({ argv: ['/bin/cat', join(protectedRoot, 'secret.txt')], cwd: allowedRoot })
    void ctx.subprocess.spawn({ argv: ['/bin/cat', join(allowedRoot, 'note.txt')], cwd: allowedRoot })

    const run = (spec: { argv: readonly string[] } | undefined): { stdout: string; stderr: string; status: number } => {
      expect(spec?.argv[0]).toBe(SANDBOX_EXEC)
      const [program, ...args] = spec!.argv
      try {
        const stdout = execFileSync(program ?? SANDBOX_EXEC, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        return { stdout, stderr: '', status: 0 }
      } catch (error) {
        const failure = error as { stdout?: string; stderr?: string; status?: number }
        return { stdout: failure.stdout ?? '', stderr: failure.stderr ?? '', status: failure.status ?? 1 }
      }
    }

    const blocked = run(specs[0])
    expect(blocked.status).not.toBe(0)
    expect(blocked.stdout).not.toContain('SAGE-SUBPROCESS-SECRET')
    expect(blocked.stderr).toContain('Operation not permitted')
    const allowed = run(specs[1])
    expect(allowed.status).toBe(0)
    expect(allowed.stdout).toContain('SAGE-SUBPROCESS-OK')
  })

  it('refuses a child literal allow after deny and real sandbox-exec confirms the reopened hole', () => {
    const protectedRoot = root('sage-subprocess-reopen-')
    const secretPath = join(protectedRoot, 'secret.txt')
    writeFileSync(secretPath, 'REOPENED-SECRET\n')
    const baseProfile = `(version 1)(allow default)(deny file-read* (subpath "${protectedRoot}"))`
    const holeProfile = `${baseProfile}(allow file-read* (literal "${secretPath}"))`
    const argv: readonly string[] = [SANDBOX_EXEC, '-p', holeProfile, '--', '/bin/cat', secretPath]

    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: [protectedRoot] })
    expect(() => ctx.subprocess.spawn({ argv })).toThrow(SageSubprocessSandboxError)
    expect(specs).toHaveLength(0)

    // The guard refusal is meaningful: Seatbelt really honors the post-deny literal allow.
    const leaked = execFileSync(SANDBOX_EXEC, ['-p', holeProfile, '--', '/bin/cat', secretPath], { encoding: 'utf8' })
    expect(leaked).toContain('REOPENED-SECRET')
  })
})
