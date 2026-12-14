import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { createExcelDiffEngine, diffWorkbooks, draftPathOf, md5OfBytes } from '../src/main/files/excel-diff-engine.js'
import { readXlsxWorkbook } from '../src/main/files/ooxml.js'

/** A real OOXML workbook, assembled in memory. No fixture is read from disk. */
function workbook(sheetXml: string, shared: readonly string[]): Buffer {
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="报价表" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst count="${String(shared.length)}" uniqueCount="${String(shared.length)}">${shared.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(files))
}

const ORIGINAL_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0.25</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>9</v></c></row>',
  '<row r="3"><c r="A3" t="s"><v>2</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>100</v></c><c r="C4"><f>A4*2</f><v>200</v></c></row>',
].join('')
const DRAFT_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0.18</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>9.5</v></c></row>',
  '<row r="3"><c r="A3" t="s"><v>2</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>120</v></c><c r="C4"><f>A4*3</f><v>300</v></c><c r="D4"><v>1</v></c></row>',
].join('')
const SHARED = ['毛利率', '保本 ROAS', '毛利率（备用）', '销售额'] as const

const originalBytes = (): Buffer => workbook(ORIGINAL_SHEET, SHARED)
const draftBytes = (): Buffer => workbook(DRAFT_SHEET, SHARED)

async function workspace(): Promise<{ readonly root: string, readonly dataRoot: string, readonly cleanup: () => Promise<void> }> {
  const container = await mkdtemp(join(tmpdir(), 'sage-excel-diff-'))
  const root = join(container, 'workspace')
  const dataRoot = join(container, 'data')
  await mkdir(root, { recursive: true })
  await mkdir(dataRoot, { recursive: true })
  return { root, dataRoot, cleanup: () => rm(container, { recursive: true, force: true }) }
}

async function writePair(root: string, original: Buffer, draft: Buffer): Promise<void> {
  await writeFile(join(root, 'quote.xlsx'), original)
  await writeFile(join(root, 'quote.draft.xlsx'), draft)
}

describe('OOXML cell reading and diffing', () => {
  it('detects value, formula and presence changes at cell granularity', () => {
    const before = readXlsxWorkbook(originalBytes())
    const after = readXlsxWorkbook(draftBytes())
    expect(before.state).toBe('read')
    expect(after.state).toBe('read')
    if (before.state !== 'read' || after.state !== 'read') return

    const diff = diffWorkbooks(before.sheets, after.sheets)
    expect(diff.changeCounts).toEqual({
      added: 1,
      removed: 0,
      'value-changed': 3,
      'formula-changed': 0,
      'value-and-formula-changed': 1,
    })
    const byRef = new Map(diff.changes.map((change) => [change.cellRef, change]))
    expect(byRef.get('B1')).toMatchObject({ changeType: 'value-changed', oldValue: '0.25', newValue: '0.18' })
    expect(byRef.get('B2')).toMatchObject({ changeType: 'value-changed', oldValue: '9', newValue: '9.5' })
    expect(byRef.get('C4')).toMatchObject({
      changeType: 'value-and-formula-changed',
      oldValue: '200',
      newValue: '300',
      oldFormula: 'A4*2',
      newFormula: 'A4*3',
    })
    expect(byRef.get('D4')).toMatchObject({ changeType: 'added', oldValue: null, newValue: '1' })
  })

  it('returns an honest unsupported state for encrypted or non-OOXML bytes', () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00])
    expect(readXlsxWorkbook(ole)).toEqual({ state: 'unsupported', code: 'xlsx-encrypted' })
    expect(readXlsxWorkbook(Buffer.from('not a zip'))).toEqual({ state: 'unsupported', code: 'xlsx-not-ooxml' })
  })

  it('derives the draft sibling only for .xlsx names', () => {
    expect(draftPathOf('dir/报价表.xlsx')).toBe('dir/报价表.draft.xlsx')
    expect(draftPathOf('报价表.XLSX')).toBe('报价表.draft.xlsx')
    expect(draftPathOf('报价表.xls')).toBeNull()
  })
})

