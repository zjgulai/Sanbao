/**
 * Wave D9.7 (ADR-0734): Main-process UTF-8 BOM Buffer wrapper for CSV exports.
 */
import { encodeCsvUtf8BomBytes } from '../../base/csv-bom.js'

/** Encode CSV text into a Node Buffer prefixed strictly with UTF-8 BOM (`EF BB BF`). */
export function toUtf8BomCsvBuffer(csvText: string): Buffer {
  const bytes = encodeCsvUtf8BomBytes(csvText)
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/** Verify whether a byte sequence begins with the UTF-8 BOM header (`0xEF, 0xBB, 0xBF`). */
export function hasUtf8BomHeader(bytes: Uint8Array | Buffer): boolean {
  return bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
}
