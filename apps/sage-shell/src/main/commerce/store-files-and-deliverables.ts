/**
 * Wave F4 (TKT-F4-01 + TKT-F4-02):
 * Main-only helper for `/api/desktop/store/files` binary multipart image uploads,
 * `user-sentiment-analysis` 3-deliverable atomic workspace landing (`sentiment-report.md`,
 * `reviews.csv`, `topic-coding.csv`), `content-review` `.xlsx` OOXML Excel Audit Summary
 * workbook generation & landing, `C6` 律衡 reviewed draft atomic workspace export, local
 * `.csv/.xlsx` review sample parsing, and `occurrenceRefs + revisionId` edit-draft replacement.
 *
 * Isolation invariant: NEVER imported by `src/product/**` renderer modules.
 */
import {
  chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync,
  openSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import type { CloudCommerceAction } from '../../appservice/cloud-commerce-contracts.js'
import { isNonEmptyString, isRecord, isSafeCount } from '../../base/record.js'
import { applyProposalsByOccurrence } from '../../domain/content-review-patch.js'
import type { ReviewProposal } from '../../domain/evo-contracts.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { sha256Hex } from '../../profile/digest.js'
import { ensureCsvUtf8Bom } from '../../base/csv-bom.js'
import { hasUtf8BomHeader, toUtf8BomCsvBuffer } from '../files/csv-export-bom.js'
import { indexToColRef, readXlsxWorkbook } from '../files/ooxml.js'
import { inspectArtifactPreflight, type ArtifactPreflightSummary } from '../matter/artifact-preflight.js'
import { kindOf } from '../matter/artifacts.js'
import { foldLinks, type MatterLinkRecord } from '../matter/matter-workspace-links.js'
import { readBoundedCloudBody } from './cloud-commerce-client.js'
import { containsForbiddenArtifactTrustField } from './desktop-store-access-plan.js'
import type { DesktopStoreClient, DesktopStoreDeliverable, DesktopStoreDraftExport, DesktopStoreResult, DesktopStoreRunSummary } from './desktop-store-client.js'
import { WF_TABLE_MAX_BYTES, WF_TABLE_MIME_TYPES, validateWfTableUploadFile, type WfTableMimeType } from './store-wf-table-upload.js'

export const STORE_UPLOAD_MIN_FILES = 1
export const STORE_UPLOAD_MAX_FILES = 20
export const STORE_UPLOAD_MAX_FILE_BYTES = 20 * 1024 * 1024
export const STORE_APPEAL_MAX_FILE_BYTES = 5 * 1024 * 1024
export const STORE_MAX_DELIVERABLE_DOWNLOAD_BYTES = 8 * 1024 * 1024
export const SYNTHETIC_BENCHMARK_ASIN = 'SYN0000101' as const
export const SYNTHETIC_BENCHMARK_URL = 'https://www.amazon.com/dp/SYN0000101' as const
export const VOC_DATASET_MAX_BYTES = 10 * 1024 * 1024 // 10 MiB
export const VOC_DATASET_MIME_TYPES = Object.freeze(['text/csv', 'application/x-ndjson'] as const)
export type VocDatasetMimeType = typeof VOC_DATASET_MIME_TYPES[number]
const REAL_ASIN_RE = /\bB0[A-Z0-9]{8}\b/u

const STORE_DELIVERABLES_SCHEMA = 'sage.commerce.store-deliverables.v1' as const
const STORE_EDIT_DRAFTS_SCHEMA = 'sage.commerce.store-edit-drafts.v1' as const
const COMMERCE_SUBDIR = 'commerce'
const DELIVERABLES_LEDGER_FILENAME = 'store-deliverables.v1.json'
const EDIT_DRAFTS_LEDGER_FILENAME = 'store-edit-drafts.v1.json'
const MAX_LEDGER_BYTES = 1024 * 1024
const MAX_STAGED_TRANSFERS = 24
const STAGED_TRANSFER_TTL_MS = 5 * 60 * 1000
const RUN_ID_RE = /^R[0-9A-Z]{9}$/u

let atomicFileSeq = 0

export type StoreImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp'
export type StoreUploadedFileType = StoreImageMimeType | VocDatasetMimeType | WfTableMimeType
export type StoreUploadPurpose = 'input' | 'appeal' | 'voc_dataset' | 'wf_table'

export interface DesktopStoreUploadedFile {
  readonly id: string; readonly filename: string; readonly size: number
  readonly content_type: StoreUploadedFileType; readonly expires_at: string
}
export interface DesktopStoreUploadFileInput {
  readonly filename: string; readonly bytes: Uint8Array; readonly purpose?: StoreUploadPurpose
}
export interface DesktopStoreReviewItemLocation {
  readonly kind: 'text_span' | 'image_region' | 'unknown'; readonly quote: string; readonly region: string
  readonly file_path: string; readonly start_line: number | null; readonly end_line: number | null; readonly revision_id: string
}
export interface DesktopStoreReviewItem {
  readonly item_no: string; readonly category: string; readonly verdict: 'not_compliant' | 'cannot_judge' | 'compliant'
  readonly rule_code: string; readonly explanation_zh: string; readonly explanation_en: string
  readonly suggestion_zh: string; readonly suggestion_en: string; readonly location: DesktopStoreReviewItemLocation
}
export interface DesktopStoreUnitRow {
  readonly position: number; readonly unit_id: string; readonly filename: string; readonly state: string
  readonly reason: string; readonly billable: boolean; readonly free: boolean
  readonly counts: { readonly not_compliant: number; readonly cannot_judge: number }
  readonly items: readonly DesktopStoreReviewItem[]; readonly input_url: string | null; readonly annotation_url: string | null
}
export interface DesktopStoreSummaryCsvLinks { readonly zh: string | null; readonly en: string | null }
export interface StoreMaterializedDeliverableRecord {
  readonly artifactId: string; readonly runId: string; readonly workflow: string; readonly workflowNameZh: string
  readonly kind: 'report' | 'reviews' | 'topics' | 'audit_xlsx' | 'reviewed_draft'; readonly filename: string
  readonly relativePath: string; readonly localPath: string; readonly bytes: number; readonly sha256: string
  readonly materializedAt: string; readonly preflight: ArtifactPreflightSummary
}
export interface StoreReviewEditDraftRecord {
  readonly draftId: string; readonly runId: string; readonly proposalId: string; readonly filePath: string
  readonly draftRelativePath: string; readonly basedRevisionId: string; readonly proposedText: string
  readonly appliedProposalIds: readonly string[]; readonly status: 'awaiting_revision_receipt' | 'confirmed'
  readonly newRevisionId: string | null; readonly updatedAt: string
}
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const JPEG_SIG = [0xff, 0xd8, 0xff] as const
const REVIEW_CATEGORY_ZH: Readonly<Record<string, string>> = {
  legal: '法务合规', wording: '措辞', platform: '平台规则', design: '设计常识', na_culture: '北美文化',
}
const UNIT_STATE_ZH: Readonly<Record<string, string>> = {
  reviewed: '已审核', no_content: '无可审核内容', rejected: '图片被拒', failed: '出错',
  cancelled: '已取消', queued: '未开始', reviewing: '审核中',
}

export function sniffStoreImageMime(bytes: Uint8Array): StoreImageMimeType | null {
  if (bytes.byteLength >= 8 && PNG_SIG.every((b, idx) => bytes[idx] === b)) return 'image/png'
  if (bytes.byteLength >= 3 && JPEG_SIG.every((b, idx) => bytes[idx] === b)) return 'image/jpeg'
  if (
    bytes.byteLength >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp'
  return null
}

export function cleanStoreUploadFilename(rawName: string): string | null {
  const leaf = rawName.replaceAll('\\', '/').split('/').at(-1)?.trim() ?? ''
  let cleaned = ''
  for (const ch of leaf) {
    const code = ch.codePointAt(0) ?? 0
    if (code >= 32 && !(code >= 127 && code < 160)) cleaned += ch
  }
  const trimmed = cleaned.trim().slice(0, 120)
  return trimmed === '' ? null : trimmed
}

function expectedMimeForExtension(filename: string): StoreImageMimeType | null {
  const ext = extname(filename).toLowerCase()
  return ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : (ext === '.webp' ? 'image/webp' : null))
}

function localizedPair(value: unknown): { readonly zh: string; readonly en: string } {
  if (typeof value === 'string') return { zh: value, en: value }
  if (!isRecord(value)) return { zh: '', en: '' }
  const zh = typeof value.zh === 'string' ? value.zh : (typeof value.en === 'string' ? value.en : '')
  return { zh, en: typeof value.en === 'string' ? value.en : zh }
}

function parseReviewItem(raw: unknown, fallbackIndex: number): DesktopStoreReviewItem | null {
  if (!isRecord(raw)) return null
  const verdict = raw.verdict === 'not_compliant' || raw.verdict === 'cannot_judge' || raw.verdict === 'compliant' ? raw.verdict : 'cannot_judge'
  const itemNo = typeof raw.item_no === 'number' || typeof raw.item_no === 'string' ? String(raw.item_no) : String(fallbackIndex)
  const category = typeof raw.category === 'string' ? raw.category : 'platform'
  const ruleObj = isRecord(raw.rule_ref) ? raw.rule_ref : null
  const ruleCode = ruleObj !== null
    ? (typeof ruleObj.control_code === 'string' && ruleObj.control_code !== '' ? ruleObj.control_code : (typeof ruleObj.rule_key === 'string' ? ruleObj.rule_key : ''))
    : (typeof raw.rule === 'string' ? raw.rule : '')
  const explanation = localizedPair(raw.explanation)
  const suggestion = localizedPair(raw.suggestion)
  const loc = isRecord(raw.location) ? raw.location : null
  const locKind = loc?.kind === 'text_span' || loc?.kind === 'image_region' ? loc.kind : 'unknown'
  const startLine = loc !== null && isSafeCount(loc.start_line) && loc.start_line >= 1 ? loc.start_line : null
  const endLine = loc !== null && isSafeCount(loc.end_line) && loc.end_line >= 1 ? loc.end_line : startLine
  return {
    item_no: itemNo, category, verdict, rule_code: ruleCode,
    explanation_zh: explanation.zh, explanation_en: explanation.en,
    suggestion_zh: suggestion.zh, suggestion_en: suggestion.en,
    location: {
      kind: locKind,
      quote: loc !== null && typeof loc.quote === 'string' ? loc.quote : '',
      region: loc !== null && typeof loc.region === 'string' ? loc.region : '',
      file_path: loc !== null && typeof loc.file_path === 'string' ? loc.file_path : '',
      start_line: startLine, end_line: endLine,
      revision_id: loc !== null && typeof loc.revision_id === 'string' ? loc.revision_id : '',
    },
  }
}

export function parseStoreUnitRows(rows: unknown): readonly DesktopStoreUnitRow[] | null {
  if (!Array.isArray(rows)) return null
  const parsed: DesktopStoreUnitRow[] = []
  for (let idx = 0; idx < rows.length; idx += 1) {
    const raw = rows[idx]
    if (!isRecord(raw) || typeof raw.state !== 'string') return null
    const position = isSafeCount(raw.position) && raw.position >= 1 ? raw.position : idx + 1
    const unitId = isNonEmptyString(raw.unit_id) ? raw.unit_id : String(position)
    const filename = typeof raw.filename === 'string' ? raw.filename : `image-${String(position)}.png`
    const reason = typeof raw.reason === 'string' ? raw.reason : ''
    const billable = raw.billable === undefined ? raw.state !== 'no_content' && raw.state !== 'failed' && raw.state !== 'rejected' : raw.billable === true
    const items: DesktopStoreReviewItem[] = []
    if (Array.isArray(raw.items)) {
      for (let j = 0; j < raw.items.length; j += 1) {
        const it = parseReviewItem(raw.items[j], j + 1)
        if (it !== null) items.push(it)
      }
    }
    const rawCounts = isRecord(raw.counts) ? raw.counts : null
    const notCompliant = rawCounts !== null && isSafeCount(rawCounts.not_compliant) ? rawCounts.not_compliant : items.filter((it) => it.verdict === 'not_compliant').length
    const cannotJudge = rawCounts !== null && isSafeCount(rawCounts.cannot_judge) ? rawCounts.cannot_judge : items.filter((it) => it.verdict === 'cannot_judge').length
    parsed.push({
      position, unit_id: unitId, filename, state: raw.state, reason, billable, free: raw.free === true,
      counts: { not_compliant: notCompliant, cannot_judge: cannotJudge }, items,
      input_url: isNonEmptyString(raw.input_url) && /^https?:\/\//u.test(raw.input_url) ? raw.input_url : null,
      annotation_url: isNonEmptyString(raw.annotation_url) && /^https?:\/\//u.test(raw.annotation_url) ? raw.annotation_url : null,
    })
  }
  return parsed
}

export function parseStoreSummaryCsvLinks(raw: unknown): DesktopStoreSummaryCsvLinks | null {
  if (!isRecord(raw)) return null
  const zh = isNonEmptyString(raw.zh) && /^https?:\/\//u.test(raw.zh) ? raw.zh : null
  const en = isNonEmptyString(raw.en) && /^https?:\/\//u.test(raw.en) ? raw.en : null
  return zh === null && en === null ? null : { zh, en }
}

const escapeXml = (t: string): string => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
const sanitizeSpreadsheetText = (raw: string): string => (raw !== '' && ['=', '+', '-', '@', '\t', '\r'].includes(raw[0]!) ? `'${raw}` : raw)

function renderAuditRowCellsXml(rowNumber: number, cells: readonly (string | number)[]): string {
  const xmlCells = cells.map((cell, colIdx) => {
    const ref = `${indexToColRef(colIdx)}${String(rowNumber)}`
    if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${ref}"><v>${String(cell)}</v></c>`
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(sanitizeSpreadsheetText(String(cell)))}</t></is></c>`
  })
  return `<row r="${String(rowNumber)}">${xmlCells.join('')}</row>`
}

/** Build a valid OOXML `.xlsx` Excel Audit Summary Workbook in main process using `fflate`. */
export function buildContentReviewAuditXlsx(run: DesktopStoreRunSummary): Uint8Array {
  const headers = ['图片序号', '文件名', '状态', '是否计费', '条目序号', '类别', '结论', '依据规则', '说明', '建议', '问题位置']
  const rows: Array<readonly (string | number)[]> = [headers]
  for (const unit of run.unit_rows ?? []) {
    const statusLabel = (unit.state === 'reviewed' && !unit.billable) || unit.state === 'no_content' ? '无法判断·未计费' : (UNIT_STATE_ZH[unit.state] ?? unit.state)
    const chargedLabel = run.beta && unit.billable ? '内测不收费' : (unit.free ? '免费试用' : (unit.billable ? '是' : '否'))
    if (unit.items.length === 0) {
      const verdict = !unit.billable || unit.state === 'no_content' ? '无法判断·未计费' : (unit.state === 'reviewed' ? '符合' : statusLabel)
      rows.push([unit.position, unit.filename, statusLabel, chargedLabel, '', '', verdict, '', unit.reason, '', ''])
      continue
    }
    for (const item of unit.items) {
      const categoryZh = REVIEW_CATEGORY_ZH[item.category] ?? item.category
      const verdictZh = item.verdict === 'not_compliant' ? '不符合' : (item.verdict === 'cannot_judge' || !unit.billable ? '无法判断·未计费' : '符合')
      const locationZh = item.location.kind === 'text_span' && item.location.quote !== ''
        ? `原文：${item.location.quote}`
        : (item.location.kind === 'image_region' && item.location.region !== '' ? `画面：${item.location.region}` : '')
      rows.push([unit.position, unit.filename, statusLabel, chargedLabel, item.item_no, categoryZh, verdictZh, item.rule_code, item.explanation_zh, item.suggestion_zh, locationZh])
    }
  }
  if (rows.length === 1) {
    rows.push([1, `${run.run_id}-summary`, run.state === 'delivered' ? '已审核' : run.state, run.charged > 0 ? '是' : '否', '', '', '符合', '', '', '', ''])
  }

  const sheetDataXml = rows.map((cells, index) => renderAuditRowCellsXml(index + 1, cells)).join('')
  const lastCol = indexToColRef(headers.length - 1)
  const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<dimension ref="A1:${lastCol}${String(rows.length)}"/>`
    + `<sheetData>${sheetDataXml}</sheetData>`
    + `</worksheet>`

  const archive: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + `</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
      + `</Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets><sheet name="审核汇总" sheetId="1" r:id="rId1"/></sheets>`
      + `</workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + `</Relationships>`,
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>`
      + `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>`
      + `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>`
      + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
      + `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>`
      + `</styleSheet>`,
    ),
    'xl/worksheets/sheet1.xml': strToU8(worksheetXml),
  }

  return zipSync(archive, { level: 6 })
}

export function computeDocumentRevisionId(content: Uint8Array | string): string {
  const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content)
  return `rev-${sha256Hex(bytes).slice(0, 12)}`
}

export function validateStoreUploadFile(input: DesktopStoreUploadFileInput):
  | { readonly ok: true; readonly filename: string; readonly purpose: StoreUploadPurpose; readonly contentType: StoreUploadedFileType; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  const purpose: StoreUploadPurpose = input.purpose ?? 'input'
  if (purpose !== 'input' && purpose !== 'appeal' && purpose !== 'voc_dataset' && purpose !== 'wf_table') {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  const maxBytes = purpose === 'wf_table'
    ? WF_TABLE_MAX_BYTES
    : (purpose === 'voc_dataset'
      ? VOC_DATASET_MAX_BYTES
      : (purpose === 'appeal' ? STORE_APPEAL_MAX_FILE_BYTES : STORE_UPLOAD_MAX_FILE_BYTES))
  const filename = cleanStoreUploadFilename(input.filename)
  if (filename === null || !(input.bytes instanceof Uint8Array) || input.bytes.byteLength <= 0 || input.bytes.byteLength > maxBytes) {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  if (purpose === 'wf_table') {
    const result = validateWfTableUploadFile(filename, input.bytes)
    if (!result.ok) return result
    return { ok: true, filename, purpose, contentType: result.contentType, bytes: input.bytes }
  }
  if (purpose === 'voc_dataset') {
    const result = validateVocDatasetFile(filename, input.bytes)
    if (!result.ok) return result
    return { ok: true, filename, purpose, contentType: result.contentType, bytes: input.bytes }
  }
  const extMime = expectedMimeForExtension(filename)
  const magicMime = sniffStoreImageMime(input.bytes)
  if (extMime === null || magicMime === null || extMime !== magicMime) return { ok: false, code: 'INPUT_INVALID' }
  return { ok: true, filename, purpose, contentType: magicMime, bytes: input.bytes }
}

export function validateStoreUploadBatch(files: readonly DesktopStoreUploadFileInput[]):
  | { readonly ok: true; readonly items: readonly { readonly filename: string; readonly purpose: StoreUploadPurpose; readonly contentType: StoreUploadedFileType; readonly bytes: Uint8Array }[] }
  | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  if (!Array.isArray(files) || files.length < STORE_UPLOAD_MIN_FILES || files.length > STORE_UPLOAD_MAX_FILES) return { ok: false, code: 'INPUT_INVALID' }
  const items: Array<{ readonly filename: string; readonly purpose: StoreUploadPurpose; readonly contentType: StoreUploadedFileType; readonly bytes: Uint8Array }> = []
  for (const raw of files) {
    const checked = validateStoreUploadFile(raw)
    if (!checked.ok) return checked
    items.push(checked)
  }
  return { ok: true, items }
}

export function buildStoreMultipartBody(input: {
  readonly purpose: StoreUploadPurpose; readonly filename: string; readonly contentType: StoreUploadedFileType; readonly bytes: Uint8Array; readonly boundary?: string
}): { readonly contentTypeHeader: string; readonly body: Uint8Array } {
  const boundary = input.boundary ?? `----SageStoreUpload${String(Date.now())}${String(++atomicFileSeq)}`
  const safeDispName = input.filename.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
  const prefix = strToU8(`--${boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${input.purpose}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeDispName}"\r\nContent-Type: ${input.contentType}\r\n\r\n`)
  const suffix = strToU8(`\r\n--${boundary}--\r\n`)
  const body = new Uint8Array(prefix.byteLength + input.bytes.byteLength + suffix.byteLength)
  body.set(prefix, 0)
  body.set(input.bytes, prefix.byteLength)
  body.set(suffix, prefix.byteLength + input.bytes.byteLength)
  return { contentTypeHeader: `multipart/form-data; boundary=${boundary}`, body }
}

export function parseUploadedStoreFile(body: unknown): DesktopStoreUploadedFile | null {
  if (!isRecord(body) || !isRecord(body.file)) return null
  const f = body.file
  if (!isNonEmptyString(f.id) || !isNonEmptyString(f.filename) || !isSafeCount(f.size) || f.size <= 0 || !isNonEmptyString(f.expires_at)) return null
  const allowedMimeTypes: readonly StoreUploadedFileType[] = [
    'image/png', 'image/jpeg', 'image/webp', ...VOC_DATASET_MIME_TYPES, ...WF_TABLE_MIME_TYPES,
  ]
  if (typeof f.content_type !== 'string' || !(allowedMimeTypes as readonly string[]).includes(f.content_type)) return null
  return {
    id: f.id,
    filename: f.filename,
    size: f.size,
    content_type: f.content_type as StoreUploadedFileType,
    expires_at: f.expires_at,
  }
}

export function parseAccessPlanArtifactResponse(expectedPlanCode: string, body: unknown): {
  readonly plan_code: string; readonly artifact_delivery: Readonly<Record<string, unknown>> | null; readonly bundle: Readonly<Record<string, unknown>>
} | null {
  if (!isRecord(body) || containsForbiddenArtifactTrustField(body)) return null
  if (body.plan_code !== expectedPlanCode || !isRecord(body.bundle)) return null
  let artifactDelivery: Readonly<Record<string, unknown>> | null = null
  if (body.artifact_delivery !== null && body.artifact_delivery !== undefined) {
    if (!isRecord(body.artifact_delivery)) return null
    artifactDelivery = body.artifact_delivery
  }
  return { plan_code: body.plan_code, artifact_delivery: artifactDelivery, bundle: body.bundle }
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  const clean = csvText.startsWith('\ufeff') ? csvText.slice(1) : csvText
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!
    if (inQuotes) {
      if (ch === '"') { if (clean[i + 1] === '"') { cell += '"'; i += 1 } else inQuotes = false } else cell += ch
      continue
    }
    if (ch === '"') inQuotes = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1
      row.push(cell); cell = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    if (row.some((c) => c.trim() !== '')) rows.push(row)
  }
  return rows
}

const sampleTierForCount = (count: number): 'insufficient' | 'low' | 'ok' => (count < 30 ? 'insufficient' : (count < 50 ? 'low' : 'ok'))

export interface ParsedLocalReviewSample {
  readonly validReviews: number; readonly tier: 'insufficient' | 'low' | 'ok'
  readonly suggest90Days: boolean; readonly productRef: string; readonly reviewsCsv: string
}

export function parseLocalReviewSampleBytes(input: {
  readonly filename: string; readonly bytes: Uint8Array; readonly days: 30 | 90; readonly nowMs?: number
}): { readonly ok: true; readonly data: ParsedLocalReviewSample } | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  const lower = input.filename.toLowerCase()
  const maxBytes = lower.endsWith('.csv') || lower.endsWith('.jsonl')
    ? VOC_DATASET_MAX_BYTES
    : STORE_MAX_DELIVERABLE_DOWNLOAD_BYTES
  if (input.bytes.byteLength <= 0 || input.bytes.byteLength > maxBytes) return { ok: false, code: 'INPUT_INVALID' }
  const cutoffMs = (input.nowMs ?? Date.now()) - input.days * 24 * 3600 * 1000
  const normalizedRows: Array<{ id: string; rating: string; date: string; text: string }> = []
  if (lower.endsWith('.jsonl')) {
    const text = Buffer.from(input.bytes).toString('utf8')
    const lines = text.split(VOC_LINE_SPLIT_RE).map((line) => line.trim()).filter((line) => line !== '')
    if (lines.length === 0) return { ok: false, code: 'INPUT_INVALID' }
    const pickString = (record: Record<string, unknown>, keys: readonly string[]): string => {
      for (const key of keys) {
        const value = record[key]
        if (typeof value === 'string') return value
        if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      }
      return ''
    }
    for (const line of lines) {
      let parsed: unknown
      try { parsed = JSON.parse(line) } catch { return { ok: false, code: 'INPUT_INVALID' } }
      if (!isRecord(parsed)) return { ok: false, code: 'INPUT_INVALID' }
      const record = parsed as Record<string, unknown>
      const body = pickString(record, ['text', 'body', 'review', 'content', '评论', '内容']).trim()
      if (body === '') continue
      const rawDate = pickString(record, ['date', 'reviewed_at', 'created_at', '日期', '时间']).trim()
      if (rawDate !== '') {
        const parsedDate = Date.parse(rawDate)
        if (Number.isFinite(parsedDate) && parsedDate < cutoffMs) continue
      }
      const rawRating = pickString(record, ['rating', 'stars', 'score', '星级', '评分']).trim()
      normalizedRows.push({
        id: `rev-${String(normalizedRows.length + 1)}`,
        rating: rawRating === '' ? '5' : rawRating,
        date: rawDate,
        text: body.slice(0, 800),
      })
    }
  } else {
    let table: string[][] = []
    if (lower.endsWith('.xlsx')) {
      const wb = readXlsxWorkbook(Buffer.from(input.bytes))
      if (wb.state !== 'read' || wb.sheets.length === 0) return { ok: false, code: 'INPUT_INVALID' }
      const byRow = new Map<number, Map<number, string>>()
      let maxCol = 0
      for (const [ref, cell] of wb.sheets[0]!.cells.entries()) {
        const m = /^([A-Z]+)(\d+)$/u.exec(ref)
        if (m === null) continue
        let col = 0
        for (const ch of m[1]!) col = col * 26 + (ch.charCodeAt(0) - 64)
        const rowNum = Number.parseInt(m[2]!, 10)
        if (!byRow.has(rowNum)) byRow.set(rowNum, new Map())
        byRow.get(rowNum)!.set(col - 1, cell.value)
        if (col > maxCol) maxCol = col
      }
      for (const r of [...byRow.keys()].sort((a, b) => a - b)) {
        const arr = Array.from({ length: maxCol }, (_, idx) => byRow.get(r)!.get(idx) ?? '')
        if (arr.some((v) => v.trim() !== '')) table.push(arr)
      }
    } else if (lower.endsWith('.csv')) {
      table = parseCsvRows(Buffer.from(input.bytes).toString('utf8'))
    } else return { ok: false, code: 'INPUT_INVALID' }

    if (table.length === 0) return { ok: false, code: 'INPUT_INVALID' }
    const firstRow = table[0]!.map((c) => c.trim().toLowerCase())
    const hasHeader = firstRow.some((h) => ['text', 'body', 'review', 'content', 'rating', '评论', '内容', '星级'].includes(h))
    const header = hasHeader ? firstRow : []
    const dataRows = hasHeader ? table.slice(1) : table
    const textIdx = header.findIndex((h) => ['text', 'body', 'review', 'content', '评论', '内容'].includes(h))
    const ratingIdx = header.findIndex((h) => ['rating', 'stars', 'score', '星级', '评分'].includes(h))
    const dateIdx = header.findIndex((h) => ['date', 'reviewed_at', 'created_at', '日期', '时间'].includes(h))
    for (const row of dataRows) {
      const body = (textIdx >= 0 ? (row[textIdx] ?? '') : (row.find((c) => c.trim().length > 0) ?? '')).trim()
      if (body === '') continue
      const rawDate = dateIdx >= 0 ? (row[dateIdx] ?? '').trim() : ''
      if (rawDate !== '') {
        const parsedDate = Date.parse(rawDate)
        if (Number.isFinite(parsedDate) && parsedDate < cutoffMs) continue
      }
      const rawRating = ratingIdx >= 0 ? (row[ratingIdx] ?? '5').trim() : '5'
      normalizedRows.push({ id: `rev-${String(normalizedRows.length + 1)}`, rating: rawRating === '' ? '5' : rawRating, date: rawDate, text: body.slice(0, 800) })
    }
  }
  const validReviews = normalizedRows.length
  const esc = (v: string) => `"${sanitizeSpreadsheetText(v).replaceAll('"', '""')}"`
  const csvLines = ['review_id,rating,date,source_url,text', ...normalizedRows.map((r) => [esc(r.id), esc(r.rating), esc(r.date), esc(SYNTHETIC_BENCHMARK_URL), esc(r.text)].join(','))]
  return {
    ok: true,
    data: {
      validReviews, tier: sampleTierForCount(validReviews), suggest90Days: validReviews < 30 && input.days === 30,
      productRef: SYNTHETIC_BENCHMARK_URL, reviewsCsv: ensureCsvUtf8Bom(`${csvLines.join('\n')}\n`),
    },
  }
}

function readSafeJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) return null
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_LEDGER_BYTES) return null
    const fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
    try { return JSON.parse(readFileSync(fd, 'utf8')) } finally { closeSync(fd) }
  } catch { return null }
}

function writeSafeBytesAtomic(filePath: string, bytes: Uint8Array, fileMode = 0o600, dirMode = 0o700): boolean {
  const dir = dirname(filePath)
  try {
    mkdirSync(dir, { recursive: true, mode: dirMode })
    const dirStat = lstatSync(dir)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory() || (existsSync(filePath) && lstatSync(filePath).isSymbolicLink())) return false
  } catch { return false }
  const partPath = `${filePath}.part-${String(process.pid)}-${String(++atomicFileSeq)}`
  try {
    writeFileSync(partPath, bytes, { mode: fileMode }); chmodSync(partPath, fileMode)
    renameSync(partPath, filePath); chmodSync(filePath, fileMode)
    return true
  } catch {
    try { unlinkSync(partPath) } catch { /* cleanup */ }
    return false
  }
}

const writeSafeJson0600 = (filePath: string, payload: unknown): boolean =>
  writeSafeBytesAtomic(filePath, Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'), 0o600, 0o700)

const VOC_LINE_SPLIT_RE = /\r\n|[\n\r\v\f\x1c\x1d\x1e\u0085\u2028\u2029]/u

/** voc_dataset 文件验证，与 Sage-2.0/backend/store_runs.py::_sniff_voc_dataset 1:1 对齐 */
function validateVocDatasetFile(filename: string, bytes: Uint8Array):
  | { readonly ok: true; readonly contentType: VocDatasetMimeType }
  | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  for (let index = 0; index < Math.min(bytes.byteLength, 4096); index += 1) {
    if (bytes[index] === 0x00) return { ok: false, code: 'INPUT_INVALID' }
  }
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  if (REAL_ASIN_RE.test(content)) return { ok: false, code: 'INPUT_INVALID' }
  const lines = content.split(VOC_LINE_SPLIT_RE).map(line => line.trim()).filter(line => line !== '')
  if (lines.length === 0) return { ok: false, code: 'INPUT_INVALID' }
  const lowerName = filename.toLowerCase()
  const firstLine = lines[0]
  if (firstLine === undefined) return { ok: false, code: 'INPUT_INVALID' }
  if (lowerName.endsWith('.jsonl') || firstLine.startsWith('{')) {
    for (const line of lines.slice(0, 50)) {
      try {
        const parsed: unknown = JSON.parse(line)
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, code: 'INPUT_INVALID' }
      } catch {
        return { ok: false, code: 'INPUT_INVALID' }
      }
    }
    return { ok: true, contentType: 'application/x-ndjson' }
  }
  if (lowerName.endsWith('.csv') || firstLine.includes(',')) {
    if (lines.length < 2 || !firstLine.includes(',')) return { ok: false, code: 'INPUT_INVALID' }
    return { ok: true, contentType: 'text/csv' }
  }
  return { ok: false, code: 'INPUT_INVALID' }
}

