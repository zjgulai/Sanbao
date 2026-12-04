/**
 * A05 + A20: Permission-filtered local recall index over memory items, knowledge entries
 * (both user-scoped and caller-workspace-authorized bases), and current knowledge-graph facts.
 *
 * Security & performance invariants:
 * - Caller-scoped filtering (any2skill Ch3 R2): workspace-scoped knowledge bases are indexed under
 *   `ws:<workspaceId>` scope keys and ONLY queried when the caller supplies a main-verified
 *   `activeWorkspaceRef`; when `activeWorkspaceRef` is null/absent, only `'global'` rows match.
 * - Citation switch (Figma 帧 39–42): bases or entries with `citationEnabled === false` are never
 *   indexed or recalled.
 * - Incremental stat signature: checks file `(size, mtimeMs)` signatures first so unchanged
 *   corpora skip full JSON parsing and SHA-256 re-hashing on every message send.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { MEMORY_CATEGORY_LABELS } from '../../appservice/contracts.js'
import { readKnowledgeGraphProjection } from '../knowledge/graph-store.js'
import {
  incrementKnowledgeCitationCounts,
  knowledgeBasesIndexPath,
  knowledgeNotebookPath,
  readKnowledgeBases,
  readKnowledgeEntries,
} from '../knowledge/knowledge-store.js'
import { memoryItemsPath, readMemoryStore } from './memory-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const RECALL_TOP_K = 5
export const RECALL_BODY_LIMIT = 160
const RECALL_TERM_LIMIT = 12
const INDEX_SCHEMA_VERSION = '2'

export interface MemoryRecallHit {
  readonly kind: 'memory' | 'knowledge'
  readonly ref: string
  readonly label: string
  readonly body: string
  readonly at: string
}

export type MemoryRecallRead =
  | { readonly state: 'ok'; readonly hits: readonly MemoryRecallHit[] }
  | { readonly state: 'unavailable' }

export interface RecallOptions {
  /** A20: verified active workspace id; null/undefined fails closed for workspace-scoped bases. */
  readonly activeWorkspaceRef?: string | null
  /** A20: when true, do not increment entry citationCount (used for dry-run previews). */
  readonly skipCitationIncrement?: boolean
}

export function recallIndexPath(root: string): string {
  return join(root, 'memory', 'recall.sqlite')
}

export function forgetRecallIndex(root: string): void {
  try { rmSync(recallIndexPath(root), { force: true }) } catch { /* nothing to forget */ }
}

const CJK_RUN = /[㐀-䶿一-鿿豈-﫿]+/gu
const ASCII_WORD = /[a-z0-9][a-z0-9_-]*/gu

function recallTerms(text: string): string[] {
  const lower = text.toLowerCase()
  const terms = new Set<string>()
  for (const run of lower.match(CJK_RUN) ?? []) {
    if (run.length === 1) terms.add(run)
    for (let i = 0; i + 1 < run.length; i += 1) terms.add(run.slice(i, i + 2))
  }
  for (const word of lower.match(ASCII_WORD) ?? []) {
    if (word.length >= 2) terms.add(word)
  }
  return [...terms]
}

interface RecallRow extends MemoryRecallHit {
  readonly tokens: string
  readonly scopeKey: string
  readonly baseId: string
}

function statPart(filePath: string): string {
  try {
    const st = statSync(filePath)
    return `${filePath}:${String(st.size)}:${String(Math.trunc(st.mtimeMs))}`
  } catch {
    return `${filePath}:absent`
  }
}

/** Cheap stat signature across all recall source files so unchanged corpora skip JSON parsing. */
function computeCorpusStatSignature(root: string): string {
  const parts = [
    statPart(memoryItemsPath(root)),
    statPart(knowledgeBasesIndexPath(root)),
    statPart(join(root, DATA_FILES.knowledgeGraphEntities)),
  ]
  const bases = readKnowledgeBases(root)
  if (bases.state === 'read') {
    for (const base of bases.bases) {
      parts.push(`${base.baseId}:${String(base.citationEnabled !== false)}:${statPart(knowledgeNotebookPath(root, base.baseId))}`)
    }
  }
  return createHash('sha256').update(parts.join('|')).digest('hex')
}

