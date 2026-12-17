import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'

import { createSealedCredentialStore } from '../src/main/authority/sealed-credential-store.js'
import { createKnowledgeBase, appendKnowledgeEntry } from '../src/main/knowledge/knowledge-store.js'
import { parseDocumentBuffer } from '../src/main/knowledge/document-parser.js'
import { registerSavedEmbeddingFallback, resolveRuntimeEmbeddingClient } from '../src/main/knowledge/embedding-client.js'
import { readEmbeddingConfigView, resolveSavedEmbeddingRuntimeConfig, setActiveEmbeddingContext, updateEmbeddingConfig } from '../src/main/knowledge/embedding-config-store.js'
import { extractAndUpsertKnowledgeGraphFromText, readGraphStore } from '../src/main/knowledge/graph-store.js'
import { resolveSessionKnowledgeInjection } from '../src/main/knowledge/session-kb-context.js'
import { recallIndexPath, recallMemory, upsertRecallVectors } from '../src/main/memory/memory-recall.js'
import { promoteRulesToWorkspaceMemoryMd, readWorkspaceMemoryMd } from '../src/main/memory/workspace-memory-md.js'
import { buildCommercePromptEnrichment } from '../src/main/commerce/commerce-session-bridge.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  registerSavedEmbeddingFallback(null)
  setActiveEmbeddingContext(null)
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

function makeTestCipher() {
  const key = randomBytes(32)
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), enc])
    },
    decryptString: (blob: Buffer) => {
      const iv = blob.subarray(0, 12)
      const tag = blob.subarray(12, 28)
      const data = blob.subarray(28)
      const decipher = createDecipheriv('aes-256-gcm', key, iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
    },
  }
}

