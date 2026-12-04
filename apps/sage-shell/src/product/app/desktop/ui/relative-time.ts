/** Q3-17: one relative-time vocabulary for every list row that shows a stamp.
 *
 *  The visible text is only ever 「刚刚」/「N 分钟前」/「N 小时前」/「YYYY-MM-DD」; the raw ISO
 *  belongs in the element's `title`. An unparseable stamp returns null, so the caller renders
 *  nothing instead of inventing 「刚刚」 (总账 P-07: one fact, one home). */

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatRelativeTime(value: string, now: number = Date.now()): string | null {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return null
  const elapsed = now - at.getTime()
  if (elapsed < MINUTE_MS) return '刚刚'
  if (elapsed < HOUR_MS) return `${String(Math.floor(elapsed / MINUTE_MS))} 分钟前`
  if (elapsed < DAY_MS) return `${String(Math.floor(elapsed / HOUR_MS))} 小时前`
  return `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}
