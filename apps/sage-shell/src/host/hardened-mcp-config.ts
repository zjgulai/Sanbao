/**
 * Hardened Host MCP configuration extraction & template resolution (`SAGE-W1-03`, `ADR-0666`).
 *
 * Reads the existing `@deepseek-ai/dsh-mcp-client` rows (kept in `cordis.local.patch.yml`) and
 * resolves `${credential:REF}` templates at runtime without persisting secret values.
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { isRecord } from '../base/record.js'
import { sha256Hex } from '../profile/digest.js'

export const MCP_CLIENT_PLUGIN = '@deepseek-ai/dsh-mcp-client'
const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u
const TEMPLATE_TOKEN_RE = /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/gu
const TEMPLATE_EXACT_RE = /^\$\{credential:[A-Za-z_][A-Za-z0-9_]*\}$/u
const ANY_TEMPLATE_RE = /\$\{[^}]*\}/gu
const MAX_PUBLIC_NAME_LENGTH = 64
const INVALID_NAME_CHARS = /[^A-Za-z0-9_-]/gu
const HASH_LENGTH = 12

export interface HardenedMcpConfig {
  readonly transport: 'stdio' | 'streamable-http'
  readonly serverName: string
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly command?: string
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly cwd?: string
  readonly expandTemplates: boolean
}

export interface HardenedMcpRow {
  readonly id: string
  readonly config: HardenedMcpConfig
}

export interface CredentialProviderLike {
  readonly resolve?: (ref: unknown) => Promise<{ readonly value?: unknown } | undefined>
}

export interface ResolvedHardenedTransport {
  readonly transport: 'stdio' | 'streamable-http'
  readonly serverName: string
  readonly url?: string
  readonly headers: Readonly<Record<string, string>>
  readonly command?: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly cwd: string
  readonly electronRunAsNode: boolean
}

function parseStringMap(value: unknown): Record<string, string> | undefined {
  if (value === undefined) return {}
  if (!isRecord(value)) return undefined
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string' || item.length > 8192) return undefined
    out[key] = item
  }
  return out
}

function parseStringArray(value: unknown): readonly string[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 72) return undefined
  return value.every((item) => typeof item === 'string' && item.length <= 8192) ? value as string[] : undefined
}

function parseMcpClientConfig(raw: unknown): HardenedMcpConfig | undefined {
  if (!isRecord(raw)) return undefined
  const serverName = typeof raw.serverName === 'string' && SERVER_NAME_RE.test(raw.serverName) ? raw.serverName : undefined
  if (serverName === undefined) return undefined
  if (raw.expandTemplates !== undefined && typeof raw.expandTemplates !== 'boolean') return undefined
  const expandTemplates = raw.expandTemplates === true
  if (raw.transport === 'stdio') {
    if (typeof raw.command !== 'string' || raw.command.trim() === '' || raw.command.length > 1024 || raw.command.includes('\u0000')) return undefined
    const args = parseStringArray(raw.args)
    const env = parseStringMap(raw.env)
    const cwd = raw.cwd === undefined ? '' : raw.cwd
    if (args === undefined || env === undefined || typeof cwd !== 'string' || cwd.length > 1024 || cwd.includes('\u0000')) return undefined
    return { transport: 'stdio', serverName, command: raw.command, args, env, cwd, expandTemplates }
  }
  if (raw.transport === 'streamable-http') {
    if (typeof raw.url !== 'string' || raw.url.trim() === '' || raw.url.length > 2048 || raw.url.includes('\u0000')) return undefined
    const headers = parseStringMap(raw.headers)
    if (headers === undefined) return undefined
    return { transport: 'streamable-http', serverName, url: raw.url, headers, expandTemplates }
  }
  return undefined
}

/** Remove every upstream mcp-client row from boot patches and return them for hardened loading. */
export function extractHardenedMcpRows(patches: readonly unknown[]): {
  readonly patches: readonly unknown[]
  readonly rows: readonly HardenedMcpRow[]
} {
  const rows: HardenedMcpRow[] = []
  const filtered: unknown[] = []
  const collectEntry = (entry: unknown): boolean => {
    if (!isRecord(entry)) return false
    const isMcp = entry.name === MCP_CLIENT_PLUGIN
      || (typeof entry.id === 'string' && entry.id.startsWith('mcp-client-') && entry.name === MCP_CLIENT_PLUGIN)
    if (!isMcp) return false
    if (entry.disabled !== true && typeof entry.id === 'string') {
      const config = parseMcpClientConfig(entry.config)
      if (config !== undefined) rows.push({ id: entry.id, config })
    }
    return true
  }
  for (const patch of patches) {
    if (!isRecord(patch)) {
      filtered.push(patch)
      continue
    }
    if (Array.isArray(patch.insert)) {
      const kept: unknown[] = []
      for (const entry of patch.insert) {
        if (!collectEntry(entry)) kept.push(entry)
      }
      if (kept.length === patch.insert.length) filtered.push(patch)
      else if (kept.length > 0) filtered.push({ ...patch, insert: kept })
      continue
    }
    if (!collectEntry(patch)) filtered.push(patch)
  }
  return { patches: filtered, rows }
}

