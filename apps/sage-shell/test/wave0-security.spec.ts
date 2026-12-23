import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { installSageFsGuard } from '../src/host/sage-fs.js'
import {
  PathJailError,
  assertSafePath,
  checkSafePath,
} from '../src/main/security/path-jail.js'
import {
  checkRedirectHop,
  checkSsrfUrl,
  isPrivateHost,
  resolveProxyForUrl,
} from '../src/main/security/ssrf-guard.js'
import { purgeSessionResidue } from '../src/main/security/session-purge.js'
import { probeModelProviderHttpAuth } from '../src/main/settings/model-http-probe.js'
import { runAtomicMigration } from '../src/main/migration/atomic-migrator.js'

/**
 * T-W0-03 negative controls (ADR-0652 D7).
 *
 * Acceptance: a migration that throws mid-way restores the original database byte-for-byte
 * (digest-identical); a symlink escape and an internal IP are refused 100% of the time.
 */

const roots: string[] = []

function freshRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-w0-03-'))
  roots.push(root)
  return root
}

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop()
    if (root !== undefined) rmSync(root, { recursive: true, force: true })
  }
})

/** `mkdtempSync(tmpdir())` returns `/var/folders/...`; macOS resolves it to `/private/var/...`. */
function canonical(path: string): string {
  return realpathSync(path)
}

function md5(path: string): string {
  return createHash('md5').update(readFileSync(path)).digest('hex')
}

describe('path-jail：软链接与 ../ 逃逸 100% 拦截', () => {
  it('根内的普通路径放行', () => {
    const root = freshRoot()
    writeFileSync(join(root, 'inside.txt'), 'x')
    expect(assertSafePath(join(root, 'inside.txt'), { allowedRoots: [root] })).toBe(canonical(join(root, 'inside.txt')))
  })

  it('尚不存在的目标按最近存在祖先判定，仍在根内则放行', () => {
    const root = freshRoot()
    const target = join(root, 'new', 'deep', 'file.json')
    expect(assertSafePath(target, { allowedRoots: [root] })).toBe(join(canonical(root), 'new', 'deep', 'file.json'))
  })

  it('../ 穿越出根被拒', () => {
    const root = freshRoot()
    const outside = join(root, '..', 'escaped.txt')
    expect(() => assertSafePath(outside, { allowedRoots: [root] })).toThrow(PathJailError)
    expect(checkSafePath(outside, { allowedRoots: [root] })).toEqual({ ok: false, code: 'path-jail-not-allowed' })
  })

  it('软链接指向根外被拒（realpath 解析后判定）', () => {
    const root = freshRoot()
    const outside = freshRoot()
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'link.txt'))
    expect(() => assertSafePath(join(root, 'link.txt'), { allowedRoots: [root] })).toThrow(PathJailError)
  })

  it('软链接目录指向根外，其下路径全部被拒', () => {
    const root = freshRoot()
    const outside = freshRoot()
    mkdirSync(join(outside, 'sub'))
    symlinkSync(outside, join(root, 'linkdir'))
    expect(() => assertSafePath(join(root, 'linkdir', 'sub', 'x.json'), { allowedRoots: [root] })).toThrow(PathJailError)
  })

  it('根本身就是软链接时，根内路径仍放行（根按 canonical 比较）', () => {
    const real = freshRoot()
    const alias = freshRoot()
    const link = join(alias, 'rootlink')
    symlinkSync(real, link)
    writeFileSync(join(real, 'a.txt'), 'a')
    expect(assertSafePath(join(link, 'a.txt'), { allowedRoots: [link] })).toBe(canonical(join(real, 'a.txt')))
  })

  it('相对路径与非字符串被拒', () => {
    const root = freshRoot()
    expect(() => assertSafePath('relative/path', { allowedRoots: [root] })).toThrow(PathJailError)
    expect(() => assertSafePath('', { allowedRoots: [root] })).toThrow(PathJailError)
    expect(checkSafePath('', { allowedRoots: [root] })).toEqual({ ok: false, code: 'path-jail-not-absolute' })
  })

  it('空 allowedRoots 一律拒绝（绝不退化为放行）', () => {
    const root = freshRoot()
    expect(() => assertSafePath(join(root, 'x'), { allowedRoots: [] })).toThrow(PathJailError)
  })

  it('多个授权根：落在任一根内即放行，落在全部根外则拒', () => {
    const a = freshRoot()
    const b = freshRoot()
    writeFileSync(join(b, 'w.txt'), 'w')
    expect(assertSafePath(join(b, 'w.txt'), { allowedRoots: [a, b] })).toBe(canonical(join(b, 'w.txt')))
    const c = freshRoot()
    expect(() => assertSafePath(join(c, 'z.txt'), { allowedRoots: [a, b] })).toThrow(PathJailError)
  })
})

