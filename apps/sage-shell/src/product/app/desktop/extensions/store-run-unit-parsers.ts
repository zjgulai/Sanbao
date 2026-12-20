/**
 * Wave F4 (ADR-0701): Pure image header validator & content-review unit/workspace file parsers
 * extracted from `store-run-contract.ts` to keep every desktop module strictly under 800 lines.
 */
import { isNonEmptyString, isRecord, isSafeCount } from '../../../../base/record.js'

export const STORE_IMAGE_MAX_BYTES = 20 * 1024 * 1024

export const REVIEW_CATEGORY_ZH: Readonly<Record<string, string>> = {
  legal: '法务合规',
  wording: '措辞',
  platform: '平台规则',
  design: '设计常识',
  na_culture: '北美文化',
}

export interface StoreRunUnitSummaryView {
  readonly total: number
  readonly delivered: number
  readonly reviewed: number
  readonly cancelled: number
  readonly failed: number
}

export interface StoreReviewItemLocationView {
  readonly kind: 'text_span' | 'image_region' | 'unknown'
  readonly quote: string
  readonly region: string
  readonly filePath: string
  readonly startLine: number | null
  readonly endLine: number | null
  readonly revisionId: string
}

export interface StoreReviewItemView {
  readonly itemNo: string
  readonly category: string
  readonly categoryLabelZh: string
  readonly verdict: 'not_compliant' | 'cannot_judge' | 'compliant'
  readonly ruleCode: string
  readonly explanationZh: string
  readonly suggestionZh: string
  readonly location: StoreReviewItemLocationView
}

export interface StoreRunUnitRowView {
  readonly position: number
  readonly unitId: string
  readonly filename: string
  readonly state: string
  readonly reason: string
  readonly billable: boolean
  readonly free: boolean
  readonly verdictBadge: 'not_compliant' | 'cannot_judge' | 'compliant' | 'in_progress'
  readonly counts: { readonly notCompliant: number; readonly cannotJudge: number }
  readonly items: readonly StoreReviewItemView[]
  readonly inputUrl: string | null
  readonly annotationUrl: string | null
}

export interface StoreWorkspaceMaterializedFileView {
  readonly artifactId: string
  readonly kind: string
  readonly filename: string
  readonly relativePath: string
  readonly size: number
  readonly sha256: string
}

export function validateSelectedImageHeader(
  filename: string,
  size: number,
  headerBytes: Uint8Array,
): { readonly ok: true; readonly mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } | { readonly ok: false; readonly message: string } {
  const lower = filename.trim().toLowerCase()
  const extMime = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
      ? 'image/jpeg'
      : lower.endsWith('.webp')
        ? 'image/webp'
        : null
  if (extMime === null) return { ok: false, message: `「${filename}」格式不支持，仅支持 PNG、JPG、WEBP 图片。` }
  if (size <= 0) return { ok: false, message: `「${filename}」是空文件。` }
  if (size > STORE_IMAGE_MAX_BYTES) return { ok: false, message: `「${filename}」超过 20 MB 单文件大小上限。` }
  const isPng = headerBytes.byteLength >= 8
    && headerBytes[0] === 0x89 && headerBytes[1] === 0x50 && headerBytes[2] === 0x4e && headerBytes[3] === 0x47
    && headerBytes[4] === 0x0d && headerBytes[5] === 0x0a && headerBytes[6] === 0x1a && headerBytes[7] === 0x0a
  const isJpeg = headerBytes.byteLength >= 3
    && headerBytes[0] === 0xff && headerBytes[1] === 0xd8 && headerBytes[2] === 0xff
  const isWebp = headerBytes.byteLength >= 12
    && headerBytes[0] === 0x52 && headerBytes[1] === 0x49 && headerBytes[2] === 0x46 && headerBytes[3] === 0x46
    && headerBytes[8] === 0x57 && headerBytes[9] === 0x45 && headerBytes[10] === 0x42 && headerBytes[11] === 0x50
  const magicMime = isPng ? 'image/png' : isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : null
  if (magicMime === null || magicMime !== extMime) {
    return { ok: false, message: `「${filename}」文件头与图片扩展名不一致或已损坏。` }
  }
  return { ok: true, mimeType: magicMime }
}

export function parseUnitSummary(input: unknown, rawUnitRows: unknown): StoreRunUnitSummaryView | null {
  if (isRecord(input) && isSafeCount(input.total) && isSafeCount(input.delivered)) {
    return {
      total: input.total,
      delivered: input.delivered,
      reviewed: isSafeCount(input.reviewed) ? input.reviewed : input.delivered,
      cancelled: isSafeCount(input.cancelled) ? input.cancelled : 0,
      failed: isSafeCount(input.failed) ? input.failed : 0,
    }
  }
  if (!Array.isArray(rawUnitRows)) return null
  let total = 0
  let delivered = 0
  let reviewed = 0
  let cancelled = 0
  let failed = 0
  for (const row of rawUnitRows) {
    if (!isRecord(row)) continue
    total += 1
    if (row.state === 'reviewed') {
      reviewed += 1
      delivered += 1
    } else if (row.state === 'no_content') {
      delivered += 1
    } else if (row.state === 'cancelled') {
      cancelled += 1
    } else if (row.state === 'failed' || row.state === 'rejected') {
      failed += 1
    }
  }
  return { total, delivered, reviewed, cancelled, failed }
}

