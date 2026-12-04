/** T09 + MKB-06: the knowledge readout parsers (local + external MCP bases, expert bindings),
 *  split out of client-readout-parsers.ts for the 800-line contract. */
import type {
  KnowledgeBaseKind,
  McpKnowledgeBinding,
  RepoWikiCardView,
  RepoWikiGenerateOutcome,
  RepoWikiPageView,
  ResolvedExpertKnowledgeBinding,
} from '../../../../appservice/contracts.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** T09: the knowledge readout as the desktop renders it. `read` carries the local bases and the
 *  Repo Wiki project rows; `unavailable` keeps the named reason. An absent/empty index is a
 *  real empty list, never a not-wired note. */
export interface DesktopKnowledgeBase {
  readonly baseId: string
  readonly name: string
  readonly kind?: KnowledgeBaseKind
  readonly scope: 'user' | 'workspace'
  readonly workspaceRefs: readonly string[]
  readonly documentCount: number
  readonly updatedAt: string
  readonly path: string
  readonly citationEnabled?: boolean
  readonly mcpBinding?: McpKnowledgeBinding
}

export interface DesktopRepoWikiProject {
  readonly workspaceId: string
  readonly title: string
  readonly status: 'ungenerated' | 'generated' | 'failed'
  readonly failureCode?: string
  readonly pageCount: number
  readonly cardCount: number
  readonly scannedFiles?: number
  readonly skippedSymlinks?: number
  readonly truncated?: boolean
  readonly updatedAt?: string
  readonly pages?: readonly RepoWikiPageView[]
  readonly cards?: readonly RepoWikiCardView[]
}

export type DesktopReadoutKnowledge =
  | {
    readonly state: 'read'
    readonly bases: readonly DesktopKnowledgeBase[]
    readonly repoWiki: { readonly projects: readonly DesktopRepoWikiProject[] }
    readonly expertKnowledgeBindings?: readonly ResolvedExpertKnowledgeBinding[]
  }
  | { readonly state: 'unavailable'; readonly reason: string }

const parseMcpKnowledgeBinding = (input: unknown): McpKnowledgeBinding | null => {
  if (!isRecord(input)) return null
  const { mcpServerName, usageProtocol, unavailableFallbackText, recommendedPresetRef, connectorRemoved } = input
  if (typeof mcpServerName !== 'string' || mcpServerName === '') return null
  if (typeof usageProtocol !== 'string' || typeof unavailableFallbackText !== 'string') return null
  if (recommendedPresetRef !== undefined && typeof recommendedPresetRef !== 'string') return null
  if (connectorRemoved !== undefined && typeof connectorRemoved !== 'boolean') return null
  return {
    mcpServerName,
    usageProtocol,
    unavailableFallbackText,
    ...(recommendedPresetRef === undefined ? {} : { recommendedPresetRef }),
    ...(connectorRemoved === undefined ? {} : { connectorRemoved }),
  }
}

const parseResolvedExpertBinding = (input: unknown): ResolvedExpertKnowledgeBinding | null => {
  if (!isRecord(input)) return null
  const { expertId, baseId, serverName, displayName, role, enabled, origin, configured, rationale } = input
  if (typeof expertId !== 'string' || expertId === '') return null
  if (baseId !== null && typeof baseId !== 'string') return null
  if (serverName !== null && typeof serverName !== 'string') return null
  if (typeof displayName !== 'string') return null
  if (role !== 'primary' && role !== 'secondary') return null
  if (typeof enabled !== 'boolean' || typeof configured !== 'boolean') return null
  if (origin !== 'recommended' && origin !== 'user') return null
  if (rationale !== undefined && typeof rationale !== 'string') return null
  return {
    expertId,
    baseId,
    serverName,
    displayName,
    role,
    enabled,
    origin,
    configured,
    ...(rationale === undefined ? {} : { rationale }),
  }
}

export const parseKnowledgeBase = (input: unknown): DesktopKnowledgeBase | null => {
  if (!isRecord(input)) return null
  const { baseId, name, scope, workspaceRefs, documentCount, updatedAt, path } = input
  if (typeof baseId !== 'string' || baseId === '') return null
  if (typeof name !== 'string' || name === '') return null
  if (scope !== 'user' && scope !== 'workspace') return null
  if (!Array.isArray(workspaceRefs) || workspaceRefs.some((ref) => typeof ref !== 'string')) return null
  if (typeof documentCount !== 'number' || !Number.isSafeInteger(documentCount) || documentCount < 0) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  if (typeof path !== 'string' || path === '') return null
  if (input.citationEnabled !== undefined && typeof input.citationEnabled !== 'boolean') return null
  if (input.kind !== undefined && input.kind !== 'local' && input.kind !== 'mcp') return null
  let mcpBinding: McpKnowledgeBinding | undefined
  if (input.mcpBinding !== undefined) {
    const parsed = parseMcpKnowledgeBinding(input.mcpBinding)
    if (parsed === null) return null
    mcpBinding = parsed
  }
  return {
    baseId,
    name,
    ...(input.kind === undefined ? {} : { kind: input.kind }),
    scope,
    workspaceRefs: workspaceRefs as string[],
    documentCount,
    updatedAt,
    path,
    ...(typeof input.citationEnabled === 'boolean' ? { citationEnabled: input.citationEnabled } : {}),
    ...(mcpBinding === undefined ? {} : { mcpBinding }),
  }
}

