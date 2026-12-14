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
import type { ExternalSourceRange, KnowledgeOwnershipScope } from '../../../../domain/evo-contracts.js'
import { isKnowledgeAccessTier, type KnowledgeAccessTier } from '../../../../domain/evo-registry.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isNonEmptyString, isRecord, isSafeCount, isValidDateString, parseArrayStrict } from '../../../../base/record.js'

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
  readonly ownershipScope?: KnowledgeOwnershipScope
  readonly accessTiers?: readonly KnowledgeAccessTier[]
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
  const {
    mcpServerName, usageProtocol, unavailableFallbackText, recommendedPresetRef, connectorRemoved,
    ownershipScope, sourceRange, connectorRemovedReason, connectorRemovedAt,
  } = input
  if (typeof mcpServerName !== 'string' || mcpServerName === '') return null
  if (typeof usageProtocol !== 'string' || typeof unavailableFallbackText !== 'string') return null
  if (recommendedPresetRef !== undefined && typeof recommendedPresetRef !== 'string') return null
  if (connectorRemoved !== undefined && typeof connectorRemoved !== 'boolean') return null
  const parsedOwnership = ownershipScope === undefined ? undefined : parseOwnershipScope(ownershipScope)
  if (ownershipScope !== undefined && parsedOwnership === undefined) return null
  const parsedRange = sourceRange === undefined ? undefined : parseSourceRange(sourceRange)
  if (sourceRange !== undefined && parsedRange === undefined) return null
  if (connectorRemovedReason !== undefined && typeof connectorRemovedReason !== 'string') return null
  if (connectorRemovedAt !== undefined && typeof connectorRemovedAt !== 'string') return null
  return {
    mcpServerName,
    usageProtocol,
    unavailableFallbackText,
    ...(recommendedPresetRef === undefined ? {} : { recommendedPresetRef }),
    ...(connectorRemoved === undefined ? {} : { connectorRemoved }),
    ...(parsedOwnership === undefined ? {} : { ownershipScope: parsedOwnership }),
    ...(parsedRange === undefined ? {} : { sourceRange: parsedRange }),
    ...(connectorRemovedReason === undefined ? {} : { connectorRemovedReason }),
    ...(connectorRemovedAt === undefined ? {} : { connectorRemovedAt }),
  }
}

function parseOwnershipScope(value: unknown): KnowledgeOwnershipScope | undefined {
  return value === 'personal' || value === 'org' || value === 'business_domain' || value === 'business_scenario'
    || value === 'company' || value === 'sage_pack' ? value : undefined
}

