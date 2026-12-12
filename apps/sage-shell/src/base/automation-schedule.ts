/**
 * BC-15: Shared pure 5-field Cron, daily, and weekly schedule parser/validator (zero Node imports).
 * Safe to import from `appservice/route-skeleton.ts`, `product/app/desktop/`, and `main/domain/`.
 */
import { isRecord } from './record.js'

export type AutomationScheduleShape =
  | { readonly kind: 'manual' }
  | { readonly kind: 'minutes'; readonly everyMinutes: number }
  | { readonly kind: 'daily'; readonly time: string; readonly timeZone?: string }
  | { readonly kind: 'monthly'; readonly day: number; readonly time: string; readonly timeZone?: string }
  | {
    readonly kind: 'weekly'
    readonly weekdays: readonly number[]
    readonly time: string
    readonly timeZone?: string
  }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone?: string }

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/u
const MAX_TZ_LEN = 64
const MAX_CRON_LEN = 120

export function isValidClockTime(value: unknown): value is string {
  return typeof value === 'string' && CLOCK_RE.test(value)
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_TZ_LEN) return false
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0))
    return true
  } catch {
    return false
  }
}

export interface ParsedCronField {
  readonly values: ReadonlySet<number>
  readonly isWildcard: boolean
}

export interface ParsedCronExpression {
  readonly minute: ParsedCronField
  readonly hour: ParsedCronField
  readonly dayOfMonth: ParsedCronField
  readonly month: ParsedCronField
  readonly dayOfWeek: ParsedCronField
}

function parseCronField(
  token: string,
  min: number,
  max: number,
  mapValue: (n: number) => number = (n) => n,
): ParsedCronField | null {
  const trimmed = token.trim()
  if (trimmed === '') return null
  const out = new Set<number>()
  for (const part of trimmed.split(',')) {
    const seg = part.trim()
    if (seg === '') return null
    const slashParts = seg.split('/')
    if (slashParts.length > 2) return null
    const rangeSpec = slashParts[0]!
    const step = slashParts.length === 2 ? Number(slashParts[1]) : 1
    if (!Number.isSafeInteger(step) || step < 1 || step > max - min + 1) return null

    let start: number
    let end: number
    if (rangeSpec === '*') {
      start = min
      end = max
    } else if (rangeSpec.includes('-')) {
      const bounds = rangeSpec.split('-')
      if (bounds.length !== 2) return null
      start = Number(bounds[0])
      end = Number(bounds[1])
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < min || end > max || start > end) {
        return null
      }
    } else {
      start = Number(rangeSpec)
      if (!Number.isSafeInteger(start) || start < min || start > max) return null
      end = slashParts.length === 2 ? max : start
    }
    for (let v = start; v <= end; v += step) {
      out.add(mapValue(v))
    }
  }
  return out.size > 0 ? { values: out, isWildcard: trimmed === '*' } : null
}

export function parseCronExpression(raw: string): ParsedCronExpression | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > MAX_CRON_LEN) return null
  const parts = trimmed.split(/\s+/u)
  if (parts.length !== 5) return null
  const minute = parseCronField(parts[0]!, 0, 59)
  const hour = parseCronField(parts[1]!, 0, 23)
  const dayOfMonth = parseCronField(parts[2]!, 1, 31)
  const month = parseCronField(parts[3]!, 1, 12)
  const dayOfWeek = parseCronField(parts[4]!, 0, 7, (n) => (n === 7 ? 0 : n))
  if (minute === null || hour === null || dayOfMonth === null || month === null || dayOfWeek === null) {
    return null
  }
  return { minute, hour, dayOfMonth, month, dayOfWeek }
}

