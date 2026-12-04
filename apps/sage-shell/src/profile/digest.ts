import { createHash } from 'node:crypto'

/** Lower-case hex SHA-256 of bytes or of a string's UTF-8 encoding (ADR-0561). */
export function sha256Hex(content: Uint8Array | string): string {
  return createHash('sha256').update(content).digest('hex')
}
