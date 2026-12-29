/**
 * Local knowledge-base index (T09 A-class).
 *
 * The index is a single Sage-owned JSON file:
 *
 *   $SAGE_ROOT/knowledge/bases/index.json   (0600)
 *
 * An absent index is an honest empty read: the store is available and holds no bases. A
 * malformed, unreadable, symlinked or non-file index is `unavailable` — never an empty list,
 * because "no provider" must not be worded as "no bases".
 *
 * Encryption at rest is a pending product decision. This store writes 0600 plaintext inside
 * the 0700 Sage root. Do not add encryption here without that decision.
 */
import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type {
  KnowledgeBaseKind,
  KnowledgeBaseSummary,
  McpKnowledgeBinding,
} from '../../appservice/contracts.js'
import type { ExternalSourceRange, KnowledgeOwnershipScope } from '../../domain/evo-contracts.js'
import { ACCESS_PLAN_CODE_RE, normalizeKnowledgeOwnershipScope, type AccessPlanOwnershipScopeInput } from '../../domain/access-plan-contracts.js'
import { getDefaultKbProtocolTemplate } from '../../product/experts/expert-kb-protocol.js'
import { chunkCsvKnowledgeText, chunkKnowledgeText } from './knowledge-chunk.js'
import { isRecord } from '../../base/record.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const KNOWLEDGE_BASES_SCHEMA = 'sage.knowledge.bases.v1'

/** The index entry as stored; `path` is derived at read time from the Sage root. */
export interface KnowledgeBaseRecord {
  readonly baseId: string
  readonly name: string
  readonly kind?: KnowledgeBaseKind
  readonly scope: 'user' | 'workspace'
  readonly workspaceRefs: readonly string[]
  readonly documentCount: number
  readonly updatedAt: string
  readonly citationEnabled?: boolean
  readonly ownershipScope?: KnowledgeOwnershipScope
  readonly accessPlanSource?: {
    readonly planCode: string
    readonly slug: string
    readonly version: string
  }
  readonly mcpBinding?: McpKnowledgeBinding
}

export type KnowledgeBasesRead =
  | { readonly state: 'read'; readonly bases: readonly KnowledgeBaseSummary[] }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' }

export function knowledgeBasesIndexPath(root: string): string {
  return join(root, DATA_FILES.knowledgeBasesIndex)
}

const SAFE_BASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
const MCP_SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u
const CONNECTION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const RANGE_MODES: readonly ExternalSourceRange['rangeMode'][] = ['entire_connection', 'scoped_containers']
const RANGE_VALIDATION_STATES: readonly ExternalSourceRange['validationState'][] = ['pending', 'verified', 'inaccessible', 'unsupported', 'stale']

function parseOwnershipScope(value: unknown): KnowledgeOwnershipScope | null {
  return normalizeKnowledgeOwnershipScope(value)
}

function parseExternalSourceRange(value: unknown): ExternalSourceRange | null {
  if (!isRecord(value)) return null
  if (!Object.keys(value).every((key) => ['connectionId', 'rangeMode', 'containerRefs', 'validationState'].includes(key))) return null
  const { connectionId, rangeMode, containerRefs, validationState } = value
  if (typeof connectionId !== 'string' || !CONNECTION_ID_RE.test(connectionId)) return null
  if (typeof rangeMode !== 'string' || !(RANGE_MODES as readonly string[]).includes(rangeMode)) return null
  if (typeof validationState !== 'string' || !(RANGE_VALIDATION_STATES as readonly string[]).includes(validationState)) return null
  if (!Array.isArray(containerRefs) || containerRefs.length > 64) return null
  const parsedRefs: ExternalSourceRange['containerRefs'][number][] = []
  for (const raw of containerRefs) {
    if (!isRecord(raw)) return null
    if (!Object.keys(raw).every((key) => ['externalId', 'label', 'isDynamicContainer'].includes(key))) return null
    if (typeof raw.externalId !== 'string' || raw.externalId.trim() === '' || raw.externalId.length > 256) return null
    if (raw.label !== undefined && (typeof raw.label !== 'string' || raw.label.length > 128)) return null
    if (typeof raw.isDynamicContainer !== 'boolean') return null
    parsedRefs.push({
      externalId: raw.externalId.trim(),
      ...(raw.label === undefined ? {} : { label: raw.label.trim() }),
      isDynamicContainer: raw.isDynamicContainer,
    })
  }
  return {
    connectionId,
    rangeMode: rangeMode as ExternalSourceRange['rangeMode'],
    containerRefs: parsedRefs,
    validationState: validationState as ExternalSourceRange['validationState'],
  }
}