function parseWikiPages(value: unknown): readonly RepoWikiPageView[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: RepoWikiPageView[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') return undefined
    if (item.kind !== 'overview' && item.kind !== 'module-tree' && item.kind !== 'key-entries' && item.kind !== 'tech-stack') return undefined
    if (typeof item.summary !== 'string' || typeof item.body !== 'string') return undefined
    out.push({ id: item.kind, kind: item.kind, title: item.title, summary: item.summary, body: item.body })
  }
  return out
}

function parseWikiCards(value: unknown): readonly RepoWikiCardView[] | undefined {
  if (!Array.isArray(value)) return undefined
  const out: RepoWikiCardView[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.modulePath !== 'string' || typeof item.summary !== 'string') return undefined
    if (typeof item.fileCount !== 'number' || !Number.isSafeInteger(item.fileCount) || item.fileCount < 0) return undefined
    if (!Array.isArray(item.sampleFiles) || item.sampleFiles.some((f) => typeof f !== 'string')) return undefined
    out.push({ modulePath: item.modulePath, fileCount: item.fileCount, sampleFiles: item.sampleFiles as string[], summary: item.summary })
  }
  return out
}

const parseRepoWikiProject = (input: unknown): DesktopRepoWikiProject | null => {
  if (!isRecord(input)) return null
  const { workspaceId, title, status, pageCount, cardCount } = input
  if (typeof workspaceId !== 'string' || workspaceId === '') return null
  if (typeof title !== 'string') return null
  if (status !== 'ungenerated' && status !== 'generated' && status !== 'failed') return null
  if (typeof pageCount !== 'number' || !Number.isSafeInteger(pageCount) || pageCount < 0) return null
  if (typeof cardCount !== 'number' || !Number.isSafeInteger(cardCount) || cardCount < 0) return null
  const pages = input.pages === undefined ? undefined : parseWikiPages(input.pages)
  const cards = input.cards === undefined ? undefined : parseWikiCards(input.cards)
  return {
    workspaceId,
    title,
    status,
    ...(typeof input.failureCode === 'string' ? { failureCode: input.failureCode } : {}),
    pageCount,
    cardCount,
    ...(typeof input.scannedFiles === 'number' && Number.isSafeInteger(input.scannedFiles) ? { scannedFiles: input.scannedFiles } : {}),
    ...(typeof input.skippedSymlinks === 'number' && Number.isSafeInteger(input.skippedSymlinks) ? { skippedSymlinks: input.skippedSymlinks } : {}),
    ...(typeof input.truncated === 'boolean' ? { truncated: input.truncated } : {}),
    ...(typeof input.updatedAt === 'string' ? { updatedAt: input.updatedAt } : {}),
    ...(pages === undefined ? {} : { pages }),
    ...(cards === undefined ? {} : { cards }),
  }
}

export async function generateDesktopRepoWiki(workspaceId: string): Promise<
  | { readonly ok: true; readonly state: 'generated' | 'failed'; readonly project: DesktopRepoWikiProject; readonly code: string | null }
  | { readonly ok: false; readonly code: string }
> {
  try {
    const response = await fetch('/.sage/knowledge/wiki/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { ok: false, code: 'repo-wiki-store-unavailable' }
    if (result.state === 'generated' || result.state === 'failed') {
      const project = parseRepoWikiProject(result.project)
      if (project === null) return { ok: false, code: 'repo-wiki-store-unavailable' }
      return {
        ok: true,
        state: result.state,
        project,
        code: result.state === 'failed' && typeof result.code === 'string' ? result.code : null,
      }
    }
    const typed = result as RepoWikiGenerateOutcome
    if (typed.state === 'refused' && typeof typed.code === 'string') return { ok: false, code: typed.code }
    if (isRecord(result) && typeof result.code === 'string' && result.code !== '') return { ok: false, code: result.code }
    return { ok: false, code: 'repo-wiki-store-unavailable' }
  } catch {
    return { ok: false, code: 'repo-wiki-store-unavailable' }
  }
}

export function parseReadoutKnowledge(input: unknown): DesktopReadoutKnowledge | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (input.state !== 'read') return null
  if (!Array.isArray(input.bases)) return null
  const bases: DesktopKnowledgeBase[] = []
  for (const entry of input.bases) {
    const base = parseKnowledgeBase(entry)
    if (base === null) return null
    bases.push(base)
  }
  const repoWiki = isRecord(input.repoWiki) ? input.repoWiki : null
  if (repoWiki === null || !Array.isArray(repoWiki.projects)) return null
  const projects: DesktopRepoWikiProject[] = []
  for (const entry of repoWiki.projects) {
    const project = parseRepoWikiProject(entry)
    if (project === null) return null
    projects.push(project)
  }
  let expertKnowledgeBindings: ResolvedExpertKnowledgeBinding[] | undefined
  if (input.expertKnowledgeBindings !== undefined) {
    if (!Array.isArray(input.expertKnowledgeBindings)) return null
    expertKnowledgeBindings = []
    for (const entry of input.expertKnowledgeBindings) {
      const binding = parseResolvedExpertBinding(entry)
      if (binding === null) return null
      expertKnowledgeBindings.push(binding)
    }
  }
  return {
    state: 'read',
    bases,
    repoWiki: { projects },
    ...(expertKnowledgeBindings === undefined ? {} : { expertKnowledgeBindings }),
  }
}