describe('Group B2: Embedding settings store, Office parsers (.pptx/.doc/.xls), hybrid KB recall, KG auto-extract & workspace MEMORY.md', () => {
  it('persists Embedding config cleanly while sealing API key and connecting resolveRuntimeEmbeddingClient fallback', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-b2-embed-'))
    tempDirs.push(dir)
    const root = join(dir, 'root')
    ensureSageDirectoriesSync(resolveSagePaths({ home: join(dir, 'home'), platform: 'darwin', root }))

    const sealedStore = createSealedCredentialStore({ sageRoot: root, cipher: makeTestCipher() })
    setActiveEmbeddingContext({ sageRoot: root, sealedStore })
    registerSavedEmbeddingFallback(resolveSavedEmbeddingRuntimeConfig)

    const saved = updateEmbeddingConfig(root, {
      enabled: true,
      baseUrl: 'https://api.example.com/v1',
      model: 'text-embedding-3-large',
      apiKey: 'sk-embed-secret-xyz987',
    }, sealedStore)
    expect(saved.ok).toBe(true)
    if (!saved.ok) throw new Error('failed save')
    expect(saved.config).toMatchObject({
      enabled: true,
      baseUrl: 'https://api.example.com/v1',
      model: 'text-embedding-3-large',
      hasApiKey: true,
    })
    expect(readEmbeddingConfigView(root, sealedStore).hasApiKey).toBe(true)
    expect(readFileSync(join(root, 'preferences', 'embedding-config.json'), 'utf8')).not.toContain('sk-embed-secret-xyz987')

    const client = resolveRuntimeEmbeddingClient({}, undefined, root)
    expect(client?.model).toBe('text-embedding-3-large')
    expect(resolveRuntimeEmbeddingClient({ SAGE_EMBEDDING_BASE_URL: 'http://localhost:11434/v1', SAGE_EMBEDDING_MODEL: 'nomic-embed-text' })?.model).toBe('nomic-embed-text')
  })

  it('parses .pptx XML slides, SpreadsheetML/HTML .xls tables, and binary OLE2 .doc/.xls text runs', async () => {
    const pptxBuf = Buffer.from(zipSync({
      'ppt/slides/slide2.xml': strToU8('<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Second Slide KPI</a:t></a:r></a:p></p:sld>'),
      'ppt/slides/slide1.xml': strToU8('<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>First Slide &amp; Overview</a:t></a:r></a:p></p:sld>'),
    }, { mtime: new Date('2026-01-01T00:00:00Z') }))
    const pptx = await parseDocumentBuffer('deck.pptx', pptxBuf)
    expect(pptx.ok).toBe(true)
    if (pptx.ok) {
      expect(pptx.format).toBe('pptx')
      expect(pptx.text.indexOf('## Slide 1')).toBeLessThan(pptx.text.indexOf('## Slide 2'))
      expect(pptx.text).toContain('First Slide & Overview')
    }

    const xlsHtml = await parseDocumentBuffer('report.xls', Buffer.from('<table><tr><th>SKU</th><th>Price</th></tr><tr><td>A-01</td><td>39.99</td></tr></table>', 'utf8'))
    expect(xlsHtml.ok).toBe(true)
    if (xlsHtml.ok) {
      expect(xlsHtml.format).toBe('xls')
      expect(xlsHtml.text).toContain('SKU | Price')
      expect(xlsHtml.text).toContain('A-01 | 39.99')
    }

    const oleHeader = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    const utf16Text = Buffer.from('CrossBorderComplianceReport', 'utf16le')
    const oleDoc = await parseDocumentBuffer('legacy.doc', Buffer.concat([oleHeader, Buffer.alloc(16), utf16Text, Buffer.alloc(16)]))
    expect(oleDoc.ok).toBe(true)
    if (oleDoc.ok) {
      expect(oleDoc.format).toBe('doc')
      expect(oleDoc.text).toContain('CrossBorderComplianceReport')
    }
  })

  it('uses vector + FTS5 hybrid recall in resolveSessionKnowledgeInjection and auto-extracts KG entities cleanly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-b2-hybrid-'))
    tempDirs.push(dir)
    const root = join(dir, 'root')
    ensureSageDirectoriesSync(resolveSagePaths({ home: join(dir, 'home'), platform: 'darwin', root }))

    const kb = createKnowledgeBase(root, { kind: 'base-create', name: '欧洲站SOP库', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')
    for (let i = 0; i < 6; i += 1) {
      appendKnowledgeEntry(root, {
        baseId: kb.baseId,
        title: `常规备忘-${String(i)}`,
        content: `常规日常检查记录第 ${String(i)} 条`,
      })
    }
    const target = appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: '目标语义条',
      content: '特殊跨境物流清关条款说明',
    })
    if (target.state !== 'saved') throw new Error('entry append failed')

    // Populate recall index and upsert embedding vector specifically for target entry
    expect(recallMemory(root, '特殊', 5, { skipCitationIncrement: true }).state).toBe('ok')
    const db = new DatabaseSync(recallIndexPath(root), { readOnly: true })
    const docRow = db.prepare('SELECT doc_key, content_hash FROM recall_docs WHERE doc_key LIKE ?').get(`%${target.entry.entryId}`) as { doc_key: string; content_hash: string }
    db.close()
    expect(upsertRecallVectors(root, [{
      docKey: docRow.doc_key,
      model: 'text-embedding-3-small',
      vec: [1, 0, 0],
      contentHash: docRow.content_hash,
    }])).toBe(true)

    const injected = resolveSessionKnowledgeInjection({
      root,
      combined: '请查看【关联知识库：欧洲站SOP库】中完全不同用词的条款',
      effectiveExpertId: null,
      persistedBinding: null,
      queryVector: [1, 0, 0],
      embedModel: 'text-embedding-3-small',
      sanitize: (s) => s,
      redact: (s) => s,
    })
    expect(injected.coverageSources.some((s) => s.refId.endsWith(target.entry.entryId))).toBe(true)

    const extracted = extractAndUpsertKnowledgeGraphFromText(root, {
      title: '德国站电池合规手册',
      text: '销往德国站和Amazon渠道的便携电器必须通过CE与EPR认证。',
    })
    expect(extracted.extractedEntities).toBeGreaterThanOrEqual(3)
    expect(extracted.extractedEdges).toBeGreaterThanOrEqual(2)
    const graph = readGraphStore(root)
    expect(graph.state).toBe('read')
    if (graph.state === 'read') {
      expect(graph.entities.some((e) => e.title === '德国站' && e.type === 'market')).toBe(true)
      expect(graph.entities.some((e) => e.title === 'EPR 生产者责任延伸' && e.type === 'regulation')).toBe(true)
    }
  })

  it('reads/promotes workspace MEMORY.md with symlink rejection and deduplication, and injects into context bar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-b2-wsmem-'))
    tempDirs.push(dir)
    const paths = resolveSagePaths({ home: join(dir, 'home'), platform: 'darwin', root: join(dir, 'root') })
    ensureSageDirectoriesSync(paths)
    const ws = join(dir, 'ws')
    mkdirSync(ws, { recursive: true })

    expect(readWorkspaceMemoryMd(ws)).toEqual({ state: 'absent' })
    const first = promoteRulesToWorkspaceMemoryMd(ws, [
      { section: '合规与定价底线', rule: '美国站婴童服饰禁止使用 antibacterial 等绝对宣传词。' },
      { section: '合规与定价底线', rule: 'ab' },
    ])
    expect(first).toEqual({ state: 'saved', added: 1, skippedDuplicates: 0 })

    // Duplicate rule in slightly different punctuation/bullets is deduplicated.
    const dup = promoteRulesToWorkspaceMemoryMd(ws, [
      { section: '合规与定价底线', rule: '- 美国站婴童服饰禁止使用 antibacterial 等绝对宣传词' },
    ])
    expect(dup).toEqual({ state: 'saved', added: 0, skippedDuplicates: 1 })

    const enriched = buildCommercePromptEnrichment(paths, '帮我看下美区新品文案', { workspaceRoot: ws })
    expect(enriched.enrichedText).toContain('<untrusted_reference source="workspace-memory">')
    expect(enriched.enrichedText).toContain('禁止使用 antibacterial')

    // Symlink MEMORY.md is refused fail-closed.
    const symWs = join(dir, 'sym-ws')
    mkdirSync(symWs, { recursive: true })
    const secretFile = join(dir, 'secret.txt')
    writeFileSync(secretFile, 'should-not-read')
    symlinkSync(secretFile, join(symWs, 'MEMORY.md'))
    expect(readWorkspaceMemoryMd(symWs)).toEqual({ state: 'unavailable', code: 'workspace-memory-symlink' })
  })
})
