/**
 * Wave WF-8B: Validation helper for `purpose === 'wf_table'` uploads (`.csv` / `.xlsx` <= 10 MiB).
 * Strictly isolated from `validateVocDatasetFile` (which stays 100% untouched).
 */
import { readXlsxWorkbook } from '../files/ooxml.js'

export const WF_TABLE_MAX_BYTES = 10_485_760 // 10 MiB
export const WF_TABLE_XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' as const
export const WF_TABLE_MIME_TYPES = Object.freeze(['text/csv', WF_TABLE_XLSX_MIME] as const)
export type WfTableMimeType = typeof WF_TABLE_MIME_TYPES[number]

const ZIP_LOCAL_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const
const LINE_SPLIT_RE = /\r\n|[\n\r\v\f\x1c\x1d\x1e\u0085\u2028\u2029]/u
const DOUBLE_EXT_BAD_RE = /\.(?:xls|xlsm|xlsb|csv|xlsx|exe|sh|bat|cmd|js|mjs|cjs|py|php|zip|rar|7z|dmg|pkg|app|pdf|doc|docx|html|svg|xml|json)\.(?:csv|xlsx)$/iu

export function hasDisallowedWfTableExtension(filename: string): 'csv' | 'xlsx' | null {
  const lower = filename.trim().toLowerCase()
  if (lower === '' || DOUBLE_EXT_BAD_RE.test(lower)) return null
  if (lower.endsWith('.xlsx')) return 'xlsx'
  if (lower.endsWith('.csv')) return 'csv'
  return null
}

function hasMagic(bytes: Uint8Array, sig: readonly number[]): boolean {
  if (bytes.byteLength < sig.length) return false
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false
  }
  return true
}

export function validateWfTableUploadFile(filename: string, bytes: Uint8Array):
  | { readonly ok: true; readonly contentType: WfTableMimeType }
  | { readonly ok: false; readonly code: 'INPUT_INVALID' } {
  const ext = hasDisallowedWfTableExtension(filename)
  if (ext === null || bytes.byteLength <= 0 || bytes.byteLength > WF_TABLE_MAX_BYTES) {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  if (ext === 'xlsx') {
    if (hasMagic(bytes, OLE_MAGIC) || !hasMagic(bytes, ZIP_LOCAL_MAGIC)) {
      return { ok: false, code: 'INPUT_INVALID' }
    }
    const wb = readXlsxWorkbook(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    if (wb.state !== 'read' || wb.sheets.length < 1) {
      return { ok: false, code: 'INPUT_INVALID' }
    }
    return { ok: true, contentType: WF_TABLE_XLSX_MIME }
  }
  for (let i = 0; i < Math.min(bytes.byteLength, 4096); i += 1) {
    if (bytes[i] === 0x00) return { ok: false, code: 'INPUT_INVALID' }
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  const lines = text.split(LINE_SPLIT_RE).map((l) => l.trim()).filter((l) => l !== '')
  if (lines.length < 2 || !lines[0]!.includes(',')) {
    return { ok: false, code: 'INPUT_INVALID' }
  }
  return { ok: true, contentType: 'text/csv' }
}
