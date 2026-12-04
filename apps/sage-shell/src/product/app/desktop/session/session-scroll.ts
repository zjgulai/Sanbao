/** ADR-0437 D6: the transcript's scroll judgments, as pure functions.
 *
 *  Why this module exists: the previous follow effect mixed two coordinate systems —
 *  `end.offsetTop` (relative to the nearest positioned ancestor) and `node.scrollTop`
 *  (relative to the scroll container). The error was invisible in jsdom (every geometry is 0)
 *  and only showed in a real window, as a constant offset of the ancestor chain's height.
 *
 *  Rules adopted here:
 *  - ONE coordinate system: the scroller's own rect and the transcript-end sentinel's rect.
 *  - Content growth NEVER re-decides follow intent. Only the reader's own scrolling does. This
 *    is what stops one large block of output from un-following the view.
 *  - A negative distance (short transcript) means "already at the end", not "scrolled away".
 */

/** How close to the transcript's end still counts as "the reader is following the output". */
export const FOLLOW_THRESHOLD_PX = 80

/** Distance from the scroll viewport's bottom edge to the transcript's end.
 *  Positive = the end is below the fold (content continues past the view); negative = the
 *  transcript is shorter than the viewport. Both inputs must come from the SAME rect pass. */
export function distanceFromTranscriptEnd(input: {
  readonly scrollerBottom: number
  readonly transcriptEndBottom: number
}): number {
  return input.transcriptEndBottom - input.scrollerBottom
}

/** Whether this distance means the reader is anchored to the transcript's end. */
export function isAnchoredToEnd(distancePx: number, thresholdPx: number = FOLLOW_THRESHOLD_PX): boolean {
  return distancePx <= thresholdPx
}

/** The scrollTop that puts the transcript's end at the viewport's bottom edge.
 *  Clamped at 0: a short transcript must not scroll to a negative offset. */
export function followTargetScrollTop(input: {
  readonly scrollTop: number
  readonly distancePx: number
}): number {
  return Math.max(0, input.scrollTop + input.distancePx)
}

/** What to do when the transcript grew.
 *
 *  `anchored` is the pre-change intent, captured when the reader last scrolled — it is passed in
 *  rather than recomputed from the post-change geometry, because growth itself moves the end
 *  below the fold and would otherwise turn "was following" into "is far away". */
export function followDecision(input: {
  readonly anchored: boolean
  readonly distancePx: number
  readonly scrollTop: number
}): { readonly follow: boolean, readonly targetScrollTop: number } {
  return input.anchored
    ? { follow: true, targetScrollTop: followTargetScrollTop(input) }
    : { follow: false, targetScrollTop: input.scrollTop }
}

/** How close to the top of `.conversation` auto-triggers earlier-run history pagination (CUX-10). */
export const AUTO_LOAD_TOP_THRESHOLD_PX = 40

/** Pure judgment for upward history pagination near the scroll top. */
export function shouldAutoLoadEarlierHistory(input: {
  readonly scrollTop: number
  readonly thresholdPx?: number
  readonly hasMore: boolean
  readonly loading: boolean
  readonly turnsCount: number
  readonly minTurns?: number
}): boolean {
  const threshold = input.thresholdPx ?? AUTO_LOAD_TOP_THRESHOLD_PX
  const minTurns = input.minTurns ?? 12
  if (input.loading || !input.hasMore) return false
  if (input.turnsCount < minTurns) return false
  return input.scrollTop < threshold
}

/** True when the tail of the transcript is a NEW user turn, i.e. the user just sent something.
 *  A reconcile or a history page does not end in a fresh user row, so this is what separates
 *  "explicit send" from "older messages arrived". */
export function isExplicitSend(previous: readonly { readonly role: string }[], next: readonly { readonly role: string }[]): boolean {
  if (next.length <= previous.length) return false
  const last = next[next.length - 1]
  return last !== undefined && last.role === 'user'
}