describe('ssrf-guard：私有网段 100% 拦截', () => {
  it('回环 127.0.0.0/8 全段被拒', () => {
    for (const host of ['127.0.0.1', '127.0.0.2', '127.255.255.254']) {
      expect(isPrivateHost(host)).toBe(true)
      expect(checkSsrfUrl(`https://${host}/x`).ok).toBe(false)
    }
  })

  it('10/8、172.16/12、192.168/16 被拒', () => {
    for (const host of ['10.0.0.1', '10.255.255.1', '172.16.0.1', '172.31.255.1', '192.168.0.1', '192.168.255.1']) {
      expect(isPrivateHost(host)).toBe(true)
      expect(checkSsrfUrl(`https://${host}/x`).ok).toBe(false)
    }
  })

  it('172.32.0.1 与 172.15.0.1 不在私网段，放行', () => {
    expect(isPrivateHost('172.32.0.1')).toBe(false)
    expect(isPrivateHost('172.15.0.1')).toBe(false)
    expect(checkSsrfUrl('https://172.32.0.1/x').ok).toBe(true)
  })

  it('云元信息 169.254.169.254 被拒', () => {
    expect(isPrivateHost('169.254.169.254')).toBe(true)
    expect(checkSsrfUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false)
  })

  it('IPv6 ::1 与 IPv4-mapped 私网字面量被拒', () => {
    expect(isPrivateHost('::1')).toBe(true)
    expect(isPrivateHost('[::1]')).toBe(true)
    expect(isPrivateHost('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateHost('::ffff:10.0.0.1')).toBe(true)
    expect(checkSsrfUrl('https://[::1]/x').ok).toBe(false)
  })

  it('完整解析 IPv6 八段与 :: 压缩，拦截映射/NAT64/ULA/链路本地/组播，放行公网 IPv6', () => {
    const blocked = [
      '::',
      '0:0:0:0:0:0:0:1',
      '::ffff:a9fe:a9fe',
      '[::ffff:a9fe:a9fe]',
      '0:0:0:0:0:ffff:a9fe:a9fe',
      '::ffff:7f00:1',
      '64:ff9b::a9fe:a9fe',
      '64:ff9b::7f00:1',
      '2002:a9fe:a9fe::1',
      '::127.0.0.1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'febf::1',
      'ff02::1',
    ]
    for (const host of blocked) expect(isPrivateHost(host)).toBe(true)

    // Node URL normalizes [::ffff:169.254.169.254] into [::ffff:a9fe:a9fe].
    expect(new URL('https://[::ffff:169.254.169.254]/x').hostname).toBe('[::ffff:a9fe:a9fe]')
    for (const url of [
      'https://[::ffff:a9fe:a9fe]/x',
      'https://[::ffff:169.254.169.254]/x',
      'https://[64:ff9b::a9fe:a9fe]/x',
      'https://[fc00::1]/x',
      'https://[fe80::1]/x',
      'https://[ff02::1]/x',
    ]) {
      expect(checkSsrfUrl(url)).toEqual({ ok: false, code: 'ssrf-private-ip-refused' })
    }

    for (const host of ['2606:4700:4700::1111', '2001:4860:4860::8888', '64:ff9b::808:808', '::ffff:808:808']) {
      expect(isPrivateHost(host)).toBe(false)
      expect(checkSsrfUrl(`https://[${host}]/x`).ok).toBe(true)
    }
  })

  it('localhost 与内网后缀域名被拒', () => {
    for (const host of ['localhost', 'metadata.google.internal', 'foo.local', 'bar.internal']) {
      expect(checkSsrfUrl(`https://${host}/x`).ok).toBe(false)
    }
  })

  it('公网主机放行', () => {
    expect(checkSsrfUrl('https://example.com/x').ok).toBe(true)
    expect(checkSsrfUrl('https://8.8.8.8/x').ok).toBe(true)
  })

  it('默认仅 https；http 被拒', () => {
    expect(checkSsrfUrl('http://example.com/x').ok).toBe(false)
    expect(checkSsrfUrl('http://example.com/x', { allowedSchemes: ['http:', 'https:'] }).ok).toBe(true)
  })

  it('内嵌凭据被拒', () => {
    expect(checkSsrfUrl('https://user:pass@example.com/x')).toEqual({ ok: false, code: 'ssrf-credentials-refused' })
  })

  it('allowLoopback 仅放行 localhost 与 127.0.0.1，其余回环仍拒', () => {
    const options = { allowedSchemes: ['http:', 'https:'] as const, allowLoopback: true }
    expect(checkSsrfUrl('http://127.0.0.1:8080/x', options).ok).toBe(true)
    expect(checkSsrfUrl('http://localhost:8080/x', options).ok).toBe(true)
    expect(checkSsrfUrl('http://127.0.0.2/x', options).ok).toBe(false)
    expect(checkSsrfUrl('http://169.254.169.254/x', options).ok).toBe(false)
  })

  it('重定向跳入内网被拒（每一跳重新分类）', () => {
    expect(checkRedirectHop('https://example.com/a', 'https://169.254.169.254/meta').ok).toBe(false)
    expect(checkRedirectHop('https://example.com/a', '/relative').ok).toBe(true)
    expect(checkRedirectHop('https://example.com/a', 'http://10.0.0.1/x').ok).toBe(false)
  })

  it('外部代理配置不能覆盖守卫：目标被拒则无代理可用', () => {
    expect(resolveProxyForUrl('https://169.254.169.254/x', 'https://proxy.example.com:8080')).toEqual({
      ok: false,
      code: 'ssrf-private-ip-refused',
    })
    expect(resolveProxyForUrl('https://example.com/x', 'https://proxy.example.com:8080')).toEqual({
      ok: true,
      proxy: 'https://proxy.example.com:8080/',
    })
  })

  it('代理地址本身指向内网时被拒', () => {
    expect(resolveProxyForUrl('https://example.com/x', 'http://127.0.0.1:7890')).toEqual({
      ok: false,
      code: 'ssrf-proxy-override-refused',
    })
  })

  it('未请求代理时返回 null 而非默认代理', () => {
    expect(resolveProxyForUrl('https://example.com/x', undefined)).toEqual({ ok: true, proxy: null })
    expect(resolveProxyForUrl('https://example.com/x', '  ')).toEqual({ ok: true, proxy: null })
  })
})

describe('model-http-probe：SSRF 守卫与逐跳手动重定向', () => {
  it('拒绝私网/回环 baseURL 且不发起任何请求，仅显式 allowLoopback 放行回环', async () => {
    let calls = 0
    const fetchImpl = (async () => {
      calls += 1
      return new Response(JSON.stringify({ data: [{ id: 'm1' }] }), { status: 200 })
    }) as typeof fetch

    const loopbackBlocked = await probeModelProviderHttpAuth({
      baseURL: 'http://127.0.0.1:9/v1',
      api: 'openai-completions',
      apiKey: 'k',
      fetchImpl,
    })
    expect(loopbackBlocked.state).toBe('failed')
    const privateBlocked = await probeModelProviderHttpAuth({
      baseURL: 'https://169.254.169.254/v1',
      api: 'openai-completions',
      apiKey: 'k',
      fetchImpl,
    })
    expect(privateBlocked.state).toBe('failed')
    expect(calls).toBe(0)

    const loopbackAllowed = await probeModelProviderHttpAuth({
      baseURL: 'http://127.0.0.1:9/v1',
      api: 'openai-completions',
      apiKey: 'k',
      fetchImpl,
      allowLoopback: true,
    })
    expect(loopbackAllowed.state).toBe('ok')
    expect(calls).toBe(1)
  })

  it('逐跳校验重定向：跳入私网立即拒绝，同源跳转保留凭证、跨源跳转剥离凭证', async () => {
    const requested: string[] = []
    const redirectToMetadata = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requested.push(String(input))
      expect(init?.redirect).toBe('manual')
      return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } })
    }) as typeof fetch
    const blocked = await probeModelProviderHttpAuth({
      baseURL: 'https://api.example.com/v1',
      api: 'openai-completions',
      apiKey: 'secret',
      fetchImpl: redirectToMetadata,
    })
    expect(blocked.state).toBe('failed')
    expect(requested).toEqual(['https://api.example.com/v1/models'])

    const seen: Array<{ url: string; headers: Record<string, string> }> = []
    const redirectAcrossOrigin = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
      expect(init?.redirect).toBe('manual')
      if (url === 'https://api.example.com/v1/models') {
        return new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/v1/models' } })
      }
      return new Response(JSON.stringify({ data: [{ id: 'm1' }] }), { status: 200 })
    }) as typeof fetch
    const followed = await probeModelProviderHttpAuth({
      baseURL: 'https://api.example.com/v1',
      api: 'openai-completions',
      apiKey: 'secret',
      fetchImpl: redirectAcrossOrigin,
    })
    expect(followed).toMatchObject({ state: 'ok', modelIds: ['m1'] })
    expect(seen.map((entry) => entry.url)).toEqual([
      'https://api.example.com/v1/models',
      'https://cdn.example.com/v1/models',
    ])
    expect(seen[0]?.headers.authorization).toBe('Bearer secret')
    expect(seen[1]?.headers.authorization).toBeUndefined()
    expect(seen[1]?.headers.accept).toBe('application/json')
  })
})

