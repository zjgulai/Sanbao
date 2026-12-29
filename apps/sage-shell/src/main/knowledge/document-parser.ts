import { extname } from 'node:path'

import { strFromU8, unzipSync } from 'fflate'

import { colRefToIndex, decodeXmlEntities, parseSharedStrings, resolveXlsxSheets } from '../files/ooxml.js'

export type DocumentParseFormat = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'doc' | 'xls' | 'text'

export type DocumentParseFailureCode =
  | 'source-unsupported-binary'
  | 'document-parse-failed'
  | 'source-empty'

export const D97_KB_SCANNED_PDF_WARNING = '未检测到可提取文字（疑似扫描件）'
export const D97_KB_MIN_PDF_VALID_CHARS = 12

export interface D97KbParseStats {
  readonly pageCount?: number
  readonly validCharCount?: number
  readonly chapterCount?: number
  readonly scannedPdfSuspected?: boolean
  readonly extractWarning?: string
}

export type DocumentParseResult =
  | ({ readonly ok: true; readonly text: string; readonly format: DocumentParseFormat } & D97KbParseStats)
  | { readonly ok: false; readonly code: DocumentParseFailureCode }

function countValidChars(text: string): number {
  return text.replace(/\s+/gu, '').length
}

function countChapters(text: string, fallbackCount = 1): number {
  const headingMatches = text.match(/^#{1,3}\s+\S/gmu) ?? []
  const cnSectionMatches = text.match(/^第[一二三四五六七八九十百0-9]+[章节条款]/gmu) ?? []
  const detected = headingMatches.length + cnSectionMatches.length
  return Math.max(1, detected > 0 ? detected : fallbackCount)
}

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
  const text = sections.join('\n\n')
  return {
    ok: true,
    format: 'xlsx',
    text,
    validCharCount: countValidChars(text),
    chapterCount: sections.length,
  }
}

async function parsePdfBuffer(bytes: Buffer): Promise<DocumentParseResult> {
  try {
    const { extractText } = await import('unpdf')
    const out = await extractText(new Uint8Array(bytes), { mergePages: false })
    const rawPages = Array.isArray(out.text) ? out.text : [String(out.text ?? '')]
    const totalPages = typeof (out as { readonly totalPages?: unknown }).totalPages === 'number'
      ? Math.max(0, Math.floor((out as { readonly totalPages: number }).totalPages))
      : 0
    const pageCount = Math.max(rawPages.length, totalPages)
    const pages = rawPages
      .map((page, idx) => ({ num: idx + 1, body: page.replace(/\r\n?/gu, '\n').trim() }))
      .filter((page) => page.body !== '')
    const joinedText = pages.length === 0
      ? ''
      : pages.length === 1
        ? pages[0]!.body
        : pages.map((p) => `## Page ${String(p.num)}\n\n${p.body}`).join('\n\n')
    const validCharCount = countValidChars(pages.map((p) => p.body).join(''))
    if (pageCount === 0) return { ok: false, code: 'source-empty' }
    if (validCharCount < D97_KB_MIN_PDF_VALID_CHARS) {
      return {
        ok: true,
        format: 'pdf',
        text: joinedText !== '' ? joinedText : D97_KB_SCANNED_PDF_WARNING,
        pageCount,
        validCharCount,
        chapterCount: countChapters(joinedText, pageCount),
        scannedPdfSuspected: true,
        extractWarning: D97_KB_SCANNED_PDF_WARNING,
      }
    }
    return {
      ok: true,
      format: 'pdf',
      text: joinedText,
      pageCount,
      validCharCount,
      chapterCount: countChapters(joinedText, pages.length),
      scannedPdfSuspected: false,
    }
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
    return {
      ok: true,
      format: 'docx',
      text,
      validCharCount: countValidChars(text),
      chapterCount: countChapters(text, Math.max(1, Math.ceil(text.length / 800))),
    }
  } catch {
    return { ok: false, code: 'document-parse-failed' }
  }
}

function parsePptxBuffer(bytes: Buffer): DocumentParseResult {
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { ok: false, code: 'document-parse-failed' }
  }
  let archive: Record<string, Uint8Array>
  try {
    archive = unzipSync(new Uint8Array(bytes))
  } catch {
    return { ok: false, code: 'document-parse-failed' }
  }
  const slideEntries = Object.keys(archive)
    .map((name) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/u.exec(name)
      return m === null ? null : { name, index: Number.parseInt(m[1]!, 10) }
    })
    .filter((entry): entry is { readonly name: string; readonly index: number } => entry !== null)
    .sort((a, b) => a.index - b.index)

  if (slideEntries.length === 0) return { ok: false, code: 'document-parse-failed' }

  const slides: string[] = []
  for (const slide of slideEntries) {
    const raw = archive[slide.name]
    if (raw === undefined) continue
    const xml = strFromU8(raw)
    const paragraphs: string[] = []
    const paraRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gu
    for (let pm: RegExpExecArray | null; (pm = paraRe.exec(xml)) !== null;) {
      const runs: string[] = []
      const textRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gu
      for (let tm: RegExpExecArray | null; (tm = textRe.exec(pm[1]!)) !== null;) {
        runs.push(decodeXmlEntities(tm[1]!))
      }
      const line = runs.join('').replace(/\s+/gu, ' ').trim()
      if (line !== '') paragraphs.push(line)
    }
    if (paragraphs.length > 0) {
      slides.push(`## Slide ${String(slide.index)}\n\n${paragraphs.join('\n')}`)
    }
  }
  if (slides.length === 0) return { ok: false, code: 'source-empty' }
  const text = slides.join('\n\n')
  return { ok: true, format: 'pptx', text, validCharCount: countValidChars(text), chapterCount: slides.length }
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const

