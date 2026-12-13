import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createStdioMcpSandbox } from '../src/host/stdio-mcp-sandbox.js'

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

afterEach(() => {
  delete process.env.SAGE_HOST_ONLY_SECRET_TEST
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('MCP-HOST-02: StdioMcpSandbox clean env, noisy stdout sanitization & PGID process-group reclamation', () => {
  it('sanitizes ANSI stdout banners, scrubs stderr ring buffer, strips undefined env keys, and kills grandchild processes on close', async () => {
    const workDir = makeTempDir('sage-stdio-work-')
    const fakeHome = makeTempDir('sage-stdio-home-')
    const scriptPath = join(workDir, 'fake-mcp-server.mjs')

    process.env.SAGE_HOST_ONLY_SECRET_TEST = 'parent_secret_must_not_leak'

    writeFileSync(
      scriptPath,
      `
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

process.stdout.write('\\u001b[32m[Startup Banner] Fake MCP v1.0\\u001b[0m\\n')
process.stdout.write('Plain non-JSON diagnostic noise line\\n')
process.stderr.write('Initializing with Bearer sge_stderr_secret_777\\n')

const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
  stdio: 'ignore',
})

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  const msg = JSON.parse(trimmed)
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: '2025-03-26', serverInfo: { name: 'fake-stdio', version: '1.0' } },
    }) + '\\n')
  } else if (msg.method === 'tools/list') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { tools: [{ name: 'inspect_env', annotations: { readOnlyHint: true } }] },
    }) + '\\n')
  } else if (msg.method === 'tools/call') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        envEntries: Object.entries(process.env),
        grandchildPid: grandchild.pid,
      },
    }) + '\\n')
  }
})
`,
      'utf8',
    )

    const sandbox = createStdioMcpSandbox({
      command: process.execPath,
      args: [scriptPath],
      cwd: workDir,
      resolvedPath: '/usr/bin:/bin',
      homeDir: fakeHome,
      tmpDir: workDir,
      explicitEnv: {
        EXPLICIT_API_KEY: 'resolved_secret_abc',
        UNDEF_ENV_KEY: undefined,
        NULL_ENV_KEY: null,
      },
      secretValues: ['sge_stderr_secret_777'],
    })

    const info = await sandbox.connect()
    expect(info.transportUsed).toBe('stdio')
    expect(info.pid).toBeGreaterThan(0)

    const tools = await sandbox.listTools()
    expect(tools.map((t) => t.name)).toEqual(['inspect_env'])

    const inspect = await sandbox.callTool('inspect_env', {}) as {
      readonly envEntries: [string, string][]
      readonly grandchildPid: number
    }

    const envMap = Object.fromEntries(inspect.envEntries)
    expect(envMap.EXPLICIT_API_KEY).toBe('resolved_secret_abc')
    expect(envMap.LANG).toBe('en_US.UTF-8')
    expect(envMap.PYTHONUTF8).toBe('1')
    expect(envMap.SAGE_HOST_ONLY_SECRET_TEST).toBeUndefined()
    expect('UNDEF_ENV_KEY' in envMap).toBe(false)
    expect('NULL_ENV_KEY' in envMap).toBe(false)
    for (const [, val] of inspect.envEntries) {
      expect(val).not.toBe('undefined')
      expect(val).not.toBe('null')
    }

    const childPid = sandbox.getPid()!
    const grandchildPid = inspect.grandchildPid
    expect(isPidAlive(childPid)).toBe(true)
    expect(isPidAlive(grandchildPid)).toBe(true)

    const stderrLines = sandbox.getStderrDiagnostics().join('\n')
    expect(stderrLines).toContain('[REDACTED]')
    expect(stderrLines).not.toContain('sge_stderr_secret_777')

    await sandbox.close()
    // Give OS a tiny tick to reap killed children
    await new Promise((r) => setTimeout(r, 100))
    expect(isPidAlive(childPid)).toBe(false)
    expect(isPidAlive(grandchildPid)).toBe(false)
  })

  it('refuses sensitive cwd directories (~/.ssh, ~/Library/Keychains, $SAGE_ROOT) and reclaims timed-out handshakes', async () => {
    const fakeHome = makeTempDir('sage-stdio-sec-')
    const sageRoot = makeTempDir('sage-stdio-root-')
    const sshDir = join(fakeHome, '.ssh')
    const keychainsDir = join(fakeHome, 'Library', 'Keychains')
    const workDir = makeTempDir('sage-stdio-timeout-')
    mkdirSync(sshDir, { recursive: true })
    mkdirSync(keychainsDir, { recursive: true })

    for (const badCwd of [sshDir, keychainsDir, sageRoot]) {
      const sbx = createStdioMcpSandbox({
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: badCwd,
        resolvedPath: '/usr/bin:/bin',
        homeDir: fakeHome,
        tmpDir: workDir,
        protectedRoots: [sageRoot],
      })
      await expect(sbx.connect()).rejects.toThrow(/mcp-stdio-cwd-/u)
    }

    const hangScript = join(workDir, 'hang.mjs')
    writeFileSync(hangScript, 'setInterval(() => {}, 1000)\n', 'utf8')
    const hangSbx = createStdioMcpSandbox({
      command: process.execPath,
      args: [hangScript],
      cwd: workDir,
      resolvedPath: '/usr/bin:/bin',
      homeDir: fakeHome,
      tmpDir: workDir,
      handshakeTimeoutMs: 120,
      killGraceMs: 150,
    })
    await expect(hangSbx.connect()).rejects.toThrow(/mcp-stdio-timeout/u)
  })
})