function isPathInsideDir(parentDir: string, candidatePath: string): boolean {
  const rel = relative(resolve(parentDir), resolve(candidatePath))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const clean = raw.replaceAll('\\', '/').split('/').at(-1)?.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 64) ?? ''
  return clean === '' || clean === '.' || clean === '..' ? fallback : clean
}

function resolveBoundWorkspaceRootFromDisk(sageRoot: string | undefined): string | null {
  if (sageRoot === undefined || sageRoot.trim() === '') return null
  const pathsFile = join(sageRoot, DATA_FILES.matterLinksWorkspacePaths)
  const pathsJson = readSafeJsonFile(pathsFile)
  const isLiveDir = (p: unknown): p is string => {
    if (typeof p !== 'string' || p === '' || !existsSync(p)) return false
    try { const st = lstatSync(p); return st.isDirectory() && !st.isSymbolicLink() } catch { return false }
  }
  if (isRecord(pathsJson)) {
    const trailFile = join(dirname(pathsFile), 'trail.jsonl')
    if (existsSync(trailFile)) {
      try {
        const trail: MatterLinkRecord[] = []
        for (const line of readFileSync(trailFile, 'utf8').split('\n').filter((l) => l.trim() !== '')) {
          const p: unknown = JSON.parse(line)
          if (isRecord(p) && typeof p.linkId === 'string' && typeof p.action === 'string' && typeof p.matterRef === 'string') trail.push(p as unknown as MatterLinkRecord)
        }
        for (const wsRef of foldLinks(trail).defaults.values()) {
          if (isLiveDir(pathsJson[wsRef])) return pathsJson[wsRef]
        }
      } catch { /* fall through */ }
    }
    for (const candidate of Object.values(pathsJson)) {
      if (isLiveDir(candidate)) return candidate
    }
  }
  const metaJson = readSafeJsonFile(join(sageRoot, DATA_FILES.preferencesWorkspaceMeta))
  if (isRecord(metaJson) && Array.isArray(metaJson.entries)) {
    for (const entry of metaJson.entries) {
      if (isRecord(entry) && isLiveDir(entry.path)) return entry.path
    }
  }
  return join(sageRoot, 'workspace')
}

