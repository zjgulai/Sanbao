/**
 * RFC-4180-compliant CSV Buyer PII Scrubber (`SAGE-W1-03`, `ADR-0666`).
 *
 * Pure `base/` primitive (zero external or `node:*` imports). Masks buyer-identifying
 * columns (`buyer_name`, `email`, `phone`, `address`, `zip`, Chinese equivalents, etc.)
 * and scrubs inline email/phone patterns in free-text cells to `[PII_REDACTED]` while
 * NEVER altering commerce metric or identifier columns (`sku`, `asin`, `order_id`,
 * `amount`, `price`, `revenue`, `spend`, `cost`, `cogs`, `roas`, `acos`, `tax`, `vat`,
 * `quantity`, `currency`, `date`, `market`, `country`).
 */

const PII_PLACEHOLDER = '[PII_REDACTED]'

const PROTECTED_BUSINESS_COLUMNS = new Set([
  'sku',
  'seller_sku',
  'msku',
  'fnsku',
  'asin',
  'parent_asin',
  'child_asin',
  'order_id',
  'amazon_order_id',
  'merchant_order_id',
  'campaign',
  'campaign_id',
  'campaign_name',
  'ad_group',
  'ad_group_id',
  'keyword',
  'amount',
  'total_amount',
  'price',
  'item_price',
  'unit_price',
  'revenue',
  'sales',
  'spend',
  'ad_spend',
  'cost',
  'cogs',
  'roas',
  'acos',
  'tacos',
  'tax',
  'item_tax',
  'vat',
  'quantity',
  'qty',
  'currency',
  'currency_code',
  'date',
  'order_date',
  'purchase_date',
  'market',
  'marketplace',
  'country',
  'country_code',
])

const BUYER_PII_COLUMNS = new Set([
  'buyer_name',
  'recipient_name',
  'customer_name',
  'shipping_name',
  'contact_name',
  'full_name',
  '收件人',
  '收货人',
  '买家姓名',
  '客户姓名',
  '姓名',
  'buyer_email',
  'customer_email',
  'recipient_email',
  'email',
  'e_mail',
  'email_address',
  '邮箱',
  '电子邮箱',
  '买家邮箱',
  'phone',
  'buyer_phone',
  'customer_phone',
  'recipient_phone',
  'shipping_phone',
  'phone_number',
  'mobile',
  'telephone',
  'tel',
  '电话',
  '手机',
  '手机号',
  '联系电话',
  '收件人电话',
  'address',
  'buyer_address',
  'shipping_address',
  'recipient_address',
  'street',
  'street_address',
  'address_line_1',
  'address_line_2',
  'address_line1',
  'address_line2',
  'address1',
  'address2',
  '详细地址',
  '收货地址',
  '买家地址',
  '地址',
  '街道',
  'zip',
  'zipcode',
  'zip_code',
  'postal_code',
  'postcode',
  '邮编',
  '邮政编码',
])

const INLINE_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gu
const INLINE_PHONE_RE =
  /(?:(?<!\w)\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{4}(?!\w)|(?<!\d)1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)|(?<!\d)\(\d{3}\)\s*\d{3}[\s.-]\d{4}(?!\d)|(?<![\d-])\d{3}[\s.]\d{3}[\s.]\d{4}(?![\d-]))/gu

export interface CsvBuyerPiiScrubResult {
  readonly scrubbedCsv: string
  readonly maskedColumns: readonly string[]
  readonly maskedCellCount: number
}

interface ParsedCsvCell {
  readonly value: string
  readonly wasQuoted: boolean
}

function normalizeColumnKey(rawHeader: string): string {
  return rawHeader
    .replace(/^\uFEFF/u, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/gu, '_')
}

