/**
 * Wave D9.7 (ADR-0734): Shared pure UTF-8 BOM helpers for all CSV exports.
 * Zero external or Node imports so both `src/main/` and `src/product/` share one source of truth.
 */
export const CSV_UTF8_BOM = '\uFEFF'

const UTF8_ENCODER = new TextEncoder()

/** Idempotently prepend UTF-8 BOM (`\uFEFF`) so Excel/Numbers open Chinese CSVs without mojibake. */
export function ensureCsvUtf8Bom(csvText: string): string {
  return csvText.startsWith(CSV_UTF8_BOM) ? csvText : `${CSV_UTF8_BOM}${csvText}`
}

/** Encode CSV text into UTF-8 bytes whose first 3 bytes are strictly `0xEF, 0xBB, 0xBF`. */
export function encodeCsvUtf8BomBytes(csvText: string): Uint8Array {
  return UTF8_ENCODER.encode(ensureCsvUtf8Bom(csvText))
}
