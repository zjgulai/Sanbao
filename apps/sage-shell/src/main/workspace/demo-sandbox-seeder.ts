/**
 * Wave D9.7 (ADR-0734, Loop 11): 60-second read-only sanitized demo sandbox seeder.
 *
 * Creates an isolated temp sandbox (never touches ~/Documents, ~/Desktop, or ~/Downloads)
 * containing a real dual-worksheet OOXML .xlsx workbook (`de-x1-demo-profit.xlsx`) and a
 * product spec text file (`de-x1-demo-spec.md`), all chmod 0o444 read-only.
 */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { strToU8, zipSync } from 'fflate'

import { assertSafePath } from '../security/path-jail.js'

export interface D97DemoSheetRow {
  readonly cells: readonly (string | number)[]
  readonly formulas?: Readonly<Record<number, string>>
}

export interface D97DemoSheetData {
  readonly name: string
  readonly headers: readonly string[]
  readonly rows: readonly D97DemoSheetRow[]
}

export interface D97DemoSandboxOptions {
  readonly baseTempDir?: string
}

export interface D97DemoSandboxResult {
  readonly ok: true
  readonly sandboxId: 'de-x1-demo'
  readonly sandboxDir: string
  readonly xlsxPath: string
  readonly specPath: string
  readonly title: '德国站 X1 示例沙盒'
  readonly readOnly: true
  readonly sheets: readonly D97DemoSheetData[]
  readonly calculationSummary: string
}

const SANDBOX_DIR_NAME = 'sage-demo-sandbox-de-x1'
const XLSX_FILE_NAME = 'de-x1-demo-profit.xlsx'
const SPEC_FILE_NAME = 'de-x1-demo-spec.md'

export const DE_X1_DEMO_SHEETS: readonly D97DemoSheetData[] = Object.freeze([
  {
    name: '德国站X1毛利核算',
    headers: ['核算项', '金额(EUR)', '占比/口径', '备注'],
    rows: [
      { cells: ['SKU', 'DE-X1-PRO', '德国站 DE', '脱敏示例商品 · 智能温控杯 X1 Pro'] },
      { cells: ['含税售价', 89.9, '100.0%', 'Amazon.de 前台参考零售价'] },
      { cells: ['19% VAT (内含税)', 14.35, '16.0%', '按含税价倒算 89.90 - 89.90/1.19'], formulas: { 1: 'ROUND(B3-B3/1.19,2)' } },
      { cells: ['采购成本 (FOB)', 14.5, '16.1%', '深圳脱敏模拟出厂价'] },
      { cells: ['头程材积重运费', 8.4, '9.3%', '42x30x20cm / 6000 = 4.2kg × €2.00/kg 海派快船'] },
      { cells: ['FBA 配送费', 5.2, '5.8%', '标准大件单件履约费（含德区）'] },
      { cells: ['平台佣金 (15%)', 13.49, '15.0%', 'Amazon.de 家居小家电类目'], formulas: { 1: 'ROUND(B3*0.15,2)' } },
      { cells: ['广告与退货预留', 11.66, '13.0%', 'ACoS + 退货损耗模拟预留'] },
      { cells: ['单件净利润', 22.3, '24.8%', '不含税净利测算结果'], formulas: { 1: 'ROUND(B3-SUM(B4:B9),2)' } },
    ],
  },
  {
    name: '头程与VAT敏感度',
    headers: ['运输/税率方案', '头程单价', '头程运费(EUR)', 'VAT(EUR)', '单件净利(EUR)', '净利润率'],
    rows: [
      { cells: ['海派快船 · VAT 19%', '€2.00/kg', 8.4, 14.35, 22.3, '24.8%'], formulas: { 2: 'ROUND(4.2*2,2)', 4: 'ROUND(89.9-C2-D2-14.5-5.2-13.49-11.66,2)' } },
      { cells: ['中欧铁路 · VAT 19%', '€2.80/kg', 11.76, 14.35, 18.94, '21.1%'], formulas: { 2: 'ROUND(4.2*2.8,2)', 4: 'ROUND(89.9-C3-D3-14.5-5.2-13.49-11.66,2)' } },
      { cells: ['空派专线 · VAT 19%', '€6.20/kg', 26.04, 14.35, 4.66, '5.2%'], formulas: { 2: 'ROUND(4.2*6.2,2)', 4: 'ROUND(89.9-C4-D4-14.5-5.2-13.49-11.66,2)' } },
      { cells: ['海派快船 · VAT 0% (B2B)', '€2.00/kg', 8.4, 0, 36.65, '40.8%'], formulas: { 4: 'ROUND(89.9-C5-D5-14.5-5.2-13.49-11.66,2)' } },
    ],
  },
])