function parseRfc4180Csv(input: string): {
  readonly rows: ParsedCsvCell[][]
  readonly lineEnding: '\r\n' | '\n'
  readonly trailingNewline: boolean
} {
  const lineEnding: '\r\n' | '\n' = input.includes('\r\n') ? '\r\n' : '\n'
  const trailingNewline = input.endsWith('\r\n') || input.endsWith('\n') || input.endsWith('\r')
  const rows: ParsedCsvCell[][] = []
  let currentRow: ParsedCsvCell[] = []
  let cell = ''
  let inQuotes = false
  let cellQuoted = false
  let idx = 0

  while (idx < input.length) {
    const ch = input[idx]!
    if (inQuotes) {
      if (ch === '"') {
        if (input[idx + 1] === '"') {
          cell += '"'
          idx += 2
          continue
        }
        inQuotes = false
        idx += 1
        continue
      }
      cell += ch
      idx += 1
      continue
    }

    if (ch === '"' && cell.length === 0 && !cellQuoted) {
      inQuotes = true
      cellQuoted = true
      idx += 1
      continue
    }

    if (ch === ',') {
      currentRow.push({ value: cell, wasQuoted: cellQuoted })
      cell = ''
      cellQuoted = false
      idx += 1
      continue
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[idx + 1] === '\n') {
        idx += 2
      } else {
        idx += 1
      }
      currentRow.push({ value: cell, wasQuoted: cellQuoted })
      rows.push(currentRow)
      currentRow = []
      cell = ''
      cellQuoted = false
      continue
    }

    cell += ch
    idx += 1
  }

  if (cell.length > 0 || cellQuoted || currentRow.length > 0) {
    currentRow.push({ value: cell, wasQuoted: cellQuoted })
    rows.push(currentRow)
  }

  return { rows, lineEnding, trailingNewline }
}

function serializeCsvCell(cell: ParsedCsvCell): string {
  const mustQuote = cell.wasQuoted
    || cell.value.includes(',')
    || cell.value.includes('"')
    || cell.value.includes('\n')
    || cell.value.includes('\r')
  if (!mustQuote) return cell.value
  return `"${cell.value.replaceAll('"', '""')}"`
}

function scrubInlineFreeTextCell(raw: string): { readonly text: string; readonly changed: boolean } {
  let changed = false
  let next = raw.replace(INLINE_EMAIL_RE, () => {
    changed = true
    return PII_PLACEHOLDER
  })
  next = next.replace(INLINE_PHONE_RE, () => {
    changed = true
    return PII_PLACEHOLDER
  })
  return { text: next, changed }
}

export function scrubCsvBuyerPii(csvText: string): CsvBuyerPiiScrubResult {
  if (typeof csvText !== 'string' || csvText.trim() === '') {
    return { scrubbedCsv: csvText, maskedColumns: [], maskedCellCount: 0 }
  }

  const parsed = parseRfc4180Csv(csvText)
  if (parsed.rows.length === 0) {
    return { scrubbedCsv: csvText, maskedColumns: [], maskedCellCount: 0 }
  }

  const headerRow = parsed.rows[0]!
  const piiColIndices = new Set<number>()
  const protectedColIndices = new Set<number>()
  const maskedColumns: string[] = []

  for (let col = 0; col < headerRow.length; col += 1) {
    const rawHeader = headerRow[col]!.value
    const norm = normalizeColumnKey(rawHeader)
    if (PROTECTED_BUSINESS_COLUMNS.has(norm)) {
      protectedColIndices.add(col)
      continue
    }
    if (BUYER_PII_COLUMNS.has(norm)) {
      piiColIndices.add(col)
      maskedColumns.push(rawHeader.replace(/^\uFEFF/u, '').trim())
    }
  }

  let maskedCellCount = 0
  const outputRows: ParsedCsvCell[][] = [headerRow]

  for (let rowIdx = 1; rowIdx < parsed.rows.length; rowIdx += 1) {
    const sourceRow = parsed.rows[rowIdx]!
    const nextRow: ParsedCsvCell[] = []

    for (let col = 0; col < sourceRow.length; col += 1) {
      const cell = sourceRow[col]!
      if (protectedColIndices.has(col)) {
        nextRow.push(cell)
        continue
      }
      if (piiColIndices.has(col)) {
        if (cell.value.trim() === '') {
          nextRow.push(cell)
        } else {
          maskedCellCount += 1
          nextRow.push({ value: PII_PLACEHOLDER, wasQuoted: cell.wasQuoted })
        }
        continue
      }

      const inline = scrubInlineFreeTextCell(cell.value)
      if (inline.changed) {
        maskedCellCount += 1
        nextRow.push({ value: inline.text, wasQuoted: cell.wasQuoted })
      } else {
        nextRow.push(cell)
      }
    }
    outputRows.push(nextRow)
  }

  if (maskedCellCount === 0 && maskedColumns.length === 0) {
    return { scrubbedCsv: csvText, maskedColumns: [], maskedCellCount: 0 }
  }

  const serializedLines = outputRows.map((row) => row.map(serializeCsvCell).join(','))
  const joined = serializedLines.join(parsed.lineEnding)
  const scrubbedCsv = parsed.trailingNewline ? `${joined}${parsed.lineEnding}` : joined

  return {
    scrubbedCsv,
    maskedColumns,
    maskedCellCount,
  }
}