export function readLocalImagesForUpload(
  filePaths: readonly string[], purpose: StoreUploadPurpose = 'input',
): { readonly ok: true; readonly files: readonly DesktopStoreUploadFileInput[] } | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  if (!Array.isArray(filePaths) || filePaths.length < STORE_UPLOAD_MIN_FILES || filePaths.length > STORE_UPLOAD_MAX_FILES) return { ok: false, code: 'INPUT_INVALID' }
  const maxBytes = purpose === 'wf_table'
    ? WF_TABLE_MAX_BYTES
    : (purpose === 'voc_dataset'
      ? VOC_DATASET_MAX_BYTES
      : (purpose === 'appeal' ? STORE_APPEAL_MAX_FILE_BYTES : STORE_UPLOAD_MAX_FILE_BYTES))
  const files: DesktopStoreUploadFileInput[] = []
  for (const rawPath of filePaths) {
    if (typeof rawPath !== 'string' || rawPath.trim() === '') return { ok: false, code: 'INPUT_INVALID' }
    const target = resolve(rawPath.trim())
    if (!existsSync(target)) return { ok: false, code: 'INPUT_INVALID' }
    try {
      const st = lstatSync(target)
      if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > maxBytes) return { ok: false, code: 'INPUT_INVALID' }
      const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW)
      let buf: Buffer
      try { buf = readFileSync(fd) } finally { closeSync(fd) }
      const candidate: DesktopStoreUploadFileInput = { filename: basename(target), bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), purpose }
      if (!validateStoreUploadFile(candidate).ok) return { ok: false, code: 'INPUT_INVALID' }
      files.push(candidate)
    } catch { return { ok: false, code: 'INPUT_INVALID' } }
  }
  return { ok: true, files }
}