function localizedText(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (isRecord(raw)) return typeof raw.zh === 'string' ? raw.zh : (typeof raw.en === 'string' ? raw.en : '')
  return ''
}

export function parseUnitRowsView(rawUnitRows: unknown): readonly StoreRunUnitRowView[] | undefined {
  if (!Array.isArray(rawUnitRows)) return undefined
  const out: StoreRunUnitRowView[] = []
  for (let idx = 0; idx < rawUnitRows.length; idx += 1) {
    const row = rawUnitRows[idx]
    if (!isRecord(row) || typeof row.state !== 'string') continue
    const position = isSafeCount(row.position) && row.position >= 1 ? row.position : idx + 1
    const unitId = isNonEmptyString(row.unit_id) ? row.unit_id : String(position)
    const filename = isNonEmptyString(row.filename) ? row.filename : `image-${String(position)}.png`
    const billable = row.billable === undefined
      ? row.state !== 'no_content' && row.state !== 'failed' && row.state !== 'rejected'
      : row.billable === true
    const free = row.free === true
    const items: StoreReviewItemView[] = []
    if (Array.isArray(row.items)) {
      for (let j = 0; j < row.items.length; j += 1) {
        const it = row.items[j]
        if (!isRecord(it)) continue
        const verdict = it.verdict === 'not_compliant' || it.verdict === 'cannot_judge' || it.verdict === 'compliant'
          ? it.verdict
          : 'cannot_judge'
        const category = typeof it.category === 'string' ? it.category : 'platform'
        const ruleCode = isNonEmptyString(it.rule_code)
          ? it.rule_code
          : isRecord(it.rule_ref)
            ? (isNonEmptyString(it.rule_ref.control_code) ? it.rule_ref.control_code : (isNonEmptyString(it.rule_ref.rule_key) ? it.rule_ref.rule_key : ''))
            : ''
        const explanationZh = isNonEmptyString(it.explanation_zh) ? it.explanation_zh : localizedText(it.explanation)
        const suggestionZh = isNonEmptyString(it.suggestion_zh) ? it.suggestion_zh : localizedText(it.suggestion)
        const loc = isRecord(it.location) ? it.location : null
        const locKind = loc?.kind === 'text_span' || loc?.kind === 'image_region' ? loc.kind : 'unknown'
        const startLine = loc !== null && isSafeCount(loc.start_line) && loc.start_line >= 1 ? loc.start_line : null
        const endLine = loc !== null && isSafeCount(loc.end_line) && loc.end_line >= 1 ? loc.end_line : startLine
        items.push({
          itemNo: typeof it.item_no === 'string' || typeof it.item_no === 'number' ? String(it.item_no) : String(j + 1),
          category,
          categoryLabelZh: REVIEW_CATEGORY_ZH[category] ?? category,
          verdict,
          ruleCode,
          explanationZh,
          suggestionZh,
          location: {
            kind: locKind,
            quote: loc !== null && typeof loc.quote === 'string' ? loc.quote : '',
            region: loc !== null && typeof loc.region === 'string' ? loc.region : '',
            filePath: loc !== null && typeof loc.file_path === 'string' ? loc.file_path : '',
            startLine,
            endLine,
            revisionId: loc !== null && typeof loc.revision_id === 'string' ? loc.revision_id : '',
          },
        })
      }
    }
    const countsObj = isRecord(row.counts) ? row.counts : null
    const notCompliant = countsObj !== null && isSafeCount(countsObj.not_compliant)
      ? countsObj.not_compliant
      : items.filter((i) => i.verdict === 'not_compliant').length
    const cannotJudge = countsObj !== null && isSafeCount(countsObj.cannot_judge)
      ? countsObj.cannot_judge
      : items.filter((i) => i.verdict === 'cannot_judge').length
    const verdictBadge: StoreRunUnitRowView['verdictBadge'] = (row.state === 'queued' || row.state === 'reviewing' || row.state === 'pending')
      ? 'in_progress'
      : notCompliant > 0
        ? 'not_compliant'
        : (!billable || row.state === 'no_content' || cannotJudge > 0)
          ? 'cannot_judge'
          : 'compliant'
    out.push({
      position,
      unitId,
      filename,
      state: row.state,
      reason: typeof row.reason === 'string' ? row.reason : '',
      billable,
      free,
      verdictBadge,
      counts: { notCompliant, cannotJudge },
      items,
      inputUrl: isNonEmptyString(row.input_url) ? row.input_url : null,
      annotationUrl: isNonEmptyString(row.annotation_url) ? row.annotation_url : null,
    })
  }
  return out
}

export function parseWorkspaceFiles(raw: unknown): readonly StoreWorkspaceMaterializedFileView[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: StoreWorkspaceMaterializedFileView[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || !isNonEmptyString(entry.filename) || !isNonEmptyString(entry.relative_path)) continue
    out.push({
      artifactId: isNonEmptyString(entry.artifact_id) ? entry.artifact_id : `store-file-${entry.filename}`,
      kind: isNonEmptyString(entry.kind) ? entry.kind : 'report',
      filename: entry.filename,
      relativePath: entry.relative_path,
      size: isSafeCount(entry.size) ? entry.size : 0,
      sha256: isNonEmptyString(entry.sha256) ? entry.sha256 : '',
    })
  }
  return out
}
