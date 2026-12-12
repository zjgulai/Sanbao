import { extname } from 'node:path'

import { strFromU8, unzipSync } from 'fflate'

import { colRefToIndex, decodeXmlEntities, parseSharedStrings, resolveXlsxSheets } from '../files/ooxml.js'

export type DocumentParseFormat = 'pdf' | 'docx' | 'xlsx' | 'text'

export type DocumentParseFailureCode =
  | 'source-unsupported-binary'
  | 'document-parse-failed'
  | 'source-empty'

export type DocumentParseResult =
  | { readonly ok: true; readonly text: string; readonly format: DocumentParseFormat }
  | { readonly ok: false; readonly code: DocumentParseFailureCode }

interface MammothLike {
  readonly extractRawText: (input: { readonly buffer: Buffer }) => Promise<{ readonly value?: string }>
}

function parseWorksheetRows(xml: string, sharedStrings: readonly string[]): readonly (readonly string[])[] {
  const rows: string[][] = []
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gu
  for (let rm: RegExpExecArray | null; (rm = rowRe.exec(xml)) !== null;) {
    const cells: string[] = []
    let fallbackCol = 0
    const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu
    for (let cm: RegExpExecArray | null; (cm = cellRe.exec(rm[1]!)) !== null;) {
      const attrs = cm[1]!
      const body = cm[2] ?? ''
      const refM = /\br="([^"]+)"/u.exec(attrs)
      const typeM = /\bt="([^"]+)"/u.exec(attrs)
      const colIdx = refM !== null ? colRefToIndex(refM[1]!) : -1
      const targetIdx = colIdx >= 0 ? colIdx : fallbackCol
      fallbackCol = targetIdx + 1

      let text = ''
      const cellType = typeM?.[1]
      if (cellType === 'inlineStr') {
        const parts: string[] = []
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gu
        for (let tm: RegExpExecArray | null; (tm = tRe.exec(body)) !== null;) {
          parts.push(decodeXmlEntities(tm[1]!))
        }
        text = parts.join('')
      } else {
        const vM = /<v\b[^>]*>([\s\S]*?)<\/v>/u.exec(body)
        if (vM !== null) {
          const rawVal = decodeXmlEntities(vM[1]!)
          if (cellType === 's') {
            const idx = Number.parseInt(rawVal, 10)
            text = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? (sharedStrings[idx] ?? '') : ''
          } else {
            text = rawVal
          }
        }
      }
      while (cells.length <= targetIdx) cells.push('')
      cells[targetIdx] = text.replace(/\r?\n/gu, ' ').replaceAll('|', '\\|').trim()
    }
    if (cells.some((c) => c !== '')) rows.push(cells)
  }
  return rows
}

function parseXlsxBuffer(bytes: Buffer): DocumentParseResult {
  let archive: Record<string, Uint8Array>
  try {
    archive = unzipSync(new Uint8Array(bytes))
  } catch {
    return { ok: false, code: 'document-parse-failed' }
  }
  const sharedBytes = archive['xl/sharedStrings.xml']
  const sharedStrings = sharedBytes === undefined ? [] : parseSharedStrings(strFromU8(sharedBytes))
  const sheets = resolveXlsxSheets(archive)
  if (sheets.length === 0) return { ok: false, code: 'document-parse-failed' }

  const sections: string[] = []
  for (const sheet of sheets) {
    const entry = archive[sheet.path]
    if (entry === undefined) continue
    const rows = parseWorksheetRows(strFromU8(entry), sharedStrings)
    if (rows.length === 0) continue
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
    if (width === 0) continue
    const padRow = (row: readonly string[]) => Array.from({ length: width }, (_, i) => row[i] ?? '')
    const header = padRow(rows[0]!)
    const lines = [
      `## ${sheet.name}`,
      '',
      `| ${header.join(' | ')} |`,
      `| ${header.map(() => '---').join(' | ')} |`,
      ...rows.slice(1).map((row) => `| ${padRow(row).join(' | ')} |`),
    ]
    sections.push(lines.join('\n'))
  }
  if (sections.length === 0) return { ok: false, code: 'source-empty' }
  return { ok: true, format: 'xlsx', text: sections.join('\n\n') }
}

async function parsePdfBuffer(bytes: Buffer): Promise<DocumentParseResult> {
  try {
    const { extractText } = await import('unpdf')
    const out = await extractText(new Uint8Array(bytes), { mergePages: false })
    const rawPages = Array.isArray(out.text) ? out.text : [String(out.text ?? '')]
    const pages = rawPages
      .map((page, idx) => ({ num: idx + 1, body: page.replace(/\r\n?/gu, '\n').trim() }))
      .filter((page) => page.body !== '')
    if (pages.length === 0) return { ok: false, code: 'source-empty' }
    const text = pages.length === 1
      ? pages[0]!.body
      : pages.map((p) => `## Page ${String(p.num)}\n\n${p.body}`).join('\n\n')
    return { ok: true, format: 'pdf', text }
  } catch {
    return { ok: false, code: 'document-parse-failed' }
  }
}

async function parseDocxBuffer(bytes: Buffer): Promise<DocumentParseResult> {
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { ok: false, code: 'document-parse-failed' }
  }
  try {
    const mod = (await import('mammoth')) as { readonly extractRawText?: MammothLike['extractRawText']; readonly default?: MammothLike }
    const extractRawText = mod.extractRawText ?? mod.default?.extractRawText
    if (typeof extractRawText !== 'function') return { ok: false, code: 'document-parse-failed' }
    const extracted = await extractRawText({ buffer: bytes })
    const text = (extracted.value ?? '').replace(/\r\n?/gu, '\n').trim()
    if (text === '') return { ok: false, code: 'source-empty' }
    return { ok: true, format: 'docx', text }
  } catch {
    return { ok: false, code: 'document-parse-failed' }
  }
}

export async function parseDocumentBuffer(fileName: string, bytes: Buffer): Promise<DocumentParseResult> {
  const ext = extname(fileName.trim()).toLowerCase()
  if (ext === '.pdf') return parsePdfBuffer(bytes)
  if (ext === '.docx') return parseDocxBuffer(bytes)
  if (ext === '.xlsx') return parseXlsxBuffer(bytes)

  if (bytes.includes(0)) return { ok: false, code: 'source-unsupported-binary' }
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, code: 'source-unsupported-binary' }
  }
  const clean = decoded.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  if (clean.trim() === '') return { ok: false, code: 'source-empty' }
  return { ok: true, format: 'text', text: clean }
}