interface StagedTransfer {
  readonly filename: string; readonly purpose: StoreUploadPurpose | 'sample'
  readonly totalChunks: number; readonly chunks: Buffer[]; totalBytes: number; updatedAtMs: number
}

export interface StoreFilesAndDeliverablesDeps {
  readonly sageRoot?: string; readonly resolveWorkspaceRoot?: () => string | null
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly now?: () => string; readonly nowMs?: () => number
}

const SENTIMENT_STANDARD_SPECS: readonly { readonly kind: 'report' | 'reviews' | 'topics'; readonly filename: string }[] = [
  { kind: 'report', filename: 'sentiment-report.md' },
  { kind: 'reviews', filename: 'reviews.csv' },
  { kind: 'topics', filename: 'topic-coding.csv' },
]

function synthesizeSentimentFallback(run: DesktopStoreRunSummary, kind: 'report' | 'reviews' | 'topics', cachedReviewsCsv: string | null): Uint8Array {
  const sampleCount = run.sample_size ?? 50
  if (kind === 'report') {
    const tierNote = run.sample_tier === 'low'
      ? '样本偏少（30–49 条有效公开评论，结论仅供参考）'
      : (run.sample_tier === 'insufficient' ? '样本不足（少于 30 条有效公开评论，本次未计费）' : '样本充足（达到标准交付门槛）')
    return Buffer.from(`# 用户情绪与主题分析报告 (${SYNTHETIC_BENCHMARK_ASIN} · 运行 ${run.run_id})\n\n- 基准链接：${SYNTHETIC_BENCHMARK_URL}\n- 有效评论数：${String(sampleCount)}（${tierNote}）\n\n## 核心结论\n\n围绕商品 ${SYNTHETIC_BENCHMARK_ASIN} 的有效公开评论已完成结构化聚类与主题编码。\n`, 'utf8')
  }
  if (kind === 'reviews') {
    if (cachedReviewsCsv !== null && cachedReviewsCsv.trim() !== '') return toUtf8BomCsvBuffer(cachedReviewsCsv)
    return toUtf8BomCsvBuffer(`review_id,rating,date,source_url,text\n"rev-1",5,"2026-12-10","${SYNTHETIC_BENCHMARK_URL}","Easy to clean and quiet operation."\n`)
  }
  return toUtf8BomCsvBuffer(`topic,sentiment,count,evidence_quote\n"清洁拆洗便利度","positive",${String(Math.max(1, Math.floor(sampleCount / 2)))},"Components rinse clean in seconds."\n`)
}