describe('sage-fs：受保护根读写边界校验', () => {
  it('denies writeText/editText/readByteRange/lstat and other guarded methods inside protected root', async () => {
    const protectedRoot = '/Users/alice/Library/Sage'
    const methods = [
      'stat',
      'lstat',
      'readText',
      'streamText',
      'readBytes',
      'readByteRange',
      'listDir',
      'writeText',
      'editText',
    ] as const
    const originalCalls: string[] = []
    const fs: Record<string, unknown> = {
      resolve: async (target: unknown) => target,
    }
    for (const method of methods) {
      fs[method] = async (target: unknown) => {
        originalCalls.push(method)
        return { method, target }
      }
    }
    const ctx = { fs } as unknown as Parameters<typeof installSageFsGuard>[0]
    expect(installSageFsGuard(ctx, { protectedRoots: [protectedRoot] })).toBe(true)

    const inside = { targetKey: `${protectedRoot}/secrets/session.json` }
    const outside = { targetKey: '/tmp/workspace/note.txt' }
    await expect((fs.resolve as (t: unknown) => Promise<unknown>)(inside)).rejects.toMatchObject({
      name: 'FsError',
      code: 'FS_SANDBOX_DENIED',
    })
    for (const method of methods) {
      await expect((fs[method] as (t: unknown) => Promise<unknown>)(inside)).rejects.toMatchObject({
        name: 'FsError',
        code: 'FS_SANDBOX_DENIED',
      })
      await expect((fs[method] as (t: unknown) => Promise<unknown>)(outside)).resolves.toMatchObject({ method })
    }
    expect(originalCalls).toEqual([...methods])
  })
})