export const DE_X1_CALCULATION_SUMMARY =
  'SKU DE-X1-PRO · 售价 €89.90 · 19% VAT €14.35 · 头程材积重 4.2kg (€8.40) · FBA €5.20 · 单件净利 €22.30 · 净利润率 24.8%'

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function colLetter(index: number): string {
  let num = index + 1
  let out = ''
  while (num > 0) {
    const rem = (num - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    num = Math.floor((num - 1) / 26)
  }
  return out
}

function buildWorksheetXml(sheet: D97DemoSheetData): string {
  const rowXml: string[] = []
  const writeRow = (rowNum: number, values: readonly (string | number)[], formulas?: Readonly<Record<number, string>>): void => {
    const cellsXml = values.map((val, colIdx) => {
      const ref = `${colLetter(colIdx)}${String(rowNum)}`
      const formula = formulas?.[colIdx]
      if (typeof val === 'number' && Number.isFinite(val)) {
        return formula !== undefined
          ? `<c r="${ref}"><f>${escapeXml(formula)}</f><v>${String(val)}</v></c>`
          : `<c r="${ref}"><v>${String(val)}</v></c>`
      }
      return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(val))}</t></is></c>`
    }).join('')
    rowXml.push(`<row r="${String(rowNum)}">${cellsXml}</row>`)
  }
  writeRow(1, sheet.headers)
  sheet.rows.forEach((row, idx) => writeRow(idx + 2, row.cells, row.formulas))
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml.join('')}</sheetData></worksheet>`
}

function buildDeX1WorkbookBytes(sheets: readonly D97DemoSheetData[]): Uint8Array {
  const contentOverrides = sheets.map((_, i) =>
    `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('')
  const sheetEntries = sheets.map((s, i) =>
    `<sheet name="${escapeXml(s.name)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`,
  ).join('')
  const relEntries = sheets.map((_, i) =>
    `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
  ).join('')

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + contentOverrides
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
      + `<sheets>${sheetEntries}</sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries}</Relationships>`,
    ),
  }
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${String(i + 1)}.xml`] = strToU8(buildWorksheetXml(sheet))
  })
  return zipSync(files, { level: 6 })
}

function buildDeX1SpecMarkdown(): string {
  return [
    '# 德国站 X1 示例商品参数（只读脱敏）',
    '',
    '- SKU：`DE-X1-PRO`',
    '- 站点：Amazon.de（EUR，内含 19% VAT）',
    '- 参考售价：€89.90',
    '- 包装尺寸：42 × 30 × 20 cm（材积重除数 6000 → 4.2 kg）',
    '- 核心费用：采购 €14.50 / 头程 €8.40 / FBA €5.20 / 佣金 €13.49 / 广告与退货预留 €11.66',
    '- 核算结论：单件净利润 €22.30，净利润率 24.8%',
    '- 合规提示：德国站需核对 EPR（包装法/WEEE/电池法）与欧代标识；本文件仅作 60 秒体验沙盒，不代表真实店铺账务。',
    '',
  ].join('\n')
}

function writeReadOnlyFile(targetPath: string, data: Uint8Array | string, allowedRoot: string): string {
  const safePath = assertSafePath(targetPath, { allowedRoots: [allowedRoot] })
  try {
    chmodSync(safePath, 0o644)
  } catch {
    // File does not exist yet on first run.
  }
  writeFileSync(safePath, data, { mode: 0o444 })
  chmodSync(safePath, 0o444)
  return safePath
}

export function seedDeX1DemoSandbox(options: D97DemoSandboxOptions = {}): D97DemoSandboxResult {
  const baseTempDir = resolve(options.baseTempDir ?? tmpdir())
  mkdirSync(baseTempDir, { recursive: true, mode: 0o700 })
  const sandboxDir = assertSafePath(join(baseTempDir, SANDBOX_DIR_NAME), { allowedRoots: [baseTempDir] })
  mkdirSync(sandboxDir, { recursive: true, mode: 0o755 })

  const xlsxPath = writeReadOnlyFile(join(sandboxDir, XLSX_FILE_NAME), buildDeX1WorkbookBytes(DE_X1_DEMO_SHEETS), sandboxDir)
  const specPath = writeReadOnlyFile(join(sandboxDir, SPEC_FILE_NAME), buildDeX1SpecMarkdown(), sandboxDir)

  return {
    ok: true,
    sandboxId: 'de-x1-demo',
    sandboxDir,
    xlsxPath,
    specPath,
    title: '德国站 X1 示例沙盒',
    readOnly: true,
    sheets: DE_X1_DEMO_SHEETS,
    calculationSummary: DE_X1_CALCULATION_SUMMARY,
  }
}