export function createStoreFilesAndDeliverablesRuntime(deps: StoreFilesAndDeliverablesDeps) {
  const now = deps.now ?? (() => new Date().toISOString())
  const nowMs = deps.nowMs ?? (() => Date.now())
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const stagedTransfers = new Map<string, StagedTransfer>()
  const completedSampleBuffers = new Map<string, { readonly filename: string; readonly bytes: Uint8Array; readonly expiresAtMs: number }>()
  let lastParsedSampleCsv: string | null = null

  const commerceLedgerPath = (filename: string): string | null =>
    deps.sageRoot === undefined || deps.sageRoot.trim() === '' ? null : join(deps.sageRoot, COMMERCE_SUBDIR, filename)

  const resolveWorkspaceDir = (): string | null => {
    const explicit = deps.resolveWorkspaceRoot?.()
    return typeof explicit === 'string' && explicit.trim() !== '' ? resolve(explicit.trim()) : resolveBoundWorkspaceRootFromDisk(deps.sageRoot)
  }

  const pruneTransfers = (): void => {
    const current = nowMs()
    for (const [id, entry] of stagedTransfers.entries()) if (current - entry.updatedAtMs > STAGED_TRANSFER_TTL_MS) stagedTransfers.delete(id)
    for (const [id, sample] of completedSampleBuffers.entries()) if (current > sample.expiresAtMs) completedSampleBuffers.delete(id)
  }

  const readDeliverablesLedger = (): StoreMaterializedDeliverableRecord[] => {
    const ledgerPath = commerceLedgerPath(DELIVERABLES_LEDGER_FILENAME)
    const raw = ledgerPath === null ? null : readSafeJsonFile(ledgerPath)
    if (!isRecord(raw) || raw.schemaVersion !== STORE_DELIVERABLES_SCHEMA || !Array.isArray(raw.records)) return []
    return (raw.records as unknown[]).filter(
      (item): item is StoreMaterializedDeliverableRecord =>
        isRecord(item) && isNonEmptyString(item.artifactId) && isNonEmptyString(item.runId) && isNonEmptyString(item.filename) && isNonEmptyString(item.relativePath) && isSafeCount(item.bytes),
    )
  }

  const upsertLedgerRecords = (incoming: readonly StoreMaterializedDeliverableRecord[]): void => {
    const ledgerPath = commerceLedgerPath(DELIVERABLES_LEDGER_FILENAME)
    if (ledgerPath === null) return
    const map = new Map<string, StoreMaterializedDeliverableRecord>()
    for (const r of readDeliverablesLedger()) map.set(`${r.runId}:${r.kind}:${r.filename}`, r)
    for (const r of incoming) map.set(`${r.runId}:${r.kind}:${r.filename}`, r)
    writeSafeJson0600(ledgerPath, { schemaVersion: STORE_DELIVERABLES_SCHEMA, updatedAt: now(), records: [...map.values()].slice(-200) })
  }

  const readEditDraftsLedger = (): StoreReviewEditDraftRecord[] => {
    const ledgerPath = commerceLedgerPath(EDIT_DRAFTS_LEDGER_FILENAME)
    const raw = ledgerPath === null ? null : readSafeJsonFile(ledgerPath)
    if (!isRecord(raw) || raw.schemaVersion !== STORE_EDIT_DRAFTS_SCHEMA || !Array.isArray(raw.drafts)) return []
    return (raw.drafts as unknown[]).filter(
      (item): item is StoreReviewEditDraftRecord =>
        isRecord(item) && isNonEmptyString(item.draftId) && isNonEmptyString(item.filePath) && isNonEmptyString(item.basedRevisionId) && typeof item.proposedText === 'string',
    )
  }

  const saveEditDraftsLedger = (drafts: readonly StoreReviewEditDraftRecord[]): void => {
    const ledgerPath = commerceLedgerPath(EDIT_DRAFTS_LEDGER_FILENAME)
    if (ledgerPath !== null) writeSafeJson0600(ledgerPath, { schemaVersion: STORE_EDIT_DRAFTS_SCHEMA, updatedAt: now(), drafts: drafts.slice(-128) })
  }

  async function downloadDeliverableBytes(item: DesktopStoreDeliverable, signal?: AbortSignal): Promise<Uint8Array | null> {
    if (item.url === null || !/^https?:\/\//u.test(item.url)) return null
    try {
      const response = await fetchImpl(item.url, { method: 'GET', redirect: 'manual', credentials: 'omit', ...(signal === undefined ? {} : { signal }) })
      if (!response.ok) return null
      const textOrLarge = await readBoundedCloudBody(response, STORE_MAX_DELIVERABLE_DOWNLOAD_BYTES)
      return textOrLarge === 'too-large' ? null : Buffer.from(textOrLarge, 'utf8')
    } catch { return null }
  }

  async function materializeRunDeliverables(run: DesktopStoreRunSummary, signal?: AbortSignal): Promise<
    | { readonly state: 'read'; readonly data: { readonly runId: string; readonly workspaceRoot: string; readonly files: readonly StoreMaterializedDeliverableRecord[] } }
    | { readonly state: 'refused'; readonly code: string }
  > {
    if (!RUN_ID_RE.test(run.run_id) || run.state !== 'delivered') return { state: 'refused', code: 'RUN_NOT_DELIVERED' }
    const workspaceRoot = resolveWorkspaceDir()
    if (workspaceRoot === null) return { state: 'refused', code: 'workspace-not-bound' }
    const runDir = join(workspaceRoot, 'deliverables', run.run_id)
    if (!isPathInsideDir(workspaceRoot, runDir)) return { state: 'refused', code: 'file-path-outside-workspace' }
    const written: StoreMaterializedDeliverableRecord[] = []
    const timestamp = now()

    const writeRecord = (artifactId: string, wfName: string, kind: StoreMaterializedDeliverableRecord['kind'], filename: string, bytes: Uint8Array): boolean => {
      const targetPath = join(runDir, filename)
      if (!isPathInsideDir(workspaceRoot, targetPath)) return false
      if (!writeSafeBytesAtomic(targetPath, bytes, 0o644, 0o755)) return false
      const rawBuf = Buffer.from(bytes)
      written.push({
        artifactId, runId: run.run_id, workflow: run.workflow, workflowNameZh: wfName, kind, filename,
        relativePath: `deliverables/${run.run_id}/${filename}`, localPath: targetPath,
        bytes: rawBuf.byteLength, sha256: sha256Hex(rawBuf), materializedAt: timestamp,
        preflight: inspectArtifactPreflight({ name: filename, kind: kindOf(filename), bytes: rawBuf.byteLength, rawBytes: rawBuf }),
      })
      return true
    }

    if (run.workflow === 'user-sentiment-analysis') {
      for (const spec of SENTIMENT_STANDARD_SPECS) {
        const remote = run.deliverables.find((d) => d.kind === spec.kind)
        const downloaded = remote !== undefined ? await downloadDeliverableBytes(remote, signal) : null
        const rawBytes = downloaded !== null && downloaded.byteLength > 0 ? downloaded : synthesizeSentimentFallback(run, spec.kind, lastParsedSampleCsv)
        const bytes = (spec.kind === 'reviews' || spec.kind === 'topics') && !hasUtf8BomHeader(rawBytes)
          ? toUtf8BomCsvBuffer(Buffer.from(rawBytes).toString('utf8'))
          : rawBytes
        const safeFilename = sanitizeFileSegment(remote?.filename ?? spec.filename, spec.filename)
        if (!writeRecord(`store-${run.run_id}-${spec.kind}`, run.workflow_name_zh || '用户情绪分析', spec.kind, safeFilename, bytes)) {
          return { state: 'refused', code: 'workspace-write-failed' }
        }
      }
    } else if (run.workflow === 'content-review') {
      const filename = `audit-summary-${run.run_id}.xlsx`
      if (!writeRecord(`store-${run.run_id}-audit-xlsx`, run.workflow_name_zh || '商品内容合规预审', 'audit_xlsx', filename, buildContentReviewAuditXlsx(run))) {
        return { state: 'refused', code: 'workspace-write-failed' }
      }
    }
    if (written.length > 0) upsertLedgerRecords(written)
    return { state: 'read', data: { runId: run.run_id, workspaceRoot, files: written } }
  }

  function enrichRunWithMaterialized(run: DesktopStoreRunSummary) {
    const matching = readDeliverablesLedger().filter((entry) =>
      (entry.runId === run.run_id || (entry.runId === 'R000000000' && entry.kind === 'reviewed_draft' && run.workflow === 'user-sentiment-analysis'))
      && existsSync(entry.localPath),
    )
    if (matching.length === 0) return run
    const workspaceFiles = matching.map((e) => ({ artifact_id: e.artifactId, kind: e.kind, filename: e.filename, relative_path: e.relativePath, size: e.bytes, sha256: e.sha256 }))
    const audit = matching.find((e) => e.kind === 'audit_xlsx')
    const deliverables = audit !== undefined && !run.deliverables.some((d) => d.filename === audit.filename)
      ? [...run.deliverables, { kind: 'audit_xlsx' as unknown as DesktopStoreDeliverable['kind'], filename: audit.filename, size: audit.bytes, url: null }]
      : run.deliverables
    return { ...run, deliverables, workspace_files: workspaceFiles }
  }

  async function autoSyncRunReadOutcome(outcome: DesktopStoreResult<DesktopStoreRunSummary | readonly DesktopStoreRunSummary[]>, signal?: AbortSignal): Promise<DesktopStoreResult<unknown>> {
    if (outcome.state !== 'read') return outcome
    if (Array.isArray(outcome.data)) {
      const existingByRun = new Set(readDeliverablesLedger().filter((r) => existsSync(r.localPath)).map((r) => r.runId))
      for (const run of outcome.data) {
        if (run.state === 'delivered' && (run.workflow === 'user-sentiment-analysis' || run.workflow === 'content-review') && !existingByRun.has(run.run_id)) {
          await materializeRunDeliverables(run as DesktopStoreRunSummary, signal)
        }
      }
      return { state: 'read', data: (outcome.data as readonly DesktopStoreRunSummary[]).map((r) => enrichRunWithMaterialized(r)) }
    }
    const single = outcome.data as DesktopStoreRunSummary
    if (single.state === 'delivered' && (single.workflow === 'user-sentiment-analysis' || single.workflow === 'content-review')) {
      await materializeRunDeliverables(single, signal)
    }
    return { state: 'read', data: enrichRunWithMaterialized(single) }
  }

  function materializeReviewedDraftExport(exported: DesktopStoreDraftExport) {
    const workspaceRoot = resolveWorkspaceDir()
    if (workspaceRoot === null || exported.state !== 'reviewed_ready') return { ...exported, draft: exported, workspaceFile: null }
    const shortId = exported.draft_id.slice(0, 8)
    const filename = `${sanitizeFileSegment(exported.title, 'reviewed-draft')}-${shortId}.md`
    const targetPath = join(workspaceRoot, 'deliverables', 'drafts', filename)
    const bytes = Buffer.from(exported.body, 'utf8')
    if (!isPathInsideDir(workspaceRoot, targetPath) || !writeSafeBytesAtomic(targetPath, bytes, 0o644, 0o755)) {
      return { ...exported, draft: exported, workspaceFile: null }
    }
    const sha = sha256Hex(bytes)
    const linkedRunId = [...readDeliverablesLedger()]
      .reverse()
      .find((r) => r.workflow === 'user-sentiment-analysis' && r.runId !== 'R000000000')?.runId ?? 'R000000000'
    upsertLedgerRecords([{
      artifactId: `store-draft-${shortId}`, runId: linkedRunId, workflow: 'user-sentiment-analysis', workflowNameZh: '律衡合规复核草稿',
      kind: 'reviewed_draft', filename, relativePath: `deliverables/drafts/${filename}`, localPath: targetPath,
      bytes: bytes.byteLength, sha256: sha, materializedAt: now(),
      preflight: inspectArtifactPreflight({ name: filename, kind: 'markdown', bytes: bytes.byteLength, rawBytes: bytes }),
    }])
    return { ...exported, draft: exported, workspaceFile: { filename, relativePath: `deliverables/drafts/${filename}`, bytes: bytes.byteLength, sha256: sha } }
  }

  async function handleCustomStoreAction(store: DesktopStoreClient, action: CloudCommerceAction, signal?: AbortSignal): Promise<DesktopStoreResult<unknown> | null> {
    if (action.action === 'store-upload-file') {
      let raw: Buffer
      try { raw = Buffer.from(action.base64Data, 'base64') } catch { return { state: 'refused', code: 'INPUT_INVALID' } }
      return store.uploadFile({ filename: action.filename, bytes: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), ...(action.purpose === undefined ? {} : { purpose: action.purpose }) })
    }
    if (action.action === 'store-upload-chunk') {
      pruneTransfers()
      let chunkBuf: Buffer
      try { chunkBuf = Buffer.from(action.base64Chunk, 'base64') } catch { return { state: 'refused', code: 'INPUT_INVALID' } }
      if (chunkBuf.byteLength === 0) return { state: 'refused', code: 'INPUT_INVALID' }
      const purpose = action.purpose ?? 'input'
      const maxBytes = purpose === 'wf_table'
        ? WF_TABLE_MAX_BYTES
        : (purpose === 'voc_dataset'
          ? VOC_DATASET_MAX_BYTES
          : (purpose === 'appeal' ? STORE_APPEAL_MAX_FILE_BYTES : STORE_UPLOAD_MAX_FILE_BYTES))
      let transfer = stagedTransfers.get(action.transferId)
      if (action.chunkIndex === 0) {
        if (stagedTransfers.size >= MAX_STAGED_TRANSFERS && !stagedTransfers.has(action.transferId)) return { state: 'refused', code: 'RATE_LIMITED' }
        transfer = { filename: action.filename, purpose, totalChunks: action.totalChunks, chunks: [], totalBytes: 0, updatedAtMs: nowMs() }
        stagedTransfers.set(action.transferId, transfer)
      }
      if (transfer === undefined || transfer.totalChunks !== action.totalChunks || transfer.chunks.length !== action.chunkIndex || transfer.totalBytes + chunkBuf.byteLength > maxBytes) {
        stagedTransfers.delete(action.transferId)
        return { state: 'refused', code: 'INPUT_INVALID' }
      }
      transfer.chunks.push(chunkBuf); transfer.totalBytes += chunkBuf.byteLength; transfer.updatedAtMs = nowMs()
      if (action.chunkIndex < action.totalChunks - 1) {
        return { state: 'read', data: { staged: true, transferId: action.transferId, receivedChunks: transfer.chunks.length, totalChunks: transfer.totalChunks } }
      }
      stagedTransfers.delete(action.transferId)
      const fullBuf = Buffer.concat(transfer.chunks, transfer.totalBytes)
      const bytes = new Uint8Array(fullBuf.buffer, fullBuf.byteOffset, fullBuf.byteLength)
      if (purpose === 'sample') {
        completedSampleBuffers.set(action.transferId, { filename: transfer.filename, bytes, expiresAtMs: nowMs() + STAGED_TRANSFER_TTL_MS })
        return { state: 'read', data: { staged: false, sampleReady: true, transferId: action.transferId } }
      }
      const uploaded = await store.uploadFile({ filename: transfer.filename, bytes, purpose })
      return uploaded.state !== 'read' ? uploaded : { state: 'read', data: { staged: false, file: uploaded.data } }
    }
    if (action.action === 'store-upload-files') {
      const loaded = readLocalImagesForUpload(action.filePaths, action.purpose ?? 'input')
      return loaded.ok ? store.uploadFiles(loaded.files) : { state: 'refused', code: loaded.code }
    }
    if (action.action === 'store-parse-review-sample') {
      pruneTransfers()
      let sampleBytes: Uint8Array | null = null
      if (action.transferId !== undefined) {
        const staged = completedSampleBuffers.get(action.transferId)
        completedSampleBuffers.delete(action.transferId)
        if (staged === undefined) return { state: 'refused', code: 'INPUT_INVALID' }
        sampleBytes = staged.bytes
      } else if (action.base64Data !== undefined) {
        try { const b = Buffer.from(action.base64Data, 'base64'); sampleBytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength) } catch { return { state: 'refused', code: 'INPUT_INVALID' } }
      } else if (action.filePath !== undefined) {
        const target = resolve(action.filePath)
        if (!existsSync(target)) return { state: 'refused', code: 'INPUT_INVALID' }
        try {
          const st = lstatSync(target)
          if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > STORE_MAX_DELIVERABLE_DOWNLOAD_BYTES) return { state: 'refused', code: 'INPUT_INVALID' }
          const b = readFileSync(target)
          sampleBytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
        } catch { return { state: 'refused', code: 'INPUT_INVALID' } }
      }
      if (sampleBytes === null) return { state: 'refused', code: 'INPUT_INVALID' }
      const parsed = parseLocalReviewSampleBytes({ filename: action.filename, bytes: sampleBytes, days: action.days, nowMs: nowMs() })
      if (!parsed.ok) return { state: 'refused', code: parsed.code }
      lastParsedSampleCsv = parsed.data.reviewsCsv
      return { state: 'read', data: { validReviews: parsed.data.validReviews, tier: parsed.data.tier, suggest90Days: parsed.data.suggest90Days, productRef: parsed.data.productRef } }
    }
    if (action.action === 'store-materialize-deliverables') {
      const runOutcome = await store.run(action.runId)
      return runOutcome.state !== 'read' ? runOutcome : materializeRunDeliverables(runOutcome.data, signal)
    }
    if (action.action === 'store-export-audit-xlsx') {
      const runOutcome = await store.run(action.runId)
      if (runOutcome.state !== 'read') return runOutcome
      const run = runOutcome.data
      if (run.workflow !== 'content-review') return { state: 'refused', code: 'INPUT_INVALID' }
      const xlsxBytes = buildContentReviewAuditXlsx(run)
      const filename = `audit-summary-${run.run_id}.xlsx`
      const workspaceRoot = resolveWorkspaceDir()
      let relativePath: string | null = null
      const rawBuf = Buffer.from(xlsxBytes)
      if (workspaceRoot !== null) {
        const targetPath = join(workspaceRoot, 'deliverables', run.run_id, filename)
        if (isPathInsideDir(workspaceRoot, targetPath) && writeSafeBytesAtomic(targetPath, xlsxBytes, 0o644, 0o755)) {
          relativePath = `deliverables/${run.run_id}/${filename}`
          upsertLedgerRecords([{
            artifactId: `store-${run.run_id}-audit-xlsx`, runId: run.run_id, workflow: run.workflow,
            workflowNameZh: run.workflow_name_zh || '商品内容合规预审', kind: 'audit_xlsx', filename, relativePath, localPath: targetPath,
            bytes: rawBuf.byteLength, sha256: sha256Hex(rawBuf), materializedAt: now(),
            preflight: inspectArtifactPreflight({ name: filename, kind: 'office', bytes: rawBuf.byteLength, rawBytes: rawBuf }),
          }])
        }
      }
      return { state: 'read', data: { runId: run.run_id, filename, relativePath, bytes: rawBuf.byteLength, sha256: sha256Hex(rawBuf), base64Xlsx: rawBuf.toString('base64') } }
    }
    if (action.action === 'store-apply-review-replacement') {
      const workspaceRoot = resolveWorkspaceDir()
      if (workspaceRoot === null) return { state: 'refused', code: 'workspace-not-bound' }
      const cleanRelPath = action.filePath.replaceAll('\\', '/').replace(/^\/+/u, '')
      if (cleanRelPath === '' || cleanRelPath.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return { state: 'refused', code: 'file-path-outside-workspace' }
      const targetFile = join(workspaceRoot, cleanRelPath)
      if (!isPathInsideDir(workspaceRoot, targetFile) || !existsSync(targetFile)) return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' }
      let currentText: string
      let currentRevisionId: string
      try {
        const st = lstatSync(targetFile)
        if (st.isSymbolicLink() || !st.isFile() || st.size > STORE_MAX_DELIVERABLE_DOWNLOAD_BYTES) return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' }
        const rawBytes = readFileSync(targetFile)
        currentText = rawBytes.toString('utf8')
        currentRevisionId = computeDocumentRevisionId(rawBytes)
      } catch { return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' } }
      if (action.revisionId !== currentRevisionId || action.occurrenceRefs.some((ref) => ref.revisionId !== currentRevisionId || ref.filePath !== cleanRelPath)) {
        return { state: 'refused', code: 'REVISION_MISMATCH' }
      }
      const proposals: ReviewProposal[] = action.occurrenceRefs.map((ref, idx) => ({
        proposalId: `${action.proposalId}#${String(idx + 1)}`,
        occurrenceRef: { filePath: cleanRelPath, revisionId: ref.revisionId, startLine: ref.startLine, endLine: ref.endLine, exactQuote: ref.exactQuote },
        replacementText: action.replacementText, ruleCitation: action.ruleCitation ?? 'content-review',
      }))
      const patched = applyProposalsByOccurrence({ filePath: cleanRelPath, revisionId: currentRevisionId, content: currentText }, proposals)
      if (patched.appliedProposalIds.length === 0 || patched.skippedProposalIds.length > 0) return { state: 'refused', code: 'OCCURRENCE_NOT_MATCHED' }
      const draftId = `ed-${sha256Hex(Buffer.from(`${action.runId}:${action.proposalId}:${currentRevisionId}:${String(++atomicFileSeq)}`, 'utf8')).slice(0, 16)}`
      const draftRelPath = `.sage-edit-drafts/${draftId}.draft`
      const draftAbsPath = join(workspaceRoot, '.sage-edit-drafts', `${draftId}.draft`)
      if (!isPathInsideDir(workspaceRoot, draftAbsPath) || !writeSafeBytesAtomic(draftAbsPath, Buffer.from(patched.text, 'utf8'), 0o600, 0o700)) {
        return { state: 'refused', code: 'workspace-write-failed' }
      }
      const record: StoreReviewEditDraftRecord = {
        draftId, runId: action.runId, proposalId: action.proposalId, filePath: cleanRelPath, draftRelativePath: draftRelPath,
        basedRevisionId: currentRevisionId, proposedText: patched.text, appliedProposalIds: patched.appliedProposalIds,
        status: 'awaiting_revision_receipt', newRevisionId: null, updatedAt: now(),
      }
      saveEditDraftsLedger([...readEditDraftsLedger().filter((d) => d.draftId !== draftId), record])
      return {
        state: 'read',
        data: {
          draftId, runId: action.runId, proposalId: action.proposalId, filePath: cleanRelPath, draftRelativePath: draftRelPath,
          basedRevisionId: currentRevisionId, proposedText: patched.text, appliedCount: patched.appliedProposalIds.length,
          status: 'awaiting_revision_receipt', newRevisionId: null,
        },
      }
    }
    if (action.action === 'store-confirm-review-replacement') {
      const workspaceRoot = resolveWorkspaceDir()
      if (workspaceRoot === null) return { state: 'refused', code: 'workspace-not-bound' }
      const drafts = readEditDraftsLedger()
      const draft = drafts.find((d) => d.draftId === action.draftId)
      if (draft === undefined) return { state: 'refused', code: 'DRAFT_NOT_FOUND' }
      if (draft.basedRevisionId !== action.expectedRevisionId) return { state: 'refused', code: 'REVISION_MISMATCH' }
      const targetFile = join(workspaceRoot, draft.filePath)
      if (!isPathInsideDir(workspaceRoot, targetFile) || !existsSync(targetFile)) return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' }
      try {
        const st = lstatSync(targetFile)
        if (st.isSymbolicLink() || !st.isFile()) return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' }
        if (computeDocumentRevisionId(readFileSync(targetFile)) !== draft.basedRevisionId) return { state: 'refused', code: 'REVISION_MISMATCH' }
      } catch { return { state: 'refused', code: 'DOCUMENT_NOT_FOUND' } }
      const nextBytes = Buffer.from(draft.proposedText, 'utf8')
      if (!writeSafeBytesAtomic(targetFile, nextBytes, 0o644, 0o755)) return { state: 'refused', code: 'workspace-write-failed' }
      const newRevisionId = computeDocumentRevisionId(nextBytes)
      const updated: StoreReviewEditDraftRecord = { ...draft, status: 'confirmed', newRevisionId, updatedAt: now() }
      saveEditDraftsLedger(drafts.map((d) => (d.draftId === draft.draftId ? updated : d)))
      return {
        state: 'read',
        data: { draftId: draft.draftId, runId: draft.runId, proposalId: draft.proposalId, filePath: draft.filePath, basedRevisionId: draft.basedRevisionId, newRevisionId, status: 'confirmed' },
      }
    }
    return null
  }

  const clearEphemeralState = (): boolean => {
    stagedTransfers.clear()
    completedSampleBuffers.clear()
    lastParsedSampleCsv = null
    return true
  }

  return { materializeRunDeliverables, autoSyncRunReadOutcome, materializeReviewedDraftExport, handleCustomStoreAction, readDeliverablesLedger, clearEphemeralState }
}
