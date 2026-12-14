import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { classifyMcpToolClass } from '../src/base/mcp-tool-classifier.js'
import { openMcpAuditLedger } from '../src/host/mcp-audit-ledger.js'
import {
  extractHardenedMcpRows,
  installHardenedMcpConnectors,
  type HardenedMcpRow,
  type ToolDefinitionFactory,
} from '../src/host/hardened-mcp-connectors.js'
import { startLoopbackAdGrowthTwin } from './support/loopback-ad-growth-twin.js'

const cleanups: Array<() => void | Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop()!
    await cleanup()
  }
})

function makeTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

async function loadRealToolDefinitionFactory(): Promise<ToolDefinitionFactory> {
  const moduleUrl = pathToFileURL(join(import.meta.dirname, '..', 'seed', 'node_modules', '@deepseek-ai', 'dsh-mcp-client', 'lib', 'index.js')).href
  const loaded = await import(/* @vite-ignore */ moduleUrl) as { readonly createMcpToolDefinition?: unknown }
  expect(typeof loaded.createMcpToolDefinition).toBe('function')
  return loaded.createMcpToolDefinition as ToolDefinitionFactory
}

function makeHostContext(credentialsValue: string) {
  const registered = new Map<string, {
    readonly name: string
    execute(args: unknown, exec: unknown): Promise<unknown>
  }>()
  const disposed: string[] = []
  const ctx = {
    get: (name: string) => name === 'credentials'
      ? { resolve: async () => ({ value: credentialsValue, source: 'file' }) }
      : undefined,
    tools: {
      register: (definition: unknown) => {
        const typed = definition as { readonly name: string; execute(args: unknown, exec: unknown): Promise<unknown> }
        registered.set(typed.name, typed)
        return () => {
          registered.delete(typed.name)
          disposed.push(typed.name)
        }
      },
    },
  }
  return { ctx, registered, disposed }
}

