/**
 * BC-15: Main-side Cron, daily, weekly, and minute schedule next-tick engine.
 * Re-exports shared pure validators from `base/automation-schedule.ts`.
 */
import type { AutomationSchedule } from '../../appservice/contracts.js'
import { parseCronExpression, type ParsedCronExpression } from '../../base/automation-schedule.js'

export {
  isValidAutomationSchedule,
  isValidClockTime,
  isValidTimeZone,
  parseCronExpression,
  type ParsedCronExpression,
  type ParsedCronField,
} from '../../base/automation-schedule.js'

const tzFormatterCache = new Map<string, Intl.DateTimeFormat>()
const WEEKDAY_TO_NUM: Readonly<Record<string, number>> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
}

function getTimeZoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let cached = tzFormatterCache.get(timeZone)
  if (cached === undefined) {
    cached = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
    })
    tzFormatterCache.set(timeZone, cached)
  }
  return cached
}

interface WallClockParts {
  readonly month: number
  readonly day: number
  readonly weekday: number
  readonly hour: number
  readonly minute: number
}

function wallClockAt(ms: number, timeZone: string | undefined): WallClockParts {
  if (timeZone === 'UTC') {
    const d = new Date(ms)
    return {
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
    }
  }
  if (timeZone === undefined) {
    const d = new Date(ms)
    return {
      month: d.getMonth() + 1,
      day: d.getDate(),
      weekday: d.getDay(),
      hour: d.getHours(),
      minute: d.getMinutes(),
    }
  }
  const parts = getTimeZoneFormatter(timeZone).formatToParts(new Date(ms))
  let month = 1
  let day = 1
  let weekday = 0
  let hour = 0
  let minute = 0
  for (const part of parts) {
    if (part.type === 'month') month = Number.parseInt(part.value, 10)
    else if (part.type === 'day') day = Number.parseInt(part.value, 10)
    else if (part.type === 'weekday') weekday = WEEKDAY_TO_NUM[part.value] ?? 0
    else if (part.type === 'hour') hour = Number.parseInt(part.value, 10) % 24
    else if (part.type === 'minute') minute = Number.parseInt(part.value, 10)
  }
  return { month, day, weekday, hour, minute }
}

function cronMatchesDay(cron: ParsedCronExpression, dom: number, dow: number): boolean {
  if (cron.dayOfMonth.isWildcard && cron.dayOfWeek.isWildcard) return true
  if (cron.dayOfMonth.isWildcard) return cron.dayOfWeek.values.has(dow)
  if (cron.dayOfWeek.isWildcard) return cron.dayOfMonth.values.has(dom)
  return cron.dayOfMonth.values.has(dom) || cron.dayOfWeek.values.has(dow)
}

export function computeNextScheduleRunAt(schedule: AutomationSchedule, fromIso: string): string | null {
  const fromMs = Date.parse(fromIso)
  if (!Number.isFinite(fromMs)) return null
  if (schedule.kind === 'manual') return null
  if (schedule.kind === 'minutes') {
    return new Date(fromMs + schedule.everyMinutes * 60_000).toISOString()
  }

  let parsedCron: ParsedCronExpression
  let timeZone: string | undefined
  if (schedule.kind === 'daily') {
    const [hh = '0', mm = '0'] = schedule.time.split(':')
    const p = parseCronExpression(`${Number(mm)} ${Number(hh)} * * *`)
    if (p === null) return null
    parsedCron = p
    timeZone = schedule.timeZone
  } else if (schedule.kind === 'monthly') {
    const [hh = '0', mm = '0'] = schedule.time.split(':')
    const p = parseCronExpression(`${Number(mm)} ${Number(hh)} ${schedule.day} * *`)
    if (p === null) return null
    parsedCron = p
    timeZone = schedule.timeZone
  } else if (schedule.kind === 'weekly') {
    const [hh = '0', mm = '0'] = schedule.time.split(':')
    const dowList = [...schedule.weekdays].sort((a, b) => a - b).join(',')
    const p = parseCronExpression(`${Number(mm)} ${Number(hh)} * * ${dowList}`)
    if (p === null) return null
    parsedCron = p
    timeZone = schedule.timeZone
  } else {
    const p = parseCronExpression(schedule.expression)
    if (p === null) return null
    parsedCron = p
    timeZone = schedule.timeZone
  }

  let cursor = Math.floor(fromMs / 60_000) * 60_000 + 60_000
  const maxMs = cursor + 366 * 24 * 60 * 60_000
  while (cursor <= maxMs) {
    const wall = wallClockAt(cursor, timeZone)
    if (!parsedCron.month.values.has(wall.month) || !cronMatchesDay(parsedCron, wall.day, wall.weekday)) {
      cursor += (23 - wall.hour) * 3_600_000 + (60 - wall.minute) * 60_000
      continue
    }
    if (!parsedCron.hour.values.has(wall.hour)) {
      cursor += (60 - wall.minute) * 60_000
      continue
    }
    if (!parsedCron.minute.values.has(wall.minute)) {
      cursor += 60_000
      continue
    }
    return new Date(cursor).toISOString()
  }
  return null
}
