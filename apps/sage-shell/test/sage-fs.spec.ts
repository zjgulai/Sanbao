import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { installSageFsGuard } from '../src/host/sage-fs.js'

const roots: string[] = []
function root(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function fakeFs(options: { mode?: string } = {}) {
  const calls: string[] = []
  const target = (key: string) => ({ displayPath: key, targetKey: key })
  const fs = {
    async resolve(path: string) {
      calls.push(`resolve:${path}`)
      return target(path)
    },
    async readText(t: { targetKey: string }) {
      calls.push(`readText:${t.targetKey}`)
      return 'text'
    },
    async stat(t: { targetKey: string }) {
      calls.push(`stat:${t.targetKey}`)
      return {}
    },
    async streamText(t: { targetKey: string }) {
      calls.push(`streamText:${t.targetKey}`)
      return []
    },
    async readBytes(t: { targetKey: string }) {
      calls.push(`readBytes:${t.targetKey}`)
      return new Uint8Array()
    },
    async listDir(t: { targetKey: string }) {
      calls.push(`listDir:${t.targetKey}`)
      return []
    },
    async writeText(t: { targetKey: string }) {
      calls.push(`writeText:${t.targetKey}`)
      return {}
    },
  }
  return { fs, calls, ctx: { fs } as never }
}

describe('BR-66 ctx.fs read guard', () => {
  it('denies every read method on the protected root and its descendants', async () => {
    const protectedRoot = root('sage-guard-a-')
    mkdirSync(join(protectedRoot, 'nested'))
    const { fs, ctx } = fakeFs()
    installSageFsGuard(ctx, { protectedRoots: [protectedRoot] })
    for (const path of [protectedRoot, join(protectedRoot, 'nested')]) {
      await expect(fs.resolve(path)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      for (const method of ['readText', 'stat', 'streamText', 'readBytes', 'listDir'] as const) {
        await expect(fs[method]({ targetKey: path })).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
      }
    }
  })

  it('serves ordinary paths and leaves the write fence untouched', async () => {
    const protectedRoot = root('sage-guard-a-')
    const workspace = root('sage-guard-b-')
    const { fs, calls, ctx } = fakeFs()
    installSageFsGuard(ctx, { protectedRoots: [protectedRoot] })
    const target = await fs.resolve(join(workspace, 'note.txt'))
    expect(await fs.readText(target)).toBe('text')
    expect(await fs.listDir(target)).toEqual([])
    await fs.writeText({ targetKey: join(workspace, 'note.txt') })
    expect(calls.some((call) => call.startsWith('writeText:'))).toBe(true)
  })

  it('denies a protected root even for a service configured with danger-full-access', async () => {
    const protectedRoot = root('sage-guard-dfa-')
    const { fs, ctx } = fakeFs({ mode: 'danger-full-access' })
    installSageFsGuard(ctx, { protectedRoots: [protectedRoot] })
    await expect(fs.resolve(join(protectedRoot, 'secret.txt'))).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
    await expect(fs.resolve(protectedRoot)).rejects.toMatchObject({ code: 'FS_SANDBOX_DENIED' })
  })

  it('reports no guard when the profile exposes no fs service', () => {
    expect(installSageFsGuard({} as never, { protectedRoots: ['/tmp/x'] })).toBe(false)
  })

  it('does not confuse a prefix sibling with a protected descendant', async () => {
    const protectedRoot = root('sage-guard-a-')
    const sibling = root('sage-guard-a-sibling-')
    const { fs, ctx } = fakeFs()
    installSageFsGuard(ctx, { protectedRoots: [protectedRoot] })
    expect(await fs.readText({ targetKey: sibling })).toBe('text')
  })
})
