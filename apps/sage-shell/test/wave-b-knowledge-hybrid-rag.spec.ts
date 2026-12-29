import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'

import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { mutateExpertDirectory, readExpertDirectory } from '../src/main/extensions/expert-directory-store.js'
import { mutateInboxChannels } from '../src/main/inbox/inbox-channel-store.js'
import { mutateInboxMessages, readInboxMessages } from '../src/main/inbox/inbox-message-store.js'
import { parseDocumentBuffer } from '../src/main/knowledge/document-parser.js'
import {
  cosineSimilarity,
  createEmbeddingClient,
  packFloat32,
  reciprocalRankFusion,
  unpackFloat32,
} from '../src/main/knowledge/embedding-client.js'
import { chunkKnowledgeText } from '../src/main/knowledge/knowledge-chunk.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  readKnowledgeEntries,
} from '../src/main/knowledge/knowledge-store.js'
import { createRepoWikiStore } from '../src/main/knowledge/repo-wiki-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import {
  RECALL_INDEX_SCHEMA_VERSION,
  recallHybrid,
  recallIndexPath,
  recallMemory,
  searchRecallUnified,
  upsertRecallVectors,
} from '../src/main/memory/memory-recall.js'
import { createSearch } from '../src/main/settings/search.js'
import { canonicalProtectedRoots } from '../src/main/source/source-admission.js'
import { pickImportSourceAsync } from '../src/main/source/source-pick.js'
import { classifySearchOutcome } from '../src/product/app/desktop/knowledge/search.js'
import { computeFederatedHits, mergeFederatedBackendHits } from '../src/product/app/desktop/knowledge/search-federated.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

const roots: string[] = []
function tempRoot(prefix = 'sage-wave-b-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function buildMinimalPdf(text: string): Buffer {
  const escaped = text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')
  const streamBody = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${String(Buffer.byteLength(streamBody, 'utf8'))} >> stream\n${streamBody}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out, 'utf8'))
    out += obj
  }
  const xrefPos = Buffer.byteLength(out, 'utf8')
  out += `xref\n0 ${String(objs.length + 1)}\n0000000000 65535 f \n`
  for (const off of offsets) {
    out += `${String(off).padStart(10, '0')} 00000 n \n`
  }
  out += `trailer << /Size ${String(objs.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefPos)}\n%%EOF\n`
  return Buffer.from(out, 'utf8')
}

