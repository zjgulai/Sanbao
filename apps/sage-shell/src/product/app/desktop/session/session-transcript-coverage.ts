import type { DesktopTurnStream } from './session-turns.js'

/** W8-B/A32: which flat transcript user rows no turn part can be proven to cover, split by
 *  the log's own clock. A row is covered when a turn 'user' part carries its messageRef
 *  (requestId) or — for ref-less history rows — when an unclaimed part still has the same
 *  text to give. Uncovered rows the window's first turn provably postdates (`at` earlier
 *  than `startedAt`) are `before` — earlier facts that prepend the streams; the rest are
 *  `after` — the newest unplaced facts that keep their flat order behind the turns. */
export function uncoveredUserRowSplit(
  messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string; readonly at?: string | null }[],
  messageEditableRefs: readonly (string | null)[] | undefined,
  turnStreams: readonly DesktopTurnStream[],
): { readonly before: readonly number[]; readonly after: readonly number[] } {
  const before: number[] = []
  const after: number[] = []
  if (turnStreams.length === 0) return { before, after }
  const coveredUserRefs = new Set<string>()
  const unclaimedUserTexts = new Map<string, number>()
  for (const turn of turnStreams) {
    for (const part of turn.parts) {
      if (part.kind !== 'user') continue
      if (part.requestId !== null) coveredUserRefs.add(part.requestId)
      else unclaimedUserTexts.set(part.text, (unclaimedUserTexts.get(part.text) ?? 0) + 1)
    }
  }
  const firstTurnStart = turnStreams.reduce<number | null>((earliest, turn) =>
    turn.startedAt !== null && (earliest === null || turn.startedAt < earliest) ? turn.startedAt : earliest, null)
  messages.forEach((message, index) => {
    if (message.role !== 'user') return
    const ref = messageEditableRefs?.[index] ?? null
    let uncovered = false
    if (ref !== null) uncovered = !coveredUserRefs.has(ref)
    else {
      const remaining = unclaimedUserTexts.get(message.text) ?? 0
      if (remaining > 0) unclaimedUserTexts.set(message.text, remaining - 1)
      else uncovered = true
    }
    if (!uncovered) return
    const atMs = typeof message.at === 'string' ? Date.parse(message.at) : Number.NaN
    if (firstTurnStart !== null && Number.isFinite(atMs) && atMs < firstTurnStart) before.push(index)
    else after.push(index)
  })
  return { before, after }
}