function parseMcpBinding(value: unknown): McpKnowledgeBinding | null {
  if (!isRecord(value)) return null
  const allowed = new Set([
    'mcpServerName',
    'usageProtocol',
    'unavailableFallbackText',
    'recommendedPresetRef',
    'connectorRemoved',
    'ownershipScope',
    'sourceRange',
    'connectorRemovedReason',
    'connectorRemovedAt',
  ])
  if (!Object.keys(value).every((key) => allowed.has(key))) return null
  const {
    mcpServerName, usageProtocol, unavailableFallbackText, recommendedPresetRef, connectorRemoved,
    ownershipScope, sourceRange, connectorRemovedReason, connectorRemovedAt,
  } = value
  if (typeof mcpServerName !== 'string' || !MCP_SERVER_NAME_RE.test(mcpServerName)) return null
  if (typeof usageProtocol !== 'string' || usageProtocol.length > 2048) return null
  if (typeof unavailableFallbackText !== 'string' || unavailableFallbackText.length > 512) return null
  if (recommendedPresetRef !== undefined
    && (typeof recommendedPresetRef !== 'string' || recommendedPresetRef.trim() === '' || recommendedPresetRef.length > 64)) {
    return null
  }
  if (connectorRemoved !== undefined && typeof connectorRemoved !== 'boolean') return null
  const parsedOwnership = ownershipScope === undefined ? undefined : parseOwnershipScope(ownershipScope)
  if (ownershipScope !== undefined && parsedOwnership === null) return null
  const parsedRange = sourceRange === undefined ? undefined : parseExternalSourceRange(sourceRange)
  if (sourceRange !== undefined && parsedRange === null) return null
  if (connectorRemovedReason !== undefined && (typeof connectorRemovedReason !== 'string' || connectorRemovedReason.length > 64)) return null
  if (connectorRemovedAt !== undefined && (typeof connectorRemovedAt !== 'string' || Number.isNaN(Date.parse(connectorRemovedAt)))) return null
  return {
    mcpServerName,
    usageProtocol,
    unavailableFallbackText,
    ...(recommendedPresetRef === undefined ? {} : { recommendedPresetRef: recommendedPresetRef.trim() }),
    ...(connectorRemoved === undefined ? {} : { connectorRemoved }),
    ...(parsedOwnership === undefined || parsedOwnership === null ? {} : { ownershipScope: parsedOwnership }),
    ...(parsedRange === undefined || parsedRange === null ? {} : { sourceRange: parsedRange }),
    ...(connectorRemovedReason === undefined ? {} : { connectorRemovedReason }),
    ...(connectorRemovedAt === undefined ? {} : { connectorRemovedAt }),
  }
}

function parseRecord(value: unknown): KnowledgeBaseRecord | null {
  if (!isRecord(value)) return null
  const { baseId, name, scope, workspaceRefs, documentCount, updatedAt } = value
  if (typeof baseId !== 'string' || !SAFE_BASE_ID.test(baseId)) return null
  if (typeof name !== 'string' || name === '') return null
  if (scope !== 'user' && scope !== 'workspace') return null
  if (!Array.isArray(workspaceRefs) || workspaceRefs.some((ref) => typeof ref !== 'string')) return null
  if (typeof documentCount !== 'number' || !Number.isSafeInteger(documentCount) || documentCount < 0) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  if (value.citationEnabled !== undefined && typeof value.citationEnabled !== 'boolean') return null
  if (value.kind !== undefined && value.kind !== 'local' && value.kind !== 'mcp') return null
  const kind = value.kind as KnowledgeBaseKind | undefined
  const topOwnership = value.ownershipScope === undefined ? undefined : parseOwnershipScope(value.ownershipScope)
  if (value.ownershipScope !== undefined && topOwnership === null) return null
  let accessPlanSource: KnowledgeBaseRecord['accessPlanSource']
  if (value.accessPlanSource !== undefined) {
    if (!isRecord(value.accessPlanSource)) return null
    const { planCode, slug, version } = value.accessPlanSource
    if (typeof planCode !== 'string' || !ACCESS_PLAN_CODE_RE.test(planCode)) return null
    if (typeof slug !== 'string' || slug.trim() === '' || slug.length > 128) return null
    if (typeof version !== 'string' || version.trim() === '' || version.length > 64) return null
    accessPlanSource = { planCode, slug: slug.trim(), version: version.trim() }
  }
  let mcpBinding: McpKnowledgeBinding | undefined
  if (kind === 'mcp') {
    const parsedBinding = parseMcpBinding(value.mcpBinding)
    if (parsedBinding === null) return null
    mcpBinding = parsedBinding
  } else if (value.mcpBinding !== undefined) {
    return null
  }
  return {
    baseId,
    name,
    ...(kind === undefined ? {} : { kind }),
    scope,
    workspaceRefs: workspaceRefs as string[],
    documentCount,
    updatedAt,
    ...(typeof value.citationEnabled === 'boolean' ? { citationEnabled: value.citationEnabled } : {}),
    ...(topOwnership === undefined || topOwnership === null ? {} : { ownershipScope: topOwnership }),
    ...(accessPlanSource === undefined ? {} : { accessPlanSource }),
    ...(mcpBinding === undefined ? {} : { mcpBinding }),
  }
}

function parseRecords(value: unknown): readonly KnowledgeBaseRecord[] | null {
  if (!isRecord(value) || value.schemaVersion !== KNOWLEDGE_BASES_SCHEMA) return null
  if (!Array.isArray(value.entries)) return null
  const records: KnowledgeBaseRecord[] = []
  for (const entry of value.entries) {
    const record = parseRecord(entry)
    if (record === null) return null
    records.push(record)
  }
  return records
}

/**
 * Read the raw index records. Absent is an empty list; anything malformed is `null`.
 *
 * Separate from `readKnowledgeBases` because a write must re-read the exact records it is about to
 * replace. The read projection adds a derived `path`, and handing that back into a write would
 * persist a field the schema does not define — the next read would then reject the whole index.
 */
const KNOWLEDGE_CACHE_LIMIT = 64
const basesIndexCache = new Map<string, { readonly statSig: string; readonly records: readonly KnowledgeBaseRecord[] }>()
const notebookReadCache = new Map<string, { readonly statSig: string; readonly entries: readonly KnowledgeNotebookEntry[] }>()

function readKnowledgeBaseRecords(root: string): readonly KnowledgeBaseRecord[] | null {
  const file = knowledgeBasesIndexPath(root)
  let entry
  try {
    entry = lstatSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      basesIndexCache.delete(file)
      return []
    }
    return null
  }
  if (entry.isSymbolicLink() || !entry.isFile()) return null
  const statSig = `${String(entry.ino)}:${String(entry.size)}:${String(Math.trunc(entry.mtimeMs))}`
  const cached = basesIndexCache.get(file)
  if (cached !== undefined && cached.statSig === statSig) {
    basesIndexCache.delete(file)
    basesIndexCache.set(file, cached)
    return cached.records
  }
  let raw: string
  try {
    const handle = openSync(file, O_RDONLY | O_NOFOLLOW)
    try {
      raw = UTF8_FATAL.decode(readFileSync(handle))
    } finally {
      closeSync(handle)
    }
  } catch {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const records = parseRecords(parsed)
  if (records !== null) {
    if (basesIndexCache.size >= KNOWLEDGE_CACHE_LIMIT) {
      const oldest = basesIndexCache.keys().next().value
      if (oldest !== undefined) basesIndexCache.delete(oldest)
    }
    basesIndexCache.set(file, { statSig, records })
  }
  return records
}