describe('the isolated review and its atomic writeback', () => {
  it('keeps the original bytes untouched before confirmation and writes 0600 after it', async () => {
    const fixture = await workspace()
    try {
      await writePair(fixture.root, originalBytes(), draftBytes())
      const originalPath = join(fixture.root, 'quote.xlsx')
      const before = await readFile(originalPath)
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })

      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return
      expect(prepared.review.changeCounts.added).toBe(1)
      expect(prepared.review.redlines.map((row) => [row.rule, row.state])).toEqual([
        ['gross-margin', 'warn'],
        ['break-even-roas', 'warn'],
        ['gross-margin', 'not-evaluated'],
      ])
      // The prepare path only read: byte equality is the negative control.
      expect(await readFile(originalPath)).toEqual(before)
      expect(md5OfBytes(await readFile(originalPath))).toBe(md5OfBytes(before))

      const written = engine.confirm(prepared.review.reviewId, 'matter:1')
      expect(written).toMatchObject({ state: 'written', ledger: 'recorded' })
      const after = await readFile(originalPath)
      expect(after).toEqual(draftBytes())
      expect((await stat(originalPath)).mode & 0o777).toBe(0o600)
      const ledger = await readFile(join(fixture.dataRoot, 'matters/excel-writeback.json'), 'utf8')
      const record = (JSON.parse(ledger) as { readonly records: readonly Record<string, unknown>[] }).records[0]!
      expect(record).toMatchObject({ matterRef: 'matter:1', path: 'quote.xlsx', mode: '0600' })
      expect(record.draftSha256).toBe(prepared.review.draftSha256)
    } finally {
      await fixture.cleanup()
    }
  })

  it('refuses a draft tampered after prepare, leaving the original bytes unchanged', async () => {
    const fixture = await workspace()
    try {
      await writePair(fixture.root, originalBytes(), draftBytes())
      const originalPath = join(fixture.root, 'quote.xlsx')
      const before = await readFile(originalPath)
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return

      await writeFile(join(fixture.root, 'quote.draft.xlsx'), workbook(ORIGINAL_SHEET, SHARED))
      expect(engine.confirm(prepared.review.reviewId)).toEqual({ state: 'refused', code: 'excel-draft-tampered' })
      expect(await readFile(originalPath)).toEqual(before)
    } finally {
      await fixture.cleanup()
    }
  })

  it('refuses a concurrently changed original and never overwrites the concurrent bytes', async () => {
    const fixture = await workspace()
    try {
      await writePair(fixture.root, originalBytes(), draftBytes())
      const originalPath = join(fixture.root, 'quote.xlsx')
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return

      const concurrent = workbook(ORIGINAL_SHEET.replace('<v>100</v>', '<v>777</v>'), SHARED)
      await writeFile(originalPath, concurrent)
      expect(engine.confirm(prepared.review.reviewId)).toEqual({ state: 'refused', code: 'excel-original-changed' })
      expect(await readFile(originalPath)).toEqual(concurrent)
    } finally {
      await fixture.cleanup()
    }
  })

  it('rejects a missing draft, a path outside the workspace, and a symlinked source', async () => {
    const fixture = await workspace()
    try {
      await writeFile(join(fixture.root, 'quote.xlsx'), originalBytes())
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      expect(engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' }))
        .toEqual({ state: 'refused', code: 'excel-draft-missing' })
      expect(engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: '../quote.xlsx' }))
        .toEqual({ state: 'refused', code: 'excel-source-path-invalid' })

      const outside = join(fixture.dataRoot, 'outside.xlsx')
      await writeFile(outside, originalBytes())
      await symlink(outside, join(fixture.root, 'linked.xlsx'))
      await writeFile(join(fixture.root, 'linked.draft.xlsx'), draftBytes())
      expect(engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'linked.xlsx' }))
        .toEqual({ state: 'refused', code: 'excel-source-outside-workspace' })
    } finally {
      await fixture.cleanup()
    }
  })

  it('refuses a confirm whose admitted matter differs from the prepared review', async () => {
    const fixture = await workspace()
    try {
      await writePair(fixture.root, originalBytes(), draftBytes())
      const originalPath = join(fixture.root, 'quote.xlsx')
      const before = await readFile(originalPath)
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return
      expect(engine.confirm(prepared.review.reviewId, 'matter:2'))
        .toEqual({ state: 'refused', code: 'excel-matter-mismatch' })
      expect(await readFile(originalPath)).toEqual(before)
    } finally {
      await fixture.cleanup()
    }
  })

  it('refuses a draft that overwrites or removes a formula cell with ERR_FORMULA_CELL_PROTECTED and writes zero bytes', async () => {
    const fixture = await workspace()
    try {
      const overwrittenDraft = workbook(DRAFT_SHEET.replace('<c r="C4"><f>A4*3</f><v>300</v></c>', '<c r="C4"><v>300</v></c>'), SHARED)
      await writePair(fixture.root, originalBytes(), overwrittenDraft)
      const originalPath = join(fixture.root, 'quote.xlsx')
      const before = await readFile(originalPath)
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return

      expect(engine.confirm(prepared.review.reviewId)).toEqual({ state: 'refused', code: 'ERR_FORMULA_CELL_PROTECTED' })
      expect(await readFile(originalPath)).toEqual(before)
      expect(existsSync(join(fixture.dataRoot, 'matters/excel-writeback.json'))).toBe(false)
      expect(engine.confirm(prepared.review.reviewId)).toEqual({ state: 'refused', code: 'excel-review-unavailable' })
    } finally {
      await fixture.cleanup()
    }
  })

  it('records the formula-preserving guard on a confirmed writeback and keeps the draft bytes', async () => {
    const fixture = await workspace()
    try {
      await writePair(fixture.root, originalBytes(), draftBytes())
      const originalPath = join(fixture.root, 'quote.xlsx')
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      const prepared = engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' })
      expect(prepared.state).toBe('opened')
      if (prepared.state !== 'opened') return
      const written = engine.confirm(prepared.review.reviewId)
      expect(written).toMatchObject({ state: 'written', ledger: 'recorded' })
      expect(await readFile(originalPath)).toEqual(draftBytes())
      const ledger = await readFile(join(fixture.dataRoot, 'matters/excel-writeback.json'), 'utf8')
      const record = (JSON.parse(ledger) as { readonly records: readonly Record<string, unknown>[] }).records[0]!
      expect(record).toMatchObject({ formulaPreserved: true, formulaGuard: 'passed', draftSha256: prepared.review.draftSha256 })
      expect(typeof record.recalculatedFormulas).toBe('number')
    } finally {
      await fixture.cleanup()
    }
  })

  it('reports an encrypted original as unsupported instead of guessing a table', async () => {
    const fixture = await workspace()
    try {
      const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00])
      await writePair(fixture.root, ole, draftBytes())
      const engine = createExcelDiffEngine({ dataRoot: fixture.dataRoot })
      expect(engine.prepare({ matterRef: 'matter:1', workspaceRoot: fixture.root, path: 'quote.xlsx' }))
        .toEqual({ state: 'unsupported', code: 'xlsx-encrypted', side: 'original' })
    } finally {
      await fixture.cleanup()
    }
  })
})

/** The ledger's own digest is the same value main bound at prepare; a test-only helper keeps the
 *  assertion from re-implementing the preimage. */
function digestOf(bytes: Buffer): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

// Keep the helper referenced so a future test can add a draft-digest assertion without inventing
// a second digest spelling.
void digestOf
