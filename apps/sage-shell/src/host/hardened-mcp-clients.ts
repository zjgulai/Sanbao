/**
 * Hardened MCP client connections for Host connector rows (`SAGE-W1-03`, `ADR-0666`).
 *
 * HTTP rows use `universal-http-mcp-client` (SSRF/redirect guard, circuit breaker, async
 * handoff, OAuth challenge); stdio rows use `stdio-mcp-sandbox` (clean env, PGID kill,
 * idle reaper, UTF-8 split). Both expose the `McpClientPort` consumed by the governance bridge.
 */
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { isRecord } from '../base/record.js'
import { normalizeProductSlug } from '../base/mcp-universal-contract.js'
import type { ResolvedHardenedTransport } from './hardened-mcp-config.js'
import type { McpClientPort } from './mcp-governance-bridge.js'
import { createUniversalHttpMcpClient } from './universal-http-mcp-client.js'
import { createStdioMcpSandbox } from './stdio-mcp-sandbox.js'

const DEFAULT_RESOLVED_PATH = '/usr/bin:/bin:/usr/sbin:/sbin'

export type ToolDefinitionFactory = (
  ctx: unknown,
  options: {
    readonly name: string
    readonly rawName: string
    readonly description: string
    readonly inputSchema: unknown
    readonly outputSchema?: unknown
    readonly taskRequired?: boolean
    readonly call: (args: Record<string, unknown>, execution: unknown) => Promise<unknown>
  },
) => unknown

export interface ConnectedMcp {
  readonly port: McpClientPort
  close(): Promise<void>
}

export interface ConnectMcpOptions {
  readonly sageRoot: string
  readonly allowPrivateNetwork?: boolean
  readonly resolvedPath?: string
  readonly homeDir?: string
  readonly tmpDir?: string
  readonly signal: AbortSignal
  readonly knownSecrets: ReadonlySet<string>
}

export async function connectHardenedMcp(
  resolved: ResolvedHardenedTransport,
  options: ConnectMcpOptions,
): Promise<ConnectedMcp> {
  if (resolved.transport === 'streamable-http') {
    const client = createUniversalHttpMcpClient({
      url: resolved.url ?? '',
      transport: 'streamable-http',
      tier: 'L0-UNIVERSAL',
      productSlug: normalizeProductSlug(resolved.serverName),
      headers: { ...resolved.headers },
      ...(options.allowPrivateNetwork === true ? { allowPrivateNetwork: true } : {}),
    })
    try {
      await client.connect(options.signal)
    } catch (error) {
      await client.close().catch(() => undefined)
      throw error
    }
    return {
      port: {
        listTools: (callSignal) => client.listTools(callSignal),
        listResources: (callSignal) => client.listResources(callSignal),
        callTool: (name, args, callOptions) => client.callTool(name, args, callOptions),
      },
      close: () => client.close(),
    }
  }
  const sandbox = createStdioMcpSandbox({
    command: resolved.command ?? '',
    args: [...resolved.args],
    ...(resolved.cwd === '' ? {} : { cwd: resolved.cwd }),
    resolvedPath: options.resolvedPath ?? DEFAULT_RESOLVED_PATH,
    homeDir: options.homeDir ?? homedir(),
    tmpDir: options.tmpDir ?? tmpdir(),
    explicitEnv: { ...resolved.env },
    ...(resolved.electronRunAsNode ? { electronRunAsNode: true } : {}),
    protectedRoots: [options.sageRoot],
    secretValues: [...options.knownSecrets],
  })
  try {
    await sandbox.connect(options.signal)
  } catch (error) {
    await sandbox.close().catch(() => undefined)
    throw error
  }
  return {
    port: {
      listTools: (callSignal) => sandbox.listTools(callSignal),
      listResources: (callSignal) => sandbox.listResources(callSignal),
      callTool: (name, args, callOptions) => sandbox.callTool(name, args, callOptions?.signal),
    },
    close: () => sandbox.close(),
  }
}

export function createFallbackToolDefinition(
  _ctx: unknown,
  options: Parameters<ToolDefinitionFactory>[1],
): {
  readonly name: string
  readonly description: string
  readonly parameters: unknown
  readonly output: unknown
  execute(args: unknown, exec: unknown): Promise<unknown>
} {
  return {
    name: options.name,
    description: options.description,
    parameters: options.inputSchema,
    output: {
      schema: {
        type: 'object',
        properties: { content: { type: 'array', items: {} }, structuredContent: {} },
        required: ['content'],
        additionalProperties: false,
      },
      render: (_args: unknown, value: unknown) => isRecord(value) && Array.isArray(value.content)
        ? value.content
        : [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }],
    },
    async execute(args: unknown, exec: unknown) {
      const result = await options.call(isRecord(args) ? args : {}, exec)
      if (isRecord(result) && result.isError === true) {
        const content = Array.isArray(result.content) ? result.content : []
        const first = content.find((part) => isRecord(part) && typeof part.text === 'string')
        throw new Error(isRecord(first) && typeof first.text === 'string' ? first.text : 'mcp-tool-error')
      }
      return result
    },
  }
}

export async function loadToolDefinitionFactory(profileDir: string | undefined): Promise<ToolDefinitionFactory> {
  const specifiers: string[] = []
  if (profileDir !== undefined) {
    specifiers.push(pathToFileURL(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-mcp-client', 'lib', 'index.js')).href)
  }
  const bare = '@deepseek-ai/dsh-mcp-client'
  specifiers.push(bare)
  for (const specifier of specifiers) {
    try {
      const loaded = await import(/* @vite-ignore */ specifier) as { readonly createMcpToolDefinition?: unknown }
      if (typeof loaded.createMcpToolDefinition === 'function') {
        return loaded.createMcpToolDefinition as ToolDefinitionFactory
      }
    } catch {
      // fall through to the fallback definition builder
    }
  }
  return createFallbackToolDefinition
}