function buildMinimalDocx(paragraphs: readonly string[]): Buffer {
  const docBody = paragraphs
    .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
    .join('')
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${docBody}</w:body></w:document>`),
  }
  return Buffer.from(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

function buildMinimalXlsx(): Buffer {
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="费用明细" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><sst><si><t>SKU</t></si><si><t>FBM|费率</t></si><si><t>DE-101</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>EUR</t></is></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4.85</v></c><c r="C2" t="inlineStr"><is><t>OK</t></is></c></row></sheetData></worksheet>'),
  }
  return Buffer.from(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

describe('Wave B Knowledge Multi-Format Import, Chunking, Hybrid RAG v4 & Federated Search (BC-07..BC-10)', () => {
  it('BC-07: parses PDF, DOCX, XLSX, UTF-8 text and refuses unknown binary files across the real document-import route', async () => {
    const pdfParsed = await parseDocumentBuffer('brief.pdf', buildMinimalPdf('Hello Sage PDF RAG'))
    expect(pdfParsed).toEqual({
      ok: true,
      format: 'pdf',
      text: expect.stringContaining('Hello Sage PDF RAG'),
      chapterCount: 1,
      pageCount: 1,
      scannedPdfSuspected: false,
      validCharCount: 15,
    })

    const docxParsed = await parseDocumentBuffer('sop.docx', buildMinimalDocx(['First SOP Heading', 'Return check within 24h']))
    expect(docxParsed.ok).toBe(true)
    if (docxParsed.ok) {
      expect(docxParsed.format).toBe('docx')
      expect(docxParsed.text).toContain('Return check within 24h')
    }

    const xlsxParsed = await parseDocumentBuffer('fees.xlsx', buildMinimalXlsx())
    expect(xlsxParsed.ok).toBe(true)
    if (xlsxParsed.ok) {
      expect(xlsxParsed.format).toBe('xlsx')
      expect(xlsxParsed.text).toContain('## 费用明细')
      expect(xlsxParsed.text).toContain('| SKU | FBM\\|费率 | EUR |')
      expect(xlsxParsed.text).toContain('| DE-101 | 4.85 | OK |')
    }

    const binRefused = await parseDocumentBuffer('image.bin', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]))
    expect(binRefused).toEqual({ ok: false, code: 'source-unsupported-binary' })

    // End-to-end BR-65 document-import route with .xlsx
    const root = tempRoot('sage-bc07-')
    const srcDir = tempRoot('sage-bc07-src-')
    const xlsxFile = join(srcDir, 'tariff.xlsx')
    writeFileSync(xlsxFile, buildMinimalXlsx())

    const pick = await pickImportSourceAsync(canonicalProtectedRoots(root), xlsxFile)
    expect(pick.state).toBe('picked')
    if (pick.state !== 'picked') return
    expect(pick.text).toContain('DE-101')

    const wiring = createKnowledgeAndCollaborationWiring({ root, extensionsDir: join(root, 'extensions') } as never)
    const providers = createSageAppServiceProviders({
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: {
        correlation: 'c-bc07',
        assertAllowed: () => ({ allowed: true as const }),
      } as never,
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
      knowledgeCreate: wiring.knowledgeWiring.knowledgeCreate,
    })

    const callKb = (body: unknown) => providers.knowledgeWrite(body as never)
    const created = await (await callKb({ kind: 'base-create', name: '财务知识库', scope: 'user', workspaceRefs: [] })).json() as { baseId: string }
    const importedRes = await callKb({
      kind: 'document-import',
      baseId: created.baseId,
      fileName: pick.fileName,
      text: 'RENDERER_SPOOF_TEXT',
      sourceToken: pick.token,
    })
    expect((await importedRes.json()) as Record<string, unknown>).toMatchObject({ state: 'saved' })

    const entries = readKnowledgeEntries(root, created.baseId) ?? []
    expect(entries.length).toBeGreaterThan(0)
    expect(entries.some((e) => e.content.includes('DE-101'))).toBe(true)
    expect(entries.some((e) => e.content.includes('RENDERER_SPOOF_TEXT'))).toBe(false)
  })

  it('BC-08: structure-aware chunker attaches heading breadcrumbs and preserves fenced code blocks & tables', () => {
    const md = [
      '# 亚马逊合规手册',
      '',
      '## 欧盟站',
      '',
      '所有电器产品需贴 CE 标志。',
      '',
      '```json',
      '{',
      '',
      '  "ceRequired": true',
      '}',
      '```',
      '',
      '| 类目 | 必查项 |',
      '| --- | --- |',
      '| 照明 | LVD + EMC |',
      '| 玩具 | EN71 |',
    ].join('\n')

    const chunks = chunkKnowledgeText(md, {
      target: 500,
      max: 900,
      contextHeader: '【文档：compliance.md】',
    })
    expect(chunks.length).toBeGreaterThan(0)
    expect(chunks.some((c) => c.startsWith('[compliance.md › 亚马逊合规手册 › 欧盟站]'))).toBe(true)
    const codeChunk = chunks.find((c) => c.includes('```json'))
    expect(codeChunk).toBeDefined()
    expect(codeChunk).toContain('"ceRequired": true')
    expect(codeChunk).toContain('```')
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(900)
  })

  it('BC-09: Schema v4 adds recall_vectors, indexes Repo Wiki under ws:<id>, and recallHybrid fuses vector + BM25 via RRF k=60', async () => {
    const vec = packFloat32([0.6, 0.8])
    const unpacked = unpackFloat32(vec.subarray(0))
    expect(unpacked[0]).toBeCloseTo(0.6, 5)
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1, 5)
    const rrf = reciprocalRankFusion([['d1', 'd2'], ['d2', 'd3']], 60)
    expect(rrf[0]?.id).toBe('d2')

    const client = createEmbeddingClient({
      baseUrl: 'https://invalid.local/v1',
      apiKey: 'sk-test',
      model: 'text-embedding-3-small',
      fetchImpl: async () => { throw new Error('network-down') },
    })
    expect(await client.embed('hello')).toBeNull()
    expect(client.isCircuitOpen()).toBe(true)

    const root = tempRoot('sage-bc09-')
    const repoDir = tempRoot('sage-bc09-repo-')
    writeFileSync(join(repoDir, 'package.json'), JSON.stringify({ name: 'erp-sync-service', scripts: { build: 'tsc' } }))
    writeFileSync(join(repoDir, 'README.md'), '# ERP Sync Service\nHandles customs delay webhooks and inventory ledgers.')
    const repoWiki = createRepoWikiStore(root)
    const gen = repoWiki.generate({ workspaceId: 'ws-de', title: 'DE 仓库', repoRoot: repoDir })
    expect(gen.state).toBe('generated')

    const kb = createKnowledgeBase(root, { kind: 'base-create', name: '物流异常库', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')
    const semanticEntry = appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: 'DHL 异常代码手册',
      content: 'Parcel held at Frankfurt customs due to missing commercial invoice.',
    })
    if (semanticEntry.state !== 'saved') throw new Error('entry append failed')
    appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: '退货基础规范',
      content: '普通包裹直接按标准流程质检。',
    })

    // Sync recall index -> verify Schema v4 + recall_vectors table + Repo Wiki ws:<id> isolation
    const isolated = recallMemory(root, 'erp-sync-service', 5, { activeWorkspaceRef: null })
    expect(isolated.state).toBe('ok')
    if (isolated.state === 'ok') {
      expect(isolated.hits.some((h) => h.kind === 'wiki')).toBe(false)
    }
    const scopedWiki = recallMemory(root, 'erp-sync-service', 5, { activeWorkspaceRef: 'ws-de' })
    expect(scopedWiki.state).toBe('ok')
    if (scopedWiki.state === 'ok') {
      expect(scopedWiki.hits.some((h) => h.kind === 'wiki')).toBe(true)
    }

    const db = new DatabaseSync(recallIndexPath(root))
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>
    expect(tables.some((t) => t.name === 'recall_vectors')).toBe(true)
    const meta = db.prepare("SELECT v FROM recall_meta WHERE k='schema_version'").get() as { v?: string }
    expect(meta.v).toBe(RECALL_INDEX_SCHEMA_VERSION)
    const docRow = db.prepare('SELECT doc_key, content_hash FROM recall_docs WHERE doc_key LIKE ?').get(`%${semanticEntry.entry.entryId}`) as { doc_key: string; content_hash: string }
    db.close()

    expect(upsertRecallVectors(root, [{
      docKey: docRow.doc_key,
      model: 'text-embedding-3-small',
      vec: [0.95, 0.05],
      contentHash: docRow.content_hash,
    }])).toBe(true)

    // Query with purely semantic vector (no Chinese token overlap with English Frankfurt customs text)
    const hybrid = await recallHybrid(root, '法兰克福清关商业发票缺失怎么赔付', 5, {
      activeWorkspaceRef: null,
      skipCitationIncrement: true,
      embedQuery: async () => [0.95, 0.05],
    })
    expect(hybrid.state).toBe('ok')
    if (hybrid.state === 'ok') {
      expect(hybrid.hits.some((h) => h.ref === semanticEntry.entry.entryId)).toBe(true)
    }

    // Offline fallback still answers BM25 cleanly without crashing
    const bm25Fallback = await recallHybrid(root, '标准流程质检', 5, {
      activeWorkspaceRef: null,
      skipCitationIncrement: true,
      embedQuery: async () => null,
    })
    expect(bm25Fallback.state).toBe('ok')
    if (bm25Fallback.state === 'ok') {
      expect(bm25Fallback.hits.length).toBeGreaterThan(0)
    }
  })

  it('BC-10: POST /.sage/search federates KB full-text, Repo Wiki, custom experts, and persisted inbox messages', async () => {
    const root = tempRoot('sage-bc10-')
    mkdirSync(join(root, 'extensions'), { recursive: true })

    const kb = createKnowledgeBase(root, { kind: 'base-create', name: '德站规范', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb failed')
    appendKnowledgeEntry(root, {
      baseId: kb.baseId,
      title: 'VAT 税务核验',
      content: '关键词：独角兽税号必须在上线前完成德国站备案。',
    })

    const expRes = mutateExpertDirectory(root, {
      kind: 'expert-create',
      name: '独角兽税务专席',
      role: '欧洲VAT合规顾问',
      duty: '核查德国VAT与EPR合规',
      style: '严谨',
      skills: [],
      tools: [],
      knowledge: '德站税法库',
    })
    expect(expRes.state).toBe('saved')

    const chRes = mutateInboxChannels(root, {
      kind: 'channel-create',
      type: 'feishu',
      name: '税务通知群',
      credentialsRef: 'WECOM_APP_CREDENTIAL',
      wakePolicy: { mode: 'poll', intervalSec: 60 },
      deliveryMode: 'realtime',
    })
    if (chRes.state !== 'saved') throw new Error('channel failed')
    const msgRes = mutateInboxMessages(
      root,
      {
        kind: 'message-record',
        channelId: chRes.id,
        channelType: 'feishu',
        externalId: 'ext-unicorn-1',
        senderName: '李财务',
        text: '请今日核对独角兽税号申报回执。',
        receivedAt: '2026-12-07T01:00:00.000Z',
      },
      { knownChannel: (id) => (id === chRes.id ? 'feishu' : null), knownMatter: () => false },
    )
    expect(msgRes.state).toBe('saved')

    const search = createSearch({
      callBridge: async () => ({ ok: true, result: { items: [], hasMore: false } }),
      listMatterFacts: () => [],
      recallKnowledge: (q, limit) => searchRecallUnified(root, q, limit),
      customExperts: () => {
        const d = readExpertDirectory(root)
        return d.state === 'read' ? d.experts : []
      },
      inboxMessages: () => {
        const m = readInboxMessages(root)
        return m.state === 'read' ? m.messages : []
      },
    })

    const providers = withProjectionReadTestAdmission({
      search: async (req) => Response.json(await search.search(req.query)),
    } as never)

    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '独角兽' }),
      }),
      { callerBinding: { correlation: 'c-bc10' }, providers } as never,
    )
    expect(response.status).toBe(200)
    const raw = await response.json()
    const classified = classifySearchOutcome(raw)
    expect(classified.kind).toBe('read')
    if (classified.kind !== 'read') return
    expect(classified.knowledgeHits?.some((k) => k.snippet.includes('独角兽税号'))).toBe(true)
    expect(classified.expertHits?.some((e) => e.title.includes('独角兽税务专席'))).toBe(true)
    expect(classified.inboxHits?.some((i) => i.title.includes('李财务'))).toBe(true)

    const merged = mergeFederatedBackendHits(computeFederatedHits('独角兽', {}), classified)
    expect(Array.isArray(merged.knowledge) && merged.knowledge.some((k) => k.subtitle.includes('独角兽税号'))).toBe(true)
    expect(merged.experts.some((e) => e.title.includes('独角兽税务专席'))).toBe(true)
    expect(Array.isArray(merged.inbox) && merged.inbox.some((i) => i.title.includes('李财务'))).toBe(true)
  })
})