function collectRows(root: string): RecallRow[] {
  const rows: RecallRow[] = []
  const memory = readMemoryStore(root)
  if (memory.state === 'read') {
    for (const item of memory.items) {
      rows.push({
        kind: 'memory',
        ref: item.memoryId,
        label: MEMORY_CATEGORY_LABELS[item.category],
        body: item.content,
        at: item.updatedAt,
        tokens: recallTerms(item.content).join(' '),
        scopeKey: 'global',
        baseId: '',
      })
    }
  }
  const bases = readKnowledgeBases(root)
  if (bases.state === 'read') {
    for (const base of bases.bases) {
      if (base.citationEnabled === false) continue
      const entries = readKnowledgeEntries(root, base.baseId)
      if (entries === null) continue
      const scopeKeys = base.scope === 'user'
        ? ['global']
        : base.workspaceRefs.filter((ws) => ws.trim() !== '').map((ws) => `ws:${ws}`)
      if (scopeKeys.length === 0) continue
      for (const entry of entries) {
        if (entry.citationEnabled === false) continue
        const tokens = recallTerms(`${base.name} ${entry.title} ${entry.content}`).join(' ')
        for (const scopeKey of scopeKeys) {
          rows.push({
            kind: 'knowledge',
            ref: entry.entryId,
            label: base.name,
            body: entry.content,
            at: entry.createdAt,
            tokens,
            scopeKey,
            baseId: base.baseId,
          })
        }
      }
    }
  }
  // A20: include active knowledge-graph business entity facts (`status === 'current'`).
  const graph = readKnowledgeGraphProjection(root)
  if (graph !== undefined && !('state' in graph)) {
    for (const entity of graph.entities) {
      if (entity.status !== 'current') continue
      const activeFacts = entity.facts.filter((f) => f.status === 'current').map((f) => f.text).join('；')
      const body = [entity.summary, activeFacts].filter((p): p is string => Boolean(p && p.trim() !== '')).join(' · ')
      if (body === '') continue
      rows.push({
        kind: 'knowledge',
        ref: entity.entityId,
        label: `图谱·${entity.title}`,
        body,
        at: entity.updatedAt,
        tokens: recallTerms(`${entity.title} ${body}`).join(' '),
        scopeKey: 'global',
        baseId: '',
      })
    }
  }
  return rows
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS recall_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE VIRTUAL TABLE IF NOT EXISTS recall USING fts5(
    tokens,
    kind UNINDEXED,
    ref UNINDEXED,
    label UNINDEXED,
    body UNINDEXED,
    at UNINDEXED,
    scope_key UNINDEXED,
    base_id UNINDEXED
  )`,
]

const runSql = (db: DatabaseSync, sql: string): void => { db.prepare(sql).run() }

function openIndex(file: string): DatabaseSync | null {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let db: DatabaseSync | null = null
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      db = new DatabaseSync(file)
      for (const sql of SCHEMA) runSql(db, sql)
      const schemaVer = db.prepare('SELECT v FROM recall_meta WHERE k = ?').get('schema_version') as { v?: string } | undefined
      if (schemaVer?.v !== undefined && schemaVer.v !== INDEX_SCHEMA_VERSION) {
        db.close()
        db = null
        rmSync(file, { force: true })
        continue
      }
      chmodSync(file, 0o600)
      return db
    } catch {
      try { db?.close() } catch { /* already unusable */ }
      try { rmSync(file, { force: true }) } catch { /* rebuild below */ }
    }
  }
  return null
}

function rebuild(db: DatabaseSync, rows: readonly RecallRow[], digest: string, statSig: string): void {
  runSql(db, 'BEGIN IMMEDIATE')
  try {
    runSql(db, 'DELETE FROM recall')
    const insert = db.prepare('INSERT INTO recall (tokens, kind, ref, label, body, at, scope_key, base_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    for (const row of rows) {
      insert.run(row.tokens, row.kind, row.ref, row.label, row.body, row.at, row.scopeKey, row.baseId)
    }
    const metaUpsert = db.prepare('INSERT OR REPLACE INTO recall_meta (k, v) VALUES (?, ?)')
    metaUpsert.run('schema_version', INDEX_SCHEMA_VERSION)
    metaUpsert.run('digest', digest)
    metaUpsert.run('stat_sig', statSig)
    runSql(db, 'COMMIT')
  } catch (error) {
    try { runSql(db, 'ROLLBACK') } catch { /* transaction already gone */ }
    throw error
  }
}

export function recallMemory(root: string, query: string, limit = RECALL_TOP_K, options?: RecallOptions): MemoryRecallRead {
  const terms = recallTerms(query)
  if (terms.length === 0) return { state: 'ok', hits: [] }

  const indexFile = recallIndexPath(root)
  const statSig = computeCorpusStatSignature(root)

  // Fast path when index already exists and file stats are unchanged; otherwise collect & verify digest.
  let db: DatabaseSync | null = null
  if (existsSync(indexFile)) {
    db = openIndex(indexFile)
    if (db !== null) {
      try {
        const storedStat = db.prepare('SELECT v FROM recall_meta WHERE k = ?').get('stat_sig') as { v?: string } | undefined
        if (storedStat?.v !== statSig) {
          const rows = collectRows(root)
          if (rows.length === 0) {
            db.close()
            forgetRecallIndex(root)
            return { state: 'ok', hits: [] }
          }
          const digest = createHash('sha256').update(JSON.stringify(rows.map((r) => [r.scopeKey, r.kind, r.ref, r.label, r.body]))).digest('hex')
          const storedDigest = db.prepare('SELECT v FROM recall_meta WHERE k = ?').get('digest') as { v?: string } | undefined
          if (storedDigest?.v !== digest) rebuild(db, rows, digest, statSig)
          else db.prepare('INSERT OR REPLACE INTO recall_meta (k, v) VALUES (?, ?)').run('stat_sig', statSig)
        }
      } catch {
        try { db.close() } catch { /* ignore */ }
        db = null
      }
    }
  }

  if (db === null) {
    const rows = collectRows(root)
    if (rows.length === 0) {
      forgetRecallIndex(root)
      return { state: 'ok', hits: [] }
    }
    db = openIndex(indexFile)
    if (db === null) return { state: 'unavailable' }
    try {
      const digest = createHash('sha256').update(JSON.stringify(rows.map((r) => [r.scopeKey, r.kind, r.ref, r.label, r.body]))).digest('hex')
      rebuild(db, rows, digest, statSig)
    } catch {
      try { db.close() } catch { /* ignore */ }
      return { state: 'unavailable' }
    }
  }

  try {
    const ascii = terms.filter((term) => /^[a-z0-9]/u.test(term))
    const cjk = terms.filter((term) => !/^[a-z0-9]/u.test(term))
    const match = [...ascii.slice(0, 4), ...cjk].slice(0, RECALL_TERM_LIMIT)
      .map((term) => `"${term.replaceAll('"', '""')}"`).join(' OR ')

    const wsRef = typeof options?.activeWorkspaceRef === 'string' && options.activeWorkspaceRef.trim() !== ''
      ? `ws:${options.activeWorkspaceRef.trim()}`
      : null

    const rawRows = (wsRef === null
      ? db.prepare('SELECT kind, ref, label, body, at, base_id FROM recall WHERE tokens MATCH ? AND scope_key = ? ORDER BY rank LIMIT ?')
          .all(match, 'global', limit * 2)
      : db.prepare('SELECT kind, ref, label, body, at, base_id FROM recall WHERE tokens MATCH ? AND (scope_key = ? OR scope_key = ?) ORDER BY rank LIMIT ?')
          .all(match, 'global', wsRef, limit * 2)) as Array<Record<string, unknown>>

    const seenRefs = new Set<string>()
    const hits: MemoryRecallHit[] = []
    const citedEntries: { baseId: string; entryId: string }[] = []
    for (const row of rawRows) {
      const ref = String(row.ref)
      if (seenRefs.has(ref)) continue
      seenRefs.add(ref)
      const kind = row.kind === 'knowledge' ? 'knowledge' as const : 'memory' as const
      const baseId = typeof row.base_id === 'string' ? row.base_id : ''
      if (kind === 'knowledge' && baseId !== '') {
        citedEntries.push({ baseId, entryId: ref })
      }
      hits.push({
        kind,
        ref,
        label: String(row.label),
        body: String(row.body),
        at: String(row.at),
      })
      if (hits.length >= limit) break
    }

    if (citedEntries.length > 0 && options?.skipCitationIncrement !== true) {
      incrementKnowledgeCitationCounts(root, citedEntries)
      const nextStatSig = computeCorpusStatSignature(root)
      db.prepare('INSERT OR REPLACE INTO recall_meta (k, v) VALUES (?, ?)').run('stat_sig', nextStatSig)
    }

    return { state: 'ok', hits }
  } catch {
    return { state: 'unavailable' }
  } finally {
    db.close()
  }
}

function flatLine(text: string): string {
  const flat = text.replaceAll('【', '[').replaceAll('】', ']').replace(/\s+/gu, ' ').trim()
  return flat.length <= RECALL_BODY_LIMIT ? flat : `${flat.slice(0, RECALL_BODY_LIMIT)}…`
}

export function recallPromptLines(hits: readonly MemoryRecallHit[]): string[] {
  if (hits.length === 0) return []
  const parts = hits.map((hit) => `${hit.label}：${flatLine(hit.body)}`)
  return [`【记忆召回 ${String(hits.length)} 条（可在 设置 › 记忆 关闭）：${parts.join('；')}】`]
}
