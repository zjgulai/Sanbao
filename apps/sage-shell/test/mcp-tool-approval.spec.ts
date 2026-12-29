import { describe, expect, it } from 'vitest'

import { installMcpToolApproval, type McpToolApprovalHostContext } from '../src/host/mcp-tool-approval.js'

type Decision = { readonly kind: string }
type Exec = { readonly name?: unknown, readonly arguments?: unknown }
type Listener = (exec: Exec, next: () => Promise<Decision>) => Promise<Decision>

function install(options?: { readonly readSandboxMode?: () => 'workspace-write' | 'read-only' }): { readonly listener: Listener, readonly prepended: boolean } {
  let listener: Listener | undefined
  let prepended = false
  const ctx: McpToolApprovalHostContext = {
    on(_name, fn, opts) {
      listener = fn
      prepended = opts?.prepend === true
      return undefined
    },
  }
  installMcpToolApproval(ctx, options)
  if (listener === undefined) throw new Error('listener not installed')
  return { listener, prepended }
}

const run = async (
  name: string,
  downstream: Decision,
  options?: { readonly readSandboxMode?: () => 'workspace-write' | 'read-only' },
  args?: unknown,
): Promise<{ decision: Decision, prepended: boolean }> => {
  const { listener, prepended } = install(options)
  const decision = await listener({ name, ...(args === undefined ? {} : { arguments: args }) }, async () => downstream)
  return { decision, prepended }
}

describe('DEF-MCP-01 host asker', () => {
  it('asks before MCP write tools and names the connector tool in the reason', async () => {
    const { decision, prepended } = await run('mcp__kb__kb_ingest_propose', { kind: 'allow' })
    expect(prepended).toBe(true)
    expect(decision.kind).toBe('ask')
    expect((decision as { reason?: string }).reason).toContain('mcp__kb__kb_ingest_propose')
  })

  it('leaves MCP read and feedback tools on the downstream allow', async () => {
    expect((await run('mcp__kb__kb_search', { kind: 'allow' })).decision).toEqual({ kind: 'allow' })
    expect((await run('mcp__kb__kb_feedback', { kind: 'allow' })).decision).toEqual({ kind: 'allow' })
  })

  it('treats an unrecognized MCP tool as write (fail closed)', async () => {
    expect((await run('mcp__vendor__unknown_action', { kind: 'allow' })).decision.kind).toBe('ask')
    expect((await run('mcp__vendor__', { kind: 'allow' })).decision.kind).toBe('ask')
  })

  it('does not touch non-MCP tools', async () => {
    expect((await run('bash', { kind: 'allow' })).decision).toEqual({ kind: 'allow' })
    expect((await run('read_file', { kind: 'allow' })).decision).toEqual({ kind: 'allow' })
  })

  it('never overrides a downstream deny, ask, or cancel', async () => {
    const deny = { kind: 'deny' }
    const ask = { kind: 'ask' }
    const cancel = { kind: 'cancel' }
    expect((await run('mcp__kb__kb_ingest_propose', deny)).decision).toEqual(deny)
    expect((await run('mcp__kb__kb_ingest_propose', ask)).decision).toEqual(ask)
    expect((await run('mcp__kb__kb_ingest_propose', cancel)).decision).toEqual(cancel)
  })
})

describe('P1-5a workspace-write approval dock', () => {
  const wsWrite = { readSandboxMode: () => 'workspace-write' as const }
  const readOnly = { readSandboxMode: () => 'read-only' as const }

  it('asks before workspace-mutating file tools in workspace-write mode', async () => {
    for (const tool of ['write_file', 'edit_file', 'multi_edit', 'apply_patch', 'create_file', 'delete_file', 'notebook_edit', 'replace_file_content']) {
      expect((await run(tool, { kind: 'allow' }, wsWrite)).decision.kind, tool).toBe('ask')
    }
    expect((await run('read_file', { kind: 'allow' }, wsWrite)).decision).toEqual({ kind: 'allow' })
    expect((await run('grep_search', { kind: 'allow' }, wsWrite)).decision).toEqual({ kind: 'allow' })
  })

  it('asks for mutating shell commands and keeps pure read-only shell commands allowed', async () => {
    for (const cmd of [
      'python3 calc.py',
      '/usr/bin/python3 script.py',
      '/bin/rm foo',
      '/bin/mv a b',
      '/bin/cp a b',
      'python -c "import openpyxl; wb.save(\'out.xlsx\')"',
      'node -e "require(\'fs\').writeFileSync(\'a\',\'b\')"',
      'perl -pi -e "s/a/b/" f.txt',
      'ruby -e "puts 1"',
      'rm -f temp.xlsx',
      'mv a.xlsx b.xlsx',
      'cp a.xlsx b.xlsx',
      'sed -i "" "s/a/b/" f.txt',
      'echo hi | tee out.txt',
      'echo hi > out.txt',
      'echo hi >> out.txt',
      'truncate -s 0 log.txt',
      'chmod 600 secret',
      'chown user file',
      'git reset --hard HEAD',
      'git checkout -- file.ts',
    ]) {
      expect((await run('bash', { kind: 'allow' }, wsWrite, { command: cmd })).decision.kind, cmd).toBe('ask')
    }
    expect((await run('run_command', { kind: 'allow' }, wsWrite, { cmd: 'python3 x.py' })).decision.kind).toBe('ask')
    expect((await run('exec_command', { kind: 'allow' }, wsWrite, { script: 'pandas read write_csv' })).decision.kind).toBe('ask')

    for (const cmd of [
      'ls -la',
      'pwd',
      'cat report.md',
      'head -n 20 report.md',
      'tail -n 20 report.md',
      'rg "margin" src/',
      'grep -n "roas" report.md',
      'find . -name "*.xlsx"',
      'wc -l report.md',
      'shasum -a 256 report.xlsx',
      'stat report.xlsx',
      'git status',
      'git diff --stat',
      'git log -n 5',
    ]) {
      expect((await run('bash', { kind: 'allow' }, wsWrite, { command: cmd })).decision, cmd).toEqual({ kind: 'allow' })
    }
  })

  it('does not upgrade non-MCP tools when sandboxMode is read-only or downstream denied', async () => {
    expect((await run('write_file', { kind: 'allow' }, readOnly)).decision).toEqual({ kind: 'allow' })
    expect((await run('bash', { kind: 'allow' }, readOnly, { command: 'rm -rf x' })).decision).toEqual({ kind: 'allow' })
    expect((await run('write_file', { kind: 'deny' }, wsWrite)).decision).toEqual({ kind: 'deny' })
  })
})