/** Upstream-compatible model-facing tool name (`mcp__<serverName>__<rawName>`). */
export function publicToolName(serverName: string, rawName: string): string {
  const joined = `mcp__${serverName}__${rawName}`
  const normalized = joined.replace(INVALID_NAME_CHARS, '_')
  if (normalized === joined && normalized.length <= MAX_PUBLIC_NAME_LENGTH) return normalized
  const hash = sha256Hex(`${serverName}\u0000${rawName}`).slice(0, HASH_LENGTH)
  return `${normalized.slice(0, MAX_PUBLIC_NAME_LENGTH - HASH_LENGTH - 1)}_${hash}`
}

function assertTemplateSyntax(value: string): void {
  for (const match of value.matchAll(ANY_TEMPLATE_RE)) {
    if (!TEMPLATE_EXACT_RE.test(match[0])) throw new Error(`mcp-template-syntax-invalid: ${match[0].slice(0, 64)}`)
  }
}

async function resolveTemplateValue(
  value: string,
  credentials: CredentialProviderLike | undefined,
  knownSecrets: Set<string>,
): Promise<string> {
  assertTemplateSyntax(value)
  let out = ''
  let cursor = 0
  for (const token of value.matchAll(TEMPLATE_TOKEN_RE)) {
    const name = token[1]!
    if (typeof credentials?.resolve !== 'function') throw new Error('mcp-credentials-provider-unavailable')
    const resolved = await credentials.resolve(credentialRef(name))
    const secret = typeof resolved?.value === 'string' ? resolved.value : ''
    if (secret === '') throw new Error(`mcp-credential-missing:${name}`)
    knownSecrets.add(secret)
    out += value.slice(cursor, token.index) + secret
    cursor = token.index + token[0].length
  }
  return out + value.slice(cursor)
}

async function resolveStringMap(
  map: Readonly<Record<string, string>> | undefined,
  expand: boolean,
  credentials: CredentialProviderLike | undefined,
  knownSecrets: Set<string>,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(map ?? {})) {
    out[key] = expand ? await resolveTemplateValue(value, credentials, knownSecrets) : value
  }
  return out
}

export async function resolveHardenedTransport(
  config: HardenedMcpConfig,
  credentials: CredentialProviderLike | undefined,
  knownSecrets: Set<string>,
): Promise<ResolvedHardenedTransport> {
  const expand = config.expandTemplates
  if (config.transport === 'streamable-http') {
    const url = expand && config.url !== undefined
      ? await resolveTemplateValue(config.url, credentials, knownSecrets)
      : (config.url ?? '')
    const headers = await resolveStringMap(config.headers, expand, credentials, knownSecrets)
    return { transport: 'streamable-http', serverName: config.serverName, url, headers, args: [], env: {}, cwd: '', electronRunAsNode: false }
  }
  const command = expand && config.command !== undefined
    ? await resolveTemplateValue(config.command, credentials, knownSecrets)
    : (config.command ?? '')
  const args: string[] = []
  for (const arg of config.args ?? []) args.push(expand ? await resolveTemplateValue(arg, credentials, knownSecrets) : arg)
  const env = await resolveStringMap(config.env, expand, credentials, knownSecrets)
  const cwd = expand && typeof config.cwd === 'string' && config.cwd !== ''
    ? await resolveTemplateValue(config.cwd, credentials, knownSecrets)
    : (config.cwd ?? '')
  const electronRunAsNode = command === process.execPath && env.ELECTRON_RUN_AS_NODE === '1'
  if (electronRunAsNode) delete env.ELECTRON_RUN_AS_NODE
  return { transport: 'stdio', serverName: config.serverName, command, args, env, cwd, headers: {}, electronRunAsNode }
}