describe('session-purge：登出与吊销后物理清扫', () => {
  it('缓存目录内的文件被物理删除', () => {
    const root = freshRoot()
    const cache = join(root, 'cache')
    mkdirSync(cache, { recursive: true })
    writeFileSync(join(cache, 'a.tmp'), 'a')
    writeFileSync(join(cache, 'b.tmp'), 'b')
    const result = purgeSessionResidue({ reason: 'logout', sageRoot: root, cacheDirs: ['cache'] })
    expect(result.removedPaths.length).toBe(2)
    expect(result.failedPaths).toEqual([])
    expect(result.complete).toBe(true)
    expect(readdirSync(cache)).toEqual([])
  })

  it('内存凭证被清空', () => {
    const root = freshRoot()
    let cleared = false
    const result = purgeSessionResidue({
      reason: 'token-revoked',
      sageRoot: root,
      cacheDirs: [],
      clearMemory: () => { cleared = true; return true },
    })
    expect(cleared).toBe(true)
    expect(result.memoryCleared).toBe(true)
    expect(result.complete).toBe(true)
  })

  it('缓存目录内的软链接逃逸被拒，并如实记入 failedPaths', () => {
    const root = freshRoot()
    const outside = freshRoot()
    writeFileSync(join(outside, 'keep.txt'), 'keep')
    const cache = join(root, 'cache')
    mkdirSync(cache, { recursive: true })
    symlinkSync(join(outside, 'keep.txt'), join(cache, 'escape.txt'))
    const result = purgeSessionResidue({ reason: 'logout', sageRoot: root, cacheDirs: ['cache'] })
    expect(result.failedPaths.length).toBe(1)
    expect(result.complete).toBe(false)
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
  })

  it('删除失败被报告，绝不静默跳过', () => {
    const root = freshRoot()
    const cache = join(root, 'cache')
    mkdirSync(cache, { recursive: true })
    writeFileSync(join(cache, 'a.tmp'), 'a')
    const result = purgeSessionResidue({
      reason: 'logout',
      sageRoot: root,
      cacheDirs: ['cache'],
      remove: () => { throw new Error('EACCES') },
    })
    expect(result.failedPaths.length).toBe(1)
    expect(result.complete).toBe(false)
    expect(existsSync(join(cache, 'a.tmp'))).toBe(true)
  })

  it('不存在的缓存目录不算失败', () => {
    const root = freshRoot()
    const result = purgeSessionResidue({ reason: 'logout', sageRoot: root, cacheDirs: ['missing'] })
    expect(result.removedPaths).toEqual([])
    expect(result.failedPaths).toEqual([])
    expect(result.complete).toBe(true)
  })
})