function parseSourceRange(value: unknown): ExternalSourceRange | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.connectionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value.connectionId)) return undefined
  if (value.rangeMode !== 'entire_connection' && value.rangeMode !== 'scoped_containers') return undefined
  if (value.validationState !== 'pending' && value.validationState !== 'verified' && value.validationState !== 'inaccessible'
    && value.validationState !== 'unsupported' && value.validationState !== 'stale') return undefined
  if (!Array.isArray(value.containerRefs)) return undefined
  const containerRefs: ExternalSourceRange['containerRefs'][number][] = []
  for (const raw of value.containerRefs) {
    if (!isRecord(raw) || typeof raw.externalId !== 'string' || raw.externalId === '' || typeof raw.isDynamicContainer !== 'boolean') return undefined
    if (raw.label !== undefined && typeof raw.label !== 'string') return undefined
    containerRefs.push({
      externalId: raw.externalId,
      ...(raw.label === undefined ? {} : { label: raw.label }),
      isDynamicContainer: raw.isDynamicContainer,
    })
  }
  return {
    connectionId: value.connectionId,
    rangeMode: value.rangeMode,
    containerRefs,
    validationState: value.validationState,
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
  if (!isNonEmptyString(baseId) || !isNonEmptyString(name) || (scope !== 'user' && scope !== 'workspace')
    || !Array.isArray(workspaceRefs) || workspaceRefs.some((ref) => typeof ref !== 'string')
    || !isSafeCount(documentCount) || !isValidDateString(updatedAt) || !isNonEmptyString(path)
    || (input.citationEnabled !== undefined && typeof input.citationEnabled !== 'boolean')
    || (input.kind !== undefined && input.kind !== 'local' && input.kind !== 'mcp')) return null
  const mcpBinding = input.mcpBinding === undefined ? undefined : parseMcpKnowledgeBinding(input.mcpBinding)
  if (mcpBinding === null) return null
  const ownershipScope = input.ownershipScope === undefined ? undefined : parseOwnershipScope(input.ownershipScope)
  if (input.ownershipScope !== undefined && ownershipScope === undefined) return null
  let accessTiers: readonly KnowledgeAccessTier[] | undefined
  if (input.accessTiers !== undefined) {
    if (!Array.isArray(input.accessTiers) || input.accessTiers.some((tier) => !isKnowledgeAccessTier(tier))) return null
    accessTiers = input.accessTiers as readonly KnowledgeAccessTier[]
  }
  return {
    baseId, name,
    ...(input.kind === undefined ? {} : { kind: input.kind }),
    scope, workspaceRefs: workspaceRefs as string[], documentCount, updatedAt, path,
    ...(typeof input.citationEnabled === 'boolean' ? { citationEnabled: input.citationEnabled } : {}),
    ...(ownershipScope === undefined ? {} : { ownershipScope }),
    ...(accessTiers === undefined ? {} : { accessTiers }),
    ...(mcpBinding === undefined ? {} : { mcpBinding }),
  }
}

const parseWikiPages = (value: unknown): readonly RepoWikiPageView[] | undefined =>
  parseArrayStrict(value, (item) => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') return null
    if (item.kind !== 'overview' && item.kind !== 'module-tree' && item.kind !== 'key-entries' && item.kind !== 'tech-stack') return null
    if (typeof item.summary !== 'string' || typeof item.body !== 'string') return null
    return { id: item.kind, kind: item.kind, title: item.title, summary: item.summary, body: item.body }
  }) ?? undefined

const parseWikiCards = (value: unknown): readonly RepoWikiCardView[] | undefined =>
  parseArrayStrict(value, (item) => {
    if (!isRecord(item) || typeof item.modulePath !== 'string' || typeof item.summary !== 'string'
      || !isSafeCount(item.fileCount) || !Array.isArray(item.sampleFiles) || item.sampleFiles.some((f) => typeof f !== 'string')) return null
    return { modulePath: item.modulePath, fileCount: item.fileCount, sampleFiles: item.sampleFiles as string[], summary: item.summary }
  }) ?? undefined

const parseRepoWikiProject = (input: unknown): DesktopRepoWikiProject | null => {
  if (!isRecord(input)) return null
  const { workspaceId, title, status, pageCount, cardCount } = input
  if (!isNonEmptyString(workspaceId) || typeof title !== 'string'
    || (status !== 'ungenerated' && status !== 'generated' && status !== 'failed')
    || !isSafeCount(pageCount) || !isSafeCount(cardCount)) return null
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
    return isNonEmptyString(input.reason) ? { state: 'unavailable', reason: input.reason } : null
  }
  if (input.state !== 'read' || !isRecord(input.repoWiki)) return null
  const bases = parseArrayStrict(input.bases, parseKnowledgeBase)
  const projects = bases === null ? null : parseArrayStrict(input.repoWiki.projects, parseRepoWikiProject)
  if (bases === null || projects === null) return null
  const expertKnowledgeBindings = input.expertKnowledgeBindings === undefined
    ? undefined
    : parseArrayStrict(input.expertKnowledgeBindings, parseResolvedExpertBinding)
  if (expertKnowledgeBindings === null) return null
  return {
    state: 'read', bases, repoWiki: { projects },
    ...(expertKnowledgeBindings === undefined ? {} : { expertKnowledgeBindings }),
  }
}