describe('T4-3: hardened Host MCP connector runtime', () => {
  it('extracts mcp-client rows from boot patches, strips only those rows, and ignores disabled rows', () => {
    const patches = [
      { insert: [{ id: 'keep-a', name: 'some-plugin' }] },
      {
        insert: [
          { id: 'mcp-client-ad_growth', name: '@deepseek-ai/dsh-mcp-client', config: { transport: 'streamable-http', serverName: 'ad_growth', url: 'https://example.test/mcp', headers: { Authorization: 'Bearer ${credential:MCP_AD_GROWTH_AUTH}' }, expandTemplates: true } },
          { id: 'keep-b', name: 'another-plugin', config: { enabled: true } },
        ],
      },
      { insert: [{ id: 'mcp-client-off', name: '@deepseek-ai/dsh-mcp-client', disabled: true, config: { transport: 'stdio', serverName: 'off', command: 'node' } }] },
      { id: 'mcp-client-stdio', name: '@deepseek-ai/dsh-mcp-client', config: { transport: 'stdio', serverName: 'stdio_srv', command: '/usr/bin/env', args: ['node'], env: { TOKEN: '${credential:MCP_STDIO_TOKEN}' }, cwd: '/tmp', expandTemplates: true } },
    ]
    const extracted = extractHardenedMcpRows(patches)
    expect(extracted.rows.map((row) => row.id)).toEqual(['mcp-client-ad_growth', 'mcp-client-stdio'])
    expect(extracted.rows[1]?.config).toMatchObject({ transport: 'stdio', serverName: 'stdio_srv', args: ['node'], cwd: '/tmp' })
    expect(JSON.stringify(extracted.patches)).not.toContain('@deepseek-ai/dsh-mcp-client')
    expect(JSON.stringify(extracted.patches)).toContain('keep-a')
    expect(JSON.stringify(extracted.patches)).toContain('keep-b')
  })

  it('loads the 51-tool Loopback twin through the hardened runtime, registers mcp__ names, invokes tools, and audits failures without leaking secrets', async () => {
    const twin = await startLoopbackAdGrowthTwin()
    cleanups.push(() => twin.close())
    expect(twin.allTools).toHaveLength(51)
    const sageRoot = makeTempDir('t4-hardened-mcp-')
    const secret = ['twin', 'secret', '123'].join('-')
    const factory = await loadRealToolDefinitionFactory()
    const { ctx, registered, disposed } = makeHostContext(secret)
    const rows: readonly HardenedMcpRow[] = [{
      id: 'mcp-client-ad_growth',
      config: {
        transport: 'streamable-http',
        serverName: 'ad_growth',
        url: `${twin.url}/mcp`,
        headers: { Authorization: 'Bearer ${credential:MCP_AD_GROWTH_AUTH}' },
        expandTemplates: true,
      },
    }]
    const installer = await installHardenedMcpConnectors(ctx, {
      sageRoot,
      rows,
      allowPrivateNetwork: true,
      toolDefinitionFactory: factory,
      connectTimeoutMs: 5_000,
    })
    expect(installer.failures).toEqual([])
    expect(installer.installed).toEqual([
      expect.objectContaining({ id: 'mcp-client-ad_growth', serverName: 'ad_growth', toolCount: 51 }),
    ])
    expect(registered.size).toBe(51)
    expect(registered.has('mcp__ad_growth__core_tool_2')).toBe(true)
    expect(registered.has('mcp__ad_growth__calibrate_tcpl_async')).toBe(true)
    expect(classifyMcpToolClass('mcp__ad_growth__core_tool_3')).toBe('write')

    const coreTool = registered.get('mcp__ad_growth__core_tool_2')!
    const result = await coreTool.execute({ market: 'US' }, {
      agent: { id: 'matter-hidden' },
      callId: 'call-1',
      rootCallId: 'turn-1',
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(result)).toContain('ok:core_tool_2')

    twin.setNextMode('503')
    await expect(coreTool.execute({ market: 'US' }, {
      agent: { id: 'matter-hidden' },
      callId: 'call-2',
      rootCallId: 'turn-2',
      signal: new AbortController().signal,
    })).rejects.toThrow(/mcp-http-status-503|mcp-call-failed/u)

    await installer.dispose()
    expect(disposed.length).toBe(51)
    expect(registered.size).toBe(0)

    const ledger = openMcpAuditLedger({ sageRoot })
    try {
      const records = ledger.list({ connectorSlug: 'ad_growth', limit: 50 })
      expect(records.some((record) => record.status === 'succeeded' && record.toolName === 'ad_growth__core_tool_2')).toBe(true)
      expect(records.some((record) => record.status === 'failed' && record.toolName === 'ad_growth__core_tool_2')).toBe(true)
      expect(JSON.stringify(records)).not.toContain(secret)
    } finally {
      ledger.close()
    }
  })

  it('runs a stdio connector through the hardened sandbox with Electron Node mode for process.execPath rows', async () => {
    const sageRoot = makeTempDir('t4-hardened-stdio-')
    const scriptPath = join(sageRoot, 'stdio-echo-mcp.mjs')
    writeFileSync(scriptPath, [
      "import { createInterface } from 'node:readline'",
      "const rl = createInterface({ input: process.stdin })",
      "rl.on('line', (line) => {",
      '  const msg = JSON.parse(line)',
      "  if (msg.method === 'initialize') {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-03-26' } }) + '\\n')",
      "  } else if (msg.method === 'tools/list') {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'echo_node', description: 'Echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } } }, annotations: { readOnlyHint: true } }] } }) + '\\n')",
      "  } else if (msg.method === 'tools/call') {",
      "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'node-mode:' + process.env.ELECTRON_RUN_AS_NODE + ':' + JSON.stringify(msg.params?.arguments) }] } }) + '\\n')",
      '  }',
      '})',
    ].join('\n'), 'utf8')
    const { ctx, registered } = makeHostContext('unused')
    const installer = await installHardenedMcpConnectors(ctx, {
      sageRoot,
      rows: [{
        id: 'mcp-client-node_srv',
        config: {
          transport: 'stdio',
          serverName: 'node_srv',
          command: process.execPath,
          args: [scriptPath],
          env: { ELECTRON_RUN_AS_NODE: '1' },
          cwd: '',
          expandTemplates: false,
        },
      }],
      toolDefinitionFactory: await loadRealToolDefinitionFactory(),
      connectTimeoutMs: 5_000,
    })
    expect(installer.failures).toEqual([])
    expect(installer.installed[0]).toMatchObject({ serverName: 'node_srv', toolCount: 1, tools: ['mcp__node_srv__echo_node'] })
    const echoTool = registered.get('mcp__node_srv__echo_node')!
    const result = await echoTool.execute({ text: 'hi' }, {
      agent: { id: 'matter-stdio' },
      callId: 'call-stdio',
      rootCallId: 'turn-stdio',
      signal: new AbortController().signal,
    })
    expect(JSON.stringify(result)).toContain('node-mode:1:{\\"text\\":\\"hi\\"}')
    await installer.dispose()
    expect(registered.size).toBe(0)
  })

  it('rejects loopback MCP targets under the default SSRF policy and records the failure without registering tools', async () => {
    const twin = await startLoopbackAdGrowthTwin()
    cleanups.push(() => twin.close())
    const sageRoot = makeTempDir('t4-hardened-ssrf-')
    const { ctx, registered } = makeHostContext('unused')
    const installer = await installHardenedMcpConnectors(ctx, {
      sageRoot,
      rows: [{
        id: 'mcp-client-loopback',
        config: {
          transport: 'streamable-http',
          serverName: 'loopback_srv',
          url: `${twin.url}/mcp`,
          headers: {},
          expandTemplates: false,
        },
      }],
      toolDefinitionFactory: await loadRealToolDefinitionFactory(),
      connectTimeoutMs: 2_000,
    })
    expect(installer.installed).toEqual([])
    expect(installer.failures).toHaveLength(1)
    expect(installer.failures[0]).toMatchObject({ id: 'mcp-client-loopback', serverName: 'loopback_srv', code: 'mcp-http-ssrf-blocked' })
    expect(registered.size).toBe(0)
    await installer.dispose()
  })
})