function isOle2CompoundFile(bytes: Buffer): boolean {
  if (bytes.length < OLE2_MAGIC.length) return false
  for (let i = 0; i < OLE2_MAGIC.length; i += 1) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false
  }
  return true
}

function isReadableCharCode(code: number): boolean {
  return (code >= 0x20 && code <= 0x7e)
    || (code >= 0x4e00 && code <= 0x9fff)
    || (code >= 0x3000 && code <= 0x303f)
    || (code >= 0xff00 && code <= 0xffef)
}

function extractLegacyOleTextRuns(bytes: Buffer, minRunChars = 4): readonly string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const pushRun = (raw: string): void => {
    const clean = raw.replace(/\s+/gu, ' ').trim()
    if (clean.length < minRunChars) return
    if (!/[A-Za-z\u4e00-\u9fff]{2,}/u.test(clean)) return
    if (seen.has(clean)) return
    seen.add(clean)
    out.push(clean)
  }

  // Extract UTF-16LE runs (used by Word/Excel BIFF strings & Unicode pieces).
  let u16 = ''
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes.readUInt16LE(i)
    if (isReadableCharCode(code)) {
      u16 += String.fromCharCode(code)
    } else if (code === 0x0d || code === 0x0a || code === 0x09) {
      u16 += ' '
    } else {
      pushRun(u16)
      u16 = ''
    }
  }
  pushRun(u16)

  // Extract single-byte printable ASCII runs (fallback for ANSI BIFF / Word text).
  let ascii = ''
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!
    if (b >= 0x20 && b <= 0x7e) ascii += String.fromCharCode(b)
    else if (b === 0x0d || b === 0x0a || b === 0x09) ascii += ' '
    else {
      pushRun(ascii)
      ascii = ''
    }
  }
  pushRun(ascii)
  return out
}

function stripHtmlOrXmlMarkup(raw: string): string {
  return decodeXmlEntities(
    raw
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
      .replace(/<\/(?:tr|p|div|li|h[1-6])>/giu, '\n')
      .replace(/<\/(?:td|th|Cell)>/giu, ' | ')
      .replace(/<[^>]+>/gu, ' '),
  )
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').replace(/\s*\|\s*$/u, '').trim())
    .filter((line) => line !== '')
    .join('\n')
}

async function parseDocBuffer(bytes: Buffer): Promise<DocumentParseResult> {
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const docx = await parseDocxBuffer(bytes)
    return docx.ok ? { ok: true, format: 'doc', text: docx.text } : docx
  }
  if (!isOle2CompoundFile(bytes) && !bytes.includes(0)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/u, '').trim()
    const clean = /<html|<w:document|<\?xml/iu.test(text) ? stripHtmlOrXmlMarkup(text) : text
    return clean === '' ? { ok: false, code: 'source-empty' } : { ok: true, format: 'doc', text: clean }
  }
  const runs = extractLegacyOleTextRuns(bytes)
  if (runs.length === 0) return { ok: false, code: 'source-empty' }
  return { ok: true, format: 'doc', text: runs.join('\n') }
}

function parseXlsBuffer(bytes: Buffer): DocumentParseResult {
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const xlsx = parseXlsxBuffer(bytes)
    return xlsx.ok ? { ok: true, format: 'xls', text: xlsx.text } : xlsx
  }
  if (!isOle2CompoundFile(bytes) && !bytes.includes(0)) {
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/u, '').trim()
    if (raw === '') return { ok: false, code: 'source-empty' }
    if (/<(?:table|Workbook|Worksheet|tr|td)\b/iu.test(raw)) {
      const text = stripHtmlOrXmlMarkup(raw)
      return text === '' ? { ok: false, code: 'source-empty' } : { ok: true, format: 'xls', text }
    }
    return { ok: true, format: 'xls', text: raw }
  }
  const runs = extractLegacyOleTextRuns(bytes)
  if (runs.length === 0) return { ok: false, code: 'source-empty' }
  return { ok: true, format: 'xls', text: runs.join('\n') }
}

export async function parseDocumentBuffer(fileName: string, bytes: Buffer): Promise<DocumentParseResult> {
  const ext = extname(fileName.trim()).toLowerCase()
  if (ext === '.pdf') return parsePdfBuffer(bytes)
  if (ext === '.docx') return parseDocxBuffer(bytes)
  if (ext === '.xlsx') return parseXlsxBuffer(bytes)
  if (ext === '.pptx') return parsePptxBuffer(bytes)
  if (ext === '.doc') return parseDocBuffer(bytes)
  if (ext === '.xls') return parseXlsBuffer(bytes)

  if (bytes.includes(0)) return { ok: false, code: 'source-unsupported-binary' }
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, code: 'source-unsupported-binary' }
  }
  const clean = decoded.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  if (clean.trim() === '') return { ok: false, code: 'source-empty' }
  return {
    ok: true,
    format: 'text',
    text: clean,
    validCharCount: countValidChars(clean),
    chapterCount: countChapters(clean, Math.max(1, Math.ceil(clean.length / 800))),
  }
}
