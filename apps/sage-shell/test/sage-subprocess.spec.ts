import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { installSageSubprocessGuard } from '../src/host/sage-subprocess.js'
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
  it('confines a ripgrep spawn with the read-deny profile and keeps other programs untouched', () => {
    const { ctx, specs } = fakeCtx()
    expect(installSageSubprocessGuard(ctx, { protectedRoots: ['/Users/alice/Library/Sage'] })).toBe(true)
    void ctx.subprocess.spawn({ argv: [RG, '--files'], cwd: '/work' })
    void ctx.subprocess.spawn({ argv: ['/usr/bin/open', '-a', 'Sage'] })

    expect(specs[0]?.argv[0]).toBe(SANDBOX_EXEC)
    expect(specs[0]?.argv.join('\n')).toContain('(deny file-read* (subpath "/Users/alice/Library/Sage"))')
    expect(specs[1]?.argv).toEqual(['/usr/bin/open', '-a', 'Sage'])
  })

  it('never nests Seatbelt around an argv that is already confined', () => {
    const { ctx, specs } = fakeCtx()
    installSageSubprocessGuard(ctx, { protectedRoots: ['/r'] })
    void ctx.subprocess.spawn({ argv: [SANDBOX_EXEC, '-p', '(version 1)', '--', RG] })
    expect(specs[0]?.argv.filter((arg) => arg === SANDBOX_EXEC)).toHaveLength(1)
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
})