describe('atomic-migrator：故障注入 100% 字节级回滚', () => {
  /** A minimal in-memory database stand-in that honours BEGIN/COMMIT/ROLLBACK over a file. */
  function openFileBackedDatabase(path: string): {
    exec(sql: string): void
    prepare(sql: string): { get(key?: string): unknown; all(): unknown[] }
    close(): void
  } {
    const state = { inTx: false, open: true }
    return {
      exec(sql: string): void {
        if (sql === 'BEGIN IMMEDIATE') { state.inTx = true; return }
        if (sql === 'COMMIT') { state.inTx = false; return }
        if (sql === 'ROLLBACK') { state.inTx = false; return }
        if (sql.startsWith('WRITE ')) {
          if (!state.inTx) throw new Error('write outside transaction')
          writeFileSync(path, sql.slice('WRITE '.length))
          return
        }
        if (sql.startsWith('THROW')) throw new Error(sql)
      },
      prepare(sql: string) {
        return {
          get(key?: string): unknown {
            if (sql === 'PRAGMA user_version') return { user_version: 2 }
            return key === undefined ? {} : { [key]: 0 }
          },
          all(): unknown[] { return [] },
        }
      },
      close(): void { state.open = false },
    }
  }

  it('迁移中途抛错：原库 MD5 零损回滚', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    const dbPath = join(dbDir, 'store.sqlite3')
    writeFileSync(dbPath, 'ORIGINAL-BYTES')
    const before = md5(dbPath)

    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [
        { fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('WRITE PARTIAL-DATA') } },
        { fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('THROW mid-migration failure') } },
      ],
      openDatabase: openFileBackedDatabase,
      now: () => 1700000000000,
    })

    expect(result.state).toBe('failed')
    if (result.state === 'failed') {
      expect(result.code).toBe('migration-failed-rolled-back')
      expect(result.backupDir).not.toBeNull()
    }
    // 字节级回滚：MD5 与迁移前完全一致
    expect(md5(dbPath)).toBe(before)
    expect(readFileSync(dbPath, 'utf8')).toBe('ORIGINAL-BYTES')
  })

  it('回滚后备份目录仍保留，便于人工复核', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    writeFileSync(join(dbDir, 'store.sqlite3'), 'ORIGINAL')
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [{ fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('THROW') } }],
      openDatabase: openFileBackedDatabase,
      now: () => 1700000000000,
    })
    expect(result.state).toBe('failed')
    if (result.state === 'failed' && result.backupDir !== null) {
      expect(existsSync(result.backupDir)).toBe(true)
      expect(readFileSync(join(result.backupDir, 'store.sqlite3'), 'utf8')).toBe('ORIGINAL')
    }
  })

  it('校验失败同样回滚', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    const dbPath = join(dbDir, 'store.sqlite3')
    writeFileSync(dbPath, 'ORIGINAL')
    const before = md5(dbPath)
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [{ fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('WRITE CHANGED') } }],
      openDatabase: openFileBackedDatabase,
      readVersion: () => 99,
      now: () => 1700000000000,
    })
    expect(result.state).toBe('failed')
    if (result.state === 'failed') expect(result.code).toBe('migration-verification-failed-rolled-back')
    expect(md5(dbPath)).toBe(before)
  })

  it('版本已达标时不触碰数据', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    const dbPath = join(dbDir, 'store.sqlite3')
    writeFileSync(dbPath, 'ORIGINAL')
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 2,
      targetVersion: 2,
      steps: [],
      openDatabase: () => { throw new Error('must not open') },
    })
    expect(result).toEqual({ state: 'current', version: 2 })
    expect(readFileSync(dbPath, 'utf8')).toBe('ORIGINAL')
  })

  it('库文件不存在时不创建', () => {
    const root = freshRoot()
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [],
      openDatabase: () => { throw new Error('must not open') },
    })
    expect(result).toEqual({ state: 'current', version: 1 })
    expect(existsSync(join(root, 'data', 'store.sqlite3'))).toBe(false)
  })

  it('备份目录落在 sageRoot/backups/v<old>-<ts>/', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    writeFileSync(join(dbDir, 'store.sqlite3'), 'ORIGINAL')
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [{ fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('WRITE NEW') } }],
      openDatabase: openFileBackedDatabase,
      readVersion: () => 2,
      now: () => 1700000000000,
    })
    expect(result.state).toBe('migrated')
    if (result.state === 'migrated') {
      expect(result.backupDir).toBe(join(canonical(root), 'backups', 'v1-1700000000000'))
      expect(readFileSync(join(result.backupDir, 'store.sqlite3'), 'utf8')).toBe('ORIGINAL')
    }
  })

  it('迁移成功时数据已变更，备份保留原值', () => {
    const root = freshRoot()
    const dbDir = join(root, 'data')
    mkdirSync(dbDir, { recursive: true })
    const dbPath = join(dbDir, 'store.sqlite3')
    writeFileSync(dbPath, 'ORIGINAL')
    const result = runAtomicMigration({
      sageRoot: root,
      databaseRelativePath: join('data', 'store.sqlite3'),
      currentVersion: 1,
      targetVersion: 2,
      steps: [{ fromVersion: 1, toVersion: 2, apply: ({ database }) => { database.exec('WRITE MIGRATED') } }],
      openDatabase: openFileBackedDatabase,
      readVersion: () => 2,
      now: () => 1700000000000,
    })
    expect(result.state).toBe('migrated')
    expect(readFileSync(dbPath, 'utf8')).toBe('MIGRATED')
  })
})
