/**
 * Disposable, disk-rebuildable FTS5 derived recall database (`SAGE-W2-01`, `ADR-0667`).
 *
 * Lives at `$SAGE_ROOT/data/recall/recall-index-v1.sqlite3` (`0700` dir, `0600` file).
 * `rebuildRecallIndexFromDisk` walks non-symlink regular files under `$SAGE_ROOT/knowledge/`
 * and `$SAGE_ROOT/matters/` (`artifacts/` & `inbox/`), recomputes `sha256Hex`, and 100%
 * reconstructs `recall_documents` + `recall_fts` even after `.sqlite3` deletion.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { isRecord } from '../base/record.js'
import { safeJsonParse } from '../base/safe-json.js'
import { sha256Hex } from '../profile/digest.js'
import { isUnderRoot } from '../profile/root-identity.js'
import { DATA_FILES } from './data-files.js'

export const RECALL_INDEX_DB_FILENAME = basename(DATA_FILES.recallIndexSqliteDatabase)
export const RECALL_INDEX_RELATIVE_DIR = dirname(DATA_FILES.recallIndexSqliteDatabase)
const MAX_INDEXABLE_TEXT_BYTES = 4 * 1024 * 1024

export interface RecallDocumentRecord {
  readonly docId: string
  readonly baseId: string | null
  readonly matterId: string | null
  readonly skuCode: string | null
  readonly market: string | null
  readonly expertId: string | null
  readonly title: string
  readonly relPath: string
  readonly fileSha256: string
  readonly byteSize: number
  readonly thumbnailRelPath: string | null
  readonly indexedAt: string
}

export interface RecallDocumentInput {
  readonly docId: string
  readonly baseId?: string | null
  readonly matterId?: string | null
  readonly skuCode?: string | null
  readonly market?: string | null
  readonly expertId?: string | null
  readonly title: string
  readonly relPath: string
  readonly fileSha256: string
  readonly byteSize: number
  readonly bodyText: string
  readonly thumbnailRelPath?: string | null
  readonly indexedAt?: string
}

export interface RecallSearchInput {
  readonly query: string
  readonly matterId?: string
  readonly skuCode?: string
  readonly market?: string
  readonly expertId?: string
  readonly limit?: number
}

export interface RecallSearchCitation extends Omit<RecallDocumentRecord, 'byteSize' | 'indexedAt'> {
  readonly snippet: string
  readonly rankScore: number
}

export interface RecallIndexSqlite {
  readonly dbPath: string
  upsertDocument(input: RecallDocumentInput): RecallDocumentRecord
  getDocument(docId: string): RecallDocumentRecord | null
  listDocuments(filter?: { readonly baseId?: string; readonly matterId?: string }): readonly RecallDocumentRecord[]
  removeDocument(docId: string): boolean
  setThumbnailRelPath(docId: string, thumbnailRelPath: string): boolean
  countDocuments(filter?: { readonly baseId?: string; readonly matterId?: string }): number
  searchRecallIndex(input: RecallSearchInput): readonly RecallSearchCitation[]
  rebuildFromDisk(): { readonly rebuiltCount: number; readonly dbPath: string }
  close(): void
}

function buildCjkFtsTokens(text: string): string {
  const grams: string[] = []
  for (const match of text.matchAll(/[\p{Script=Han}]{2,}/gu)) {
    const chars = [...match[0]]
    for (let i = 0; i < chars.length; i += 1) {
      grams.push(chars[i]!)
      if (i + 1 < chars.length) grams.push(`${chars[i]!}${chars[i + 1]!}`)
    }
  }
  return grams.length === 0 ? text : `${text}\n${grams.join(' ')}`
}

function buildFtsMatchExpression(rawQuery: string): string | null {
  const tokens: string[] = []
  for (const piece of rawQuery.trim().split(/\s+/u)) {
    if (piece === '') continue
    if (/^[\p{Script=Han}]+$/u.test(piece)) {
      const chars = [...piece]
      if (chars.length === 1) tokens.push(`"${chars[0]!}"`)
      else for (let i = 0; i + 1 < chars.length; i += 1) tokens.push(`"${chars[i]!}${chars[i + 1]!}"`)
    } else {
      tokens.push(`"${piece.replace(/"/gu, '""')}"`)
    }
  }
  return tokens.length === 0 ? null : tokens.join(' AND ')
}

function resolveRecallDbPath(sageRoot: string): { readonly canonicalRoot: string; readonly dbPath: string } {
  if (typeof sageRoot !== 'string' || sageRoot === '' || !isAbsolute(sageRoot)) {
    throw new Error(`recall-index: sageRoot must be absolute: ${String(sageRoot)}`)
  }
  const rootStat = lstatSync(sageRoot)
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`recall-index: unsafe sageRoot: ${sageRoot}`)
  const canonicalRoot = realpathSync.native(sageRoot)
  const dir = join(canonicalRoot, RECALL_INDEX_RELATIVE_DIR)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const canonicalDir = realpathSync.native(dir)
  if (!isUnderRoot(canonicalDir, canonicalRoot)) throw new Error(`recall-index: escaped canonicalRoot: ${dir}`)
  const dbPath = join(canonicalDir, RECALL_INDEX_DB_FILENAME)
  if (existsSync(dbPath)) {
    const st = lstatSync(dbPath)
    if (st.isSymbolicLink() || !st.isFile()) throw new Error(`recall-index: unsafe db file: ${dbPath}`)
  }
  return { canonicalRoot, dbPath }
}

function initRecallDb(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath)
  chmodSync(dbPath, 0o600)
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = 1;
    PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;
    CREATE TABLE IF NOT EXISTS recall_documents (
      doc_id TEXT PRIMARY KEY, base_id TEXT, matter_id TEXT, sku_code TEXT, market TEXT,
      expert_id TEXT, title TEXT NOT NULL, rel_path TEXT NOT NULL, file_sha256 TEXT NOT NULL,
      byte_size INTEGER NOT NULL, thumbnail_rel_path TEXT, indexed_at TEXT NOT NULL
    ) STRICT;
    CREATE VIRTUAL TABLE IF NOT EXISTS recall_fts USING fts5(
      doc_id UNINDEXED, matter_id, sku_code, market, expert_id, title, body_text, tokenize = 'unicode61'
    );
    CREATE INDEX IF NOT EXISTS idx_recall_docs_facets ON recall_documents (matter_id, sku_code, market, expert_id);
    CREATE INDEX IF NOT EXISTS idx_recall_docs_base ON recall_documents (base_id);
  `)
  chmodSync(dbPath, 0o600)
  return db
}

function mapDocRow(r: Record<string, unknown>): RecallDocumentRecord {
  return {
    docId: String(r.doc_id),
    baseId: r.base_id === null ? null : String(r.base_id),
    matterId: r.matter_id === null ? null : String(r.matter_id),
    skuCode: r.sku_code === null ? null : String(r.sku_code),
    market: r.market === null ? null : String(r.market),
    expertId: r.expert_id === null ? null : String(r.expert_id),
    title: String(r.title),
    relPath: String(r.rel_path),
    fileSha256: String(r.file_sha256),
    byteSize: Number(r.byte_size),
    thumbnailRelPath: r.thumbnail_rel_path === null ? null : String(r.thumbnail_rel_path),
    indexedAt: String(r.indexed_at),
  }
}

function collectRebuildInputs(canonicalRoot: string): RecallDocumentInput[] {
  const discovered: RecallDocumentInput[] = []
  const skipKnowledgeJson = new Set([
    'index.json', 'artifact-lineage.json', 'expert-bindings.json', 'graph-edges.json', 'graph-entities.json',
  ])
  const walk = (absDir: string, scope: 'knowledge' | 'matters'): void => {
    if (!existsSync(absDir)) return
    const dirStat = lstatSync(absDir)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name.endsWith('.tmp') || entry.name.includes('.corrupt-')) continue
      const fullPath = join(absDir, entry.name)
      const st = lstatSync(fullPath)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) { walk(fullPath, scope); continue }
      if (!st.isFile() || entry.name.endsWith('.meta.json')) continue
      const relPath = relative(canonicalRoot, fullPath).split('\\').join('/')
      const segs = relPath.split('/')
      if (scope === 'knowledge' && skipKnowledgeJson.has(entry.name)) continue
      if (scope === 'matters' && !segs.includes('artifacts') && !segs.includes('inbox')) continue

      const rawBytes = readFileSync(fullPath)
      const fileSha256 = sha256Hex(rawBytes)
      const baseId = scope === 'knowledge'
        ? (segs[1] === 'bases' && segs.length >= 4 ? segs[2]! : (segs.length >= 3 ? segs[1]! : null))
        : null
      const matterId = scope === 'matters' && segs.length >= 4 && segs[1] !== 'artifacts' && segs[1] !== 'inbox'
        ? segs[1]! : null

      let skuCode: string | null = null
      let market: string | null = null
      let expertId: string | null = null
      let title = basename(entry.name)
      const metaSidecar = `${fullPath}.meta.json`
      if (existsSync(metaSidecar) && !lstatSync(metaSidecar).isSymbolicLink()) {
        const meta = safeJsonParse<Record<string, unknown>>(readFileSync(metaSidecar, 'utf8'))
        if (meta.ok && isRecord(meta.value)) {
          if (typeof meta.value.skuCode === 'string') skuCode = meta.value.skuCode
          if (typeof meta.value.market === 'string') market = meta.value.market
          if (typeof meta.value.expertId === 'string') expertId = meta.value.expertId
          if (typeof meta.value.title === 'string' && meta.value.title !== '') title = meta.value.title
        }
      }

      const textBody = rawBytes.byteLength <= MAX_INDEXABLE_TEXT_BYTES ? rawBytes.toString('utf8') : ''
      if (scope === 'knowledge' && entry.name === 'notebook.json') {
        const nb = safeJsonParse<Record<string, unknown>>(textBody)
        if (nb.ok && isRecord(nb.value) && Array.isArray(nb.value.entries)) {
          for (const item of nb.value.entries) {
            if (!isRecord(item) || typeof item.entryId !== 'string') continue
            discovered.push({
              docId: `nb:${String(item.baseId ?? baseId ?? 'kb')}:${item.entryId}`,
              baseId: typeof item.baseId === 'string' ? item.baseId : baseId,
              matterId, skuCode, market, expertId,
              title: typeof item.title === 'string' ? item.title : title,
              relPath, fileSha256, byteSize: rawBytes.byteLength,
              bodyText: typeof item.content === 'string' ? item.content : '',
            })
          }
          continue
        }
      }
      discovered.push({
        docId: `disk:${relPath}`, baseId, matterId, skuCode, market, expertId,
        title, relPath, fileSha256, byteSize: rawBytes.byteLength, bodyText: textBody,
      })
    }
  }
  walk(join(canonicalRoot, 'knowledge'), 'knowledge')
  walk(join(canonicalRoot, 'matters'), 'matters')
  return discovered
}

export function openRecallIndexSqlite(options: { readonly sageRoot: string }): RecallIndexSqlite {
  const { canonicalRoot, dbPath } = resolveRecallDbPath(options.sageRoot)
  let db = initRecallDb(dbPath)
  let currentIno = lstatSync(dbPath).ino

  const ensureLiveDb = (): DatabaseSync => {
    try {
      const st = lstatSync(dbPath)
      if (!st.isSymbolicLink() && st.isFile() && st.ino === currentIno) return db
    } catch { /* deleted from disk; recreate below */ }
    try { db.close() } catch {}
    db = initRecallDb(dbPath)
    currentIno = lstatSync(dbPath).ino
    return db
  }

  const upsertIntoDb = (conn: DatabaseSync, input: RecallDocumentInput): RecallDocumentRecord => {
    const rec: RecallDocumentRecord = {
      docId: input.docId,
      baseId: input.baseId ?? null,
      matterId: input.matterId ?? null,
      skuCode: input.skuCode ?? null,
      market: input.market ?? null,
      expertId: input.expertId ?? null,
      title: input.title,
      relPath: input.relPath,
      fileSha256: input.fileSha256.toLowerCase(),
      byteSize: Math.max(0, Math.trunc(input.byteSize)),
      thumbnailRelPath: input.thumbnailRelPath ?? null,
      indexedAt: input.indexedAt ?? new Date().toISOString(),
    }
    conn.prepare(`
      INSERT OR REPLACE INTO recall_documents (
        doc_id, base_id, matter_id, sku_code, market, expert_id,
        title, rel_path, file_sha256, byte_size, thumbnail_rel_path, indexed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      rec.docId, rec.baseId, rec.matterId, rec.skuCode, rec.market, rec.expertId,
      rec.title, rec.relPath, rec.fileSha256, rec.byteSize, rec.thumbnailRelPath, rec.indexedAt,
    )
    conn.prepare('DELETE FROM recall_fts WHERE doc_id = ?').run(rec.docId)
    conn.prepare(
      'INSERT INTO recall_fts (doc_id, matter_id, sku_code, market, expert_id, title, body_text) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      rec.docId, rec.matterId ?? '', rec.skuCode ?? '', rec.market ?? '', rec.expertId ?? '',
      buildCjkFtsTokens(rec.title), buildCjkFtsTokens(input.bodyText),
    )
    return rec
  }

  return {
    dbPath,
    upsertDocument: (input) => upsertIntoDb(ensureLiveDb(), input),
    getDocument(docId) {
      const row = ensureLiveDb().prepare('SELECT * FROM recall_documents WHERE doc_id = ?').get(docId) as Record<string, unknown> | undefined
      return row === undefined ? null : mapDocRow(row)
    },
    listDocuments(filter) {
      const clauses: string[] = []
      const params: string[] = []
      if (filter?.baseId !== undefined) { clauses.push('base_id = ?'); params.push(filter.baseId) }
      if (filter?.matterId !== undefined) { clauses.push('matter_id = ?'); params.push(filter.matterId) }
      const where = clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`
      const rows = ensureLiveDb().prepare(`SELECT * FROM recall_documents ${where} ORDER BY doc_id ASC`).all(...params) as Array<Record<string, unknown>>
      return rows.map(mapDocRow)
    },
    removeDocument(docId) {
      const conn = ensureLiveDb()
      conn.prepare('DELETE FROM recall_fts WHERE doc_id = ?').run(docId)
      return Number(conn.prepare('DELETE FROM recall_documents WHERE doc_id = ?').run(docId).changes) > 0
    },
    setThumbnailRelPath(docId, thumbnailRelPath) {
      return Number(
        ensureLiveDb().prepare('UPDATE recall_documents SET thumbnail_rel_path = ? WHERE doc_id = ?').run(thumbnailRelPath, docId).changes,
      ) > 0
    },
    countDocuments(filter) {
      return this.listDocuments(filter).length
    },
    searchRecallIndex(input) {
      const ftsExpr = buildFtsMatchExpression(input.query)
      if (ftsExpr === null) return []
      const clauses = ['recall_fts MATCH ?']
      const params: Array<string | number> = [ftsExpr]
      if (input.matterId !== undefined) { clauses.push('d.matter_id = ?'); params.push(input.matterId) }
      if (input.skuCode !== undefined) { clauses.push('d.sku_code = ?'); params.push(input.skuCode) }
      if (input.market !== undefined) { clauses.push('d.market = ?'); params.push(input.market) }
      if (input.expertId !== undefined) { clauses.push('d.expert_id = ?'); params.push(input.expertId) }
      const limit = Math.max(1, Math.min(100, Math.trunc(input.limit ?? 20)))
      const rows = ensureLiveDb().prepare(`
        SELECT d.*, bm25(recall_fts) AS bm25_score, snippet(recall_fts, 6, '[', ']', '...', 18) AS fts_snippet
        FROM recall_fts JOIN recall_documents d ON d.doc_id = recall_fts.doc_id
        WHERE ${clauses.join(' AND ')} ORDER BY bm25_score ASC, d.doc_id ASC LIMIT ?
      `).all(...params, limit) as Array<Record<string, unknown>>
      return rows.map((r) => {
        const doc = mapDocRow(r)
        return {
          docId: doc.docId, baseId: doc.baseId, matterId: doc.matterId, skuCode: doc.skuCode,
          market: doc.market, expertId: doc.expertId, title: doc.title, relPath: doc.relPath,
          fileSha256: doc.fileSha256, thumbnailRelPath: doc.thumbnailRelPath,
          snippet: String(r.fts_snippet ?? '').split('\n')[0] ?? doc.title,
          rankScore: -Number(r.bm25_score ?? 0),
        }
      })
    },
    rebuildFromDisk() {
      const conn = ensureLiveDb()
      const docs = collectRebuildInputs(canonicalRoot)
      conn.exec('BEGIN IMMEDIATE;')
      try {
        conn.exec('DELETE FROM recall_fts; DELETE FROM recall_documents;')
        for (const doc of docs) upsertIntoDb(conn, doc)
        conn.exec('COMMIT;')
      } catch (err) {
        try { conn.exec('ROLLBACK;') } catch {}
        throw err
      }
      return { rebuiltCount: docs.length, dbPath }
    },
    close: () => db.close(),
  }
}

export function rebuildRecallIndexFromDisk(options: {
  readonly sageRoot: string
}): { readonly rebuiltCount: number; readonly dbPath: string } {
  const store = openRecallIndexSqlite({ sageRoot: options.sageRoot })
  try { return store.rebuildFromDisk() } finally { store.close() }
}
