/**
 * The one strict UTC timestamp validator for security contracts (ADR-0567). Accepts exactly the
 * ISO form `YYYY-MM-DDTHH:mm:ss[.SSS]Z` with a real calendar date — the acceptance set was proven
 * equivalent to the retired round-trip variant over a 3,569-input corpus before consolidation.
 * `milliseconds` preserves the historical `Date.UTC` conversion verbatim, including its year
 * 0–99 mapping quirk; consumers never see years that small in practice.
 */
import { exactString } from './exact-string.js'

const ISO_UTC_TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/u

export interface ParsedExactTimestamp {
  readonly text: string
  readonly milliseconds: number
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

export function parseExactTimestamp(value: unknown): ParsedExactTimestamp | undefined {
  const text = exactString(value, ISO_UTC_TIMESTAMP, 24)
  if (text === undefined) return undefined
  const match = ISO_UTC_TIMESTAMP.exec(text)
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  const milliseconds = Number(match[7] ?? '0')
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  if (
    daysInMonth === undefined ||
    month < 1 || month > 12 ||
    day < 1 || day > daysInMonth ||
    hour > 23 || minute > 59 || second > 59
  ) return undefined
  const utcMilliseconds = Date.UTC(year, month - 1, day, hour, minute, second, milliseconds)
  return Number.isFinite(utcMilliseconds) ? { text, milliseconds: utcMilliseconds } : undefined
}

export function exactTimestamp(value: unknown): string | undefined {
  return parseExactTimestamp(value)?.text
}