/** Read the index. Absent is `read` with no bases; anything malformed is `unavailable`. */
export function readKnowledgeBases(root: string): KnowledgeBasesRead {
  const records = readKnowledgeBaseRecords(root)
  if (records === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  return {
    state: 'read',
    bases: records.map((record) => ({
      ...record,
      path: join(root, 'knowledge', 'bases', record.baseId),
    })),
  }
}

/**
 * Atomically replace the index. Validation happens before any write, so a rejected write leaves
 * the previous index intact. The temp file is same-directory, 0600 and random-named; the final
 * rename is the only commit point.
 */
export function writeKnowledgeBases(root: string, bases: readonly KnowledgeBaseRecord[]): void {
  const validated: KnowledgeBaseRecord[] = []
  // The id is the identity here: `readKnowledgeBases` derives each base's `path` from it, so two
  // entries sharing an id would claim the same on-disk directory. Validating each record on its own
  // cannot see that — measured: writing [kb-1 "A", kb-1 "B"] succeeded and the index came back
  // holding both. Reject the set, not just the members.
  const seen = new Set<string>()
  for (const base of bases) {
    const parsed = parseRecord(base)
    if (parsed === null) throw new Error('sage shell: knowledge base entry is invalid')
    if (seen.has(parsed.baseId)) throw new Error('sage shell: duplicate knowledge base id')
    seen.add(parsed.baseId)
    validated.push(parsed)
  }
  const file = knowledgeBasesIndexPath(root)
  basesIndexCache.delete(file)
  // ADR-0578: canonical atomic write — byte-identical (same pretty JSON + trailing newline) and
  // the O_NOFOLLOW hardening is now uniform in the primitive. Every caller folds any throw to
  // knowledge-store-unavailable, so the raw fs error object was never observable.
  const written = writeAtomicJson0600(file, {
    schemaVersion: KNOWLEDGE_BASES_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries: validated,
  })
  if (!written.ok) throw new Error(`sage shell: knowledge bases write failed: ${written.code}`)
}

export interface KnowledgeBasePairingInfo {
  readonly url: string | null
  readonly expiresAt: string | null
  readonly lanEnabled: boolean
}

export type KnowledgeBaseCreate =
  | {
    readonly state: 'saved'
    readonly baseId: string
    readonly savedAt: string
    readonly pairing?: KnowledgeBasePairingInfo
    readonly workspaceLock?: import('../security/workspace-lock-store.js').WorkspaceLockView
  }
  | {
    readonly state: 'unavailable'
    readonly reason: 'knowledge-store-unavailable'
      | 'skill-id-refused' | 'skill-path-refused' | 'skill-files-refused'
      // BR-65 source admission refusals (see main/source/source-admission.ts)
      | 'source-admission-required' | 'source-path-invalid' | 'source-protected-root'
      | 'source-unreadable' | 'source-not-file' | 'source-too-large' | 'catalog-ref-unknown'
      | 'source-token-unknown' | 'source-token-expired' | 'source-token-kind' | 'source-drifted'
      | 'source-unsupported-binary' | 'document-parse-failed' | 'source-empty'
      | 'embedding-url-invalid' | 'embedding-model-invalid' | 'embedding-key-sealed-unavailable'
      | 'workspace-lock-passphrase-required' | 'workspace-lock-passphrase-too-short'
      | 'workspace-lock-invalid-passphrase' | 'workspace-lock-store-unavailable'
  }

/**
 * Append one base to the index (T12 write half).
 *
 * Read-modify-write happens HERE rather than in the caller: a caller would read the projection
 * (which carries a derived `path`) and hand it back, and a caller that read the index a moment
 * earlier would silently drop anything written in between.
 *
 * The id is minted here, never accepted from the caller. The repo's local stores mint their own
 * ids (draft-store does the same); accepting one from the renderer would let two windows claim the
 * same on-disk directory, which `writeKnowledgeBases` can only catch inside a single batch.
 */
export function createKnowledgeBase(root: string, input: import('../../appservice/contracts.js').KnowledgeBaseCreateRequest): KnowledgeBaseCreate {
  if (input.kind === 'install-extension' || input.kind === 'uninstall-extension' || input.kind === 'artifact-restore-version' || input.kind === 'runtime-capabilities-update' || input.kind === 'embedding-config-update' || input.kind === 'workspace-lock' || input.kind === 'expert-binding-set' || input.kind === 'expert-binding-remove') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (input.kind === 'mcp-base-create') return createMcpKnowledgeBase(root, input)
  if (input.kind === 'mcp-base-update') return updateMcpKnowledgeBase(root, input)
  if (input.kind === 'note-append') {
    const appended = appendKnowledgeEntry(root, {
      baseId: input.baseId,
      title: input.title,
      content: input.content,
      ...(input.sourceRef === undefined ? {} : { sourceRef: input.sourceRef }),
    })
    return appended.state === 'saved'
      ? { state: 'saved', baseId: appended.entry.baseId, savedAt: appended.entry.createdAt }
      : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (input.kind === 'document-import') return importKnowledgeDocument(root, input)
  if (input.kind === 'citation-toggle') return setKnowledgeCitationEnabled(root, input)
  if (input.kind === 'base-rename') return renameKnowledgeBase(root, input)
  if (input.kind === 'base-delete') return deleteKnowledgeBase(root, input)
  if (input.kind === 'entry-update') return updateKnowledgeEntry(root, input)
  if (input.kind === 'entry-remove') return removeKnowledgeEntry(root, input)
  const existing = readKnowledgeBaseRecords(root)
  // `null` means the index exists but cannot be read. Appending to it would replace every base the
  // user already has with just this one — a read failure turned into data loss.
  if (existing === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()
  const record: KnowledgeBaseRecord = {
    baseId: `kb-${randomUUID()}`,
    name: input.name,
    scope: input.scope,
    workspaceRefs: input.workspaceRefs,
    documentCount: 0,
    updatedAt: savedAt,
  }
  const baseDir = join(root, 'knowledge', 'bases', record.baseId)
  try {
    mkdirSync(baseDir, { recursive: true, mode: 0o700 })
    writeKnowledgeBases(root, [...existing, record])
  } catch {
    try { rmSync(baseDir, { recursive: true, force: true }) } catch {}
    // `writeKnowledgeBases` validates the whole batch before touching the disk, so a throw leaves
    // the previous index intact. The record built here is well-formed, so a throw means an existing
    // entry failed validation — either way this write did not happen.
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  return { state: 'saved', baseId: record.baseId, savedAt }
}

export const KNOWLEDGE_NOTEBOOK_SCHEMA = 'sage.knowledge.notebook.v1'

export interface KnowledgeNotebookEntry {
  readonly entryId: string
  readonly baseId: string
  readonly title: string
  readonly content: string
  readonly createdAt: string
  readonly sourceRef?: string
  readonly citationEnabled?: boolean
  readonly citationCount?: number
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

export interface D97KbImportProgress {
  readonly percent: number
  readonly stage: string
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })

export interface KnowledgeCitationDeltaPort {
  readonly read: (root: string, baseId: string) => ReadonlyMap<string, number>
  readonly clear: (root: string, baseId: string) => void
}

let citationDeltaPort: KnowledgeCitationDeltaPort | null = null

export function registerKnowledgeCitationDeltaPort(port: KnowledgeCitationDeltaPort): void {
  citationDeltaPort = port
}

export function knowledgeNotebookPath(root: string, baseId: string): string {
  return join(root, 'knowledge', 'bases', baseId, 'notebook.json')
}

export function readKnowledgeEntries(root: string, baseId: string): readonly KnowledgeNotebookEntry[] | null {
  if (!SAFE_BASE_ID.test(baseId)) return null
  const file = knowledgeNotebookPath(root, baseId)
  let entry
  try {
    entry = lstatSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      notebookReadCache.delete(file)
      return []
    }
    return null
  }
  if (entry.isSymbolicLink() || !entry.isFile()) return null
  const statSig = `${String(entry.ino)}:${String(entry.size)}:${String(Math.trunc(entry.mtimeMs))}`
  let baseEntries: readonly KnowledgeNotebookEntry[] | undefined
  const cached = notebookReadCache.get(file)
  if (cached !== undefined && cached.statSig === statSig) {
    notebookReadCache.delete(file)
    notebookReadCache.set(file, cached)
    baseEntries = cached.entries
  } else {
    try {
      const handle = openSync(file, O_RDONLY | O_NOFOLLOW)
      let raw = ''
      try {
        raw = UTF8_FATAL.decode(readFileSync(handle))
      } finally {
        closeSync(handle)
      }
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed) || parsed.schemaVersion !== KNOWLEDGE_NOTEBOOK_SCHEMA || !Array.isArray(parsed.entries)) return null
      const out: KnowledgeNotebookEntry[] = []
      for (const item of parsed.entries) {
        if (!isRecord(item) || typeof item.entryId !== 'string' || typeof item.baseId !== 'string' || typeof item.title !== 'string' || typeof item.content !== 'string' || typeof item.createdAt !== 'string') return null
        const sourceRef = typeof item.sourceRef === 'string' && item.sourceRef.trim() !== '' ? item.sourceRef.trim() : undefined
        const citationEnabled = typeof item.citationEnabled === 'boolean' ? item.citationEnabled : undefined
        const citationCount = typeof item.citationCount === 'number' && Number.isSafeInteger(item.citationCount) && item.citationCount >= 0 ? item.citationCount : undefined
        const chapterCount = typeof item.chapterCount === 'number' && Number.isSafeInteger(item.chapterCount) && item.chapterCount >= 1 ? item.chapterCount : undefined
        const scannedPdfSuspected = typeof item.scannedPdfSuspected === 'boolean' ? item.scannedPdfSuspected : undefined
        const extractWarning = typeof item.extractWarning === 'string' && item.extractWarning.trim() !== '' ? item.extractWarning.trim() : undefined
        out.push({
          entryId: item.entryId,
          baseId: item.baseId,
          title: item.title,
          content: item.content,
          createdAt: item.createdAt,
          ...(sourceRef === undefined ? {} : { sourceRef }),
          ...(citationEnabled === undefined ? {} : { citationEnabled }),
          ...(citationCount === undefined ? {} : { citationCount }),
          ...(chapterCount === undefined ? {} : { chapterCount }),
          ...(scannedPdfSuspected === undefined ? {} : { scannedPdfSuspected }),
          ...(extractWarning === undefined ? {} : { extractWarning }),
        })
      }
      if (notebookReadCache.size >= KNOWLEDGE_CACHE_LIMIT) {
        const oldest = notebookReadCache.keys().next().value
        if (oldest !== undefined) notebookReadCache.delete(oldest)
      }
      notebookReadCache.set(file, { statSig, entries: out })
      baseEntries = out
    } catch {
      return null
    }
  }
  const pendingDeltas = citationDeltaPort?.read(root, baseId)
  if (pendingDeltas === undefined || pendingDeltas.size === 0) return baseEntries
  return baseEntries.map((item) => {
    const delta = pendingDeltas.get(item.entryId) ?? 0
    return delta > 0 ? { ...item, citationCount: (item.citationCount ?? 0) + delta } : item
  })
}

interface PendingKnowledgeEntry {
  readonly title: string
  readonly content: string
  readonly sourceRef?: string
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

type AppendEntriesResult =
  | { readonly state: 'saved'; readonly added: readonly KnowledgeNotebookEntry[]; readonly documentCount: number }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' }

/**
 * One read-modify-write for a batch of entries. A06 imports a whole document as many chunks; going
 * through `appendKnowledgeEntry` per chunk would rewrite the notebook once per chunk.
 */
export function appendKnowledgeEntries(root: string, baseId: string, pending: readonly PendingKnowledgeEntry[]): AppendEntriesResult {
  if (!SAFE_BASE_ID.test(baseId) || pending.length === 0) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (pending.some((entry) => entry.title.trim() === '' || entry.content.trim() === '')) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const targetBase = bases.find((b) => b.baseId === baseId)
  if (targetBase === undefined || targetBase.kind === 'mcp') return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const existingEntries = readKnowledgeEntries(root, baseId)
  if (existingEntries === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const now = new Date().toISOString()
  const added: KnowledgeNotebookEntry[] = pending.map((input) => {
    const trimmedSourceRef = typeof input.sourceRef === 'string' && input.sourceRef.trim() !== '' ? input.sourceRef.trim() : undefined
    return {
      entryId: `ke-${randomUUID()}`,
      baseId,
      title: input.title.trim(),
      content: input.content.trim(),
      createdAt: now,
      ...(trimmedSourceRef === undefined ? {} : { sourceRef: trimmedSourceRef }),
      ...(input.chapterCount === undefined ? {} : { chapterCount: input.chapterCount }),
      ...(input.scannedPdfSuspected === undefined ? {} : { scannedPdfSuspected: input.scannedPdfSuspected }),
      ...(input.extractWarning === undefined ? {} : { extractWarning: input.extractWarning }),
    }
  })
  const nextEntries = [...existingEntries, ...added]
  try {
    if (!writeNotebookEntriesAtomically(root, baseId, nextEntries, now)) {
      throw new Error('sage shell: knowledge notebook write failed')
    }
    const updatedBases = bases.map((b) => b.baseId === baseId ? { ...b, documentCount: nextEntries.length, updatedAt: now } : b)
    writeKnowledgeBases(root, updatedBases)
    return { state: 'saved', added, documentCount: nextEntries.length }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

export function appendKnowledgeEntry(root: string, input: {
  readonly baseId: string
  readonly title: string
  readonly content: string
  readonly sourceRef?: string
}): { readonly state: 'saved'; readonly entry: KnowledgeNotebookEntry; readonly documentCount: number } | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' } {
  const result = appendKnowledgeEntries(root, input.baseId, [{
    title: input.title,
    content: input.content,
    ...(input.sourceRef === undefined ? {} : { sourceRef: input.sourceRef }),
  }])
  const entry = result.state === 'saved' ? result.added[0] : undefined
  return result.state === 'saved' && entry !== undefined
    ? { state: 'saved', entry, documentCount: result.documentCount }
    : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
}

/**
 * A06: one imported document becomes one knowledge entry per chunk. The source hash in `sourceRef`
 * is computed here from the bytes main received, never taken from the renderer.
 */
export function importKnowledgeDocument(root: string, input: {
  readonly baseId: string
  readonly fileName: string
  readonly text: string
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
  readonly onProgress?: (progress: D97KbImportProgress) => void
}): { readonly state: 'saved'; readonly baseId: string; readonly savedAt: string; readonly chapterCount?: number; readonly scannedPdfSuspected?: boolean; readonly extractWarning?: string } | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' } {
  const warningText = '未检测到可提取文字（疑似扫描件）'
  const isScannedPdf = input.scannedPdfSuspected === true
    || input.text.trim() === warningText
    || (input.fileName.toLowerCase().endsWith('.pdf') && input.text.replace(/\s+/gu, '').length < 12)
  if (isScannedPdf) {
    const extractWarning = input.extractWarning?.trim() || warningText
    const chapterCount = input.chapterCount ?? 1
    input.onProgress?.({ percent: 100, stage: extractWarning, chapterCount, scannedPdfSuspected: true, extractWarning })
    const digest = createHash('sha256').update(input.text).digest('hex').slice(0, 12)
    const result = appendKnowledgeEntries(root, input.baseId, [{
      title: `${input.fileName} · 疑似扫描件`,
      content: input.text.trim() !== '' ? input.text.trim() : extractWarning,
      sourceRef: `file:${digest}#scanned`,
      chapterCount,
      scannedPdfSuspected: true,
      extractWarning,
    }])
    return result.state === 'saved'
      ? { state: 'saved', baseId: input.baseId, savedAt: new Date().toISOString(), chapterCount, scannedPdfSuspected: true, extractWarning }
      : { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  input.onProgress?.({ percent: 25, stage: '解析与切分文本中…' })
  const isCsv = input.fileName.toLowerCase().endsWith('.csv')
  const chunks = isCsv
    ? chunkCsvKnowledgeText(input.text, input.fileName)
    : chunkKnowledgeText(input.text, { contextHeader: `【文档：${input.fileName}】` })
  if (chunks.length === 0) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const chapterCount = input.chapterCount ?? Math.max(1, chunks.length)
  input.onProgress?.({ percent: 70, stage: '建立索引中…', chapterCount })
  const digest = createHash('sha256').update(input.text).digest('hex').slice(0, 12)
  const result = appendKnowledgeEntries(root, input.baseId, chunks.map((content, index) => ({
    title: `${input.fileName} · ${String(index + 1)}`,
    content,
    sourceRef: `file:${digest}#${String(index + 1)}`,
    chapterCount,
  })))
  if (result.state === 'saved') {
    input.onProgress?.({ percent: 100, stage: `已索引 · ${String(chapterCount)} 章节`, chapterCount, scannedPdfSuspected: false })
    return { state: 'saved', baseId: input.baseId, savedAt: new Date().toISOString(), chapterCount, scannedPdfSuspected: false }
  }
  return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
}

/** A20 / F05 (Figma 帧 39–41 引用关闭态): toggle citation eligibility on a base or single entry. */
export function setKnowledgeCitationEnabled(root: string, input: {
  readonly baseId: string
  readonly entryId?: string
  readonly citationEnabled: boolean
}): KnowledgeBaseCreate {
  if (!SAFE_BASE_ID.test(input.baseId)) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const baseIdx = bases.findIndex((b) => b.baseId === input.baseId)
  if (baseIdx === -1) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()

  if (input.entryId === undefined) {
    try {
      const next = bases.map((b, i) => i === baseIdx ? { ...b, citationEnabled: input.citationEnabled, updatedAt: savedAt } : b)
      writeKnowledgeBases(root, next)
      return { state: 'saved', baseId: input.baseId, savedAt }
    } catch {
      return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
    }
  }

  const entries = readKnowledgeEntries(root, input.baseId)
  if (entries === null || !entries.some((e) => e.entryId === input.entryId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const nextEntries = entries.map((e) => e.entryId === input.entryId ? { ...e, citationEnabled: input.citationEnabled } : e)
  if (!writeNotebookEntriesAtomically(root, input.baseId, nextEntries, savedAt)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  return { state: 'saved', baseId: input.baseId, savedAt }
}

function writeNotebookEntriesAtomically(root: string, baseId: string, entries: readonly KnowledgeNotebookEntry[], updatedAt: string): boolean {
  const file = knowledgeNotebookPath(root, baseId)
  notebookReadCache.delete(file)
  const ok = writeAtomicJson0600(file, { schemaVersion: KNOWLEDGE_NOTEBOOK_SCHEMA, updatedAt, entries }).ok
  if (ok) citationDeltaPort?.clear(root, baseId)
  return ok
}

/** A20 / F05 (Figma 帧 41 被引用 N 次): increment citationCount for recalled knowledge entries. */
export function incrementKnowledgeCitationCounts(
  root: string,
  hits: readonly { readonly baseId: string; readonly entryId: string }[],
): void {
  if (hits.length === 0) return
  const byBase = new Map<string, Set<string>>()
  for (const hit of hits) {
    if (!SAFE_BASE_ID.test(hit.baseId)) continue
    let set = byBase.get(hit.baseId)
    if (set === undefined) {
      set = new Set()
      byBase.set(hit.baseId, set)
    }
    set.add(hit.entryId)
  }
  const now = new Date().toISOString()
  for (const [baseId, entryIds] of byBase) {
    const entries = readKnowledgeEntries(root, baseId)
    if (entries === null) continue
    let changed = false
    const next = entries.map((e) => {
      if (!entryIds.has(e.entryId)) return e
      changed = true
      return { ...e, citationCount: (e.citationCount ?? 0) + 1 }
    })
    if (changed) writeNotebookEntriesAtomically(root, baseId, next, now)
  }
}

/** E2E-03: rename an existing knowledge base atomically. */
export function renameKnowledgeBase(root: string, input: {
  readonly baseId: string
  readonly name: string
}): KnowledgeBaseCreate {
  const cleanName = input.name.trim()
  if (!SAFE_BASE_ID.test(input.baseId) || cleanName === '') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null || !bases.some((b) => b.baseId === input.baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const savedAt = new Date().toISOString()
  try {
    const next = bases.map((b) => b.baseId === input.baseId ? { ...b, name: cleanName, updatedAt: savedAt } : b)
    writeKnowledgeBases(root, next)
    return { state: 'saved', baseId: input.baseId, savedAt }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

/** E2E-03: remove a base from the index atomically first, then clean its notebook directory. */
export function deleteKnowledgeBase(root: string, input: {
  readonly baseId: string
}): KnowledgeBaseCreate {
  if (!SAFE_BASE_ID.test(input.baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null || !bases.some((b) => b.baseId === input.baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const savedAt = new Date().toISOString()
  try {
    writeKnowledgeBases(root, bases.filter((b) => b.baseId !== input.baseId))
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  try {
    rmSync(join(root, 'knowledge', 'bases', input.baseId), { recursive: true, force: true })
  } catch {
    // Index removal is the authoritative delete point; directory sweep stays best-effort.
  }
  return { state: 'saved', baseId: input.baseId, savedAt }
}

/** E2E-03: edit title/content of one notebook entry and bump index `updatedAt`. */
export function updateKnowledgeEntry(root: string, input: {
  readonly baseId: string
  readonly entryId: string
  readonly title?: string
  readonly content?: string
}): KnowledgeBaseCreate {
  if (!SAFE_BASE_ID.test(input.baseId) || input.entryId.trim() === '') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const nextTitle = input.title === undefined ? undefined : input.title.trim()
  const nextContent = input.content === undefined ? undefined : input.content.trim()
  if ((nextTitle === undefined && nextContent === undefined) || nextTitle === '' || nextContent === '') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const bases = readKnowledgeBaseRecords(root)
  const entries = readKnowledgeEntries(root, input.baseId)
  if (bases === null || entries === null || !bases.some((b) => b.baseId === input.baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (!entries.some((e) => e.entryId === input.entryId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const savedAt = new Date().toISOString()
  const nextEntries = entries.map((e) => (
    e.entryId === input.entryId
      ? {
        ...e,
        ...(nextTitle === undefined ? {} : { title: nextTitle }),
        ...(nextContent === undefined ? {} : { content: nextContent }),
      }
      : e
  ))
  if (!writeNotebookEntriesAtomically(root, input.baseId, nextEntries, savedAt)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  try {
    const nextBases = bases.map((b) => b.baseId === input.baseId ? { ...b, updatedAt: savedAt } : b)
    writeKnowledgeBases(root, nextBases)
    return { state: 'saved', baseId: input.baseId, savedAt }
  } catch {
    writeNotebookEntriesAtomically(root, input.baseId, entries, savedAt)
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

/** E2E-03: remove one notebook entry and recalculate `documentCount` with rollback on index failure. */
export function removeKnowledgeEntry(root: string, input: {
  readonly baseId: string
  readonly entryId: string
}): KnowledgeBaseCreate {
  if (!SAFE_BASE_ID.test(input.baseId) || input.entryId.trim() === '') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const bases = readKnowledgeBaseRecords(root)
  const entries = readKnowledgeEntries(root, input.baseId)
  if (bases === null || entries === null || !bases.some((b) => b.baseId === input.baseId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  if (!entries.some((e) => e.entryId === input.entryId)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const savedAt = new Date().toISOString()
  const nextEntries = entries.filter((e) => e.entryId !== input.entryId)
  if (!writeNotebookEntriesAtomically(root, input.baseId, nextEntries, savedAt)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  try {
    const nextBases = bases.map((b) => (
      b.baseId === input.baseId
        ? { ...b, documentCount: nextEntries.length, updatedAt: savedAt }
        : b
    ))
    writeKnowledgeBases(root, nextBases)
    return { state: 'saved', baseId: input.baseId, savedAt }
  } catch {
    writeNotebookEntriesAtomically(root, input.baseId, entries, savedAt)
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

function normalizeServerKey(name: string): string {
  return name.trim().toLowerCase().replace(/-/g, '_')
}

/** MKB-06: create a dual-kind `'mcp'` knowledge base entry in `knowledge/bases/index.json` without creating a local notebook dir. */
export function createMcpKnowledgeBase(
  root: string,
  input: {
    readonly name: string
    readonly mcpServerName: string
    readonly scope?: 'user' | 'workspace'
    readonly workspaceRefs?: readonly string[]
    readonly usageProtocol?: string
    readonly unavailableFallbackText?: string
    readonly recommendedPresetRef?: string
    readonly ownershipScope?: KnowledgeOwnershipScope
    readonly sourceRange?: ExternalSourceRange
  },
): KnowledgeBaseCreate {
  const cleanName = input.name.trim()
  const serverName = input.mcpServerName.trim()
  if (cleanName === '' || cleanName.length > 64 || !MCP_SERVER_NAME_RE.test(serverName)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const ownershipScope = input.ownershipScope ?? 'personal'
  if (parseOwnershipScope(ownershipScope) === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const sourceRange = input.sourceRange === undefined ? undefined : parseExternalSourceRange(input.sourceRange)
  if (input.sourceRange !== undefined && sourceRange === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const scope = input.scope ?? 'user'
  const workspaceRefs = input.workspaceRefs ?? []
  if ((scope === 'user' && workspaceRefs.length !== 0) || (scope === 'workspace' && workspaceRefs.length === 0)) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const existing = readKnowledgeBaseRecords(root)
  if (existing === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }

  const usageProtocol = (input.usageProtocol ?? getDefaultKbProtocolTemplate(serverName) ?? '').trim().slice(0, 2048)
  const unavailableFallbackText = (
    input.unavailableFallbackText?.trim()
    || '外部知识库暂不可用，请仅基于当前可验证上下文作答。'
  ).slice(0, 512)
  const presetRef = input.recommendedPresetRef?.trim()
  const savedAt = new Date().toISOString()
  const record: KnowledgeBaseRecord = {
    baseId: `kb-${randomUUID()}`,
    name: cleanName,
    kind: 'mcp',
    scope,
    workspaceRefs: [...workspaceRefs],
    documentCount: 0,
    updatedAt: savedAt,
    mcpBinding: {
      mcpServerName: serverName,
      usageProtocol,
      unavailableFallbackText,
      ...(presetRef !== undefined && presetRef !== '' ? { recommendedPresetRef: presetRef.slice(0, 64) } : {}),
      ownershipScope,
      ...(sourceRange === undefined || sourceRange === null ? {} : { sourceRange }),
    },
  }
  try {
    writeKnowledgeBases(root, [...existing, record])
    return { state: 'saved', baseId: record.baseId, savedAt }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

/** MKB-06: update an existing `'mcp'` knowledge base's name or binding fields atomically. */
export function updateMcpKnowledgeBase(
  root: string,
  input: {
    readonly baseId: string
    readonly name?: string
    readonly mcpServerName?: string
    readonly usageProtocol?: string
    readonly unavailableFallbackText?: string
    readonly recommendedPresetRef?: string
    readonly ownershipScope?: KnowledgeOwnershipScope
    readonly sourceRange?: ExternalSourceRange
  },
): KnowledgeBaseCreate {
  if (!SAFE_BASE_ID.test(input.baseId)) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const target = bases.find((b) => b.baseId === input.baseId)
  if (target === undefined || target.kind !== 'mcp' || target.mcpBinding === undefined) {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const nextName = input.name === undefined ? target.name : input.name.trim()
  if (nextName === '' || nextName.length > 64) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const nextServer = input.mcpServerName === undefined ? target.mcpBinding.mcpServerName : input.mcpServerName.trim()
  if (!MCP_SERVER_NAME_RE.test(nextServer)) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const nextProtocol = input.usageProtocol === undefined ? target.mcpBinding.usageProtocol : input.usageProtocol.trim().slice(0, 2048)
  const nextFallback = input.unavailableFallbackText === undefined
    ? target.mcpBinding.unavailableFallbackText
    : input.unavailableFallbackText.trim().slice(0, 512)
  const nextPreset = input.recommendedPresetRef === undefined
    ? target.mcpBinding.recommendedPresetRef
    : input.recommendedPresetRef.trim() || undefined
  const nextOwnership = input.ownershipScope === undefined
    ? (target.mcpBinding.ownershipScope ?? 'personal')
    : parseOwnershipScope(input.ownershipScope)
  if (nextOwnership === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const nextRange = input.sourceRange === undefined
    ? target.mcpBinding.sourceRange
    : parseExternalSourceRange(input.sourceRange)
  if (input.sourceRange !== undefined && nextRange === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()
  const updatedBinding: McpKnowledgeBinding = {
    mcpServerName: nextServer,
    usageProtocol: nextProtocol,
    unavailableFallbackText: nextFallback,
    ...(nextPreset === undefined ? {} : { recommendedPresetRef: nextPreset.slice(0, 64) }),
    ownershipScope: nextOwnership,
    ...(nextRange === undefined || nextRange === null ? {} : { sourceRange: nextRange }),
    ...(target.mcpBinding.connectorRemoved === true && nextServer === target.mcpBinding.mcpServerName ? { connectorRemoved: true } : {}),
  }
  try {
    const nextBases = bases.map((b) => (
      b.baseId === input.baseId
        ? { ...b, name: nextName, mcpBinding: updatedBinding, updatedAt: savedAt }
        : b
    ))
    writeKnowledgeBases(root, nextBases)
    return { state: 'saved', baseId: input.baseId, savedAt }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

/** MKB-06: mark any MCP knowledge base linked to a deleted connector as `connectorRemoved: true`. */
export function deleteKnowledgeBaseBinding(root: string, mcpServerName: string): readonly string[] {
  const wantedKey = normalizeServerKey(mcpServerName)
  if (wantedKey === '') return []
  const bases = readKnowledgeBaseRecords(root)
  if (bases === null) return []
  const savedAt = new Date().toISOString()
  const affectedIds: string[] = []
  const nextBases = bases.map((b) => {
    if (b.kind !== 'mcp' || b.mcpBinding === undefined) return b
    if (normalizeServerKey(b.mcpBinding.mcpServerName) !== wantedKey) return b
    affectedIds.push(b.baseId)
    return {
      ...b,
      mcpBinding: {
        ...b.mcpBinding,
        connectorRemoved: true,
        connectorRemovedReason: 'connector-removed',
        connectorRemovedAt: savedAt,
      },
      updatedAt: savedAt,
    }
  })
  if (affectedIds.length === 0) return []
  try {
    writeKnowledgeBases(root, nextBases)
    return affectedIds
  } catch {
    return []
  }
}

/** AP-T02 (ADR-0687 D3): idempotent 6-layer `ownershipScope` knowledge-base upsert for Store V2 AccessPlan. */
export function upsertAccessPlanKnowledgeBase(root: string, input: {
  readonly planCode: string
  readonly slug: string
  readonly version: string
  readonly name: string
  readonly ownershipScope: AccessPlanOwnershipScopeInput
  readonly kind?: 'local' | 'mcp'
  readonly mcpBinding?: McpKnowledgeBinding
  readonly entries?: readonly { readonly title: string; readonly content: string; readonly sourceRef?: string }[]
}): { readonly state: 'saved'; readonly baseId: string; readonly ownershipScope: KnowledgeOwnershipScope; readonly reused: boolean; readonly savedAt: string }
  | { readonly state: 'unavailable'; readonly reason: 'knowledge-store-unavailable' } {
  const ownershipScope = normalizeKnowledgeOwnershipScope(input.ownershipScope)
  const slug = input.slug.trim()
  const version = input.version.trim()
  if (ownershipScope === null || !ACCESS_PLAN_CODE_RE.test(input.planCode) || slug === '' || version === '') {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
  const existing = readKnowledgeBaseRecords(root)
  if (existing === null) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const matched = existing.find((b) => (
    b.accessPlanSource?.slug === slug
    && b.accessPlanSource.version === version
    && (b.ownershipScope ?? b.mcpBinding?.ownershipScope) === ownershipScope
  ))
  if (matched !== undefined) {
    return { state: 'saved', baseId: matched.baseId, ownershipScope, reused: true, savedAt: matched.updatedAt }
  }
  const baseId = `kb-ap-${slug.replace(/[^A-Za-z0-9._-]/gu, '-').slice(0, 48)}`
  if (!SAFE_BASE_ID.test(baseId)) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const savedAt = new Date().toISOString()
  const kind = input.kind ?? 'local'
  const mcpBinding = kind === 'mcp' && input.mcpBinding !== undefined ? { ...input.mcpBinding, ownershipScope } : undefined
  if (kind === 'mcp' && mcpBinding === undefined) return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  const baseDir = join(root, 'knowledge', 'bases', baseId)
  const record: KnowledgeBaseRecord = {
    baseId, name: input.name.trim() || slug, kind, scope: 'user', workspaceRefs: [],
    documentCount: 0, updatedAt: savedAt, ownershipScope,
    accessPlanSource: { planCode: input.planCode, slug, version },
    ...(mcpBinding === undefined ? {} : { mcpBinding }),
  }
  try {
    mkdirSync(baseDir, { recursive: true, mode: 0o700 })
    const filtered = existing.filter((b) => b.baseId !== baseId)
    writeKnowledgeBases(root, [...filtered, record])
    if (kind === 'local' && input.entries !== undefined && input.entries.length > 0) {
      const appended = appendKnowledgeEntries(root, baseId, input.entries)
      if (appended.state !== 'saved') return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
    }
    return { state: 'saved', baseId, ownershipScope, reused: false, savedAt }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}