export function isValidAutomationSchedule(value: unknown): value is AutomationScheduleShape {
  if (!isRecord(value)) return false
  const keys = Object.keys(value)
  if (value.kind === 'manual') return keys.length === 1
  if (value.kind === 'minutes') {
    return keys.length === 2 && keys.every((k) => k === 'kind' || k === 'everyMinutes')
      && typeof value.everyMinutes === 'number' && Number.isSafeInteger(value.everyMinutes)
      && value.everyMinutes >= 1 && value.everyMinutes <= 10080
  }
  if (value.kind === 'daily') {
    if (!keys.every((k) => k === 'kind' || k === 'time' || k === 'timeZone')) return false
    if (!isValidClockTime(value.time)) return false
    return value.timeZone === undefined || isValidTimeZone(value.timeZone)
  }
  if (value.kind === 'monthly') {
    if (!keys.every((k) => k === 'kind' || k === 'day' || k === 'time' || k === 'timeZone')) return false
    if (!isValidClockTime(value.time)) return false
    // 1–28 only: every month has these days, so a monthly run never silently skips February.
    if (typeof value.day !== 'number' || !Number.isSafeInteger(value.day) || value.day < 1 || value.day > 28) return false
    return value.timeZone === undefined || isValidTimeZone(value.timeZone)
  }
  if (value.kind === 'weekly') {
    if (!keys.every((k) => k === 'kind' || k === 'weekdays' || k === 'time' || k === 'timeZone')) return false
    if (!isValidClockTime(value.time)) return false
    if (!Array.isArray(value.weekdays) || value.weekdays.length < 1 || value.weekdays.length > 7) return false
    const seen = new Set<number>()
    for (const day of value.weekdays) {
      if (typeof day !== 'number' || !Number.isSafeInteger(day) || day < 0 || day > 6 || seen.has(day)) return false
      seen.add(day)
    }
    return value.timeZone === undefined || isValidTimeZone(value.timeZone)
  }
  if (value.kind === 'cron') {
    if (!keys.every((k) => k === 'kind' || k === 'expression' || k === 'timeZone')) return false
    if (typeof value.expression !== 'string' || parseCronExpression(value.expression) === null) return false
    return value.timeZone === undefined || isValidTimeZone(value.timeZone)
  }
  return false
}

export const MAX_LAUNCHD_CALENDAR_INTERVALS = 512

export interface LaunchdCalendarEntry {
  readonly Minute?: number
  readonly Hour?: number
  readonly Day?: number
  readonly Month?: number
  readonly Weekday?: number
}

/**
 * Expands a parsed 5-field Cron expression into exact macOS `launchd` `StartCalendarInterval`
 * dictionary entries (respecting POSIX OR-semantics when both day-of-month and day-of-week are
 * non-wildcards). Returns `null` when the Cartesian expansion exceeds `maxEntries`.
 */
export function expandCronCalendarIntervals(
  cron: ParsedCronExpression,
  maxEntries: number = MAX_LAUNCHD_CALENDAR_INTERVALS,
): readonly LaunchdCalendarEntry[] | null {
  const minutes: readonly (number | undefined)[] = cron.minute.isWildcard || cron.minute.values.size === 60
    ? [undefined]
    : [...cron.minute.values]
  const hours: readonly (number | undefined)[] = cron.hour.isWildcard || cron.hour.values.size === 24
    ? [undefined]
    : [...cron.hour.values]
  const months: readonly (number | undefined)[] = cron.month.isWildcard || cron.month.values.size === 12
    ? [undefined]
    : [...cron.month.values]

  let daySpecs: readonly { readonly Day?: number; readonly Weekday?: number }[]
  if (cron.dayOfMonth.isWildcard && cron.dayOfWeek.isWildcard) {
    daySpecs = [{}]
  } else if (cron.dayOfMonth.isWildcard) {
    daySpecs = [...cron.dayOfWeek.values].map((w) => ({ Weekday: w }))
  } else if (cron.dayOfWeek.isWildcard) {
    daySpecs = [...cron.dayOfMonth.values].map((d) => ({ Day: d }))
  } else {
    daySpecs = [
      ...[...cron.dayOfMonth.values].map((d) => ({ Day: d })),
      ...[...cron.dayOfWeek.values].map((w) => ({ Weekday: w })),
    ]
  }

  const total = minutes.length * hours.length * months.length * daySpecs.length
  if (total < 1 || total > maxEntries) return null

  const entries: LaunchdCalendarEntry[] = []
  for (const mo of months) {
    for (const daySpec of daySpecs) {
      for (const h of hours) {
        for (const m of minutes) {
          entries.push({
            ...(mo === undefined ? {} : { Month: mo }),
            ...(daySpec.Day === undefined ? {} : { Day: daySpec.Day }),
            ...(daySpec.Weekday === undefined ? {} : { Weekday: daySpec.Weekday }),
            ...(h === undefined ? {} : { Hour: h }),
            ...(m === undefined ? {} : { Minute: m }),
          })
        }
      }
    }
  }
  return entries
}

export function isWakeWhenClosedScheduleSupported(schedule: AutomationScheduleShape): boolean {
  if (schedule.kind === 'manual') return false
  if (schedule.kind !== 'cron') return true
  const parsed = parseCronExpression(schedule.expression)
  return parsed !== null && expandCronCalendarIntervals(parsed) !== null
}
